// 象棋游历的平衡模拟（docs/board-games/journey-design.md §4.8，R3）：和页面同一份规则、地图、状态机、她的引擎（web/journey/*、xq-*），
// 「模拟的你」也是她的引擎（梯子上的一级）+ 按概率 p 乱走一步（模拟大错）；杀题按每一步「看出来」的概率走对或走错。
// 跑完印 Markdown 表（写进 docs/features.md「象棋游历的模拟」）：每种模拟的你一趟打通多少、每种格、每个关主的通过率、一趟多长；
// 每张卡带着和不带的通过率差。钟是假的（问一次走 STEP，预算按次数算，和机器快慢无关），同一个种子跑出同样的数。不进打包。
//
//   node bench/xq-journey-sim.mjs [--runs 100] [--serious 0] [--players novice,amateur,strong] [--lift 40] [--bosses 40] [--seed 1] [--cards id,id]
//
// 一趟多长：你走的步数 × 你一步的用时（新手 25 秒、业余 20、强 15；杀题多想一半）+ 她每步 1 秒 + 茶歇、棋摊各 20 秒。
// 你一步的用时照 plugin.json「象棋 20–40 分钟一局」（一局你走 40 步上下）折出来再减一点（游历的局是残局、子少）；实际用时云上拿不到。

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { cardById, cardsOf, rng, salt } from "../web/journey/cards.js";
import { XQ_BOSSES, makeXqSearch, mimicMove, xqTrap, guardSearch, guardVerdict, xqRungAt } from "../web/journey/xq-her.js";
import { XqLevelGame, XqPuzzleLevel, resignOk, xqPuzzleSolver, xqRecheck, RESIGN_MATE } from "../web/journey/xq-level.js";
import { xqRulesOf } from "../web/journey/xq-rules.js";
import { nodeById } from "../web/journey/map.js";
import { RATIONS, choices, choose, endRun, finishLevel, honable, levelRules, newRun, pick, puzzleRules, retry, runMs, setPuzzle, stall, tea } from "../web/journey/run.js";
import { Search, clearTable } from "../web/xiangqi-engine.js";
import { XIANGQI } from "../web/rungs.js";

const here = dirname(fileURLToPath(import.meta.url));
const load = (name) => JSON.parse(readFileSync(join(here, "..", "web", "puzzles", name), "utf8"));
const BANK = { mate: load("xiangqi-mate.json"), hold: load("xiangqi-hold.json"), play: load("xiangqi-play.json") };
const arg = (name, d) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const RUNS = Number(arg("runs", 100));
const SERIOUS = String(arg("serious", "0")).split(",").map(Number);
const LIFT = Number(arg("lift", 40));
const BOSS_N = Number(arg("bosses", 40));
const SEED0 = Number(arg("seed", 1));
/** 假钟每问一次走几（越大她想得越少；三边一样缩）。 */
const STEP = Number(arg("step", 1));

/**
 * 模拟的你。rung：你走棋用梯子上的哪一级；blunder：每步乱走的概率；see：杀题里每一步看出来的概率（每多一步杀再减 0.05）；
 * trap：捉弄的陷阱摆着时踩进去的概率；sec：你一步的中位用时（秒）。
 */
export const PLAYERS = {
  novice: { name: "新手", rung: "X4", blunder: 0.15, see: 0.62, trap: 0.6, sec: 25 },
  amateur: { name: "业余", rung: "X8", blunder: 0.07, see: 0.8, trap: 0.4, sec: 20 },
  strong: { name: "强", rung: "X11", blunder: 0.03, see: 0.92, trap: 0.15, sec: 15 },
};
const PLAYER_IDS = String(arg("players", "novice,amateur,strong")).split(",");
/** 学你：模拟的你的样子（爱用车、爱进）。 */
const PROFILE = { game: "xiangqi", games: 5, f: { piece: { 5: 0.4, 4: 0.2, 6: 0.2, 7: 0.2 }, fwd: { 进: 0.6, 平: 0.3, 退: 0.1 }, cap: { 吃: 0.3, 走: 0.7 } } };

const fake = () => {
  let t = 0;
  return () => (t += STEP);
};

// ── 一盘 ─────────────────────────────

/** 你这一步（引擎 + 乱走）。回 { move, slip }。 */
function yourMove(g, pl, r, now, extra = 0) {
  const legal = g.game.legalMoves();
  if (!legal.length) return { move: -1 };
  if (r() < pl.blunder + extra) return { move: legal[Math.floor(r() * legal.length)], slip: true };
  const rung = XIANGQI.find((x) => x.id === pl.rung);
  const input = g.revealed === null ? g.game : { fen: g.pos.fen(), legalMoves: () => g.game.legalMoves() };
  const best = new Search(input, rung.level ?? "normal", { persona: rung.persona ?? null, now, rng: r, xr: g.xr, book: false }).run();
  return { move: best && legal.includes(best.move) ? best.move : legal[0] };
}

