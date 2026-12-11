// @ts-check
// 环境动态该不该停（设计 docs/board-games-feel.md §17）：会自己动的东西（灯火的明暗、窗外的叶影；以后茶的热气、光影层的树影、火光、浮尘也接这里）
// 只在有人在跟前时动：60 秒没操作（鼠标、键盘、滚轮、触摸）、页面藏起来、窗口失焦，就算「静着」，它们都停；一动又接着。
// 鼠标没挪、只是浏览器补发的 pointermove 不算。
// 不轮询：没操作时只挂一个 setTimeout 等到 60 秒那一刻；有操作只记一下时间（这时已经在动就不另排）。

/** 多久没操作算静着（毫秒）。 */
export const IDLE_MS = 60_000;
/** 算「有操作」的事件（都挂 passive、capture）。 */
export const POKES = Object.freeze(["pointermove", "pointerdown", "keydown", "wheel", "touchstart"]);

/**
 * @typedef {{ still: () => boolean, on: (f: (still: boolean) => void) => () => void, poke: () => void, dispose: () => void }} Idle
 */

/**
 * @param {{ doc?: Document, win?: Window, ms?: number, now?: () => number, timer?: (f: () => void, ms: number) => unknown, clear?: (id: unknown) => void }} [o]
 * @returns {Idle}
 */
export function createIdle(o = {}) {
  const doc = o.doc ?? document;
  const win = o.win ?? window;
  const ms = o.ms ?? IDLE_MS;
  const now = o.now ?? (() => performance.now());
  const timer = o.timer ?? ((f, t) => setTimeout(f, t));
  const clear = o.clear ?? ((id) => clearTimeout(/** @type {number} */ (id)));
  /** @type {Set<(still: boolean) => void>} */
  const subs = new Set();
  let last = now();
  /** @type {unknown} */
  let id = null;
  let state = calc();

  function calc() {
    return !!doc.hidden || (typeof doc.hasFocus === "function" && !doc.hasFocus()) || now() - last >= ms;
  }
  function update() {
    const s = calc();
    if (s !== state) {
      state = s;
      for (const f of subs) f(s);
    }
    arm();
  }
  // 只排一个：到 60 秒那一刻再看一次（中间有操作就再往后等剩下的）
  function arm() {
    if (id !== null) return;
    if (state) return;
    id = timer(() => {
      id = null;
      update();
    }, Math.max(0, ms - (now() - last)) + 1);
  }
  // 鼠标停着不动、底下的东西在变时，浏览器会补发同一点的 pointermove（不算操作，不然一直停不下来）
  let px = NaN;
  let py = NaN;
  /** @param {Event} [e] */
  function poke(e) {
    if (e?.type === "pointermove") {
      const p = /** @type {PointerEvent} */ (e);
      if (p.clientX === px && p.clientY === py) return;
      px = p.clientX;
      py = p.clientY;
    }
    last = now();
    if (state) update();
    else arm();
  }
  const opts = { passive: true, capture: true };
  for (const e of POKES) win.addEventListener(e, poke, opts);
  win.addEventListener("focus", update);
  win.addEventListener("blur", update);
  doc.addEventListener("visibilitychange", update);
  arm();

  return {
    still: () => state,
    on(f) {
      subs.add(f);
      return () => subs.delete(f);
    },
    poke,
    dispose() {
      for (const e of POKES) win.removeEventListener(e, poke, opts);
      win.removeEventListener("focus", update);
      win.removeEventListener("blur", update);
      doc.removeEventListener("visibilitychange", update);
      if (id !== null) clear(id);
      id = null;
      subs.clear();
    },
  };
}
