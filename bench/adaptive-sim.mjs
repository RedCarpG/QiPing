// 「跟着你」的重抽模拟（docs/adaptive-level.md §7.2、§7.3、§4.7）：不再真下。「模拟的你」是梯子上的某一级 Y（真实的分 E_Y 已知）；
// 「跟着你」挑了她用 r 级时，从 bench/ladder.mjs 下过的对局里抽一局 Y 对 r 的（没有这一对就按 Bradley-Terry 的胜率抽胜负、
// 质量特征从 Y 和离 r 最近的那一级下的局里抽），把胜负和 Y 那一方的着法喂给 src/level.ts（esbuild 现编一份，和 bond-sim.mjs 一样）。
// 试探局（§4.7）：Y 下到第 8、16 手（五子棋数 Y 的子，象棋数 Y 出了开局库以后的步）按 checkpoint 换级，
// 换了以后后半局接上一局 Y 对新那一级的（拼起来）。
//
//   node bench/adaptive-sim.mjs gomoku|xiangqi|go <ladder.mjs play 的 jsonl…> [--runs 1000] [--games 40] [--seed 20261115]
//        [--scale 2] [--step 25] [--cap 200] [--w 0.5] [--probe-sigma 250] [--prior 1500] [--points 120|0]   （试别的常数；--points 0 是按级数挪）
//        [--only shift] [--shift-by obs|mu|self] [--shift-avg 150] [--shift-each 100] [--shift-count 2] [--shift-games 3] [--shift-sigma 120]
//        [--shift-base 8] [--shift-p 1|0] [--shift-by llr|cusum --shift-delta 200 --shift-noise 170 --shift-h 3 --shift-q 1|0]
//
// --deep 1（局后深算）：质量那份用对局里存的深算分差（ladder.mjs play --deep 1），换算用 src/level.ts 的 cfg.deep；
// --dscale、--dbeta '{"beta":[…],"sigmaQ30":…,"clamp":[…]}' 试别的。试探局的检查点还用浅的（对局里只有浅的）。
//
// 突变（L3，§6.1、§7.3 最后两条）：第 20 局把「模拟的你」换成高两级 / 低两级，看换了以后 ≤ 3 局里判出来的比例、
// 「棋逢对手」5 局内跟到新的一级附近（±1 级）的比例；不换的跑 100 局，数判出飞跃或下滑几次（冷却关掉数原始的，
// 和一天 3 局、冷却 14 天的两种）。用的是 src/level.ts 的 detectShift / markShift。
//
// 结果写进 docs/features.md「跟着你」「跟着你：象棋」。CI 不跑。

import { build } from "esbuild";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const src = fileURLToPath(new URL("../src/level.ts", import.meta.url));
const out = await build({ entryPoints: [src], bundle: true, write: false, format: "esm", platform: "node", logLevel: "error" });
const L = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

function parse(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) o[argv[i].slice(2)] = argv[++i];
    else o._.push(argv[i]);
  }
  return o;
}

