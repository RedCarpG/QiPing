// 字压在摆件上时字底下那层雾的形状（main.js 的 renderHazes 摆、css/table.css 的 .prop-haze 上色）：
// 盖住字的一团、旁边几团淡的，形状和浓淡按种子定（同一样字每次一样，窗口变大变小只跟着挪），遮罩是这几团椭圆渐变叠起来。

/** 字串成一个种子（FNV-1a）：同一样字每次一样，雾的形状不跳。 */
export function hazeSeed(/** @type {string} */ str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}
/** 按种子出一串 0–1 的数（mulberry32）。 */
export function hazeRand(/** @type {number} */ seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** 雾往字外头多铺多少（CSS 像素，横、竖；每团再按种子多出 0–HAZE_JIT 倍）。 */
const HAZE_REACH = [30, 18];
const HAZE_JIT = 0.6;
/** 盖字那一团：实的那一圈以外淡出的那一段，比只按 HAZE_REACH 铺时宽几倍（宽了边上羽化得开）。 */
const HAZE_FEATHER = 3.5;
/**
 * 一样字压着摆件的那一截（r）上的几团雾：一团盖住整截字（中间那一圈是实的，字的对比度靠它），旁边按种子再散两三团淡的，
 * 合起来边上不齐、不成一条横带。回每团的椭圆（中心、两个半径、实到哪、多浓）。
 * @param {{ x0: number, y0: number, x1: number, y1: number }} r
 * @param {number} seed
 */
export function hazeBlobs(r, seed) {
  const rnd = hazeRand(seed);
  const cx = (r.x0 + r.x1) / 2;
  const cy = (r.y0 + r.y1) / 2;
  const hw = Math.max(4, (r.x1 - r.x0) / 2);
  const hh = Math.max(4, (r.y1 - r.y0) / 2);
  const a = hw * 1.2 + HAZE_REACH[0] * (1 + rnd() * HAZE_JIT);
  const b = hh * 1.2 + HAZE_REACH[1] * (1 + rnd() * HAZE_JIT);
  // 字的四个角都落在实的那一圈里；实的那一圈不动，往外淡出的那一段拉宽到 HAZE_FEATHER 倍（整个椭圆照比例放大），边上看不出一圈
  const s0 = Math.min(0.9, Math.hypot(hw / a, hh / b) + 0.06);
  const k = HAZE_FEATHER - (HAZE_FEATHER - 1) * s0;
  const out = [{ cx, cy, a: a * k, b: b * k, solid: s0 / k, peak: 1 }];
  const n = 2 + Math.floor(rnd() * 2);
  for (let i = 0; i < n; i++) {
    const side = rnd() < 0.5 ? -1 : 1;
    out.push({
      cx: cx + side * hw * (0.3 + rnd() * 0.7),
      cy: cy + (rnd() - 0.5) * (hh * 2 + HAZE_REACH[1]),
      a: (hw * 0.5 + HAZE_REACH[0]) * (0.7 + rnd() * 0.7),
      b: (hh * 0.8 + HAZE_REACH[1]) * (0.7 + rnd() * 0.6),
      solid: 0.15,
      peak: 0.3 + rnd() * 0.3,
    });
  }
  return out;
}
/** 雾从实的那一圈到边上的淡法：[走到哪（0 实处、1 边上）, 还剩几成]，1 − smoothstep。 */
const HAZE_FADE = [0, 0.2, 0.4, 0.6, 0.8].map((f) => [f, Math.round((1 - f * f * (3 - 2 * f)) * 1000) / 1000]);

/**
 * 几团雾合起来的外框（CSS 像素）。
 * @param {{ cx: number, cy: number, a: number, b: number }[]} blobs
 */
export function blobsBox(blobs) {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const o of blobs) {
    x0 = Math.min(x0, o.cx - o.a);
    y0 = Math.min(y0, o.cy - o.b);
    x1 = Math.max(x1, o.cx + o.a);
    y1 = Math.max(y1, o.cy + o.b);
  }
  return { x0, y0, x1, y1 };
}

/**
 * 遮罩：每团一层椭圆渐变（实的那一圈往外按 HAZE_FADE 淡到没有），几层叠起来；(l, t) 是这块雾左上角。
 * @param {{ cx: number, cy: number, a: number, b: number, solid: number, peak: number }[]} blobs
 * @param {number} l
 * @param {number} t
 */
export function hazeMask(blobs, l, t) {
  const p = (/** @type {number} */ v) => Math.round(v * 100);
  const c = (/** @type {number} */ al) => `rgb(0 0 0 / ${Math.round(al * 100) / 100})`;
  return blobs
    .map((o) => {
      const s = o.solid;
      const stops = HAZE_FADE.map(([f, k]) => `${c(o.peak * k)} ${p(s + (1 - s) * f)}%`).join(", ");
      return `radial-gradient(${Math.round(o.a)}px ${Math.round(o.b)}px at ${Math.round(o.cx - l)}px ${Math.round(o.cy - t)}px, ${stops}, transparent)`;
    })
    .join(",");
}
