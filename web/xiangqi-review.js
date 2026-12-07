// @ts-check
// 象棋复盘（docs/xiangqi.md §3.4，X3）：转折点挑选、杀法回放、pv 摆出来、列表里那一行的字。页面和插件共用，纯函数。
// 转折点只用对局记录里存的数（每一步的局势分、损失）和规则查得出的（吃了什么、抽将、送子、杀形），所以一打开复盘就定了，
// 不等每一步的分析补算完；插件拿同一份记录再挑一遍，对得上才讲（和五子棋 src/review.ts 的 pointFits 一个意思）。

import { bestCapture, describeMove, mateShape, worth } from "./xiangqi-tactics.js";
import { CANNON, KNIGHT, Position, ROOK, toOf } from "./xiangqi-rules.js";
import { toChinese } from "./xiangqi-notation.js";

/** 转折点的种类：bad 你大错（朱红）、good 你好棋（石青）；mate 杀开始的那一步、check 抽将、take 吃大子、sac 弃子（灰）。 */
export const XQ_POINT_KINDS = ["bad", "good", "mate", "check", "take", "sac"];
/** 一局最多标几个（§3.4）。 */
export const XQ_MAX_POINTS = 8;
/** 你这一步损失这么多分以上是转折点（§3.4：≥ 150 分）。 */
export const XQ_BAD = 150;
/** 好棋：损失 ≤ 10 分、局势分涨了这么多（X2 的「好棋涨 15」）。 */
export const XQ_GOOD = 15;
/** 吃大子：净赚这么多分以上（车马炮）；弃子：净送这么多（和 buildPly 的 sac 一样）。 */
const TAKE = 300;
const SAC = 300;
/** 杀法回放最多摆几步（赢的一方的步数）。 */
const REPLAY_MAX = 7;

/** 第 k 步（从 0 数）以前的局面。 */
export function positionAt(startFen, moves, k) {
  const pos = new Position(startFen);
  for (const m of moves.slice(0, k)) pos.make(m);
  return pos;
}

/** 走之前对方要是能走，吃子最多净赚多少（同 xiangqi-analysis.js）。 */
function hangingBefore(pos) {
  if (pos.inCheck(pos.side)) return 0;
  const q = pos.copy();
  q.makeNull();
  return q.inCheck(q.side ^ 1) ? 0 : bestCapture(q).gain;
}

/**
 * 挑转折点。o：{ startFen, moves（ICCS 整数）, scores（第 k 步走完的局势分，主人看；没算是 null）, losses（第 k 步损失多少分，
 * 走的一方看；没算是 null）, you（主人的颜色 0 红 1 黑）}。回 [{ turn（第几步，从 1 起）, kind, weight }]，按步数排，最多 8 个。
 */
export function xqTurningPoints({ startFen, moves, scores, losses, you }) {
  const out = [];
  const pos = new Position(startFen);
  let herMate = false;
  let yourMate = false;
  for (let k = 0; k < moves.length; k++) {
    const m = moves[k];
    const by = pos.side === you ? "you" : "her";
    const score = scores[k] ?? null;
    const prev = k ? (scores[k - 1] ?? null) : 0;
    const loss = losses[k] ?? null;
    const d = describeMove(pos, m);
    const cap = d.captured ? worth(pos, toOf(m)) : 0;
    const before = hangingBefore(pos);
    const after = pos.copy();
    after.make(m);
    const over = !after.legalMoves().length;
    const hang = over ? 0 : bestCapture(after).gain;
    const net = cap - Math.max(0, hang - before);
    const cand = [];
    if (by === "you" && loss !== null && loss >= XQ_BAD) cand.push({ kind: "bad", weight: Math.min(1200, loss) });
    else if (by === "you" && loss !== null && loss <= 10 && score !== null && prev !== null && score - prev >= XQ_GOOD && score < 100)
      cand.push({ kind: "good", weight: (score - prev) * 8 });
    // 杀开始的那一步：局势分第一次到 ±100（她的、你的各一次）
    if (score !== null && score <= -100 && !herMate) {
      herMate = true;
      cand.push({ kind: "mate", weight: 900 });
    } else if (score !== null && score >= 100 && !yourMate) {
      yourMate = true;
      cand.push({ kind: "mate", weight: 700 });
    }
    if (d.labels.includes("discover")) cand.push({ kind: "check", weight: 500 });
    if ((d.captured === ROOK || d.captured === KNIGHT || d.captured === CANNON) && d.see >= TAKE) cand.push({ kind: "take", weight: 300 + Math.round(cap / 3) });
    // 弃子：胜负还没定、净送一个马炮以上，可分没掉（损失 ≤ 50）
    if (net <= -SAC && loss !== null && loss <= 50 && !over && prev !== null && Math.abs(prev) < 60) cand.push({ kind: "sac", weight: 350 });
    if (cand.length) {
      cand.sort((a, b) => b.weight - a.weight);
      out.push({ turn: k + 1, ...cand[0] });
    }
    pos.make(m);
  }
  return out
    .sort((a, b) => b.weight - a.weight)
    .slice(0, XQ_MAX_POINTS)
    .sort((a, b) => a.turn - b.turn);
}