const [game, ...rest] = process.argv.slice(2);
if (game !== "gomoku" && game !== "xiangqi" && game !== "go") {
  console.log("node bench/adaptive-sim.mjs gomoku|xiangqi|go <jsonl…>");
  process.exit(0);
}
const XQ = game === "xiangqi";
/** 围棋 9 路（bench/ladder.mjs go 的对局）：每手存损失 l、下之前的局势分 b、战术错 e、停一手 f；开局各随机摆一手。 */
const GO = game === "go";
const args = parse(rest);
const RUNS = Number(args.runs ?? 1000);
const GAMES = Number(args.games ?? 40);
const base = XQ ? L.XIANGQI_CONFIG : GO ? L.GO9_CONFIG : L.GOMOKU_CONFIG;
const cfg = {
  ...base,
  tuning: {
    qualityScale: Number(args.scale ?? base.tuning.qualityScale),
    biasStep: Number(args.step ?? base.tuning.biasStep),
    biasCap: Number(args.cap ?? base.tuning.biasCap),
    resultW: Number(args.w ?? base.tuning.resultW),
  },
  ...(args.points !== undefined ? { stepPoints: Number(args.points) || undefined } : {}),
};
if (args["probe-sigma"]) cfg.probe = { ...cfg.probe, maxSigma: Number(args["probe-sigma"]) };
cfg.shift = {
  ...cfg.shift,
  ...(args["shift-by"] ? { by: args["shift-by"] } : {}),
  ...(args["shift-avg"] ? { avg: Number(args["shift-avg"]) } : {}),
  ...(args["shift-each"] ? { each: Number(args["shift-each"]) } : {}),
  ...(args["shift-count"] ? { eachCount: Number(args["shift-count"]) } : {}),
  ...(args["shift-games"] ? { games: Number(args["shift-games"]) } : {}),
  ...(args["shift-sigma"] ? { maxSigma: Number(args["shift-sigma"]) } : {}),
  ...(args["shift-base"] ? { base: Number(args["shift-base"]) } : {}),
  ...(args["shift-p"] ? { needP: args["shift-p"] === "1" } : {}),
  ...(args["shift-delta"] ? { delta: Number(args["shift-delta"]) } : {}),
  ...(args["shift-noise"] ? { noise: Number(args["shift-noise"]) } : {}),
  ...(args["shift-h"] ? { h: Number(args["shift-h"]) } : {}),
  ...(args["shift-q"] ? { useQuality: args["shift-q"] === "1" } : {}),
  ...(args["shift-agree"] ? { agree: Number(args["shift-agree"]) } : {}),
  ...(args["shift-mumax"] ? { muMax: args["shift-mumax"] === "none" ? undefined : Number(args["shift-mumax"]) } : {}),
  // 只看局后深算过的局（默认）；--shift-deep 0 照以前（没有深算时的「改之前」）
  ...(args["shift-deep"] ? { needDeep: args["shift-deep"] === "1" } : {}),
};
if (args.prior) cfg.prior = Number(args.prior);
/** --deep 1：质量那份用局后深算（对局得是 ladder.mjs play --deep 1 下的）；--dscale 试深算的 σ_q 再乘几。 */
const DEEP = args.deep === "1" || args.deep === "true";
if (DEEP && !cfg.deep) throw new Error("src/level.ts 里这种棋还没有 deep（深算的换算）");
if (DEEP && args.dscale) cfg.deep = { ...cfg.deep, qualityScale: Number(args.dscale) };
if (DEEP && args.dbeta) cfg.deep = { ...cfg.deep, quality: JSON.parse(args.dbeta) };
/** 这一局喂给水平分的着法：深算的或者浅的。 */
const fed = (moves, dmoves) => (DEEP ? { moves: dmoves, deep: true, shallow: moves } : { moves });
if (DEEP && args.mix) cfg.deep = { ...cfg.deep, mix: args.mix };

const ladder = cfg.ladder;
const ids = ladder.map((r) => r.id);
const E = new Map(ladder.map((r) => [r.id, r.rating]));
const idx = new Map(ids.map((id, i) => [id, i]));

// ── 对局：每一局每一方的着法（开局摆的子当成前几手的空位，和 bench/ladder.mjs 的「前 4 手」一样）────

