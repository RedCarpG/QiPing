// 单独运行的「假模型」（只为演示、测试；地址里带 ?demo 才开，docs/standalone.md §20）：
// 给 cirra.games 补上 talk、talkLeft、talkLevel、setTalkLevel、setContext、onChat、onOpenRecord，
// talk 不联网，等一会儿（像模型在想）一段段吐出一句写好的假话，回 { status: "said" }。
// 这样网页版也走「叫模型」那一路：侧边栏先出「在想」、开局终局只说一句、棋缘不藏（有模型才开的那些都看得到）。
// 假话按 kind 挑，开头带「〔拟〕」（看得出不是台词也不是真模型）；ending 看 event 分输赢。
import type { PluginGameChat, PluginGameContext, PluginTalkKind, PluginTalkLeft, PluginTalkLevel, PluginTalkRequest, PluginTalkResult } from "cirra-plugins-kit/api";

export interface FakeTalkOptions {
  /** 等多久开始吐字（毫秒，默认 1200：模型一般 1–3 秒）。 */
  delay?: number;
  /** 每段之间隔多久（毫秒，默认 60）。 */
  step?: number;
  /** 挑哪一句（测试换成固定的）。 */
  rng?: () => number;
  setTimeout?: (fn: () => void, ms: number) => unknown;
  clearTimeout?: (h: unknown) => void;
}

export const FAKE_MARK = "〔拟〕";

const SAY: Record<PluginTalkKind, string[]> = {
  opening: ["来，这盘我先不让你。", "又来了？好，坐下。", "今天手感怎么样？让我看看。"],
  moment: ["哦？这手有点意思。", "啧，被你看出来了。", "这里……你确定？"],
  asked: ["你自己先想想，再问我。", "这步还行，别太得意。", "问得好，可我偏不全说。"],
  hint: ["看看那边，是不是空着一块。", "先挡，再想别的。"],
  review: ["这一手是转折，你回头看看。", "这里换一步，后面就不一样了。"],
  ending: ["好了，这盘算你的。下一盘我可不客气。", "赢了。别灰心，你中间那几手不错。", "和了？也行，改天再分高下。"],
};

/** ending 按 event 挑：主人赢、她赢、和。 */
function endingText(event: string, pick: (a: string[]) => string): string {
  if (/和棋|和了/.test(event)) return SAY.ending[2];
  // 先看她赢（「主人认输，她赢了」里也有「主人……赢」）
  if (/主人认输|超时|她.{0,3}(赢|胜)/.test(event)) return SAY.ending[1];
  if (/主人.{0,4}(赢|胜)|将死她|她认输/.test(event)) return SAY.ending[0];
  return pick(SAY.ending);
}

/** 这一句假话（带记号、照 maxChars 截）。 */
export function fakeText(req: Pick<PluginTalkRequest, "kind" | "event" | "maxChars">, rng: () => number = Math.random): string {
  const pick = (a: string[]) => a[Math.min(a.length - 1, Math.floor(rng() * a.length))];
  const body = req.kind === "ending" ? endingText(req.event ?? "", pick) : pick(SAY[req.kind] ?? SAY.moment);
  const text = FAKE_MARK + body;
  const max = req.maxChars ?? 60;
  return text.length > max ? text.slice(0, max) : text;
}

export function fakeTalk(o: FakeTalkOptions = {}) {
  const delay = o.delay ?? 1200;
  const step = o.step ?? 60;
  const rng = o.rng ?? Math.random;
  const later = o.setTimeout ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const cancelT = o.clearTimeout ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>));
  let level: PluginTalkLevel = "normal";
  let seq = 0;
  let said = 0;

  return {
    talk(req: PluginTalkRequest) {
      const text = fakeText(req, rng);
      let timer: unknown = null;
      let settle!: (r: PluginTalkResult) => void;
      const done = new Promise<PluginTalkResult>((r) => (settle = r));
      let over = false;
      const finish = (r: PluginTalkResult) => {
        if (over) return;
        over = true;
        settle(r);
      };
      // 两个字一段吐出来
      const chunks = text.match(/[\s\S]{1,2}/g) ?? [text];
      let i = 0;
      const next = () => {
        if (over) return;
        if (i < chunks.length) {
          req.onText?.(chunks[i++]);
          timer = later(next, step);
          return;
        }
        said++;
        finish({ status: "said", text });
      };
      timer = later(next, delay);
      return {
        id: `fake-${++seq}`,
        done,
        cancel() {
          if (timer !== null) cancelT(timer);
          finish({ status: "cancelled" });
        },
      };
    },
    talkLeft: (): PluginTalkLeft => ({ round: 8, day: Math.max(0, 100 - said), dayMax: 100, low: said > 80, ready: true, level }),
    talkLevel: () => level,
    setTalkLevel: (l: PluginTalkLevel) => void (level = l),
    setContext: (_c: PluginGameContext | null) => {},
    onChat: (_fn: (e: PluginGameChat) => void) => () => {},
    onOpenRecord: (_fn: (id: string) => void) => () => {},
  };
}
