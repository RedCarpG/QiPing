// 「跟着你」的梯子校准第一步（docs/adaptive-level.md §7.1）：梯子上相邻、隔一级的两级互下，每个局面都分析一遍，
// 定每一级的分（Bradley-Terry，「认真」= 1500）、「质量 → 分」的换算（β）和它的噪声（σ_q30），报每一级「像什么、输在哪」。
// 五子棋、象棋、围棋 9 路。不用打包，直接跑：
//
//   node bench/ladder.mjs gomoku play <输出.jsonl> [--games 40] [--pairs all|G0-G1,G3-G5] [--seed 20261115]
//                                                                     [--shard 0/4] [--minutes 50]
//   node bench/ladder.mjs gomoku report <文件…>
//   node bench/ladder.mjs gomoku probe --a G5 --b '{"depth":2,…}' [--games 20]   （调参数时试一对，不分析）
//   node bench/ladder.mjs xiangqi play|report|probe …   （同上；play 多一个 --safe：照页面的分析传 safe）
//   node bench/ladder.mjs go play|report|probe …        （围棋 9 路，同象棋；用法在「围棋」那一节）
//
// play --deep 1：每一局下完再做一遍局后深算（web/deep-review.js，和页面同一份、同样的预算），每一方算数的手（剔掉的和
// 水平分一样）多存深算的分差 dd、下之前的局势分 db；report、adaptive-sim.mjs 加 --deep 1 用它们。深算不影响下棋（下完才算）。
// play 能分段续跑：同一个输出文件里已经下完的局（按「哪一对、第几局」认）跳过，--minutes 到了就停（下完手上那一局）。
// 每一局的随机数只由种子、哪一对、第几局定，分几次跑、分几个进程（--shard i/n，每个进程写自己的文件）结果都一样。
// 梯子的参数改了：记录里存着每一级参数的指纹，report 和续跑都只认和现在的 web/rungs.js 对得上的局。
//
// 时间用假的钟：每问一次走 CLOCK_MS 毫秒（Node 里实测约 20 个局面 / 毫秒、每毫秒问 0.7 次折的），
// 「全力」「认真」的时间预算和小窗里差不多、结果在哪台机器上都一样。CI 不跑（太慢）。

import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { Board, Search, forced, newMemory, threatLines } from "../web/gomoku-ai.js";
import { Analysis, reviewMove, toPct } from "../web/gomoku-analysis.js";
import { BLACK, EMPTY, SIZE, WHITE, newGame, other, play } from "../web/gomoku-rules.js";
import { DEEP, DeepReview } from "../web/deep-review.js";
import { GOMOKU, XIANGQI, adaptiveSearch, rungSearch } from "../web/rungs.js";
import { Analysis as XqAnalysis, buildPly, toPct as xqPct } from "../web/xiangqi-analysis.js";
import { bookMoves } from "../web/xiangqi-book.js";
import { MISS_KINDS, Search as XqSearch, clearTable, moveKinds, newMemory as xqMemory } from "../web/xiangqi-engine.js";
import { BLACK as XQ_BLACK, Game as XqGame, Position as XqPosition, RED } from "../web/xiangqi-rules.js";
import { GO } from "../web/rungs.js";
import { DeadStones, Search as GoSearch, decide as goDecide, makeRng as goRng, newMemory as goMemory, searchSpec } from "../web/go-engine.js";
import { Analysis as GoAnalysis, buildPly as goBuildPly, toPct as goPct, tactics as goTactics } from "../web/go-analysis.js";
import { BLACK as GO_BLACK, Game as GoGame, PASS as GO_PASS, WHITE as GO_WHITE } from "../web/go-rules.js";

const CLOCK_MS = 1.4;
/** 每一级像什么人（和 web/rungs.js 里的注释一样；页面上不出现）。 */
const LIKE = {
  G0: "刚学会：只顾自己连",
  G1: "新手：只顾自己连，挡得慢",
  G2: "= 让着你",
  G3: "追着挡：只看一步，什么都挡，自己不太做棋",
  G4: "爱冲四：只看一步，一有冲四就冲，冲完没后手",
  G5: "稳：看两步，挡得住，偶尔漏一条活三",
  G6: "= 认真",
  G7: "认真一点的「认真」：只算奇数层，到 5 层",
  G8: "= 全力",
};
/** 大错线、好棋线、剔掉的手（§3.2、§3.6）。 */
const BLUNDER = 35;
const GOOD = 3;
const OPENING = 4;
const DECIDED = 90;
const MIN_PLIES = 8;

function fakeClock() {
  let t = 0;
  return () => (t += CLOCK_MS);
}

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** 参数的指纹（「跟着你」里原来三档看不看 safe 也算进去：web/rungs.js 的 ADAPTIVE_SAFE；不看的和 L1 时一样）。 */
const fingerprint = (r) =>
  hash(JSON.stringify({ level: r.level ?? null, persona: r.persona ?? null, ...(adaptiveSearch(r).safeLevel ? { safe: true } : {}) })).toString(36);

/** 这一局两边的参数和现在的 web/rungs.js 一样。 */
const current = (rec, byId) => Object.entries(rec.fp).every(([id, fp]) => byId.has(id) && fingerprint(byId.get(id)) === fp);

/** 相邻、隔一级（§7.1）。 */
function allPairs(rungs) {
  const out = [];
  for (let i = 0; i < rungs.length; i++) for (const j of [i + 1, i + 2]) if (j < rungs.length) out.push([rungs[i].id, rungs[j].id]);
  return out;
}

/** 开局的三手（格子号）。 */
function openingOf(seed) {
  const rng = makeRng(seed);
  const c = 7 * SIZE + 7;
  const near = [-SIZE - 1, -SIZE, -SIZE + 1, -1, 1, SIZE - 1, SIZE, SIZE + 1].map((d) => c + d);
  const w = near[Math.floor(rng() * near.length)];
  const box = [];
  for (let y = 5; y <= 9; y++) for (let x = 5; x <= 9; x++) if (y * SIZE + x !== c && y * SIZE + x !== w) box.push(y * SIZE + x);
  return [c, w, box[Math.floor(rng() * box.length)]];
}

const analyze = (cells, color) => new Analysis(cells, color, { now: fakeClock() }).run();

// ── 下一局 ─────────────────────────────

/** 一局：a 执黑（第偶数局）或执白。回记录（每一手：谁、diff、下之前的局势分、是不是只有一步）。 */
function playGame(ra, rb, k, seed, opts = {}) {
  const rng = makeRng(hash(`${seed}:${ra.id}-${rb.id}:${k}`));
  const black = k % 2 === 0 ? ra : rb;
  const white = black === ra ? rb : ra;
  const side = { [BLACK]: black, [WHITE]: white };
  const mem = { [BLACK]: newMemory(), [WHITE]: newMemory() };
  const g = newGame();
  const plies = [];
  const t0 = Date.now();
  // 开局随机摆三手（黑天元、白贴着、黑在中间 5×5 里），两局一组共用一个开局、换先：不然没有随机的几级每局都一样
  for (const m of openingOf(hash(`${seed}:${ra.id}-${rb.id}:open:${k >> 1}`))) play(g, m % SIZE, Math.floor(m / SIZE));
  let before = analyze(g.cells, g.turn);
  while (!g.over) {
    const color = g.turn;
    const rung = side[color];
    // 和「跟着你」里一样（L2）：原来三档里 ADAPTIVE_SAFE 开着的那几级也看 safe
    const { level, persona, safeLevel } = adaptiveSearch(rung);
    const one = forced(new Board(g.cells).candidates(color));
    // 页面的分析（这里就是 before）说她赢定了：能保住的几个点交给 persona（§4.4）
    const safe = toPct(before.score) >= DECIDED ? before.ranked.filter((x) => toPct(x.score) >= DECIDED).map((x) => x.i) : undefined;
    const res = new Search(g.cells, color, level, { rng, now: fakeClock(), persona, memory: persona ? mem[color] : undefined, safe, safeLevel }).run();
    const m = res.move;
    const lines = threatLines(g.cells, other(color));
    play(g, m % SIZE, Math.floor(m / SIZE));
    const after = g.over ? { score: g.winner === color ? -1e9 : 0, ranked: [] } : analyze(g.cells, g.turn);
    const r = reviewMove(before, after, m);
    // 这一手以后对方的威胁线还在（没挡）：哪一类、哪个方向（「输在哪」用）
    const left = g.over ? [] : threatLines(g.cells, other(color)).filter((t) => lines.some((l) => l.kind === t.kind && l.dir === t.dir && l.stones.join() === t.stones.join()));
    plies.push({
      c: color,
      n: g.moves.length,
      m,
      d: r.diff,
      b: r.before,
      f: one?.moves?.length === 1 ? 1 : 0,
      ...(left.length ? { left: left.map((t) => `${t.kind}:${t.dir}`) } : {}),
    });
    before = after;
  }
  const winner = g.winner === BLACK ? black.id : g.winner === WHITE ? white.id : null;
  if (opts.deep) deepen("gomoku", [...g.moves], undefined, plies, (p) => gmCounted(plies, p), fakeClock);
  return {
    pair: `${ra.id}-${rb.id}`,
    k,
    ...(opts.deep ? { deep: DEEP_TAG.gomoku, moves: [...g.moves] } : {}),
    black: black.id,
    white: white.id,
    fp: { [ra.id]: fingerprint(ra), [rb.id]: fingerprint(rb) },
    winner,
    plies,
    misses: { [black.id]: mem[BLACK].misses.map((x) => `${x.kind}:${x.dir}`), [white.id]: mem[WHITE].misses.map((x) => `${x.kind}:${x.dir}`) },
    ms: Date.now() - t0,
  };
}

// ── 局后深算（--deep 1）─────────────────────────────

/** 深算的参数指纹（预算、层数改了，旧的深算不认）。 */
const deepTag = ({ sliceMs, ...c }) => hash(JSON.stringify(c)).toString(36); // 页面的切片长度不影响结果
const DEEP_TAG = { gomoku: deepTag(DEEP.gomoku), xiangqi: deepTag(DEEP.xiangqi) };

/** 五子棋这一手算不算数（和 features 一样：数自己的子过了前 4 手、不是只有一步、没定）。 */
function gmCounted(plies, p) {
  const own = p.c === BLACK ? Math.ceil(p.n / 2) : Math.floor(p.n / 2);
  return own > OPENING && !p.f && Math.abs(p.b) < DECIDED;
}

/**
 * 一局下完：两边各自算数的手做一遍深算（每一方单独一份，预算和页面上只算你那一方时一样），结果写进那一手的 dd、db。
 * plies 的第 j 个是第 (moves.length − plies.length + j + 1) 手。
 */
function deepen(game, moves, startFen, plies, counted, clock) {
  const offset = moves.length - plies.length;
  for (const color of [...new Set(plies.map((p) => p.c))]) {
    const at = [];
    plies.forEach((p, j) => p.c === color && counted(p, j) && at.push(j));
    const r = new DeepReview({ game, moves, startFen, turns: at.map((j) => offset + j + 1), now: clock() });
    r.run().forEach((x, i) => {
      const p = plies[at[i]];
      p.dd = x.diff;
      p.db = x.before;
    });
  }
}

