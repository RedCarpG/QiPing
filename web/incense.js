// @ts-check
// 卧香（docs/board-games/timer-design.md §1）：限时的局，盘右边一只竖放的长条枣木香盒（俯视），一炷香平躺在香灰上，
// 你这一手的时间从上往下烧：烧过的成一条一节节的淡灰香灰柱，火头是香头上短短一截红亮、在近旁的灰上映一点暖光，一缕极淡的烟往影子那边飘（静的）。
// 盒子（木框、香灰）是桌上的摆件：feel-props.js 画进光照层或 #props，和棋罐同一套光和影子。
// 香、火头、烟、刻度、数字跟着时间变，画在 #tseals 里一张 SVG 上（main.js 钟跳一下改几处属性，不排动画）。

import { rand } from "./feel-material.js";
import { woodBoxAlbedo, woodBoxRelief } from "./feel-wood.js";

/** 刻度：每手几秒 → 盒子右沿刻在还剩几秒的地方（数字写在盒外的桌上）。 */
const TICKS = /** @type {Record<number, number[]>} */ ({ 15: [10, 5], 20: [10], 30: [20, 10], 40: [30, 20, 10], 60: [45, 30, 15], 90: [60, 30], 120: [90, 60, 30] });

/** 这一炷香刻在哪几秒（从多到少）。表外的长度：三分之二、三分之一，取到 5 秒。 */
export function incenseTicks(/** @type {number} */ perSec) {
  const t = TICKS[perSec];
  if (t) return t.slice();
  const out = [2 / 3, 1 / 3].map((k) => Math.round((perSec * k) / 5) * 5).filter((v) => v > 0 && v < perSec);
  return [...new Set(out)];
}

/** 盒子离棋盘右沿多远、盒外留给数字的宽、右边窗口边上「本局」那一条的宽。 */
const GAP = 20;
const NUM_ROOM = 30;
const EDGE = 34;

/** 盒子多大（按棋盘边长）：比温度计粗，像一只真的香盒。 */
export function incenseSize(/** @type {number} */ s) {
  return { w: Math.round(Math.min(52, Math.max(36, s * 0.072))), h: Math.round(Math.min(430, Math.max(200, s * 0.56))) };
}

/**
 * 香盒放哪（#wrap 里的 CSS 像素）：棋盘右沿外、竖着和棋盘中线齐；往下碰到右下角的罐 / 盒就往上让，再不够就短一点。放不下回 null（只出字的小印）。
 * bottom：右下角那只摆件的上沿。
 * @param {{ W: number, H: number, board: { x: number, y: number, s: number }, bottom?: number }} o
 */
export function incenseSpot({ W, H, board, bottom = H }) {
  const { x: bx, y: by, s } = board;
  if (!(s > 0)) return null;
  const { w, h: h0 } = incenseSize(s);
  const x0 = bx + s + GAP;
  if (x0 + w + NUM_ROOM > W - EDGE) return null;
  let h = h0;
  let top = by + s / 2 - h / 2;
  const maxBottom = Math.min(H - 8, bottom - 18);
  if (top + h > maxBottom) {
    top = Math.max(by + 8, maxBottom - h);
    h = Math.min(h, maxBottom - top);
  }
  if (h < 150) return null;
  return { type: "incense", x: x0 + w / 2, y: top + h / 2, w, h: Math.round(h) };
}

/** 盒里那一床香灰、香的两头（盒子左上角为原点）。 */
export function incenseBed(/** @type {{ w: number, h: number }} */ p) {
  const frame = Math.max(6, Math.round(p.w * 0.22));
  const pad = Math.max(8, Math.round(p.w * 0.3));
  return { frame, x0: frame, y0: frame, x1: p.w - frame, y1: p.h - frame, cx: p.w / 2, top: frame + pad, bottom: p.h - frame - pad, round: Math.min(p.w, p.h) * 0.16 };
}

/** 还剩 t 秒那一刻火头在哪（y，盒子左上角为原点）：整炷香从 top 烧到 bottom。 */
export const burnY = (/** @type {{ top: number, bottom: number }} */ bed, /** @type {number} */ leftMs, /** @type {number} */ perMs) =>
  bed.top + (bed.bottom - bed.top) * (1 - Math.max(0, Math.min(1, perMs > 0 ? leftMs / perMs : 1)));

const WOOD = { hi: "#b07a4a", mid: "#8a5530", lo: "#4d2c14" };

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

// ── 香灰：一床用过的哑光细灰 ──────
// 暖灰、哑光。不是平的：大大小小的鼓包和洼，一两处拿香押压平过（平、细、边上一圈略鼓），几道顺长刮过的浅沟；
// 颗粒有粗有细（一处密一处疏，偶尔一颗大的），贴着四壁的一圈深一点（墙根的暗）；旧香留下的一道淡白的灰痕、几个焦点。
// 光照层（lit）的底色比光照关着的浅色主题暗一点（光照会再提亮）；深色主题光照关着时整床压暗，不在夜里发白。
// 底色和高度各一张小画布，按大小、色调、seed 缓存：只在盒子大小变了时重画。

/** 灰的颜色：base 是平均的灰，edge 是墙根那一圈。 */
const ASH_TONE = {
  lit: { base: [160, 147, 127], edge: [106, 92, 76] },
  litDark: { base: [112, 101, 87], edge: [68, 59, 49] },
  light: { base: [172, 159, 139], edge: [114, 99, 82] },
  dark: { base: [100, 91, 79], edge: [60, 52, 43] },
};
/** 底色、高度画布按几倍像素画（光照层、#props 都是 2 倍上下）。 */
const ASH_RES = 2;
const ashCache = new Map();

/** 画布都留在 CPU 上（同 feel-wood.js：两次合成要逐像素一样）。 */
function ashCanvas(/** @type {number} */ w, /** @type {number} */ h) {
  const c = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(w, h) : document.createElement("canvas");
  c.width = w;
  c.height = h;
  return /** @type {{ c: any, g: CanvasRenderingContext2D }} */ ({ c, g: /** @type {any} */ (c).getContext("2d", { willReadFrequently: true }) });
}

/** 平滑的值噪声（-0.5 … 0.5）：cell 是一格多大（画布像素）。 */
function valueNoise(/** @type {() => number} */ R, /** @type {number} */ W, /** @type {number} */ H, /** @type {number} */ cell) {
  const gw = Math.ceil(W / cell) + 2;
  const gh = Math.ceil(H / cell) + 2;
  const v = new Float32Array(gw * gh);
  for (let i = 0; i < v.length; i++) v[i] = R() - 0.5;
  const sm = (/** @type {number} */ t) => t * t * (3 - 2 * t);
  return (/** @type {number} */ x, /** @type {number} */ y) => {
    const fx = x / cell;
    const fy = y / cell;
    const ix = Math.floor(fx);
    const iy = Math.floor(fy);
    const tx = sm(fx - ix);
    const ty = sm(fy - iy);
    const a = v[iy * gw + ix];
    const b = v[iy * gw + ix + 1];
    const c = v[(iy + 1) * gw + ix];
    const d = v[(iy + 1) * gw + ix + 1];
    return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
  };
}

