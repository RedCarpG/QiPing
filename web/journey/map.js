// @ts-check
// 游历的地图（docs/board-games/journey-design.md §4.1）：6 层，从下往上——第 1 层开局 1 格，第 2–5 层每层 2–3 格（相邻层的格子连线，
// 往上走每次选一条），第 6 层关主 1 格（地图一开就亮出来：是她的哪种状态、带哪条规则）。
// 生成由这一趟的种子定；生成时检查每一条路：时间估计加起来在 15–30 分钟以内、至少有一个茶歇或棋摊、不连着两个精英。
// 不合格换个种子（同一个起点种子 + 第几次）再生成，最多 200 次；都不行用一张固定的（单测锁住它合格）。不碰 DOM。

import { rng, salt } from "./cards.js";

/** 每种格的时间估计（分钟，§4.1 那张表的中间值；R2 以后用你实际的用时改）。 */
export const MINUTES = { start: 2, puzzle: 2, game: 5, defend: 3, elite: 4, tea: 0.5, stall: 0.5, odd: 5, boss: 6 };
/** 围棋（R4）：9 路的「局」一盘要久得多（你下 25–30 手）；按这张表估，生成器自己就少放「局」。 */
export const GO_MINUTES = { start: 2, puzzle: 2, game: 8, defend: 2.5, elite: 5, tea: 0.5, stall: 0.5, odd: 6, boss: 9 };
export const PATH_MIN = 15;
export const PATH_MAX = 30;
export const LAYERS = 6;
export const TYPE_NAME = { start: "开局", puzzle: "题", game: "局", defend: "守", elite: "精英", tea: "茶歇", stall: "棋摊", odd: "奇遇", boss: "关主" };
/** 下棋的格（茶歇、棋摊不算「一关」）。 */
export const PLAYS = new Set(["start", "puzzle", "game", "defend", "elite", "odd", "boss"]);

/** 奇遇格的权重（pickType 那张表）：不看天气时 0.8；天气管奇遇以后只放在合天气的层，权重按每种棋调高，
 * 让每趟碰到奇遇的机会和以前差不多（bench/odd-sky-sim.mjs 量的，每趟有奇遇格约 56%）。 */
export const ODD_WEIGHT = 0.8;

/**
 * 生成一张地图。opts.odd：奇遇格解锁了没有；opts.oddAt：每层遇不遇得上奇遇（weather.js 的 oddLayers，不给就哪层都行）、
 * opts.oddWeight：合条件的层奇遇的权重（默认 ODD_WEIGHT）。回 { layers: [[{ id, layer, idx, type, next: [id] }]] }（第 0 层开局、第 5 层关主）。
 */
export function makeMap(seed, opts = {}) {
  for (let k = 0; k < 200; k++) {
    const m = tryMap(salt(seed, `map:${k}`), opts);
    if (checkMap(m, opts.minutes).ok) return m;
  }
  return FIXED();
}

function tryMap(seed, { odd = false, minutes = null, oddAt = null, oddWeight = ODD_WEIGHT } = {}) {
  const go = minutes === GO_MINUTES;
  const r = rng(seed);
  const counts = [1, 2 + Math.floor(r() * 2), 2 + Math.floor(r() * 2), 2 + Math.floor(r() * 2), 2 + Math.floor(r() * 2), 1];
  const layers = counts.map((n, layer) =>
    Array.from({ length: n }, (_, idx) => ({ id: `${layer}-${idx}`, layer, idx, type: layer === 0 ? "start" : layer === LAYERS - 1 ? "boss" : pickType(r, layer, odd && (!oddAt || !!oddAt[layer]), go, oddWeight), next: /** @type {string[]} */ ([]) })),
  );
  // 连线：下一层每格连一段连着的格子（[lo, hi]），一格接一格往右挪、不回头，所以线不交叉；每格至少一条往上、每格至少一条从下来。
  for (let l = 0; l < LAYERS - 1; l++) {
    const a = layers[l];
    const b = layers[l + 1];
    let prevHi = -1;
    a.forEach((node, j) => {
      const last = j === a.length - 1;
      const lo = j === 0 ? 0 : prevHi + 1 <= b.length - 1 && r() < 0.6 ? prevHi + 1 : prevHi;
      // 后面的格子还要能把剩下的接住（每格最多再往右两格）
      const need = b.length - 1 - (a.length - 1 - j) * 2;
      const hi = last ? b.length - 1 : Math.min(b.length - 1, Math.max(need, lo + (r() < 0.5 ? 1 : 0)));
      node.next = b.slice(lo, hi + 1).map((t) => t.id);
      prevHi = hi;
    });
  }
  return { layers };
}

