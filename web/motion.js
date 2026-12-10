// @ts-check
// 动效三档（docs/board-games-ui.md「手感基础」）：设置「看」那一段的「动效（Motion）：正常 · 少 · 关」。
// 整个页面只在这里判断「要不要动」：以前 main.js 和三个 board-view 各自问系统的「减少动态效果」，现在都问这里。
//   正常：拿起、落下、弹、浮、棋盘一颤都有。
//   少：不提、不弹、不浮、不震（淡入淡出、平移照旧）。
//   关：直接画成最后的样子（以前系统开了「减少动态效果」时的样子）。
// 没挑过（偏好里没有 motion）就跟系统：系统开了「减少动态效果」是「关」，没开是「正常」。
// 结果挂在 <html data-motion>（style.css 里「关」时停掉 CSS 的动画、过渡）。

/** @typedef {"normal" | "less" | "off"} Motion */

export const MOTIONS = /** @type {const} */ (["normal", "less", "off"]);

const mq = typeof window !== "undefined" ? window.matchMedia?.("(prefers-reduced-motion: reduce)") : null;
/** @type {Motion | null} */
let pref = null;
/** @type {Set<(m: Motion) => void>} */
const subs = new Set();

/** 系统要不要「减少动态效果」。 */
export const systemReduced = () => !!mq?.matches;

/** @param {unknown} m */
export const isMotion = (m) => m === "normal" || m === "less" || m === "off";

/** 现在是哪一档（挑过的照挑的，没挑过跟系统）。 @returns {Motion} */
export const motion = () => pref ?? (systemReduced() ? "off" : "normal");

/** 「关」：直接画成最后的样子（以前的 reduced）。 */
export const still = () => motion() === "off";

/** 「正常」：提、弹、浮、震都有。 */
export const full = () => motion() === "normal";

function apply() {
  const m = motion();
  if (typeof document !== "undefined") document.documentElement.dataset.motion = m;
  for (const f of subs) f(m);
}

/** 偏好里的那一项（没有 / 不认得的当作没挑过）。 */
export function setMotionPref(/** @type {unknown} */ p) {
  const next = isMotion(p) ? /** @type {Motion} */ (p) : null;
  const before = motion();
  pref = next;
  if (motion() !== before || typeof document === "undefined" || document.documentElement.dataset.motion !== motion()) apply();
}

/** 档位变了（挑了别的、系统设置变了）时叫。返回取消的函数。 */
export function onMotion(/** @type {(m: Motion) => void} */ fn) {
  subs.add(fn);
  return () => subs.delete(fn);
}

mq?.addEventListener?.("change", () => {
  if (!pref) apply();
});
apply();

// ── 界面上的小动画（WAAPI）：神色印盖一下、游历行人走一格……
// 播的都记着：窗口藏起来（visibilitychange）、宿主叫停（main.js 的 onPause）时一起跳到最后、停掉，不留着等。
/** @type {Set<Animation>} */
const live = new Set();

/**
 * 在 el 上播一段 WAAPI 动画（Element.animate），记下来好统一跳到最后。没有 animate（测试的假 DOM）回 null。
 * @param {Element} el
 * @param {Keyframe[]} frames
 * @param {KeyframeAnimationOptions} o
 */
export function play(el, frames, o) {
  if (!el.animate) return null;
  const a = el.animate(frames, o);
  live.add(a);
  const drop = () => live.delete(a);
  a.addEventListener("finish", drop);
  a.addEventListener("cancel", drop);
  return a;
}

/** 正在播的界面小动画都跳到最后。 */
export function finishPlays() {
  for (const a of [...live]) {
    try {
      a.finish();
    } catch {
      a.cancel();
    }
  }
}

if (typeof document !== "undefined" && typeof document.addEventListener === "function")
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) finishPlays();
  });
