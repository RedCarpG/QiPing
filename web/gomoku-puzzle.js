// @ts-check
// 五子棋「残局」（docs/board-games/journey-design.md §4.2、plan-done.md §9 R1）：限手取胜——给一个局面，你在 N 手内连五，她每一步按最顽强的挡。
// 照启蒙那一套（web/xiangqi-primer.js）：main.js 把它当成「下五子棋时那一套」的另一种（alt()），侧边栏「残局」页是题面和她的话；
// 错了逐级帮（primer.js 的 levelForErrors：1 说方向 + 为什么不对、2 标点、3 演示），判题、她怎么应全在 solvers/gomoku.js。
// 题从插件来（src/puzzle.ts 按难度挑）；摆上之前在页面里再证一次（分片跑，≤ 200 ms，节点上限 PAGE_NODES），证不过换一道。
// 做完把你下的那几手报给插件，插件照同一套判法重放核一次。不做闲置动画：演示一手 0.5 秒，减少动态效果时一次摆好、标手数。

import { levelForErrors } from "./primer.js";
import { BLACK, PuzzleRun, cellOf, mainLine, nameOf, solverOf, verifyGen } from "./solvers/gomoku.js";
import { SIZE, fiveThrough } from "./gomoku-rules.js";
import { nextStepNode, stepKey } from "./next-step.js";
import { sliceBudget } from "./think.js";
import { herLands } from "./her-lands.js";
import { heardOver, helpSlip, rightSlip, slipNode } from "./slip.js";

/** 页面里再证一道题的节点上限（bench/gen-puzzles.mjs 生成时就挑这个以内的）。 */
export const PAGE_NODES = 6000;
const DEMO_MS = 500;
/** 你落下以后她至少隔这么久再落；你那颗还在落就等它落定（web/her-lands.js）。两颗各播各的落下，不在同一帧一起出现。 */
export const REPLY_MIN_MS = 250;
const SLICE_MS = 10;

const AREA = (i) => {
  const x = i % SIZE;
  const y = Math.floor(i / SIZE);
  const h = x < 5 ? "左" : x > 9 ? "右" : "";
  const v = y < 5 ? "上" : y > 9 ? "下" : "";
  return v + h ? `${v}${h}那一片` : "中间那一片";
};

/**
 * @param {{ canvas: HTMLCanvasElement, listBox: HTMLElement, view: any, send(d: unknown): void, render(): void, reduced(): boolean, showPage?(): void, floatAt?(): any }} ctx
 */
