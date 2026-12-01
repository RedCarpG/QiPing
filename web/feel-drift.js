// 平时的环境粒子（设计 docs/board-games-feel.md §14、docs/board-games-lighting.md §3）：光柱里慢慢飘的浮尘、雨天窗光里往下淌的水痕。
// 画在光照层上（web/feel-lighting.js 的 drift），这里只有纯函数：每一颗从哪儿来、t 秒时在哪、多亮。
//   - 浮尘：在照得到的地方（窗光、灯光里，亮的地方多）挑「家」，每颗绕着家极慢地漂（几个周期不同的正弦叠起来，有界、不会漂走），
//     时亮时暗（转着的尘一面反光）。不往下落：真的浮尘在静的屋里几乎不动，看起来是「悬着、微微动」。
//   - 雨天：窗光里几道水痕的影，沿着光照进来的反方向（窗玻璃上往下淌，影子往窗那边走）一走一停地淌，淌到头从上面再来。
//     「模拟的环境都是室内，不用加上雨水」：这里只有窗上水痕的影子，不画屋里的雨。
// 位置都是解析式（同一个 t 同一个样子）；上限 DRIFT.max 颗浮尘、DRIFT.rain 道水痕。

export const DRIFT = Object.freeze({
  /** 最多几颗会动的浮尘（和效果层的 48、灰烬的 32 合起来在整页 120 以内，见 web/feel-dust.js）。 */
  max: 36,
  /** 每秒画几次（浮尘动得极慢，15 次看不出顿；比 60 省四分之三）。 */
  fps: 15,
  /** 雨天最多几道水痕。 */
  rain: 6,
  /** 漂多远（× 光照层的缩放 k，像素）。 */
  roam: [6, 22],
  /** 一次漂一个来回多久（秒）。 */
  period: [7, 19],
  /** 时亮时暗：多久一回（秒）。 */
  glint: [2.5, 6.5],
  /** 浮尘多大（× k，像素半径）。 */
  size: [0.9, 1.9],
});

/** 可重复的随机数。 */
export function rng(seed) {
  let s = (Math.floor(seed * 2654435761) ^ 0x85ebca6b) >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}
const between = (R, [a, b]) => a + (b - a) * R();

/**
 * 挑家：在 W × H 里按 bright(x, y)（0 … 1，照得到多亮）挑最多 n 个点，越亮越容易挑中（试 tries 次）。回 [{ x, y, b }]。
 */
export function homesOf(bright, W, H, n = DRIFT.max, seed = 7, tries = 900) {
  const R = rng(seed);
  const out = [];
  for (let i = 0; i < tries && out.length < n; i++) {
    const x = R() * W;
    const y = R() * H;
    const b = bright(x, y);
    if (b > 0.08 && R() < b) out.push({ x, y, b });
  }
  return out;
}

/** 浮尘（纯函数）：每个家一颗。k：光照层的缩放（盘边长 / 400）。 */
export function driftMotes(homes, seed = 11, k = 1) {
  const R = rng(seed);
  return homes.slice(0, DRIFT.max).map((h) => {
    const T1 = between(R, DRIFT.period);
    const T2 = between(R, DRIFT.period) * 1.37;
    return {
      hx: h.x,
      hy: h.y,
      b: h.b,
      ax: between(R, DRIFT.roam) * k,
      ay: between(R, DRIFT.roam) * k * 0.7,
      w1: (Math.PI * 2) / T1,
      w2: (Math.PI * 2) / T2,
      p1: R() * 6.283,
      p2: R() * 6.283,
      tw: (Math.PI * 2) / between(R, DRIFT.glint),
      tp: R() * 6.283,
      r: between(R, DRIFT.size) * Math.max(0.8, k),
      z: R(),
    };
  });
}

/** 一颗浮尘在 T 秒时（纯函数）：x、y（光照层坐标），a 亮度（0 … 1，已乘上家那儿多亮）。 */
export function driftAt(m, T) {
  const x = m.hx + m.ax * Math.sin(m.w1 * T + m.p1) + m.ax * 0.35 * Math.sin(m.w2 * 2.1 * T + m.p2);
  const y = m.hy + m.ay * Math.sin(m.w2 * T + m.p2) + m.ay * 0.4 * Math.sin(m.w1 * 1.7 * T + m.p1 * 1.3);
  const s = 0.5 + 0.5 * Math.sin(m.tw * T + m.tp);
  return { x, y, a: m.b * (0.3 + 0.7 * s * s) };
}

/**
 * 水痕（纯函数）：在窗光里挑 n 个起点（homes 同 homesOf，只挑窗光里的），dir 是光照进来的方向（影子往哪边落，单位向量），
 * 水痕往 −dir 走（窗玻璃上往下淌，影子往窗那边去）。
 */