const recs = args._.flatMap((f) =>
  readFileSync(f, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l)),
);
/** pool[Y][r]：Y 对 r 的局（Y 那一方）：{ moves: YourMove[], s, plies } */
const pool = new Map(ids.map((id) => [id, new Map()]));
for (const rec of recs) {
  const sides = GO
    ? [
        [rec.black, rec.white, 1, 1],
        [rec.white, rec.black, 2, 1],
      ]
    : XQ
    ? [
        [rec.red, rec.black, 0, Math.ceil(rec.open / 2)],
        [rec.black, rec.red, 1, Math.floor(rec.open / 2)],
      ]
    : [
        [rec.black, rec.white, 1, 2],
        [rec.white, rec.black, 2, 1],
      ];
  for (const [me, opp, color, pad] of sides) {
    if (!pool.has(me) || !E.has(opp)) continue;
    // 开局摆的那几手：五子棋当成前几手的空位；象棋是开局库里随机走的（book）
    const head = Array.from({ length: pad }, () => ({ before: null, diff: null, ...(XQ ? { book: true } : {}) }));
    const own = rec.plies
      .filter((p) => p.c === color)
      .map((p) => (GO ? { before: p.b, diff: p.l, ...(p.f ? { only: true } : {}), ...(p.e ? { tac: true } : {}) } : XQ ? { before: p.b, diff: p.l, ...(p.f ? { only: true } : {}), ...(p.bk ? { book: true } : {}) } : { before: p.b, diff: p.d, ...(p.f ? { only: true } : {}) }));
    // 局后深算的（--deep 1）：深算过的手换成深算的分，别的不算（和 src/level.ts 的 deepMoves 一样）；试探局的检查点照旧用浅的
    const dOwn = rec.plies
      .filter((p) => p.c === color)
      .map((p) => ({ before: "dd" in p ? p.db : p.b, diff: "dd" in p ? p.dd : null, ...(p.f ? { only: true } : {}), ...(XQ && p.bk ? { book: true } : {}) }));
    const s = rec.winner === me ? 1 : rec.winner === opp ? 0 : 0.5;
    const m = pool.get(me);
    if (!m.has(opp)) m.set(opp, []);
    m.get(opp).push({ moves: [...head, ...own], dmoves: [...head, ...dOwn], s, plies: XQ || GO ? rec.moves.length : rec.plies.length + 3 });
  }
}
console.log(
  `${game}：${recs.length} 局对局（${ids.length} 级）；每种「模拟的你」跑 ${RUNS} 遍、每遍 ${GAMES} 局；常数：σ_q × ${cfg.tuning.qualityScale}、bias 每局 ${cfg.tuning.biasStep}（封 ±${cfg.tuning.biasCap}）、胜负权重 ${cfg.tuning.resultW}、一局挪 ${cfg.stepPoints ? `按分差（${cfg.stepPoints} 分）` : "按级数"}`,
);
/** 检查点「Y 的第 cp 手」到了没有：五子棋数子；象棋数出了开局库以后的步（和 src/index.ts 的 countedUpTo 一样）。到了回 slice 的终点，没到 −1。 */
function upTo(moves, cp) {
  if (!XQ) return moves.length >= cp ? cp : -1;
  let n = 0;
  for (let k = 0; k < moves.length; k++) if (!moves[k].book && ++n === cp) return k + 1;
  return -1;
}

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
const rng = mulberry(Number(args.seed ?? 20261115));
const pick = (list) => list[Math.floor(rng() * list.length)];

/** Y 对 r 的一局：有这一对就抽一局；没有就按分的胜率抽胜负、着法从 Y 和离 r 最近的那一级的局里抽。eY 是 Y 的真分（突变、偏差用）。 */
function draw(Y, r, eY = E.get(Y)) {
  const m = pool.get(Y);
  if (m.has(r) && eY === E.get(Y)) return pick(m.get(r));
  const near = [...m.keys()].sort((a, b) => Math.abs(idx.get(a) - idx.get(r)) - Math.abs(idx.get(b) - idx.get(r)))[0];
  const g = pick(m.get(near));
  const p = L.expected(eY, E.get(r));
  return { ...g, s: rng() < p ? 1 : 0 };
}

/**
 * 一遍：Y 冷启动（没记录 → 试探局），下 games 局。回每一局之后的 { mu, sigma, rung, s, bias, probe }，第一局 16 手以后她那一级。
 * opts.pShift：「人那样偏的」质量整体挪多少；opts.eY：Y 的真分（不在梯子上的人，试探局那条用）。
 */
