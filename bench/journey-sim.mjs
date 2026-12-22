// 游历的平衡模拟（docs/board-games/journey-design.md §4.8，R2 五子棋）：和页面同一份规则、地图、状态机、她的引擎（web/journey/*），
// 「模拟的你」也是她的引擎（梯子上的一级）+ 按概率 p 从前 k 个候选里乱挑一手（模拟大错）；题按每一手「看出来」的概率下对或下错。
// 跑完印一张 Markdown 表（写进 docs/features.md「游历的模拟」）。钟是假的（节点数定预算），同一个种子跑出同样的数。不进打包。
//
//   node bench/journey-sim.mjs [--runs 300] [--serious 0] [--players novice,amateur,strong] [--lift 120] [--seed 1] [--wager 0]
//   分四份并行：--seed 1 --runs 75 --dump a.json、--seed 76 --runs 75 --dump b.json……，再 --merge a.json,b.json,… --lift 0 合起来印表。
//
// 底子（一趟 v2）：干粮 3 份、出发先挑一张、茶歇三样（teaChoice）、赌注（--wager p：能下赌注的关按概率 p 下，默认不下）。
// 表下面多一行干粮吃了几份、磨了几张、下了几次赌注。
// 路数：模拟的你按路数选卡（valueOf：同一路已经有几张就多几分，能成路的那张最值，
// 诅咒只在它能成路时拿）；一盘里会摆开局的子和石头、投石、挑落石的落点（playGame）。表下面报成路的比例、
// 「成路的一趟」「没成路的一趟」各自的打通率和过关主的比例。
//
// 解局（消耗卡）：模拟的你带着它时，一道题错过一次以后用（回到题面就用，初标下一手、精两手、化整条），
// 标着的那几手照标的下（一定对）；用了这张就从手上拿掉。
//
// 一趟多长：每关的手数 × 你的用时（新手 22 秒一手、业余 18 秒、强 14 秒；题里多想一半）+ 她每手 1 秒 + 茶歇、棋摊各 20 秒。
// 你一手的用时照 plugin.json 写的「五子棋一局 5–10 分钟」（一局你下 15–20 手）折出来的；对局记录里的实际用时云上拿不到，
// 以后用棋风笔记里的实际用时换（docs/features.md 里写着）。

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Board, forced, priority } from "../web/gomoku-ai.js";
import { REVEAL_STEPS, START_POOL, WAYS, cardById, cardsOf, rng, salt, wayCount, wayOf, wouldMake } from "../web/journey/cards.js";
import { BOSSES, boardOf, fakeClock, makeSearch, quickWin, rungAt, trapMove } from "../web/journey/her.js";
import { LevelGame, PuzzleLevel, longestAt, nearOnLine, puzzleSolver, recheckGen, revealLine } from "../web/journey/level.js";
import { TYPE_NAME, nodeById } from "../web/journey/map.js";
import { RATIONS, choices, choose, endRun, finishLevel, gradeOf, honable, useCard, levelRules, levelSpec, madeWays, newRun, pick, puzzleRules, retry, runMs, setPuzzle, stall, tea, wagerFor } from "../web/journey/run.js";
import { CENTER, SMALL_LIMIT, SMALL_RUNG, rulesOf } from "../web/journey/rules.js";

const here = dirname(fileURLToPath(import.meta.url));
const BANK = JSON.parse(readFileSync(join(here, "..", "web", "puzzles", "gomoku-win.json"), "utf8"));
const arg = (name, d) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const RUNS = Number(arg("runs", 300));
const SERIOUS = String(arg("serious", "0")).split(",").map(Number);
const LIFT = Number(arg("lift", 120));
const SEED0 = Number(arg("seed", 1));
const WAGER = Number(arg("wager", 0));
/** 分几份并行跑（第 4 步加的）：--dump 文件 把每一趟的数存下来；--merge 文件1,文件2 读回来合在一起印表（不再跑）。 */
const DUMP = arg("dump", null);
const MERGE = arg("merge", null);

/**
 * 模拟的你（§4.8 的三种人设）。rung：你下一盘时用梯子上的哪一级；blunder、k：每一手按 p 从前 k 个候选里乱挑；
 * see：题里每一手看出来的概率（第 t 档再减 0.04 × (t − 1)）；sec：你一手的中位用时（秒）。
 */
