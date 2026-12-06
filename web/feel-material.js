// @ts-check
// 材质（「E6」，设计 docs/board-games-feel.md §6 E6 / A6、§3.1「高光」的材质那一半；样子见 docs/board-games-ui.md「材质」）。
//   子的柔光：五子棋、围棋的黑白子一层大而柔的高光和体积（光从左上来，和 web/feel-light.js 同一个方向）；白子边上带一点暖，
//            黑子右下一弯深处的反光；不发亮、不塑料（没有硬的小亮点）。
//   墨子边上的晕：「宣纸水墨」里黑子落在纸上，边缘一圈极淡的洇（形状每颗不一样，按格子号定）；榧木盘上不洇（主题给 0），只有木的接触影。
//   纸纹 / 盘面：宣纸几十根短纤维 + 左上一道很宽很淡的暖光；榧木盘顺着一个方向的木纹。都很淡，不抢子和格线。
//   象棋木子：每颗子一个木纹角度（grainOf，按开局时的格子定，跟着子走），子面上画木纹、一层清漆似的柔光，字是刻进去的（左上一道暗边、右下一道亮唇）。
//            E3 碎子用的就是这个角度（shardsOf 的 grain），裂口顺着看得见的纹。
// 怎么画：全部画在离屏的小图上（sprite），缓存住；棋盘、效果层（抬起、悬着、碎块）都从同一张图画，所以是同一套材质。
//   只有图没画过（新的大小、新的主题、新的木纹角度）才画一次；局面不变、静着的时候不画、也不排 rAF（这一层没有自己的循环）。
//   renders 记一共画了几张（测试看「静着不画」）。没有 document（单元测试）时 sprite() 回 null，画的人退回直接画。

import { woodSurface2d } from "./feel-wood.js";
const TAU = Math.PI * 2;

/** 木纹角度的范围（弧度）：大致横着，−35° … 35°（和碎子以前的随机角度一样宽）。 */
export const GRAIN_SPAN = 1.2;

/** 离屏图比屏幕上多画几倍（子抬起来最多放大到 1.43 倍，不糊）。 */
export const OVERSAMPLE = 2;

/** 缓存最多几张；超了整个清掉重来（主题、大小换了，旧的就用不上了）。 */
const MAX = 240;

const cache = new Map();
let renders = 0;

