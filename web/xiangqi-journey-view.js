// @ts-check
// 象棋「游历」（docs/board-games/journey-design.md §4、plan-done.md §9 R3）：象棋玩法里的「游历」，照五子棋那一页的做法（web/journey-view.js）挂进 main.js。
// 地图、三选一、茶歇、棋摊、侧边栏共用的那一半在 web/journey/ui.js；这里是一关怎么下：杀题（连将杀）、局（占优的局面接着下赢）、
// 守（守几个回合不被杀）、关主（较真、捉弄、急性子、护短、学你），和带着的卡（悔一手、预警、暗哨……）。
// 一趟的状态在插件那边（src/journey.ts 存、核），这里画、下棋、把每一步报过去；关了小窗再开照事件重放回到同一步（§4.7）。
// 键盘：地图、三选一左右挑、回车定、Esc 都不要；一关里方向键挪光标、回车选子 / 落子，U 悔一手、W 预警。不做闲置动画。

// 换页、终局留着、计时上报、上沿、纸签和键盘的公共分发、暂停停下在共用壳 web/journey/view-shell.js。

import { el } from "./journey/ui.js";
import { createJourneyShell, runGen } from "./journey/view-shell.js";
import { herLands } from "./her-lands.js";
import { GUARD_LOSS, guardSearch, guardVerdict, makeXqSearch, mimicMove, xqBossById, xqTrap } from "./journey/xq-her.js";
import { PUZZLE_TRIES, RESIGN_MATE, XQ_NODES, XqLevelGame, leadText, replayXq, replayXqPuzzle, resignOk, xqPuzzleSolver, xqRecheck } from "./journey/xq-level.js";
import { activeCards, levelRules } from "./journey/run.js";
import { mainLine } from "./solvers/xiangqi.js";
import { createXiangqiBoardView } from "./xiangqi-board-view.js";
import { toChinese } from "./xiangqi-notation.js";
import { Position, RED, fromOf, iccs, moveOf, parseIccs, toOf } from "./xiangqi-rules.js";
import { runSliced } from "./think.js";
import { Q2 } from "./variants.js";

const MIN_THINK_MS = 350;
/** 残局里你走了以后她至少隔这么久再走（等你那一步落定，web/her-lands.js）。 */
const PUZZLE_REPLY_MS = 250;
const HURRY_AT = 10_000;
const FILES = "abcdefghi";
/** 格子的名字（ICCS 的一半：e0、h7）。 */
const sqName = (s) => `${FILES[s % 9]}${Math.floor(s / 9)}`;

/**
 * @param {{ canvas: HTMLCanvasElement, listBox: HTMLElement, send(d: unknown): void, render(): void, prefs(): any, reduced(): boolean, showPage?(): void }} ctx
 */