export function rainStreaks(homes, dir, seed = 23, k = 1) {
  const R = rng(seed);
  const [dx, dy] = dir;
  return homes.slice(0, DRIFT.rain).map((h) => ({
    x0: h.x,
    y0: h.y,
    b: h.b,
    ux: -dx,
    uy: -dy,
    /** 一趟走多远、多久（秒）、各趟晚多少。 */
    run: (60 + R() * 70) * k,
    span: 5 + R() * 6,
    ph: R(),
    /** 一走一停：走得快慢起伏多大。 */
    jerk: 0.5 + R() * 0.35,
    jf: 0.9 + R() * 1.1,
    len: (10 + R() * 16) * k,
    w: (1.1 + R() * 0.9) * Math.max(0.8, k),
  }));
}

/** 一道水痕在 T 秒时（纯函数）：头在 (x, y)，往回拖 len 那么长，a 浓淡（走到头前后淡入淡出）。 */
export function streakAt(s, T) {
  // 一趟里走到哪（0 … 1）：速度一快一慢但一直往前（jerk < 1）
  const u = T / s.span + s.ph + (s.jerk * Math.sin(s.jf * T * 6.283)) / (s.jf * 6.283 * s.span);
  const v = u - Math.floor(u);
  const d = v * s.run;
  const a = s.b * Math.min(1, v / 0.12) * Math.min(1, (1 - v) / 0.2);
  return { x: s.x0 + s.ux * d, y: s.y0 + s.uy * d, len: s.len * (0.6 + 0.4 * v), a };
}

/**
 * 窗上的「往下」投到桌上是哪个方向（样片坐标、画布坐标一样，单位向量）。窗子在左上（光从左上照进来），投下来的窗影是上下倒过来的：
 * 窗台那头离墙近（画面左上），窗顶那头落得远（画面右下）。所以玻璃上往下淌的水，影子顺着窗格的竖条朝窗那边走（画面上往上、略偏左）；
 * 窗外往上的东西（鸟的头、飞走），影子顺着竖条往画面下方去。竖条的方向照窗格那张图的斜切（paintGoboTree 的 transform(1, 0.12, 0.38, 1)）。
 */
export const GLASS_DOWN = Object.freeze([-0.355, -0.935]);

// —— 窗上的雨滴往下滑（docs/board-games-lighting.md §2.4、L3 的后一半）——
// 窗影里本来有一层静的、糊开的雨滴（web/feel-lighting.js 的 paintRainDrops）；这里是隔一会儿有一颗「松开」：
// 先冒出来、停一会，一顿一顿地顺着玻璃往下滑一段（影子朝窗那边走，GLASS_DOWN），
// 留一道淡痕，慢慢干掉，再换别处一颗。几颗各走各的周期。纯函数：位置都从种子和周期数算。

export const RAIN_SLIDE = Object.freeze({
  /** 同时几颗（雨、雷雨）。 */
  n: Object.freeze({ rain: 3, storm: 5 }),
  /** 一颗一个周期多久（秒）。 */
  cycle: Object.freeze([4, 9]),
  /** 滑多久（秒）、多远（样片像素）。 */
  move: Object.freeze([0.6, 1.3]),
  dist: Object.freeze([22, 55]),
  /** 多大（样片像素半径）。 */
  r: Object.freeze([4.5, 7.5]),
  /** 冒出来、干掉各多久（秒）。 */
  fadeIn: 0.5,
  fadeOut: 1.6,
  /** 窗上的「往下」投在桌上的方向（GLASS_DOWN）。 */
  down: GLASS_DOWN,
});

/** 这种天气有几颗在滑（weatherOf 的叫法；雨 3、雷雨 5，别的 0）。 */
export const slidesOf = (weather) => (weather === "storm" ? RAIN_SLIDE.n.storm : weather === "rain" ? RAIN_SLIDE.n.rain : 0);

/** n 颗各自的节拍：{ seed, cycle（秒）, ph（错开多少，0…1）}。 */
export function rainSlides(n, seed = 31) {
  const R = rng(seed);
  return Array.from({ length: n }, (_, i) => ({ seed: seed * 101 + i * 7919, cycle: between(R, RAIN_SLIDE.cycle), ph: R() }));
}

/**
 * 一颗在 T 秒时（纯函数）：spots 是窗光照得到的地方 [{ x, y }]（样片坐标）。回 { x, y（头）, x0, y0（起点）, r, a（浓淡 0…1）, k（第几个周期）}；
 * 没地方回 null。一个周期里：冒出来 → 停 → 一顿一顿地滑（快慢起伏，但一直往下）→ 停在那儿、连痕带珠慢慢干掉。
 */
export function slideAt(s, T, spots) {
  if (!spots || spots.length === 0) return null;
  const u = T / s.cycle + s.ph;
  const k = Math.floor(u);
  const t = (u - k) * s.cycle;
  const R = rng(s.seed + k * 977);
  const p = spots[Math.floor(R() * spots.length) % spots.length];
  const r = between(R, RAIN_SLIDE.r);
  const move = between(R, RAIN_SLIDE.move);
  const dist = between(R, RAIN_SLIDE.dist);
  const end = s.cycle - RAIN_SLIDE.fadeOut;
  const t0 = RAIN_SLIDE.fadeIn + R() * Math.max(0.1, end - move - RAIN_SLIDE.fadeIn - 0.3);
  const v = Math.max(0, Math.min(1, (t - t0) / move));
  // 一顿一顿：两三下快、中间慢，但一直往前
  const q = Math.min(1, v + (0.6 * Math.sin(v * Math.PI * 5)) / (Math.PI * 5));
  const d = dist * Math.max(0, q);
  const a = Math.min(1, t / RAIN_SLIDE.fadeIn) * Math.min(1, Math.max(0, (s.cycle - t) / RAIN_SLIDE.fadeOut));
  const [dx, dy] = RAIN_SLIDE.down;
  return { x: p.x + dx * d, y: p.y + dy * d, x0: p.x, y0: p.y, r, a, k };
}

