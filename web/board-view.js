// 画方格棋盘（下在交叉点上的棋：五子棋，以后的围棋类也能用）：线、星位、棋子、最后一手、连成的那一串、光标、鼠标下的虚影。
// 只管画和「点在哪个交叉点」，规则、AI 都不在这里。颜色从页面的 CSS 变量读（深浅色跟着主线）。
// 样子（线、子、连五那条线、光标的颜色）都从 CSS 变量读，在 web/theme.css 里；换风格不用改这里。
// 动的：新落的子从空中落下（效果层 web/feel-hand.js 的 dropStone，替掉以前的「洇开」）、准备落子的呼吸悬停
// （hoverHold，替掉以前直接跳的半透明虚影；动效「关」时还是那颗虚影）、连五那条金线描出来（约 0.9 秒）；动完就停，静止时不跑逐帧。
// 动效「关」（web/motion.js：没挑过时跟系统的「减少动态效果」）时直接画成最后的样子。
// 只有正在下的一局播落下：复盘、看以前的局 moves 是 -1；drop: false 也不播（现在没人传；换一手的那一盘照播）。drop: { by: "you" | "her", doubt } 说这一手谁下的、
// 她犹豫时先悬在哪一点（不传就按 ghost 猜：和 ghost 同色是你）。hand：悬停挂在哪一格（不传就是 pending ?? hover）。
// 子的影子、抬高照 web/feel-light.js 那一套光：stone() 的 h 是离盘面多高（× 半径），0 是落着。
// 光照层（web/feel-lighting.js）：开着时盘面（线、星、落着的子）画进光照层的底色画布、再交高度和材质（只在局面变了时），
// #board 上只画记号（坐标、最后一手、连五、提示、光标、虚影……），不受光；没开（没 WebGL、软件渲染、单元测试）照老样子全画在 #board 上。

const WIN_MS = 900;

/** 这次比上次多出来的子（1、2 是棋子；3 是游历的石头，不算）。 */
export function newStones(before, after) {
  const out = [];
  for (let i = 0; i < after.length; i++) if ((after[i] === 1 || after[i] === 2) && before[i] !== after[i]) out.push(i);
  return out;
}

const easeOut = (t) => 1 - Math.pow(1 - t, 3);
/** 棋盘上的坐标、手数、推荐点的 1 2：正常字体（马善政里的数字会变形）。 */
import { SHOULD_ALPHA, drawShould } from "./should-mark.js";
import { coordBand, coordIndices, coordMargin, coordPx, coordStride } from "./coord-label.js";
import { drawPress, drawRim, drawShadow, liftScale, tiltAt } from "./feel-light.js";
import { motion, still } from "./motion.js";
import { NUM_FADE_LESS_MS, NUM_FADE_MS, numFade } from "./num-fade.js";
import { dropStone, feelNow, hoverHold, layStones, rehearseSoon, settleTouched, sweepStones } from "./feel-hand.js";
import { blockFocus, drawGood, goodMark, keyDrop } from "./feel-key.js";
import { blockSound, dropSound, keySound } from "./feel-sound.js";
import { BLEED_KINDS, BLEED_R, matOf, quant, paintBleed, paintStone, paintSurface, sprite, stamp } from "./feel-material.js";
import { haloOf, label, litFor, solid, paintStoneAlbedo, reliefStone } from "./feel-lighting.js";
import { noteSlipLine, slipEdge } from "./board-edge.js";

let viewSeq = 0;

const NUM_FONT = '"BG Serif", "Noto Serif SC", Georgia, serif';
/** 子的半径（× 格距），留坐标带时算进去。 */
const STONE_R = 0.45;
/** 落着时影子的软硬、往下偏多少（× 半径）：照 0.36 的样子（以前是 shadowBlur 0.5r、往下 0.14r）。 */
const REST = { soft: 0.32, drop: 0.1 };

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{ size: number, stars: [number, number][] }} spec
 */
