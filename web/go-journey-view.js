// @ts-check
// 围棋「游历」（docs/board-games/journey-design.md §4、plan-done.md §9 R4）：围棋玩法里的「游历」，照象棋那一页（web/xiangqi-journey-view.js）挂进 main.js。
// 地图、三选一、茶歇、棋摊、侧边栏共用的那一半在 web/journey/ui.js；这里是一关怎么下：死活题（杀、活）、守（救活一块）、
// 9 路的局（赢几目以上）、关主（较真、捉弄、急性子、记仇），和带着的卡（悔一手、透视、试错、连下、快手……）。
// 一趟的状态在插件那边（src/journey.ts 存、核），这里画、下棋、把每一手报过去；关了小窗再开照事件重放回到同一手（§4.7）。
// 键盘：地图、三选一左右挑、回车定、Esc 都不要；一关里方向键挪光标、回车落子，P 停一手、U 悔一手、V 透视、T 连下。不做闲置动画。
// 换页、终局留着、计时上报、上沿、纸签和键盘的公共分发、暂停停下在共用壳 web/journey/view-shell.js。

import { el } from "./journey/ui.js";
import { createJourneyShell, runGen } from "./journey/view-shell.js";
import { herLands } from "./her-lands.js";
import { goBossById, goTrap, herCell, makeGoSearch } from "./journey/go-her.js";
import { GO_NODES, GoLevelGame, goPuzzleSolver, goRecheck, replayGo, replayGoPuzzle } from "./journey/go-level.js";
import { EDGE_MOVES, TWICE_FROM, edgeOf, zoneOf, ZONE_MOVES } from "./journey/go-rules.js";
import { activeCards, levelRules } from "./journey/run.js";
import { mainLine } from "./solvers/go.js";
import { createGoBoardView } from "./go-board-view.js";
import { Game, cellOf, coordName } from "./go-rules.js";
import { runSliced } from "./think.js";

const MIN_THINK_MS = 350;
/** 死活题里你落下以后她至少隔这么久再落（等你那颗落定，web/her-lands.js）。 */
const PUZZLE_REPLY_MS = 250;
const HURRY_AT = 5_000;

/**
 * @param {{ canvas: HTMLCanvasElement, listBox: HTMLElement, send(d: unknown): void, render(): void, prefs(): any, reduced(): boolean, showPage?(): void }} ctx
 */