function runOnce(Y, games, opts = {}) {
  let st = L.startProbe(L.freshState(0, cfg.prior));
  const eY = opts.eY ?? E.get(Y);
  const trace = [];
  let firstAfter16 = null;
  const cps = [];
  for (let k = 0; k < games; k++) {
    const at = k * 3_600_000;
    const plan = L.planGame(st, cfg);
    let rung = plan.rung.id;
    let g = draw(Y, rung, eY);
    let moves = g.moves;
    let dmoves = g.dmoves;
    let turns = g.plies;
    const segments = [{ rung, from: 1 }];
    if (plan.probe) {
      let switches = 0;
      PROBE: for (const [ci, cp] of cfg.probe.checkpoints.entries()) {
        const end = upTo(moves, cp);
        if (end < 0) break;
        const to = L.checkpoint(st, moves.slice(0, end), rung, { index: ci, switches }, cfg);
        if (!to) continue;
        cps.push({ ci, up: idx.get(to.id) > idx.get(rung) });
        // 后半局接上 Y 对新那一级的一局（她换级的那一手起；新那一局没那么长就只用它的胜负）
        const h = draw(Y, to.id, eY);
        g = h;
        moves = [...moves.slice(0, end), ...h.moves.slice(Math.min(end, h.moves.length))];
        dmoves = [...dmoves.slice(0, end), ...h.dmoves.slice(Math.min(end, h.dmoves.length))];
        turns = Math.max(turns, h.plies, end * 2 + 2);
        segments.push({ rung: to.id, from: end * 2 + 1 });
        rung = to.id;
        switches++;
        if (switches >= L.PROBE.maxSwitches) break PROBE;
      }
      // 第一局下到了第 16 手（Y 的子）才算「16 手以后她那一级」
      if (k === 0 && upTo(moves, cfg.probe.checkpoints[1]) >= 0) firstAfter16 = rung;
    }
    st = L.observe(st, { at, ...fed(moves, dmoves), s: g.s, segments, turns, probe: plan.probe, pShift: opts.pShift ?? 0 }, cfg);
    st = { ...st, rung: plan.probe ? segments[segments.length - 1].rung : plan.rung.id };
    if (plan.probe) st = L.afterProbe(st);
    trace.push({ mu: st.mu, sigma: st.sigma, rung: plan.rung.id, s: g.s, bias: st.bias, probe: plan.probe });
  }
  return { trace, firstAfter16, cps };
}

const pct = (x) => `${(x * 100).toFixed(0)}%`;
const fmt = (x, d = 0) => (x >= 0 ? "+" : "") + x.toFixed(d);

