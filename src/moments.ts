// 关键时刻和轻重（docs/minigames-ai.md §3.3）：算法每一手算一次，满足一条就「值得说」，同一手只挑优先级最高的一条。
// 叫不叫模型由主线按轻重、间隔、软上限定（§2.3）；这里只管写对 weight 和 turn。阈值都在 THRESHOLDS 一个表里。

import { STRONG_LABELS, type Ply } from "./plies.js";

export const THRESHOLDS = {
  /** 你这手差这么多算大错（也是指导里「确定吗？」拦一下的线）。 */
  blunder: 35,
  /** 局势分第一次到这里：她快输了。 */
  losing: 80,
  /** 局势分第一次到这里：她快赢了。 */
  winning: -80,
  /** 好棋：这手差不超过这么多…… */
  goodDiff: 3,
  /** ……而且局势分涨了这么多（或者成了活四、四三、双活三）。 */
  goodGain: 25,
  /** 一个来回局势分变了这么多：局势突变。 */
  swing: 30,
  /** 前几手不算好棋、突变。 */
  quietTurns: 4,
  /** 上一句 must 说完不到这么多手，新的 must 降成 normal。 */
  mustGap: 2,
  /** 指导里一局最多拦几次。 */
  intercepts: 5,
} as const;

/** you-followed：指导局里用了帮助下出的好棋（老师的口气，不惊讶；docs/board-games/coaching.md §3.9）。 */
export type MomentId = "you-blunder" | "her-losing" | "her-winning" | "you-good" | "you-followed" | "swing";

export interface Moment {
  id: MomentId;
  weight: "must" | "normal";
  /** 叫不了模型时说哪句台词（lines.ts 的 id）；没有就不说。 */
  line?: string;
}

/** 一局里攒着的（快输、快赢只说第一次；上一句 must 在第几手、说完没有）。 */
export interface MomentState {
  losing: boolean;
  winning: boolean;
  lastMust: { turn: number; done: boolean } | null;
}

export const freshMoments = (): MomentState => ({ losing: false, winning: false, lastMust: null });

const LINE: Record<MomentId, string | undefined> = {
  "you-blunder": "you-blunder",
  "her-losing": "losing",
  "her-winning": "winning",
  "you-good": "good",
  "you-followed": "followed",
  swing: undefined,
};

/** 指导局、你最近一手（这一手是你的就是这一手）用没用帮助。 */
export interface GuideFacts {
  guide?: boolean;
  aided?: boolean;
}

/**
 * 这一手值不值得说。plies[k - 1] 是第 k 手的分析；ply 是刚算完的这一手。会改 state（快输快赢记下来、上一句 must）。
 */
export function judge(ply: Ply, plies: (Ply | undefined)[], state: MomentState, facts: GuideFacts = {}): Moment | null {
  const t = THRESHOLDS;
  const early = ply.turn <= t.quietTurns;
  let id: MomentId | null = null;
  if (ply.by === "you" && ((ply.diff ?? 0) >= t.blunder || (ply.score <= -100 && ply.before > -100))) id = "you-blunder";
  else if (!state.losing && ((ply.by === "her" && ply.note === "lose") || ply.score >= t.losing)) id = "her-losing";
  else if (!state.winning && ((ply.by === "her" && ply.note === "win") || ply.score <= t.winning)) id = "her-winning";
  else if (!early && ply.by === "you" && (ply.diff ?? 99) <= t.goodDiff && (ply.score - ply.before >= t.goodGain || STRONG_LABELS.includes(ply.label)))
    id = "you-good";
  else if (!early && ply.by === "her") {
    const prev = plies[ply.turn - 3];
    if (prev && Math.abs(ply.score - prev.score) >= t.swing) id = "swing";
  }
  if (!id) return null;
  // 指导局里靠提示、拦、威胁点拿到的好处是正常的：好棋换成老师的口气，局势突变不说
  if (facts.guide && facts.aided) {
    if (id === "you-good") id = "you-followed";
    else if (id === "swing") return null;
  }
  if (id === "her-losing") state.losing = true;
  if (id === "her-winning") state.winning = true;
  let weight: "must" | "normal" = id === "you-good" || id === "you-followed" || id === "swing" ? "normal" : "must";
  // must 也别连着来：上一句 must 还没说完、或者说完不到 2 手，降成 normal（交给主线的间隔）
  if (weight === "must") {
    const last = state.lastMust;
    if (last && (!last.done || ply.turn - last.turn < t.mustGap)) weight = "normal";
    else state.lastMust = { turn: ply.turn, done: false };
  }
  return { id, weight, ...(LINE[id] ? { line: LINE[id] } : {}) };
}

/** 那一句 must 说完了（或者没说成）。 */
export function mustDone(state: MomentState, turn: number) {
  if (state.lastMust && state.lastMust.turn === turn) state.lastMust.done = true;
}
