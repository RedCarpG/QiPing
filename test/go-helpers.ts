// 围棋测试用：从字符画摆棋盘（. 空、x 黑、o 白，第一行是棋盘最上面那一行）。
import { BLACK, Game, WHITE, cellOf } from "../web/go-rules.js";

/** 照字符画摆一个局面（直接摆子，不走规则），轮到 turn。 */
export function gameFrom(rows: string[], { turn = BLACK, komi }: { turn?: number; komi?: number } = {}): Game {
  const size = rows.length;
  const g = new Game({ size, ...(komi !== undefined ? { komi } : {}) });
  const b = g.board;
  rows.forEach((row, y) => {
    [...row.replace(/\s+/g, "")].forEach((ch, x) => {
      if (ch === "x" || ch === "o") b.play(b.pt(y * size + x), ch === "x" ? BLACK : WHITE);
    });
  });
  b.last = b.last2 = 0;
  b.ko = 0;
  b.caps[1] = b.caps[2] = 0;
  g.turn = turn;
  g.seen = new Set([b.key()]);
  g.keys = [b.key()];
  // 摆好的就是「开局」：悔棋重摆时从这里开始
  const start = g.cells;
  g.reset = function () {
    Game.prototype.reset.call(this);
    const bb = this.board;
    start.forEach((c: number, i: number) => {
      if (c) bb.play(bb.pt(i), c);
    });
    bb.last = bb.last2 = 0;
    bb.ko = 0;
    bb.caps[1] = bb.caps[2] = 0;
    this.turn = turn;
    this.seen = new Set([bb.key()]);
    this.keys = [bb.key()];
    return this;
  };
  return g;
}

export const at = (g: Game, name: string) => {
  const c = cellOf(name, g.size);
  if (c === null) throw new Error(`坐标不对：${name}`);
  return c;
};

/** 现在的棋盘写成字符画。 */
export function draw(g: Game): string[] {
  const n = g.size;
  const c = g.cells;
  return Array.from({ length: n }, (_, y) => Array.from({ length: n }, (_, x) => ".xo"[c[y * n + x]]).join(""));
}