export const PLAYERS = {
  novice: { name: "新手", rung: "G2", blunder: 0.2, k: 5, see: 0.62, sec: 22 },
  amateur: { name: "业余", rung: "G5", blunder: 0.1, k: 4, see: 0.8, sec: 18 },
  strong: { name: "强", rung: "G7", blunder: 0.04, k: 3, see: 0.93, sec: 14 },
};
const PLAYER_IDS = String(arg("players", "novice,amateur,strong")).split(",");
/** 模拟用的卡池：五子棋的卡都解锁了（以前把象棋、围棋的卡也放了进来，三选一里会出在五子棋里不起作用的卡）。 */
const GOMOKU_POOL = cardsOf("gomoku").map((c) => c.id).filter((x) => x !== "grudge");

// ── 一关 ─────────────────────────────

/** 你这一手（一盘里）。 */
function yourMove(g, pl, r, clock) {
  const blind = g.rules.blind ? 0.05 : 0;
  const hurry = g.spec.clockMs ? 0.05 : 0;
  const slip = r() < pl.blunder + blind + hurry;
  // 预判：要下坏棋的那一手看了她的两个点，这一手不乱下（每关一次）
  if (slip && g.rules.foresee && !g.foreseen && r() < 0.5) g.foreseen = true;
  else if (slip) {
    const b = boardOf(g.cells, g.rules);
    const list = b
      .candidates(g.you)
      .filter((c) => !g.whyNot(c.i))
      .sort((p, q) => priority(q) - priority(p))
      .slice(0, pl.k);
    if (list.length) return list[Math.floor(r() * list.length)].i;
  }
  const s = makeSearch(g.cells, g.you, { rung: pl.rung }, { ...g.rules, shallow: false }, { now: clock, rng: r });
  const m = s.run()?.move;
  return m !== null && m !== undefined && !g.whyNot(m) ? m : firstFree(g);
}

function firstFree(g) {
  for (let i = 0; i < g.cells.length; i++) if (!g.whyNot(i)) return i;
  return null;
}

/** 她这一手。 */
function herMove(g, r, clock) {
  const want = g.mirrorWant();
  if (want !== null) return { move: want };
  const engine = g.spec.engine ?? { rung: "G4" };
  if (engine.trap) {
    const t = trapMove(g.cells, g.her, g.rules, quickWin(clock, 40));
    if (t) return { move: t.move, trap: t.trap };
  }
  const m = makeSearch(g.cells, g.her, engine, g.rules, { now: clock, rng: r }).run()?.move;
  if (m !== null && m !== undefined && !g.whyNot(m, g.her)) return { move: m };
  for (let i = 0; i < g.cells.length; i++) if (!g.whyNot(i, g.her)) return { move: i };
  return { move: null };
}

/** 要摆的那一样摆在哪（模拟的你）：蓄势的子先天元再角上的星；石头堵她最想下的点，盘上没有她的子就放在角落（不碍自己的事）。 */
function placeAt(g) {
  const p = g.placing;
  const ok = g.placeable(p);
  // 破子、化子：动她连得最长的那一颗
  if (p.kind === "take" || p.kind === "petrify") return ok.slice().sort((a, b) => longestAt(g.cells, b, g.her) - longestAt(g.cells, a, g.her))[0];
  if (p.kind === "stone") return ok.includes(CENTER) ? CENTER : ok[0];
  // 带着借石：石头是自己的子——开局摆在天元旁边（隔一格，同一行 / 同一斜线），盘上有自己的子就摆在自己分最高的那一点
  if (g.rules.lend) {
    if (g.cells.includes(g.you)) {
      const mine = boardOf(g.cells, g.rules).candidates(g.you).sort((a, b) => b.a - a.a);
      const c = mine.find((x) => ok.includes(x.i));
      if (c) return c.i;
    }
    const spot = [CENTER + 2, CENTER + 2 * 15 + 2, CENTER - 2, CENTER - 2 * 15 - 2].find((i) => ok.includes(i));
    if (spot !== undefined) return spot;
  }
  if (g.cells.includes(g.her)) {
    const hers = boardOf(g.cells, g.rules).candidates(g.her).sort((a, b) => priority(b) - priority(a));
    const c = hers.find((x) => ok.includes(x.i));
    if (c) return c.i;
  }
  return ok.find((i) => i % 15 >= 1 && i >= 15) ?? ok[0];
}