/** 下一盘：回 { win, yours, hers, trapped, guarded, usedUndo }。 */
export function playXqGame(spec, rules, pl, seed) {
  const r = rng(seed);
  const now = fake();
  clearTable();
  const g = new XqLevelGame(spec, rules);
  const engine = spec.engine ?? { rung: "X8" };
  let trap = null;
  let trapped = 0;
  let warned = false;
  for (let guard = 0; guard < 400 && !g.over; guard++) {
    if (g.turn === g.you) {
      const hurry = spec.clockMs ? 0.04 : 0;
      let { move, slip } = yourMove(g, pl, r, now, hurry);
      if (move < 0) break;
      if (trap !== null && g.game.legalMoves().includes(trap) && r() < pl.trap) {
        move = trap;
        trapped++;
        slip = true;
      }
      trap = null;
      // 预警：要走坏的这一步看了她能吃、能将的，这一步不乱走（每关一次）
      if (slip && rules.warn && !warned && r() < 0.5) {
        warned = true;
        g.useWarn();
        move = yourMove(g, { ...pl, blunder: 0 }, r, now).move;
        slip = false;
      }
      // 护短：要走大错时她拦一次（这一关），你换成引擎那一步
      if (slip && engine.guard && !g.guarded) {
        const v = guardVerdict(guardSearch(g, move, { now, budgetMs: 400 }).run(), move);
        if (v) {
          g.noteGuard(move);
          move = yourMove(g, { ...pl, blunder: 0 }, r, now).move;
        }
      }
      g.play(move);
      // 悔一手：走坏的那一步你看出来了（七成），退回去（每关一次）
      if (slip && g.undoLeft > 0 && !g.over && r() < 0.7) {
        // 她先应一步（页面上是她走完你才能悔），再悔
        const h = herMove(g, engine, r, now);
        if (h.move >= 0 && !g.over) {
          g.herPlay(h.move);
          if (!g.over && g.turn === g.you) g.undo();
        }
      }
    } else {
      const h = herMove(g, engine, r, now);
      if (h.resign) {
        g.herResign();
        break;
      }
      if (h.move < 0) break;
      trap = h.trap ?? null;
      g.herPlay(h.move);
    }
  }
  return { win: g.result === "win", yours: g.yourMoves, hers: g.herMoves, trapped, guarded: g.guarded, usedUndo: g.usedUndo };
}

function herMove(g, engine, r, now) {
  const legal = g.herMoves0();
  if (!legal.length) return { move: -1 };
  const best = makeXqSearch(g, engine, g.rules, { now, rng: r }).run();
  if (!best || best.move < 0) return { move: legal[0] };
  if (best.mate < 0 && -best.mate <= RESIGN_MATE && !g.twoLeft && resignOk(g, 100_000)) return { resign: true };
  if (engine.mimic) return { move: mimicMove(g, best, PROFILE).move };
  if (engine.trap && !g.twoLeft) {
    const t = xqTrap(g, best, { now });
    if (t) return { move: t.move, trap: t.trap };
  }
  return { move: legal.includes(best.move) ? best.move : legal[0] };
}

/** 做一道杀题：每一步按 see 走对（求解器找的），不然随便走一步将军的。回 { win, tries }。 */
export function playXqPuzzle(p, rules, pl, seed) {
  const r = rng(seed);
  const lv = new XqPuzzleLevel(p, rules, xqPuzzleSolver(p, rules, 200_000));
  const see = Math.max(0.3, pl.see - 0.05 * (p.n - 1));
  let tries = 0;
  for (let guard = 0; guard < 40 && !lv.over; guard++) {
    tries++;
    const s = lv.run.solver;
    const left = lv.run.left;
    const checks = s.attackMoves(0);
    let m = -1;
    if (r() < see)
      for (const c of checks) {
        s.pos.make(c);
        const ok = left === 1 ? !s.hasMove(1) : s.run(s.lose(left - 1, 1));
        s.pos.unmake(c);
        if (ok) {
          m = c;
          break;
        }
      }
    if (m < 0) m = checks.length ? checks[Math.floor(r() * checks.length)] : s.legal(0)[0];
    const res = lv.play(m);
    if (!res.ok && res.key === "unknown") break;
  }
  return { win: lv.result === "win", tries, usedUndo: lv.usedUndo };
}

function pickPuzzle(run) {
  for (const p of run.level.spec.candidates) {
    const s = xqPuzzleSolver(p, puzzleRules(run, p), 200_000);
    if (s.run(xqRecheck(p, s)) === true) return p;
  }
  return null;
}

