// @ts-check
// 换棋种时棋盘那一大块（#wrap：棋盘、右栏、盘边的字、桌上的罐和盒……，左列的签不在里面）怎么换：
//   有那种棋存好的整桌画面（still，web/board-stills.js）：点下去只把它淡进来盖住旧桌，这一段什么都不算；
//   淡完、画面停住以后才在它底下真的摆新盘，光也好了再把它拿掉。摆新盘会把显卡占满，和动画同时走动画就一顿一顿。
//   没有存好的（刚打开就点、刚改过窗口大小）才照下面这样走，也是先暗完再摆：
//   点下去：先把 #wrap 照原样抄一份（DOM 抄一份，画布逐张抄像素），盖在原处，慢慢淡下去（光影开着时不透明，只像灯暗下去）；
//   真的 #wrap 同时藏起来（透明度 0），底下照新棋种排、摆新盘——所以右栏、罐、盒不会在点下去那一刻就跳成新的。
//   光影开着时暗完再摆（lead）；新盘的光也好了（ready）才往下。
//   摆好：真的 #wrap 显出来、抄的那份从淡到的地方接着淡没，中间没有空着的盘位；淡完把抄的那份拿掉。
//   兜底：点下去过了 HINT_MS 还没摆好，才在旧盘上淡淡画出新盘的线（CSS 的 animation-delay 起步）；摆好马上收。
//   动效「少」同样的时长、只淡（线直接是画好的样子）；「关」（没挑过、系统开了减少动态效果也是）直接同步换，什么都不挂。
//   都是有尽头的动画，换完页面上什么都不留；等着时 #wrap 挂 aria-busy。样子在 css/board.css「换棋种」。

import { copyOf } from "./board-stills.js";
import { idleQuiet } from "./idle-quiet.js";

/**
 * 点下去多久开始摆新盘（没给 lead 时；等抄的那份画出来、动起来就行）、
 * 交叉淡入多久、等多久才画兜底的线（毫秒；后两个和 css/board.css 一致）。COVER_MS：入场糊着的棋桌多久盖严（base.css 的 .boot-swap）。
 */
export const SWAP_OUT_MS = 50;
const COVER_MS = 300;
export const SWAP_IN_MS = 500;
export const HINT_MS = 1000;
/** 存好的画面淡进来多久、淡完再等多久才动手摆、摆好以后它淡没多久（前后两个和 css/board.css 的 .bs-still 一致）。 */
export const STILL_IN_MS = 450;
const STILL_REST_MS = 70;
export const STILL_OUT_MS = 200;

/**
 * @typedef {{ left: number, top: number, width: number, height: number }} Rect
 * @param {{ wrap: HTMLElement, board: () => Rect | null, next: () => { kind: string, n: number }, reduced: () => boolean,
 *   timers?: { setTimeout: typeof setTimeout, clearTimeout: typeof clearTimeout }, doc?: Document, ready?: (go: () => void) => void, lead?: () => number }} o
 *   ready：新盘摆完以后，等它的光好了再叫 go（没给马上叫）；这一段旧盘照旧盖着
 *   lead：没有存好的画面时，点下去多久开始摆（默认 SWAP_OUT_MS）
 *   board：旧盘在哪（兜底的线画在那儿；藏着回 null）；next：要换成哪种棋、几路（点下去、改完偏好以后问）
 */