/**
 * 棋袋：这一手（下在 m）用手上的哪一颗（模拟的你）。
 * 能赢的那一手用什么都行；旁边有她的子用破子、化子；这一手能连成三个以上用养子；第 3 手起有对子就用；
 * 磐石只在这一手纯粹是挡（落下以后你自己连不到两个）时用；手上压着两颗以上磐石就换一手。
 */
function chooseStone(g, m) {
  const has = (id) => g.hand.indexOf(id);
  if (g.hand.filter((x) => x === "rock").length >= 2 && g.swapLeft > 0 && g.pile.length) g.swap();
  const after = Int8Array.from(g.cells);
  after[m] = g.you;
  const mine = longestAt(after, m, g.you);
  const beside = g.hersBeside(m).length;
  let k = -1;
  if (beside && has("turn") >= 0) k = has("turn");
  else if (beside && has("break") >= 0) k = has("break");
  else if (mine >= 3 && mine < 5 && has("grow") >= 0) k = has("grow");
  else if (g.yourMoves >= 2 && mine < 5 && has("twin") >= 0) k = has("twin");
  else if (g.yourMoves >= 2 && mine <= 1 && has("rock") >= 0) k = has("rock");
  else if (has("plain") >= 0) k = has("plain");
  else k = g.hand.findIndex((x) => x !== "rock");
  if (k < 0) k = 0;
  g.pick(k);
}

/** 投石：她有一手非挡不可的（冲四、活三）而你不能直接赢时，把石头放在那一点，这一手就腾出来了。回放了没有。 */
function maybeToss(g) {
  if (g.tossLeft <= 0 || g.doubling) return false;
  const b = boardOf(g.cells, g.rules);
  const cands = b.candidates(g.you);
  const f = forced(cands);
  if (!f || f.win || !f.moves?.length) return false;
  return g.toss(f.moves[0].i).ok;
}

/** 下一盘：回 { win, yours, hers, trapped }。 */
export function playGame(spec, rules, pl, seed) {
  const r = rng(seed);
  const clock = fakeClock(1);
  const g = new LevelGame(spec, rules);
  let trap = null;
  let trapped = 0;
  let guard = 0;
  while (!g.over && guard++ < 500) {
    if (g.placing) {
      // 开局摆的子、石头，磨过的落石：先摆完
      if (!g.place(placeAt(g)).ok) break;
      continue;
    }
    if (g.turn === g.you) {
      maybeToss(g);
      // 双子：第 6 手以后用掉；悔一手：她连成五以前退回（模拟的你看得见自己输了）
      if (g.doubleLeft > 0 && g.yourMoves >= 5 && !g.doubling) g.startDouble();
      let m = yourMove(g, pl, r, clock);
      // 头一手有先机：这一手会是两颗里的第一颗（play 里自己开）
      if (m !== null && g.doubling === 1 && g.apart && g.whyNot(m) === null && nearOnLine(g.seq.at(-1)[0], m)) {
        // 双子的第二颗：离第一颗那几条线远一点的、分最高的那一点
        const b = boardOf(g.cells, g.rules);
        const ok = b.candidates(g.you).filter((c) => !g.whyNot(c.i) && !nearOnLine(g.seq.at(-1)[0], c.i)).sort((p, q) => priority(q) - priority(p));
        m = ok[0]?.i ?? firstFree(g);
      }
      if (m === null) break;
      if (trap !== null && m === trap) trapped++;
      trap = null;
      if (g.bag0 && g.doubling !== 1) chooseStone(g, m);
      g.play(m);
    } else {
      const h = herMove(g, r, clock);
      if (h.move === null) break;
      trap = h.trap ?? null;
      const before = g.log.slice();
      g.herPlay(h.move);
      if (g.over && g.result === "lose" && g.rules.undo && !g.usedUndo) {
        // 输在这一手：悔一手——退回你上一手以前（和页面上「她下完、你悔」一样），每关一次
        const k = before.map((e) => e[0]).lastIndexOf("y");
        if (k >= 0) {
          g.reset();
          for (const e of before.slice(0, k)) g.apply(e);
          g.undoLeft = 0;
          g.usedUndo = true;
        }
      }
    }
  }
  return { win: g.result === "win", yours: g.yourMoves, hers: g.herMoves, trapped, usedUndo: g.usedUndo, game: g };
}