function cmdPlay(args, game = GOMOKU_GAME) {
  const out = args._[0];
  if (!out) throw new Error("要输出文件");
  const games = Number(args.games ?? 40);
  const seed = Number(args.seed ?? 20261115);
  const [shard, shards] = (args.shard ?? "0/1").split("/").map(Number);
  const stop = Date.now() + Number(args.minutes ?? 1e6) * 60_000;
  const byId = new Map(game.rungs.map((r) => [r.id, r]));
  const pairs = args.pairs && args.pairs !== "all" ? args.pairs.split(",").map((p) => p.split("-")) : allPairs(game.rungs);
  const done = new Set();
  const opts = game.opts(args);
  // 参数没变的那几对接着用（指纹对得上的才算下过）
  opts.deep = args.deep === "1" || args.deep === "true";
  const deepOk = (rec) => !opts.deep || rec.deep === DEEP_TAG[game === GOMOKU_GAME ? "gomoku" : "xiangqi"];
  if (opts.deep && game === GO_GAME) throw new Error("围棋没有局后深算（docs/features.md「梯子：围棋」）");
  if (existsSync(out)) for (const rec of readRecords([out])) if (game.current(rec, byId, opts) && deepOk(rec)) done.add(`${rec.pair}:${rec.k}`);
  // 先按局号、再按对交错排：分段停下时每一对都下了差不多的局数
  const jobs = [];
  for (let k = 0; k < games; k++) for (const [a, b] of pairs) jobs.push([a, b, k]);
  let n = 0;
  let idx = -1;
  for (const [a, b, k] of jobs) {
    if (++idx % shards !== shard) continue;
    if (done.has(`${a}-${b}:${k}`)) continue;
    if (Date.now() >= stop) {
      console.log(`时间到，停在 ${a}-${b} 第 ${k + 1} 局前（下完 ${n} 局）`);
      return;
    }
    const rec = game.play(byId.get(a), byId.get(b), k, seed, opts);
    appendFileSync(out, JSON.stringify(rec) + "\n");
    n++;
    console.log(game.line(rec, k));
  }
  console.log(`下完了（这次 ${n} 局）`);
}

/** 试参数用：两个配置（梯子上的 id，或者一段 persona 的 JSON）互下，不分析，只报胜负。 */
function cmdProbe(args) {
  const spec = (x) => {
    const r = GOMOKU.find((g) => g.id === x);
    return r ?? { id: "try", persona: JSON.parse(x) };
  };
  const a = spec(args.a);
  const b = spec(args.b);
  const games = Number(args.games ?? 20);
  const seed = Number(args.seed ?? 7);
  let w = 0;
  let l = 0;
  let d = 0;
  for (let k = 0; k < games; k++) {
    const rng = makeRng(hash(`${seed}:probe:${k}`));
    const black = k % 2 === 0 ? a : b;
    const side = { [BLACK]: black, [WHITE]: black === a ? b : a };
    const mem = { [BLACK]: newMemory(), [WHITE]: newMemory() };
    const g = newGame();
    for (const m of openingOf(hash(`${seed}:probe:open:${k >> 1}`))) play(g, m % SIZE, Math.floor(m / SIZE));
    while (!g.over) {
      const { level, persona } = rungSearch(side[g.turn]);
      const m = new Search(g.cells, g.turn, level, { rng, now: fakeClock(), persona, memory: persona ? mem[g.turn] : undefined }).run().move;
      play(g, m % SIZE, Math.floor(m / SIZE));
    }
    const win = g.winner === EMPTY ? null : side[g.winner];
    if (win === a) w++;
    else if (win === b) l++;
    else d++;
  }
  const s = (w + d / 2) / games;
  const elo = s <= 0 ? -Infinity : s >= 1 ? Infinity : -400 * Math.log10(1 / s - 1);
  console.log(`${args.a} 对 ${args.b}：${w}-${l}-${d}（${Math.round(elo)} 分）`);
}

// ── 算 ─────────────────────────────

function readRecords(files) {
  return files.flatMap((f) =>
    readFileSync(f, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l)),
  );
}

/** 一局里某一方算数的手的三个特征（§3.2）。 */
function features(rec, id, deep = false) {
  const color = rec.black === id ? BLACK : WHITE;
  let own = 0;
  let n = 0;
  let sum = 0;
  let bl = 0;
  let good = 0;
  for (const p of rec.plies) {
    if (p.c !== color) continue;
    // 前 4 手（数自己的子，开局摆的也算）
    if ((color === BLACK ? Math.ceil(p.n / 2) : Math.floor(p.n / 2)) <= OPENING) continue;
    own++;
    if (p.f) continue;
    if (Math.abs(p.b) >= DECIDED) continue;
    // 局后深算（--deep）：算数的手换成深算的分；深算算不出、或者深算看出早就定了的不算（和 src/level.ts 的 deepMoves 一样）
    const d = deep ? p.dd : p.d;
    if (deep && (d === undefined || d === null || p.db === null || Math.abs(p.db) >= DECIDED)) continue;
    n++;
    sum += Math.min(d, BLUNDER);
    if (d >= BLUNDER) bl++;
    if (d <= GOOD) good++;
  }
  if (n < MIN_PLIES) return null;
  return { n, m: sum / n, b: bl / n, a: good / n };
}

/** Bradley-Terry（Elo 的最大似然），anchor 定 1500；每一对加一个虚的和棋防止全胜时发散。回 { rating, sigma }。 */
function fitBT(ids, games, anchor) {
  const K = Math.LN10 / 400;
  const idx = new Map(ids.map((id, i) => [id, i]));
  const r = new Float64Array(ids.length);
  const obs = games.map((g) => ({ i: idx.get(g.a), j: idx.get(g.b), s: g.s, w: g.w ?? 1 }));
  const pairs = new Set(obs.map((o) => `${Math.min(o.i, o.j)}:${Math.max(o.i, o.j)}`));
  for (const p of pairs) {
    const [i, j] = p.split(":").map(Number);
    obs.push({ i, j, s: 0.5, w: 1 });
  }
  const a = idx.get(anchor);
  for (let it = 0; it < 200; it++) {
    // 牛顿法
    const n = ids.length;
    const grad = new Float64Array(n);
    const H = Array.from({ length: n }, () => new Float64Array(n));
    for (const o of obs) {
      const p = 1 / (1 + Math.exp(-K * (r[o.i] - r[o.j])));
      const g = o.w * K * (o.s - p);
      grad[o.i] += g;
      grad[o.j] -= g;
      const h = o.w * K * K * p * (1 - p);
      H[o.i][o.i] += h;
      H[o.j][o.j] += h;
      H[o.i][o.j] -= h;
      H[o.j][o.i] -= h;
    }
    const keep = ids.map((_, i) => i).filter((i) => i !== a);
    const step = solve(
      keep.map((i) => keep.map((j) => H[i][j])),
      keep.map((i) => grad[i]),
    );
    let move = 0;
    keep.forEach((i, k) => {
      r[i] += step[k];
      move = Math.max(move, Math.abs(step[k]));
    });
    if (move < 1e-6) {
      const cov = invert(keep.map((i) => keep.map((j) => H[i][j])));
      const sigma = new Float64Array(n);
      keep.forEach((i, k) => (sigma[i] = Math.sqrt(cov[k][k])));
      return { rating: ids.map((_, i) => 1500 + r[i] - r[a]), sigma: Array.from(sigma) };
    }
  }
  throw new Error("Bradley-Terry 没收敛");
}

