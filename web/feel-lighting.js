// 光照层（「L1」，设计 docs/board-games-lighting.md §2.1、§6；样子见 docs/board-games-ui.md「光照层」）。
//   三种棋放在同一处屋里同一张桌上：浅色主题老榆木桌、深色主题老红木桌（§5 第 5 条）；
//   盘是有厚度的一块，在桌上投影：浅色主题三种棋都是木棋墩，深色主题五子棋、象棋是纸面盘（纸裱在薄板上），围棋照旧木盘（第 7 条）。
//   光跟着电脑的钟走（L1 只有两种）：7–18 点是「晴天白天窗下」（窗子斜进来的光、窗格和窗外一棵树的影），别的时候是「夜里一处火光」
//   （画面左边：冷季一盆炭火、别的时候一盏油灯，右边暗下去；§2.6，web/feel-flame.js）。白天的颜色照样片原来的，不调（第 6 条）。
// 怎么画（照样片 docs/minigames/board-games/lighting/lighting.js）：
//   2D 画三张图——底色（不带影子和高光）、高度（灰度，255 = HMAX 像素）、材质（r 光泽、g 透光、b 不受光）——交给一个 WebGL 片元着色器
//   一次算光：法线、漫反射、沿光的方向在高度图上走 56 步的软阴影、12 个方向的接触影、Blinn 高光、白子透光；第二盏灯再走一遍阴影。
//   桌子、盘的底板（木纹 / 纸纹）、窗影这里画（按大小和主题缓存）；盘上的线、子由三个 board-view 画（litFor(canvas)：
//   begin(key) 给一张底色画布，再 commit({ relief }) 交高度和材质），记号（最后一手、提示、光标、坐标、虚影）照旧画在 #board 上，不受光。
// 规矩：
//   - 只在要算的时候算：局面（board-view 给的 key）、光（钟跨过 7 点、18 点）、主题、大小变了才算一次，不排 rAF；静着 0 帧。
//     钟用一个 setTimeout 等到下一个分界（不是轮询）；窗口藏起来再回来时对一下钟。
//   - 退路：拿不到 WebGL、是软件渲染（建 context 带 failIfMajorPerformanceCaveat，建不出来就当软件渲染；建出来了再看渲染器的名字，
//     SwiftShader、llvmpipe、基本显示驱动也算）、着色器编不过、context 丢了，
//     就是「2d」：board-view 照现在的画法全画在 #board 上（桌子、光都没有），只有影子的方向跟着场景的光（web/feel-light.js setSceneLight）。
//   - 效果层（抬起、悬着、碎块）不进高度图，照 2D 画；它们的影子方向也跟场景的光。
//   - 动效「关」、prefers-reduced-motion 和这一层无关（这一层本来就不动）。
// 坐标：光照画布 #lit 盖住整个 #wrap（棋盘那一栏，四边至少多 EXT 像素，棋盘一颤时边上不露底；左、右、下伸到整张桌面的边，见 edgesOf）；棋盘在里面的位置是 board（CSS 像素）。
//   样片的场景是 480 × 520、五子棋盘在 (40, 70) 边长 400：这里所有的光（灯的位置、窗影）都按「盘的左上角 + 边长 / 400」换算过来，
//   所以不管窗口多大，光落在盘上的样子和静帧一样。

import { setSceneLight } from "./feel-light.js";
import { rand, rgba } from "./feel-material.js";
import { createAnimClock } from "./anim-clock.js";
import { DRIFT, GLASS_DOWN, SWAY, driftAt, driftMotes, rainSlides, rng, slideAt, slidesOf, swayAt, swayOf, windOf } from "./feel-drift.js";
import { onMotion } from "./motion.js";
import { FLAME, flameAt, flameDrift, flameIn, flameOf, flickerAll } from "./feel-flame.js";
import { birdsAt, birdsKey, birdsWeather, nextGap, paintBirds, planVisit } from "./feel-birds.js";
import { woodSlab, woodTable } from "./feel-wood.js";

/** 样片里盘的位置和边长（换算用）。 */
const REF = Object.freeze({ x: 40, y: 70, s: 400, W: 480, H: 520 });
/** 光照画布比 #wrap 四边各多几像素。 */
export const EXT = 4;

/**
 * 光照画布四边比 #wrap 多出多少（CSS 像素）：至少 EXT；左、右、下一直伸到整张桌面（.card）的边，
 * 窗口边上的棋罐、棋盒照旧被窗口边切掉，不在 #wrap 的边（.main 的内边距）上提前切出一道硬边。
 */
export function edgesOf(wrap) {
  const card = wrap?.closest?.(".card");
  if (!card || !wrap.getBoundingClientRect) return { l: EXT, t: EXT, r: EXT, b: EXT };
  const w = wrap.getBoundingClientRect();
  const out = (v) => Math.max(EXT, Math.ceil(v));
  // 固定画面（web/stage.js）：卡片只是中间那块安全区，桌面铺到整个窗口，四边都伸到窗口边
  if (wrap.ownerDocument?.documentElement?.dataset.stage === "fixed") {
    const win = wrap.ownerDocument.defaultView;
    // 入场收走后整桌往右滑回原位（main.js onStage）：滑的那一截先往右多铺上
    const slide = Number(wrap.dataset?.slide) || 0;
    return { l: out(w.left), t: out(w.top), r: out((win?.innerWidth ?? w.right) - w.right + slide), b: out((win?.innerHeight ?? w.bottom) - w.bottom) };
  }
  const c = card.getBoundingClientRect();
  return { l: out(w.left - c.left), t: EXT, r: out(c.right - w.right), b: out(c.bottom - w.bottom) };
}

/**
 * 光照画布这一次量到的几何和上一次比（resize 用）：
 * "same"：什么都没变（镜头退开、滑完再排一次时常这样），不用重算；
 * "moved"：棋盘只挪了位置（画布多画的一截、棋盘在画布里的位置变了，棋盘大小、像素比没变）——光是按棋盘算的，
 *   打过光的小图、坐标字读回的边带照用；
 * "changed"：别的。
 * @param {null | Record<"W"|"H"|"lx"|"ly"|"bx"|"by"|"bw"|"bh"|"dpr", number>} prev
 * @param {Record<"W"|"H"|"lx"|"ly"|"bx"|"by"|"bw"|"bh"|"dpr", number>} next
 */
export function geoChange(prev, next) {
  if (!prev) return "changed";
  if (GEO_KEYS.every((k) => prev[k] === next[k])) return "same";
  return prev.bw === next.bw && prev.bh === next.bh && prev.dpr === next.dpr ? "moved" : "changed";
}
const GEO_KEYS = /** @type {const} */ (["W", "H", "lx", "ly", "bx", "by", "bw", "bh", "dpr"]);

/**
 * 四边多画多少：want 是这一次要的（edgesOf 加上滑的那一截）。窗口大小没变时只往大里长、不缩回去——
 * 缩回去要重建 WebGL 画布，主线程得等显卡把排着的活做完。
 * @param {{ l: number, t: number, r: number, b: number }} prev @param {{ l: number, t: number, r: number, b: number }} want @param {boolean} sameWindow
 */
export function growExt(prev, want, sameWindow) {
  if (!sameWindow) return { ...want };
  return { l: Math.max(prev.l, want.l), t: Math.max(prev.t, want.t), r: Math.max(prev.r, want.r), b: Math.max(prev.b, want.b) };
}

/**
 * 桌面木纹贴图挂在 #wrap 上（不挂在光照画布、也不挂在棋盘上）：#wrap 加四边（edgesOf 的 e0）再各留一圈余量，
 * 棋盘滑、画布多画一截时还是同一张贴图（缓存里有），光照画布只取其中一块。磨损在窗口正中的下沿。
 * ww、wh：#wrap 的大小；ext：光照画布这一次的四边。回贴图大小 w、h，画布左上角在贴图里的 ox、oy，磨损中心 hand。
 * @param {number} ww @param {number} wh @param {{ l: number, t: number, r: number, b: number }} e0 @param {{ l: number, t: number, r: number, b: number }} ext
 */
export function tableFrame(ww, wh, e0, ext) {
  const pad = { l: ext.l - e0.l, t: ext.t - e0.t, r: ext.r - e0.r, b: ext.b - e0.b };
  const step = (v) => Math.ceil(Math.max(0, v) / TABLE_MARGIN.step) * TABLE_MARGIN.step;
  const mx = Math.max(step(ww * TABLE_MARGIN.x), step(Math.max(pad.l, pad.r)));
  const my = Math.max(step(wh * TABLE_MARGIN.y), step(Math.max(pad.t, pad.b)));
  const w = Math.round(ww + e0.l + e0.r + 2 * mx);
  const h = Math.round(wh + e0.t + e0.b + 2 * my);
  return { w, h, ox: mx - pad.l, oy: my - pad.t, hand: { x: Math.round(e0.l + mx + ww / 2), y: h - my } };
}
/** 木纹贴图在 #wrap 四边外多留的余量（宽、高的几成；按 step 取整，余量够不着滑的那一截时照那一截加大）。 */
export const TABLE_MARGIN = Object.freeze({ x: 0.3, y: 0.15, step: 64 });

/**
 * 浮尘撒在哪（纯函数）：在以棋盘为准的一块（左右各两个盘宽、上下各一个盘高）里按种子撒 n 次，每次固定取 per 个随机数，
 * 回落在画布里（0…W、0…H）的那几次：{ i（第几次）, x, y（画布坐标）, u（这一次余下的随机数） }。
 * 棋盘挪了、画布多画了一截，同一次撒下的还在棋盘的同一处，所以开局那一下浮尘不会整片换地方。
 * @param {{ bx: number, by: number, bw: number, bh: number, W: number, H: number }} box @param {number} n @param {number} seed @param {number} [per]
 */
export function moteSpots(box, n, seed, per = 3) {
  const R = rng(seed);
  const fx = box.bx - 2 * box.bw;
  const fy = box.by - box.bh;
  const fw = 5 * box.bw;
  const fh = 3 * box.bh;
  const out = [];
  for (let i = 0; i < n; i++) {
    const x = fx + R() * fw;
    const y = fy + R() * fh;
    const u = [];
    for (let k = 2; k < per; k++) u.push(R());
    if (x >= 0 && y >= 0 && x <= box.W && y <= box.H) out.push({ i, x, y, u });
  }
  return out;
}
/** moteSpots 那一块有多大（CSS 像素²），浮尘按密度算颗数用。 */
export const moteArea = (box) => 15 * box.bw * box.bh;

/**
 * 会飘的浮尘在哪儿安家（纯函数）：在以棋盘为准的一块（窗口大致看得到的那么大）里按种子试 tries 次，
 * 每次固定取四个随机数（位置两个、挑不挑、排名），照得到（bright）的越亮越容易挑上；挑上的按排名留前 n 个（DRIFT.max，粒子总数有上限）。
 * 回 { i（第几次，给每颗定自己的周期、相位）, x, y（画布坐标）, b }。棋盘挪了位置，留下来的还在棋盘的同一处；
 * 画布多画了一截时，新照得到的那一块里排名靠前的会顶掉几颗（只多一次：窗口大小不变时画布只长不缩）。
 * @param {(x: number, y: number) => number} bright @param {{ bx: number, by: number, bw: number, bh: number }} box
 */
export function moteHomes(bright, box, n = DRIFT.max, seed = 7, tries = 1500) {
  const R = rng(seed);
  const hx = box.bx - 0.75 * box.bw;
  const hy = box.by - 0.2 * box.bh;
  const hw = 2.5 * box.bw;
  const hh = 1.45 * box.bh;
  const picked = [];
  for (let i = 0; i < tries; i++) {
    const x = hx + R() * hw;
    const y = hy + R() * hh;
    const u = R();
    const rank = R();
    const b = bright(x, y);
    if (b > 0.08 && u < b) picked.push({ i, x, y, b, rank });
  }
  return picked
    .sort((p, q) => p.rank - q.rank)
    .slice(0, n)
    .map(({ i, x, y, b }) => ({ i, x, y, b }));
}
/** 最多按几倍像素算（2 倍以上看不出区别，白费）。 */
const DPR_MAX = 2;
/** 窗影按几分之一的像素画（本来就糊）。 */
const GOBO_SCALE = 0.25;
/**
 * 精度：fine 是产品（Cirra 里就是它）；low 只给测试、截图（地址带 ?litq=low）：阴影 12 步（每步走远一点，影子长短差不多）、
 * 接触影 4 个方向、光照画布按一半分辨率算再放大、效果层的小图 1 倍像素。软件渲染下省得多，样子粗一点。
 */
export const QUALITY = Object.freeze({
  fine: Object.freeze({ name: "fine", steps: 56, stepMul: 1, dirs: 12, res: 1, sprite: 2 }),
  low: Object.freeze({ name: "low", steps: 12, stepMul: 56 / 12, dirs: 4, res: 0.5, sprite: 1 }),
});

/** 效果层的子打过光的小图最多留几张（一张约 0.1–0.4 MB）。 */
export const SPRITE_MAX = 60;
/** 小图按位置缓存：棋盘坐标每 SPRITE_CELL 像素一格。 */
export const SPRITE_CELL = 6;
/** 一颗一颗要的子缺这一格时，借几格以内的（litSprites 的 near）。 */
export const NEAR_CELLS = 6;
/**
 * 不等显卡的读回（createGl 的 readAsync）：隔 ms 毫秒看一眼显卡做完没有、最多看 max 次（再没好就直接取）；
 * 做完了还要等动静停下（ready）才取，最多再看 calm 次（取的那一下要和显卡进程打个来回，它正忙着画动画时一等几十毫秒）。
 */
export const ASYNC_POLL = Object.freeze({ ms: 8, max: 25, calm: 200 });
/** 读回、预热等动静停了以后再多等这么久（毫秒，约两帧）：开局滑完、镜头退开那一下显卡还在收尾。 */
export const CALM_MS = 34;
/** 棋盘坐标 at 落在哪一格（小图缓存的 key 用）。 */
export const spriteCell = (/** @type {number[]} */ at) => [Math.round(at[0] / SPRITE_CELL), Math.round(at[1] / SPRITE_CELL)];

/** 白天是几点到几点（[from, to)，按电脑的钟）。 */
export const DAY = Object.freeze({ from: 7, to: 18 });

/** 这一刻是白天还是夜里。 @param {Date} d */
export function timeOf(d) {
  const h = d.getHours();
  return h >= DAY.from && h < DAY.to ? "day" : "night";
}

/** 离下一个分界（7 点、18 点）还有多少毫秒（多给 1 秒，免得刚好卡在边上）。 @param {Date} d */
export function untilSwitch(d) {
  const t = new Date(d.getTime());
  const h = d.getHours();
  const next = h < DAY.from ? DAY.from : h < DAY.to ? DAY.to : DAY.from + 24;
  t.setHours(next, 0, 1, 0);
  return Math.max(1000, t.getTime() - d.getTime());
}

/**
 * 夜里那一处火（§2.6）：pos 是样片坐标里的位置和高度，col 颜色，amb 屋里的底光，range 照多远（样片像素），expo 曝光，
 * spec 桌面、子的高光留几成（深色的红木桌近火处反光太亮，压下去）。浅色、深色各一份：深色主题的桌、盘都暗，火挪远一点、抬高一点、
 * 照得更开，底光也多给一点，不然盘面太暗。
 */
const FIRES = {
  brazier: {
    light: { pos: [-30, 400, 60], col: [5.2, 2.5, 0.85], amb: [0.03, 0.028, 0.03], range: 300, soft: 0.3, expo: 1.45, spec: 1 },
    dark: { pos: [-50, 360, 95], col: [4.4, 2.1, 0.74], amb: [0.1, 0.085, 0.075], range: 440, soft: 0.3, expo: 2.1, spec: 0.15 },
  },
  oil: {
    light: { pos: [-10, 150, 95], col: [3.6, 2.35, 1.0], amb: [0.03, 0.028, 0.03], range: 320, soft: 0.22, expo: 1.45, spec: 1 },
    dark: { pos: [-10, 150, 95], col: [3.6, 2.35, 1.0], amb: [0.075, 0.068, 0.065], range: 380, soft: 0.22, expo: 1.9, spec: 0.3 },
  },
};

/**
 * 场景的光（纯函数，给着色器和测试）：time 白天 / 夜里，dark 深色主题；k 是「盘边长 / 400」，o 是盘左上角在光照画布里的位置，
 * W、H 是光照画布的大小（CSS 像素）；flame 是夜里点的哪种火（brazier 炭火、oil 油灯，flameOf）。白天的数照样片的定稿（scene3，第 6 条：不调）。
 */
export function lightOf(time, dark, { k = 1, o = [REF.x, REF.y], W = REF.W, H = REF.H, flame = "oil" } = {}) {
  const at = (x, y, z) => [o[0] + (x - REF.x) * k, o[1] + (y - REF.y) * k, z * k];
  if (time === "day") {
    return {
      time,
      dir: [-0.62, -0.5, 0.62],
      col: [2.3, 2.15, 1.9],
      amb: dark ? [0.4, 0.44, 0.5] : [0.36, 0.4, 0.46],
      soft: 0.035,
      expo: dark ? 1.5 : 1.25,
      grade: [1, 0.99, 0.96],
      vig: 0.35,
      gobo: "tree",
    };
  }
  const kind = flame === "brazier" ? "brazier" : "oil";
  const f = FIRES[kind][dark ? "dark" : "light"];
  return {
    time: "night",
    flame: kind,
    light: at(f.pos[0], f.pos[1], f.pos[2]),
    col: [...f.col],
    amb: [...f.amb],
    range: f.range * k,
    soft: f.soft,
    expo: f.expo,
    spec: f.spec,
    grade: [1.04, 0.97, 0.88],
    vig: 0.9,
    gobo: null,
    W,
    H,
  };
}

/**
 * 影子往哪边落（给 web/feel-light.js；棋盘画布坐标）：白天是窗光的反方向（处处一样），夜里从火光到这一点。
 * cfg 是 lightOf 的结果，b 是棋盘在光照画布里的左上角。
 */
export function shadowFn(cfg, b = [0, 0]) {
  if (cfg.dir) {
    const d = [-cfg.dir[0], -cfg.dir[1]];
    return () => d;
  }
  const L = cfg.light;
  return (x, y) => [x + b[0] - L[0], y + b[1] - L[1]];
}

// ——「L2」时间和天气（设计 §2.2，样子见 docs/board-games-lighting.md §5） ——

/** 光影这一项设置：跟着时间和天气（默认）· 只跟主题（一直是晴天白天）· 关（以前的平光，不走光照层）。 */
export const LIGHTINGS = Object.freeze(["live", "theme", "off"]);
export const isLighting = (v) => LIGHTINGS.includes(v);

/** 黄昏分几档（太阳每走 1°、钟每走 5 分钟换一档；一档换一次光，交叉淡变）。 */
export const PHASE_STEPS = 12;
/** 太阳高度：高于 DUSK_HI 是白天，低于 DUSK_LO 是夜里，中间是黄昏（度）。 */
export const DUSK_HI = 6;
export const DUSK_LO = -6;
/** 没设城市时按钟：7 点、18 点前后各半小时过渡（分钟）。 */
export const CLOCK_EASE = 30;
/** 天气、昼夜变了交叉淡变多久（毫秒）。 */
export const FADE_MS = 2000;
/** 平时的浮尘（「L4」）：每平方像素几颗、最多撒几次（moteSpots 那一块里）、整体多淡。 */
export const MOTES_DENSITY = 0.00067;
export const MOTES_MAX = 4800;
export const MOTES_ALPHA = 0.65;
/** 雷雨的闪电隔多久一次、一次多长（亮—暗—再亮一下—慢慢退）。 */
export const FLASH = Object.freeze({ min: 20_000, max: 60_000, ms: 800 });

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const quant = (v) => Math.round(clamp01(v) * PHASE_STEPS) / PHASE_STEPS;
const lerp = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const smooth = (t) => t * t * (3 - 2 * t);

/**
 * 太阳高度（度）：date 那一刻、在纬度 lat、经度 lon（东经为正）那里。天文年历的简化公式，误差零点几度，够分白天黄昏。
 * @param {Date} date
 */
export function sunAltitude(date, lat, lon) {
  const r = Math.PI / 180;
  const d = date.getTime() / 86_400_000 - 10_957.5; // 离 2000-01-01 12:00 UTC 多少天
  const g = (357.529 + 0.98560028 * d) * r;
  const q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * r;
  const e = (23.439 - 0.00000036 * d) * r;
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const gmst = (18.697374558 + 24.06570982441908 * d) * 15; // 度
  const ha = (gmst + lon) * r - ra;
  const la = lat * r;
  return Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(ha)) / r;
}

/** 城市有没有能用的经纬度（{ lat, lon }，度）。 */
export const hasPlace = (p) => !!p && Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180;

/**
 * 这一刻离夜里有多近：0 白天、1 夜里，中间是黄昏（按 PHASE_STEPS 档取整）。有城市按太阳高度（6° 以上白天、−6° 以下夜里）；
 * 没有按电脑的钟（7 点、18 点前后各半小时过渡）。
 * @param {Date} date
 */
export function phaseOf(date, place = null) {
  if (hasPlace(place)) return quant((DUSK_HI - sunAltitude(date, place.lat, place.lon)) / (DUSK_HI - DUSK_LO));
  const m = date.getHours() * 60 + date.getMinutes() + date.getSeconds() / 60;
  const morning = (DAY.from * 60 + CLOCK_EASE - m) / (2 * CLOCK_EASE); // 6:30 是 1、7:30 是 0
  const evening = (m - (DAY.to * 60 - CLOCK_EASE)) / (2 * CLOCK_EASE); // 17:30 是 0、18:30 是 1
  return quant(m < 12 * 60 ? morning : evening);
}

/** phase 叫什么：白天、黄昏、夜里。 */
export const timeOfPhase = (ph) => (ph <= 0 ? "day" : ph >= 1 ? "night" : "dusk");

/**
 * 离光下一次变（phase 换一档）还有多少毫秒：一分钟一分钟往后看，最多看一天；看不到（极昼、极夜）就 6 小时后再看。
 * 多给 1 秒，免得刚好卡在边上。
 * @param {Date} date
 */
export function untilChange(date, place = null) {
  const now = phaseOf(date, place);
  const t0 = date.getTime();
  const first = 60_000 - (t0 % 60_000);
  for (let i = 0; i < 24 * 60; i++) {
    const t = t0 + first + i * 60_000;
    if (phaseOf(new Date(t), place) !== now) return t - t0 + 1000;
  }
  return 6 * 3600_000;
}

