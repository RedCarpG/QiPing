// @ts-check
/**
 * 空闲时预热的活（落子的手、终局大字、换盘预备）：开局那一下（棋盘滑、罐换、墨雾）在动时不做，等它停了再排。
 * requestIdleCallback 在两帧之间的空当也会叫，预热一次几十到几百毫秒，挤进滑动里就是掉帧；超时（timeout）到了更是不管忙不忙都跑。
 * main.js 用 setBusy 给「现在在动吗」；没给时从不算忙（测试、单独用的页）。
 */

/** @type {() => boolean} */
let busy = () => false;
/** 忙着时隔多久再看一次（毫秒）。 */
const RECHECK_MS = 150;

/** @param {() => boolean} f */
export const setBusy = (f) => {
  busy = f;
};
export const isBusy = () => busy();

/**
 * 等一次空闲再叫 fn；那时还在忙就往后挪，直到不忙。没有 requestIdleCallback 就隔 300 毫秒。
 * @param {(deadline?: IdleDeadline) => void} fn @param {number} timeout requestIdleCallback 最多等多久
 */
export function idleQuiet(fn, timeout) {
  const run = (/** @type {IdleDeadline | undefined} */ d) => (busy() ? setTimeout(() => idleQuiet(fn, timeout), RECHECK_MS) : fn(d));
  if (typeof requestIdleCallback === "function") requestIdleCallback(run, { timeout });
  else setTimeout(run, 300);
}