/** 做一道题：回 { win, tries（下了几手，含错的）, usedReveal（用了解局） }。reveal：带着解局时标几手（0 是没带）。 */
export function playPuzzle(p, rules, pl, tier, seed, reveal = 0) {
  const r = rng(seed);
  const lv = new PuzzleLevel(p, rules, puzzleSolver(p, rules, 200_000));
  const see = Math.max(0.3, pl.see - 0.04 * (tier - 1) + (rules.roomy ? 0.05 : 0));
  let tries = 0;
  let guard = 0;
  /** 解局用了：从第几手起标（错过一次、回到题面时用，所以是 0）。 */
  let usedAt = null;
  while (!lv.over && guard++ < 60) {
    tries++;
    let m = null;
    if (reveal && usedAt === null && lv.errors >= 1 && lv.run.yours.length === 0) usedAt = 0;
    const k = lv.run.yours.length;
    if (usedAt !== null && k >= usedAt && k < usedAt + reveal) m = revealLine(lv, 1)?.[0]?.s ?? null;
    if (m === null && r() < see) m = lv.run.bestNow();
    if (m === null) {
      // 下错：附近随便一手（多半不逼）
      const b = new Board(lv.run.cells);
      const list = b
        .candidates(lv.you)
        .sort((x, y) => priority(y) - priority(x))
        .slice(0, 6);
      m = list.length ? list[Math.floor(r() * list.length)].i : 112;
    }
    lv.move(m);
  }
  return { win: lv.result === "win", tries, usedUndo: lv.usedUndo, usedReveal: usedAt !== null };
}

/** 一关题：按页面的做法——候选按顺序带卡再证，用第一道证得过的。 */
function pickPuzzle(run) {
  for (const p of run.level.spec.candidates) {
    const rules = puzzleRules(run, p);
    const s = puzzleSolver(p, rules, 9000);
    if (s.run(recheckGen(p, s, rules)) === true) return p;
  }
  return null;
}

// ── 一趟 ─────────────────────────────

/**
 * 选卡的偏好：少见的 > 次数、看得见 > 你的规则 > 双方 > 通用；按路数再加——手上同一路已经有几张就多 3 分一张，
 * 拿了就成路的那张再多 6 分。诅咒平常不拿，只在它正好能成路时拿（held：手上的卡）。
 */
