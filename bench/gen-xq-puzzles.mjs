// 象棋题库生成（docs/board-games/journey-design.md §4.3「象棋（R3）」）：固定种子、假的时钟，每次跑出来一样。
//
// 杀题（web/puzzles/xiangqi-mate.json）两路来：
//   · 自对弈：她的引擎强弱两边互下（强的 4 层、弱的 2 层 + 乱走），每一步看该走的一方有没有 5 步以内的连将杀，有就截下来；
//   · 随机残局：帅将 + 攻方 2–4 个子（车马炮兵）+ 守方 0–3 个（仕象卒、偶尔一个车马），合法、不照面、谁都没被将。
//   证（solvers/xiangqi.js 的 proveMate）：先在连将杀里证（N 步杀、不是更少、第一步唯一），再放开到所有着证一遍（闲着也杀不得更快、
//   别的第一步——含闲着——都杀不了），两遍都过才收。攻方一律翻成红（在下面）。难度 = 几步杀。
// 局（web/puzzles/xiangqi-play.json，§4.2「从中局某个局面接着下赢」）：随机残局，你（红）子力占优、先走；
//   她的引擎估值红占 250–1200 分、5 步内没有现成的杀（不然就是一道题），你的引擎（4 层）对她的引擎（3 层）30 步内赢得下来。难度按占优多少。
// 守题（web/puzzles/xiangqi-hold.json）：随机残局，你（红，守方）先走，她（黑）攻；证照 solvers/xiangqi-hold.js：
//   2 个回合内没有强制杀（全宽）、她的引擎攻 N 回合你的引擎守得住、第一步至少两成会很快被杀。
//
//   node bench/gen-xq-puzzles.mjs [--only mate,hold,play] [--games 60] [--samples 120000] [--holds 30000]

import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ADVISOR, BISHOP, BLACK, CANNON, Game, KING, KNIGHT, PAWN, Position, RED, ROOK, piece, square } from "../web/xiangqi-rules.js";
import { Search, clearTable } from "../web/xiangqi-engine.js";
import { XqSolver, checkMate, lostWithin } from "../web/solvers/xiangqi.js";
import { engineHolds, loseShare } from "../web/solvers/xiangqi-hold.js";
import { PLAY_EV, checksDist, evalRed, flipFen, playLevel, redWins } from "../web/solvers/xiangqi-play.js";

const here = dirname(fileURLToPath(import.meta.url));
const arg = (name, d) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const GAMES = Number(arg("games", 60));
const SAMPLES = Number(arg("samples", 120_000));
const HOLD_SAMPLES = Number(arg("holds", 30_000));
const PLAY_SAMPLES = Number(arg("plays", 20_000));
const ONLY = String(arg("only", "mate,hold,play")).split(",");
const PLAY_WANT = 150;
/** 每种几步杀要几道。 */
export const MATE_WANT = { 1: 70, 2: 90, 3: 90, 4: 80, 5: 60 };
const HOLD_WANT = 150;
/** 证一题的节点上限（放开那一遍的）。 */
const GEN_NODES = 3_000_000;

