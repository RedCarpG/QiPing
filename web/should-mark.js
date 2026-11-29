// 复盘「该走的 / 该下的」在盘上的画法：三种棋一个样——
//   半透明的子（各自的棋盘自己画） + 外面一圈石青虚线 + 右上角一个石青小圆写第几手。
// 只有一手时不写号（五子棋该下的那一点，免得和盘上子的手数撞）。颜色都是 --hint（石青），三份主题方案各自给。
// 五子棋 board-view.js、围棋 go-board-view.js、象棋 xiangqi-board-view.js 都调这里，不各画各的。

/** 半透明的那颗子有多透（三种棋一样）。 */
export const SHOULD_ALPHA = 0.58;

/** 圈、小圆的尺寸（都按格距算，小棋盘上小圆不小于 7.5 像素，数字看得清）。 */
export function shouldGeometry(step) {
  const badge = Math.max(7.5, step * 0.19);
  return {
    ring: step * 0.49,
    line: Math.max(1.5, step * 0.05),
    dash: [Math.max(3, step * 0.12), Math.max(2.2, step * 0.09)],
    badge,
    dx: step * 0.36,
    dy: -step * 0.36,
    font: Math.max(10, Math.round(badge * 1.35)),
  };
}

/**
 * 在 (x, y) 那颗半透明的子外面画圈和小号。
 * @param {CanvasRenderingContext2D} g
 * @param {{ x: number, y: number, step: number, n: number, count: number, hint: string, on: string, font: string }} o
 *   n 第几手（从 1 起）；count 这一串一共几手（1 手不写号）；hint 石青；on 小圆里的字的颜色；font 数字的字体。
 */
export function drawShould(g, { x, y, step, n, count, hint, on, font }) {
  const k = shouldGeometry(step);
  g.save();
  g.strokeStyle = hint;
  g.lineWidth = k.line;
  g.setLineDash(k.dash);
  g.beginPath();
  g.arc(x, y, k.ring, 0, Math.PI * 2);
  g.stroke();
  g.setLineDash([]);
  if (count > 1) {
    const bx = x + k.dx;
    const by = y + k.dy;
    g.fillStyle = hint;
    g.beginPath();
    g.arc(bx, by, k.badge, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = on;
    g.font = `700 ${k.font}px ${font}`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(String(n), bx, by + k.badge * 0.06);
  }
  g.restore();
}
