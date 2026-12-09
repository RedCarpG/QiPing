// @ts-check
// 两只棋罐换位（五子棋、围棋）：新局页挑了执子、猜错开局、回新局页时执子和上一局不同，你那只罐和她那只罐对调。
// 像拿起两只有分量的罐子换个位置：先提起来（稍大一点、影子拉远变淡），再各自走一道弧换过去（从静止慢慢加速、到了慢慢停，
// 没有匀速的那一段），最后放下（影子收紧、落定时轻轻一压）。提着的罐从棋盘上方过：两道弧各偏一边，中途错开不相撞。
// 动效「少」：不提、不缩放，只沿同一道弧慢慢挪过去；「关」：直接换（不走这里）。
// 从新局页开局、执子换了：两只罐先提起来，棋盘等提起来再滑（web/board-slide.js），罐一路走到棋盘滑完以后的位置再放下。
// 执子没换的不经这里，罐跟着棋盘滑。
// 动着的时候罐不在光照层、#props 里（main.js 把它们从摆件里拿掉），画在 #props-fly 上；回到原处、拿掉这张以前先把罐放回去。
// 影子在这张上自己画（光照层开着、关着都一样）：罐提起来时光照层、#props 里没有它，也就没有它的影子。

import { paintProps2d } from "./feel-props.js";

/**
 * 每一段多久（毫秒）：提起来、换过去、放下。动效照常、「少」（不提不放，只挪）。
 * 开局那一下换过去那一段至少等到棋盘滑完。
 */
export const SWAP_MS = { normal: { lift: 220, move: 950, down: 280 }, less: { lift: 0, move: 600, down: 0 } };
/** 换完了，画在这张上的罐淡掉多久（底下光照层、#props 里的罐已经放回去了）。 */
const FADE_MS = 160;
/** 提到最高时：罐大多少、影子往外挪几倍、糊多少像素、淡多少。 */
const LIFT = { scale: 0.1, reach: 3.5, blur: 9, fade: 0.25, spread: 0.08 };
/** 放下那一段：前面多少是往下落（加速），剩下的是落定时那一压，压多少。 */
const LAND = { fall: 0.72, press: 0.02 };
/** 两道弧中间偏开多少：两罐连线长的几分之一，至少几个罐半径（错开不相撞）。 */
const BULGE = { k: 0.12, r: 1.4 };

/** 放着时的影子（和 feel-props.js 的 paintProps2d 一样：光从左上来）。 */
const SHADOW = { x: 3, y: 4.2, blur: 7 };

/**
 * @typedef {{ x: number, y: number, r: number, color?: number }} Bowl
 * @typedef {{ cv: HTMLCanvasElement, side: number }} Sprite
 */

/**
 * @param {{ canvas: HTMLCanvasElement, wrap: HTMLElement, dark: () => boolean, done: () => void,
 *   sprite?: (p: any) => Sprite | null, until?: () => number }} o
 *   done：换完了（main.js 把罐放回摆件里、重排一次）；sprite：光照层开着时这只罐打过光的样子（没有就照 2d 画）；
 *   until：换过去那一段至少走到这一刻（performance.now 的毫秒，棋盘滑完），0 不等。
 */
