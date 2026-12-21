// @ts-check
// 新局页进出、棋盘滑的那一下（web/board-slide.js），桌上位置变了的摆件自己挪过去。
// 光照层、#props 里的摆件整块跟着棋盘滑：罐、盒照棋盘摆，跟着滑正好；她的壶、杯、竹简照窗口和右边那一栏摆，
// 新局页和对局时离棋盘远近不一样（新局页右边一栏字占着），跟着棋盘滑，起步那一下就先跳到别处再滑过去。
// 这几样滑的时候不画进光照层、#props（main.js 拿掉），各画一张小图，从开局前的位置挪到开局后的位置（WAAPI，和棋盘同一个时长、缓动，
// 交给合成器，不每帧重画）；这一下才摆上的淡进来、收走的淡出去（跟着棋盘挪）。滑完先放回光照层、#props，过两帧再把小图淡掉。

import { paintProps2d, propBox } from "./feel-props.js";

/** 小图四边多留多少（CSS 像素）：影子往右下投、糊开。 */
const PAD = 16;
/** 放回光照层以后，小图淡掉多久（毫秒）。 */
const FADE_MS = 160;
/** 放回光照层以后隔多久再淡小图（约两帧：等光照层、#props 画上新位置）。 */
const SETTLE_GAP_MS = 34;
/** 打过光的样子最多要几次（读回来那一批作废了就再要）。 */
const SPRITE_TRIES = 4;
/** 没在滑时摆件自己挪多久（毫秒）、怎么缓动。 */
export const SETTLE_MS = 420;
const SETTLE_EASE = "cubic-bezier(0.33, 0, 0.2, 1)";
/** 照棋盘挪到的位置和该在的位置差多少像素以内算「跟着棋盘就对」，不另挪。 */
const EPS = 2;

/**
 * @typedef {{ x: number, y: number, s: number }} Board 棋盘（#wrap 里的 CSS 像素）
 * @typedef {{ type: string, x: number, y: number, [k: string]: any }} Prop
 * @typedef {{ from: Prop | null, to: Prop | null }} Move from 为 null：这一下才摆上；to 为 null：这一下收走
 */

/**
 * 开局前、开局后两次摆的摆件对一对，挑出跟着棋盘滑不对的：同一种的按离得近的配对；
 * 照棋盘挪（以棋盘左上角为准、按棋盘边长缩放）挪到的地方和开局后该在的地方差 EPS 以上的要另挪，没配上的淡进淡出。
 * @param {{ props: Prop[], board: Board }} prev @param {{ props: Prop[], board: Board }} next
 * @returns {Move[]}
 */