export function createBoardSwap({ wrap, board, next, reduced, timers = globalThis, doc = document, ready = (go) => go(), lead = () => SWAP_OUT_MS }) {
  /** @type {ReturnType<typeof setTimeout> | null} */
  let out = null;
  /** 新盘摆完了、等它的光好（ready）：第几次等，0 没在等。 */
  let hold = 0;
  let holds = 0;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let fin = null;
  /** @type {(() => void) | null} */
  let pending = null;
  /** @type {HTMLElement | null} */
  let lines = null;
  /** @type {HTMLElement | null} */
  let ghost = null;
  /** 正淡进来的画面底下还垫着的几张（旧桌的抄本、上一张没淡完的画面），它盖严了就拿掉。 @type {HTMLElement[]} */
  let under = [];
  /** @type {Rect | null} */
  let rect = null;
  let t0 = 0;
  let hidden = false;
  const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
  /** @type {(() => void)[]} */
  let waiting = [];
  const settle = (done = true) => {
    if (fin !== null) timers.clearTimeout(fin);
    fin = null;
    wrap.classList.remove("bs-in", "bs-under");
    bare();
    ghost?.remove();
    ghost = null;
    if (done && out === null && !hold) flush();
  };
  /** 换完了（淡入也走完了）：叫等着的。 */
  const flush = () => {
    const fns = waiting;
    waiting = [];
    for (const f of fns) f();
  };
  const bare = () => {
    for (const e of under) e.remove();
    under = [];
  };
  /** 摆新盘、等它的光好、把盖着的揭开。 */
  const lay = () => {
    out = null;
    bare();
    const fn = pending;
    pending = null;
    try {
      fn?.();
    } finally {
      const at = (hold = ++holds);
      ready(() => {
        // 等的时候又点了别的：那一下自己会再来
        if (hold !== at) return;
        const show = () => {
          if (hold !== at) return;
          hold = 0;
          const still = !!ghost?.classList.contains("bs-still");
          unarm();
          if (hidden) return settle();
          if (!still) wrap.classList.add("bs-in");
          ghost?.classList.add("gone");
          fin = timers.setTimeout(settle, still ? STILL_OUT_MS : SWAP_IN_MS);
        };
        // 上面盖着的那张自己也要淡进来：没盖严以前不揭
        const left = hidden ? COVER_MS - (now() - t0) : 0;
        if (left > 0) timers.setTimeout(show, left);
        else show();
      });
    }
  };
  const unarm = () => {
    lines?.remove();
    lines = null;
    wrap.classList.remove("bs-out");
    wrap.removeAttribute("aria-busy");
  };
  return {
    /**
     * 换：before 是点下去那一刻要做的（改偏好、重排，真的 #wrap 这时藏着），swap 是摆新盘那一段（同步）。
     * covered：上面另有东西盖着（入场那张糊着的棋桌），新盘摆好就算完，不再等看不见的淡入。
     * still：那种棋存好的整桌画面（没有 null）；有它时 before 不要动 #wrap 里的样子（还看得见）。
     * 淡的时候又点了：照旧盖着最早那一份，before 照做，swap 换成最后点的那一下，兜底的线换成那一种、到点的时刻不变。
     */
    run(/** @type {() => void} */ before, /** @type {() => void} */ swap, covered = false, /** @type {HTMLElement | null} */ still = null) {
      hidden = covered;
      if (reduced()) {
        if (out !== null) timers.clearTimeout(out);
        out = null;
        hold = 0;
        pending = null;
        still = null;
        settle(false);
        unarm();
        before();
        swap();
        flush();
        return;
      }
      pending = swap;
      if (still) {
        if (out !== null) timers.clearTimeout(out);
        if (out === null && !hold) settle(false);
        hold = 0;
        lines?.remove();
        lines = null;
        if (ghost) under.push(ghost);
        ghost = still;
        still.classList.add("bs-ghost", "bs-still");
        wrap.classList.add("bs-under");
        wrap.setAttribute("aria-busy", "true");
        (under.at(-1) ?? wrap).after(still);
        before();
        out = timers.setTimeout(lay, STILL_IN_MS + STILL_REST_MS);
        return;
      }
      if (out === null && !hold) {
        settle(false);
        t0 = now();
        rect = board();
        ghost = copyOf(wrap);
        ghost.classList.add("bs-ghost");
        wrap.after(ghost);
        wrap.classList.add("bs-out");
        wrap.setAttribute("aria-busy", "true");
      }
      before();
      lines?.remove();
      // 盖着的是存好的画面：桌上已经有新盘了，不画线
      lines = ghost?.classList.contains("bs-still") ? null : drawHint(doc, rect, next(), HINT_MS - (now() - t0));
      if (out !== null) return;
      hold = 0;
      out = timers.setTimeout(lay, lead());
    },
    /** 换完、淡入也走完了再叫 fn（没在换就马上叫）。 */
    after(/** @type {() => void} */ fn) {
      if (out === null && fin === null && !hold) return fn();
      waiting.push(fn);
    },
    /** 还没换上（淡到一半那一段）。 */
    get busy() {
      return out !== null || hold > 0;
    },
    /** 还在动：从点下去到盖着的那张淡没（预热、读回让开这一整段）。 */
    get moving() {
      return out !== null || hold > 0 || fin !== null;
    },
  };
}

