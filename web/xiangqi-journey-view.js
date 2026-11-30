// 象棋「游历」（docs/board-games/journey-design.md §4、plan-done.md §9 R3）：象棋玩法里的「游历」，照五子棋那一页的做法（web/journey-view.js）挂进 main.js。
// 地图、三选一、茶歇、棋摊、侧边栏共用的那一半在 web/journey/ui.js；这里是一关怎么下：杀题（连将杀）、局（占优的局面接着下赢）、
// 守（守几个回合不被杀）、关主（较真、捉弄、急性子、护短、学你），和带着的卡（悔一手、预警、暗哨……）。
// 一趟的状态在插件那边（src/journey.ts 存、核），这里画、下棋、把每一步报过去；关了小窗再开照事件重放回到同一步（§4.7）。
// 键盘：地图、三选一左右挑、回车定、Esc 都不要；一关里方向键挪光标、回车选子 / 落子，U 悔一手、W 预警。不做闲置动画。

import { brushable } from "./side.js";
import { createJourneyUi, el, END_NAME, livesText, PLAY_TYPES, runLineText } from "./journey/ui.js";
import { GUARD_LOSS, guardSearch, guardVerdict, makeXqSearch, mimicMove, xqBossById, xqTrap } from "./journey/xq-her.js";
import { RESIGN_MATE, XQ_NODES, XqLevelGame, leadText, replayXq, replayXqPuzzle, resignOk, xqPuzzleSolver, xqRecheck } from "./journey/xq-level.js";
import { TYPE_NAME, nodeById } from "./journey/map.js";
import { activeCards, levelRules, puzzleRules, runMs } from "./journey/run.js";
import { mainLine } from "./solvers/xiangqi.js";
import { createXiangqiBoardView } from "./xiangqi-board-view.js";
import { Position, RED, fromOf, iccs, moveOf, parseIccs, toOf } from "./xiangqi-rules.js";
import { runSliced, sliceBudget } from "./think.js";
import { Q2 } from "./variants.js";
import { bossPinName } from "./pins.js";

