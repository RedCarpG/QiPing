// @ts-check
// 性子（docs/board-games/f4-design.md）：她下棋带点情绪。局势 → 情绪（temperOf，含迟滞）、在差不多好的几手里按情绪重排（temperPick）、落子节奏（paceOf）。
// 全是纯函数，不碰页面；页面和 bench/ 共用。梯子的深浅、漏看一点不动，性子只在「拿到之后」挑。
// 状态（迟滞、换了几次）由调用的人存着、每手传进来，函数不改传进来的东西。

import { DELTA } from "./mimic.js";
import { shapesAt } from "./gomoku-ai.js";
import { ROUGH, typeOf } from "./xiangqi-rules.js";

/** 情绪：得意、急、上头、沉；没有情绪叫「平」。 */
export const MOODS = ["得意", "急", "上头", "沉"];

/** 进入、退出的阈值（迟滞）；得意、上头一旦触发至少撑这么多手。 */
export const ENTER = 0.55;
export const EXIT = 0.35;
export const HOLD = { 得意: 3, 上头: 3, 急: 2 };
/** 强度封顶、低于这个当「平」。 */
export const S_CAP = 0.6;
export const S_FLOOR = 0.2;
/** 一局里换着法的次数上限、两次之间至少隔几手（她自己的手）；上头一局最多几次（次数按进入算，换着法也算）。 */
export const MAX_SWAPS = { gomoku: 4, xiangqi: 4, go: 3 };
export const GAP = 5;
export const MAX_HOT = 2;
/** Δ 放宽的系数（Δ = DELTA × (1 + K·s)）和各棋放宽的上限倍数。 */
export const DELTA_K = 1;
export const DELTA_MAX = { gomoku: 2, xiangqi: 2, go: 1.5 };
/** 局势阈值（百分尺度；围棋、象棋要按各自的尺度另给）。 */
export const LEAD = {
  gomoku: { high: 25, full: 70, swing: 50, bite: 40, drop: 10 },
  xiangqi: { high: 25, full: 70, swing: 50, bite: 40, drop: 10 },
  go: { high: 25, full: 70, swing: 50, bite: 40, drop: 10 },
};
/** 梯子最低一级、最高一级的克制度，中间按级序线性给。 */
export const R_BASE = { gomoku: [0.2, 0.85], xiangqi: [0.2, 0.85], go: [0.2, 0.85] };

/**
 * 每种情绪的表面偏好：feats → 分（越大越爱）。feats：{ heat: 0..1（这手做出的形有多凶）、act: "攻"|"守"|"平" }。
 * 得意另外爱「松」的（Δ 里分最低的），在 temperPick 里加。
 */
export const TEMPER_PREF = {
  得意: (f) => (f.act === "攻" ? 0.6 : 0) + 0.3 * f.heat,
  急: (f) => (f.act === "攻" ? 0.8 : f.act === "守" ? -0.4 : 0) + 0.5 * f.heat,
  上头: (f) => f.heat + (f.act === "攻" ? 0.3 : f.act === "守" ? -0.5 : 0),
  沉: () => 0,
};

/** 落子节奏：minMs 的倍数、犹豫的倍数（0 不犹豫；大于 1 前两个候选差得更多也犹豫）。三个 *-play.js 的 land 用 paceWait。 */
const PACE = {
  平: { mul: 1, doubt: 1 },
  得意: { mul: 0.7, doubt: 1 },
  急: { mul: 0.5, doubt: 0 },
  上头: { mul: 0.2, doubt: 0 },
  沉: { mul: 1.4, doubt: 1.5 },
};
export function paceOf(mood) {
  return PACE[mood] ?? PACE.平;
}

/** 沉的时候最多多想这么久（毫秒）。 */
export const SLOW_MAX = 1500;

