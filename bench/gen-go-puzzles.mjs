// 生成围棋死活题库（docs/board-games/journey-design.md §4.3「围棋（R4）」）：web/puzzles/go-life.json，每题一行。固定种子，同一个种子出同一份。
//
// 做法：形库（bench/go-shapes.mjs，眼位 + 放在角上 / 边上 / 中间）→ 围着眼位摆守方的墙、外面挨着摆攻方的墙 → 随机加外气（0–3 口）、
// 多一两颗子（眼位里点一颗、自己填一颗、墙上缺一块、外气上扳一颗）→ 随机转到棋盘的哪个角、哪条边，变出几千个局部；
// 每个局部两种题都试：你（黑）先杀、你（黑）先活。求解器 web/solvers/go.js 证：
//   · 净杀 / 净活（她劫材无限也成）；第一手唯一（别的第一手、脱先都不成）；不下就已经定了的不要；
//   · 深度 N（你最少下几手「定了」，她每一步挑最难缠的应），1–6；
//   · 劫：只有你劫材无限才成的第一手记在 ko 里（页面说「这样是劫」）；最好的结果只是劫的局部不收（劫题要另做页面，先数个数）。
// 去重：8 种对称、颜色都一样的算一道。按深度、区域大小分五档，每档挑一些（种子洗过）。
//
//   node bench/gen-go-puzzles.mjs [--count 9000] [--seed 20261117] [--workers 4] [--out web/puzzles/go-life.json]
//
// 区域最多 13 个空点（§4.3 写 ≤ 14；13 个以内页面里一手一手核都很快）。

import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { rng, salt, shuffled } from "../web/journey/cards.js";
import { BLACK, Game, WHITE } from "../web/go-rules.js";
import { analyze } from "../web/solvers/go.js";
import { SHAPES, cellsOfShape } from "./go-shapes.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const N = 9;
const REGION_MAX = 13;
const DEPTH_LIMIT = 6;
const arg = (name, d) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : d;
};

const inside = (x, y) => x >= 0 && y >= 0 && x < N && y < N;
const id = (x, y) => y * N + x;
const xyOf = (c) => [c % N, Math.floor(c / N)];
const DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
const nb = (c) =>
  DIRS.map(([dx, dy]) => [xyOf(c)[0] + dx, xyOf(c)[1] + dy])
    .filter(([x, y]) => inside(x, y))
    .map(([x, y]) => id(x, y));

/** 8 种对称（棋盘的）：k 0–7。 */
function sym(c, k) {
  let [x, y] = xyOf(c);
  if (k & 4) [x, y] = [y, x];
  if (k & 1) x = N - 1 - x;
  if (k & 2) y = N - 1 - y;
  return id(x, y);
}

/**
 * 摆一个局部（守方 O、攻方 X 的说法；颜色最后按题定）。回 { def, att, region, shape, place } 或 null（摆不下、不合规矩）。
 */
