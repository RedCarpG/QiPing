// 学会了就不再写的提示：做过一次这件事（从天元开过一局、复盘过一局）以后，那几行说明字收起来或挪进悬停。
// 记在偏好的 hintsSeen 里（src/prefs.ts 清洗）。

/** 有哪几种：tengen 从天元（河界）开过一局；review 复盘过一局。 */
export const HINTS = /** @type {const} */ (["tengen", "review"]);

/**
 * 这一样学会了没有。
 * @param {{ hintsSeen?: string[] }} prefs
 * @param {(typeof HINTS)[number]} id
 */
export function hintSeen(prefs, id) {
  return !!prefs.hintsSeen?.includes(id);
}

/**
 * 记下学会了这一样；原来就记着的回 false（不用再存）。
 * @param {{ hintsSeen?: string[] }} prefs
 * @param {(typeof HINTS)[number]} id
 */
export function markHint(prefs, id) {
  if (hintSeen(prefs, id)) return false;
  prefs.hintsSeen = [...(prefs.hintsSeen ?? []), id];
  return true;
}
