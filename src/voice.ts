// 她的口气（丙「侠气」+ 按棋缘渐变，docs/minigames-ai.md §3.1a）：给模型的每一句都带上，写死的台词照同一个口气写（src/lines.ts）。
// 话短、像江湖里下棋的人、稍带夸张；先一个短句起头（侧边栏把它写成书法，web/side.js 的 brushHead：第一个标点前 1–8 字、不带坐标数字）。
// 纯函数。

import type { PluginTalkRequest } from "cirra-plugins-kit/api";
import { toneOf } from "./aftermath.js";
import { tierLine } from "./lines.js";
import { LONG } from "./style-parts.js";

export { EXTRA, LONG, extra } from "./style-parts.js";

/** 开局、关键时刻的字数上限（原来都是 60：模型常常说满两句）。 */
export const VOICE_CHARS = { opening: 28, moment: 32 } as const;

/**
 * 对弈里她自己开口的话（只说一两句短反应）：关键时刻、终局那句只说短反应（好棋、失误、终局），
 * 讲道理、解释为什么的只在你问「为什么」、复盘、指点局里说。放在情境那段前面（withVoice 放不下时截的是情境那段的尾巴，这句一直在）。
 */
export const PLAY_STYLE = "对弈里只说一句短反应（好棋、失误、输赢这类），不讲道理、不解释为什么、不分析局势；他问了、复盘时再讲。";
/** 对弈里关键时刻、终局那句的字数上限（指点局照 VOICE_CHARS、各处原来的数）。 */
export const PLAY_CHARS = { moment: 24, ending: 40 } as const;

// 附加的事（src/style-parts.ts 的 extra）一次只带一件：定品 > 赌注 > 起名 > 关键一手；定品、赌注、起名和带 LONG 的算要说长些的
const isLong = (style: string | undefined) => !!style && (style.includes(LONG) || /\uE000[012]/.test(style));

/** 对弈（mode 是 play 的那一盘）里的关键时刻、终局：前面加 PLAY_STYLE，字数压到 PLAY_CHARS。别的（你问的、复盘、开局）、要说长些的（LONG、定品、赌注、起名）原样。 */
export function playTalk<T extends Omit<PluginTalkRequest, "onText">>(req: T): T {
  if (req.kind !== "moment" && req.kind !== "ending") return req;
  if (isLong(req.style)) return req;
  const cap = PLAY_CHARS[req.kind];
  return { ...req, style: PLAY_STYLE + (req.style ?? ""), maxChars: Math.min(req.maxChars ?? cap, cap) };
}

/** 每句都带的口气：核心一段（开局、关键时刻要求只说一句；复盘、你问的、终局能说长些）+ 棋缘那档 + 语气词。 */
const CORE = {
  short: "口气：江湖棋手，话短带劲，带点古风但一听就懂，稍夸张；先一个一到六字的短句（如「好棋。」「将！」「破绽！」），不带坐标数字，最多再一句。",
  long: "口气：江湖棋手，带点古风但一听就懂，不啰嗦；先一个一到六字的短句起头（不带坐标数字）。",
};
const TONE = ["刚认识，话少、客气。", "熟了，可以逗他。", "老对手、知己：敢下战书，也会放软。"];
const TAIL = "古风是端着的架子，得意、急了、熟了露出本来性子，露半句就收。语气词（嗯、呵、啧）偶尔用，不说网络用语。";
const LIMIT = 200;
const len = (s: string) => [...s].length;

/** 这一句给模型的口气。room：留给它的字数（放不下先丢语气词那句，再丢棋缘那档，核心一段一直在）。 */
export function voiceStyle(kind: PluginTalkRequest["kind"], stage: number, room = LIMIT): string {
  const core = kind === "opening" || kind === "moment" ? CORE.short : CORE.long;
  const tone = TONE[toneOf(stage)];
  for (const v of [core + tone + TAIL, core + tone, core]) if (len(v) <= room) return v;
  return core;
}