export function build(shape, place, r) {
  let pts = cellsOfShape(shape.rows);
  // 形自己转一下：转置（角上的转了还在角上）、左右翻（边上、中间）
  if (r() < 0.5) pts = pts.map((p) => ({ ...p, x: p.y, y: p.x }));
  const w = Math.max(...pts.map((p) => p.x)) + 1;
  const h = Math.max(...pts.map((p) => p.y)) + 1;
  if (place !== "corner" && r() < 0.5) pts = pts.map((p) => ({ ...p, x: w - 1 - p.x }));
  let ox = 0;
  let oy = 0;
  if (place === "side") {
    if (w + 4 > N) return null;
    ox = 2 + Math.floor(r() * (N - w - 3));
  } else if (place === "center") {
    if (w + 4 > N || h + 4 > N) return null;
    ox = 2 + Math.floor(r() * (N - w - 3));
    oy = 2 + Math.floor(r() * (N - h - 3));
  }
  const E = new Map();
  for (const p of pts) {
    if (!inside(p.x + ox, p.y + oy)) return null;
    E.set(id(p.x + ox, p.y + oy), p.k);
  }
  // 守方的墙：离眼位一格（8 个方向）的点
  const D = new Set();
  for (const c of E.keys()) {
    const [x, y] = xyOf(c);
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++) {
        if (!inside(x + dx, y + dy)) continue;
        const q = id(x + dx, y + dy);
        if (!E.has(q)) D.add(q);
      }
  }
  // 攻方的墙：挨着守方的墙（4 个方向）的点
  const A = new Set();
  for (const c of D) for (const q of nb(c)) if (!E.has(q) && !D.has(q)) A.add(q);
  // 外气：攻方墙上挨着守方的几颗拿掉，外面那一面补上攻方的子
  const out = new Set();
  const libs = [0, 0, 1, 1, 1, 2, 2, 3][Math.floor(r() * 8)];
  const cand = shuffled([...A].filter((c) => nb(c).some((q) => D.has(q))), r);
  for (const L of cand.slice(0, libs)) {
    A.delete(L);
    out.add(L);
    for (const q of nb(L)) if (!E.has(q) && !D.has(q) && !out.has(q)) A.add(q);
  }
  // 多一两颗子
  const def = new Set([...D, ...[...E].filter(([, k]) => k === "o").map(([c]) => c)]);
  const att = new Set([...A, ...[...E].filter(([, k]) => k === "x").map(([c]) => c)]);
  const region = new Set([...[...E].filter(([, k]) => k === "#").map(([c]) => c), ...out]);
  const mods = [0, 1, 1, 1, 2, 2][Math.floor(r() * 6)];
  const did = [];
  for (let k = 0; k < mods; k++) {
    const op = ["inX", "inO", "dent", "gap", "hane"][Math.floor(r() * 5)];
    const empties = [...region].filter((c) => E.has(c));
    const wall = [...def].filter((c) => D.has(c) && nb(c).some((q) => E.has(q)));
    if (op === "inX" && empties.length > 2) {
      const c = empties[Math.floor(r() * empties.length)];
      region.delete(c);
      att.add(c);
      did.push(op);
    } else if (op === "inO" && empties.length > 2) {
      const c = empties[Math.floor(r() * empties.length)];
      region.delete(c);
      def.add(c);
      did.push(op);
    } else if (op === "dent" && wall.length > 3) {
      const c = wall[Math.floor(r() * wall.length)];
      def.delete(c);
      att.add(c);
      did.push(op);
    } else if (op === "gap" && wall.length > 3) {
      const c = wall[Math.floor(r() * wall.length)];
      def.delete(c);
      region.add(c);
      for (const q of nb(c)) if (!E.has(q) && !def.has(q) && !region.has(q) && !att.has(q)) att.add(q);
      did.push(op);
    } else if (op === "hane" && out.size) {
      const list = [...out].filter((c) => region.has(c));
      if (!list.length) continue;
      const c = list[Math.floor(r() * list.length)];
      region.delete(c);
      att.add(c);
      did.push(op);
    }
  }
  if (region.size < 2 || region.size > REGION_MAX) return null;
  // 区域要关得住：每个区域里的点，四周是区域、子或者边
  for (const c of region) for (const q of nb(c)) if (!region.has(q) && !def.has(q) && !att.has(q)) return null;
  return { def: [...def], att: [...att], region: [...region], mods: did, libs };
}

/** 守方最大的那一块（目标）；摆不出来（有没气的块）回 null。 */
function targetOf(black, white, defColor) {
  let g;
  try {
    g = new Game({ size: N, setup: { black, white, turn: BLACK } });
  } catch {
    return null;
  }
  const b = g.board;
  const heads = new Map();
  for (let i = 0; i < N * N; i++) {
    const p = b.pt(i);
    if (b.c[p] !== defColor) continue;
    const h = b.head[p];
    if (!heads.has(h)) heads.set(h, []);
    heads.get(h).push(i);
  }
  let best = null;
  for (const list of heads.values()) if (!best || list.length > best.length) best = list;
  return best;
}

/** 一个局部在 8 种对称下最小的写法（去重用）。 */
function canon(p) {
  let best = null;
  for (let k = 0; k < 8; k++) {
    const s = (list) => list.map((c) => sym(c, k)).sort((a, b) => a - b).join(",");
    const key = `${p.goal}|${s(p.black)}|${s(p.white)}|${s(p.region)}`;
    if (best === null || key < best) best = key;
  }
  return best;
}

/** 第 i 个候选：摆、转、两种题各证一遍。回能用的题（0–2 道）。 */
function candidate(i, seed) {
  const r = rng(salt(seed, `cand:${i}`));
  const shape = SHAPES[i % SHAPES.length];
  const place = shape.at[Math.floor(r() * shape.at.length)];
  const loc = build(shape, place, r);
  if (!loc) return [];
  const k = Math.floor(r() * 8);
  const out = [];
  for (const goal of ["kill", "live"]) {
    // 你执黑先走：杀题黑是攻方，活题黑是守方
    const black = (goal === "kill" ? loc.att : loc.def).map((c) => sym(c, k));
    const white = (goal === "kill" ? loc.def : loc.att).map((c) => sym(c, k));
    const region = loc.region.map((c) => sym(c, k));
    const target = targetOf(black, white, goal === "kill" ? WHITE : BLACK);
    if (!target) continue;
    const p = { size: N, black, white, region, target, you: BLACK, goal };
    let a;
    try {
      a = analyze(p, { nodeLimit: 1_500_000, depthMax: DEPTH_LIMIT });
    } catch {
      continue;
    }
    if (!a) continue;
    if (a.already || a.ok.length !== 1 || !Number.isFinite(a.depth)) {
      if (!a.already && !a.ok.length && a.ko.length) out.push({ koOnly: true, goal });
      continue;
    }
    out.push({ ...p, n: a.depth, first: a.ok[0], ko: a.ko, shape: `${shape.name}（${{ corner: "角", side: "边", center: "中" }[place]}）`, seed: i, nodes: a.nodes, key: canon(p) });
  }
  return out;
}