/** 这一床灰上的痕迹（CSS 像素、灰床左上角为原点；同一 seed 每次一样）。 */
function ashMarks(/** @type {number} */ bw, /** @type {number} */ bh, /** @type {number} */ seed) {
  const R = rand(6151 + seed * 97 + Math.round(bh));
  // 压过的：一两块圆角的平面（拿香押压的），横跨大半个宽
  const press = [];
  for (let k = 0, n = 1 + (R() < 0.6 ? 1 : 0); k < n; k++) {
    const h = 10 + R() * 22;
    press.push({ x: bw * (0.1 + R() * 0.25), y: bh * (0.12 + R() * 0.7), w: bw * (0.5 + R() * 0.35), h, r: 3 + R() * 3 });
  }
  // 刮过的：几道顺长的浅沟，略斜略弯、不到头
  const scrape = [];
  for (let k = 0, n = 2 + Math.floor(R() * 3); k < n; k++) {
    const y0 = bh * R() * 0.5;
    scrape.push({ x: bw * (0.15 + R() * 0.7), y0, y1: y0 + bh * (0.25 + R() * 0.5), dx: (R() - 0.5) * 3, bow: (R() - 0.5) * 2.5, w: 0.6 + R() * 0.9 });
  }
  // 旧香的灰痕：一道淡白、断断续续的线，挨着现在这炷的一边；几个焦点
  const old = { x: bw * (R() < 0.5 ? 0.22 + R() * 0.12 : 0.66 + R() * 0.12), y0: bh * R() * 0.3, y1: bh * (0.55 + R() * 0.4), dx: (R() - 0.5) * 2 };
  const burns = [];
  for (let k = 0, n = 2 + Math.floor(R() * 3); k < n; k++) burns.push({ x: bw * (0.15 + R() * 0.7), y: bh * (0.05 + R() * 0.9), r: 0.8 + R() * 1.6 });
  return { press, scrape, old, burns, R };
}

/** 一床灰的底色（alb）和起伏（hgt，灰度：越亮越高）。bw、bh 是 CSS 像素。 */
function ashMaps(/** @type {number} */ bw, /** @type {number} */ bh, /** @type {"lit" | "litDark" | "light" | "dark"} */ tone, /** @type {number} */ seed = 1) {
  const key = `${Math.round(bw)}x${Math.round(bh)}|${tone}|${seed}`;
  const hit = ashCache.get(key);
  if (hit) return hit;
  const W = Math.max(1, Math.round(bw * ASH_RES));
  const H = Math.max(1, Math.round(bh * ASH_RES));
  const R = rand(4099 + W * 7 + H + seed * 1013);
  const big = valueNoise(R, W, H, 26 * ASH_RES);
  const lump = valueNoise(R, W, H, 7 * ASH_RES);
  const fine = valueNoise(R, W, H, 2.2 * ASH_RES);
  const dens = valueNoise(R, W, H, 12 * ASH_RES);
  const M = ashMarks(bw, bh, seed);
  const { base, edge } = ASH_TONE[tone];
  const A = ashCanvas(W, H);
  const Hc = ashCanvas(W, H);
  const ai = A.g.createImageData(W, H);
  const hi = Hc.g.createImageData(W, H);
  // 压过的地方：0（没压）… 1（压平），边上一圈鼓起来
  const pressAt = (/** @type {number} */ x, /** @type {number} */ y) => {
    let v = 0;
    let rim = 0;
    for (const q of M.press) {
      const dx = Math.max(q.x - x, 0, x - (q.x + q.w));
      const dy = Math.max(q.y - y, 0, y - (q.y + q.h));
      const d = Math.hypot(dx, dy);
      v = Math.max(v, d <= 0 ? 1 : Math.max(0, 1 - d / 1.2));
      rim = Math.max(rim, d > 0 && d < 2.4 ? 1 - Math.abs(d - 1.2) / 1.2 : 0);
    }
    return { v, rim };
  };
  const scrapeAt = (/** @type {number} */ x, /** @type {number} */ y) => {
    let g = 0;
    for (const s of M.scrape) {
      if (y < s.y0 || y > s.y1) continue;
      const u = (y - s.y0) / (s.y1 - s.y0);
      const sx = s.x + s.dx * u + s.bow * Math.sin(Math.PI * u);
      const fade = Math.min(1, u * 6, (1 - u) * 4);
      // 沟底低、沟沿两边各推起一线
      const d = Math.abs(x - sx);
      if (d < s.w) g = Math.min(g, -(1 - d / s.w) * fade);
      else if (d < s.w * 2.2) g = Math.max(g, Math.max(0, 1 - Math.abs(d - s.w * 1.5) / 0.7) * 0.35 * fade);
    }
    return g;
  };
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const cx = x / ASH_RES;
      const cy = y / ASH_RES;
      const pr = pressAt(cx, cy);
      const sc = scrapeAt(cx, cy);
      // 颗粒疏密：一处粗一处细，压过的地方细而平
      const gk = (0.55 + dens(x, y) * 1.3) * (1 - pr.v * 0.7);
      const n = big(x, y) * 0.55 + lump(x, y) * 0.45 * (1 - pr.v * 0.75) + fine(x, y) * 0.3 * gk;
      const grain = (R() - 0.5) * gk;
      const d = Math.min(x, W - 1 - x, y, H - 1 - y) / ASH_RES;
      const ao = Math.exp(-d / 2.6) * 0.6;
      const lum = 1 + n * 0.16 + grain * 0.08 + sc * 0.05 + pr.rim * 0.03 + pr.v * 0.015;
      const o = (y * W + x) * 4;
      for (let k = 0; k < 3; k++) ai.data[o + k] = Math.max(0, Math.min(255, (base[k] + (edge[k] - base[k]) * ao) * lum));
      ai.data[o + 3] = 255;
      const hv = Math.max(0, Math.min(255, 128 + n * 260 + grain * 50 + sc * 34 + pr.rim * 22 - pr.v * 14));
      hi.data[o] = hi.data[o + 1] = hi.data[o + 2] = hv;
      hi.data[o + 3] = 255;
    }
  }
  A.g.putImageData(ai, 0, 0);
  Hc.g.putImageData(hi, 0, 0);
  const dark = tone === "dark" || tone === "litDark";
  const S = ASH_RES;
  // 旧香的灰痕：断断续续的一道淡白
  {
    const o = M.old;
    const Rr = M.R;
    A.g.lineCap = "round";
    for (let y = o.y0; y < o.y1; ) {
      const len = 3 + Rr() * 14;
      const u = (y - o.y0) / (o.y1 - o.y0);
      const u2 = Math.min(1, (y + len - o.y0) / (o.y1 - o.y0));
      A.g.strokeStyle = `rgba(${dark ? "150,144,134" : "226,220,208"},${(0.25 + Rr() * 0.3).toFixed(2)})`;
      A.g.lineWidth = (1.2 + Rr() * 1.3) * S;
      A.g.beginPath();
      A.g.moveTo((o.x + o.dx * u + (Rr() - 0.5) * 0.6) * S, y * S);
      A.g.lineTo((o.x + o.dx * u2 + (Rr() - 0.5) * 0.6) * S, (y + len) * S);
      A.g.stroke();
      y += len + 1 + Rr() * 6;
    }
    // 焦点：黑褐的芯，外面一圈淡褐
    for (const b of M.burns) {
      const gr = A.g.createRadialGradient(b.x * S, b.y * S, 0, b.x * S, b.y * S, b.r * 2.6 * S);
      gr.addColorStop(0, "rgba(40,26,16,0.75)");
      gr.addColorStop(0.35, "rgba(70,48,30,0.4)");
      gr.addColorStop(1, "rgba(110,84,60,0)");
      A.g.fillStyle = gr;
      A.g.beginPath();
      A.g.ellipse(b.x * S, b.y * S, b.r * 2.6 * S, b.r * 2.2 * S, Rr() * 3, 0, Math.PI * 2);
      A.g.fill();
    }
  }
  // 颗粒：大多细，偶尔一颗大的；黑的焦屑、白的灰片、深一点的小灰团（高度上鼓一点）
  const n = Math.round((bw * bh) / 14);
  for (let k = 0; k < n; k++) {
    const x = R() * W;
    const y = R() * H;
    const big1 = R() < 0.05;
    const r = (big1 ? 0.8 + R() * 0.9 : 0.15 + Math.pow(R(), 2) * 0.6) * S;
    const t = R();
    A.g.fillStyle = t < 0.35 ? `rgba(58,46,36,${(0.2 + R() * 0.35).toFixed(2)})` : t < 0.75 ? `rgba(${dark ? "176,170,160" : "236,231,221"},${(0.25 + R() * 0.35).toFixed(2)})` : `rgba(96,86,74,${(0.15 + R() * 0.25).toFixed(2)})`;
    A.g.beginPath();
    A.g.ellipse(x, y, r, r * (0.6 + R() * 0.5), R() * 3, 0, Math.PI * 2);
    A.g.fill();
    if (t >= 0.75 || big1) {
      Hc.g.fillStyle = `rgba(255,255,255,${big1 ? 0.7 : 0.45})`;
      Hc.g.beginPath();
      Hc.g.arc(x, y, r * 1.4, 0, Math.PI * 2);
      Hc.g.fill();
    }
  }
  const out = { alb: A.c, hgt: Hc.c };
  ashCache.set(key, out);
  return out;
}

