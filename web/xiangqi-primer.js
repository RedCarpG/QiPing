// @ts-check
// 象棋启蒙（docs/primer.md §4、§9）：课表、一课里的题、错了逐级帮、考一道、整套结业题。和围棋启蒙（go-primer.js）共用一个壳
// （web/primer/view-shell.js：课表、一道题的对错和逐级帮、演示的节拍、上沿、按钮、侧边栏「启蒙」页），这里只留象棋自己的：
// 题怎么摆、怎么走子（先选子再点落点）、演示一帧帧摆什么（一步步走、点出能走的点）、怎么画、走子的动效。
// 判题全在 primer-xq.js（规则、引擎），一课怎么往下走在 primer.js；做完一道把你做的那几下报给插件，插件照同一套判法再核一次。
// 第十课那一盘指点局交给 main.js（ctx.startGame），下完插件记这一课学过。

import { createXiangqiBoardView } from "./xiangqi-board-view.js";
import * as bank from "./primer-xq-bank.js";
import { Puzzle, demoOf, fenOf, hintOf, options, sqName } from "./primer-xq.js";
import { createPrimerShell } from "./primer/view-shell.js";
import { BLACK, Game, RED, colorOf, fromOf, moveOf, toOf } from "./xiangqi-rules.js";

/** 格子名（「e4」）→ 格。 */
const sqOf = (n) => n.charCodeAt(0) - 97 + Number(n.slice(1)) * 9;

/**
 * @param {{ canvas: HTMLCanvasElement, listBox: HTMLElement, send(d: unknown): void, render(): void, prefs(): Record<string, unknown>,
 *   startGame(): void, reduced(): boolean }} ctx
 */
