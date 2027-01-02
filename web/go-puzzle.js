// @ts-check
// 围棋「残局」：死活题——9 路盘的一块，黑先，几手之内杀净白棋或者做活黑棋，打成劫不算。题库和判法同游历的死活题
// （web/puzzles/go-life.json、solvers/go.js），做题的流程在共用壳 web/puzzle/view-shell.js；这里是题怎么说、落子、怎么画。

import { createPuzzleShell } from "./puzzle/view-shell.js";
import { createGoBoardView } from "./go-board-view.js";
import { GO_NODES } from "./journey/go-level.js";
import { GoPuzzleRun } from "./solvers/go.js";
import { Game, coordName } from "./go-rules.js";

const N = 9;
const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/** 第一手在哪一片（「左上角」「上边」「中间」）。 */
function areaOf(c) {
  const x = c % N;
  const y = Math.floor(c / N);
  const h = x < 3 ? "左" : x > 5 ? "右" : "";
  const v = y < 3 ? "上" : y > 5 ? "下" : "";
  return h && v ? `${h}${v}角` : h || v ? `${h || v}边` : "中间";
}

/** @param {any} ctx main.js 的 primerCtx */
export function createGoPuzzle(ctx) {
  const view = createGoBoardView(ctx.canvas);
  /** 鼠标在哪个交叉点（格子号）。 */
  let hover = null;
  const cellAt = (x, y) => {
    const c = view.cellAt(x, y);
    return c ? c[1] * N + c[0] : null;
  };
  const xy = (c) => (c === null || c === undefined ? null : [c % N, Math.floor(c / N)]);

  return createPuzzleShell(ctx, {
    game: "go",
    name: "围棋",
    unit: "手",
    side: "你执黑",
    view,
    run: (p) => new GoPuzzleRun(p, { nodeLimit: GO_NODES }),
    ask: (p) => `你执黑先走，${p.n === 1 ? "一手" : `${p.n} 手之内`}${p.goal === "kill" ? "杀净白棋" : "做活"}。`,
    rule: () => "打成劫不算。",
    goal: (p) => `${p.n} 手${p.goal === "kill" ? "杀净" : "做活"}`,
    hint: (p) => `${p.goal === "kill" ? "找她做眼的要害" : "找能做出两只眼的要害"}，看${areaOf(p.first)}。`,
    pointSay: "从这里下。",
    point: (p) => [p.first],
    line: (p) => p.line ?? null,
    after(run, moves) {
      const cells = run.cells;
      const black = [];
      const white = [];
      cells.forEach((c, i) => (c === 1 ? black.push(i) : c === 2 ? white.push(i) : 0));
      try {
        const g = new Game({ size: N, setup: { black, white, turn: 1 } });
        for (const m of moves) if (!g.play(m)) return null;
        return Int8Array.from(g.cells);
      } catch {
        return null;
      }
    },
    name1: (m) => (m < 0 ? "她脱先了。" : `她应 ${coordName(m, N)}。`),
    cellOf: (m) => m,
    done: (p) => (p.goal === "kill" ? "杀净了。" : "活净了。"),
    why(p, run, m, r) {
      if (!run.played.length && p.ko?.includes(m)) return "这样是劫，劫不算。";
      return `${r.why}${r.refute !== null && r.refute !== undefined && r.refute >= 0 ? `她下 ${coordName(r.refute, N)}。` : ""}`;
    },
    input: (c) => c,
    clear() {},
    escape: () => false,
    cellAt,
    stepCursor(cursor, k) {
      const from = cursor ?? 40;
      const [dx, dy] = ARROWS[k];
      hover = null;
      return Math.max(0, Math.min(N - 1, Math.floor(from / N) + dy)) * N + Math.max(0, Math.min(N - 1, (from % N) + dx));
    },
    boardSide: (c) => (c >= 0 && Math.floor(c / N) > 4 ? "top" : "bottom"),
    move(x, y) {
      const c = cellAt(x, y);
      if (c === hover) return false;
      hover = c;
      return true;
    },
    leave() {
      const had = hover !== null;
      hover = null;
      return had;
    },
    draw({ p, run, cells, last, moves, marks, live, cursor, strike, list }) {
      const now = cells ?? new Int8Array(N * N);
      const focus = [];
      if (p) now.forEach((c, i) => (c || p.region.includes(i) ? focus.push(i) : 0));
      view.draw({
        size: N,
        cells: now,
        moves,
        last: last ?? -1,
        hover: live && hover !== null && run.legal().includes(hover) ? xy(hover) : null,
        ghost: 1,
        cursor: xy(cursor),
        ko: live ? run.koCell : null,
        focus,
        marks,
        strike: strike ?? null,
        // 演示：每一手标上手数（同一点提了又下的，标后一手）
        ...(list?.length ? { numbers: now.map((_, i) => list.lastIndexOf(i) + 1) } : {}),
      });
    },
  });
}