function rngOf(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const short = (fen) => fen.split(" ").slice(0, 2).join(" ") + " - - 0 1";

// ── 随机残局 ─────────────────────────────

const palace = (c) => {
  const o = [];
  for (let f = 3; f <= 5; f++) for (let k = 0; k < 3; k++) o.push(square(f, c === RED ? k : 9 - k));
  return o;
};
const ADV = (c) => [[3, 0], [5, 0], [4, 1], [3, 2], [5, 2]].map(([f, k]) => square(f, c === RED ? k : 9 - k));
const BIS = (c) => [[2, 0], [6, 0], [0, 2], [4, 2], [8, 2], [2, 4], [6, 4]].map(([f, k]) => square(f, c === RED ? k : 9 - k));
/** 兵能站的格：没过河的只在兵线上（3、4 线的单数纵线），过了河的都行；crossed 只要过了河的。 */
const PAWNS = (c, crossed = false) => {
  const o = [];
  for (let s = 0; s < 90; s++) {
    const f = s % 9;
    const k = Math.floor(s / 9);
    const rk = c === RED ? k : 9 - k;
    if (rk >= 5 || (!crossed && rk >= 3 && f % 2 === 0)) o.push(s);
  }
  return o;
};
const ALL = [...Array(90).keys()];

/** 摆一个残局：spec { att: [兵种…]（攻方红）, def: [兵种…]（守方黑）, extra: 红的仕相 }；不合法回 null。 */
function place(r, att, def, extra = []) {
  const cells = new Int8Array(90);
  const count = new Map();
  const pick = (list) => list[Math.floor(r() * list.length)];
  const put = (c, t, list) => {
    const k = `${c}:${t}`;
    const max = t === ADVISOR || t === BISHOP ? 2 : t === PAWN ? 5 : 2;
    if ((count.get(k) ?? 0) >= max) return false;
    for (let i = 0; i < 40; i++) {
      const s = pick(list);
      if (!cells[s]) {
        cells[s] = piece(c, t);
        count.set(k, (count.get(k) ?? 0) + 1);
        return true;
      }
    }
    return false;
  };
  const where = (c, t, crossed) => (t === ADVISOR ? ADV(c) : t === BISHOP ? BIS(c) : t === PAWN ? PAWNS(c, crossed) : ALL);
  put(RED, KING, palace(RED));
  put(BLACK, KING, palace(BLACK));
  for (const t of att) put(RED, t, where(RED, t, true));
  for (const t of extra) put(RED, t, where(RED, t));
  for (const t of def) put(BLACK, t, where(BLACK, t));
  const pos = new Position("4k4/9/9/9/9/9/9/9/9/4K4 w - - 0 1");
  pos.cells.set(cells);
  pos.kings[RED] = cells.indexOf(piece(RED, KING));
  pos.kings[BLACK] = cells.indexOf(piece(BLACK, KING));
  pos.rehash();
  if (pos.inCheck(RED) || pos.inCheck(BLACK)) return null;
  return short(pos.fen());
}

function randomMate(r) {
  const pick = (list) => list[Math.floor(r() * list.length)];
  const att = Array.from({ length: 2 + Math.floor(r() * 3) }, () => pick([ROOK, ROOK, KNIGHT, KNIGHT, CANNON, CANNON, PAWN, PAWN]));
  const def = Array.from({ length: Math.floor(r() * 4) }, () => pick([ADVISOR, ADVISOR, BISHOP, BISHOP, PAWN, ROOK, KNIGHT]));
  const extra = r() < 0.5 ? [pick([ADVISOR, BISHOP])] : [];
  return place(r, att, def, extra);
}

/** 守题：你（红）守、她（黑）攻。先摆成红攻再翻过来。 */
function randomHold(r) {
  const pick = (list) => list[Math.floor(r() * list.length)];
  const att = Array.from({ length: 1 + Math.floor(r() * 3) }, () => pick([ROOK, KNIGHT, CANNON, PAWN, PAWN]));
  const def = Array.from({ length: 1 + Math.floor(r() * 4) }, () => pick([ADVISOR, ADVISOR, BISHOP, BISHOP]));
  if (r() < 0.4) def.push(pick([PAWN, KNIGHT, CANNON]));
  const f = place(r, att, def);
  // 摆的是红攻、黑守、轮到红；守题要守方先走：翻过来就是红守、轮到……黑。再把轮到谁改成红（守方先走）
  return f ? flipFen(f).replace(" b ", " w ") : null;
}

// ── 杀题 ─────────────────────────────

function tryMate(fen, src, seed, bank, seen) {
  if (seen.has(fen)) return;
  seen.add(fen);
  const n = checksDist(fen);
  if (n === Infinity || (bank[n]?.length ?? 0) >= MATE_WANT[n]) return;
  const a = checkMate({ fen, n }, { mode: "checks", nodeLimit: GEN_NODES });
  if (!a.ok) return;
  const b = checkMate({ fen, n, first: a.first }, { mode: "full", nodeLimit: GEN_NODES });
  if (!b.ok) return;
  (bank[n] ??= []).push({ fen, n, first: a.first, src, seed });
}

function mates() {
  const bank = {};
  const seen = new Set();
  // 自对弈
  let t = 0;
  const now = () => (t += 1);
  for (let gi = 0; gi < GAMES; gi++) {
    const r = rngOf(1000 + gi);
    const g = new Game();
    const strong = gi % 2;
    clearTable();
    for (let ply = 0; ply < 200 && !g.over; ply++) {
      const side = g.pos.side;
      const legal = g.legalMoves();
      let m;
      if (r() < (side === strong ? 0.05 : 0.25)) m = legal[Math.floor(r() * legal.length)];
      else m = new Search(g, "hard", { now, budgetMs: 1e12, maxDepth: side === strong ? 4 : 2, rng: r, book: ply < 10 }).run()?.move ?? -1;
      if (m < 0 || !g.play(m)) break;
      if (g.over) break;
      const fen = short(g.pos.side === RED ? g.pos.fen() : flipFen(g.pos.fen()));
      tryMate(fen, "self", 1000 + gi, bank, seen);
    }
  }
  const self = Object.values(bank).flat().length;
  // 随机残局
  const r = rngOf(7);
  for (let i = 0; i < SAMPLES; i++) {
    if (Object.entries(MATE_WANT).every(([n, w]) => (bank[n]?.length ?? 0) >= w)) break;
    const fen = randomMate(r);
    if (fen) tryMate(fen, "rand", 7, bank, seen);
  }
  const out = [];
  for (const n of Object.keys(MATE_WANT).map(Number)) for (const p of bank[n] ?? []) out.push(p);
  out.forEach((p, k) => {
    p.id = `x${String(k + 1).padStart(3, "0")}`;
    p.level = p.n;
    p.full = true;
  });
  console.log(`杀题：自对弈 ${self} 道、随机残局 ${out.length - self} 道；每种`, Object.fromEntries(Object.keys(MATE_WANT).map((n) => [n, bank[n]?.length ?? 0])));
  return out.map(({ id, fen, n, first, level, src, seed, full }) => ({ id, fen, n, first, level, src, seed, full }));
}

// ── 守题 ─────────────────────────────

function holds() {
  const out = [];
  const seen = new Set();
  const r = rngOf(11);
  for (let i = 0; i < HOLD_SAMPLES && out.length < HOLD_WANT; i++) {
    const fen = randomHold(r);
    if (!fen || seen.has(fen)) continue;
    seen.add(fen);
    if (lostWithin(fen, 2, { nodeLimit: 300_000 }) !== false) continue;
    const lose = loseShare(fen);
    if (lose < 0.2 || lose >= 1) continue;
    // 守几回合：第一步错的多的守短一点（6），少的守长一点（10）
    const n = lose >= 0.5 ? 6 : lose >= 0.34 ? 8 : 10;
    if (!engineHolds(fen, n)) continue;
    out.push({ fen, n, exact: 2, lose, src: "rand", seed: 11 });
  }
  out.forEach((p, k) => {
    p.id = `h${String(k + 1).padStart(3, "0")}`;
    // 难度：第一步错的越多越难
    p.level = p.lose >= 0.6 ? 5 : p.lose >= 0.5 ? 4 : p.lose >= 0.4 ? 3 : p.lose >= 0.3 ? 2 : 1;
  });
  console.log(`守题 ${out.length} 道；难度`, out.reduce((a, p) => ((a[p.level] = (a[p.level] ?? 0) + 1), a), {}));
  return out.map(({ id, fen, n, exact, lose, level, src, seed }) => ({ id, fen, n, exact, lose, level, src, seed }));
}

// ── 局 ─────────────────────────────

function randomPlay(r) {
  const pick = (list) => list[Math.floor(r() * list.length)];
  const att = Array.from({ length: 2 + Math.floor(r() * 3) }, () => pick([ROOK, KNIGHT, CANNON, PAWN, ROOK, KNIGHT, CANNON]));
  const def = Array.from({ length: 1 + Math.floor(r() * 3) }, () => pick([ROOK, KNIGHT, CANNON, PAWN, ADVISOR, BISHOP, ADVISOR, BISHOP]));
  const extra = Array.from({ length: Math.floor(r() * 3) }, () => pick([ADVISOR, BISHOP]));
  return place(r, att, def, extra);
}

function plays() {
  const out = [];
  const seen = new Set();
  const r = rngOf(23);
  const per = {};
  for (let i = 0; i < PLAY_SAMPLES && out.length < PLAY_WANT; i++) {
    const fen = randomPlay(r);
    if (!fen || seen.has(fen)) continue;
    seen.add(fen);
    if (checksDist(fen) <= 5) continue;
    if (checksDist(flipFen(fen)) <= 5) continue;
    const ev = evalRed(fen);
    if (ev < PLAY_EV[0] || ev > PLAY_EV[1]) continue;
    const level = playLevel(ev);
    // 每档最多 PLAY_WANT / 5 道（占优多的随手就摆得出来，不封顶就全是简单的）
    if ((per[level] ?? 0) >= PLAY_WANT / 5) continue;
    if (!redWins(fen)) continue;
    per[level] = (per[level] ?? 0) + 1;
    out.push({ fen, ev, level, src: "rand", seed: 23 });
  }
  out.forEach((p, k) => (p.id = `g${String(k + 1).padStart(3, "0")}`));
  console.log(`局 ${out.length} 道；难度`, out.reduce((a, p) => ((a[p.level] = (a[p.level] ?? 0) + 1), a), {}));
  return out.map(({ id, fen, ev, level, src, seed }) => ({ id, fen, ev, level, src, seed }));
}

const lines = (list) => `[\n${list.map((p) => `  ${JSON.stringify(p)}`).join(",\n")}\n]\n`;
const t0 = Date.now();
const file = (name) => join(here, "..", "web", "puzzles", name);
if (ONLY.includes("mate")) writeFileSync(file("xiangqi-mate.json"), lines(mates()));
if (ONLY.includes("hold")) writeFileSync(file("xiangqi-hold.json"), lines(holds()));
if (ONLY.includes("play")) writeFileSync(file("xiangqi-play.json"), lines(plays()));
console.log(`用了 ${Math.round((Date.now() - t0) / 1000)} 秒`);
