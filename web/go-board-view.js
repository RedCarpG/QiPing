// 画围棋棋盘（docs/go.md §4）：9 / 13 / 19 路，四边各留一格标坐标（列 A–T 跳过 I，行从下往上）；星位、子、最后一手、劫（□）、
// 鼠标下的虚影、键盘光标、两步落子（半透明的子 + 十字线）、提子、点目时的地（小方块）和死子（半透明 + ×）。
// 只管画和「点在哪个交叉点」，规则、引擎都不在这里。样子全从 CSS 变量读（web/go-theme.css），换主题不改这里：
//   --stone-kind：glossy 立体的子 / flat 平涂；--grid、--frame、--star、--coord；子 --stone-black(-hi/-rim)、--stone-white(-hi/-rim)、--stone-shadow；
//   --mark 最后一手、--vermilion 死子的 ×、劫的 □；--own-black、--own-white（「r g b」三个数）、--own-alpha 地的方块；--cursor(-glow)。
// 动的：落子（斜着夹下来、碰到盘面滑过去停住，效果层 web/feel-hand.js 的 dropStone，替掉以前的 0.2 秒淡入）、准备落子的
// 呼吸悬停（hoverHold；两步落子的第一下也是它，十字线照旧）、提子飘进侧边栏（web/feel-capture.js 的 goCapture，替掉以前 0.3 秒的淡出）、点目方块一圈圈出来（0.6 秒）；动完就停。
// 动效「关」（web/motion.js）时直接画成最后的样子（悬停还是那颗半透明虚影）。drop、hand 两个字段同 board-view.js。
// 子的影子、抬高照 web/feel-light.js 那一套光：stone() 的 h 是离盘面多高（× 半径）。

const SCORE_MS = 600;
import { SHOULD_ALPHA, drawShould } from "./should-mark.js";
import { coordBand, coordIndices, coordMargin, coordPx, coordStride } from "./coord-label.js";
import { drawPress, drawRim, drawShadow, liftScale, tiltAt } from "./feel-light.js";
import { haloOf, label, litFor, solid, paintStoneAlbedo, reliefStone } from "./feel-lighting.js";
import { motion, still } from "./motion.js";
import { NUM_FADE_LESS_MS, NUM_FADE_MS, numFade } from "./num-fade.js";
import { blockFocus, drawGood, goodMark } from "./feel-key.js";
import { dropImpact, dropStone, hoverHold, rehearseSoon, layStones, settleTouched, sweepStones } from "./feel-hand.js";
import { goCapture } from "./feel-capture.js";
import { blockSound, dropSound, goCaptureSound } from "./feel-sound.js";
import { BLEED_KINDS, BLEED_R, matOf, quant, paintBleed, paintStone, paintSurface, sprite, stamp } from "./feel-material.js";
import { noteSlipLine, slipEdge } from "./board-edge.js";

let viewSeq = 0;

/** 落着时影子的软硬、往下偏多少（× 半径）：照 0.36 的样子（以前是 shadowBlur 0.35r、往下 0.12r）；光照见 web/feel-light.js。 */
const REST = { soft: 0.26, drop: 0.09 };

const NUM_FONT = '"BG Serif", "Noto Serif SC", Georgia, serif';
const COLS = "ABCDEFGHJKLMNOPQRST";


/** 星位（和 go-rules.js 的 starPoints 一样，这里只要 x、y）。 */
function stars(n) {
  const a = n >= 13 ? 3 : 2;
  const b = n - 1 - a;
  const m = (n - 1) / 2;
  const pts = [
    [a, a],
    [b, a],
    [a, b],
    [b, b],
    [m, m],
  ];
  if (n >= 13)
    pts.push(
      [a, m],
      [b, m],
      [m, a],
      [m, b],
    );
  return pts;
}