function solve(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let i = c + 1; i < n; i++) if (Math.abs(M[i][c]) > Math.abs(M[p][c])) p = i;
    [M[c], M[p]] = [M[p], M[c]];
    for (let i = 0; i < n; i++) {
      if (i === c) continue;
      const f = M[i][c] / M[c][c];
      for (let j = c; j <= n; j++) M[i][j] -= f * M[c][j];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

function invert(A) {
  const n = A.length;
  return Array.from({ length: n }, (_, k) => {
    const e = Array.from({ length: n }, (_, i) => (i === k ? 1 : 0));
    return solve(A, e);
  }).reduce((cols, col, k) => {
    col.forEach((v, i) => ((cols[i] ??= [])[k] = v));
    return cols;
  }, []);
}

/** 分析的引擎有多强：「认真」那么深（web/gomoku-analysis.js 的 3 层）。 */
const CEILING = "G6";

/** 最小二乘 y ≈ X β（带一点岭，级数少、三个特征高度相关时系数不至于乱跳；截距不罚）。 */
function ridge(X, y, lambda = 1e-3) {
  const k = X[0].length;
  const XtX = Array.from({ length: k }, (_, i) => Array.from({ length: k }, (_, j) => X.reduce((s, row) => s + row[i] * row[j], 0) + (i === j && i > 0 ? lambda * X.length : 0)));
  const Xty = Array.from({ length: k }, (_, i) => X.reduce((s, row, n) => s + row[i] * y[n], 0));
  return solve(XtX, Xty);
}

/** 输的这一方输在哪：最后一次「之前还没定、这一手大错」的手留下了对方哪一类线。 */
function lossWhy(rec, loser) {
  const color = rec.black === loser ? BLACK : WHITE;
  for (let k = rec.plies.length - 1; k >= 0; k--) {
    const p = rec.plies[k];
    if (p.c !== color || p.b <= -DECIDED || p.d < BLUNDER) continue;
    const left = p.left ?? [];
    const four = left.find((x) => x.startsWith("four"));
    if (four) return Number(four.split(":")[1]) >= 2 ? "冲四（斜线）" : "冲四";
    const three = left.find((x) => x.startsWith("three"));
    if (three) return Number(three.split(":")[1]) >= 2 ? "活三（斜线）" : "活三";
    return "被做杀（四三、双三、连续冲四）";
  }
  return "慢慢输掉（没有一手大错）";
}

function cmdReport(files, args = {}) {
  const deep = args.deep === "1" || args.deep === "true";
  const recs = readRecords(files);
  const byId = new Map(GOMOKU.map((r) => [r.id, r]));
  const fresh = recs.filter((rec) => current(rec, byId));
  if (fresh.length < recs.length) console.log(`（${recs.length - fresh.length} 局是旧参数下的，不算）`);
  const ids = GOMOKU.map((r) => r.id).filter((id) => fresh.some((g) => g.black === id || g.white === id));
  // 每一对的胜负
  const pairStat = new Map();
  for (const g of fresh) {
    const [a, b] = g.pair.split("-");
    const st = pairStat.get(g.pair) ?? { a, b, w: 0, l: 0, d: 0 };
    if (g.winner === a) st.w++;
    else if (g.winner === b) st.l++;
    else st.d++;
    pairStat.set(g.pair, st);
  }
  console.log(`\n${fresh.length} 局。每一对（前一个的胜-负-和）：`);
  for (const st of pairStat.values()) console.log(`  ${st.a}–${st.b}：${st.w}-${st.l}-${st.d}`);
  const bt = fitBT(
    ids,
    fresh.map((g) => {
      const [a, b] = g.pair.split("-");
      return { a, b, s: g.winner === a ? 1 : g.winner === b ? 0 : 0.5 };
    }),
    "G6",
  );
  // --fixed 1：质量那份对着 web/rungs.js 里定好的分拟合（局后深算重下的批次局数少，梯子的分不跟着改）
  const fixed = args.fixed === "1" || args.fixed === "true";
  const E = new Map(ids.map((id, i) => [id, fixed ? byId.get(id).rating : bt.rating[i]]));
  console.log("\n每一级的分（Bradley-Terry，认真 = 1500；± 是一个标准差）：");
  ids.forEach((id, i) => {
    const gap = i ? bt.rating[i] - bt.rating[i - 1] : null;
    console.log(`  ${id}  ${Math.round(bt.rating[i])} ± ${Math.round(bt.sigma[i])}${gap === null ? "" : `（比上一级 +${Math.round(gap)}）`}  ${LIKE[id] ?? ""}${fixed ? `（rungs.js ${byId.get(id).rating}）` : ""}`);
  });
  const gaps = ids.slice(1).map((id, i) => E.get(id) - E.get(ids[i]));
  console.log(`  单调：${gaps.every((x) => x > 0) ? "是" : "否"}；相邻差 ${Math.round(Math.min(...gaps))}–${Math.round(Math.max(...gaps))}（要 80–150）`);

  // 质量 → 分
  const X = [];
  const y = [];
  const meta = [];
  for (const g of fresh)
    for (const id of [g.black, g.white]) {
      const f = features(g, id, deep);
      if (!f) continue;
      X.push([1, Math.log(1 + f.m), f.b, f.a]);
      y.push(E.get(id));
      meta.push({ id, n: f.n, f });
    }
  // β 用每一级的平均特征对那一级的分拟合（按观测数加权），只用分析够得着的几级（不比「认真」强的：分析就是「认真」那么深，
  // 比它强的着法它看不出好，§3.2 的天花板）。逐局的最小二乘会把 p 往平均拉（特征有噪声，系数变小），
  // 当卡尔曼的观测用要的是「同一个水平的人平均下来 p 等于他的分」。
  const ceilingId = args.ceiling ?? CEILING;
  const cap = E.get(ceilingId);
  const groups = new Map();
  X.forEach((row, k) => {
    const id = meta[k].id;
    if (E.get(id) > cap + 1e-9) return;
    const gr = groups.get(id) ?? { sum: [0, 0, 0, 0], n: 0 };
    row.forEach((v, i) => (gr.sum[i] += v));
    gr.n++;
    groups.set(id, gr);
  });
  const GX = [];
  const Gy = [];
  for (const [id, gr] of groups)
    for (let w = 0; w < gr.n; w++) {
      GX.push(gr.sum.map((v) => v / gr.n));
      Gy.push(E.get(id));
    }
  const beta = ridge(GX, Gy);
  const lo = Math.min(...E.values()) - 200;
  const hi = cap + 200;
  const pOf = (row) => Math.max(lo, Math.min(hi, row.reduce((s, v, i) => s + v * beta[i], 0)));
  let ss = 0;
  let nss = 0;
  const perRung = new Map();
  X.forEach((row, k) => {
    const p = pOf(row);
    const res = p - y[k];
    if (y[k] <= cap + 1e-9) {
      ss += (res * res * meta[k].n) / 30;
      nss++;
    }
    const st = perRung.get(meta[k].id) ?? { sum: 0, n: 0, m: 0, b: 0, a: 0, ps: [] };
    st.ps.push({ p, n: meta[k].n });
    st.sum += p;
    st.n++;
    st.m += meta[k].f.m;
    st.b += meta[k].f.b;
    st.a += meta[k].f.a;
    perRung.set(meta[k].id, st);
  });
  const sq30 = Math.sqrt(ss / nss);
  console.log(`\n质量 → 分：p = ${beta[0].toFixed(0)} + ${beta[1].toFixed(1)} · ln(1 + m) + ${beta[2].toFixed(1)} · b + ${beta[3].toFixed(1)} · a（${X.length} 份观测，截在 [${Math.round(lo)}, ${Math.round(hi)}]）`);
  console.log(`  σ_q30 = ${sq30.toFixed(0)}（要 ≤ 250；只算不比 ${ceilingId} 强的几级）`);
  let worst = 0;
  for (const id of ids) {
    const st = perRung.get(id);
    if (!st) continue;
    const off = st.sum / st.n - E.get(id);
    if (E.get(id) <= cap + 1e-9) worst = Math.max(worst, Math.abs(off));
    console.log(`  ${id}：平均 p − 分 = ${off >= 0 ? "+" : ""}${off.toFixed(0)}；m ${(st.m / st.n).toFixed(1)}、大错率 ${((st.b / st.n) * 100).toFixed(0)}%、最好率 ${((st.a / st.n) * 100).toFixed(0)}%`);
  }
  console.log(`  不比 ${ceilingId} 强的几级：平均 p 离分最多 ${worst.toFixed(0)}（要 ≤ 40）；比它强的几级 p 封在 ${Math.round(hi)}（天花板）`);
  separation(ids, perRung, E);

  // 像什么、输在哪
  console.log("\n每一级像什么、输在哪：");
  for (const id of ids) {
    const mine = fresh.filter((g) => g.black === id || g.white === id);
    const lost = mine.filter((g) => g.winner && g.winner !== id);
    const why = {};
    for (const g of lost) {
      const w = lossWhy(g, id);
      why[w] = (why[w] ?? 0) + 1;
    }
    const misses = mine.flatMap((g) => g.misses[id] ?? []);
    const diag = misses.filter((x) => Number(x.split(":")[1]) >= 2).length;
    const kinds = { three: misses.filter((x) => x.startsWith("three")).length, four: misses.filter((x) => x.startsWith("four")).length };
    const len = mine.reduce((s, g) => s + g.plies.length, 0) / mine.length;
    const whyText = Object.entries(why)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${k} ${v}（${Math.round((v / lost.length) * 100)}%）`)
      .join("、");
    console.log(
      `  ${id}（${mine.length} 局，输 ${lost.length}，平均 ${len.toFixed(0)} 手）：漏看 每局 ${(misses.length / mine.length).toFixed(2)} 条（活三 ${kinds.three}、冲四 ${kinds.four}；斜线 ${misses.length ? Math.round((diag / misses.length) * 100) : 0}%）\n     输在：${whyText || "—"}`,
    );
  }

  // 赢定了不送（§4.4）
  console.log("\n赢定了不送（自己那边局势分 ≥ 90 以后被翻盘）：");
  let secure = 0;
  let flipped = 0;
  for (const id of ids) {
    let s = 0;
    let f = 0;
    let dr = 0;
    for (const g of fresh) {
      if (g.black !== id && g.white !== id) continue;
      const color = g.black === id ? BLACK : WHITE;
      if (!g.plies.some((p) => p.c === color && p.b >= DECIDED)) continue;
      s++;
      if (g.winner && g.winner !== id) f++;
      else if (!g.winner) dr++;
    }
    secure += s;
    flipped += f;
    console.log(`  ${id}：${s} 局到过 ≥ 90，被翻盘 ${f}（${s ? ((f / s) * 100).toFixed(1) : 0}%）${dr ? `，下成和棋 ${dr}` : ""}${byId.get(id).level ? (adaptiveSearch(byId.get(id)).safeLevel ? "（原来的档；跟着你里传 safe）" : "（原来的档，不改）") : ""}`);
  }
  console.log(`  合计 ${secure} 局，翻盘 ${flipped}（${secure ? ((flipped / secure) * 100).toFixed(1) : 0}%，要 ≤ 3%）`);

  const ms = fresh.reduce((s, g) => s + g.ms, 0);
  console.log(`\n下这些一共 ${(ms / 60000).toFixed(0)} 分钟（单进程算）。`);
  console.log("\n写进 rungs.js 的：");
  console.log(`  rating: ${JSON.stringify(Object.fromEntries(ids.map((id, i) => [id, Math.round(bt.rating[i])])))}`);
  console.log(`  sigma: ${JSON.stringify(Object.fromEntries(ids.map((id, i) => [id, Math.round(bt.sigma[i])])))}`);
  console.log(`  beta: [${beta.map((b) => Math.round(b)).join(", ")}], sigmaQ30: ${Math.round(sq30)}, clamp: [${Math.round(lo)}, ${Math.round(hi)}]`);
}

const GOMOKU_GAME = {
  rungs: GOMOKU,
  opts: () => ({}),
  current: (rec, byId) => current(rec, byId),
  play: (a, b, k, seed, opts) => playGame(a, b, k, seed, opts),
  line: (rec, k) => `${rec.pair} #${k + 1}：${rec.black} 黑 · ${rec.white} 白 → ${rec.winner ?? "和"}，${rec.plies.length} 手，${(rec.ms / 1000).toFixed(1)} 秒`,
};

// ── 象棋（§5.3）─────────────────────────────
//
// 和五子棋一样：相邻、隔一级互下，每一步双方都用对局里那套分析（web/xiangqi-analysis.js，「全力」0.6 秒、根上余地 260）算，
// 存每一步的损失、档、局势分；persona 的几级另存这一步看不见的「对方哪个子 × 哪一类」（输在哪用）。
// 随机开局：两局一组，先照开局库随机走 XQ_OPEN 步（两局换先）。到 XQ_MAX_PLIES 步还没完算和（记 cap）。
// 假的钟：每问一次走 XQ_CLOCK_MS 毫秒。Node 里实测每毫秒问约 31 次（每 16 个搜索节点问两次），所以「认真」「全力」、分析的
// 预算按名义值算、实际花 1 / (31 × XQ_CLOCK_MS) 那么多时间（见 docs/features.md）。

const XQ_CLOCK_MS = 1 / 15;
const XQ_OPEN = 4;
const XQ_MAX_PLIES = 300;
/** 大错线、好棋线、剔掉的（§3.2、§3.6）：开局库里的步、前 5 回合、只有一步能走、局势分 ≥ 90 / ≤ −90。 */
const XQ_BLUNDER = 250;
const XQ_GOOD = 20;
const XQ_ROUNDS = 5;
const XQ_LIKE = {
  X0: "刚学会：看三步，对方的炮、马、抽将三成看不见",
  X1: "新手：看四步，常漏炮隔子打、长车、马的双",
  X2: "= 让着你（跟着你里不加 noMate）",
  X3: "稳守：先把家守好，领先就兑子",
  X4: "稳守，多看一步",
  X5: "爱进攻：看五步，一心攻将、摆空头炮，但知道顾家",
  X6: "会算的业余：看六步，不太挑",
  X7: "会算的业余：看六步",
  X8: "认真，但想得很快（0.1 秒）",
  X9: "认真，但想得快（0.2 秒）",
  X10: "认真，但想得快（0.4 秒）",
  X11: "认真，但想得快（0.8 秒）",
  X12: "= 认真",
  X13: "比认真多想一会儿（2.5 秒）",
  X14: "= 全力",
};
const KIND_NAME = { cannon: "炮隔子打", fork: "马的双", discover: "抽将", longRook: "长车", backRank: "底线" };

const xqClock = () => {
  let t = 0;
  return () => (t += XQ_CLOCK_MS);
};
const xqClockFn = xqClock;
/** 象棋这一步算不算数（和 xqFeatures 一样）。 */
const xqCounted = (open, p, k) => !p.bk && !p.f && p.l !== null && Math.floor((open + k) / 2) + 1 > XQ_ROUNDS && Math.abs(p.b) < DECIDED;
const xqAnalyze = (g) => new XqAnalysis(g, { now: xqClock() }).run();

/** 参数的指纹：level、persona、「跟着你」里原来三档看不看 safe、这一批传没传页面分析的 safe。 */
const xqFingerprint = (r, opts) =>
  hash(
    JSON.stringify({
      level: r.level ?? null,
      persona: r.persona ?? null,
      ...(adaptiveSearch(r).safeLevel ? { safeLevel: true } : {}),
      ...(opts.safe ? { safe: true } : {}),
      ...(opts.quick ? { quick: true } : {}),
    }),
  ).toString(36);
// 级改了名（中间插了一级、编号往后挪）参数没变的还认：按指纹找现在是哪一级，记录里的名字换成现在的（就地改）
function xqCurrent(rec, byId, opts) {
  const now = new Map([...byId.values()].map((r) => [xqFingerprint(r, opts), r.id]));
  const ren = {};
  for (const [id, fp] of Object.entries(rec.fp)) {
    if (!now.has(fp)) return false;
    ren[id] = now.get(fp);
  }
  if (Object.entries(ren).every(([a, b]) => a === b)) return true;
  const to = (id) => ren[id] ?? id;
  const [a, b] = rec.pair.split("-").map(to);
  if (XIANGQI.findIndex((r) => r.id === a) > XIANGQI.findIndex((r) => r.id === b)) return false; // 顺序反了的不认（续跑的局号对不上）
  rec.pair = `${a}-${b}`;
  rec.red = to(rec.red);
  rec.black = to(rec.black);
  if (rec.winner) rec.winner = to(rec.winner);
  rec.fp = Object.fromEntries(Object.entries(rec.fp).map(([id, fp]) => [to(id), fp]));
  rec.misses = Object.fromEntries(Object.entries(rec.misses ?? {}).map(([id, v]) => [to(id), v]));
  return true;
}

/** 一局：a 执红（第偶数局）或执黑。每一步：谁、着法、损失、档、走之前的局势分（走的一方看）、是不是库里的、只有一步、看不见的。 */
function playXq(ra, rb, k, seed, opts) {
  clearTable();
  const rng = makeRng(hash(`${seed}:${ra.id}-${rb.id}:${k}`));
  const red = k % 2 === 0 ? ra : rb;
  const black = red === ra ? rb : ra;
  const side = { [RED]: red, [XQ_BLACK]: black };
  const mem = { [RED]: xqMemory(), [XQ_BLACK]: xqMemory() };
  const g = new XqGame();
  const t0 = Date.now();
  const orng = makeRng(hash(`${seed}:${ra.id}-${rb.id}:open:${k >> 1}`));
  for (let i = 0; i < XQ_OPEN; i++) {
    const legal = g.legalMoves();
    const hits = bookMoves(g.pos).filter((e) => legal.includes(e.move));
    if (!hits.length) break;
    g.play(hits[Math.floor(orng() * hits.length)].move);
  }
  const open = g.moves.length;
  const plies = [];
  // --quick：不分析（调参数时只看胜负；分析用的置换表和原来三档共用，所以同一个种子走出来的和分析时不一样）
  const analyze = (x) => (opts.quick ? null : xqAnalyze(x));
  let before = analyze(g);
  while (!g.over && g.moves.length < XQ_MAX_PLIES) {
    const color = g.turn;
    const { level, persona, safeLevel } = adaptiveSearch(side[color]);
    const safe = opts.safe && before && xqPct(before.score, before.mate) >= 90 ? before.best.filter((e) => xqPct(e.score) >= 90).map((e) => e.move) : undefined;
    const legal = g.legalMoves().length;
    const s = new XqSearch(g, level, { rng, now: xqClock(), persona, memory: persona ? mem[color] : undefined, safe, safeLevel });
    const res = s.run();
    const pos = g.pos.copy();
    if (res.move < 0 || !g.play(res.move)) throw new Error(`${side[color].id} 走了不合法的一步`);
    const after = g.over ? null : analyze(g);
    const ply = opts.quick ? { loss: null, grade: "ok", why: "", before: 0 } : buildPly({ pos, move: res.move, by: "her", turn: g.moves.length, before, after, you: color });
    plies.push({
      c: color,
      m: res.move,
      l: ply.loss,
      g: ply.grade === "blunder" ? 2 : ply.grade === "slack" ? 1 : 0,
      ...(ply.why ? { w: ply.why } : {}),
      b: ply.before,
      ...(res.note === "book" ? { bk: 1 } : {}),
      ...(legal === 1 ? { f: 1 } : {}),
      ...(s.blind ? { bl: [...s.blind] } : {}),
      ...(s.secure ? { sec: 1 } : {}),
    });
    before = after;
  }
  const r = g.result;
  const winner = r && r.winner !== null ? side[r.winner].id : null;
  if (opts.deep) deepen("xiangqi", [...g.moves], undefined, plies, (p, j) => xqCounted(open, p, j), xqClockFn);
  return {
    pair: `${ra.id}-${rb.id}`,
    k,
    ...(opts.deep ? { deep: DEEP_TAG.xiangqi } : {}),
    red: red.id,
    black: black.id,
    fp: { [ra.id]: xqFingerprint(ra, opts), [rb.id]: xqFingerprint(rb, opts) },
    open,
    moves: g.moves,
    winner,
    reason: r?.reason ?? "cap",
    plies,
    misses: { [red.id]: mem[RED].misses.map((x) => x.kind), [black.id]: mem[XQ_BLACK].misses.map((x) => x.kind) },
    ms: Date.now() - t0,
  };
}

const XIANGQI_GAME = {
  rungs: XIANGQI,
  opts: (args) => ({ safe: args.safe === "1" || args.safe === "true", quick: args.quick === "1" || args.quick === "true" }),
  current: xqCurrent,
  play: playXq,
  line: (rec, k) => `${rec.pair} #${k + 1}：${rec.red} 红 · ${rec.black} 黑 → ${rec.winner ?? "和"}（${rec.reason}），${rec.moves.length} 步，${(rec.ms / 1000).toFixed(1)} 秒`,
};

/** 试参数：两个配置（梯子上的 id，或者一段 persona 的 JSON）互下，不分析，只报胜负。 */
function cmdProbeXq(args) {
  const spec = (x) => XIANGQI.find((g) => g.id === x) ?? { id: "try", persona: JSON.parse(x) };
  const a = spec(args.a);
  const b = spec(args.b);
  const games = Number(args.games ?? 20);
  const seed = Number(args.seed ?? 7);
  let w = 0;
  let l = 0;
  let d = 0;
  const t0 = Date.now();
  let plies = 0;
  for (let k = 0; k < games; k++) {
    clearTable();
    const rng = makeRng(hash(`${seed}:probe:${k}`));
    const red = k % 2 === 0 ? a : b;
    const side = { [RED]: red, [XQ_BLACK]: red === a ? b : a };
    const mem = { [RED]: xqMemory(), [XQ_BLACK]: xqMemory() };
    const g = new XqGame();
    const orng = makeRng(hash(`${seed}:probe:open:${k >> 1}`));
    for (let i = 0; i < XQ_OPEN; i++) {
      const legal = g.legalMoves();
      const hits = bookMoves(g.pos).filter((e) => legal.includes(e.move));
      if (!hits.length) break;
      g.play(hits[Math.floor(orng() * hits.length)].move);
    }
    while (!g.over && g.moves.length < XQ_MAX_PLIES) {
      const { level, persona, safeLevel } = adaptiveSearch(side[g.turn]);
      const m = new XqSearch(g, level, { rng, now: xqClock(), persona, memory: persona ? mem[g.turn] : undefined, safeLevel }).run().move;
      g.play(m);
    }
    plies += g.moves.length;
    const win = g.result && g.result.winner !== null ? side[g.result.winner] : null;
    if (win === a) w++;
    else if (win === b) l++;
    else d++;
  }
  const s = (w + d / 2) / games;
  const elo = s <= 0 ? -Infinity : s >= 1 ? Infinity : -400 * Math.log10(1 / s - 1);
  console.log(`${args.a} 对 ${args.b}：${w}-${l}-${d}（${Math.round(elo)} 分），平均 ${Math.round(plies / games)} 步，${((Date.now() - t0) / 1000).toFixed(0)} 秒`);
}

/** 一局里某一方算数的步的三个特征（§3.2）。 */
function xqFeatures(rec, id, deep = false) {
  const color = rec.red === id ? RED : XQ_BLACK;
  let n = 0;
  let sum = 0;
  let bl = 0;
  let good = 0;
  rec.plies.forEach((p, k) => {
    if (p.c !== color || p.bk || p.f || p.l === null) return;
    // 前 5 回合（随机开局的几步也算在里面）
    if (Math.floor((rec.open + k) / 2) + 1 <= XQ_ROUNDS) return;
    if (Math.abs(p.b) >= DECIDED) return;
    // 局后深算：大错只看损失（≥ 250；和水平分里一样，src/level.ts 的 features）
    if (deep) {
      if (p.dd === undefined || p.dd === null || p.db === null || Math.abs(p.db) >= DECIDED) return;
      n++;
      sum += Math.min(p.dd, XQ_BLUNDER);
      if (p.dd >= XQ_BLUNDER) bl++;
      if (p.dd <= XQ_GOOD) good++;
      return;
    }
    n++;
    sum += Math.min(p.l, XQ_BLUNDER);
    if (p.g === 2) bl++;
    if (p.l <= XQ_GOOD) good++;
  });
  if (n < MIN_PLIES) return null;
  return { n, m: sum / n, b: bl / n, a: good / n };
}

/**
 * 输的一方输在哪：它最后一次「之前还没定（局势分 > −90）、这一步大错」以后，对方接着走的那一步算哪一类；
 * 那一类、那个子正好是它这一步看不见的 → 漏看；认得出类但它看得见 → 「（看得见）」；让对方有杀 → 没看到杀；都不是 → 别的大错；
 * 没有一步大错 → 慢慢输掉。
 */
function xqLossWhy(rec, loser) {
  const color = rec.red === loser ? RED : XQ_BLACK;
  const pos = new XqPosition();
  const at = [];
  for (const m of rec.moves) {
    at.push(pos.copy());
    pos.make(m);
  }
  for (let k = rec.plies.length - 1; k >= 0; k--) {
    const p = rec.plies[k];
    if (p.c !== color || p.b <= -DECIDED || p.g !== 2) continue;
    const idx = rec.open + k + 1;
    const reply = rec.moves[idx];
    if (reply === undefined) return { why: "别的大错" };
    const q = at[idx];
    const kinds = moveKinds(q, reply);
    const id = q.ids[reply & 127];
    const blind = new Set(p.bl ?? []);
    const hidden = kinds.find((kd) => blind.has(id * 8 + MISS_KINDS.indexOf(kd)));
    if (hidden) return { why: `漏看：${KIND_NAME[hidden]}`, miss: true };
    if (kinds.length) return { why: `${KIND_NAME[kinds[0]]}（看得见）` };
    // 吃了子、对方在同一格吃回来：「吃了就以为赚了」（静态搜索只看一层的那几级的漏看）
    const mine = rec.moves[idx - 1];
    if (at[idx - 1].cells[mine >> 7] && (reply >> 7) === (mine >> 7)) {
      const qs = XIANGQI.find((r) => r.id === loser)?.persona?.qs;
      return qs ? { why: "漏看：回吃", miss: true } : { why: "被吃回来（看得见）" };
    }
    if (p.w === "allowMate") return { why: "让对方有杀（没看到）" };
    return { why: "别的大错（丢子、没看回吃）" };
  }
  return { why: "慢慢输掉（没有一步大错）" };
}

function cmdReportXq(files, args) {
  const recs = readRecords(files);
  const byId = new Map(XIANGQI.map((r) => [r.id, r]));
  const opts = XIANGQI_GAME.opts(args);
  // 同一局（哪一对、第几局、两边的参数）在几个文件里都有的只算一次（分段、分进程续跑时会抄到别的文件里）
  const seen = new Set();
  const fresh = recs.filter((rec) => {
    const key = `${rec.pair}:${rec.k}:${JSON.stringify(rec.fp)}`;
    if (seen.has(key) || !xqCurrent(rec, byId, opts)) return false;
    seen.add(key);
    return true;
  });
  if (fresh.length < recs.length) console.log(`（${recs.length - fresh.length} 局是旧参数下的、或者重复的，不算）`);
  const ids = XIANGQI.map((r) => r.id).filter((id) => fresh.some((g) => g.red === id || g.black === id));
  const pairStat = new Map();
  for (const g of fresh) {
    const [a, b] = g.pair.split("-");
    const st = pairStat.get(g.pair) ?? { a, b, w: 0, l: 0, d: 0, cap: 0 };
    if (g.winner === a) st.w++;
    else if (g.winner === b) st.l++;
    else st.d++;
    if (g.reason === "cap") st.cap++;
    pairStat.set(g.pair, st);
  }
  console.log(`\n${fresh.length} 局。每一对（前一个的胜-负-和；到 ${XQ_MAX_PLIES} 步还没完的算和）：`);
  for (const st of pairStat.values()) console.log(`  ${st.a}–${st.b}：${st.w}-${st.l}-${st.d}${st.cap ? `（${st.cap} 局到上限）` : ""}`);
  const reasons = {};
  for (const g of fresh) reasons[g.reason] = (reasons[g.reason] ?? 0) + 1;
  console.log(`  怎么完的：${JSON.stringify(reasons)}`);
  const anchor = XIANGQI.find((r) => r.level === "normal").id;
  const bt = fitBT(
    ids,
    fresh.map((g) => {
      const [a, b] = g.pair.split("-");
      return { a, b, s: g.winner === a ? 1 : g.winner === b ? 0 : 0.5 };
    }),
    anchor,
  );
  const fixed = args.fixed === "1" || args.fixed === "true";
  const deep = args.deep === "1" || args.deep === "true";
  const E = new Map(ids.map((id, i) => [id, fixed ? byId.get(id).rating : bt.rating[i]]));
  console.log("\n每一级的分（Bradley-Terry，认真 = 1500；± 是一个标准差）：");
  ids.forEach((id, i) => {
    const gap = i ? bt.rating[i] - bt.rating[i - 1] : null;
    console.log(`  ${id}  ${Math.round(bt.rating[i])} ± ${Math.round(bt.sigma[i])}${gap === null ? "" : `（比上一级 +${Math.round(gap)}）`}  ${XQ_LIKE[id] ?? ""}${fixed ? `（rungs.js ${byId.get(id).rating}）` : ""}`);
  });
  const gaps = ids.slice(1).map((id, i) => E.get(id) - E.get(ids[i]));
  console.log(`  单调：${gaps.every((x) => x > 0) ? "是" : "否"}；相邻差 ${Math.round(Math.min(...gaps))}–${Math.round(Math.max(...gaps))}（要 80–150）`);

  if (opts.quick) {
    console.log(`\n（--quick：没分析，只有胜负）下这些一共 ${(fresh.reduce((sum, g) => sum + g.ms, 0) / 60000).toFixed(0)} 分钟（单进程算）。`);
    return;
  }
  // 质量 → 分（和五子棋一样：每一级的平均特征对那一级的分拟合，只用分析够得着的几级）
  const ceiling = args.ceiling ?? anchor;
  const cap = E.get(ceiling);
  const X = [];
  const meta = [];
  for (const g of fresh)
    for (const id of [g.red, g.black]) {
      const f = xqFeatures(g, id, deep);
      if (!f) continue;
      X.push([1, Math.log(1 + f.m), f.b, f.a]);
      meta.push({ id, n: f.n, f });
    }
  const groups = new Map();
  X.forEach((row, k) => {
    const id = meta[k].id;
    if (E.get(id) > cap + 1e-9) return;
    const gr = groups.get(id) ?? { sum: [0, 0, 0, 0], n: 0 };
    row.forEach((v, i) => (gr.sum[i] += v));
    gr.n++;
    groups.set(id, gr);
  });
  const GX = [];
  const Gy = [];
  for (const [id, gr] of groups)
    for (let w = 0; w < gr.n; w++) {
      GX.push(gr.sum.map((v) => v / gr.n));
      Gy.push(E.get(id));
    }
  const beta = ridge(GX, Gy);
  const lo = Math.min(...E.values()) - 200;
  const hi = cap + 200;
  const pOf = (row) => Math.max(lo, Math.min(hi, row.reduce((sum, v, i) => sum + v * beta[i], 0)));
  let ss = 0;
  let nss = 0;
  const perRung = new Map();
  X.forEach((row, k) => {
    const p = pOf(row);
    const y = E.get(meta[k].id);
    if (y <= cap + 1e-9) {
      ss += ((p - y) ** 2 * meta[k].n) / 30;
      nss++;
    }
    const st = perRung.get(meta[k].id) ?? { sum: 0, n: 0, m: 0, b: 0, a: 0, ps: [] };
    st.ps.push({ p, n: meta[k].n });
    st.sum += p;
    st.n++;
    st.m += meta[k].f.m;
    st.b += meta[k].f.b;
    st.a += meta[k].f.a;
    perRung.set(meta[k].id, st);
  });
  const sq30 = Math.sqrt(ss / nss);
  console.log(`\n质量 → 分：p = ${beta[0].toFixed(0)} + ${beta[1].toFixed(1)} · ln(1 + m) + ${beta[2].toFixed(1)} · b + ${beta[3].toFixed(1)} · a（${X.length} 份观测，截在 [${Math.round(lo)}, ${Math.round(hi)}]）`);
  console.log(`  σ_q30 = ${sq30.toFixed(0)}（要 ≤ 250；只算不比 ${ceiling} 强的几级）`);
  let worst = 0;
  for (const id of ids) {
    const st = perRung.get(id);
    if (!st) continue;
    const off = st.sum / st.n - E.get(id);
    if (E.get(id) <= cap + 1e-9) worst = Math.max(worst, Math.abs(off));
    console.log(`  ${id}：平均 p − 分 = ${off >= 0 ? "+" : ""}${off.toFixed(0)}；m ${(st.m / st.n).toFixed(1)}、大错率 ${((st.b / st.n) * 100).toFixed(1)}%、最好率 ${((st.a / st.n) * 100).toFixed(0)}%（${st.n} 份）`);
  }
  console.log(`  不比 ${ceiling} 强的几级：平均 p 离分最多 ${worst.toFixed(0)}（要 ≤ 40）；比它强的几级 p 封在 ${Math.round(hi)}（天花板）`);
  separation(ids, perRung, E);

  console.log("\n每一级像什么、输在哪：");
  for (const id of ids) {
    const mine = fresh.filter((g) => g.red === id || g.black === id);
    const lost = mine.filter((g) => g.winner && g.winner !== id);
    const why = {};
    let miss = 0;
    for (const g of lost) {
      const w = xqLossWhy(g, id);
      why[w.why] = (why[w.why] ?? 0) + 1;
      if (w.miss) miss++;
    }
    const misses = mine.flatMap((g) => g.misses[id] ?? []);
    const kinds = {};
    for (const x of misses) kinds[KIND_NAME[x]] = (kinds[KIND_NAME[x]] ?? 0) + 1;
    const len = mine.reduce((sum, g) => sum + g.moves.length, 0) / mine.length;
    const whyText = Object.entries(why)
      .sort((a, b) => b[1] - a[1])
      .map(([kk, v]) => `${kk} ${v}（${Math.round((v / lost.length) * 100)}%）`)
      .join("、");
    console.log(
      `  ${id}（${mine.length} 局，输 ${lost.length}，平均 ${len.toFixed(0)} 步）：看不见的 每局抽中 ${(misses.length / mine.length).toFixed(1)} 次 ${JSON.stringify(kinds)}\n     输在：${whyText || "—"}${lost.length ? `；漏看 ${Math.round((miss / lost.length) * 100)}%` : ""}`,
    );
  }

  console.log("\n赢定了不送（自己那边局势分 ≥ 90 以后被翻盘）：");
  let secure = 0;
  let flipped = 0;
  for (const id of ids) {
    let sN = 0;
    let f = 0;
    let dr = 0;
    for (const g of fresh) {
      if (g.red !== id && g.black !== id) continue;
      const color = g.red === id ? RED : XQ_BLACK;
      if (!g.plies.some((p) => p.c === color && p.b >= DECIDED)) continue;
      sN++;
      if (g.winner && g.winner !== id) f++;
      else if (!g.winner) dr++;
    }
    secure += sN;
    flipped += f;
    console.log(`  ${id}：${sN} 局到过 ≥ 90，被翻盘 ${f}（${sN ? ((f / sN) * 100).toFixed(1) : 0}%）${dr ? `，下成和棋 ${dr}` : ""}${byId.get(id).level ? "（原来的档）" : ""}`);
  }
  console.log(`  合计 ${secure} 局，翻盘 ${flipped}（${secure ? ((flipped / secure) * 100).toFixed(1) : 0}%，要 ≤ 3%）`);

  const ms = fresh.reduce((sum, g) => sum + g.ms, 0);
  console.log(`\n下这些一共 ${(ms / 60000).toFixed(0)} 分钟（单进程算）。`);
  console.log("\n写进 rungs.js 的：");
  console.log(`  rating: ${JSON.stringify(Object.fromEntries(ids.map((id, i) => [id, Math.round(bt.rating[i])])))}`);
  console.log(`  sigma: ${JSON.stringify(Object.fromEntries(ids.map((id, i) => [id, Math.round(bt.sigma[i])])))}`);
  console.log(`  beta: [${beta.map((b) => Math.round(b)).join(", ")}], sigmaQ30: ${Math.round(sq30)}, clamp: [${Math.round(lo)}, ${Math.round(hi)}]`);
}

/**
 * 分不分得开（局后深算）：相邻两级的 p 平均差多少、每局 p 的标准差（30 手折算）、差 ÷ 标准差（d′）。
 * d′ ≥ 1：一局就大致分得开；0.5–1：几局平均能分开；< 0.5：分不开（要靠胜负）。只报每一级至少 5 份观测的。
 */
function separation(ids, perRung, E) {
  const rows = ids
    .map((id) => ({ id, st: perRung.get(id) }))
    .filter((r) => r.st && r.st.n >= 5)
    .map(({ id, st }) => {
      const mean = st.sum / st.n;
      const sd = Math.sqrt(st.ps.reduce((a, x) => a + (x.p - mean) ** 2 * (x.n / 30), 0) / Math.max(1, st.n - 1));
      return { id, mean, sd };
    });
  console.log("\n分不分得开（相邻两级 p 的平均差 ÷ 一局 p 的标准差，30 手折算）：");
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1];
    const b = rows[i];
    const d = (b.mean - a.mean) / Math.sqrt((a.sd ** 2 + b.sd ** 2) / 2);
    console.log(`  ${a.id} → ${b.id}：分差 ${Math.round(E.get(b.id) - E.get(a.id))}；p 平均 ${Math.round(a.mean)} → ${Math.round(b.mean)}（标准差 ${Math.round(a.sd)} / ${Math.round(b.sd)}）；d′ ${d.toFixed(2)}`);
  }
}


