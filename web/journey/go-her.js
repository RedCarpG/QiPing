// @ts-check
// 围棋游历里她怎么下（docs/board-games/journey-design.md §4.5，R4）：一关的引擎参数（梯子上的一级 web/rungs.js 的 GO，或者关主状态）+ 卡。
// 关主四种：较真、捉弄、急性子（照五子棋、象棋那三种的意思）+ R4 的记仇。护短、学你先只有象棋（§12d 第 7 条）。
// 每种 = 引擎参数 + 说话的 style + 一组台词（src/lines.ts 的 journey-boss-*）+ 带的规则。
// 不碰 DOM；页面切片跑（think.js），模拟、单测同步跑。

import { Search, decide, makeRng } from "../go-engine.js";
import { tactics } from "../go-analysis.js";
import { GO } from "../rungs.js";
import { herBan } from "./go-rules.js";

/**
 * 关主（§4.5）。engine：rung 梯子上的一级；fast 下得快（每手模拟少）；trap 捉弄。rules：带的规则（二选一，种子定）；
 * clockMs：你每手的限时（暂停时停表）；after / stage：几趟以后、到哪个阶段才有；grudge：要一盘「仇」（插件从「旧事」里找）。
 */
export const GO_BOSSES = [
  {
    id: "serious",
    name: "较真",
    engine: { rung: "Go8" },
    rules: [],
    clockMs: 0,
    after: 0,
    stage: 0,
    plain: "认真下，不放水。话最少。",
    style: "关主「较真」：话最少，一句，不笑。主人走错只说一句；赢了也只一句。",
  },
  {
    id: "tease",
    name: "捉弄",
    engine: { rung: "Go7", trap: true },
    rules: [["gCaps", "gSmall"]],
    clockMs: 0,
    after: 0,
    stage: 0,
    plain: "差不多好的几手里挑有坑的：你最顺手的那一应会送吃、逃征子。",
    style: "关主「捉弄」：说话带笑，逗他；他踩进坑时笑他一句，别说教。",
  },
  {
    id: "hasty",
    name: "急性子",
    engine: { rung: "Go10", fast: true },
    rules: [],
    clockMs: 20_000,
    after: 1,
    stage: 0,
    plain: "下得快；你每手一炷 20 秒的香（暂停时停），香尽算你停一手。",
    style: "关主「急性子」：急，短句，催他快点。",
  },
  {
    id: "grudge",
    name: "记仇",
    engine: { rung: "Go8" },
    rules: [],
    clockMs: 0,
    after: 0,
    stage: 3,
    grudge: true,
    plain: "从你翻过她的那一盘的转折点接着下：她拿你当时那一方，你拿她的。",
    style: "关主「记仇」：「上次你就是从这里翻的。这次换我。」记着那盘，冷一点，不服。",
  },
];
export const goBossById = (id) => GO_BOSSES.find((b) => b.id === id) ?? null;

/** 梯子上的一级（Go0–Go13）；越界的夹到两头。 */
export function goRungAt(k) {
  return GO[Math.max(0, Math.min(GO.length - 1, k))];
}
export const goRungIndex = (id) => Math.max(0, GO.findIndex((r) => r.id === id));

/** 原来三档在游历里按模拟次数（不按时间：模拟、核对时一样快慢；9 路 1–2 万次 / 秒）。 */
const LEVEL_SIMS = { easy: 3000, normal: 12_000, hard: 24_000 };
/** 急性子：每手最多几次模拟。 */
export const FAST_SIMS = 700;
/** 捉弄：陷阱着离她最好的那手的胜率差（百分比的小数）以内才挑。 */
export const TRAP_DELTA = 0.03;

/** 一级 → Search 的 opts（不含 rng、now、ban）。persona 的模拟次数照 9 路；7 路少一点（点少）。 */
/** @returns {{ sims: number, persona: import("../go-engine.js").Persona | null, pick: "best" | "soft" }} */
export function goSpec(rungId, size = 9) {
  const rung = GO.find((r) => r.id === rungId) ?? GO[12];
  const scale = size <= 7 ? 0.7 : 1;
  // 围棋梯子上的 persona 都写了模拟次数
  const persona = /** @type {import("../go-engine.js").Persona | undefined} */ (rung.persona);
  if (persona) return { sims: Math.round(persona.sims * scale), persona, pick: "best" };
  return { sims: Math.round(LEVEL_SIMS[rung.level] * scale), persona: null, pick: rung.level === "easy" ? "soft" : "best" };
}

/**
 * 她这一手的搜索（还没跑）。g：go-level.js 的 GoLevelGame（轮到她）。opts：rng、now、sims（模拟另给）。
 * 禁区、封边：她这一手的候选里去掉。
 */
export function makeGoSearch(g, engine, rules, opts = {}) {
  const spec = goSpec(engine.rung, g.n);
  let sims = opts.sims ?? spec.sims;
  if (engine.fast) sims = Math.min(sims, FAST_SIMS);
  return new Search(g.game, {
    sims,
    ms: Infinity,
    pick: spec.pick,
    persona: spec.persona,
    memory: spec.persona ? g.memory : undefined,
    rng: opts.rng,
    now: opts.now,
    ban: herBan(rules, g.n, g.game.moves.length),
  });
}

/** 搜完了她下哪（停一手是 −1）：照对弈里「该不该停一手」那一道（decide），禁的点不下。 */
export function herCell(g, best, rules) {
  const cell = decide(g.game, best);
  if (cell < 0) return -1;
  const ban = herBan(rules, g.n, g.game.moves.length);
  return ban.includes(cell) ? -1 : cell;
}

/**
 * 捉弄（§4.5）：她差不多好的几手里（best.top，胜率离最好的 TRAP_DELTA 以内），挑一手「有坑的」——
 * 你最顺手的那一应（她替你浅算 300 次的第一手）下完是战术错（送吃、逃征子、填眼、自紧气……go-analysis 的 errors）。
 * 找不到回 null（照搜的）。回 { cell, trap（你那一应） }。
 */
export function goTrap(g, best, rules, opts = {}) {
  if (!best?.top?.length) return null;
  const top = best.top[0].winrate;
  const ban = herBan(rules, g.n, g.game.moves.length);
  for (const c of best.top.slice(0, 4)) {
    if (top - c.winrate > TRAP_DELTA || c.cell < 0 || ban.includes(c.cell) || !g.game.legal(c.cell)) continue;
    const t = g.copyGame();
    t.play(c.cell);
    const s = new Search(t, { sims: 300, ms: Infinity, rng: makeRng(opts.seed ?? 11), now: opts.now });
    while (!s.step(1e9));
    const yours = s.best?.cell ?? -1;
    if (yours < 0) continue;
    const tc = tactics(t, yours);
    if (tc.errors.some((e) => e.kind !== "missedCapture")) return { cell: c.cell, trap: yours };
  }
  return null;
}
