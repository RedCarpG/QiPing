// @ts-check
// 自己会动的东西（杯上热气、树影摇、浮尘飘、夜里火光跳、开局镜头）共用的走表法：按墙上的钟走，但一帧最多走 ANIM_STEP 毫秒
// （帧本来就隔得比这长的循环，最多走它自己的一帧再宽一点），卡住的那一下过去以后不追：接着上一帧往下动，不一下跳到「本该在」的地方。
// 卡顿（开局算光、主线程忙）时画面就慢下来一点，不会卡完以后浮尘、树影、热气猛跳一截。

/** 一帧最多走多少毫秒。 */
export const ANIM_STEP = 50;

/**
 * 这一帧该走多少：dt（墙上的钟过了多久）最多 max(ANIM_STEP, frameMs × 1.5)；倒退、不是数都算 0。
 * frameMs：这个循环自己一帧多长（每秒 12 回的定时器是 83），定时器晚到一点不算卡。
 * @param {number} dt @param {number} [frameMs]
 */
export function animStep(dt, frameMs = 0) {
  if (!(dt > 0)) return 0;
  return Math.min(dt, Math.max(ANIM_STEP, frameMs * 1.5));
}

/**
 * 一只走表：now() 回动画的时间（毫秒）。第一次问从 start（没给就是墙上的钟那一刻）起，之后每问一次按 animStep 往前走。
 * 同一帧里问几次都一样（墙上的钟没走）。墙上的钟由 wall 给（默认 performance.now）。
 * @param {{ wall?: () => number, frameMs?: number, start?: number }} [o]
 */
export function createAnimClock(o = {}) {
  const wall = o.wall ?? (() => performance.now());
  const frameMs = o.frameMs ?? 0;
  /** @type {number | null} */
  let last = null;
  let t = 0;
  return {
    now() {
      const w = wall();
      if (last === null) t = o.start ?? w;
      else t += animStep(w - last, frameMs);
      last = w;
      return t;
    },
    /** 停过一阵（藏起来、没人在跟前）再接着走：这一下不算卡，也不追，从这里接着。 */
    resync() {
      if (last !== null) last = wall();
    },
  };
}
