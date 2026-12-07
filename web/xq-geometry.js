// @ts-check
// 象棋盘在方画布里怎么排（格距、左上角的点、纵线号的字号和离线多远）。纯函数：画棋盘（xiangqi-board-view.js）
// 和新局页摆河界上那两枚子（menu/sheet.js 的 placeNewPage）用同一份。
//
// 象棋盘是竖的（8 × 9 格）：方画布里高度管着格距，左右本来就空着。
// 平时（宽、中窗口）棋盘上下居中：上面也留一条和下沿盘边（这一局的按钮）一样高的空。
// tight（窄窗口）：上面只留纵线号那一条，下面留纵线号 + 盘边，省下来的高都给格距；格距一次算到刚好放下。

import { coordBand, coordPx } from "./coord-label.js";

/** 子的半径（× 格距），留坐标带时算进去。 */
export const PIECE_R = 0.44;
/** 排紧时纵线号离画布上沿留多少（CSS 像素）。 */
const TIGHT_PAD = 3;

/** 纵线号离上下那条线多远（写在坐标带正中：原来离线 0.78 格，带子窄了就往外挪，不压边上的子）。 */
function labelOff(/** @type {number} */ step, /** @type {number} */ y0) {
  return Math.min(step * 0.78, (y0 + step * PIECE_R + 1) / 2);
}
/** 排紧时：纵线号紧贴着边上那颗子外面（最远还是 0.78 格）。 */
const tightOff = (/** @type {number} */ step, /** @type {number} */ fs) => Math.min(step * 0.78, step * PIECE_R + fs * 0.6 + 2);

/**
 * @param {number} px 画布边长（CSS 像素）
 * @param {number} edge 下沿盘边至少多高（web/board-edge.js 的 slipEdge）
 * @param {boolean} [tight] 窄窗口：棋盘贴着上沿排，用满画布的高
 * @returns {{ step: number, x0: number, y0: number, fs: number, off: number, bottom: number }} bottom：下沿那一排纵线号的下边
 */
export function xqGeometry(px, edge, tight = false) {
  // 竖着 9 格 + 上下各一排纵线号（离子远一点，不压在子上）。纵线号 ≥ 12 像素：上下各留一条坐标带 + 边上那颗子，
  // 小棋盘上放不下就把格距缩一点（web/coord-label.js）
  let step = Math.min(px / 9.2, px / 11);
  const fs = coordPx(step, 0.33, 99);
  if (tight) {
    // 上：TIGHT_PAD + 纵线号（半个字高 0.6fs）+ off；下：off + 0.6fs + 1 + 盘边。off 取两段里小的那段，
    // 哪一段放得下都行，取能放下的最大格距；左右边上那颗子不出画布
    const room = px - TIGHT_PAD - 1 - (edge || 0) - 2 * fs * 0.6;
    const byFar = room / (9 + 2 * 0.78);
    const byNear = (room - 2 * (fs * 0.6 + 2)) / (9 + 2 * PIECE_R);
    step = Math.min(Math.max(byFar, byNear), (px - 2) / (8 + 2 * PIECE_R));
    const off = tightOff(step, fs);
    const y0 = TIGHT_PAD + fs * 0.6 + off;
    return { step, x0: (px - step * 8) / 2, y0, fs, off, bottom: y0 + step * 9 + off + fs * 0.6 };
  }
  const band = coordBand(fs, 1.6);
  step = Math.min(step, (px - 2 * (band + 1)) / (9 + 2 * PIECE_R));
  // 下沿纵线号底下留够写按钮的高（web/board-edge.js）：放不下就把格距再缩一点
  const bottomOf = (/** @type {number} */ s) => {
    const y0 = (px - s * 9) / 2;
    return y0 + s * 9 + labelOff(s, y0) + fs * 0.6;
  };
  for (let k = 0; edge && k < 12 && px - bottomOf(step) < edge; k++) step *= 0.97;
  const y0 = (px - step * 9) / 2;
  return { step, x0: (px - step * 8) / 2, y0, fs, off: labelOff(step, y0), bottom: bottomOf(step) };
}