const VALUE = { count: 4, see: 3, yours: 3, both: 2, general: 1, stone: 3, curse: -5 };
const BY_WAY = !process.argv.includes("--noways");
function valueOf(id, held = []) {
  const c = cardById(id);
  let v = (c?.rare ? 2 : 0) + (VALUE[c?.kind] ?? 0);
  if (!BY_WAY) return v;
  const w = wayOf(id);
  if (w) v += 3 * (wayCount(held.filter((x) => x !== id))[w] ?? 0);
  if (wouldMake(held, id)) v += c?.kind === "curse" ? 9 : 6;
  return v;
}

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
  let run = newRun({ seed, serious, pool: opts.pool ?? START_POOL, bosses: opts.bosses ?? ["serious", "tease", "hasty"], odd: opts.odd ?? true, at: 0 });
  const stats = { levels: [], minutes: 0, cards: new Set(), boss: run.boss.id, wagers: 0, wagerWins: 0, madeAt: null };
  const wagerP = opts.wager ?? 0;
  let extraSec = 0;
  for (let guard = 0; guard < 40 && !run.end; guard++) {
    if (run.phase === "map") {
      const cs = choices(run);
      const to = cs[Math.floor(r() * cs.length)];
      // 赌注：能下的关按概率下（干粮只剩 1 份时不赌）
      const bet = wagerP > 0 && run.rations > 1 && r() < wagerP && !!wagerFor(run, to);
      if (bet) stats.wagers++;
      run = choose(run, to, BANK, { wager: bet });
      continue;
    }
    if (run.phase === "tea") {
      run = tea(run, teaChoice(run));
      extraSec += 20;
      continue;
    }
    if (run.phase === "stall") {
      const o = run.offer;
      const room = run.cards.length + 2 <= 5;
      run = stall(run, o.curse && o.choices.length && room && r() < 0.5 ? o.choices[0] : null);
      extraSec += 20;
      continue;
    }
    if (run.phase === "pick") {
      const held = run.cards;
      const offer = run.offer.cards.filter((id) => valueOf(id, held) > 0).sort((a, b) => valueOf(b, held) - valueOf(a, held));
      const id = offer[0] ?? null;
      let drop = null;
      // 满了：扔手上最不值的那张（成了路的、快成路的不扔）
      if (id && run.cards.length >= 5 && !cardById(id).instant) drop = run.cards.slice().sort((a, b) => valueOf(a, held) - valueOf(b, held))[0];
      run = pick(run, id, drop);
      if (stats.madeAt === null && madeWays(run).length) stats.madeAt = run.at ? Number(run.at.split("-")[0]) + 1 : 0;
      continue;
    }
    if (run.phase === "failed") {
      run = retry(run);
      continue;
    }
    if (run.phase === "level") {
      const node = nodeById(run.map, run.level.node);
      const spec = run.level.spec;
      for (const c of run.cards) stats.cards.add(c);
      let res;
      let sec;
      if (spec.type === "puzzle") {
        const p = pickPuzzle(run);
        if (!p) {
          run = finishLevel(run, "win");
          continue;
        }
        run = setPuzzle(run, p.id);
        const rules = puzzleRules(run, p);
        const reveal = run.cards.includes("jieju") && !run.level.reveal ? REVEAL_STEPS[gradeOf(run, "jieju")] : 0;
        res = playPuzzle(p, rules, pl, spec.tier, salt(seed, `pz:${node.id}:${run.level.attempt}`), reveal);
        if (res.usedReveal) {
          run = useCard(run, "jieju", { at: 0 });
          stats.reveals = (stats.reveals ?? 0) + 1;
        }
        sec = res.tries * pl.sec * 1.5;
      } else {
        const rules = levelRules(run);
        res = playGame(spec, rules, pl, salt(seed, `g:${node.id}:${run.level.attempt}`));
        sec = res.yours * pl.sec + res.hers * 1;
      }
      run = { ...run, level: { ...run.level, ms: Math.round(sec * 1000) } };
      stats.levels.push({ type: node.type, layer: node.layer, win: res.win, boss: node.type === "boss" ? run.boss.id : null, cards: [...run.cards], spec: spec.type, made: madeWays(run) });
      if (res.win && run.level.wager) stats.wagerWins++;
      run = finishLevel(run, res.win ? "win" : "lose", { usedUndo: res.usedUndo });
      continue;
    }
  }
  if (!run.end) run = endRun(run, "quit");
  stats.minutes = (runMs(run) / 1000 + extraSec) / 60;
  stats.end = run.end.why;
  stats.reached = run.end.layer;
  stats.eaten = (serious >= 2 ? 1 : RATIONS) - run.rations;
  stats.rations = run.rations;
  stats.honed = run.fine.length;
  stats.hand = run.cards.length;
  stats.made = madeWays(run);
  return stats;
}

// ── 每张卡带着和不带的差 ─────────────────────────────

