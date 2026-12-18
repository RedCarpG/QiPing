// @ts-check
// 棋盘坐标字（五子棋 A–O / 1–15、围棋 A–T / 1–19、象棋纵线号）的大小和留边：
//   字不小于 12 像素（CSS 像素，窄窗口、小窗口也一样）；棋盘边上给它留出一条「坐标带」，字写在带子正中，
//   不压线、不压子（边上的子半径另算进去）。格子太密、相邻两个字会挨上时，隔一个标一个（隔 k 个，头尾两个都标）。
// 三个 board-view 都调这里，规则写在 docs/board-games-ui.md「playcheck 修」。

/** 入场停着时（web/entrance.js）棋盘上不写坐标：只露棋盘本身。三个 board-view 的 drawCoords 先问它。 */
let quiet = false;
export const coordsQuiet = () => quiet;
export function setCoordsQuiet(/** @type {boolean} */ on) {
  quiet = on;
}

/** 坐标字最小多大（CSS 像素）。 */
export const COORD_MIN_PX = 12;

/** 坐标字号：跟着格距（step × ratio），不小于 12，不大于 max。 */
export function coordPx(step, ratio = 0.34, max = 16) {
  return Math.min(Math.max(COORD_MIN_PX, Math.round(step * ratio)), Math.max(COORD_MIN_PX, max));
}

/**
 * 坐标带要多宽：字最多 chars 个（「15」两个、「A」一个；汉字按 1.6 个算），西文数字、字母按 0.62 个字号宽估，
 * 竖着看是字高；再加两边各 1 像素。
 */
export function coordBand(fs, chars = 2) {
  return Math.ceil(Math.max(fs, chars * fs * 0.62)) + 2;
}

/** 隔几个标一个：相邻两个字中心距 step，一个字要占 need（横排是字宽 + 2，竖排是字高 + 2）。 */
export function coordStride(step, need) {
  return step > 0 ? Math.max(1, Math.ceil(need / step)) : 1;
}

/** 0 … n-1 里标哪几个：每隔 k 个一个，最后一个一定标（和前一个挨得太近就把前一个去掉）。 */
export function coordIndices(n, k = 1) {
  const out = [];
  for (let i = 0; i < n; i += k) out.push(i);
  if (out[out.length - 1] !== n - 1) {
    if (out.length > 1 && n - 1 - out[out.length - 1] < k) out.pop();
    out.push(n - 1);
  }
  return out;
}

/**
 * 留边：棋盘最外一条线离画布边多远，才放得下坐标带 + 边上那颗子（半径 = stone × 格距）+ 1 像素空。
 * 格距 = (px − 2 × 留边) / span（span 是两边最外线之间有几格），所以解一下：
 *   m = band + 1 + stone × (px − 2m) / span  →  m = (band + 1 + stone × px / span) / (1 + 2 × stone / span)
 */
export function coordMargin(px, span, band, stone) {
  return (band + 1 + (stone * px) / span) / (1 + (2 * stone) / span);
}
