// @ts-check
// 棋风学你（docs/board-games/bond.md §3.3）：你的样子（几样落子习惯的分布）、在「和最好的差不超过 Δ」的几步里挑最像你的。
// 页面和插件共用：插件从对局记录算「你的样子」（profileOf）推给页面；页面在她落子时照这个挑（pickLike）。
// 只在差不多好的几步里换：她本来那一步就差得多（梯子上故意漏看的）、局面已经分出胜负的，一律不碰——学你只改样子，不让她变弱也不让她变强。

import { DIRS, EMPTY, SIZE } from "./gomoku-rules.js";
import { pointScore, shapesAt } from "./gomoku-ai.js";
import { Position, START_FEN, fromOf, rankOf, toOf } from "./xiangqi-rules.js";
import { Game as GoGame } from "./go-rules.js";

/** 差多少以内算「差不多好」：五子棋局势分 3 分、象棋 30 分（引擎的分，「没问题」的一半）、围棋胜率 2%。 */
export const DELTA = { gomoku: 3, xiangqi: 30, go: 0.02 };
/** 阶段（初识 … 知己）→ 多大比例的步用这个挑法；镜子局 100%。 */
export const RATE = [0, 0.2, 0.4, 0.7, 0.7];
/** 至少这么多局、这么多手你的样子才作数。 */
export const MIN_GAMES = 3;
export const MIN_MOVES = 15;
/** 你的样子最多看最近这么多局。 */
export const KEEP = 20;

// ── 五子棋 ─────────────────────────────

const SIDE = (x, y) => {
  if (!x && !y) return "中";
  const v = y < 0 ? "上" : y > 0 ? "下" : "";
  const h = x < 0 ? "左" : x > 0 ? "右" : "";
  return h + v || "中";
};

/** 五子棋：color 下在 i（cells 还没放这一子）；nth 是这一方的第几手（从 0 起）。 */
export function gomokuFeatures(cells, color, i, nth) {
  const x = i % SIZE;
  const y = Math.floor(i / SIZE);
  const other = color === 1 ? 2 : 1;
  const f = {};
  if (nth < 3) {
    const r = Math.max(Math.abs(x - 7), Math.abs(y - 7));
    f.ring = r >= 3 ? "3+" : String(r);
    f.side = SIDE(x - 7, y - 7);
  }
  const own = pointScore(cells, x, y, color);
  const opp = pointScore(cells, x, y, other);
  f.act = !own && !opp ? "平" : own >= opp ? "攻" : "守";
  const shapes = shapesAt(cells, x, y, color);
  let best = -1;
  let dir = "-";
  shapes.forEach((s, d) => {
    if (s >= 2 && s > best) {
      best = s;
      dir = String(d);
    }
  });
  f.dir = dir;
  let touch = false;
  for (const [dx, dy] of [...DIRS, ...DIRS.map(([a, b]) => [-a, -b])]) {
    const cx = x + dx;
    const cy = y + dy;
    if (cx >= 0 && cy >= 0 && cx < SIZE && cy < SIZE && cells[cy * SIZE + cx] === other) touch = true;
  }
  f.touch = touch ? "贴" : "离";
  return f;
}

// ── 象棋 ─────────────────────────────

/** 象棋：pos 是走之前的局面（轮到走的一方走 move）；nth 是这一方的第几步。 */
export function xiangqiFeatures(pos, move, nth) {
  const from = fromOf(move);
  const to = toOf(move);
  const role = String(pos.roleAt(from));
  const f = { piece: role, cap: pos.cells[to] ? "吃" : "走" };
  if (nth < 6) f.open = role;
  const dr = (rankOf(to) - rankOf(from)) * (pos.side === 0 ? 1 : -1);
  f.fwd = dr > 0 ? "进" : dr < 0 ? "退" : "平";
  return f;
}

// ── 围棋 ─────────────────────────────