/**
 * 兜底的线：新盘的横竖线，按那种棋的路数在旧盘的位置排（象棋 9 × 10、楚河那一格中间的竖线断开）。
 * 一点下去就摆好（看不见），过了 HINT_MS 才由 CSS 淡出来、一根根画。
 */
function drawHint(/** @type {Document} */ doc, /** @type {Rect | null} */ r, /** @type {{ kind: string, n: number }} */ spec, /** @type {number} */ wait) {
  if (!r || !(r.width > 0 && r.height > 0)) return null;
  const { kind } = spec;
  const box = doc.createElement("div");
  box.className = "bs-hint";
  box.setAttribute("aria-hidden", "true");
  Object.assign(box.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
  box.style.setProperty("--bs-wait", `${Math.round(Math.max(0, wait)) / 1000}s`);
  const side = Math.min(r.width, r.height);
  const xq = kind === "xiangqi";
  const cols = xq ? 9 : spec.n;
  const rows = xq ? 10 : spec.n;
  const step = xq ? side / 10.6 : side / (spec.n + 1);
  const w = step * (cols - 1);
  const h = step * (rows - 1);
  const x0 = (r.width - w) / 2;
  const y0 = (r.height - h) / 2;
  // 线多（19 路）时一根接一根挨得紧一点，整盘画完都在 0.6 秒上下
  const gap = 0.3 / Math.max(rows, cols);
  /** @param {string} cls @param {Record<string, string>} st @param {number} d */
  const line = (cls, st, d) => {
    const e = doc.createElement("i");
    e.className = cls;
    Object.assign(e.style, st);
    e.style.setProperty("--d", `${d.toFixed(3)}s`);
    box.append(e);
  };
  for (let k = 0; k < rows; k++) line("h", { left: `${x0}px`, top: `${y0 + k * step}px`, width: `${w}px` }, k * gap);
  for (let k = 0; k < cols; k++) {
    const spans = xq && k > 0 && k < cols - 1 ? [[0, 4], [5, 9]] : [[0, rows - 1]];
    for (const [a, b] of spans) line("v", { left: `${x0 + k * step}px`, top: `${y0 + a * step}px`, height: `${(b - a) * step}px` }, 0.1 + k * gap);
  }
  doc.body.append(box);
  return box;
}

/**
 * 第一张棋盘出来以后，闲着时把另外几种棋的盘面纹理、子的小图先画一遍（只一遍，不循环）：
 * 第一次换过去时就不用当场建（象棋 32 个子、围棋的盘面纹理，慢的机器上能省下一两百毫秒）。
 * 一次空闲只做一种（各几十毫秒），正在换的那一种、已经做过的跳过；窗口藏着时等它回来再做。
 * @param {{ kinds: readonly string[], current: () => string, warm: (k: string) => void,
 *   idle?: (fn: () => void) => void, hidden?: () => boolean, onShow?: (fn: () => void) => void }} o
 * @returns {{ start(): void, readonly done: boolean }}
 */
export function createWarmup({ kinds, current, warm, idle = idleOnce, hidden = () => typeof document !== "undefined" && document.hidden, onShow = showOnce }) {
  const left = new Set(kinds);
  let started = false;
  const step = () => {
    if (hidden()) return onShow(() => idle(step));
    left.delete(current());
    const k = left.values().next().value;
    if (k === undefined) return;
    left.delete(k);
    try {
      warm(k);
    } finally {
      if (left.size) idle(step);
    }
  };
  return {
    start() {
      if (started) return;
      started = true;
      idle(step);
    },
    get done() {
      return started && left.size === 0;
    },
  };
}

/** 等一次空闲（最多等 2 秒；开局那一下在动时往后挪，见 idle-quiet.js）。 */
function idleOnce(/** @type {() => void} */ fn) {
  idleQuiet(() => fn(), 2000);
}

/** 窗口再露出来时叫一次。 */
function showOnce(/** @type {() => void} */ fn) {
  const on = () => {
    if (document.hidden) return;
    document.removeEventListener("visibilitychange", on);
    fn();
  };
  document.addEventListener("visibilitychange", on);
}
