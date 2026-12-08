// @ts-check
// 一局下完回新局页：旧局面像水洗掉。回去之前把棋盘那一块（光照层开着时连光照层）照一张，盖在棋盘上，
// 棋盘底下已经是空盘（或象棋摆好的开局），这一张淡掉、稍微糊一点；棋盘挪了（新局页右栏让地方）就跟着挪。

const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));

/** 洗多久（毫秒）：动效「正常」「少」。「正常」和棋盘滑去给右栏让地方（web/board-slide.js，0.6 秒）叠着，滑到一大半时洗干净。 */
export const WASH_MS = { normal: 450, less: 150 };

/** 照下现在的棋盘、盖上去淡掉；ms 是多久。棋盘没在显示就什么都不做。 */
export function washBoard(/** @type {number} */ ms) {
  const board = /** @type {HTMLCanvasElement} */ ($("board"));
  if (board.hidden || !board.offsetWidth) return;
  document.querySelectorAll(".board-wash").forEach((g) => g.remove());
  const br = board.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cv = document.createElement("canvas");
  cv.className = "board-wash";
  cv.setAttribute("aria-hidden", "true");
  cv.width = Math.max(1, Math.round(br.width * dpr));
  cv.height = Math.max(1, Math.round(br.height * dpr));
  const g = cv.getContext("2d");
  if (!g) return;
  // 光照层开着：盘面、子都在它上面（#board 上只剩记号），先照它那一块
  const lit = /** @type {HTMLCanvasElement} */ ($("lit"));
  if (lit && getComputedStyle(lit).display !== "none" && lit.width) {
    const lr = lit.getBoundingClientRect();
    const sx = lit.width / lr.width;
    const sy = lit.height / lr.height;
    g.drawImage(lit, (br.left - lr.left) * sx, (br.top - lr.top) * sy, br.width * sx, br.height * sy, 0, 0, cv.width, cv.height);
  }
  g.drawImage(board, 0, 0, cv.width, cv.height);
  Object.assign(cv.style, { position: "absolute", left: `${board.offsetLeft}px`, top: `${board.offsetTop}px`, width: `${br.width}px`, height: `${br.height}px`, pointerEvents: "none" });
  board.after(cv);
  // 跟着棋盘：棋盘重排在 ResizeObserver 里（main.js 的 layout），影子也挂一个，之后每一帧对上棋盘现在的位置
  const place = () => {
    const now = board.getBoundingClientRect();
    const at = cv.getBoundingClientRect();
    if (!(now.width > 0)) return;
    cv.style.left = `${parseFloat(cv.style.left) + now.left - at.left}px`;
    cv.style.top = `${parseFloat(cv.style.top) + now.top - at.top}px`;
  };
  const ro = new ResizeObserver(place);
  ro.observe($("card"));
  const follow = () => {
    if (!cv.isConnected) return;
    place();
    requestAnimationFrame(follow);
  };
  requestAnimationFrame(follow);
  const a = cv.animate(
    [
      { opacity: 1, filter: "blur(0px)" },
      { opacity: 0, filter: "blur(2px)" },
    ],
    { duration: ms, easing: "cubic-bezier(0.4, 0, 0.6, 1)", fill: "forwards" },
  );
  const drop = () => {
    ro.disconnect();
    cv.remove();
  };
  a.finished.then(drop, drop);
}