// —— 窗外的树影摇（docs/board-games-lighting.md §2.4、L3）——
// 树影烘在窗影那张图里（web/feel-lighting.js 的 paintGoboTree）；摇的时候着色器把「树」那一层按这里给的位移错开取样，
// 窗格不动。位移离树根（画面右边外）越远越大，几处叶子的相位不一样（看起来是一簇簇在动，不是整张图平移）。
// 风多大：按天气种类定一份；另外天上可以带风速（米/秒，sky.wind：调试窗口、游历的「大风」是 GALE，
// 以后主线的天气接口给了真风速也走这里），风和天气两样取大的——下雨又刮大风，摇得比只下雨大。

export const SWAY = Object.freeze({
  /** 每秒画几次（摇得慢，12 次看不出顿）。 */
  fps: 12,
  /** 各种天气摇多大（样片像素，× 光照层的缩放 k）、多快（倍数）。 */
  weather: Object.freeze({
    clear: Object.freeze({ amp: 3.4, speed: 1 }),
    cloudy: Object.freeze({ amp: 4.2, speed: 1.1 }),
    snow: Object.freeze({ amp: 3, speed: 0.85 }),
    rain: Object.freeze({ amp: 7.5, speed: 1.35 }),
    storm: Object.freeze({ amp: 12, speed: 1.75 }),
  }),
  /** 有风速时：0 米/秒摇多大、到 at 米/秒摇多大（max，中间线性）。 */
  wind: Object.freeze({ calm: 2.6, max: 14, at: 14 }),
  /** 一个来回多久（秒，× 1 / speed）。 */
  period: 3.4,
  /** 一阵风：多久一回（秒）、风大的时候摇幅大多少（倍）。 */
  gust: Object.freeze({ period: 9.7, gain: 0.45 }),
});

/** 「大风」多少米/秒（调试窗口、游历叠在天气上的那一档；七级风上下）。 */
export const GALE = 12;

/** 天上带的风：true 当大风（GALE），不小于 0 的数照用（米/秒），别的（没有、不认得）回 null。 */
export function windOf(v) {
  if (v === true) return GALE;
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;
}

/**
 * 这种天气（web/feel-lighting.js 的 weatherOf：clear / cloudy / rain / storm / snow，闪电那一下 flash 当 storm）摇多大：
 * { amp（样片像素）, speed（倍数）}。wind 是风速（米/秒，windOf 认得的）：有就按风速再算一份，两份取大的。
 */
export function swayOf(weather, wind = null) {
  const w = SWAY.weather[weather === "flash" ? "storm" : weather] ?? SWAY.weather.clear;
  const v = windOf(wind);
  if (v === null) return { amp: w.amp, speed: w.speed };
  const W = SWAY.wind;
  const s = Math.min(1, v / W.at);
  return { amp: Math.max(w.amp, W.calm + (W.max - W.calm) * s), speed: Math.max(w.speed, 0.9 + 0.9 * s) };
}

/** 着色器里叠的三个正弦各转多快（倍数）。 */
export const SWAY_HARM = Object.freeze([1, 1.37, 2.3]);

/**
 * t 秒时摇到哪儿：{ x, y（这一刻的摇幅，样片像素；横的小、竖的大）, ph（三个正弦的相位，弧度，各自折回 0…2π）}。
 * 解析式：同一个 t 同一个样子，有界。摇幅跟着「一阵风」起落（两个周期不同的正弦叠起来，不会整齐地一下一下）。
 * 相位在这里折回 0…2π 再交给着色器：t 是钟的秒数（十几亿），着色器里的 32 位浮点放不下，直接传进去 sin 就不动了。
 */
export function swayAt(sw, t) {
  const tau = Math.PI * 2;
  const G = SWAY.gust;
  const gust = 1 + G.gain * (0.6 * Math.sin((tau * t) / G.period) + 0.4 * Math.sin((tau * t) / (G.period * 0.43) + 1.7));
  const a = sw.amp * gust;
  // 折回时先按「圈数」取小数部分（t 很大时也准），再乘 2π
  const turns = (t * sw.speed) / SWAY.period;
  const ph = SWAY_HARM.map((h) => {
    const n = turns * h;
    return (n - Math.floor(n)) * tau;
  });
  return { x: a * 0.45, y: a, ph };
}

/** 摇幅最大能到多少（样片像素，给测试和文档）。 */
export const swayMax = (sw) => sw.amp * (1 + SWAY.gust.gain);
