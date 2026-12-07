// 把 temper-sim.mjs 分片（--shard i/N）的输出合起来，打一张 markdown 表（每级一行 + 合起来）。
//   node bench/temper-merge.mjs a.json b.json …
// 带 --drift 跑的才有「配对差」：同一局种子带性子 / 不带各下一遍，得分差的均值（pp）± 标准误，平均损失、大错率看「对面那个她」（水平分的输入）。

import { readFileSync } from "node:fs";

const files = process.argv.slice(2).filter((x) => !x.startsWith("--"));
const by = new Map();
const order = [];
for (const f of files) {
  const d = JSON.parse(readFileSync(f, "utf8"));
  for (const r of d.raw) {
    if (!by.has(r.rung)) {
      by.set(r.rung, { rung: r.rung, games: 0, score: 0, lossT: [], lossP: [], blT: 0, blP: 0, swaps: 0, tMoves: 0, switches: 0, moodGames: 0, dScore: [], pOn: [], pOff: [], pBigOn: 0, pBigOff: 0 });
      order.push(r.rung);
    }
    const a = by.get(r.rung);
    for (const k of ["games", "score", "blT", "blP", "swaps", "tMoves", "switches", "moodGames", "pBigOn", "pBigOff"]) a[k] += r[k];
    for (const k of ["lossT", "lossP", "dScore", "pOn", "pOff"]) for (const x of r[k]) a[k].push(x);
  }
}
const sum = (a) => a.reduce((s, x) => s + x, 0);
const avg = (a) => sum(a) / Math.max(1, a.length);
const se = (a) => {
  const m = avg(a);
  return Math.sqrt(sum(a.map((y) => (y - m) ** 2)) / Math.max(1, a.length - 1) / Math.max(1, a.length));
};
const p1 = (x) => (Math.round(x * 1000) / 10).toString();
const f2 = (x) => (Math.round(x * 100) / 100).toString();
const rows = order.map((id) => by.get(id));
const all = rows.reduce(
  (t, r) => {
    for (const k of ["games", "score", "blT", "blP", "swaps", "tMoves", "switches", "moodGames", "pBigOn", "pBigOff"]) t[k] += r[k];
    for (const k of ["lossT", "lossP", "dScore", "pOn", "pOff"]) t[k].push(...r[k]);
    return t;
  },
  { rung: "合起来", games: 0, score: 0, lossT: [], lossP: [], blT: 0, blP: 0, swaps: 0, tMoves: 0, switches: 0, moodGames: 0, dScore: [], pOn: [], pOff: [], pBigOn: 0, pBigOff: 0 },
);
const line = (r) => {
  const sc = r.score / r.games;
  const seS = Math.sqrt(0.25 / r.games);
  const lT = avg(r.lossT);
  const lP = avg(r.lossP);
  const cells = [
    r.rung,
    r.games,
    `${p1(sc)}% ± ${p1(seS)}`,
    r.dScore.length ? `${p1(avg(r.dScore))} ± ${p1(se(r.dScore))}` : "—",
    `${f2(lT)} / ${f2(lP)}（${lP ? (lT / lP >= 1 ? "+" : "") + p1(lT / lP - 1) : "—"}%）`,
    `${p1(r.blT / Math.max(1, r.lossT.length))} / ${p1(r.blP / Math.max(1, r.lossP.length))}`,
    r.dScore.length ? `${f2(avg(r.pOn))} / ${f2(avg(r.pOff))}（${p1(avg(r.pOn) / avg(r.pOff) - 1)}%）· ${p1(r.pBigOn / Math.max(1, r.pOn.length))} / ${p1(r.pBigOff / Math.max(1, r.pOff.length))}` : "—",
    `${p1(r.swaps / Math.max(1, r.tMoves))}%`,
    f2(r.swaps / r.games),
    f2(r.switches / r.games),
    `${p1(r.moodGames / r.games)}%`,
  ];
  return `| ${cells.join(" | ")} |`;
};
console.log("| 级 | 局 | 带性子得分 ± 标准误 | 配对差 pp ± 标准误 | 平均损失 带 / 不带（相对） | 大错率 % 带 / 不带 | 对面的她：平均损失 带 / 不带 · 大错率 | 换着率 | 换 / 局 | 情绪切换 / 局 | 有情绪的局 |");
console.log("|---|---|---|---|---|---|---|---|---|---|---|");
for (const r of rows) console.log(line(r));
console.log(line(all));
