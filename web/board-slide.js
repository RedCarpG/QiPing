// @ts-check
// 新局页开局时棋盘滑到正中：右栏收掉以后棋盘不再给它让地方，新位置照常排好（main.js 的 layout），
// 再从开局前那个位置滑过去（#stage 连同光照层一起挪，和「本局」那张纸让棋盘时一样），盘边的纸签、提子数、2D 摆件跟着挪。
// 光照层不用每一帧重排：只在开局那一帧按新位置算一次，滑的时候整块挪。

/** 滑多久（毫秒）：动效照常、「少」。「关」不滑，直接到位。 */
export const SLIDE_MS = { normal: 320, less: 150 };
/** #stage 上这一下的动画 id（main.js 的 placeSlips 照滑完的位置摆纸签）。 */
export const SLIDE_ID = "start-slide";
const EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";

/** @type {{ from: DOMRect, ms: number } | null} */
let armed = null;
let gen = 0;

/** 开局之前叫：记下棋盘现在在哪。之后两帧里 layout 把棋盘挪了就滑，没挪就作废。 */
export function armSlide(/** @type {number} */ ms) {
  const b = document.getElementById("board");
  const r = b?.getBoundingClientRect();
  if (!r?.width) return;
  armed = { from: r, ms };
  const n = ++gen;
  requestAnimationFrame(() => requestAnimationFrame(() => n === gen && (armed = null)));
}

/** layout 排完以后叫：棋盘挪了，就从记下的位置滑过来。 */
export function playSlide() {
  if (!armed) return;
  const stage = document.getElementById("stage");
  const board = document.getElementById("board");
  if (!stage || !board) return;
  const now = board.getBoundingClientRect();
  const { from, ms } = armed;
  if (!now.width) return;
  const dx = from.left - now.left;
  const dy = from.top - now.top;
  const k = from.width / now.width;
  if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(k - 1) < 0.005) return;
  armed = null;
  const sr = stage.getBoundingClientRect();
  // 以棋盘左上角为原点缩放：那一点从旧的左上角挪到新的左上角
  const origin = `${now.left - sr.left}px ${now.top - sr.top}px`;
  stage.getAnimations().forEach((a) => a.id === SLIDE_ID && a.cancel());
  stage.animate([{ transformOrigin: origin, transform: `translate(${dx}px, ${dy}px) scale(${k})` }, { transformOrigin: origin, transform: "none" }], { duration: ms, easing: EASE, id: SLIDE_ID, fill: "backwards" });
  // 棋盘外面跟着棋盘摆的（纸签、提子数、光照层没开时画摆件的那张）：照棋盘正中挪
  const cx = from.left + from.width / 2 - (now.left + now.width / 2);
  const cy = from.top + from.height / 2 - (now.top + now.height / 2);
  for (const id of ["slips", "capmarks", "props"]) {
    const el = document.getElementById(id);
    if (!el || el.hidden) continue;
    el.getAnimations().forEach((a) => a.id === SLIDE_ID && a.cancel());
    el.animate([{ transform: `translate(${cx}px, ${cy}px)` }, { transform: "none" }], { duration: ms, easing: EASE, id: SLIDE_ID, fill: "backwards" });
  }
}
