// @ts-check
// 两只棋罐换位（五子棋、围棋）：新局页挑了执子、猜错开局、回新局页时执子和上一局不同，你那只罐和她那只罐对调。
// 罐两边都贴着棋盘、上下没有空地，从桌面绕过去走不通；所以竖着走、借窗外过：右边你那只往上出窗口，从左边她那边落下来；
// 左边她那只往下出窗口，从右边你这边升上来（窄窗口两只都在下沿，都往下出、从对面升上来）。
// 罐重：起步慢慢加速，进来时先快后慢、稍过一点再落定。两只一起动（同时最多两样）；动效「少」：不挪，淡出淡入；「关」：直接换（不走这里）。
// 从新局页开局、执子换了：两只罐先收到窗外，等棋盘滑到正中（web/board-slide.js）再换着进来，罐不跟着棋盘挪。执子没换的不经这里，罐跟着棋盘滑。
// 动着的时候罐不在光照层、#props 里（main.js 把它们从摆件里拿掉），画在 #props-fly 上；回到原处、拿掉这张以前先把罐放回去。

import { paintProps2d } from "./feel-props.js";

/** 出去、进来各多久（毫秒）：动效照常、「少」（淡出淡入）。开局那一下中间还隔着棋盘滑的那一段。 */
export const SWAP_MS = { normal: { out: 420, inn: 620 }, less: { out: 150, inn: 150 } };
/** 换完了，画在这张上的罐淡掉多久（底下光照层、#props 里的罐已经放回去了）。 */
const FADE_MS = 160;

/**
 * @param {{ canvas: HTMLCanvasElement, wrap: HTMLElement, edges: () => { l: number, t: number, r: number, b: number }, dark: () => boolean, done: () => void,
 *   sprite?: (p: any) => { cv: HTMLCanvasElement, side: number } | null, until?: () => number }} o
 *   done：换完了（main.js 把罐放回摆件里、重排一次）；sprite：光照层开着时这只罐打过光的样子（没有就照 2d 画）；
 *   until：出去以后等到这一刻（performance.now 的毫秒，棋盘滑完）再进来，0 不等。
 */
export function createBowlSwap(o) {
  /** @type {{ from: any[], to: any[], t0: number, out: number, inn: number, inAt: number, wait: boolean, cross: boolean, less: boolean, narrow: boolean, raf: number, lit: Map<any, { cv: HTMLCanvasElement, side: number } | null> } | null} */
  let run = null;
  let clearAt = 0;
  let fadeRaf = 0;

  /**
   * 开始一次：from、to 是换之前、之后的两只罐（propsFor 给的，[她的, 你的]，同一个位置一一对应）。
   * cross：执子换了（你那只落到她那边）；不换就各自原路出去、原路回来。wait：出去以后等棋盘滑完再进来（o.until）。narrow：窄窗口（两只都在下沿）。
   */
  function start(/** @type {any[]} */ from, /** @type {any[]} */ to, /** @type {{ out: number, inn: number }} */ ms, /** @type {{ less?: boolean, narrow?: boolean, cross?: boolean, wait?: boolean }} */ opt = {}) {
    if (run) cancelAnimationFrame(run.raf);
    stopFade();
    // 光照层开着：先把四只（换前、换后）打过光的样子算好，动着时不再算
    const lit = new Map();
    for (const p of [...from, ...to]) lit.set(p, o.sprite?.(p) ?? null);
    const t0 = performance.now();
    run = { from, to, t0, out: ms.out, inn: ms.inn, inAt: t0 + ms.out, wait: !!opt.wait, cross: opt.cross !== false, less: !!opt.less, narrow: !!opt.narrow, raf: 0, lit };
    frame();
  }

  function frame() {
    if (!run) return;
    const now = performance.now();
    // 出去了：要等棋盘滑完的，进来那一刻定在滑完（棋盘开始滑以后才知道哪一刻；出去那一段里就定了）
    if (run.wait && now >= run.t0 + run.out) {
      run.inAt = Math.max(run.t0 + run.out, o.until?.() ?? 0);
      run.wait = false;
    }
    const done = !run.wait && now >= run.inAt + run.inn;
    paint(now);
    if (!done) {
      run.raf = requestAnimationFrame(frame);
      return;
    }
    run = null;
    o.done();
    // 罐放回光照层、#props 要等下一次画：多留两帧，再用 FADE_MS 淡掉这一张（两张差一点也看不出跳）
    const n = ++clearAt;
    let frames = 0;
    let t0 = 0;
    const step = () => {
      if (n !== clearAt || run) return;
      if (++frames <= 2) {
        fadeRaf = requestAnimationFrame(step);
        return;
      }
      t0 ||= performance.now();
      const k = (performance.now() - t0) / FADE_MS;
      if (k >= 1) return hide();
      o.canvas.style.opacity = String(1 - k);
      fadeRaf = requestAnimationFrame(step);
    };
    fadeRaf = requestAnimationFrame(step);
  }

  function stopFade() {
    cancelAnimationFrame(fadeRaf);
    o.canvas.style.opacity = "";
  }

  function hide() {
    stopFade();
    o.canvas.hidden = true;
  }

  /** 画 now（performance.now 的毫秒）那一刻。 */
  function paint(/** @type {number} */ now) {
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
    const out = now < run.t0 + run.out;
    // 出去了、还没到进来的时候：两只都在窗外
    if (!out && (run.wait || now < run.inAt)) return;
    const list = out ? run.from : run.to;
    const u = Math.min(1, out ? (now - run.t0) / run.out : (now - run.inAt) / run.inn);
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
      // 出去时：你那只（第二只，右边）往上、她那只往下；窄窗口都往下。进来时：换了执子的，落到对面的那只是从对面那只出去的方向来的；没换的原路回来
      const up = !run?.narrow && (out || !run?.cross ? i === 1 : i === 0);
      const off = up ? top - p.r - 6 : bottom + p.r + 6;
      const y = out ? p.y + (off - p.y) * k : off + (p.y - off) * k;
      return { ...p, y };
    });
    draw(moved, list);
  }

  return {
    start,
    /** 换着的时候棋盘重排了：进来的落点换成新的（光照层开着的重算那两只的样子）。 */
    retarget(/** @type {any[]} */ to) {
      if (!run || to.length !== run.to.length || to.every((p, i) => p.x === run?.to[i].x && p.y === run?.to[i].y && p.r === run?.to[i].r)) return;
      for (const p of to) run.lit.set(p, o.sprite?.(p) ?? null);
      run.to = to;
    },
    /** 正在换（main.js 这时不把罐画进光照层、#props；她的第一手也等它）。 */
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
