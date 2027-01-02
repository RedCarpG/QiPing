// @ts-check
// 象棋「残局」：杀法题——红先，几步之内将死黑方，每一步都要将军（连将杀）。题库和判法同游历的杀题（web/puzzles/xiangqi-mate.json、solvers/xiangqi.js），
// 做题的流程在共用壳 web/puzzle/view-shell.js；这里是题怎么说、先选子再点落点、怎么画。

import { createPuzzleShell } from "./puzzle/view-shell.js";
import { createXiangqiBoardView } from "./xiangqi-board-view.js";
import { XQ_NODES } from "./journey/xq-level.js";
import { MatePuzzleRun, mainLine } from "./solvers/xiangqi.js";
import { toChinese } from "./xiangqi-notation.js";
import { Position, RED, colorOf, fromOf, iccs, moveOf, parseIccs, toOf } from "./xiangqi-rules.js";

const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
/** 你的子（红）叫什么，按子的种类（xiangqi-rules 的 1–7：帅仕相马车炮兵）。 */
const PIECE = ["", "帅", "仕", "相", "马", "车", "炮", "兵"];

/** 第一级提示：先动哪种子、那颗子在哪一片。 */
function hintOf(p) {
  const pos = new Position(p.fen);
  const from = fromOf(parseIccs(p.first));
  const f = from % 9;
  const side = f < 3 ? "左边" : f > 5 ? "右边" : "中间";
  return `先动${side}的${PIECE[pos.cells[from] & 7] ?? "子"}，一步一步将着走。`;
}

/** @param {any} ctx main.js 的 primerCtx */
export function createXiangqiPuzzle(ctx) {
  const view = createXiangqiBoardView(ctx.canvas);
  /** @type {number | null} */
  let selected = null;
  /** 主线算过一次就记着（一道题一份）。 */
  let lineOf = { id: "", line: /** @type {number[] | null} */ (null) };

  /** 一步怎么写：跟着盘边坐标的写法——「车二平四」，坐标换成字母时「h8f8」。cells 是走之前的盘面。 */
  const moveName = (m, cells) => (ctx.prefs().xqCoords === "letters" || !cells ? iccs(m) : toChinese(cells, m));

  return createPuzzleShell(ctx, {
    game: "xiangqi",
    name: "象棋",
    unit: "步",
    side: "你执红",
    view,
    run: (p) => new MatePuzzleRun(p, { nodeLimit: XQ_NODES }),
    ask: (p) => (p.n === 1 ? "你执红，一步将死。" : `你执红，${p.n} 步之内将死。`),
    rule: () => "每一步都要将军。",
    goal: (p) => `${p.n} 步杀`,
    hint: hintOf,
    pointSay: "从这颗子走到圈着的那一格。",
    point: (p) => {
      const m = parseIccs(p.first);
      return [fromOf(m), toOf(m)];
    },
    line(p) {
      if (lineOf.id !== p.id) lineOf = { id: p.id, line: mainLine(p)?.map((m) => parseIccs(m)) ?? null };
      return lineOf.line;
    },
    after(run, moves) {
      try {
        const pos = new Position(run.pos.fen());
        for (const m of moves) pos.make(m);
        return Int8Array.from(pos.cells);
      } catch {
        return null;
      }
    },
    name1: (m, cells) => `她应 ${moveName(m, cells)}。`,
    cellOf: toOf,
    done: () => "将死了。",
    why: (_p, _run, _m, r, cells) => (r.key === "quiet" ? "这一步没将军，她就腾出手了。" : `${r.why}${r.refute ? `她走 ${moveName(r.refute, cells)}。` : ""}`),
    input(s, run) {
      const own = run.cells[s] && colorOf(run.cells[s]) === RED;
      if (selected === null || own) {
        selected = own && s !== selected ? s : null;
        return null;
      }
      const m = moveOf(selected, s);
      selected = null;
      return m;
    },
    own: (s, run) => !!run?.cells[s] && colorOf(run.cells[s]) === RED,
    hold: (s) => (selected = s),
    clear: () => (selected = null),
    escape() {
      if (selected === null) return false;
      selected = null;
      return true;
    },
    cellAt: (x, y) => view.cellAt(x, y),
    stepCursor(cursor, k) {
      const from = cursor ?? selected ?? 40;
      const [df, dr] = ARROWS[k];
      return Math.max(0, Math.min(9, Math.floor(from / 9) + dr)) * 9 + Math.max(0, Math.min(8, (from % 9) + df));
    },
    /** 子在线的两头也有，上下沿都会压到子：放在河界中间（同启蒙）。 */
    boardSide: () => "river",
    draw({ run, cells, last, moves, marks, live, cursor, strike }) {
      const side = (c) => {
        const pos = run?.pos;
        return live && pos?.inCheck(pos.side) ? pos.kings[pos.side] : c;
      };
      view.draw({
        cells: cells ?? new Int8Array(90),
        flip: false,
        coords: ctx.prefs().xqCoords === "letters" ? "letters" : "files",
        last: last ?? -1,
        moves,
        selected: live ? selected : null,
        targets: live && selected !== null ? run.solver.legal(0).filter((m) => fromOf(m) === selected).map(toOf) : [],
        check: side(null),
        cursor,
        show: marks,
        marks: strike !== null && strike !== undefined ? [toOf(strike)] : [],
        numbers: [],
        ghosts: [],
      });
    },
  });
}