/**
 * 她这一手要停够多久（毫秒，从开始想算起）：照情绪把 minMs 乘上 PACE 的倍数，不低于 floor（MIN_THINK_MS），最多多想 SLOW_MAX。
 * 快棋（blitz）只快不慢：钟本来就短，情绪不加长她想的时间。搜索本身不改，所以只动得了「搜完以后还要等多久」。
 */
export function paceWait(mood, minMs, floor, blitz = false) {
  const mul = paceOf(mood).mul;
  if (mul >= 1 && blitz) return minMs;
  return Math.max(floor, Math.min(minMs + SLOW_MAX, Math.round(minMs * mul)));
}

/** 设置「棋伴」里「性子」两档的说明（docs/wording.md「性子」）。 */
export const TEMPER_NOTE = {
  her: "随她：难度是棋逢对手时，她下棋带点脾气：领先了会松一口气，被追急了会赶，上头了先吃了再说。棋力还是你这一档的，只是下法像人。对局中修改，下一局生效。",
  calm: "收着：她只照你的水平下，不带情绪。对局中修改，下一局生效。",
};

/**
 * 神色小印（棋盘右边那一条上头，docs/board-games/f4-design.md §2.7、§6 的 B：同一枚方印，只变印法和墨色）。
 * ch 印上的字，say 悬停那一句；平不出印。
 */
export const TEMPER_STAMP = {
  得意: { ch: "得", say: "她松了一口气" },
  急: { ch: "急", say: "她有点急了" },
  上头: { ch: "冲", say: "她只看得见子了" },
  沉: { ch: "沉", say: "她沉得住气" },
};

const clamp = (x, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x));

/** 第 idx 级（共 count 级）的克制度。指点局、关主传 1（不带性子）由调用的人处理。 */
export function restraintOf(game, idx, count) {
  const [lo, hi] = R_BASE[game];
  return count > 1 ? lo + ((hi - lo) * idx) / (count - 1) : hi;
}

/**
 * 局势：pcts 是她视角的分（百分尺度），一个局面一个，最后一个是现在（轮到她）。
 * 倒数第二个是你刚走完她的那一手，倒数第三个是她上一手之前。
 * @returns {{ lead: number, swing: number, bite: boolean, tempo: number }}
 */
export function situationOf(game, pcts) {
  const T = LEAD[game];
  const n = pcts.length;
  const lead = pcts[n - 1] ?? 0;
  // 和她前两次落子前的局面比（取平均，一手的起落不算）
  const swing = n >= 5 ? lead - (pcts[n - 3] + pcts[n - 5]) / 2 : n >= 3 ? lead - pcts[n - 3] : 0;
  const bite = n >= 2 && Math.abs(lead - pcts[n - 2]) >= T.bite;
  // 你最近 3 手里有几手让她的分降了
  let tempo = 0;
  for (let k = n - 2, c = 0; k >= 0 && c < 3; k -= 2, c++) if (pcts[k + 1] - pcts[k] <= -T.drop) tempo++;
  return { lead, swing, bite, tempo };
}

/**
 * 一局开头的状态。
 * @returns {{ mood: string, held: number, hot: number, swaps: number, hotSwaps: number, lastSwap: number, leads: number[] }}
 */
export function freshState() {
  return { mood: "平", held: 0, hot: 0, swaps: 0, hotSwaps: 0, lastSwap: -99, leads: [] };
}

/**
 * 这一手她带着什么情绪。
 * ctx：{ game, nth（她的第几手，从 0）, pcts, r（克制度）, temperament = 0.5, base?: { k, w }（上一局带来的底色，w 随手数衰减） }
 * 回 { mood, s, impulse, state }；s 是强度（概率），平时 0。
 */
