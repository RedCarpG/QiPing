// @ts-check
// 交叉点上落圆子的棋盘（五子棋 board-view.js、围棋 go-board-view.js，以后同类的棋也用它）的共用底子：
// 画布大小和 dpr、交叉点 ↔ 画布坐标、点击命中、一颗子（影子、抬高、墨晕、材质小图、光照层的子）、盘面纹理、
// 光照层的两遍画（盘面 scene / 记号 marks）、效果层要的那一套（A：point、draw、lift）、悬停、子一直拿在手上（float）、
// 手数淡入淡出、还没落定的那一手、鼠标下的虚影、键盘光标、收子摆子，以及 draw() 的前后两头。
// 各棋只给不同的：几何（格距、边上留多少）、颜色和默认值、盘面（线、框、星位、坐标写哪几边）、新下一手时播什么、
// 悬停挂在哪一格、记号那一遍画什么（paintPass 的中间一段）。
// 规则、引擎都不在这里；记号的样子在 web/marks.js。

import { PENDING_ALPHA, drawCursor, drawPending } from "./marks.js";
import { coordIndices, coordStride } from "./coord-label.js";
import { drawPress, drawRim, drawShadow, liftScale, tiltAt } from "./feel-light.js";
import { motion, still } from "./motion.js";
import { NUM_FADE_LESS_MS, NUM_FADE_MS, numFade } from "./num-fade.js";
import { hoverHold, layStones, rehearseSoon, settleTouched, stepStones, sweepStones } from "./feel-hand.js";
import { blockFocus } from "./feel-key.js";
import { blockSound } from "./feel-sound.js";
import { BLEED_KINDS, BLEED_R, matOf, quant, paintBleed, paintStone, paintSurface, sprite, stamp } from "./feel-material.js";
import { haloOf, label, litFor, solid, paintStoneAlbedo, reliefStone } from "./feel-lighting.js";
import { noteReach, noteSlipLine, slipEdge } from "./board-edge.js";

/** 棋盘上的坐标、手数、推荐点的 1 2：正常字体（马善政里的数字会变形）。 */
export const NUM_FONT = '"BG Serif", "Noto Serif SC", Georgia, serif';

let viewSeq = 0;

/**
 * 材质（web/feel-material.js）：盘面的纹、子的柔光、墨晕。各棋的 colors() 并进去。
 * @param {(name: string, fallback: string) => string} v
 */
export function matColors(v) {
  return matOf({
    surface: v("--mat-surface", "none"),
    fiber: v("--mat-fiber", "0"),
    fiberInk: v("--mat-fiber-ink", "rgb(60 45 30)"),
    sheen: v("--mat-sheen", "transparent"),
    bleed: v("--mat-bleed", "0"),
    bleedInk: v("--mat-bleed-ink", "rgb(20 14 8)"),
    gloss: v("--mat-gloss", "0"),
    warm: v("--mat-warm", "transparent"),
    deep: v("--mat-deep", "transparent"),
  });
}

/**
 * @typedef {{ margin: number, step: number, fs: number }} Geo
 * @typedef {{ pass: "all" | "scene" | "marks", S: boolean, M: boolean, now: number }} Pass
 *   S：这一遍画盘面（线、星、落着的子）；M：这一遍画记号。光照层没开时 pass 是 all，两样都画。
 * @typedef {{ cell: number | null, color: number, free?: { x: number, y: number } | null, alpha?: number }} HandSpec
 *
 * @typedef {object} StoneGame 各棋给的那一半（函数都在画的时候才叫，可以读 board 上的东西）
 * @property {"gomoku" | "go"} kind 效果层、声音、缓存的小图按它分
 * @property {number} stoneR 子的半径（× 格距）
 * @property {{ soft: number, drop: number }} rest 落着时影子的软硬、往下偏多少（× 半径）
 * @property {number} hitR 点在离交叉点多远（× 格距）以内算点中
 * @property {() => number} size 几路
 * @property {(px: number) => Geo} geometry 边上留多少、格距、坐标字多大（0 = 不标）
 * @property {(v: (name: string, fallback: string) => string) => any} colors 从 CSS 变量读颜色（v 读不到给 fallback）
 * @property {(m: any) => { seed?: number, feather?: number }} surface 盘面纹理怎么铺
 * @property {(geo: Geo, px: number) => number} slipLine 下沿那一条盘边从哪儿起（web/board-edge.js）
 * @property {(opts: { coords: boolean }) => void} drawBoard 线、框、星位（coords：顺手写坐标）
 * @property {() => void} drawCoords 坐标（光照层开着时在记号那一遍写，board.haloOn 为真）
 * @property {() => unknown[]} [sceneExtra] 盘面那一遍的缓存 key 里各棋另加的
 * @property {(next: any) => void} [prepare] draw() 一开头（局面换了以后、算几何之前）
 * @property {(next: any, o: { before: number[], prev: number, now: number, calm: boolean }) => void} onDraw
 *   draw() 记下局面以后：新下了一手播什么（prev 是上一次的手数）
 * @property {(next: any) => any} [blockOf] 大错被拦时交给 blockFocus 的（默认 next.block）
 * @property {(s: any) => HandSpec} handOf 悬停挂在哪一格、什么颜色
 * @property {(p: Pass) => boolean} paintPass 盘面、坐标之后的那一段；回 true 是还有动画，要下一帧
 */

