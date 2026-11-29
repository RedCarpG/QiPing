// 象棋局势分的尺度 S 和关键时刻阈值的自对弈校准（docs/xiangqi.md §2.4，照五子棋的做法）。两步：
//   1. 下：「全力」对「让着你」（红黑轮换），每个局面都用分析（xiangqi-analysis.js 的 Analysis）算一遍，存进 JSON 行文件：
//        node <打包后的这个文件> play <局数> <输出文件> [种子]
//   2. 算：拿存下的局面，按几种 S 重算每一步的局势分、档、关键时刻，看「强的一方被标大错 ÷ 弱的一方」和每局好棋、突变几次：
//        node <打包后的这个文件> report <文件…>
// 这个文件引了 src/xiangqi-moments.ts，要先用 esbuild 打包（仓库里有）：
//   npx esbuild bench/xiangqi-calibrate.mjs --bundle --platform=node --format=esm --outfile=/tmp/xq-cal.mjs
// 这里一口气跑（不切片），每步的时间按 Node 里的速度缩短了（见 BUDGET），三档之间的差距照旧。

import { appendFileSync, readFileSync } from "node:fs";
import { Analysis, buildPly } from "../web/xiangqi-analysis.js";
import { Search, clearTable } from "../web/xiangqi-engine.js";
import { BLACK, Game, RED, ROOK, KNIGHT, CANNON } from "../web/xiangqi-rules.js";
import { worth } from "../web/xiangqi-tactics.js";
import { judgeXq, freshXqMoments, XQ_MOMENT } from "../src/xiangqi-moments.ts";

/** 每步多少毫秒（Node 里不切片，约是小窗里的 2–3 倍快）。 */
const BUDGET = { strong: 700, weak: 150, analysis: 300 };
const MAX_PLIES = 240;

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

function analyze(g) {
  return new Analysis(g, { budgetMs: BUDGET.analysis }).run();
}

function play(n, out, seed) {
  const rng = makeRng(seed);
  for (let i = 0; i < n; i++) {
    clearTable();
    const g = new Game();
    const strong = i % 2 === 0 ? RED : BLACK;
    const raws = [analyze(g)];
    const t0 = Date.now();
    while (!g.over && g.moves.length < MAX_PLIES) {
      const mine = g.turn === strong;
      const r = new Search(g, mine ? "hard" : "easy", { rng, budgetMs: mine ? BUDGET.strong : BUDGET.weak }).run();
      if (r.move < 0 || !g.play(r.move)) break;
      raws.push(g.over ? null : analyze(g));
    }
    const res = g.result ? (g.result.winner === null ? "draw" : g.result.winner === strong ? "strong" : "weak") : "cap";
    appendFileSync(out, JSON.stringify({ strong, moves: g.moves, raws, res, reason: g.result?.reason ?? "cap" }) + "\n");
    console.log(`第 ${i + 1} 局：${res}（${g.result?.reason ?? "到上限"}），${g.moves.length} 步，${((Date.now() - t0) / 1000).toFixed(0)} 秒`);
  }
}

function majors(pos) {
  let n = 0;
  for (const c of [RED, BLACK]) {
    const m = pos.material(c);
    n += m[ROOK] * 2 + m[KNIGHT] + m[CANNON];
  }
  return n;
}

/** 一局按 S 重算：「主人」= 弱的一方（让着你那档最像你）。 */
function score(rec, scale) {
  const g = new Game();
  const you = rec.strong === RED ? BLACK : RED;
  const plies = [];
  const caps = [];
  const st = freshXqMoments();
  const out = { blunderStrong: 0, blunderWeak: 0, slackStrong: 0, slackWeak: 0, moments: {}, must: 0, plies: rec.moves.length, why: {}, at: {}, sac: [0, 0] };
  rec.moves.forEach((m, k) => {
    const pos = g.pos.copy();
    const by = g.turn === you ? "you" : "her";
    const cap = pos.cells[m >> 7] ? { role: pos.roleAt(m >> 7), worth: worth(pos, m >> 7), by } : { role: 0, worth: 0, by };
    const ply = buildPly({ pos, move: m, by, turn: k + 1, before: rec.raws[k], after: rec.raws[k + 1], you, scale });
    g.play(m);
    caps.push(cap);
    plies[k] = ply;
    const strongMove = by === "her";
    if (ply.grade === "blunder") {
      strongMove ? out.blunderStrong++ : out.blunderWeak++;
      const w = `${strongMove ? "强" : "弱"}:${ply.why}`;
      out.why[w] = (out.why[w] ?? 0) + 1;
    }
    // 只看损失的话，几条线各标多少次大错（强 / 弱）
    for (const t of [200, 250, 300, 350, 400]) {
      if ((ply.loss ?? 0) >= t || ply.why === "allowMate" || ply.why === "missedMate") {
        const key = `${t}`;
        out.at[key] ??= [0, 0];
        out.at[key][strongMove ? 0 : 1]++;
      }
    }
    if (ply.sac) out.sac[strongMove ? 0 : 1]++;
    if (ply.grade === "slack") strongMove ? out.slackStrong++ : out.slackWeak++;
    const mo = judgeXq(ply, plies, { caps, book: false, round: g.round, majors: majors(g.pos) }, st);
    if (mo) {
      out.moments[mo.id] = (out.moments[mo.id] ?? 0) + 1;
      if (mo.weight === "must") out.must++;
      st.lastMust && (st.lastMust.done = true);
    }
  });
  return out;
}

