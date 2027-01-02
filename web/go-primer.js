// @ts-check
// 围棋启蒙（docs/primer.md §3、§9）：课表、一课里的题、错了逐级帮、考一道、整套结业题。和象棋启蒙（xiangqi-primer.js）共用一个壳
// （web/primer/view-shell.js：课表、一道题的对错和逐级帮、演示的节拍、上沿、按钮、侧边栏「启蒙」页），这里只留围棋自己的：
// 题怎么摆（9 路盘的一角，只亮那一块 focus）、怎么落子、演示一帧帧摆什么（数子的演示边数边说）、怎么画、落子的动效。
// 判题全在 primer-go.js（规则、战术、go-life），一课怎么往下走在 primer.js；做完一道把你做的那几下报给插件，插件照同一套判法再核一次。
// 第八课那一盘指点局交给 main.js（ctx.startGame），下完插件记这一课学过。

import { createGoBoardView } from "./go-board-view.js";
import * as bank from "./primer-go-bank.js";
import { N, Puzzle, cell as cellOf, cellName, countFrames, countLabels, demoFrames, demoOf, focusOf, gameOf, hintOf, isCountChoice, youOf } from "./primer-go.js";
import { createPrimerShell } from "./primer/view-shell.js";

/**
 * @param {{ canvas: HTMLCanvasElement, listBox: HTMLElement, send(d: unknown): void, render(): void, prefs(): Record<string, unknown>,
 *   startGame(): void, reduced(): boolean }} ctx
 */
