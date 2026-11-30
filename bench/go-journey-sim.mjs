// 围棋游历的平衡模拟（docs/board-games/journey-design.md §4.8，R4）：和页面同一份规则、地图、状态机、她的引擎（web/journey/*、go-*），
// 「模拟的你」也是她的引擎（梯子上的一级）+ 按概率乱下一手（模拟大错）；死活题按每一手「看出来」的概率下对或下错。
// 跑完印 Markdown 表（写进 docs/features.md「围棋游历的模拟」）：每种模拟的你一趟打通多少、每种格、每个关主的通过率、一趟多长；
// 每张卡带着和不带的通过率差。模拟次数固定（不看钟），同一个种子跑出同样的数。不进打包。
//
//   node bench/go-journey-sim.mjs [--runs 60] [--serious 0] [--players novice,amateur,strong] [--lift 30] [--bosses 30] [--seed 1] [--scale 1] [--part runs,bosses,cards]
//
// 慢：9 路一盘双方都是 MCTS，一盘几秒；按 --players 分开同时跑几份（4 核）再拼表。--scale 把双方的模拟次数一起缩（快，但都变弱）。
// 一趟多长：你下的手数 × 你一手的用时（新手 18 秒、业余 15、强 12；照 plugin.json「9 路围棋 10 分钟」，一盘你下 30 手上下；
// 你的第 30 手以后按 4 秒：引擎两边都下到没处可下才停一手，人收完官早就停了）+ 她每手 1 秒；死活题每试一手按两倍算；茶歇、棋摊各 20 秒。
// 实际用时云上拿不到。

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { cardById, cardsOf, rng, salt } from "../web/journey/cards.js";
import { GO_BOSSES, goRungAt, goSpec, goTrap, herCell, makeGoSearch } from "../web/journey/go-her.js";
import { GoLevelGame, GoPuzzleLevel, goPuzzleSolver, goRecheck } from "../web/journey/go-level.js";
import { goRulesOf } from "../web/journey/go-rules.js";
import { nodeById } from "../web/journey/map.js";
import { GO_BOSS_KOMI, GO_GAME_KOMI, RATIONS, choices, choose, endRun, finishLevel, honable, levelRules, newRun, pick, puzzleRules, retry, runMs, setPuzzle, stall, tea } from "../web/journey/run.js";
import { Search, decide, makeRng } from "../web/go-engine.js";

const here = dirname(fileURLToPath(import.meta.url));
const BANK = JSON.parse(readFileSync(join(here, "..", "web", "puzzles", "go-life.json"), "utf8"));
const arg = (name, d) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const RUNS = Number(arg("runs", 60));
const SERIOUS = String(arg("serious", "0")).split(",").map(Number);
const LIFT = Number(arg("lift", 30));
const BOSS_N = Number(arg("bosses", 30));
const SEED0 = Number(arg("seed", 1));
const SCALE = Number(arg("scale", 1));
/** 你的第几手以后算收官（快）。 */
const LATE = 30;

/**
 * 模拟的你。rung：你下棋用梯子上的哪一级；blunder：每手乱下的概率；see：死活题里每一手看出来的概率（每深一手再减 0.05）；
 * trap：捉弄的坑摆着时踩进去的概率；sec：你一手的中位用时（秒）。
 */
export const PLAYERS = {
  novice: { name: "新手", rung: "Go3", blunder: 0.12, see: 0.6, trap: 0.6, sec: 18 },
  amateur: { name: "业余", rung: "Go7", blunder: 0.05, see: 0.78, trap: 0.4, sec: 15 },
  strong: { name: "强", rung: "Go10", blunder: 0.02, see: 0.92, trap: 0.15, sec: 12 },
};
const PLAYER_IDS = String(arg("players", "novice,amateur,strong")).split(",");

// ── 一盘 ─────────────────────────────

/** 随便一手（不填自己的眼）。 */
function randomCell(game, r) {
  const b = game.board;
  const color = game.turn;
  for (let k = 0; k < 30; k++) {
    const p = b.empt[Math.floor(r() * b.ne)];
    if (p === undefined) break;
    if (b.isEye(p, color)) continue;
    const cell = b.cell(p);
    if (game.legal(cell)) return cell;
  }
  return -1;
}