// ── 围棋 9 路（§5.4）─────────────────────────────
//
// 和象棋一样：相邻、隔一级互下，每一手前后的局面都用对局里那套分析（web/go-analysis.js，9 路 3000 次模拟）算，buildPly 拼一手
// （损失、档、战术错），persona 的几级另存这一手看不见的块（漏看）。随机开局：两局一组，黑白各在中间 5 × 5 里随机下一手，两局换先。
// 她停一手照页面（go-engine.js 的 decide）；她认输照页面「认真」的规矩（9 路她这边胜率连续 5 手 < 5%），「棋逢对手」里每一级都这样。
// 双方停一手以后照页面判死子（DeadStones，固定种子）数子。
// 时间：persona 的几级按模拟次数；原来三档里按时间的「认真」「全力以赴」用假的钟：每问一次走 GO_CLOCK_MS（每次模拟问一次），
// 9 路小窗里切片后约 7.5 千次 / 秒（docs/features.md「围棋：自带引擎实测」），所以 1 / 7.5 毫秒：「认真」2 秒约 1.5 万次、「全力以赴」5 秒约 3.7 万次。

const GO_CLOCK_MS = 1 / 7.5;
const GO_SIZE = 9;
const GO_RESIGN_WR = 0.05;
const GO_RESIGN_RUN = 5;
/** 剔掉你的前几手（9 路前 4 手 = 每方前 2 手；开局随机摆的那一手算第一手）。 */
const GO_OPENING = 2;
const GO_BLUNDER = 20;
const GO_GOOD = 3;
const GO_LIKE = {
  Go0: "刚学会：你下哪她跟到哪，征子看不见",
  Go1: "跟着下：还是追着你的子走",
  Go2: "跟着下，挑得准一点",
  Go3: "爱吃子：见了能提的就提",
  Go4: "爱吃子，多看一点",
  Go5: "爱吃子，不太漏叫吃了",
  Go6: "守边：怕死，爱在边上围小地",
  Go7: "守边，多看一点",
  Go8: "入门：想得快",
  Go9: "= 手下留情",
  Go10: "入门，挑得准一点",
  Go11: "入门，多想一点",
  Go12: "= 认真",
  Go13: "= 全力以赴",
};
const ERR_NAME = { selfAtari: "送吃", ignoredAtari: "该逃没逃", ladder: "逃征子", fillEye: "填眼", selfFill: "自紧气", missedCapture: "该提不提", dragon: "大龙" };
const goClock = () => {
  let t = 0;
  return () => (t += GO_CLOCK_MS);
};
const goFingerprint = (r, opts) =>
  hash(JSON.stringify({ level: r.level ?? null, persona: r.persona ?? null, ...(adaptiveSearch(r).safeLevel ? { safeLevel: true } : {}), ...(opts.safe ? { safe: true } : {}), ...(opts.quick ? { quick: true } : {}) })).toString(36);
