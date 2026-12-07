// @ts-check
// 两只棋罐换位（五子棋、围棋）：新局页挑了执子、猜错开局、回新局页时执子和上一局不同，你那只罐和她那只罐的颜色要换过来。
// 罐两边都贴着棋盘、上下没有空地，从棋盘外绕过去走不通；所以每只罐从离它近的那条窗口边滑出去，在窗外换成另一色，再滑回原处。
// 两只一起动（同时最多两样），各一半时间出、一半时间回；动效「少」：不挪，淡出淡入；「关」：直接换（不走这里）。
// 动着的时候罐不在光照层、#props 里（main.js 把它们从摆件里拿掉），画在 #props-fly 上；回到原处、拿掉这张以前先把罐放回去。

import { paintProps2d } from "./feel-props.js";

/** 一次换位多久（毫秒）：挑执子时、开局那一下（和她落子同时）。「少」一律这么久。 */
export const SWAP_MS = { pick: 300, start: 350, less: 150 };

/**
 * @param {{ canvas: HTMLCanvasElement, wrap: HTMLElement, edges: () => { l: number, t: number, r: number, b: number }, dark: () => boolean, done: () => void,
 *   sprite?: (p: any) => { cv: HTMLCanvasElement, side: number } | null }} o
 *   done：换完了（main.js 把罐放回摆件里、重排一次）；sprite：光照层开着时这只罐打过光的样子（没有就照 2d 画）。
 */
export function createBowlSwap(o) {
  /** @type {{ from: any[], to: any[], t0: number, ms: number, less: boolean, raf: number, lit: Map<any, { cv: HTMLCanvasElement, side: number } | null> } | null} */
  let run = null;
  let clearAt = 0;

  /** 开始一次：from、to 是换之前、之后的两只罐（propsFor 给的，同一个位置一一对应）。 */
  function start(/** @type {any[]} */ from, /** @type {any[]} */ to, /** @type {number} */ ms, /** @type {boolean} */ less) {
    if (run) cancelAnimationFrame(run.raf);
    // 光照层开着：先把四只（换前、换后）打过光的样子算好，动着时不再算
    const lit = new Map();
    for (const p of [...from, ...to]) lit.set(p, o.sprite?.(p) ?? null);
    run = { from, to, t0: performance.now(), ms, less, raf: 0, lit };
    frame();
  }

  function frame() {
    if (!run) return;
    const t = Math.min(1, (performance.now() - run.t0) / run.ms);
    paint(t);
    if (t < 1) {
      run.raf = requestAnimationFrame(frame);
      return;
    }
    run = null;
    o.done();
    // 罐放回光照层、#props 要等下一次画：多留两帧再擦，不闪空
    const n = ++clearAt;
    requestAnimationFrame(() => requestAnimationFrame(() => n === clearAt && !run && hide()));
  }

  function hide() {
    o.canvas.hidden = true;
  }

  /** 画第 t（0–1）那一刻。 */
  function paint(/** @type {number} */ t) {
    if (!run) return;
    const cv = o.canvas;
    const w = o.wrap.getBoundingClientRect();
    const e = o.edges();
    const W = w.width;
    const H = w.height;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cw = W + e.l + e.r;
    const ch = H + e.t + e.b;
    if (cv.width !== Math.round(cw * dpr) || cv.height !== Math.round(ch * dpr)) {
      cv.width = Math.round(cw * dpr);
      cv.height = Math.round(ch * dpr);
    }
    cv.style.left = `${-e.l}px`;
    cv.style.top = `${-e.t}px`;
    cv.style.width = `${cw}px`;
    cv.style.height = `${ch}px`;
    cv.hidden = false;
    const g = cv.getContext("2d");
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, cw, ch);
    g.translate(e.l, e.t);
    const out = t < 0.5;
    const list = out ? run.from : run.to;
    const u = out ? t / 0.5 : (t - 0.5) / 0.5;
    const lit = run.lit;
    const draw = (/** @type {any[]} */ ps, /** @type {any[]} */ src) =>
      ps.forEach((p, i) => {
        const sp = lit.get(src[i]);
        if (!sp) return paintProps2d(g, [p], { dark: o.dark() });
        // 打过光的罐：底下照 2d 那样一道软影子，上面贴光照层算好的那一张
        g.save();
        g.filter = "blur(7px)";
        g.fillStyle = o.dark() ? "rgba(0,0,0,0.55)" : "rgba(40,24,10,0.35)";
        g.beginPath();
        g.arc(p.x + 3, p.y + 4.2, p.r, 0, Math.PI * 2);
        g.fill();
        g.restore();
        g.drawImage(sp.cv, p.x - sp.side / 2, p.y - sp.side / 2, sp.side, sp.side);
      });
    if (run.less) {
      g.globalAlpha = out ? 1 - u : u;
      draw(list, list);
      return;
    }
    // 出去先慢后快，回来先快后慢；滑到整只出了窗口边（窗口边在 #wrap 外 e.l / e.r）
    const k = out ? u * u : 1 - (1 - u) * (1 - u);
    const moved = list.map((p) => {
      const left = p.x < W / 2;
      const gone = left ? -(p.x + e.l + p.r + 4) : W + e.r + p.r + 4 - p.x;
      const d = out ? gone * k : gone * (1 - k);
      return { ...p, x: p.x + d };
    });
    draw(moved, list);
  }

  return {
    start,
    /** 正在换（main.js 这时不把罐画进光照层、#props）。 */
    busy: () => !!run,
    /** 不换了（换棋种、棋盘藏起来）：立刻收掉。 */
    stop() {
      if (!run) return;
      cancelAnimationFrame(run.raf);
      run = null;
      hide();
    },
  };
}
