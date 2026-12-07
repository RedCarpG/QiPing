// @ts-check
// 新局页开局时棋盘滑到正中：右栏收掉以后棋盘不再给它让地方，新位置照常排好（main.js 的 layout），
// 再从开局前那个位置滑过去（#stage 连同光照层一起挪，和「本局」那张纸让棋盘时一样），盘边的纸签、提子数、2D 摆件跟着挪。
// 光照层不用每一帧重排：只在开局那一帧按新位置算一次，滑的时候整块挪。
// 五子棋、围棋执子换了（猜错了）：两只罐先收到窗外再滑（delay），滑完罐换着进来（web/bowl-swap.js 读 slideEnd）；执子没换的罐画在 #props / 光照层里跟着滑。
// 她的第一手等这一整下（main.js 的 riteHold）。

/** 滑多久（毫秒）：动效照常、「少」。「关」不滑，直接到位。 */
export const SLIDE_MS = { normal: 600, less: 200 };
/** #stage 上这一下的动画 id（main.js 的 placeSlips 照滑完的位置摆纸签）。 */
export const SLIDE_ID = "start-slide";
/** 慢慢起步、慢慢停（棋盘有分量） */
const EASE = "cubic-bezier(0.45, 0, 0.2, 1)";

/** @type {{ from: DOMRect, ms: number, delay: number } | null} */
let armed = null;
let gen = 0;
/** 这一下滑完的时刻（performance.now 的毫秒）；没在滑是 0。 */
let endAt = 0;
/** @type {() => void} */
let onEnd = () => {};

/** 滑完了叫（main.js：她的第一手接着走）。 */
export const onSlideEnd = (/** @type {() => void} */ f) => {
  onEnd = f;
};
/** 等着滑（记下了、还没排）或正在滑：罐要等它滑完再进来；回滑完的时刻，没有回 0。还没排的当作「还不知道」，回 Infinity。 */
export const slideEnd = () => (armed ? Infinity : endAt > performance.now() ? endAt : 0);
/** 棋盘正在滑（或马上要滑）。 */
export const sliding = () => slideEnd() > 0;

/** 开局之前叫：记下棋盘现在在哪。之后两帧里 layout 把棋盘挪了就滑（先停 delay 毫秒，等罐收走），没挪就作废。 */
export function armSlide(/** @type {number} */ ms, delay = 0) {
  const b = document.getElementById("board");
  const r = b?.getBoundingClientRect();
  if (!r?.width) return;
  armed = { from: r, ms, delay };
  const n = ++gen;
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      if (n !== gen || !armed) return;
      armed = null;
      onEnd();
    }),
  );
}

/** 记下了还没滑：先停 ms 再滑（main.js：执子换了，两只罐要先收到窗外）。 */
export function delaySlide(/** @type {number} */ ms) {
  if (armed) armed.delay = ms;
}

/** layout 排完以后叫：棋盘挪了，就从记下的位置滑过来。 */
export function playSlide() {
  if (!armed) return;
  const stage = document.getElementById("stage");
  const board = document.getElementById("board");
  if (!stage || !board) return;
  const now = board.getBoundingClientRect();
  const { from, ms, delay } = armed;
  if (!now.width) return;
  const dx = from.left - now.left;
  const dy = from.top - now.top;
  const k = from.width / now.width;
  if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(k - 1) < 0.005) return;
  armed = null;
  endAt = performance.now() + delay + ms;
  const under = underlay(stage);
  const sr = stage.getBoundingClientRect();
  // 以棋盘左上角为原点缩放：那一点从旧的左上角挪到新的左上角
  const origin = `${now.left - sr.left}px ${now.top - sr.top}px`;
  stage.getAnimations().forEach((a) => a.id === SLIDE_ID && a.cancel());
  stage.animate([{ transformOrigin: origin, transform: `translate(${dx}px, ${dy}px) scale(${k})` }, { transformOrigin: origin, transform: "none" }], { duration: ms, delay, easing: EASE, id: SLIDE_ID, fill: "backwards" });
  const n = ++gen;
  // 照时钟算滑完（不等动画的 finished：页面藏着时动画不走，她的第一手不能跟着停）
  setTimeout(() => {
    under?.remove();
    if (n !== gen) return;
    endAt = 0;
    onEnd();
  }, delay + ms);
  // 棋盘外面跟着棋盘摆的（纸签、提子数、光照层没开时画摆件的那张）：照棋盘正中挪
  const cx = from.left + from.width / 2 - (now.left + now.width / 2);
  const cy = from.top + from.height / 2 - (now.top + now.height / 2);
  for (const id of ["slips", "capmarks", "props"]) {
    const el = document.getElementById(id);
    if (!el || el.hidden) continue;
    el.getAnimations().forEach((a) => a.id === SLIDE_ID && a.cancel());
    el.animate([{ transform: `translate(${cx}px, ${cy}px)` }, { transform: "none" }], { duration: ms, delay, easing: EASE, id: SLIDE_ID, fill: "backwards" });
  }
}

/**
 * 光照层开着：桌子也画在光照层里（盖满整个窗口），整块挪的时候窗口边上会露出一条底色。
 * 滑的时候在 #stage 底下垫一张光照层现在的样子（不挪），露出来的那一条是桌子。两帧以后再照一次（光照层按新位置画好了）。
 */
function underlay(/** @type {HTMLElement} */ stage) {
  const lit = /** @type {HTMLCanvasElement | null} */ (document.getElementById("lit"));
  const wrap = stage.parentElement;
  if (!lit || !wrap || !lit.width || getComputedStyle(lit).display === "none") return null;
  document.querySelectorAll(".slide-under").forEach((e) => e.remove());
  const lr = lit.getBoundingClientRect();
  const wr = wrap.getBoundingClientRect();
  const cv = document.createElement("canvas");
  cv.className = "slide-under";
  cv.setAttribute("aria-hidden", "true");
  cv.width = lit.width;
  cv.height = lit.height;
  Object.assign(cv.style, { position: "absolute", left: `${lr.left - wr.left}px`, top: `${lr.top - wr.top}px`, width: `${lr.width}px`, height: `${lr.height}px`, pointerEvents: "none" });
  const copy = () => cv.getContext("2d")?.drawImage(lit, 0, 0);
  copy();
  wrap.insertBefore(cv, stage);
  requestAnimationFrame(() => requestAnimationFrame(() => cv.isConnected && copy()));
  return cv;
}