/**
 * 两个局面差在哪（纯函数）：come 是 after 上新有的子（或换了颜色），gone 是 before 上有、after 上没了（或换了颜色）的子。
 * @param {ArrayLike<number>} before @param {ArrayLike<number>} after
 */
export function stoneDiff(before, after) {
  /** @type {{ cell: number, v: number }[]} */
  const come = [];
  /** @type {{ cell: number, v: number }[]} */
  const gone = [];
  for (let i = 0; i < after.length; i++) {
    const a = before[i] || 0;
    const b = after[i] || 0;
    if (a === b) continue;
    if (b === 1 || b === 2) come.push({ cell: i, v: b });
    if (a === 1 || a === 2) gone.push({ cell: i, v: a });
  }
  return { come, gone };
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {StoneGame} game
 */
export function createStoneBoard(canvas, game) {
  const kind = game.kind;
  const R = game.stoneR;
  const hoverKey = `hover:${kind}:${++viewSeq}`;
  /** 效果层正拿在手上画的格子（落下来的那颗、被带得一动的邻子）：棋盘这时不画它们（格子 → 几下在拿着）。 */
  const lifted = new Map();
  /** 子上的手数淡入淡出（web/num-fade.js）。 */
  const nums = numFade();
  /** 效果层上还没落完的几下。 */
  /** @type {{ end(): void }[]} */
  const drops = [];
  /** 上一次画的格子（抄一份：next.cells 常常和上一次是同一个数组；看局面变了碰没碰到拿着的子）。 */
  /** @type {number[]} */
  let seen = [];
  let frame = 0;
  /** 复盘一步步走：上一次播的是哪一步（next.walk.seq）、那一下的句柄。 */
  let walkSeq = 0;
  /** @type {{ end(): void } | null} */
  let walkFx = null;
  /** 大错被拦的景深：哪一次拦、句柄。 */
  let blockKey = "";
  /** @type {any} */
  let blockFx = null;
  /** 正在给光照层画底色时记下的子（给高度图）。 */
  /** @type {{ x: number, y: number, r: number, color: number }[]} */
  let sceneStones = [];

  const dpr = () => (typeof window !== "undefined" && window.devicePixelRatio) || 1;

  function readColors() {
    const s = getComputedStyle(canvas);
    /** @param {string} name @param {string} fallback */
    const v = (name, fallback) => s.getPropertyValue(name).trim() || fallback;
    return game.colors(v);
  }

  const B = {
    /** 正在画的那支笔（给光照层画底色、高度图、效果层画子时临时换掉）。 */
    g: /** @type {CanvasRenderingContext2D} */ (canvas.getContext("2d")),
    /** 画布边长（CSS 像素）。 */
    px: 0,
    /** @type {any} */
    colors: null,
    /** 最近一次 draw 的局面（动画的下一帧照它画）。 */
    /** @type {any} */
    state: null,
    /** 上一次画的手数（-1：换了盘、还没画过，下一手不播落下）。 */
    lastMoves: -1,
    /** 悬停在效果层上画着（棋盘不画虚影）。 */
    handOn: false,
    /** 正在给光照层画底色（落着的子只画底色、记下来给高度图）。 */
    albedo: false,
    /** 正在画记号那一层（光照层开着）：坐标字垫晕。 */
    haloOn: false,
    lifted,
    geometry: () => game.geometry(B.px),
    /** @param {number} x @param {number} y @returns {[number, number]} */
    at: (x, y) => {
      const { margin, step } = B.geometry();
      return [margin + x * step, margin + y * step];
    },
    /** @param {number} i */
    xy: (i) => B.at(i % game.size(), Math.floor(i / game.size())),
    stone,
    dpr,
    themeKey,
    /** 停掉排着的下一帧、马上重画。 */
    repaint() {
      if (frame) cancelAnimationFrame(frame);
      paint();
    },
    gridLines,
    coordLabels,
    paintNumbers,
    pendingAt,
    hoverGhost,
    cursor,
  };
  B.colors = readColors();

  /** 这一套颜色和材质的名字（缓存的小图按它分；换主题就换了）。 */
  function themeKey() {
    const c = B.colors;
    return (c.key ??= JSON.stringify([c.black, c.blackHi, c.blackRim, c.white, c.whiteHi, c.whiteRim, c.mat]));
  }

  /** 改了大小、换了深浅色以后调。 */
  function resize(/** @type {number} */ sizePx) {
    B.px = Math.max(120, Math.floor(sizePx));
    const d = window.devicePixelRatio || 1;
    canvas.style.width = canvas.style.height = `${B.px}px`;
    canvas.width = canvas.height = Math.round(B.px * d);
    B.g.setTransform(d, 0, 0, d, 0, 0);
    B.colors = readColors();
  }

  /** 抬起时左上的亮边，跟着子一起斜。 */
  function rimAt(cx, cy, r, h, alpha, tilt) {
    const g = B.g;
    g.save();
    tiltAt(g, cx, cy, tilt);
    drawRim(g, cx, cy, r, h, B.colors.rim, alpha);
    g.restore();
  }

  /**
   * 一颗子。scale、alpha 给虚影、半透明的子用；h 是离盘面多高（× 半径，web/feel-light.js），抬起来变大、影子往右下散开变淡。
   * 平涂的子（colors.kind === "flat"）落着时没有影子，抬起来才有。at：按哪一点的光画（提子飘走的用它原来那一格）。
   * @param {number} cx @param {number} cy @param {number} color
   * @param {{ alpha?: number, scale?: number, shadow?: boolean, h?: number, squash?: number, tilt?: any, press?: number, at?: [number, number] | null }} [o]
   */
  function stone(cx, cy, color, { alpha = 1, scale = 1, shadow = true, h = 0, squash = 1, tilt = null, press = 0, at = null } = {}) {
    const g = B.g;
    const colors = B.colors;
    const { step } = B.geometry();
    const r0 = step * R * scale;
    const m = colors.mat;
    const flat = colors.kind === "flat";
    const base = quant(step * R);
    if (B.albedo) {
      // 光照层的底色：不画影子、不画高光（光照层算）；墨晕是纸上的墨，照画
      if (color === 1 && m.bleed > 0) bleedAt(cx, cy, r0, 1, step);
      const side = base * 2 + 4;
      const v = Math.abs(Math.round(cx / step) * 7 + Math.round(cy / step) * 13) % 8;
      const sp = sprite(`alb-stone|${color}|${v}|${themeKey()}`, side, dpr(), (sg, s) => paintStoneAlbedo(sg, s / 2, s / 2, base, color, colors, v + 1));
      if (sp) stamp(g, sp, cx, cy, side * (r0 / base));
      else paintStoneAlbedo(g, cx, cy, r0, color, colors, v + 1);
      sceneStones.push({ x: cx, y: cy, r: r0, color });
      return;
    }
    // 墨晕：黑子落在纸上边上一圈极淡的洇，只在落着时（抬起来就没了）；形状按落在哪一点挑一种
    if (!flat && shadow && color === 1 && m.bleed > 0) bleedAt(cx, cy, r0, alpha * Math.max(0, 1 - Math.max(0, h) * 4), step);
    if (shadow && (!flat || h > 0)) drawShadow(g, cx, cy, r0, h, colors.shadow, { alpha, ...game.rest, contact: flat ? 0 : 1 });
    if (!flat) drawPress(g, cx, cy, r0, colors.shadow, press * alpha, game.rest);
    const r = r0 * liftScale(h) * squash;
    g.save();
    tiltAt(g, cx, cy, tilt);
    g.globalAlpha = alpha;
    // 光照层开着：效果层、记号那一层的子也用光照层按这一点的光算好的样子，和盘面上静着的子一样；落定交回去不跳
    const ls = litStone(color, base, at ?? [cx, cy]);
    if (ls) stamp(g, ls, cx, cy, ls.side * (r / base));
    else if (flat) {
      g.fillStyle = color === 1 ? colors.black : colors.white;
      g.beginPath();
      g.arc(cx, cy, r, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = color === 1 ? colors.blackRim : colors.whiteRim;
      g.lineWidth = Math.max(0.6, r * 0.1);
      g.beginPath();
      g.arc(cx, cy, r - g.lineWidth / 2, 0, Math.PI * 2);
      g.stroke();
    } else {
      // 子的柔光：一颗子画一张小图（按格距、颜色、材质缓存），落着的、抬着的、悬着的都从这张图画
      const side = base * 2 + 4;
      const sp = sprite(`go-stone|${color}|${themeKey()}`, side, dpr(), (sg, s) => paintStone(sg, s / 2, s / 2, base, color, colors, m));
      if (sp) stamp(g, sp, cx, cy, side * (r / base));
      else paintStone(g, cx, cy, r, color, colors, m);
    }
    g.restore();
    rimAt(cx, cy, r, h, alpha, tilt);
  }

  /** 光照层按 at 那一点的光算好的子；没开光照层回 null。 */
  function litStone(/** @type {number} */ color, /** @type {number} */ base, /** @type {[number, number]} */ at, near = true) {
    const L = litFor(canvas);
    if (!L) return null;
    // 静着画一次的（新局页悬着的子）要这一格准确的那张；动着每帧重画的可以先借附近的
    return near ? L.litSprite(stoneSpec(color, base, at)) : L.litSprites([stoneSpec(color, base, at)])[0];
  }
  /**
   * 光照层算这颗子要的那一份（litSprite 的 spec）。纹路按落在哪一格挑；动着的子缺这一格时借同色附近的一张（near：不管纹路），
   * 动着的时候纹路本来就跟着格子换，看不出来。
   */
  function stoneSpec(/** @type {number} */ color, /** @type {number} */ base, /** @type {[number, number]} */ [ax, ay]) {
    const { step } = B.geometry();
    const colors = B.colors;
    const v = Math.abs(Math.round(ax / step) * 7 + Math.round(ay / step) * 13) % 8;
    return {
      key: `${kind}|${color}|${v}|${themeKey()}`,
      near: `${kind}|${color}|${themeKey()}`,
      r: base,
      at: [ax, ay],
      albedo: (sg, x, y, rr) => paintStoneAlbedo(sg, x, y, rr, color, colors, v + 1),
      relief: (hg, mg, e, top, x, y, rr) => reliefStone(hg, mg, e, top, x, y, rr, color),
    };
  }

  /** 墨晕：小图按形状缓存，画在子底下（主题给了才有；围棋的榧木盘是 0）。 */
  function bleedAt(cx, cy, r, k, step) {
    if (!(k > 0.01)) return;
    const g = B.g;
    const m = B.colors.mat;
    const kind = Math.abs(Math.round(cx / step) * 7 + Math.round(cy / step) * 13) % BLEED_KINDS;
    const base = quant(step * R);
    const side = base * BLEED_R * 2 + 6;
    const sp = sprite(`bleed|${kind}|${m.bleedInk}|${m.bleed}`, side, dpr(), (sg, s) => paintBleed(sg, s / 2, s / 2, base, m.bleedInk, m.bleed, kind), { over: 1 });
    g.save();
    g.globalAlpha = k;
    if (sp) stamp(g, sp, cx, cy, side * (r / base));
    else paintBleed(g, cx, cy, r, m.bleedInk, m.bleed, kind);
    g.restore();
  }

  /** 盘面的纸纹 / 木纹：整块棋盘一张图，按大小和主题缓存；局面变了也不用重画。 */
  function surface() {
    const m = B.colors.mat;
    if (m.surface === "none" || !(m.fiber > 0)) return;
    const px = B.px;
    const sp = sprite(`surface|${kind}|${m.surface}|${m.fiber}|${m.fiberInk}|${m.sheen}`, quant(px, 16), dpr(), (sg, s) => paintSurface(sg, s, s, m, game.surface(m)), { over: 1 });
    if (sp) stamp(B.g, sp, px / 2, px / 2, px);
  }

  /** 里面的格线（外框各棋自己画）：线宽 width，颜色 colors.grid。 */
  function gridLines(/** @type {number} */ width) {
    const g = B.g;
    const n = game.size();
    const { margin, step } = B.geometry();
    const end = margin + (n - 1) * step;
    g.strokeStyle = B.colors.grid;
    g.lineWidth = width;
    g.beginPath();
    for (let i = 1; i < n - 1; i++) {
      const p = Math.round(margin + i * step) + 0.5;
      g.moveTo(margin, p);
      g.lineTo(end, p);
      g.moveTo(p, margin);
      g.lineTo(p, end);
    }
    g.stroke();
  }

  /**
   * 坐标：列写在上沿（bottom：下沿也写），行从下往上写在左沿（right：右沿也写），在坐标带正中（带子到边上那颗子为止）；
   * 格子密了隔一个标一个。光照层开着时（记号那一层）垫一圈晕：底下的光会变。
   * @param {string} color @param {{ cols: string, bottom?: boolean, right?: boolean }} o
   */
  function coordLabels(color, { cols, bottom = false, right = false }) {
    const g = B.g;
    const px = B.px;
    const halo = B.haloOn ? haloOf(color) : null;
    const n = game.size();
    const { margin, step, fs } = B.geometry();
    if (!fs) return;
    g.save();
    g.fillStyle = halo ? solid(color) : color;
    g.font = `${fs}px ${NUM_FONT}`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    const o = (margin - step * R - 1) / 2;
    for (const i of coordIndices(n, coordStride(step, fs * 0.62 + 2))) {
      const p = margin + i * step;
      label(g, cols[i], p, o, halo);
      if (bottom) label(g, cols[i], p, px - o, halo);
    }
    for (const i of coordIndices(n, coordStride(step, fs + 2))) {
      const p = margin + i * step;
      label(g, String(n - i), o, p, halo);
      if (right) label(g, String(n - i), px - o, p, halo);
    }
    g.restore();
  }

  /**
   * 子上的手数（看以前的局、复盘）：一格一格淡入淡出（web/num-fade.js；进复盘淡出来、退出淡掉）。
   * 黑子上白字、白子上黑字（照子的颜色，不照手数单双：淡掉的那颗也对）。回 true 是还在淡。
   * @param {Map<number, string>} want @param {number} fontPx @param {number} now
   */
  function paintNumbers(want, fontPx, now) {
    const g = B.g;
    const { colors, state } = B;
    const { step } = B.geometry();
    const ms = still() ? 0 : motion() === "less" ? NUM_FADE_LESS_MS : NUM_FADE_MS;
    const nf = nums.step(now, want, (i) => !!state.cells[i] && !lifted.has(i), ms);
    if (nf.list.length) {
      g.save();
      g.font = `${fontPx}px ${NUM_FONT}`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      for (const { cell, text, alpha } of nf.list) {
        const [cx, cy] = B.xy(cell);
        g.globalAlpha = alpha;
        g.fillStyle = state.cells[cell] === 1 ? colors.whiteHi : colors.black;
        g.fillText(text, cx, cy + step * 0.02);
      }
      g.restore();
    }
    return nf.busy;
  }

  /** 还没落定的那一手（你的、还没下）：半透明的子（悬停在效果层上画着时不画），外面一圈墨蓝虚线。 */
  function pendingAt(/** @type {number} */ cell, /** @type {number} */ color) {
    const [cx, cy] = B.xy(cell);
    if (!B.handOn) stone(cx, cy, color, { alpha: PENDING_ALPHA, shadow: false });
    drawPending(B.g, cx, cy, B.geometry().step, B.colors);
  }

  /** 鼠标下的虚影（动效「关」时；别的时候是效果层上的呼吸悬停）。skip：这一格不画。 */
  function hoverGhost(/** @type {number} */ alpha, /** @type {(i: number) => boolean} */ skip = () => false) {
    const s = B.state;
    if (!(s.hover && s.ghost && !B.handOn)) return;
    const [x, y] = s.hover;
    const i = y * game.size() + x;
    if (s.cells[i] || skip(i)) return;
    const [cx, cy] = B.at(x, y);
    stone(cx, cy, s.ghost, { alpha, shadow: false });
  }

  /** 键盘光标：一圈淡光加四个角（web/marks.js）。 */
  function cursor() {
    const c = B.state.cursor;
    if (c) drawCursor(B.g, ...B.at(c[0], c[1]), B.geometry().step, B.colors);
  }

  /** 效果层要的：格子在哪、按这块棋盘画子、哪些格子先不画。 */
  const A = {
    point: (/** @type {number} */ i) => {
      const [x, y] = B.xy(i);
      return { x, y, step: B.geometry().step };
    },
    draw: (ctx, x, y, v, o) => drawOn(ctx, x, y, v, o),
    lift(/** @type {number[]} */ cells, /** @type {boolean} */ on) {
      for (const i of cells) {
        const k = (lifted.get(i) ?? 0) + (on ? 1 : -1);
        if (k > 0) lifted.set(i, k);
        else lifted.delete(i);
      }
      if (B.state && B.px) B.repaint();
    },
    cells: () => B.state?.cells ?? [],
    get size() {
      return game.size();
    },
    /** 光照层开着、在算光：盘上的子是光照层整盘算的（投影、窗影、邻子的遮挡），效果层画的单颗对不上。 */
    lit: () => !!litFor(canvas),
    drops,
  };
  /** 在别的画布上按这块棋盘的格距画一颗子（效果层画抬起的子用）：x、y 是画布坐标，o.h 是高度。 */
  function drawOn(ctx, x, y, color, o = {}) {
    const keep = B.g;
    B.g = ctx;
    try {
      stone(x, y, color, o);
    } finally {
      B.g = keep;
    }
  }

  /** 盘面这一层的 key：一样就不用重画底色、不用重算光。 */
  function sceneKey() {
    const c = B.colors;
    const lift = [...lifted.keys()].sort((a, b) => a - b).join(",");
    return [kind, B.px, slipEdge(), dpr(), game.size(), themeKey(), c.grid, c.frame, c.star, Array.prototype.join.call(B.state.cells, ""), lift, ...(game.sceneExtra?.() ?? [])].join("|");
  }

  /** 盘面那一块（光照层的树影在这里淡一半）：格线外再半格，边上的子也在里面。 */
  function surfaceOf() {
    const { margin, step } = B.geometry();
    const a = Math.max(0, margin - step / 2);
    return { x: a, y: a, w: B.px - 2 * a, h: B.px - 2 * a };
  }

  /** 高度图、材质图：格线、星位刻进去一点，子是扁圆顶（web/feel-lighting.js reliefStone）。 */
  function reliefOf(list) {
    return (hg, mg, e, top) => {
      const keepG = B.g;
      const keepC = B.colors;
      const groove = e.hv(top - 0.35);
      B.colors = { ...keepC, grid: groove, frame: groove, star: groove, frameGlow: "transparent" };
      B.g = hg;
      try {
        game.drawBoard({ coords: false });
      } finally {
        B.g = keepG;
        B.colors = keepC;
      }
      for (const s of list) reliefStone(hg, mg, e, top, s.x, s.y, s.r, s.color);
    };
  }

  /** 预热用（feel-hand.js 的 rehearseSoon）：棋盘中间那一点，黑白两色；光照层开着时画法不一样，分开预热。 */
  const warmSpec = () => {
    const n = game.size();
    return B.state && B.px ? { kind, cell: Math.floor((n * n) / 2), pieces: [1, 2], look: litFor(canvas) ? "lit" : "2d" } : null;
  };
  function paint() {
    frame = 0;
    if (!B.state || !B.px) return;
    // 闲下来预热拿起、落下的画法（第一次落子不卡）
    rehearseSoon(A, warmSpec);
    const L = litFor(canvas);
    if (!L) return paintPass("all");
    const sg = L.begin(sceneKey(), B.px, B.px);
    if (sg) {
      const keep = B.g;
      B.g = sg;
      B.albedo = true;
      sceneStones = [];
      try {
        paintPass("scene");
      } finally {
        B.g = keep;
        B.albedo = false;
      }
      L.commit({ relief: reliefOf(sceneStones), surface: surfaceOf() });
    }
    paintPass("marks");
  }

  /** pass：all 全画（没有光照层）；scene 只画盘面（线、星、落着的子）；marks 只画记号。 */
  function paintPass(/** @type {"all" | "scene" | "marks"} */ pass) {
    const S = pass !== "marks";
    const M = pass !== "scene";
    const now = performance.now();
    if (pass !== "scene") B.g.clearRect(0, 0, B.px, B.px);
    if (pass === "all") surface();
    if (S) game.drawBoard({ coords: pass === "all" });
    if (pass === "marks") {
      B.haloOn = true;
      game.drawCoords();
      B.haloOn = false;
    }
    if (game.paintPass({ pass, S, M, now })) frame = requestAnimationFrame(paint);
  }

  function draw(next) {
    // 复盘又走了一手：上一手还没落定的直接到最后（按住方向键连走时不排队）
    const walk = next.walk && next.walk.seq !== walkSeq ? next.walk : null;
    if (walk) {
      walkSeq = walk.seq;
      walkFx?.end();
      walkFx = null;
    }
    // 局面变了、碰到效果层拿着的子（她提了正在被震的子、悔棋……）：先把那几下跳到最后，不然效果层在原处再画一颗
    settleTouched({ lifted, drops, before: seen, after: next.cells });
    const before = seen;
    seen = Array.from(next.cells);
    game.prepare?.(next);
    const geo = B.geometry();
    noteSlipLine(B.px, game.slipLine(geo, B.px));
    noteReach(B.px, B.px - geo.margin + geo.step * R);
    const prev = B.lastMoves;
    if (next.moves < prev) for (const d of drops.splice(0)) d.end();
    B.lastMoves = next.moves;
    B.state = next;
    game.onDraw(next, { before, prev, now: performance.now(), calm: still() });
    // 复盘往后、往回只走了一手：多出来的子落定，没了的淡掉（web/feel-hand.js 的 stepStones）；一次跳几手直接画
    if (walk && Math.abs(walk.dir) === 1 && before.length === next.cells.length) walkFx = stepStones(A, stoneDiff(before, next.cells));
    // 大错被拦（指点局）：「确定吗？」出来那一下景深；小笺收起就停
    const bk = next.block ? `${next.block.cell}:${next.moves}` : "";
    if (bk !== blockKey) {
      blockKey = bk;
      if (blockFx?.live()) blockFx.end();
      blockFx = next.block ? blockFocus(A, game.blockOf ? game.blockOf(next) : next.block) : null;
      if (next.block) blockSound();
    }
    // 准备落子：悬停挂在哪一点（两步落子 / 指导里还没落的那颗也是它）
    B.handOn = hoverHold(A, hoverKey, game.handOf(next));
    B.repaint();
  }

  /** 画布上的一点（CSS 像素，相对画布左上角）落在哪个交叉点；太远了回 null。 */
  function cellAt(/** @type {number} */ x, /** @type {number} */ y) {
    const n = game.size();
    const { margin, step } = B.geometry();
    const gx = Math.round((x - margin) / step);
    const gy = Math.round((y - margin) / step);
    if (gx < 0 || gy < 0 || gx >= n || gy >= n) return null;
    const [cx, cy] = B.at(gx, gy);
    if (Math.hypot(cx - x, cy - y) > step * game.hitR) return null;
    return [gx, gy];
  }

  /** 两种棋一样的那一套对外方法；各棋再并上自己的。 */
  const api = {
    /** 不再画（换到别的棋时：画布是几种棋共用的，别让这边没跑完的动画盖掉那边）。 */
    stop() {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      B.handOn = hoverHold(A, hoverKey, { cell: null, color: 0 });
      for (const d of drops.splice(0)) d.end();
    },
    resize,
    draw,
    /**
     * 子一直拿在手上：只换光标在哪（画布 CSS 像素，可以在画布外；null 是不在桌上、收起），不重画棋盘。
     * 下不了的地方效果层上的子跟着光标走；能下的点照 draw 给的 hand / hover 吸附。
     */
    float(/** @type {[number, number] | null} */ p) {
      if (!B.state || String(p) === String(B.state.free ?? null)) return;
      B.state = { ...B.state, free: p };
      const was = B.handOn;
      B.handOn = hoverHold(A, hoverKey, game.handOf(B.state));
      if (was !== B.handOn) paint();
    },
    cellAt,
    /** 交叉点在画布上的位置（CSS 像素）和格距：给棋盘上的小笺定位。 */
    pointOf: A.point,
    /** 现在盘上的子（收子：开新局前抄一份）。 */
    cells: () => (B.state ? Array.from(B.state.cells) : []),
    /** 下完收子：cells（开新局前抄的那份）的子一颗颗飞回那一色现在的罐里（飞行层画；棋盘照新局面画）。新局摆好以后叫。 */
    sweep: (/** @type {number[]} */ cells) => sweepStones(A, { cells }),
    lay: (/** @type {number[]} */ cells) => layStones(A, { cells }),
    /** 有动画在跑（给测试和截图看）。 */
    animating: () => frame !== 0,
    /** 效果层正拿着的格子（测试看）。 */
    lifted: () => [...lifted.keys()],
    /** 在别的画布上按这块棋盘的格距画一颗子（效果层画抬起的子用）：x、y 是画布坐标，h 是高度。 */
    drawStone: drawOn,
    /**
     * 光照层按棋盘上 at 那一点（画布 CSS 像素）的光算好的一颗子（新局页天元上悬着的那两颗用）：
     * 回 { cv, side, r }（side 是小图的 CSS 边长，子的半径是 r）；光照层没开、还没算过光回 null。
     */
    litStone(/** @type {number} */ color, /** @type {[number, number]} */ at) {
      if (!B.px) return null;
      const base = quant(B.geometry().step * R);
      const ls = litStone(color, base, at, false);
      return ls ? { ...ls, r: base } : null;
    },
    /**
     * 这一格要落一颗 color 的子（她想好了、还在等最短的思考时间）：先把落点上那张打过光的小图排上算（不等显卡读回），
     * 落子的那几帧（从罐里飞过来、落下，光都按落点算）就不用当场现算。
     */
    warmCell(/** @type {number} */ cell, /** @type {number} */ color) {
      const L = litFor(canvas);
      if (!L || !B.px) return;
      const P = A.point(cell);
      L.litSprites([stoneSpec(color, quant(B.geometry().step * R), [P.x, P.y])], false, { done: () => {} });
    },
    /** 光照层算 at 那一点（画布 CSS 像素）这颗子要的那一份（预热用，lighting.prefetch）；棋盘还没摆过回 null。 */
    stoneSpec(/** @type {number} */ color, /** @type {[number, number]} */ at) {
      if (!B.px) return null;
      return stoneSpec(color, quant(B.geometry().step * R), at);
    },
    /**
     * 盘上落着的子不打光时的样子（和 stone() 同一套画法，不画影子）：光照层没开、还没算过光时，新局页天元上悬着的子用它。
     * 回 { cv, side, r }（side 是小图的 CSS 边长，子的半径是 r）；棋盘还没摆过回 null。
     */
    restStone(/** @type {number} */ color) {
      if (!B.px) return null;
      const r = quant(B.geometry().step * R);
      const side = r * 2 + 4;
      const sp = sprite(`np-rest|${kind}|${color}|${r}|${litFor(canvas) ? 1 : 0}|${themeKey()}`, side, dpr(), (sg, s) => {
        const keep = { g: B.g, albedo: B.albedo };
        B.g = sg;
        B.albedo = false;
        try {
          // 按格距画的子半径是 step × R；小图里照 r 画，所以临时缩一下（stone() 只认 scale）
          stone(s / 2, s / 2, color, { shadow: false, scale: r / (B.geometry().step * R), at: null });
        } finally {
          B.g = keep.g;
          B.albedo = keep.albedo;
        }
      });
      return sp ? { ...sp, r } : null;
    },
    refreshColors: () => {
      B.colors = readColors();
      B.repaint();
    },
    /**
     * 预热（换到这种棋之前，闲着时由 main.js 叫一次）：照现在读到的颜色把盘面纹理、黑白两颗子的小图画进缓存，
     * 画在 ctx（一张看不见的画布）上；这块棋盘自己的笔、颜色、大小画完换回来，不重画、不排 rAF。
     * 第一次换过来时就不用当场建这些小图（象棋、围棋第一次换过来那一下最慢的就是它们）。
     */
    warm(/** @type {CanvasRenderingContext2D} */ ctx, /** @type {number} */ side) {
      const keep = { g: B.g, colors: B.colors, px: B.px };
      B.g = ctx;
      B.colors = readColors();
      B.px = Math.max(120, Math.floor(side));
      try {
        surface();
        const [x, y] = B.at(0, 0);
        stone(x, y, 1);
        stone(x, y, 2);
      } finally {
        B.g = keep.g;
        B.colors = keep.colors;
        B.px = keep.px;
      }
    },
  };

  return { board: B, A, api };
}