const MIN_THINK_MS = 350;
const SLICE_MS = 10;
const HURRY_AT = 10_000;
const NARROW = 600;
const FILES = "abcdefghi";
/** 格子的名字（ICCS 的一半：e0、h7）。 */
const sqName = (s) => `${FILES[s % 9]}${Math.floor(s / 9)}`;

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
export function createXiangqiJourney(ctx) {
  const view = createXiangqiBoardView(ctx.canvas);
  let data = null;
  /** 正在下的一关：{ key, kind: "puzzle" | "game", node, spec, pz?, g?, p?, state: "check" | "ready" | "guard" | "over" | "over-sent", ... }。 */
  let lv = null;
  /** 一关下完、插件已经回了下一步（拿卡、重来、这一趟完了）：先存着，盘上留着这一关的终局，点「接着走」（或回车）再换过去。 */
  let ahead = null;
  let say = null;
  let heard = null;
  let heardAt = 0;
  let paused = false;
  let cursor = null;
  let selected = null;
  let stopCheck = null;
  let stopThink = null;
  let resumed = false;
  let marks = [];
  let threatsShown = null;
  let last = -1;

  const run = () => data?.active ?? null;
  const sayIt = (text, tone = "plain") => (say = text ? { text, tone, at: Date.now() } : null);
  const narrow = () => document.getElementById("card")?.dataset.layout === "narrow" || window.innerWidth < NARROW;
  const levelName = (node) => `第 ${node.layer + 1} 层 · ${TYPE_NAME[node.type]}`;
  const ui = createJourneyUi({
    ctx,
    game: "xiangqi",
    title: "象棋",
    homeRules: "游历里照象棋的规矩：长将不许、困毙算输；平时不许悔棋。杀题每一步都要将军（连将杀）。",
    bossNote: "关主是她：较真、捉弄、急性子，熟了以后还有护短、学你……地图一开就看得到她是哪一种、带哪条规则。",
    data: () => data,
    boss: (id) => xqBossById(id),
    levelName,
    dropLevel: () => dropLevel(),
    narrow,
  });
  const send = ui.send;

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
    threatsShown = null;
    selected = null;
    last = -1;
  }

  function loadLevel(r, key) {
    dropLevel();
    const spec = r.level.spec;
    const node = nodeById(r.map, r.level.node);
    lv = { key, node, spec, kind: spec.type, state: "check", base: r.level.ms ?? 0, t0: 0, trap: null, trapped: false, guarded: false, hurried: false, clockLeft: spec.clockMs || 0, turnAt: 0, pending: null };
    resumed = (r.level.log?.length ?? 0) > 0;
    sayIt(null);
    if (spec.type === "puzzle") return checkPuzzle(r);
    const rules = levelRules(r);
    const back = replayXq(spec, rules, r.level.log ?? []);
    lv.g = back.ok ? back.game : new XqLevelGame(spec, rules);
    last = lastMove(lv.g);
    lv.state = lv.g.over ? "over" : "ready";
    begin();
    sayIt(resumed ? `接着来。${levelName(node)}。` : levelAsk(), "plain");
    if (!lv.g.over && lv.g.turn === lv.g.her) herTurn();
    ctx.render();
  }

  const lastMove = (g) => {
    for (let k = g.log.length - 1; k >= 0; k--) if (g.log[k][0] === "y" || g.log[k][0] === "h") return g.log[k][1];
    return -1;
  };

  /** 题：候选按顺序在现在的规则下再证（§4.3），用第一道证得过的；存过的那道直接用。 */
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
        sayIt("这一档的题带着这些卡都证不出来……这一关算你过。", "plain");
        send({ type: "journey-finish", result: "win", why: "没有证得过的题", log: [], ms: 0, board: null, moves: 0, trapped: false });
        ctx.render();
        return;
      }
      const rules = puzzleRules(r, p);
      const solver = xqPuzzleSolver(p, rules, XQ_NODES);
      stopCheck = runGen(xqRecheck(p, solver), (ok) => {
        stopCheck = null;
        if (!lv) return;
        if (!ok) {
          send({ type: "journey-bad", id: p.id, why: ok === undefined ? "节点超了" : "带卡证不过" });
          return next();
        }
        solver.nodes = 0;
        lv.p = p;
        lv.pz = replayXqPuzzle(p, rules, r.level.puzzle === p.id ? r.level.log : [], solver);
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
    send({ type: "journey-finish", result, why, log, ms: Math.round(levelMs()), board, moves, trapped: lv.trapped, guarded: lv.guarded });
    lv.state = "over-sent";
    lv.t0 = 0;
    stopThink?.();
    stopThink = null;
  }

  /**
   * 这一关要你做什么。full 是整句（「本局」那张纸、快照）；不给是短的（她说的那一句，
   * 定的「1 步杀」这样：细则都在「本局」那张纸里）。
   */
  function levelAsk(full = false) {
    if (!lv) return "";
    const s = lv.spec;
    if (s.type === "puzzle") return lv.p ? (full ? `你执红，${lv.p.n} 步杀：每一步都要将军，她每一步挑最难缠的应法。` : `${lv.p.n} 步杀。`) : "她在摆题……";
    if (s.boss) return `关主「${xqBossById(s.boss)?.name}」：${full ? "你执红，" : ""}${s.limit} 步内赢下来${s.herFirst ? "（她先走）" : ""}。`;
    if (!full) {
      if (s.jieqi) return `揭棋：${s.limit} 步内将死她，或吃子多 ${s.jieqi.lead} 分。`;
      if (s.defend) return `守住 ${s.survive} 个回合。`;
      return `${s.limit} 步内赢下来。`;
    }
    if (s.jieqi) {
      const j = lv.g?.jq;
      const who = j && !j.sides[lv.g.you] ? "她的子除了将都扣着，你的明着" : "除了将帅都扣着";
      return `奇遇 · 揭棋：你执红，${who}；扣着的子按它站的位置走一步就翻开。${s.limit} 步内将死她，或者走满 ${s.limit} 步时吃的子比她多 ${s.jieqi.lead} 分（车 9、马 4、炮 4.5、士象 2、兵 1）。`;
    }
    if (s.defend) return `你执红，守住 ${s.survive} 个回合不被将死（和了也算守住）。`;
    return `你执红，子力比她多：${s.limit} 步内赢下来（将死、困毙，或者她认输）。`;
  }

  // ── 一盘：她走 ─────────────────────────────

  function herTurn() {
    const g = lv?.g;
    if (!g || g.over || g.turn !== g.her || paused || stopThink) return;
    const key = lv.key;
    const t0 = performance.now();
    const engine = lv.spec.engine ?? { rung: "X8" };
    const place = (m, trap = null, resign = false) => {
      const wait = Math.max(0, MIN_THINK_MS - (performance.now() - t0));
      const id = setTimeout(() => {
        stopThink = null;
        if (!lv || lv.key !== key || g.over || g.turn !== g.her) return;
        if (resign && g.herResign()) {
          after();
          return;
        }
        const r = g.herPlay(m);
        if (!r.ok) {
          const any = g.herMoves0()[0];
          if (any === undefined) return;
          g.herPlay(any);
        }
        last = g.log.at(-1)?.[1] ?? -1;
        lv.trap = trap;
        after();
        if (r.again) herTurn();
      }, wait);
      stopThink = () => clearTimeout(id);
    };
    const search = makeXqSearch(g, engine, g.rules, {});
    stopThink = runSliced(search, (best) => {
      stopThink = null;
      if (!lv || lv.key !== key || !best || best.move < 0) return;
      // 她认输：看到自己几步内被杀、而且你真杀得了（插件核对用同一条）
      if (!g.jq && best.mate < 0 && -best.mate <= RESIGN_MATE && !g.twoLeft && resignOk(g)) return place(-1, null, true);
      if (engine.mimic) return place(mimicMove(g, best, Q2.mimic?.xiangqi?.profile ?? null).move);
      if (engine.trap && !g.twoLeft) {
        const t = xqTrap(g, best);
        if (t) return place(t.move, t.trap);
      }
      place(best.move);
    });
    ctx.render();
  }

  function after() {
    const g = lv.g;
    marks = [];
    threatsShown = null;
    lv.turnAt = performance.now();
    lv.clockLeft = lv.spec.clockMs || 0;
    lv.hurried = false;
    report();
    if (g.over) {
      lv.state = "over";
      sayIt(`${g.why}。`, g.result === "win" ? "ok" : "no");
      finish(g.result, g.why);
    }
    ctx.render();
  }

  // ── 你走 ─────────────────────────────

  /** 点一格：选子、换子、落子。 */
  function tapSquare(s) {
    if (s === null || s === undefined || !lv || lv.state !== "ready") return false;
    const cells = lv.kind === "puzzle" ? lv.pz.run.cells : lv.g.cells;
    const mine = (x) => cells[x] && ((cells[x] >> 3) & 1) === RED;
    if (selected === null || mine(s)) {
      selected = mine(s) ? s : null;
      ctx.render();
      return true;
    }
    const m = moveOf(selected, s);
    selected = null;
    tryMove(m);
    return true;
  }

  function targets() {
    if (selected === null || !lv || lv.state !== "ready") return [];
    const list = lv.kind === "puzzle" ? lv.pz.solver.legal(0) : lv.g.yourTurn ? lv.g.game.legalMoves() : [];
    return list.filter((m) => fromOf(m) === selected).map(toOf);
  }

  function tryMove(m) {
    if (lv.kind === "puzzle") return puzzleMove(m);
    const g = lv.g;
    if (!g.yourTurn || stopThink) return;
    const why = g.whyNot(fromOf(m), toOf(m));
    if (why) {
      sayIt(`${why}。`, "plain");
      view.flashAt(toOf(m));
      ctx.render();
      return;
    }
    // 护短：你要走大错时拦你一次（这一关）
    if (lv.spec.engine?.guard && !g.guarded && !lv.pending) {
      lv.state = "guard";
      const key = lv.key;
      sayIt("……", "plain");
      const search = guardSearch(g, m, { budgetMs: 500 });
      stopThink = runSliced(search, (best) => {
        stopThink = null;
        if (!lv || lv.key !== key) return;
        lv.state = "ready";
        const v = guardVerdict(best, m);
        if (v) {
          lv.pending = m;
          lv.guarded = true;
          g.noteGuard(m);
          report();
          send({ type: "journey-moment", key: "guard" });
          sayIt(`……确定吗？这步要亏${v.loss >= 1000 ? "大了" : `大约 ${Math.round(v.loss / 100)} 个兵`}。（她只拦这一次）`, "hint");
          ctx.render();
          return;
        }
        commit(m);
      });
      ctx.render();
      return;
    }
    commit(m);
  }

  function commit(m) {
    const g = lv.g;
    lv.pending = null;
    const r = g.play(m);
    if (!r.ok) {
      sayIt(`${r.why}。`, "plain");
      ctx.render();
      return;
    }
    if (lv.trap !== null && m === lv.trap) {
      lv.trapped = true;
      send({ type: "journey-moment", key: "trap" });
    }
    if (r.reveal) send({ type: "journey-moment", key: "reveal" });
    lv.trap = null;
    last = m;
    after();
    if (!g.over) {
      sayIt(r.reveal ? "藏车翻出来了：那个兵是车！" : g.spec.survive ? `还要守 ${g.spec.survive - g.rounds()} 个回合。` : `还有 ${g.spec.limit - g.yourMoves} 步。`, "plain");
      herTurn();
    }
  }

  /**
   * 做错的那一下以前错了盘面马上回到题面，只在旁边写一句。
   * 现在先在盘上摆出过程——你那一步落下，再落她的应手（各播落子），然后停着，点一下、回车、Esc 才回题面（同五子棋的 showOops）。
   * lv.oops：{ frames：两帧的格子（你走完、她应完），last：两帧各自刚落的那一格，step，base：落之前盘上几手 }。换关时跟 lv 一起没了。
   */
  const OOPS_LAND = 420;
  function showOops(fen, m, refute, base) {
    const frames = [];
    const lasts = [];
    try {
      const pos = new Position(fen);
      pos.make(m);
      frames.push(Int8Array.from(pos.cells));
      lasts.push(toOf(m));
      if (refute !== undefined && refute !== null && refute >= 0) {
        pos.make(refute);
        frames.push(Int8Array.from(pos.cells));
        lasts.push(toOf(refute));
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

  function puzzleMove(m) {
    const pz = lv.pz;
    const fen0 = pz.run.pos.fen();
    const base0 = pz.run.played.length;
    lv.state = "think";
    const key = lv.key;
    stopThink = runGen(pz.move(m), (r) => {
      stopThink = null;
      if (!lv || lv.key !== key) return;
      lv.state = "ready";
      if (!r) r = { ok: false, why: "这一路太绕，我一下子算不清。换一步试试。", key: "unknown" };
      if (!r.ok && (r.illegal || r.key === "unknown")) {
        sayIt(r.why, "plain");
        if (r.illegal) view.flashAt(toOf(m));
        ctx.render();
        return;
      }
      marks = [];
      if (r.ok) {
        last = r.reply ?? m;
        report();
        if (r.done) {
          lv.state = "over";
          sayIt("将死了。", "ok");
          finish("win", "将死了");
        } else sayIt(`她应 ${iccs(r.reply)}。还有 ${pz.run.left} 步。`, "plain");
        ctx.render();
        return;
      }
      last = -1;
      if (r.refute !== undefined && r.refute !== null) marks = [toOf(r.refute)];
      report();
      const why = `${r.why}${r.refute ? `（她走 ${iccs(r.refute)}）` : ""}`;
      if (r.failed) {
        lv.state = "over";
        sayIt(`${why}错了两次，这一关没过。`, "no");
        finish("lose", "错了两次");
      } else {
        showOops(fen0, m, r.refute, base0);
        if (r.forgiven) sayIt(`${why}悔一手：这一次不算。点一下回到题面。`, "hint");
        else sayIt(`${why}还能错一次。点一下回到题面。`, "hint");
      }
      ctx.render();
    });
    ctx.render();
  }

  function useUndo() {
    if (!lv || lv.state !== "ready" || lv.kind !== "game" || stopThink) return;
    if (lv.g.undo()) {
      sayIt("悔一手：退回去了。这一关不能再悔。", "plain");
      lv.trap = null;
      lv.pending = null;
      last = lastMove(lv.g);
      report();
    }
    ctx.render();
  }

  function useWarn() {
    if (!lv || lv.state !== "ready" || lv.kind !== "game" || !lv.g.yourTurn) return;
    const t = lv.g.useWarn();
    if (!t) return;
    threatsShown = { chased: t.take, line: null };
    marks = t.check;
    const bits = [];
    if (t.take.length) bits.push(`能吃 ${t.take.map(sqName).join("、")}`);
    if (t.check.length) bits.push(`能将军（走到 ${t.check.map(sqName).join("、")}）`);
    sayIt(bits.length ? `预知：她下一步${bits.join("；")}。` : "预知：她下一步吃不到、也将不了。", "hint");
    report();
    ctx.render();
  }

  /** 护短拦下以后：还是走这步，或者换一步。 */
  function guardGo(yes) {
    if (!lv?.pending) return;
    const m = lv.pending;
    lv.pending = null;
    if (yes) commit(m);
    else {
      sayIt("嗯。换一步。", "plain");
      ctx.render();
    }
  }

  // ── 钟（急性子：你每步 40 秒，暂停停表） ─────────────────────────────

  function syncClock() {
    if (!lv || lv.kind !== "game" || !lv.spec.clockMs || lv.state !== "ready" || paused || !lv.g.yourTurn) return;
    const now = performance.now();
    lv.clockLeft = Math.max(0, lv.clockLeft - (now - lv.turnAt));
    lv.turnAt = now;
    if (lv.clockLeft <= HURRY_AT && !lv.hurried) {
      lv.hurried = true;
      send({ type: "journey-moment", key: "hurry" });
    }
    if (lv.clockLeft <= 0) {
      lv.state = "over";
      sayIt("超时了。", "no");
      finish("lose", "超时");
    }
  }
  let tickTimer = 0;
  function ensureTick() {
    const need = lv && lv.kind === "game" && lv.spec.clockMs && lv.state === "ready" && !paused;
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

  function click(x, y) {
    cursor = null;
    if (goOn()) return;
    if (dropOops()) return;
    if (ui.showLast && run()?.phase === "tea") {
      ui.showLast = false;
      ctx.render();
      return;
    }
    if (lv && lv.state === "ready") tapSquare(view.cellAt(x, y));
    ctx.render();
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
    const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
    if (ARROWS[k]) {
      e.preventDefault();
      const from = cursor ?? selected ?? 40;
      const [df, dr] = ARROWS[k];
      const f = Math.max(0, Math.min(8, (from % 9) + df));
      const rk = Math.max(0, Math.min(9, Math.floor(from / 9) + dr));
      cursor = rk * 9 + f;
      return true;
    }
    if ((k === "Enter" || k === " ") && cursor !== null) {
      e.preventDefault();
      tapSquare(cursor);
      return true;
    }
    if (k === "Escape" && selected !== null) {
      e.preventDefault();
      selected = null;
      return true;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    if (k === "u" || k === "U") return useUndo(), true;
    if (k === "w" || k === "W") return useWarn(), true;
    return false;
  }

  // ── 上沿、按钮 ─────────────────────────────

  function statusText() {
    const r = run();
    if (paused) return { text: "暂停了", win: false };
    if (!r) return { text: "游历 · 象棋", win: false };
    if (r.phase === "end") return { text: `游历 · ${END_NAME[r.end?.why] ?? "完了"}`, win: r.end?.why === "clear" };
    if (ahead && lv) return { text: `游历 · ${levelName(lv.node)} · ${lv.result === "win" ? "过了" : "没过"}`, win: lv.result === "win" };
    if (r.phase === "level" && lv) {
      // 关主那一关：main.js 上沿写朱色书法「关主「捉弄」」，摆好时盘中竖着起大字「关主」、按一枚名字的朱印
      // （fresh：这一关刚开，不是关了再开接着下的）
      const boss = lv.spec.boss ? { name: xqBossById(r.boss.id)?.name ?? "", pin: bossPinName("xiangqi", lv.spec.engine?.rung ?? ""), key: lv.key, fresh: !resumed, ready: lv.state === "ready" } : null;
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
    if (lv.kind === "puzzle" && lv.pz) bits.push(`还有 ${lv.pz.run.left} 步`);
    if (lv.kind === "game" && lv.g) {
      if (lv.spec.clockMs && lv.g.yourTurn && lv.state === "ready") bits.push(`这步还剩 ${Math.ceil(lv.clockLeft / 1000)} 秒`);
      bits.push(lv.spec.survive ? `还要守 ${Math.max(0, lv.spec.survive - lv.g.rounds())} 个回合` : `还有 ${Math.max(0, lv.spec.limit - lv.g.yourMoves)} 步`);
      if (lv.g.jq) bits.push(leadText(lv.g.lead()));
      if (lv.g.twoLeft) bits.push("她先走两步");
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
    if (r?.phase === "level" && lv && lv.state === "ready" && lv.pending !== null && lv.pending !== undefined) {
      setBtn(a1, "就走这步", {});
      setBtn(a2, "换一步", {});
      off(a3);
      return;
    }
    if (r?.phase === "level" && lv && lv.state === "ready") {
      const g = lv.g;
      const has = (id) => activeCards(r).includes(id);
      if (lv.kind === "game" && has("undo")) setBtn(a1, `悔棋（${g.undoLeft}）`, { disabled: g.undoLeft <= 0 || !!stopThink || !g.log.some((e) => e[0] === "y") });
      else off(a1);
      if (lv.kind === "game" && has("xWarn")) setBtn(a2, "预知", { disabled: g.warnLeft <= 0 || !g.yourTurn });
      else off(a2);
      off(a3);
      return;
    }
    off(a1);
    off(a2);
    off(a3);
  }

  function act(k) {
    if (ahead) return (k === 3 && goOn(), null);
    if (lv?.pending !== null && lv?.pending !== undefined) {
      if (k === 1) guardGo(true);
      if (k === 2) guardGo(false);
    } else {
      if (k === 1) useUndo();
      if (k === 2) useWarn();
    }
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
      if (r.phase === "tea") return drawCells(Int8Array.from(r.lastBoard.cells), {});
      // 做错的那一下：摆着你那一步、她的应手（showOops）
      const oo = lv.oops;
      if (oo) return drawCells(oo.frames[oo.step], { last: oo.lasts[oo.step], moves: oo.base + 1 + oo.step });
      const cells = lv.kind === "puzzle" ? lv.pz.run.cells : lv.g.cells;
      const pos = lv.kind === "puzzle" ? lv.pz.run.pos : lv.g.pos;
      const check = pos.inCheck(pos.side) ? pos.kings[pos.side] : null;
      const sentry = lv.g ? lv.g.sentryAt() : -1;
      // 护短拦着的那一步：起点抬起、落点圈出来
      const pend = lv.pending ?? null;
      const show = [...(sentry >= 0 ? [sentry] : []), ...(pend !== null ? [toOf(pend)] : [])];
      return drawCells(cells, { check, show, numbers: sentry >= 0 ? [{ s: sentry, n: "车" }] : [], selected: pend !== null ? fromOf(pend) : undefined });
    }
    ctx.canvas.hidden = true;
    ctx.listBox.hidden = false;
    ctx.listBox.setAttribute("aria-label", "游历：方向键挑、回车定");
    ui.renderList(ctx.listBox);
  }

  function drawCells(cells, o) {
    view.draw({
      cells,
      flip: false,
      coords: ctx.prefs?.().xqCoords === "letters" ? "letters" : "files",
      last: o.last ?? last ?? -1,
      moves: o.moves ?? (lv?.g ? lv.g.log.length : (lv?.pz?.run.played.length ?? -1)),
      selected: o.selected ?? selected,
      targets: targets(),
      check: o.check ?? null,
      cursor: lv && lv.state === "ready" ? cursor : null,
      show: o.show ?? [],
      marks,
      threats: threatsShown,
      numbers: o.numbers ?? [],
      // 奇遇的揭棋：这一关完了，扣着的都翻开看
      reveal: !!lv?.g?.jq && !!lv.g.over,
    });
  }

  // ── 侧边栏「游历」页 ─────────────────────────────

  function renderPage(box) {
    box.textContent = "";
    const r = run();
    if (ui.renderIdle(box, sayBox)) return;
    const boss = xqBossById(r.boss.id);
    box.append(el("div", "e jr-bossname", `这一趟 · 关主「${boss?.name ?? ""}」`));
    // 过了几关、走了几分钟、干粮：以前不在关里时上沿写着这一行、这里不写；起上沿只写干粮，这里总是写
    box.append(el("p", "note", runLine(r)));
    if (r.phase === "level" && lv) {
      box.append(el("div", lv.spec.boss ? "lbl jr-bossname" : "lbl", levelName(lv.node)));
      box.append(el("p", "pr-ask", levelAsk(true)));
      if (lv.kind === "puzzle" && lv.p) box.append(el("p", "pr-rule", "每一步都要将军；不将军、走了以后剩下的步数里杀不到都算错。错两次这一关就输了。"));
      if (lv.kind === "puzzle" && lv.p) box.append(el("p", "note", `题由求解器证过（连将杀和放开到所有着都证了），带着现在的卡又证了一遍（${lv.p.n} 步杀）。`));
      if (lv.spec.boss) box.append(el("p", "pr-rule", boss?.plain ?? ""));
      if (lv.g?.jq) box.append(el("p", "pr-rule", `她也不知道扣着的是什么：她只按还没露面的子算。${lv.g.jq.dark ? "暗着吃：被吃的暗子不翻，你吃的暗子不算分。" : "被吃的暗子翻开给双方看。"}${lv.g.jq.free[lv.g.you] ? "士象自由：你翻开的士、象哪里都能去。" : ""}`));
      if (lv.g?.sentryAt() >= 0) box.append(el("p", "pr-rule", `藏车：${sqName(lv.g.sentryAt())} 那个兵其实是车，第一次吃子时翻出来（她不知道）。`));
    }
    ui.renderHand(box, r);
    sayBox(box);
    // 终局留着的时候插件那边已经不在这一关了：不摆「放弃这一关」
    if (!ahead) ui.renderFoot(box, r);
    // 没在下的时候：只写「险途」（≥ 1 档才写）；种子是调试用的，不给你看
    if (!(lv && r.phase === "level") && r.serious >= 1) box.append(el("p", "note", `险途 ${r.serious} 档`));
  }

  /** 键盘提示（main.js 画在棋盘下沿那一条）：只写现在真能用的；没有就回 null。 */
  function keys() {
    const r = run();
    if (!r || !lv || r.phase !== "level") return null;
    if (ahead) return ["回车 接着走"];
    const has = (id) => activeCards(r).includes(id);
    return ["方向键 + 回车 走子", lv.kind === "game" && has("undo") && "U 悔棋", lv.kind === "game" && has("xWarn") && "W 预知"];
  }

  function sayBox(box) {
    const her = sayText();
    if (!her) return;
    const n = el("p", `pr-say jr-say ${her.tone ?? ""}${lv?.spec.boss && run()?.phase === "level" && her.tone !== "plain" && brushable(her.text) ? " jr-boss-say" : ""}`, her.text);
    n.setAttribute("aria-live", "polite");
    box.append(n);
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

  return {
    start,
    setData,
    fail: (why) => ui.fail(why),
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
      return lv?.g ? lv.g.log.length : 0;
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
    move: () => false,
    up: () => false,
    leave() {},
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
      if (lv?.state === "think" || lv?.state === "guard") lv.state = "ready";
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
      if (tickTimer) clearInterval(tickTimer);
      tickTimer = 0;
    },
    inProgress: () => false,
    backToList() {},
    resize: (px) => view.resize(px),
    refreshColors: () => view.refreshColors?.(),
    pointOf: (s) => view.pointOf(s),
    test: {
      /** 走一步（ICCS，h2e2）。 */
      tap: (text) => {
        const m = parseIccs(text);
        if (m < 0 || !lv || lv.state !== "ready") return;
        selected = null;
        tryMove(m);
        ctx.render();
      },
      choose: (id) => ui.chooseNode(id),
      pick: (id) => ui.pickCard(id),
      serious: (n) => {
        ui.serious = n;
        ctx.render();
      },
      select: (text) => {
        selected = parseIccs(`${text}${text}`) & 127;
        ctx.render();
      },
      warn: () => useWarn(),
      showLast: () => {
        ui.showLast = true;
        ctx.render();
      },
      armQuit: () => {
        ui.armQuit();
        ctx.render();
      },
      /** 题照主线做对（截图用；同步算）。 */
      solve() {
        if (!lv?.pz || lv.state !== "ready") return;
        const line = mainLine({ ...lv.p, fen: lv.pz.run.pos.fen() }, lv.pz.run.solver.pos.xr) ?? [];
        for (let k = 0; k < line.length && lv.state === "ready"; k += 2) {
          const r = lv.pz.play(parseIccs(line[k]));
          if (r.ok) last = r.reply ?? parseIccs(line[k]);
          if (lv.pz.over) {
            lv.state = "over";
            sayIt("将死了。", "ok");
            finish("win", "将死了");
          }
        }
        report();
        ctx.render();
      },
      /** 一盘里摆几步（ICCS，你和她轮着；截图用，她不自己走）。 */
      setup(list) {
        if (!lv?.g) return;
        stopThink?.();
        stopThink = null;
        for (const t of list) {
          const m = parseIccs(t);
          if (lv.g.turn === lv.g.you) lv.g.play(m);
          else lv.g.herPlay(m);
          last = m;
        }
        report();
        ctx.render();
      },
      bossStyle: (id) => xqBossById(id)?.style ?? "",
      guardSay: () => GUARD_LOSS,
    },
    snapshot: () => {
      const r = run();
      return {
        mode: "journey",
        game: "xiangqi",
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
              // 揭棋：快照只给公开的局面（暗子写 x）
              fen: lv.g ? lv.g.pos.fen().replace(/\*([a-zA-Z])/g, (_, ch) => (ch === ch.toUpperCase() ? "X" : "x")) : (lv.pz?.run.pos.fen() ?? null),
              moves: lv.g ? lv.g.log.filter((e) => e[0] === "y" || e[0] === "h").map((e) => iccs(e[1])) : (lv.pz?.run.played.map(iccs) ?? []),
              // 做错的那一下摆着（showOops）：播到第几帧、一共几帧
              oops: lv.oops ? { step: lv.oops.step, frames: lv.oops.frames.length } : null,
              turn: lv.g?.turn ?? null,
              pending: lv.pending ?? null,
              sentry: lv.g?.sentryAt() ?? -1,
            }
          : null,
        say: sayText()?.text ?? null,
        marks,
        cards: r?.cards ?? [],
        map: r ? r.map.layers.map((l) => l.map((n) => `${n.id}:${n.type}`)) : null,
        at: r?.at ?? null,
        offer: r?.offer ?? null,
        resumed,
      };
    },
  };
}
