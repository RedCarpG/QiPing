// 小笺：题签里她那一句的位置换成一张纸（游历的题、残局、启蒙做错了）。
// 一枚印（「错」「败」），一排小印，一行小字，下面是她那一句，最底下可以再写一行怎么接着来。
// 样子在 web/css/journey.css 的 .jr-oops（游历先有的，名字照旧）。

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

/**
 * @param {{ seal: string, marks?: string[], left?: string, text: string, label?: string, tip?: string, cls?: string }} o
 *   seal：印上的字；marks：一排小印，每枚一个 class（""：实的、"spent"：用掉裂开、"off"：还没到的空框）；
 *   left：小印右边那一行小字；text：她那一句（挂 pr-say，题签逐字写出来）；label：读屏念的整句（默认 text）；
 *   tip：最底下一行（「点一下棋盘回到题面」）；cls：外框多加的 class。
 */
export function slipNode({ seal, marks = [], left = "", text, label, tip, cls = "" }) {
  const box = el("div", `jr-oops${cls ? ` ${cls}` : ""}`);
  box.setAttribute("role", "status");
  const head = el("div", "jr-oops-head");
  head.append(el("span", "jr-oops-seal", seal));
  if (marks.length) {
    const row = el("span", "jr-oops-lives");
    row.setAttribute("aria-hidden", "true");
    for (const m of marks) row.append(el("i", m));
    head.append(row);
  }
  if (left) head.append(el("span", "jr-oops-left", left));
  const why = el("p", "pr-say jr-oops-why", text);
  why.setAttribute("aria-label", label ?? text);
  why.setAttribute("aria-live", "polite");
  box.append(head, why);
  if (tip) box.append(el("p", "jr-oops-tip", tip));
  return box;
}

/** 残局、启蒙做错了帮到第几步（primer.js 的 levelForErrors：1 说方向、2 标一处、3 摆一遍）：小印一级一枚，小字写这一级。 */
const HELP = ["", "给你指个方向", "给你标了一处", "我摆一遍给你看"];
export function helpSlip(level, text) {
  const lv = Math.max(1, Math.min(3, level));
  return { seal: "错", marks: [1, 2, 3].map((k) => (k <= lv ? "" : "off")), left: HELP[lv], text };
}
