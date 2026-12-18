// @ts-check
// 画象棋棋盘（docs/xiangqi.md §4）：9 条纵线 × 10 条横线，河（楚河 汉界）、九宫斜线、炮位兵位的小标、上下两排纵线号
// （下面红方「九 … 一」、上面黑方「1 … 9」；你执黑时整个棋盘转过来，你那边永远在下面）。
// 子、选中（抬起一点）、能走的点（小圆点）、能吃的子（外面一圈）、最后一步（落点贴着子一圈朱细线、来处朱空心小点）、被将军（将上一圈朱红）、
// 走不了的点（闪一下）、键盘光标、拖着的子。只管画和「点在哪个交叉点」，规则、引擎都不在这里。
// 样子全从 CSS 变量读（web/xiangqi-theme.css，它又照 theme.css 的颜色），换主题不改这里。
// 动的：选着的子抬到 1.8、呼吸（效果层 web/feel-hand.js 的 selectHold，只在选着时转 rAF；放下 0.13 秒落回去）、
// 走子拿起 → 划弧平移 → 落下压实（carryPiece，替掉以前 0.18 秒的「滑过去」）、吃子木子震碎（web/feel-capture.js，替掉以前 0.3 秒的淡出）、
// 走不了的那一点闪一下（0.5 秒）；
// 动完就停。动效「关」（web/motion.js）时直接画成最后的样子（选着的子静静抬着；点错的 × 静静标着，0.6 秒后去掉）。
// drop：{ by: "you" | "her", doubt }（她犹豫：先拿起来悬一下再走）；false 不播（现在没人传；换一手的那一盘照播）。不传就按 flip 猜谁走的。
// 子的影子、抬高照 web/feel-light.js 那一套光：piece() 的 h 是离盘面多高（× 半径；选中、拖着、走着都是抬起的）。

import { BLACK, HIDDEN, KING, Position, RED, colorOf, faceOf, typeOf } from "./xiangqi-rules.js";

const FLASH_MS = 500;
import { LINE_STEP, PENDING_ALPHA, SHOULD_ALPHA, STRUCK_ALPHA, drawArrow, drawCursor, drawFlash, drawFrom, drawHint, drawHintMoves, drawLastRing, drawLineBadge, drawLineStep, drawPath as drawMarkPath, drawPending, drawPicked, drawShould, drawStrike, markColors } from "./marks.js";
import { coordIndices, coordStride, coordsQuiet } from "./coord-label.js";
import { drawPress, drawRim, drawShadow, liftScale, tiltAt } from "./feel-light.js";
import { haloOf, label, litFor, solid, reliefPiece } from "./feel-lighting.js";
import { noteReach, noteSlipLine, slipEdge } from "./board-edge.js";
import { PIECE_R, xqGeometry } from "./xq-geometry.js";
import { motion, still } from "./motion.js";
import { HEIGHT } from "./feel-light.js";
import { carryPiece, feelNow, homePieces, rehearseSoon, selectHold, settleTouched, stepPiece } from "./feel-hand.js";
import { blockFocus, drawBloom, drawGood, goodMark, checkMove } from "./feel-key.js";
import { BLOOM, checkKind } from "./feel-moments.js";
import { xqCapture, xqCaptureAlone } from "./feel-capture.js";
import { blockSound, moveSound } from "./feel-sound.js";
import { carvedRing, carvedText, grainOf, matOf, quant, paintLacquer, paintSurface, paintWoodGrain, sprite, stamp } from "./feel-material.js";

let viewSeq = 0;

/** 落着时影子的软硬、往下偏多少（× 半径）：照 0.36 的样子（以前是 shadowBlur 0.25r、往下 0.1r）。 */
const REST = { soft: 0.2, drop: 0.08 };

const FONT = '"BG Serif", "Noto Serif SC", "Songti SC", "STSong", "SimSun", serif';
/**
 * 揭棋扣着的子翻开：一局下完（或复盘按「全部翻开」）时背面一颗接一颗淡掉，露出底下的真身份。
 * 每颗淡 fade 毫秒、横着收一点（像翻过来），从盘中间往外一颗接一颗隔 gap 毫秒，整盘最多拖 spread 毫秒。「少」一起淡、不收；「关」直接翻开。
 */
export const JQ_REVEAL = { fade: 420, gap: 28, spread: 480, squeeze: 0.18 };
const RED_FILES = "九八七六五四三二一";
const BLACK_FILES = "123456789";


