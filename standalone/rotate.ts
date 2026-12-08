// 单独运行的网页版（不是桌面版，也不在 Cirra 里）：手机竖着拿时盖一层纸，请人横过来下（棋枰只做横的版式）。
//   · 只看「竖着」且「手指点的」（pointer: coarse）：电脑浏览器窗口拉窄了不管
//   · 方向一变就重看；横过来纸就收掉
//   · 顺手试一下锁横屏（screen.orientation.lock）：只有全屏、装成应用时才成，不成就算了
//   · 纸是静的：不转、不闪（减少动态效果也一样）
// standalone/window.ts 在网页版里叫 installRotateHint。

/* eslint-disable @typescript-eslint/no-explicit-any */

/** 要请人横过来的时候。 */
export const PORTRAIT_TOUCH = "(orientation: portrait) and (pointer: coarse)";

export const ROTATE_TITLE = "把手机横过来下";
export const ROTATE_NOTE = "横着拿，棋盘才看得清。";

/** 一只手机侧过来、旁边一道弯箭头（静的，跟字一个颜色）。 */
const GLYPH =
  '<svg width="72" height="72" viewBox="0 0 72 72" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
  '<rect x="14" y="30" width="44" height="26" rx="4" />' +
  '<path d="M52 37v12" opacity=".5" />' +
  '<path d="M22 22a20 20 0 0 1 28 -4" />' +
  '<path d="M50 12v6h-6" />' +
  "</svg>";

/** 试着锁横屏；浏览器不让（没全屏、没装成应用、没有这个接口）就算了。 */
export function tryLockLandscape(screen: any): void {
  try {
    const p = screen?.orientation?.lock?.("landscape");
    p?.catch?.(() => {});
  } catch {
    /* 不让锁就不锁 */
  }
}

export interface RotateHint {
  /** 照现在的方向显示或收起（方向变了会自己叫）。 */
  update(): void;
  /** 纸现在盖着没有。 */
  shown(): boolean;
}

/**
 * 装上「横过来」那张纸。win 要有 matchMedia（没有就什么都不做，回 null）。
 * 纸第一次要盖时才做出来，挂在 body 上；收起时 hidden（display:none）。
 */
export function installRotateHint(win: any, doc: any): RotateHint | null {
  const mq = win?.matchMedia?.(PORTRAIT_TOUCH);
  if (!mq) return null;
  let el: any = null;

  const make = () => {
    el = doc.createElement("div");
    el.id = "standalone-rotate";
    // 盖住整页、读屏会念出来；纸上没有能点的东西，不抢焦点
    el.setAttribute("role", "alert");
    el.setAttribute("aria-live", "assertive");
    el.style.cssText =
      "position:fixed;inset:0;z-index:2147483645;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;" +
      "padding:24px;text-align:center;box-sizing:border-box;" +
      // 跟页面的主题走（web/theme.css 的宣纸 / 夜墨），变量没载到时退回浅色的纸
      "background:var(--bg-grad, #f0e8d7);color:var(--text, #231c16);" +
      'font:16px/1.7 var(--font-song, "Songti SC", "SimSun", serif);';
    const glyph = doc.createElement("div");
    glyph.style.cssText = "color:var(--muted, rgb(35 28 22 / 0.62));margin-bottom:6px";
    glyph.innerHTML = GLYPH;
    const title = doc.createElement("b");
    title.textContent = ROTATE_TITLE;
    title.style.cssText = "font-size:20px;font-weight:600;letter-spacing:.08em";
    const note = doc.createElement("span");
    note.textContent = ROTATE_NOTE;
    note.style.cssText = "font-size:14px;color:var(--muted, rgb(35 28 22 / 0.62))";
    el.append(glyph, title, note);
    (doc.body ?? doc.documentElement).appendChild(el);
  };

  const update = () => {
    if (mq.matches) {
      if (!el) make();
      el.hidden = false;
      el.style.display = "flex";
      tryLockLandscape(win.screen);
    } else if (el) {
      // 行内的 display:flex 盖过 hidden，两样一起收
      el.hidden = true;
      el.style.display = "none";
    }
  };

  if (mq.addEventListener) mq.addEventListener("change", update);
  else mq.addListener?.(update);
  update();
  return { update, shown: () => !!el && !el.hidden };
}
