// 代码里把焦点放到「开始」上（入场收走、收起纸）时，浏览器常当成用键盘走到的，画出焦点框；用鼠标的人看到的是一圈莫名的线。
// 上一下不是按键盘，这颗按钮的 focus() 就不带焦点框；按了键盘照浏览器的来。
// 只管给了的那颗，不整页一起管：菜单、游历这些地方 :focus-visible 是「选中的那一项」的样子（一笔朱墨、签提起来），不是多余的框。

/** 单按这几个不算用键盘走（截图、切窗口、Ctrl 加滚轮）。 */
const MODS = new Set(["Shift", "Control", "Alt", "Meta", "CapsLock", "PrintScreen"]);

export function quietFocus(/** @type {HTMLElement} */ el, /** @type {any} */ win = window) {
  let keys = false;
  win.addEventListener("keydown", (/** @type {KeyboardEvent} */ e) => void (MODS.has(e.key) || (keys = true)), true);
  win.addEventListener("pointerdown", () => void (keys = false), true);
  const raw = el.focus;
  el.focus = (/** @type {any} */ o) => raw.call(el, keys ? o : { ...o, focusVisible: false });
}
