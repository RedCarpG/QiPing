// 她解说的时机（解说不能落在棋后面：棋已经下到后面了还在讲之前的，就显得延迟，docs/minigames-ai.md §2.4b）：
// 每一局只留最新的一句（新的顶掉还没冒出来的旧的）、过了两手还没冒出来的撤掉、分析回来晚了（局面已经过了）的不说、
// 你下得快时少说（normal 不叫，must 直接说台词，不等模型）。
// 主线的模型话是整句生成完才冒桌面气泡、念（cirra-deskpet sidecar/src/minigames/talk.ts），所以「出了字」「done 回来了」
// 都还不等于上了桌面。撤一句只管 cancel()：没说完的，主线停掉那次生成；说完了还排在桌面上的，主线撤回那个气泡；
// 已经冒出来的，主线不动。插件不知道哪句冒出来了，所以说完的也一直记着，到过时、被顶掉时照样撤。
// 纯函数 + 一个小记录；时间由调用的人给（测试用假时钟）。

/** 一句可能还没冒出来的（talk 的 handle 加上它说的是哪一手、什么分量）。 */
export interface TalkMark {
  cancel(): void;
  /** 说的是第几手（手数、象棋的步数，和 turnNow 同一个数法）。 */
  turn: number;
  kind: "opening" | "moment";
  weight: "must" | "normal";
  /** done 回来了（可能还排在桌面上）。 */
  done?: boolean;
}

/** 一局下完以后交给主线、问她时用的局面：一行（桌宠输入框）、全文（写明已经结束、谁赢、怎么结束的）。 */
export interface EndedCtx {
  line: string;
  full: string;
}

/** 一局里管解说时机的那点状态（Live、GoLive、XqLive 各带一份）。 */
export interface TalkPace {
  /** 终局以后的局面（没下完是空的）：问她时用它，不用下着时的那份。 */
  ended?: EndedCtx;
  /** 最新的那一句（同时只留一句；说完了也留着，可能还没冒出来）。 */
  pending: TalkMark | null;
  /** 你最近几手是什么时候下的（毫秒，判「下得快」；没下过是空的）。 */
  yours?: number[];
  /** 最近一次走完马上说的台词（象棋将军、被将，围棋吃子）是第几手：这一手的关键时刻不再说（一个时刻只说一句）。 */
  lineAt?: number;
}

export const TALK_PACE = {
  /** 说的那一手过去几手还没冒出来就撤：关键时刻 2（隔着她回的一手还算，你再下一手就过时了），开局 4。 */
  stale: { moment: 2, opening: 4 },
  /** 下得快：你最近 run 次两手之间都在 min 到 ms 毫秒之间（不到 min 的不是人在下，是页面一口气补的局面：封盘接着下、换一手）。 */
  fast: { ms: 4000, min: 300, run: 2 },
} as const;

export const emptyPace = (): TalkPace => ({ pending: null, yours: [] });

/** 撤掉记着的那一句（悔棋、一局完了、换局）。 */
export function dropTalk(p: TalkPace | null | undefined): void {
  const m = p?.pending;
  if (!m) return;
  p!.pending = null;
  m.cancel();
}

/** 局面走到 turnNow 了：说的那一手已经过去 stale 手的撤掉（冒出来了的，主线当没事）。回撤了没有。 */
export function dropStale(p: TalkPace | null | undefined, turnNow: number): boolean {
  const m = p?.pending;
  if (!m || turnNow - m.turn < TALK_PACE.stale[m.kind]) return false;
  dropTalk(p);
  return true;
}

/** 你下了一手（记时间，判下得快）。 */
export function noteYourMove(p: TalkPace, at: number): void {
  const t = (p.yours ??= []);
  t.push(at);
  if (t.length > TALK_PACE.fast.run + 1) t.splice(0, t.length - TALK_PACE.fast.run - 1);
}

/** 你最近是不是下得快（最近 run 次间隔都在 min 到 ms 之间）。 */
export function playingFast(p: TalkPace): boolean {
  const { ms, min, run } = TALK_PACE.fast;
  const t = p.yours ?? [];
  if (t.length < run + 1) return false;
  for (let k = t.length - run; k < t.length; k++) {
    const gap = t[k] - t[k - 1];
    if (gap >= ms || gap < min) return false;
  }
  return true;
}

/**
 * 一个关键时刻值得说：怎么说。
 * - skip：不说（分析回来晚了，局面已经过了；或者你下得快、这句不要紧；或者前一句要紧的还没说完）。
 * - line：直接说台词（你下得快，要紧的那句不等模型）。
 * - model：叫模型（旧的那句先撤掉，见 begin）。
 */
export function planMoment(p: TalkPace, m: { weight: "must" | "normal"; turn: number }, turnNow: number): "skip" | "line" | "model" {
  if (turnNow - m.turn >= TALK_PACE.stale.moment) return "skip";
  if (playingFast(p)) return m.weight === "must" ? "line" : "skip";
  // 要紧的那句（大错、快赢快输）还在生成：不拿一句不要紧的顶掉它
  const old = p.pending;
  if (old && !old.done && old.kind === "moment" && old.weight === "must" && m.weight === "normal" && turnNow - old.turn < TALK_PACE.stale.moment) return "skip";
  return "model";
}

/** 新的一句要叫了：先撤掉旧的（同时只留最新的一句），再记下这一句。 */
export function begin(p: TalkPace, mark: TalkMark): void {
  if (p.pending && p.pending !== mark) dropTalk(p);
  p.pending = mark;
}

/** 这一句说完了（done 回来了）：记一笔，不清掉（桌面上可能还排着）。 */
export function finish(mark: TalkMark): void {
  mark.done = true;
}