/** 一条一条的（到「。」「；」为止）；「别…」「不要…」这类算禁忌。 */
const clauses = (s: string) => s.match(/[^。；]+[。；]?/g) ?? [];
/** 禁忌：「别…」「不要…」起头的一条；情境那段里夹在逗号后面的也算（「引就照原句，别念诗人」）。附加的事里只认起头的（整件丢掉时不留半件）。 */
const TABOO = /^(别|不要|不许|不报|不提|不说|不念|也别)/;
const TABOO_IN = /(^|[，、：])(别|不要|不许|不报|不提|不说|不念|也别)/;

/**
 * 情境那段放进 room 个字：整条拼，不从中间切。禁忌一直在；附加的事只留排在最前的那一件（EXTRA），
 * 放不下先丢它，再从后往前丢别的；记号去掉。先后照原来的顺序。
 */
export function fitStyle(style: string, room: number): string {
  type Part = { text: string; taboo: boolean; extra: boolean };
  const parts: Part[] = [];
  let best = Infinity;
  const re = /\uE000(\d)([^\uE001]*)\uE001/g;
  for (const m of style.matchAll(re)) best = Math.min(best, Number(m[1]));
  let last = 0;
  const plain = (t: string) => {
    for (const c of clauses(t.replaceAll(LONG, ""))) parts.push({ text: c, taboo: TABOO_IN.test(c.trim()), extra: false });
  };
  for (const m of style.matchAll(re)) {
    plain(style.slice(last, m.index));
    last = m.index! + m[0].length;
    const keep = Number(m[1]) === best && !parts.some((p) => p.extra);
    for (const c of clauses(m[2].replaceAll(LONG, ""))) {
      const taboo = TABOO.test(c.trim());
      if (keep || taboo) parts.push({ text: c, taboo, extra: keep && !taboo });
    }
  }
  plain(style.slice(last));
  // 一样的禁忌只留一条
  const seen = new Set<string>();
  const list = parts.filter((p) => !p.taboo || (seen.has(p.text) ? false : (seen.add(p.text), true)));
  const on = list.map(() => true);
  const total = () => list.reduce((n, p, i) => n + (on[i] ? len(p.text) : 0), 0);
  const drop = (pick: (p: Part) => boolean) => {
    for (let i = list.length - 1; i >= 0 && total() > room; i--) if (on[i] && pick(list[i])) on[i] = false;
  };
  drop((p) => p.extra);
  drop((p) => !p.taboo);
  drop(() => true);
  return list.filter((_, i) => on[i]).map((p) => p.text).join("");
}

/**
 * 给一句 talk 加上口气：style（情境那段）后面接口气，合起来不超过接口的 200 字——核心口气一直在，
 * 情境那段整条拼（fitStyle），剩下的地方再放棋缘那档、语气词；
 * 开局、关键时刻把「一两句」收成「一句」、字数压到 VOICE_CHARS（要说长些的不压）；退回的台词按棋缘换档（tierLine）。
 */
export function withVoice<T extends Omit<PluginTalkRequest, "onText">>(req: T, stage: number): T & { style: string; maxChars?: number } {
  const long = isLong(req.style);
  const short = !long && (req.kind === "opening" || req.kind === "moment");
  let style = req.style ?? "";
  if (short) style = style.replace(/一两句/g, "一句");
  const core = voiceStyle(req.kind, stage, 0);
  style = fitStyle(style, LIMIT - len(core));
  style += voiceStyle(req.kind, stage, LIMIT - len(style));
  const cap = !short ? null : req.kind === "opening" ? VOICE_CHARS.opening : VOICE_CHARS.moment;
  const maxChars = cap ? Math.min(req.maxChars ?? 60, cap) : req.maxChars;
  const fb = req.fallback;
  const fallback = fb && "kind" in fb ? { ...fb, kind: tierLine(fb.kind, toneOf(stage)) } : fb;
  return { ...req, style, ...(maxChars !== undefined ? { maxChars } : {}), ...(fallback ? { fallback } : {}) };
}