// ── §7.3 中间几条 ─────────────────────────────
const ONLY_SHIFT = args.only === "shift";
if (!ONLY_SHIFT) {

console.log("\n每种「模拟的你」（冷启动，从试探局开始）：");
console.log("  Y     E_Y   第8局后|μ−E|≤100  |μ−E|≤2σ  第11–40局胜率  每局挪几级  同一级连着几局  第40局μ−E");
const all = { acc: 0, accN: 0, cov: 0, covN: 0, w: 0, wN: 0, moves: 0, movesN: 0, runs: 0, runsN: 0 };
const rows = [];
for (const Y of ids) {
  let acc = 0;
  let cov = 0;
  let covN = 0;
  let w = 0;
  let wN = 0;
  let mv = 0;
  let mvN = 0;
  let stay = 0;
  let stayN = 0;
  let end = 0;
  for (let run = 0; run < RUNS; run++) {
    const { trace } = runOnce(Y, GAMES);
    if (Math.abs(trace[7].mu - E.get(Y)) <= 100) acc++;
    for (const t of trace) {
      covN++;
      if (Math.abs(t.mu - E.get(Y)) <= 2 * t.sigma) cov++;
    }
    for (let k = 10; k < trace.length; k++) {
      w += trace[k].s;
      wN++;
      if (k > 10) {
        mv += Math.abs(idx.get(trace[k].rung) - idx.get(trace[k - 1].rung));
        mvN++;
      }
    }
    // 同一级连着待几局（第 11 局起）
    let len = 1;
    for (let k = 11; k < trace.length; k++) {
      if (trace[k].rung === trace[k - 1].rung) len++;
      else {
        stay += len;
        stayN++;
        len = 1;
      }
    }
    stay += len;
    stayN++;
    end += trace[trace.length - 1].mu - E.get(Y);
  }
  const edge = Y === ids[0] || Y === ids[ids.length - 1];
  const row = { Y, acc: acc / RUNS, cov: cov / covN, win: w / wN, mv: mv / mvN, stay: stay / stayN, end: end / RUNS, edge };
  rows.push(row);
  all.acc += acc;
  all.accN += RUNS;
  all.cov += cov;
  all.covN += covN;
  if (!edge) {
    all.w += w;
    all.wN += wN;
  }
  all.moves += mv;
  all.movesN += mvN;
  all.runs += stay;
  all.runsN += stayN;
  console.log(
    `  ${Y}  ${String(E.get(Y)).padStart(5)}  ${pct(row.acc).padStart(10)}  ${pct(row.cov).padStart(13)}  ${pct(row.win).padStart(9)}${edge ? "（两头）" : "        "}  ${row.mv.toFixed(2).padStart(6)}  ${row.stay.toFixed(1).padStart(10)}  ${fmt(row.end).padStart(10)}`,
  );
}
const winAll = all.w / all.wN;
const midRows = rows.filter((r) => !r.edge);
console.log(`\n§7.3：`);
console.log(`  估得准：第 8 局后 |μ − E_Y| ≤ 100 —— 合起来 ${pct(all.acc / all.accN)}（要 ≥ 80%）；每个 Y ${rows.map((r) => `${r.Y} ${pct(r.acc)}`).join("、")}`);
console.log(`  把握说得对：|μ − E_Y| ≤ 2σ —— ${pct(all.cov / all.covN)}（要 90–98%）`);
console.log(
  `  胜率：第 11–40 局，除了两头合起来 ${pct(winAll)}（要 55% ± 5%）；每个 Y ${midRows.map((r) => `${r.Y} ${pct(r.win)}`).join("、")}（要 55% ± 12%）`,
);
console.log(`  不来回晃：第 11 局以后每局平均挪 ${(all.moves / all.movesN).toFixed(2)} 级（要 ≤ 0.4）；同一级连着待 ${(all.runs / all.runsN).toFixed(1)} 局（要 ≥ 3）`);

// 偏差：质量整体好 100 / 差 100 的人
console.log("\n偏差拉得回来（「人那样偏的」：质量整体好 100 分 / 差 100 分；Y 是中间几级）：");
for (const shift of [100, -100]) {
  let offset = 0;
  let n = 0;
  let w = 0;
  let wN = 0;
  let muErr = 0;
  for (const Y of ids.slice(2, -2)) {
    for (let run = 0; run < Math.ceil(RUNS / 2); run++) {
      const { trace } = runOnce(Y, GAMES, { pShift: shift });
      const last = trace[trace.length - 1];
      offset += -last.bias / shift;
      muErr += last.mu - E.get(Y);
      n++;
      for (let k = 10; k < trace.length; k++) {
        w += trace[k].s;
        wN++;
      }
    }
  }
  console.log(`  质量${shift > 0 ? "好" : "差"} 100：第 40 局 bias 抵掉 ${pct(offset / n)}（要 ≥ 60%）；μ − E_Y 平均 ${fmt(muErr / n)}；第 11–40 局胜率 ${pct(w / wN)}（要 55% ± 8%）`);
}

// 试探局（§4.7）：真实水平比起点（G0）高 300、600 分的人
console.log(`\n试探局（§4.7；真实水平 = ${cfg.probe.start} + 300 / + 600，不在梯子上，胜负按分抽、着法从离得最近的那一级抽）：`);
for (const up of [300, 600]) {
  const eY = E.get(cfg.probe.start) + up;
  const Y = ids[L.nearest(cfg, eY)];
  let ok = 0;
  let near = 0;
  let reached = 0;
  let downLate = 0;
  let probeGames = 0;
  let err = 0;
  let sig = 0;
  const after16 = new Map();
  for (let run = 0; run < RUNS; run++) {
    const { trace, firstAfter16, cps } = runOnce(Y, 4, { eY });
    const n = trace.filter((t) => t.probe).length;
    probeGames += n;
    const after = trace[n - 1];
    if (Math.abs(after.mu - eY) <= 150) ok++;
    err += after.mu - eY;
    sig += after.sigma;
    if (firstAfter16) after16.set(firstAfter16, (after16.get(firstAfter16) ?? 0) + 1);
    if (firstAfter16) {
      reached++;
      if (Math.abs(idx.get(firstAfter16) - L.nearest(cfg, eY)) <= 2) near++;
    }
    downLate += cps.filter((c) => !c.up && c.ci > 0).length;
  }
  console.log(
    `  + ${up}（${eY}，最近的是 ${Y}）：试探局完了 |μ − E_Y| ≤ 150 的 ${pct(ok / RUNS)}（要 ≥ 80%）；第一局下到第 16 手的 ${pct(reached / RUNS)}，其中 16 手以后离 E_Y ≤ 2 级的 ${pct(near / Math.max(1, reached))}（要 ≥ 70%）；平均试探 ${(probeGames / RUNS).toFixed(1)} 局；第二个检查点往下换 ${downLate} 次（要 0）；试探完 μ − E_Y 平均 ${fmt(err / RUNS)}、σ 平均 ${(sig / RUNS).toFixed(0)}；第一局 16 手以后她在 ${[...after16].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([r, n]) => `${r} ${pct(n / RUNS)}`).join("、")}`,
  );
}
}