export function createBowlSwap(o) {
  /**
   * @type {{ pairs: { a: Bowl, b: Bowl }[], to: Bowl[], t0: number, lift: number, move: number, down: number, moveAt: number,
   *   moveDur: number, wait: boolean, less: boolean, raf: number, look: Map<any, Sprite | null> } | null}
   */
  let run = null;
  let clearAt = 0;
  let fadeRaf = 0;

  /** 这只罐画在罐上的样子：光照层开着用打过光的那张；没开照 2d 画一张（不带影子，影子另画）。 */
  function lookOf(/** @type {any} */ p) {
    const lit = o.sprite?.(p);
    if (lit) return lit;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const side = Math.ceil(p.r * 2 + 4);
    const cv = document.createElement("canvas");
    cv.width = Math.round(side * dpr);
    cv.height = Math.round(side * dpr);
    const g = cv.getContext("2d");
    if (!g) return null;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    // 只要罐身：剪掉 paintProps2d 自带的那道影子
    g.beginPath();
    g.arc(side / 2, side / 2, p.r + 0.5, 0, Math.PI * 2);
    g.clip();
    paintProps2d(g, [{ ...p, x: side / 2, y: side / 2 }], { dark: o.dark() });
    return { cv, side };
  }

  /** 换前、换后一一对上：同一色的罐（执子换了，你那只落到她那边）；对不上照位置交叉。 */
  function pair(/** @type {Bowl[]} */ from, /** @type {Bowl[]} */ to) {
    return from.map((a, i) => ({ a, b: to.find((b) => b.color !== undefined && b.color === a.color) ?? to[to.length - 1 - i] ?? to[i] }));
  }

  /**
   * 开始一次：from、to 是换之前、之后的两只罐（propsFor 给的，[她的, 你的]）。
   * wait：换过去那一段等棋盘滑完（o.until）；less：动效「少」。
   */
  function start(/** @type {Bowl[]} */ from, /** @type {Bowl[]} */ to, /** @type {{ lift: number, move: number, down: number }} */ ms, /** @type {{ less?: boolean, wait?: boolean }} */ opt = {}) {
    if (run) cancelAnimationFrame(run.raf);
    stopFade();
    // 四只（换前、换后）的样子先画好，动着时不再算
    const look = new Map();
    for (const p of [...from, ...to]) look.set(p, lookOf(p));
    const t0 = performance.now();
    run = { pairs: pair(from, to), to, t0, lift: ms.lift, move: ms.move, down: ms.down, moveAt: t0 + ms.lift, moveDur: ms.move, wait: !!opt.wait, less: !!opt.less, raf: 0, look };
    frame();
  }

  function frame() {
    if (!run) return;
    const now = performance.now();
    // 开局那一下：提起来以后定下换过去走多久（至少走到棋盘滑完；棋盘那时已经排好、开始滑了）
    if (run.wait && now >= run.moveAt) {
      const u = o.until?.() ?? 0;
      run.moveDur = Math.max(run.move, Number.isFinite(u) ? u - run.moveAt : 0);
      run.wait = false;
    }
    const done = !run.wait && now >= run.moveAt + run.moveDur + run.down;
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

  /** now 那一刻：提多高（0 放着 … 1 提到最高）、走到哪（0 … 1）、落定那一压（0 … 1）。 */
  function phase(/** @type {number} */ now) {
    if (!run) return { h: 0, s: 0, press: 0 };
    const { t0, lift, moveAt, down, less } = run;
    const moveDur = run.wait ? Infinity : run.moveDur;
    const s = now < moveAt ? 0 : easeInOut(Math.min(1, (now - moveAt) / moveDur));
    if (less) return { h: 0, s, press: 0 };
    if (now < moveAt) return { h: easeOut(lift ? (now - t0) / lift : 1), s, press: 0 };
    const d = down ? (now - moveAt - moveDur) / down : 1;
    if (d <= 0) return { h: 1, s, press: 0 };
    const f = Math.min(1, d / LAND.fall);
    const q = Math.min(1, Math.max(0, (d - LAND.fall) / (1 - LAND.fall)));
    return { h: 1 - f * f * f, s, press: Math.sin(Math.PI * q) };
  }

  /** 画 now（performance.now 的毫秒）那一刻。 */
  function paint(/** @type {number} */ now) {
    if (!run) return;
    const cv = o.canvas;
    // 这张盖满整个窗口（提着的罐从棋盘上方过、弧可能出窗口边）；坐标照旧是 #wrap 里的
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
    const { h, s, press } = phase(now);
    const dark = o.dark();
    const look = run.look;
    const at = run.pairs.map(({ a, b }) => {
      // 两道弧：沿连线走，中间往连线的一侧偏开（两只的连线方向相反，偏的也就是相反的两侧）
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const r = a.r + (b.r - a.r) * s;
      const off = Math.max(len * BULGE.k, r * BULGE.r) * 4 * s * (1 - s);
      return { a, b, r, x: a.x + dx * s - (dy / len) * off, y: a.y + dy * s + (dx / len) * off };
    });
    // 先画两道影子，再画两只罐（一只的影子不盖到另一只身上）
    const base = dark ? 0.55 : 0.35;
    for (const p of at) {
      g.save();
      g.filter = `blur(${(SHADOW.blur + LIFT.blur * h).toFixed(1)}px)`;
      g.fillStyle = dark ? `rgba(0,0,0,${(base * (1 - LIFT.fade * h)).toFixed(3)})` : `rgba(40,24,10,${(base * (1 - LIFT.fade * h)).toFixed(3)})`;
      const reach = 1 + LIFT.reach * h;
      g.beginPath();
      g.arc(p.x + SHADOW.x * reach, p.y + SHADOW.y * reach, p.r * (1 + LIFT.spread * h), 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
    for (const p of at) {
      const k = (1 + LIFT.scale * h) * (1 - LAND.press * press);
      const from = look.get(p.a);
      const to = look.get(p.b);
      // 光照层开着：起点、落点打的光不一样，路上从一张换到另一张
      const draw = (/** @type {Sprite | null | undefined} */ sp, /** @type {number} */ r0, /** @type {number} */ alpha) => {
        if (!sp || alpha <= 0) return;
        // 那张是照 r0 那么大画的：照现在的半径、提起来的大小缩放
        const side = (sp.side * p.r * k) / (r0 || p.r || 1);
        g.globalAlpha = alpha;
        g.drawImage(sp.cv, p.x - side / 2, p.y - side / 2, side, side);
      };
      if (from && to && to !== from) {
        draw(from, p.a.r, 1);
        draw(to, p.b.r, s);
      } else if (from) draw(from, p.a.r, 1);
      else draw(to, p.b.r, 1);
      g.globalAlpha = 1;
    }
  }

  return {
    start,
    /** 换着的时候棋盘重排了：落点换成新的（光照层开着的重算那两只的样子）。 */
    retarget(/** @type {Bowl[]} */ to) {
      if (!run || to.length !== run.to.length || to.every((p, i) => p.x === run?.to[i].x && p.y === run?.to[i].y && p.r === run?.to[i].r)) return;
      for (const p of to) run.look.set(p, lookOf(p));
      run.to = to;
      run.pairs = pair(
        run.pairs.map((q) => q.a),
        to,
      );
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

/** 提起来：先快后慢。 */
function easeOut(/** @type {number} */ u) {
  const v = 1 - Math.min(1, Math.max(0, u));
  return 1 - v * v * v;
}

/** 换过去：从静止慢慢加速、到了慢慢停（两头速度是 0，中间最快也只是平均的 1.6 倍，没有匀速段）。 */
function easeInOut(/** @type {number} */ u) {
  return (1 - Math.cos(Math.PI * u)) / 2;
}