/** 第 2–5 层（layer 1–4）的格：越往上精英越多、题越少；奇遇解锁了才有。围棋（go）的局长，局少放一点、题多一点。 */
function pickType(r, layer, odd, go = false, oddWeight = ODD_WEIGHT) {
  /** @type {[string, number][]} */
  const w = [
    ["puzzle", layer <= 2 ? 3 : go ? 2.5 : 2],
    ["game", go ? 1.6 : 2.5],
    ["defend", 1.5],
    ["elite", layer >= 2 ? (go ? 0.9 : 1.2) : 0],
    ["tea", go ? 0.9 : 1.2],
    ["stall", layer >= 2 ? 0.8 : 0],
    ["odd", odd ? oddWeight : 0],
  ];
  const sum = w.reduce((s, [, x]) => s + x, 0);
  let t = r() * sum;
  for (const [type, x] of w) {
    t -= x;
    if (t < 0) return type;
  }
  return "puzzle";
}

export const nodeById = (map, id) => {
  const [l, i] = String(id).split("-").map(Number);
  return map.layers[l]?.[i] ?? null;
};

/** 所有从开局到关主的路（格子 id 的列表）。 */
export function paths(map) {
  const out = [];
  const walk = (node, acc) => {
    const list = [...acc, node.id];
    if (!node.next.length) return out.push(list);
    for (const id of node.next) walk(nodeById(map, id), list);
  };
  walk(map.layers[0][0], []);
  return out;
}

export const pathMinutes = (map, path, table = MINUTES) => path.reduce((s, id) => s + table[nodeById(map, id).type], 0);

/** 查一张地图（§4.1 的三条）：回 { ok, problems, minutes: [每条路的分钟] }。table：每种格几分钟（围棋用 GO_MINUTES）。 */
export function checkMap(map, table = MINUTES) {
  const problems = [];
  const ps = paths(map);
  const minutes = ps.map((p) => pathMinutes(map, p, table ?? MINUTES));
  if (map.layers.length !== LAYERS) problems.push("层数不对");
  ps.forEach((p, k) => {
    const types = p.map((id) => nodeById(map, id).type);
    if (minutes[k] < PATH_MIN || minutes[k] > PATH_MAX) problems.push(`${p.join("→")} 估 ${minutes[k]} 分钟`);
    if (!types.some((t) => t === "tea" || t === "stall")) problems.push(`${p.join("→")} 没有茶歇、棋摊`);
    for (let j = 1; j < types.length; j++) if (types[j] === "elite" && types[j - 1] === "elite") problems.push(`${p.join("→")} 连着两个精英`);
  });
  for (const layer of map.layers.slice(0, -1)) for (const n of layer) if (!n.next.length) problems.push(`${n.id} 没有往上的路`);
  return { ok: problems.length === 0, problems, minutes };
}

/** 都生成不出来时的那张（单测锁住它合格）。 */
export function FIXED() {
  const L = (layer, types) => types.map((type, idx) => ({ id: `${layer}-${idx}`, layer, idx, type, next: [] }));
  const layers = [L(0, ["start"]), L(1, ["puzzle", "game"]), L(2, ["tea", "defend"]), L(3, ["game", "stall"]), L(4, ["elite", "puzzle"]), L(5, ["boss"])];
  layers[0][0].next = ["1-0", "1-1"];
  layers[1][0].next = ["2-0"];
  layers[1][1].next = ["2-0", "2-1"];
  layers[2][0].next = ["3-0"];
  layers[2][1].next = ["3-1"];
  layers[3][0].next = ["4-0", "4-1"];
  layers[3][1].next = ["4-1"];
  layers[4][0].next = ["5-0"];
  layers[4][1].next = ["5-0"];
  return { layers };
}