const goCurrent = (rec, byId, opts) => Object.entries(rec.fp).every(([id, fp]) => byId.has(id) && goFingerprint(byId.get(id), opts) === fp);

/** 开局的两手（格子号）：黑、白各在中间 5 × 5 里随机。 */
function goOpening(seed) {
  const rng = makeRng(seed);
  const box = [];
  for (let y = 2; y <= 6; y++) for (let x = 2; x <= 6; x++) box.push(y * GO_SIZE + x);
  const b = box[Math.floor(rng() * box.length)];
  const rest = box.filter((c) => c !== b);
  return [b, rest[Math.floor(rng() * rest.length)]];
}

/** 她下一手（一级 rung）：页面那样切片 12 ms 跑。回 { cell, winrate, blind }。 */
function goMove(g, rung, rng, mem, safe) {
  const { level, persona } = rungSearch(rung);
  const s = new GoSearch(g, { ...searchSpec(level, persona, GO_SIZE), rng, now: goClock(), persona, memory: persona ? mem : undefined, safe });
  while (!s.step(12));
  return { cell: goDecide(g, s.best), winrate: s.best.winrate, blind: s.blind ? [...s.blind] : null };
}

function playGo(ra, rb, k, seed, opts) {
  const rng = goRng(hash(`${seed}:${ra.id}-${rb.id}:${k}`));
  const black = k % 2 === 0 ? ra : rb;
  const white = black === ra ? rb : ra;
  const side = { [GO_BLACK]: black, [GO_WHITE]: white };
  const mem = { [GO_BLACK]: goMemory(), [GO_WHITE]: goMemory() };
  const low = { [GO_BLACK]: 0, [GO_WHITE]: 0 };
  const g = new GoGame({ size: GO_SIZE });
  const t0 = Date.now();
  for (const c of goOpening(hash(`${seed}:${ra.id}-${rb.id}:open:${k >> 1}`))) g.play(c);
  const open = g.moves.length;
  const plies = [];
  const analyze = (x) => (opts.quick ? null : new GoAnalysis(x, { seed: x.moves.length + 1 }).run());
  let before = analyze(g);
  let resigned = null;
  while (!g.over && g.moves.length < GO_SIZE * GO_SIZE * 3) {
    const color = g.turn;
    const rung = side[color];
    // 页面的分析说她赢定了（≥ 90）：保得住的几点交给 persona（§4.4）
    const safe = opts.safe && before && goPct(before.winrate) >= 90 ? before.top.filter((t) => goPct(t.winrate) >= 90).map((t) => t.cell) : undefined;
    const res = goMove(g, rung, rng, mem[color], safe);
    low[color] = res.winrate < GO_RESIGN_WR ? low[color] + 1 : 0;
    if (low[color] >= GO_RESIGN_RUN) {
      resigned = color;
      break;
    }
    const tac = opts.quick ? { errors: [], good: [], captured: 0 } : goTactics(g, res.cell);
    const mover = { size: GO_SIZE, turn: color };
    g.play(res.cell);
    const after = g.over ? null : analyze(g);
    const ply = opts.quick ? { loss: null, before: 0, grade: null, errors: [] } : goBuildPly({ game: mover, cell: res.cell, by: "you", turn: g.moves.length, before, after, you: color, tactic: tac });
    plies.push({
      c: color,
      m: res.cell,
      l: ply.loss,
      b: ply.before,
      g: ply.grade === "blunder" ? 2 : ply.grade === "slack" ? 1 : 0,
      ...(ply.errors.length ? { e: ply.errors.map((x) => `${x.kind}:${x.size ?? 0}`) } : {}),
      ...(res.cell === GO_PASS ? { f: 1 } : {}),
      ...(res.blind ? { bl: res.blind } : {}),
    });
    before = after;
  }
  let winner = null;
  let margin = null;
  if (resigned) winner = side[3 - resigned].id;
  else {
    const d = new DeadStones(g, { rng: goRng(7) });
    while (!d.step(1e9));
    const sc = g.score(d.best.dead);
    margin = sc.margin;
    winner = sc.winner === GO_BLACK ? black.id : sc.winner === GO_WHITE ? white.id : null;
  }
  return {
    pair: `${ra.id}-${rb.id}`,
    k,
    black: black.id,
    white: white.id,
    fp: { [ra.id]: goFingerprint(ra, opts), [rb.id]: goFingerprint(rb, opts) },
    open,
    moves: g.moves.map((m) => m.cell),
    winner,
    reason: resigned ? "resign" : "score",
    margin,
    plies,
    misses: { [black.id]: mem[GO_BLACK].misses.map((x) => x.kind), [white.id]: mem[GO_WHITE].misses.map((x) => x.kind) },
    ms: Date.now() - t0,
  };
}