export function planGlide(prev, next) {
  const k = next.board.s > 0 ? prev.board.s / next.board.s : 1;
  // 开局后的位置照棋盘倒推回开局前那一刻：跟着棋盘滑的话，起步时它在这里
  const back = (/** @type {Prop} */ p) => ({ x: prev.board.x + (p.x - next.board.x) * k, y: prev.board.y + (p.y - next.board.y) * k });
  const left = [...prev.props];
  /** @type {Move[]} */
  const out = [];
  for (const to of next.props) {
    let best = -1;
    let bd = Infinity;
    left.forEach((p, i) => {
      if (p.type !== to.type) return;
      const d = Math.hypot(p.x - to.x, p.y - to.y);
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    if (best < 0) {
      out.push({ from: null, to });
      continue;
    }
    const from = left.splice(best, 1)[0];
    const b = back(to);
    if (Math.hypot(b.x - from.x, b.y - from.y) > EPS) out.push({ from, to });
  }
  for (const from of left) out.push({ from, to: null });
  return out;
}

/**
 * 没在滑时挪得远的（「对话」拉开，杯子要从左下挪到纸的上头）不横穿过去：在原处淡掉、在新处淡出来。
 * 像有人把它拿开再放下，不从字上划过去。max：挪多远以内照旧平移（CSS 像素）。
 * @param {Move[]} moves @param {number} max
 * @returns {Move[]}
 */
export function splitFar(moves, max) {
  return moves.flatMap((m) => (m.from && m.to && Math.hypot(m.from.x - m.to.x, m.from.y - m.to.y) > max ? [{ from: m.from, to: null }, { from: null, to: m.to }] : [m]));
}

/** 要另挪的里开局后还在桌上的那几样的身份。 @param {Move[]} moves */
const idsOf = (moves) => new Set(moves.flatMap((m) => (m.to ? [propId(m.to)] : [])));

/** 一样摆件的身份（同一次摆、重排一次位置没变时一样）。 @param {Prop} p */
export const propId = (p) => `${p.type}:${Math.round(p.x)},${Math.round(p.y)}`;

/**
 * @param {{ box: HTMLElement, dark: () => boolean, done: () => void, lit?: () => boolean,
 *   sprite?: (p: Prop, ready: () => void) => { cv: HTMLCanvasElement, side: number } | null }} o
 *   box：#props-glide；dark：照深色画（影子、2d 的颜色）；done：滑完了（main.js 把摆件放回光照层、#props，重排一次）；
 *   lit：光照层开着（sprite 该有）；sprite：光照层开着时这样摆件打过光的样子（{ cv, side }，以摆件外框正中为中心、边长 side）；还没有回 null，算好了叫 ready。
 */
export function createPropGlide(o) {
  /** @type {{ moves: Move[], els: { el: HTMLElement, m: Move }[], ids: Set<string>, prev: Board, play: null | { at: number, ms: number, delay: number, ease: string, dx: number, dy: number } } | null} */
  let run = null;
  let gen = 0;

  /**
   * 一样摆件画成一张小图（外框四边多留 PAD），放在 #wrap 里 p 那个位置。
   * quiet：这一下才摆上的（淡进来）：光照层开着、打过光的样子还没算好时先不露（2d 的颜色和灯下的差得多，露出来再换就是一闪），算好了再露。
   * @param {Prop} p @param {boolean} quiet
   */
  function tile(/** @type {Prop} */ p, quiet = false) {
    const b = propBox(/** @type {any} */ (p));
    const cv = document.createElement("canvas");
    if (!b) return cv;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = b.x1 - b.x0 + PAD * 2;
    const h = b.y1 - b.y0 + PAD * 2;
    cv.width = Math.max(1, Math.round(w * dpr));
    cv.height = Math.max(1, Math.round(h * dpr));
    Object.assign(cv.style, { left: `${b.x0 - PAD}px`, top: `${b.y0 - PAD}px`, width: `${w}px`, height: `${h}px` });
    let tries = 0;
    const paint = () => {
      tries++;
      const g = cv.getContext("2d");
      if (!g) return;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      g.translate(PAD - b.x0, PAD - b.y0);
      // 底下先照 2d 画（带影子：光照层里的影子是光照层算的，拿出来就没了）；有打过光的样子换掉身子
      paintProps2d(g, [/** @type {any} */ (p)], { dark: o.dark() });
      const sp = o.sprite?.(p, () => {
        if (run && cv.isConnected && tries < SPRITE_TRIES) paint();
      });
      if (sp) {
        const at = /** @type {const} */ ([(b.x0 + b.x1) / 2 - sp.side / 2, (b.y0 + b.y1) / 2 - sp.side / 2, sp.side, sp.side]);
        // 2d 那一份只留影子：先照打过光那张的形状挖掉身子（半透明的地方 2d 的颜色不透出来），再画上去
        g.globalCompositeOperation = "destination-out";
        g.drawImage(sp.cv, ...at);
        g.globalCompositeOperation = "source-over";
        g.drawImage(sp.cv, ...at);
      }
      cv.style.visibility = quiet && !sp && o.lit?.() ? "hidden" : "";
    };
    paint();
    return cv;
  }

  /**
   * 记下要挪的（main.js 摆完开局后那一次叫，棋盘这时还没开始滑）：小图先放在起步那一刻的位置（WAAPI 起来之前也不跳）。
   * @param {Move[]} moves @param {Board} prev @param {Board} next
   */
  function start(moves, prev, next) {
    if (!moves.length) return stop();
    stop();
    o.box.replaceChildren();
    const els = moves.map((m) => {
      const p = /** @type {Prop} */ (m.to ?? m.from);
      const el = tile(p, !m.from);
      o.box.append(el);
      return { el, m };
    });
    run = { moves, els, ids: idsOf(moves), prev, play: null };
    gen++;
    o.box.hidden = false;
    o.box.style.transition = "";
    o.box.style.opacity = "";
    // 起步那一刻：要挪的在开局前的位置；淡进来的跟着棋盘在旧位置（透明）；收走的在原处
    const k = next.s > 0 ? prev.s / next.s : 1;
    for (const { el, m } of els) {
      const [x, y] = offsetAt0(m, prev, next, k);
      el.style.transform = `translate(${x}px, ${y}px)`;
      el.style.opacity = m.from ? "1" : "0";
    }
  }

  /** 摆件起步时离它画的位置差多少（画的位置：to 的，收走的是 from 的）。 */
  function offsetAt0(/** @type {Move} */ m, /** @type {Board} */ prev, /** @type {Board} */ next, /** @type {number} */ k) {
    if (m.from && m.to) return [m.from.x - m.to.x, m.from.y - m.to.y];
    if (m.to) return [prev.x + (m.to.x - next.x) * k - m.to.x, prev.y + (m.to.y - next.y) * k - m.to.y];
    return [0, 0];
  }

  /** 棋盘真开始滑（board-slide 的 onSlidePlay）：和它同一个时长、缓动挪过去。dx、dy：棋盘正中挪了多少。 */
  function play(/** @type {{ ms: number, delay: number, ease: string, dx: number, dy: number }} */ t) {
    if (!run) return;
    run.play = { ...t, at: performance.now() };
    for (const { el, m } of run.els) {
      const from = { transform: el.style.transform, opacity: el.style.opacity };
      // 收走的跟着棋盘挪、淡掉；别的挪到原处
      const to = m.to ? { transform: "translate(0px, 0px)", opacity: "1" } : { transform: `translate(${t.dx}px, ${t.dy}px)`, opacity: "0" };
      Object.assign(el.style, to);
      el.animate([from, to], { duration: t.ms, delay: t.delay, easing: t.ease, fill: "backwards" });
    }
  }

  /**
   * 挪着的时候又摆了一次（开局那一下排了不止一次，后一次棋盘又挪了几像素）：落点换成新的。
   * 小图从现在看到的位置接着挪到新落点，走完剩下的时间；还没开始滑的照新的重摆。
   * @param {Move[]} moves @param {Board} next
   */
  function retarget(moves, next) {
    if (!run) return;
    const ids = idsOf(moves);
    if (ids.size === run.ids.size && [...ids].every((id) => run?.ids.has(id)) && moves.length === run.moves.length) return;
    const { prev, play: t } = run;
    if (!t) return start(moves, prev, next);
    // 现在看到的位置（#wrap 里）、不透明度：按旧的那张小图量
    const seen = new Map(run.els.map(({ el, m }) => [m.from ?? m.to, { x: parseFloat(el.style.left) + shiftOf(el)[0], y: parseFloat(el.style.top) + shiftOf(el)[1], a: Number(getComputedStyle(el).opacity) }]));
    const left = Math.max(0, t.at + t.delay + t.ms - performance.now());
    o.box.replaceChildren();
    const els = moves.map((m) => {
      const p = /** @type {Prop} */ (m.to ?? m.from);
      const el = tile(p, !m.from);
      o.box.append(el);
      const was = seen.get(m.from ?? m.to);
      const x0 = was ? was.x - parseFloat(el.style.left) : 0;
      const y0 = was ? was.y - parseFloat(el.style.top) : 0;
      const a0 = was ? was.a : 0;
      const to = m.to ? { transform: "translate(0px, 0px)", opacity: "1" } : { transform: `translate(${t.dx}px, ${t.dy}px)`, opacity: "0" };
      Object.assign(el.style, to);
      if (left > 0) el.animate([{ transform: `translate(${x0}px, ${y0}px)`, opacity: String(a0) }, to], { duration: left, easing: "ease-out" });
      return { el, m };
    });
    run = { ...run, moves, els, ids };
  }

  /** 小图现在被 WAAPI、样式挪了多少（CSS 像素）。 @param {HTMLElement} el */
  function shiftOf(el) {
    const m = new DOMMatrixReadOnly(getComputedStyle(el).transform === "none" ? undefined : getComputedStyle(el).transform);
    return [m.m41, m.m42];
  }

  /**
   * 没在滑、摆件自己换了地方（「本局」「对话」拉开收起、竹简等右边那一栏的字收走才放得下、入场挑了棋才摆上）：
   * 同样各画一张小图，ms 毫秒里挪过去、淡进淡出，到点放回。
   * @param {Move[]} moves @param {Board} prev @param {Board} next @param {number} ms
   */
  function settle(moves, prev, next, ms) {
    if (!moves.length) return;
    start(moves, prev, next);
    if (!run) return;
    play({ ms, delay: 0, ease: SETTLE_EASE, dx: 0, dy: 0 });
    const n = gen;
    // 照钟收：页面藏着时动画不走，到点照样放回
    setTimeout(() => n === gen && finish(), ms + 20);
  }

  /**
   * 滑完了（或不用滑）：摆件放回光照层、#props（o.done 重排一次），隔两帧左右再淡掉小图。
   * 淡掉用 CSS 过渡、收用定时器，不排 rAF（闲着、动效「关」时页面不该再转帧）。
   */
  function finish() {
    if (!run) return;
    run = null;
    o.done();
    const n = ++gen;
    setTimeout(() => {
      if (n !== gen) return;
      o.box.style.transition = `opacity ${FADE_MS}ms linear`;
      o.box.style.opacity = "0";
      setTimeout(() => n === gen && clear(), FADE_MS + 20);
    }, SETTLE_GAP_MS);
  }

  function clear() {
    o.box.replaceChildren();
    o.box.hidden = true;
    o.box.style.transition = "";
    o.box.style.opacity = "";
  }

  /** 不挪了（换棋种、棋盘藏起来）：马上收掉。 */
  function stop() {
    gen++;
    run = null;
    clear();
  }

  return {
    start,
    settle,
    retarget,
    play,
    finish,
    stop,
    /** 正在挪（main.js 这时不把它们画进光照层、#props）。 */
    busy: () => !!run,
    /** 这一样正在另挪（照开局后的位置认）。 @param {Prop} p */
    has: (p) => !!run && run.ids.has(propId(p)),
  };
}