/**
 * Cirra 给的天气种类（PluginWeatherKind）→ 窗光是哪一种：clear 晴；cloudy、fog 阴；drizzle、rain 雨；
 * storm 雷雨（再暗一档，偶尔一闪）；snow 雪（偏冷偏亮、窗格积雪）。没给天气权限、拿不到、不认得的都当晴。
 */
export function weatherOf(kind) {
  switch (kind) {
    case "cloudy":
    case "fog":
      return "cloudy";
    case "drizzle":
    case "rain":
      return "rain";
    case "storm":
      return "storm";
    case "snow":
      return "snow";
    default:
      return "clear";
  }
}

/**
 * 现在是什么光：setting 是光影那一项设置，place 是城市的经纬度（没有 null），kind 是天气种类（没有 null）。
 * 回 { phase, weather }；「只跟主题」一直是晴天白天；「关」回 null（不走光照层）。
 */
export function skyOf({ date, place = null, kind = null, setting = "live" }) {
  if (setting === "off") return null;
  if (setting === "theme") return { phase: 0, weather: "clear" };
  return { phase: phaseOf(date, place), weather: weatherOf(kind) };
}

/** 各种天气的窗光（白天，phase 0）：数照 L2 静帧（样片 lighting.js 的 scene3，那一版）。 */
function windowBase(weather, dark) {
  switch (weather) {
    case "cloudy":
      return { dir: [-0.5, -0.42, 0.85], col: [1.3, 1.34, 1.4], amb: dark ? [0.4, 0.43, 0.49] : [0.4, 0.44, 0.5], soft: 0.2, expo: dark ? 1.4 : 1.3, grade: [0.96, 0.97, 1.0], vig: 0.45 };
    case "snow":
      return { dir: [-0.5, -0.42, 0.85], col: [1.45, 1.55, 1.72], amb: dark ? [0.46, 0.5, 0.58] : [0.46, 0.51, 0.6], soft: 0.2, expo: dark ? 1.5 : 1.38, grade: [0.95, 0.98, 1.03], vig: 0.45 };
    case "rain":
      return { dir: [-0.5, -0.42, 0.8], col: [1.5, 1.55, 1.66], amb: dark ? [0.36, 0.39, 0.45] : [0.36, 0.4, 0.47], soft: 0.12, expo: dark ? 1.35 : 1.3, grade: [0.93, 0.96, 1.0], vig: 0.5 };
    case "storm":
      return { dir: [-0.5, -0.42, 0.8], col: [1.02, 1.07, 1.18], amb: dark ? [0.27, 0.3, 0.36] : [0.28, 0.32, 0.39], soft: 0.14, expo: dark ? 1.35 : 1.3, grade: [0.9, 0.94, 1.0], vig: 0.72 };
    case "flash":
      // 闪电亮起那一下：冷白、强，树影一下子清楚
      return { dir: [-0.5, -0.42, 0.8], col: [4.2, 4.5, 5.2], amb: dark ? [0.42, 0.45, 0.55] : [0.42, 0.46, 0.56], soft: 0.04, expo: dark ? 1.35 : 1.3, grade: [0.94, 0.97, 1.03], vig: 0.45 };
    default: {
      const { time: _t, gobo: _g, ...day } = lightOf("day", dark);
      return day;
    }
  }
}

/** 不画窗影的那一份（静着时）。 */
export const noGobo = (c) => (c && c.gobo ? { ...c, gobo: null } : c);

/** 各种天气的窗影怎么画（paintGoboTree 的选项）。 */
export function goboOptsOf(weather) {
  switch (weather) {
    case "cloudy":
      return { soft: 4, floor: 120, leaf: 105 };
    case "snow":
      return { soft: 4, floor: 125, leaf: 110, snow: true };
    case "rain":
      return { soft: 2.2, floor: 95, leaf: 85, rain: 1 };
    case "storm":
      return { soft: 2.6, floor: 95, leaf: 85, rain: 1 };
    case "flash":
      return { soft: 1.2, floor: 80, leaf: 70, rain: 0.6 };
    default:
      return { soft: 1, floor: 70, leaf: 60 };
  }
}

/** 黄昏的琥珀色（§5 第 4 条）。 */
export const DUSK_AMBER = Object.freeze([2.7, 1.45, 0.55]);

/**
 * 窗光（某种天气、离夜里 s）：s 越大窗光越暖、越低、越暗（晴天、雪天按琥珀色走；阴、雨只略暖，云把晚霞挡掉了大半）。
 * 纯函数；回的是 lightOf 那样的一份（带 gobo、goboOpts）。
 */
export function windowLight(weather, s, dark) {
  const B = windowBase(weather, dark);
  const sunny = weather === "clear" || weather === "snow";
  const warm = sunny ? DUSK_AMBER : B.col.map((v, i) => v * [1.15, 0.92, 0.7][i]);
  const g = goboOptsOf(weather);
  const out = {
    ...B,
    time: "day",
    weather,
    dir: lerp(B.dir, [-0.8, -0.38, 0.28], s),
    col: lerp(B.col, warm, Math.min(1, s * 1.6)).map((v) => v * (1 - 0.55 * s)),
    amb: lerp(B.amb, dark ? [0.26, 0.27, 0.36] : [0.24, 0.25, 0.34], s),
    grade: lerp(B.grade, [1.03, 0.97, 0.9], s * (sunny ? 1 : 0.5)),
    vig: B.vig + 0.35 * s,
    gobo: "tree",
    goboOpts: { ...g, soft: g.soft + s },
  };
  return out;
}

/**
 * 夜里窗外的天（游历的天气要的：以前夜里只有灯，雪夜、雷雨夜和晴夜一个样）：一份很暗、偏冷的窗光（雪地反光、
 * 远处的天光），窗影照那种天气画（窗格积雪、雨痕）；和灯按 NIGHT_MIX（灯占几成）混，雪夜窗光占多一点，别的灯是主光。
 * 晴夜不加（只有灯，照以前）。
 * flash 是夜里闪电亮起那一下。
 */
const NIGHT_SKY = {
  cloudy: { col: [0.55, 0.58, 0.68], mix: 0.7 },
  snow: { col: [1.65, 1.9, 2.45], mix: 0.4 },
  rain: { col: [0.8, 0.98, 1.38], mix: 0.52 },
  storm: { col: [0.3, 0.37, 0.6], mix: 0.6 },
  flash: { col: [3.6, 3.9, 4.6], mix: 0.3 },
};
/** 夜里灯占几成（lightsOf 的 mix；窗光占 1 − mix）：给测试、调数。 */
export const NIGHT_MIX = Object.freeze(Object.fromEntries(Object.entries(NIGHT_SKY).map(([k, v]) => [k, v.mix])));
export function nightWindow(weather, dark) {
  const n = NIGHT_SKY[weather];
  if (!n) return null;
  const B = windowBase(weather === "flash" ? "flash" : weather, dark);
  const g = goboOptsOf(weather);
  return {
    ...B,
    time: "moon",
    weather,
    dir: [-0.78, -0.4, 0.38],
    col: n.col,
    amb: dark ? [0.2, 0.23, 0.32] : [0.18, 0.21, 0.3],
    grade: [0.92, 0.97, 1.07],
    vig: Math.max(B.vig, 0.7),
    gobo: "tree",
    goboOpts: { ...g, soft: g.soft + 0.3 },
  };
}

/**
 * 一种光要算几次、怎么混（纯函数，给着色器和测试）：白天只算窗光；夜里一处火光（阴、雨、雷雨、雪的夜里再混一点冷的窗光，
 * nightWindow）；黄昏两样都算、按 smoothstep(phase) 混（灯慢慢亮起来）。回 { a, b, mix }：画面 = mix(a, b, mix)；b 为 null 时只有 a。
 */
export function lightsOf(sky, dark, opts = {}) {
  const night = lightOf("night", dark, opts);
  if (!sky) return { a: night, b: null, mix: 0 };
  if (sky.phase >= 1) {
    const w = nightWindow(sky.weather, dark);
    return w ? { a: w, b: night, mix: NIGHT_SKY[sky.weather].mix } : { a: night, b: null, mix: 0 };
  }
  const a = windowLight(sky.weather, sky.phase, dark);
  if (sky.phase <= 0) return { a, b: null, mix: 0 };
  return { a: { ...a, time: "dusk" }, b: night, mix: smooth(sky.phase) };
}

/** 下一次闪电隔多久（毫秒，FLASH.min…FLASH.max）。rnd：0–1 的随机数。 */
export const flashDelay = (rnd = Math.random()) => FLASH.min + clamp01(rnd) * (FLASH.max - FLASH.min);

// —— 小工具（和样片同一套） ——
function hash2(x, y, seed) {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x, y, seed = 1) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, seed);
  const b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed);
  const d = hash2(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, seed = 1, oct = 5) {
  let s = 0;
  let a = 0.5;
  let f = 1;
  for (let i = 0; i < oct; i++) {
    s += a * vnoise(x * f, y * f, seed + i * 17);
    f *= 2.03;
    a *= 0.5;
  }
  return s;
}

/** 木头（桌面、木棋墩）：底色 + 宽的明暗带 + 一条条按噪声弯的细纹。 */
export function woodRect(g, x, y, w, h, base, grain, seed, { alpha = 0.22, angle = 0.04, scale = 1, hi = "#fff3dc" } = {}) {
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  g.fillStyle = base;
  g.fillRect(x, y, w, h);
  const R = rand(seed);
  g.translate(x + w / 2, y + h / 2);
  g.rotate(angle);
  const span = Math.hypot(w, h);
  for (let i = 0; i < 26; i++) {
    const yy = -span / 2 + (i + R()) * (span / 26);
    g.globalAlpha = 0.05 + R() * 0.06;
    g.fillStyle = R() < 0.5 ? grain : hi;
    g.fillRect(-span / 2, yy, span, 3 + R() * 10 * scale);
  }
  g.lineWidth = 0.7 * scale;
  g.strokeStyle = grain;
  const lines = Math.round(90 * Math.max(1, span / 640));
  for (let i = 0; i < lines; i++) {
    const y0 = -span / 2 + R() * span;
    g.globalAlpha = Math.min(1, alpha * (0.3 + R() * 0.7));
    g.beginPath();
    for (let xx = -span / 2; xx <= span / 2; xx += 6) {
      const yy = y0 + (fbm(xx * 0.008, y0 * 0.02, seed) - 0.5) * 18 * scale;
      if (xx === -span / 2) g.moveTo(xx, yy);
      else g.lineTo(xx, yy);
    }
    g.stroke();
  }
  g.restore();
}

/** 纸面（深色主题五子棋、象棋的盘）：底色 + 短纤维。 */
export function paperRect(g, x, y, w, h, base, fiber, seed) {
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  g.fillStyle = base;
  g.fillRect(x, y, w, h);
  const R = rand(seed + 101);
  g.strokeStyle = fiber;
  g.lineCap = "round";
  const n = Math.round(160 * Math.max(1, (w * h) / 160000));
  for (let i = 0; i < n; i++) {
    const px = x + R() * w;
    const py = y + R() * h;
    const a = R() * 6.3;
    const l = 4 + R() * 10;
    g.globalAlpha = 0.08 + R() * 0.12;
    g.lineWidth = 0.5 + R() * 0.5;
    g.beginPath();
    g.moveTo(px, py);
    g.quadraticCurveTo(px + Math.cos(a) * l * 0.5 + (R() - 0.5) * 3, py + Math.sin(a) * l * 0.5 + (R() - 0.5) * 3, px + Math.cos(a) * l, py + Math.sin(a) * l);
    g.stroke();
  }
  g.restore();
}

/** 窗外那棵树的两根枝（样片坐标）：[根 x, 根 y, 朝向（弧度）, 粗, 长]。 */
const TRUNKS = Object.freeze([
  Object.freeze([REF.W + 30, 10, 2.6, 9, 130]),
  Object.freeze([REF.W + 20, 240, 2.95, 7, 110]),
]);

/**
 * 窗框的右沿在样片坐标里的 x（窗格那张图：窗 60…490 × 30…500，先 translate(-40, -30) 再 transform(1, 0.12, 0.38, 1)）。
 * 窗框是斜的，越往下越靠右。
 */
export function windowRightAt(y) {
  return 490 - 40 + 0.38 * (y - (0.12 * 490 - 30));
}

/**
 * 一根枝的主干从哪儿起（样片坐标）：从枝的根 (x, y) 顺着朝向 a 往回退，退到窗框右沿外、画布右边外（right = 画布右边的样片 x），
 * 再多退 margin（树影是糊的，糊开的那一圈也不能露在画面里）。
 */
export function trunkRoot(x, y, a, right = REF.W, margin = 40) {
  const ux = -Math.cos(a);
  const uy = -Math.sin(a);
  if (!(ux > 0.05)) return [x, y];
  let t = 0;
  for (let i = 0; i < 4; i++) {
    const yy = y + uy * t;
    const need = Math.max(right, windowRightAt(yy)) + margin;
    t = Math.max(t, (need - x) / ux);
  }
  return [x + ux * t, y + uy * t];
}

/** 盘面上的树影留几成（淡一半；桌面、盘边照旧，窗格影不动）。 */
export const TREE_ON_BOARD = 0.5;

/**
 * 窗外的树枝在窗影里多糊（blur 的半径，× 样片像素）。鸟另有 BIRD_BLUR（飞着的也照那个糊：它动得慢，一帧里挪不了几个像素，不另加拖影）。
 */
export const BRANCH_BLUR = 1.6;

/**
 * 落在枝上的鸟（feel-birds.js）多糊、盘面上留几成。和树枝一样糊（1.6）时，盘面上的树影淡了一半、鸟边缘锐利，比枝清楚一截；
 * 鸟本身只有一小块，再淡一点（照实际大小看）就认不出了。所以只让它糊得比枝多一点，盘面上不淡（1：birdFadeOf 不算遮罩）。飞着的也一样。
 */
export const BIRD_BLUR = 2.0;
export const BIRD_ON_BOARD = 1;

/**
 * 窗外一棵树（白天的窗影，白 = 照到）：样片的 goboTree，按「样片坐标 → 光照画布」换算（S = 每样片像素多少画布像素，
 * ox、oy = 样片原点在画布上的位置，画布像素）。filter 的模糊不跟着变换走，所以按 S 乘上去。
 * calm：{ x, y, w, h, keep?, feather? }（画布像素）盘面那一块，树影只留 keep（默认 TREE_ON_BOARD）。
 */
export function paintGoboTree(g, cw, ch, S, ox, oy, { soft = 1, floor = 70, leaf = 60, snow = false, calm = null, parts = null } = {}) {
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = `rgb(${floor},${floor},${floor})`;
  g.fillRect(0, 0, cw, ch);
  g.setTransform(S, 0, 0, S, ox, oy);
  g.save();
  g.translate(-40, -30);
  g.transform(1, 0.12, 0.38, 1, 0, 0);
  g.filter = `blur(${3 * soft * S}px)`;
  g.fillStyle = "#fff";
  g.fillRect(60, 30, 430, 470);
  g.fillStyle = "rgb(60,60,60)";
  for (let k = 0; k <= 2; k++) g.fillRect(60 + k * 214, 30, 9, 470);
  g.fillRect(60, 30 + 235, 430, 9);
  if (snow) {
    // 下雪（§5 第 2 条 B）：窗格下沿积了一道雪，挡掉每格底下一溜光（中间厚、两头薄）
    const R2 = rand(77);
    g.fillStyle = "rgb(90,90,90)";
    for (const y0 of [30 + 235, 30 + 470]) {
      for (let x = 60; x < 490; x += 4) {
        const hh = 6 + Math.sin(((x - 60) / 430) * Math.PI) * 8 + R2() * 3;
        g.fillRect(x, y0 - hh, 4.5, hh);
      }
    }
  }
  g.restore();
  const R = rand(123);
  const split = !!parts && typeof document !== "undefined";
  if (split) {
    // 摇的时候要（packGobo）：只有窗格的那一张，和下面单独一层的树
    parts.base = document.createElement("canvas");
    parts.base.width = cw;
    parts.base.height = ch;
    parts.base.getContext("2d").drawImage(g.canvas, 0, 0);
  }
  // 盘面上淡一半：树另画一层，盘面那一块挖掉一半（边上糊开一点），再贴回来；窗格不动
  const layer = (calm || split) && typeof document !== "undefined" ? document.createElement("canvas") : null;
  const outer = g;
  if (layer) {
    layer.width = cw;
    layer.height = ch;
    g = layer.getContext("2d");
    g.setTransform(S, 0, 0, S, ox, oy);
  }
  g.save();
  g.filter = `blur(${BRANCH_BLUR * soft * S}px)`;
  g.strokeStyle = `rgba(${leaf},${leaf},${leaf},.9)`;
  g.lineCap = "round";
  // 鸟能落的地方（parts.perches，样片坐标）：中间两层枝上各取三处（主干太粗、梢上全是叶子）
  const perches = split ? (parts.perches = []) : null;
  const branch = (x, y, a, len, w, depth) => {
    const x2 = x + Math.cos(a) * len;
    const y2 = y + Math.sin(a) * len;
    g.lineWidth = w;
    g.beginPath();
    g.moveTo(x, y);
    const cx = (x + x2) / 2 + (R() - 0.5) * len * 0.3;
    const cy = (y + y2) / 2 + (R() - 0.5) * len * 0.3;
    if (perches && (depth === 1 || depth === 2))
      for (const t of [0.35, 0.6, 0.8]) {
        const u = 1 - t;
        perches.push({ x: u * u * x + 2 * u * t * cx + t * t * x2, y: u * u * y + 2 * u * t * cy + t * t * y2 });
      }
    g.quadraticCurveTo(cx, cy, x2, y2);
    g.stroke();
    if (depth > 0) {
      branch(x2, y2, a + 0.35 + R() * 0.35, len * 0.7, w * 0.62, depth - 1);
      branch(x2, y2, a - 0.35 - R() * 0.35, len * 0.7, w * 0.62, depth - 1);
    } else {
      g.save();
      g.filter = `blur(${2.2 * soft * S}px)`;
      g.fillStyle = `rgba(${leaf},${leaf},${leaf},.82)`;
      for (let k = 0; k < 16; k++) {
        const lx = x2 + (R() - 0.5) * 46;
        const ly = y2 + (R() - 0.5) * 34;
        g.save();
        g.translate(lx, ly);
        g.rotate(R() * 6.3);
        g.beginPath();
        g.ellipse(0, 0, 7 + R() * 5, 3.5 + R() * 2, 0, 0, Math.PI * 2);
        g.fill();
        g.restore();
      }
      g.restore();
    }
  };
  // 两根枝各从一段主干上长出来：主干顺着枝的方向往回（往右）一直伸到画布外、窗框外，
  // 不管光照画布往右伸多宽（edgesOf），枝的根都不会在窗光里露出一个断头。主干不用 R()（后面的枝叶照旧）。
  for (const [x, y, a, w] of TRUNKS) {
    const [sx, sy] = trunkRoot(x, y, a, (cw - ox) / S);
    g.lineWidth = w * 1.25;
    g.beginPath();
    g.moveTo(sx, sy);
    g.quadraticCurveTo((sx + x) / 2, (sy + y) / 2 - 6, x, y);
    g.stroke();
  }
  for (const [x, y, a, w, len] of TRUNKS) branch(x, y, a, len, w, 3);
  g.restore();
  if (layer) {
    g.setTransform(1, 0, 0, 1, 0, 0);
    if (calm) {
      g.globalCompositeOperation = "destination-out";
      g.filter = `blur(${Math.max(1, calm.feather ?? 2)}px)`;
      g.fillStyle = `rgba(0,0,0,${1 - (calm.keep ?? TREE_ON_BOARD)})`;
      g.fillRect(calm.x, calm.y, calm.w, calm.h);
    }
    if (split) {
      parts.tree = layer;
      parts.leaf = leaf;
    }
    g = outer;
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(layer, 0, 0);
    g.restore();
  }
  g.restore();
}

/**
 * 摇树影用的窗影（一张图三个通道）：r = 平时的窗影（paintGoboTree 画出来的那张，不摇时就用它），g = 只有窗格（没有树、雨滴），
 * b = 树那一层盖住多少（不透明度）。树那一层是一个灰（leaf）画的，所以 r ≈ g × (1 − b) + leaf × b；
 * 着色器摇的时候按位移重取 b，r 加上 (g − leaf) × (b − b')，不摇（位移 0）时就是 r 原样。
 * full：paintGoboTree 画好的画布；parts：它的 parts（base、tree）。回一张新画布（不透明）。
 */
/**
 * 盘面那一块要把鸟挖掉多少（一张 w × h 的 0–255，和 paintGoboTree 挖树影一样糊边）。窗影换了才算一次，
 * 鸟每动一下拼窗影时（packGobo）直接乘，不再画。calm 是 paintGoboTree 的那个；不在盘面、没有 calm 回 null。
 */
export function birdFadeOf(w, h, calm, keep = BIRD_ON_BOARD) {
  if (!calm || keep >= 1 || typeof document === "undefined") return null;
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  const g = cv.getContext("2d", { willReadFrequently: true });
  g.filter = `blur(${Math.max(1, calm.feather ?? 2)}px)`;
  g.fillStyle = `rgba(0,0,0,${1 - keep})`;
  g.fillRect(calm.x, calm.y, calm.w, calm.h);
  const d = g.getImageData(0, 0, w, h).data;
  const out = new Uint8ClampedArray(w * h);
  for (let i = 0; i < out.length; i++) out[i] = d[i * 4 + 3];
  return out;
}