export function createXqPrimer(ctx) {
  const view = createXiangqiBoardView(ctx.canvas);
  let selected = null;

  // ── 走子的动效（同对弈那一盘：拿起、划弧、落下，吃子震碎，将军按将军的那颗子播） ──
  // 棋盘那一层看 moves 加一、last、check 才播。她的应手在题里是和你那一步一起走掉的：先摆你那一步（stage），隔一会儿再摆她的。
  /** 局面一共走了几手（只给棋盘看；换题、退回去跳一大截，棋盘就直接摆上不播）。 */
  let seq = 0;
  let lastMv = -1;
  /** 你那一步走完、她还没应时棋盘上那一份：{ pos, last }。 */
  let stage = null;
  let stageT = 0;
  const REPLY_MS = 700;
  /** 这个局面里被将着的那个将 / 帅（没有回 null）。 */
  const checkOf = (pos) => (pos.inCheck(BLACK) ? pos.kings[BLACK] : pos.inCheck(RED) ? pos.kings[RED] : null);
  /** 她的应手不等了，直接摆上（测试、截图用）。 */
  function settleStage() {
    clearTimeout(stageT);
    stage = null;
    seq++;
    lastMv = -1;
  }
  function jumpBoard() {
    clearTimeout(stageT);
    stage = null;
    seq += 10;
    lastMv = -1;
  }

  // ── 输入 ─────────────────────────────

  /** 做着题点了一格：走子题先选自己的子、再点落点（她应的那一步隔一会儿再走），点格子题点格子。 */
  function choose(s, q) {
    const puzzle = sh.puzzle;
    // 她还没应完（棋盘上还是你那一步）：等她走完
    if (stage) return true;
    if (q.kind === "move") {
      const own = (x) => puzzle.cells[x] && colorOf(puzzle.cells[x]) === RED;
      if (selected === null) {
        if (!own(s)) {
          if (puzzle.cells[s]) sh.sayIt("先点你自己的子（红的）。", "plain");
          return true;
        }
        selected = s;
        return true;
      }
      if (s === selected) {
        selected = null;
        return true;
      }
      if (own(s)) {
        selected = s;
        return true;
      }
      const from = selected;
      selected = null;
      const before = puzzle.pos.copy();
      const r = puzzle.move(from, s);
      if (!r.ok) {
        puzzle.reset();
        jumpBoard();
        sh.wrong(r.why, s);
        return true;
      }
      const m = moveOf(from, s);
      seq++;
      lastMv = m;
      if (r.reply !== undefined && r.reply !== null) {
        // 先摆你这一步，她的应手隔一会儿再走（动效「关」直接一起摆上）
        const mid = before.copy();
        mid.make(m);
        stage = { pos: mid, last: m };
        clearTimeout(stageT);
        stageT = setTimeout(
          () => {
            stage = null;
            seq++;
            lastMv = r.reply;
            ctx.render();
          },
          ctx.reduced() ? 0 : REPLY_MS,
        );
      }
      if (r.done) sh.right({}, r.note);
      else if (r.reply !== undefined) sh.sayIt("她应了一步。接着走。", "plain");
      else sh.sayIt(`还有 ${puzzle.steps - puzzle.yourMoves()} 步。`, "plain");
      return true;
    }
    if (q.kind === "square" || q.kind === "targets" || q.kind === "why") {
      if (q.kind === "why" && q.pick === "reason") return false;
      const r = puzzle.pick(s);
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

  const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
  /** 方向键挪光标（格）：没有光标时从选着的子、再没有从棋盘中间（e4）起。 */
  function stepCursor(cursor, k) {
    const from = cursor ?? selected ?? 36 + 4;
    const [df, dr] = ARROWS[k];
    const f = Math.max(0, Math.min(8, (from % 9) + df));
    const r = Math.max(0, Math.min(9, Math.floor(from / 9) + dr));
    return r * 9 + f;
  }

  // ── 演示 ─────────────────────────────

  /** 演示一帧帧摆什么：走子题一步步走（半透明、标手数），点格子的题一个个标（带路），选择题指着答案（null）。 */
  function frames(q, d) {
    const puzzle = sh.puzzle;
    const frames = [];
    if (d.demo) {
      const g = new Game({ fen: puzzle ? puzzle.start : fenOf(q) });
      const ghosts = [];
      frames.push({ cells: Int8Array.from(g.pos.cells), ghosts: [], last: -1 });
      d.demo.forEach((m, k) => {
        // 只练一方的题：她不动，每一步从走完的局面接着红走
        if (g.turn !== colorOf(g.pos.cells[fromOf(m)])) g.pos.side ^= 1;
        g.pos.make(m);
        const at = toOf(m);
        for (let j = ghosts.length - 1; j >= 0; j--) if (ghosts[j].s === at || ghosts[j].s === fromOf(m)) ghosts.splice(j, 1);
        ghosts.push({ s: at, n: k + 1 });
        frames.push({ cells: Int8Array.from(g.pos.cells), ghosts: ghosts.map((x) => ({ ...x })), last: m });
      });
      return frames;
    }
    if (d.points) {
      const cells = Int8Array.from(puzzle ? puzzle.cells : new Game({ fen: fenOf(q) }).pos.cells);
      frames.push({ cells, numbers: [] });
      // 点出能走的点：从这颗子到每一点画一条路（马拐过马腿），手数标在点上
      const paths = (k) => (d.from === undefined ? [] : d.points.slice(0, k + 1).map((to) => ({ from: d.from, to })));
      d.points.forEach((s, k) => frames.push({ cells, numbers: d.points.slice(0, k + 1).map((x, j) => ({ s: x, n: j + 1 })), paths: paths(k) }));
      return frames;
    }
    return null;
  }

  /** 第一课先演示：谁是谁、九宫在哪、怎么算赢。 */
  function intro(lesson) {
    if (lesson !== "pan") return null;
    const cells = new Game({}).pos.cells;
    const palace = (/** @type {number} */ r0) => [0, 1, 2].flatMap((r) => [3, 4, 5].map((c) => (r0 + r) * 9 + c));
    return [
      { cells, hold: 2400, say: "下面红的是你，上面黑的是我。中间空着的是河。" },
      { cells, hold: 2800, say: "两头画叉的是九宫，帅和将只能待在里面。", marks: [...palace(0), ...palace(7)] },
      { cells, hold: 0, say: "红先走。谁的帅、将被困死，谁就输。", marks: [sqOf("e0"), sqOf("e9")] },
    ];
  }

  // ── 画 ─────────────────────────────

  function draw({ q, f, demo, frame, puzzle, cursor, live, marks, picked }) {
    const pos = stage ? stage.pos : puzzle ? puzzle.pos : null;
    const cells = f ? f.cells : pos ? pos.cells : new Game({ fen: q && q.kind !== "game" ? fenOf(q) : undefined }).pos.cells;
    const moveKind = q?.kind === "move" && live && !demo && !stage;
    view.draw({
      cells,
      flip: false,
      coords: ctx.prefs().xqCoords === "letters" ? "letters" : "files",
      // 演示另记一套手数（和题上的错开），切换时棋盘直接摆上不播
      last: f ? (f.last ?? -1) : stage ? stage.last : lastMv,
      moves: f ? 1e6 + frame : seq,
      selected: moveKind ? selected : null,
      targets: moveKind && selected !== null ? puzzle.game.targets(selected) : [],
      check: !f && pos ? checkOf(pos) : null,
      cursor: live && !demo ? cursor : null,
      show: q?.show && !demo ? q.show.map(sqOf) : [],
      marks: f?.marks ?? marks,
      picked,
      ghosts: f?.ghosts ?? [],
      numbers: f?.numbers ?? [],
      paths: f?.paths ?? [],
    });
  }

  // ── 测试 ─────────────────────────────

  /** 这一题照正解做对：走子题照演示里你的那几步走（她的应手直接摆上），点格子的点上，选择题选上。 */
  function solve(q, d) {
    const puzzle = sh.puzzle;
    if (q.kind === "move") {
      const mine = q.goal?.mate >= 2 ? d.demo.filter((_, k) => k % 2 === 0) : d.demo;
      for (const m of mine) {
        // 她的应手还在等着摆：直接摆上（不等那一会儿）
        if (stage) settleStage();
        sh.choose(fromOf(m)), sh.choose(toOf(m));
      }
      if (stage) settleStage();
    } else if (d.choose !== undefined) sh.pick(d.choose);
    else if (q.all || q.kind === "targets") {
      for (const s of d.points) puzzle.pick(s);
      sh.submit();
    } else sh.choose(d.points[0]);
  }

  const sh = createPrimerShell(ctx, {
    game: "xiangqi",
    name: "象棋",
    view,
    bank,
    Puzzle,
    hintOf,
    demoOf,
    finalNote: "结业题全对。前九课都算学过了，去下第十课那一盘吧。",
    finalTip: "五道结业题，全对直接去第十课",
    reset: () => (selected = null),
    load() {
      jumpBoard();
      selected = null;
    },
    resetBoard: jumpBoard,
    onWrong: () => (selected = null),
    trace: (puzzle) => puzzle.played.map((x) => x.move),
    options: (q) => (q.kind === "choice" || (q.kind === "why" && q.pick === "reason") ? options(q) : null),
    /** 多选的点格子题（点好了按「好了」）。 */
    multi: (q) => !!(q.all || q.kind === "targets"),
    /** 棋盘上那一行放哪：象棋的子在线的两头也有，上下沿都会压到子；放在河界中间（那里不会有子）。 */
    boardSide: () => "river",
    choose,
    cellAt: (x, y) => view.cellAt(x, y),
    stepCursor,
    cursorCell: (c) => c,
    escape() {
      if (selected === null) return false;
      selected = null;
      return true;
    },
    frames,
    intro,
    sayInTalk: false,
    draw,
    cellOf: sqOf,
    sqName,
    solve,
    snap() {
      const q = sh.p();
      const puzzle = sh.puzzle;
      const demo = sh.demo;
      return {
        show: q?.show ?? [],
        picked: puzzle ? puzzle.picked.map(sqName) : [],
        demo: demo ? { k: demo.k, n: demo.frames.length, done: demo.done, ghosts: (demo.frames[demo.k].ghosts ?? []).map((g) => `${g.n}:${sqName(g.s)}`) } : null,
        fen: puzzle ? puzzle.game.pos.fen() : null,
      };
    },
  });

  return sh.expose(
    {},
    {
      /** 走一步：先点这颗子（「b0」），再点落点。 */
      move: (a, b) => {
        sh.choose(sqOf(a));
        sh.choose(sqOf(b));
        ctx.render();
      },
    },
  );
}

export { moveOf };
