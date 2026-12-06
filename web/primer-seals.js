// @ts-check
// 启蒙课表顶上的一排印（围棋、象棋共用）：一课一枚，印上是这一课的名字（一两个字，两个字竖着排）。学过的朱底，正在学的朱框，考过没学的墨框，没学的淡虚框；
// 选着的那枚下面一道墨。点一枚就选那一课（和点课表那一行一样）。读屏照旧念课表那一列，这一排不念。

/**
 * @param {{ name: string }[]} lessons 课（name 是印上那个字）
 * @param {(k: number) => string} stateOf 第 k 课学到哪：done · skipped · learning · todo
 * @param {number} sel 选着第几课
 * @param {(k: number) => void} onPick 点了第 k 枚
 * @param {(k: number) => string} titleOf 悬停写什么（「第一课 · 气 · 学过」）
 */
const NUMS = "一二三四五六七八九十";

export function lessonSeals(lessons, stateOf, sel, onPick, titleOf) {
  const row = document.createElement("div");
  row.className = "pr-seals";
  row.setAttribute("aria-hidden", "true");
  lessons.forEach((l, k) => {
    const b = document.createElement("button");
    b.type = "button";
    b.tabIndex = -1;
    b.className = `pr-seal ${stateOf(k)}${k === sel ? " sel" : ""}${l.name.length > 1 ? " two" : ""}`;
    b.textContent = l.name;
    // 印下一行小字：第几课（一、二……）
    const no = document.createElement("span");
    no.className = "no";
    no.textContent = NUMS[k] ?? String(k + 1);
    b.append(no);
    b.title = titleOf(k);
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      onPick(k);
    });
    row.append(b);
  });
  return row;
}
