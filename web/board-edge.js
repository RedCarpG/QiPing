// @ts-check
// 棋盘下沿的盘边：这一局的按钮（#slips）写在棋盘外框线和画布下沿之间那一条里。
// main.js 的 layout 按字号定这一条至少多高（setSlipEdge）；三种棋盘（board-view、go-board-view、xiangqi-board-view）
// 算格距时留够它，画的时候报一下这一条从哪儿起（noteSlipLine：画布上从这条线往下到画布下沿都空着），placeSlips 照它摆。
// 画布是几种棋共用的一张，最后画的那一块就是看得见的那一块。

let need = 0;
let tight = false;
/** @type {{ px: number, y: number } | null} */
let line = null;
/** @type {{ px: number, r: number } | null} */
let reach = null;

/** 盘边至少多高（CSS 像素；0 = 不用留）。 */
export function setSlipEdge(/** @type {number} */ px) {
  need = Math.max(0, Math.round(px));
}
export function slipEdge() {
  return need;
}
/** 窄窗口：竖的棋盘（象棋）在方画布里贴着上沿排，上面不再对称留一条盘边，省下来的高给格距（web/xq-geometry.js）。 */
export function setBoardTight(/** @type {boolean} */ on) {
  tight = !!on;
}
export function boardTight() {
  return tight;
}
/** 棋盘画好时报：画布边长 px，空着的那一条从 y 起（外框线、下沿坐标的下面）。 */
export function noteSlipLine(/** @type {number} */ px, /** @type {number} */ y) {
  line = { px, y };
}
/** 棋盘画好时报：画布边长 px，盘上的东西（边上那一路的子）往右最远到 r（画布坐标；左右对称，左边空着 px - r）。 */
export function noteReach(/** @type {number} */ px, /** @type {number} */ r) {
  reach = { px, r };
}
/** 最近画的那块棋盘的子最远到哪；画布边长对不上回 null。 */
export function boardReach(/** @type {number} */ px) {
  return reach && Math.abs(reach.px - px) < 1 ? reach.r : null;
}
/** 最近画的那块棋盘的这一条；画布边长对不上（换了大小还没重画）回 null。 */
export function slipLine(/** @type {number} */ px) {
  return line && Math.abs(line.px - px) < 1 ? line.y : null;
}