/** 你这一手（引擎 + 乱下）。 */
function yourMove(g, pl, r, extra = 0) {
  if (r() < pl.blunder + extra) {
    const c = randomCell(g.game, r);
    if (c >= 0) return { cell: c, slip: true };
  }
  const spec = goSpec(pl.rung, g.n);
  const s = new Search(g.game, { sims: Math.max(50, Math.round(spec.sims * SCALE)), ms: Infinity, persona: spec.persona, pick: spec.pick, rng: r, memory: g.youMemory });
  while (!s.step(1e9));
  return { cell: decide(g.game, s.best) };
}

function herMove(g, engine, r) {
  const spec = goSpec(engine.rung, g.n);
  const s = makeGoSearch(g, engine, g.rules, { rng: r, sims: Math.max(50, Math.round((engine.fast ? Math.min(spec.sims, 700) : spec.sims) * SCALE)) });
  while (!s.step(1e9));
  let cell = herCell(g, s.best, g.rules);
  let trap = null;
  if (engine.trap && cell >= 0) {
    const t = goTrap(g, s.best, g.rules);
    if (t) {
      cell = t.cell;
      trap = t.trap;
    }
  }
  return { cell, trap };
}

/** 下一盘：回 { win, yours, hers, trapped, usedUndo }。 */
export function playGoGame(spec, rules, pl, seed) {
  const r = rng(seed);
  const g = new GoLevelGame(spec, rules);
  g.youMemory = undefined;
  const engine = spec.engine ?? { rung: "Go6" };
  const clock = Math.min(spec.clockMs || Infinity, rules.fastMs || Infinity);
  const hurry = clock < Infinity ? (clock <= 15_000 ? 0.05 : 0.03) : 0;
  const timeout = clock < Infinity ? (clock <= 15_000 ? 0.03 : 0.015) : 0;
  let trap = null;
  let trapped = 0;
  for (let guard = 0; guard < 400 && !g.over; guard++) {
    if (g.turn === g.you) {
      if (g.twiceLeft > 0 && g.game.moves.length >= 8 && !g.twiceArmed) g.useTwice();
      if (timeout && r() < timeout) {
        g.play(-1);
        continue;
      }
      let { cell, slip } = yourMove(g, pl, r, hurry);
      if (trap !== null && g.game.legal(trap) && r() < pl.trap) {
        cell = trap;
        trapped++;
        slip = true;
      }
      trap = null;
      g.play(cell);
      // 悔一手：走坏的那一手七成看得出来（她应完才能悔）
      if (slip && g.undoLeft > 0 && !g.over && r() < 0.7 && g.turn === g.her) {
        const h = herMove(g, engine, r);
        g.herPlay(h.cell);
        if (!g.over && g.turn === g.you) g.undo();
      }
    } else {
      const h = herMove(g, engine, r);
      trap = h.trap;
      g.herPlay(h.cell);
    }
  }
  return { win: g.result === "win", yours: g.yourMoves, hers: g.herMoves, trapped, usedUndo: g.usedUndo, mine: g.final?.mine ?? 0 };
}

/** 做一道死活题：每一手按 see 下对（求解器找的），不然随便下一手区域里的。回 { win, tries, usedUndo }。 */
export function playGoPuzzle(p, rules, pl, seed) {
  const r = rng(seed);
  const lv = new GoPuzzleLevel(p, rules, goPuzzleSolver(p, 2_000_000));
  const see = Math.max(0.3, pl.see - 0.05 * (p.n - 1));
  const timeout = rules.fastMs ? 0.04 : 0;
  let tries = 0;
  for (let guard = 0; guard < 40 && !lv.over; guard++) {
    tries++;
    if (timeout && r() < timeout) {
      lv.timeout();
      continue;
    }
    const run = lv.run;
    const s = run.solver;
    const legal = run.legal();
    const good = (cell) => {
      const t = run.b.clone();
      t.play(t.pt(cell), s.you);
      if (s.run(s.settled(t)) === true) return true;
      if (s.run(s.wins(t, s.her)) !== true) return false;
      const st = s.run(s.stubborn(t, Math.max(0, run.left - 1)));
      return !!st && st.dist !== Infinity;
    };
    let cell = -1;
    const seeIt = r() < see;
    if (seeIt || (lv.peekLeft > 0 && r() < 0.5)) {
      if (!seeIt) {
        lv.peekLeft--;
        lv.log.push(["s", legal[0]]);
      }
      cell = legal.find(good) ?? -1;
    }
    if (cell < 0) cell = legal[Math.floor(r() * legal.length)];
    if (cell === undefined) break;
    const res = lv.play(cell);
    if (!res.ok && res.key === "unknown") break;
  }
  return { win: lv.result === "win", tries, usedUndo: lv.usedUndo };
}