// ── 突变（L3：§6.1、§7.3 最后两条）─────────────────────────────

/**
 * 一遍：冷启动（试探局）下 games 局；第 switchAt 局（从 1 数）起「模拟的你」换成 Y2（null 是不换）。每局更新完判一次突变，判了就 markShift。
 * gap：两局隔多久（毫秒）；cooldown：false 时把冷却关掉（数原始的）。回判出来的 [{ k, dir }]、每局的 plan 那一级。
 */
function runShift(Y, Y2, games, switchAt, { gap = 3_600_000, cooldown = true, mark = true } = {}) {
  const c = cooldown ? cfg : { ...cfg, shift: { ...cfg.shift, cooldownDays: 0 } };
  let st = L.startProbe(L.freshState(0, cfg.prior));
  const hits = [];
  const rungs = [];
  for (let k = 0; k < games; k++) {
    const at = k * gap;
    const me = Y2 && k + 1 >= switchAt ? Y2 : Y;
    const plan = L.planGame(st, c);
    let rung = plan.rung.id;
    rungs.push(rung);
    let g = draw(me, rung);
    let moves = g.moves;
    let dmoves = g.dmoves;
    let turns = g.plies;
    const segments = [{ rung, from: 1 }];
    if (plan.probe) {
      let switches = 0;
      for (const [ci, cp] of c.probe.checkpoints.entries()) {
        const end = upTo(moves, cp);
        if (end < 0) break;
        const to = L.checkpoint(st, moves.slice(0, end), rung, { index: ci, switches }, c);
        if (!to) continue;
        const h = draw(me, to.id);
        g = h;
        moves = [...moves.slice(0, end), ...h.moves.slice(Math.min(end, h.moves.length))];
        dmoves = [...dmoves.slice(0, end), ...h.dmoves.slice(Math.min(end, h.dmoves.length))];
        turns = Math.max(turns, h.plies, end * 2 + 2);
        segments.push({ rung: to.id, from: end * 2 + 1 });
        rung = to.id;
        if (++switches >= L.PROBE.maxSwitches) break;
      }
    }
    st = L.observe(st, { at, ...fed(moves, dmoves), s: g.s, segments, turns, probe: plan.probe }, c);
    st = { ...st, rung: plan.probe ? segments[segments.length - 1].rung : plan.rung.id };
    if (plan.probe) st = L.afterProbe(st);
    const d = L.detectShift(st, c, at);
    if (d) {
      hits.push({ k: k + 1, dir: d.dir });
      if (mark) st = L.markShift(st, d.dir, at, c);
    }
  }
  return { hits, rungs };
}