export function createGomokuPuzzle(ctx) {
  const view = ctx.view;
  /** 插件给的：{ puzzle, level, done, own, total, by }。 */
  let data = null;
  let p = null; // 这一道题（题库的一行）
  let run = null; // PuzzleRun
  let state = "wait"; // wait 等题 · check 再证 · ready 在做 · done 做完 · bad 证不过
  let rec = null; // { errors, level, demo }
  let say = null;
  let heard = null;
  let heardAt = 0;
  let marks = [];
  let ring = null;
  let demo = null; // { frames, k, timer, done }
  let paused = false;
  let cursor = null;
  /** 鼠标在哪个交叉点（[x, y]）：拿着的子吸在这里。 */
  let hover = null;
  let checkMs = 0;
  let checkNodes = 0;
  let stopCheck = null;
  let brk = false;
  let last = null;
  let lastId = null;
  /**
   * 做错了（照游历的残局）：盘上先摆着你错的那一手（朱笔划掉）、她连成的那五个（你没挡她的冲四时），
   * 停着等你点一下棋盘、回车、空格或 Esc 才回题面；她那一句提示照旧。以前一错马上退回题面，只圈一个点。
   * { cells, mine, her, line }；看演示时不摆。
   */
  let oops = null;
  let stopOops = null;
  /** 你这一手落下了、她那一手还没摆上：{ cell, text, stop }；这时盘上不画她那颗，也不让你下。 */
  let pend = null;
  /** 换了一道（下一道、跳过）：上一道的子收回罐里，这一道摆上来的时候一颗颗摆（drawBoard 里画上以后再交给棋盘）。 */
  let layNext = false;

  const sayIt = (text, tone = "plain") => (say = text ? { text, tone, at: Date.now() } : null);

  function setData(v) {
    if (!v || typeof v !== "object") return;
    data = v;
    if (v.puzzle && v.puzzle.id !== p?.id) load(v.puzzle, !!v.brk);
    ctx.render();
  }

  /** 进「残局」：要一道（插件按难度挑）。brk：休息提醒开的（只出简单的）。 */
  function start(by) {
    brk = by === "break" || by === true;
    layNext = false;
    dropReply();
    stopDemo();
    oops = null;
    state = "wait";
    p = null;
    run = null;
    sayIt(null);
    // 要下一道之前，上一道她说的那一句（插件来的）也不再挂着
    heard = null;
    ctx.send({ type: "puzzle-want", brk, ...(lastId ? { avoid: lastId } : {}) });
    ctx.render();
  }

  /** 摆一道题：先在页面里再证一次（分片），过了才让你下。 */
  function load(puzzle, isBreak) {
    dropReply();
    stopDemo();
    oops = null;
    stopCheck?.();
    p = puzzle;
    brk = isBreak || brk;
    run = null;
    rec = { errors: 0, level: 0, demo: false };
    marks = [];
    ring = null;
    last = null;
    cursor = null;
    state = "check";
    sayIt(null);
    const t0 = performance.now();
    let solver;
    let gen;
    try {
      solver = solverOf(p, { nodeLimit: PAGE_NODES });
      gen = verifyGen(p, solver);
    } catch {
      return bad("摆不出来");
    }
    let stopped = false;
    stopCheck = () => (stopped = true);
    const tick = () => {
      if (stopped) return;
      const more = sliceBudget(SLICE_MS);
      try {
        while (more()) {
          const r = gen.next();
          if (r.done) {
            stopCheck = null;
            checkMs = Math.round(performance.now() - t0);
            checkNodes = solver.nodes;
            if (!r.value.ok) return bad(r.value.problems[0] ?? "证不过");
            run = new PuzzleRun(p, { solver });
            // 判你每一手时可以多算一些（只在你下了以后算一下）
            solver.nodeLimit = solver.nodes + 200_000;
            state = "ready";
            ctx.send({ type: "puzzle-checked", id: p.id, ms: checkMs, nodes: checkNodes });
            ctx.render();
            return;
          }
        }
      } catch {
        stopCheck = null;
        return bad("节点超了");
      }
      setTimeout(tick, 0);
    };
    setTimeout(tick, 0);
    ctx.showPage?.();
  }

  function bad(why) {
    state = "bad";
    ctx.send({ type: "puzzle-bad", id: p?.id ?? null, why });
    lastId = p?.id ?? lastId;
    ctx.send({ type: "puzzle-want", brk, avoid: p?.id ?? null });
    ctx.render();
  }

  // ── 做题 ─────────────────────────────

  const youColor = () => (p?.turn === "w" ? 2 : 1);
  const colorName = () => (p?.turn === "w" ? "白" : "黑");
  const inPuzzle = () => state === "ready" && !!run && !run.done && !demo && !pend;

  /** 她那一手马上摆上（要提示、看演示时不等）。 */
  function settleReply() {
    if (!pend) return;
    pend.stop();
    last = pend.cell;
    sayIt(pend.text, "plain");
    pend = null;
  }
  /** 换题、跳过、收起：她那一手不用再摆。 */
  function dropReply() {
    pend?.stop();
    pend = null;
  }

  function choose(i) {
    if (i === null || i === undefined) return false;
    if (demo) {
      if (demo.done) backFromDemo();
      return true;
    }
    if (oops) {
      // 摆着错的那一手时点棋盘：只回题面，这一下不算落子
      oops = null;
      return true;
    }
    // 她还没应：这一下不算
    if (pend) return true;
    if (!inPuzzle()) return false;
    const before = Int8Array.from(run.cells);
    const r = run.move(i);
    if (!r.ok) {
      if (r.illegal && !r.at) {
        sayIt(r.why, "plain");
        return true;
      }
      const res = wrong(r.why, r.at ?? i);
      // 停着等你点：怎么回去写在上沿第二格（modeLine）；她那一句本来就长，不往后加
      if (!demo) showOops(oopsOf(before, i, r));
      return res;
    }
    last = r.reply ?? i;
    marks = [];
    ring = null;
    if (r.done) return right();
    const left = run.left;
    const text = r.reply !== undefined ? `她挡在 ${nameOf(r.reply)}。还有 ${left} 手。` : `还有 ${left} 手。`;
    // 你那颗先落下，隔一会儿她的再落（同一帧一起摆上，棋盘只认得出最后那一颗、只播她的）
    if (r.reply !== undefined && !ctx.reduced()) {
      last = i;
      const q = { cell: r.reply, text, stop: () => {} };
      pend = q;
      q.stop = herLands(performance.now(), () => {
        if (pend !== q) return;
        settleReply();
        ctx.render();
      }, REPLY_MIN_MS);
      return true;
    }
    sayIt(text, "plain");
    return true;
  }

  function right() {
    state = "done";
    const own = rec.level < 2;
    sayIt(own ? (rec.errors ? "对了。" : "一手不差。") : "对了。下回自己来。", "ok");
    say.slip = rightSlip(rec.errors, say.text);
    ctx.send({ type: "puzzle-done", id: p.id, moves: run.yours.slice(), errors: rec.errors, level: rec.level, skipped: false });
    lastId = p.id;
    ctx.render();
    return true;
  }

  /** 错了：退回题面、那一点圈一下、她说为什么；第 2 次标第一手；第 3 次演示（再让你下）。 */
  function wrong(why, at) {
    rec.errors++;
    run.reset();
    last = null;
    ring = at ?? null;
    const level = Math.max(rec.level, levelForErrors(rec.errors));
    rec.level = level;
    showLevel(level, why);
    if (rec.errors === 3) ctx.send({ type: "puzzle-stuck", id: p.id });
    return true;
  }

  /** 错的那一步摆出来的样子：你那一手；她有冲四你没挡的，她那一手和连成的五个。 */
  function oopsOf(before, i, r) {
    const you = youColor();
    const her = you === 1 ? 2 : 1;
    const cells = Int8Array.from(before);
    cells[i] = you;
    let at = null;
    let line = null;
    if (r.key === "ignored" && r.at !== undefined && r.at !== i && !cells[r.at]) {
      at = r.at;
      cells[at] = her;
      line = fiveThrough(cells, at % SIZE, Math.floor(at / SIZE), her);
    }
    return { cells, mine: i, her: at, line, step: 1 };
  }

  /** 摆出错的那一步：你那颗先落下（step 0），隔一会儿她连成的那一手和朱笔划掉再出来（step 1）。 */
  function showOops(o) {
    stopOops?.();
    oops = o;
    if (ctx.reduced()) return;
    o.step = 0;
    stopOops = herLands(performance.now(), () => {
      if (oops !== o) return;
      o.step = 1;
      ctx.render();
    }, REPLY_MIN_MS);
  }

  function firstKind() {
    const s = run.solver;
    return s.kindOf(cellOf(p.first), p.n);
  }

  /** 第一级：方向（先冲四还是先做活三、在哪一片）。 */
  function hint1() {
    const f = cellOf(p.first);
    const k = firstKind();
    const how = p.kind === "vcf" ? "一直冲四，挡完还能接着冲的那一手" : k === "three" ? "先做一个活三逼她，再接着冲" : "先冲四，挡完再做活三";
    return `${how}。看${AREA(f)}。`;
  }

  function showLevel(level, why) {
    if (level <= 1) {
      marks = [];
      sayIt(why ? `${why}${/[。？！]$/.test(why) ? "" : "。"}${hint1()}` : hint1(), "hint");
    } else if (level === 2) {
      marks = [cellOf(p.first)];
      sayIt(`${why ?? ""}从这里下。`, "hint");
    } else {
      marks = [];
      rec.demo = true;
      sayIt(`${why ?? ""}我摆一遍。`, "hint");
      playDemo();
    }
    // 做错了（不是点的「提示」）：这一句换成小笺，小印是帮到第几步
    if (why && say) say.slip = helpSlip(level, say.text);
    ctx.render();
  }

  function hint() {
    settleReply();
    if (!inPuzzle()) return;
    oops = null;
    // 下到一半要提示：回到题面再标（标的是第一手）
    if (run.played.length) {
      run.reset();
      last = null;
    }
    rec.level = Math.min(3, rec.level + 1);
    showLevel(rec.level, null);
  }

  function skip() {
    if (state !== "ready" && state !== "check") return;
    dropReply();
    stopDemo();
    stopCheck?.();
    if (p) ctx.send({ type: "puzzle-done", id: p.id, moves: [], errors: rec?.errors ?? 0, level: 3, skipped: true });
    lastId = p?.id ?? null;
    relay();
  }

  function next() {
    stopDemo();
    relay();
  }

  /** 换一道：盘上的子先收回罐里（盘这时已经空了），下一道的子到了再摆上来。 */
  function relay() {
    const old = run ? Array.from(run.cells) : p ? Array.from(safeCells()) : [];
    oops = null;
    start(brk);
    layNext = true;
    if (old.some((v) => v === 1 || v === 2)) ctx.view.sweep?.(old);
  }

  // ── 演示 ─────────────────────────────

  function playDemo() {
    dropReply();
    stopDemo();
    oops = null;
    const line = mainLine(p, run.solver) ?? (p.line ? p.line.split(" ").map(cellOf) : []);
    run.reset();
    const base = Int8Array.from(run.cells);
    const frames = [{ cells: base, list: [] }];
    const you = youColor();
    const her = you === 1 ? 2 : 1;
    let cells = base;
    line.forEach((m, k) => {
      cells = Int8Array.from(cells);
      cells[m] = k % 2 === 0 ? you : her;
      frames.push({ cells, list: line.slice(0, k + 1) });
    });
    demo = { frames, k: 0, timer: 0, done: false };
    if (ctx.reduced()) {
      demo.k = frames.length - 1;
      demo.done = true;
      sayIt("我摆一遍。……你来。", "hint");
      ctx.render();
      return;
    }
    const tick = () => {
      if (!demo) return;
      if (demo.k < demo.frames.length - 1) {
        demo.k++;
        ctx.render();
        demo.timer = setTimeout(tick, DEMO_MS);
      } else {
        demo.done = true;
        demo.timer = 0;
        sayIt("我摆一遍。……你来。", "hint");
        ctx.render();
      }
    };
    demo.timer = setTimeout(tick, DEMO_MS);
  }

  function stopDemo() {
    if (demo?.timer) clearTimeout(demo.timer);
    demo = null;
  }

  function backFromDemo() {
    stopDemo();
    run?.reset();
    last = null;
    ring = null;
    sayIt("你来。", "hint");
    ctx.render();
  }

  // ── 输入 ─────────────────────────────

  function click(x, y) {
    cursor = null;
    // view.cellAt 回 [x, y]（或 null），choose 要格子的序号
    const c = view.cellAt(x, y);
    choose(c ? c[1] * SIZE + c[0] : null);
    ctx.render();
  }

  function key(e) {
    const k = e.key;
    if (oops && (k === "Enter" || k === " " || k === "Escape")) {
      e.preventDefault();
      oops = null;
      ctx.render();
      return true;
    }
    if (demo && (k === "Enter" || k === " " || k === "Escape")) {
      e.preventDefault();
      if (demo.done || k === "Escape") backFromDemo();
      return true;
    }
    const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (ARROWS[k] && inPuzzle()) {
      e.preventDefault();
      const from = cursor ?? 112;
      const [dx, dy] = ARROWS[k];
      const x = Math.max(0, Math.min(SIZE - 1, (from % SIZE) + dx));
      const y = Math.max(0, Math.min(SIZE - 1, Math.floor(from / SIZE) + dy));
      cursor = y * SIZE + x;
      return true;
    }
    // 回车 = 主按钮（下一道）；做题时回车还是下子
    if (stepKey(e, nextStep(), inPuzzle() && cursor !== null)) return true;
    if ((k === "Enter" || k === " ") && inPuzzle() && cursor !== null) {
      e.preventDefault();
      choose(cursor);
      return true;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    if (k === "h" || k === "H") {
      hint();
      return true;
    }
    if (k === "n" || k === "N") {
      if (state === "done") next();
      return true;
    }
    return false;
  }

  // ── 上沿、按钮 ─────────────────────────────

  function statusText() {
    if (paused) return { text: "暂停了", win: false };
    if (!p || state === "wait") return { text: "残局 · 五子棋", win: false };
    if (state === "check") return { text: "残局 · 摆题", win: false };
    if (state === "done") return { text: `残局 · 做完了`, win: true };
    // 做着题时上沿左边不写（侧栏标题、题面都写着），读屏照旧念；右边「第 2 档 · 还有 3 手」照写
    return { text: `残局 · 你执${colorName()} · ${p.n} 手内连五`, win: false, quiet: true };
  }

  function modeLine() {
    if (!p) return "";
    const lv = `第 ${p.level} 档`;
    if (oops) return `${lv} · 点一下回到题面`;
    if (state === "ready" && run) return `${lv} · 还有 ${run.left} 手`;
    return lv;
  }

  /** 「下一步」主按钮（web/next-step.js，和启蒙同一个）：做完了「下一道 →」，看完演示「回到题上」；题还在做时没有。 */
  function nextStep() {
    const at = boardSide();
    if (demo) return demo.done ? { label: "回到题上", lead: "摆完了", run: () => backFromDemo(), at } : null;
    if (state === "done") return { label: "下一道 →", lead: rec && rec.level < 2 ? "做对了" : "做完了", run: () => next(), at };
    return null;
  }

  /** 棋盘上那一行放哪边：最后一手（连成五的那一手）在下半边就放上沿。 */
  function boardSide() {
    const s = run?.yours.at(-1) ?? last;
    if (s === null || s === undefined) return "bottom";
    return Math.floor(s / SIZE) > (SIZE - 1) / 2 ? "top" : "bottom";
  }

  function renderActs(a1, a2, a3, setBtn) {
    if (state === "done") {
      setBtn(a1, "", { on: false });
      setBtn(a2, "下一道", { primary: true });
      setBtn(a3, "", { on: false });
      return;
    }
    if (state !== "ready") {
      setBtn(a1, "", { on: false });
      setBtn(a2, "", { on: false });
      setBtn(a3, "", { on: false });
      return;
    }
    // 「提示」挪进题签（题目下面）；盘边这一格空着
    setBtn(a1, "", { on: false });
    setBtn(a2, "跳过这道", {}); // 没做完就换（以前叫「换一道」，和做完的「下一道」分不开）
    setBtn(a3, "", { on: false });
  }

  function act(k) {
    if (state === "done" && k === 2) next();
    else if (state === "ready") {
      if (k === 1) hint();
      if (k === 2) skip();
    }
    ctx.render();
    return null;
  }

  // ── 画 ─────────────────────────────

  function drawBoard() {
    ctx.listBox.hidden = true;
    ctx.canvas.hidden = false;
    const f = demo ? demo.frames[demo.k] : null;
    if (oops && !f) {
      // 照对局落下（moves 是盘上几颗子）：先你那颗，再她那颗；回题面时子少了，没播完的收掉
      const first = oops.step === 0;
      const cells = first && oops.her !== null ? Int8Array.from(oops.cells, (c, k) => (k === oops.her ? 0 : c)) : oops.cells;
      view.draw({
        cells,
        moves: stonesOf(cells),
        ghost: youColor(),
        last: first ? oops.mine : (oops.her ?? oops.mine),
        strike: first ? null : oops.mine,
        line: first ? null : oops.line,
        hints: [],
        threats: [],
      });
      return;
    }
    let cells = f ? f.cells : run ? run.cells : p ? safeCells() : new Int8Array(SIZE * SIZE);
    // 她那一手还没摆上：先不画
    if (!f && pend) cells = Int8Array.from(cells, (c, k) => (k === pend.cell ? 0 : c));
    // 和游历一样：做题时鼠标上拿着一颗你的子、吸在鼠标下的空点；你、她的每一手照对局落下。
    // 看演示（带手数的那几帧）不播
    const hold = inPuzzle() && !paused;
    view.draw({
      cells,
      moves: f ? -1 : stonesOf(cells),
      ghost: youColor(),
      hand: hold ? (hover ? hover[1] * SIZE + hover[0] : cursor) : null,
      free: hold && cursor === null ? (ctx.floatAt?.() ?? null) : null,
      last: f ? (f.list.at(-1) ?? undefined) : (last ?? undefined),
      // 做完了：连成的那五个描出来
      line: !f && state === "done" && run?.yours.length ? fiveThrough(cells, run.yours.at(-1) % SIZE, Math.floor(run.yours.at(-1) / SIZE), youColor()) : null,
      numbers: !!f,
      moveList: f ? f.list : undefined,
      ring: !f && ring !== null && cells[ring] ? ring : null,
      hints: f ? [] : marks,
      // 错在一个空点上（她挡的那一点、该挡没挡的那一点）：淡朱的点
      threats: !f && ring !== null && !cells[ring] ? [ring] : [],
      cursor: inPuzzle() && cursor !== null ? [cursor % SIZE, Math.floor(cursor / SIZE)] : null,
    });
    // 换了一道、这一道的子刚画上：交给棋盘一颗颗摆（摆好之前那几格不画）
    if (layNext && p && !f && stonesOf(cells)) {
      layNext = false;
      view.lay?.(cells);
    }
  }

  function stonesOf(cells) {
    let n = 0;
    for (const c of cells) if (c === 1 || c === 2) n++;
    return n;
  }

  function safeCells() {
    try {
      return solverOf(p).cells;
    } catch {
      return new Int8Array(SIZE * SIZE);
    }
  }

  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };

  /** 侧边栏「残局」页：题面、她的话、做过几道。 */
  function renderPage(box) {
    box.textContent = "";
    box.append(el("div", "e", p ? `残局 · 第 ${p.level} 档` : "残局"));
    if (!p || state === "wait") {
      box.append(el("p", "pr-ask", "她在挑题……"));
    } else if (state === "check") {
      box.append(el("p", "pr-ask", "她在摆题……"));
    } else {
      // 「这一题」小标签不显示（下面紧跟着就是题），位置留着：后面几行不往上挪
      const lbl = el("div", "lbl", "这一题");
      lbl.dataset.gone = "";
      lbl.setAttribute("aria-hidden", "true");
      box.append(lbl);
      box.append(el("p", "pr-ask", `你执${colorName()}，${p.n} 手内连五。`));
      box.append(el("p", "pr-rule", p.kind === "vcf" ? "每一手都要冲四。她每一步都挑最难缠的挡法。" : "每一手都要逼她：冲四或者做活三。她每一步都挑最难缠的挡法。"));
      // 「提示」在题目下面（以前在盘边那一排）；H 键照旧
      if (state === "ready" && !demo) {
        const row = el("div", "pr-acts pr-hint");
        const btn = el("button", "chip", "提示");
        btn.type = "button";
        btn.title = "要一点提示（H）";
        btn.addEventListener("click", () => (hint(), ctx.render()));
        row.append(btn);
        box.append(row);
      }
      const her = sayText();
      // 做错了：她那一句是一张小笺（web/slip.js）
      if (her?.slip) box.append(slipNode(her.slip));
      else if (her) {
        const n = el("p", `pr-say ${her.tone ?? ""}`, her.text);
        n.setAttribute("aria-live", "polite");
        box.append(n);
      }
      // 下一步（下一道 · 回到题上）：在她的话正下方
      const st = nextStep();
      if (st) box.append(nextStepNode(st, ctx));
    }
    if (data) box.append(el("p", "note", `做过 ${data.done ?? 0} / ${data.total ?? 0} 道${brk ? " · 休息时只出简单的" : ""}`));
  }

  function sayText() {
    if (heard && heardAt > (say?.at ?? 0)) return heardOver(say, heard);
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
    hear,
    sayText,
    renderPage,
    get started() {
      return true;
    },
    get over() {
      return false;
    },
    get thinking() {
      return state === "check" || (!!demo && !demo.done);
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
    get brk() {
      return brk;
    },
    /** 这一题你执哪一色（main.js 摆棋罐：你的那只在右下角） */
    youColor,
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
    click,
    down: () => false,
    /** 鼠标在棋盘上挪：记下在哪个交叉点（回 true 要重画）。 */
    move(x, y) {
      const c = view.cellAt(x, y);
      if (String(c) === String(hover)) return false;
      hover = c;
      if (c) cursor = null;
      return true;
    },
    up: () => false,
    leave() {
      const had = hover !== null;
      hover = null;
      return had;
    },
    /** 子一直拿在手上（main.js 的 floatNow）：下不了的地方子跟着光标。 */
    float: (p) => view.float(inPuzzle() && !paused && cursor === null ? p : null),
    key,
    takeBack() {},
    pause() {
      paused = true;
    },
    resume() {
      paused = false;
    },
    stop() {
      dropReply();
      stopDemo();
      stopCheck?.();
    },
    inProgress: () => false,
    /** 手上有一道题（在做或者刚做完，不是休息提醒那种）：玩法签走开再回来接着这一道。 */
    held: () => !!p && !brk && (state === "ready" || state === "done"),
    resize: (px) => view.resize(px),
    refreshColors: () => view.refreshColors?.(),
    pointOf: (s) => view.pointOf(s),
    test: {
      tap: (name) => {
        choose(cellOf(name));
        ctx.render();
      },
      hint,
      next,
      skip,
      finishDemo() {
        if (!demo) return;
        if (demo.timer) clearTimeout(demo.timer);
        demo.k = demo.frames.length - 1;
        demo.done = true;
        demo.timer = 0;
        sayIt("我摆一遍。……你来。", "hint");
        ctx.render();
      },
      /** 照主线做对（截图用）。 */
      solveForTest() {
        if (!inPuzzle()) return;
        // 题库里的题都证得出主线
        const line = /** @type {number[]} */ (mainLine(p, run.solver));
        for (let k = 0; k < line.length && !run.done; k += 2) choose(line[k]);
        ctx.render();
      },
    },
    snapshot: () => ({
      mode: "puzzle",
      phase: state === "ready" ? "puzzle" : state,
      ask: p && state === "ready" ? `你执${colorName()}，${p.n} 手内连五。` : null,
      state,
      id: p?.id ?? null,
      n: p?.n ?? null,
      kind: p?.kind ?? null,
      turn: p?.turn ?? null,
      first: p?.first ?? null,
      left: run?.left ?? null,
      say: sayText()?.text ?? null,
      marks: marks.map(nameOf),
      ring: ring === null ? null : nameOf(ring),
      played: run ? run.played.map(nameOf) : [],
      demo: demo ? { k: demo.k, n: demo.frames.length, done: demo.done, list: demo.frames[demo.k].list.map(nameOf) } : null,
      errors: rec?.errors ?? 0,
      level: rec?.level ?? 0,
      checkMs,
      checkNodes,
      brk,
    }),
  };
}

export { BLACK };