function pickPuzzle(run) {
  for (const p of run.level.spec.candidates) {
    const s = goPuzzleSolver(p, 400_000);
    if (s.run(goRecheck(p, s)) === true) return p;
  }
  return null;
}

// ── 一趟 ─────────────────────────────

const VALUE = { count: 4, see: 3, yours: 3, both: 2, general: 1, curse: -5 };
const valueOf = (id) => (cardById(id)?.rare ? 2 : 0) + (VALUE[cardById(id)?.kind] ?? 0);
const ALL_POOL = cardsOf("go")
  .filter((c) => !c.later && c.id !== "grudge")
  .map((c) => c.id);

/** 茶歇挑哪一样（模拟的你）：干粮只剩 1 份先补；有能磨的磨一张；干粮不满就补；有诅咒去掉；都用不上就什么都不要。 */
function teaChoice(run) {
  const curse = run.cards.find((id) => cardById(id)?.kind === "curse");
  const hone = honable(run)[0];
  if (run.rations <= 1) return { ration: true };
  if (hone) return { hone };
  if (run.rations < RATIONS) return { ration: true };
  return curse ? { drop: curse } : { pass: true };
}

export function simRun(seed, serious, pl, opts = {}) {
  const r = rng(salt(seed, "you"));
  let run = newRun({ game: "go", seed, serious, pool: opts.pool ?? ALL_POOL, bosses: opts.bosses ?? ["serious", "tease", "hasty"], at: 0 });
  const stats = { levels: [], boss: run.boss.id };
  let extraSec = 0;
  for (let guard = 0; guard < 40 && !run.end; guard++) {
    if (run.phase === "map") {
      const cs = choices(run);
      run = choose(run, cs[Math.floor(r() * cs.length)], BANK);
    } else if (run.phase === "tea") {
      run = tea(run, teaChoice(run));
      extraSec += 20;
    } else if (run.phase === "stall") {
      const o = run.offer;
      run = stall(run, o.curse && o.choices.length && run.cards.length + 2 <= 5 && r() < 0.5 ? o.choices[0] : null);
      extraSec += 20;
    } else if (run.phase === "pick") {
      const offer = run.offer.cards.filter((id) => cardById(id).kind !== "curse").sort((a, b) => valueOf(b) - valueOf(a));
      const id = offer[0] ?? null;
      const drop = id && run.cards.length >= 5 && !cardById(id).instant ? run.cards.slice().sort((a, b) => valueOf(a) - valueOf(b))[0] : null;
      run = pick(run, id, drop);
    } else if (run.phase === "failed") run = retry(run);
    else if (run.phase === "level") {
      const node = nodeById(run.map, run.level.node);
      const spec = run.level.spec;
      let res;
      let sec;
      if (spec.type === "puzzle") {
        const p = pickPuzzle(run);
        if (!p) {
          run = finishLevel(run, "win");
          continue;
        }
        run = setPuzzle(run, p.id);
        res = playGoPuzzle(p, puzzleRules(run, p), pl, salt(seed, `pz:${node.id}:${run.level.attempt}`));
        sec = res.tries * pl.sec * 2;
      } else {
        res = playGoGame(spec, levelRules(run), pl, salt(seed, `g:${node.id}:${run.level.attempt}`));
        // 收官以后（你的第 30 手以后）填单官、补棋快：按 4 秒算（引擎两边都下到没处可下才停，人早就停了）
        sec = Math.min(res.yours, LATE) * pl.sec + Math.max(0, res.yours - LATE) * 4 + res.hers;
      }
      run = { ...run, level: { ...run.level, ms: Math.round(sec * 1000) } };
      stats.levels.push({ type: node.type, win: res.win, boss: node.type === "boss" ? run.boss.id : null, sec });
      run = finishLevel(run, res.win ? "win" : "lose", { usedUndo: res.usedUndo });
    }
  }
  if (!run.end) run = endRun(run, "quit");
  stats.minutes = (runMs(run) / 1000 + extraSec) / 60;
  stats.end = run.end.why;
  stats.reached = run.end.layer;
  return stats;
}

// ── 关主、卡 ─────────────────────────────

