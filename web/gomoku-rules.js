// @ts-check
// 五子棋的规则（和画法、她的算法分开；以后加别的棋照这个样子再写一份 xxx-rules.js）。
// 15×15，黑先，横、竖、斜连成五个（或更多）就赢；不做禁手。棋盘下满算和棋。
// 页面和测试都用这一份，不碰 DOM。

export const SIZE = 15;
export const EMPTY = 0;
export const BLACK = 1;
export const WHITE = 2;
/** 四个方向：横、竖、两条斜线。 */
export const DIRS = [
  [1, 0],
  [0, 1],
  [1, 1],
  [1, -1],
];

export const other = (color) => (color === BLACK ? WHITE : BLACK);
export const inside = (x, y) => x >= 0 && y >= 0 && x < SIZE && y < SIZE;
export const index = (x, y) => y * SIZE + x;

/** 新的一局：cells 一格一个（0 空、1 黑、2 白），moves 是下过的格子（按先后），turn 该谁下。 */
export function newGame() {
  return { cells: new Int8Array(SIZE * SIZE), moves: [], turn: BLACK, winner: EMPTY, line: null, over: false };
}

export function copyGame(g) {
  return { cells: Int8Array.from(g.cells), moves: g.moves.slice(), turn: g.turn, winner: g.winner, line: g.line ? g.line.slice() : null, over: g.over };
}

export function legal(g, x, y) {
  return !g.over && inside(x, y) && g.cells[index(x, y)] === EMPTY;
}

/** 下一步；不合规则回 false。下完看输赢：连五了 winner 是那一方、line 是那五个（或更多）格子；下满了 over、winner 是 0。 */
export function play(g, x, y) {
  if (!legal(g, x, y)) return false;
  const color = g.turn;
  g.cells[index(x, y)] = color;
  g.moves.push(index(x, y));
  const line = fiveThrough(g.cells, x, y, color);
  if (line) {
    g.winner = color;
    g.line = line;
    g.over = true;
  } else if (g.moves.length === SIZE * SIZE) g.over = true;
  g.turn = other(color);
  return true;
}

/** 退一步（悔棋时退两步：你的和她的）。 */
export function undo(g) {
  const last = g.moves.pop();
  if (last === undefined) return false;
  g.cells[last] = EMPTY;
  g.turn = other(g.turn);
  g.winner = EMPTY;
  g.line = null;
  g.over = false;
  return true;
}

/** 过 (x, y) 的、color 连成的五个以上的格子；没有回 null。 */
export function fiveThrough(cells, x, y, color) {
  for (const [dx, dy] of DIRS) {
    const run = [index(x, y)];
    for (const s of [1, -1]) {
      let cx = x + dx * s;
      let cy = y + dy * s;
      while (inside(cx, cy) && cells[index(cx, cy)] === color) {
        run.push(index(cx, cy));
        cx += dx * s;
        cy += dy * s;
      }
    }
    if (run.length >= 5) return run.sort((a, b) => a - b);
  }
  return null;
}

/** 棋谱里的坐标写法：列 A–O（不跳 I），行从下往上 1–15，比如天元是 H8。 */
export function coordName(i) {
  const x = i % SIZE;
  const y = Math.floor(i / SIZE);
  return String.fromCharCode(65 + x) + String(SIZE - y);
}