/** 围棋角上那一点是哪种（三三、星、小目……）；天元、边、腹。 */
export function goPoint(n, cell) {
  const x = cell % n;
  const y = Math.floor(cell / n);
  const c = (n - 1) / 2;
  if (x === c && y === c) return "天元";
  const a = Math.min(x, n - 1 - x) + 1;
  const b = Math.min(y, n - 1 - y) + 1;
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  const name = { "3-3": "三三", "3-4": "小目", "4-4": "星", "3-5": "目外", "4-5": "高目" }[`${lo}-${hi}`];
  if (name && n >= 13) return name;
  // 9 路：三三、小目、星（4-4）照样叫，别的按高低
  if (name && n === 9 && hi <= 4) return name;
  return lo <= 2 ? "边" : "腹";
}

/** 围棋：cells 是下之前的盘（0 空、1 黑、2 白），color 下在 cell；nth 是这一方的第几手。 */
export function goFeatures(cells, n, color, cell, nth) {
  if (cell < 0) return {};
  const x = cell % n;
  const y = Math.floor(cell / n);
  const h = Math.min(x, y, n - 1 - x, n - 1 - y) + 1;
  const f = { line: h >= 5 ? "5+" : String(h) };
  const other = color === 1 ? 2 : 1;
  let touch = false;
  for (const [dx, dy] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]) {
    const cx = x + dx;
    const cy = y + dy;
    if (cx >= 0 && cy >= 0 && cx < n && cy < n && cells[cy * n + cx] === other) touch = true;
  }
  f.touch = touch ? "贴" : "离";
  if (nth < 4) f.open = goPoint(n, cell);
  return f;
}

// ── 你的样子 ─────────────────────────────

/** 一局里你那一方每一手的特征。g：{ you, moves, size?, fen?, handicap? }（对局记录的 meta + 着法）。 */
export function yourFeatures(game, g) {
  const out = [];
  if (game === "gomoku") {
    const cells = new Int8Array(SIZE * SIZE);
    const you = g.you === "white" ? 2 : 1;
    let nth = 0;
    g.moves.forEach((i, k) => {
      const color = k % 2 === 0 ? 1 : 2;
      if (i < 0 || i >= cells.length || cells[i] !== EMPTY) return;
      if (color === you) out.push(gomokuFeatures(cells, color, i, nth++));
      cells[i] = color;
    });
  } else if (game === "xiangqi") {
    let pos;
    try {
      pos = new Position(g.fen || START_FEN);
    } catch {
      return out;
    }
    const you = g.you === "black" ? 1 : 0;
    let nth = 0;
    for (const m of g.moves) {
      if (pos.side === you) out.push(xiangqiFeatures(pos, m, nth++));
      if (!pos.cells[fromOf(m)]) break;
      pos.make(m);
    }
  } else {
    const n = g.size || 9;
    const game_ = new GoGame({ size: n, handicap: g.handicap || 0 });
    const you = g.you === "white" ? 2 : 1;
    let nth = 0;
    for (const c of g.moves) {
      const color = game_.turn;
      if (color === you && c >= 0) out.push(goFeatures(game_.cells, n, color, c, nth++));
      if (!game_.play(c)) break;
    }
  }
  return out;
}

/**
 * 从最近几局算「你的样子」：每样特征各个取值出现的比例。局数、手数不够回 null（不学）。
 * games：新的在后。
 */
export function profileOf(game, games) {
  const recent = games.slice(-KEEP);
  const all = [];
  let used = 0;
  for (const g of recent) {
    const fs = yourFeatures(game, g);
    if (fs.length) used++;
    all.push(...fs);
  }
  if (used < MIN_GAMES || all.length < MIN_MOVES) return null;
  const f = {};
  for (const one of all)
    for (const [k, v] of Object.entries(one)) {
      f[k] ??= {};
      f[k][v] = (f[k][v] ?? 0) + 1;
    }
  for (const k of Object.keys(f)) {
    const total = Object.values(f[k]).reduce((s, x) => s + x, 0);
    for (const v of Object.keys(f[k])) f[k][v] = Math.round((f[k][v] / total) * 1000) / 1000;
  }
  return { game, games: used, f };
}

/** 一步有多像你：每样特征，你这么下的比例加起来。 */
export function likeness(profile, feats) {
  if (!profile) return 0;
  let s = 0;
  for (const [k, v] of Object.entries(feats)) s += profile.f[k]?.[v] ?? 0;
  return s;
}