/** 每个关主：同样的种子打 n 盘关主那关（「险途」0 档、不带卡；带她的规则）。记仇用一盘自对弈下到 20 手的局面代替那盘「仇」。 */
function bossRate(boss, n, pl) {
  let w = 0;
  const b = GO_BOSSES.find((x) => x.id === boss);
  for (let s = 0; s < n; s++) {
    const cards = b.rules.map((g) => g[s % g.length]);
    let spec = { type: "game", boss, you: 1, size: 9, komi: GO_BOSS_KOMI, hc: 0, margin: 0.5, engine: { ...b.engine }, clockMs: b.clockMs };
    if (b.grudge) spec = { ...spec, ...grudgeLike(s) };
    const rules = goRulesOf(cards, { you: spec.you, type: "game", seed: s, node: "5-0", fresh: !spec.start });
    if (playGoGame(spec, rules, pl, salt(s, `boss:${boss}`)).win) w++;
  }
  return w / n;
}

/** 记仇的代用局面：两边 Go8 下 20 手，你拿后走的那一方（局面上下差不多）。 */
function grudgeLike(s) {
  const spec = { type: "game", you: 1, size: 9, komi: 7.5, hc: 0, margin: 0.5, engine: { rung: "Go8" } };
  const g = new GoLevelGame(spec, goRulesOf([], { you: 1 }));
  const r = makeRng(1000 + s);
  for (let k = 0; k < 20 && !g.over; k++) {
    const s2 = new Search(g.game, { sims: 800, ms: Infinity, rng: r });
    while (!s2.step(1e9));
    const c = decide(g.game, s2.best);
    if (g.turn === g.you) g.play(c);
    else g.herPlay(c);
  }
  const cells = g.cells;
  const black = [];
  const white = [];
  cells.forEach((c, i) => (c === 1 ? black.push(i) : c === 2 ? white.push(i) : 0));
  return { start: { black, white, turn: g.turn, ko: g.game.koCell }, you: 3 - g.turn, komi: 7.5 };
}

/** 一张卡：在它起作用的那种关里，同样的种子带着打 n 关、不带打 n 关（业余）。 */
function lift(card, n, pl) {
  const c = cardById(card);
  const out = { card, game: null, puzzle: null };
  if (c.applies.includes("game")) {
    let w0 = 0;
    let w1 = 0;
    for (let s = 0; s < n; s++) {
      const spec = { type: "game", you: 1, size: 9, komi: GO_GAME_KOMI, hc: 0, margin: 2, engine: { rung: goRungAt(5).id } };
      if (playGoGame(spec, goRulesOf([], { you: 1, seed: s, node: "3-0" }), pl, salt(s, "lift")).win) w0++;
      if (playGoGame(spec, goRulesOf([card], { you: 1, seed: s, node: "3-0" }), pl, salt(s, "lift")).win) w1++;
    }
    out.game = { without: w0 / n, with: w1 / n };
  }
  if (c.applies.includes("puzzle")) {
    let w0 = 0;
    let w1 = 0;
    const tier = BANK.filter((p) => p.level === 2 || p.level === 3);
    for (let s = 0; s < n; s++) {
      const p = tier[(s * 37) % tier.length];
      if (playGoPuzzle(p, goRulesOf([], { type: "puzzle" }), pl, salt(s, "lp")).win) w0++;
      if (playGoPuzzle(p, goRulesOf([card], { type: "puzzle" }), pl, salt(s, "lp")).win) w1++;
    }
    out.puzzle = { without: w0 / n, with: w1 / n };
  }
  return out;
}

// ── 跑 ─────────────────────────────