export function temperOf(ctx, prev = freshState()) {
  const { game, nth, r, temperament = 0.5, base } = ctx;
  const T = LEAD[game];
  const sit = situationOf(game, ctx.pcts);
  const leads = [...prev.leads, sit.lead].slice(-3);
  const imp = { 得意: 0, 急: 0, 上头: 0, 沉: 0 };
  // 得意：领先高且稳（连着几手），没在掉
  if (leads.length >= 3 && leads.every((x) => x >= T.high) && sit.swing >= 0) imp.得意 = clamp(0.55 + (0.45 * (sit.lead - T.high)) / (T.full - T.high));
  // 急：被追着（分在掉）或你连着压她
  imp.急 = Math.max(clamp(-sit.swing / T.swing), clamp(sit.tempo / 3 + (sit.swing < 0 ? 0.2 : 0)) * (sit.tempo >= 2 ? 1 : 0.6));
  // 沉：局面不上不下、她又克制、你在逼近她却不慌
  if (r >= 0.6 && sit.tempo >= 2 && Math.abs(sit.lead) < T.high) imp.沉 = 0.6;
  // 上头：刚出了大动静，而且本来就在急或得意上
  const up = Math.max(imp.得意, imp.急);
  if (sit.bite && up >= 0.25) imp.上头 = clamp(0.3 + up);
  if (base && base.k in imp) imp[base.k] = clamp(imp[base.k] + base.w);
  if (prev.hot >= MAX_HOT && prev.mood !== "上头") imp.上头 = 0;

  // 迟滞：在这个情绪里就等它掉到退出线以下（得意、上头至少撑 3 手、急至少撑 2 手）；不在就看谁过了进入线
  let mood = "平";
  const hold = prev.held < (HOLD[prev.mood] ?? 0);
  if (prev.mood !== "平" && (imp[prev.mood] >= EXIT || hold)) mood = prev.mood;
  else {
    let best = ENTER;
    for (const k of MOODS) if (imp[k] >= best) [mood, best] = [k, imp[k]];
  }
  const held = mood === prev.mood ? prev.held + 1 : 1;
  const hot = mood === "上头" && prev.mood !== "上头" ? prev.hot + 1 : prev.hot;
  const impulse = mood === "平" ? 0 : (mood === prev.mood ? Math.max(imp[mood], EXIT) : imp[mood]);
  const gain = 1 + (temperament - 0.5) * 0.8;
  let s = Math.min(S_CAP, impulse * (1 - r) * gain);
  // 强度也有迟滞：已经在这个情绪里的，掉到下限的 0.6 以下才算平（不然临界的一手一个情绪来回闪）
  if (mood !== "沉" && !(hold && mood === prev.mood) && s < (mood === prev.mood ? S_FLOOR * 0.6 : S_FLOOR)) mood = "平";
  if (mood === "平") s = 0;
  return { mood, s, impulse, state: { ...prev, mood, held: mood === "平" ? 0 : held, hot, leads } };
}

/** 五子棋：这手做出的形有多凶（0..1）+ 攻守，temperPick 的 featsOf 用。 */
export function gomokuSurface(cells, color, i, SIZE = 15) {
  const x = i % SIZE;
  const y = Math.floor(i / SIZE);
  const shapes = shapesAt(cells, x, y, color);
  const own = Math.max(...shapes);
  const other = Math.max(...shapesAt(cells, x, y, color === 1 ? 2 : 1));
  return { heat: clamp(own / 5), act: own === 0 && other === 0 ? "平" : own >= other ? "攻" : "守" };
}

/**
 * 象棋：这一步的表面。pos 是走之前的局面（轮到走的一方走 move）。
 * 吃子越大越凶（兵最小、车最大），将军再加一点；吃子或将军算攻，动一个正被捉的子算守。
 */
export function xiangqiSurface(pos, move) {
  const from = move & 127;
  const to = move >> 7;
  const side = pos.side;
  const taken = pos.cells[to];
  const q = pos.copy();
  q.make(move);
  const check = q.inCheck(q.side);
  const heat = clamp((taken ? 0.3 + (0.7 * (ROUGH[typeOf(taken)] ?? 0)) / 90 : 0) + (check ? 0.4 : 0));
  const hunted = !taken && !check && pos.attacked(from, side ^ 1);
  return { heat, act: taken || check ? "攻" : hunted ? "守" : "平" };
}

