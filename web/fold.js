// 侧边栏的长说明默认收起：游历的规矩、卡的长说明、残局那一句规矩默认只露一行，
// 后面一个「展开」按钮，点开才全；再点「收起」。键盘：Tab 到按钮、回车 / 空格；读屏：按钮带 aria-expanded、aria-controls。
// 一行放得下的不加按钮。展开过的记在这次打开小窗的内存里（页面常整页重画，重画以后还照样展开着）；不存盘。
// 渐隐 +「往下还有」（main.js 的 SCROLLERS、markOverflow）照旧，这里只管每一段自己。

/** 哪些算长说明：规矩那一段（.pr-rule）、带着的卡每一张（.jr-hand li）。 */
export const FOLD_SELECTOR = "p.pr-rule, .jr-hand li";
/** 设置页里固定的长说明（main.js 改字的那几段不收，改字会冲掉按钮）。 */
export const SET_FOLD_SELECTOR = ".note.fold-note";

/** 展开过的（按那一段的字记）。 */
const opened = new Set();
let seq = 0;

/** 这一段的字（不算按钮）。 */
const keyOf = (el) => (el.querySelector(".fold-text") ?? el).textContent.trim();

/** 按钮上的字、读屏念的。 */
export const foldLabel = (open) => (open ? "收起" : "展开");

function setOpen(el, open) {
  const btn = el.querySelector(".fold-btn");
  el.dataset.fold = open ? "open" : "closed";
  btn.setAttribute("aria-expanded", String(open));
  btn.textContent = foldLabel(open);
}

/**
 * 把 box 里的长说明包成「一行 + 展开」。每次整页重画以后调（renderPage 之后）。
 * @param {HTMLElement} box
 * @param {{ onToggle?: () => void, focusKey?: string | null, selector?: string }} [o] onToggle：展开收起以后（高度变了，重算「往下还有」）；
 *   focusKey：重画前焦点在哪一段的按钮上（foldFocusKey 取），重画后放回去；selector：哪些算长说明（默认 FOLD_SELECTOR；
 *   设置页用 SET_FOLD_SELECTOR）
 */
export function foldLong(box, { onToggle, focusKey = null, selector = FOLD_SELECTOR } = {}) {
  for (const el of box.querySelectorAll(selector)) {
    if (el.querySelector(".fold-btn")) continue;
    const text = document.createElement("span");
    text.className = "fold-text";
    text.id = `fold-${++seq}`;
    text.append(...el.childNodes);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "fold-btn";
    btn.setAttribute("aria-controls", text.id);
    el.classList.add("fold");
    el.append(text, btn);
    const key = keyOf(el);
    setOpen(el, opened.has(key));
    btn.addEventListener("click", () => {
      const open = el.dataset.fold !== "open";
      if (open) opened.add(key);
      else opened.delete(key);
      setOpen(el, open);
      onToggle?.();
    });
    if (focusKey !== null && key === focusKey) btn.focus({ preventScroll: true });
  }
  measureFolds(box);
}

/** 收着的那几段：一行放得下就不露按钮（宽度变了、抽屉拉开以后再量一遍）。 */
export function measureFolds(box) {
  for (const el of box.querySelectorAll(".fold")) {
    const text = el.querySelector(".fold-text");
    const btn = el.querySelector(".fold-btn");
    if (el.dataset.fold === "open") {
      btn.hidden = false;
      continue;
    }
    // 还没排版（那一页藏着）：先留着按钮，露出来再量
    if (!text.clientWidth) continue;
    btn.hidden = text.scrollWidth <= text.clientWidth + 1;
  }
}

/** 焦点在哪一段的「展开 / 收起」上（整页重画前取，重画后传给 foldLong）。 */
export function foldFocusKey(box) {
  const a = document.activeElement;
  return a && a.classList?.contains("fold-btn") && box.contains(a) ? keyOf(a.parentElement) : null;
}

/** 测试用：忘掉展开过的。 */
export const resetFolds = () => opened.clear();
