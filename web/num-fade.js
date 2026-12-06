// @ts-check
// 子上的手数淡入淡出（下一版）：
// 进复盘、看以前的局时手数一个个淡出来；退出复盘淡掉；复盘里往后走一手，新落的那颗的手数也淡出来，往回退时还留着的子不闪。
// 按格子记：每一格上次标的是什么、从什么时候开始淡、往哪个方向淡。纯算，不碰画布；五子棋、围棋的棋盘各用一份。
// 动效「关」直接是最后的样子；「少」短一点。

/** 淡一次多久（毫秒）。 */
export const NUM_FADE_MS = 320;
/** 动效「少」时。 */
export const NUM_FADE_LESS_MS = 140;

const ease = (/** @type {number} */ t) => t * t * (3 - 2 * t);

/**
 * @returns {{
 *   step(now: number, want: Map<number, string>, has: (cell: number) => boolean, ms: number): { list: { cell: number, text: string, alpha: number }[], busy: boolean },
 *   clear(): void,
 * }}
 */
export function numFade() {
  /** @type {Map<number, { text: string, t0: number, from: number, out: boolean }>} */
  const seen = new Map();
  /** @param {{ t0: number, from: number, out: boolean }} s @param {number} now @param {number} ms */
  const alphaOf = (s, now, ms) => {
    const t = ms <= 0 ? 1 : Math.min(1, Math.max(0, (now - s.t0) / ms));
    const e = ease(t);
    return s.out ? s.from * (1 - e) : s.from + (1 - s.from) * e;
  };
  return {
    /**
     * want：这一帧要标的（格子 → 字）；has：这一格现在有没有子（没子了的不再画淡出）；ms：淡多久，0 是不淡。
     * 回这一帧该画的（含正在淡掉的）和要不要再画一帧。
     */
    step(now, want, has, ms) {
      if (ms <= 0) {
        seen.clear();
        for (const [cell, text] of want) seen.set(cell, { text, t0: -Infinity, from: 1, out: false });
        return { list: [...want].map(([cell, text]) => ({ cell, text, alpha: 1 })), busy: false };
      }
      for (const [cell, text] of want) {
        const s = seen.get(cell);
        if (!s) seen.set(cell, { text, t0: now, from: 0, out: false });
        else if (s.out || s.text !== text) seen.set(cell, { text, t0: now, from: s.text === text ? alphaOf(s, now, ms) : 0, out: false });
      }
      for (const [cell, s] of seen) {
        if (want.has(cell)) continue;
        if (!has(cell)) seen.delete(cell);
        else if (!s.out) seen.set(cell, { text: s.text, t0: now, from: alphaOf(s, now, ms), out: true });
      }
      const list = [];
      let busy = false;
      for (const [cell, s] of seen) {
        const alpha = alphaOf(s, now, ms);
        if (now - s.t0 < ms) busy = true;
        if (s.out && alpha <= 0) {
          seen.delete(cell);
          continue;
        }
        list.push({ cell, text: s.text, alpha });
      }
      return { list, busy };
    },
    clear() {
      seen.clear();
    },
  };
}
