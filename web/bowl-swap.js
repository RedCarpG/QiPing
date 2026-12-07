// @ts-check
// 两只棋罐换位（五子棋、围棋）：新局页挑了执子、猜错开局、回新局页时执子和上一局不同，你那只罐和她那只罐对调。
// 罐两边都贴着棋盘、上下没有空地，从桌面绕过去走不通；所以竖着走、借窗外过：右边你那只往上出窗口，从左边她那边落下来；
// 左边她那只往下出窗口，从右边你这边升上来（窄窗口两只都在下沿，都往下出、从对面升上来）。
// 罐重：起步慢慢加速，进来时先快后慢、稍过一点再落定。两只一起动（同时最多两样）；动效「少」：不挪，淡出淡入；「关」：直接换（不走这里）。
// 动着的时候罐不在光照层、#props 里（main.js 把它们从摆件里拿掉），画在 #props-fly 上；回到原处、拿掉这张以前先把罐放回去。

import { paintProps2d } from "./feel-props.js";

/** 一次换位多久（毫秒）：挑执子时、开局那一下（和她落子同时）。「少」一律这么久。 */
export const SWAP_MS = { pick: 650, start: 700, less: 150 };
/** 出窗口那一段占一次的多少（余下是进来、落定）。 */
const OUT = 0.42;

/**
 * @param {{ canvas: HTMLCanvasElement, wrap: HTMLElement, edges: () => { l: number, t: number, r: number, b: number }, dark: () => boolean, done: () => void,
 *   sprite?: (p: any) => { cv: HTMLCanvasElement, side: number } | null }} o
 *   done：换完了（main.js 把罐放回摆件里、重排一次）；sprite：光照层开着时这只罐打过光的样子（没有就照 2d 画）。
 */
export function createBowlSwap(o) {
  /** @type {{ from: any[], to: any[], t0: number, ms: number, less: boolean, narrow: boolean, raf: number, lit: Map<any, { cv: HTMLCanvasElement, side: number } | null> } | null} */
  let run = null;
  let clearAt = 0;

  /** 开始一次：from、to 是换之前、之后的两只罐（propsFor 给的，[她的, 你的]，同一个位置一一对应）；narrow：窄窗口（两只都在下沿）。 */
  function start(/** @type {any[]} */ from, /** @type {any[]} */ to, /** @type {number} */ ms, /** @type {boolean} */ less, narrow = false) {
    if (run) cancelAnimationFrame(run.raf);
    // 光照层开着：先把四只（换前、换后）打过光的样子算好，动着时不再算
    const lit = new Map();
    for (const p of [...from, ...to]) lit.set(p, o.sprite?.(p) ?? null);
    run = { from, to, t0: performance.now(), ms, less, narrow, raf: 0, lit };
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
    // 这张盖满整个窗口（罐要从窗口上下沿出去，#wrap 四边多出的那一截不够）；坐标照旧是 #wrap 里的
    const w = o.wrap.getBoundingClientRect();
    const cw = window.innerWidth;
    const ch = window.innerHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (cv.width !== Math.round(cw * dpr) || cv.height !== Math.round(ch * dpr)) {
      cv.width = Math.round(cw * dpr);
      cv.height = Math.round(ch * dpr);
    }
    cv.style.left = `${-w.left}px`;
    cv.style.top = `${-w.top}px`;
    cv.style.width = `${cw}px`;
    cv.style.height = `${ch}px`;
    cv.hidden = false;
    const g = cv.getContext("2d");
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, cw, ch);
    g.translate(w.left, w.top);
    const out = t < OUT;
    const list = out ? run.from : run.to;
    const u = out ? t / OUT : (t - OUT) / (1 - OUT);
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
    // 出去：从静止慢慢加速（罐重）；进来：先快后慢，落定时稍过一点再回（像放下一只有分量的东西）
    const k = out ? u * u * u : backOut(u);
    // 窗口上下沿（#wrap 里的 y）：整只出去再多一点
    const top = -w.top;
    const bottom = ch - w.top;
    const moved = list.map((p, i) => {
      // 出去时：你那只（第二只，右边）往上、她那只往下；窄窗口都往下。进来时：落到对面的那只是从对面那只出去的方向来的
      const up = !run?.narrow && (out ? i === 1 : i === 0);
      const off = up ? top - p.r - 6 : bottom + p.r + 6;
      const y = out ? p.y + (off - p.y) * k : off + (p.y - off) * k;
      return { ...p, y };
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

/** 进来那一段：先快后慢，到头稍过一点（约 4%）再回到落点。 */
function backOut(/** @type {number} */ u) {
  const c = 0.9;
  const v = u - 1;
  return 1 + (c + 1) * v * v * v + c * v * v;
}