/**
 * 在「和最好的差不超过 delta」的几步里挑最像你的。
 * cands：[{ move, score }]（分越大越好，同一种尺度）；engine：她本来要走的那一步；decisive(top)：局面已经分出胜负。
 * 她那一步本来就差得多（或者不在候选里）、局面分出胜负了：照她的走。回 { move, mimic }（mimic：换了一步）。
 * @param {{ cands: { move: any, score: number }[], engine: any, delta: number, profile: any, featsOf: (m: any) => any, decisive?: (top: number) => boolean }} o
 */
export function pickLike({ cands, engine, delta, profile, featsOf, decisive = () => false }) {
  const keep = { move: engine, mimic: false };
  if (!profile || !cands?.length) return keep;
  const top = Math.max(...cands.map((c) => c.score));
  const mine = cands.find((c) => c.move === engine);
  if (!mine || top - mine.score > delta || decisive(top)) return keep;
  const ok = cands.filter((c) => top - c.score <= delta);
  let best = mine;
  let bestLike = likeness(profile, featsOf(engine));
  for (const c of ok) {
    if (c.move === engine) continue;
    const l = likeness(profile, featsOf(c.move));
    if (l > bestLike + 1e-9) {
      best = c;
      bestLike = l;
    }
  }
  return best === mine ? keep : { move: best.move, mimic: true };
}

// ── 给她的话 ─────────────────────────────

const DIR_NAME = ["横线", "竖线", "左上到右下的斜线", "左下到右上的斜线"];
const ROLE = { 1: "帅", 2: "士", 3: "相", 4: "马", 5: "车", 6: "炮", 7: "兵" };

const top = (dist) => {
  const e = Object.entries(dist ?? {}).sort((a, b) => b[1] - a[1])[0];
  return e ? { v: e[0], p: e[1] } : null;
};

/** 你的样子说成几句（给模型、「评语」用；最多 3 句，不带数）。 */
export function describe(profile) {
  if (!profile) return [];
  const f = profile.f;
  const out = [];
  if (profile.game === "gomoku") {
    const ring = top(f.ring);
    const side = top(f.side);
    if (ring?.v === "0" && ring.p >= 0.5) out.push("开局爱下在天元上");
    else if (side && side.v !== "中" && side.p >= 0.5) out.push(`开局爱往天元${side.v}下`);
    const act = f.act ?? {};
    if ((act["攻"] ?? 0) >= 0.55) out.push("爱先做自己的棋");
    else if ((act["守"] ?? 0) >= 0.5) out.push("爱先挡她的棋");
    const dir = top(Object.fromEntries(Object.entries(f.dir ?? {}).filter(([k]) => k !== "-")));
    if (dir && dir.p >= 0.35) out.push(`爱在${DIR_NAME[Number(dir.v)]}上做棋`);
    if ((f.touch?.["贴"] ?? 0) >= 0.6) out.push("爱贴着她的子下");
  } else if (profile.game === "xiangqi") {
    const open = top(f.open);
    if (open && open.p >= 0.35) out.push(`开局爱先动${ROLE[open.v] ?? "子"}`);
    const piece = top(f.piece);
    if (piece && piece.v !== open?.v && piece.p >= 0.3) out.push(`最爱用${ROLE[piece.v] ?? "子"}`);
    if ((f.fwd?.["进"] ?? 0) >= 0.6) out.push("爱往前压");
    if ((f.cap?.["吃"] ?? 0) >= 0.3) out.push("见子就吃");
  } else {
    const open = top(f.open);
    if (open && open.p >= 0.4 && open.v !== "边" && open.v !== "腹") out.push(`开局爱占${open.v}`);
    const line = top(f.line);
    if (line?.v === "5+" && line.p >= 0.3) out.push("爱往中腹下");
    else if (line && (line.v === "3" || line.v === "4") && line.p >= 0.35) out.push(`爱走${line.v === "3" ? "三" : "四"}线`);
    if ((f.touch?.["贴"] ?? 0) >= 0.55) out.push("爱贴着她的子下");
  }
  return out.slice(0, 3);
}