export function createGoPrimer(ctx) {
  const view = createGoBoardView(ctx.canvas);
  let hover = null;

  // ── 落子的动效（同对弈那一盘：子夹下来、提子飘进棋罐旁边的数） ──
  // 棋盘那一层看手数多了一手、last、captured 才播。她的应手在题里是和你那一手一起下掉的：先摆你那一手（stage），隔一会儿再摆她的。
  /** 你那一手下完、她还没应时棋盘上那一份：{ cells, moves, last, captured }。 */
  let stage = null;
  let stageT = 0;
  const REPLY_MS = 700;
  function clearStage() {
    clearTimeout(stageT);
    stage = null;
  }

  // ── 输入 ─────────────────────────────

  /** 做着题点了一格：下子题落子（她应的那一手隔一会儿再摆），点点题点点。 */
  function choose(s, q) {
    const puzzle = sh.puzzle;
    view.clearFlash();
    if (q.kind === "move") {
      // 她还没应完（棋盘上还是你那一手）：等她下完
      if (stage) return true;
      const r = puzzle.move(s);
      if (!r.ok) {
        if (r.outside) {
          sh.sayIt(r.why, "plain");
          return true;
        }
        puzzle.reset();
        sh.wrong(r.why, s);
        return true;
      }
      const ms = puzzle.game.moves;
      if (r.reply !== undefined && r.reply >= 0 && ms.length >= 2) {
        // 先摆你这一手（她那一手拿掉、她提的子放回去），隔一会儿再摆她的（动效「关」直接一起摆上）
        const mine = ms[ms.length - 2];
        const hers = ms[ms.length - 1];
        const cells = Int8Array.from(puzzle.cells);
        cells[hers.cell] = 0;
        for (const c of hers.captured ?? []) cells[c] = mine.color;
        stage = { cells, moves: ms.length - 1, last: mine.cell, captured: mine.captured ?? [] };
        clearTimeout(stageT);
        stageT = setTimeout(
          () => {
            stage = null;
            ctx.render();
          },
          ctx.reduced() ? 0 : REPLY_MS,
        );
      }
      if (r.done) sh.right({});
      else if (r.reply !== undefined && r.reply >= 0) sh.sayIt(`她应了 ${cellName(r.reply)}。接着下。`, "plain");
      else sh.sayIt("接着下。", "plain");
      return true;
    }
    if (q.kind === "points") {
      const r = puzzle.pick(s);
      if (r.outside) {
        sh.sayIt(r.why, "plain");
        return true;
      }
      if (r.toggled) {
        sh.sayIt(null);
        return true;
      }
      if (r.ok) sh.right({ picks: [s] });
      else sh.wrong(r.why, s);
      return true;
    }
    return false;
  }

  const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  /** 方向键挪光标（[x, y]）：没有光标时从亮着的那一块的中间起。 */
  function stepCursor(cursor, k) {
    const f = focusOf(sh.p()) ?? [40];
    const mid = f[Math.floor(f.length / 2)];
    const from = cursor ?? [mid % N, Math.floor(mid / N)];
    const [dx, dy] = ARROWS[k];
    return [Math.max(0, Math.min(N - 1, from[0] + dx)), Math.max(0, Math.min(N - 1, from[1] + dy))];
  }

  // ── 演示 ─────────────────────────────

  /** 演示一帧帧摆什么：数子的边数边说；选择题指着答案（null）；下子题一手一手摆（摆上去的半透明、标手数），点的题一个个标。 */
  function frames(q, d) {
    if (d.count) {
      return {
        narrated: countFrames(q).map((f) => ({ cells: f.cells, owner: f.owner, labels: f.numbers, links: [], ghosts: [], say: f.say, hold: f.hold })),
      };
    }
    if (d.choose !== undefined) return null;
    const base = demoFrames(q);
    const start = base[0].cells;
    return base.map((f) => ({
      cells: f.cells,
      labels: f.numbers,
      links: f.links ?? [],
      ghosts: d.demo ? [...f.cells.keys()].filter((i) => f.cells[i] && f.cells[i] !== start[i]) : [],
    }));
  }

  /** 第一课先演示：一颗子的四口气，一口口堵上，堵光了提掉。 */
  function intro(lesson) {
    if (lesson !== "qi") return null;
    const at = cellOf("E5");
    const libs = ["E6", "F5", "E4", "D5"].map(cellOf);
    const board = (n, gone = false) => {
      const c = new Int8Array(N * N);
      if (!gone) c[at] = 2;
      for (const s of libs.slice(0, n)) c[s] = 1;
      return c;
    };
    const f = (cells, hold, say, more = {}) => ({ cells, labels: [], links: [], ghosts: [], hold, say, ...more });
    return [
      f(board(0), 2400, "子下在线的交叉点上，你一手我一手。"),
      f(board(0), 2800, "上下左右挨着的空点，是它的气。这颗白子有四口。", { labels: libs.map((s, k) => ({ s, n: k + 1 })), links: libs.map((to) => ({ from: at, to })) }),
      f(board(1), 700, "黑子一口一口堵上。"),
      f(board(2), 700, null),
      f(board(3), 700, null),
      f(board(4), 1100, null),
      f(board(4, true), 0, "气没了，它就被提掉。"),
    ];
  }

  // ── 画 ─────────────────────────────

  function draw({ q, f, demo, run, puzzle, cursor, live: inPuzzle, marks, area, picked }) {
    const st = demo ? null : stage;
    // 数子的题：死子一直标着（淡、打 ×）；要了提示（或答错一回）以后棋盘上才标出数，先让你自己数
    const countQ = !f && q && isCountChoice(q);
    const deadCells = countQ ? (q.dead ?? []).map(cellOf) : [];
    const counted = countQ && run && run.record.level >= 1 ? countLabels(q) : null;
    const cells = f ? f.cells : st ? st.cells : puzzle ? puzzle.cells : q && q.kind !== "game" ? gameOf(q).cells : new Int8Array(N * N);
    const live = inPuzzle && !demo && !st;
    const lastMv = puzzle && !demo ? puzzle.game.moves.at(-1) : null;
    const last = st ? st.last : (lastMv?.cell ?? -1);
    const ghostOk = live && q?.kind === "move" && hover && puzzle.game.whyIllegal(hover[1] * N + hover[0]) === null;
    view.draw({
      size: N,
      cells,
      moves: demo ? -1 : st ? st.moves : (puzzle?.game.moves.length ?? 0),
      last,
      // 这一手提掉的子：落子停住那一刻一颗颗拿起来飘进棋罐旁边的数（web/feel-capture.js）
      captured: st ? st.captured : (lastMv?.captured ?? []),
      hover: ghostOk ? hover : null,
      ghost: q && q.kind !== "game" ? youOf(q) : 1,
      cursor: live ? cursor : null,
      ko: live && puzzle ? puzzle.game.koCell : null,
      focus: q && q.kind !== "game" ? focusOf(q) : null,
      marks,
      area,
      picked,
      labels: f?.labels ?? counted?.numbers ?? [],
      own: counted?.tint ?? null,
      dead: deadCells,
      links: f?.links ?? [],
      // 数子的演示：已经数到的地（小方块）
      owner: f?.owner ?? null,
      ghosts: f?.ghosts ?? [],
    });
  }

  // ── 测试 ─────────────────────────────

  /** 这一题照正解做对：下子题照演示里你的那几手下（她的应自动下），点的题点上，选择题选上。 */
  function solve(q, d) {
    const puzzle = sh.puzzle;
    if (q.kind === "move") {
      for (const c of d.demo) {
        // 她的应手还在等着摆：直接摆上
        clearStage();
        if (puzzle.done) break;
        if (puzzle.replies.includes(c) && puzzle.game.cells[c]) continue;
        if (puzzle.game.whyIllegal(c) !== null) continue;
        sh.choose(c);
      }
    } else if (d.choose !== undefined) sh.pick(d.choose);
    else if (!q.one) {
      for (const s of d.points) puzzle.pick(s);
      sh.submit();
    } else sh.choose(d.points[0]);
  }

  const sh = createPrimerShell(ctx, {
    game: "go",
    name: "围棋",
    view,
    bank,
    Puzzle,
    hintOf,
    demoOf,
    finalNote: "结业题全对。前七课都算学过了，去下第八课那一盘吧。",
    finalTip: "五道结业题，全对直接去第八课",
    reset: () => (hover = null),
    load: () => {
      clearStage();
      view.clearFlash();
    },
    resetBoard: clearStage,
    onWrong() {},
    trace: (puzzle) => [...puzzle.played],
    options: (q) => (q.kind === "choice" ? q.options : null),
    /** 多选的点点题（点好了按「好了」）。 */
    multi: (q) => q.kind === "points" && !q.one,
    // 数子的题：第一级提示起棋盘上标出数
    hint1: (q, h1) => (isCountChoice(q) ? `${h1}我把数标在棋盘上了。` : h1),
    /** 棋盘上那一行放哪边：题摆在下半边就放上沿，不挡题。 */
    boardSide(q) {
      const f = q && q.kind !== "game" ? focusOf(q) : null;
      if (!f?.length) return "bottom";
      const y = f.reduce((a, s) => a + Math.floor(s / N), 0) / f.length;
      return y > (N - 1) / 2 ? "top" : "bottom";
    },
    choose,
    cellAt(x, y) {
      const c = view.cellAt(x, y);
      return c ? c[1] * N + c[0] : null;
    },
    stepCursor,
    cursorCell: (c) => c[1] * N + c[0],
    escape: () => false,
    frames,
    intro,
    sayInTalk: true,
    draw,
    /** 点一个点（「E5」）。 */
    cellOf,
    sqName: cellName,
    solve,
    snap() {
      const q = sh.p();
      const puzzle = sh.puzzle;
      const demo = sh.demo;
      return {
        area: sh.areaMarks.map(cellName),
        focus: q && q.kind !== "game" ? (focusOf(q) ?? []).length : 0,
        picked: puzzle ? puzzle.picked.map(cellName) : [],
        demo: demo
          ? { k: demo.k, n: demo.frames.length, done: demo.done, labels: (demo.frames[demo.k].labels ?? []).map((g) => `${g.n}:${cellName(g.s)}`) }
          : null,
        board: puzzle ? Array.from(puzzle.cells) : null,
      };
    },
  });

  return sh.expose({
    /** 这一题你执哪一色（main.js 摆棋罐，同棋盘上拿在手上的那颗子）；没在做题回 undefined */
    youColor: () => {
      const q = sh.p();
      return q && q.kind !== "game" ? youOf(q) : undefined;
    },
  });
}
