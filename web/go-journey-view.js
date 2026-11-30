// 围棋「游历」（docs/board-games/journey-design.md §4、plan-done.md §9 R4）：围棋玩法里的「游历」，照象棋那一页（web/xiangqi-journey-view.js）挂进 main.js。
// 地图、三选一、茶歇、棋摊、侧边栏共用的那一半在 web/journey/ui.js；这里是一关怎么下：死活题（杀、活）、守（救活一块）、
// 9 路的局（赢几目以上）、关主（较真、捉弄、急性子、记仇），和带着的卡（悔一手、透视、试错、连下、快手……）。
// 一趟的状态在插件那边（src/journey.ts 存、核），这里画、下棋、把每一手报过去；关了小窗再开照事件重放回到同一手（§4.7）。
// 键盘：地图、三选一左右挑、回车定、Esc 都不要；一关里方向键挪光标、回车落子，P 停一手、U 悔一手、V 透视、T 连下。不做闲置动画。

import { brushable } from "./side.js";
import { createJourneyUi, el, END_NAME, livesText, PLAY_TYPES, runLineText } from "./journey/ui.js";
import { goBossById, goTrap, herCell, makeGoSearch } from "./journey/go-her.js";
import { GO_NODES, GoLevelGame, GoPuzzleLevel, goPuzzleSolver, goRecheck, replayGo, replayGoPuzzle } from "./journey/go-level.js";
import { EDGE_MOVES, TWICE_FROM, edgeOf, zoneOf, ZONE_MOVES } from "./journey/go-rules.js";
import { TYPE_NAME, nodeById } from "./journey/map.js";
import { activeCards, levelRules, puzzleRules, runMs } from "./journey/run.js";
import { mainLine } from "./solvers/go.js";
import { createGoBoardView } from "./go-board-view.js";
import { Game, cellOf, coordName } from "./go-rules.js";
import { runSliced, sliceBudget } from "./think.js";
import { bossPinName } from "./pins.js";

const MIN_THINK_MS = 350;
const SLICE_MS = 10;
const HURRY_AT = 5_000;
const NARROW = 600;

/** 切片跑一个生成器（求解器）：done(值)；节点超了 done(undefined)。回停下的函数。 */
function runGen(gen, done) {
  let stopped = false;
  const tick = () => {
    if (stopped) return;
    const more = sliceBudget(SLICE_MS);
    try {
      while (more()) {
        const x = gen.next();
        if (x.done) {
          stopped = true;
          return done(x.value);
        }
      }
    } catch {
      stopped = true;
      return done(undefined);
    }
    setTimeout(tick, 0);
  };
  setTimeout(tick, 0);
  return () => (stopped = true);
}

/**
 * @param {{ canvas: HTMLCanvasElement, listBox: HTMLElement, send(d: unknown): void, render(): void, prefs(): any, reduced(): boolean, showPage?(): void }} ctx
 */