/** @param {HTMLCanvasElement} canvas */
export function createGoBoardView(canvas) {
  let g = canvas.getContext("2d");
  let n = 9;
  let px = 0;
  let colors = readColors();
  let state = null;
  let lastMoves = -1;
  /** 刚提掉的子 { cells, color, t }；点目开始的时间。 */
  const hoverKey = `hover:go:${++viewSeq}`;
  let handOn = false;
  let scoreAt = 0;
  let scoreKey = "";
  let frame = 0;
  /** 效果层正拿在手上画的格子：棋盘这时不画它们（格子 → 几下在拿着）。 */
  const lifted = new Map();
  /** 子上的手数淡入淡出（web/num-fade.js）。 */
  const nums = numFade();
  /** 上一次画的格子（抄一份：next.cells 常常和上一次是同一个数组；看局面变了碰没碰到拿着的子）。 */
  let seen = [];
  /** 大错被拦的景深：哪一次拦、句柄。 */
  let blockKey = "";
  let blockFx = null;
  /** 点错的那一点闪一下（启蒙）：{ i, t }。 */
  let flash = null;
  const FLASH_MS = 600;
  /** 数气演示里连着子的那口气画多大（格距的倍数）：比一般的虚线圈（0.42）小，好让那一笔连线看得见。 */
  const LINKED_R = 0.3;
  /** 正在给光照层（web/feel-lighting.js）画底色：落着的子只画底色、记下来给高度图。 */
  let albedo = false;
  /** 正在画记号那一层（光照层开着）：坐标字垫晕。 */
  let haloOn = false;
  /** @type {{ x: number, y: number, r: number, color: number }[]} */
  let sceneStones = [];

  // 子的半径（× 格距）；坐标带要让开边上的子
  const STONE_R = 0.465;
  const geometry = () => {
    let step = px / (n + 1);
    let margin = step;
    let fs = 0;
    // 坐标：原来格距 < 12 就不标；标的话字 ≥ 12 像素，四边各留一条坐标带（web/coord-label.js），放不下就把棋盘缩一点
    if (step >= 12) {
      fs = coordPx(step, 0.34, 16);
      margin = Math.max(margin, coordMargin(px, n - 1, coordBand(fs, 2), STONE_R));
      step = (px - margin * 2) / (n - 1);
    }
    // 下沿那一条盘边（外框线到画布下沿）留够写按钮的高（web/board-edge.js）；那里不再写下沿的坐标
    const edge = slipEdge();
    if (edge && margin < edge) {
      margin = edge;
      step = (px - margin * 2) / (n - 1);
    }
    return { step, margin, fs };
  };

  /**
   * 外面那一层的软画法（：由近到远渐暗）：离亮的那块越远越浓（near → 1，每格加 fall），
   * 糊开 soft 格叠回来。紧挨着亮那块的边先往外让半格再糊，亮的那块里的子不被带暗；边上那一圈往画布外多盖一截，
   * 盘边不透出一道亮边。画好的那张按（亮哪几格、颜色、大小）缓存，悬停、落子重画时直接贴。
   */
  let dimCache = { key: "", cv: null };
  function drawDimSoft(on, color) {
    const { step } = geometry();
    const key = `${n}|${px}|${canvas.width}|${color}|${colors.dimSoft}|${colors.dimNear}|${colors.dimFall}|${[...on].sort((a, b) => a - b).join(",")}`;
    if (key !== dimCache.key || !dimCache.cv) {
      // 每格离亮的那块几格（8 邻接）
      const dist = new Array(n * n).fill(Infinity);
      const q = [];
      for (const i of on) if (i >= 0 && i < n * n) (dist[i] = 0), q.push(i);
      for (let h = 0; h < q.length; h++) {
        const i = q[h];
        const x = i % n;
        const y = (i / n) | 0;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx;
            const yy = y + dy;
            if (xx < 0 || yy < 0 || xx >= n || yy >= n) continue;
            const j = yy * n + xx;
            if (dist[j] > dist[i] + 1) (dist[j] = dist[i] + 1), q.push(j);
          }
      }
      const lit = (x, y) => x >= 0 && y >= 0 && x < n && y < n && on.has(y * n + x);
      const mk = () => {
        const c = document.createElement("canvas");
        c.width = canvas.width;
        c.height = canvas.height;
        return c;
      };
      const oc = mk();
      const og = oc.getContext("2d");
      og.setTransform(g.getTransform());
      og.fillStyle = color;
      const pad = (colors.dimSoft + 1) * step;
      const inset = colors.dimSoft > 0 ? step / 2 : 0;
      for (let i = 0; i < n * n; i++) {
        if (on.has(i)) continue;
        const [cx, cy] = xy(i);
        const x = i % n;
        const y = Math.floor(i / n);
        const x0 = (x === 0 ? -pad : cx - step / 2) + (lit(x - 1, y) ? inset : 0);
        const y0 = (y === 0 ? -pad : cy - step / 2) + (lit(x, y - 1) ? inset : 0);
        const x1 = (x === n - 1 ? px + pad : cx + step / 2) - (lit(x + 1, y) ? inset : 0);
        const y1 = (y === n - 1 ? px + pad : cy + step / 2) - (lit(x, y + 1) ? inset : 0);
        og.globalAlpha = Math.min(1, colors.dimNear + colors.dimFall * (Math.min(dist[i], 9) - 1));
        og.fillRect(x0, y0, x1 - x0, y1 - y0);
      }
      let out = oc;
      if (colors.dimSoft > 0) {
        out = mk();
        const bg = out.getContext("2d");
        bg.filter = `blur(${((colors.dimSoft * step * canvas.width) / Math.max(1, px)).toFixed(1)}px)`;
        bg.drawImage(oc, 0, 0);
      }
      dimCache = { key, cv: out };
    }
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = /** @type {GlobalCompositeOperation} */ (colors.dimBlend);
    g.drawImage(dimCache.cv, 0, 0);
    g.restore();
  }

  function readColors() {
    const s = getComputedStyle(canvas);
    const v = (name, fallback) => s.getPropertyValue(name).trim() || fallback;
    return {
      kind: v("--stone-kind", "glossy"),
      grid: v("--grid", "rgb(40 30 20 / 0.7)"),
      frame: v("--frame", "rgb(30 22 14 / 0.9)"),
      star: v("--star", "rgb(30 22 14 / 0.9)"),
      coord: v("--coord", "rgb(40 30 20 / 0.6)"),
      black: v("--stone-black", "#111"),
      blackHi: v("--stone-black-hi", "#555"),
      blackRim: v("--stone-black-rim", "transparent"),
      white: v("--stone-white", "#eee"),
      whiteHi: v("--stone-white-hi", "#fff"),
      whiteRim: v("--stone-white-rim", "rgb(0 0 0 / 0.3)"),
      shadow: v("--stone-shadow", "rgb(0 0 0 / 0.35)"),
      rim: v("--lift-rim", "transparent"),
      mark: v("--mark", "#c23b22"),
      vermilion: v("--vermilion", "#b8371f"),
      good: v("--good", "#2f6f73"),
      // 材质（web/feel-material.js）：榧木盘的木纹、子的柔光；墨晕在木盘上是 0（不洇）
      mat: matOf({
        surface: v("--mat-surface", "none"),
        fiber: v("--mat-fiber", "0"),
        fiberInk: v("--mat-fiber-ink", "rgb(60 45 30)"),
        sheen: v("--mat-sheen", "transparent"),
        bleed: v("--mat-bleed", "0"),
        bleedInk: v("--mat-bleed-ink", "rgb(20 14 8)"),
        gloss: v("--mat-gloss", "0"),
        warm: v("--mat-warm", "transparent"),
        deep: v("--mat-deep", "transparent"),
      }),
      winUnder: v("--win-under", "rgb(246 240 227 / 0.8)"),
      ownBlack: v("--own-black", "20 18 16"),
      ownWhite: v("--own-white", "250 248 240"),
      ownAlpha: Number(v("--own-alpha", "0.85")) || 0.85,
      ownMap: Number(v("--own-map", "0.3")) || 0.3,
      ownMapWhite: Number(v("--own-map-white", v("--own-map", "0.3"))) || 0.3,
      cursor: v("--cursor", "#1f4f86"),
      hint: v("--hint", v("--cursor", "#1f4f86")),
      cursorGlow: v("--cursor-glow", "rgb(31 79 134 / 0.18)"),
      // 启蒙（docs/primer.md §9）：只亮一块时外面那一层、标点、标一片、点了的点
      dim: v("--primer-dim", "rgb(244 238 226 / 0.62)"),
      // 光照层开着时（窗影、树影已经在盘上）外面那一层换淡罩，不再叠一层压暗
      dimLit: v("--primer-dim-lit", v("--primer-dim", "rgb(244 238 226 / 0.62)")),
      // 外面那一层怎么盖（边不做成一格一格的台阶）：soft 边上糊开多宽（几格）；near 紧挨着那一圈有几成浓、
      // fall 每远一格再浓几成（到 1 为止；0 是一样浓）；blend 怎么叠（source-over 盖上去 / multiply 像落在阴影里）
      dimSoft: Number(v("--primer-dim-soft", "0")) || 0,
      dimNear: Number(v("--primer-dim-near", "1")) || 1,
      dimFall: Number(v("--primer-dim-fall", "0")) || 0,
      dimBlend: v("--primer-dim-blend", "source-over"),
      markInk: v("--primer-mark", v("--cursor", "#1f4f86")),
      area: v("--primer-area", "rgb(31 79 134 / 0.12)"),
      picked: v("--primer-pick", v("--vermilion", "#b8371f")),
    };
  }

  function setSize(size) {
    if (size === n) return;
    n = size;
    lastMoves = -1;
  }

  function resize(sizePx) {
    px = Math.max(120, Math.floor(sizePx));
    const dpr = window.devicePixelRatio || 1;
    canvas.style.width = canvas.style.height = `${px}px`;
    canvas.width = canvas.height = Math.round(px * dpr);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    colors = readColors();
  }

  const at = (x, y) => {
    const { margin, step } = geometry();
    return [margin + x * step, margin + y * step];
  };
  const xy = (i) => at(i % n, Math.floor(i / n));

  /** 一颗子；h 是离盘面多高（× 半径）：抬起来变大、影子往右下散开变淡。平涂的子（--stone-kind: flat）落着时没有影子，抬起来才有。 */
  /** 抬起时左上的亮边，跟着子一起斜。 */
  function rimAt(cx, cy, r, h, alpha, tilt) {
    g.save();
    tiltAt(g, cx, cy, tilt);
    drawRim(g, cx, cy, r, h, colors.rim, alpha);
    g.restore();
  }

  function stone(cx, cy, color, { alpha = 1, scale = 1, shadow = true, h = 0, squash = 1, tilt = null, press = 0, at = null } = {}) {
    const { step } = geometry();
    const r0 = step * STONE_R * scale;
    const flat = colors.kind === "flat";
    if (albedo) {
      // 光照层的底色：不画影子、不画高光（光照层算）
      const base = quant(step * STONE_R);
      const side = base * 2 + 4;
      const v = Math.abs(Math.round(cx / step) * 7 + Math.round(cy / step) * 13) % 8;
      const sp = sprite(`alb-stone|${color}|${v}|${themeKey()}`, side, dpr(), (sg, s2) => paintStoneAlbedo(sg, s2 / 2, s2 / 2, base, color, colors, v + 1));
      if (sp) stamp(g, sp, cx, cy, side * (r0 / base));
      else paintStoneAlbedo(g, cx, cy, r0, color, colors, v + 1);
      sceneStones.push({ x: cx, y: cy, r: r0, color });
      return;
    }
    if (shadow && (!flat || h > 0)) drawShadow(g, cx, cy, r0, h, colors.shadow, { alpha, ...REST, contact: flat ? 0 : 1 });
    if (!flat) drawPress(g, cx, cy, r0, colors.shadow, press * alpha, REST);
    const r = r0 * liftScale(h) * squash;
    if (!flat && shadow && color === 1 && colors.mat.bleed > 0) bleedAt(cx, cy, r0, alpha * Math.max(0, 1 - Math.max(0, h) * 4), step);
    g.save();
    tiltAt(g, cx, cy, tilt);
    g.globalAlpha = alpha;
    // 光照层开着：效果层、记号那一层的子也用光照层按这一点的光算好的样子（提子飘走的用它原来那一格的光）
    const ls = litStone(cx, cy, color, quant(step * STONE_R), at);
    if (ls) stamp(g, ls, cx, cy, ls.side * (r / quant(step * STONE_R)));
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
      // 子的柔光：一颗子一张小图（按格距、颜色、材质缓存），落着的、抬着的、飘进侧边栏的都从这张图画
      const base = quant(step * STONE_R);
      const side = base * 2 + 4;
      const sp = sprite(`go-stone|${color}|${themeKey()}`, side, dpr(), (sg, s) => paintStone(sg, s / 2, s / 2, base, color, colors, colors.mat));
      if (sp) stamp(g, sp, cx, cy, side * (r / base));
      else paintStone(g, cx, cy, r, color, colors, colors.mat);
    }
    g.restore();
    rimAt(cx, cy, r, h, alpha, tilt);
  }

  /** 这一套颜色和材质的名字（缓存的小图按它分；换主题就换了）。 */
  const themeKey = () => (colors.key ??= JSON.stringify([colors.black, colors.blackHi, colors.blackRim, colors.white, colors.whiteHi, colors.whiteRim, colors.mat]));
  const dpr = () => (typeof window !== "undefined" && window.devicePixelRatio) || 1;

  /** 光照层按 at（没给就是画的这一点）的光算好的子；没开光照层回 null。 */
  function litStone(cx, cy, color, base, at) {
    const L = litFor(canvas);
    if (!L) return null;
    const { step } = geometry();
    const [ax, ay] = at ?? [cx, cy];
    const v = Math.abs(Math.round(ax / step) * 7 + Math.round(ay / step) * 13) % 8;
    return L.litSprite({
      key: `go|${color}|${v}|${themeKey()}`,
      r: base,
      at: [ax, ay],
      albedo: (sg, x, y, rr) => paintStoneAlbedo(sg, x, y, rr, color, colors, v + 1),
      relief: (hg, mg, e, top, x, y, rr) => reliefStone(hg, mg, e, top, x, y, rr, color),
    });
  }

  /** 墨晕（主题给了才有；围棋的榧木盘是 0）。 */
  function bleedAt(cx, cy, r, k, step) {
    if (!(k > 0.01)) return;
    const m = colors.mat;
    const kind = Math.abs(Math.round(cx / step) * 7 + Math.round(cy / step) * 13) % BLEED_KINDS;
    const base = quant(step * STONE_R);
    const side = base * BLEED_R * 2 + 6;
    const sp = sprite(`bleed|${kind}|${m.bleedInk}|${m.bleed}`, side, dpr(), (sg, s) => paintBleed(sg, s / 2, s / 2, base, m.bleedInk, m.bleed, kind), { over: 1 });
    g.save();
    g.globalAlpha = k;
    if (sp) stamp(g, sp, cx, cy, side * (r / base));
    else paintBleed(g, cx, cy, r, m.bleedInk, m.bleed, kind);
    g.restore();
  }

  /** 盘面的木纹：整块一张图，按大小和主题缓存。木盘到画布边（--plate 就是这一块），不往里淡。 */
  function surface() {
    const m = colors.mat;
    if (m.surface === "none" || !(m.fiber > 0)) return;
    const sp = sprite(`surface|go|${m.surface}|${m.fiber}|${m.fiberInk}|${m.sheen}`, quant(px, 16), dpr(), (sg, s) => paintSurface(sg, s, s, m, { seed: 5, feather: m.surface === "wood" ? 0 : 0.06 }), { over: 1 });
    if (sp) stamp(g, sp, px / 2, px / 2, px);
  }

  function drawBoard({ coords = true } = {}) {
    const { margin, step } = geometry();
    const end = margin + (n - 1) * step;
    g.strokeStyle = colors.grid;
    g.lineWidth = Math.max(0.6, Math.min(1.1, step * 0.04));
    g.beginPath();
    for (let i = 1; i < n - 1; i++) {
      const p = Math.round(margin + i * step) + 0.5;
      g.moveTo(margin, p);
      g.lineTo(end, p);
      g.moveTo(p, margin);
      g.lineTo(p, end);
    }
    g.stroke();
    g.strokeStyle = colors.frame;
    g.lineWidth = Math.max(1, Math.min(2, step * 0.07));
    g.strokeRect(margin, margin, end - margin, end - margin);
    g.fillStyle = colors.star;
    const d = Math.max(1.6, step * 0.1);
    for (const [x, y] of stars(n)) {
      const [cx, cy] = at(x, y);
      g.beginPath();
      g.arc(cx, cy, d, 0, Math.PI * 2);
      g.fill();
    }
    if (coords) drawCoords();
  }

  /** 坐标：四边都写，在坐标带正中（带子到边上那颗子为止）；格子密了隔一个标一个。光照层开着时画在 #board 上（不受光）。 */
  function drawCoords() {
    // 光照层开着时（记号那一层）垫一圈晕：底下的光会变
    const halo = haloOn ? haloOf(colors.coord) : null;
    const { margin, step, fs } = geometry();
    if (fs) {
      g.save();
      g.fillStyle = halo ? solid(colors.coord) : colors.coord;
      g.font = `${fs}px ${NUM_FONT}`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      const o = (margin - step * STONE_R - 1) / 2;
      for (const i of coordIndices(n, coordStride(step, fs * 0.62 + 2))) {
        const p = margin + i * step;
        label(g, COLS[i], p, o, halo);
        if (!slipEdge()) label(g, COLS[i], p, px - o, halo);
      }
      for (const i of coordIndices(n, coordStride(step, fs + 2))) {
        const p = margin + i * step;
        label(g, String(n - i), o, p, halo);
        label(g, String(n - i), px - o, p, halo);
      }
      g.restore();
    }
  }

  /**
   * @param {{ size: number, cells: ArrayLike<number>, moves: number, last?: number, captured?: number[], ko?: number | null,
   *   hover?: [number, number] | null, ghost?: number, cursor?: [number, number] | null, pending?: number | null,
   *   owner?: ArrayLike<number> | null, dead?: number[] | null, hints?: number[], numbers?: number[] | null, own?: ArrayLike<number> | null }} next
   *   own：形势图（复盘，每点归属 −1–1，黑为正）；
   *   owner：点目时每个格子归谁（1 黑地、2 白地，有子的格子不画）；dead：判死的子；pending：两步落子点的第一下（格子号）；
   *   captured：这一手刚提掉的子（飘进侧边栏）；fadeColor 它们的颜色；capCount 提完以后提子的那一方一共提了几颗（侧边栏的数一颗颗加）；numbers：每个格子上标的手数（看以前的局时，0 不标）。
   *   启蒙（docs/primer.md §9）：focus 只亮的那几个格子（外面淡一层）；marks 标的点（虚线圈）；area 标的一片（淡方框）；
   *   picked 点了的点（多选）；labels 演示时标的手数 [{ s, n }]（子上写数字，空点上虚线圈加数字）；links 数气演示里每口气连到哪颗子 [{ from, to }]（一笔短线）；ghosts 演示摆上去的子（半透明）。
   */
  function draw(next) {
    // 局面变了、碰到效果层拿着的子（她提了正在被震的子、悔棋……）：先把那几下跳到最后，不然效果层在原处再画一颗
    settleTouched({ lifted, drops, before: seen, after: next.cells });
    seen = Array.from(next.cells);
    setSize(next.size);
    noteSlipLine(px, px - geometry().margin + 2);
    const now = performance.now();
    const calm = still();
    const fresh = next.moves > lastMoves && lastMoves >= 0;
    if (next.moves < lastMoves) for (const d of drops.splice(0)) d.end();
    lastMoves = next.moves;
    const key = next.owner ? "s" : "";
    if (key !== scoreKey) {
      scoreKey = key;
      scoreAt = key && !calm ? now : 0;
    }
    state = next;
    // 新下了一手：那颗子斜着夹下来、滑过去停住（你从下方来、她从上方来；不过一手、提子不算）
    if (fresh && next.drop !== false && next.last !== undefined && next.last >= 0 && next.cells[next.last]) {
      const c = next.cells[next.last];
      const by = next.drop?.by ?? (next.ghost && c !== next.ghost ? "her" : "you");
      dropStone(A, { kind: "go", cell: next.last, color: c, by, doubt: next.drop?.doubt ?? null });
      // 声音（web/feel-sound.js）：停住那一刻；提子的落进棋盒
      dropSound({ kind: "go", by, doubt: next.drop?.doubt ?? null, cell: next.last });
      // 提子：落子停住那一刻起，被提的子一颗接一颗拿起来飘进侧边栏「提子」那一行（看不见那一行、「少」：拿起来淡掉）
      if (next.captured?.length) {
        const color = next.fadeColor ?? 3 - c;
        const at = dropImpact({ kind: "go", by, doubt: next.drop?.doubt ?? null, cell: next.last });
        goCapture(A, { cells: next.captured, color, slot: `go-${3 - color}`, at, from: next.last, count: next.capCount ?? null });
        goCaptureSound(next.captured.length, at);
      }
      // 指点局里你这一手是好棋：滑过去停住那一刻圆相圈住、字漂起来
      if (next.good === next.last) goodMark(A, { cell: next.last, at: motion() === "normal" ? 390 : 120 });
    }
    // 大错被拦（指点局）：景深；你那颗（半透明的）拿到效果层上画
    const bk = next.block ? `${next.block.cell}:${next.moves}` : "";
    if (bk !== blockKey) {
      blockKey = bk;
      if (blockFx?.live()) blockFx.end();
      blockFx = next.block ? blockFocus(A, { ...next.block, mine: { cell: next.block.cell, v: next.cells[next.block.cell] } }) : null;
      if (next.block) blockSound();
    }
    handOn = hoverHold(A, hoverKey, handOf(next));
    if (frame) cancelAnimationFrame(frame);
    paint();
  }

  /** 悬停在哪一格（两步落子的第一下优先，再是鼠标；空着才挂）。 */
  function handOf(s) {
    let cell = null;
    if ("hand" in s) cell = s.hand ?? null;
    else if (s.pending !== null && s.pending !== undefined && s.pending >= 0) cell = s.pending;
    else if (s.hover && s.ghost) cell = s.hover[1] * n + s.hover[0];
    if (cell !== null && (s.cells[cell] || !s.ghost)) cell = null;
    // 子一直拿在手上：下不了的地方（free：光标在画布上的位置）子跟着光标，换成「下不了」的样子
    const free = cell === null && s.ghost && s.free ? { x: s.free[0], y: s.free[1] } : null;
    return { cell, color: s.ghost ?? 1, free };
  }

  const drops = [];
  const A = {
    point: (i) => {
      const [x, y] = xy(i);
      return { x, y, step: geometry().step };
    },
    draw: (ctx, x, y, v, o) => drawOn(ctx, x, y, v, o),
    lift(cells, on) {
      for (const i of cells) {
        const k = (lifted.get(i) ?? 0) + (on ? 1 : -1);
        if (k > 0) lifted.set(i, k);
        else lifted.delete(i);
      }
      if (state && px) {
        if (frame) cancelAnimationFrame(frame);
        paint();
      }
    },
    cells: () => state?.cells ?? [],
    get size() {
      return n;
    },
    drops,
  };
  function drawOn(ctx, x, y, color, o = {}) {
    const keep = g;
    g = ctx;
    try {
      stone(x, y, color, o);
    } finally {
      g = keep;
    }
  }

  /** 盘面这一层的 key：一样就不用重画底色、不用重算光。半透明的子（该下的、演示的、死子）画在记号那一层，不进盘面。 */
  function sceneKey() {
    const lift = [...lifted.keys()].sort((a, b) => a - b).join(",");
    const off = [...(state.dead ?? []), ...(state.ghosts ?? []), ...(state.should ?? []).map((m) => m.s)].sort((a, b) => a - b).join(",");
    return ["go", px, dpr(), n, themeKey(), colors.grid, colors.frame, colors.star, Array.prototype.join.call(state.cells, ""), lift, off].join("|");
  }

  /** 盘面那一块（光照层的树影在这里淡一半）：格线外再半格，边上的子也在里面。 */
  function surfaceOf() {
    const { margin, step } = geometry();
    const a = Math.max(0, margin - step / 2);
    return { x: a, y: a, w: px - 2 * a, h: px - 2 * a };
  }

  /** 高度图、材质图：格线、星位刻进去一点，子是扁圆顶。 */
  function reliefOf(list) {
    return (hg, mg, e, top) => {
      const keepG = g;
      const keepC = colors;
      const groove = e.hv(top - 0.35);
      colors = { ...colors, grid: groove, frame: groove, star: groove };
      g = hg;
      try {
        drawBoard({ coords: false });
      } finally {
        g = keepG;
        colors = keepC;
      }
      for (const st of list) reliefStone(hg, mg, e, top, st.x, st.y, st.r, st.color);
    };
  }

  /** 预热用（feel-hand.js 的 rehearseSoon）：棋盘中间那一点，黑白两色；光照层开着时画法不一样，分开预热。 */
  const warmSpec = () => (state && px ? { kind: "go", cell: Math.floor((n * n) / 2), pieces: [1, 2], look: litFor(canvas) ? "lit" : "2d" } : null);
  function paint() {
    frame = 0;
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
      sceneStones = [];
      try {
        paintPass("scene");
      } finally {
        g = keep;
        albedo = false;
      }
      L.commit({ relief: reliefOf(sceneStones), surface: surfaceOf() });
    }
    paintPass("marks");
  }

  /** pass：all 全画（没有光照层）；scene 只画盘面（线、星、落着的子）；marks 只画记号。 */
  function paintPass(pass) {
    const S = pass !== "marks";
    const M = pass !== "scene";
    const now = performance.now();
    const { step } = geometry();
    if (pass !== "scene") g.clearRect(0, 0, px, px);
    if (pass === "all") surface();
    if (S) drawBoard({ coords: pass === "all" });
    if (pass === "marks") {
      haloOn = true;
      drawCoords();
      haloOn = false;
    }
    let busy = false;
    const dead = new Set(state.dead ?? []);
    // 形势图（复盘，G4）：空点上一层淡淡的颜色（黑方墨色、白方米白），透明度 = |归属| × --own-map；|归属| < 0.2 的不画（还在争的地方是空的）；
    // 一格一整块连起来像一片云，子上不盖。不动，没有动画
    if (M && state.own) {
      const { margin } = geometry();
      const end = margin + (n - 1) * step;
      g.save();
      for (let i = 0; i < n * n; i++) {
        const o = state.own[i] ?? 0;
        if (Math.abs(o) < 0.2 || state.cells[i]) continue;
        const [cx, cy] = xy(i);
        const x0 = Math.max(margin - step / 2, cx - step / 2);
        const y0 = Math.max(margin - step / 2, cy - step / 2);
        const x1 = Math.min(end + step / 2, cx + step / 2);
        const y1 = Math.min(end + step / 2, cy + step / 2);
        g.fillStyle = `rgb(${o > 0 ? colors.ownBlack : colors.ownWhite} / ${Math.min(1, Math.abs(o)) * (o > 0 ? colors.ownMap : colors.ownMapWhite)})`;
        g.fillRect(x0, y0, x1 - x0, y1 - y0);
      }
      g.restore();
    }
    // 点目：地的小方块，从中间一圈圈出来
    if (M && state.owner) {
      const t = scoreAt ? Math.min(1, (now - scoreAt) / SCORE_MS) : 1;
      if (t < 1) busy = true;
      const maxR = Math.hypot(n, n) / 2;
      const c0 = (n - 1) / 2;
      for (let i = 0; i < n * n; i++) {
        const o = state.owner[i];
        if (!o || (state.cells[i] && !dead.has(i))) continue;
        const r = Math.hypot((i % n) - c0, Math.floor(i / n) - c0) / maxR;
        if (r > t * 1.05) continue;
        const [cx, cy] = xy(i);
        const s = step * 0.34;
        g.save();
        g.fillStyle = `rgb(${o === 1 ? colors.ownBlack : colors.ownWhite} / ${colors.ownAlpha})`;
        g.strokeStyle = o === 1 ? "transparent" : `rgb(${colors.ownBlack} / 0.35)`;
        g.lineWidth = 0.8;
        g.fillRect(cx - s / 2, cy - s / 2, s, s);
        if (o === 2) g.strokeRect(cx - s / 2, cy - s / 2, s, s);
        g.restore();
      }
    }
    // 子（演示摆上去的半透明）
    const ghosts = new Set(state.ghosts ?? []);
    // 复盘里该下的（三种棋一个画法，web/should-mark.js）
    const should = new Map((state.should ?? []).filter((m) => state.cells[m.s]).map((m) => [m.s, m.n]));
    for (let i = 0; i < state.cells.length; i++) {
      const c = state.cells[i];
      if (!c || lifted.has(i)) continue;
      const [cx, cy] = xy(i);
      const off = should.has(i) || ghosts.has(i) || dead.has(i);
      // 光照层开着：落着的子在盘面那一层，半透明的在记号那一层
      if (off ? !M : !S) continue;
      if (should.has(i)) {
        stone(cx, cy, c, { alpha: SHOULD_ALPHA, shadow: false });
        continue;
      }
      if (ghosts.has(i)) {
        stone(cx, cy, c, { alpha: 0.62, shadow: false });
        continue;
      }
      if (dead.has(i)) {
        stone(cx, cy, c, { alpha: 0.42, shadow: false });
        continue;
      }
      stone(cx, cy, c);
    }
    if (!M) return;
    // 死子打一个 ×
    for (const i of dead) {
      if (!state.cells[i]) continue;
      const [cx, cy] = xy(i);
      const r = step * 0.22;
      g.save();
      g.strokeStyle = colors.vermilion;
      g.lineWidth = Math.max(1.4, step * 0.07);
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(cx - r, cy - r);
      g.lineTo(cx + r, cy + r);
      g.moveTo(cx + r, cy - r);
      g.lineTo(cx - r, cy + r);
      g.stroke();
      g.restore();
    }
    // 手数（看以前的局）
    // 一格一格淡入淡出（web/num-fade.js；进复盘淡出来、退出淡掉）
    /** @type {Map<number, string>} */
    const want = new Map();
    if (state.numbers && M) for (let i = 0; i < state.cells.length; i++) if (state.numbers[i] && state.cells[i]) want.set(i, String(state.numbers[i]));
    const nf = M ? nums.step(now, want, (i) => !!state.cells[i] && !lifted.has(i), still() ? 0 : motion() === "less" ? NUM_FADE_LESS_MS : NUM_FADE_MS) : { list: [], busy: false };
    if (nf.busy) busy = true;
    if (nf.list.length) {
      g.save();
      g.font = `${Math.max(7, Math.round(step * (n >= 19 ? 0.36 : 0.42)))}px ${NUM_FONT}`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      for (const { cell, text, alpha } of nf.list) {
        const [cx, cy] = xy(cell);
        g.globalAlpha = alpha;
        g.fillStyle = state.cells[cell] === 1 ? colors.whiteHi : colors.black;
        g.fillText(text, cx, cy + step * 0.02);
      }
      g.restore();
    }
    // 标着手数时不点最后一手
    if (!state.numbers && state.last !== undefined && state.last >= 0 && state.cells[state.last] && !state.owner && !lifted.has(state.last)) {
      // 最后一手：子中间一点朱红
      const [cx, cy] = xy(state.last);
      g.save();
      g.fillStyle = colors.mark;
      g.beginPath();
      g.arc(cx, cy, Math.max(2, step * 0.14), 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
    // 复盘里标着好棋的那一手：石青圆相 + 「好棋」，静态画
    if (state.goodMark !== undefined && state.goodMark !== null && state.goodMark >= 0 && state.cells[state.goodMark]) {
      const [cx, cy] = xy(state.goodMark);
      drawGood(g, cx, cy, step, colors);
    }
    // 劫：被禁住的那一点一个小 □
    if (state.ko !== null && state.ko !== undefined && state.ko >= 0 && !state.cells[state.ko]) {
      const [cx, cy] = xy(state.ko);
      const s = step * 0.42;
      g.save();
      g.strokeStyle = colors.vermilion;
      g.lineWidth = Math.max(1.2, step * 0.06);
      g.strokeRect(cx - s / 2, cy - s / 2, s, s);
      g.restore();
    }
    // 启蒙：只亮一块（外面盖一层纸色 / 压暗），标一片、标点、点了的点、演示的手数
    if (state.focus?.length && (colors.dimSoft > 0 || colors.dimFall > 0 || colors.dimNear < 1 || colors.dimBlend !== "source-over")) {
      drawDimSoft(new Set(state.focus), litFor(canvas) ? colors.dimLit : colors.dim);
    } else if (state.focus?.length) {
      const on = new Set(state.focus);
      const { margin } = geometry();
      g.save();
      g.fillStyle = litFor(canvas) ? colors.dimLit : colors.dim;
      // 一格一格盖（格子是以交叉点为中心的方块；边上那一圈连坐标一起盖）
      for (let i = 0; i < n * n; i++) {
        if (on.has(i)) continue;
        const [cx, cy] = xy(i);
        const x = i % n;
        const y = Math.floor(i / n);
        const x0 = x === 0 ? 0 : cx - step / 2;
        const y0 = y === 0 ? 0 : cy - step / 2;
        const x1 = x === n - 1 ? px : cx + step / 2;
        const y1 = y === n - 1 ? px : cy + step / 2;
        g.fillRect(x0, y0, x1 - x0, y1 - y0);
      }
      g.restore();
      void margin;
    }
    for (const i of state.area ?? []) {
      const [cx, cy] = xy(i);
      g.save();
      g.fillStyle = colors.area;
      g.strokeStyle = colors.markInk;
      g.lineWidth = 1;
      g.setLineDash([2, 2]);
      g.fillRect(cx - step / 2 + 1, cy - step / 2 + 1, step - 2, step - 2);
      g.strokeRect(cx - step / 2 + 1, cy - step / 2 + 1, step - 2, step - 2);
      g.restore();
    }
    for (const i of state.marks ?? []) {
      const [cx, cy] = xy(i);
      g.save();
      g.strokeStyle = colors.markInk;
      g.lineWidth = Math.max(1.6, step * 0.06);
      g.setLineDash([4, 3]);
      g.beginPath();
      g.arc(cx, cy, step * 0.5, 0, Math.PI * 2);
      g.stroke();
      g.restore();
    }
    for (const i of state.picked ?? []) {
      // 点了的点：小方块（不只靠颜色：有子的点上是一圈方框，空点上是实心小方块）
      const [cx, cy] = xy(i);
      const r = step * (state.cells[i] ? 0.3 : 0.17);
      g.save();
      g.strokeStyle = colors.picked;
      g.fillStyle = colors.picked;
      g.lineWidth = Math.max(1.6, step * 0.07);
      if (state.cells[i]) g.strokeRect(cx - r, cy - r, r * 2, r * 2);
      else g.fillRect(cx - r, cy - r, r * 2, r * 2);
      g.restore();
    }
    // 数气的演示：每口气连一笔到挨着它的那颗子（从子边到虚线圈边）
    for (const { from, to } of state.links ?? []) {
      const [ax, ay] = xy(from);
      const [bx, by] = xy(to);
      const len = Math.hypot(bx - ax, by - ay) || 1;
      const ux = (bx - ax) / len;
      const uy = (by - ay) / len;
      g.save();
      g.strokeStyle = colors.markInk;
      g.lineWidth = Math.max(2.5, step * 0.1);
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(ax + ux * step * 0.46, ay + uy * step * 0.46);
      g.lineTo(bx - ux * step * LINKED_R, by - uy * step * LINKED_R);
      g.stroke();
      g.restore();
    }
    const linked = new Set((state.links ?? []).map((l) => l.to));
    for (const { s: i, n: k } of state.labels ?? []) {
      const [cx, cy] = xy(i);
      g.save();
      if (!state.cells[i] && linked.has(i)) {
        // 连着子的那口气：小一圈、淡淡填一层，那一笔连线露得出来
        g.beginPath();
        g.arc(cx, cy, step * LINKED_R, 0, Math.PI * 2);
        g.globalAlpha = 0.16;
        g.fillStyle = colors.markInk;
        g.fill();
        g.globalAlpha = 1;
        g.strokeStyle = colors.markInk;
        g.lineWidth = 1.6;
        g.stroke();
      } else if (!state.cells[i]) {
        g.strokeStyle = colors.markInk;
        g.lineWidth = 1.4;
        g.setLineDash([3, 2.5]);
        g.beginPath();
        g.arc(cx, cy, step * 0.42, 0, Math.PI * 2);
        g.stroke();
        g.setLineDash([]);
      }
      g.fillStyle = !state.cells[i] ? colors.markInk : state.cells[i] === 1 ? colors.whiteHi : colors.black;
      g.font = `600 ${Math.max(9, Math.round(step * 0.46))}px ${NUM_FONT}`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(String(k), cx, cy + 0.5);
      g.restore();
    }
    if (flash) {
      const t = Math.min(1, (now - flash.t) / FLASH_MS);
      if (t < 1 || still()) {
        if (t < 1) busy = true;
        const [cx, cy] = xy(flash.i);
        g.save();
        g.strokeStyle = colors.vermilion;
        g.globalAlpha = still() ? 0.8 : 0.9 * (1 - t);
        g.lineWidth = Math.max(2, step * 0.09);
        g.beginPath();
        g.arc(cx, cy, step * (0.42 + (still() ? 0 : t * 0.12)), 0, Math.PI * 2);
        g.stroke();
        g.restore();
      } else flash = null;
    }
    for (const [i, k] of should) {
      const [cx, cy] = xy(i);
      drawShould(g, { x: cx, y: cy, step, n: k, count: should.size, hint: colors.hint, on: colors.whiteHi, font: NUM_FONT });
    }
    // 推荐点（以后的指导用）：虚线圈 + 1、2
    (state.hints ?? []).forEach((i, k) => {
      if (state.cells[i]) return;
      const [cx, cy] = xy(i);
      g.save();
      g.strokeStyle = colors.hint;
      g.lineWidth = 1.4;
      g.setLineDash([3, 2.5]);
      g.beginPath();
      g.arc(cx, cy, step * 0.42, 0, Math.PI * 2);
      g.stroke();
      g.setLineDash([]);
      g.fillStyle = colors.hint;
      g.font = `600 ${Math.max(9, Math.round(step * 0.5))}px ${NUM_FONT}`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(String(k + 1), cx, cy + 0.5);
      g.restore();
    });
    // 两步落子的第一下：半透明的子 + 十字线
    if (state.pending !== null && state.pending !== undefined && state.pending >= 0 && !state.cells[state.pending]) {
      const [cx, cy] = xy(state.pending);
      const { margin } = geometry();
      const end = margin + (n - 1) * step;
      g.save();
      g.strokeStyle = colors.cursor;
      g.globalAlpha = 0.55;
      g.lineWidth = 1;
      g.setLineDash([4, 3]);
      g.beginPath();
      g.moveTo(margin, cy);
      g.lineTo(end, cy);
      g.moveTo(cx, margin);
      g.lineTo(cx, end);
      g.stroke();
      g.restore();
      if (!handOn) stone(cx, cy, state.ghost ?? 1, { alpha: 0.55, shadow: false });
    }
    // 鼠标下的虚影（动效「关」时；别的时候是效果层上的呼吸悬停）
    if (state.hover && state.ghost && !handOn) {
      const [x, y] = state.hover;
      if (!state.cells[y * n + x] && state.pending !== y * n + x) {
        const [cx, cy] = at(x, y);
        stone(cx, cy, state.ghost, { alpha: 0.4, shadow: false });
      }
    }
    // 键盘光标：一圈淡光加四个角
    if (state.cursor) {
      const [cx, cy] = at(state.cursor[0], state.cursor[1]);
      const r = step * 0.58;
      const k = r * 0.5;
      g.save();
      g.fillStyle = colors.cursorGlow;
      g.beginPath();
      g.arc(cx, cy, r * 0.9, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = colors.cursor;
      g.lineWidth = 2;
      g.beginPath();
      for (const [sx, sy] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ]) {
        g.moveTo(cx + sx * r, cy + sy * (r - k));
        g.lineTo(cx + sx * r, cy + sy * r);
        g.lineTo(cx + sx * (r - k), cy + sy * r);
      }
      g.stroke();
      g.restore();
    }
    if (busy) frame = requestAnimationFrame(paint);
  }

  /** 画布上的一点落在哪个交叉点（半个间距以内）；太远了回 null。 */
  function cellAt(x, y) {
    const { margin, step } = geometry();
    const gx = Math.round((x - margin) / step);
    const gy = Math.round((y - margin) / step);
    if (gx < 0 || gy < 0 || gx >= n || gy >= n) return null;
    const [cx, cy] = at(gx, gy);
    if (Math.hypot(cx - x, cy - y) > step * 0.6) return null;
    return [gx, gy];
  }

  return {
    /** 不再画（换到别的棋时：画布是几种棋共用的，别让这边没跑完的动画盖掉那边）。 */
    stop() {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      handOn = hoverHold(A, hoverKey, { cell: null, color: 0 });
      for (const d of drops.splice(0)) d.end();
    },
    resize,
    draw,
    /** 子一直拿在手上（同 board-view.js 的 float）：只换光标在哪，不重画棋盘。 */
    float(p) {
      if (!state || String(p) === String(state.free ?? null)) return;
      state = { ...state, free: p };
      const was = handOn;
      handOn = hoverHold(A, hoverKey, handOf(state));
      if (was !== handOn) paint();
    },
    cellAt,
    /** 现在盘上的子（收子：开新局前抄一份）。 */
    cells: () => (state ? Array.from(state.cells) : []),
    /** 下完收子：cells（开新局前抄的那份）的子一颗颗飞回那一色现在的罐里（飞行层画；棋盘照新局面画）。新局摆好以后叫。 */
    sweep: (cells) => sweepStones(A, { cells }),
    lay: (cells) => layStones(A, { cells }),
    /** 交叉点间距（CSS 像素）：两步落子看它。 */
    step: () => geometry().step,
    pointOf: (i) => {
      const [x, y] = xy(i);
      return { x, y, step: geometry().step };
    },
    animating: () => frame !== 0,
    /** 效果层正拿着的格子（测试看）。 */
    lifted: () => [...lifted.keys()],
    /** 在别的画布上按这块棋盘的格距画一颗子（效果层画抬起的子用）：x、y 是画布坐标，h 是高度。 */
    drawStone: drawOn,
    /** 点错的那一点闪一下（减少动态效果时就标一圈，下次画时去掉）。 */
    flashAt: (i) => {
      flash = { i, t: performance.now() };
      if (frame) cancelAnimationFrame(frame);
      paint();
    },
    clearFlash: () => {
      flash = null;
    },
    refreshColors: () => {
      colors = readColors();
      if (frame) cancelAnimationFrame(frame);
      paint();
    },
  };
}