/**
 * 围棋：这一手的表面。board 是下之前的盘（go-rules 的 Board），cell 是下哪一点，color 是下的一方。
 * 提子、打吃越多越凶；提了子或把对方的块打成一口气算攻，救自己被打吃的块算守。
 */
export function goSurface(board, cell, color) {
  const p = board.pt(cell);
  if (cell < 0 || board.c[p] !== 0 || !board.legal(p, color)) return { heat: 0, act: "平" };
  const other = color === 1 ? 2 : 1;
  const ownAtari = new Set();
  for (const d of board.dirs) {
    const q = p + d;
    if (board.c[q] === color && board.liberties(board.head[q], 2) === 1) ownAtari.add(board.head[q]);
  }
  const t = board.clone();
  const captured = t.play(p, color);
  const seen = new Set();
  let ataris = 0;
  for (const d of t.dirs) {
    const q = p + d;
    if (t.c[q] !== other) continue;
    const h = t.head[q];
    if (seen.has(h)) continue;
    seen.add(h);
    if (t.liberties(h, 2) === 1) ataris++;
  }
  const saved = ownAtari.size > 0 && t.liberties(t.head[p], 2) > 1;
  const heat = clamp(0.45 * Math.min(captured, 3) + 0.35 * Math.min(ataris, 2));
  return { heat, act: captured || ataris ? "攻" : saved ? "守" : "平" };
}

/**
 * 在「和最好的差不超过 Δ」的几手里按情绪重排，挑最合当下脾气的。
 * cands：[{ move, score }]（分越大越好，同一种尺度，和 DELTA[game] 对得上）；engine：她本来要走的那一手；
 * temper：temperOf 回的 { mood, s }；st：temperOf 回的 state（带 swaps、lastSwap）；nth：她的第几手。
 * 赢定了（decisive）不换，得意也不放。回 { move, swapped, state }，state 里是更新过的换了几次。
 * @param {string} game
 * @param {{ mood: string, s: number, state: any, nth: number, cands: { move: any, score: number }[], engine: any, featsOf: (m: any) => any, decisive?: (top: number) => boolean, rng?: () => number }} o
 */
export function temperPick(game, { mood, s, state, nth, cands, engine, featsOf, decisive = () => false, rng = Math.random }) {
  const keep = { move: engine, swapped: false, state };
  if (!(s > 0) || !TEMPER_PREF[mood] || mood === "沉" || mood === "平" || !cands?.length) return keep;
  if (state.swaps >= (MAX_SWAPS[game] ?? 0) || nth - state.lastSwap < GAP) return keep;
  if (mood === "上头" && state.hotSwaps >= MAX_HOT) return keep;
  const top = Math.max(...cands.map((c) => c.score));
  const mine = cands.find((c) => c.move === engine);
  const delta = DELTA[game] * Math.min(1 + DELTA_K * s, DELTA_MAX[game] ?? 2);
  if (!mine || top - mine.score > delta || decisive(top)) return keep;
  if (rng() >= s) return keep;
  const pref = TEMPER_PREF[mood];
  const w = mood === "上头" ? 0 : 1 - s;
  const val = (c) => {
    const loose = mood === "得意" ? (0.4 * (top - c.score)) / delta : 0;
    return pref(featsOf(c.move)) + loose - w * ((top - c.score) / delta);
  };
  let best = mine;
  let bestVal = val(mine);
  for (const c of cands) {
    if (c.move === engine || top - c.score > delta) continue;
    const v = val(c);
    if (v > bestVal + 1e-9) [best, bestVal] = [c, v];
  }
  if (best === mine) return keep;
  return { move: best.move, swapped: true, state: { ...state, swaps: state.swaps + 1, lastSwap: nth, hotSwaps: state.hotSwaps + (mood === "上头" ? 1 : 0) } };
}