const GO_GAME = {
  rungs: GO,
  opts: (args) => ({ safe: args.safe === "1" || args.safe === "true", quick: args.quick === "1" || args.quick === "true" }),
  current: goCurrent,
  play: playGo,
  line: (rec, k) => `${rec.pair} #${k + 1}：${rec.black} 黑 · ${rec.white} 白 → ${rec.winner ?? "和"}（${rec.reason}${rec.margin !== null ? ` ${rec.margin}` : ""}），${rec.moves.length} 手，${(rec.ms / 1000).toFixed(1)} 秒`,
};

/** 一局里某一方算数的手的三个特征（和 src/level.ts 的 features 一样：剔掉前 2 手、停一手、局势分 ≥ 90；战术错算大错）。deep：用 go deep 重算的 dd、db。 */
function goFeatures(rec, id, deep = false) {
  const color = rec.black === id ? GO_BLACK : GO_WHITE;
  let own = color === GO_BLACK ? 1 : rec.open >= 2 ? 1 : 0; // 开局随机摆的那一手
  let n = 0;
  let sum = 0;
  let bl = 0;
  let good = 0;
  for (const p of rec.plies) {
    if (p.c !== color) continue;
    own++;
    if (own <= GO_OPENING || p.f || p.l === null || Math.abs(p.b) >= DECIDED) continue;
    if (deep && (p.dd === undefined || p.dd === null || Math.abs(p.db) >= DECIDED)) continue;
    const tac = !!p.e;
    const loss = deep ? p.dd : p.l;
    const d = tac ? Math.max(loss, GO_BLUNDER) : loss;
    n++;
    sum += Math.min(d, GO_BLUNDER);
    if (d >= GO_BLUNDER) bl++;
    if (d <= GO_GOOD) good++;
  }
  if (n < MIN_PLIES) return null;
  return { n, m: sum / n, b: bl / n, a: good / n };
}