export function createGoJourney(ctx) {
  const view = createGoBoardView(ctx.canvas);
  let data = null;
  /** 正在下的一关：{ key, kind: "puzzle" | "game", node, spec, p?, pz?, g?, state: "check" | "ready" | "think" | "over" | "over-sent", ... }。 */
  let lv = null;
  /** 一关下完、插件已经回了下一步（拿卡、重来、这一趟完了）：先存着，盘上留着这一关的终局，点「接着走」（或回车）再换过去。 */
  let ahead = null;
  let say = null;
  let heard = null;
  let heardAt = 0;
  let paused = false;
  let cursor = null;
  let hover = null;
  let stopCheck = null;
  let stopThink = null;
  let resumed = false;
  let marks = [];
  let last = -1;
  let peeking = false;

  const run = () => data?.active ?? null;
  const sayIt = (text, tone = "plain") => (say = text ? { text, tone, at: Date.now() } : null);
  const narrow = () => document.getElementById("card")?.dataset.layout === "narrow" || window.innerWidth < NARROW;
  const levelName = (node) => `第 ${node.layer + 1} 层 · ${TYPE_NAME[node.type]}`;
  const ui = createJourneyUi({
    ctx,
    game: "go",
    title: "围棋",
    homeRules: "游历里照中国规则数子（贴 7.5 目）；平时不许悔棋。死活题要净杀、净活：打成劫不算。局是 9 路，要赢够目数。",
    bossNote: "关主是她：较真、捉弄、急性子；到了「老对手」还有记仇……地图一开就看得到她是哪一种、带哪条规则。",
    data: () => data,
    boss: (id) => goBossById(id),
    levelName,
    dropLevel: () => dropLevel(),
    narrow,
  });
  const send = ui.send;
  const n = () => (lv?.g ? lv.g.n : 9);
  const name = (c) => (c < 0 ? "停一手" : coordName(c, n()));

  // ── 插件来的 ─────────────────────────────

  function setData(v) {
    if (!v || typeof v !== "object") return;
    if (holds(v)) {
      ahead = v;
      ctx.render();
      return;
    }
    ahead = null;
    data = v;
    const r = run();
    ui.sync();
    if (!r) dropLevel();
    else if (r.phase === "level") {
      const key = `${r.seed}:${r.level.node}:${r.level.attempt}`;
      if (!lv || lv.key !== key) loadLevel(r, key);
    } else if (lv) dropLevel();
    ctx.render();
  }

  /** 这一关刚下完、盘上有终局可看，插件推来的已经不在这一关了：先不换。 */
  function holds(v) {
    if (!lv || lv.state !== "over-sent" || !(lv.g || lv.pz)) return false;
    const r = v.active;
    return !(r?.phase === "level" && `${r.seed}:${r.level.node}:${r.level.attempt}` === lv.key);
  }

  /** 看完这一关的终局：换到插件推来的下一步。 */
  function goOn() {
    if (!ahead) return false;
    const v = ahead;
    ahead = null;
    dropLevel();
    setData(v);
    return true;
  }

  function start() {
    send({ type: "journey-open" });
    ctx.showPage?.();
    ctx.render();
  }

  // ── 一关 ─────────────────────────────

  function dropLevel() {
    stopCheck?.();
    stopCheck = null;
    stopThink?.();
    stopThink = null;
    lv = null;
    marks = [];
    last = -1;
    peeking = false;
    hover = null;
  }

  /** 这一手的钟：快手 15 秒、急性子 20 秒（两个都有取短的）。 */
  const clockOf = (spec, rules) => [spec.clockMs || 0, rules.fastMs || 0].filter((x) => x > 0).reduce((a, b) => Math.min(a, b), Infinity);

  function loadLevel(r, key) {
    dropLevel();
    const spec = r.level.spec;
    const node = nodeById(r.map, r.level.node);
    lv = { key, node, spec, kind: spec.type, state: "check", base: r.level.ms ?? 0, t0: 0, trap: null, trapped: false, hurried: false, clockMs: 0, clockLeft: 0, turnAt: 0 };
    resumed = (r.level.log?.length ?? 0) > 0;
    sayIt(null);
    if (spec.type === "puzzle") return checkPuzzle(r);
    const rules = levelRules(r);
    lv.rules = rules;
    const back = replayGo(spec, rules, r.level.log ?? []);
    lv.g = back.ok ? back.game : new GoLevelGame(spec, rules);
    lv.clockMs = clockOf(spec, rules);
    lv.clockLeft = Number.isFinite(lv.clockMs) ? lv.clockMs : 0;
    if (!Number.isFinite(lv.clockMs)) lv.clockMs = 0;
    last = lastMove(lv.g);
    lv.state = lv.g.over ? "over" : "ready";
    begin();
    sayIt(resumed ? `接着来。${levelName(node)}。` : levelAsk(), "plain");
    if (!lv.g.over && lv.g.turn === lv.g.her) herTurn();
    ctx.render();
  }

  const lastMove = (g) => g.game.moves.at(-1)?.cell ?? -1;

  /** 题：候选按顺序再证（§4.3），用第一道证得过的；存过的那道直接用。 */
  function checkPuzzle(r) {
    const spec = r.level.spec;
    // 定过的那道先证；它带着现在的卡证不过了（规则、求解器变了）就接着证别的候选，换上的那道从头做（插件也证过才让换）
    const fixed = r.level.puzzle ? spec.candidates.filter((p) => p.id === r.level.puzzle) : [];
    const list = [...fixed, ...spec.candidates.filter((p) => p.id !== r.level.puzzle)];
    let k = 0;
    const next = () => {
      if (!lv) return;
      const p = list[k++];
      if (!p) {
        lv.state = "over-sent";
        sayIt("这一档的题都证不出来……这一关算你过。", "plain");
        send({ type: "journey-finish", result: "win", why: "没有证得过的题", log: [], ms: 0, board: null, moves: 0, trapped: false });
        ctx.render();
        return;
      }
      const rules = puzzleRules(r, p);
      const solver = goPuzzleSolver(p, GO_NODES);
      stopCheck = runGen(goRecheck(p, solver), (ok) => {
        stopCheck = null;
        if (!lv) return;
        if (!ok) {
          send({ type: "journey-bad", id: p.id, why: ok === undefined ? "节点超了" : "证不过" });
          return next();
        }
        solver.nodes = 0;
        lv.p = p;
        lv.rules = rules;
        lv.pz = replayGoPuzzle(p, rules, r.level.puzzle === p.id ? r.level.log : [], solver);
        lv.clockMs = rules.fastMs || 0;
        lv.clockLeft = lv.clockMs;
        last = lv.pz.run.played.at(-1) ?? -1;
        lv.state = lv.pz.over ? "over" : "ready";
        if (r.level.puzzle !== p.id) {
          resumed = false;
          send({ type: "journey-puzzle", id: p.id });
        }
        begin();
        sayIt(resumed ? `接着来。${levelName(lv.node)}。` : levelAsk(), "plain");
        ctx.render();
      });
    };
    next();
    ctx.showPage?.();
  }

  function begin() {
    lv.t0 = paused ? 0 : performance.now();
    lv.turnAt = performance.now();
  }

  const levelMs = () => (lv ? lv.base + (lv.t0 ? performance.now() - lv.t0 : 0) : 0);

  function report() {
    if (!lv || lv.state === "check" || (lv.kind === "puzzle" && !lv.pz) || (lv.kind === "game" && !lv.g)) return;
    const log = lv.kind === "puzzle" ? lv.pz.log : lv.g.log;
    send({ type: "journey-progress", log, ms: Math.round(levelMs()) });
  }

  function finish(result, why) {
    if (!lv || lv.state === "over-sent") return;
    lv.result = result;
    const board = Array.from(lv.kind === "puzzle" ? lv.pz.run.cells : lv.g.cells);
    const log = lv.kind === "puzzle" ? lv.pz.log : lv.g.log;
    const moves = lv.kind === "puzzle" ? lv.pz.run.yours.length : lv.g.yourMoves;
    send({ type: "journey-finish", result, why: why.slice(0, 40), log, ms: Math.round(levelMs()), board, moves, trapped: lv.trapped });
    lv.state = "over-sent";
    lv.t0 = 0;
    stopThink?.();
    stopThink = null;
  }

  /** 这一关要你做什么（一句）。 */
  /**
   * 这一关要你做什么。full 是整句（「本局」那张纸、快照）；不给是短的（她说的那一句，
   * 定的「1 步杀」这样：细则都在「本局」那张纸里）。
   */
  function levelAsk(full = false) {
    if (!lv) return "";
    const s = lv.spec;
    if (s.type === "puzzle") {
      if (!lv.p) return "她在摆题……";
      const what = lv.p.goal === "kill" ? `杀白：${lv.p.n} 手内杀净` : `${s.defend ? "救活这块黑棋" : "做活"}：${lv.p.n} 手内活净`;
      return full ? `你执黑先走，${what}（打成劫不算）。她每一步挑最难缠的应。` : `${what}。`;
    }
    const side = s.you === 1 ? "执黑" : "执白";
    const size = lv.g?.n ?? s.size ?? 9;
    if (!full) {
      const need0 = lv.g?.need ?? s.margin ?? 0.5;
      if (s.boss === "grudge") return "关主「记仇」：换你执她那一方，接着下赢。";
      if (s.boss) return `关主「${goBossById(s.boss)?.name}」：${size} 路，赢下来。`;
      return `${size} 路，${need0 > 0.5 ? `赢 ${need0} 目以上` : "赢下来"}。`;
    }
    if (s.boss === "grudge") return `关主「记仇」：那一盘，你换成她那一方（${side}），从转折点接着下，赢下来。`;
    if (s.boss) return `关主「${goBossById(s.boss)?.name}」：${size} 路，你${side}${s.you === 1 ? "先下" : "后下"}（${s.you === 1 ? "她" : "你"}贴 ${lv.g?.start.komi ?? s.komi} 目），赢下来。两边都停一手就数子。`;
    const need = lv.g?.need ?? s.margin ?? 0.5;
    return `${size} 路，你执黑先下（她贴 ${lv.g?.start.komi ?? 7.5} 目）：${need > 0.5 ? `赢 ${need} 目以上` : "赢下来"}。两边都停一手就数子。`;
  }

  // ── 一盘：她下 ─────────────────────────────

  function herTurn() {
    const g = lv?.g;
    if (!g || g.over || g.turn !== g.her || paused || stopThink) return;
    const key = lv.key;
    const t0 = performance.now();
    const engine = lv.spec.engine ?? { rung: "Go6" };
    const search = makeGoSearch(g, engine, lv.rules, {});
    lv.state = "think";
    stopThink = runSliced(search, (best) => {
      stopThink = null;
      if (!lv || lv.key !== key) return;
      let cell = herCell(g, best, lv.rules);
      let trap = null;
      if (engine.trap && cell >= 0) {
        const t = goTrap(g, best, lv.rules);
        if (t) {
          cell = t.cell;
          trap = t.trap;
        }
      }
      const wait = Math.max(0, MIN_THINK_MS - (performance.now() - t0));
      const id = setTimeout(() => {
        stopThink = null;
        if (!lv || lv.key !== key || g.over || g.turn !== g.her) return;
        g.herPlay(cell);
        last = cell;
        lv.trap = trap;
        lv.state = "ready";
        after(cell < 0 ? "她停一手。" : null);
      }, wait);
      stopThink = () => clearTimeout(id);
    });
    ctx.render();
  }

  function after(note = null) {
    const g = lv.g;
    marks = [];
    lv.turnAt = performance.now();
    lv.clockLeft = lv.clockMs;
    lv.hurried = false;
    report();
    if (g.over) {
      lv.state = "over";
      sayIt(`${g.why}。`, g.result === "win" ? "ok" : "no");
      finish(g.result, g.why);
    } else if (note) sayIt(note, "plain");
    ctx.render();
  }

  // ── 你下 ─────────────────────────────

  function tap(cell) {
    if (cell === null || cell === undefined || !lv || lv.state !== "ready") return false;
    if (lv.kind === "puzzle") {
      if (peeking) return peekAt(cell);
      return puzzleMove(cell);
    }
    return gameMove(cell);
  }

  function gameMove(cell) {
    const g = lv.g;
    if (!g.yourTurn || stopThink) return false;
    const why = g.whyNot(cell);
    if (why) {
      sayIt(`${why}。`, "plain");
      if (cell >= 0) view.flashAt(cell);
      ctx.render();
      return true;
    }
    const r = g.play(cell);
    if (!r.ok) return true;
    if (lv.trap !== null && cell === lv.trap) {
      lv.trapped = true;
      send({ type: "journey-moment", key: "trap" });
    }
    lv.trap = null;
    last = cell;
    if (r.again) {
      lv.turnAt = performance.now();
      lv.clockLeft = lv.clockMs;
      report();
      sayIt("连下：再下一手。", "hint");
      ctx.render();
      return true;
    }
    after(cell < 0 ? "你停一手。" : null);
    if (!g.over) herTurn();
    return true;
  }

  /**
   * 做错的那一下以前错了盘面马上回到题面，只在旁边写一句。
   * 现在先在盘上摆出过程——你那一手落下，再落她的应手（各播落子、提子照规则），然后停着，点一下、回车、Esc 才回题面（同五子棋的 showOops）。
   * lv.oops：{ frames：两帧的格子（你下完、她应完），lasts：两帧各自刚落的那一点，step，base：落之前盘上几手 }。换关时跟 lv 一起没了。
   */
  const OOPS_LAND = 420;
  function showOops(before, cell, refute, base) {
    const N = Math.round(Math.sqrt(before.length));
    const black = [];
    const white = [];
    before.forEach((c, i) => (c === 1 ? black.push(i) : c === 2 ? white.push(i) : 0));
    const frames = [];
    const lasts = [];
    try {
      const g = new Game({ size: N, setup: { black, white, turn: lv.pz.run.you ?? 1 } });
      if (!g.play(cell)) return;
      frames.push(Int8Array.from(g.cells));
      lasts.push(cell);
      if (refute !== undefined && refute !== null && refute >= 0 && g.play(refute)) {
        frames.push(Int8Array.from(g.cells));
        lasts.push(refute);
      }
    } catch {
      return;
    }
    const o = { frames, lasts, step: ctx.reduced() ? frames.length - 1 : 0, base };
    lv.oops = o;
    if (o.step < frames.length - 1)
      setTimeout(() => {
        if (lv?.oops !== o) return;
        o.step++;
        ctx.render();
      }, OOPS_LAND);
  }
  /** 回到题面（点一下、回车、Esc）；在看的那一下才收，回 true */
  function dropOops() {
    if (!lv?.oops) return false;
    lv.oops = null;
    ctx.render();
    return true;
  }

  function puzzleMove(cell) {
    const pz = lv.pz;
    lv.before = { cells: Int8Array.from(pz.run.cells), base: pz.run.played.length };
    lv.state = "think";
    const key = lv.key;
    stopThink = runGen(pz.move(cell), (r) => {
      stopThink = null;
      if (!lv || lv.key !== key) return;
      lv.state = "ready";
      if (!r) r = { ok: false, why: "这一路太绕，我一下子算不清。换一手试试。", key: "unknown" };
      if (!r.ok && (r.illegal || r.key === "unknown")) {
        sayIt(r.why, "plain");
        if (r.illegal) view.flashAt(cell);
        ctx.render();
        return;
      }
      afterPuzzle(cell, r);
    });
    ctx.render();
    return true;
  }

  function afterPuzzle(cell, r) {
    const pz = lv.pz;
    marks = [];
    lv.turnAt = performance.now();
    lv.clockLeft = lv.clockMs;
    lv.hurried = false;
    if (r.ok) {
      last = r.reply ?? cell;
      report();
      if (r.done) {
        lv.state = "over";
        sayIt(pz.p.goal === "kill" ? "杀净了。" : "活净了。", "ok");
        finish("win", pz.p.goal === "kill" ? "杀净了" : "活净了");
      } else sayIt(`她应 ${name(r.reply)}。还有 ${pz.run.left} 手。`, "plain");
      ctx.render();
      return;
    }
    last = -1;
    if (r.refute !== undefined && r.refute !== null && r.refute >= 0) marks = [r.refute];
    report();
    const ko = cell >= 0 && pz.p.ko?.includes(cell) && pz.run.played.length === 0 ? "（这样是劫，劫不算）" : "";
    const why = `${r.key === "timeout" ? "超时了。" : `${r.why}${ko}${r.refute !== null && r.refute !== undefined && r.refute >= 0 ? `她下 ${name(r.refute)}。` : ""}`}`;
    if (r.failed) {
      lv.state = "over";
      sayIt(`${why}这一关没过。`, "no");
      finish("lose", r.key === "timeout" ? "超时" : `错了 ${pz.tries} 次`);
    } else {
      const b = lv.before;
      if (b && cell >= 0) showOops(b.cells, cell, r.refute, b.base);
      const back = lv.oops ? "点一下回到题面。" : "";
      if (r.forgiven) sayIt(`${why}悔一手：这一次不算。${back}`, "hint");
      else sayIt(`${why}还能错 ${r.left ?? 1} 次。${back}`, "hint");
    }
    lv.before = null;
    ctx.render();
  }

  /** 透视（卡）：这一手她怎么应。 */
  function peekAt(cell) {
    const pz = lv.pz;
    peeking = false;
    lv.state = "think";
    const key = lv.key;
    stopThink = runGen(pz.peek(cell), (r) => {
      stopThink = null;
      if (!lv || lv.key !== key) return;
      lv.state = "ready";
      if (!r) {
        sayIt("那里下不了。透视还在。", "plain");
        ctx.render();
        return;
      }
      marks = r.reply !== null && r.reply >= 0 ? [cell, r.reply] : [cell];
      report();
      sayIt(r.done ? `透视：下 ${name(cell)} 就定了。` : r.ok ? `透视：你下 ${name(cell)}，她应 ${name(r.reply)}（这手方向对）。` : `透视：你下 ${name(cell)}，她 ${r.reply === null || r.reply < 0 ? "脱先也" : `下 ${name(r.reply)} 就`}破了。`, "hint");
      ctx.render();
    });
    ctx.render();
    return true;
  }

  function usePeek() {
    if (!lv || lv.state !== "ready" || lv.kind !== "puzzle" || lv.pz.peekLeft <= 0) return;
    peeking = !peeking;
    sayIt(peeking ? "透视：点一手，看她怎么应（不算下了）。" : "不透视了。", "hint");
    ctx.render();
  }

  function useUndo() {
    if (!lv || lv.state !== "ready" || lv.kind !== "game" || stopThink) return;
    if (lv.g.undo()) {
      sayIt("悔一手：退回去了。这一关不能再悔。", "plain");
      lv.trap = null;
      last = lastMove(lv.g);
      report();
    }
    ctx.render();
  }

  function useTwice() {
    if (!lv || lv.state !== "ready" || lv.kind !== "game") return;
    if (lv.g.useTwice()) {
      sayIt("连下：这一手下完接着再下一手。", "hint");
      report();
    }
    ctx.render();
  }

  function pass() {
    if (!lv || lv.state !== "ready" || lv.kind !== "game" || !lv.g.yourTurn) return;
    gameMove(-1);
  }

  // ── 钟（快手、急性子：暂停停表） ─────────────────────────────

  function syncClock() {
    if (!lv || !lv.clockMs || lv.state !== "ready" || paused) return;
    if (lv.kind === "game" && !lv.g.yourTurn) return;
    const now = performance.now();
    lv.clockLeft = Math.max(0, lv.clockLeft - (now - lv.turnAt));
    lv.turnAt = now;
    if (lv.clockLeft <= HURRY_AT && !lv.hurried) {
      lv.hurried = true;
      send({ type: "journey-moment", key: "hurry" });
    }
    if (lv.clockLeft <= 0) {
      send({ type: "journey-moment", key: "timeout" });
      if (lv.kind === "game") {
        sayIt("超时了：算你停一手。", "no");
        gameMove(-1);
      } else {
        const r = lv.pz.timeout();
        if (r) afterPuzzle(-1, r);
      }
    }
  }
  let tickTimer = 0;
  function ensureTick() {
    const need = lv && lv.clockMs && lv.state === "ready" && !paused;
    if (need && !tickTimer) {
      tickTimer = setInterval(() => {
        syncClock();
        ctx.render();
      }, 500);
    } else if (!need && tickTimer) {
      clearInterval(tickTimer);
      tickTimer = 0;
    }
  }

  // ── 输入 ─────────────────────────────

  const cellAtXY = (x, y) => {
    const c = view.cellAt(x, y);
    return c ? c[1] * n() + c[0] : null;
  };

  function click(x, y) {
    cursor = null;
    if (goOn()) return;
    if (dropOops()) return;
    if (ui.showLast && run()?.phase === "tea") {
      ui.showLast = false;
      ctx.render();
      return;
    }
    if (lv && lv.state === "ready") tap(cellAtXY(x, y));
    ctx.render();
  }

  function move(x, y) {
    if (!lv || lv.state !== "ready") return false;
    const c = view.cellAt(x, y);
    const same = (c && hover && c[0] === hover[0] && c[1] === hover[1]) || (!c && !hover);
    hover = c;
    return !same;
  }

  function key(e) {
    const k = e.key;
    const r = run();
    const onBoard = r?.phase === "level" && lv;
    // 这一关的终局留着：回车、空格接着走
    if (ahead) {
      if (k !== "Enter" && k !== " ") return false;
      e.preventDefault();
      return goOn();
    }
    if (ui.showLast && (k === "Escape" || k === "Enter" || k === " ")) {
      e.preventDefault();
      ui.showLast = false;
      ctx.render();
      return true;
    }
    if (!onBoard && !ui.showLast) return ui.listKey(e);
    if (lv?.oops && (k === "Escape" || k === "Enter" || k === " ")) {
      e.preventDefault();
      return dropOops();
    }
    if (!lv || lv.state !== "ready") return false;
    const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (ARROWS[k]) {
      e.preventDefault();
      const N = n();
      const from = cursor ?? [Math.floor(N / 2), Math.floor(N / 2)];
      const [dx, dy] = ARROWS[k];
      cursor = [Math.max(0, Math.min(N - 1, from[0] + dx)), Math.max(0, Math.min(N - 1, from[1] + dy))];
      return true;
    }
    if ((k === "Enter" || k === " ") && cursor) {
      e.preventDefault();
      tap(cursor[1] * n() + cursor[0]);
      return true;
    }
    if (k === "Escape" && peeking) {
      e.preventDefault();
      peeking = false;
      return true;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    if (k === "u" || k === "U") return useUndo(), true;
    if (k === "v" || k === "V") return usePeek(), true;
    if (k === "t" || k === "T") return useTwice(), true;
    if (k === "p" || k === "P") return pass(), true;
    return false;
  }

  // ── 上沿、按钮 ─────────────────────────────

  function statusText() {
    const r = run();
    if (paused) return { text: "暂停了", win: false };
    if (!r) return { text: "游历 · 围棋", win: false };
    if (r.phase === "end") return { text: `游历 · ${END_NAME[r.end?.why] ?? "完了"}`, win: r.end?.why === "clear" };
    if (ahead && lv) return { text: `游历 · ${levelName(lv.node)} · ${lv.result === "win" ? "过了" : "没过"}`, win: lv.result === "win" };
    if (r.phase === "level" && lv) {
      // 关主那一关：main.js 上沿写朱色书法「关主「捉弄」」，摆好时盘中竖着起大字「关主」、按一枚名字的朱印
      // （fresh：这一关刚开，不是关了再开接着下的）
      const boss = lv.spec.boss ? { name: goBossById(r.boss.id)?.name ?? "", pin: bossPinName("go9", lv.spec.engine?.rung ?? ""), key: lv.key, fresh: !resumed, ready: lv.state === "ready" } : null;
      if (lv.state === "check") return { text: `游历 · ${levelName(lv.node)} · 摆题`, win: false, boss };
      return { boss, text: `游历 · ${levelName(lv.node)}`, win: lv.state.startsWith("over") && (lv.g?.result === "win" || lv.pz?.result === "win") };
    }
    if (r.phase === "failed") return { text: "游历 · 这一关没过", win: false };
    if (r.phase === "pick") return { text: "游历 · 拿一张卡", win: false };
    if (r.phase === "tea") return { text: "游历 · 茶歇", win: false };
    if (r.phase === "stall") return { text: "游历 · 棋摊", win: false };
    return { text: `游历 · ${r.at ? levelName(nodeById(r.map, r.at)) : "开局"}`, win: false };
  }

  function runLine(r) {
    const ms = runMs(r) - (lv && r.phase === "level" ? (r.level?.ms ?? 0) : 0) + (r.phase === "level" ? levelMs() : 0);
    return runLineText(r, ms);
  }

  function modeLine() {
    const r = run();
    if (!r) return "";
    // 终局留着：这一关的「还有几手」已经没用了，干粮照插件推来的那一份写
    if (ahead) return ahead.active ? livesText(ahead.active) : "";
    //不在关里时上沿只写干粮（过了几关、走了几分钟留在「本局」那张纸里）
    if (r.phase !== "level" || !lv || lv.state === "check") return livesText(r);
    const bits = [];
    if (lv.kind === "puzzle" && lv.pz) {
      bits.push(`还有 ${lv.pz.run.left} 手`, `还能错 ${lv.pz.tries - lv.pz.errors} 次`);
      if (lv.clockMs && lv.state === "ready") bits.push(`这手还剩 ${Math.ceil(lv.clockLeft / 1000)} 秒`);
    }
    if (lv.kind === "game" && lv.g) {
      bits.push(`第 ${lv.g.game.moves.length + 1} 手`);
      if (lv.clockMs && lv.g.yourTurn && lv.state === "ready") bits.push(`这手还剩 ${Math.ceil(lv.clockLeft / 1000)} 秒`);
      if (lv.g.need > 0.5) bits.push(`要赢 ${lv.g.need} 目以上`);
      if (lv.g.twiceArmed) bits.push("连下");
    }
    return bits.join(" · ");
  }

  function renderActs(a1, a2, a3, setBtn) {
    const r = run();
    const off = (b) => setBtn(b, "", { on: false });
    if (ahead) {
      off(a1);
      off(a2);
      setBtn(a3, "接着走", { primary: true });
      return;
    }
    if (r?.phase === "level" && lv && (lv.state === "ready" || lv.state === "think")) {
      const has = (id) => activeCards(r).includes(id);
      if (lv.kind === "game") {
        const g = lv.g;
        setBtn(a1, "停一手", { disabled: !g.yourTurn || lv.state !== "ready" });
        if (has("undo")) setBtn(a2, `悔棋（${g.undoLeft}）`, { disabled: g.undoLeft <= 0 || !!stopThink || !g.log.some((e) => e[0] === "y") });
        else off(a2);
        if (has("gTwice")) setBtn(a3, g.twiceArmed ? "连下（开着）" : "连下", { disabled: g.twiceLeft <= 0 || !g.yourTurn || g.yourMoves < TWICE_FROM });
        else off(a3);
        return;
      }
      if (has("gPeek")) setBtn(a1, peeking ? "不透视" : "透视", { disabled: lv.pz.peekLeft <= 0 || lv.state !== "ready" });
      else off(a1);
      off(a2);
      off(a3);
      return;
    }
    off(a1);
    off(a2);
    off(a3);
  }

  function act(k) {
    if (ahead) return (k === 3 && goOn(), null);
    if (lv?.kind === "game") {
      if (k === 1) pass();
      if (k === 2) useUndo();
      if (k === 3) useTwice();
    } else if (k === 1) usePeek();
    ctx.render();
    return null;
  }

  // ── 画 ─────────────────────────────

  function drawBoard() {
    const r = run();
    // 题没摆上（还在证，或者候选都证不过、这一关直接算过）就没有盘可画，照「她在摆题」那样摆着舆图
    const boardOn = r?.phase === "level" && lv && lv.state !== "check" && (lv.kind === "puzzle" ? !!lv.pz : !!lv.g) ? true : r?.phase === "tea" && ui.showLast && !!r.lastBoard;
    ensureTick();
    if (boardOn) {
      ctx.listBox.hidden = true;
      ctx.canvas.hidden = false;
      if (r.phase === "tea") {
        const cells = Int8Array.from(r.lastBoard.cells);
        return view.draw({ size: Math.round(Math.sqrt(cells.length)), cells, moves: -1, last: -1 });
      }
      if (lv.kind === "puzzle") {
        const pz = lv.pz;
        // 做错的那一下：摆着你那一手、她的应手（showOops）
        const oo = lv.oops;
        const cells = oo ? oo.frames[oo.step] : pz.run.cells;
        const focus = [];
        for (let i = 0; i < cells.length; i++) if (cells[i] || lv.p.region.includes(i)) focus.push(i);
        const live = lv.state === "ready" && !pz.over && !oo;
        const ghostOk = live && hover && pz.run.legal().includes(hover[1] * 9 + hover[0]);
        return view.draw({
          size: 9,
          cells,
          moves: oo ? oo.base + 1 + oo.step : pz.run.played.length,
          last: oo ? oo.lasts[oo.step] : last,
          hover: ghostOk ? hover : null,
          ghost: 1,
          cursor: live ? cursor : null,
          ko: live ? pz.run.koCell : null,
          focus,
          marks,
        });
      }
      const g = lv.g;
      const N = g.n;
      const live = lv.state === "ready" && g.yourTurn;
      const ghostOk = live && hover && g.whyNot(hover[1] * N + hover[0]) === null;
      const area = [];
      if (lv.rules.zone && g.game.moves.length < (lv.rules.zoneMoves ?? ZONE_MOVES)) area.push(...zoneOf(N, lv.rules.seed));
      return view.draw({
        size: N,
        cells: g.cells,
        moves: g.game.moves.length,
        last,
        captured: g.game.moves.at(-1)?.captured ?? [],
        hover: ghostOk ? hover : null,
        ghost: g.you,
        cursor: live ? cursor : null,
        ko: live ? g.game.koCell : null,
        marks,
        area,
        ...(g.over && g.final ? { owner: g.final.owner, dead: g.final.dead } : {}),
      });
    }
    ctx.canvas.hidden = true;
    ctx.listBox.hidden = false;
    ctx.listBox.setAttribute("aria-label", "游历：方向键挑、回车定");
    ui.renderList(ctx.listBox);
  }

  // ── 侧边栏「游历」页 ─────────────────────────────

  function renderPage(box) {
    box.textContent = "";
    const r = run();
    if (ui.renderIdle(box, sayBox)) return;
    const boss = goBossById(r.boss.id);
    box.append(el("div", "e jr-bossname", `这一趟 · 关主「${boss?.name ?? ""}」`));
    // 过了几关、走了几分钟、干粮：以前不在关里时上沿写着这一行、这里不写；起上沿只写干粮，这里总是写
    box.append(el("p", "note", runLine(r)));
    if (r.boss.id === "grudge" && r.grudge && r.phase !== "level") box.append(el("p", "pr-rule", `记仇：${r.grudge.text}`));
    if (r.phase === "level" && lv) {
      box.append(el("div", lv.spec.boss ? "lbl jr-bossname" : "lbl", levelName(lv.node)));
      box.append(el("p", "pr-ask", levelAsk(true)));
      if (lv.kind === "puzzle" && lv.p) {
        box.append(el("p", "pr-rule", `只在亮着的那一块里下。下到「定了」就过：${lv.p.goal === "kill" ? "她再怎么下也活不了" : "她再怎么下也杀不了"}。错 ${lv.pz?.tries ?? 2} 次这一关就输了。`));
        box.append(el("p", "note", `题由求解器证过（净${lv.p.goal === "kill" ? "杀" : "活"}、第一手唯一、${lv.p.n} 手定）；形：${lv.p.shape}。`));
      }
      if (lv.spec.boss) box.append(el("p", "pr-rule", boss?.plain ?? ""));
      if (lv.spec.boss === "grudge" && r.grudge) box.append(el("p", "note", `那一盘：${r.grudge.text}`));
      // 磨过（精）：禁区管前 10 手、封边这一盘一直封（rules 里的 zoneMoves、edgeMoves）
      const zoneN = lv.rules?.zoneMoves ?? ZONE_MOVES;
      const edgeN = lv.rules?.edgeMoves ?? EDGE_MOVES;
      if (lv.rules?.zone && lv.g && lv.g.game.moves.length < zoneN) box.append(el("p", "pr-rule", `禁区：前 ${zoneN} 手她不能下在盘上框着的那块（还有 ${zoneN - lv.g.game.moves.length} 手）。`));
      if (lv.rules?.edge && lv.g && edgeN > 400) box.append(el("p", "pr-rule", "封边：这一盘她一直不能下一线。"));
      else if (lv.rules?.edge && lv.g && lv.g.game.moves.length < edgeN) box.append(el("p", "pr-rule", `封边：前 ${edgeN} 手她不能下一线（还有 ${edgeN - lv.g.game.moves.length} 手）。`));
      if (lv.g?.over && lv.g.final) box.append(el("p", "pr-rule", `数子：黑 ${lv.g.final.black}，白 ${lv.g.final.white}（含贴目${lv.g.final.caps ? `、提子翻倍 ${lv.g.final.caps > 0 ? "黑" : "白"}多 ${Math.abs(lv.g.final.caps)}` : ""}）。`));
    }
    ui.renderHand(box, r);
    sayBox(box);
    // 终局留着的时候插件那边已经不在这一关了：不摆「放弃这一关」
    if (!ahead) ui.renderFoot(box, r);
    if (!(lv && r.phase === "level") && r.serious >= 1) box.append(el("p", "note", `险途 ${r.serious} 档`));
  }

  /** 键盘提示（main.js 画在棋盘下沿那一条）：只写现在真能用的；没有就回 null。 */
  function keys() {
    const r = run();
    if (!r || !lv || r.phase !== "level") return null;
    if (ahead) return ["回车 接着走"];
    const has = (id) => activeCards(r).includes(id);
    return lv.kind === "puzzle" ? ["方向键 + 回车 下子", has("gPeek") && "V 透视"] : ["方向键 + 回车 下子", "P 停一手", has("undo") && "U 悔棋", has("gTwice") && "T 连下"];
  }

  function sayBox(box) {
    const her = sayText();
    if (!her) return;
    const p = el("p", `pr-say jr-say ${her.tone ?? ""}${lv?.spec.boss && run()?.phase === "level" && her.tone !== "plain" && brushable(her.text) ? " jr-boss-say" : ""}`, her.text);
    p.setAttribute("aria-live", "polite");
    box.append(p);
  }

  function sayText() {
    if (heard && heardAt > (say?.at ?? 0)) return { text: heard, tone: "her" };
    return say;
  }

  function hear(text) {
    if (!text) return;
    heard = text;
    heardAt = Date.now();
  }

  const parseCell = (t) => (typeof t === "number" ? t : t === "pass" ? -1 : cellOf(t, n()));

  return {
    start,
    setData,
    fail: (why) => ui.fail(why),
    /** 这一关你执哪一色（main.js 摆棋罐）；题（ghost 1）执黑，局问 g.you */
    youColor: () => (lv?.kind === "puzzle" ? 1 : lv?.g?.you),
    hear,
    sayText,
    renderPage,
    keys,
    syncClock,
    get started() {
      return true;
    },
    get over() {
      return false;
    },
    get thinking() {
      return !!stopThink || lv?.state === "check";
    },
    get moves() {
      return lv?.g ? lv.g.game.moves.length : 0;
    },
    get listMode() {
      return !(run()?.phase === "level" && lv);
    },
    get data() {
      return data;
    },
    statusText,
    modeLine,
    renderActs,
    act,
    seal: () => "",
    drawBoard,
    renderPanel(box) {
      box.textContent = "";
      box.hidden = true;
    },
    click,
    down: () => false,
    move,
    up: () => false,
    leave() {
      hover = null;
    },
    key,
    takeBack() {
      useUndo();
    },
    pause() {
      if (paused) return;
      paused = true;
      if (lv?.t0) {
        lv.base += performance.now() - lv.t0;
        lv.t0 = 0;
      }
      syncClock();
      stopThink?.();
      stopThink = null;
      if (lv?.state === "think") lv.state = "ready";
      if (lv) report();
    },
    resume() {
      if (!paused) return;
      paused = false;
      if (lv && (lv.state === "ready" || lv.state === "check")) {
        lv.t0 = performance.now();
        lv.turnAt = performance.now();
      }
      if (lv?.g && !lv.g.over && lv.g.turn === lv.g.her) herTurn();
    },
    stop() {
      if (lv) report();
      dropLevel();
      if (ahead) {
        data = ahead;
        ahead = null;
      }
      view.stop();
      if (tickTimer) clearInterval(tickTimer);
      tickTimer = 0;
    },
    inProgress: () => false,
    backToList() {},
    resize: (px) => view.resize(px),
    refreshColors: () => view.refreshColors?.(),
    pointOf: (s) => view.pointOf(s),
    test: {
      /** 下一手（「C3」、格子号或 "pass"）。 */
      tap: (t) => {
        if (!lv || lv.state !== "ready") return;
        tap(parseCell(t));
        ctx.render();
      },
      choose: (id) => ui.chooseNode(id),
      pick: (id) => ui.pickCard(id),
      serious: (k) => {
        ui.serious = k;
        ctx.render();
      },
      hover: (t) => {
        const c = parseCell(t);
        hover = [c % n(), Math.floor(c / n())];
        ctx.render();
      },
      peek: () => usePeek(),
      showLast: () => {
        ui.showLast = true;
        ctx.render();
      },
      armQuit: () => {
        ui.armQuit();
        ctx.render();
      },
      /** 题照主线做对（截图用；同步算）。 */
      solve(steps = 99) {
        if (!lv?.pz || lv.state !== "ready") return;
        const line = mainLine(lv.p) ?? [];
        for (let k = 0; k < line.length && k / 2 < steps && lv.state === "ready"; k += 2) {
          const r = lv.pz.play(line[k]);
          if (!r.ok) break;
          last = r.reply ?? line[k];
          if (r.done) {
            lv.state = "over";
            sayIt(lv.p.goal === "kill" ? "杀净了。" : "活净了。", "ok");
            finish("win", lv.p.goal === "kill" ? "杀净了" : "活净了");
          } else sayIt(`她应 ${name(r.reply)}。还有 ${lv.pz.run.left} 手。`, "plain");
        }
        report();
        ctx.render();
      },
      /** 一盘里摆几手（你和她轮着；截图用，她不自己下）。 */
      setup(list) {
        if (!lv?.g) return;
        stopThink?.();
        stopThink = null;
        lv.state = "ready";
        for (const t of list) {
          const c = parseCell(t);
          if (lv.g.turn === lv.g.you) lv.g.play(c);
          else lv.g.herPlay(c);
          last = c;
        }
        report();
        ctx.render();
      },
      bossStyle: (id) => goBossById(id)?.style ?? "",
      edge: (k) => edgeOf(k),
    },
    snapshot: () => {
      const r = run();
      return {
        mode: "journey",
        game: "go",
        phase: r?.phase ?? "home",
        // 这一关的终局留着、插件推来的下一步还没换过去（点「接着走」才换）
        held: ahead ? (ahead.active?.phase ?? "home") : null,
        ask: lv && r?.phase === "level" && lv.state === "ready" ? levelAsk(true) : null,
        level: lv
          ? {
              node: lv.node.id,
              type: lv.node.type,
              kind: lv.kind,
              state: lv.state,
              puzzle: lv.p?.id ?? null,
              size: lv.g ? lv.g.n : 9,
              moves: lv.g ? lv.g.game.moves.map((m) => name(m.cell)) : (lv.pz?.run.played.map(name) ?? []),
              // 做错的那一下摆着（showOops）：播到第几帧、一共几帧
              oops: lv.oops ? { step: lv.oops.step, frames: lv.oops.frames.length } : null,
              turn: lv.g?.turn ?? null,
              result: lv.g?.result ?? lv.pz?.result ?? null,
              final: lv.g?.final ? { mine: lv.g.final.mine } : null,
            }
          : null,
        say: sayText()?.text ?? null,
        marks,
        cards: r?.cards ?? [],
        map: r ? r.map.layers.map((l) => l.map((x) => `${x.id}:${x.type}`)) : null,
        at: r?.at ?? null,
        offer: r?.offer ?? null,
        boss: r?.boss ?? null,
        resumed,
      };
    },
  };
}
