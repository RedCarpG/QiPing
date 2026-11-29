// 她的口气（丙「侠气」+ 按棋缘渐变，docs/minigames-ai.md §3.1a）：给模型的每一句都带上，写死的台词照同一个口气写（src/lines.ts）。
// 话短、像江湖里下棋的人、稍带夸张；先一个短句起头（侧边栏把它写成书法，web/side.js 的 brushHead：第一个标点前 1–8 字、不带坐标数字）。
// 纯函数。

import type { PluginTalkRequest } from "cirra-plugins-kit/api";
import { toneOf } from "./aftermath.js";
import { tierLine } from "./lines.js";

/** 开局、关键时刻的字数上限（原来都是 60：模型常常说满两句）。 */
export const VOICE_CHARS = { opening: 28, moment: 32 } as const;

/**
 * 对弈里她自己开口的话（只说一两句短反应）：关键时刻、终局那句只说短反应（好棋、失误、终局），
 * 讲道理、解释为什么的只在你问「为什么」、复盘、指点局里说。放在情境那段前面（withVoice 放不下时截的是情境那段的尾巴，这句一直在）。
 */
export const PLAY_STYLE = "对弈里只说一句短反应（好棋、失误、输赢这类），不讲道理、不解释为什么、不分析局势；他问了、复盘时再讲。";
/** 对弈里关键时刻、终局那句的字数上限（指点局照 VOICE_CHARS、各处原来的数）。 */
export const PLAY_CHARS = { moment: 24, ending: 40 } as const;

/** 对弈（mode 是 play 的那一盘）里的关键时刻、终局：前面加 PLAY_STYLE，字数压到 PLAY_CHARS。别的（你问的、复盘、开局）原样。 */
export function playTalk<T extends Omit<PluginTalkRequest, "onText">>(req: T): T {
  if (req.kind !== "moment" && req.kind !== "ending") return req;
  const cap = PLAY_CHARS[req.kind];
  return { ...req, style: PLAY_STYLE + (req.style ?? ""), maxChars: Math.min(req.maxChars ?? cap, cap) };
}

/** 每句都带的口气：核心一段（开局、关键时刻要求只说一句；复盘、你问的、终局能说长些）+ 棋缘那档 + 语气词。 */
const CORE = {
  short: "口气：江湖棋手，话短带劲，稍夸张；先一个一到六字的短句（如「好棋。」「将！」「破绽！」），不带坐标数字，最多再一句。",
  long: "口气：江湖棋手，不啰嗦；先一个一到六字的短句起头（不带坐标数字）。",
};
const TONE = ["刚认识，话少、客气。", "熟了，可以逗他。", "老对手、知己：敢下战书，也会放软。"];
const TAIL = "语气词（嗯、哦、呵、啧）偶尔用，别每句都加。";
const LIMIT = 200;
const len = (s: string) => [...s].length;

/** 这一句给模型的口气。room：留给它的字数（放不下先丢语气词那句，再丢棋缘那档，核心一段一直在）。 */
export function voiceStyle(kind: PluginTalkRequest["kind"], stage: number, room = LIMIT): string {
  const core = kind === "opening" || kind === "moment" ? CORE.short : CORE.long;
  const tone = TONE[toneOf(stage)];
  for (const v of [core + tone + TAIL, core + tone, core]) if (len(v) <= room) return v;
  return core;
}

/**
 * 给一句 talk 加上口气：style（情境那段）后面接口气，合起来不超过接口的 200 字——先缩口气，还放不下才截情境那段；
 * 开局、关键时刻把「一两句」收成「一句」、字数压到 VOICE_CHARS；退回的台词按棋缘换档（tierLine）。
 */
export function withVoice<T extends Omit<PluginTalkRequest, "onText">>(req: T, stage: number): T & { style: string; maxChars?: number } {
  const short = req.kind === "opening" || req.kind === "moment";
  let style = req.style ?? "";
  if (short) style = style.replace(/一两句/g, "一句");
  const voice = voiceStyle(req.kind, stage, LIMIT - len(style));
  style = [...style].slice(0, LIMIT - len(voice)).join("") + voice;
  const cap = req.kind === "opening" ? VOICE_CHARS.opening : req.kind === "moment" ? VOICE_CHARS.moment : null;
  const maxChars = cap ? Math.min(req.maxChars ?? 60, cap) : req.maxChars;
  const fb = req.fallback;
  const fallback = fb && "kind" in fb ? { ...fb, kind: tierLine(fb.kind, toneOf(stage)) } : fb;
  return { ...req, style, ...(maxChars !== undefined ? { maxChars } : {}), ...(fallback ? { fallback } : {}) };
}
