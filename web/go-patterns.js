// @ts-check
// 3×3 模式（docs/go.md §2.2）：自带引擎模拟时，最后一手周围的空点照这些形优先下（扳、断、挡、立……）。
// 形取自 MoGo 的论文（Gelly 等 2006，「Modification of UCT with Patterns in Monte-Carlo Go」），这里自己写成表。
// 每个形写成 3×3（中间是要下的那一点，一定是空的）：
//   X、O 两种颜色（不分黑白，载入时两种都展开）；. 空；? 什么都行；x 不是 X（O、空、边）；o 不是 O；空格是棋盘外。
// 载入时展开旋转、翻转、换色和通配，存成一张 65536 格的表：周围 8 个点每个 2 位（空 0、黑 1、白 2、边 3）拼成下标。

import { EDGE } from "./go-rules.js";

const SHAPES = [
  // 扳
  ["XOX", "...", "???"],
  ["XO.", "...", "?.?"],
  ["XO?", "X..", "x.?"],
  // 碰、斜着靠
  [".O.", "X..", "..."],
  // 断
  ["XO?", "O.o", "?o?"],
  ["XO?", "O.X", "???"],
  ["?X?", "O.O", "ooo"],
  ["OX?", "o.O", "???"],
  // 边上：追、挡、连、立、断
  ["X.?", "O.?", "   "],
  ["OX?", "X.O", "   "],
  ["?X?", "x.O", "   "],
  ["?XO", "x.x", "   "],
  ["?OX", "X.O", "   "],
];

const rot = (p) => [p[2][0] + p[1][0] + p[0][0], p[2][1] + p[1][1] + p[0][1], p[2][2] + p[1][2] + p[0][2]];
const flipV = (p) => [p[2], p[1], p[0]];
const flipH = (p) => p.map((l) => [...l].reverse().join(""));
const swap = (p) => p.map((l) => l.replace(/[XxOo]/g, (ch) => ({ X: "O", x: "o", O: "X", o: "x" })[ch]));

/** 一个形可能有的每种写法（通配展开）。 */
function expand(s) {
  const k = s.search(/[?xo]/);
  if (k < 0) return [s];
  const opts = s[k] === "?" ? ".XO " : s[k] === "x" ? ".O " : ".X ";
  return [...opts].flatMap((ch) => expand(s.slice(0, k) + ch + s.slice(k + 1)));
}

/** 中间那一点周围 8 个点的顺序：左上、上、右上、左、右、左下、下、右下（和 code() 一样）。 */
const ORDER = [0, 1, 2, 3, 5, 6, 7, 8];
const VAL = { ".": 0, X: 1, O: 2, " ": EDGE };

function build() {
  const table = new Uint8Array(65536);
  for (const shape of SHAPES) {
    const forms = [];
    for (const a of [shape, rot(shape)])
      for (const b of [a, flipV(a)])
        for (const c of [b, flipH(b)])
          for (const d of [c, swap(c)]) forms.push(d.join(""));
    for (const f of forms)
      for (const s of expand(f)) {
        let code = 0;
        ORDER.forEach((k, j) => (code |= VAL[s[k]] << (j * 2)));
        table[code] = 1;
      }
  }
  return table;
}

export const PAT3 = build();

/** 棋盘 b 上 p 点周围的那 8 个点拼成的下标。 */
export function code(b, p) {
  const c = b.c;
  const W = b.W;
  return (
    c[p - W - 1] |
    (c[p - W] << 2) |
    (c[p - W + 1] << 4) |
    (c[p - 1] << 6) |
    (c[p + 1] << 8) |
    (c[p + W - 1] << 10) |
    (c[p + W] << 12) |
    (c[p + W + 1] << 14)
  );
}

/** p 点合不合一个好形。 */
export const matches = (b, p) => PAT3[code(b, p)] === 1;
