// 天气管奇遇（docs/board-games/gufeng-refs.md §5 第二步）前后，每趟碰到奇遇的机会：只生成地图，不下棋，几秒跑完。
// 用法（仓库根目录）：node bench/odd-sky-sim.mjs [趟数=4000] [五子棋的权重] [象棋的权重]
//   「以前」= 不看天气、哪层奇遇权重都是 0.8（map.js 的 ODD_WEIGHT）；「现在」= newRun（只放在合天气的层、权重 run.js 的 ODD_WEIGHT_SKY，按险途几档）。
//   后两个参数给了就拿它们（每档一样）代替 ODD_WEIGHT_SKY 试（调权重用）。
// 量三样：地图上至少有一格奇遇的趟（%）、每趟几格、你走的那条路上碰得到奇遇的趟（%，每层随手挑一条往上的路）。险途 0–5 各算一遍再平均。

import { LAYERS, makeMap } from "../web/journey/map.js";
import { levelSpec, newRun, oddWeightOf } from "../web/journey/run.js";
import { journeySkies, oddLayers } from "../web/journey/weather.js";
import { rng } from "../web/journey/cards.js";

const N = Number(process.argv[2]) || 4000;
const W = { gomoku: Number(process.argv[3]) || null, xiangqi: Number(process.argv[4]) || null };

const odds = (map) => map.layers.flat().filter((n) => n.type === "odd");
/** 随手走一条路（每层在 next 里随机挑），碰没碰到奇遇格。 */
function walkHits(map, r) {
  let node = map.layers[0][0];
  while (node.next.length) {
    const id = node.next[Math.floor(r() * node.next.length)];
    const [l, i] = id.split("-").map(Number);
    node = map.layers[l][i];
    if (node.type === "odd") return true;
  }
  return false;
}

const pct = (x) => `${(x * 100).toFixed(1)}%`;
for (const game of ["gomoku", "xiangqi"]) {
  console.log(`\n${game}（每档 ${N} 趟；现在的权重 ${W[game] ?? [0, 1, 2, 3, 4, 5].map((sv) => oddWeightOf(game, sv)).join(" / ")}）`);
  console.log("险途 | 以前：有奇遇 · 每趟几格 · 路上碰到 | 现在：有奇遇 · 每趟几格 · 路上碰到 | 现在各种奇遇");
  const sum = { a: [0, 0, 0], b: [0, 0, 0] };
  for (let sv = 0; sv <= 5; sv++) {
    const a = [0, 0, 0];
    const b = [0, 0, 0];
    const kinds = {};
    for (let k = 0; k < N; k++) {
      const seed = (k * 2654435761 + sv * 97 + 13) >>> 0;
      const before = makeMap(seed, { odd: true });
      const n0 = odds(before).length;
      a[0] += n0 > 0;
      a[1] += n0;
      a[2] += walkHits(before, rng(seed ^ 0x5bd1));
      let after;
      if (!W[game]) after = newRun({ game, seed, serious: sv, odd: true });
      else {
        const oddAt = oddLayers(journeySkies(seed, game, LAYERS, sv), game);
        after = { game, seed, serious: sv, map: makeMap(seed, { odd: true, oddAt, oddWeight: W[game] }), cards: [], boss: { rules: [] }, usedPuzzles: [], v: 2 };
      }
      const list = odds(after.map);
      b[0] += list.length > 0;
      b[1] += list.length;
      b[2] += walkHits(after.map, rng(seed ^ 0x5bd1));
      if (!W[game])
        for (const n of list) {
          const s = levelSpec(after, n, game === "xiangqi" ? {} : []);
          const key = `${s.odd}${s.met ? `/${s.met}` : "/不合天气"}`;
          kinds[key] = (kinds[key] ?? 0) + 1;
        }
    }
    for (let j = 0; j < 3; j++) {
      sum.a[j] += a[j] / N;
      sum.b[j] += b[j] / N;
    }
    const kindText = Object.entries(kinds)
      .map(([k, v]) => `${k} ${(v / N).toFixed(2)}`)
      .join(" · ");
    console.log(`  ${sv}  | ${pct(a[0] / N)} · ${(a[1] / N).toFixed(2)} · ${pct(a[2] / N)} | ${pct(b[0] / N)} · ${(b[1] / N).toFixed(2)} · ${pct(b[2] / N)} | ${kindText}`);
  }
  console.log(`平均 | ${pct(sum.a[0] / 6)} · ${(sum.a[1] / 6).toFixed(2)} · ${pct(sum.a[2] / 6)} | ${pct(sum.b[0] / 6)} · ${(sum.b[1] / 6).toFixed(2)} · ${pct(sum.b[2] / 6)}`);
}