export function packGobo(full, parts, birds = null, into = null, { over = null, rect = null } = {}) {
  const w = full.width;
  const h = full.height;
  const px = (c) => c.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, w, h).data;
  // 读回来的几张留着（鸟每动一下都要重拼，树、窗格不用再读）
  const cache = parts ? (parts.px ??= { F: px(full), B: parts.base ? px(parts.base) : null, T: parts.tree ? px(parts.tree) : null }) : { F: px(full), B: null, T: null };
  const F = cache.F;
  const B = cache.B ?? F;
  const T = cache.T;
  // 鸟（birds：一张同样大的画布，只看不透明度）：盖在树和窗格上面，算进「树那一层」（摇的时候跟着枝动），r 照「一个灰盖上去」算。
  // parts.birdFade（每个像素挖掉多少，0–255；盘面那一块，birdFadeOf 算好留着）：鸟的不透明度再乘上剩下的
  const fade = birds ? parts?.birdFade : null;
  const leaf = parts?.leaf ?? 60;
  const out = into ?? document.createElement("canvas");
  // rect：只重拼这一块（[x, y, w, h]，画布像素；雨滴滑那一小块）。out 得是上一次拼好的、一样大的那张
  let [rx, ry, rw, rh] = rect && out.width === w && out.height === h ? rect : [0, 0, w, h];
  rx = Math.max(0, Math.floor(rx));
  ry = Math.max(0, Math.floor(ry));
  rw = Math.min(w - rx, Math.ceil(rw));
  rh = Math.min(h - ry, Math.ceil(rh));
  if (out.width !== w || out.height !== h) {
    out.width = w;
    out.height = h;
  }
  if (rw <= 0 || rh <= 0) return out;
  const part = (c) => c.getContext("2d", { willReadFrequently: true }).getImageData(rx, ry, rw, rh).data;
  // over：拿它代替整张窗影的 r（雨滴滑的时候：原来那张上再叠上滑着的雨滴）
  const O = over ? part(over) : null;
  const A = birds ? part(birds) : null;
  const og = out.getContext("2d");
  const img = og.createImageData(rw, rh);
  const D = img.data;
  for (let yy = 0; yy < rh; yy++)
    for (let xx = 0; xx < rw; xx++) {
      const i = (yy * rw + xx) * 4;
      const j = ((ry + yy) * w + rx + xx) * 4;
      const f = O ? O[i] : F[j];
      const t = T ? T[j + 3] : 0;
      if (A && A[i + 3]) {
        const a = (A[i + 3] / 255) * (fade ? 1 - fade[(ry + yy) * w + rx + xx] / 255 : 1);
        D[i] = f * (1 - a) + leaf * a;
        D[i + 2] = 255 - (255 - t) * (1 - a);
      } else {
        D[i] = f;
        D[i + 2] = t;
      }
      D[i + 1] = B[j];
      D[i + 3] = 255;
    }
  og.putImageData(img, rx, ry);
  return out;
}

// —— 记号的字 ——

/**
 * 光照层开着时坐标字底下的光会变（窗影、灯照不到的角），字和盘面的对比度跟着变：给字垫一圈晕（颜色和字相反，深字垫浅晕、浅字垫深晕），
 * 像地图上的地名。ink 是字的颜色；回晕的颜色。
 */
export function haloOf(ink) {
  const c = rgba(ink) ?? [0, 0, 0, 1];
  const lum = (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;
  return lum < 0.5 ? "rgb(250 244 230 / 0.32)" : "rgb(18 12 8 / 0.32)";
}

/** 同一个颜色、不透明（光照层开着时坐标字用：淡的坐标字压在明暗会变的盘面上不够清楚）。 */
export function solid(c) {
  const p = rgba(c);
  return p ? `rgb(${p[0]} ${p[1]} ${p[2]})` : c;
}

/** 相对亮度（WCAG）。 */
function relLum(c) {
  const f = (v) => {
    const u = v / 255;
    return u <= 0.03928 ? u / 12.92 : Math.pow((u + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
}
const contrast = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

/** 光照层上坐标字的两种墨：深（焦墨）、浅（骨白）。 */
export const LABEL_INK = Object.freeze({ dark: [35, 28, 22], light: [242, 234, 216] });

/**
 * 按底下实际的亮度挑墨（bg 是盘面上那一块算完光以后的颜色）：深墨、浅墨哪个对比度高用哪个；晕用另一个、很淡。
 * 回 { ink, halo }。
 */
export function inkOn(bg) {
  const l = relLum(bg);
  const dark = contrast(relLum(LABEL_INK.dark), l) >= contrast(relLum(LABEL_INK.light), l);
  const [a, b] = dark ? [LABEL_INK.dark, LABEL_INK.light] : [LABEL_INK.light, LABEL_INK.dark];
  return { ink: `rgb(${a.join(" ")})`, halo: `rgb(${b.join(" ")} / 0.32)` };
}

/**
 * 写一串字；halo 给了（光照层开着、记号那一层）就先描一圈很淡的晕。光照层算过光时，按字底下实际的亮度挑深墨还是浅墨
 * （夜里灯照不到的盘边很暗、灯下很亮，一种颜色顾不过来）。用当前的 font、textAlign、textBaseline、fillStyle。
 */
export function label(g, text, x, y, halo) {
  if (!halo) return void g.fillText(text, x, y);
  const fs = Number.parseFloat(/(\d+(?:\.\d+)?)px/.exec(g.font)?.[1] ?? "12");
  const bg = current?.colorAt?.(x, y, fs);
  const pick = bg ? inkOn(bg) : { ink: g.fillStyle, halo };
  g.save();
  g.strokeStyle = pick.halo;
  g.lineWidth = Math.max(1.5, fs * 0.2);
  g.lineJoin = "round";
  g.strokeText(text, x, y);
  g.fillStyle = pick.ink;
  g.fillText(text, x, y);
  g.restore();
}

// —— 高度、材质的编码 ——

/** 刻字有多深（像素，比盘面低）；槽里的底色（墨、填朱、点不了的浅刻）。 */
const CARVE_DEPTH = 1.6;
// 深色（夜里的木头本来就暗，墨色刻进去看不出）：槽里填淡粉，同刻字填白
const CARVE_TONE = {
  // 浅色主题白天：灯光下的木头是中间调，槽里的墨要够深（≥ 3:1）
  ink: "rgba(30, 17, 6, 0.96)",
  red: "rgba(172, 46, 26, 0.94)",
  off: "rgba(70, 52, 34, 0.2)",
  "ink-d": "rgba(232, 218, 194, 0.86)",
  "red-d": "rgba(228, 96, 66, 0.95)",
  "off-d": "rgba(200, 186, 164, 0.16)",
};

/** 高度、材质的颜色（board-view 画高度图、材质图用）。hmax：255 对应多少像素。 */
export function encoder(hmax) {
  return {
    hmax,
    /** 画过的最高处（像素）：着色器的阴影光线过了它就不用再走了。 */
    peak: 0,
    /** 高度 h（像素）→ 灰。 */
    hv(h) {
      if (h > this.peak) this.peak = Math.min(hmax, h);
      const v = Math.max(0, Math.min(255, Math.round((h / hmax) * 255)));
      return `rgb(${v},${v},${v})`;
    },
    /** 材质：光泽、透光、不受光（都是 0 … 1）。 */
    mv(gloss, sss = 0, unlit = 0) {
      return `rgb(${Math.round(gloss * 255)},${Math.round(sss * 255)},${Math.round(unlit * 255)})`;
    },
  };
}

/**
 * 子的底色（不带光影，光照层自己算）：黑子是哑光的石头（一点点颗粒），白子是蛤碁石（几道淡纹）；外圈照主题。c 是棋盘的颜色。
 * seed 定纹（按格子号给，每颗不一样、但同一局面画两次一样）。
 */
export function paintStoneAlbedo(g, x, y, r, color, c, seed = 1) {
  const R = rand(seed * 7919 + 17);
  g.save();
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.clip();
  if (color === 1) {
    g.fillStyle = c.black;
    g.fillRect(x - r, y - r, 2 * r, 2 * r);
    for (let k = 0; k < 40; k++) {
      g.globalAlpha = 0.06;
      g.fillStyle = R() < 0.5 ? "#000" : "#4a4440";
      g.fillRect(x - r + R() * 2 * r, y - r + R() * 2 * r, 1.2, 1.2);
    }
  } else {
    g.fillStyle = c.white;
    g.fillRect(x - r, y - r, 2 * r, 2 * r);
    const a = R() * Math.PI;
    g.translate(x, y);
    g.rotate(a);
    g.strokeStyle = "#c9bea8";
    g.lineWidth = 0.6;
    for (let k = -6; k <= 6; k++) {
      g.globalAlpha = 0.06 + R() * 0.05;
      g.beginPath();
      g.ellipse(0, k * r * 0.16 + r * 2.4, r * 3, r * 2.4, 0, Math.PI * 1.3, Math.PI * 1.7);
      g.stroke();
    }
  }
  g.restore();
}

/** 一颗五子棋、围棋子的高度和材质：扁的圆顶（像真的棋子，厚约直径的四成），黑子哑光、白子有光泽、透一点光。 */
export function reliefStone(hg, mg, e, top, x, y, r, color) {
  const dome = r * 0.78;
  const gr = hg.createRadialGradient(x, y, 0, x, y, r);
  for (const t of [0, 0.3, 0.5, 0.65, 0.78, 0.88, 0.95, 1]) gr.addColorStop(t, e.hv(top + 1.2 + dome * Math.pow(Math.max(0, 1 - t * t), 0.75)));
  hg.fillStyle = gr;
  hg.beginPath();
  hg.arc(x, y, r, 0, Math.PI * 2);
  hg.fill();
  mg.fillStyle = color === 1 ? e.mv(0.32, 0) : e.mv(0.62, 0.55);
  mg.beginPath();
  mg.arc(x, y, r, 0, Math.PI * 2);
  mg.fill();
}

/** 一颗象棋子的高度和材质：圆柱 + 倒角，里圈一道浅槽，字刻进去。text 不给（暗子）就只刻圈。 */
export function reliefPiece(hg, mg, e, top, x, y, r, text, font) {
  const ht = top + r * 0.62;
  const gr = hg.createRadialGradient(x, y, 0, x, y, r);
  gr.addColorStop(0, e.hv(ht));
  gr.addColorStop(0.8, e.hv(ht));
  gr.addColorStop(0.92, e.hv(ht - 1.4));
  gr.addColorStop(1, e.hv(ht - 3.6));
  hg.fillStyle = gr;
  hg.beginPath();
  hg.arc(x, y, r, 0, Math.PI * 2);
  hg.fill();
  hg.save();
  hg.strokeStyle = e.hv(ht - 0.7);
  hg.lineWidth = Math.max(1, r * 0.05);
  hg.beginPath();
  hg.arc(x, y, r * 0.8, 0, Math.PI * 2);
  hg.stroke();
  if (text) {
    hg.fillStyle = e.hv(ht - 1.3);
    hg.font = font;
    hg.textAlign = "center";
    hg.textBaseline = "middle";
    hg.fillText(text, x, y + r * 0.04);
  }
  hg.restore();
  mg.fillStyle = e.mv(0.5, 0.08);
  mg.beginPath();
  mg.arc(x, y, r, 0, Math.PI * 2);
  mg.fill();
}

// —— 着色器（照样片，加了 uK：所有长度跟着盘的大小换算；uHmax：高度的量程） ——
const VS = "attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}";
// uUnder、uMix：黄昏时先把夜里火光那一遍算进一张离屏贴图（uUnder，单元 7），再算窗光、按 uMix 混。
// uOrigin、uTex、uView：画的这一块左上角在光照画布上的位置、底色 / 高度 / 材质三张图有多大、画到多大的目标上
// （整张画布时是 0、uSize、uSize；效果层的一颗子是它那一小块）。
// uFrag：这一块画在目标的哪个像素上（效果层的子一批画进同一张图、各占一格时是那一格的左下角，别的时候 0）。
// Hn：算法线时取旁边的高度。法线按 ±e 的高度差算，桌面上（h0 不过 uFlat：桌面木纹起伏的振幅再多一点）离罐、杯、壶、香盒、竹简、
// 棋盘侧沿的轮廓 e 那么远的一圈，另一头正好落在轮廓那一个像素（画布抗锯齿的那一个）的半高上，算出一个不陡不缓的斜面，正对着半程向量，
// 反出一道细亮边（深色桌上最显眼）。旁边高出 uFlat 以上的是立在桌上的另一样东西，不是桌面自己翘起来：当作和这里一样高。影子、环境光遮蔽照旧按真高度算。
const FS = `precision highp float;
uniform sampler2D uAlb,uHgt,uMat,uGobo;
uniform vec2 uSize;uniform float uDpr,uHmax,uK,uCeil,uFlat;
uniform vec2 uOrigin,uTex,uView,uFrag;
uniform vec3 uLight;uniform float uDirectional;uniform vec3 uDir;
uniform vec3 uLightCol,uAmb;uniform float uRange,uSoft,uGoboOn,uExpo;
uniform vec3 uGrade;uniform float uVig;
uniform float uSteps,uStepMul,uDirs,uSpec;
uniform vec3 uLight2,uCol2;uniform float uRange2,uSoft2,uOn2;
uniform sampler2D uUnder;uniform float uMix;
uniform float uPass,uSwayOn,uLeaf;uniform vec3 uSway,uPh;uniform vec2 uRoot;uniform sampler2D uCache;
float Hh(vec2 p){return texture2D(uHgt,(p-uOrigin)/uTex).r*uHmax;}
float Hn(vec2 q,float h0){float h=Hh(q);return(h0<uFlat&&h-h0>uFlat)?h0:h;}
vec3 lin(vec3 c){return pow(c,vec3(2.2));}
float shadowAt(vec2 p,float h0,vec3 L,float soft){
  float sh=1.;float t=1.2*uK;
  for(int i=0;i<56;i++){
    if(float(i)>=uSteps)break;
    vec3 qq=vec3(p,h0+.25)+L*t;
    if(qq.z>uCeil||t>220.*uK)break;
    float hs=Hh(qq.xy);
    sh=min(sh,clamp(1.-(hs-qq.z)/(.5+t*soft),0.,1.));
    t+=max(.9*uK,t*.09)*uStepMul;
  }
  return sh*sh*(3.-2.*sh);
}
void main(){
  vec2 fc=gl_FragCoord.xy-uFrag;
  vec2 p=uOrigin+vec2(fc.x,uView.y*uDpr-fc.y)/uDpr;
  vec2 uv=(p-uOrigin)/uTex;
  vec3 alb=lin(texture2D(uAlb,uv).rgb);
  vec3 mat=texture2D(uMat,uv).rgb;
  float h0=Hh(p);
  float e=1.2*max(1.,uK);
  vec3 n=normalize(vec3(-(Hn(p+vec2(e,0.),h0)-Hn(p-vec2(e,0.),h0))/(2.*e),-(Hn(p+vec2(0.,e),h0)-Hn(p-vec2(0.,e),h0))/(2.*e),1.));
  vec3 Lv=uDirectional>.5?uDir*1000.:uLight-vec3(p,h0);
  float dist=length(Lv);vec3 L=Lv/dist;
  float nl=dot(n,L);
  float diff=max(nl,0.);
  vec3 L2v=uLight2-vec3(p,h0);float d2=length(L2v);vec3 L2=L2v/d2;
  float sh;float ao;float sh2=1.;
  if(uPass>1.5){vec4 cc=texture2D(uCache,gl_FragCoord.xy/(uView*uDpr));sh=cc.r;ao=cc.g;sh2=cc.b;}
  else{
    sh=shadowAt(p,h0,L,uSoft);
    float occ=0.;
    for(int i=0;i<12;i++){
      if(float(i)>=uDirs)break;
      float a=float(i)*6.2832/uDirs;
      vec2 o=vec2(cos(a),sin(a));
      occ+=clamp((Hh(p+o*3.5*uK)-h0)/(3.5*uK),0.,1.)*.6;
      occ+=clamp((Hh(p+o*9.*uK)-h0)/(9.*uK),0.,1.);
    }
    ao=1.-clamp(occ/uDirs,0.,1.)*.85;
    if(uOn2>.5)sh2=shadowAt(p,h0,L2,uSoft2);
  }
  if(uPass>.5&&uPass<1.5){gl_FragColor=vec4(sh,ao,sh2,1.);return;}
  float atten=uDirectional>.5?1.:1./(1.+pow(dist/uRange,2.));
  float gobo=1.;
  if(uGoboOn>.5){
    vec2 gp=p+L.xy/max(L.z,.2)*h0;vec4 gt=texture2D(uGobo,gp/uSize);gobo=gt.r;
    if(uSwayOn>.5){
      float lev=clamp((uRoot.x-gp.x)/uRoot.y,0.,1.);
      vec2 d=lev*vec2(uSway.x*sin(uPh.x+gp.y*uSway.z),uSway.y*(.7*sin(uPh.y+gp.x*uSway.z+1.1)+.3*sin(uPh.z+gp.y*uSway.z*1.7)));
      gobo=clamp(gt.r+(gt.g-uLeaf)*(gt.b-texture2D(uGobo,(gp+d)/uSize).b),0.,1.);
    }
  }
  vec3 direct=uLightCol*atten*sh*gobo;
  float wrap=max((nl+.45)/1.45,0.);
  vec3 dl=mix(vec3(diff),vec3(wrap)*vec3(1.,.82,.66),mat.g*.55);
  vec3 col=alb*(uAmb*ao+direct*dl);
  col+=alb*direct*mat.g*.18*vec3(1.,.75,.5)*(1.-diff)*wrap;
  vec3 V=vec3(0.,0.,1.);vec3 Hv=normalize(L+V);
  float g=mat.r;
  float sp=pow(max(dot(n,Hv),0.),mix(6.,120.,g*g))*(.04+g*.9)*diff;
  col+=direct*sp*(g>.25?1.:.3)*uSpec;
  if(uOn2>.5){
    float df2=max(dot(n,L2),0.);
    vec3 dr2=uCol2/(1.+pow(d2/uRange2,2.))*sh2;
    float sp2=pow(max(dot(n,normalize(L2+V)),0.),mix(6.,120.,g*g))*(.04+g*.9)*df2;
    col+=alb*dr2*df2+dr2*sp2*(g>.25?1.:.3);
  }
  col=1.-exp(-col*uExpo);
  col=pow(col,vec3(1./2.2))*uGrade;
  vec3 base=texture2D(uAlb,uv).rgb*uGrade;
  col=mix(col,base,mat.b);
  vec2 c=p/uSize-.5;col*=1.-uVig*dot(c,c)*1.6;
  if(uMix>0.)col=mix(col,texture2D(uUnder,gl_FragCoord.xy/(uView*uDpr)).rgb,uMix);
  gl_FragColor=vec4(col,1.);
}`;

/** 渲染器的名字像软件渲染（SwiftShader、llvmpipe、Windows 的基本显示驱动……）。 */
export const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render|\bwarp\b/i;

/** 这个 context 是不是软件渲染（看 WEBGL_debug_renderer_info；拿不到名字就当不是）。 */
export function isSoftware(gl) {
  try {
    const ext = gl.getExtension?.("WEBGL_debug_renderer_info");
    const name = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter?.(gl.RENDERER);
    return SOFTWARE.test(String(name ?? ""));
  } catch {
    return false;
  }
}

/**
 * 建一个 WebGL 画光的（拿不到、是软件渲染、编不过回 null）。allowSoftware：测试里用（软件渲染也照算）。
 * @param {HTMLCanvasElement} cv
 */
export function createGl(cv, { allowSoftware = false, quality = QUALITY.fine, timer = (f, ms) => setTimeout(f, ms), ready = () => true } = {}) {
  let gl = null;
  const attrs = { failIfMajorPerformanceCaveat: !allowSoftware, preserveDrawingBuffer: true, antialias: false, alpha: false, depth: false, stencil: false };
  // 有 WebGL2 用它（着色器照旧是 GLSL ES 1.00，画出来一样）：读回能不等显卡（readAsync）；没有退回 WebGL1
  for (const type of ["webgl2", "webgl"]) {
    try {
      gl = cv.getContext(type, attrs);
    } catch {
      gl = null;
    }
    if (gl) break;
  }
  if (!gl) return null;
  const gl2 = typeof gl.fenceSync === "function" && typeof gl.getBufferSubData === "function" && gl.PIXEL_PACK_BUFFER !== undefined;
  // 软件渲染：failIfMajorPerformanceCaveat 不一定拦得住（Chromium 开了 --enable-unsafe-swiftshader 时照样建出来），
  // 再看一眼渲染器的名字
  if (!allowSoftware && isSoftware(gl)) return null;
  const sh = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || "shader");
    return s;
  };
  let pr;
  try {
    pr = gl.createProgram();
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error("link");
  } catch {
    return null;
  }
  gl.useProgram(pr);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(pr, "a");
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  // 0 底色、1 高度、2 材质、3 窗影（整张画布）；4、5、6 是效果层的子那一小块的三张图（不覆盖整张的）
  const texs = [0, 1, 2, 3, 4, 5, 6].map((unit) => {
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
    return t;
  });
  const U = {};
  for (const n of ["uAlb", "uHgt", "uMat", "uGobo", "uSize", "uDpr", "uHmax", "uFlat", "uK", "uCeil", "uOrigin", "uTex", "uView", "uFrag", "uLight", "uDirectional", "uDir", "uLightCol", "uAmb", "uRange", "uSoft", "uGoboOn", "uExpo", "uGrade", "uVig", "uSteps", "uStepMul", "uDirs", "uSpec", "uLight2", "uCol2", "uRange2", "uSoft2", "uOn2", "uUnder", "uMix", "uPass", "uSwayOn", "uLeaf", "uSway", "uPh", "uRoot", "uCache"])
    U[n] = gl.getUniformLocation(pr, n);
  gl.uniform1i(U.uAlb, 0);
  gl.uniform1i(U.uHgt, 1);
  gl.uniform1i(U.uMat, 2);
  gl.uniform1i(U.uGobo, 3);
  // 单元 7：平时绑一张 1 × 1 的空图；黄昏的那一遍算完绑上「火光」那张（uUnder）。
  // 往离屏贴图上画的时候它不能同时绑在 7 上（会读写同一张），所以画之前先换回空图
  gl.uniform1i(U.uUnder, 7);
  gl.uniform1f(U.uMix, 0);
  const blank = gl.createTexture();
  const bindUnder = (t) => {
    gl.activeTexture(gl.TEXTURE7);
    gl.bindTexture(gl.TEXTURE_2D, t);
  };
  bindUnder(blank);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
  // 摇树影（uPass、uCache，单元 4）：整张画布的那几遍不用 4、5、6（那是效果层的子的），借单元 4 放「阴影、接触影」的缓存。
  // 算光时先把每一遍的阴影、接触影、第二盏灯的阴影写进一张贴图（uPass 1），摇的那几帧直接读它（uPass 2），
  // 不再走 56 步阴影和 12 个方向的接触影——一帧只剩取几张图、算漫反射，比整张重算省一个数量级。
  gl.uniform1i(U.uCache, 4);
  gl.uniform1f(U.uPass, 0);
  gl.uniform1f(U.uSwayOn, 0);
  /** 缓存：0 是黄昏「火光」那一遍，1 是窗光（或只有一遍时的那一遍）。 */
  const caches = [null, null];
  let cacheFbo = null;
  /** 摇到哪儿（setSway 给的，CSS 像素）；null 不摇。 */
  let sway = null;
  const bindCache = (t) => {
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, t);
  };
  function cacheTex(slot) {
    const w = gl.drawingBufferWidth;
    const h = gl.drawingBufferHeight;
    let c = caches[slot];
    if (!c) c = caches[slot] = { tex: gl.createTexture(), w: 0, h: 0 };
    if (c.w !== w || c.h !== h) {
      bindCache(c.tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      c.w = w;
      c.h = h;
    }
    return c.tex;
  }
  let under = null;
  let underTex = null;
  let underW = 0;
  let underH = 0;
  let fbo = null;
  let fboTex = null;
  let fboW = 0;
  let fboH = 0;
  /**
   * 从现在绑着的帧缓冲读一块（x、y、w、h 是像素，y 从下往上），读完 done(RGBA)；读不了（丢了 context）done(null)。
   * WebGL2：读进一个像素缓冲、插一道栅栏，隔几毫秒看一眼显卡做完没有，做完再取——主线程不用等显卡把排着的活做完。
   * 看了 ASYNC_POLL.max 次还没好就直接取（取的时候等）。没有 WebGL2：当场读、当场交。
   */
  function readAsync(/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ w, /** @type {number} */ h, /** @type {(px: Uint8Array | null) => void} */ done) {
    const n = w * h * 4;
    if (!gl2) {
      const px = new Uint8Array(n);
      gl.readPixels(x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
      done(px);
      return;
    }
    const g2 = /** @type {any} */ (gl);
    const pbo = g2.createBuffer();
    g2.bindBuffer(g2.PIXEL_PACK_BUFFER, pbo);
    g2.bufferData(g2.PIXEL_PACK_BUFFER, n, g2.STREAM_READ);
    g2.readPixels(x, y, w, h, g2.RGBA, g2.UNSIGNED_BYTE, 0);
    g2.bindBuffer(g2.PIXEL_PACK_BUFFER, null);
    const sync = g2.fenceSync(g2.SYNC_GPU_COMMANDS_COMPLETE, 0);
    g2.flush();
    let tries = 0;
    let calmTries = 0;
    const poll = () => {
      if (g2.isContextLost()) return done(null);
      const st = sync ? g2.clientWaitSync(sync, 0, 0) : g2.ALREADY_SIGNALED;
      if (st === g2.TIMEOUT_EXPIRED && ++tries < ASYNC_POLL.max) return void timer(poll, ASYNC_POLL.ms);
      if (st !== g2.TIMEOUT_EXPIRED && !ready() && ++calmTries < ASYNC_POLL.calm) return void timer(poll, ASYNC_POLL.ms);
      if (sync) g2.deleteSync(sync);
      const px = new Uint8Array(n);
      g2.bindBuffer(g2.PIXEL_PACK_BUFFER, pbo);
      g2.getBufferSubData(g2.PIXEL_PACK_BUFFER, 0, px);
      g2.bindBuffer(g2.PIXEL_PACK_BUFFER, null);
      g2.deleteBuffer(pbo);
      done(px);
    };
    timer(poll, ASYNC_POLL.ms);
  }
  return {
    gl,
    /** 换一张图（unit：0 底色、1 高度、2 材质、3 窗影）。 */
    upload(unit, src) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texs[unit]);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    },
    /** 画一次（piece：画效果层的一颗子那一小块，{ x, y, w, h } 是它在光照画布上的位置和大小，贴图用 4、5、6）。 */
    draw(cfg, { W, H, dpr, k, hmax, ceil = hmax, piece = null, mix = 0, pass = 0, slot = 1, flat = TABLE_FLAT }) {
      gl.uniform1f(U.uPass, piece ? 0 : pass);
      if (!piece && pass === 2) bindCache(caches[slot]?.tex ?? blank);
      const sw = !piece && pass !== 1 && sway && cfg.gobo ? sway : null;
      gl.uniform1f(U.uSwayOn, sw ? 1 : 0);
      if (sw) {
        gl.uniform3f(U.uSway, sw.x, sw.y, sw.f);
        gl.uniform3f(U.uPh, sw.ph[0], sw.ph[1], sw.ph[2]);
        gl.uniform2f(U.uRoot, sw.root, sw.span);
        gl.uniform1f(U.uLeaf, (cfg.goboOpts?.leaf ?? 60) / 255);
      }
      if (!piece) gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      gl.uniform1f(U.uMix, mix);
      gl.uniform2f(U.uSize, W, H);
      gl.uniform2f(U.uOrigin, piece ? piece.x : 0, piece ? piece.y : 0);
      gl.uniform2f(U.uTex, piece ? piece.w : W, piece ? piece.h : H);
      gl.uniform2f(U.uView, piece ? piece.w : W, piece ? piece.h : H);
      gl.uniform1i(U.uAlb, piece ? 4 : 0);
      gl.uniform1i(U.uHgt, piece ? 5 : 1);
      gl.uniform1i(U.uMat, piece ? 6 : 2);
      gl.uniform1f(U.uDpr, dpr);
      gl.uniform1f(U.uHmax, hmax);
      gl.uniform1f(U.uFlat, flat);
      gl.uniform1f(U.uK, k);
      gl.uniform1f(U.uCeil, ceil);
      gl.uniform1f(U.uSteps, quality.steps);
      gl.uniform1f(U.uStepMul, quality.stepMul);
      gl.uniform1f(U.uDirs, quality.dirs);
      gl.uniform3fv(U.uLight, cfg.light || [0, 0, 400]);
      gl.uniform1f(U.uDirectional, cfg.dir ? 1 : 0);
      const d = cfg.dir || [0, 0, 1];
      const dl = Math.hypot(d[0], d[1], d[2]);
      gl.uniform3f(U.uDir, d[0] / dl, d[1] / dl, d[2] / dl);
      gl.uniform3fv(U.uLightCol, cfg.col);
      gl.uniform3fv(U.uAmb, cfg.amb);
      gl.uniform1f(U.uRange, cfg.range || 400);
      gl.uniform1f(U.uSoft, cfg.soft ?? 0.05);
      gl.uniform1f(U.uGoboOn, cfg.gobo ? 1 : 0);
      gl.uniform1f(U.uExpo, cfg.expo ?? 1.4);
      gl.uniform3fv(U.uGrade, cfg.grade || [1, 1, 1]);
      gl.uniform1f(U.uVig, cfg.vig ?? 0.6);
      gl.uniform1f(U.uSpec, cfg.spec ?? 1);
      const l2 = cfg.light2;
      gl.uniform1f(U.uOn2, l2 ? 1 : 0);
      gl.uniform3fv(U.uLight2, l2?.pos || [0, 0, 100]);
      gl.uniform3fv(U.uCol2, l2?.col || [0, 0, 0]);
      gl.uniform1f(U.uRange2, l2?.range || 100);
      gl.uniform1f(U.uSoft2, l2?.soft ?? 0.2);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
    /**
     * 画整张画布，带黄昏的混：L = lightsOf() 的 { a, b, mix }。有 b 时先把 b 画进一张和画布一样大的离屏贴图，
     * 再画 a、按 mix 混上去；没有就只画 a。
     */
    drawLights(L, args, setGobo, cache = null) {
      const two = !!L.b && L.mix > 0;
      // cache「write」：先把这几遍的阴影、接触影写进缓存，再照常画（读缓存，省得再算一遍）；「read」：直接读上一次写的
      if (cache === "write") {
        for (const [slot, c] of two ? [[0, L.b], [1, L.a]] : [[1, L.a]]) {
          const t = cacheTex(slot);
          bindCache(blank);
          bindUnder(blank);
          if (!cacheFbo) cacheFbo = gl.createFramebuffer();
          gl.bindFramebuffer(gl.FRAMEBUFFER, cacheFbo);
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
          try {
            this.draw(c, { ...args, pass: 1 });
          } finally {
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          }
        }
      }
      const pass = cache ? 2 : 0;
      if (!two) {
        setGobo?.(L.a);
        this.draw(L.a, { ...args, pass, slot: 1 });
        return;
      }
      const w = gl.drawingBufferWidth;
      const h = gl.drawingBufferHeight;
      if (!under) {
        under = gl.createFramebuffer();
        underTex = gl.createTexture();
      }
      bindUnder(underTex);
      if (underW !== w || underH !== h) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        underW = w;
        underH = h;
      }
      bindUnder(blank);
      gl.bindFramebuffer(gl.FRAMEBUFFER, under);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, underTex, 0);
      try {
        setGobo?.(L.b);
        this.draw(L.b, { ...args, pass, slot: 0 });
      } finally {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      }
      bindUnder(underTex);
      setGobo?.(L.a);
      this.draw(L.a, { ...args, mix: L.mix, pass, slot: 1 });
      bindUnder(blank);
    },
    /**
     * 摇树影：{ x, y（摇幅）, ph（三个相位，0…2π，feel-drift.js 的 swayAt）, f（空间频率，弧度 / 像素）, root（树根的 x）, span（从根到「摇得最大」有多远）}，
     * 都是光照画布的 CSS 像素；null 不摇（和以前一模一样）。只影响整张画布的那几遍，效果层的子不摇。
     */
    setSway(v) {
      sway = v;
    },
    /**
     * 效果层的子：一批画到一张离屏的贴图上（不碰画布上的画面），各占一格，只读回一次。jobs：[{ w, h（像素）, draw() }]，
     * 按先后画（前一格换的贴图后一格还能接着用）。回每一格的 RGBA（行从下往上）。
     * 一次读回要等显卡把前面排的都画完（几毫秒），一颗一颗读时将军那一下拿起二三十颗子就卡几百毫秒，所以成批读。
     * done(pxs)：给了就读完交给它（有 WebGL2 时不等显卡、过几毫秒才交，这时回 null；没有当场读、当场交）。
     */
    offscreenMany(jobs, done = null) {
      if (!fbo) {
        fbo = gl.createFramebuffer();
        fboTex = gl.createTexture();
      }
      const cw = Math.max(...jobs.map((j) => j.w));
      const chh = Math.max(...jobs.map((j) => j.h));
      const cols = Math.ceil(Math.sqrt(jobs.length));
      const w = cw * cols;
      const h = chh * Math.ceil(jobs.length / cols);
      gl.activeTexture(gl.TEXTURE7);
      gl.bindTexture(gl.TEXTURE_2D, fboTex);
      // 只往大里换（每批大小不一样，来回重建贴图不值）
      if (fboW < w || fboH < h) {
        fboW = Math.max(fboW, w);
        fboH = Math.max(fboH, h);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, fboW, fboH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      }
      bindUnder(blank);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, fboTex, 0);
      const at = jobs.map((_, i) => [(i % cols) * cw, Math.floor(i / cols) * chh]);
      const split = (/** @type {Uint8Array} */ all) =>
        jobs.map((j, i) => {
          const out = new Uint8Array(j.w * j.h * 4);
          const [ox, oy] = at[i];
          for (let r = 0; r < j.h; r++) out.set(all.subarray(((oy + r) * w + ox) * 4, ((oy + r) * w + ox + j.w) * 4), r * j.w * 4);
          return out;
        });
      let all = null;
      try {
        jobs.forEach((j, i) => {
          gl.viewport(at[i][0], at[i][1], j.w, j.h);
          gl.uniform2f(U.uFrag, at[i][0], at[i][1]);
          j.draw();
        });
        // done 给了、有 WebGL2：读进缓冲、不等显卡，画完了再交回（readAsync）
        if (done && gl2) readAsync(0, 0, w, h, (px) => done(px ? split(px) : null));
        else {
          all = new Uint8Array(w * h * 4);
          gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, all);
        }
      } finally {
        gl.uniform2f(U.uFrag, 0, 0);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      }
      if (!all) return null;
      const out = split(all);
      done?.(out);
      return out;
    },
    /** 读回能不能不等显卡（WebGL2）：不能时 readAsync、offscreenMany 的 done 当场叫（照旧要等）。 */
    async: gl2,
    readAsync,
    /** 读一个像素（量时间时逼它真的画完；测试比两次结果）。 */
    pixel(x = 0, y = 0) {
      const px = new Uint8Array(4);
      gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      return px;
    },
    lost: () => gl.isContextLost(),
  };
}