export function createBoardView(canvas, spec) {
  let g = canvas.getContext("2d");
  let px = 0; // 画布边长（CSS 像素）
  let colors = readColors();

  /** 最近一次 draw 的局面（动画的下一帧照它画）。 */
  let state = null;
  let lastMoves = -1;
  const hoverKey = `hover:gomoku:${++viewSeq}`;
  /** 悬停在效果层上画着（棋盘不画虚影）。 */
  let handOn = false;
  /** 连五那条线开始描的时间。 */
  let winAt = 0;
  let winKey = "";
  let frame = 0;
  /** 效果层正拿在手上画的格子（落下来的那颗、被带得一动的邻子）：棋盘这时不画它们（格子 → 几下在拿着）。 */
  const lifted = new Map();
  /** 子上的手数淡入淡出（web/num-fade.js）。 */
  const nums = numFade();
  /** 上一次画的格子（抄一份：next.cells 常常和上一次是同一个数组；看局面变了碰没碰到拿着的子）。 */
  let seen = [];
  /** 大错被拦的景深：哪一次拦、句柄。 */
  let blockKey = "";
  let blockFx = null;
  /** 正在给光照层画底色（落着的子只画底色、记下来给高度图）。 */
  let albedo = false;
  /** 正在画记号那一层（光照层开着）：坐标字垫晕。 */
  let haloOn = false;
  /** @type {{ x: number, y: number, r: number, color: number }[]} */
  let sceneStones = [];

  const geometry = () => {
    // 标坐标时边上留出坐标带（字 ≥ 12 像素，在边上那颗子外面；web/coord-label.js）
    const span = spec.size - 1;
    let margin = Math.max(13, px * (spec.coords && px >= 300 ? 0.058 : 0.05));
    let fs = 0;
    if (spec.coords && px >= 300) {
      fs = coordPx((px - margin * 2) / span);
      margin = Math.max(margin, coordMargin(px, span, coordBand(fs, 2), STONE_R));
    }
    // 下沿那一条盘边（外框线到画布下沿）留够写按钮的高（web/board-edge.js）；外框线离网格 frameOut 格
    const edge = slipEdge();
    if (edge) margin = Math.max(margin, edge + frameOut((px - margin * 2) / span));
    const step = (px - margin * 2) / span;
    return { margin, step, fs };
  };
  /** 外面那道淡框离网格多远。 */
  const frameOut = (/** @type {number} */ step) => Math.max(5, step * 0.38);

  function readColors() {
    const s = getComputedStyle(canvas);
    const v = (name, fallback) => s.getPropertyValue(name).trim() || fallback;
    return {
      grid: v("--grid", "rgb(220 188 124 / 0.4)"),
      frame: v("--frame", "#e4c88c"),
      frameGlow: v("--frame-glow", "transparent"),
      star: v("--star", "#dcbc7c"),
      black: v("--stone-black", "#070605"),
      blackHi: v("--stone-black-hi", "#6a625a"),
      blackRim: v("--stone-black-rim", "transparent"),
      white: v("--stone-white", "#d9ceb6"),
      whiteHi: v("--stone-white-hi", "#fffaf0"),
      whiteRim: v("--stone-white-rim", "transparent"),
      shadow: v("--stone-shadow", "rgb(0 0 0 / 0.5)"),
      rim: v("--lift-rim", "transparent"),
      mark: v("--mark", "#e0503a"),
      win: v("--win", "#f3d590"),
      winGlow: v("--win-glow", "rgb(240 200 120 / 0.9)"),
      winUnder: v("--win-under", "rgb(20 12 4 / 0.55)"),
      cursor: v("--cursor", "#fff0d0"),
      // 推荐点、复盘里该下的（石青，不再用光标的蓝）
      hint: v("--hint", v("--cursor", "#fff0d0")),
      hintGlow: v("--hint-glow", v("--cursor-glow", "transparent")),
      cursorGlow: v("--cursor-glow", "transparent"),
      muted: v("--muted", "rgb(0 0 0 / 0.5)"),
      vermilion: v("--vermilion", "#b8371f"),
      text: v("--text", "#2a221a"),
      good: v("--good", "#2f6f73"),
      // 材质（web/feel-material.js）：盘面的纹、子的柔光、墨晕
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
    };
  }

  /** 改了大小、换了深浅色以后调。 */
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
  const xy = (i) => at(i % spec.size, Math.floor(i / spec.size));

  /** 一颗子。scale、alpha 给洇开和虚影用；h 是离盘面多高（× 半径，web/feel-light.js），抬起来变大、影子往右下散开变淡。 */
  /** 抬起时左上的亮边，跟着子一起斜。 */
  function rimAt(cx, cy, r, h, alpha, tilt) {
    g.save();
    tiltAt(g, cx, cy, tilt);
    drawRim(g, cx, cy, r, h, colors.rim, alpha);
    g.restore();
  }

  /** 这一套颜色和材质的名字（缓存的小图按它分；换主题就换了）。 */
  const themeKey = () => (colors.key ??= JSON.stringify([colors.black, colors.blackHi, colors.blackRim, colors.white, colors.whiteHi, colors.whiteRim, colors.mat]));

  function stone(cx, cy, color, { alpha = 1, scale = 1, shadow = true, h = 0, squash = 1, tilt = null, press = 0, at = null } = {}) {
    const { step } = geometry();
    const r0 = step * STONE_R * scale;
    const m = colors.mat;
    if (albedo) {
      // 光照层的底色：不画影子、不画高光（光照层算）；墨晕是纸上的墨，照画
      if (color === 1 && m.bleed > 0) bleedAt(cx, cy, r0, 1, step);
      const base = quant(step * STONE_R);
      const side = base * 2 + 4;
      const v = Math.abs(Math.round(cx / step) * 7 + Math.round(cy / step) * 13) % 8;
      const sp = sprite(`alb-stone|${color}|${v}|${themeKey()}`, side, dpr(), (sg, s) => paintStoneAlbedo(sg, s / 2, s / 2, base, color, colors, v + 1));
      if (sp) stamp(g, sp, cx, cy, side * (r0 / base));
      else paintStoneAlbedo(g, cx, cy, r0, color, colors, v + 1);
      sceneStones.push({ x: cx, y: cy, r: r0, color });
      return;
    }
    // 墨晕：黑子落在纸上边上一圈极淡的洇，只在落着时（抬起来就没了）；形状按落在哪一点挑一种
    if (shadow && color === 1 && m.bleed > 0) bleedAt(cx, cy, r0, alpha * Math.max(0, 1 - Math.max(0, h) * 4), step);
    if (shadow) drawShadow(g, cx, cy, r0, h, colors.shadow, { alpha, ...REST });
    drawPress(g, cx, cy, r0, colors.shadow, press * alpha, REST);
    const r = r0 * liftScale(h) * squash;
    g.save();
    tiltAt(g, cx, cy, tilt);
    g.globalAlpha = alpha;
    // 子的柔光：一颗子画一张小图（按格距、颜色、材质缓存），落着的、抬着的、悬着的都从这张图画
    const base = quant(step * STONE_R);
    const side = base * 2 + 4;
    // 光照层开着：效果层、记号那一层的子也用光照层按这一点的光算好的样子，和盘面上静着的子一样；落定交回去不跳
    const ls = litStone(cx, cy, color, base, at);
    if (ls) stamp(g, ls, cx, cy, ls.side * (r / base));
    else {
      const sp = sprite(`go-stone|${color}|${themeKey()}`, side, dpr(), (sg, s) => paintStone(sg, s / 2, s / 2, base, color, colors, m));
      if (sp) stamp(g, sp, cx, cy, side * (r / base));
      else paintStone(g, cx, cy, r, color, colors, m);
    }
    g.restore();
    rimAt(cx, cy, r, h, alpha, tilt);
  }

  const dpr = () => (typeof window !== "undefined" && window.devicePixelRatio) || 1;

  /** 光照层按 at（没给就是画的这一点）的光算好的子；没开光照层回 null。 */
  function litStone(cx, cy, color, base, at) {
    const L = litFor(canvas);
    if (!L) return null;
    const { step } = geometry();
    const [ax, ay] = at ?? [cx, cy];
    const v = Math.abs(Math.round(ax / step) * 7 + Math.round(ay / step) * 13) % 8;
    return L.litSprite({
      key: `gomoku|${color}|${v}|${themeKey()}`,
      r: base,
      at: [ax, ay],
      albedo: (sg, x, y, rr) => paintStoneAlbedo(sg, x, y, rr, color, colors, v + 1),
      relief: (hg, mg, e, top, x, y, rr) => reliefStone(hg, mg, e, top, x, y, rr, color),
    });
  }

  /** 墨晕：小图按形状缓存，画在子底下。 */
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

  /** 盘面的纸纹 / 木纹：整块棋盘一张图，按大小和主题缓存；局面变了也不用重画。 */
  function surface() {
    const m = colors.mat;
    if (m.surface === "none" || !(m.fiber > 0)) return;
    const sp = sprite(`surface|gomoku|${m.surface}|${m.fiber}|${m.fiberInk}|${m.sheen}`, quant(px, 16), dpr(), (sg, s) => paintSurface(sg, s, s, m, { seed: 3 }), { over: 1 });
    if (sp) stamp(g, sp, px / 2, px / 2, px);
  }

  /** 石头（落石）：一块方的灰石，带一道裂纹；不像子，减少动效时一样。 */
  function rock(cx, cy) {
    const { step } = geometry();
    const r = step * 0.42;
    g.save();
    g.fillStyle = colors.muted;
    g.globalAlpha = 0.85;
    g.beginPath();
    g.roundRect?.(cx - r, cy - r, r * 2, r * 2, r * 0.25);
    if (!g.roundRect) g.rect(cx - r, cy - r, r * 2, r * 2);
    g.fill();
    g.globalAlpha = 1;
    g.strokeStyle = colors.grid;
    g.lineWidth = Math.max(1, step * 0.05);
    g.beginPath();
    g.moveTo(cx - r * 0.5, cy - r * 0.6);
    g.lineTo(cx, cy);
    g.lineTo(cx + r * 0.2, cy + r * 0.6);
    g.stroke();
    g.restore();
  }

  const onEdge = (i) => {
    const n = spec.size;
    const x = i % n;
    const y = (i - x) / n;
    return x === 0 || y === 0 || x === n - 1 || y === n - 1;
  };

  function drawBoard({ coords = true } = {}) {
    const n = spec.size;
    const { margin, step } = geometry();
    const end = margin + (n - 1) * step;
    // 格线：细
    g.strokeStyle = colors.grid;
    g.lineWidth = Math.max(0.5, step * 0.035);
    g.beginPath();
    for (let i = 1; i < n - 1; i++) {
      const p = Math.round(margin + i * step) + 0.5;
      g.moveTo(margin, p);
      g.lineTo(end, p);
      g.moveTo(p, margin);
      g.lineTo(p, end);
    }
    g.stroke();
    // 外框：最亮，带一点光；再往外一道很淡的框
    g.save();
    g.shadowColor = colors.frameGlow;
    g.shadowBlur = 4;
    g.strokeStyle = colors.frame;
    g.lineWidth = Math.max(0.9, step * 0.06);
    g.strokeRect(margin, margin, end - margin, end - margin);
    g.restore();
    const o = frameOut(step);
    g.strokeStyle = colors.grid;
    g.lineWidth = 0.6;
    g.strokeRect(margin - o, margin - o, end - margin + o * 2, end - margin + o * 2);
    // 星位：小菱形
    g.fillStyle = colors.star;
    const d = Math.max(2, step * 0.12);
    for (const [x, y] of spec.stars) {
      const [cx, cy] = at(x, y);
      g.beginPath();
      g.moveTo(cx, cy - d);
      g.lineTo(cx + d, cy);
      g.lineTo(cx, cy + d);
      g.lineTo(cx - d, cy);
      g.closePath();
      g.fill();
    }
    if (coords) drawCoords();
  }

  /** 坐标：列 A–O、行从下往上 1–15（她说的 G9、J9 照这个找）；正常字体，数字不用书法。光照层开着时画在 #board 上（不受光）。 */
  function drawCoords() {
    // 光照层开着时（记号那一层）垫一圈晕：底下的光会变
    const halo = haloOn ? haloOf(colors.muted) : null;
    const n = spec.size;
    const { margin, step, fs } = geometry();
    // 字 ≥ 12 像素，写在坐标带正中（带子到边上那颗子为止）；格子密了隔一个标一个
    if (fs) {
      g.save();
      g.fillStyle = halo ? solid(colors.muted) : colors.muted;
      g.font = `${fs}px ${NUM_FONT}`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      const o = (margin - step * STONE_R - 1) / 2;
      for (const i of coordIndices(n, coordStride(step, fs * 0.62 + 2))) label(g, "ABCDEFGHIJKLMNO"[i], margin + i * step, o, halo);
      for (const i of coordIndices(n, coordStride(step, fs + 2))) label(g, String(n - i), o, margin + i * step, halo);
      g.restore();
    }
  }

  /**
   * @param {{ cells: ArrayLike<number>, moves: number, last?: number, line?: number[] | null, cursor?: [number, number] | null,
   *   hover?: [number, number] | null, ghost?: number, pending?: { cell: number, color: number } | null,
   *   hints?: number[], threats?: number[], numbers?: boolean, dots?: boolean, lineBy?: "you" | "her", should?: { s: number, n: number, color: number }[] }} next should 是复盘里该下的（半透明的子 + 石青虚线圈 + 小号）； ghost 是虚影的颜色（轮到你时画在鼠标下面）；
   *   pending 是指导里还没落的那颗（半透明、一圈朱红虚线）；hints 是推荐点（淡蓝虚线圈 + 1、2）；threats 是她的威胁点（淡朱的点）；
   *   numbers 在子上标手数（看以前的局、复盘）。moveList 是下过的格子（标手数用）；ring 是复盘里正在讲的那一手（朱圈）；
   *   游历：cells 里 3 是石头；hidden 是淡掉不画的子（Set）；small 是 13 路（外圈盖一层）
   */
  function draw(next) {
    const geo = geometry();
    noteSlipLine(px, px - geo.margin + frameOut(geo.step) + 1);
    // 局面变了、碰到效果层拿着的子（她提了正在被震的子、悔棋……）：先把那几下跳到最后，不然效果层在原处再画一颗
    settleTouched({ lifted, drops, before: seen, after: next.cells });
    const before = seen;
    seen = Array.from(next.cells);
    const now = performance.now();
    const calm = still();
    const fresh = next.moves > lastMoves && lastMoves >= 0 && next.last !== undefined && next.last >= 0 && next.drop !== false;
    // 一次多了两手（你那一手和她应的一起摆上）：last 之外那一颗也落下，不让它直接冒出来。
    // 该由调用的一方分两次画（她那一手等你那颗落定再上盘，web/her-lands.js），这里只兜底、在控制台说一声
    const extra = fresh && next.moves - lastMoves === 2 ? newStones(before, next.cells).filter((c) => c !== next.last) : [];
    if (next.moves < lastMoves) for (const d of drops.splice(0)) d.end();
    lastMoves = next.moves;
    const key = next.line ? next.line.join(",") : "";
    if (key !== winKey) {
      winKey = key;
      winAt = key && !calm ? now : 0;
    }
    state = next;
    // 新下了一手（悔棋、新局不算）：那颗子从空中落下（你从下方来、她从上方来）
    if (extra.length === 1) {
      console.warn("棋盘：一次重画多了两手，前一手照样落下；该分两次画", extra[0], next.last);
      const c = next.cells[extra[0]];
      dropStone(A, { kind: "gomoku", cell: extra[0], color: c, by: next.ghost && c !== next.ghost ? "her" : "you", doubt: null });
    }
    if (fresh) {
      const c = next.cells[next.last];
      const by = next.drop?.by ?? (next.ghost && c !== next.ghost ? "her" : "you");
      // 赢的那一手（对弈、残局、游历都算）：关键一手 +「敲」；别的照常落下
      const wins = !!next.line?.includes(next.last);
      const key = wins && keyDrop(A, { cell: next.last, color: c, by, line: next.line, lineBy: next.lineBy ?? by });
      if (!key) dropStone(A, { kind: "gomoku", cell: next.last, color: c, by, doubt: next.drop?.doubt ?? null });
      // 残局、游历那条金线：等「敲」完了再从一头描到另一头
      if (key && !next.dots && winAt) winAt = now + (feelNow()?.remaining("lead") ?? 0);
      // 声音（web/feel-sound.js）：拍到盘面那一刻；动效关了照响
      if (wins) keySound({ by });
      else dropSound({ kind: "gomoku", by, doubt: next.drop?.doubt ?? null, cell: next.last });
      // 指点局里你这一手是好棋：落定那一刻圆相圈住、字漂起来
      if (next.good === next.last) goodMark(A, { cell: next.last, at: motion() === "normal" ? 300 : 140 });
    }
    // 大错被拦（指点局）：「确定吗？」出来那一下景深；小笺收起就停
    const bk = next.block ? `${next.block.cell}:${next.moves}` : "";
    if (bk !== blockKey) {
      blockKey = bk;
      if (blockFx?.live()) blockFx.end();
      blockFx = next.block ? blockFocus(A, next.block) : null;
      if (next.block) blockSound();
    }
    // 准备落子：悬停挂在哪一点（两步落子 / 指导里还没落的那颗也是它）
    handOn = hoverHold(A, hoverKey, handOf(next));
    if (frame) cancelAnimationFrame(frame);
    paint();
  }

  /** 悬停在哪一格、什么颜色（空着才挂）。 */
  function handOf(s) {
    const n = spec.size;
    let cell = null;
    let color = s.ghost ?? 0;
    if ("hand" in s) cell = s.hand ?? null;
    else if (s.pending) {
      cell = s.pending.cell;
      color = s.pending.color;
    } else if (s.hover && s.ghost) cell = s.hover[1] * n + s.hover[0];
    if (cell !== null && (s.cells[cell] || !color)) cell = null;
    // 子一直拿在手上：下不了的地方（free：光标在画布上的位置）子跟着光标，换成「下不了」的样子
    const free = cell === null && color && s.free ? { x: s.free[0], y: s.free[1] } : null;
    return { cell, color, free, alpha: s.block && cell === s.block.cell ? 0.82 : 0.5 };
  }

  /** 效果层要的：格子在哪、按这块棋盘画子、哪些格子先不画。 */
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
    size: spec.size,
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

  /** 盘面这一层的 key：一样就不用重画底色、不用重算光。 */
  function sceneKey() {
    const lift = [...lifted.keys()].sort((a, b) => a - b).join(",");
    const hid = state.hidden ? [...state.hidden].sort((a, b) => a - b).join(",") : "";
    return ["gomoku", px, slipEdge(), dpr(), spec.size, themeKey(), colors.grid, colors.frame, colors.star, Array.prototype.join.call(state.cells, ""), lift, hid, state.small ? 1 : 0].join("|");
  }

  /** 盘面那一块（光照层的树影在这里淡一半）：格线外再半格，边上的子也在里面。 */
  function surfaceOf() {
    const { margin, step } = geometry();
    const a = Math.max(0, margin - step / 2);
    return { x: a, y: a, w: px - 2 * a, h: px - 2 * a };
  }

  /** 高度图、材质图：格线、星位刻进去一点，子是扁圆顶（web/feel-lighting.js reliefStone）。 */
  function reliefOf(list) {
    return (hg, mg, e, top) => {
      const keepG = g;
      const keepC = colors;
      const groove = e.hv(top - 0.35);
      colors = { ...colors, grid: groove, frame: groove, star: groove, frameGlow: "transparent" };
      g = hg;
      try {
        drawBoard({ coords: false });
      } finally {
        g = keepG;
        colors = keepC;
      }
      for (const s of list) reliefStone(hg, mg, e, top, s.x, s.y, s.r, s.color);
    };
  }

  /** 预热用（feel-hand.js 的 rehearseSoon）：棋盘中间那一点，黑白两色；光照层开着时画法不一样，分开预热。 */
  const warmSpec = () => (state && px ? { kind: "gomoku", cell: Math.floor((spec.size * spec.size) / 2), pieces: [1, 2], look: litFor(canvas) ? "lit" : "2d" } : null);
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

  /** pass：all 全画（没有光照层）；scene 只画盘面（线、星、石头、落着的子）；marks 只画记号。 */
  function paintPass(pass) {
    const S = pass !== "marks";
    const M = pass !== "scene";
    const now = performance.now();
    const n = spec.size;
    const { step } = geometry();
    if (pass !== "scene") g.clearRect(0, 0, px, px);
    if (pass === "all") surface();
    if (S) drawBoard({ coords: pass === "all" });
    if (pass === "marks") {
      haloOn = true;
      drawCoords();
      haloOn = false;
    }
    // 她的威胁点：淡朱的一点（指导里才给）
    for (const i of M ? (state.threats ?? []) : []) {
      if (state.cells[i]) continue;
      const [cx, cy] = xy(i);
      g.save();
      g.fillStyle = colors.vermilion;
      g.globalAlpha = 0.13;
      g.beginPath();
      g.arc(cx, cy, step * 0.43, 0, Math.PI * 2);
      g.fill();
      g.globalAlpha = 0.55;
      g.beginPath();
      g.arc(cx, cy, step * 0.09, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
    // 游历（web/journey/）：小盘时外面一圈盖一层（13 路）；石头（值 3）画成方的、不是子；淡掉的子（盲点、盲下）不画
    if (M && state.small) {
      const [ax, ay] = xy(0);
      const [bx, by] = xy(n * n - 1);
      g.save();
      g.fillStyle = colors.muted;
      g.globalAlpha = 0.28;
      const h = step * 0.5;
      g.beginPath();
      g.rect(ax - h, ay - h, bx - ax + 2 * h, by - ay + 2 * h);
      g.rect(ax + step * 0.5, ay + step * 0.5, bx - ax - step, by - ay - step);
      g.fill("evenodd");
      g.restore();
    }
    // 子
    let busy = false;
    for (let i = 0; i < (S ? state.cells.length : 0); i++) {
      const c = state.cells[i];
      if (!c) continue;
      const [cx, cy] = xy(i);
      if (c === 3) {
        if (!state.small || !onEdge(i)) rock(cx, cy);
        continue;
      }
      if (state.hidden?.has(i) || lifted.has(i)) continue;
      stone(cx, cy, c);
    }
    if (!M) return;
    // 连成的那一串。对弈、指点、复盘（dots，设计 §6「不画连五的线」）：五颗子各一点——你连成的朱点、她的墨点，
    // 底下垫一圈纸色（压在黑子上也看得清）；残局、游历还是一条金线从一头描到另一头，五颗子各一圈光
    if (state.line && state.line.length && state.dots) {
      g.save();
      const ink = state.lineBy === "her" ? colors.text : colors.vermilion;
      for (const i of state.line) {
        if (lifted.has(i)) continue;
        const [cx, cy] = xy(i);
        if (state.numbers) {
          // 标着手数：不压数字，圈一圈
          g.strokeStyle = ink;
          g.lineWidth = Math.max(1.2, step * 0.07);
          g.beginPath();
          g.arc(cx, cy, step * 0.5, 0, Math.PI * 2);
          g.stroke();
          continue;
        }
        const r = Math.max(2.4, step * 0.12);
        g.fillStyle = colors.winUnder;
        g.beginPath();
        g.arc(cx, cy, r + Math.max(1, step * 0.04), 0, Math.PI * 2);
        g.fill();
        g.fillStyle = ink;
        g.beginPath();
        g.arc(cx, cy, r, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();
    } else if (state.line && state.line.length) {
      const t = winAt ? Math.max(0, Math.min(1, (now - winAt) / WIN_MS)) : 1;
      if (t < 1) busy = true;
      const e = easeOut(t);
      const ends = [Math.min(...state.line), Math.max(...state.line)];
      const [ax, ay] = xy(ends[0]);
      const [bx, by] = xy(ends[1]);
      const tx = ax + (bx - ax) * e;
      const ty = ay + (by - ay) * e;
      g.save();
      g.lineCap = "round";
      // 标手数时不画穿过子的那一笔（会盖住数字），只圈五颗子
      if (state.numbers) {
        g.strokeStyle = colors.win;
        g.lineWidth = Math.max(1.2, step * 0.07);
        for (const i of state.line) {
          const [cx, cy] = xy(i);
          g.beginPath();
          g.arc(cx, cy, step * 0.5, 0, Math.PI * 2);
          g.stroke();
        }
        g.restore();
      } else {
        // 先垫一道暗线：金线压在骨白的子上也看得清
        g.strokeStyle = colors.winUnder;
        g.lineWidth = Math.max(4, step * 0.2);
        g.beginPath();
        g.moveTo(ax, ay);
        g.lineTo(tx, ty);
        g.stroke();
        g.shadowColor = colors.winGlow;
        g.shadowBlur = 10;
        g.strokeStyle = colors.win;
        g.lineWidth = Math.max(2, step * 0.11);
        g.beginPath();
        g.moveTo(ax, ay);
        g.lineTo(tx, ty);
        g.stroke();
        g.lineWidth = Math.max(1, step * 0.05);
        const lit = Math.ceil(state.line.length * e);
        const sorted = [...state.line].sort((p, q) => p - q);
        for (let k = 0; k < lit; k++) {
          const [cx, cy] = xy(sorted[k]);
          g.beginPath();
          g.arc(cx, cy, step * 0.5, 0, Math.PI * 2);
          g.stroke();
        }
        g.restore();
      }
    } else if (state.last !== undefined && state.last >= 0 && state.cells[state.last] && !lifted.has(state.last)) {
      // 最后一手：中间一点朱红（下完了有金线，就不再点）
      const [cx, cy] = xy(state.last);
      g.save();
      g.shadowColor = colors.mark;
      g.shadowBlur = 5;
      g.fillStyle = colors.mark;
      g.beginPath();
      g.arc(cx, cy, Math.max(2.2, step * 0.13), 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
    // 手数（看以前的局、复盘）：一格一格淡入淡出（web/num-fade.js；进复盘淡出来、退出淡掉）
    if (M) {
      /** @type {Map<number, string>} */
      const want = new Map();
      if (state.numbers && state.moveList) state.moveList.forEach((i, k) => want.set(i, String(k + 1)));
      const ms = still() ? 0 : motion() === "less" ? NUM_FADE_LESS_MS : NUM_FADE_MS;
      const nf = nums.step(now, want, (i) => !!state.cells[i] && !lifted.has(i), ms);
      if (nf.busy) busy = true;
      if (nf.list.length) {
        g.save();
        g.font = `${Math.max(8, Math.round(step * 0.4))}px ${NUM_FONT}`;
        g.textAlign = "center";
        g.textBaseline = "middle";
        for (const { cell, text, alpha } of nf.list) {
          const [cx, cy] = xy(cell);
          g.globalAlpha = alpha;
          // 黑子上白字、白子上黑字（照子的颜色，不照手数单双：淡掉的那颗也对）
          g.fillStyle = state.cells[cell] === 1 ? colors.whiteHi : colors.black;
          g.fillText(text, cx, cy + step * 0.02);
        }
        g.restore();
      }
    }
    // 复盘里标着好棋的那一手：石青圆相 + 「好棋」，静态画
    if (state.goodMark !== undefined && state.goodMark !== null && state.goodMark >= 0 && state.cells[state.goodMark]) {
      const [cx, cy] = xy(state.goodMark);
      drawGood(g, cx, cy, step, colors);
    }
    // 复盘里正在讲的那一手：一圈朱红
    if (state.ring !== undefined && state.ring !== null && state.ring !== state.goodMark && state.cells[state.ring]) {
      const [cx, cy] = xy(state.ring);
      g.save();
      g.strokeStyle = colors.vermilion;
      g.lineWidth = Math.max(1.6, step * 0.08);
      g.beginPath();
      g.arc(cx, cy, step * 0.56, 0, Math.PI * 2);
      g.stroke();
      g.restore();
    }
    // 再想一手：原来那一手淡淡摆着（不在 cells 里），朱笔划掉
    if (state.crossed && !state.cells[state.crossed.cell]) {
      const [cx, cy] = xy(state.crossed.cell);
      stone(cx, cy, state.crossed.color, { alpha: 0.32, shadow: false });
      strikeAt(cx, cy);
    }
    // 残局做错的那一手：子上一笔朱色斜划（起笔重、收笔轻，像批改划掉）
    if (state.strike !== undefined && state.strike !== null && state.cells[state.strike]) strikeAt(...xy(state.strike));
    function strikeAt(cx, cy) {
      const r = step * 0.7;
      g.save();
      g.strokeStyle = colors.vermilion;
      g.fillStyle = colors.vermilion;
      g.lineCap = "round";
      g.globalAlpha = 0.92;
      // 一笔由粗到细：几段越来越细的线叠出来
      const pts = 8;
      for (let k = 0; k < pts; k++) {
        const t0 = k / pts;
        const t1 = (k + 1) / pts;
        const at = (t) => [cx - r * 0.78 + r * 1.6 * t, cy - r * 0.62 + r * 1.2 * t + Math.sin(t * Math.PI) * r * 0.12];
        const [x0, y0] = at(t0);
        const [x1, y1] = at(t1);
        g.lineWidth = Math.max(1.6, step * (0.22 - 0.14 * t0));
        g.beginPath();
        g.moveTo(x0, y0);
        g.lineTo(x1, y1);
        g.stroke();
      }
      g.restore();
    }
    // 指导里还没落的那一颗：半透明，外面一圈朱红虚线
    if (state.pending) {
      const [cx, cy] = xy(state.pending.cell);
      if (!handOn) stone(cx, cy, state.pending.color, { alpha: 0.45, shadow: false });
      g.save();
      g.strokeStyle = colors.vermilion;
      g.lineWidth = 1.4;
      g.setLineDash([3, 3]);
      g.beginPath();
      g.arc(cx, cy, step * 0.45 + 3, 0, Math.PI * 2);
      g.stroke();
      g.restore();
    }
    // 推荐点：石青虚线圈；两个以上才标 1、2（复盘里盘上的子带手数，该下的那一点只一个圈，不和第 1 手撞号）
    const hintNums = (state.hints ?? []).length > 1 && !state.numbers;
    (state.hints ?? []).forEach((i, k) => {
      if (state.cells[i]) return;
      const [cx, cy] = xy(i);
      g.save();
      g.fillStyle = colors.hintGlow;
      g.strokeStyle = colors.hint;
      g.lineWidth = 1.5;
      g.setLineDash([3.5, 2.5]);
      g.beginPath();
      g.arc(cx, cy, step * 0.41, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      g.setLineDash([]);
      if (hintNums) {
        g.fillStyle = colors.hint;
        g.font = `600 ${Math.max(10, Math.round(step * 0.5))}px ${NUM_FONT}`;
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillText(String(k + 1), cx, cy + 0.5);
      }
      g.restore();
    });
    // 复盘里该下的（三种棋一个画法，web/should-mark.js）：半透明的子 + 石青虚线圈 + 右上角小号
    const should = (state.should ?? []).filter((m) => !state.cells[m.s]);
    for (const m of should) {
      const [cx, cy] = xy(m.s);
      stone(cx, cy, m.color, { alpha: SHOULD_ALPHA, shadow: false });
      drawShould(g, { x: cx, y: cy, step, n: m.n, count: should.length, hint: colors.hint, on: colors.whiteHi, font: NUM_FONT });
    }
    // 鼠标下的虚影（动效「关」时；别的时候是效果层上的呼吸悬停）
    if (state.hover && state.ghost && !handOn) {
      const [x, y] = state.hover;
      if (!state.cells[y * n + x]) {
        const [cx, cy] = at(x, y);
        stone(cx, cy, state.ghost, { alpha: 0.42, shadow: false });
      }
    }
    // 键盘光标：一圈淡光加四个角
    if (state.cursor) {
      const [cx, cy] = at(state.cursor[0], state.cursor[1]);
      const r = step * 0.56;
      const k = r * 0.5;
      g.save();
      g.fillStyle = colors.cursorGlow;
      g.beginPath();
      g.arc(cx, cy, r * 0.9, 0, Math.PI * 2);
      g.fill();
      g.shadowColor = colors.cursor;
      g.shadowBlur = 4;
      g.strokeStyle = colors.cursor;
      g.lineWidth = 2;
      g.lineCap = "square";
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

  /** 画布上的一点（CSS 像素，相对画布左上角）落在哪个交叉点；太远了回 null。 */
  function cellAt(x, y) {
    const { margin, step } = geometry();
    const gx = Math.round((x - margin) / step);
    const gy = Math.round((y - margin) / step);
    if (gx < 0 || gy < 0 || gx >= spec.size || gy >= spec.size) return null;
    const [cx, cy] = at(gx, gy);
    if (Math.hypot(cx - x, cy - y) > step * 0.55) return null;
    return [gx, gy];
  }

  /** 有动画在跑（给测试和截图看）。 */
  const animating = () => frame !== 0;

  /** 交叉点在画布上的位置（CSS 像素）和格距：给棋盘上的小笺定位。 */
  const pointOf = (i) => {
    const [x, y] = xy(i);
    return { x, y, step: geometry().step };
  };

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
    /**
     * 子一直拿在手上：只换光标在哪（画布 CSS 像素，可以在画布外；null 是不在桌上、收起），不重画棋盘。
     * 下不了的地方效果层上的子跟着光标走；能下的点照 draw 给的 hand / hover 吸附。
     */
    float(p) {
      if (!state || String(p) === String(state.free ?? null)) return;
      state = { ...state, free: p };
      const was = handOn;
      handOn = hoverHold(A, hoverKey, handOf(state));
      if (was !== handOn) paint();
    },
    cellAt,
    pointOf,
    /** 现在盘上的子（收子：开新局前抄一份）。 */
    cells: () => (state ? Array.from(state.cells) : []),
    /** 下完收子：cells（开新局前抄的那份）的子一颗颗飞回那一色现在的罐里（飞行层画；棋盘照新局面画）。新局摆好以后叫。 */
    sweep: (cells) => sweepStones(A, { cells }),
    lay: (cells) => layStones(A, { cells }),
    animating,
    /** 效果层正拿着的格子（测试看）。 */
    lifted: () => [...lifted.keys()],
    /** 在别的画布上按这块棋盘的格距画一颗子（效果层画抬起的子用）：x、y 是画布坐标，h 是高度。 */
    drawStone: drawOn,
    refreshColors: () => {
      colors = readColors();
      if (frame) cancelAnimationFrame(frame);
      paint();
    },
  };
}