/** 确定性的「随机」（和 web/feel-capture.js 的 rng 同一个式子）。 */
export function rand(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

/**
 * 一颗象棋子的木纹角度（弧度，−0.6 … 0.6）：按开局时它在哪一格、是什么子定（纯函数）。
 * 子走了角度跟着走（web/xiangqi-board-view.js 的 grains）；吃掉时把这个角度传给 xqCapture，碎块顺着它裂。
 */
export function grainOf(square, piece) {
  const R = rand(((square + 1) * 2654435761) ^ (((piece & 31) + 7) * 40503));
  R();
  return (R() - 0.5) * GRAIN_SPAN;
}

/** 画过几张、缓存里有几张（测试看）。 */
export function materialStats() {
  return { renders, cached: cache.size };
}

/** 清掉缓存（换主题时；测试也用）。 */
export function clearMaterial() {
  cache.clear();
}

function makeCanvas(w, h) {
  if (typeof document === "undefined") return null;
  const cv = document.createElement("canvas");
  cv.width = Math.max(1, Math.ceil(w));
  cv.height = Math.max(1, Math.ceil(h));
  return cv;
}

/**
 * 取一张缓存的小图；没有就建一张（side 是 CSS 像素的边长，按 dpr × OVERSAMPLE 画），build(g, side) 在 CSS 像素坐标里画。
 * 回 { cv, side } 或 null（没有 document）。
 */
export function sprite(key, side, dpr, build, { over = OVERSAMPLE } = {}) {
  const k = `${key}|${side.toFixed(1)}|${dpr}|${over}`;
  const hit = cache.get(k);
  if (hit) return hit;
  const scale = dpr * over;
  const cv = makeCanvas(side * scale, side * scale);
  const g = cv?.getContext("2d");
  if (!cv || !g) return null;
  g.setTransform(scale, 0, 0, scale, 0, 0);
  build(g, side);
  renders++;
  if (cache.size >= MAX) cache.clear();
  const out = { cv, side };
  cache.set(k, out);
  return out;
}

/**
 * 小图的大小按档取（往下取到 QUANT 的倍数）：拖着改窗口大小时格距一直在变，按档取就只在跨档时重画一次，
 * 画的时候按真大小放大一点（OVERSAMPLE 够用，不糊；往下取所以子上的字只会比画小图时大，13 像素的下限还在）。
 * 子的半径用 quant(格距 × 半径比)，盘面用 quant(画布边长, 16)。
 */
export const QUANT = 3;
export const quant = (v, q = QUANT) => Math.max(q, Math.floor(v / q) * q);

/** 把小图画到 (x, y) 为中心、边长 side 的地方（side 是放大以后的）。 */
export function stamp(g, sp, x, y, side) {
  const q = g.imageSmoothingQuality;
  g.imageSmoothingQuality = "high";
  g.drawImage(sp.cv, x - side / 2, y - side / 2, side, side);
  g.imageSmoothingQuality = q;
}

// —— 颜色小工具 ——

/** "#rrggbb" / "rgb(r g b / a)" / "rgba(r, g, b, a)" → [r, g, b, a]；认不出回 null。 */
export function rgba(c) {
  const s = String(c ?? "").trim();
  const hex = /^#([0-9a-f]{6})$/i.exec(s);
  if (hex) return [0, 2, 4].map((k) => parseInt(hex[1].slice(k, k + 2), 16)).concat(1);
  const m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i.exec(s);
  if (!m) return null;
  const a = m[4] === undefined ? 1 : m[4].endsWith("%") ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
  return [+m[1], +m[2], +m[3], a];
}
/** 颜色换个不透明度（乘 k）。 */
export function alphaOf(c, k) {
  const p = rgba(c);
  if (!p) return c;
  return `rgb(${p[0]} ${p[1]} ${p[2]} / ${Math.max(0, Math.min(1, p[3] * k)).toFixed(3)})`;
}
/** 两个颜色按 t 混（0 是 a）。 */
export function mixOf(a, b, t) {
  const p = rgba(a);
  const q = rgba(b);
  if (!p || !q) return a;
  const f = (i) => Math.round(p[i] + (q[i] - p[i]) * t);
  return `rgb(${f(0)} ${f(1)} ${f(2)} / ${(p[3] + (q[3] - p[3]) * t).toFixed(3)})`;
}

/**
 * 读材质变量（三个棋盘的 readColors 里叫；变量都在主题里，见 web/theme.css「材质」一段）。v 是 (名字, 后备) → 字符串。
 * 这里不直接写 v("--…")：test/theme.test.ts 只认 board-view.js 里写出来的名字，所以每个 board-view 自己读、传进来。
 */
export function matOf(o) {
  const num = (s, d) => {
    const n = Number.parseFloat(s);
    return Number.isFinite(n) ? n : d;
  };
  return {
    surface: String(o.surface || "none").trim(),
    fiber: num(o.fiber, 0),
    fiberInk: o.fiberInk || "rgb(60 45 30)",
    sheen: o.sheen || "transparent",
    bleed: num(o.bleed, 0),
    bleedInk: o.bleedInk || "rgb(20 14 8)",
    gloss: num(o.gloss, 0),
    warm: o.warm || "transparent",
    deep: o.deep || "transparent",
  };
}

// —— 子：柔光和体积 ——

/**
 * 在 (cx, cy) 画一颗有材质的子（半径 r，CSS 像素）：底色渐变、体积（右下暗一点）、大而柔的高光（左上）、
 * 黑子右下一弯深处的反光、白子边上一点暖、外圈。c 是棋盘的颜色（black/blackHi/blackRim/white/whiteHi/whiteRim），m 是 matOf()。
 */
export function paintStone(g, cx, cy, r, color, c, m) {
  const black = color === 1;
  const gl = m.gloss;
  g.save();
  g.beginPath();
  g.arc(cx, cy, r, 0, TAU);
  g.clip();
  // 底色：光从左上来
  const base = g.createRadialGradient(cx - r * 0.34, cy - r * 0.38, r * 0.06, cx, cy, r);
  if (black) {
    base.addColorStop(0, c.blackHi);
    base.addColorStop(0.42, mixOf(c.black, c.blackHi, 0.3));
    base.addColorStop(1, c.black);
  } else {
    base.addColorStop(0, c.whiteHi);
    base.addColorStop(0.65, c.white);
    base.addColorStop(1, mixOf(c.white, "#8a7d66", 0.5));
  }
  g.fillStyle = base;
  g.fillRect(cx - r, cy - r, r * 2, r * 2);
  if (gl > 0) {
    // 体积：离光远的那一边（右下）沉一点
    const vol = g.createRadialGradient(cx - r * 0.42, cy - r * 0.48, r * 0.3, cx - r * 0.1, cy - r * 0.12, r * 1.3);
    vol.addColorStop(0, "rgb(0 0 0 / 0)");
    vol.addColorStop(0.62, "rgb(0 0 0 / 0)");
    vol.addColorStop(1, `rgb(0 0 0 / ${(black ? 0.4 : 0.2) * gl})`);
    g.fillStyle = vol;
    g.fillRect(cx - r, cy - r, r * 2, r * 2);
    // 白子边上一点暖（像瓷、像蛤碁，不是纯白）
    if (!black && m.warm !== "transparent") {
      const w = g.createRadialGradient(cx - r * 0.2, cy - r * 0.25, r * 0.45, cx, cy, r);
      w.addColorStop(0, alphaOf(m.warm, 0));
      w.addColorStop(1, alphaOf(m.warm, 0.75 * gl));
      g.fillStyle = w;
      g.fillRect(cx - r, cy - r, r * 2, r * 2);
    }
    // 黑子深处的反光：右下靠边一弯（盘面反上来的光，像墨玉里的一点光）
    if (black && m.deep !== "transparent") {
      const d = g.createRadialGradient(cx + r * 0.55, cy + r * 0.62, 0, cx + r * 0.55, cy + r * 0.62, r * 0.75);
      d.addColorStop(0, alphaOf(m.deep, 0.45 * gl));
      d.addColorStop(1, alphaOf(m.deep, 0));
      g.fillStyle = d;
      g.globalCompositeOperation = "lighter";
      g.beginPath();
      g.arc(cx, cy, r, 0, TAU);
      g.arc(cx - r * 0.1, cy - r * 0.12, r * 0.8, 0, TAU, true);
      g.fill();
      g.globalCompositeOperation = "source-over";
    }
    // 大而柔的高光（像玉、瓷的温光，不是一个亮点）
    const hx = cx - r * 0.36;
    const hy = cy - r * 0.42;
    const hi = g.createRadialGradient(hx, hy, 0, hx, hy, r * 0.78);
    const hc = black ? c.blackHi : c.whiteHi;
    hi.addColorStop(0, alphaOf(hc, (black ? 0.24 : 0.7) * gl));
    hi.addColorStop(0.35, alphaOf(hc, (black ? 0.1 : 0.3) * gl));
    hi.addColorStop(1, alphaOf(hc, 0));
    g.fillStyle = hi;
    g.fillRect(cx - r, cy - r, r * 2, r * 2);
  }
  g.restore();
  const rim = black ? c.blackRim : c.whiteRim;
  if (rim && rim !== "transparent") {
    g.strokeStyle = rim;
    g.lineWidth = Math.max(0.6, r * 0.07);
    g.beginPath();
    g.arc(cx, cy, r - g.lineWidth / 2, 0, TAU);
    g.stroke();
  }
}

// —— 墨晕 ——

/** 墨晕的形状有几种（按格子号挑一种，每颗子不一样又不用每颗一张图）。 */
export const BLEED_KINDS = 6;

/** 墨晕伸到子外面多远（× 半径）。 */
export const BLEED_R = 1.32;

/**
 * 黑子边上往纸里洇出去的一圈极淡的墨（半径 r 的子，画在子底下）：几团略偏的径向渐变叠在一起，边缘不圆、不齐。kind 0 … BLEED_KINDS−1。
 */
export function paintBleed(g, cx, cy, r, ink, alpha, kind = 0) {
  if (!(alpha > 0)) return;
  const R = rand(9173 + kind * 7919);
  const lobes = 5;
  g.save();
  for (let j = 0; j < lobes; j++) {
    const a = (j / lobes) * TAU + R() * 1.1;
    const off = r * (0.05 + R() * 0.07);
    const x = cx + Math.cos(a) * off;
    const y = cy + Math.sin(a) * off;
    const out = r * (1.16 + R() * (BLEED_R - 1.2));
    const gr = g.createRadialGradient(x, y, r * 0.82, x, y, out);
    gr.addColorStop(0, alphaOf(ink, alpha / 2.2));
    gr.addColorStop(0.45, alphaOf(ink, alpha / 5));
    gr.addColorStop(1, alphaOf(ink, 0));
    g.fillStyle = gr;
    g.beginPath();
    g.arc(x, y, out, 0, TAU);
    g.fill();
  }
  g.restore();
}

// —— 纸纹、木纹（盘面） ——

/**
 * 盘面的纹理（w × h，CSS 像素）：paper 几十根短纤维 + 左上一道很宽很淡的暖光；wood 顺一个方向的木纹（几条深一点的晚材）+ 一点光。
 * 边上 feather 一段淡出去（五子棋、象棋的盘是纸上画的线，纹理不能在方块边上一刀切）。seed 定形状。
 */
export function paintSurface(g, w, h, m, { seed = 1, feather = 0.06 } = {}) {
  if (m.surface === "none" || !(m.fiber > 0)) return;
  // 木纹贴图读好了（web/feel-wood.js）：盘面的木纹 / 纸纹用它
  if (woodSurface2d(g, w, h, m)) return;
  const R = rand(seed * 7919 + 13);
  const fade = (x, y) => {
    if (!feather) return 1;
    const d = Math.min(x, y, w - x, h - y) / (Math.min(w, h) * feather);
    return Math.max(0, Math.min(1, d));
  };
  g.save();
  g.lineCap = "round";
  if (m.sheen && m.sheen !== "transparent") {
    // 左上一道很宽很淡的光
    const sh = g.createRadialGradient(w * 0.12, h * 0.08, 0, w * 0.12, h * 0.08, Math.max(w, h) * 0.95);
    sh.addColorStop(0, m.sheen);
    sh.addColorStop(1, alphaOf(m.sheen, 0));
    g.fillStyle = sh;
    g.fillRect(0, 0, w, h);
  }
  if (m.surface === "paper") {
    // 宣纸：短纤维（弯的、长短不一）+ 几点更短的纸屑
    const n = Math.round(Math.max(40, Math.min(160, (w * h) / 5200)));
    for (let i = 0; i < n; i++) {
      const x = R() * w;
      const y = R() * h;
      const a = R() * TAU;
      const len = 4 + R() * 11;
      const bend = (R() - 0.5) * len * 0.6;
      const k = fade(x, y) * (0.35 + 0.65 * R());
      if (k <= 0.02) continue;
      g.strokeStyle = alphaOf(m.fiberInk, m.fiber * k);
      g.lineWidth = 0.45 + R() * 0.55;
      const dx = Math.cos(a) * len;
      const dy = Math.sin(a) * len;
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + dx / 2 - Math.sin(a) * bend, y + dy / 2 + Math.cos(a) * bend, x + dx, y + dy);
      g.stroke();
    }
    for (let i = 0; i < n * 0.6; i++) {
      const x = R() * w;
      const y = R() * h;
      g.fillStyle = alphaOf(m.fiberInk, m.fiber * 0.6 * fade(x, y) * R());
      g.fillRect(x, y, 0.8 + R(), 0.8);
    }
  } else if (m.surface === "wood") {
    // 榧木：顺着一个方向（略斜）的细纹，疏密不匀，几条深一点的晚材；每条线轻轻地波
    const ang = (R() - 0.5) * 0.08;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const span = Math.hypot(w, h);
    let v = -span / 2;
    let j = 0;
    while (v < span / 2) {
      v += 1.6 + R() * R() * 14;
      j++;
      if (R() < 0.35) continue;
      const late = R() < 0.1;
      const k = late ? 0.9 : 0.15 + 0.45 * R() * R();
      g.strokeStyle = alphaOf(m.fiberInk, m.fiber * k);
      g.lineWidth = late ? 1.1 + R() * 0.8 : 0.5 + R() * 0.5;
      const amp = 2 + R() * 9;
      const fq = 0.003 + R() * 0.008;
      const ph = R() * TAU;
      g.beginPath();
      for (let u = -span / 2; u <= span / 2; u += 12) {
        const o = v + Math.sin(u * fq + ph) * amp + Math.sin(u * fq * 3.1 + ph * 2) * amp * 0.25;
        const x = w / 2 + u * ca - o * sa;
        const y = h / 2 + u * sa + o * ca;
        if (u === -span / 2) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke();
      if (j > 400) break;
    }
  }
  g.restore();
}

// —— 象棋木子 ——

/**
 * 子面上的木纹（半径 r 的圆里，顺着 angle 方向）：细纹疏密不匀、几条深一点的晚材、一点点导管（短的点）。
 * angle 的方向和 web/feel-capture.js shardsOf 的「顺着木纹」(cos, sin) 一样，碎的时候顺着这些线裂。
 */
export function paintWoodGrain(g, cx, cy, r, angle, ink, alpha, seed = 1) {
  if (!(alpha > 0)) return;
  const R = rand(seed * 104729 + 3);
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  g.save();
  g.beginPath();
  g.arc(cx, cy, r, 0, TAU);
  g.clip();
  g.lineCap = "round";
  // u：横过木纹（−r … r），v：顺着木纹。正片叠底（multiply）：纹只会让木面深一点，不会发灰发白
  g.globalCompositeOperation = "multiply";
  const bowSign = R() < 0.5 ? -1 : 1; // 年轮往哪边弯：纹是一组略弯的弧
  const line = (u, width, a, amp, ph) => {
    g.strokeStyle = alphaOf(ink, a);
    g.lineWidth = width;
    g.beginPath();
    for (let j = 0; j <= 18; j++) {
      const v = -r * 1.1 + (r * 2.2 * j) / 18;
      const o = u + ((v * v) / (r * 5)) * bowSign * 0.5 + Math.sin((v / r) * 2.2 + ph) * amp + Math.sin((v / r) * 5.3 + ph * 1.7) * amp * 0.3;
      const x = cx + v * ca - o * sa;
      const y = cy + v * sa + o * ca;
      if (j) g.lineTo(x, y);
      else g.moveTo(x, y);
    }
    g.stroke();
  };
  // 宽而软的带（早材、晚材深浅相间）
  let u = -r * 1.15;
  while (u < r * 1.15) {
    const w = r * (0.1 + R() * 0.22);
    u += w;
    if (R() < 0.55) line(u, w * 0.8, alpha * (0.18 + 0.22 * R()), r * (0.02 + R() * 0.05), R() * TAU);
  }
  // 细纹：密、淡，几条深一点的晚材
  u = -r * 1.1;
  while (u < r * 1.1) {
    u += r * (0.08 + R() * 0.12);
    const late = R() < 0.22;
    line(u, Math.max(0.45, r * (late ? 0.03 + R() * 0.02 : 0.012 + R() * 0.012)), alpha * (late ? 0.85 : 0.25 + 0.3 * R()), r * (0.02 + R() * 0.04), R() * TAU);
  }
  // 导管：顺纹的短点
  for (let i = 0; i < 26; i++) {
    const uu = (R() * 2 - 1) * r;
    const vv = (R() * 2 - 1) * r;
    const l = r * (0.04 + R() * 0.06);
    g.strokeStyle = alphaOf(ink, alpha * 0.5);
    g.lineWidth = Math.max(0.4, r * 0.012);
    g.beginPath();
    g.moveTo(cx + vv * ca - uu * sa, cy + vv * sa + uu * ca);
    g.lineTo(cx + (vv + l) * ca - uu * sa, cy + (vv + l) * sa + uu * ca);
    g.stroke();
  }
  g.restore();
}

/** 子面一层清漆似的柔光（左上宽而淡的光、右下边上一点沉），lacquer 0 … 1。 */
export function paintLacquer(g, cx, cy, r, lacquer) {
  if (!(lacquer > 0)) return;
  g.save();
  g.beginPath();
  g.arc(cx, cy, r, 0, TAU);
  g.clip();
  const vol = g.createRadialGradient(cx - r * 0.35, cy - r * 0.4, r * 0.4, cx - r * 0.1, cy - r * 0.1, r * 1.3);
  vol.addColorStop(0, "rgb(0 0 0 / 0)");
  vol.addColorStop(0.65, "rgb(0 0 0 / 0)");
  vol.addColorStop(1, `rgb(40 24 8 / ${0.2 * lacquer})`);
  g.fillStyle = vol;
  g.fillRect(cx - r, cy - r, r * 2, r * 2);
  const hx = cx - r * 0.38;
  const hy = cy - r * 0.44;
  const hi = g.createRadialGradient(hx, hy, 0, hx, hy, r * 0.95);
  hi.addColorStop(0, `rgb(255 250 238 / ${0.42 * lacquer})`);
  hi.addColorStop(0.4, `rgb(255 250 238 / ${0.14 * lacquer})`);
  hi.addColorStop(1, "rgb(255 250 238 / 0)");
  g.fillStyle = hi;
  g.fillRect(cx - r, cy - r, r * 2, r * 2);
  g.restore();
}

/**
 * 刻进去的字：先在左上错一点画暗的（槽里背光那一面），右下错一点画亮的（槽口迎光那一唇），再画字本身。d 是错开多少（CSS 像素）。
 * 用的是当前的 font、textAlign、textBaseline。
 */
export function carvedText(g, text, x, y, ink, carve, lip, d) {
  if (carve && carve !== "transparent") {
    g.fillStyle = carve;
    g.fillText(text, x - d, y - d);
  }
  if (lip && lip !== "transparent") {
    g.fillStyle = lip;
    g.fillText(text, x + d * 0.8, y + d * 0.8);
  }
  g.fillStyle = ink;
  g.fillText(text, x, y);
}

/** 刻进去的圈（里圈）：同上，暗的在左上、亮的在右下。 */
export function carvedRing(g, cx, cy, rr, ink, carve, lip, width, d) {
  const ring = (dx, dy, col) => {
    g.strokeStyle = col;
    g.beginPath();
    g.arc(cx + dx, cy + dy, rr, 0, TAU);
    g.stroke();
  };
  g.lineWidth = width;
  if (carve && carve !== "transparent") ring(-d, -d, carve);
  if (lip && lip !== "transparent") ring(d * 0.8, d * 0.8, lip);
  ring(0, 0, ink);
}