// ── 一趟 ─────────────────────────────

const VALUE = { count: 4, see: 3, yours: 3, both: 2, general: 1, curse: -5 };
const valueOf = (id) => (cardById(id)?.rare ? 2 : 0) + (VALUE[cardById(id)?.kind] ?? 0);
const ALL_POOL = cardsOf("xiangqi")
  .filter((c) => !c.later)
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
  let run = newRun({ game: "xiangqi", seed, serious, pool: opts.pool ?? ALL_POOL, bosses: opts.bosses ?? XQ_BOSSES.map((b) => b.id), at: 0 });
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
        res = playXqPuzzle(p, puzzleRules(run, p), pl, salt(seed, `pz:${node.id}:${run.level.attempt}`));
        sec = res.tries * pl.sec * 1.5;
      } else {
        res = playXqGame(spec, levelRules(run), pl, salt(seed, `g:${node.id}:${run.level.attempt}`));
        sec = res.yours * pl.sec + res.hers;
      }
      run = { ...run, level: { ...run.level, ms: Math.round(sec * 1000) } };
      stats.levels.push({ type: node.type, win: res.win, boss: node.type === "boss" ? run.boss.id : null });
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

/** 每个关主：同样的种子打 n 盘关主那关（业余、「险途」0 档、不带卡）。 */
function bossRate(boss, n, pl) {
  let w = 0;
  const b = XQ_BOSSES.find((x) => x.id === boss);
  const list = BANK.play.filter((p) => p.level >= 4);
  for (let s = 0; s < n; s++) {
    const p = list[(s * 7) % list.length];
    const rules = xqRulesOf(b.rules.map((g) => g[s % g.length]), { you: 0, type: "game", seed: s, node: "5-0" });
    const spec = { type: "game", boss, you: 0, fen: p.fen, limit: 30, engine: { ...b.engine }, clockMs: b.clockMs };
    if (playXqGame(spec, rules, pl, salt(s, `boss:${boss}`)).win) w++;
  }
  return w / n;
}

/** 一张卡：在它起作用的那种关里，同样的种子带着打 n 关、不带打 n 关（业余）。 */
function lift(card, n, pl) {
  const c = cardById(card);
  const out = { card, game: null, defend: null, puzzle: null };
  if (c.applies.includes("game")) {
    const one = (mk) => {
      let w0 = 0;
      let w1 = 0;
      for (let s = 0; s < n; s++) {
        const spec = mk(s);
        const r0 = xqRulesOf([], { you: 0, type: "game", seed: s, node: "3-0" });
        const r1 = xqRulesOf([card], { you: 0, type: "game", seed: s, node: "3-0" });
        if (playXqGame(spec, r0, pl, salt(s, "lift")).win) w0++;
        if (playXqGame(spec, r1, pl, salt(s, "lift")).win) w1++;
      }
      return { without: w0 / n, with: w1 / n };
    };
    // 让她一车只用换得的局面（游历里也这样挑，web/journey/run.js），第 3 档不够就带上浅的
    const fit = (p) => card !== "xRook" || !!p.rook;
    const plays = BANK.play.filter((p) => (card === "xRook" ? p.level <= 3 : p.level === 3) && fit(p));
    const at = (list, s) => ({ fen: list[(s * 5) % list.length].fen, rook: list[(s * 5) % list.length].rook });
    out.game = one((s) => ({ type: "game", you: 0, ...at(plays, s), limit: 25, engine: { rung: xqRungAt(6).id } }));
    const holds = BANK.hold.filter((p) => p.level >= 3 && fit(p));
    out.defend = one((s) => ({ type: "game", defend: true, you: 0, ...at(holds, s), survive: holds[(s * 5) % holds.length].n, engine: { rung: xqRungAt(8).id } }));
  }
  if (c.applies.includes("puzzle")) {
    let w0 = 0;
    let w1 = 0;
    let k = 0;
    const tier = BANK.mate.filter((p) => p.n === 2 || p.n === 3);
    for (let s = 0; k < n && s < n * 3; s++) {
      const p = tier[(s * 37) % tier.length];
      const r1 = xqRulesOf([card], { type: "puzzle" });
      const sv = xqPuzzleSolver(p, r1, 200_000);
      if (sv.run(xqRecheck(p, sv)) !== true) continue;
      k++;
      if (playXqPuzzle(p, xqRulesOf([], { type: "puzzle" }), pl, salt(s, "lp")).win) w0++;
      if (playXqPuzzle(p, r1, pl, salt(s, "lp")).win) w1++;
    }
    out.puzzle = k ? { without: w0 / k, with: w1 / k } : null;
  }
  return out;
}

// ── 跑 ─────────────────────────────