const SW = 20;
const sc = cfg.shift;
console.log(
  `\n突变（门槛：${sc.by === "mu" ? "μ 走了" : sc.by === "self" ? `表现平均比之前 ${sc.base ?? 8} 局的平均` : sc.by === "llr" || sc.by === "cusum" ? `±${sc.delta} 分的似然比${sc.by === "cusum" ? "累加（CUSUM）" : ""}（${sc.useQuality ? `质量那份噪声 ${sc.noise}` : "只看胜负"}）` : "表现平均比 μ"} ≥ ${sc.by === "llr" || sc.by === "cusum" ? sc.h : sc.avg}${sc.needP ? "（只看有质量那份的局）" : ""}${sc.agree !== undefined ? `（胜负要对得上方向：得分比预期多 ${sc.agree} 以上）` : ""}${sc.muMax !== undefined ? `（μ > ${sc.muMax} 不判）` : ""}、${sc.games} 局里 ≥ ${sc.eachCount} 局各 ≥ ${sc.each}；之前 σ ≤ ${sc.maxSigma}、≥ ${sc.minGames} 局；第 ${SW} 局换人，每种 ${RUNS} 遍）：`,
);
console.log("  Y → Y2      换了以后 ≤3 局判对  ≤5 局  ≤10 局  判错方向  5 局后离新的一级 ≤1 级（判了 / 不判）");
const found = { up: [0, 0, 0, 0], down: [0, 0, 0, 0] };
for (const [dir, step] of [["up", 2], ["down", -2]]) {
  for (let i = 0; i < ids.length; i++) {
    const j = i + step;
    if (j < 0 || j >= ids.length) continue;
    const Y = ids[i];
    const Y2 = ids[j];
    const want = L.nearest(cfg, E.get(Y2) - 400 * Math.log10(L.TARGET / (1 - L.TARGET)));
    let ok = 0;
    let ok5 = 0;
    let ok10 = 0;
    let wrong = 0;
    let follow = 0;
    let followNo = 0;
    for (let run = 0; run < RUNS; run++) {
      const { hits, rungs } = runShift(Y, Y2, SW + 10, SW);
      if (hits.some((h) => h.dir === dir && h.k >= SW && h.k <= SW + 2)) ok++;
      if (hits.some((h) => h.dir === dir && h.k >= SW && h.k <= SW + 4)) ok5++;
      if (hits.some((h) => h.dir === dir && h.k >= SW && h.k <= SW + 9)) ok10++;
      if (hits.some((h) => h.dir !== dir && h.k >= SW)) wrong++;
      if (Math.abs(idx.get(rungs[SW + 4]) - want) <= 1) follow++;
      const no = runShift(Y, Y2, SW + 5, SW, { mark: false });
      if (Math.abs(idx.get(no.rungs[SW + 4]) - want) <= 1) followNo++;
    }
    found[dir][0] += ok;
    found[dir][1] += RUNS;
    found[dir][2] += ok5;
    found[dir][3] += ok10;
    console.log(`  ${Y} → ${Y2}  ${pct(ok / RUNS).padStart(12)}  ${pct(ok5 / RUNS).padStart(5)}  ${pct(ok10 / RUNS).padStart(5)}  ${pct(wrong / RUNS).padStart(8)}  ${pct(follow / RUNS).padStart(10)} / ${pct(followNo / RUNS)}`);
  }
}
console.log(
  `  合起来：飞跃 ${pct(found.up[0] / found.up[1])}、下滑 ${pct(found.down[0] / found.down[1])}（≤ 3 局，要 ≥ 70%）；≤ 5 局 飞跃 ${pct(found.up[2] / found.up[1])}、下滑 ${pct(found.down[2] / found.down[1])}；≤ 10 局 飞跃 ${pct(found.up[3] / found.up[1])}、下滑 ${pct(found.down[3] / found.down[1])}`,
);

console.log("\n  不换人跑 100 局：判出飞跃 / 下滑几次（每 100 局；要 ≤ 1）");
console.log("  Y     冷却关掉（原始）  一天 3 局、冷却 14 天   有 ≥1 次的遍数");
let rawAll = 0;
let realAll = 0;
let n = 0;
for (const Y of ids) {
  let raw = 0;
  let real = 0;
  let any = 0;
  for (let run = 0; run < RUNS; run++) {
    raw += runShift(Y, null, 100, 0, { cooldown: false }).hits.length;
    const h = runShift(Y, null, 100, 0, { gap: 8 * 3_600_000 }).hits.length;
    real += h;
    if (h) any++;
  }
  rawAll += raw;
  realAll += real;
  n += RUNS;
  console.log(`  ${Y}  ${(raw / RUNS).toFixed(2).padStart(10)}  ${(real / RUNS).toFixed(2).padStart(16)}  ${pct(any / RUNS).padStart(14)}`);
}
console.log(`  合起来：原始 ${(rawAll / n).toFixed(2)} 次 / 100 局，一天 3 局有冷却 ${(realAll / n).toFixed(2)} 次 / 100 局`);

