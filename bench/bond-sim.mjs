// 棋缘的模拟（docs/board-games/bond.md §3.2、plan-done.md §9 Q1）：几种人照各自的习惯下 90 天（再看到 365 天），每到一个阶段是第几天。
// 用的就是 src/bond.ts 的 addGame / addReview（esbuild 现编一份），固定种子，每种人跑 200 次取中位数。
//   node bench/bond-sim.mjs [天数=90] [次数=200] [种子=20261115]
// 输入的「这个人怎么下」是估计（胜率、好棋、复盘），写在下面 PEOPLE 里；结果写进 docs/features.md「棋缘」那一节。

import { build } from "esbuild";
import { fileURLToPath } from "node:url";

const src = fileURLToPath(new URL("../src/bond.ts", import.meta.url));
const out = await build({ entryPoints: [src], bundle: true, write: false, format: "esm", platform: "node" });
const bond = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
const { STAGES, addGame, addReview, emptyBond } = bond;

const [daysArg = "90", runsArg = "200", seedArg = "20261115"] = process.argv.slice(2);
const DAYS = Number(daysArg);
const RUNS = Number(runsArg);

/** 每天几盘（星期几 0 = 周日）、认真 / 全力的比例、你的胜率、每局几次好棋、多少局复盘。 */
const PEOPLE = [
  { id: "daily1", name: "一天一盘", games: () => 1, hard: 0.2, win: 0.4, goods: 0.6, review: 0.3 },
  { id: "daily8", name: "一天八盘", games: () => 8, hard: 0.2, win: 0.4, goods: 0.6, review: 0.15 },
  { id: "weekend", name: "只周末下（每天 3 盘）", games: (dow) => (dow === 0 || dow === 6 ? 3 : 0), hard: 0.2, win: 0.4, goods: 0.6, review: 0.3 },
  // 设计里估「照常下」用的：每周 4 天、每天 2 盘、一半复盘
  { id: "usual", name: "照常（每周 4 天 × 2 盘，一半复盘）", games: (dow) => ([1, 3, 5, 6].includes(dow) ? 2 : 0), hard: 0.2, win: 0.4, goods: 0.6, review: 0.5 },
];

function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const START = new Date(2026, 10, 16, 20, 0, 0).getTime(); // 周一
const DAY = 86_400_000;

function run(p, rng, days) {
  const d = emptyBond();
  const reached = new Array(STAGES.length).fill(null);
  reached[0] = 0;
  let seq = 0;
  for (let day = 0; day < days; day++) {
    const dow = new Date(START + day * DAY).getDay();
    const n = p.games(dow);
    for (let k = 0; k < n; k++) {
      const at = START + day * DAY + k * 15 * 60_000;
      const level = rng() < p.hard ? "hard" : "normal";
      const r = rng();
      const result = r < p.win ? "you" : r < p.win + 0.03 ? "draw" : "her";
      const goods = rng() < p.goods ? (rng() < 0.4 ? 2 : 1) : 0;
      // 翻盘：赢的局里 1/6 是先落后到 −60 以下
      const scores = result !== "her" && rng() < 1 / 6 ? [0, -70, -20, 30] : [0, 10];
      const turns = 20 + Math.floor(rng() * 30);
      const moves = [++seq, ...Array.from({ length: turns - 1 }, (_, i) => i)];
      const out = addGame(d, {
        game: "gomoku",
        mode: "play",
        level,
        result,
        resigned: false,
        turns,
        yourMoves: Math.floor(turns / 2),
        thinkMs: Math.floor(turns / 2) * 5000,
        blunders: rng() < 0.5 ? 1 : 0,
        goods,
        undos: 0,
        scores,
        moves,
        at,
        recordId: `r${seq}`,
      });
      if (rng() < p.review) addReview(d, { recordId: `r${seq}`, points: 2, seconds: 90, at: at + 5 * 60_000 });
      for (let s = 1; s < STAGES.length; s++) if (reached[s] === null && d.stage >= s) reached[s] = day + 1;
      void out;
    }
  }
  return reached;
}

const median = (xs) => {
  const v = xs.filter((x) => x !== null).sort((a, b) => a - b);
  if (v.length < xs.length / 2) return null;
  return v[Math.floor(xs.length / 2)] ?? v.at(-1);
};
const range = (xs) => {
  const v = xs.filter((x) => x !== null).sort((a, b) => a - b);
  return v.length ? `${v[0]}–${v.at(-1)}` : "—";
};

const rows = [];
for (const p of PEOPLE) {
  const rng = mulberry(Number(seedArg) + p.id.length);
  const all = Array.from({ length: RUNS }, () => run(p, rng, DAYS));
  const cells = STAGES.slice(1).map((_, i) => {
    const xs = all.map((r) => r[i + 1]);
    const m = median(xs);
    const hit = xs.filter((x) => x !== null).length;
    return m === null ? `没到（${hit}/${RUNS} 次到了）` : `第 ${m} 天（${range(xs)}${hit < RUNS ? `，${hit}/${RUNS} 次到了` : ""}）`;
  });
  rows.push([p.name, ...cells]);
}

console.log(`${DAYS} 天，每种人 ${RUNS} 次，种子 ${seedArg}；格子里是中位数（最早–最晚）`);
console.log(`| 怎么下 | ${STAGES.slice(1).map((s) => s.name).join(" | ")} |`);
console.log(`|---|${STAGES.slice(1).map(() => "---").join("|")}|`);
for (const r of rows) console.log(`| ${r.join(" | ")} |`);
