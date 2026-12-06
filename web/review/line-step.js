// @ts-check
// 复盘里一步步摆的那条线（「摆出该下的 / 该走的」、争一手罚你的那条）停在第几手。纯函数，页面（web/review/page.js）和测试都引。

/** 一条线最多摆几手（围棋、象棋、五子棋争一手一样）。 */
export const LINE_MAX = 6;

/**
 * 停在第几手：saved 是 rv.lineStep（{ show, at, k }，记着上次摆到哪）。只对同一条线有效（同一个开关、停在同一手），
 * 换了线回第 1 手；夹在 1..len。没有线（len 为 0）回 0。
 * @param {{ show: string | null, at: number, k: number } | null | undefined} saved
 * @param {string | null} show
 * @param {number} at
 * @param {number} len
 */
export function stepOf(saved, show, at, len) {
  if (!(len > 0)) return 0;
  const k = saved && saved.show === show && saved.at === at ? saved.k : 1;
  return Math.max(1, Math.min(len, k));
}

/**
 * 摆到第 to 手（夹在 1..len）以后要记下的样子；没变（已经在头上、尾上，或没有线）回 null。
 * @param {{ show: string | null, at: number, k: number } | null | undefined} saved
 * @param {string | null} show
 * @param {number} at
 * @param {number} len
 * @param {number} to 要摆到第几手
 */
export function stepTo(saved, show, at, len, to) {
  const now = stepOf(saved, show, at, len);
  const k = Math.max(1, Math.min(len, to));
  if (!now || k === now) return null;
  return { show, at, k };
}