/** 好棋、突变的阈值换几种（S 取 400）看每局几次。 */
function variants(recs) {
  const keep = { ...XQ_MOMENT };
  for (const [swing, goodGain] of [[30, 20], [25, 15], [20, 15], [20, 10]]) {
    Object.assign(XQ_MOMENT, { swing, goodGain });
    const all = recs.map((r) => score(r, 400));
    const n = (id) => (all.reduce((a, x) => a + (x.moments[id] ?? 0), 0) / all.length).toFixed(2);
    console.log(`突变 ≥ ${swing}、好棋涨 ≥ ${goodGain}：每局 突变 ${n("swing")}、好棋 ${n("you-good")}、时刻共 ${(all.reduce((a, x) => a + Object.values(x.moments).reduce((p, v) => p + v, 0), 0) / all.length).toFixed(1)}`);
  }
  Object.assign(XQ_MOMENT, keep);
}

function report(files) {
  const recs = files.flatMap((f) => readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)));
  const res = {};
  for (const r of recs) res[r.res] = (res[r.res] ?? 0) + 1;
  const len = recs.reduce((a, r) => a + r.moves.length, 0) / recs.length;
  console.log(`${recs.length} 局（全力对让着你）：${JSON.stringify(res)}，平均 ${len.toFixed(0)} 步`);
  variants(recs);
  for (const scale of [300, 400, 500, 600, 800]) {
    const all = recs.map((r) => score(r, scale));
    const sum = (f) => all.reduce((a, x) => a + f(x), 0);
    const ids = {};
    for (const x of all) for (const [k, v] of Object.entries(x.moments)) ids[k] = (ids[k] ?? 0) + v;
    const per = Object.entries(ids)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${k} ${(v / all.length).toFixed(2)}`)
      .join("，");
    if (scale === 400) {
      const why = {};
      const at = {};
      for (const x of all) {
        for (const [k, v] of Object.entries(x.why)) why[k] = (why[k] ?? 0) + v;
        for (const [k, v] of Object.entries(x.at)) at[k] = [(at[k]?.[0] ?? 0) + v[0], (at[k]?.[1] ?? 0) + v[1]];
      }
      console.log(`大错的原因（强 / 弱）：${JSON.stringify(why)}`);
      console.log(`损失到这么多算大错时（强 / 弱）：${Object.entries(at).map(([k, v]) => `${k} 分 ${v[0]} / ${v[1]}（${(v[0] / v[1]).toFixed(2)}）`).join("，")}`);
      console.log(`弃子（强 / 弱）：${sum((x) => x.sac[0])} / ${sum((x) => x.sac[1])}`);
    }
    console.log(
      `S = ${scale}：大错 强 ${sum((x) => x.blunderStrong)} / 弱 ${sum((x) => x.blunderWeak)}；亏了 强 ${sum((x) => x.slackStrong)} / 弱 ${sum((x) => x.slackWeak)}；` +
        `每局时刻 ${(sum((x) => Object.values(x.moments).reduce((a, v) => a + v, 0)) / all.length).toFixed(1)}（must ${(sum((x) => x.must) / all.length).toFixed(1)}）\n  ${per}`,
    );
  }
}

const [what, ...rest] = process.argv.slice(2);
if (what === "play") play(Number(rest[0] ?? 10), rest[1] ?? "xq-cal.jsonl", Number(rest[2] ?? 20261115));
else if (what === "report") report(rest);
else console.log("用法见文件开头");