/**
 * 输的一方输在哪：它最后一手「之前还没定（局势分 > −90）、大错」——
 *   逃征子（那一块正是它看不见的 → 漏看：逃征子）；没逃叫吃 / 送吃 / 自紧气（一块被提的前一步）；
 *   没有战术错、但对方接下来两手里提掉它 ≥ 3 子 → 被提了大块（那一块它正看不见 → 漏看）；都不是 → 亏了一手；没有大错 → 慢慢输掉。
 * kind：这一级那一类的错（§7.3「逃了征子、被提了大块」）算不算；miss：是不是 persona 抽中看不见的。
 */
function goLossWhy(rec, loser) {
  const color = rec.black === loser ? GO_BLACK : GO_WHITE;
  // 每一手提了几子
  const g = new GoGame({ size: GO_SIZE });
  const caps = rec.moves.map((c) => (g.play(c) ? g.moves.at(-1).captured.length : 0));
  for (let k = rec.plies.length - 1; k >= 0; k--) {
    const p = rec.plies[k];
    if (p.c !== color || p.b <= -DECIDED || p.g !== 2) continue;
    const kinds = (p.e ?? []).map((x) => x.split(":")[0]);
    const blind = new Set((p.bl ?? []).map((x) => x.split(":")[0]));
    if (kinds.includes("ladder")) return blind.has("ladder") ? { why: "漏看：逃征子", miss: true, kind: true } : { why: "逃征子（看得见）", kind: true };
    if (kinds.includes("ignoredAtari")) return blind.has("atari") ? { why: "漏看：没逃叫吃", miss: true, kind: true } : { why: "没逃叫吃（看得见）", kind: true };
    if (kinds.includes("selfAtari") || kinds.includes("selfFill")) return { why: "送吃、自紧气", kind: true };
    if (kinds.length) return { why: ERR_NAME[kinds[0]] ?? kinds[0] };
    const at = rec.open + k;
    const lost = Math.max(caps[at + 1] ?? 0, caps[at + 3] ?? 0);
    if (lost >= 3) return blind.size ? { why: "漏看：被提了大块", miss: true, kind: true } : { why: "被提了大块", kind: true };
    return { why: "亏了一手（胜率掉 ≥ 20%，没有战术错）" };
  }
  return { why: "慢慢输掉（没有一手大错）" };
}

function cmdReportGo(files, args) {
  const recs = readRecords(files);
  const byId = new Map(GO.map((r) => [r.id, r]));
  const opts = GO_GAME.opts(args);
  const seen = new Set();
  const fresh = recs.filter((rec) => {
    const key = `${rec.pair}:${rec.k}:${JSON.stringify(rec.fp)}`;
    if (seen.has(key) || !goCurrent(rec, byId, opts)) return false;
    seen.add(key);
    return true;
  });
  if (fresh.length < recs.length) console.log(`（${recs.length - fresh.length} 局是旧参数下的、或者重复的，不算）`);
  // --out：把算数的局（参数对得上现在的 rungs.js、不重复）写成一个文件（给 adaptive-sim.mjs、go deep 用）
  if (args.out) writeFileSync(args.out, fresh.map((r) => JSON.stringify(r)).join("\n") + "\n");
  const ids = GO.map((r) => r.id).filter((id) => fresh.some((g) => g.black === id || g.white === id));
  const pairStat = new Map();
  for (const g of fresh) {
    const [a, b] = g.pair.split("-");
    const st = pairStat.get(g.pair) ?? { a, b, w: 0, l: 0, d: 0, resign: 0, len: 0 };
    if (g.winner === a) st.w++;
    else if (g.winner === b) st.l++;
    else st.d++;
    if (g.reason === "resign") st.resign++;
    st.len += g.moves.length;
    pairStat.set(g.pair, st);
  }
  console.log(`\n${fresh.length} 局。每一对（前一个的胜-负-和）：`);
  for (const st of pairStat.values()) console.log(`  ${st.a}–${st.b}：${st.w}-${st.l}-${st.d}（认输 ${st.resign}，平均 ${Math.round(st.len / (st.w + st.l + st.d))} 手）`);
  // 认真 = 1500；这一批里没有认真那一级（只下了一段）就拿最高的一级当 1500（只看差）
  const normalId = GO.find((r) => r.level === "normal").id;
  const anchor = ids.includes(normalId) ? normalId : ids[ids.length - 1];
  const bt = fitBT(
    ids,
    fresh.map((g) => {
      const [a, b] = g.pair.split("-");
      return { a, b, s: g.winner === a ? 1 : g.winner === b ? 0 : 0.5 };
    }),
    anchor,
  );
  const fixed = args.fixed === "1" || args.fixed === "true";
  const E = new Map(ids.map((id, i) => [id, fixed ? byId.get(id).rating : bt.rating[i]]));
  console.log(`\n每一级的分（Bradley-Terry，${anchor === normalId ? "认真" : anchor} = 1500；± 是一个标准差）：`);
  ids.forEach((id, i) => {
    const gap = i ? bt.rating[i] - bt.rating[i - 1] : null;
    console.log(`  ${id}  ${Math.round(bt.rating[i])} ± ${Math.round(bt.sigma[i])}${gap === null ? "" : `（比上一级 +${Math.round(gap)}）`}  ${GO_LIKE[id] ?? ""}`);
  });
  const gaps = ids.slice(1).map((id, i) => E.get(id) - E.get(ids[i]));
  console.log(`  单调：${gaps.every((x) => x > 0) ? "是" : "否"}；相邻差 ${gaps.map((x) => Math.round(x)).join("、")}（要 80–150）`);
  if (opts.quick) {
    console.log(`\n（--quick：没分析）下这些一共 ${(fresh.reduce((sum, g) => sum + g.ms, 0) / 60000).toFixed(0)} 分钟（单进程算）。`);
    return;
  }
  // 质量 → 分：每一级的平均特征对那一级的分（只用分析够得着的几级：分析是 3000 次模拟，和手下留情差不多深）
  const ceiling = args.ceiling ?? GO.find((r) => r.level === "easy").id;
  const cap = E.get(ceiling);
  const X = [];
  const meta = [];
  for (const g of fresh)
    for (const id of [g.black, g.white]) {
      const f = goFeatures(g, id);
      if (!f) continue;
      X.push([1, Math.log(1 + f.m), f.b, f.a]);
      meta.push({ id, n: f.n, f });
    }
  const groups = new Map();
  X.forEach((row, k) => {
    const id = meta[k].id;
    if (E.get(id) > cap + 1e-9) return;
    const gr = groups.get(id) ?? { sum: [0, 0, 0, 0], n: 0 };
    row.forEach((v, i) => (gr.sum[i] += v));
    gr.n++;
    groups.set(id, gr);
  });
  const GX = [];
  const Gy = [];
  for (const [id, gr] of groups)
    for (let w = 0; w < gr.n; w++) {
      GX.push(gr.sum.map((v) => v / gr.n));
      Gy.push(E.get(id));
    }
  const beta = ridge(GX, Gy, Number(args.ridge ?? 1e-3));
  const lo = Math.min(...E.values()) - 200;
  const hi = cap + 200;
  const pOf = (row) => Math.max(lo, Math.min(hi, row.reduce((sum, v, i) => sum + v * beta[i], 0)));
  let ss = 0;
  let nss = 0;
  const perRung = new Map();
  X.forEach((row, k) => {
    const p = pOf(row);
    const y = E.get(meta[k].id);
    if (y <= cap + 1e-9) {
      ss += ((p - y) ** 2 * meta[k].n) / 30;
      nss++;
    }
    const st = perRung.get(meta[k].id) ?? { sum: 0, n: 0, m: 0, b: 0, a: 0, ps: [] };
    st.ps.push({ p, n: meta[k].n });
    st.sum += p;
    st.n++;
    st.m += meta[k].f.m;
    st.b += meta[k].f.b;
    st.a += meta[k].f.a;
    perRung.set(meta[k].id, st);
  });
  const sq30 = Math.sqrt(ss / nss);
  console.log(`\n质量 → 分：p = ${beta[0].toFixed(0)} + ${beta[1].toFixed(1)} · ln(1 + m) + ${beta[2].toFixed(1)} · b + ${beta[3].toFixed(1)} · a（${X.length} 份观测，截在 [${Math.round(lo)}, ${Math.round(hi)}]）`);
  console.log(`  σ_q30 = ${sq30.toFixed(0)}（要 ≤ 250；只算不比 ${ceiling} 强的几级）`);
  for (const id of ids) {
    const st = perRung.get(id);
    if (!st) continue;
    const off = st.sum / st.n - E.get(id);
    console.log(`  ${id}：平均 p − 分 = ${off >= 0 ? "+" : ""}${off.toFixed(0)}；m ${(st.m / st.n).toFixed(1)}、大错率 ${((st.b / st.n) * 100).toFixed(1)}%、最好率 ${((st.a / st.n) * 100).toFixed(0)}%（${st.n} 份，平均 ${Math.round(st.ps.reduce((a, x) => a + x.n, 0) / st.n)} 手算数）`);
  }
  separation(ids, perRung, E);

  console.log("\n每一级像什么、输在哪：");
  for (const id of ids) {
    const mine = fresh.filter((g) => g.black === id || g.white === id);
    const lost = mine.filter((g) => g.winner && g.winner !== id);
    const why = {};
    let miss = 0;
    let kindN = 0;
    for (const g of lost) {
      const w = goLossWhy(g, id);
      why[w.why] = (why[w.why] ?? 0) + 1;
      if (w.miss) miss++;
      if (w.kind) kindN++;
    }
    const misses = mine.flatMap((g) => g.misses[id] ?? []);
    const kinds = {};
    for (const x of misses) kinds[x] = (kinds[x] ?? 0) + 1;
    // 自己的战术错（每局几次）
    const errs = {};
    for (const g of mine) {
      const color = g.black === id ? GO_BLACK : GO_WHITE;
      for (const p of g.plies) if (p.c === color) for (const e of p.e ?? []) errs[ERR_NAME[e.split(":")[0]]] = (errs[ERR_NAME[e.split(":")[0]]] ?? 0) + 1;
    }
    const len = mine.reduce((sum, g) => sum + g.moves.length, 0) / mine.length;
    const whyText = Object.entries(why)
      .sort((a, b) => b[1] - a[1])
      .map(([kk, v]) => `${kk} ${v}（${Math.round((v / lost.length) * 100)}%）`)
      .join("、");
    const errText = Object.entries(errs)
      .sort((a, b) => b[1] - a[1])
      .map(([kk, v]) => `${kk} ${(v / mine.length).toFixed(2)}`)
      .join("、");
    console.log(
      `  ${id}（${mine.length} 局，输 ${lost.length}，平均 ${len.toFixed(0)} 手）：看不见的块 每局 ${(misses.length / mine.length).toFixed(2)} ${JSON.stringify(kinds)}；战术错每局 ${errText || "—"}\n     输在：${whyText || "—"}${lost.length ? `；那一类（逃征子、一块被提）${Math.round((kindN / lost.length) * 100)}%，其中抽中看不见的 ${Math.round((miss / lost.length) * 100)}%` : ""}`,
    );
  }

  console.log("\n赢定了不送（自己那边局势分 ≥ 90 以后被翻盘）：");
  let secure = 0;
  let flipped = 0;
  for (const id of ids) {
    let sN = 0;
    let f = 0;
    for (const g of fresh) {
      if (g.black !== id && g.white !== id) continue;
      const color = g.black === id ? GO_BLACK : GO_WHITE;
      if (!g.plies.some((p) => p.c === color && p.b >= DECIDED)) continue;
      sN++;
      if (g.winner && g.winner !== id) f++;
    }
    secure += sN;
    flipped += f;
    console.log(`  ${id}：${sN} 局到过 ≥ 90，被翻盘 ${f}（${sN ? ((f / sN) * 100).toFixed(1) : 0}%）${byId.get(id).level ? "（原来的档）" : ""}`);
  }
  console.log(`  合计 ${secure} 局，翻盘 ${flipped}（${secure ? ((flipped / secure) * 100).toFixed(1) : 0}%，要 ≤ 3%）`);
  const ms = fresh.reduce((sum, g) => sum + g.ms, 0);
  console.log(`\n下这些一共 ${(ms / 60000).toFixed(0)} 分钟（单进程算）。`);
  console.log("\n写进 rungs.js 的：");
  console.log(`  rating: ${JSON.stringify(Object.fromEntries(ids.map((id, i) => [id, Math.round(bt.rating[i])])))}`);
  console.log(`  sigma: ${JSON.stringify(Object.fromEntries(ids.map((id, i) => [id, Math.round(bt.sigma[i])])))}`);
  console.log(`  beta: [${beta.map((b) => Math.round(b)).join(", ")}], sigmaQ30: ${Math.round(sq30)}, clamp: [${Math.round(lo)}, ${Math.round(hi)}]`);
}