/**
 * 杀法回放（§3.4）：一局是将死的，从赢的一方连着将军（或者叫杀以后一直有杀）那一步起摆到最后。
 * 回 { from（从第几步以后的局面摆，0 起）, to（一共几步）, shape（杀形，认不出是 null）, winner（颜色）}；不是将死回 null。
 */
export function mateReplay({ startFen, moves, scores = [], you = 0 }) {
  const n = moves.length;
  if (!n) return null;
  const end = positionAt(startFen, moves, n);
  if (end.legalMoves().length || !end.inCheck(end.side)) return null;
  const winner = end.side ^ 1;
  // 往回找：赢的一方的步一直是将军
  const checks = [];
  const pos = new Position(startFen);
  for (const m of moves) {
    pos.make(m);
    checks.push(pos.inCheck(pos.side));
  }
  let s = n - 1;
  let count = 1;
  while (s - 2 >= 0 && checks[s - 2] && count < REPLAY_MAX) {
    s -= 2;
    count++;
  }
  // 叫杀（不将军的一步）以后局势分一直是这一方有杀：从那一步摆
  const sign = winner === you ? 1 : -1;
  let j = n - 1;
  while (j - 1 >= 0 && scores[j - 1] != null && sign * scores[j - 1] >= 100) j--;
  if (j < s && n - j <= REPLAY_MAX * 2) {
    // 第 j 步是输的一方走的（走了以后被杀）：从它后面一步摆
    const mover = positionAt(startFen, moves, j).side;
    s = mover === winner ? j : j + 1;
  }
  return { from: s, to: n, shape: mateShape(end), winner };
}

/**
 * 把一串着法摆出来（pv、杀法回放）：从 pos 走完这几步的样子，落点标 1 2 3……（后来又走开的子不标）。
 * 回 { cells, ghosts: [{ s, n }], moves（走得通的那几步）}。
 */
export function lineGhosts(pos, line) {
  const p = pos.copy();
  const ghosts = [];
  const ok = [];
  for (const m of line) {
    if (!p.legalMoves().includes(m)) break;
    const from = m & 127;
    const to = toOf(m);
    for (let i = ghosts.length - 1; i >= 0; i--) if (ghosts[i].s === from || ghosts[i].s === to) ghosts.splice(i, 1);
    p.make(m);
    ok.push(m);
    ghosts.push({ s: to, n: ok.length });
  }
  return { cells: p.cells, ghosts, moves: ok };
}

/**
 * 一步步摆一串着法（复盘「该走的」、争一手罚你的那条线）：从 pos 走前 k 步，不改 pos。
 * 回 { cells（摆到第 k 步的样子）, marks: [{ s, n, cur, gone }], from（第 k 步的来处，没走成是 -1）, moves（走得通的那几步）}。
 * 每一步的号标在它的落点；一颗子再走时，它前一步的号留在走开的那一点上（gone：那里空了），看得出它先到过哪；
 * 落点上原来的号（被吃掉的子、或空点上留的号）换成这一步的。cur 是第 k 步（正摆的这一步）。
 * @param {Position} pos
 * @param {number[]} line
 * @param {number} k
 */
export function lineStepAt(pos, line, k) {
  const p = pos.copy();
  /** @type {{ s: number, n: number, cur: boolean, gone: boolean }[]} */
  const marks = [];
  const ok = [];
  let from = -1;
  for (const m of line.slice(0, Math.max(0, k))) {
    if (!p.legalMoves().includes(m)) break;
    const f = m & 127;
    const to = toOf(m);
    for (let i = marks.length - 1; i >= 0; i--) {
      if (marks[i].s === to) marks.splice(i, 1);
      else if (marks[i].s === f) marks[i].gone = true;
    }
    p.make(m);
    ok.push(m);
    from = f;
    marks.push({ s: to, n: ok.length, cur: false, gone: false });
  }
  if (marks.length) marks[marks.length - 1].cur = true;
  return { cells: p.cells, marks, from, moves: ok };
}

