// 象棋的关键时刻和轻重（docs/xiangqi.md §3.1）：插件每一步（双方都算）按自己重算的分析（web/xiangqi-analysis.js 的 buildPly）判一次，
// 满足一条就「值得说」，同一步只挑优先级最高的。叫不叫模型由主线按轻重、间隔、软上限定；这里只管写对 weight。
// 普通的将军不在这里（X1 的「将！」台词，xiangqi.ts）。阈值都在 XQ_MOMENT 一张表里（自对弈校准，结果在 docs/features.md）。纯函数。

import type { XqPly } from "../web/xiangqi-analysis.js";

export const XQ_MOMENT = {
  /** 第一次搜到她 ≤ 这么多步的杀。 */
  herMate: 9,
  /** 下之前你有 ≤ 这么多步的杀，这一步没走、杀也没了。 */
  missedMate: 7,
  /** 一来一回以后谁净赚了这么多分的子力（≥ 马炮）。 */
  bigCapture: 300,
  /** 局势分第一次到这里：她快输 / 快赢。 */
  losing: 80,
  winning: -80,
  /** 好棋：损失 ≤ 这么多分、是最好的一手…… */
  goodLoss: 20,
  /** ……而且局势分涨了这么多（或者解了杀、抽将、捉双）。设计 20，自对弈校准成 15（docs/features.md）。 */
  goodGain: 15,
  /** 一个来回局势分变了这么多：局面突变。设计 30，自对弈里每局才 0.5 次，校准成 20（每局约 1.6 次）。 */
  swing: 20,
  /** 前几回合（和开局库里的步）不算好棋、突变。 */
  quietRounds: 5,
  /** 进入残局：双方「车 = 2、马炮 = 1」合计 ≤ 这么多。 */
  endgame: 6,
  /** 上一句 must 说完不到这么多步，新的 must 降成 normal。 */
  mustGap: 2,
  /** 指导里一局最多拦几次。 */
  intercepts: 5,
} as const;

export type XqMomentId =
  | "her-mate"
  | "you-blunder"
  | "missed-mate"
  | "discover"
  | "capture-you"
  | "capture-her"
  | "sacrifice"
  | "threat"
  | "her-losing"
  | "her-winning"
  | "you-good"
  | "empty-cannon"
  | "trade"
  | "swing"
  | "endgame"
  /** 指导：你照她的提示走的好棋（老师的口气，不惊讶）。 */
  | "you-followed";

export interface XqMoment {
  id: XqMomentId;
  weight: "must" | "normal";
  /** 叫不了模型时说哪句台词（lines.ts 的 id）；没有就不说。 */
  line?: string;
  /** 台词的值。 */
  values?: Record<string, string | number>;
}

export interface XqMomentState {
  herMate: boolean;
  losing: boolean;
  winning: boolean;
  /** 她叫过杀了（叫杀两边各说一次；以前一局只说一次、不分谁叫的）。 */
  threat: boolean;
  /** 你叫过杀了。 */
  threatYou?: boolean;
  cannon: boolean;
  endgame: boolean;
  lastMust: { turn: number; done: boolean } | null;
}

export const freshXqMoments = (): XqMomentState => ({ herMate: false, losing: false, winning: false, threat: false, cannon: false, endgame: false, lastMust: null });

/** 判一步要的、规则那边的数（插件自己的局面算的）。 */
export interface XqMoveFacts {
  /** 第 k 步吃了什么（兵种，0 没吃）、值多少分：caps[k - 1]。 */
  caps: { role: number; worth: number; by: "you" | "her" }[];
  /** 这一步是开局库里的。 */
  book: boolean;
  /** 现在第几回合。 */
  round: number;
  /** 走了以后双方的「车 = 2、马炮 = 1」合计。 */
  majors: number;
  /** 指导局。 */
  guide?: boolean;
  /** 指导局里你最近一步（这一步是你的就是这一步）用了提示、推荐、威胁标记。 */
  aided?: boolean;
}

const ROLE_NAME: Record<number, string> = { 4: "马", 5: "车", 6: "炮" };
const LINE: Partial<Record<XqMomentId, string>> = {
  "her-mate": "xq-mate-her",
  "you-blunder": "you-blunder",
  "missed-mate": "xq-missed-mate",
  discover: "xq-discover",
  "capture-you": "xq-capture-you",
  "capture-her": "xq-capture-her",
  sacrifice: "xq-sacrifice",
  threat: "xq-threat",
  "her-losing": "losing",
  "her-winning": "winning",
  "you-good": "good",
  "empty-cannon": "xq-empty-cannon",
  trade: "xq-trade",
  endgame: "xq-endgame",
  "you-followed": "xq-followed",
};
const MUST: XqMomentId[] = ["her-mate", "you-blunder", "missed-mate", "discover", "her-losing", "her-winning"];

/** 一来一回（第 k − 1 步吃、第 k 步回）以后谁净赚了多少：正是主人赚。 */
export function netCapture(caps: XqMoveFacts["caps"], k: number): { net: number; roles: [number, number] } | null {
  const a = caps[k - 2];
  const b = caps[k - 1];
  if (!a || !a.role) return null;
  const sign = (c: { by: "you" | "her"; worth: number }) => (c.by === "you" ? c.worth : -c.worth);
  return { net: sign(a) + (b ? sign(b) : 0), roles: [a.role, b?.role ?? 0] };
}

/**
 * 这一步值不值得说。plies[k - 1] 是第 k 步（ply 是刚算完的这一步，也已经放进去了）。会改 state。
 */