/** 档：深度为主，区域大的、第一手离目标远一点的加一档（1–5）。 */
export function levelOf(p) {
  let lv = Math.min(5, p.n);
  if (p.n <= 2 && p.region.length >= 9) lv++;
  return Math.max(1, Math.min(5, lv));
}

if (isMainThread) {
  const COUNT = Number(arg("count", 9000));
  const SEED = Number(arg("seed", 20261117)) >>> 0;
  const WORKERS = Number(arg("workers", 4));
  const OUT = arg("out", join(here, "..", "web", "puzzles", "go-life.json"));
  const t0 = Date.now();
  const parts = await Promise.all(
    Array.from({ length: WORKERS }, (_, w) =>
      new Promise((res, rej) => {
        const wk = new Worker(fileURLToPath(import.meta.url), { workerData: { from: w, step: WORKERS, count: COUNT, seed: SEED }, argv: [] });
        wk.on("message", res);
        wk.on("error", rej);
      }),
    ),
  );
  const all = parts.flat().sort((a, b) => a.seed - b.seed || (a.goal < b.goal ? -1 : 1));
  const koOnly = all.filter((p) => p.koOnly).length;
  const seen = new Set();
  const uniq = [];
  for (const p of all) {
    if (p.koOnly || seen.has(p.key)) continue;
    seen.add(p.key);
    uniq.push(p);
  }
  // 每档挑多少（不够就全要）
  const WANT = { 1: 130, 2: 150, 3: 150, 4: 120, 5: 100 };
  const r = rng(salt(SEED, "pick"));
  const byLevel = { 1: [], 2: [], 3: [], 4: [], 5: [] };
  for (const p of uniq) byLevel[levelOf(p)].push(p);
  const bank = [];
  for (let lv = 1; lv <= 5; lv++) {
    // 杀、活一半一半（够的话）
    const list = shuffled(byLevel[lv], r);
    const kill = list.filter((p) => p.goal === "kill");
    const live = list.filter((p) => p.goal === "live");
    const half = Math.ceil(WANT[lv] / 2);
    const take = [...kill.slice(0, Math.max(half, WANT[lv] - live.length)), ...live.slice(0, Math.max(half, WANT[lv] - kill.length))].slice(0, WANT[lv]);
    for (const p of take.sort((a, b) => a.seed - b.seed || (a.goal < b.goal ? -1 : 1))) bank.push({ ...p, level: lv });
  }
  const rows = bank.map((p, k) => {
    const sort = (l) => l.slice().sort((a, b) => a - b);
    return JSON.stringify({ id: `gl-${String(k + 1).padStart(3, "0")}`, size: N, black: sort(p.black), white: sort(p.white), region: sort(p.region), target: sort(p.target), you: p.you, goal: p.goal, n: p.n, first: p.first, ko: sort(p.ko), level: p.level, shape: p.shape, seed: p.seed });
  });
  writeFileSync(OUT, `[\n${rows.join(",\n")}\n]\n`);
  const stat = (list, f) => Object.entries(list.reduce((m, p) => ((m[f(p)] = (m[f(p)] ?? 0) + 1), m), {})).map(([k, v]) => `${k}:${v}`).join(" ");
  console.log(`候选 ${COUNT} 个局部 × 2 种题；证过的 ${all.length - koOnly}（去重后 ${uniq.length}），最好只是劫的 ${koOnly}；收 ${bank.length} 道 → ${OUT}`);
  console.log(`去重后按档 ${stat(uniq, levelOf)}；按深度 ${stat(uniq, (p) => p.n)}；杀/活 ${stat(uniq, (p) => p.goal)}`);
  console.log(`题库按档 ${stat(bank, (p) => p.level)}；按深度 ${stat(bank, (p) => p.n)}；杀/活 ${stat(bank, (p) => p.goal)}；区域 ${stat(bank, (p) => p.region.length)}`);
  console.log(`形 ${stat(bank, (p) => p.shape)}`);
  console.log(`用了 ${Math.round((Date.now() - t0) / 1000)} 秒`);
} else {
  const { from, step, count, seed } = workerData;
  const out = [];
  for (let i = from; i < count; i += step) out.push(...candidate(i, seed));
  parentPort.postMessage(out);
}