/** 一张卡在它起作用的那种关里：同样的种子带着打 n 关、不带打 n 关（业余），回两种通过率。 */
function lift(card, n, pl) {
  const c = cardById(card);
  const out = { card, game: null, puzzle: null };
  if (c.applies.includes("game")) {
    const run = (spec, you) => {
      let w0 = 0;
      let w1 = 0;
      for (let s = 0; s < n; s++) {
        const r0 = rulesOf([], { you, type: "game", seed: s, node: "3-0" });
        // 带着的那张在你手上（落石的落点你挑）；小盘的一盘照 run.js 多几手、她低一级
        const r1 = rulesOf([card], { you, type: "game", seed: s, node: "3-0", hand: [card] });
        const spec1 = card === "small" && spec.limit ? { ...spec, limit: spec.limit + SMALL_LIMIT, engine: { rung: rungAt(5 - SMALL_RUNG).id } } : spec;
        if (playGame(spec, r0, pl, salt(s, "lift")).win) w0++;
        if (playGame(spec1, r1, pl, salt(s, "lift")).win) w1++;
      }
      return { without: w0 / n, with: w1 / n };
    };
    out.game = run({ type: "game", you: 1, limit: 20, setup: [], engine: { rung: rungAt(5).id } }, 1);
    out.defend = run({ type: "game", defend: true, you: 2, survive: 12, setup: [[112, 1], [128, 1]], engine: { rung: rungAt(4).id, attack: 1.3 } }, 2);
  }
  if (c.applies.includes("puzzle")) {
    let w0 = 0;
    let w1 = 0;
    let k = 0;
    const tier2 = BANK.filter((p) => p.level === 2 || p.level === 3);
    for (let s = 0; k < n && s < n * 3; s++) {
      const p = tier2[(s * 37) % tier2.length];
      const you = p.turn === "w" ? 2 : 1;
      const r1 = rulesOf([card], { you, type: "puzzle" });
      const sv = puzzleSolver(p, r1, 9000);
      if (sv.run(recheckGen(p, sv, r1)) !== true) continue;
      k++;
      if (playPuzzle(p, rulesOf([], { you, type: "puzzle" }), pl, p.level, salt(s, "lp")).win) w0++;
      // 解局不改规则：带着就是错一次以后标下一手（初）
      if (playPuzzle(p, r1, pl, p.level, salt(s, "lp"), card === "jieju" ? REVEAL_STEPS[0] : 0).win) w1++;
    }
    out.puzzle = k ? { without: w0 / k, with: w1 / k } : null;
  }
  return out;
}

// ── 一套成路带着和不带的差（第 4 步：§6 第 3 条「成路的一套 +25–40%」）─────────

/** 每条路凑成路的那三张（初）：石阵不拿诅咒；先声的蓄势当攒了 1 颗；禁手不拿宽裕（只管题）、拿诅咒「你受禁手」以外的。 */
const SET_HANDS = { stone: ["rocks", "toss", "borrow"], lead: ["first", "charge", "double"], ban: ["shallow", "mirror", "overline"] };
/** 量哪几种关：第 4、5 层的局（地图上的层是 3、4）、关主三种。 */
const SET_NODES = [
  { id: "3-0", layer: 3, type: "game" },
  { id: "4-0", layer: 4, type: "game" },
  { id: "5-0", layer: 5, type: "boss", boss: "serious" },
  { id: "5-0", layer: 5, type: "boss", boss: "tease" },
  { id: "5-0", layer: 5, type: "boss", boss: "hasty" },
];