export function createXiangqiJourney(ctx) {
  const view = createXiangqiBoardView(ctx.canvas);
  /** 正在下的一关：{ key, kind: "puzzle" | "game", node, spec, pz?, g?, p?, state: "check" | "ready" | "guard" | "over" | "over-sent", ... }。 */
  let lv = null;
  let cursor = null;
  let selected = null;
  /** 按住的那颗子在哪一格（拖着走）。 */
  let grab = null;
  let stopThink = null;
  let marks = [];
  let threatsShown = null;
  let last = -1;

  const sh = createJourneyShell(ctx, {
    game: "xiangqi",
    title: "象棋",
    homeRules: "游历里照象棋的规矩：长将不许、困毙算输；平时不许悔棋。杀题每一步都要将军（连将杀）。",
    bossNote: "关主是她：较真、捉弄、急性子，熟了以后还有护短、学你……地图一开就看得到她是哪一种、带哪条规则。",
    boss: (id) => xqBossById(id),
    pin: "xiangqi",
    view,
    lv: () => lv,
    clear: () => dropLevel(),
    loadLevel,
    levelAsk,
    busy: () => !!stopThink,
    halt,
    herTurn: () => herTurn(),
    finishExtra: (l) => ({ guarded: l.guarded }),
    hurryAt: HURRY_AT,
    clockOn: (l) => l.kind === "game" && l.spec.clockMs && l.g.yourTurn,
    ticks: (l) => l.kind === "game" && l.spec.clockMs,
    timeout: () => {
      lv.state = "over";
      sayIt("时辰到。", "no");
      finish("lose", "超时");
    },
    levelBits,
    acts: renderActs,
    act,
    oopsClick: () => dropOops(),
    oopsOpen: () => !!lv?.oops,
    dropOops: () => dropOops(),
    tap: (x, y) => {
      if (lv && lv.state === "ready") tapSquare(view.cellAt(x, y));
    },
    boardKey,
    letters: { u: () => useUndo(), w: () => useWarn() },
    draw,
    pageLevel,
    snap,
  });
  const { sayIt, sayOops, send, run, report, finish } = sh;

  function halt() {
    stopThink?.();
    stopThink = null;
    // 残局里先摆着的你那一步：她算到一半停下就收回；她算完了在等你那一步落定，就直接摆上她那一步
    const q = lv?.pend;
    if (q) q.land ? q.land() : (lv.pend = null);
  }

  // ── 一关 ─────────────────────────────

  function dropLevel() {
    halt();
    lv = null;
    marks = [];
    threatsShown = null;
    selected = null;
    last = -1;
  }

  function loadLevel(r, key) {
    sh.dropLevel();
    const spec = r.level.spec;
    lv = sh.newLevel(r, key, { guarded: false, clockLeft: spec.clockMs || 0, pending: null });
    if (spec.type === "puzzle") return checkPuzzle(r);
    const rules = levelRules(r);
    const back = replayXq(spec, rules, r.level.log ?? []);
    lv.g = back.ok ? back.game : new XqLevelGame(spec, rules);
    last = lastMove(lv.g);
    sh.settle();
    if (!lv.g.over && lv.g.turn === lv.g.her) herTurn();
    ctx.render();
  }

  const lastMove = (g) => {
    for (let k = g.log.length - 1; k >= 0; k--) if (g.log[k][0] === "y" || g.log[k][0] === "h") return g.log[k][1];
    return -1;
  };

  /** 题：候选按顺序在现在的规则下再证（§4.3），用第一道证得过的；存过的那道直接用。 */
  function checkPuzzle(r) {
    sh.checkPuzzle(r, {
      none: "这一档的题带着这些卡都证不出来……这一关算你过。",
      bad: "带卡证不过",
      prove: (p, rules) => {
        const solver = xqPuzzleSolver(p, rules, XQ_NODES);
        return { gen: xqRecheck(p, solver), solver };
      },
      ready: (p, rules, solver, log) => {
        solver.nodes = 0;
        lv.p = p;
        lv.pz = replayXqPuzzle(p, rules, log, solver);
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
    if (s.type === "puzzle") return lv.p ? (full ? `你执红，${lv.p.n} 步杀。` : `${lv.p.n} 步杀。`) : "她在摆题……";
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
    if (!g || g.over || g.turn !== g.her || sh.paused || stopThink) return;
    const key = lv.key;
    const t0 = performance.now();
    const engine = lv.spec.engine ?? { rung: "X8" };
    /** @param {number} m @param {number | null} [trap] @param {boolean} [resign] */
    const place = (m, trap = null, resign = false) => {
      stopThink = herLands(t0, () => {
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
      }, MIN_THINK_MS);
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
  /** 你那一步走了以后的盘面（她还没应）：{ cells, base, last, t0 }；走不了回 null。 */
  function yourFrame(fen, m, base) {
    try {
      const pos = new Position(fen);
      pos.make(m);
      return { cells: Int8Array.from(pos.cells), base, last: m, t0: performance.now(), land: null };
    } catch {
      return null;
    }
  }

  function showOops(fen, m, refute, base) {
    const frames = [];
    const lasts = [];
    try {
      const pos = new Position(fen);
      pos.make(m);
      frames.push(Int8Array.from(pos.cells));
      // 棋盘认的 last 是整步（from | to << 7），不是落点
      lasts.push(m);
      if (refute !== undefined && refute !== null && refute >= 0) {
        pos.make(refute);
        frames.push(Int8Array.from(pos.cells));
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

  /** 一步怎么写：跟着盘边坐标的写法——「车二平四」，坐标换成字母时「h8f8」。cells 是走之前的盘面。 */
  const moveName = (m, cells) => (ctx.prefs?.().xqCoords === "letters" || !cells ? iccs(m) : toChinese(cells, m));

  function puzzleMove(m) {
    const pz = lv.pz;
    const fen0 = pz.run.pos.fen();
    const base0 = pz.run.played.length;
    // 她算的时候盘上先摆着你那一步（照对局走过去）；她的等算完、你那一步落定再走
    lv.pend = yourFrame(fen0, m, base0);
    const mid = lv.pend?.cells;
    lv.state = "think";
    const key = lv.key;
    stopThink = runGen(pz.move(m), (r) => {
      stopThink = null;
      if (!lv || lv.key !== key) return;
      lv.state = "ready";
      if (!r) r = { ok: false, why: "这一路太绕，我一下子算不清。换一步试试。", key: "unknown" };
      const q = lv.pend;
      if (r.ok && !r.done && q && r.reply !== undefined && r.reply !== null && !ctx.reduced()) {
        const at = lv;
        last = m;
        at.state = "think";
        marks = [];
        q.land = () => {
          if (at.pend !== q) return;
          at.pend = null;
          if (at.state === "think") at.state = "ready";
          last = r.reply;
          sayIt(`她应 ${moveName(r.reply, mid)}。还有 ${pz.run.left} 步。`, "plain");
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
        } else sayIt(`她应 ${moveName(r.reply, mid)}。还有 ${pz.run.left} 步。`, "plain");
        ctx.render();
        return;
      }
      last = -1;
      if (r.refute !== undefined && r.refute !== null) marks = [toOf(r.refute)];
      report();
      const why = `${r.why}${r.refute ? `（她走 ${moveName(r.refute, mid)}）` : ""}`;
      const slip = { why, used: pz.errors, total: PUZZLE_TRIES, forgiven: !!r.forgiven, failed: !!r.failed };
      if (r.failed) {
        lv.state = "over";
        sayOops(slip, `${why}错了两次，这一关没过。`);
        finish("lose", "错了两次");
      } else {
        showOops(fen0, m, r.refute, base0);
        if (r.forgiven) sayOops(slip, `${why}悔一手：这一次不算。`);
        else sayOops(slip, `${why}还能错一次。`);
      }
      ctx.render();
    });
    ctx.render();
  }

  function useUndo() {
    if (!lv || lv.state !== "ready" || lv.kind !== "game" || stopThink) return;
    if (lv.g.undo()) {
      sayIt("悔一手：已退回。这一关不能再悔。", "plain");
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

  // ── 输入 ─────────────────────────────

  /** 一关里的方向键、回车、Esc（没管回 undefined，字母键在壳里）。 */
  function boardKey(e) {
    const k = e.key;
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
    return undefined;
  }

  // ── 上沿、按钮 ─────────────────────────────

  function levelBits() {
    const bits = [];
    if (lv.kind === "puzzle" && lv.pz) bits.push(`还有 ${lv.pz.run.left} 步`);
    if (lv.kind === "game" && lv.g) {
      bits.push(lv.spec.survive ? `还要守 ${Math.max(0, lv.spec.survive - lv.g.rounds())} 个回合` : `还有 ${Math.max(0, lv.spec.limit - lv.g.yourMoves)} 步`);
      if (lv.g.jq) bits.push(leadText(lv.g.lead()));
      if (lv.g.twoLeft) bits.push("她先走两步");
    }
    return bits;
  }

  function renderActs(r, a1, a2, a3, setBtn, off) {
    if (r?.phase === "level" && lv && lv.state === "ready" && lv.pending !== null && lv.pending !== undefined) {
      setBtn(a1, "就走这步", {});
      setBtn(a2, "换一步", {});
      off(a3);
      return true;
    }
    if (r?.phase === "level" && lv && lv.state === "ready") {
      const g = lv.g;
      const has = (id) => activeCards(r).includes(id);
      if (lv.kind === "game" && has("undo")) setBtn(a1, `悔棋（${g.undoLeft}）`, { disabled: g.undoLeft <= 0 || !!stopThink || !g.log.some((e) => e[0] === "y") });
      else off(a1);
      if (lv.kind === "game" && has("xWarn")) setBtn(a2, "预知", { disabled: g.warnLeft <= 0 || !g.yourTurn });
      else off(a2);
      off(a3);
      return true;
    }
    return false;
  }

  function act(k) {
    if (lv?.pending !== null && lv?.pending !== undefined) {
      if (k === 1) guardGo(true);
      if (k === 2) guardGo(false);
    } else {
      if (k === 1) useUndo();
      if (k === 2) useWarn();
    }
  }

  // ── 画 ─────────────────────────────

  function draw(r) {
    if (r.phase === "tea") return drawCells(Int8Array.from(r.lastBoard.cells), {});
    // 做错的那一下：摆着你那一步、她的应手（showOops）
    const oo = lv.oops;
    if (oo) return drawCells(oo.frames[oo.step], { last: oo.lasts[oo.step], moves: oo.base + 1 + oo.step });
    // 你那一步先摆着、她的还没走（lv.pend）
    const pd = lv.kind === "puzzle" ? lv.pend : null;
    if (pd) return drawCells(pd.cells, { last: pd.last, moves: pd.base + 1 });
    const cells = lv.kind === "puzzle" ? lv.pz.run.cells : lv.g.cells;
    const pos = lv.kind === "puzzle" ? lv.pz.run.pos : lv.g.pos;
    const check = pos.inCheck(pos.side) ? pos.kings[pos.side] : null;
    const sentry = lv.g ? lv.g.sentryAt() : -1;
    // 护短拦着的那一步：起点抬起、落点圈出来
    const pend = lv.pending ?? null;
    const show = [...(sentry >= 0 ? [sentry] : []), ...(pend !== null ? [toOf(pend)] : [])];
    return drawCells(cells, { check, show, numbers: sentry >= 0 ? [{ s: sentry, n: "车" }] : [], selected: pend !== null ? fromOf(pend) : undefined });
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

  // ── 侧边栏「游历」页（这一关的规则） ─────────────────────────────

  function pageLevel(box, r, l, boss) {
    if (lv.kind === "puzzle" && lv.p) {
      const rule = el("p", "pr-rule", "每一步都要将军；不将军、走了以后剩下的步数里杀不到都算错。错两次这一关就输了。");
      // 题怎么证的不占题签的地方：放在规矩上，指上去看得到
      rule.title = `题由求解器证过（连将杀和放开到所有着都证了），带着现在的卡又证了一遍（${lv.p.n} 步杀）。`;
      box.append(rule);
    }
    if (lv.spec.boss) box.append(el("p", "pr-rule", boss?.plain ?? ""));
    if (lv.g?.jq) box.append(el("p", "pr-rule", `她也不知道扣着的是什么：她只按还没露面的子算。${lv.g.jq.dark ? "暗着吃：被吃的暗子不翻，你吃的暗子不算分。" : "被吃的暗子翻开给双方看。"}${lv.g.jq.free[lv.g.you] ? "士象自由：你翻开的士、象哪里都能去。" : ""}`));
    if (lv.g?.sentryAt() >= 0) box.append(el("p", "pr-rule", `藏车：${sqName(lv.g.sentryAt())} 那个兵其实是车，第一次吃子时翻出来（她不知道）。`));
  }

  /** 快照里象棋自己的那几样。 */
  function snap() {
    return {
      game: "xiangqi",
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
      marks,
    };
  }

  return sh.expose({
    get moves() {
      return lv?.g ? lv.g.log.length : 0;
    },
    click(x, y) {
      cursor = null;
      sh.click(x, y);
    },
    // 拖着走：按住自己的子挪到别的格再松手，等于先点它；松手那一下的点击落在目标格上
    down(x, y) {
      const s = view.cellAt(x, y);
      const cells = !lv || lv.state !== "ready" ? null : lv.kind === "puzzle" ? lv.pz?.run.cells : lv.g?.cells;
      grab = s !== null && cells?.[s] && ((cells[s] >> 3) & 1) === RED ? s : null;
      return false;
    },
    up(x, y) {
      if (grab !== null && view.cellAt(x, y) !== grab) selected = grab;
      grab = null;
      return false;
    },
    takeBack() {
      useUndo();
    },
    test: {
      ...sh.testBase,
      /** 走一步（ICCS，h2e2）。 */
      tap: (text) => {
        const m = parseIccs(text);
        if (m < 0 || !lv || lv.state !== "ready") return;
        selected = null;
        tryMove(m);
        ctx.render();
      },
      select: (text) => {
        selected = parseIccs(`${text}${text}`) & 127;
        ctx.render();
      },
      warn: () => useWarn(),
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
        halt();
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
  });
}