/** @param {HTMLCanvasElement} canvas */
export function createXiangqiBoardView(canvas) {
  let g = /** @type {CanvasRenderingContext2D} */ (canvas.getContext("2d"));
  let px = 0;
  /** 颜色、材质（CSS 变量读来的；key 是缓存小图用的名字，用到时才算）。 @type {any} */
  let colors = readColors();
  let state = null;
  /** 上一次画的格子（抄一份）。 */
  let seen = [];
  let flash = null; // { s, t }
  let frame = 0;
  /** 效果层正拿在手上画的格子（选着的、走着的子）：棋盘这时不画它们（格子 → 几下在拿着）。 */
  const lifted = new Map();
  /** 大错被拦的景深：哪一次拦、句柄。 */
  let blockKey = "";
  let blockFx = null;
  /** 复盘一步步走：上一次播的是哪一步（next.walk.seq）、那一下的句柄。 */
  let walkSeq = 0;
  /** @type {{ end(): void } | null} */
  let walkFx = null;
  const selKey = `select:xq:${++viewSeq}`;
  /** 正在给光照层（web/feel-lighting.js）画底色：落着的子只画底色（不画清漆的光、刻字的明暗边），记下来给高度图。 */
  let albedo = false;
  /** 正在画记号那一层（光照层开着）：坐标字垫晕。 */
  let haloOn = false;
  /** @type {{ x: number, y: number, r: number, text: string | null }[]} */
  let scenePieces = [];
  /**
   * 每颗子的木纹角度（格子号 → 弧度，空格 null）：开局时按格子和子定（grainOf），走一步跟着子走，悔棋退回去，
   * 吃掉的那颗把它的角度交给碎子（xqCapture 的 grain），所以碎的时候裂口顺着看得见的纹。
   */
  const grains = new Array(90).fill(null);
  /** 走过的几步（悔棋时把木纹退回去）：{ moves, from, to, g: 被吃那颗的木纹 }。 */
  const grainLog = [];
  const drops = [];
  const A = {
    point: (s) => {
      const [x, y] = pointOf(s);
      return { x, y, step: geometry().step };
    },
    draw: (ctx, x, y, p, o) => drawOn(ctx, x, y, p, o),
    /** 这一格上那颗子的木纹角度（测试看；碎子从这里拿）。 */
    grain: (s) => grains[s] ?? null,
    lift(cells, on) {
      for (const i of cells) {
        const k = (lifted.get(i) ?? 0) + (on ? 1 : -1);
        if (k > 0) lifted.set(i, k);
        else lifted.delete(i);
      }
      if (state && px) paint();
    },
    cells: () => state?.cells ?? [],
    grid: () => colors?.grid,
    check: () => colors?.check,
    // 碎块的断面（木色）、裂口、影子
    wood: () => colors?.back,
    edge: () => colors?.faceEdge,
    shadow: () => colors?.shadow,
    drops,
  };
  function drawOn(ctx, x, y, p, o = {}) {
    const keep = g;
    g = ctx;
    try {
      piece(x, y, p, o);
    } finally {
      g = keep;
    }
  }
  let lastKey = "";

  function readColors() {
    const s = getComputedStyle(canvas);
    const v = (name, fallback) => s.getPropertyValue(name).trim() || fallback;
    return {
      grid: v("--xq-grid", "rgb(40 30 20 / 0.7)"),
      frame: v("--xq-frame", "rgb(30 22 14 / 0.9)"),
      river: v("--xq-river", "rgb(40 30 20 / 0.55)"),
      coord: v("--xq-coord", "rgb(40 30 20 / 0.6)"),
      face: v("--xq-face", "#f3ead6"),
      back: v("--xq-back", "#a8865a"),
      backMark: v("--xq-back-mark", "rgb(255 248 230 / 0.55)"),
      faceEdge: v("--xq-face-edge", "rgb(60 45 30 / 0.55)"),
      red: v("--xq-red", "#b8371f"),
      black: v("--xq-black", "#231c16"),
      shadow: v("--xq-shadow", "rgb(60 45 30 / 0.35)"),
      rim: v("--lift-rim", "transparent"),
      dot: v("--xq-dot", "rgb(31 79 134 / 0.75)"),
      check: v("--xq-check", "#c23b22"),
      vermilion: v("--vermilion", "#b8371f"),
      good: v("--good", "#2f6f73"),
      winUnder: v("--win-under", "rgb(246 240 227 / 0.8)"),
      // 记号的颜色（墨蓝你的、石青建议、朱刚发生的；web/marks.js）
      ...markColors(v),
      // 材质（web/feel-material.js）：纸纹；木子的木纹、清漆、刻字
      mat: matOf({
        surface: v("--mat-surface", "none"),
        fiber: v("--mat-fiber", "0"),
        fiberInk: v("--mat-fiber-ink", "rgb(60 45 30)"),
        sheen: v("--mat-sheen", "transparent"),
      }),
      grain: v("--xq-grain", "rgb(120 80 40)"),
      grainAlpha: Number.parseFloat(v("--xq-grain-alpha", "0")) || 0,
      lacquer: Number.parseFloat(v("--xq-lacquer", "0")) || 0,
      carve: v("--xq-carve", "transparent"),
      lip: v("--xq-lip", "transparent"),
    };
  }

  /** 格距、左上角的点。棋盘竖着放：高度管着，宽窗口里左右留空；窄窗口贴着上沿排（web/xq-geometry.js）。 */
  function geometry() {
    return xqGeometry(px, slipEdge());
  }

  /** 盘面那一块（光照层的树影在这里淡一半）：九路十线外再半格。 */
  function surfaceOf() {
    const { step, x0, y0 } = geometry();
    return { x: x0 - step / 2, y: y0 - step / 2, w: step * 9, h: step * 10 };
  }

  /** 格子号 → 画布上的点（flip：你执黑，转过来）。 */
  /** @returns {[number, number]} */
  function pointOf(s) {
    const { step, x0, y0 } = geometry();
    let f = s % 9;
    let r = Math.floor(s / 9);
    if (state?.flip) {
      f = 8 - f;
      r = 9 - r;
    }
    return [x0 + f * step, y0 + (9 - r) * step];
  }

  function cellAt(x, y) {
    const { step, x0, y0 } = geometry();
    let f = Math.round((x - x0) / step);
    let r = 9 - Math.round((y - y0) / step);
    if (f < 0 || f > 8 || r < 0 || r > 9) return null;
    const [cx, cy] = [x0 + f * step, y0 + (9 - r) * step];
    if (Math.hypot(x - cx, y - cy) > step * 0.55) return null;
    if (state?.flip) {
      f = 8 - f;
      r = 9 - r;
    }
    return r * 9 + f;
  }

  function resize(sizePx) {
    px = Math.max(120, Math.floor(sizePx));
    const dpr = window.devicePixelRatio || 1;
    canvas.style.width = canvas.style.height = `${px}px`;
    canvas.width = canvas.height = Math.round(px * dpr);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    colors = readColors();
    // 键盘焦点框贴着盘面画（竖盘比方画布窄，框画在画布外沿会穿进右边「本局」）：web/css/board.css 用这个左右收进去
    const { step, x0 } = geometry();
    canvas.parentElement?.style.setProperty("--xq-focus-x", `${Math.max(0, Math.round(x0 - step * 0.75))}px`);
    if (state) paint();
  }

  /** 盘面的纸纹：整块一张图，按大小和主题缓存。 */
  function surface() {
    const m = colors.mat;
    if (m.surface === "none" || !(m.fiber > 0)) return;
    const sp = sprite(`surface|xq|${m.surface}|${m.fiber}|${m.fiberInk}|${m.sheen}`, quant(px, 16), dpr(), (sg, s) => paintSurface(sg, s, s, m, { seed: 7 }), { over: 1 });
    if (sp) stamp(g, sp, px / 2, px / 2, px);
  }

  function line(x1, y1, x2, y2) {
    g.beginPath();
    g.moveTo(x1, y1);
    g.lineTo(x2, y2);
    g.stroke();
  }

  function drawBoard({ coords = true } = {}) {
    const { step, x0, y0 } = geometry();
    const w = step * 8;
    const h = step * 9;
    g.lineCap = "round";
    // 外框
    g.strokeStyle = colors.frame;
    g.lineWidth = Math.max(1.5, step * 0.05);
    g.strokeRect(x0 - step * 0.12, y0 - step * 0.12, w + step * 0.24, h + step * 0.24);
    g.lineWidth = Math.max(1, step * 0.03);
    g.strokeRect(x0, y0, w, h);
    g.strokeStyle = colors.grid;
    g.lineWidth = Math.max(0.8, step * 0.022);
    for (let r = 1; r < 9; r++) line(x0, y0 + r * step, x0 + w, y0 + r * step);
    // 纵线：河那里断开（两边的边线不断）
    for (let f = 1; f < 8; f++) {
      line(x0 + f * step, y0, x0 + f * step, y0 + 4 * step);
      line(x0 + f * step, y0 + 5 * step, x0 + f * step, y0 + h);
    }
    // 九宫斜线
    for (const top of [0, 7]) {
      line(x0 + 3 * step, y0 + top * step, x0 + 5 * step, y0 + (top + 2) * step);
      line(x0 + 5 * step, y0 + top * step, x0 + 3 * step, y0 + (top + 2) * step);
    }
    // 炮位、兵位的小标（四个角各一道折线）
    const mark = (f, r) => {
      const cx = x0 + f * step;
      const cy = y0 + r * step;
      const a = step * 0.08;
      const b = step * 0.22;
      for (const dx of [-1, 1]) {
        if ((dx < 0 && f === 0) || (dx > 0 && f === 8)) continue;
        for (const dy of [-1, 1]) {
          g.beginPath();
          g.moveTo(cx + dx * a, cy + dy * (a + b));
          g.lineTo(cx + dx * a, cy + dy * a);
          g.lineTo(cx + dx * (a + b), cy + dy * a);
          g.stroke();
        }
      }
    };
    for (const r of [2, 7]) for (const f of [1, 7]) mark(f, r);
    for (const r of [3, 6]) for (const f of [0, 2, 4, 6, 8]) mark(f, r);
    // 河
    g.fillStyle = colors.river;
    g.font = `${Math.round(step * 0.46)}px ${FONT}`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    const ry = y0 + 4.5 * step;
    const [left, right] = state?.flip ? ["汉 界", "楚 河"] : ["楚 河", "汉 界"];
    // 新局页（还没开局）：河上写的是「点河界……」，楚河汉界先不写
    if (!state?.quietRiver) {
      g.fillText(left, x0 + 2 * step, ry);
      g.fillText(right, x0 + 6 * step, ry);
    }
    if (coords) drawCoords();
  }

  /** 纵线号（下面是你那边；字母坐标时左边加行号）。光照层开着时画在 #board 上（不受光）。 */
  function drawCoords() {
    if (coordsQuiet()) return;
    // 光照层开着时（记号那一层）垫一圈晕：底下的光会变
    const halo = haloOn ? haloOf(colors.coord) : null;
    const { step, x0, y0, fs, off } = geometry();
    const h = step * 9;
    g.fillStyle = halo ? solid(colors.coord) : colors.coord;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = `${fs}px ${FONT}`;
    const bottom = state?.flip ? BLACK_FILES.split("").reverse().join("") : RED_FILES;
    const top = state?.flip ? RED_FILES.split("").reverse().join("") : BLACK_FILES;
    const letters = state?.coords === "letters";
    for (const f of coordIndices(9, coordStride(step, fs * 1.05 + 2))) {
      const x = x0 + f * step;
      const file = state?.flip ? 8 - f : f;
      label(g, letters ? "abcdefghi"[file] : bottom[f], x, y0 + h + off, halo);
      label(g, letters ? "abcdefghi"[file] : top[f], x, y0 - off, halo);
    }
    if (letters) {
      g.textAlign = "right";
      for (const r of coordIndices(10, coordStride(step, fs + 2)))
        label(g, String(state?.flip ? 9 - r : r), Math.min(x0 - step * 0.42, x0 - step * PIECE_R - 2), y0 + (9 - r) * step, halo);
      g.textAlign = "center";
    }
  }

  /**
   * 一个子：圆面、一圈边、中间一个字（红方红字、黑方深色字；帅将、仕士、相象、兵卒字本来就不同）。
   * 揭棋的暗子（HIDDEN）：扣着的背面——深一点的圆面、一圈本方颜色的细线、中间一个菱形花（不写字）；state.reveal（复盘里
   * 「全部翻开看」）时写真身份、外圈换成虚线（看得出这个子那时还扣着）。
   */
  /** 抬起时左上的亮边，跟着子一起斜。 */
  function rimAt(cx, cy, r, h, alpha, tilt) {
    g.save();
    tiltAt(g, cx, cy, tilt);
    drawRim(g, cx, cy, r, h, colors.rim, alpha);
    g.restore();
  }

  /** 这一套颜色和材质的名字（缓存的小图按它分；换主题就换了）。 */
  const themeKey = () =>
    (colors.key ??= JSON.stringify([colors.face, colors.faceEdge, colors.red, colors.black, colors.back, colors.backMark, colors.grain, colors.grainAlpha, colors.lacquer, colors.carve, colors.lip]));
  const dpr = () => (typeof window !== "undefined" && window.devicePixelRatio) || 1;
  /** 字体到了没有（没到时画的小图用的是后备字体，到了换一张）。 */
  let fontOk = false;
  const fontKey = () => fontOk || (fontOk = typeof document !== "undefined" && !!document.fonts?.check?.(`700 16px ${FONT}`));

  /**
   * 一颗子。cell：它在哪一格（木纹角度跟着那一格上的子）；grain：直接给角度（碎子那颗已经不在格子上了）。
   * 落着的、抬着的、走着的、碎块剪的都从同一张小图画。
   * @param {number} cx
   * @param {number} cy
   * @param {number} p
   * @param {{ alpha?: number, h?: number, scale?: number, shadow?: boolean, squash?: number, tilt?: any, press?: number, cell?: number | null, grain?: number | null, at?: any }} [o]
   */
  function piece(cx, cy, p, { alpha = 1, h = 0, scale = 1, shadow = true, squash = 1, tilt = null, press = 0, cell = null, grain = null, at = null } = {}) {
    const { step } = geometry();
    const r0 = step * PIECE_R * scale;
    if (albedo) {
      const ang = (cell !== null && cell >= 0 ? grains[cell] : null) ?? grainOf(0, p);
      const hidden = !!(p & HIDDEN) && !(state?.reveal && typeOf(p));
      const base = quant(step * PIECE_R);
      const side = base * 2 + 4;
      const keepC = colors;
      const flat = { ...colors, lacquer: 0, carve: "transparent", lip: "transparent" };
      const key = `alb-xq|${p}|${hidden ? 1 : 0}|${ang.toFixed(3)}|${fontKey() ? 1 : 0}|${themeKey()}`;
      colors = flat;
      try {
        const sp = sprite(key, side, dpr(), (sg, s2) => face(sg, s2 / 2, s2 / 2, base, p, hidden, ang));
        if (sp) stamp(g, sp, cx, cy, side * (r0 / base));
        else face(g, cx, cy, r0, p, hidden, ang);
      } finally {
        colors = keepC;
      }
      scenePieces.push({ x: cx, y: cy, r: r0, text: hidden ? null : faceOf(p) });
      return;
    }
    if (shadow) drawShadow(g, cx, cy, r0, h, colors.shadow, { alpha, ...REST });
    drawPress(g, cx, cy, r0, colors.shadow, press * alpha, REST);
    const r = r0 * liftScale(h) * squash;
    const ang = grain ?? (cell !== null && cell >= 0 ? grains[cell] : null) ?? grainOf(0, p);
    const hidden = !!(p & HIDDEN) && !(state?.reveal && typeOf(p));
    const base = quant(step * PIECE_R);
    const side = base * 2 + 4;
    g.save();
    tiltAt(g, cx, cy, tilt);
    g.globalAlpha = alpha;
    const key = `xq|${p}|${hidden ? 1 : 0}|${ang.toFixed(3)}|${fontKey() ? 1 : 0}|${themeKey()}`;
    // 光照层开着：效果层（拿起、走着、被冲开、碎块剪的）、记号那一层的子也用光照层按这一点的光算好的样子
    const ls = litPiece(cx, cy, p, hidden, ang, base, at);
    if (ls) stamp(g, ls, cx, cy, ls.side * (r / base));
    else {
      const sp = sprite(key, side, dpr(), (sg, s2) => face(sg, s2 / 2, s2 / 2, base, p, hidden, ang));
      if (sp) stamp(g, sp, cx, cy, side * (r / base));
      else face(g, cx, cy, r, p, hidden, ang);
    }
    g.restore();
    rimAt(cx, cy, r, h, alpha, tilt);
  }

  /** 光照层按 at（没给就是画的这一点）的光算好的子：底色是去掉清漆、刻字明暗的子面，字刻进高度图；没开光照层回 null。 */
  function litPiece(cx, cy, p, hidden, ang, base, at) {
    const L = litFor(canvas);
    if (!L) return null;
    return L.litSprite(litSpec(cx, cy, p, hidden, ang, base, at));
  }

  /** 交给光照层算一颗子的那一份（litPiece 用，闲时预热 restSpecs 也用：两边的 key 得一样）。 */
  function litSpec(cx, cy, p, hidden, ang, base, at) {
    return {
      key: `xq|${p}|${hidden ? 1 : 0}|${ang.toFixed(3)}|${fontKey() ? 1 : 0}|${themeKey()}`,
      r: base,
      at: at ?? [cx, cy],
      albedo: (sg, x, y, rr) => {
        const keepC = colors;
        colors = { ...colors, lacquer: 0, carve: "transparent", lip: "transparent" };
        try {
          face(sg, x, y, rr, p, hidden, ang);
        } finally {
          colors = keepC;
        }
      },
      relief: (hg, mg, e, top, x, y, rr) => reliefPiece(hg, mg, e, top, x, y, rr, hidden ? null : faceOf(p), `700 ${Math.max(13, Math.round(rr * 1.12))}px ${FONT}`),
    };
  }

  /** 盘上每颗子在它那一格上打过光的样子（闲时预热：将军一下把将和附近二三十颗子拿到效果层上，不用当场现算）。 */
  function restSpecs() {
    if (!state || !px) return [];
    const base = quant(geometry().step * PIECE_R);
    const out = [];
    state.cells.forEach((p, i) => {
      if (!p) return;
      const [x, y] = pointOf(i);
      const hidden = !!(p & HIDDEN) && !(state?.reveal && typeOf(p));
      out.push(litSpec(x, y, p, hidden, grains[i] ?? grainOf(0, p), base, null));
    });
    return out;
  }

  /** 子面（画进小图）：木面 + 木纹 + 清漆的柔光 + 外圈 + 刻进去的里圈和字；暗子是背面。 */
  function face(sg, cx, y, r, p, hidden, ang) {
    const keep = g;
    g = sg;
    try {
      const ink = colorOf(p) === RED ? colors.red : colors.black;
      const seed = (p & 31) * 97 + Math.round((ang + 1) * 1000);
      if (hidden) {
        back(cx, y, r, ink, 1, ang, seed);
        return;
      }
      g.fillStyle = colors.face;
      g.beginPath();
      g.arc(cx, y, r, 0, Math.PI * 2);
      g.fill();
      paintWoodGrain(g, cx, y, r, ang, colors.grain, colors.grainAlpha, seed);
      paintLacquer(g, cx, y, r, colors.lacquer);
      g.strokeStyle = colors.faceEdge;
      g.lineWidth = Math.max(0.8, r * 0.06);
      if (p & HIDDEN) g.setLineDash([r * 0.22, r * 0.16]);
      g.beginPath();
      g.arc(cx, y, r - g.lineWidth / 2, 0, Math.PI * 2);
      g.stroke();
      g.setLineDash([]);
      // 里面一圈细线，颜色同字：不看颜色也能靠字分红黑，看颜色更快。圈和字都是刻进去的（左上一道暗边、右下一道亮唇）
      const d = Math.max(0.5, r * 0.03);
      carvedRing(g, cx, y, r * 0.8, ink, colors.carve, colors.lip, Math.max(0.8, r * 0.05), d);
      g.font = `700 ${Math.max(13, Math.round(r * 1.12))}px ${FONT}`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      carvedText(g, faceOf(p), cx, y + r * 0.04, ink, colors.carve, colors.lip, d);
    } finally {
      g = keep;
    }
  }

  /** 暗子的背面（r 是半径；影子 piece() 画过了）：木色、顺着同一个角度的木纹（比正面浓）、清漆、刻进去的圈、菱形花。 */
  function back(cx, y, r, ink, alpha, ang = 0, seed = 1) {
    g.save();
    g.globalAlpha = alpha;
    g.fillStyle = colors.back;
    g.beginPath();
    g.arc(cx, y, r, 0, Math.PI * 2);
    g.fill();
    paintWoodGrain(g, cx, y, r, ang, colors.grain, Math.min(1, colors.grainAlpha * 1.8), seed);
    paintLacquer(g, cx, y, r, colors.lacquer);
    g.strokeStyle = colors.faceEdge;
    g.lineWidth = Math.max(0.8, r * 0.06);
    g.beginPath();
    g.arc(cx, y, r - g.lineWidth / 2, 0, Math.PI * 2);
    g.stroke();
    carvedRing(g, cx, y, r * 0.78, ink, colors.carve, colors.lip, Math.max(1, r * 0.08), Math.max(0.5, r * 0.03));
    // 中间的菱形花
    const d = r * 0.34;
    g.fillStyle = colors.backMark;
    g.beginPath();
    g.moveTo(cx, y - d);
    g.lineTo(cx + d, y);
    g.lineTo(cx, y + d);
    g.lineTo(cx - d, y);
    g.closePath();
    g.fill();
    g.restore();
  }

  /**
   * 木纹跟着子走：新的一步把 from 的角度挪到 to（回被吃那颗的角度）；悔棋照记下的一步步退回去；别的跳法（新局、复盘里跳）按格子重给。
   * 最后对一遍：有子没角度的补上（grainOf），没子的清掉。
   */
  function trackGrains(prev, next, key) {
    const cells = next.cells;
    let eaten = null;
    const moves = next.moves ?? -1;
    if (key !== lastKey && prev) {
      const pm = prev.moves ?? -1;
      const top = grainLog[grainLog.length - 1];
      if (moves === pm + 1 && next.last >= 0) {
        const from = next.last & 127;
        const to = next.last >> 7;
        eaten = grains[to];
        grains[to] = grains[from] ?? grainOf(from, cells[to]);
        grains[from] = null;
        grainLog.push({ moves, from, to, g: eaten });
        if (grainLog.length > 400) grainLog.shift();
      } else if (moves < pm && moves >= 0 && top && top.moves === pm) {
        // 悔棋（可能一次退两步：你这一步和她上一步）：照记下的一步步退回去
        while (grainLog.length && grainLog[grainLog.length - 1].moves > moves) {
          const h = grainLog.pop();
          grains[h.from] = grains[h.to];
          grains[h.to] = h.g;
        }
      } else {
        grainLog.length = 0;
        grains.fill(null);
      }
    } else if (!prev) grains.fill(null);
    for (let s = 0; s < 90; s++) {
      if (!cells[s]) grains[s] = null;
      else if (grains[s] === null) grains[s] = grainOf(s, cells[s]);
    }
    return eaten;
  }

  /**
   * @param {{ cells: ArrayLike<number>, flip?: boolean, reveal?: boolean, coords?: "files" | "letters", last?: number, selected?: number | null,
   *   targets?: number[], check?: number | null, cursor?: number | null, drag?: { s: number, x: number, y: number } | null,
   *   moves?: number, dim?: boolean, quietRiver?: boolean, pending?: { move: number } | null, hints?: number[],
   *   threats?: { chased: number[], line: [number, number] | null } | null,
   *   show?: number[], marks?: number[], picked?: number[], ghosts?: { s: number, n: number }[], numbers?: { s: number, n: number }[], paths?: { from: number, to: number }[],
   *   drop?: any, good?: number | null, checkMark?: boolean, block?: { cell: number, keys?: number[], points?: number[], onPieces?: boolean } | null,
   *   crossed?: number | null, goodMark?: number | null, should?: { s: number, n?: number, cur?: boolean, gone?: boolean, from?: number, total?: number }[], walk?: { seq: number, dir: number } | null }} next
   * pending：指导里拦着的那一步（子停在落点、半透明）；hints：推荐着（起点虚线框、落点虚线圈 + 1、2）；
   * threats：被捉的子（朱色小角）、叫杀的线（淡朱虚线指向将）。
   * 启蒙（docs/primer.md §2.3）：show 题里「圈着的那一点」（细实线圈）；marks 第二级提示标的点（虚线圈）；picked 多选题点了的点
   * （淡底 + 一圈）；ghosts 演示摆出来的子（半透明，标手数）；numbers 演示点格子的题一个个标出来的点（手数）。
   * walk：复盘又走了一次（{ seq, dir }，web/review/index.js 的 setAt）：新号、只走一步时子滑过去 / 滑回来。
   */
  function draw(next) {
    // 复盘又走了一步：上一步还没走完的直接到最后（按住方向键连走时不排队）
    const walk = next.walk && next.walk.seq !== walkSeq ? next.walk : null;
    if (walk) {
      walkSeq = walk.seq;
      walkFx?.end();
      walkFx = null;
    }
    const geo = geometry();
    noteSlipLine(px, geo.bottom + 1);
    noteReach(px, (px + geo.step * 8) / 2 + geo.step * PIECE_R);
    const prev = state;
    // 局面变了、碰到效果层拿着的子（她把被将的将走开了……）：先把那几下跳到最后，不然效果层在原处再画一颗（「两个将」）。
    // 选着的子是挂着的，走它不算
    const held = prev && prev.selected !== null && prev.selected !== undefined && prev.selected >= 0 && seen[prev.selected] ? prev.selected : -1;
    settleTouched({ lifted, drops, before: seen, after: next.cells, held });
    state = next;
    // 新的一步：拿起 → 划弧 → 落下（拖过去的直接在）、吃的子震碎（悔棋、换局不动：被吃的子直接放回去）
    const key = `${next.moves ?? -1}`;
    // 没给 last 当 -1（不是新的一步）
    const last = next.last ?? -1;
    const fresh = prev && key !== lastKey && next.moves === (prev.moves ?? -1) + 1 && last >= 0;
    // 吃掉的是谁：看上一次画的那一份（next.cells 和 prev.cells 常常是同一个数组，已经走过了）
    const eaten = fresh && next.drop !== false ? seen[last >> 7] || 0 : 0;
    // 木纹跟着子走：被吃那颗的角度先拿出来给碎子
    const tracked = trackGrains(prev, next, key);
    const eatenGrain = fresh ? tracked : null;
    if (key !== lastKey && !fresh) for (const d of drops.splice(0)) d.end();
    lastKey = key;
    const before = seen;
    seen = Array.from(next.cells);
    // 复盘往后、往回只走了一步：子滑过去 / 滑回来，吃掉的淡掉 / 淡回来（web/feel-hand.js 的 stepPiece）；一次跳几步直接画
    if (walk && Math.abs(walk.dir) === 1 && before.length === seen.length) walkFx = walkStep(walk.dir < 0, prev, next, before);
    const from = fresh ? last & 127 : -1;
    const to = fresh ? last >> 7 : -1;
    // 选着的子：挂在效果层上呼吸；走了就不落回去，走子从它现在的高度接着拿
    const sel = next.selected !== null && next.selected !== undefined && next.selected >= 0 && next.cells[next.selected] ? next.selected : null;
    const moved = fresh && prev?.selected === from;
    const r = selectHold(A, selKey, { cell: sel, piece: sel !== null ? next.cells[sel] : 0, moved });
    const dragged = !!next.drag || !!prev?.drag;
    // 吃子：被吃的子在落点上，吃的那颗压实那一下顺木纹碎开，侧边栏那一格里这颗浮现（「少」只淡出，「关」直接没了）
    const who = fresh ? (next.drop?.by ?? (colorOf(next.cells[to]) === (next.flip ? BLACK : RED) ? "you" : "her")) : "you";
    const cap = eaten && !dragged ? xqCapture(A, { cell: to, piece: eaten, by: who, seed: (next.moves ?? 0) * 131 + to, grain: eatenGrain }) : null;
    if (eaten && dragged) xqCaptureAlone(A, { cell: to, piece: eaten, by: who, seed: (next.moves ?? 0) * 131 + to, grain: eatenGrain });
    if (fresh && next.drop !== false && !dragged) {
      const p = next.cells[to];
      const by = who;
      const h0 = moved ? r.h || HEIGHT.select : 0;
      // 这一步将军：按将军的那颗子播（车弦震、马踏蹄、炮隔山打牛、兵顶一下）；她将你、你将她都播
      const ck = next.check !== null && next.check !== undefined && next.check >= 0 ? checkKind(next.cells, next.check, to) : null;
      // 大「将」：只有对弈、指点的那一盘给 checkMark（游历、启蒙、复盘不给），将死那一步也不给
      const played = ck && checkMove(A, { from, to, piece: p, king: /** @type {number} */ (next.check), check: ck, h0, cap, mark: !!next.checkMark });
      if (!played) carryPiece(A, { from, to, piece: p, h0, doubt: by === "her" && !!next.drop?.doubt, cap });
      if (next.good === next.last) goodMark(A, { cell: to, at: motion() === "normal" ? 600 : 400 });
    }
    // 声音（web/feel-sound.js）：落子「啪」/ 吃子 / 将军，各在命中那一刻；动效关了照响。
    // 在动效起了以后再排：效果层当场那一帧画得久时动效从画完算起（web/feel.js 的 play），声音也得从那时算才对得上
    // 走子的动效在屏上露面时再排（feel 的 onStart）：起了以后棋盘重画、光照层算光要是卡了一下，动效从露面那一帧算起，声音也跟着
    if (fresh && next.drop !== false) {
      const ck0 = next.check !== null && next.check !== undefined && next.check >= 0 ? checkKind(next.cells, next.check, to) : null;
      const h00 = moved ? r.h || HEIGHT.select : 0;
      const o = { piece: next.cells[to], eaten, by: who, h0: h00, doubt: who === "her" && !!next.drop?.doubt, dragged, check: dragged ? null : ck0 };
      const f = dragged ? null : feelNow();
      if (f?.onStart) f.onStart((lag) => moveSound({ ...o, lag }));
      else moveSound(o);
    }
    // 揭棋翻开：同一个局面（认输、和）或刚走的那一步（将死）从扣着换成翻开，背面淡掉，不整盘一下换掉
    if (prev && !prev.reveal && next.reveal && (fresh || next.moves === prev.moves)) revealFx(next);
    // 大错被拦（指点局）：景深
    const bk = next.block ? `${next.block.cell}:${next.moves}` : "";
    if (bk !== blockKey) {
      blockKey = bk;
      if (blockFx?.live()) blockFx.end();
      const pm = next.pending?.move;
      blockFx = next.block ? blockFocus(A, { ...next.block, mine: pm !== undefined ? /** @type {{ cell: number, v: number }} */ ({ cell: pm >> 7, v: next.cells[pm & 127], src: pm & 127 }) : null }) : null;
      if (next.block) blockSound();
    }
    paint();
  }

  /**
   * 复盘走的那一步：往后是这一次的 last，往回是上一次的 last。局面对不上（摆着线、换了局）不播。
   * @param {boolean} back @param {any} prev @param {any} next @param {number[]} before
   */
  function walkStep(back, prev, next, before) {
    const mv = back ? (prev?.last ?? -1) : (next.last ?? -1);
    if (mv < 0) return null;
    const from = mv & 127;
    const to = mv >> 7;
    const after = next.cells;
    if (back) {
      if (!before[to] || before[from] || !after[from]) return null;
      return stepPiece(A, { from, to, piece: after[from], cap: after[to] || 0, back: true });
    }
    if (!before[from] || after[from] || !after[to]) return null;
    return stepPiece(A, { from, to, piece: after[to], cap: before[to] || 0 });
  }

  /** 揭棋终局翻开（JQ_REVEAL）：效果层上画扣着的背面，按次序淡掉。没有效果层、动效「关」、没有扣着的子：直接翻开。 */
  let revealPlays = 0;
  function revealFx(st) {
    const feel = feelNow();
    if (!feel || motion() === "off") return;
    const list = [];
    for (let i = 0; i < st.cells.length; i++) {
      const p = st.cells[i];
      if (p & HIDDEN && typeOf(p)) list.push(i);
    }
    if (!list.length) return;
    // 从盘中间往外（离楚河汉界正中近的先翻）
    const mid = (i) => Math.hypot((i % 9) - 4, Math.floor(i / 9) - 4.5);
    list.sort((a, b) => mid(a) - mid(b));
    const less = motion() !== "normal";
    const gap = less ? 0 : Math.min(JQ_REVEAL.gap, JQ_REVEAL.spread / list.length);
    revealPlays++;
    const items = list.map((i, k) => ({ i, p: st.cells[i], at: k * gap, ang: grains[i] ?? grainOf(0, st.cells[i]) }));
    feel.play({
      dur: (items.at(-1)?.at ?? 0) + JQ_REVEAL.fade,
      frame(c, t) {
        const { step } = geometry();
        const r = step * PIECE_R;
        for (const it of items) {
          const k = Math.min(1, Math.max(0, (t - it.at) / JQ_REVEAL.fade));
          if (k >= 1) continue;
          const e = k * k * (3 - 2 * k);
          const [x, y] = pointOf(it.i);
          c.g.save();
          c.g.globalAlpha = 1 - e;
          if (!less) {
            c.g.translate(x, y);
            c.g.scale(1 - JQ_REVEAL.squeeze * e, 1);
            c.g.translate(-x, -y);
          }
          face(c.g, x, y, r, it.p, true, it.ang);
          c.g.restore();
        }
      },
    });
  }

  /** 右上角一个小圆、里面写数（推荐的 1、2，演示的手数）。 */
  function badge(s, n, onPoint = false) {
    const { step } = geometry();
    const [tx, ty] = pointOf(s);
    const r = Math.max(8, step * (onPoint ? 0.24 : 0.2));
    const nx = onPoint ? tx : tx + step * 0.38;
    const ny = onPoint ? ty : ty - step * 0.38;
    g.save();
    g.fillStyle = colors.hint;
    g.beginPath();
    g.arc(nx, ny, r, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = colors.face;
    g.font = `700 ${Math.max(11, Math.round(r * 1.3))}px ${FONT}`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(String(n), nx, ny + r * 0.06);
    g.restore();
  }

  /**
   * 演示里一颗子走到一点的路：石青虚线（演示 = 还没下），末端一个小箭头（web/marks.js 的 drawPath）。马先直走一格（马腿）再斜一格，别的子直线过去
   * （相的田字斜线正好穿过象眼）。格子号 = 列 + 行 × 9。
   */
  function drawPath(from, to) {
    const { step } = geometry();
    const fx = from % 9;
    const fy = Math.floor(from / 9);
    const dx = (to % 9) - fx;
    const dy = Math.floor(to / 9) - fy;
    const pts = [pointOf(from)];
    if (Math.abs(dx) + Math.abs(dy) === 3 && dx && dy) {
      const leg = Math.abs(dx) === 2 ? from + Math.sign(dx) : from + Math.sign(dy) * 9;
      pts.push(pointOf(leg));
    }
    pts.push(pointOf(to));
    // 起点让出子的半径，终点停在手数那一圈外面
    /** @returns {[number, number]} */
    const trim = (a, b, d) => {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [a[0] + ((b[0] - a[0]) * d) / len, a[1] + ((b[1] - a[1]) * d) / len];
    };
    const start = trim(pts[0], pts[1], step * 0.44);
    const n = pts.length;
    const end = trim(pts[n - 1], pts[n - 2], step * 0.3);
    drawMarkPath(g, [start, ...pts.slice(1, -1), end], step, colors);
  }

  /** 走不了的那一点闪一下。 */
  function flashAt(s) {
    flash = { s, t: performance.now() };
    if (still()) setTimeout(() => ((flash = null), paint()), 600);
    paint();
  }

  /** 盘面这一层的 key：一样就不用重画底色、不用重算光。 */
  function sceneKey() {
    const lift = [...lifted.keys()].sort((a, b) => a - b).join(",");
    const off = [state.selected ?? -1, state.drag?.s ?? -1, state.pending ? state.pending.move & 127 : -1, ...(state.ghosts ?? []).map((x) => x.s), ...(state.should ?? []).map((m) => m.s)].join(",");
    const marks = [state.last ?? -1, state.check ?? -1, (state.picked ?? []).join(","), state.flip ? 1 : 0, state.dim ? 1 : 0, state.reveal ? 1 : 0, state.quietRiver ? 1 : 0].join(";");
    const gr = grains.map((a) => (a === null ? "" : a.toFixed(3))).join(",");
    return ["xq", px, dpr(), themeKey(), colors.grid, colors.frame, colors.river, colors.check, fontKey() ? 1 : 0, Array.prototype.join.call(state.cells, ","), gr, lift, off, marks].join("|");
  }

  /** 高度图、材质图：线、楚河汉界刻进去一点，子是圆柱 + 倒角、字刻进去。 */
  function reliefOf(list) {
    return (hg, mg, e, top) => {
      const keepG = g;
      const keepC = colors;
      const groove = e.hv(top - 0.4);
      colors = { ...colors, grid: groove, frame: groove, river: e.hv(top - 0.9) };
      g = hg;
      try {
        drawBoard({ coords: false });
      } finally {
        g = keepG;
        colors = keepC;
      }
      for (const pc of list) reliefPiece(hg, mg, e, top, pc.x, pc.y, pc.r, pc.text, `700 ${Math.max(13, Math.round(pc.r * 1.12))}px ${FONT}`);
    };
  }

  /** 预热用（feel-hand.js 的 rehearseSoon）：盘上第一颗、最后一颗子（一红一黑），画在第一颗那一格上；光照层开着时画法不一样，分开预热。 */
  /** @returns {import("./feel-hand.js").RehearseSpec | null} */
  const warmSpec = () => {
    if (!state || !px) return null;
    const cells = state.cells;
    let a = -1;
    let b = -1;
    for (let i = 0; i < cells.length; i++) if (cells[i]) (a < 0 ? (a = i) : (b = i));
    if (a < 0) return null;
    return { kind: "xiangqi", cell: a, to: b < 0 ? a : b, pieces: b < 0 ? [cells[a]] : [cells[a], cells[b]], look: litFor(canvas) ? "lit" : "2d" };
  };
  function paint() {
    cancelAnimationFrame(frame);
    if (!state || !px) return;
    // 闲下来预热拿起、落下的画法（第一次落子不卡）
    rehearseSoon(A, warmSpec);
    const L = litFor(canvas);
    if (!L) return paintPass("all");
    const sg = L.begin(sceneKey(), px, px);
    if (sg) {
      const keep = g;
      g = sg;
      albedo = true;
      scenePieces = [];
      try {
        paintPass("scene");
      } finally {
        g = keep;
        albedo = false;
      }
      L.commit({ relief: reliefOf(scenePieces), surface: surfaceOf() });
    }
    // 闲下来把盘上的子打过光的样子先算好（换了光、主题时小图清了，盘面 key 没变也要再算）
    L.warmSprites(restSpecs);
    paintPass("marks");
  }

  /** pass：all 全画（没有光照层）；scene 只画盘面（线、最后一步的底色、将军的晕、落着的子）；marks 只画记号。 */
  function paintPass(pass) {
    const S = pass !== "marks";
    const M = pass !== "scene";
    const now = performance.now();
    const { step } = geometry();
    if (pass !== "scene") g.clearRect(0, 0, px, px);
    g.save();
    if (state.dim) g.globalAlpha = 0.55;
    if (pass === "all") surface();
    if (S) drawBoard({ coords: pass === "all" });
    if (pass === "marks") {
      haloOn = true;
      drawCoords();
      haloOn = false;
    }
    let busy = false;
    // 被将着：将底下一层淡朱晕（将军那一下播完就停在这个样子；应将以后撤），压在子底下
    if (S && state.check != null && state.check >= 0 && !lifted.has(state.check)) {
      const [x, y] = pointOf(state.check);
      drawBloom(g, x, y, step, colors.check, BLOOM.rest, BLOOM.r1);
    }
    const pendFrom = state.pending ? state.pending.move & 127 : -1;
    const ghost = new Set((state.ghosts ?? []).map((x) => x.s));
    // 复盘里该走的（三种棋一个画法，web/marks.js）
    const should = (state.should ?? []).filter((m) => state.cells[m.s] && !m.gone);
    const shouldAt = new Set(should.map((m) => m.s));
    // 带 cur 的是一步步摆的线：子几乎不透明
    const stepped = should.some((m) => typeof m.cur === "boolean");
    for (let s = 0; s < 90; s++) {
      const p = state.cells[s];
      if (!p || s === state.drag?.s || s === pendFrom || lifted.has(s)) continue;
      const [x, y] = pointOf(s);
      // 光照层开着：落着的子在盘面那一层；选着的（抬起来）、半透明的在记号那一层
      const off = s === state.selected || shouldAt.has(s) || ghost.has(s);
      if (off ? !M : !S) continue;
      piece(x, y, p, { h: s === state.selected ? HEIGHT.select : 0, alpha: shouldAt.has(s) ? (stepped ? LINE_STEP.alpha : SHOULD_ALPHA) : ghost.has(s) ? 0.55 : 1, cell: s });
    }
    if (!M) {
      g.restore();
      return;
    }
    // 圈着的那一点（题里的）：细实线圈
    for (const s of state.show ?? []) {
      const [x, y] = pointOf(s);
      g.save();
      g.strokeStyle = colors.dot;
      g.lineWidth = Math.max(1.2, step * 0.04);
      g.beginPath();
      g.arc(x, y, step * 0.5, 0, Math.PI * 2);
      g.stroke();
      g.restore();
    }
    // 多选题点了的点（你的选择）：墨蓝实线圈，空点上再加一颗墨蓝小点
    for (const s of state.picked ?? []) {
      const [x, y] = pointOf(s);
      drawPicked(g, x, y, step, colors, !state.cells[s]);
    }
    // 第二级提示：「看这里」，同提示（石青虚线圈），在子上的贴着子
    for (const s of state.marks ?? []) {
      const [x, y] = pointOf(s);
      drawHint(g, { x, y, step, C: colors, onStone: !!state.cells[s] });
    }
    // 演示：点出能走的点时，从那颗子到每一点的路（先画，手数压在上面）
    for (const pth of state.paths ?? []) drawPath(pth.from, pth.to);
    // 演示：手数。摆出来的子标在子的右上角（不盖住字）；一个个标的点标在点上
    for (const { s, n } of state.ghosts ?? []) badge(s, n);
    for (const { s, n } of state.numbers ?? []) badge(s, n, true);
    // 一步步摆的线：摆过的那一步子走开了（空点）只留淡的号；正摆的这一步画来处的空心小点和箭头，再画圈和号
    for (const m of state.should ?? []) {
      if (!m.gone || state.cells[m.s]) continue;
      const [x, y] = pointOf(m.s);
      drawLineBadge(g, x, y, step, m.n, false, colors.hint, FONT);
    }
    for (const m of should) {
      const [x, y] = pointOf(m.s);
      if (typeof m.cur !== "boolean") {
        drawShould(g, { x, y, step, n: m.n, count: should.length, hint: colors.hint, on: colors.face, font: FONT });
        continue;
      }
      if (m.cur && m.from !== undefined && m.from >= 0) {
        const f = pointOf(m.from);
        drawFrom(g, f[0], f[1], step, colors.hint);
        drawArrow(g, f, [x, y], step, colors.hint, true);
      }
    }
    for (const m of should) {
      if (typeof m.cur !== "boolean") continue;
      const [x, y] = pointOf(m.s);
      drawLineStep(g, { x, y, step, n: m.n, count: m.total ?? should.length, cur: m.cur, hint: colors.hint, font: FONT, xq: true });
    }
    if (state.pending) {
      // 还没落定的那一步（你的）：来处墨蓝空心小点，子在落点半透明、外面一圈墨蓝虚线
      const [fx, fy] = pointOf(pendFrom);
      const [tx, ty] = pointOf(state.pending.move >> 7);
      drawFrom(g, fx, fy, step, colors.cursor);
      if (!lifted.has(state.pending.move >> 7)) piece(tx, ty, state.cells[pendFrom], { alpha: PENDING_ALPHA, cell: pendFrom });
      drawPending(g, tx, ty, step, colors);
    }
    // 再想一手：你原来那一步——起点（子还在那）一圈虚线，
    // 落点一枚淡淡的同一颗子、朱笔划掉（同五子棋的 crossed）
    if (state.crossed !== undefined && state.crossed !== null && state.crossed >= 0) {
      const from = state.crossed & 127;
      const p = state.cells[from];
      if (p) {
        const [fx, fy] = pointOf(from);
        const [tx, ty] = pointOf(state.crossed >> 7);
        g.save();
        g.strokeStyle = colors.mark;
        g.globalAlpha = 0.85;
        g.lineWidth = Math.max(1.2, step * 0.04);
        g.setLineDash([step * 0.08, step * 0.07]);
        g.beginPath();
        g.arc(fx, fy, step * 0.5, 0, Math.PI * 2);
        g.stroke();
        g.restore();
        piece(tx, ty, p, { alpha: STRUCK_ALPHA, shadow: false, cell: from });
        drawStrike(g, tx, ty, step, colors);
      }
    }
    // 推荐着：起点到落点一支石青虚线箭头（web/marks.js 的 drawHintMoves）
    const hints = (state.hints ?? []).filter((m) => m >= 0).map((m) => ({ from: pointOf(m & 127), to: pointOf(m >> 7), onStone: !!state.cells[m >> 7] }));
    drawHintMoves(g, hints, step, colors, colors.face, FONT);
    // 威胁：被捉的子四角朱色小角；叫杀一道淡朱虚线指向将
    if (state.threats) {
      g.save();
      g.strokeStyle = colors.check;
      g.lineWidth = Math.max(1.5, step * 0.06);
      for (const s of state.threats.chased) {
        const [x, y] = pointOf(s);
        const a = step * 0.5;
        const b = step * 0.18;
        for (const [sx, sy] of [
          [-1, -1],
          [1, -1],
          [-1, 1],
          [1, 1],
        ]) {
          g.beginPath();
          g.moveTo(x + sx * a, y + sy * (a - b));
          g.lineTo(x + sx * a, y + sy * a);
          g.lineTo(x + sx * (a - b), y + sy * a);
          g.stroke();
        }
      }
      if (state.threats.line) {
        const [fx, fy] = pointOf(state.threats.line[0]);
        const [tx, ty] = pointOf(state.threats.line[1]);
        g.globalAlpha = 0.6;
        g.setLineDash([step * 0.14, step * 0.1]);
        g.beginPath();
        g.moveTo(fx, fy);
        g.lineTo(tx, ty);
        g.stroke();
      }
      g.restore();
    }
    // 最后一步：落点贴着子一圈朱细线（子还在手上时不画），来处一颗朱空心小点
    if (state.last >= 0) {
      const [fx, fy] = pointOf(state.last & 127);
      if (!state.cells[state.last & 127]) drawFrom(g, fx, fy, step, colors.mark);
      if (!lifted.has(state.last >> 7)) drawLastRing(g, ...pointOf(state.last >> 7), step, colors);
    }
    // 被将军：将上一圈朱红
    if (state.check != null && state.check >= 0 && !lifted.has(state.check)) {
      const [x, y] = pointOf(state.check);
      g.strokeStyle = colors.check;
      g.lineWidth = Math.max(2, step * 0.07);
      g.beginPath();
      g.arc(x, y, step * 0.5, 0, Math.PI * 2);
      g.stroke();
    }
    // 复盘里标着好棋的那一步：石青圆相 + 「好棋」，静态画
    if (state.goodMark !== undefined && state.goodMark !== null && state.goodMark >= 0 && state.cells[state.goodMark]) {
      const [x, y] = pointOf(state.goodMark);
      drawGood(g, x, y, step, colors);
    }
    // 能走的点、能吃的子
    for (const s of state.targets ?? []) {
      const [x, y] = pointOf(s);
      g.fillStyle = colors.dot;
      g.strokeStyle = colors.dot;
      if (state.cells[s]) {
        g.lineWidth = Math.max(2, step * 0.06);
        g.beginPath();
        g.arc(x, y, step * 0.5, 0, Math.PI * 2);
        g.stroke();
      } else {
        g.beginPath();
        g.arc(x, y, Math.max(3, step * 0.12), 0, Math.PI * 2);
        g.fill();
      }
    }
    if (state.cursor != null && state.cursor >= 0) drawCursor(g, ...pointOf(state.cursor), step, colors);
    // 走不了的那一点：朱 × 一闪
    if (flash) {
      const ft2 = (now - flash.t) / FLASH_MS;
      if (still() || ft2 < 1) {
        drawFlash(g, ...pointOf(flash.s), step, colors, still() ? 0.9 : 1 - ft2);
        if (!still()) busy = true;
      } else flash = null;
    }
    if (state.drag) piece(state.drag.x, state.drag.y, state.cells[state.drag.s], { h: HEIGHT.select, cell: state.drag.s });
    g.restore();
    if (busy) frame = requestAnimationFrame(paint);
  }

  return {
    /** 不再画（换到别的棋时：画布是几种棋共用的，别让这边没跑完的动画盖掉那边）。 */
    stop() {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      selectHold(A, selKey, { cell: null, piece: 0, moved: true });
      for (const d of drops.splice(0)) d.end();
    },
    draw,
    /** 揭棋：现在画的是不是翻开的（state.reveal）、翻开的效果播过几次（页面测试看）。 */
    revealed: () => ({ on: !!state?.reveal, plays: revealPlays }),
    resize,
    cellAt,
    pointOf,
    flashAt,
    step: () => geometry().step,
    /** 这一格上那颗子的木纹角度（测试、截图看；空格 null）。 */
    grainAt: (s) => grains[s] ?? null,
    /** 效果层正拿着的格子（测试看）。 */
    lifted: () => [...lifted.keys()],
    /** 现在画的局面（再来一局归位时抄下上一盘的）。 */
    cells: () => Array.from(state?.cells ?? []),
    /** 再来一局：从上一盘的局面 before 归位到现在画的新局（youColor 0 红 1 黑）。 */
    home: (before, youColor) => homePieces(A, { before, after: state?.cells ?? [], colorOf, isKing: (p) => typeOf(p) === KING, youColor }),
    /** 在别的画布上按这块棋盘的格距画一个子（效果层画抬起的子用）：x、y 是画布坐标，h 是高度。 */
    drawPiece: drawOn,
    /**
     * 预热（换到象棋之前，闲着时由 main.js 叫一次）：照现在读到的颜色把盘面纹理、开局那 32 个子（木纹按开局的格子定，所以每个一张）的小图画进缓存，
     * 画在 ctx（一张看不见的画布）上；这块棋盘自己的笔、颜色、大小画完换回来，不重画、不排 rAF。
     * 第一次换到象棋那一下最慢的就是当场建这些小图。
     */
    warm(ctx, side) {
      const keep = { g, colors, px };
      g = ctx;
      colors = readColors();
      px = Math.max(120, Math.floor(side));
      try {
        surface();
        const cells = new Position().cells;
        const [x, y] = pointOf(0);
        for (let s = 0; s < 90; s++) if (cells[s]) piece(x, y, cells[s], { grain: grainOf(s, cells[s]) });
      } finally {
        g = keep.g;
        colors = keep.colors;
        px = keep.px;
      }
    },
    /**
     * 要从 from 走到 to（她想好了、还在等最短的思考时间）：沿路和落点上这颗子打过光的样子先排上算（一批、不等显卡读回），
     * 走子那几帧（拿起来滑过去，光按画到哪儿算）就借得到附近的，不用当场现算。
     */
    warmMove(/** @type {number} */ from, /** @type {number} */ to) {
      const L = litFor(canvas);
      const p = state?.cells[from];
      if (!L || !px || !p) return;
      const base = quant(geometry().step * PIECE_R);
      const hidden = !!(p & HIDDEN) && !(state?.reveal && typeOf(p));
      const ang = grains[from] ?? grainOf(from, p);
      const [x0, y0] = pointOf(from);
      const [x1, y1] = pointOf(to);
      // 每隔约两格（光照层小图 6 像素一格，借得到左右各 NEAR_CELLS 格）取一点
      const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 12));
      const specs = [];
      for (let k = 0; k <= n; k++) specs.push(litSpec(0, 0, p, hidden, ang, base, [x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n]));
      L.litSprites(specs, false, { done: () => {} });
    },
    /**
     * 光照层按棋盘上 at 那一点（画布 CSS 像素）的光算好的帅（color 0）、将（1）：新局页河界正中悬着的那两枚用。
     * 回 { cv, side, r }（side 是小图的 CSS 边长，子的半径是 r）；光照层没开、还没算过光回 null。
     */
    litKing(/** @type {number} */ color, /** @type {[number, number]} */ at) {
      if (!px) return null;
      const p = (color << 3) | KING;
      const base = quant(geometry().step * PIECE_R);
      const ls = litPiece(at[0], at[1], p, false, grainOf(0, p), base, at);
      return ls ? { ...ls, r: base } : null;
    },
    /**
     * 盘上落着的帅（color 0）、将（1）不打光时的样子（和 piece() 同一张子面，不画影子）：光照层没开、还没算过光时，
     * 新局页河界正中悬着的那两枚用。回 { cv, side, r }；棋盘还没摆过回 null。
     */
    restKing(/** @type {number} */ color) {
      if (!px) return null;
      const p = (color << 3) | KING;
      const r = quant(geometry().step * PIECE_R);
      const side = r * 2 + 4;
      const ang = grainOf(0, p);
      const sp = sprite(`np-rest-xq|${p}|${r}|${ang.toFixed(3)}|${fontKey() ? 1 : 0}|${themeKey()}`, side, dpr(), (sg, s) => face(sg, s / 2, s / 2, r, p, false, ang));
      return sp ? { ...sp, r } : null;
    },
    refreshColors: () => {
      colors = readColors();
      if (state) paint();
    },
  };
}

export { BLACK, RED, typeOf };
