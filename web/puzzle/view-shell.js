// @ts-check
// 象棋、围棋「残局」的共用壳：一道题的对错和逐级帮、演示的节拍、键盘和点击的公共分发、上沿两行、「下一步」主按钮、盘边按钮、题签那一页。
// 两种棋只传进来自己不同的那部分（钩子）：题怎么说、怎么输入（落子 / 选子走子）、一手以后的盘面、怎么画。
// 做法照五子棋的残局（web/gomoku-puzzle.js）：错了逐级帮（1 说方向、2 标第一手、3 摆一遍），做错的那一下先摆在盘上、点一下才回题面。
// 五子棋那一份还管拿在手上的子、一颗颗摆题，没有并进来。
// 题从插件来（src/puzzle.ts 按难度挑），判题、她怎么应在 solvers/；做完把你走的那几手报给插件，插件照同一套判法重放核一次。
// 题库是构建时证过的，这里不带卡、规则不变，摆上不用再证。

import { levelForErrors } from "../primer.js";
import { nextStepNode, stepKey } from "../next-step.js";
import { herLands } from "../her-lands.js";
import { heardOver, helpSlip, rightSlip, slipNode } from "../slip.js";
import { runGen } from "../journey/view-shell.js";
import { el } from "../journey/ui.js";

const DEMO_MS = 700;
/** 做错时你那一手落下以后，她的应手隔这么久再摆。 */
const OOPS_MS = 420;
/** 你走了以后她至少隔这么久再应（等你那一手落定，web/her-lands.js）。 */
const REPLY_MS = 250;
const ARROWS = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]);

/**
 * @param {{ canvas: HTMLCanvasElement, listBox: HTMLElement, send(d: unknown): void, render(): void, prefs(): any, reduced(): boolean, showPage?(): void }} ctx
 * @param {object} o 各棋的那一半：
 *   game、name（「围棋」）、unit（「手」「步」）、view（棋盘：flashAt、resize、refreshColors、pointOf）；
 *   run(p)：一道题怎么下（solvers 的 MatePuzzleRun / GoPuzzleRun：move 生成器、reset、played、yours、left、cells）；
 *   ask(p)：题面一句；rule(p)：题面底下那一行规矩；goal(p)：上沿写的短目标；hint(p)：第一级提示；point(p)：第二级提示标哪几格；
 *   line(p)：主线（你、她轮着）；after(run, moves)：从现在的盘面接着走这几手以后的盘面（走不了回 null）；
 *   name1(m, cells)：她应的一手怎么说（cells 是她走之前的盘面）；cellOf(m)：一手落在哪一格（脱先回 −1）；done(p)：做完那一句；why(p, run, m, r, cells)：为什么不对（求解器的话上再补的）；
 *   input(cell, run)：做着题点了一格，回要走的那一手（还没点完、换选了一颗子回 null）；clear()：清掉选着的子、悬停；escape()：Esc 先收各棋的；
 *   own(cell, run)、hold(cell)：拖着走用的（这一格是不是你的子、先选上它；不能拖的没有就不接）；
 *   cellAt(x, y)、stepCursor(cursor, key)、boardSide(cell)；draw(st)：画棋盘；move、leave：鼠标在棋盘上挪、离开（没有就不接）。
 * @returns {any}
 */
