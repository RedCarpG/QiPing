// 代码里把焦点放到按钮上（开新局、收起纸、关菜单）时，浏览器常当成用键盘走到的，画出焦点框；用鼠标的人看到的是一圈莫名的线。
// 这里统一管：上一下不是按键盘，focus() 就不带焦点框；按了键盘照浏览器的来。输入框不管（打字要看得出在哪），画布也不管。
// 棋盘的焦点框另有一套（main.js 的 #board.kbd）。

/** 单按这几个不算用键盘走（截图、切窗口、Ctrl 加滚轮）。 */
const MODS = new Set(["Shift", "Control", "Alt", "Meta", "CapsLock", "PrintScreen"]);
const TYPED = "canvas, input:not([type=button], [type=checkbox], [type=radio], [type=range]), textarea, select, [contenteditable]";

export function quietFocus(/** @type {any} */ win = window) {
  const proto = win.HTMLElement.prototype;
  const raw = proto.focus;
  let keys = false;
  win.addEventListener("keydown", (/** @type {KeyboardEvent} */ e) => void (MODS.has(e.key) || (keys = true)), true);
  win.addEventListener("pointerdown", () => void (keys = false), true);
  proto.focus = function (/** @type {any} */ o) {
    if (keys || (o && "focusVisible" in o) || this.matches(TYPED)) return raw.call(this, o);
    return raw.call(this, { ...o, focusVisible: false });
  };
}