/** 木纹、纸纹的起伏有多高（CSS 像素；web/feel-wood.js 的高度图 0…1 乘它）：深色红木桌打磨得平，起伏只有四分之一。 */
const WOOD_AMP = Object.freeze({ table: 1.1, tableDark: 0.25, slab: 0.7, paper: 0.3 });
/** 桌面算法线时，低于这么高（像素）算桌面、旁边高出这么多算立在桌上的东西（着色器的 Hn）：木纹起伏的振幅再多这一点。 */
const TABLE_FLAT = 0.15;

// —— 主题里读的（web/theme.css、go-theme.css、xiangqi-theme.css 的「光照层」一段） ——
function readScene(el) {
  const s = typeof getComputedStyle === "function" && el ? getComputedStyle(el) : null;
  const v = (name, d) => s?.getPropertyValue(name).trim() || d;
  const num = (name, d) => {
    const n = Number.parseFloat(v(name, ""));
    return Number.isFinite(n) ? n : d;
  };
  return {
    table: v("--lit-table", "#c9ad84"),
    tableGrain: v("--lit-table-grain", "rgb(104 72 40)"),
    tableAlpha: num("--lit-table-alpha", 0.2),
    slab: v("--lit-slab", "#d9b57b"),
    slabGrain: v("--lit-slab-grain", "rgb(130 86 40)"),
    slabKind: v("--lit-slab-kind", "wood"),
    // 木纹里亮的那几道带子：浅色木头用暖白；深色木头给一个只亮一点的（不然像划痕）
    slabHi: v("--lit-slab-hi", "#fff3dc"),
    slabH: num("--lit-slab-h", 14),
    // 木纹贴图用哪种木（web/feel-wood.js woodOf；不写按深浅色定）
    tableWood: v("--lit-table-wood", ""),
    slabWood: v("--lit-slab-wood", ""),
    // 平时的浮尘（「L4」）：象棋给 1（web/xiangqi-theme.css），五子棋、围棋没有
    motes: num("--lit-motes", 1) > 0,
    dark: typeof document !== "undefined" && document.documentElement.dataset.theme === "dark",
  };
}

let current = null;

/** main.js 建好以后挂上（单元测试里没有：board-view 照老样子画）。 */
export function useLighting(l) {
  current = l;
}

/**
 * 象棋硝烟（「L4」，web/feel-haze.js）问：现在的光。走光照层（显卡在算）时回 { sky, dark }（sky 见 lighting.sky()，
 * 光影「关」时是 null）；没有光照层、退回 2d（没显卡、软件渲染）时回 null——那时不起烟。
 */
export function sceneOf() {
  if (!current || !current.on()) return null;
  return { sky: current.sky(), dark: current.dark() };
}

/** board-view 问：这张画布现在走光照层吗（是的话回光照层，不是回 null）。 */
export function litFor(canvas) {
  return current && current.board === canvas && current.on() ? current : null;
}

/**
 * 建光照层。
 * @param {{ lit: HTMLCanvasElement, board: HTMLCanvasElement, stage: HTMLElement, wrap: HTMLElement,
 *   now?: () => Date, timer?: (f: () => void, ms: number) => any, clearTimer?: (id: any) => void, dpr?: () => number,
 *   allowSoftware?: boolean, gl?: boolean, onMode?: (mode: string) => void, onLight?: () => void, doc?: Document,
 *   setting?: string, motion?: () => string, random?: () => number, busy?: () => boolean, gap?: () => Promise<void> | null }} o
 *   onLight：算过一次光以后（微任务里）叫，让 board-view 重画记号那一层
 *   busy：效果层在播没有（闲时预热子的小图 warmSprites 让开）
 *   gap：开窗分段画木纹（warmWood）时，每段之间再等它一下
 *   setting：光影那一项设置（LIGHTINGS，默认 live）；motion：动效（normal / less / off，「关」时不淡变、不闪电）
 */
/**
 * 让出一段：排一个新任务。有 scheduler 用最高那一档（排在别的任务、预热前面，开窗不会被插队拖慢），没有用 MessageChannel；
 * 两样都不受定时器最短 4 毫秒和页面测试假时钟的影响。
 */
export const yieldTask = () =>
  new Promise((ok) => {
    const sch = /** @type {any} */ (globalThis).scheduler;
    if (typeof sch?.postTask === "function") return void sch.postTask(() => ok(undefined), { priority: "user-blocking" });
    const ch = new MessageChannel();
    ch.port1.onmessage = () => {
      ch.port1.close();
      ok(undefined);
    };
    ch.port2.postMessage(0);
  });