export function createPuzzleShell(ctx, o) {
  const view = o.view;
  /** 插件给的：{ game, puzzle, level, done, own, total, brk }。 */
  let data = null;
  let p = null;
  let run = null;
  /** wait 等题 · ready 在做 · think 她在应 · done 做完 · none 没有题。 */
  let state = "wait";
  let rec = { errors: 0, level: 0 };
  let say = null;
  let heard = null;
  let heardAt = 0;
  let marks = [];
  let last = -1;
  let cursor = null;
  let paused = false;
  let lastId = null;
  /** { frames: [{ cells, last, n }], k, timer, done } */
  let demo = null;
  /** 做错的那一下：{ frames（你走完、她应完）, k, base }。 */
  let oops = null;
  /** 你那一手先摆着、她的还没落：{ cells, last, base, t0, land }。 */
  let pend = null;
  let stopWork = null;

  const sayIt = (text, tone = "plain") => {
    say = text ? { text, tone, at: Date.now() } : null;
    if (!text) heard = null;
  };
  const inPuzzle = () => state === "ready" && !!run && !run.done && !demo && !oops;

  /** 手上没跑完的都停下：她在算的收回你那一手，算完了在等落的直接落。 */
  function halt() {
    stopWork?.();
    stopWork = null;
    const q = pend;
    if (q?.land) q.land();
    else if (state === "think") {
      pend = null;
      state = "ready";
    }
  }

  function clear() {
    stopWork?.();
    stopWork = null;
    pend = null;
    oops = null;
    stopDemo();
    marks = [];
    last = -1;
    cursor = null;
    o.clear();
  }

  /** 进「残局」：要一道（插件按难度挑）。 */
  function start() {
    clear();
    state = "wait";
    p = null;
    run = null;
    sayIt(null);
    ctx.send({ type: "puzzle-want", game: o.game, ...(lastId ? { avoid: lastId } : {}) });
    ctx.render();
  }

  function setData(v) {
    if (!v || typeof v !== "object") return;
    data = v;
    if (v.puzzle && v.puzzle.id !== p?.id) load(v.puzzle);
    else if (!v.puzzle && !p) state = "none";
    ctx.render();
  }

  function load(puzzle) {
    clear();
    p = puzzle;
    run = o.run(p);
    rec = { errors: 0, level: 0 };
    state = "ready";
    sayIt(null);
    ctx.showPage?.();
  }

  // ── 做题 ─────────────────────────────

  /** 按住的那颗子在哪一格（拖着走）。 */
  let grab = /** @type {number | null} */ (null);

  function tap(cell) {
    if (cell === null || cell === undefined) return false;
    if (demo) {
      if (demo.done) backFromDemo();
      return true;
    }
    // 摆着错的那一下时点棋盘：只回题面，这一下不算
    if (oops) {
      dropOops();
      return true;
    }
    if (!inPuzzle() || paused) return false;
    const m = o.input(cell, run);
    if (m !== null && m !== undefined) go(m);
    return true;
  }

  function go(m) {
    const base = run.played.length;
    const mid = o.after(run, [m]);
    marks = [];
    sayIt(null);
    pend = mid ? { cells: mid, last: m, base, t0: performance.now(), land: null } : null;
    state = "think";
    const before = run;
    stopWork = runGen(run.move(m), (r) => {
      stopWork = null;
      if (run !== before) return;
      settle(m, r ?? { ok: false, key: "unknown", why: `这一路太绕，我一下子算不清。换一${o.unit}试试。` }, base, mid);
      ctx.render();
    });
    ctx.render();
  }

  /** base：走之前盘上几手；mid：你那一手以后的盘面（走不成是 null）。 */
  function settle(m, r, base, mid) {
    const q = pend;
    if (r.ok && r.done) {
      pend = null;
      last = m;
      return right();
    }
    if (r.ok) {
      const land = () => {
        if (pend !== q) return;
        pend = null;
        state = "ready";
        last = r.reply;
        sayIt(`${o.name1(r.reply, mid)}还有 ${run.left} ${o.unit}。`, "plain");
      };
      if (!q || ctx.reduced()) return land();
      q.land = land;
      last = m;
      stopWork = herLands(q.t0, () => {
        stopWork = null;
        land();
        ctx.render();
      }, REPLY_MS);
      return;
    }
    pend = null;
    state = "ready";
    if (r.illegal || r.key === "unknown") {
      sayIt(r.why, "plain");
      if (r.illegal) view.flashAt(o.cellOf(m));
      return;
    }
    // 求解器那边错的一手没走上（局面没动）：先照走过的那几手摆出错的这一下，再整题退回去
    const frames = [mid];
    if (r.refute !== undefined && r.refute !== null && o.cellOf(r.refute) >= 0) frames.push(o.after(run, [m, r.refute]));
    const why = o.why(p, run, m, r, mid);
    run.reset();
    last = -1;
    rec.errors++;
    rec.level = Math.max(rec.level, levelForErrors(rec.errors));
    showLevel(rec.level, why);
    if (rec.errors === 3) ctx.send({ type: "puzzle-stuck", game: o.game, id: p.id });
    if (!demo) showOops({ frames: frames.filter(Boolean), lasts: [m, r.refute], base, k: 0 });
  }

  function showOops(x) {
    if (!x.frames.length) return;
    oops = x;
    if (ctx.reduced()) x.k = x.frames.length - 1;
    else if (x.frames.length > 1)
      setTimeout(() => {
        if (oops !== x) return;
        x.k = 1;
        ctx.render();
      }, OOPS_MS);
  }
  function dropOops() {
    if (!oops) return false;
    oops = null;
    return true;
  }

  function right() {
    state = "done";
    const own = rec.level < 2;
    sayIt(`${o.done(p)}${own ? "" : "下回自己来。"}`, "ok");
    say.slip = rightSlip(rec.errors, say.text);
    ctx.send({ type: "puzzle-done", game: o.game, id: p.id, moves: run.yours.slice(), errors: rec.errors, level: rec.level, skipped: false });
    lastId = p.id;
  }

  function showLevel(level, why) {
    marks = [];
    const lead = why ?? "";
    if (level <= 1) sayIt(`${lead}${o.hint(p)}`, "hint");
    else if (level === 2) {
      marks = o.point(p);
      sayIt(`${lead}${o.pointSay}`, "hint");
    } else {
      sayIt(`${lead}我摆一遍。`, "hint");
      playDemo();
    }
    if (why && say) say.slip = helpSlip(level, say.text);
  }

  function hint() {
    if (state === "think") halt();
    if (state !== "ready" || demo) return;
    oops = null;
    o.clear();
    // 走到一半要提示：回到题面再标（标的是第一手）
    if (run.played.length) {
      run.reset();
      last = -1;
    }
    rec.level = Math.min(3, rec.level + 1);
    showLevel(rec.level, null);
    ctx.render();
  }

  function skip() {
    if (!p || (state !== "ready" && state !== "think")) return;
    ctx.send({ type: "puzzle-done", game: o.game, id: p.id, moves: [], errors: rec.errors, level: 3, skipped: true });
    lastId = p.id;
    start();
  }

  // ── 演示 ─────────────────────────────

  function playDemo() {
    stopDemo();
    const line = o.line(p) ?? [];
    const frames = [{ cells: Int8Array.from(run.cells), last: -1, n: 0 }];
    line.forEach((m, k) => {
      const cells = o.after(run, line.slice(0, k + 1));
      if (cells) frames.push({ cells, last: m, n: k + 1 });
    });
    const d = { frames, line, k: 0, timer: 0, done: false };
    demo = d;
    const end = () => {
      d.timer = 0;
      d.done = true;
      d.k = d.frames.length - 1;
      sayIt("我摆一遍。……你来。", "hint");
      ctx.render();
    };
    if (ctx.reduced()) return end();
    const tick = () => {
      if (demo !== d) return;
      if (d.k >= d.frames.length - 1) return end();
      d.k++;
      ctx.render();
      d.timer = /** @type {any} */ (setTimeout(tick, DEMO_MS));
    };
    d.timer = /** @type {any} */ (setTimeout(tick, DEMO_MS));
  }
  function stopDemo() {
    if (demo?.timer) clearTimeout(demo.timer);
    demo = null;
  }
  function backFromDemo() {
    stopDemo();
    run.reset();
    last = -1;
    sayIt("你来。", "hint");
    ctx.render();
  }

  // ── 键盘 ─────────────────────────────

  function key(e) {
    const k = e.key;
    const yes = k === "Enter" || k === " ";
    if (oops && (yes || k === "Escape")) {
      e.preventDefault();
      dropOops();
      ctx.render();
      return true;
    }
    if (demo && (yes || k === "Escape")) {
      e.preventDefault();
      if (demo.done || k === "Escape") backFromDemo();
      return true;
    }
    if (ARROWS.has(k) && inPuzzle()) {
      e.preventDefault();
      cursor = o.stepCursor(cursor, k);
      return true;
    }
    if (k === "Escape" && inPuzzle() && o.escape()) {
      e.preventDefault();
      return true;
    }
    if (stepKey(e, nextStep(), inPuzzle() && cursor !== null)) return true;
    if (yes && inPuzzle() && cursor !== null) {
      e.preventDefault();
      tap(cursor);
      return true;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    if (k === "h" || k === "H") {
      hint();
      return true;
    }
    if ((k === "n" || k === "N") && state === "done") {
      start();
      return true;
    }
    return false;
  }

  // ── 上沿、按钮、题签 ─────────────────────────────

  function statusText() {
    if (paused) return { text: "已暂停", win: false };
    if (!p) return { text: `残局 · ${o.name}`, win: false };
    if (state === "done") return { text: "残局 · 已完成", win: true };
    return { text: `残局 · ${o.side} · ${o.goal(p)}`, win: false, quiet: true };
  }

  function modeLine() {
    if (!p) return "";
    const lv = `第 ${p.level} 档`;
    if (oops) return `${lv} · 点一下回到题面`;
    return state === "done" ? lv : `${lv} · 还有 ${run.left} ${o.unit}`;
  }

  function nextStep() {
    const at = o.boardSide(last >= 0 ? o.cellOf(last) : -1);
    if (demo) return demo.done ? { label: "回到题上", lead: "演示结束", run: () => backFromDemo(), at } : null;
    if (state === "done") return { label: "下一道 →", lead: rec.level < 2 ? "答对" : "已完成", run: () => start(), at };
    return null;
  }

  function renderActs(a1, a2, a3, setBtn) {
    setBtn(a1, "", { on: false });
    setBtn(a3, "", { on: false });
    if (state === "done") setBtn(a2, "下一道", { primary: true });
    else if (state === "ready" || state === "think") setBtn(a2, "跳过这道", {});
    else setBtn(a2, "", { on: false });
  }

  function act(k) {
    if (k !== 2) return null;
    if (state === "done") start();
    else skip();
    return null;
  }

  function renderPage(box) {
    box.textContent = "";
    box.append(el("div", "e", p ? `残局 · 第 ${p.level} 档` : "残局"));
    if (!p) box.append(el("p", "pr-ask", state === "none" ? "现在没有题。" : "她在挑题……"));
    else {
      // 小标签不显示（下面紧跟着就是题），位置留着：后面几行不往上挪
      const lbl = el("div", "lbl", "这一题");
      lbl.dataset.gone = "";
      lbl.setAttribute("aria-hidden", "true");
      box.append(lbl, el("p", "pr-ask", o.ask(p)), el("p", "pr-rule", o.rule(p)));
      if ((state === "ready" || state === "think") && !demo) {
        const row = el("div", "pr-acts pr-hint");
        const btn = /** @type {HTMLButtonElement} */ (el("button", "chip", "提示"));
        btn.type = "button";
        btn.title = "要一点提示（H）";
        btn.addEventListener("click", hint);
        row.append(btn);
        box.append(row);
      }
      const her = sayText();
      if (her?.slip) box.append(slipNode(her.slip));
      else if (her) {
        const n = el("p", `pr-say ${her.tone ?? ""}`, her.text);
        n.setAttribute("aria-live", "polite");
        box.append(n);
      }
      const st = nextStep();
      if (st) box.append(nextStepNode(st, ctx));
    }
    if (data) box.append(el("p", "note", `做过 ${data.done ?? 0} / ${data.total ?? 0} 道`));
  }

  const sayText = () => (heard && heardAt > (say?.at ?? 0) ? heardOver(say, heard) : say);

  // ── 画 ─────────────────────────────

  function drawBoard() {
    ctx.listBox.hidden = true;
    ctx.canvas.hidden = false;
    const live = inPuzzle() && !paused;
    if (demo) {
      const f = demo.frames[demo.k];
      // 演示另记一套手数，和题上的错开：切过去、切回来直接摆上，中间一手一手播
      return o.draw({ p, run, cells: f.cells, last: f.last, moves: 1e6 + f.n, marks: [], live: false, cursor: null, list: demo.line.slice(0, f.n) });
    }
    if (oops) {
      const k = oops.k;
      return o.draw({ p, run, cells: oops.frames[k], last: oops.lasts[k], moves: oops.base + 1 + k, marks: [], live: false, cursor: null, strike: k === oops.frames.length - 1 ? oops.lasts[0] : null });
    }
    if (pend) return o.draw({ p, run, cells: pend.cells, last: pend.last, moves: pend.base + 1, marks: [], live: false, cursor: null });
    return o.draw({ p, run, cells: run ? run.cells : null, last, moves: run ? run.played.length : -1, marks, live, cursor: live ? cursor : null });
  }

  return {
    start,
    setData,
    hear(text) {
      if (!text) return;
      heard = text;
      heardAt = Date.now();
    },
    sayText,
    renderPage,
    get started() {
      return true;
    },
    get over() {
      return false;
    },
    get thinking() {
      return state === "think" || (!!demo && !demo.done);
    },
    get moves() {
      return run ? run.played.length : 0;
    },
    get listMode() {
      return false;
    },
    get data() {
      return data;
    },
    youColor: () => 1,
    statusText,
    modeLine,
    renderActs,
    nextStep,
    act,
    seal: () => "",
    drawBoard,
    renderPanel(box) {
      box.textContent = "";
      box.hidden = true;
    },
    click(x, y) {
      cursor = null;
      tap(o.cellAt(x, y));
      ctx.render();
    },
    // 拖着走（象棋）：按住自己的子挪到别的格再松手，等于先点它；松手那一下的点击落在目标格上
    down: (x, y) => {
      const c = o.cellAt(x, y);
      grab = c !== null && inPuzzle() && !paused && !oops && !demo && o.own?.(c, run) ? c : null;
      return false;
    },
    move: (x, y) => o.move?.(x, y, inPuzzle()) ?? false,
    up: (x, y) => {
      const from = grab;
      grab = null;
      if (from !== null && o.cellAt(x, y) !== from) o.hold?.(from);
      return false;
    },
    leave: () => o.leave?.() ?? false,
    key,
    takeBack() {},
    pause() {
      paused = true;
    },
    resume() {
      paused = false;
    },
    stop() {
      halt();
      if (demo) backFromDemo();
      oops = null;
      o.clear();
      view.stop?.();
    },
    inProgress: () => false,
    /** 手上有一道题（在做或者刚做完）：玩法签走开再回来接着这一道。 */
    held: () => !!p && (state === "ready" || state === "done"),
    resize: (px) => view.resize(px),
    refreshColors: () => view.refreshColors?.(),
    pointOf: (s) => view.pointOf(s),
    test: {
      tap(cell) {
        tap(cell);
        ctx.render();
      },
      hint,
      skip,
      next: start,
      /** 走一手（同步判完，截图、测试用）。 */
      play(m) {
        if (!inPuzzle()) return;
        const base = run.played.length;
        const mid = o.after(run, [m]);
        settle(m, run.play(m), base, mid);
        halt();
        ctx.render();
      },
      solve() {
        const line = o.line(p) ?? [];
        for (let k = 0; k < line.length && inPuzzle(); k += 2) this.play(line[k]);
      },
      finishDemo() {
        if (!demo || demo.done) return;
        clearTimeout(demo.timer);
        demo.timer = 0;
        demo.k = demo.frames.length - 1;
        demo.done = true;
        sayIt("我摆一遍。……你来。", "hint");
        ctx.render();
      },
    },
    snapshot: () => ({
      mode: "puzzle",
      game: o.game,
      phase: state === "ready" ? "puzzle" : state,
      state,
      id: p?.id ?? null,
      n: p?.n ?? null,
      level: rec.level,
      errors: rec.errors,
      left: run?.left ?? null,
      ask: p ? o.ask(p) : null,
      say: sayText()?.text ?? null,
      marks: marks.slice(),
      line: p ? o.line(p) : null,
      played: run ? run.played.slice() : [],
      cells: run ? Array.from(run.cells) : [],
      oops: oops ? { k: oops.k, n: oops.frames.length } : null,
      demo: demo ? { k: demo.k, n: demo.frames.length, done: demo.done } : null,
    }),
  };
}