/** 一种关（node）带着 hand（成了路的一套）和什么都不带各打 n 盘（同样的种子），回两种通过率。 */
function setLift(node, hand, n, pl) {
  let w0 = 0;
  let w1 = 0;
  for (let s = 0; s < n; s++) {
    const base = newRun({ seed: s + 1, pool: [], bosses: [node.boss ?? "serious"] });
    const run = { ...base, cards: [], phase: "map" };
    const spec = levelSpec(run, node, BANK);
    const o = { you: spec.you, type: "game", seed: s + 1, node: node.id };
    const r0 = rulesOf([...run.boss.rules.filter(() => node.type === "boss")], o);
    const r1 = rulesOf([...hand, ...run.boss.rules.filter(() => node.type === "boss")], { ...o, hand, charge: 1 });
    if (playGame(spec, r0, pl, salt(s, "set")).win) w0++;
    if (playGame(spec, r1, pl, salt(s, "set")).win) w1++;
  }
  return { without: w0 / n, with: w1 / n };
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
  lines.push(`游历模拟（bench/journey-sim.mjs，${new Date().toISOString().slice(0, 10)}）：每种模拟的你、每档「险途」各 ${MERGE ? `${MERGE.split(",").length} 份合起来` : `${RUNS} 趟（种子 ${SEED0}…）`}，假钟。`);
  lines.push("");
  lines.push("| 险途 | 模拟的你 | 打通 | 平均到第几层 | 题 | 局 | 守 | 精英 | 奇遇 | 关主 | 较真 / 捉弄 / 急性子 | 一趟（中位 / 九成） |");
  lines.push("|---|---|---|---|---|---|---|---|---|---|---|---|");
  const all = {};
  const notes = [];
  for (const serious of SERIOUS)
    for (const id of PLAYER_IDS) {
      const pl = PLAYERS[id];
      let rs = [];
      if (MERGE) rs = MERGE.split(",").flatMap((f) => JSON.parse(readFileSync(f, "utf8"))[`${serious}:${id}`] ?? []);
      else for (let k = 0; k < RUNS; k++) rs.push(simRun(SEED0 + k, serious, pl, { pool: GOMOKU_POOL, wager: WAGER }));
      all[`${serious}:${id}`] = rs;
      const lv = rs.flatMap((x) => x.levels);
      const rate = (f) => {
        const xs = lv.filter(f);
        return xs.length ? `${pct(xs.filter((x) => x.win).length / xs.length)}（${xs.length}）` : "—";
      };
      const bossRate = (b) => {
        const xs = lv.filter((x) => x.boss === b);
        return xs.length ? pct(xs.filter((x) => x.win).length / xs.length) : "—";
      };
      const mins = rs.map((x) => x.minutes);
      lines.push(
        `| ${serious} | ${pl.name} | ${pct(rs.filter((x) => x.end === "clear").length / rs.length)} | ${(rs.reduce((s, x) => s + x.reached + 1, 0) / rs.length).toFixed(1)} | ${rate((x) => x.type === "puzzle" || x.type === "start")} | ${rate((x) => x.type === "game")} | ${rate((x) => x.type === "defend")} | ${rate((x) => x.type === "elite")} | ${rate((x) => x.type === "odd")} | ${rate((x) => x.type === "boss")} | ${bossRate("serious")} / ${bossRate("tease")} / ${bossRate("hasty")} | ${median(mins).toFixed(1)} / ${q90(mins).toFixed(1)} 分钟 |`,
      );
      const cleared = rs.filter((x) => x.end === "clear");
      const avg = (xs, f) => (xs.length ? (xs.reduce((s, x) => s + f(x), 0) / xs.length).toFixed(2) : "—");
      const left = [0, 1, 2, 3].map((n) => cleared.filter((x) => x.rations === n).length);
      notes.push(
        `「险途」${serious} · ${pl.name}：打通的 ${cleared.length} 趟平均剩 ${avg(cleared, (x) => x.rations)} 份干粮（剩 1 / 2 / 3 份的各 ${left[1]} / ${left[2]} / ${left[3]} 趟），到头时平均带 ${avg(rs, (x) => x.hand)} 张卡、磨过 ${avg(rs, (x) => x.honed)} 张；` +
          (WAGER > 0 ? `下了 ${rs.reduce((s, x) => s + x.wagers, 0)} 次赌注，过了 ${rs.reduce((s, x) => s + x.wagerWins, 0)} 次。` : "没下赌注。") +
          `用了 ${rs.reduce((s, x) => s + (x.reveals ?? 0), 0)} 次解局（${rs.filter((x) => x.reveals).length} 趟）。`,
      );
      // 路数：成路的比例、成路 / 没成路的一趟各自的打通率和过关主的比例（到头时手上成了路的算「成路的一趟」）
      const made = rs.filter((x) => x.made.length);
      const plain = rs.filter((x) => !x.made.length);
      const clear = (xs) => (xs.length ? `${pct(xs.filter((x) => x.end === "clear").length / xs.length)}（${xs.length} 趟）` : "—");
      const bossOf = (f) => {
        const xs = lv.filter((x) => x.type === "boss" && f(x));
        return xs.length ? `${pct(xs.filter((x) => x.win).length / xs.length)}（${xs.length} 盘）` : "—";
      };
      // 每一层（含吃了干粮重来的）：下一盘的关、题各过了几成；带着成路的局过了几成
      const layerRate = (f) => {
        const xs = lv.filter(f);
        return xs.length ? `${pct(xs.filter((x) => x.win).length / xs.length)}` : "—";
      };
      notes.push(
        `「险途」${serious} · ${pl.name} · 每层：` +
          [0, 1, 2, 3, 4, 5]
            .map((l) => `第 ${l + 1} 层 题 ${layerRate((x) => x.layer === l && (x.type === "puzzle" || x.type === "start" || (x.type === "elite" && x.spec === "puzzle")))}、一盘 ${layerRate((x) => x.layer === l && x.spec === "game")}（带成路 ${layerRate((x) => x.layer === l && x.spec === "game" && x.made.length)}）`)
            .join("；") + "。",
      );
      const byWay = Object.values(WAYS).map((w) => `${w.name} ${made.filter((x) => x.made.includes(w.id)).length}`).join("、");
      notes.push(
        `「险途」${serious} · ${pl.name} · 路数：${made.length} / ${rs.length} 趟成了路（${pct(made.length / rs.length)}；${byWay}；平均在第 ${avg(made, (x) => x.madeAt ?? 0)} 层以后成的）。` +
          `成路的一趟打通 ${clear(made)}，没成路的 ${clear(plain)}；关主那一盘带着成路的过 ${bossOf((x) => x.made.length)}，没带的 ${bossOf((x) => !x.made.length)}。`,
      );
      console.error(`  ${serious} ${pl.name} 完（${Math.round((performance.now() - t0) / 1000)} 秒）`);
    }
  if (DUMP) writeFileSync(DUMP, JSON.stringify(all, (k, v) => (v instanceof Set ? [...v] : v)));
  lines.push("");
  lines.push(`（括号里是那种关打了几次，含吃了干粮重来的。题含开局那一格。九成：九成的趟在这个时间以内。）`);
  lines.push("");
  for (const n of notes) lines.push(`- ${n}`);
  const SETS = Number(arg("sets", 0));
  if (SETS > 0) {
    lines.push("");
    lines.push(`成路的一套：带着（初的三张 + 成路）和什么都不带的通过率（业余，同样的种子各 ${SETS} 盘）`);
    lines.push("");
    lines.push(`| 成路 | ${SET_NODES.map((x) => (x.type === "boss" ? `关主「${BOSSES.find((b) => b.id === x.boss).name}」` : `第 ${x.layer + 1} 层的局`)).join(" | ")} |`);
    lines.push(`|---|${SET_NODES.map(() => "---").join("|")}|`);
    const only = arg("setways", null)?.split(",") ?? null;
    for (const [w, hand] of Object.entries(SET_HANDS).filter(([x]) => !only || only.includes(x))) {
      const cells = SET_NODES.map((node) => {
        const l = setLift(node, hand, SETS, PLAYERS.amateur);
        return `${pct(l.without)} → ${pct(l.with)}（${Math.round((l.with - l.without) * 100) >= 0 ? "+" : ""}${Math.round((l.with - l.without) * 100)}）`;
      });
      lines.push(`| ${WAYS[w].name}「${WAYS[w].made.name}」 | ${cells.join(" | ")} |`);
      console.error(`  成路 ${WAYS[w].name} 完`);
    }
  }
  if (LIFT > 0) {
    lines.push("");
    lines.push(`每张卡：带着和不带的通过率（业余，同样的种子各 ${LIFT} 关；「局」是第 5 层那种，她 G5、你执黑 20 手内赢；「守」她 G4 执黑先摆两子、你守 12 手；题在第 2–3 档）`);
    lines.push("");
    lines.push("| 卡 | 类 | 局：不带 → 带 | 差 | 守：不带 → 带 | 差 | 题：不带 → 带 | 差 | 看 |");
    lines.push("|---|---|---|---|---|---|---|---|---|");
    // 只量五子棋的卡（象棋、围棋的卡在五子棋的关里是空转）；挪出卡池的小帮手不量
    for (const c of cardsOf("gomoku").filter((x) => x.kind !== "general" && !x.helper && (!ONLY || ONLY.includes(x.id)))) {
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
      console.error(`  卡 ${c.name} 完`);
    }
    lines.push("");
    lines.push("（「预判」「盲点」只改看得见的东西：模拟的你用了预判那一手不乱挑、带盲点乱挑的概率 +5%；「双子」第 6 手用、「悔一手」输在那一手时用。）");
  }
  lines.push("");
  lines.push(`跑了 ${Math.round((performance.now() - t0) / 1000)} 秒。`);
  console.log(lines.join("\n"));
}

export { BOSSES, TYPE_NAME };
