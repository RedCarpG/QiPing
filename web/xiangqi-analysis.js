// @ts-check
// 象棋给她说话、指导用的分析（docs/xiangqi.md §2.4）：局势分、这一步损失多少和档、推荐着和标签、威胁、几步杀。
// 引擎（xiangqi-engine.js）给每个局面「算出来的数」（raw：分、几步杀、根上算准了的几个候选）；buildPly 把一步前后两个局面的 raw
// 和规则查出来的那些（xiangqi-tactics.js）拼成一步的分析——只有数和枚举，拼字在插件（src/xiangqi-talk-text.ts）。
// 页面用它画指导、形势块；插件拿页面报的 raw 按自己的局面重算一遍（标签、威胁不信页面的）。不碰 DOM。

import { MATE, Search } from "./xiangqi-engine.js";
import { Position } from "./xiangqi-rules.js";
import { bestCapture, describeMove, threatsOf, worth } from "./xiangqi-tactics.js";

/**
 * 搜索的分换成局势分的尺度：局势分 = 100 × tanh(分 / SCALE)。设计先取 400，X2 用自对弈校准（bench/xiangqi-calibrate.mjs，结果在 README）。
 */
export const SCALE = 400;

/** 档（分，从走的一方看）：< slack 没问题；slack–blunder 亏了；≥ blunder 大错。 */
export const LOSS = { slack: 60, blunder: 250 };
/** 推荐着：和最好的差这么多以内（最多 3 个）。 */
export const NEAR = 60;
/** 只报几步以内的杀。 */
export const MATE_MAX = 9;
/** 分析一个局面用多久、根上留多大的余地（这么多以内的候选分都算准）。 */
export const ANALYSIS_MS = 600;
export const ROOT_MARGIN = 260;

/** 局势分（−100–100，±100 只给搜到的杀）。cp 从哪方看，局势分就从哪方看。 */
export function toPct(cp, mate = 0, scale = SCALE) {
  if (mate > 0 || cp >= MATE - 200) return 100;
  if (mate < 0 || cp <= -(MATE - 200)) return -100;
  return Math.max(-99, Math.min(99, Math.round(100 * Math.tanh(cp / scale))));
}

export function grade(loss) {
  return loss >= LOSS.blunder ? "blunder" : loss >= LOSS.slack ? "slack" : "ok";
}