/** 一串着法的中文记谱（从 pos 走，不改 pos）。 */
export function lineText(pos, line) {
  const p = pos.copy();
  const out = [];
  for (const m of line) {
    if (!p.legalMoves().includes(m)) break;
    out.push(toChinese(p.cells, m));
    p.make(m);
  }
  return out;
}

const SHAPE = { knightCannon: "马后炮", doubleCannon: "重炮", smother: "闷宫", trough: "卧槽马", double: "双将" };
/** 杀形的名字（认不出写「将死」）。 */
export const shapeName = (shape) => SHAPE[shape] ?? "将死";

const ROLE = { [ROOK]: "车", [KNIGHT]: "马", [CANNON]: "炮" };

/**
 * 亏了多少，按子力说（以前写「亏 499 分」，人看不懂 499 是多少）。
 * 引擎的子力：车 900、炮 450、马 400、士象 200、兵 100（web/xiangqi-engine.js 的 VALUE）；loss 是引擎分，取最近的那一档。
 */
export function lossWords(loss) {
  const l = Math.max(0, Number(loss) || 0);
  if (l >= 1150) return "亏了一车还多";
  if (l >= 750) return "亏了差不多一个车";
  if (l >= 330) return "亏了差不多一个马（炮）";
  if (l >= 160) return "亏了差不多一个士（象）";
  if (l >= 70) return "亏了差不多一个兵";
  return "亏了一点";
}
/**
 * 转折点在列表里那一行：「第 19 步 车九平六 · 大错」「第 31 步她 马7进6 · 她有杀了」。
 * o：{ turn, text（记谱）, by, kind, loss, score, captured（兵种）, why（大错的原因）, mate（几步杀，主人看）}。
 */
export function xqPointLabel(o) {
  const head = `第 ${o.turn} 步${o.by === "her" ? "她" : ""} ${o.text}`;
  switch (o.kind) {
    case "bad": {
      const why = o.why === "allowMate" ? (o.mate < 0 ? `让她有 ${-o.mate} 步杀` : "让她有杀") : o.why === "missedMate" ? "错过了杀" : lossWords(o.loss);
      return `${head} · 大错（${why}）`;
    }
    case "good":
      return `${head} · 好棋`;
    case "mate":
      return `${head} · ${o.score >= 100 ? "你有杀了" : "她有杀了"}`;
    case "check":
      return `${head} · 抽将`;
    case "take":
      return `${head} · 吃${o.capName ?? ROLE[o.captured] ?? "子"}`;
    case "sac":
      return `${head} · 弃子`;
    default:
      return head;
  }
}

/** 列表里的点用哪种颜色（bad 朱红、good 石青，别的灰）。 */
export const dotClass = (kind) => (kind === "bad" || kind === "good" ? kind : "near");

const WORD = {
  mate: "将死",
  check: "将军",
  evade: "解将",
  discover: "抽将",
  fork: "捉双",
  chase: "捉子",
  threat: "叫杀",
  escape: "躲开",
  protect: "保子",
  center: "架中炮",
  rookOut: "出车",
  knightOut: "跳马",
  cross: "过河",
  quiet: "调整",
};
/**
 * 不是转折点的那一步（复盘里那一行）：「第 7 步 炮二平五 · 架中炮 · 好」「第 8 步她 马8进7 · 跳马」「第 19 步 车九平六 · 出车 · 亏了 80 分」。
 * o：{ turn, text, by, labels, capName（吃的子名）, loss, grade, mate（几步杀，主人看）}。
 */
export function xqPlyLine(o) {
  const what = o.labels
    .slice(0, 2)
    .map((l) => (l === "capture" ? `吃${o.capName ?? "子"}` : l === "trade" ? `兑${o.capName ?? "子"}` : WORD[l]))
    .filter(Boolean)
    .join("、");
  const head = `第 ${o.turn} 步${o.by === "her" ? "她" : ""} ${o.text}${what ? ` · ${what}` : ""}`;
  if (o.by === "her") return `${head}${o.mate < 0 ? ` · 她有 ${-o.mate} 步杀` : o.mate > 0 ? ` · 你有 ${o.mate} 步杀` : ""}`;
  if (o.loss === null || o.loss === undefined) return head;
  if (o.grade === "ok" || o.loss < 60) return `${head} · 好`;
  return `${head} · ${o.grade === "blunder" ? `大错（${lossWords(o.loss)}）` : lossWords(o.loss)}`;
}
