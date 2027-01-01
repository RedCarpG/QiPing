// @ts-check
// 换棋种时棋盘那一大块（#wrap：棋盘、右栏、盘边的字、桌上的罐和盒……，左列的签不在里面）怎么换：
//   点下去：先把 #wrap 照原样抄一份（DOM 抄一份，画布逐张抄像素），盖在原处，慢慢淡下去（光影开着时不透明，只像灯暗下去）；
//   真的 #wrap 同时藏起来（透明度 0），底下照新棋种排、摆新盘——所以右栏、罐、盒不会在点下去那一刻就跳成新的。
//   马上摆新盘，不等它淡完（淡是合成线程上的 CSS 动画，主线程堵着照走）；新盘的光也好了（ready）才往下。
//   摆好：真的 #wrap 显出来、抄的那份从淡到的地方接着淡没，中间没有空着的盘位；淡完把抄的那份拿掉。
//   兜底：点下去过了 HINT_MS 还没摆好，才在旧盘上淡淡画出新盘的线（CSS 的 animation-delay 起步）；摆好马上收。
//   动效「少」同样的时长、只淡（线直接是画好的样子）；「关」（没挑过、系统开了减少动态效果也是）直接同步换，什么都不挂。
//   都是有尽头的动画，换完页面上什么都不留；等着时 #wrap 挂 aria-busy。样子在 css/board.css「换棋种」。

import { idleQuiet } from "./idle-quiet.js";

/**
 * 点下去多久开始摆新盘（等抄的那份画出来、动起来就行，不等它淡完：暗下去和摆新盘同时走，才看不出在等）、
 * 交叉淡入多久、等多久才画兜底的线（毫秒；后两个和 css/board.css 一致）。COVER_MS：入场糊着的棋桌多久盖严（base.css 的 .boot-swap）。
 */
export const SWAP_OUT_MS = 50;
const COVER_MS = 300;
export const SWAP_IN_MS = 500;
export const HINT_MS = 1000;

/**
 * @typedef {{ left: number, top: number, width: number, height: number }} Rect
 * @param {{ wrap: HTMLElement, board: () => Rect | null, next: () => { kind: string, n: number }, reduced: () => boolean,
 *   timers?: { setTimeout: typeof setTimeout, clearTimeout: typeof clearTimeout }, doc?: Document, ready?: (go: () => void) => void }} o
 *   ready：新盘摆完以后，等它的光好了再叫 go（没给马上叫）；这一段旧盘照旧盖着
 *   board：旧盘在哪（兜底的线画在那儿；藏着回 null）；next：要换成哪种棋、几路（点下去、改完偏好以后问）
 */
export function createBoardSwap({ wrap, board, next, reduced, timers = globalThis, doc = document, ready = (go) => go() }) {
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
    wrap.classList.remove("bs-in");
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
     * 淡的时候又点了：照旧盖着最早那一份，before 照做，swap 换成最后点的那一下，兜底的线换成那一种、到点的时刻不变。
     */
    run(/** @type {() => void} */ before, /** @type {() => void} */ swap, covered = false) {
      hidden = covered;
      if (reduced()) {
        if (out !== null) timers.clearTimeout(out);
        out = null;
        hold = 0;
        pending = null;
        settle(false);
        unarm();
        before();
        swap();
        flush();
        return;
      }
      pending = swap;
      if (out === null && !hold) {
        settle(false);
        t0 = now();
        rect = board();
        ghost = copyOf(wrap);
        wrap.classList.add("bs-out");
        wrap.setAttribute("aria-busy", "true");
      }
      before();
      lines?.remove();
      lines = drawHint(doc, rect, next(), HINT_MS - (now() - t0));
      if (out !== null) return;
      hold = 0;
      out = timers.setTimeout(() => {
        out = null;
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
              unarm();
              if (hidden) return settle();
              wrap.classList.add("bs-in");
              ghost?.classList.add("gone");
              fin = timers.setTimeout(settle, SWAP_IN_MS);
            };
            // 上面盖着的那张自己也要淡进来：没盖严以前不揭
            const left = hidden ? COVER_MS - (now() - t0) : 0;
            if (left > 0) timers.setTimeout(show, left);
            else show();
          });
        }
      }, SWAP_OUT_MS);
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
  };
}

/**
 * #wrap 照原样抄一份，摆在它后面、同一个位置（同一个父元素，样式照旧对得上；getElementById 还是先找到真的那个）：
 * 画布逐张抄像素；里面的动画、过渡都停掉（不重播进场）；点不到、读屏不念、键盘进不去。
 */
function copyOf(/** @type {HTMLElement} */ wrap) {
  const g = /** @type {HTMLElement} */ (wrap.cloneNode(true));
  g.classList.add("bs-ghost");
  g.setAttribute("aria-hidden", "true");
  g.inert = true;
  Object.assign(g.style, { position: "absolute", left: `${wrap.offsetLeft}px`, top: `${wrap.offsetTop}px`, width: `${wrap.offsetWidth}px`, height: `${wrap.offsetHeight}px`, margin: "0" });
  const from = wrap.querySelectorAll("canvas");
  const to = g.querySelectorAll("canvas");
  from.forEach((c, i) => {
    const d = /** @type {HTMLCanvasElement} */ (to[i]);
    // 藏着的不抄：大画布抄一张要几十毫秒，点下去那一下就晚
    if (!d || !(c.width > 0 && c.height > 0) || (c.checkVisibility && !c.checkVisibility())) return;
    try {
      d.getContext("2d")?.drawImage(c, 0, 0);
    } catch {
      // 抄不了的（还没画过、上下文丢了）就空着
    }
  });
  wrap.after(g);
  return g;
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