/** 木框的旧：四角、外沿磨浅了，内角积了一点黑，整只微微发灰发暗；有一条边的木纹和邻边错开一点（拼的时候没对齐）。 */
function boxWear(/** @type {CanvasRenderingContext2D} */ g, /** @type {number} */ x0, /** @type {number} */ y0, /** @type {{ w: number, h: number, seed?: number }} */ p, /** @type {ReturnType<typeof incenseBed>} */ bed, /** @type {boolean} */ dark = false) {
  const R = rand(3313 + (p.seed ?? 1) * 59);
  g.save();
  roundRect(g, x0, y0, p.w, p.h, bed.round);
  g.clip();
  // 错开的那条边：下边（或左边）整条木纹再贴一次，挪两三个像素
  const sh = 2 + R() * 2;
  const bottom = R() < 0.5;
  g.save();
  g.beginPath();
  if (bottom) {
    g.moveTo(x0, y0 + p.h);
    g.lineTo(x0 + p.w, y0 + p.h);
    g.lineTo(x0 + p.w - bed.frame, y0 + p.h - bed.frame);
    g.lineTo(x0 + bed.frame, y0 + p.h - bed.frame);
  } else {
    g.moveTo(x0, y0);
    g.lineTo(x0 + bed.frame, y0 + bed.frame);
    g.lineTo(x0 + bed.frame, y0 + p.h - bed.frame);
    g.lineTo(x0, y0 + p.h);
  }
  g.closePath();
  g.clip();
  woodBoxAlbedo(g, bottom ? x0 - sh : x0, bottom ? y0 : y0 - sh * 3, p.w, p.h, bed.frame, bed.round);
  g.restore();
  // 旧：整只压一层灰褐，不均匀（上下两头深一点，手常摸的中段浅一点）
  const age = g.createLinearGradient(0, y0, 0, y0 + p.h);
  age.addColorStop(0, "rgba(52,30,16,0.34)");
  age.addColorStop(0.3 + R() * 0.15, "rgba(52,30,16,0.2)");
  age.addColorStop(0.7 + R() * 0.15, "rgba(52,30,16,0.24)");
  age.addColorStop(1, "rgba(52,30,16,0.36)");
  g.fillStyle = age;
  g.fillRect(x0, y0, p.w, p.h);
  // 深色的桌上木框再暗一档（和罐的木头一样沉），不在夜里发亮
  if (dark) {
    g.fillStyle = "rgba(24,12,4,0.3)";
    g.fillRect(x0, y0, p.w, p.h);
  }
  // 四角、外沿磨浅：几处浅色的斑，角上大
  const rub = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ r, /** @type {number} */ a) => {
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(214,170,120,${a.toFixed(2)})`);
    gr.addColorStop(1, "rgba(214,170,120,0)");
    g.fillStyle = gr;
    g.beginPath();
    g.ellipse(x, y, r, r * (0.6 + R() * 0.5), R() * 3, 0, Math.PI * 2);
    g.fill();
  };
  for (const [cx, cy] of [
    [x0, y0],
    [x0 + p.w, y0],
    [x0, y0 + p.h],
    [x0 + p.w, y0 + p.h],
  ])
    rub(cx + (cx === x0 ? 1.5 : -1.5), cy + (cy === y0 ? 1.5 : -1.5), 4 + R() * 4, 0.28 + R() * 0.25);
  for (let k = 0, n = 6 + Math.floor(R() * 5); k < n; k++) {
    const onSide = R() < 0.5;
    const t = R();
    const x = onSide ? (R() < 0.5 ? x0 + 1 : x0 + p.w - 1) : x0 + p.w * t;
    const y = onSide ? y0 + p.h * t : R() < 0.5 ? y0 + 1 : y0 + p.h - 1;
    rub(x, y, 1.5 + R() * 3.5, 0.18 + R() * 0.22);
  }
  // 小磕痕：外沿几处深的短刻
  g.lineCap = "round";
  for (let k = 0, n = 3 + Math.floor(R() * 3); k < n; k++) {
    const left = R() < 0.5;
    const y = y0 + p.h * (0.05 + R() * 0.9);
    const x = left ? x0 + 0.8 + R() * 1.5 : x0 + p.w - 0.8 - R() * 1.5;
    g.strokeStyle = `rgba(40,20,8,${(0.25 + R() * 0.3).toFixed(2)})`;
    g.lineWidth = 0.5 + R() * 0.5;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (left ? 1 : -1) * (0.6 + R() * 1.4), y + (R() - 0.5) * 1.6);
    g.stroke();
  }
  // 内角积黑（灰和木头接缝那四个角）
  for (const [cx, cy] of [
    [x0 + bed.x0, y0 + bed.y0],
    [x0 + bed.x1, y0 + bed.y0],
    [x0 + bed.x0, y0 + bed.y1],
    [x0 + bed.x1, y0 + bed.y1],
  ]) {
    const gr = g.createRadialGradient(cx, cy, 0, cx, cy, 4 + R() * 3);
    gr.addColorStop(0, `rgba(30,16,6,${(0.3 + R() * 0.2).toFixed(2)})`);
    gr.addColorStop(1, "rgba(30,16,6,0)");
    g.fillStyle = gr;
    g.fillRect(cx - 8, cy - 8, 16, 16);
  }
  g.restore();
}

/**
 * 香盒的底色：木框（枣木纹，和棋盒一样四边顺边走纹，再磨旧一点）、里面一床香灰。
 * tone：lit 给光照层（不带光影），light / dark 给光照关着时的 #props（再叫 incenseShade2d 补上影子和边上的亮）。
 */
export function incenseAlbedo(/** @type {CanvasRenderingContext2D} */ g, /** @type {{ x: number, y: number, w: number, h: number, seed?: number }} */ p, /** @type {"lit" | "light" | "dark"} */ tone = "lit") {
  // 深色主题光影开着：桌子是深的，灰床跟着暗下去（不然整张桌上数它最亮）
  const t = tone === "lit" && typeof document !== "undefined" && document.documentElement.dataset.theme === "dark" ? "litDark" : tone;
  const x0 = p.x - p.w / 2;
  const y0 = p.y - p.h / 2;
  const bed = incenseBed(p);
  if (!woodBoxAlbedo(g, x0, y0, p.w, p.h, bed.frame, bed.round)) {
    const wood = g.createLinearGradient(x0, y0, x0 + p.w, y0);
    wood.addColorStop(0, WOOD.hi);
    wood.addColorStop(0.55, WOOD.mid);
    wood.addColorStop(1, WOOD.lo);
    g.fillStyle = wood;
    roundRect(g, x0, y0, p.w, p.h, bed.round);
    g.fill();
  }
  boxWear(g, x0, y0, p, bed, t === "dark" || t === "litDark");
  const bw = bed.x1 - bed.x0;
  const bh = bed.y1 - bed.y0;
  const m = ashMaps(bw, bh, t, p.seed ?? 1);
  g.save();
  roundRect(g, x0 + bed.x0, y0 + bed.y0, bw, bh, bed.round * 0.5);
  g.clip();
  g.drawImage(m.alb, x0 + bed.x0, y0 + bed.y0, bw, bh);
  g.restore();
}

/** 香盒的木纹、香灰是程序画的，第一次要几十到两百毫秒：空闲时先画一遍，摆的时候拿现成的。 */
export function warmIncense(/** @type {{ x: number, y: number, w: number, h: number, seed?: number }} */ p, /** @type {"lit" | "light" | "dark"} */ tone) {
  const cv = document.createElement("canvas");
  cv.width = cv.height = 8;
  const g = cv.getContext("2d");
  if (g) incenseAlbedo(g, p, tone);
}

/**
 * 光照关着时补上光照层会算的那几样（光从左上来，和 paintProps2d 的软影子同一个方向）：
 * 上、左两面内壁投在灰上的影子，木框外沿左上一线亮、右下一线暗，开口的内沿反过来（左上那面墙背光）。
 */
export function incenseShade2d(/** @type {CanvasRenderingContext2D} */ g, /** @type {{ x: number, y: number, w: number, h: number }} */ p, /** @type {boolean} */ dark = false) {
  const x0 = p.x - p.w / 2;
  const y0 = p.y - p.h / 2;
  const bed = incenseBed(p);
  const bx = x0 + bed.x0;
  const by = y0 + bed.y0;
  const bw = bed.x1 - bed.x0;
  const bh = bed.y1 - bed.y0;
  const ink = dark ? "12,6,2" : "48,30,16";
  g.save();
  roundRect(g, bx, by, bw, bh, bed.round * 0.5);
  g.clip();
  const top = g.createLinearGradient(0, by, 0, by + 7);
  top.addColorStop(0, `rgba(${ink},0.45)`);
  top.addColorStop(1, `rgba(${ink},0)`);
  g.fillStyle = top;
  g.fillRect(bx, by, bw, 7);
  const left = g.createLinearGradient(bx, 0, bx + 6, 0);
  left.addColorStop(0, `rgba(${ink},0.38)`);
  left.addColorStop(1, `rgba(${ink},0)`);
  g.fillStyle = left;
  g.fillRect(bx, by, 6, bh);
  g.restore();
  const diag = (/** @type {number} */ a, /** @type {number} */ b) => {
    const gr = g.createLinearGradient(x0, y0, x0 + p.w * 0.9, y0 + p.w * 0.9 + p.h * 0.1);
    // 正数是亮（暖白），负数是暗
    const c = (/** @type {number} */ v) => (v > 0 ? `rgba(255,228,190,${v})` : `rgba(${ink},${-v})`);
    gr.addColorStop(0, c(a));
    gr.addColorStop(1, c(b));
    return gr;
  };
  g.lineWidth = 1;
  g.strokeStyle = diag(0.12, -0.22);
  roundRect(g, x0 + 0.5, y0 + 0.5, p.w - 1, p.h - 1, bed.round);
  g.stroke();
  g.strokeStyle = diag(-0.34, 0.1);
  roundRect(g, bx - 0.5, by - 0.5, bw + 1, bh + 1, bed.round * 0.5 + 0.5);
  g.stroke();
}

/**
 * 香盒的高度和材质（光照层）：木框四边一圈，外沿倒个圆角，比灰床高出两个多像素（上、左两面墙在灰上投一窄条软影）；
 * 木头是哑光的（打磨过、不上亮漆），灰一点不反光、有细细的起伏。
 */
export function incenseRelief(hg, mg, e, /** @type {{ x: number, y: number, w: number, h: number, seed?: number }} */ p) {
  const x0 = p.x - p.w / 2;
  const y0 = p.y - p.h / 2;
  const bed = incenseBed(p);
  const bx = x0 + bed.x0;
  const by = y0 + bed.y0;
  const bw = bed.x1 - bed.x0;
  const bh = bed.y1 - bed.y0;
  const rim = 4.4;
  const floor = 2;
  // 外沿倒一个宽而缓的圆（用旧了的边，不是一道硬棱）
  for (const [k, h] of [
    [0, 1.2],
    [0.6, 2],
    [1.2, 2.7],
    [1.9, 3.3],
    [2.7, 3.8],
    [3.6, rim],
  ]) {
    hg.fillStyle = e.hv(h);
    roundRect(hg, x0 + k, y0 + k, p.w - 2 * k, p.h - 2 * k, Math.max(0, bed.round - k));
    hg.fill();
  }
  mg.fillStyle = e.mv(0.3, 0);
  roundRect(mg, x0, y0, p.w, p.h, bed.round);
  mg.fill();
  woodBoxRelief(hg, mg, e, x0, y0, p.w, p.h, bed.frame, bed.round);
  // 木框压成哑光：光泽乘 0.35（棋盒是上过漆的，香盒不是）
  mg.save();
  mg.globalCompositeOperation = "multiply";
  mg.fillStyle = "rgb(90,255,255)";
  roundRect(mg, x0, y0, p.w, p.h, bed.round);
  mg.fill();
  mg.restore();
  // 开口：内沿倒一点圆，下面是灰
  hg.fillStyle = e.hv(floor + 1.2);
  roundRect(hg, bx, by, bw, bh, bed.round * 0.5);
  hg.fill();
  hg.fillStyle = e.hv(floor);
  roundRect(hg, bx + 0.8, by + 0.8, bw - 1.6, bh - 1.6, Math.max(0, bed.round * 0.5 - 0.8));
  hg.fill();
  const m = ashMaps(bw, bh, "lit", p.seed ?? 1);
  hg.save();
  roundRect(hg, bx + 0.8, by + 0.8, bw - 1.6, bh - 1.6, Math.max(0, bed.round * 0.5 - 0.8));
  hg.clip();
  hg.globalCompositeOperation = "lighter";
  hg.globalAlpha = Math.min(1, 0.7 / e.hmax);
  hg.drawImage(m.hgt, bx, by, bw, bh);
  hg.restore();
  mg.fillStyle = e.mv(0, 0);
  roundRect(mg, bx, by, bw, bh, bed.round * 0.5);
  mg.fill();
}

// ── SVG：香、火头、烟、刻度、数字 ──────
// 一炷手搓的香，用过的盒子：哪儿都不是正好的。按 p.seed（每种棋一个）定下这一炷的样子，同一局里只看时间变。
// 香：略弯、略斜、不一定在正中，粗细沿长慢慢变，颜色一段深一段浅，几丝纤维；往右下在灰上落一道软影。
// 烧过的：一节一节的灰柱，节和节之间有缝，有几节往旁边歪一点、塌扁一点；掉下来的碎灰撒在旁边的灰上（烧到哪露到哪）。
// 火头：香头上短短一截，轮廓不齐，亮的芯偏在一边、有一两处更亮（静的）；自己发光（不吃影子），在近旁的灰上映一小片暖光。
// 香、灰柱都画满整长，各用一个裁剪框只露出该露的那段：钟跳一下只改两个裁剪框和火头的位置。

/** 香多粗（CSS 像素）：盒宽 47 时 3.5 左右。 */
export const stickWidth = (/** @type {{ w: number }} */ p) => Math.max(2.6, Math.round(p.w * 0.074 * 10) / 10);
/** 影子往哪落（光从左上来，和摆件的软影子一个方向）。 */
const SH = { x: 0.9, y: 1.1 };
/** 火头那一截多长（往没烧的那头）。 */
const tipLen = (/** @type {number} */ sw) => sw * 1.9;
const f1 = (/** @type {number} */ v) => v.toFixed(1);
const f2 = (/** @type {number} */ v) => v.toFixed(2);
const stops = (/** @type {Array<[number, string, number?]>} */ list) =>
  list.map(([o, c, a = 1]) => `<stop offset="${o}" stop-color="${c}"${a < 1 ? ` stop-opacity="${a}"` : ""}/>`).join("");

/**
 * 这一炷香的形（同一个 seed、同样大小每次一样）：中线 x(y) 偏一点、斜一点、中间弯一点，粗细 w(y) 沿长起伏。
 * @param {{ w: number, h: number, seed?: number }} p
 */
export function stickShape(p) {
  const bed = incenseBed(p);
  const sw = stickWidth(p);
  const L = bed.bottom - bed.top;
  const R = rand(9001 + (p.seed ?? 1) * 131 + Math.round(L));
  const room = Math.max(0, (bed.x1 - bed.x0) / 2 - sw * 1.8);
  const off = (R() - 0.5) * 2 * Math.min(room * 0.45, p.w * 0.06);
  const tilt = (R() - 0.5) * 2 * Math.min(room * 0.35, 1.8);
  const bend = (0.6 + R() * 0.8) * (R() < 0.5 ? -1 : 1);
  const ph = [R() * 6.28, R() * 6.28, R() * 6.28];
  const t = (/** @type {number} */ y) => (y - bed.top) / (L || 1);
  const x = (/** @type {number} */ y) => {
    const u = t(y);
    return bed.cx + off + tilt * (u - 0.5) + bend * Math.sin(Math.PI * u) + 0.22 * Math.sin(u * 11 + ph[0]);
  };
  const w = (/** @type {number} */ y) => {
    const u = t(y);
    return sw * (1 + 0.07 * Math.sin(u * 5.3 + ph[1]) + 0.04 * Math.sin(u * 17.7 + ph[2]));
  };
  return { bed, sw, L, x, w, R };
}

/** 沿着中线偏 k 倍粗细的一条折线（纤维、明暗边）。 */
function along(/** @type {ReturnType<typeof stickShape>} */ S, /** @type {number} */ k, /** @type {number} */ ya, /** @type {number} */ yb) {
  const pts = [];
  for (let y = ya; y < yb; y += 4) pts.push(`${f1(S.x(y) + k * S.w(y))} ${f1(y)}`);
  pts.push(`${f1(S.x(yb) + k * S.w(yb))} ${f1(yb)}`);
  return `M${pts.join(" L")}`;
}

/** 整炷香的轮廓：两边跟着中线和粗细走，两头圆。 */
function ribbon(/** @type {ReturnType<typeof stickShape>} */ S, /** @type {number} */ ya, /** @type {number} */ yb) {
  const l = [];
  const r = [];
  for (let y = ya; y < yb; y += 3) {
    l.push(`${f1(S.x(y) - S.w(y) / 2)} ${f1(y)}`);
    r.push(`${f1(S.x(y) + S.w(y) / 2)} ${f1(y)}`);
  }
  l.push(`${f1(S.x(yb) - S.w(yb) / 2)} ${f1(yb)}`);
  r.push(`${f1(S.x(yb) + S.w(yb) / 2)} ${f1(yb)}`);
  const capT = `Q${f1(S.x(ya))} ${f1(ya - S.w(ya) * 0.75)} ${l[0]}`;
  const capB = `Q${f1(S.x(yb))} ${f1(yb + S.w(yb) * 0.75)} ${r[r.length - 1]}`;
  return `M${r[0]} ${capT} L${l.slice(1).join(" L")} ${capB} L${r.slice(0, -1).reverse().join(" L")} Z`;
}

/** 一块不齐的小片（灰柱的一节、碎灰）：围着 (cx, cy) 的多边形，半宽 hw、半高 hh，边上抖 j。 */
function chunk(/** @type {() => number} */ R, /** @type {number} */ cx, /** @type {number} */ cy, /** @type {number} */ hw, /** @type {number} */ hh, /** @type {number} */ j) {
  const n = 9;
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + R() * 0.3;
    // 偏方的圆：竖长的一节上下两头平一点
    const c = Math.cos(a);
    const s = Math.sin(a);
    const k = 1 / Math.max(0.0001, Math.pow(Math.pow(Math.abs(c), 4) + Math.pow(Math.abs(s), 4), 0.25));
    const jj = 1 - j * R();
    pts.push(`${f2(cx + c * hw * Math.min(k, 1.25) * jj)} ${f2(cy + s * hh * Math.min(k, 1.15) * (1 - j * 0.4 * R()))}`);
  }
  return `M${pts.join(" L")}Z`;
}

/** 灰柱的一节：两边跟着中线走、边上抖一点，两头是不齐的断口（不是圆头）。 */
function segment(/** @type {() => number} */ R, /** @type {(y: number) => number} */ xAt, /** @type {(y: number) => number} */ hwAt, /** @type {number} */ ya, /** @type {number} */ yb, /** @type {number} */ j) {
  const l = [];
  const r = [];
  const n = Math.max(2, Math.round((yb - ya) / 2));
  for (let i = 0; i <= n; i++) {
    const y = ya + ((yb - ya) * i) / n;
    // 两头收一点（断口的边是碎的）
    const end = i === 0 || i === n ? 0.82 + R() * 0.1 : 1;
    const hw = hwAt(y) * end;
    l.push(`${f2(xAt(y) - hw * (1 - j * R()))} ${f2(y)}`);
    r.push(`${f2(xAt(y) + hw * (1 - j * R()))} ${f2(y)}`);
  }
  const mid = (/** @type {number} */ y) => `${f2(xAt(y) + (R() - 0.5) * hwAt(y))} ${f2(y + (R() - 0.5) * 0.7)}`;
  return `M${l.join(" L")} L${mid(yb)} L${r.reverse().join(" L")} L${mid(ya)}Z`;
}

/**
 * 烧过的那一段：一节一节的灰（多是短的），节间有缝，几节歪、几节塌扁；撒在旁边的碎灰。
 * 回 { body, shadow, crack, debris } 四段 path 片（同一炷香每次一样）。
 */
function ashColumn(/** @type {ReturnType<typeof stickShape>} */ S) {
  const R = rand(7717 + Math.round(S.L) * 3 + Math.round(S.sw * 10));
  const { bed } = S;
  const body = [];
  const shade = [];
  const crack = [];
  const debris = [];
  let y = bed.top - S.sw * 0.4;
  let drift = 0;
  while (y < bed.bottom + 2) {
    // 大多是长的一节（香灰本来连着），节间一道细缝；隔几节真断开一道
    const len = 7 + R() * 30;
    const broken = R() < 0.22;
    const gap = broken ? 0.9 + R() * 1.4 : 0.2 + R() * 0.25;
    const ya = y;
    const yb = Math.min(bed.bottom + S.sw * 0.4, y + len);
    if (yb - ya > 1) {
      const cy = (ya + yb) / 2;
      // 这一节往旁边歪多少：大多跟着香的线走，几节塌下来、往一边滑
      const slump = R() < 0.14;
      drift = drift * 0.4 + (R() - 0.5) * S.sw * (slump ? 0.8 : 0.18);
      const swell = slump ? 1.25 + R() * 0.3 : 1.04 + R() * 0.12;
      const dft = drift;
      const xAt = (/** @type {number} */ yy) => S.x(yy) + dft;
      const hwAt = (/** @type {number} */ yy) => (S.w(yy) / 2) * swell;
      const hw = hwAt(cy);
      const cx = xAt(cy);
      const rot = (R() - 0.5) * (slump ? 8 : 2.5);
      const d = segment(R, xAt, hwAt, ya, yb, slump ? 0.2 : 0.09);
      const tr = ` transform="rotate(${f1(rot)} ${f1(cx)} ${f1(cy)})"`;
      // 一节一个灰色：有的白一点、有的灰黄一点、有的发暗（烧得透不透不一样）
      const tone = R();
      body.push(`<path class="ash${tone < 0.3 ? " a2" : tone > 0.85 ? " a3" : ""}"${tr} d="${d}"/>`);
      shade.push(`<path${tr} d="${d}"/>`);
      // 一节里面横着几道细裂
      for (let k = 0; k < (yb - ya) / 6; k++) {
        if (R() < 0.45) continue;
        const cyy = ya + 1.5 + R() * (yb - ya - 3);
        const w0 = hw * (0.3 + R() * 0.6);
        const xo = (R() - 0.5) * hw * 0.6;
        crack.push(`M${f1(xAt(cyy) + xo - w0)} ${f1(cyy)} l${f1(w0 * 2)} ${f1((R() - 0.5) * 0.8)}`);
      }
      // 碎灰：断的地方多、平时少，离柱子越远越少
      const nd = (broken ? 3 + Math.round(R() * 3) : 0) + (slump ? 3 : 0) + Math.round((R() * (yb - ya)) / 10);
      for (let k = 0; k < nd; k++) {
        // 多往右下（灰往背光那边落）
        const side = R() < 0.62 ? 1 : -1;
        const dyy = broken && R() < 0.55 ? yb + (R() - 0.3) * 3 : ya + R() * (yb - ya);
        const dx = side * (hw + 0.5 + Math.pow(R(), 2.2) * S.sw * 2.6);
        const r = 0.25 + Math.pow(R(), 2.5) * 1.1;
        debris.push(`<path class="${R() < 0.75 ? "deb" : "deb dk"}" d="${chunk(R, xAt(dyy) + dx, dyy, r * (0.8 + R() * 0.6), r, 0.35)}"/>`);
      }
    }
    y = yb + gap;
  }
  return { body: body.join(""), shadow: shade.join(""), crack: crack.join(" "), debris: debris.join("") };
}

/** 火头的形：一截不齐的短棍（芯偏在一边），里面一两处更亮。原点在火头最前沿的中间。 */
function emberShape(/** @type {() => number} */ R, /** @type {number} */ sw, /** @type {number} */ tl) {
  const pts = [];
  const n = 7;
  // 左边从前沿往后、右边从后往前，各抖一点
  for (let i = 0; i <= n; i++) {
    const y = -0.6 + (tl + 0.6) * (i / n);
    pts.push(`${f2(-sw / 2 - (i === 0 ? -sw * 0.18 : (R() - 0.35) * sw * 0.18))} ${f2(y + (R() - 0.5) * 0.4)}`);
  }
  for (let i = n; i >= 0; i--) {
    const y = -0.6 + (tl + 0.6) * (i / n);
    pts.push(`${f2(sw / 2 + (i === 0 ? -sw * 0.15 : (R() - 0.35) * sw * 0.18))} ${f2(y + (R() - 0.5) * 0.4)}`);
  }
  const front = `Q${f2((R() - 0.5) * sw * 0.4)} ${f2(-1.2 - R() * 0.5)} `;
  const d = `M${pts.slice(0, n + 1).join(" L")} L${pts.slice(n + 1, -1).join(" L")} L${pts[pts.length - 1]} ${front}${pts[0]} Z`;
  const hot = [];
  for (let k = 0; k < 2; k++) {
    const hx = (R() - 0.5) * sw * 0.5;
    const hy = 0.2 + R() * tl * 0.35;
    hot.push(`<ellipse class="hot${k ? " dim" : ""}" cx="${f2(hx)}" cy="${f2(hy)}" rx="${f2(sw * (0.16 + R() * 0.12))}" ry="${f2(sw * (0.22 + R() * 0.15))}"/>`);
  }
  return { d, hot: hot.join("") };
}

/** 刻度一道的样子：刻得深浅、长短、斜不斜都差一点。 */
function tickLook(/** @type {() => number} */ R) {
  return { depth: 0.55 + R() * 0.45, dl: (R() - 0.5) * 1.4, dr: (R() - 0.5) * 1.2, tilt: (R() - 0.5) * 0.9 };
}

/**
 * 香盒上那张 SVG 的骨架（盒子左上角为原点、和盒子一样大，overflow 可见：数字写在盒外的桌上）。perSec 变了、盒子大小变了才重建。
 * 刻度刻进右边的木框：一道深的刻痕，里面嵌一线淡金，右下沿一线亮（刻痕朝光的那面）。烟从火头往右下（影子的方向）飘，是一笔静的淡烟。
 * @param {{ w: number, h: number, seed?: number }} p
 */
export function incenseSvg(p, /** @type {number} */ perSec) {
  const S = stickShape(p);
  const { bed, sw, L } = S;
  const R = rand(5003 + (p.seed ?? 1) * 17);
  const ticks = incenseTicks(perSec);
  const perMs = perSec * 1000;
  const marks = ticks
    .map((t) => {
      const y = burnY(bed, t * 1000, perMs);
      const k = tickLook(R);
      const xa = p.w - bed.frame * 0.85 + k.dl;
      const xb = p.w - bed.frame * 0.15 + k.dr;
      const ln = (/** @type {string} */ c, /** @type {number} */ dy, /** @type {number} */ op) =>
        `<line class="${c}" x1="${f1(xa)}" x2="${f1(xb)}" y1="${f1(y + dy - k.tilt / 2)}" y2="${f1(y + dy + k.tilt / 2)}" style="opacity:${f2(op)}"/>`;
      return ln("tick-cut", -0.3, k.depth) + ln("tick", 0.2, 0.55 + k.depth * 0.45) + ln("tick-lip", 1.1, k.depth) + `<text class="num" data-t="${t}" x="${f1(p.w + 6)}" y="${f1(y)}" dy="0.36em">${t}</text>`;
    })
    .join("");
  const tl = tipLen(sw);
  const all = ribbon(S, bed.top, bed.bottom);
  const ash = ashColumn(S);
  // 香身一段深一段浅：竖着的一条渐变，几处深、几处浅
  const mot = [];
  for (let k = 0; k <= 10; k++) {
    const v = R();
    mot.push(/** @type {[number, string, number]} */ ([k / 10, v < 0.5 ? "#1a0c04" : "#f0c898", v < 0.5 ? 0.06 + (0.5 - v) * 0.5 : (v - 0.5) * 0.28]));
  }
  const em = emberShape(R, sw, tl);
  const fib = (/** @type {string} */ c, /** @type {number} */ k, /** @type {number} */ seed, /** @type {number[]} */ ab) =>
    `<path class="${c}" d="${along(S, k, bed.top, bed.bottom)}" stroke-dasharray="${fiberDash(L, seed, ab[0], ab[1], ab[2], ab[3])}"/>`;
  return (
    `<svg class="incense" width="${p.w}" height="${p.h}" viewBox="0 0 ${p.w} ${p.h}" aria-hidden="true">` +
    `<defs>` +
    `<linearGradient id="inc-mottle" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="${f1(bed.top)}" y2="${f1(bed.bottom)}">${stops(mot)}</linearGradient>` +
    `<linearGradient id="inc-ash" x1="0" x2="1" y1="0" y2="0">${stops([[0, "#d6cfc1"], [0.3, "#c8c0b0"], [0.7, "#a89f8e"], [1, "#7c7466"]])}</linearGradient>` +
    `<linearGradient id="inc-ash2" x1="0" x2="1" y1="0" y2="0">${stops([[0, "#cbc3b2"], [0.3, "#bbb2a0"], [0.7, "#9c9280"], [1, "#72695a"]])}</linearGradient>` +
    `<linearGradient id="inc-ash3" x1="0" x2="1" y1="0" y2="0">${stops([[0, "#bab3a6"], [0.3, "#a69e91"], [0.7, "#8a8276"], [1, "#655e53"]])}</linearGradient>` +
    `<linearGradient id="inc-tip" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="-1.4" y2="${f1(tl)}">${stops([[0, "#ffe7a8"], [0.14, "#ffa64e"], [0.38, "#ea5a27"], [0.62, "#a02814"], [0.85, "#3a1a10"], [1, "#3a1a10", 0]])}</linearGradient>` +
    `<radialGradient id="inc-glow">${stops([[0, "#ff9a50", 0.55], [0.5, "#ff7030", 0.18], [1, "#ff6a30", 0]])}</radialGradient>` +
    `<filter id="inc-blur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="1.6"/></filter>` +
    `<filter id="inc-soft" x="-30%" y="-5%" width="160%" height="110%"><feGaussianBlur stdDeviation="0.8"/></filter>` +
    `<filter id="inc-halo" x="-200%" y="-200%" width="500%" height="500%"><feGaussianBlur stdDeviation="0.6"/></filter>` +
    `<clipPath id="inc-burnt"><rect class="burnt-clip" x="-20" y="${f1(bed.top - sw)}" width="${p.w + 40}" height="0"/></clipPath>` +
    `<clipPath id="inc-unburnt"><rect class="unburnt-clip" x="0" y="${f1(bed.top - sw)}" width="${p.w}" height="${f1(L + 2 * sw)}"/></clipPath>` +
    `</defs>` +
    marks +
    `<g class="ashcol" clip-path="url(#inc-burnt)">` +
    `<g class="ash-shadow" transform="translate(${SH.x} ${SH.y})" filter="url(#inc-soft)">${ash.shadow}</g>` +
    `<g class="debris">${ash.debris}</g>` +
    ash.body +
    `<path class="ash-crack" d="${ash.crack}"/>` +
    `</g>` +
    `<g class="stickg" clip-path="url(#inc-unburnt)">` +
    `<path class="stick-shadow" transform="translate(${SH.x} ${SH.y})" filter="url(#inc-soft)" d="${all}"/>` +
    `<path class="stick" d="${all}"/>` +
    `<path class="stick-mottle" d="${all}"/>` +
    `<path class="stick-dk" d="${along(S, 0.24, bed.top, bed.bottom)}" stroke-width="${f1(sw * 0.42)}"/>` +
    `<path class="stick-hi" d="${along(S, -0.2, bed.top, bed.bottom)}" stroke-width="${f1(sw * 0.22)}"/>` +
    fib("fiber", 0.08, 1, [3, 14, 1, 6]) +
    fib("fiber", -0.05, 4, [2, 9, 3, 11]) +
    fib("fiber hi", -0.3, 2, [3, 12, 2, 8]) +
    `</g>` +
    `<g class="tip" transform="translate(${f1(S.x(bed.top))} ${f1(bed.top)})">` +
    `<ellipse class="glow" cx="0" cy="${f1(sw * 0.4)}" rx="${f1(sw * 3.2)}" ry="${f1(sw * 3.8)}" fill="url(#inc-glow)"/>` +
    `<path class="smoke" d="M0 -1 c4 -3 7 3 11 1 s7 2 10 6 s6 3 9 8" filter="url(#inc-blur)"/>` +
    `<path class="ember" d="${em.d}" fill="url(#inc-tip)"/>` +
    `<g filter="url(#inc-halo)">${em.hot}</g>` +
    `</g>` +
    `</svg>`
  );
}