/**
 * 局后深算值不值（评估用，页面上没接）：把下过的局每个局面用更多的模拟（--sims，默认 12000，对局里是 3000）重算一遍，
 * 每一手多存 dd（深算的损失）、db（深算的下之前局势分），写到 --out；再报相邻两级「分不分得开」（d′）浅的、深的各一张。
 *   node bench/ladder.mjs go deep <对局.jsonl…> --out <深算.jsonl> [--sims 12000] [--per 4] [--from Go9] [--shard 0/4] [--safe 1]
 * --per：每一对只算前几局；--from：只算两边都不比这一级弱的对子（上面几级）。已经在 --out 里的局跳过（能续跑）。
 */
function cmdDeepGo(args) {
  const out = args.out;
  if (!out) throw new Error("要 --out");
  const sims = Number(args.sims ?? 12000);
  const per = Number(args.per ?? 4);
  const [shard, shards] = (args.shard ?? "0/1").split("/").map(Number);
  const byId = new Map(GO.map((r) => [r.id, r]));
  const from = args.from ? GO.findIndex((r) => r.id === args.from) : 0;
  const at = (id) => GO.findIndex((r) => r.id === id);
  const done = new Set(existsSync(out) ? readRecords([out]).map((r) => `${r.pair}:${r.k}`) : []);
  const recs = readRecords(args._).filter((rec) => goCurrent(rec, byId, GO_GAME.opts(args)) && rec.k < per && at(rec.black) >= from && at(rec.white) >= from);
  let n = 0;
  recs.forEach((rec, i) => {
    if (i % shards !== shard || done.has(`${rec.pair}:${rec.k}`)) return;
    const t0 = Date.now();
    const g = new GoGame({ size: GO_SIZE });
    for (const c of rec.moves.slice(0, rec.open)) g.play(c);
    let before = new GoAnalysis(g, { sims, seed: g.moves.length + 1 }).run();
    for (const p of rec.plies) {
      const mover = { size: GO_SIZE, turn: g.turn };
      g.play(p.m);
      const after = g.over ? null : new GoAnalysis(g, { sims, seed: g.moves.length + 1 }).run();
      const ply = goBuildPly({ game: mover, cell: p.m, by: "you", turn: g.moves.length, before, after, you: p.c, tactic: { errors: [], good: [], captured: 0 } });
      p.dd = ply.loss;
      p.db = ply.before;
      before = after;
    }
    appendFileSync(out, JSON.stringify({ ...rec, deepSims: sims, deepMs: Date.now() - t0 }) + "\n");
    n++;
    console.log(`${rec.pair} #${rec.k + 1} 深算完（${rec.plies.length} 手，${((Date.now() - t0) / 1000).toFixed(0)} 秒）`);
  });
  console.log(`这次深算 ${n} 局`);
}

/** go deep 的结果：同一批局，浅的、深的各拟合一次（对着 rungs.js 的分、每级的平均特征），报 σ_q30 和相邻两级的 d′。 */
function cmdDeepReportGo(files, args) {
  const recs = readRecords(files);
  const ids = GO.map((r) => r.id).filter((id) => recs.some((g) => g.black === id || g.white === id));
  const E = new Map(GO.map((r) => [r.id, r.rating]));
  for (const deep of [false, true]) {
    const X = [];
    const meta = [];
    for (const g of recs)
      for (const id of [g.black, g.white]) {
        const f = goFeatures(g, id, deep);
        if (!f) continue;
        X.push([1, Math.log(1 + f.m), f.b, f.a]);
        meta.push({ id, n: f.n, f });
      }
    const groups = new Map();
    X.forEach((row, k) => {
      const gr = groups.get(meta[k].id) ?? { sum: [0, 0, 0, 0], n: 0 };
      row.forEach((v, i) => (gr.sum[i] += v));
      gr.n++;
      groups.set(meta[k].id, gr);
    });
    const GX = [];
    const Gy = [];
    for (const [id, gr] of groups)
      for (let w = 0; w < gr.n; w++) {
        GX.push(gr.sum.map((v) => v / gr.n));
        Gy.push(E.get(id));
      }
    const beta = ridge(GX, Gy, Number(args.ridge ?? 1e-3));
    const perRung = new Map();
    let ss = 0;
    X.forEach((row, k) => {
      const p = row.reduce((sum, v, i) => sum + v * beta[i], 0);
      ss += ((p - E.get(meta[k].id)) ** 2 * meta[k].n) / 30;
      const st = perRung.get(meta[k].id) ?? { sum: 0, n: 0, m: 0, b: 0, a: 0, ps: [] };
      st.ps.push({ p, n: meta[k].n });
      st.sum += p;
      st.n++;
      st.m += meta[k].f.m;
      st.b += meta[k].f.b;
      st.a += meta[k].f.a;
      perRung.set(meta[k].id, st);
    });
    console.log(`\n── ${deep ? `深算（${recs[0]?.deepSims} 次模拟）` : "浅的（对局里的 3000 次）"}：${X.length} 份观测，p = ${beta.map((b) => b.toFixed(0)).join(" , ")}；σ_q30 = ${Math.sqrt(ss / X.length).toFixed(0)}`);
    for (const id of ids) {
      const st = perRung.get(id);
      if (st) console.log(`  ${id}：m ${(st.m / st.n).toFixed(1)}、大错率 ${((st.b / st.n) * 100).toFixed(1)}%、最好率 ${((st.a / st.n) * 100).toFixed(0)}%（${st.n} 份）`);
    }
    separation(ids, perRung, E);
  }
  console.log(`\n深算一共 ${(recs.reduce((a, r) => a + (r.deepMs ?? 0), 0) / 60000).toFixed(0)} 分钟（单进程算）；每局平均 ${(recs.reduce((a, r) => a + (r.deepMs ?? 0), 0) / 1000 / Math.max(1, recs.length)).toFixed(0)} 秒。`);
}

/** 试参数：两个配置（梯子上的 id，或者一段 persona 的 JSON）互下，不分析，只报胜负。 */
function cmdProbeGo(args) {
  const spec = (x, id) => GO.find((g) => g.id === x) ?? { id, persona: JSON.parse(x) };
  const a = spec(args.a, "A");
  const b = spec(args.b, "B");
  if (a.id === b.id) b.id = `${b.id}'`;
  const games = Number(args.games ?? 20);
  const seed = Number(args.seed ?? 7);
  let w = 0;
  let l = 0;
  let d = 0;
  const t0 = Date.now();
  for (let k = 0; k < games; k++) {
    const rec = playGo(a, b, k, seed, { quick: true });
    if (rec.winner === a.id) w++;
    else if (rec.winner === b.id) l++;
    else d++;
  }
  const s = (w + d / 2) / games;
  const elo = s <= 0 ? -Infinity : s >= 1 ? Infinity : -400 * Math.log10(1 / s - 1);
  console.log(`${args.a} 对 ${args.b}：${w}-${l}-${d}（${Math.round(elo)} 分），${((Date.now() - t0) / 1000).toFixed(0)} 秒`);
}

// ── 命令行 ─────────────────────────────

function parse(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) out[argv[i].slice(2)] = argv[++i];
    else out._.push(argv[i]);
  }
  return out;
}

const [game, what, ...rest] = process.argv.slice(2);
const main = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/").split("/").pop());
if (!main) {
  // 被测试引进来的时候不跑命令行
} else if (game === "xiangqi") {
  if (what === "play") cmdPlay(parse(rest), XIANGQI_GAME);
  else if (what === "report") cmdReportXq(parse(rest)._, parse(rest));
  else if (what === "probe") cmdProbeXq(parse(rest));
  else console.log("用法见文件开头");
} else if (game === "go") {
  if (what === "play") cmdPlay(parse(rest), GO_GAME);
  else if (what === "report") cmdReportGo(parse(rest)._, parse(rest));
  else if (what === "probe") cmdProbeGo(parse(rest));
  else if (what === "deep") cmdDeepGo(parse(rest));
  else if (what === "deep-report") cmdDeepReportGo(parse(rest)._, parse(rest));
  else console.log("用法见文件开头");
} else if (game !== "gomoku") console.log("node bench/ladder.mjs gomoku|xiangqi|go play|report|probe …（用法见文件开头）");
else if (what === "play") cmdPlay(parse(rest));
else if (what === "report") cmdReport(parse(rest)._, parse(rest));
else if (what === "probe") cmdProbe(parse(rest));
else console.log("用法见文件开头");

export { features, fitBT, goFeatures, goLossWhy, lossWhy, toPct, xqFeatures, xqLossWhy };