export function judgeXq(ply: XqPly, plies: (XqPly | undefined)[], facts: XqMoveFacts, state: XqMomentState): XqMoment | null {
  const t = XQ_MOMENT;
  const k = ply.turn;
  const quiet = facts.book || facts.round <= t.quietRounds;
  const prev = plies[k - 2];
  let id: XqMomentId | null = null;
  let values: Record<string, string | number> | undefined;
  let heavy = false;
  const ex = netCapture(facts.caps, k);
  // 1. 她有杀（第一次）；你大错（损失大，或者让她有了杀）
  if (ply.by === "you" && ply.grade === "blunder" && ply.why !== "missedMate") {
    id = "you-blunder";
    if (ply.mate < 0) state.herMate = true;
  } else if (!state.herMate && ply.mate < 0 && -ply.mate <= t.herMate) {
    id = "her-mate";
    state.herMate = true;
    values = { steps: -ply.mate };
  }
  // 2. 你错过杀
  else if (ply.by === "you" && ply.mateBefore > 0 && ply.mateBefore <= t.missedMate && ply.mate <= 0 && !ply.over) id = "missed-mate";
  // 3. 抽将：上一步（同一方的）是抽将，这一步真吃到 ≥ 马炮
  else if (prev2(plies, k)?.labels.includes("discover") && (facts.caps[k - 1]?.worth ?? 0) >= 400) id = "discover";
  // 4. 吃大子（一来一回以后净赚 ≥ 300；兑子不算）
  else if (ex && Math.abs(ex.net) >= t.bigCapture) {
    const gainer = ex.net > 0 ? "you" : "her";
    id = gainer === "you" ? "capture-you" : "capture-her";
    const lost = facts.caps.slice(k - 2, k).find((c) => c && c.by === gainer && c.worth >= 400);
    values = { what: ROLE_NAME[lost?.role ?? 0] ?? "子" };
    heavy = lost?.role === 5;
  }
  // 5. 弃子
  else if (ply.sac) id = "sacrifice";
  // 6. 叫杀（两边各第一次）：她叫的提醒你小心，你叫的她得应
  else if (!(ply.by === "you" ? state.threatYou : state.threat) && ply.labels.includes("threat")) {
    id = "threat";
    if (ply.by === "you") state.threatYou = true;
    else state.threat = true;
  }
  // 7. 快输、快赢（第一次）
  else if (!state.losing && ply.score >= t.losing) {
    id = "her-losing";
    state.losing = true;
  } else if (!state.winning && ply.score <= t.winning) {
    id = "her-winning";
    state.winning = true;
  }
  // 8. 你好棋
  else if (
    !quiet &&
    ply.by === "you" &&
    ply.loss !== null &&
    ply.loss <= t.goodLoss &&
    ply.best[0]?.move === ply.move &&
    (ply.score - ply.before >= t.goodGain || (ply.mateBefore < 0 && ply.mate >= 0) || ply.labels.includes("discover") || ply.labels.includes("fork"))
  )
    id = "you-good";
  // 9. 空头炮：这局第一次有人摆成、对方下一步没解掉（在对方那一步判）
  else if (!state.cannon && prev && cannonBy(prev, prev.by) && cannonBy(ply, prev.by) && !cannonBy(prev2(plies, k) ?? null, prev.by)) {
    id = "empty-cannon";
    state.cannon = true;
  }
  // 10. 兑车
  else if (ex && ex.roles[0] === 5 && ex.roles[1] === 5) id = "trade";
  // 11. 局面突变
  else if (!quiet && prev2(plies, k) && Math.abs(ply.score - prev2(plies, k)!.score) >= t.swing) id = "swing";
  // 12. 进入残局（一局一次）
  else if (!state.endgame && facts.majors <= t.endgame) {
    id = "endgame";
    state.endgame = true;
  }
  if (!id) return null;
  // 指导局里靠提示、威胁标记拿到的好处是正常的：好棋换成老师的口气，突变、你吃大子、你抽将、你弃子不说
  if (facts.guide && facts.aided) {
    if (id === "you-good") id = "you-followed";
    else if (id === "swing" || id === "capture-you" || (ply.by === "you" && (id === "discover" || id === "sacrifice"))) return null;
  }
  if (id === "her-losing") state.losing = true;
  let weight: "must" | "normal" = MUST.includes(id) || heavy ? "must" : "normal";
  if (weight === "must") {
    const last = state.lastMust;
    if (last && (!last.done || k - last.turn < t.mustGap)) weight = "normal";
    else state.lastMust = { turn: k, done: false };
  }
  const line = momentLine(id, ply.by);
  return { id, weight, ...(line ? { line } : {}), ...(values ? { values } : {}) };
}

/** 叫杀、抽将、弃子两边都会有：退路台词按这一步是谁走的分开（「小心」是对你说的，只在她叫杀时用）。 */
export function momentLine(id: XqMomentId, by: "you" | "her"): string | undefined {
  if (by === "you") return id === "threat" ? "xq-threat-you" : id === "discover" ? "xq-discover-you" : LINE[id];
  return id === "sacrifice" ? "xq-sacrifice-her" : LINE[id];
}

/** 两步以前（同一方上一步）的分析。 */
function prev2(plies: (XqPly | undefined)[], k: number) {
  return plies[k - 3];
}

/** 这一步以后 by 一方摆着空头炮吗。 */
function cannonBy(ply: XqPly | null, by: "you" | "her") {
  return !!ply?.threats.some((t) => t.kind === "emptyCannon" && t.by === by);
}

/** 那一句 must 说完了（或者没说成）。 */
export function xqMustDone(state: XqMomentState, turn: number) {
  if (state.lastMust && state.lastMust.turn === turn) state.lastMust.done = true;
}
