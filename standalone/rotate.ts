// 单独运行的网页版（不是桌面版，也不在 Cirra 里）：手机竖着拿时盖一层纸，请人横过来下（棋枰只做横的版式）；
// 电脑浏览器窗口拉得比宽版式还窄（宽不到 600，web/main.js 的 NARROW）时盖同一种纸，请人把窗口拉宽一点。
//   · 「竖着」且「手指点的」（pointer: coarse）：横过来；不是这样、窗口又太窄：拉宽。两样都中先说横过来
//   · 窗口一变就重看；够了纸就收掉
//   · 方向一变就重看；横过来纸就收掉
//   · 顺手试一下锁横屏（screen.orientation.lock）：只有全屏、装成应用时才成，不成就算了
//   · 纸是静的：不转、不闪（减少动态效果也一样）
// standalone/window.ts 在网页版里叫 installRotateHint。

/* eslint-disable @typescript-eslint/no-explicit-any */

/** 要请人横过来的时候。 */
export const PORTRAIT_TOUCH = "(orientation: portrait) and (pointer: coarse)";

export const ROTATE_TITLE = "把手机横过来下";
export const ROTATE_NOTE = "横着拿，棋盘才看得清。";

/** 窗口比宽版式还窄（web/main.js 的 NARROW = 600）。 */
export const TOO_NARROW = "(max-width: 599.98px)";
export const WIDEN_TITLE = "把窗口拉宽一点";
export const WIDEN_NOTE = "棋桌要宽一点的窗口才摆得下。";

/** 一只手机侧过来、旁边一道弯箭头（静的，跟字一个颜色）。 */
const GLYPH =
  '<svg width="72" height="72" viewBox="0 0 72 72" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
  '<rect x="14" y="30" width="44" height="26" rx="4" />' +
  '<path d="M52 37v12" opacity=".5" />' +
  '<path d="M22 22a20 20 0 0 1 28 -4" />' +
  '<path d="M50 12v6h-6" />' +
  "</svg>";

/** 一扇窗、左右两道往外的箭头（静的，跟字一个颜色）。 */
const WIDEN_GLYPH =
  '<svg width="72" height="72" viewBox="0 0 72 72" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
  '<rect x="22" y="20" width="28" height="32" rx="3" />' +
  '<path d="M22 27h28" opacity=".5" />' +
  '<path d="M16 36h-10M10 32l-4 4 4 4" />' +
  '<path d="M56 36h10M62 32l4 4-4 4" />' +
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
  /** 照现在的方向、窗口宽窄显示或收起（变了会自己叫）。 */
  update(): void;
  /** 纸现在盖着没有。 */
  shown(): boolean;
  /** 盖着的是哪一张：横过来 / 拉宽；没盖 null。 */
  kind(): "rotate" | "widen" | null;
}

/**
 * 装上「横过来」「拉宽一点」那张纸。win 要有 matchMedia（没有就什么都不做，回 null）。
 * 纸第一次要盖时才做出来，挂在 body 上；收起时 hidden（display:none）；换一种说法只换上面的图和字。
 */
export function installRotateHint(win: any, doc: any): RotateHint | null {
  const mq = win?.matchMedia?.(PORTRAIT_TOUCH);
  if (!mq) return null;
  const narrow = win.matchMedia(TOO_NARROW);
  let el: any = null;
  let glyph: any = null;
  let title: any = null;
  let note: any = null;
  let now: "rotate" | "widen" | null = null;

  const make = () => {
    el = doc.createElement("div");
    el.id = "standalone-rotate";
    // 盖住整页、读屏会念出来；纸上没有能点的东西，不抢焦点
    el.setAttribute("role", "alert");
    el.setAttribute("aria-live", "assertive");
    el.style.cssText =
      "position:fixed;inset:0;z-index:2147483645;zoom:calc(1 / var(--stage-k, 1));display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;" +
      "padding:24px;text-align:center;box-sizing:border-box;" +
      // 跟页面的主题走（web/theme.css 的宣纸 / 夜墨），变量没载到时退回浅色的纸
      "background:var(--bg-grad, #f0e8d7);color:var(--text, #231c16);" +
      'font:16px/1.7 var(--font-song, "Songti SC", "SimSun", serif);';
    glyph = doc.createElement("div");
    glyph.style.cssText = "color:var(--muted, rgb(35 28 22 / 0.62));margin-bottom:6px";
    title = doc.createElement("b");
    title.style.cssText = "font-size:20px;font-weight:600;letter-spacing:.08em";
    note = doc.createElement("span");
    note.style.cssText = "font-size:14px;color:var(--muted, rgb(35 28 22 / 0.62))";
    el.append(glyph, title, note);
    (doc.body ?? doc.documentElement).appendChild(el);
  };

  const update = () => {
    const want = mq.matches ? "rotate" : narrow?.matches ? "widen" : null;
    if (want) {
      if (!el) make();
      if (want !== now) {
        glyph.innerHTML = want === "rotate" ? GLYPH : WIDEN_GLYPH;
        title.textContent = want === "rotate" ? ROTATE_TITLE : WIDEN_TITLE;
        note.textContent = want === "rotate" ? ROTATE_NOTE : WIDEN_NOTE;
      }
      el.hidden = false;
      el.style.display = "flex";
      if (want === "rotate") tryLockLandscape(win.screen);
    } else if (el) {
      // 行内的 display:flex 盖过 hidden，两样一起收
      el.hidden = true;
      el.style.display = "none";
    }
    now = want;
  };

  for (const q of [mq, narrow]) {
    if (!q) continue;
    if (q.addEventListener) q.addEventListener("change", update);
    else q.addListener?.(update);
  }
  update();
  return { update, shown: () => !!el && !el.hidden, kind: () => now };
}
