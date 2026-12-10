// @ts-check
// 新局页开局时棋盘滑到正中：右栏收掉以后棋盘不再给它让地方，新位置照常排好（main.js 的 layout），
// 再从开局前那个位置滑过去（#stage 连同光照层一起挪，和「本局」那张纸让棋盘时一样），盘边的纸签、提子数、2D 摆件跟着挪。
// 光照层不用每一帧重排：只在开局那一帧按新位置算一次，滑的时候整块挪。
// 整块挪会把画布的边挪进窗口（往左滑时左边露出一条没画的）：排的时候光照层、#props 按 slidePad() 往外多画一截，挪到哪儿都盖得住窗口。
// 五子棋、围棋执子换了（猜错了）：两只罐先提起来再滑（delay），罐一路走到滑完的位置再放下（web/bowl-swap.js 读 slideEnd）；执子没换的罐画在 #props / 光照层里跟着滑。
// 她的第一手等这一整下（main.js 的 riteHold）。

/** 滑多久（毫秒）：动效照常、「少」。「关」不滑，直接到位。 */
export const SLIDE_MS = { normal: 600, less: 200 };
/** #stage 上这一下的动画 id（main.js 的 placeSlips 照滑完的位置摆纸签）。 */
export const SLIDE_ID = "start-slide";
/** 慢慢起步、慢慢停（棋盘有分量） */
const EASE = "cubic-bezier(0.45, 0, 0.2, 1)";

/** @type {{ from: DOMRect, ms: number, delay: number } | null} */
let armed = null;
/** 这一下滑的时候光照层、#props 四边要多画多少（CSS 像素）；playSlide 定下，滑完还留着，下一次排再算。 */
let padNow = { l: 0, t: 0, r: 0, b: 0 };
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

/**
 * 滑的时候画布四边要多画多少（CSS 像素，加在 edgesOf 外面）：layout 排完、playSlide 之前叫（光照层 resize、#props 照它多画一截）。
 * #stage 从「旧位置」挪回来：以棋盘左上角为原点先缩放 k、再平移，画布的边（现在贴着整张桌面的边）跟着挪进窗口；
 * #props 只照棋盘正中平移。两样要的都算上，取大的。没在滑回全 0。
 */
export function slidePad() {
  if (!armed) return sliding() ? padNow : ZERO;
  const board = document.getElementById("board");
  const card = board?.closest(".card") ?? document.documentElement;
  const now = board?.getBoundingClientRect();
  if (!now?.width) return ZERO;
  const c = card.getBoundingClientRect();
  // 上沿：画布只比 #wrap 高出一点（不伸到整张桌面），照 #wrap 算
  const top = (board?.closest("#wrap") ?? card).getBoundingClientRect().top;
  const { from } = armed;
  const k = from.width / now.width;
  if (Math.abs(from.left - now.left) < 1 && Math.abs(from.top - now.top) < 1 && Math.abs(k - 1) < 0.005) return ZERO;
  // 画布左沿离棋盘左沿 a（没多画时）：挪完在 from.left - k·(a + pad)，要不超过桌面左沿
  const need = (/** @type {number} */ v) => Math.max(0, Math.ceil(v) + 2);
  const cx = from.left + from.width / 2 - (now.left + now.width / 2);
  const cy = from.top + from.height / 2 - (now.top + now.height / 2);
  return {
    l: need(Math.max((from.left - c.left) / k - (now.left - c.left), cx)),
    t: need(Math.max((from.top - top) / k - (now.top - top), cy)),
    r: need(Math.max((c.right - from.left) / k - (c.right - now.left), -cx)),
    b: need(Math.max((c.bottom - from.top) / k - (c.bottom - now.top), -cy)),
  };
}
const ZERO = Object.freeze({ l: 0, t: 0, r: 0, b: 0 });

/** 记下了还没滑：先停 ms 再滑（main.js：执子换了，两只罐要先提起来）。 */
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
  padNow = slidePad();
  armed = null;
  endAt = performance.now() + delay + ms;
  const sr = stage.getBoundingClientRect();
  // 以棋盘左上角为原点缩放：那一点从旧的左上角挪到新的左上角
  const origin = `${now.left - sr.left}px ${now.top - sr.top}px`;
  stage.getAnimations().forEach((a) => a.id === SLIDE_ID && a.cancel());
  stage.animate([{ transformOrigin: origin, transform: `translate(${dx}px, ${dy}px) scale(${k})` }, { transformOrigin: origin, transform: "none" }], { duration: ms, delay, easing: EASE, id: SLIDE_ID, fill: "backwards" });
  const n = ++gen;
  // 照时钟算滑完（不等动画的 finished：页面藏着时动画不走，她的第一手不能跟着停）
  setTimeout(() => {
    if (n !== gen) return;
    endAt = 0;
    onEnd();
  }, delay + ms);
  // 棋盘外面跟着棋盘摆的（纸签、提子数、光照层没开时画摆件的那张、杯上的热气）：照棋盘正中挪
  const cx = from.left + from.width / 2 - (now.left + now.width / 2);
  const cy = from.top + from.height / 2 - (now.top + now.height / 2);
  for (const id of ["slips", "capmarks", "props", "steam"]) {
    const el = document.getElementById(id);
    if (!el || el.hidden) continue;
    el.getAnimations().forEach((a) => a.id === SLIDE_ID && a.cancel());
    el.animate([{ transform: `translate(${cx}px, ${cy}px)` }, { transform: "none" }], { duration: ms, delay, easing: EASE, id: SLIDE_ID, fill: "backwards" });
  }
}