export function createLighting(o) {
  const { lit, board, stage, wrap } = o;
  const now = o.now ?? (() => new Date());
  const timer = o.timer ?? ((f, ms) => setTimeout(f, ms));
  const clearTimer = o.clearTimer ?? ((id) => clearTimeout(id));
  const dprOf = o.dpr ?? (() => Math.min(DPR_MAX, (typeof window !== "undefined" && window.devicePixelRatio) || 1));
  const make = (w, h) => {
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w));
    c.height = Math.max(1, Math.round(h));
    return c;
  };
  const quality = o.quality === "low" ? QUALITY.low : QUALITY.fine;
  let G = o.gl === false ? null : createGl(lit, { allowSoftware: !!o.allowSoftware, quality, timer, ready: () => rush() || !o.busy?.() });
  const motionOf = o.motion ?? (() => "normal");
  const rnd = o.random ?? Math.random;
  // 光影：设置、城市的经纬度、天气种类（Cirra 给的；没有是 null）→ 现在的光 sky（{ phase, weather }；「关」是 null）
  let setting = isLighting(o.setting) ? o.setting : "live";
  let place = null;
  let kind = null;
  // 调试页临时指定的光：{ phase, weather } 或 null（照实际）。只在内存里，不进设置、偏好；光影「关」时不管它
  /** @type {{ phase: number, weather: string } | null} */
  let forced = null;
  // 游历这一层的天（docs/board-games/gufeng-refs.md §5）：{ phase, weather } 或 null（不在游历里）。main.js 进层、出游历时给；
  // 只在光影「跟着时间和天气」时管用（「只跟主题」照旧晴天白天）。先后：调试指定的 > 游历这一层的 > 实际的
  /** @type {{ phase: number, weather: string } | null} */
  let journeySky = null;
  /** 游历这一层原来的天气种类（分小雨和雨、雾和阴；给「环境」环境声）。 */
  let journeyKind = null;
  /** 天上带的风（windOf 认得的才放进去；没有就不带 wind 这一项，和以前一样）。 */
  const withWind = (s, w) => {
    const v = windOf(w);
    return v === null ? s : { ...s, wind: v };
  };
  const skyNow = () => {
    if (setting === "off") return null;
    if (forced) return { ...forced };
    if (journeySky && setting === "live") return { ...journeySky };
    return skyOf({ date: now(), place, kind, setting });
  };
  // 「环境」环境声（web/ambient.js）和光同一个来源：光可能变了（钟、天气、城市、调试页指定、设置、暂停）叫一遍；闪电亮起那一下叫一遍
  /** @type {Set<() => void>} */
  const skyWatchers = new Set();
  /** @type {Set<() => void>} */
  const flashWatchers = new Set();
  const tell = (set) => {
    for (const f of set) {
      try {
        f();
      } catch {
        /* 听的那一边出错不能连累光 */
      }
    }
  };
  let sky = skyNow();
  const modeOf = () => (setting === "off" ? "off" : G ? "gl" : "2d");
  let mode = modeOf();
  let paused = false;
  /** 没人在跟前（web/ambient-idle.js：60 秒没操作、窗口失焦）：浮尘、树影、火光停在那一帧，一动又接着。 */
  let still = false;
  // 会动的那一层（见下面「会动的那一层」）：先在这里声明，构造时就可能 dropMotes()
  /** @type {HTMLCanvasElement | null} */
  let driftCv = null;
  let driftT = 0;
  let driftList = [];
  let driftDots = null;
  const driftStat = { ticks: 0, ms: 0, maxMs: 0, n: 0 };
  /** 会飘的浮尘的钟：按 now() 走，一回最多走一小步，卡过一下不追（web/anim-clock.js）。 */
  const driftClock = createAnimClock({ wall: () => now().getTime(), frameMs: 1000 / DRIFT.fps });
  let theme = readScene(board);
  let tick = 0;
  // 大小（CSS 像素）：光照画布 W × H，棋盘在里面的左上角 bx、by，边长 bs
  let W = 0;
  let H = 0;
  let bx = 0;
  let by = 0;
  let bw = 0;
  let bh = 0;
  let dpr = 1;
  // 画布：底色、高度、材质（光照画布那么大）；board-view 画底色的（棋盘那么大）；缓存的桌子、底板、窗影
  let ALB = null;
  let HGT = null;
  let MAT = null;
  let BA = null;
  let table = null;
  let slab = null;
  let gobo = null;
  let goboKey = "";
  /** board-view 上一次交来的局面（一样就不重画底色、不重算）。 */
  let sceneKey = "";
  let pending = "";
  let relief = null;
  /** @type {{ x: number, y: number, w: number, h: number } | null} */
  let surf = null;
  /** 桌上的摆件（web/feel-props.js）：棋罐、棋盒；位置是 #wrap 里的 CSS 像素，paint 是 feel-props 的 paintPropsLit。 */
  let props = [];
  /** 刻在盘边上的字（main.js 的 placeSlips 给：这一局的按钮）：{ ch, x, y, size, font, tone }，x、y 是字的中心，棋盘画布的 CSS 像素。 */
  let carve = [];
  let carveK = "";
  /** 光照画布四边比 #wrap 多出多少（resize 量的，edgesOf）。 */
  let ext = { l: EXT, t: EXT, r: EXT, b: EXT };
  /** 上一次 resize 量到的几何（geoChange 比的）和 #wrap 的大小、四边（木纹贴图挂在 #wrap 上，tableFrame）。 */
  let lastGeo = null;
  let frame = { ww: 0, wh: 0, e0: { l: EXT, t: EXT, r: EXT, b: EXT } };
  let propsK = "";
  let propsPaint = null;
  let ceil = 40;
  const stats = { renders: 0, renderMs: 0, composes: 0, composeMs: 0, sprites: 0, spriteReads: 0, gobos: 0 };
  /** 效果层的子打过光的小图（key → { cv, side }）；光、主题、大小变了清掉。 */
  const sprites = new Map();
  /** 每张小图的 { grp（同一样东西，借附近的用）, cx, cy（哪一格）, lk（哪种光） }，nearOf 用。 */
  const spriteMeta = new Map();
  /** 小图缓存作废一次加一（光变了、棋盘大小变了）：在路上的读回回来时对不上就扔掉。 */
  let spriteGen = 0;
  function dropSprites() {
    sprites.clear();
    spriteMeta.clear();
    spriteGen++;
  }
  /** 算完光的画面读回来的一份（坐标字挑墨用；算过光以后第一次要时才读，静着不读）。 */
  /** 读回来的几块（坐标字挑墨用）：盘的四条边带，用到才读；算过光以后清掉。 */
  const shots = new Map();
  let shotDirty = true;
  /**
   * 算过光以后边带先不清（docs/board-games-ui.md「落子不卡」）：落子那一下当场读回要等显卡把整张光算完（8–20 ms，
   * 碰上别的还更久），坐标字先照上一次读到的挑墨（stale），算完光 0.5 秒以后（落子的动画大多播完了）再等空闲（最多 0.3 秒）清掉、
   * 再叫一次 onLight 重画记号——那时显卡早闲了，读回只要一两毫秒。边带按棋盘记，棋盘只挪了位置也先照旧用；棋盘大小、像素比变了的（shotGeo 不一样）、还没读过的照旧当场读。
   */
  let shotStale = false;
  let shotGeo = "";
  let shotT = 0;
  const idleCb = typeof requestIdleCallback === "function" ? (f) => requestIdleCallback(f, { timeout: 300 }) : (f) => timer(f, 50);
  const later = (f) => timer(() => idleCb(f), 500);
  /**
   * 闲下来、动静停了（o.busy：效果层在播、开局棋盘在滑、镜头压着）再多等 CALM_MS 才做 f：读回、预热压在动画上，
   * 显卡正忙，主线程要等它把排着的活做完，那几帧就卡住。
   */
  function whenCalm(/** @type {() => void} */ f) {
    const go = () => {
      if (o.busy?.()) return void later(go);
      timer(() => (o.busy?.() ? later(go) : f()), CALM_MS);
    };
    later(go);
  }
  /** 读边带的那一次加一（算过一次光、边带作废）：在路上的读回回来时对不上就扔掉。 */
  let shotGen = 0;
  /** 边带（棋盘坐标 rect）现在在光照画布上的哪几个像素；读不了回 null。 */
  function shotBox(/** @type {number[]} */ rect) {
    const pw = Math.round(W * dpr);
    const ph = Math.round(H * dpr);
    const x0 = Math.max(0, Math.floor((bx + rect[0]) * dpr));
    const x1 = Math.min(pw, Math.ceil((bx + rect[0] + rect[2]) * dpr));
    const y0 = Math.max(0, Math.floor((by + rect[1]) * dpr));
    const y1 = Math.min(ph, Math.ceil((by + rect[1] + rect[3]) * dpr));
    if (x1 <= x0 || y1 <= y0) return null;
    // readPixels 的 y 从下往上
    return { x0, y0, bx, by, w: x1 - x0, h: y1 - y0, rect, ry: ph - y1 };
  }
  /**
   * 算过光以后换边带：有 WebGL2 时把用过的那几条一起不等显卡读回（readAsync），读好了换上、叫 onLight 重画记号；
   * 没有时照旧清掉，onLight 重画时当场读。
   */
  function refreshShots() {
    shotT = 0;
    if (!shotStale) return;
    if (!G?.async || mode !== "gl" || !sceneKey) {
      shotStale = false;
      shots.clear();
      if (mode === "gl" && sceneKey) o.onLight?.();
      return;
    }
    const gen = ++shotGen;
    const fresh = new Map();
    const todo = [...shots].map(([name, st]) => [name, shotBox(st.rect)]).filter(([, b]) => b);
    let left = todo.length;
    const finish = () => {
      if (gen !== shotGen) return;
      for (const [name, st] of fresh) shots.set(name, st);
      shotStale = false;
      if (mode === "gl" && sceneKey) o.onLight?.();
    };
    if (!left) return finish();
    for (const [name, b] of todo)
      G.readAsync(b.x0, b.ry, b.w, b.h, (px) => {
        if (px) fresh.set(name, { ...b, data: px });
        if (--left === 0) finish();
      });
  }
  let relit = false;
  const clock = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

  const k = () => (bw ? Math.min(bw, bh) / REF.s : 1);
  const hmax = () => Math.max(40, 40 * k());
  /** 夜里点哪种火：跟着真的日子（冷季炭火、别的时候油灯，和「窗外」的柴火声同一条，web/feel-flame.js 的 seasonOf）。 */
  const lightOpts = () => ({ k: k(), o: [bx, by], W, H, flame: flameOf(now(), place) });
  /** 静着：新局笺开着时棋盘是虚化的底，窗格、树影糊开像脏印，先不画（明暗、灯照旧）。 */
  let calm = false;
  const calmed = (L) => (calm ? { ...L, a: noGobo(L.a), b: L.b && noGobo(L.b) } : L);
  const cfg = () => calmed(lightsOf(sky, theme.dark, lightOpts()));
  /** 按 c（静着没有）那种光：预热开局以后才用得上的小图时，新局笺还开着（静着），要按收起以后的光算。 */
  const cfgAs = (c) => {
    const L = lightsOf(sky, theme.dark, lightOpts());
    return c ? { ...L, a: noGobo(L.a), b: L.b && noGobo(L.b) } : L;
  };

  /** 影子的方向跟着「占上风」的那盏光：黄昏混过一半以后跟灯。光影「关」时不转（以前的右下）。 */
  function applyShadow() {
    if (mode === "off") return setSceneLight(null);
    const L = cfg();
    setSceneLight(shadowFn(L.b && L.mix >= 0.5 ? L.b : L.a, [bx, by]));
  }

  function setMode(m) {
    if (m === mode) return;
    mode = m;
    stage?.classList.toggle("lit", mode === "gl");
    sceneKey = "";
    if (mode !== "gl") {
      dropOverlays();
      dropMotes();
      if (swayT) clearTimer(swayT);
      swayT = 0;
      swayShown = false;
      dropBirds();
    }
    applyShadow();
    o.onMode?.(mode);
  }
  stage?.classList.toggle("lit", mode === "gl");
  lit.addEventListener?.("webglcontextlost", (e) => {
    e.preventDefault?.();
    G = null;
    setMode(modeOf());
  });

  /** 钟：等到光下一次变（黄昏换一档、白天夜里换）再看一次（一个 setTimeout，不轮询）。「只跟主题」「关」不看钟。 */
  function schedule() {
    if (tick) clearTimer(tick);
    tick = 0;
    if (setting !== "live") return;
    tick = timer(() => {
      tick = 0;
      checkTime();
    }, untilChange(now(), place));
  }
  /** 光换了：交叉淡变（旧的画面叠在上面 FADE_MS 里淡掉；动效「关」时直接换）。 */
  function relight(next) {
    const same = !!sky && !!next && sky.phase === next.phase && sky.weather === next.weather;
    // 只是风变了：光不变（不重算、不淡变），树影摇的幅度、「环境」的风声跟着新的风
    if (same && sky.wind !== next.wind) {
      sky = next;
      startSway();
      return false;
    }
    if (same || (!sky && !next)) return false;
    const prev = mode === "gl" && sceneKey && motionOf() !== "off" && !paused ? snapshot() : null;
    sky = next;
    dropSprites();
    applyShadow();
    if (mode === "gl" && sceneKey) render();
    if (prev) fadeOut(prev);
    scheduleFlash();
    return true;
  }
  function checkTime() {
    relight(skyNow());
    schedule();
    tell(skyWatchers);
  }
  const doc = o.doc ?? (typeof document !== "undefined" ? document : null);
  const onVis = () => {
    if (doc && !doc.hidden) checkTime();
    scheduleFlash();
    startDrift();
    startSway();
  };
  doc?.addEventListener?.("visibilitychange", onVis);
  schedule();

  // —— 叠在光照画布上的两张：换光时的旧画面（淡掉）、闪电亮起那一下；都是 2D 画布，动的是 CSS 的不透明度（不排 rAF） ——
  /** @type {HTMLCanvasElement | null} */
  let fadeCv = null;
  let fadeT = 0;
  /** @type {HTMLCanvasElement | null} */
  let flashCv = null;
  let flashT = 0;
  const fx = { fades: 0, flashes: 0, motes: 0 };
  /** 光照画布现在的样子拷一份（2D 画布，位置、大小和光照画布一样）。 */
  function snapshot() {
    if (!G || typeof document === "undefined" || !lit.width) return null;
    const c = make(lit.width, lit.height);
    c.getContext("2d").drawImage(lit, 0, 0);
    c.className = "lit-over";
    c.setAttribute("aria-hidden", "true");
    for (const p of ["left", "top", "width", "height"]) c.style[p] = lit.style[p];
    return c;
  }
  function dropFade() {
    if (fadeT) clearTimer(fadeT);
    fadeT = 0;
    fadeCv?.remove();
    fadeCv = null;
  }
  function dropFlash() {
    flashCv?.getAnimations?.().forEach((a) => a.cancel());
    flashCv?.remove();
    flashCv = null;
  }
  function dropOverlays() {
    dropFade();
    dropFlash();
    if (flashT) clearTimer(flashT);
    flashT = 0;
  }
  function fadeOut(c) {
    dropFade();
    fadeCv = c;
    c.style.opacity = "1";
    lit.after?.(c);
    void c.offsetWidth;
    c.style.transition = `opacity ${FADE_MS}ms ease-in-out`;
    c.style.opacity = "0";
    fx.fades++;
    fadeT = timer(() => {
      fadeT = 0;
      dropFade();
    }, FADE_MS + 50);
  }
  /** 雷雨、走光照层、动效没关、没暂停、窗口看得见：偶尔一闪。 */
  const stormy = () => mode === "gl" && sky?.weather === "storm" && motionOf() !== "off" && !paused && !doc?.hidden;
  function scheduleFlash() {
    if (flashT) clearTimer(flashT);
    flashT = 0;
    if (!stormy()) return;
    flashT = timer(() => {
      flashT = 0;
      flash();
      scheduleFlash();
    }, flashDelay(rnd()));
  }
  /**
   * 闪一下：按「闪电亮起那一下」的光算一次、拷下来，再按现在的光算回去；拷的那张叠在上面，不透明度亮—暗—再亮一下—慢慢退
   * （FLASH.ms；动效「少」只亮一下）。每秒不超过两下，亮的那张也不是满白（WCAG 闪光那条）。
   */
  function flash() {
    if (!stormy() || !sceneKey || !G) return;
    dropFlash();
    quiet = true;
    G.drawLights(calmed(lightsOf({ phase: sky.phase, weather: "flash" }, theme.dark, lightOpts())), drawArgs(), setGobo);
    const c = snapshot();
    render();
    quiet = false;
    if (!c || !c.animate) return;
    flashCv = c;
    c.style.opacity = "0";
    lit.after?.(c);
    const frames =
      motionOf() === "less"
        ? [{ opacity: 0 }, { opacity: 0.5, offset: 0.1 }, { opacity: 0 }]
        : [{ opacity: 0 }, { opacity: 0.85, offset: 0.08 }, { opacity: 0.2, offset: 0.2 }, { opacity: 0.65, offset: 0.3 }, { opacity: 0 }];
    const a = c.animate(frames, { duration: FLASH.ms, easing: "linear" });
    fx.flashes++;
    tell(flashWatchers);
    a.onfinish = () => {
      if (flashCv === c) dropFlash();
    };
  }

  // —— 平时的浮尘（「L4」，设计 §3）：象棋（主题 --lit-motes）走光照层时，窗光、灯光里一层极淡的小亮点。
  // 静的一张 2D 画布叠在 #lit 上（和 .lit-over 一样摆），只在光、大小、主题变了时重画一次，不排动画帧。
  // 亮不亮：白天看窗影那张图（照得到的地方才有），夜里看离火多远；黄昏两样按比例混。位置是种子随机（同一个光同一个样子）。
  /** @type {HTMLCanvasElement | null} */
  let motesCv = null;
  let motesKey = "";
  let motesN = 0;
  /** 三种虚实的小点（每种画一次，贴图用；模糊在每颗上做太贵）。 */
  let moteDots = null;
  function moteDotsOf(warm) {
    const key = warm ? "w" : "c";
    if (moteDots?.key === key) return moteDots.list;
    const col = warm ? "255 226 176" : "255 250 240";
    const list = [0, 0.5, 1.2].map((blur) => {
      const s = 12;
      const c = make(s, s);
      const g = c.getContext("2d");
      g.filter = blur ? `blur(${blur}px)` : "none";
      g.fillStyle = `rgb(${col})`;
      g.shadowColor = warm ? "rgb(60 40 20 / 0.5)" : "rgb(90 80 60 / 0.45)";
      g.shadowBlur = 1.5;
      g.beginPath();
      g.arc(s / 2, s / 2, 1, 0, Math.PI * 2);
      g.fill();
      return c;
    });
    moteDots = { key, list };
    return list;
  }
  function dropMotes() {
    motesCv?.remove();
    motesCv = null;
    motesKey = "";
    motesN = 0;
    driftList = [];
    stopDrift(true);
  }

  // —— 会动的那一层（设计 docs/board-games-feel.md §14）：光柱里慢慢漂的浮尘（三种棋都有） ——
  // 一张 2D 画布叠在浮尘那一张上面，每秒画 DRIFT.fps 次（一个 timer 接一个，不排 rAF）。只在：走光照层、动效「正常」、没暂停、
  // 窗口看得见、有东西可画时转；别的时候停、画布撤掉（静的那一张浮尘照旧在）。位置是解析式（web/feel-drift.js），按钟（now()）算。
  const driftOk = () => mode === "gl" && !!sky && !paused && !still && !doc?.hidden && motionOf() === "normal" && W > 1 && driftList.length > 0 && typeof document !== "undefined";
  function stopDrift(drop = true) {
    if (driftT) clearTimer(driftT);
    driftT = 0;
    if (drop) {
      driftCv?.remove();
      driftCv = null;
    }
  }
  function startDrift() {
    if (!driftOk()) return stopDrift(true);
    if (!driftT) drawDrift();
  }
  function drawDrift() {
    driftT = 0;
    if (!driftOk()) return stopDrift(true);
    const t0 = typeof performance !== "undefined" ? performance.now() : 0;
    const c = driftCv ?? make(1, 1);
    const cw = Math.max(1, Math.round(W * dpr));
    const ch = Math.max(1, Math.round(H * dpr));
    if (c.width !== cw || c.height !== ch) {
      c.width = cw;
      c.height = ch;
    }
    if (!driftCv) {
      c.className = "lit-over lit-drift";
      c.setAttribute("aria-hidden", "true");
      driftCv = c;
      (motesCv ?? lit).after?.(c);
    }
    for (const p of ["left", "top", "width", "height"]) c.style[p] = lit.style[p];
    const g = c.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const T = driftClock.now() / 1000;
    let n = 0;
    if (driftDots) {
      for (const m of driftList) {
        const q = driftAt(m, T);
        if (q.a < 0.03) continue;
        g.globalAlpha = Math.min(1, q.a * MOTES_ALPHA * 1.25);
        const r = m.r;
        g.drawImage(driftDots[m.z > 0.7 ? 2 : m.z > 0.35 ? 1 : 0], q.x - r * 6, q.y - r * 6, r * 12, r * 12);
        n++;
      }
    }
    g.globalAlpha = 1;
    const ms = (typeof performance !== "undefined" ? performance.now() : 0) - t0;
    driftStat.ticks++;
    driftStat.ms += ms;
    driftStat.maxMs = Math.max(driftStat.maxMs, ms);
    driftStat.n = n;
    driftT = timer(drawDrift, Math.round(1000 / DRIFT.fps));
  }
  // —— 窗外的树影摇（docs/board-games-lighting.md §2.4、L3）、夜里的火光跳（§2.6）：一个 timer 接一个，每秒 SWAY.fps 回，
  // 只有树影摇时每回按缓存的阴影重算一遍光（G.drawLights(…, "read")，不走阴影和接触影那两大段），树那一层按位移错开（feel-drift.js 的 swayAt）；
  // 有火光时按这一刻的亮度调颜色（feel-flame.js 的 flameAt）、光源挪一点（flameDrift），光挪了阴影要跟着摆，所以每回连阴影重算（"write"）。
  // 只在：走光照层、有窗影（白天、黄昏，夜里阴雨雪的那一点窗光）或有火光（黄昏、夜里）、动效「正常」、没暂停、窗口看得见、
  // 新局笺没开时转；停的时候按不摇、不跳的样子画回一遍（静的样子和以前一模一样）。
  let swayT = 0;
  /** 缓存的阴影、接触影是不是这一次的光（render 写过、大小没变）。 */
  let swayCached = false;
  /** 画面上现在是不是摇着的那一帧（停的时候要画回不摇的）。 */
  let swayShown = false;
  const swayStat = { ticks: 0, ms: 0, maxMs: 0 };
  const hasGobo = (L) => !!(L.a?.gobo || (L.b && L.mix > 0 && L.b.gobo));
  /** 这一刻的风（主线的天气接口给了风速以后从 sky.wind 来；现在按天气种类）。 */
  const swayCfg = () => swayOf(sky?.weather ?? "clear", sky?.wind ?? null);
  const animBase = () => mode === "gl" && !!G && !!sky && !paused && !still && !doc?.hidden && motionOf() === "normal" && !calm && !!sceneKey && W > 1;
  /** 树影摇不摇（鸟、雨滴只跟这一样）。 */
  const treeOk = (L = cfg()) => animBase() && hasGobo(L) && swayCfg().amp > 0;
  /** 那一圈转不转：树影摇、或者火光跳。 */
  const swayOk = (L = cfg()) => animBase() && ((hasGobo(L) && swayCfg().amp > 0) || !!flameIn(L));
  /** 噼啪响的那几刻（秒，now() 的钟；「环境」的 crackle 响时记下，火光跟着亮一下）。 */
  let flares = [];
  /** 树影摇、火光跳、噼啪响记下的那几刻共用的钟（秒 × 1000）：按 now() 走，一回最多走一小步，卡过一下不追（web/anim-clock.js）。 */
  const swayClock = createAnimClock({ wall: () => now().getTime(), frameMs: 1000 / SWAY.fps });
  const flameStat = { flares: 0, m: 1, d: [0, 0, 0], t: 0 };
  /** 这一刻的光（火光按这一刻跳到的亮度调过、光源挪到这一刻晃到的地方）。 */
  function liveCfg(L) {
    const kind = flameIn(L);
    if (!kind) return L;
    const t = swayClock.now() / 1000;
    const m = flameAt(kind, t, flares);
    const kk = k();
    const d = flameDrift(kind, t).map((v) => v * kk);
    flameStat.m = m;
    flameStat.d = d;
    flameStat.t = t;
    return flickerAll(L, m, d);
  }
  /** 给着色器的那一份（光照画布的 CSS 像素）。 */
  function swayArgs() {
    const kk = k();
    const q = swayAt(swayCfg(), swayClock.now() / 1000);
    return { x: q.x * kk, y: q.y * kk, ph: q.ph, f: (Math.PI * 2) / (260 * kk), root: bx + (REF.W + 20 - REF.x) * kk, span: 380 * kk };
  }
  function stopSway() {
    if (swayT) clearTimer(swayT);
    swayT = 0;
    dropBirds();
    G?.setSway(null);
    // 窗口藏着时不画（回来时要么接着摇，要么那时再画回静的）
    if (doc?.hidden) return;
    if (swayShown && G && mode === "gl" && sceneKey && !G.lost()) G.drawLights(cfg(), drawArgs(), setGobo);
    swayShown = false;
  }
  function startSway() {
    if (!swayOk()) return stopSway();
    if (!swayT) swayT = timer(drawSway, Math.round(1000 / SWAY.fps));
    if (birdsKind() && treeOk()) scheduleBirds(true);
  }
  function drawSway() {
    swayT = 0;
    const L = cfg();
    if (!swayOk(L) || G.lost()) return stopSway();
    const t0 = clock();
    const tree = treeOk(L);
    if (tree) {
      stepBirds(L);
      stepRain(L);
      if (!visit && !birdT && birdsKind()) scheduleBirds();
    }
    G.setSway(tree ? swayArgs() : null);
    // 火光的位置在晃：阴影跟着光走，每回重算阴影（写缓存那一遍顺手画出来）
    const fl = !!flameIn(L);
    G.drawLights(liveCfg(L), drawArgs(), setGobo, swayCached && !fl ? "read" : "write");
    swayCached = true;
    swayShown = true;
    const ms = clock() - t0;
    swayStat.ticks++;
    swayStat.ms += ms;
    swayStat.maxMs = Math.max(swayStat.maxMs, ms);
    swayT = timer(drawSway, Math.round(1000 / SWAY.fps));
  }
  // —— 窗外的鸟（docs/board-games-lighting.md §2.5，web/feel-birds.js）：跟着树影摇那一圈走——只在摇着的时候来（条件一样），
  // 另外要晴、阴的白天（birdsWeather）。来的时候把鸟画进窗影的「树那一层」（packGobo 的 birds），摇的那几帧照样读缓存的阴影，
  // 鸟停着、样子没变时不重拼窗影。隔多久来一次、停多久在 feel-birds.js 的 BIRDS。
  let birdT = 0;
  /** 正在来的这一趟：{ start（毫秒）, plan, landed（已经叫过的落下）}；没来 null。 */
  let visit = null;
  /** 带鸟的窗影：{ of（不带鸟的那张）, cv, key }。 */
  let birdGobo = null;
  let birdCv = null;
  const birdStat = { visits: 0, lands: 0, repacks: 0, ms: 0 };
  /** 这一刻每只鸟在光照画布上哪（CSS 像素；看数、测试用）。 */
  let birdsNow = [];
  /** @type {Set<() => void>} */
  const birdWatchers = new Set();
  const birdsKind = () => birdsWeather(sky);
  function dropBirds() {
    if (birdT) clearTimer(birdT);
    birdT = 0;
    visit = null;
    rainLast = null;
    if (birdGobo) {
      birdGobo = null;
      goboUp = null;
    }
  }
  function scheduleBirds(first = false) {
    if (birdT || visit) return;
    birdT = timer(() => {
      birdT = 0;
      startVisit();
    }, nextGap(rnd, first));
  }
  /** 来一趟（调试页「来只鸟」也叫它）：回来了没有。 */
  function startVisit() {
    const kind = birdsKind();
    const L = cfg();
    const gb = goboOf(L.a);
    const meta = gb && goboMeta.get(gb);
    if (!kind || !meta || !treeOk(L)) {
      scheduleBirds();
      return false;
    }
    const plan = planVisit(Math.floor(rnd() * 1e9), meta.perches, meta.bounds, kind);
    if (!plan) {
      scheduleBirds();
      return false;
    }
    if (birdT) clearTimer(birdT);
    birdT = 0;
    visit = { start: now().getTime(), plan, landed: 0 };
    birdStat.visits++;
    return true;
  }
  /** 摇的那一帧之前叫：鸟到哪了，变了就重拼带鸟的窗影。回要不要重传（setGobo 会传）。 */
  function stepBirds(L) {
    if (!visit) return;
    const gb = goboOf(L.a);
    const meta = gb && goboMeta.get(gb);
    if (!meta || !birdsKind()) {
      // 天变了（下雨了、天黑了）、窗影换了：这一趟作罢
      visit = null;
      birdGobo = null;
      goboUp = null;
      scheduleBirds();
      return;
    }
    const t = (now().getTime() - visit.start) / 1000;
    if (t > visit.plan.dur) {
      visit = null;
      birdGobo = null;
      goboUp = null;
      scheduleBirds();
      return;
    }
    while (visit.landed < visit.plan.lands.length && t >= visit.plan.lands[visit.landed]) {
      visit.landed++;
      birdStat.lands++;
      tell(birdWatchers);
    }
    const list = birdsAt(visit.plan, t);
    birdsNow = list.map((b) => ({ kind: b.kind, x: Math.round((meta.ox + b.x * meta.S) / GOBO_SCALE), y: Math.round((meta.oy + b.y * meta.S) / GOBO_SCALE) }));
    const key = birdsKey(list);
    if (birdGobo && birdGobo.of === gb && birdGobo.key === key) return;
    const t0 = clock();
    const { full, parts, S, ox, oy, soft } = meta;
    birdCv ??= make(full.width, full.height);
    if (birdCv.width !== full.width || birdCv.height !== full.height) {
      birdCv.width = full.width;
      birdCv.height = full.height;
    }
    const g = birdCv.getContext("2d", { willReadFrequently: true });
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, birdCv.width, birdCv.height);
    if (list.length) {
      g.setTransform(S, 0, 0, S, ox, oy);
      // 比树枝糊一点（BIRD_BLUR）；盘面上淡的那一点在 packGobo 里乘（parts.birdFade）
      g.filter = `blur(${BIRD_BLUR * soft * S}px)`;
      g.fillStyle = g.strokeStyle = "rgba(0,0,0,.9)";
      paintBirds(g, list);
      g.filter = "none";
    }
    const cv = packGobo(full, parts, list.length ? birdCv : null, birdGobo?.cv ?? make(full.width, full.height));
    birdGobo = { of: gb, cv, key };
    goboUp = null;
    birdStat.repacks++;
    birdStat.ms += clock() - t0;
  }
  // —— 窗上的雨滴往下滑（§2.4，feel-drift.js 的 slideAt）：下雨、雷雨时几颗各走各的，和鸟一样画进窗影（带鸟的那张 birdGobo，
  // 下雨天没有鸟，两样不同时有）；每回只重画、重拼雨滴上一回和这一回占的那一小块（packGobo 的 rect）。
  /** 上一回画的那几颗（key、占的那一块）；没有 null。 */
  let rainLast = null;
  let rainSlots = [];
  let overCv = null;
  let dropCv = null;
  const rainStat = { repacks: 0, ms: 0, px: 0 };
  /** 这一刻滑着的几颗在光照画布上哪（CSS 像素；看数、测试用）。 */
  let rainNow = [];
  function stepRain(L) {
    const gb = goboOf(L.a);
    const meta = gb && goboMeta.get(gb);
    const n = meta && meta.rain > 0 && meta.spots.length ? slidesOf(sky?.weather === "flash" ? "storm" : sky?.weather) : 0;
    if (!n) {
      if (rainLast) {
        rainLast = null;
        if (birdGobo?.rain) {
          birdGobo = null;
          goboUp = null;
        }
      }
      return;
    }
    if (rainSlots.length !== n) rainSlots = rainSlides(n);
    const T = now().getTime() / 1000;
    const { full, parts, S, ox, oy, soft } = meta;
    const list = rainSlots.map((sl) => slideAt(sl, T, meta.spots)).filter((d) => d && d.a > 0.04);
    rainNow = list.map((d) => ({ x: Math.round((ox + d.x * S) / GOBO_SCALE), y: Math.round((oy + d.y * S) / GOBO_SCALE), a: Math.round(d.a * 100) / 100 }));
    const key = list.map((d) => `${Math.round(d.x * 2)},${Math.round(d.y * 2)},${Math.round(d.a * 10)}`).join("|");
    const fresh = !birdGobo || birdGobo.of !== gb || !birdGobo.rain;
    if (!fresh && rainLast && rainLast.key === key) return;
    const t0 = clock();
    // 占的那一块（画布像素）：每颗从起点到头，加上糊开的一圈
    const pad = (6 + 3 * soft) * S + 4;
    const boxOf = (ds) => {
      if (!ds.length) return null;
      let x0 = Infinity;
      let y0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      for (const d of ds) {
        x0 = Math.min(x0, ox + (Math.min(d.x0, d.x) - d.r) * S);
        y0 = Math.min(y0, oy + (Math.min(d.y0, d.y) - d.r) * S);
        x1 = Math.max(x1, ox + (Math.max(d.x0, d.x) + d.r) * S);
        y1 = Math.max(y1, oy + (Math.max(d.y0, d.y) + d.r) * S);
      }
      return [x0 - pad, y0 - pad, x1 + pad, y1 + pad];
    };
    const a = boxOf(list);
    const b = fresh ? [0, 0, full.width, full.height] : rainLast?.box;
    const u = a && b ? [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])] : (a ?? b);
    if (!u) {
      rainLast = { key, box: null };
      return;
    }
    const rect = [Math.max(0, Math.floor(u[0])), Math.max(0, Math.floor(u[1])), 0, 0];
    rect[2] = Math.min(full.width, Math.ceil(u[2])) - rect[0];
    rect[3] = Math.min(full.height, Math.ceil(u[3])) - rect[1];
    overCv ??= make(full.width, full.height);
    dropCv ??= make(full.width, full.height);
    for (const c of [overCv, dropCv])
      if (c.width !== full.width || c.height !== full.height) {
        c.width = full.width;
        c.height = full.height;
      }
    const og = overCv.getContext("2d", { willReadFrequently: true });
    const dg = dropCv.getContext("2d");
    // 那一块先擦回原来的窗影，再把滑着的雨滴叠上去：暗边亮心（静的雨滴用 overlay，照满光的地方叠了也还是白、看不出来；
    // 滑的这几颗直接盖：一圈暗、中间亮回去一点）
    og.setTransform(1, 0, 0, 1, 0, 0);
    og.globalCompositeOperation = "copy";
    og.drawImage(full, rect[0], rect[1], rect[2], rect[3], rect[0], rect[1], rect[2], rect[3]);
    og.globalCompositeOperation = "source-over";
    if (list.length && rect[2] > 0 && rect[3] > 0) {
      dg.setTransform(1, 0, 0, 1, 0, 0);
      dg.clearRect(rect[0], rect[1], rect[2], rect[3]);
      dg.setTransform(S, 0, 0, S, ox, oy);
      // 比静的雨滴清楚一点（滑的是贴在玻璃上的大水珠；照静的那么糊就看不出在动）
      dg.filter = `blur(${0.6 * soft * S}px)`;
      dg.lineCap = "round";
      for (const d of list) {
        // 滑过的痕：一道窄的暗边、中间一线亮
        const moved = Math.hypot(d.x - d.x0, d.y - d.y0);
        if (moved > 0.5) {
          dg.strokeStyle = `rgba(0,0,0,${0.22 * d.a})`;
          dg.lineWidth = d.r * 0.9;
          dg.beginPath();
          dg.moveTo(d.x0, d.y0);
          dg.lineTo(d.x, d.y);
          dg.stroke();
          dg.strokeStyle = `rgba(255,255,255,${0.25 * d.a})`;
          dg.lineWidth = d.r * 0.3;
          dg.stroke();
        }
        dg.fillStyle = `rgba(0,0,0,${0.42 * d.a})`;
        dg.beginPath();
        dg.arc(d.x, d.y, d.r, 0, Math.PI * 2);
        dg.fill();
        dg.fillStyle = `rgba(255,255,255,${0.5 * d.a})`;
        dg.beginPath();
        dg.arc(d.x + d.r * 0.15, d.y + d.r * 0.3, d.r * 0.45, 0, Math.PI * 2);
        dg.fill();
      }
      dg.filter = "none";
      og.globalCompositeOperation = "source-over";
      og.drawImage(dropCv, rect[0], rect[1], rect[2], rect[3], rect[0], rect[1], rect[2], rect[3]);
      og.globalCompositeOperation = "source-over";
    }
    const into = fresh ? make(full.width, full.height) : birdGobo.cv;
    const cv = packGobo(full, parts, null, into, { over: overCv, rect: fresh ? null : rect });
    birdGobo = { of: gb, cv, key: "", rain: true };
    goboUp = null;
    rainLast = { key, box: a };
    rainStat.repacks++;
    rainStat.px += fresh ? full.width * full.height : rect[2] * rect[3];
    rainStat.ms += clock() - t0;
  }
  const offMotion = onMotion(() => {
    startDrift();
    startSway();
  });
  /** 这一盘要不要浮尘：每次算光时直接读主题变量（换棋种时 data-game 可能比 refresh 晚一步换）。 */
  const wantMotes = () => {
    if (typeof getComputedStyle !== "function") return theme.motes;
    // 三种棋都有（主题里写 --lit-motes: 0 的不要）
    const v = Number.parseFloat(getComputedStyle(board).getPropertyValue("--lit-motes"));
    return !Number.isFinite(v) || v > 0;
  };
  function drawMotes() {
    if (mode !== "gl" || !wantMotes() || !sky || typeof document === "undefined" || !W) return dropMotes();
    const key = `${sky.phase}|${sky.weather}|${calm}|${W}|${H}|${bx}|${by}|${bw}|${bh}|${dpr}|${theme.dark}`;
    if (key === motesKey && motesCv) return;
    const L = cfg();
    const day = L.a.time !== "night" ? L.a : null;
    const lamp = L.b ?? (L.a.time === "night" ? L.a : null);
    const wDay = day ? (L.b ? 1 - L.mix : 1) : 0;
    const wLamp = lamp ? (L.b ? L.mix : 1) : 0;
    let goboLum = null;
    if (day && wDay > 0) {
      const gb = goboOf(day);
      if (gb) {
        // 拼窗影时读回来过的那份（packGobo）就是它的红通道：不再读一遍，显卡忙着时一读要等几十毫秒
        const d = goboMeta.get(gb)?.parts.px?.F ?? gb.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, gb.width, gb.height).data;
        const q = GOBO_SCALE;
        goboLum = (x, y) => {
          const gx = Math.min(gb.width - 1, Math.max(0, Math.floor(x * q)));
          const gy = Math.min(gb.height - 1, Math.max(0, Math.floor(y * q)));
          return d[(gy * gb.width + gx) * 4] / 255;
        };
      }
    }
    const kk = k();
    const bright = (x, y) => {
      // 画布外面没有窗影可取（不夹到边上取）：当作照不到
      if (x < 0 || y < 0 || x > W || y > H) return 0;
      let b = 0;
      if (goboLum) b += wDay * Math.max(0, (goboLum(x, y) - 0.55) * 2.5);
      if (lamp && wLamp > 0) b += wLamp * Math.max(0, 1.5 / (1 + Math.pow(Math.hypot(x - lamp.light[0], y - lamp.light[1]) / (330 * kk), 2)) - 0.35);
      return Math.min(1, b);
    };
    const c = motesCv ?? make(1, 1);
    c.width = Math.max(1, Math.round(W * dpr));
    c.height = Math.max(1, Math.round(H * dpr));
    c.className = "lit-over lit-motes";
    c.setAttribute("aria-hidden", "true");
    for (const p of ["left", "top", "width", "height"]) c.style[p] = lit.style[p];
    const g = c.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const dots = moteDotsOf(wLamp > wDay);
    // 按种子撒在以棋盘为准的一块里（moteSpots）：同一个光同一个样子；棋盘挪了、画布多画了一截，每颗还在棋盘的同一处
    const box = { bx, by, bw, bh, W, H };
    let drawn = 0;
    for (const { x, y, u } of moteSpots(box, Math.min(MOTES_MAX, Math.round(moteArea(box) * MOTES_DENSITY)), 0x2f6b1d, 4)) {
      const [z, a2] = u;
      const b = bright(x, y);
      if (b <= 0.02) continue;
      const r = (0.6 + z * 0.9) * Math.max(0.8, kk);
      g.globalAlpha = b * (0.35 + a2 * 0.6) * MOTES_ALPHA;
      g.drawImage(dots[z > 0.75 ? 2 : z > 0.45 ? 1 : 0], x - r * 6, y - r * 6, r * 12, r * 12);
      drawn++;
    }
    motesN = drawn;
    fx.motes++;
    // 会动的那一层：在照得到的地方挑家（越亮越多）
    driftList = moteHomes(bright, box).map((h) => driftMotes([h], 1000 + h.i, kk)[0]);
    driftDots = dots;
    startDrift();
    if (!motesCv) {
      motesCv = c;
      lit.after?.(c);
    }
    motesKey = key;
  }

  /**
   * 量大小（main.js 的 layout 里叫）：光照画布盖住 #wrap，棋盘在里面的位置。
   * pad：四边再多画一截（棋盘滑的时候整块挪，边不挪进窗口；web/board-slide.js 的 slidePad），下一次量时照新的算。
   */
  function resize(/** @type {{ l: number, t: number, r: number, b: number } | undefined} */ pad = undefined) {
    const ww = wrap?.clientWidth || board.clientWidth || 0;
    const wh = wrap?.clientHeight || board.clientHeight || 0;
    const sx = stage?.offsetLeft ?? 0;
    const sy = stage?.offsetTop ?? 0;
    const e0 = edgesOf(wrap);
    const want = pad ? { l: e0.l + pad.l, t: e0.t + pad.t, r: e0.r + pad.r, b: e0.b + pad.b } : e0;
    ext = growExt(ext, want, ww === frame.ww && wh === frame.wh && e0.l === frame.e0.l && e0.r === frame.e0.r && e0.b === frame.e0.b);
    frame = { ww, wh, e0 };
    W = Math.max(1, Math.round(ww + ext.l + ext.r));
    H = Math.max(1, Math.round(wh + ext.t + ext.b));
    // 光照画布放在 #stage 里，左上角对齐 #wrap 左上角往外（左 ext.l、上 ext.t）
    const lx = -sx - ext.l;
    const ly = -sy - ext.t;
    bx = (board.offsetLeft ?? 0) - lx;
    by = (board.offsetTop ?? 0) - ly;
    bw = board.clientWidth || Number.parseFloat(board.style.width) || 0;
    bh = board.clientHeight || Number.parseFloat(board.style.height) || 0;
    dpr = dprOf() * quality.res;
    lit.style.left = `${lx}px`;
    lit.style.top = `${ly}px`;
    lit.style.width = `${W}px`;
    lit.style.height = `${H}px`;
    const pw = Math.round(W * dpr);
    const ph = Math.round(H * dpr);
    if (lit.width !== pw || lit.height !== ph) {
      lit.width = pw;
      lit.height = ph;
    }
    const next = { W, H, lx, ly, bx, by, bw, bh, dpr };
    const change = geoChange(lastGeo, next);
    lastGeo = next;
    // 什么都没变（镜头退开、滑完再排一次）：合成好的、算好的光都照用，不重算
    if (change === "same" && mode === "gl" && sceneKey) return;
    table = null;
    slab = null;
    gobo = null;
    goboKey = "";
    goboUp = null;
    swayCached = false;
    dropBirds();
    dropOverlays();
    ALB = HGT = MAT = null;
    sceneKey = "";
    // 光是按棋盘算的：棋盘只挪了位置，打过光的小图照用
    if (change !== "moved") dropSprites();
    applyShadow();
    scheduleFlash();
  }

  /** 换了主题、深浅色、棋种：重读变量，缓存作废。 */
  function refresh() {
    theme = readScene(board);
    table = null;
    slab = null;
    sceneKey = "";
    dropSprites();
    applyShadow();
  }

  /**
   * 一张光照画布那么大的离屏画布：合成完传给显卡就放掉，不留在 CPU 这边。高度、材质图试过按一半像素画，
   * 象棋刻进去的字明显糊了（像素对比最大差 171、2.5% 的像素差 > 8），没用。
   */
  function layer() {
    return make(Math.max(1, Math.round(W * dpr)), Math.max(1, Math.round(H * dpr)));
  }

  function tableOf() {
    if (table) return table;
    table = make(Math.round(W * dpr), Math.round(H * dpr));
    const g = table.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const wt = tableWood();
    if (wt) drawTable(g, wt.alb, wt);
    else woodRect(g, 0, 0, W, H, theme.table, theme.tableGrain, 3, { alpha: theme.tableAlpha, angle: 1.52, scale: 1.6 });
    return table;
  }
  /** 木纹贴图（web/feel-wood.js）铺的桌面、底板：贴图没读好回 null，照程序纹理画。桌面的磨损在窗口正中的下沿（你手边）。 */
  /** 桌面多高以内算桌面（着色器的 uFlat）：木纹的起伏（没读到木纹贴图时桌面是平的，多算一点也不碍事）再多 TABLE_FLAT。 */
  const tableFlat = () => TABLE_FLAT + (theme.dark ? WOOD_AMP.tableDark : WOOD_AMP.table);
  /** 木纹贴图（挂在 #wrap 上，tableFrame）和光照画布在它里面的哪一块；贴图没读好回 null。 */
  function tableWood() {
    const f = tableFrame(frame.ww, frame.wh, frame.e0, ext);
    const wt = woodTable(f.w, f.h, Math.min(dpr, 1.5), theme, f.hand);
    return wt ? { ...wt, ox: f.ox, oy: f.oy } : null;
  }
  /** 把木纹贴图里光照画布那一块画到 g 上（g 是 CSS 像素坐标，铺满 W × H）。 */
  function drawTable(g, img, wt) {
    const r = wt.res;
    g.drawImage(img, wt.ox * r, wt.oy * r, W * r, H * r, 0, 0, W, H);
  }
  function slabWood() {
    return woodSlab(bw, bh, Math.min(dpr, 1.5), theme);
  }
  function slabOf() {
    if (slab) return slab;
    slab = make(Math.round(bw * dpr), Math.round(bh * dpr));
    const g = slab.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const ws = slabWood();
    if (ws) g.drawImage(ws.alb, 0, 0, bw, bh);
    else if (theme.slabKind === "paper") paperRect(g, 0, 0, bw, bh, theme.slab, theme.slabGrain, 7);
    else woodRect(g, 0, 0, bw, bh, theme.slab, theme.slabGrain, 7, { alpha: 0.16, angle: 0.06, hi: theme.slabHi });
    return slab;
  }
  /** 窗影：按天气画（goboOpts），最多留三张（平时那张、闪电那张、开局以后那张）；键里带着大小和位置，量大小时不用清。 */
  const gobos = new Map();
  const goboKeyOf = (c, x) => {
    const sf = surf ? [surf.x, surf.y, surf.w, surf.h].map((v) => Math.round(v)).join(",") : "";
    return `${c.gobo}|${JSON.stringify(c.goboOpts ?? {})}|${W}|${H}|${x}|${by}|${bw}|${dpr}|${sf}`;
  };
  function goboOf(c) {
    if (!c.gobo) return null;
    const key = goboKeyOf(c, bx);
    // 先画好的那张（warmNextGobo）按估的位置画，和真排出来的可能差一个像素：窗影是糊的，看不出来
    const hit = gobos.get(key) ?? gobos.get(goboKeyOf(c, bx - 1)) ?? gobos.get(goboKeyOf(c, bx + 1));
    if (hit) return (gobo = hit);
    const out = drawGobo(c, bx);
    keepGobo(key, out);
    gobo = out;
    goboKey = key;
    return out;
  }
  function keepGobo(key, cv) {
    gobos.set(key, cv);
    while (gobos.size > 3) gobos.delete(gobos.keys().next().value);
  }
  /**
   * 新局页上闲着时，先把开局以后（棋盘滑到正中，o.nextX 说往右挪多少）的窗影画好。画完要从显卡读回来拼，
   * 留到点「开始」那一下再画，主线程要等显卡一两百毫秒，棋盘起步就卡一下。
   */
  let nextT = 0;
  function warmNextGobo() {
    if (nextT || !o.nextX?.()) return;
    nextT = 1;
    whenCalm(() => {
      nextT = 0;
      const dx = o.nextX?.();
      if (!dx || mode !== "gl" || !sceneKey) return;
      const c = cfgAs(false).a;
      if (!c.gobo) return;
      const x = Math.round(bx + dx);
      const key = goboKeyOf(c, x);
      if (!gobos.has(key)) keepGobo(key, drawGobo(c, x));
    });
  }
  /** 画一张窗影：x 是棋盘左沿在光照画布里的位置。 */
  function drawGobo(c, x) {
    stats.gobos++;
    const bx = x;
    // 窗影本来就糊：按四分之一的像素画（模糊在大画布上很贵），当贴图时线性插值放大
    const q = GOBO_SCALE;
    const cv = make(Math.ceil(W * q), Math.ceil(H * q));
    const kk = k();
    const S = q * kk;
    // 盘面那一块（棋盘交来的，棋盘坐标）：树影淡一半
    const calm = surf ? { x: q * (bx + surf.x), y: q * (by + surf.y), w: q * surf.w, h: q * surf.h, feather: Math.max(1, q * 6) } : null;
    // 树那一层单独留一份、拼成三个通道（packGobo）：摇树影时着色器只错开树、窗格不动
    const parts = {};
    paintGoboTree(cv.getContext("2d"), cv.width, cv.height, S, q * (bx - REF.x * kk), q * (by - REF.y * kk), { ...c.goboOpts, calm, parts });
    const out = parts.tree ? packGobo(cv, parts) : cv;
    if (parts.tree) parts.birdFade = birdFadeOf(cv.width, cv.height, calm);
    if (parts.tree) {
      // 鸟要的：画的时候怎么换算、能落在哪（窗格那一张照得到的地方、画面里），画布在样片坐标里的边
      const ox = q * (bx - REF.x * kk);
      const oy = q * (by - REF.y * kk);
      const bd = parts.base.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, cv.width, cv.height).data;
      const lit = (x, y) => {
        const px = Math.round(ox + x * S);
        const py = Math.round(oy + y * S);
        return px >= 4 && py >= 8 && px < cv.width - 4 && py < cv.height - 4 && bd[(py * cv.width + px) * 4] > 200;
      };
      // 落下的地方：脚下和整只鸟那一块都要照得到（窗影倒着，鸟倒挂在枝下面：身子顺着窗格竖条往画面下方，GLASS_DOWN 的反方向）
      const up = (p, d, dx = 0) => [p.x - GLASS_DOWN[0] * d + dx, p.y - GLASS_DOWN[1] * d];
      const perches = (parts.perches ?? []).filter((p) => lit(p.x, p.y) && lit(...up(p, 18)) && lit(...up(p, 12, -14)) && lit(...up(p, 8, 16)));
      const bounds = { left: -ox / S, right: (cv.width - ox) / S, top: -oy / S, bottom: (cv.height - oy) / S };
      // 雨滴能从哪儿滑（下雨时）：窗光里每 14 样片像素一处，滑到头（朝窗那边 55）还在窗光里
      const spots = [];
      if ((c.goboOpts?.rain ?? 0) > 0)
        for (let y = bounds.top + 60; y < bounds.bottom - 10; y += 14)
          for (let x = bounds.left + 30; x < bounds.right - 10; x += 14) if (lit(x, y) && lit(x + GLASS_DOWN[0] * 58, y + GLASS_DOWN[1] * 58)) spots.push({ x, y });
      goboMeta.set(out, { full: cv, parts, S, ox, oy, perches, spots, bounds, soft: c.goboOpts?.soft ?? 1, rain: c.goboOpts?.rain ?? 0 });
    }
    return out;
  }
  /** 窗影画的时候留下的（鸟要的）：packGobo 拼好的那张 → { full, parts, S, ox, oy, perches, bounds, soft }。 */
  const goboMeta = new WeakMap();
  /** 这一遍要的窗影传给显卡（同一张不重传）。有鸟时传带鸟的那张（birdGobo）。 */
  let goboUp = null;
  function setGobo(c) {
    let gb = goboOf(c);
    if (gb && birdGobo && birdGobo.of === gb) gb = birdGobo.cv;
    if (gb && gb !== goboUp) {
      G.upload(3, gb);
      goboUp = gb;
    }
  }

  /**
   * 开窗那一段先不算光（o.hold）：木纹贴图、偏好没到以前算的那几遍都要作废（合成一遍几百毫秒到一秒多），入场盖着也看不见。
   * 都到了 main.js 叫 release()，接着重画，只算一遍。
   */
  let held = !!o.hold;
  /**
   * 木纹铺的桌面、底板先画好，一段一张：画布攒着的笔画到头一次用才真的落到像素上，几张大图挤在合成那一段里要堵近一秒。
   * 两段之间让出来（yieldTask）；刚挑了签的，等那一帧画出来再接着（o.gap：最高那一档的任务排在出帧前面，不等就一直画不出）。
   */
  const gap = async () => {
    await yieldTask();
    await o.gap?.();
  };
  async function warmWood() {
    if (mode !== "gl") return;
    // 先让出来：叫的那一段（入场停好、签能点）先做完
    await gap();
    const paint = (c) => c.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, 1, 1);
    const t = tableWood();
    for (const c of t ? [t.alb, t.hgt, t.gls] : []) {
      await gap();
      paint(c);
    }
    await gap();
    // 底板小得多，三张一起
    const s = slabWood();
    for (const c of s ? [s.alb, s.hgt, s.gls] : []) paint(c);
    await gap();
  }

  /** 盘的厚度（像素）：木棋墩厚、纸面盘的薄板薄。 */
  const slabTop = () => theme.slabH * k();

  /**
   * board-view 画盘面之前问：局面 key 和上一次一样就回 null（不用重画、不用重算）；不一样回一张清空了的底色画布
   * （棋盘那么大，CSS 像素坐标），画完叫 commit()。
   */
  function begin(key, w = bw, h = bh) {
    if (mode !== "gl" || held) return null;
    const full = `${key}|${w}|${h}`;
    if (full === sceneKey) return null;
    pending = full;
    const cw = Math.round(w * dpr);
    const ch = Math.round(h * dpr);
    if (!BA || BA.width !== cw || BA.height !== ch) BA = make(cw, ch);
    const g = BA.getContext("2d");
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, cw, ch);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    return g;
  }

  /**
   * 交高度和材质：relief(hg, mg, enc, top) 在棋盘坐标里画（子、刻进去的线和字）；enc 是 encoder(hmax)，top 是盘面的高度。
   * 然后合成三张图、算一次光。
   */
  function commit(spec = {}) {
    if (mode !== "gl" || !pending) return;
    sceneKey = pending;
    pending = "";
    relief = spec.relief ?? null;
    // 盘面那一块：{ x, y, w, h } 棋盘坐标（CSS 像素），树影在这里淡一半；变了要重画窗影（goboOf 的 key 里有）
    surf = spec.surface ?? null;
    // 同一段脚本里连画几次（摆局面、悔棋一下退几手）只合成、算光一次：等这段脚本跑完（微任务，不是 rAF）
    if (queued) return;
    queued = true;
    queueMicrotask(flush);
  }
  let queued = false;
  function flush() {
    queued = false;
    if (mode !== "gl" || !sceneKey) return;
    compose();
    render();
  }

  /** 在 g 上把刻的字一个个写上（棋盘画布的坐标挪到 bx、by；只在棋盘那一块里）。 */
  function carveOn(g, style) {
    g.save();
    g.translate(bx, by);
    g.beginPath();
    g.rect(0, 0, bw, bh);
    g.clip();
    g.textAlign = "center";
    g.textBaseline = "middle";
    for (const c of carve) {
      g.font = `${c.size}px ${c.font}`;
      g.fillStyle = style(c);
      g.fillText(c.ch, c.x, c.y);
    }
    g.restore();
  }

  function compose() {
    stats.composes++;
    const t0 = clock();
    ALB = layer();
    HGT = layer();
    MAT = layer();
    const hd = dpr;
    const e = encoder(hmax());
    e.peak = 0;
    const top = slabTop();
    const paperSlab = theme.slabKind === "paper";
    // 底色：桌子 + 底板 + board-view 画的线和子
    const a = ALB.getContext("2d");
    a.setTransform(1, 0, 0, 1, 0, 0);
    a.drawImage(tableOf(), 0, 0);
    a.setTransform(dpr, 0, 0, dpr, 0, 0);
    // 桌上的摆件（棋罐、棋盒）先画底色，再画盘（盘压在上面）；高度、材质等桌面铺好了再画
    if (props.length && propsPaint) {
      a.save();
      a.translate(ext.l, ext.t);
      propsPaint.albedo(a, props);
      a.restore();
    }
    a.drawImage(slabOf(), bx, by, bw, bh);
    if (BA) a.drawImage(BA, bx, by, bw, bh);
    // 刻字：槽里暗一点（填朱的是朱色、点不了的浅）
    if (carve.length) carveOn(a, (c) => CARVE_TONE[c.tone] ?? CARVE_TONE.ink);
    // 高度：桌面 0，盘是一块（边上一点倒角），再加 board-view 的
    const hg = HGT.getContext("2d");
    hg.setTransform(hd, 0, 0, hd, 0, 0);
    hg.fillStyle = e.hv(0);
    hg.fillRect(0, 0, W, H);
    // 木纹的起伏按振幅加上去（板缝最低）
    const wt = tableWood();
    if (wt) {
      hg.save();
      hg.globalCompositeOperation = "lighter";
      hg.globalAlpha = Math.min(1, (theme.dark ? WOOD_AMP.tableDark : WOOD_AMP.table) / e.hmax);
      drawTable(hg, wt.hgt, wt);
      hg.restore();
    }
    hg.fillStyle = e.hv(top);
    hg.fillRect(bx, by, bw, bh);
    hg.lineWidth = 1;
    for (let i = 0; i < 3; i++) {
      hg.strokeStyle = e.hv(top - (3 - i) * 0.9 * Math.min(1, top / 10));
      hg.strokeRect(bx + i + 0.5, by + i + 0.5, bw - 2 * i - 1, bh - 2 * i - 1);
    }
    const mg = MAT.getContext("2d");
    mg.setTransform(hd, 0, 0, hd, 0, 0);
    mg.fillStyle = e.mv(0.12);
    mg.fillRect(0, 0, W, H);
    if (wt) drawTable(mg, wt.gls, wt);
    if (props.length && propsPaint) {
      for (const g of [hg, mg]) {
        g.save();
        g.translate(ext.l, ext.t);
      }
      propsPaint.relief(hg, mg, e, props);
      hg.restore();
      mg.restore();
      // 盘那一块照旧（摆件不会伸到盘底下，万一伸进去也让盘盖住）
      hg.fillStyle = e.hv(top);
      hg.fillRect(bx, by, bw, bh);
      for (let i = 0; i < 3; i++) {
        hg.strokeStyle = e.hv(top - (3 - i) * 0.9 * Math.min(1, top / 10));
        hg.strokeRect(bx + i + 0.5, by + i + 0.5, bw - 2 * i - 1, bh - 2 * i - 1);
      }
      mg.fillStyle = e.mv(paperSlab ? 0.04 : 0.18);
      mg.fillRect(bx, by, bw, bh);
    }
    mg.fillStyle = e.mv(paperSlab ? 0.04 : 0.18);
    mg.fillRect(bx, by, bw, bh);
    const ws = slabWood();
    if (ws) {
      mg.drawImage(ws.gls, bx, by, bw, bh);
      hg.save();
      hg.globalCompositeOperation = "lighter";
      hg.globalAlpha = Math.min(1, (paperSlab ? WOOD_AMP.paper : WOOD_AMP.slab) / e.hmax);
      hg.beginPath();
      hg.rect(bx + 3, by + 3, bw - 6, bh - 6);
      hg.clip();
      hg.drawImage(ws.hgt, bx, by, bw, bh);
      hg.restore();
    }
    if (relief) {
      for (const g of [hg, mg]) {
        g.save();
        g.translate(bx, by);
        g.beginPath();
        g.rect(0, 0, bw, bh);
        g.clip();
      }
      relief(hg, mg, e, top);
      hg.restore();
      mg.restore();
    }
    // 刻字：比盘面低一点（点不了的刻得浅），槽里不反光
    if (carve.length) {
      carveOn(hg, (c) => e.hv(top - (c.tone.startsWith("off") ? CARVE_DEPTH * 0.45 : CARVE_DEPTH)));
      carveOn(mg, () => e.mv(0.03));
    }
    // 阴影光线过了场景里最高的那一处就停（8 位高度图量程是 hmax，实际东西没那么高）
    ceil = Math.min(hmax(), Math.max(e.peak, top) + 0.5);
    if (G) {
      G.upload(0, ALB);
      G.upload(1, HGT);
      G.upload(2, MAT);
    }
    // 传给显卡了：CPU 这边的三张图、棋盘那张底色、高度的画法都放掉（下次局面变了 begin 再建）
    ALB = HGT = MAT = null;
    BA = null;
    relief = null;
    stats.composeMs = clock() - t0;
  }

  const drawArgs = () => ({ W, H, dpr, k: k(), hmax: hmax(), ceil, flat: tableFlat() });
  /** 闪电那一遍：不叫 onLight（马上就算回去了）。 */
  let quiet = false;
  function render() {
    if (!G || mode !== "gl") return;
    if (G.lost()) {
      G = null;
      setMode("2d");
      return;
    }
    const t0 = clock();
    const L = cfg();
    // 摇着的时候：这一遍顺手把阴影、接触影写进缓存（摇的那几帧读它），画面按这一刻摇到的位置画（不会一跳）
    const swaying = swayOk(L);
    G.setSway(swaying && treeOk(L) ? swayArgs() : null);
    G.drawLights(swaying ? liveCfg(L) : L, drawArgs(), setGobo, swaying ? "write" : null);
    swayCached = swaying;
    swayShown = swaying;
    if (swaying) startSway();
    else if (swayT) {
      clearTimer(swayT);
      swayT = 0;
    }
    stats.renderMs = clock() - t0;
    stats.renders++;
    // 读过的边带先留着当旧的用，空闲时再换（见 shotStale）；闪电那一遍（quiet）也一样，只是不排重画
    if (shots.size || softShots.size) {
      shotStale = true;
      shotGen++;
      if (!quiet && !shotT) {
        shotT = 1;
        whenCalm(refreshShots);
      }
    } else shotDirty = true;
    if (!quiet) drawMotes();
    if (!quiet) warmNextGobo();
    // 光变了：记号那一层重画一次（坐标字按新的亮度挑墨）；盘面的 key 没变，不会再算光
    if (o.onLight && !relit && !quiet) {
      relit = true;
      queueMicrotask(() => {
        relit = false;
        o.onLight();
      });
    }
  }

  /** 量一次算光多久（毫秒，中位数）：画 n 遍，每遍读回一个像素逼它真的画完（gl.finish() 不可靠）。at：按白天还是夜里的光量（量完画面留在那个光上，测试、量时间用）。 */
  /** at：「day」「night」（晴天白天、夜里），或者 { phase, weather }。 */
  const skyFor = (at) => (at && typeof at === "object" ? at : at === "night" ? { phase: 1, weather: "clear" } : at === "day" ? { phase: 0, weather: "clear" } : sky);
  function bench(n = 9, at = sky) {
    if (!G || mode !== "gl") return null;
    const L = lightsOf(skyFor(at), theme.dark, lightOpts());
    const ts = [];
    for (let i = 0; i < n; i++) {
      const t0 = performance.now();
      G.drawLights(L, drawArgs(), setGobo);
      G.pixel();
      ts.push(performance.now() - t0);
    }
    ts.sort((p, q) => p - q);
    return ts[Math.floor(n / 2)];
  }

  /** 同上，但连画 n 遍只读回一次、除以 n（光照本身的成本，不算每次等 GPU 回话的那段）。 */
  function benchBatch(n = 15, at = sky) {
    if (!G || mode !== "gl") return null;
    const L = lightsOf(skyFor(at), theme.dark, lightOpts());
    G.pixel();
    const t0 = performance.now();
    for (let i = 0; i < n; i++) G.drawLights(L, drawArgs(), setGobo);
    G.pixel();
    return (performance.now() - t0) / n;
  }

  /**
   * 效果层的一颗子（落下的、被震的、抬起悬着的、走着的、碎块剪的）打过光的样子：在棋盘坐标 at 那一点、按现在的光，
   * 用同一个着色器把这颗子单独算一次（底下是盘面那么高的平地，只留子本身，底和影子不要——影子照旧由效果层按场景光画），
   * 按 key、大小、位置（6 像素一格）、光缓存。spec：{ key, r（CSS 像素，按档取的半径）, at: [x, y],
   * albedo(g, x, y, r)（底色）, relief(hg, mg, enc, top, x, y, r)（高度、材质）, near?（同一样东西的组名：缺这一格时可以借
   * 同组附近的一张，比如同色的子不管哪种纹路）, far?（动着的大件：附近没有就借同组最近的，不管多远） }。回 { cv, side }（side 是 CSS 边长）；
   * 没在算光（2d、还没合成过）回 null，画的人照老样子画。
   */
  function litSprite(spec) {
    return litSprites([spec], true)[0];
  }

  /** 摆新盘那一段要的小图：缓存里有的给，没有的排着读（不当场等），先回 null。 */
  function softSprites(specs) {
    const lk = lightKey(calm);
    const miss = specs.filter((spec) => !sprites.has(spriteKey(spec, lk)) && !spriteFlying.has(spriteKey(spec, lk)));
    // 马上要重新合成：现在的光是上一张桌子的，算了也作废（合成完 onLight 会再来要）
    if (miss.length && !queued) {
      softPend++;
      litSprites(miss, false, { done: softLand });
    }
    return specs.map((spec) => sprites.get(spriteKey(spec, lk)) ?? null);
  }

  /**
   * 换棋种摆新盘那一段（softSwap 到 softReady）：要从显卡读回的（坐标底下多亮、悬着的子）都不当场等，
   * 先回 null 照不打光的画，读好了再画一遍。当场等显卡时主线程停着几十到几百毫秒，盖着的动画跟着停。
   */
  let soft = false;
  let softPend = 0;
  /** 有几处正等显卡排空（drained）。 */
  let draining = 0;
  /** 摆新盘、等显卡排空时的读回不等「动静停了」：换棋种那一整段都算在动，等它就是互相等。 */
  function rush() {
    return soft || draining > 0;
  }
  /** @type {(() => void) | null} */
  let softCb = null;
  function softLand() {
    softPend = Math.max(0, softPend - 1);
    if (!softPend) softDone();
  }
  function softDone() {
    if (!soft) return;
    soft = false;
    o.onLight?.();
    const cb = softCb;
    softCb = null;
    cb?.();
  }

  /** 小图按哪种光算的（窗影有没有）：key 里带着，收起新局笺、光换回来时照用。 */
  const lightKey = (/** @type {boolean} */ c) => (c ? "calm" : "open");
  const spriteKey = (spec, lk) => {
    const [cx, cy] = spriteCell(spec.at);
    return `${spec.key}|${spec.r}|${cx}|${cy}|${lk}`;
  };
  const spriteGrp = (spec) => `${spec.near ?? spec.key}|${spec.r}`;

  /**
   * 一颗一颗要的（动着的子、落下途中的子）缓存里没有这一格时：先借同一组 NEAR_CELLS 格以内最近的那张（光在这么近的地方差不出来），
   * 这一格准确的那张等动静停了、空闲时成批算（不等显卡读回）。当场现算要读回，碰上显卡正忙（刚开局、刚算完一整张光）一次要等几十上百毫秒。
   */
  let nearT = 0;
  const nearTodo = new Map();
  function nearOf(spec, lk) {
    const [gx, gy] = spriteCell(spec.at);
    const grp = spriteGrp(spec);
    let best = null;
    // far：动着的大件（换位的罐）附近没有就借同组最近的一张，哪怕隔得远（动着看不出光差一点）
    let bd = spec.far ? Infinity : NEAR_CELLS + 1;
    for (const [k, m] of spriteMeta) {
      if (m.grp !== grp || m.lk !== lk) continue;
      const d = Math.max(Math.abs(m.cx - gx), Math.abs(m.cy - gy));
      if (d < bd) {
        bd = d;
        best = sprites.get(k) ?? null;
      }
    }
    return best;
  }
  function deferExact(key, spec) {
    nearTodo.set(key, spec);
    if (nearT) return;
    nearT = 1;
    whenCalm(() => {
      nearT = 0;
      if (mode !== "gl" || !sceneKey) return void nearTodo.clear();
      const list = [...nearTodo.values()].slice(-SPRITE_MAX);
      nearTodo.clear();
      litSprites(list, false, { done: () => {} });
    });
  }

  /** 在路上的（不等显卡读回、还没回来的）小图的 key：同一张不重复排。 */
  const spriteFlying = new Set();

  /**
   * 同 litSprite，一批：缓存里没有的一起算、只读回一次（G.offscreenMany）。回的和 specs 一一对应。
   * near：缺的那一格先借附近的（nearOf），准确的空闲时再算。
   * opt.calm：按哪种光算（默认现在的；预热开局以后的小图时新局笺还开着，按 false 算）。
   * opt.done(out)：给了就不等显卡读回（有 WebGL2 时）：现在回的里只有缓存里有的，算好的读回来以后放进缓存、交给 done。
   */
  function litSprites(specs, near = false, opt = {}) {
    if (!G || mode !== "gl" || !sceneKey || typeof document === "undefined") {
      const none = specs.map(() => null);
      opt.done?.(none);
      return none;
    }
    if (soft && !opt.done && G.async) return softSprites(specs);
    const c = opt.calm ?? calm;
    const lk = lightKey(c);
    const out = specs.map(() => null);
    /** 要现算的：key → { at: [specs 的下标], … } */
    const todo = new Map();
    specs.forEach((spec, i) => {
      const key = spriteKey(spec, lk);
      const hit = sprites.get(key);
      if (hit) {
        // 用到了挪到最后（最近用过的最后丢）
        sprites.delete(key);
        sprites.set(key, hit);
        out[i] = hit;
      } else if (todo.has(key)) todo.get(key).idx.push(i);
      else if (near && (out[i] = nearOf(spec, lk))) deferExact(key, spec);
      else if (opt.done && spriteFlying.has(key)) return;
      else todo.set(key, { key, spec, idx: [i] });
    });
    if (!todo.size) {
      opt.done?.(out);
      return out;
    }
    // 2 倍像素就够（子抬起来最多放大到 1.43 倍）
    const sc = quality.sprite;
    const mk = (pw) => {
      const cv = make(pw, pw);
      const g = cv.getContext("2d");
      g.setTransform(sc, 0, 0, sc, 0, 0);
      return [cv, g];
    };
    const top = slabTop();
    const L = c === calm ? cfg() : cfgAs(c);
    const two = !!L.b && L.mix > 0;
    const jobs = [];
    const list = [...todo.values()];
    for (const t of list) {
      const { spec } = t;
      const side = Math.ceil(spec.r * 2.6) + 2;
      const pw = Math.max(1, Math.round(side * sc));
      const [ac, ag] = mk(pw);
      const [hc, hgc] = mk(pw);
      const [mc, mgc] = mk(pw);
      const e = encoder(hmax());
      const m = side / 2;
      spec.albedo(ag, m, m, spec.r);
      hgc.fillStyle = e.hv(top);
      hgc.fillRect(0, 0, side, side);
      mgc.fillStyle = e.mv(theme.slabKind === "paper" ? 0.04 : 0.18);
      mgc.fillRect(0, 0, side, side);
      spec.relief(hgc, mgc, e, top, m, m, spec.r);
      Object.assign(t, { side, pw, ac });
      const piece = { x: bx + spec.at[0] - m, y: by + spec.at[1] - m, w: side, h: side };
      const args = { W, H, dpr: sc, k: k(), hmax: hmax(), ceil: Math.max(ceil, e.peak + 0.5), piece };
      // 这颗的三张图传一次，窗光那一遍、（黄昏）火光那一遍紧跟着画，都用它
      jobs.push({
        w: pw,
        h: pw,
        draw() {
          G.upload(4, ac);
          G.upload(5, hc);
          G.upload(6, mc);
          setGobo(L.a);
          G.draw(L.a, args);
        },
      });
      if (two)
        jobs.push({
          w: pw,
          h: pw,
          draw() {
            setGobo(L.b);
            G.draw(L.b, args);
          },
        });
    }
    const gen = spriteGen;
    /** 读回来的像素做成小图、放进缓存。 */
    const build = (pxs) => {
      list.forEach((t, n) => {
        const { pw, side, ac, spec } = t;
        const px = pxs[two ? n * 2 : n];
        // 黄昏：火光那一遍也算、按比例混（和整张画布一样）
        if (two) {
          const pb = pxs[n * 2 + 1];
          for (let i = 0; i < px.length; i++) px[i] = Math.round(px[i] + (pb[i] - px[i]) * L.mix);
        }
        // 读回来的行是从下往上的：翻过来放进一张 2D 画布，再只留子本身。
        // 先按子的圆裁（clip 再 drawImage），再按底色那张图的不透明处裁（destination-in）：两道都裁，任何一道在哪台机器上不灵，
        // 也不会把整块方的（底下的平地、子往右下投的影）带出来——不然动的那颗子四周一个方框，右、下两边发暗
        const raw = make(pw, pw);
        const rg = raw.getContext("2d");
        const img = rg.createImageData(pw, pw);
        const row = pw * 4;
        for (let y = 0; y < pw; y++) img.data.set(px.subarray((pw - 1 - y) * row, (pw - y) * row), y * row);
        rg.putImageData(img, 0, 0);
        const cv = make(pw, pw);
        const og = cv.getContext("2d");
        og.save();
        og.beginPath();
        og.arc(pw / 2, pw / 2, (spec.r + 0.75) * sc, 0, Math.PI * 2);
        og.clip();
        og.drawImage(raw, 0, 0);
        og.restore();
        og.globalCompositeOperation = "destination-in";
        og.drawImage(ac, 0, 0);
        stats.sprites++;
        const res = { cv, side };
        const [cx, cy] = spriteCell(spec.at);
        sprites.set(t.key, res);
        spriteMeta.set(t.key, { grp: spriteGrp(spec), cx, cy, lk });
        for (const i of t.idx) out[i] = res;
      });
      stats.spriteReads++;
      // 最多留 SPRITE_MAX 张：超了丢最早的（Map 按放进去的先后排）
      while (sprites.size > SPRITE_MAX) {
        const old = sprites.keys().next().value;
        sprites.delete(old);
        spriteMeta.delete(old);
      }
    };
    if (opt.done && G.async) {
      for (const t of list) spriteFlying.add(t.key);
      G.offscreenMany(jobs, (pxs) => {
        for (const t of list) spriteFlying.delete(t.key);
        // 路上光变了、棋盘大小变了（缓存作废过）：这一批是按旧的光算的，不要
        if (pxs && gen === spriteGen && mode === "gl") build(pxs);
        opt.done(out);
      });
      return out;
    }
    build(G.offscreenMany(jobs));
    opt.done?.(out);
    return out;
  }

  /**
   * 闲下来先把这些小图算好，到时候不用当场现算：tag 是哪一批（同一批后来的顶掉先来的），specs() 到时候再取，
   * calm 按哪种光（默认现在的）。动静停了、空闲时一批一起算，不等显卡读回。
   * board-view 画完盘面叫 warmSprites（盘上每颗子在它那一格上的样子，将军一下拿起二三十颗子时用）；
   * 新局页叫 prefetch（开局那一下要用的：天元上落下的子、换位的罐，按收起新局笺以后的光）。
   */
  let warmT = 0;
  const warmOf = new Map();
  function prefetch(/** @type {() => any[] | null} */ specs, /** @type {{ tag?: string, calm?: boolean }} */ { tag = "board", calm: c } = {}) {
    warmOf.set(tag, { specs, calm: c });
    if (warmT || mode !== "gl") return;
    warmT = 1;
    whenCalm(() => {
      warmT = 0;
      if (mode !== "gl" || !sceneKey) return void warmOf.clear();
      const jobs = [...warmOf.values()];
      warmOf.clear();
      // 同一种光的一起算（一次读回）
      for (const lkc of [undefined, false, true]) {
        const list = jobs.filter((j) => j.calm === lkc).flatMap((j) => j.specs() ?? []);
        if (list.length) litSprites(list.slice(-SPRITE_MAX), false, { calm: lkc, done: () => {} });
      }
    });
  }
  const warmSprites = (specs) => prefetch(specs, { tag: "board" });
  /** 正在读的边带（softSwap 里不当场等的）。 */
  const softShots = new Set();
  const bandRect = (/** @type {string} */ name, /** @type {number} */ band, /** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ r) =>
    ({ top: [0, 0, bw, band], bottom: [0, bh - band, bw, band], left: [0, 0, band, bh], right: [bw - band, 0, band, bh] })[name] ?? [x - r, y - r, 2 * r, 2 * r];
  /** 棋盘坐标 (x, y) 附近（边长约 r，字本身那么大）算完光的平均颜色；没在算光回 null。从读回来的那一条边带里取。 */
  function colorAt(x, y, r = 8) {
    if (!G || mode !== "gl" || !sceneKey) return null;
    // 读回来的边带按棋盘记（各自记着读的时候棋盘在哪）：棋盘只挪了位置照用，算过光以后空闲时再换（shotStale）
    const geo = `${bw}|${bh}|${dpr}`;
    if (shotDirty || geo !== shotGeo) {
      shots.clear();
      shotGen++;
      shotDirty = false;
      shotStale = false;
      shotGeo = geo;
    }
    // 只读字底下那一条（坐标都在盘边上）：盘的上、下、左、右四条边带，各读一次；不在边带里的读字那一小块
    const band = Math.ceil(Math.min(bw, bh) * 0.12);
    const name = y < band ? "top" : y > bh - band ? "bottom" : x < band ? "left" : x > bw - band ? "right" : `p${Math.round(x)},${Math.round(y)}`;
    let st = shots.get(name);
    if (!st && soft && G.async) {
      if (queued || softShots.has(name)) return null;
      const rect = bandRect(name, band, x, y, r);
      const b = shotBox(rect);
      if (!b) return null;
      softShots.add(name);
      softPend++;
      G.readAsync(b.x0, b.ry, b.w, b.h, (/** @type {Uint8Array | null} */ data) => {
        softShots.delete(name);
        // 路上又算过一次光的也先用着（空闲时会再换），不然这一遍又要当场读
        if (data && geo === shotGeo) shots.set(name, { ...b, data });
        softLand();
      });
      return null;
    }
    if (!st) {
      const rect = bandRect(name, band, x, y, r);
      const b = shotBox(rect);
      if (!b) return null;
      st = { ...b, data: new Uint8Array(b.w * b.h * 4) };
      G.gl.readPixels(b.x0, b.ry, b.w, b.h, G.gl.RGBA, G.gl.UNSIGNED_BYTE, st.data);
      shots.set(name, st);
    }
    const sum = [0, 0, 0];
    let n = 0;
    for (let j = -2; j <= 2; j++)
      for (let i = -2; i <= 2; i++) {
        const px = Math.round((st.bx + x + (i * r) / 4) * dpr) - st.x0;
        const py = Math.round((st.by + y + (j * r) / 4) * dpr) - st.y0;
        if (px < 0 || py < 0 || px >= st.w || py >= st.h) continue;
        const o = ((st.h - 1 - py) * st.w + px) * 4;
        sum[0] += st.data[o];
        sum[1] += st.data[o + 1];
        sum[2] += st.data[o + 2];
        n++;
      }
    return n ? sum.map((v) => v / n) : null;
  }

  applyShadow();

  /**
   * 光照层自己在 CPU 这边拿着的画布、缓冲一共多大（字节，按 宽 × 高 × 4 算；不含显卡里的贴图、浏览器自己的）：
   * 测试、量内存用。
   */
  function memory() {
    const px = (c) => (c ? c.width * c.height * 4 : 0);
    let sp = 0;
    for (const v of sprites.values()) sp += px(v.cv);
    const out = { maps: px(ALB) + px(HGT) + px(MAT), board: px(BA), table: px(table) + px(slab), gobo: px(gobo), sprites: sp, spriteCount: sprites.size, readback: [...shots.values()].reduce((a, v) => a + v.data.byteLength, 0) };
    out.total = out.maps + out.board + out.table + out.gobo + out.sprites + out.readback;
    return out;
  }

  return {
    memory,
    colorAt,
    litSprite,
    litSprites,
    warmSprites,
    prefetch,
    board,
    /**
     * 桌上的摆件：list 是 web/feel-props.js propsFor 给的（#wrap 里的 CSS 像素），paint 是 { albedo(a, list), relief(hg, mg, e, list) }。
     * key 变了就作废这一遍的合成（下一次 board-view 的 begin 会重画、合成、算光）；回 true 表示变了（main.js 接着重画一次）。
     */
    /**
     * 刻在盘边上的字（这一局的按钮）：list 见 carve；key 变了就作废这一遍的合成，回 true 表示变了（main.js 接着重画一次）。
     */
    setCarve(list, key) {
      if (key === carveK) return false;
      carve = list;
      carveK = key;
      sceneKey = "";
      return true;
    },
    setProps(list, key, paint) {
      propsPaint = paint ?? propsPaint;
      if (key === propsK) return false;
      props = list;
      propsK = key;
      sceneKey = "";
      return true;
    },
    /** 走光照层吗（WebGL 在、没退回 2d）。 */
    on: () => mode === "gl",
    mode: () => mode,
    /** 现在是白天、黄昏还是夜里（光影「关」时照钟说）。 */
    time: () => timeOfPhase(sky ? sky.phase : phaseOf(now(), place)),
    /** 现在的光：{ phase（0 白天 … 1 夜里）, weather（clear / cloudy / rain / storm / snow）}；光影「关」时 null。 */
    sky: () => (sky ? { ...sky } : null),
    /**
     * 屋外现在什么样（「环境」环境声问的）：不看光影那一项设置——光影「只跟主题」「关」时外面照样下雨。
     * 回 { phase, weather, kind（Cirra 给的天气种类，分小雨和雨用；调试页指定时是 null） }；调试页指定着光就照指定的；
     * 在游历里照这一层的天（光影关着、「只跟主题」时也是：窗外照旧）。
     */
    liveSky: () => (forced ? { ...forced, kind: null } : journeySky ? { ...journeySky, kind: journeyKind } : { ...skyOf({ date: now(), place, kind, setting: "live" }), kind }),
    /** 城市的经纬度（没设 null）。 */
    place: () => (place ? { ...place } : null),
    /** 光可能变了时叫 f（钟走到下一档、天气和城市到了、调试页指定、换设置、暂停回来）。回取消的函数。 */
    onSky(f) {
      skyWatchers.add(f);
      return () => skyWatchers.delete(f);
    },
    /** 闪电亮起那一下叫 f（雷声晚一点到）。回取消的函数。 */
    onFlash(f) {
      flashWatchers.add(f);
      return () => flashWatchers.delete(f);
    },
    /** 现在会不会自己闪电（雷雨、走光照层、动效没关、没暂停、看得见）。不会的时候雷声自己排。 */
    flashing: () => stormy(),
    /** 光影那一项设置（main.js 在偏好到了、玩家点了时叫）：换了就交叉淡变；开、关之间换走 onMode（main.js 重新排一次）。 */
    setSetting(v) {
      const next = isLighting(v) ? v : "live";
      if (next === setting) return;
      setting = next;
      const m = modeOf();
      if (m !== mode) {
        sky = skyNow();
        dropSprites();
        setMode(m);
        scheduleFlash();
        tell(skyWatchers);
      } else checkTime();
      schedule();
    },
    setting: () => setting,
    /**
     * 静着：新局笺开着时 main.js 叫 setCalm(true)，窗影不画；收起时 setCalm(false)，换光那样 2 秒淡回来。
     */
    setCalm(v) {
      const next = !!v;
      if (next === calm) return;
      const prev = mode === "gl" && sceneKey && motionOf() !== "off" && !paused ? snapshot() : null;
      calm = next;
      // 小图的 key 里带着是哪种光（窗影有没有，litSprites 的 lk）：不用扔，回到另一种光时照用
      applyShadow();
      if (mode === "gl" && sceneKey) render();
      if (prev) fadeOut(prev);
    },
    calm: () => calm,
    /**
     * Cirra 那边的城市、天气（src/sky.ts 报来的）：place 是 { lat, lon } 或 null（没设城市），kind 是天气种类或 null
     * （没给天气权限、拿不到）。变了就交叉淡变。
     */
    setSky(next = {}) {
      if ("place" in next) place = hasPlace(next.place) ? { lat: next.place.lat, lon: next.place.lon } : null;
      if ("kind" in next) kind = typeof next.kind === "string" ? next.kind : null;
      checkTime();
    },
    /**
     * 调试页：临时指定光（{ phase: 0 白天 … 1 夜里, weather: clear / cloudy / rain / storm / snow, wind?: true 大风 / 米/秒 }），null 照实际。
     * 不改设置、偏好（只在内存里）；换了照样交叉淡变、雷雨照样排闪电。
     */
    force(next) {
      forced = next ? withWind({ phase: Math.min(1, Math.max(0, Number(next.phase) || 0)), weather: weatherOf(next.weather) }, next.wind) : null;
      checkTime();
    },
    /**
     * 游历这一层的天：{ phase: 0 白天 … 1 夜里, kind: Cirra 的天气种类（或 weather）, wind?: true 大风 }，null 回到实际的。和上一次一样就什么都不做
     * （main.js 每次 render 都叫）；变了交叉淡变（FADE_MS）。不要天气权限、不进设置。
     */
    journey(next) {
      const j = next ? withWind({ phase: Math.min(1, Math.max(0, Number(next.phase) || 0)), weather: weatherOf(next.kind ?? next.weather) }, next.wind) : null;
      const jk = next ? (next.kind ?? null) : null;
      if (j === journeySky || (j && journeySky && j.phase === journeySky.phase && j.weather === journeySky.weather && j.wind === journeySky.wind && jk === journeyKind)) return;
      journeySky = j;
      journeyKind = jk;
      checkTime();
    },
    /** 游历这一层的天（不在游历里 null）。 */
    journeySky: () => (journeySky ? { ...journeySky } : null),
    /** 调试窗口指定着的光（没指定 null）。 */
    forced: () => (forced ? { ...forced } : null),
    /** 宿主暂停（全屏、打游戏）：不闪电；回来时对一下钟。 */
    pause(p) {
      paused = !!p;
      if (paused) dropOverlays();
      else checkTime();
      scheduleFlash();
      startDrift();
      startSway();
    },
    /** 没人在跟前（web/ambient-idle.js）：会自己动的（浮尘、树影、火光）停；回来接着。 */
    setStill(s) {
      if (still === !!s) return;
      still = !!s;
      startDrift();
      startSway();
    },
    /** 深色主题吗（象棋硝烟挑颜色）。 */
    dark: () => theme.dark,
    /** 测试：平时的浮尘那一张在不在、画了几颗。 */
    motes: () => ({ on: !!motesCv, n: motesN }),
    /** 测试、看数：会动的那一层在不在转、上一回画了几颗浮尘、转过几回、每回多少毫秒。 */
    drift: () => ({ on: !!driftCv, timer: !!driftT, homes: driftList.length, ...driftStat, avgMs: driftStat.ticks ? driftStat.ms / driftStat.ticks : 0 }),
    /** 测试、看数：窗上的雨滴往下滑：几颗、能从哪儿滑几处、重拼过几次、一共重拼多少像素、多少毫秒。 */
    rainSlide: () => {
      const gb = sky && mode === "gl" ? goboOf(cfg().a) : null;
      return { n: rainSlots.length, live: !!rainLast, spots: (gb && goboMeta.get(gb)?.spots.length) ?? 0, at: rainLast ? rainNow.map((d) => ({ ...d })) : [], ...rainStat };
    },
    /** 窗外的鸟落下时叫（「环境」叫一声）。返回取消的函数。 */
    onBird(f) {
      birdWatchers.add(f);
      return () => birdWatchers.delete(f);
    },
    /** 调试页「来只鸟」：现在就来一趟（要在摇着、晴阴的白天）；回来了没有。 */
    birdNow: () => !visit && treeOk() && !!birdsKind() && startVisit(),
    /** 测试、看数：鸟在不在、排着没有、能落的地方几处、来过几趟、落下几回、重拼过几次窗影、一共多少毫秒。 */
    birds: () => {
      const gb = sky && mode === "gl" ? goboOf(cfg().a) : null;
      return { visit: !!visit, timer: !!birdT, perches: (gb && goboMeta.get(gb)?.perches.length) ?? 0, kind: birdsKind(), at: visit ? birdsNow.map((b) => ({ ...b })) : [], ...birdStat };
    },
    /** 测试、看数：树影摇不摇（timer 排着没有、画面上是不是摇着的那一帧）、摇过几帧、每帧多少毫秒（CPU 这边）。 */
    sway: () => ({ timer: !!swayT, shown: swayShown, cached: swayCached, ...swayStat, avgMs: swayStat.ticks ? swayStat.ms / swayStat.ticks : 0, ...swayCfg() }),
    /**
     * 「环境」的炭火噼啪响了一声：火光跟着亮一下（只有炭火的夜里、火光在跳的时候）。回记下了没有。
     */
    crackle() {
      const L = sky && mode === "gl" ? cfg() : null;
      if (!L || flameIn(L) !== "brazier" || !swayOk(L)) return false;
      const t = swayClock.now() / 1000;
      flares = [...flares.filter((s) => t - s < 3), t].slice(-FLAME.flares);
      flameStat.flares++;
      return true;
    },
    /** 测试、看数：夜里点的哪种火（没有 null）、跳到的亮度、光源晃到哪（光照画布的 CSS 像素）、那是哪一刻（秒）、亮过几次噼啪。 */
    flame: () => ({ kind: sky && mode === "gl" ? flameIn(cfg()) : null, ...flameStat }),
    /**
     * 量摇一帧（树影摇、火光跳）多久（毫秒，连画 n 遍只读回一次、除以 n），和整张重算（benchBatch）比。走光照层、有窗影或火光时才有数。
     * 有火光时光源每帧在挪，阴影跟着重算（和 drawSway 一样走 "write"）。
     */
    benchSway(n = 15) {
      if (!G || mode !== "gl") return null;
      const L = cfg();
      const tree = hasGobo(L);
      if (!tree && !flameIn(L)) return null;
      G.setSway(tree ? swayArgs() : null);
      G.drawLights(L, drawArgs(), setGobo, "write");
      G.pixel();
      const t0 = performance.now();
      for (let i = 0; i < n; i++) {
        if (tree) G.setSway({ ...swayArgs(), ph: [i * 0.3, i * 0.41, i * 0.87] });
        const fl = !!flameIn(L);
        const d = fl ? [((i % 5) - 2) * k(), ((i % 3) - 1) * k(), 0] : null;
        G.drawLights(flickerAll(L, 1 + 0.01 * ((i % 5) - 2), d), drawArgs(), setGobo, fl ? "write" : "read");
      }
      G.pixel();
      const ms = (performance.now() - t0) / n;
      swayCached = true;
      swayShown = true;
      return ms;
    },
    /** 测试：叠着的两张在不在、淡变和闪电各有过几次；flashNow() 马上闪一下。 */
    overlays: () => ({ fade: !!fadeCv, flash: !!flashCv, flashTimer: !!flashT, ...fx }),
    flashNow: () => flash(),
    /** 开始摆新盘：从显卡读回的都不当场等（见 soft）。 */
    softSwap() {
      soft = mode === "gl" && !held && !!G?.async;
      if (!soft) return;
      shots.clear();
      shotGen++;
    },
    /** 新盘摆完了：光算好、要读的都读好、照着画完再叫 cb；最多等 max 毫秒（没读好的读好了再补，那时 cb 收到 false）。 */
    softReady(/** @type {(ok: boolean) => void} */ cb, max = 500) {
      if (!soft) return cb(true);
      let called = false;
      const once = (/** @type {boolean} */ ok) => {
        if (called) return;
        called = true;
        cb(ok);
      };
      softCb = () => once(true);
      timer(() => once(false), max);
      // 光在这一段末尾的微任务里算，要读什么那时才知道
      void yieldTask().then(() => soft && !softPend && softDone());
    },
    /** 显卡把排着的都做完了再叫 cb（最多等 max 毫秒）：新桌面刚画完，显卡还在忙，这时起动画会顿。 */
    drained(/** @type {() => void} */ cb, max = 400) {
      if (mode !== "gl" || held || !G?.async) return cb();
      let called = false;
      draining++;
      const once = () => {
        if (called) return;
        called = true;
        draining--;
        cb();
      };
      timer(once, max);
      // 这一帧画的要到下一帧才交给显卡：隔一帧再排在它后面读一个点
      requestAnimationFrame(() => requestAnimationFrame(() => (G && mode === "gl" ? G.readAsync(0, 0, 1, 1, once) : once())));
    },
    /** 开窗那一段先不算光（o.hold），等 release()。光影没开着（2d）时不算等着。 */
    held: () => held && mode === "gl",
    release() {
      held = false;
    },
    warmWood,
    begin,
    commit,
    resize,
    refresh,
    /** 看一下钟（宿主 onResume 等）。 */
    checkTime,
    /** 算过几次光、合成过几次（测试看：静着不涨）。 */
    stats: () => ({ ...stats }),
    bench,
    benchBatch,
    /** 精度：fine（产品）或 low（测试、截图）。 */
    quality: () => quality.name,
    /** 读光照画布上的一个像素（CSS 像素坐标，左上原点；测试比两次结果用）。 */
    pixel: (x, y) => (G ? G.pixel(Math.round(x * dpr), Math.round((H - y) * dpr) - 1) : null),
    /** 棋盘在光照画布里的位置（测试、截图看）。 */
    geometry: () => ({ W, H, bx, by, bw, bh, dpr, k: k() }),
    /** 棋盘交来的盘面那一块（棋盘坐标；树影在这里淡一半）。 */
    surface: () => (surf ? { ...surf } : null),
    /** 停（测试收尾）。 */
    destroy() {
      if (tick) clearTimer(tick);
      tick = 0;
      if (swayT) clearTimer(swayT);
      swayT = 0;
      dropBirds();
      dropOverlays();
      dropMotes();
      offMotion();
      doc?.removeEventListener?.("visibilitychange", onVis);
      setSceneLight(null);
      if (current?.board === board) current = null;
    },
  };
}