export function createGoJourney(ctx) {
  const view = createGoBoardView(ctx.canvas);
  /** 正在下的一关：{ key, kind: "puzzle" | "game", node, spec, p?, pz?, g?, state: "check" | "ready" | "think" | "over" | "over-sent", ... }。 */
  let lv = null;
  let cursor = null;
  let hover = null;
  let stopThink = null;
  let marks = [];
  let last = -1;
  let peeking = false;

  const sh = createJourneyShell(ctx, {
    game: "go",
    title: "围棋",
    homeRules: "游历里照中国规则数子（贴 7.5 目）；平时不许悔棋。死活题要净杀、净活：打成劫不算。局是 9 路，要赢够目数。",
    bossNote: "关主是她：较真、捉弄、急性子；到了「老对手」还有记仇……地图一开就看得到她是哪一种、带哪条规则。",
    boss: (id) => goBossById(id),
    pin: "go9",
    view,
    lv: () => lv,
    clear: () => dropLevel(),
    loadLevel,
    levelAsk,
    busy: () => !!stopThink,
    halt,
    herTurn: () => herTurn(),
    whyMax: 40,
    hurryAt: HURRY_AT,
    clockOn: (l) => l.clockMs && !(l.kind === "game" && !l.g.yourTurn),
    ticks: (l) => l.clockMs,
    timeout,
    levelBits,
    acts: renderActs,
    act,
    oopsClick: () => dropOops(),
    oopsOpen: () => !!lv?.oops,
    dropOops: () => dropOops(),
    tap: (x, y) => {
      if (lv && lv.state === "ready") tap(cellAtXY(x, y));
    },
    boardKey,
    letters: { u: () => useUndo(), v: () => usePeek(), t: () => useTwice(), p: () => pass() },
    draw,
    pageNote: (box, r) => {
      if (r.boss.id === "grudge" && r.grudge && r.phase !== "level") box.append(el("p", "pr-rule", `记仇：${r.grudge.text}`));
    },
    pageLevel,
    snap,
    onStop: () => view.stop(),
  });
  const { sayIt, sayOops, send, run, report, finish } = sh;
  const n = () => (lv?.g ? lv.g.n : 9);
  const name = (c) => (c < 0 ? "停一手" : coordName(c, n()));

  function halt() {
    stopThink?.();
    stopThink = null;
    // 死活题里先摆着的你那一手：她算到一半停下就收回；她算完了在等你那颗落定，就直接摆上她那一手
    const q = lv?.pend;
    if (q) q.land ? q.land() : (lv.pend = null);
  }

  // ── 一关 ─────────────────────────────

  function dropLevel() {
    halt();
    lv = null;
    marks = [];
    last = -1;
    peeking = false;
    hover = null;
  }

  /** 这一手的钟：快手 15 秒、急性子 20 秒（两个都有取短的）。 */
  const clockOf = (spec, rules) => [spec.clockMs || 0, rules.fastMs || 0].filter((x) => x > 0).reduce((a, b) => Math.min(a, b), Infinity);

  function loadLevel(r, key) {
    sh.dropLevel();
    const spec = r.level.spec;
    lv = sh.newLevel(r, key, { clockMs: 0, clockLeft: 0 });
    if (spec.type === "puzzle") return checkPuzzle(r);
    const rules = levelRules(r);
    lv.rules = rules;
    const back = replayGo(spec, rules, r.level.log ?? []);
    lv.g = back.ok ? back.game : new GoLevelGame(spec, rules);
    lv.clockMs = clockOf(spec, rules);
    lv.clockLeft = Number.isFinite(lv.clockMs) ? lv.clockMs : 0;
    if (!Number.isFinite(lv.clockMs)) lv.clockMs = 0;
    last = lastMove(lv.g);
    sh.settle();
    if (!lv.g.over && lv.g.turn === lv.g.her) herTurn();
    ctx.render();
  }

  const lastMove = (g) => g.game.moves.at(-1)?.cell ?? -1;

  /** 题：候选按顺序再证（§4.3），用第一道证得过的；存过的那道直接用。 */
  function checkPuzzle(r) {
    sh.checkPuzzle(r, {
      none: "这一档的题都证不出来……这一关算你过。",
      bad: "证不过",
      prove: (p) => {
        const solver = goPuzzleSolver(p, GO_NODES);
        return { gen: goRecheck(p, solver), solver };
      },
      ready: (p, rules, solver, log) => {
        solver.nodes = 0;
        lv.p = p;
        lv.rules = rules;
        lv.pz = replayGoPuzzle(p, rules, log, solver);
        lv.clockMs = rules.fastMs || 0;
        lv.clockLeft = lv.clockMs;
        last = lv.pz.run.played.at(-1) ?? -1;
      },
    });
  }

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
    if (!g || g.over || g.turn !== g.her || sh.paused || stopThink) return;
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
      stopThink = herLands(t0, () => {
        stopThink = null;
        if (!lv || lv.key !== key || g.over || g.turn !== g.her) return;
        g.herPlay(cell);
        last = cell;
        lv.trap = trap;
        lv.state = "ready";
        after(cell < 0 ? "她停一手。" : null);
      }, MIN_THINK_MS);
    });
    ctx.render();
  }

  /** @param {string | null} [note] */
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
  /** 你那一手下了以后的盘面（她还没应）：{ cells, base, last, t0 }；下不了回 null。 */
  function yourFrame(before, cell) {
    const N = Math.round(Math.sqrt(before.cells.length));
    const black = [];
    const white = [];
    before.cells.forEach((c, i) => (c === 1 ? black.push(i) : c === 2 ? white.push(i) : 0));
    try {
      const g = new Game({ size: N, setup: { black, white, turn: lv.pz.run.you ?? 1 } });
      if (!g.play(cell)) return null;
      return { cells: Int8Array.from(g.cells), base: before.base, last: cell, t0: performance.now(), land: null };
    } catch {
      return null;
    }
  }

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
    // 她算的时候盘上先摆着你那一手（照对局落下）；她的等算完、你那颗落定再落
    lv.pend = yourFrame(lv.before, cell);
    lv.state = "think";
    const key = lv.key;
    stopThink = runGen(pz.move(cell), (r) => {
      stopThink = null;
      if (!lv || lv.key !== key) return;
      lv.state = "ready";
      if (!r) r = { ok: false, why: "这一路太绕，我一下子算不清。换一手试试。", key: "unknown" };
      if (!r.ok && (r.illegal || r.key === "unknown")) {
        lv.pend = null;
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
    const q = lv.pend;
    if (r.ok && !r.done && q && r.reply !== undefined && r.reply !== null && r.reply >= 0 && !ctx.reduced()) {
      const at = lv;
      last = cell;
      at.state = "think";
      q.land = () => {
        if (at.pend !== q) return;
        at.pend = null;
        if (at.state === "think") at.state = "ready";
        at.turnAt = performance.now();
        last = r.reply;
        sayIt(`她应 ${name(r.reply)}。还有 ${pz.run.left} 手。`, "plain");
      };
      report();
      stopThink = herLands(q.t0, () => {
        stopThink = null;
        q.land();
        ctx.render();
      }, PUZZLE_REPLY_MS);
      ctx.render();
      return;
    }
    lv.pend = null;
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
      sayOops({ why, used: pz.errors, total: pz.tries, forgiven: false, failed: true }, `${why}这一关没过。`);
      finish("lose", r.key === "timeout" ? "超时" : `错了 ${pz.tries} 次`);
    } else {
      const b = lv.before;
      if (b && cell >= 0) showOops(b.cells, cell, r.refute, b.base);
      const slip = { why, used: pz.errors, total: pz.tries, forgiven: !!r.forgiven, failed: false };
      if (r.forgiven) sayOops(slip, `${why}悔一手：这一次不算。`);
      else sayOops(slip, `${why}还能错 ${r.left ?? 1} 次。`);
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

  function timeout() {
    send({ type: "journey-moment", key: "timeout" });
    if (lv.kind === "game") {
      sayIt("超时了：算你停一手。", "no");
      gameMove(-1);
    } else {
      const r = lv.pz.timeout();
      if (r) afterPuzzle(-1, r);
    }
  }

  // ── 输入 ─────────────────────────────

  const cellAtXY = (x, y) => {
    const c = view.cellAt(x, y);
    return c ? c[1] * n() + c[0] : null;
  };

  /** 一关里的方向键、回车、Esc（没管回 undefined，字母键在壳里）。 */
  function boardKey(e) {
    const k = e.key;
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
    return undefined;
  }

  // ── 上沿、按钮 ─────────────────────────────

  function levelBits() {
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
    return bits;
  }

  function renderActs(r, a1, a2, a3, setBtn, off) {
    if (r?.phase === "level" && lv && (lv.state === "ready" || lv.state === "think")) {
      const has = (id) => activeCards(r).includes(id);
      if (lv.kind === "game") {
        const g = lv.g;
        setBtn(a1, "停一手", { disabled: !g.yourTurn || lv.state !== "ready" });
        if (has("undo")) setBtn(a2, `悔棋（${g.undoLeft}）`, { disabled: g.undoLeft <= 0 || !!stopThink || !g.log.some((e) => e[0] === "y") });
        else off(a2);
        if (has("gTwice")) setBtn(a3, g.twiceArmed ? "连下（开着）" : "连下", { disabled: g.twiceLeft <= 0 || !g.yourTurn || g.yourMoves < TWICE_FROM });
        else off(a3);
        return true;
      }
      if (has("gPeek")) setBtn(a1, peeking ? "不透视" : "透视", { disabled: lv.pz.peekLeft <= 0 || lv.state !== "ready" });
      else off(a1);
      off(a2);
      off(a3);
      return true;
    }
    return false;
  }

  function act(k) {
    if (lv?.kind === "game") {
      if (k === 1) pass();
      if (k === 2) useUndo();
      if (k === 3) useTwice();
    } else if (k === 1) usePeek();
  }

  // ── 画 ─────────────────────────────

  function draw(r) {
    if (r.phase === "tea") {
      const cells = Int8Array.from(r.lastBoard.cells);
      return view.draw({ size: Math.round(Math.sqrt(cells.length)), cells, moves: -1, last: -1 });
    }
    if (lv.kind === "puzzle") {
      const pz = lv.pz;
      // 做错的那一下：摆着你那一手、她的应手（showOops）
      const oo = lv.oops;
      // 你那一手先摆着、她的还没落（lv.pend）
      const pd = oo ? null : lv.pend;
      const cells = oo ? oo.frames[oo.step] : pd ? pd.cells : pz.run.cells;
      const focus = [];
      for (let i = 0; i < cells.length; i++) if (cells[i] || lv.p.region.includes(i)) focus.push(i);
      const live = lv.state === "ready" && !pz.over && !oo;
      const ghostOk = live && hover && pz.run.legal().includes(hover[1] * 9 + hover[0]);
      return view.draw({
        size: 9,
        cells,
        moves: oo ? oo.base + 1 + oo.step : pd ? pd.base + 1 : pz.run.played.length,
        last: oo ? oo.lasts[oo.step] : pd ? pd.last : last,
        hover: ghostOk ? hover : null,
        ghost: 1,
        cursor: live ? cursor : null,
        ko: live ? pz.run.koCell : null,
        focus,
        // 摆着做错的那一下：她那一手已经落了，就是最后一手（朱点），不再圈；你那一手划掉
        marks: oo ? [] : marks,
        strike: oo && oo.step === oo.frames.length - 1 ? oo.lasts[0] : null,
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

  // ── 侧边栏「游历」页（这一关的规则） ─────────────────────────────

  function pageLevel(box, r, l, boss) {
    if (lv.kind === "puzzle" && lv.p) {
      const rule = el("p", "pr-rule", `只在亮着的那一块里下。下到「定了」就过：${lv.p.goal === "kill" ? "她再怎么下也活不了" : "她再怎么下也杀不了"}。错 ${lv.pz?.tries ?? 2} 次这一关就输了。`);
      // 题怎么证的不占题签的地方：放在规矩上，指上去看得到
      rule.title = `题由求解器证过（净${lv.p.goal === "kill" ? "杀" : "活"}、第一手唯一、${lv.p.n} 手定）；形：${lv.p.shape}。`;
      box.append(rule);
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

  /** 快照里围棋自己的那几样。 */
  function snap(r) {
    return {
      game: "go",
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
      marks,
      boss: r?.boss ?? null,
    };
  }

  // 测试、截图脚本给的都是盘上认得的点
  const parseCell = (t) => /** @type {number} */ (typeof t === "number" ? t : t === "pass" ? -1 : cellOf(t, n()));

  return sh.expose({
    /** 这一关你执哪一色（main.js 摆棋罐）；题（ghost 1）执黑，局问 g.you */
    youColor: () => (lv?.kind === "puzzle" ? 1 : lv?.g?.you),
    get moves() {
      return lv?.g ? lv.g.game.moves.length : 0;
    },
    click(x, y) {
      cursor = null;
      sh.click(x, y);
    },
    move(x, y) {
      if (!lv || lv.state !== "ready") return false;
      const c = view.cellAt(x, y);
      const same = (c && hover && c[0] === hover[0] && c[1] === hover[1]) || (!c && !hover);
      hover = c;
      return !same;
    },
    leave() {
      hover = null;
    },
    takeBack() {
      useUndo();
    },
    test: {
      ...sh.testBase,
      /** 下一手（「C3」、格子号或 "pass"）。 */
      tap: (t) => {
        if (!lv || lv.state !== "ready") return;
        tap(parseCell(t));
        ctx.render();
      },
      hover: (t) => {
        const c = parseCell(t);
        hover = [c % n(), Math.floor(c / n())];
        ctx.render();
      },
      peek: () => usePeek(),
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
        halt();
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
  });
}