/** 搜索结果 → raw（从轮到的一方看）：分（最好的一手，最后两层的平均）、几步杀、层数、根上算准了的候选（最多 5 个，好的在前）。 */
export function toRaw(result) {
  if (!result || result.move < 0) return { score: -MATE, mate: 0, depth: 0, best: [], over: true };
  const list = (result.scores?.length ? result.scores : [{ move: result.move, score: result.score, avg: result.score }])
    .map((e) => ({ move: e.move, score: e.avg ?? e.score }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
  // 主变（X3 复盘摆出来）：只在它的第一步就是最好的那一手时留着（根上留了余地，排第一的可能不是搜索最后挑的那一手）
  const pv = Array.isArray(result.pv) && result.pv[0] === list[0]?.move ? result.pv.slice(0, 8) : list[0] ? [list[0].move] : [];
  return { score: list[0]?.score ?? result.score, mate: result.mate, depth: result.depth, best: list, pv };
}

/**
 * 一个局面的分析（切片跑：step / run，和 Search 一样）。input 和 Search 一样（Game 或者 { startFen, moves, legalMoves }）。
 * best 是 raw。
 */
export class Analysis {
  constructor(input, opts = {}) {
    this.s = new Search(input, "hard", {
      book: false,
      rng: () => 0,
      rootMargin: opts.margin ?? ROOT_MARGIN,
      budgetMs: opts.budgetMs ?? ANALYSIS_MS,
      ...(opts.maxDepth ? { maxDepth: opts.maxDepth } : {}),
      ...(opts.exact ? { exact: opts.exact } : {}),
      ...(opts.now ? { now: opts.now } : {}),
    });
    this.done = false;
    this.best = null;
  }

  step(sliceMs = 12) {
    if (this.done) return true;
    if (this.s.step(sliceMs)) {
      this.done = true;
      this.best = toRaw(this.s.best);
    }
    return this.done;
  }

  run() {
    while (!this.step(1e9));
    return this.best;
  }
}

const clampCp = (v) => Math.max(-2500, Math.min(2500, v));
/** 弃子：走之前双方差不到这么多分（胜负还没定）才算。 */
const SAC_OPEN = 600;
/** 「赢定了」的分（有杀时算损失用）。 */
const WON = 1000;
const mateOf = (raw) => (raw && Math.abs(raw.mate) <= MATE_MAX ? raw.mate : 0);

/** 威胁里的颜色换成谁的。 */
const whose = (color, you) => (color === you ? "you" : "her");

/**
 * 一步的分析。pos 是走之前的局面（不改它）；before / after 是走之前、走了以后那两个局面的 raw（after 可以是 null：走完一局就完了、
 * 或者还没算）；you 是主人的颜色。回的都是数和枚举（拼字在插件）：
 * before / score 局势分（主人看）、loss 损失（分，走的一方看；算不出是 null）、grade 档、why 大错的原因、
 * best 走之前给走的一方的推荐（≤ 3，带标签）、next 走了以后给该走的一方的推荐、labels 这一步的标签、
 * mate / mateBefore 几步杀（主人看：正是主人有杀，负是她有杀）、hang 走了以后对方吃子能净赚多少、net 这一步吃到的减 hang、
 * sac 弃子（net ≤ −300 而分没掉）、threats 走了以后的威胁；line 走之前的主变（最好的一手起，复盘摆出来）、lineNext 走了以后的主变。
 */
export function buildPly({ pos, move, by, turn, before, after, you, scale = SCALE }) {
  const mover = pos.side;
  const sign = mover === you ? 1 : -1;
  const desc = describeMove(pos, move);
  const p = pos.copy();
  p.make(move);
  const over = !p.legalMoves().length;
  // 局势分（主人看）
  const beforePct = before ? sign * toPct(before.score, mateOf(before), scale) : 0;
  let scorePct;
  if (over) scorePct = sign * 100;
  else scorePct = after ? -sign * toPct(after.score, mateOf(after), scale) : beforePct;
  // 几步杀（主人看）
  const mateBefore = sign * mateOf(before);
  const mateAfter = over ? 0 : -sign * mateOf(after);
  // 损失：根上这一手的分；不在算准的候选里就用走了以后那个局面的分
  let loss = null;
  if (before) {
    const top = before.best[0]?.score ?? before.score;
    const listed = before.best.find((e) => e.move === move);
    const mine = listed ? listed.score : over ? MATE : after ? -after.score : null;
    const moverMateBefore = mateOf(before);
    const moverMateAfter = over ? 1 : after ? -mateOf(after) : 0;
    if (moverMateBefore > 0 && moverMateAfter > 0) loss = 0;
    else if (moverMateBefore < 0) loss = 0;
    // 下之前有杀、走了以后分析没再看到杀：还大优（≥ WON）就不算亏（杀长了一点、或者换了一条路），否则照「赢定了」那个分算
    else if (moverMateBefore > 0 && mine !== null) loss = Math.max(0, WON - clampCp(mine));
    else if (mine !== null) loss = Math.max(0, clampCp(top) - clampCp(mine));
  }
  const oppMate = over || !after ? 0 : mateOf(after); // 对方（该走的）有几步杀
  let why = "";
  let g = loss === null ? "ok" : grade(loss);
  if (before && oppMate > 0 && mateOf(before) >= 0) {
    g = "blunder";
    why = "allowMate";
  } else if (before && mateOf(before) > 0 && mateOf(before) <= 7 && !over && !(after && after.mate < 0) && (loss ?? 0) >= LOSS.slack) {
    g = "blunder";
    why = "missedMate";
  } else if (g === "blunder") why = "loss";
  // 走了以后对方吃子最多净赚多少（hang）；走之前（对方要是能接着走）本来就能赚多少（已经挂着的子不算这一步送的）；
  // net：这一步吃到的减去新送的（≤ −300 是送了一个马炮以上）
  const hang = over ? 0 : bestCapture(p).gain;
  const net = (desc.captured ? worth(pos, move >> 7) : 0) - Math.max(0, hang - hangingBefore(pos));
  // 弃子只在胜负还没定的局面里算（被杀着、或者已经大优时「送」子不稀奇）
  const sac = net <= -300 && loss !== null && loss <= 50 && !over && !!before && mateOf(before) === 0 && Math.abs(before.score) < SAC_OPEN;
  const pick = (raw, at) => {
    if (!raw?.best?.length) return [];
    const top = raw.best[0].score;
    return raw.best
      .filter((e, k) => k === 0 || e.score >= top - NEAR)
      .slice(0, 3)
      .map((e) => ({ move: e.move, labels: describeMove(at, e.move).labels }));
  };
  const threats = over ? [] : threatsOf(p).map((t) => ({ kind: t.kind, by: whose(t.by, you), at: t.at }));
  return {
    turn,
    move,
    by,
    before: beforePct,
    score: scorePct,
    loss,
    grade: g,
    why,
    best: pick(before, pos),
    next: over ? [] : pick(after, p),
    labels: desc.labels,
    captured: desc.captured,
    targets: desc.targets,
    shape: desc.shape,
    mate: mateAfter,
    mateBefore,
    hang,
    net,
    sac,
    over,
    threats,
    depth: Math.min(before?.depth ?? 0, after?.depth ?? 99),
    line: before?.pv?.length ? [...before.pv] : [],
    lineNext: over || !after?.pv?.length ? [] : [...after.pv],
  };
}

/** 走之前对方要是能走，吃子最多净赚多少（走的一方被将军时没法「空走」，算 0）。 */
function hangingBefore(pos) {
  if (pos.inCheck(pos.side)) return 0;
  const q = pos.copy();
  q.makeNull();
  const g = q.inCheck(q.side ^ 1) ? 0 : bestCapture(q).gain;
  return g;
}

/**
 * 指导里拦不拦（§3.2）：损失 ≥ 200；走了以后她有 ≤ 7 步的杀；白丢车马炮（对方吃子净赚 ≥ 300 而且分也掉了）；你有 ≤ 5 步的杀却没走。
 * 开局库里的步由页面另外放过。
 */
export const INTERCEPT = { loss: 200, mate: 7, hang: 300, hangLoss: 120, missed: 5 };
export function shouldIntercept(ply) {
  if (ply.over) return false;
  if ((ply.loss ?? 0) >= INTERCEPT.loss) return true;
  if (ply.mate < 0 && -ply.mate <= INTERCEPT.mate && ply.mateBefore >= 0) return true;
  if (ply.net <= -INTERCEPT.hang && (ply.loss ?? 0) >= INTERCEPT.hangLoss) return true;
  if (ply.mateBefore > 0 && ply.mateBefore <= INTERCEPT.missed && ply.mate <= 0) return true;
  return false;
}

/** 开局局面 + 着法摆出第 k 步以前的局面（插件、复盘用）。 */
export function positionAt(startFen, moves, k) {
  const pos = new Position(startFen);
  for (const m of moves.slice(0, k)) pos.make(m);
  return pos;
}