/** 一丝纤维 / 灰片（同一长度、同一 seed 每次一样）：长 a–b 的一笔，空 c–d。 */
function fiberDash(/** @type {number} */ L, /** @type {number} */ seed, /** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ c, /** @type {number} */ d) {
  const R = rand(Math.round(L) * 13 + seed);
  const out = [];
  let at = 0;
  while (at < L + 40) {
    const seg = a + R() * (b - a);
    const gap = c + R() * (d - c);
    out.push(seg.toFixed(1), gap.toFixed(1));
    at += seg + gap;
  }
  return out.join(" ");
}

/**
 * 这一刻的样子：on（轮到你，香点着）、left / per（毫秒）、red（剩得少了：没烧的那一截变朱）。
 * 轮到她：香没点，整炷满着、没有火头和烟。
 * @param {SVGSVGElement} svg
 * @param {{ w: number, h: number, seed?: number }} p
 * @param {{ left: number, per: number, on: boolean, red: boolean }} st
 */
export function incenseUpdate(svg, p, st) {
  const S = stickShape(p);
  const { bed, sw } = S;
  const y = st.on ? burnY(bed, st.left, st.per) : bed.top;
  const lit = st.on && st.left > 0;
  const q = (/** @type {string} */ s) => /** @type {SVGElement} */ (svg.querySelector(s));
  const set = (/** @type {Element} */ el, /** @type {Record<string, string | number>} */ a) => {
    for (const [k, v] of Object.entries(a)) el.setAttribute(k, String(v));
  };
  // 烧过的：灰柱从香头那一端露到火头；没烧的：从火头露到底（没点时连上头的圆头一起露）
  set(q(".burnt-clip"), { height: f1(y > bed.top + 0.5 ? y - (bed.top - sw) : 0) });
  const from = y > bed.top + 0.5 ? y : bed.top - sw;
  set(q(".unburnt-clip"), { y: f1(from), height: f1(y < bed.bottom - 0.5 ? bed.bottom + sw - from : 0) });
  set(q(".tip"), { transform: `translate(${f1(S.x(y))} ${f1(y)})` });
  svg.classList.toggle("red", !!st.red);
  svg.classList.toggle("lit", lit);
  for (const n of svg.querySelectorAll(".num")) {
    const t = Number(/** @type {Element} */ (n).getAttribute("data-t")) * 1000;
    n.classList.toggle("past", st.on && st.left < t);
    n.classList.toggle("hot", t <= Math.min(10_000, st.per / 3) + 1);
  }
}

/** 读屏念的：「这一炷香还剩 18 秒」；轮到她「香还没点，每手 30 秒」。 */
export const incenseLabel = (/** @type {{ left: number, per: number, on: boolean }} */ st) =>
  st.on ? `这一炷香还剩 ${Math.max(0, Math.ceil(st.left / 1000))} 秒` : `香还没点，每手 ${Math.round(st.per / 1000)} 秒`;