const pct = (x) => `${Math.round(x * 100)}%`;
const KIND = { yours: "你的规则", both: "双方规则", see: "看得见", count: "次数", curse: "诅咒", general: "通用" };
const median = (xs) => {
  const a = xs.slice().sort((p, q) => p - q);
  return a.length ? a[Math.floor(a.length / 2)] : 0;
};
const q90 = (xs) => {
  const a = xs.slice().sort((p, q) => p - q);
  return a.length ? a[Math.min(a.length - 1, Math.floor(a.length * 0.9))] : 0;
};

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const t0 = performance.now();
  const lines = [];
  const part = arg("part", "runs,bosses,cards").split(",");
  if (part.includes("runs") && RUNS > 0) {
    lines.push(`围棋游历模拟（bench/go-journey-sim.mjs）：每种模拟的你、每档「险途」各 ${RUNS} 趟（种子 ${SEED0}…），模拟次数 × ${SCALE}。`);
    lines.push("");
    lines.push("| 险途 | 模拟的你 | 打通 | 平均到第几层 | 题 | 守 | 局 | 精英 | 关主 | 一趟（中位 / 九成） |");
    lines.push("|---|---|---|---|---|---|---|---|---|---|");
    for (const serious of SERIOUS)
      for (const id of PLAYER_IDS) {
        const pl = PLAYERS[id];
        const rs = [];
        for (let k = 0; k < RUNS; k++) rs.push(simRun(SEED0 + k, serious, pl));
        const lv = rs.flatMap((x) => x.levels);
        const rate = (f) => {
          const xs = lv.filter(f);
          return xs.length ? `${pct(xs.filter((x) => x.win).length / xs.length)}（${xs.length}）` : "—";
        };
        const mins = rs.map((x) => x.minutes);
        const gameMin = lv.filter((x) => x.type === "game").map((x) => x.sec / 60);
        lines.push(
          `| ${serious} | ${pl.name} | ${pct(rs.filter((x) => x.end === "clear").length / rs.length)} | ${(rs.reduce((s, x) => s + x.reached + 1, 0) / rs.length).toFixed(1)} | ${rate((x) => x.type === "puzzle" || x.type === "start")} | ${rate((x) => x.type === "defend")} | ${rate((x) => x.type === "game")} | ${rate((x) => x.type === "elite")} | ${rate((x) => x.type === "boss")} | ${median(mins).toFixed(1)} / ${q90(mins).toFixed(1)} 分钟（局一盘中位 ${median(gameMin).toFixed(1)}） |`,
        );
        console.error(`  ${serious} ${pl.name} 完（${Math.round((performance.now() - t0) / 1000)} 秒）`);
      }
    lines.push("");
    lines.push("（括号里是那种关打了几次，含吃了干粮重来的。题含开局那一格。九成：九成的趟在这个时间以内。）");
  }
  if (part.includes("bosses") && BOSS_N > 0) {
    lines.push("");
    lines.push(`每个关主（关主那一关单打：9 路、你执黑、贴 ${GO_BOSS_KOMI} 目、赢就行，带她的规则，「险途」0 档、不带卡；各 ${BOSS_N} 盘）`);
    lines.push("");
    lines.push(`| 关主 | ${PLAYER_IDS.map((id) => PLAYERS[id].name).join(" | ")} |`);
    lines.push(`|---|${PLAYER_IDS.map(() => "---").join("|")}|`);
    const onlyB = arg("boss", null)?.split(",") ?? null;
    for (const b of GO_BOSSES.filter((x) => !onlyB || onlyB.includes(x.id))) {
      lines.push(`| ${b.name} | ${PLAYER_IDS.map((id) => pct(bossRate(b.id, BOSS_N, PLAYERS[id]))).join(" | ")} |`);
      console.error(`  关主 ${b.name} 完（${Math.round((performance.now() - t0) / 1000)} 秒）`);
    }
  }
  if (part.includes("cards") && LIFT > 0) {
    lines.push("");
    lines.push(`每张卡：带着和不带的通过率（${PLAYER_IDS.map((id) => PLAYERS[id].name).join("、")}，同样的种子各 ${LIFT} 关；「局」是 9 路、她 ${goRungAt(5).id}、赢 2 目以上；题是第 2–3 档）`);
    lines.push("");
    lines.push("| 卡 | 类 | 局：不带 → 带 | 差 | 题：不带 → 带 | 差 | 看 |");
    lines.push("|---|---|---|---|---|---|---|");
    const pl = PLAYERS[PLAYER_IDS[0]];
    const only = arg("cards", null)?.split(",") ?? null;
    for (const c of cardsOf("go").filter((x) => x.kind !== "general" && !x.later && (!only || only.includes(x.id)))) {
      const l = lift(c.id, LIFT, pl);
      const d = (x) => (x ? Math.round((x.with - x.without) * 100) : null);
      const dg = d(l.game);
      const dp = d(l.puzzle);
      const worst = Math.max(dg ?? -99, dp ?? -99);
      const best = Math.min(dg ?? 99, dp ?? 99);
      const note = c.kind === "curse" ? (best < 0 ? "诅咒：有坏处" : "诅咒：没看出坏处") : worst > 15 ? "太强（> +15%）" : worst <= 0 ? "没用（≤ 0）" : "";
      const cell = (x) => (x ? `${pct(x.without)} → ${pct(x.with)}` : "—");
      lines.push(`| ${c.name} | ${KIND[c.kind]} | ${cell(l.game)} | ${dg ?? "—"} | ${cell(l.puzzle)} | ${dp ?? "—"} | ${note} |`);
      console.error(`  卡 ${c.name} 完（${Math.round((performance.now() - t0) / 1000)} 秒）`);
    }
  }
  lines.push("");
  lines.push(`跑了 ${Math.round((performance.now() - t0) / 1000)} 秒。`);
  console.log(lines.join("\n"));
}