const pct = (x) => `${Math.round(x * 100)}%`;
const KIND = { yours: "你的规则", both: "双方规则", see: "看得见", count: "次数", curse: "诅咒", general: "通用" };
const ONLY = arg("cards", null)?.split(",") ?? null;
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
    lines.push(`象棋游历模拟（bench/xq-journey-sim.mjs）：每种模拟的你、每档「险途」各 ${RUNS} 趟（种子 ${SEED0}…），假钟（一问走 ${STEP}）。`);
    lines.push("");
    lines.push("| 险途 | 模拟的你 | 打通 | 平均到第几层 | 题 | 局 | 守 | 精英 | 关主 | 一趟（中位 / 九成） |");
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
        lines.push(
          `| ${serious} | ${pl.name} | ${pct(rs.filter((x) => x.end === "clear").length / rs.length)} | ${(rs.reduce((s, x) => s + x.reached + 1, 0) / rs.length).toFixed(1)} | ${rate((x) => x.type === "puzzle" || x.type === "start")} | ${rate((x) => x.type === "game")} | ${rate((x) => x.type === "defend")} | ${rate((x) => x.type === "elite")} | ${rate((x) => x.type === "boss")} | ${median(mins).toFixed(1)} / ${q90(mins).toFixed(1)} 分钟 |`,
        );
        console.error(`  ${serious} ${pl.name} 完（${Math.round((performance.now() - t0) / 1000)} 秒）`);
      }
    lines.push("");
    lines.push("（括号里是那种关打了几次，含吃了干粮重来的。题含开局那一格。九成：九成的趟在这个时间以内。）");
  }
  if (part.includes("bosses") && BOSS_N > 0) {
    lines.push("");
    lines.push(`每个关主（关主那一关单打：占优少的两档局面、30 步内赢、带她的规则，「险途」0 档、不带卡；各 ${BOSS_N} 盘）`);
    lines.push("");
    lines.push(`| 关主 | ${PLAYER_IDS.map((id) => PLAYERS[id].name).join(" | ")} |`);
    lines.push(`|---|${PLAYER_IDS.map(() => "---").join("|")}|`);
    for (const b of XQ_BOSSES) {
      lines.push(`| ${b.name} | ${PLAYER_IDS.map((id) => pct(bossRate(b.id, BOSS_N, PLAYERS[id]))).join(" | ")} |`);
      console.error(`  关主 ${b.name} 完（${Math.round((performance.now() - t0) / 1000)} 秒）`);
    }
  }
  if (part.includes("cards") && LIFT > 0) {
    lines.push("");
    lines.push(`每张卡：带着和不带的通过率（业余，同样的种子各 ${LIFT} 关；「局」是第 3 档的局面、她 ${xqRungAt(6).id}、25 步内赢；「守」第 3 档以上的守题、她 ${xqRungAt(8).id}；题是 2–3 步杀）`);
    lines.push("");
    lines.push("| 卡 | 类 | 局：不带 → 带 | 差 | 守：不带 → 带 | 差 | 题：不带 → 带 | 差 | 看 |");
    lines.push("|---|---|---|---|---|---|---|---|---|");
    for (const c of cardsOf("xiangqi").filter((x) => x.kind !== "general" && !x.later && (!ONLY || ONLY.includes(x.id)))) {
      const l = lift(c.id, LIFT, PLAYERS.amateur);
      const d = (x) => (x ? Math.round((x.with - x.without) * 100) : null);
      const dg = d(l.game);
      const dd = d(l.defend);
      const dp = d(l.puzzle);
      const worst = Math.max(dg ?? -99, dd ?? -99, dp ?? -99);
      const best = Math.min(dg ?? 99, dd ?? 99, dp ?? 99);
      const note = c.kind === "curse" ? (best < 0 ? "诅咒：有坏处" : "诅咒：没看出坏处") : worst > 15 ? "太强（> +15%）" : worst <= 0 ? "没用（≤ 0）" : "";
      const cell = (x) => (x ? `${pct(x.without)} → ${pct(x.with)}` : "—");
      lines.push(`| ${c.name} | ${KIND[c.kind]} | ${cell(l.game)} | ${dg ?? "—"} | ${cell(l.defend)} | ${dd ?? "—"} | ${cell(l.puzzle)} | ${dp ?? "—"} | ${note} |`);
      console.error(`  卡 ${c.name} 完（${Math.round((performance.now() - t0) / 1000)} 秒）`);
    }
    lines.push("");
    lines.push("（「预警」：模拟的你要走坏的那一步一半时候看了预警、这一步不乱走；「悔一手」：走坏了七成看得出来、她应完就悔。）");
  }
  lines.push("");
  lines.push(`跑了 ${Math.round((performance.now() - t0) / 1000)} 秒。`);
  console.log(lines.join("\n"));
}
