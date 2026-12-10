// @ts-check
// 终局大字（「E4」，设计 docs/board-games-feel.md §6 E4、§9.1–§9.4、§11.5「终局」；样子见 docs/board-games-ui.md「终局大字」）。
// 一局对弈、指点下完时，大字层（web/feel.js 的 #big，不跟着棋盘一颤）上一个智莽行的大字（web/fonts/brush-big.woff2，「BG Big」）：
//   win     胜：四边压一层淡墨；「胜」顺着笔势写出来、从 1.3 倍砸到纸上，落定整盘一颤、身后泼一团淡墨、甩出墨点；停一下，化开；压白文朱印「你胜」。
//   lose    负：棋盘淡下去一层；淡墨的「负」从上往下慢慢洇出来、往下沉，字底垂下三道墨；不泼、不砸；散开淡去；墨框印「她胜」洇出来。
//   draw    和：四边一层淡墨；「和」从左往右平平地写过去，左右各甩一小串墨点（对称）；化开；墨框印「和棋」。
//   resign  你认输：一笔干墨横着划过棋盘；「负」在上方洇出来（更小、更淡、不垂墨），底下一行小字「认输」；散开；墨框印「她胜」。她认输照「胜」。
// 化开只改大字层的 CSS（opacity、filter、scale），走合成器；印是 #seal（DOM），大字化开时压下去，播完留着。
// 三档（§9.1）：正常全有；少 = 字照出、照化开，不泼、不砸（不放大）、不颤、不甩墨点、不垂墨；关 = 静态的字和印，字 1.2 秒后撤掉（feel.play 的 still）。
// 时间都从「这一下开始」算（假时钟逐帧录、真时钟播一样）；墨点、泼墨的形状用固定种子，每次一样。
// 第一次画大字最贵（字体排版 + 飞白，设计 §9 实测），warmEnd() 在空闲时把这几个字先画进离屏 canvas（按棋盘大小、颜色缓存）。

import { END_HIT, endSound } from "./feel-sound.js";
import { clamp } from "./feel-moves.js";
import { drawSmoke } from "./feel-smoke.js";
import { drawEndHaze } from "./feel-haze.js";
import { DUST, darkNow, drawGrains, grains } from "./feel-dust.js";
import { holdOf } from "./feel-cine.js";
import { motion as currentMotion } from "./motion.js";

/** 大字用的字（fonts/subset.py 的 BIG 照这个切；test/fonts.test.ts 查）。 */
/** pass：游历一关过了（照「胜」的样子播，换这个字；打通整趟才是「胜」）。 */
export const BIG_TEXT = Object.freeze({ win: "胜", lose: "负", draw: "和", resign: "负", resignLine: "认输", check: "将", boss: "关主", pass: "过" });
/** 每种终局多长（毫秒，不含等最后一手落定的那一小段 lead）。都 ≤ 1.8 秒（§4.1）。 */
export const END_DUR = Object.freeze({ win: 1760, lose: 1700, draw: 1500, resign: 1600 });
/** 「关」时静态的字停多久。 */
export const STILL_MS = 1200;
/** 终局时最后一手还在落：最多等这么久再起大字（之后两样一起动，§4.2 最多两样）。 */
export const LEAD_MAX = 450;
/**
 *「E5」：关键一手 +「敲」、将死那一下的将军（play 时标了 lead）要整段播完再起大字——不和大字叠（§4.2：同一时刻最多两样，
 * 它们本身已经是几样子一起动了），最多等这么久（关键一手 1.75 秒、将军 1.5 秒）。
 */
export const LEAD_KEY_MAX = 1800;
/** 「负」的终局：字洇出来那一下棋盘往下沉 1.5 像素（0.28 秒起、0.32 秒沉到底），0.7 秒起 0.9 秒里慢慢回来（设计 §9.2「负」）。只动棋盘层，「少」「关」没有。 */
export const LOSE_SINK = Object.freeze({ px: 1.5, at: 280, down: 320, back: 700, up: 900 });
export const loseSink = (t) => {
  const S = LOSE_SINK;
  const d = Math.min(1, Math.max(0, (t - S.at) / S.down));
  const u = Math.min(1, Math.max(0, (t - S.back) / S.up));
  return S.px * ease.out(d) * (1 - ease.inOut(u));
};
/** 印的样子：胜（游历的过关、通关也是）是白文朱印（实底），负、和、未过是墨框印。 */
const SOLID_SEALS = new Set(["你胜", "过关", "通关"]);
export const sealStyleOf = (text) => (SOLID_SEALS.has(text) ? "solid" : "line");
export const BIG_FONT = '"BG Big", "BG Brush", "STKaiti", "KaiTi", serif';

const ease = {
  out: (t) => 1 - Math.pow(1 - t, 3),
  in: (t) => t * t * t,
  inOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
};
/** 一段里的进度：t 毫秒、从 a 开始、长 d。 */
const seg = (t, a, d) => clamp((t - a) / d);

/** 可重复的随机数（墨点、飞白每次一样）。 */
function rng(seed) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 1_000_000) / 1_000_000;
  };
}

const dprNow = () => (typeof window !== "undefined" && window.devicePixelRatio) || 1;
const canvas = () => document.createElement("canvas");
const fontReady = () => {
  try {
    return typeof document === "undefined" || !document.fonts || document.fonts.check(`40px ${BIG_FONT}`, "胜");
  } catch {
    return true;
  }
};

// ---------- 大字（照样片 feel/jianghu.js 的 glyph / drawGlyph） ----------
const glyphs = new Map();
/** 一个大字画进离屏 canvas：飞白（顺着写的方向 angle，越往后笔毛越断）+ 一圈纸色的底（压在黑子上也看得清）。缓存（字体到了才缓存）。 */
/**
 * @param {string} text @param {number} size @param {string} color
 * @param {{ seed?: number, dry?: number, angle?: number, halo?: string | null }} [o]
 */
export function glyph(text, size, color, { seed = 1, dry = 0.5, angle = 0.3, halo = null } = {}) {
  size = Math.max(1, Math.round(size));
  const dpr = dprNow();
  const key = [text, size, color, seed, dry, angle, halo, dpr].join("|");
  const hit = glyphs.get(key);
  if (hit) return hit;
  const w = Math.ceil(size * (text.length + 0.6));
  const h = Math.ceil(size * 1.6);
  const mk = () => {
    const cv = canvas();
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
    // 新建的画布，一定拿得到 2d
    const g = /** @type {CanvasRenderingContext2D} */ (cv.getContext("2d"));
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    return /** @type {const} */ ([cv, g]);
  };
  const [cv, g] = mk();
  g.font = `${size}px ${BIG_FONT}`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = color;
  g.fillText(text, w / 2, h / 2 + size * 0.04);
  if (dry > 0) {
    const R = rng(seed);
    const L = Math.hypot(w, h) / 2;
    g.save();
    g.globalCompositeOperation = "destination-out";
    g.translate(w / 2, h / 2);
    g.rotate(angle);
    g.strokeStyle = "#000";
    g.lineCap = "round";
    const n = Math.round(70 * dry);
    for (let k = 0; k < n; k++) {
      const u0 = L * (-0.15 + R() * 1.05);
      const len = L * (0.12 + R() * 0.5);
      const v = (R() - 0.5) * h * 0.95;
      const late = clamp((u0 + L) / (2 * L));
      g.globalAlpha = clamp(0.25 + 0.75 * late * (0.6 + R() * 0.4));
      g.lineWidth = 0.6 + R() * size * 0.016;
      g.beginPath();
      g.moveTo(u0, v);
      g.lineTo(u0 + len, v + (R() - 0.5) * size * 0.04);
      g.stroke();
    }
    g.restore();
  }
  let out = cv;
  if (halo) {
    const [cv2, g2] = mk();
    g2.shadowColor = halo;
    g2.shadowBlur = Math.max(4, size * 0.045);
    g2.drawImage(cv, 0, 0, w, h);
    g2.drawImage(cv, 0, 0, w, h);
    out = cv2;
  }
  const G = { cv: out, w, h, size };
  if (fontReady()) {
    if (glyphs.size > 24) glyphs.clear();
    glyphs.set(key, G);
  }
  return G;
}

let scratch = null;
/** 把大字画到 g 上：reveal 0–1 是「写」到哪儿（顺着 angle 推一道带软边的口子）；soft 大 = 边软（洇出来）。 */
function drawGlyph(g, G, cx, cy, { reveal = 1, angle = 0.3, soft = 0.18, scale = 1, alpha = 1, rot = 0 } = {}) {
  if (alpha <= 0.003 || reveal <= 0) return;
  let img = G.cv;
  if (reveal < 1) {
    scratch ??= canvas();
    const sg = scratch.getContext("2d");
    if (scratch.width !== G.cv.width || scratch.height !== G.cv.height) {
      scratch.width = G.cv.width;
      scratch.height = G.cv.height;
    }
    sg.globalCompositeOperation = "source-over";
    sg.clearRect(0, 0, scratch.width, scratch.height);
    sg.drawImage(G.cv, 0, 0);
    sg.globalCompositeOperation = "destination-in";
    const W = scratch.width;
    const H = scratch.height;
    const L = Math.hypot(W, H) / 2;
    const ux = Math.cos(angle);
    const uy = Math.sin(angle);
    const gr = sg.createLinearGradient(W / 2 - ux * L, H / 2 - uy * L, W / 2 + ux * L, H / 2 + uy * L);
    const e = reveal * (1 + soft);
    gr.addColorStop(clamp(e - soft), "#000");
    gr.addColorStop(clamp(Math.max(e, e - soft + 0.001)), "rgba(0,0,0,0)");
    sg.fillStyle = gr;
    sg.fillRect(0, 0, W, H);
    sg.globalCompositeOperation = "source-over";
    img = scratch;
  }
  g.save();
  g.globalAlpha = alpha;
  g.translate(cx, cy);
  g.rotate(rot);
  g.scale(scale, scale);
  g.drawImage(img, -G.w / 2, -G.h / 2, G.w, G.h);
  g.restore();
}

// ---------- 泼墨、墨点、垂墨、干墨一笔 ----------
/** 泼墨：一团不圆的淡墨，往外甩出尖刺、刺尖一颗墨珠。k 0–1 是甩出去多远。 */
function splash(g, cx, cy, R, k, color, alpha, seed, spikes = 14) {
  if (alpha <= 0.003 || k <= 0 || R <= 0) return;
  const Rn = rng(seed);
  const e = ease.out(k);
  g.save();
  g.fillStyle = color;
  g.globalAlpha = alpha * 0.6;
  for (let j = 0; j < 6; j++) {
    const a = Rn() * Math.PI * 2;
    const d = Rn() * R * 0.14;
    g.beginPath();
    g.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, R * (0.16 + Rn() * 0.16) * (0.6 + 0.4 * e), 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = alpha;
  for (let j = 0; j < spikes; j++) {
    const a = Rn() * Math.PI * 2;
    const len = R * (0.45 + Rn() * 0.6) * e;
    const w0 = R * (0.025 + Rn() * 0.045);
    const ux = Math.cos(a);
    const uy = Math.sin(a);
    const bx = cx + ux * R * 0.12;
    const by = cy + uy * R * 0.12;
    const tx = cx + ux * len;
    const ty = cy + uy * len;
    g.beginPath();
    g.moveTo(bx - uy * w0, by + ux * w0);
    g.quadraticCurveTo((bx + tx) / 2 - uy * w0 * 0.35, (by + ty) / 2 + ux * w0 * 0.35, tx, ty);
    g.quadraticCurveTo((bx + tx) / 2 + uy * w0 * 0.35, (by + ty) / 2 - ux * w0 * 0.35, bx + uy * w0, by - ux * w0);
    g.fill();
    if (Rn() < 0.7) {
      const d = len * (1.12 + Rn() * 0.25);
      g.beginPath();
      g.arc(cx + ux * d, cy + uy * d, w0 * (0.5 + Rn() * 0.6) * e, 0, Math.PI * 2);
      g.fill();
    }
  }
  g.restore();
}

/** 一把墨点：从 (x, y) 往 dir ± spread/2 飞出去，越飞越慢、大的飞得近；落定变圆、留淡痕再化掉。 */
export function makeDrops(seed, n, { x, y, dir = 0, spread = Math.PI * 2, dist = [18, 48], size = [1.2, 3.2], t0 = 0, fly = [110, 190], lag = 40 }) {
  const R = rng(seed);
  return Array.from({ length: n }, () => {
    const a = dir + (R() - 0.5) * spread;
    const s = size[0] + R() * (size[1] - size[0]);
    const heavy = (s - size[0]) / Math.max(0.01, size[1] - size[0]);
    return { x, y, ux: Math.cos(a), uy: Math.sin(a), D: (dist[0] + R() * (dist[1] - dist[0])) * (1 - 0.35 * heavy), size: s, t0: t0 + R() * lag, fly: fly[0] + R() * (fly[1] - fly[0]) };
  });
}
function drawDrops(g, drops, t, color, { alpha = 0.85, stain = 0.32, fade = 420 } = {}) {
  g.save();
  g.fillStyle = color;
  for (const d of drops) {
    const tt = t - d.t0;
    if (tt < 0) continue;
    const f = clamp(tt / d.fly);
    const p = ease.out(f) * d.D;
    const x = d.x + d.ux * p;
    const y = d.y + d.uy * p;
    if (f < 1) {
      const st = 1 + 2.2 * (1 - f);
      g.globalAlpha = alpha;
      g.beginPath();
      g.ellipse(x, y, d.size * st, d.size * (0.9 - 0.2 * (1 - f)), Math.atan2(d.uy, d.ux), 0, Math.PI * 2);
      g.fill();
    } else {
      const k = clamp((tt - d.fly) / fade);
      if (k >= 1) continue;
      const a = alpha * (1 - k) * (k < 0.12 ? 1 : stain / alpha + (1 - stain / alpha) * (1 - Math.min(1, k * 4)));
      g.globalAlpha = Math.max(0, a);
      g.beginPath();
      g.arc(x, y, d.size * (1.05 + 0.35 * ease.out(k)), 0, Math.PI * 2);
      g.fill();
    }
  }
  g.restore();
}

/** 往下淌的墨：从 (x, y) 往下 len，越往下越细，头上一颗墨珠。 */
function drip(g, x, y, len, w, color, alpha) {
  if (alpha <= 0.003 || len <= 0.5) return;
  g.save();
  g.globalAlpha = alpha;
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(x - w / 2, y);
  g.quadraticCurveTo(x - w * 0.18, y + len * 0.6, x, y + len);
  g.quadraticCurveTo(x + w * 0.18, y + len * 0.6, x + w / 2, y);
  g.fill();
  g.beginPath();
  g.arc(x, y + len, w * 0.42, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

/**
 * 一笔干墨（从 (x0, y0) 到 (x1, y1)，略往上拱）：p 0–1 写到哪儿。一根根笔毛沿笔势走：起笔顿（粗）、收笔尖（细），
 * 笔毛在中段以后一段段断开（飞白），越靠边、越往后断得越多。
 */
function dryStroke(g, x0, y0, x1, y1, width, p, color, alpha, seed) {
  if (p <= 0 || alpha <= 0.003) return;
  const R = rng(seed);
  const len = Math.hypot(x1 - x0, y1 - y0);
  const ux = (x1 - x0) / len;
  const uy = (y1 - y0) / len;
  const bow = width * 0.35;
  const env = (u) => (u < 0.1 ? 0.6 + 0.4 * Math.sin((u / 0.1) * Math.PI * 0.5) : u > 0.62 ? Math.max(0.08, 1 - 0.92 * Math.pow((u - 0.62) / 0.38, 1.2)) : 1);
  const at = (u, v) => {
    const off = v - bow * Math.sin(Math.PI * u);
    return [x0 + ux * len * u - uy * off, y0 + uy * len * u + ux * off];
  };
  const hairs = 30;
  const steps = 48;
  g.save();
  g.strokeStyle = color;
  g.lineCap = "round";
  for (let k = 0; k < hairs; k++) {
    const q = k / (hairs - 1) - 0.5;
    const v = q * width * (0.9 + R() * 0.2);
    const edge = Math.abs(q) * 2;
    const n = 1 + Math.floor(R() * 3 + edge * 3);
    const gaps = Array.from({ length: n }, () => {
      const g0 = 0.3 + R() * 0.65;
      return [g0, g0 + 0.02 + R() * (0.05 + 0.12 * edge)];
    });
    g.globalAlpha = alpha * (0.45 + 0.55 * R()) * (1 - 0.45 * edge);
    g.lineWidth = Math.max(0.7, (width / hairs) * (1.3 + R() * 0.9));
    g.beginPath();
    let down = false;
    for (let j = 0; j <= steps; j++) {
      const u = (j / steps) * p;
      const inside = Math.abs(q) * 2 <= env(u) && !gaps.some(([a, b]) => u > a && u < b);
      if (!inside) {
        down = false;
        continue;
      }
      const [x, y] = at(u, v * env(u) ** 0.5);
      if (down) g.lineTo(x, y);
      else g.moveTo(x, y);
      down = true;
    }
    g.stroke();
  }
  g.restore();
}


// ---------- 底：四边一层淡墨 / 整盘淡下去一层 ----------
function wash(g, W, H, color, alpha) {
  if (alpha <= 0.003 || !color) return;
  const gr = g.createRadialGradient(W / 2, H * 0.48, Math.min(W, H) * 0.38, W / 2, H * 0.48, Math.hypot(W, H) * 0.56);
  gr.addColorStop(0, "rgba(0,0,0,0)");
  gr.addColorStop(1, color);
  g.save();
  g.globalAlpha = alpha;
  g.fillStyle = gr;
  g.fillRect(0, 0, W, H);
  g.restore();
}
function paper(g, W, H, color, alpha) {
  if (alpha <= 0.003 || !color) return;
  g.save();
  g.globalAlpha = alpha;
  g.fillStyle = color;
  g.fillRect(0, 0, W, H);
  g.restore();
}

// ---------- 印 ----------
/** 盖印：从大、淡压下去，按实了略收一下（§9.2 胜）。k 是从压下去那一刻起的毫秒。 */
function pressSeal(el, t, at, full) {
  if (!el) return;
  const a = seg(t, at, 240);
  const b = seg(t, at + 240, 200);
  el.style.opacity = String(clamp(a * 1.6) * 0.95);
  el.style.scale = !full ? "" : String(a < 1 ? 1.55 - 0.61 * ease.in(a) : 0.94 + 0.06 * ease.out(b));
  el.style.filter = "";
}
/** 墨框印洇出来：从糊到清。 */
function bleedSeal(el, t, at) {
  if (!el) return;
  const a = seg(t, at, 450);
  el.style.opacity = String(a * 0.88);
  el.style.scale = "";
  el.style.filter = a < 1 ? `blur(${((1 - a) * 4).toFixed(2)}px)` : "";
}

// ---------- 四种终局 ----------
/** 淡墨色：天书、榧木两份主题没给 --ink-hill，退回正文色。 */
const inkOf = (c) => c.colors.inkHill || c.colors.text;
/** 化开：大字层的 CSS 往淡、往糊、略放大。 */
function dissolve(big, t, a, d, { blur0 = 0, blur1 = 7, grow = 0.05 } = {}) {
  const k = seg(t, a, d);
  const b = blur0 + (blur1 - blur0) * k;
  big.style({ opacity: k > 0 ? 1 - ease.in(k) : "", filter: b > 0.05 ? `blur(${b.toFixed(2)}px)` : "", transform: k > 0 && grow ? `scale(${(1 + grow * ease.out(k)).toFixed(4)})` : "" });
}

/**
 * 每种终局：frame(c, t, o) 画 t 毫秒那一帧（t 从起大字算），still(c, o) 是「关」时的静态样子（只画大字层）。
 * o：{ seal: HTMLElement | null, cache: {} }（墨点这些在 cache 里留着，每帧不重算）。
 */
export const END_SCENES = {
  win: {
    dur: END_DUR.win,
    frame(c, t, o) {
      const B = c.big;
      const { W, H } = c;
      const full = c.motion === "normal";
      const col = c.colors;
      const cx = W / 2;
      const cy = H * 0.47;
      const size = W * 0.52;
      const imp = 250;
      const write = 200;
      B.clear();
      wash(B.g, W, H, col.endWash, ease.out(seg(t, 0, 400)));
      if (full) {
        // 墨烟（web/feel-smoke.js）：写的时候一圈墨往字里收，砸下去那一下一圈往外炸开、横着走得更远、往上飘，越走越淡
        if (t < imp) {
          const e = ease.in(seg(t, 0, imp));
          const inner = 0.75 * (1 - e);
          drawSmoke(B.g, W, H, { mode: "ring", t, k: [inner, inner + 0.4, 0.6, 0], color: col.win, alpha: 0.65 * Math.pow(e, 0.6), cx, cy, seed: 0.31 });
        } else {
          const e = ease.out(seg(t, imp, 1150));
          drawSmoke(B.g, W, H, { mode: "ring", t, k: [0.04 + 0.95 * Math.pow(e, 1.4), 0.32 + 1.35 * e, 0.5, 0.28 * e], color: col.win, alpha: 0.95 * Math.pow(1 - seg(t, imp + 380, 950), 1.2), cx, cy, seed: 0.31 });
        }
        splash(B.g, cx, cy, size * 0.62, seg(t, imp, 160), col.win, 0.2, 31);
        o.cache.drops ??= makeDrops(41, 16, { x: cx, y: cy, dist: [size * 0.45, size * 0.85], size: [1.4, size * 0.02 + 2], t0: imp, fly: [120, 220], lag: 30 });
        drawDrops(B.g, o.cache.drops, t, col.win, { alpha: 0.85, stain: 0.35, fade: 520 });
        // 粒子：砸下以后墨尘从字身上往上、往外散（单位是字的大小），化开前淡完
        o.cache.mist ??= grains(DUST.win, 53, { room: 1050 + 500 - imp });
        drawGrains(c, o.cache.mist, t - imp, { cx, cy, step: size, kind: "ink", g: B.g, color: col.win });
      }
      const G = glyph(o.text ?? BIG_TEXT.win, size, col.win, { seed: 7, dry: 0.55, angle: 0.55, halo: col.winUnder });
      const w = seg(t, imp - write, write);
      const sc = !full ? 1 : w < 1 ? 1.3 - 0.3 * ease.in(w) : 1 - 0.03 * Math.sin(Math.PI * seg(t, imp, 180));
      drawGlyph(B.g, G, cx, cy, { reveal: ease.in(w), angle: 0.55, soft: 0.16, scale: sc, rot: -0.05 });
      c.tremble(imp, 3, 240);
      dissolve(B, t, 1050, 500, { blur1: 7 });
      if (t < 1000) hideSeal(o.seal);
      else pressSeal(o.seal, t, 1000, full);
    },
    still(c, o) {
      const { W, H } = c;
      wash(c.big.g, W, H, c.colors.endWash, 1);
      drawGlyph(c.big.g, glyph(o?.text ?? BIG_TEXT.win, W * 0.52, c.colors.win, { seed: 7, dry: 0.55, angle: 0.55, halo: c.colors.winUnder }), W / 2, H * 0.47);
    },
  },
  lose: {
    dur: END_DUR.lose,
    frame(c, t, o) {
      const B = c.big;
      const { W, H } = c;
      B.clear();
      paper(B.g, W, H, c.colors.paper, 0.6 * ease.out(seg(t, 200, 800)));
      if (c.motion === "normal") {
        // 墨烟从棋盘底下慢慢漫上来，把字底吞进去，再整体往上淡开
        const e = ease.out(seg(t, 120, 1050));
        drawSmoke(B.g, W, H, { mode: "rise", t, k: [-1.35 + 1.6 * e, 0.65, 0.35 * seg(t, 650, 1050), 0], color: inkOf(c), alpha: 0.72 * Math.pow(1 - seg(t, 1000, 700), 1.2), cx: W / 2, cy: H / 2, seed: 0.53 });
      }
      sink(c, t, { text: o.text ?? BIG_TEXT.lose, size: W * 0.48, cx: W / 2, cy: H * 0.44, start: 280, out: 1100, drips: true });
      if (c.motion === "normal") {
        // 粒子：几片纸灰从字上头慢慢飘下来、左右摆，落过沉下去的字（单位是字的大小）。画在效果层上：大字层化开时整层糊掉，灰在上面就看不见了
        const size = W * 0.48;
        o.cache.ash ??= grains(DUST.lose, 61, { room: END_DUR.lose - DUST.lose.delay });
        o.cache.dark ??= darkNow();
        drawGrains(c, o.cache.ash, t, { cx: W / 2, cy: H * 0.44 - size * 0.25, step: size, kind: "ash", dark: o.cache.dark, flat: 0.45 });
      }
      // 棋盘跟着往下沉一点、再慢慢回来（c.sink 只在「正常」时给）
      c.sink?.(loseSink(t));
      if (t < 1050) hideSeal(o.seal);
      else bleedSeal(o.seal, t, 1050);
    },
    still(c, o) {
      const { W, H } = c;
      paper(c.big.g, W, H, c.colors.paper, 0.6);
      drawGlyph(c.big.g, glyph(o?.text ?? BIG_TEXT.lose, W * 0.48, inkOf(c), { seed: 9, dry: 0.3, angle: Math.PI / 2, halo: c.colors.winUnder }), W / 2, H * 0.44, { alpha: 0.75 });
    },
  },
  draw: {
    dur: END_DUR.draw,
    frame(c, t, o) {
      const B = c.big;
      const { W, H } = c;
      const full = c.motion === "normal";
      const cx = W / 2;
      const cy = H * 0.47;
      const size = W * 0.46;
      B.clear();
      wash(B.g, W, H, c.colors.endWash, 0.6 * ease.out(seg(t, 0, 400)));
      if (full) {
        // 墨烟跟着笔往左右两边平平地铺开（着色器里取 |x|：左右对称）
        const e = ease.out(seg(t, 100, 850));
        drawSmoke(B.g, W, H, { mode: "band", t, k: [0.15 + 1.2 * e, 0.16 + 0.07 * e, 0, 0], color: c.colors.text, alpha: 0.78 * (1 - seg(t, 900, 600)), cx, cy, seed: 0.71 });
        // 左右各一小串墨点：右边那串是左边的镜像（对称）
        o.cache.dl ??= makeDrops(140, 6, { x: cx - size * 0.42, y: cy, dir: Math.PI, spread: 0.5, dist: [size * 0.1, size * 0.3], size: [1, 2.6], t0: 420, fly: [110, 180] });
        o.cache.dr ??= o.cache.dl.map((d) => ({ ...d, x: cx + size * 0.42, ux: -d.ux }));
        drawDrops(B.g, o.cache.dl, t, c.colors.text, { alpha: 0.8, stain: 0.35, fade: 600 });
        drawDrops(B.g, o.cache.dr, t, c.colors.text, { alpha: 0.8, stain: 0.35, fade: 600 });
      }
      const G = glyph(BIG_TEXT.draw, size, c.colors.text, { seed: 4, dry: 0.45, angle: 0, halo: c.colors.winUnder });
      const w = seg(t, 80, 360);
      drawGlyph(B.g, G, cx, cy, { reveal: ease.inOut(w), angle: 0, soft: 0.3, scale: full ? 1.06 - 0.06 * ease.out(w) : 1, alpha: 0.88 });
      dissolve(B, t, 950, 500, { blur1: 6 });
      if (t < 1000) hideSeal(o.seal);
      else bleedSeal(o.seal, t, 1000);
    },
    still(c) {
      const { W, H } = c;
      wash(c.big.g, W, H, c.colors.endWash, 0.6);
      drawGlyph(c.big.g, glyph(BIG_TEXT.draw, W * 0.46, c.colors.text, { seed: 4, dry: 0.45, angle: 0, halo: c.colors.winUnder }), W / 2, H * 0.47, { alpha: 0.88 });
    },
  },
  resign: {
    dur: END_DUR.resign,
    frame(c, t, o) {
      const B = c.big;
      const { W, H } = c;
      const y = H * 0.58;
      const size = W * 0.36;
      B.clear();
      paper(B.g, W, H, c.colors.paper, 0.6 * ease.out(seg(t, 0, 600)));
      if (c.motion === "normal") {
        // 那一笔划过去，笔后面扬起一溜淡烟，慢慢往上散（比输棋轻）
        drawSmoke(B.g, W, H, { mode: "trail", t, k: [-1 + 2.2 * ease.in(seg(t, 20, 330)), 0.07 + 0.06 * seg(t, 100, 900), 0.3 * ease.out(seg(t, 300, 1100)), 0], color: inkOf(c), alpha: 0.6 * (1 - seg(t, 900, 600)), cx: W / 2, cy: y + W * 0.02, seed: 0.89 });
      }
      // 干墨一笔画在棋盘那一层（效果层）：把这一盘收了；随大字一起淡掉
      dryStroke(c.g, W * 0.1, y, W * 0.9, y - W * 0.03, W * 0.055, ease.in(seg(t, 0, 280)), inkOf(c), 0.55 * (1 - seg(t, 1000, 500)), 44);
      sink(c, t, { text: BIG_TEXT.resign, size, cx: W / 2, cy: y - size * 0.55, start: 300, out: 1000, alpha: 0.7, drips: false });
      resignLine(B.g, W / 2, y + size * 0.28, size, c.colors.text, 0.75 * seg(t, 520, 300));
      if (t < 1050) hideSeal(o.seal);
      else bleedSeal(o.seal, t, 1050);
    },
    still(c) {
      const { W, H } = c;
      const y = H * 0.58;
      const size = W * 0.36;
      paper(c.big.g, W, H, c.colors.paper, 0.6);
      drawGlyph(c.big.g, glyph(BIG_TEXT.resign, size, inkOf(c), { seed: 9, dry: 0.3, angle: Math.PI / 2, halo: c.colors.winUnder }), W / 2, y - size * 0.55, { alpha: 0.7 });
      resignLine(c.big.g, W / 2, y + size * 0.28, size, c.colors.text, 0.75);
    },
  },
};

/** 「认输」那一行小字（也是智莽行）。 */
function resignLine(g, x, y, size, color, alpha) {
  if (alpha <= 0.003) return;
  g.save();
  g.globalAlpha = alpha;
  g.fillStyle = color;
  g.font = `${Math.max(14, Math.round(size * 0.22))}px ${BIG_FONT}`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(BIG_TEXT.resignLine, x, y);
  g.restore();
}

/** 「负」这类沉下去的大字：从上往下洇出来（软边、一直带点糊），往下沉，字底垂下几道墨；再散开淡去。 */
function sink(c, t, { text, size, cx, cy, start, out, alpha = 0.75, drips = true }) {
  const B = c.big;
  const full = c.motion === "normal";
  const color = inkOf(c);
  const G = glyph(text, size, color, { seed: 9, dry: 0.3, angle: Math.PI / 2, halo: c.colors.winUnder });
  const r = seg(t, start, 600);
  const dy = (full ? 10 : 4) * ease.inOut(seg(t, start, 1300));
  const sc = full ? 1.05 - 0.05 * ease.out(seg(t, start, 700)) : 1;
  drawGlyph(B.g, G, cx, cy + dy, { reveal: ease.out(r), angle: Math.PI / 2, soft: 0.5, scale: sc, alpha });
  if (drips && full) {
    [
      [-0.2, 0.36, 0],
      [0.03, 0.4, 1],
      [0.21, 0.37, 2],
    ].forEach(([fx, fy, j]) => {
      const k = ease.in(seg(t, start + 380 + j * 90, 650));
      drip(B.g, cx + size * fx, cy + dy + size * fy, size * (0.14 + 0.06 * j) * k, size * 0.05, color, alpha * 0.9);
    });
  }
  const k = seg(t, out, 550);
  const blur = 0.7 + (1 - ease.out(r)) * 4.5 + k * 9;
  B.style({ opacity: k > 0 ? 1 - ease.in(k) : "", filter: `blur(${blur.toFixed(2)}px)`, transform: "" });
}

function hideSeal(el) {
  if (!el) return;
  el.style.opacity = "0";
  el.style.scale = "";
  el.style.filter = "";
}
/** 印交回 CSS（播完、跳到最后）。 */
function restSeal(el) {
  if (!el) return;
  el.style.opacity = "";
  el.style.scale = "";
  el.style.filter = "";
  el.classList.remove("waiting");
}

/**
 * 起一个终局大字。scene：win / lose / draw / resign；seal：#seal（已经由 main.js 换好字和样子）；
 * text：换掉这一种的大字（只管 win、lose：游历一关过了照「胜」的样子写「过」），字要在 BIG_TEXT 里（字体子集只切了这几个）。
 * 最后一手还在落（feel.remaining() > 0）就先等它落定（最多 LEAD_MAX），再起大字；关键一手 +「敲」、将死的将军（lead）等它整段播完
 * （最多 LEAD_KEY_MAX）。返回 feel.play 的句柄（end() 跳到最后）。
 * @param {import("./feel.js").Feel} feel
 * onDone：播完、被跳过、「关」时静着的字撤掉以后叫一次（这时棋盘上才浮出「再来一盘」那一条）。
 * haze（「L4」，象棋）：盘面上再贴一层很淡的硝烟（web/feel-haze.js），画在大字层最底下，跟着大字化开。
 * onLand：大字砸下那一刻（和终局那一声同一刻，END_HIT）叫一次；「关」、跳到最后、播完时还没叫就当时叫。
 * main.js 用它等大字落下再亮出上沿的结果。
 * cine（web/feel-cine.js）：关键时刻的镜头（黑边、推近、四周淡下去），跟着这里的帧走；播完、跳到最后、「关」时收回。
 * 胜、负在「正常」时，决胜那一手落定以后先停 CINE.hold 毫秒再起大字；大字那一段压短同样的时间（整段时长不变，还是 END_DUR）。
 * @param {{ scene: "win" | "lose" | "draw" | "resign", text?: string, seal?: HTMLElement | null, onDone?: () => void, onLand?: () => void, haze?: boolean, cine?: import("./feel-cine.js").Cine | null, motion?: () => string }} o
 */
export function playEnd(feel, { scene, text = undefined, seal = null, onDone = undefined, onLand = undefined, haze = false, cine = null, motion = currentMotion }) {
  const S = END_SCENES[scene];
  if (!S) return null;
  const lead = Math.round(Math.max(Math.min(LEAD_MAX, Math.max(0, feel.remaining?.() ?? 0)), Math.min(LEAD_KEY_MAX, Math.max(0, feel.remaining?.("lead") ?? 0))));
  const o = { seal, cache: {}, text };
  // 停一下：大字起得晚 hold，大字自己按 speed 倍快播完（整段还是 S.dur）。开始时定下来，中途换动效档位也不变
  const hold = holdOf(scene, motion());
  const speed = hold ? S.dur / (S.dur - hold) : 1;
  const hit = hold + END_HIT[scene] / speed;
  // 声音（web/feel-sound.js）：胜一声鼓（砸下那一刻）、负低磬、和小磬、认输木鱼；动效关了当下就响
  endSound(scene, lead + hit - END_HIT[scene]);
  seal?.classList.add("waiting");
  hideSeal(seal);
  let landed = false;
  const land = () => {
    if (landed) return;
    landed = true;
    onLand?.();
  };
  return feel.play({
    dur: lead + S.dur,
    still: STILL_MS,
    frame(c, t) {
      if (t >= lead + hit) land();
      cine?.at("end", t - lead - hold, c.motion);
      if (t < lead + hold || !c.big) return void hideSeal(seal);
      const tt = (t - lead - hold) * speed;
      S.frame(c, tt, o);
      if (haze) drawEndHaze(c, tt);
    },
    stillFrame(c) {
      if (c.big) S.still(c, o);
      cine?.reset();
      restSeal(seal);
      land();
    },
    done() {
      cine?.reset();
      restSeal(seal);
      land();
      onDone?.();
    },
  });
}

/** 空闲时把这几个大字先画进离屏 canvas（W：棋盘边长；colors：feel.colors()）。字体还没到就先等字体。 */
export function warmEnd(W, colors) {
  if (!W || !colors || typeof document === "undefined") return;
  const run = () => {
    glyph(BIG_TEXT.win, W * 0.52, colors.win, { seed: 7, dry: 0.55, angle: 0.55, halo: colors.winUnder });
    glyph(BIG_TEXT.pass, W * 0.52, colors.win, { seed: 7, dry: 0.55, angle: 0.55, halo: colors.winUnder });
    const ink = colors.inkHill || colors.text;
    glyph(BIG_TEXT.lose, W * 0.48, ink, { seed: 9, dry: 0.3, angle: Math.PI / 2, halo: colors.winUnder });
    glyph(BIG_TEXT.draw, W * 0.46, colors.text, { seed: 4, dry: 0.45, angle: 0, halo: colors.winUnder });
    glyph(BIG_TEXT.resign, W * 0.36, ink, { seed: 9, dry: 0.3, angle: Math.PI / 2, halo: colors.winUnder });
    glyph(BIG_TEXT.check, W * CHECK_MARK.size, colors.vermilion, CHECK_GLYPH(colors));
  };
  const idle = (f) => (typeof requestIdleCallback === "function" ? requestIdleCallback(f, { timeout: 3000 }) : setTimeout(f, 300));
  const go = () => idle(() => (fontReady() ? run() : undefined));
  if (fontReady()) return void go();
  document.fonts
    ?.load(`40px ${BIG_FONT}`, "胜负和认输将过")
    .then(go)
    .catch(() => {});
}

// ---------- 将军时棋盘正中的大「将」 ----------
/**
 * 象棋将军、力打到将身上那一刻，棋盘正中一个朱色的大「将」：和终局大字同一个画法（智莽行 + 飞白 + 一圈纸色的底），
 * 小一号（棋盘宽的 0.34）、略斜。正常：从 1.25 倍砸到 1（pop），停 hold，淡掉 fade；少：不砸、从这一下一开始就淡入淡出
 * （整段放得进「少」的 520 毫秒）；关：不出。画在大字层（不跟着棋盘一颤），这一下播完大字层自己清掉。
 */
export const CHECK_MARK = Object.freeze({ size: 0.34, pop: 120, hold: 380, fade: 280, alpha: 0.9, rot: -0.07, less: { in: 80, hold: 260, fade: 180 } });
const CHECK_GLYPH = (colors) => ({ seed: 5, dry: 0.5, angle: 0.4, halo: colors.winUnder });

/** 从力到的那一刻算，大「将」一共多长（毫秒）。 */
export const checkMarkDur = (motion = "normal") => {
  const M = CHECK_MARK;
  return motion === "normal" ? M.pop + M.hold + M.fade : M.less.in + M.less.hold + M.less.fade;
};

/** 某一刻大「将」的样子（纯函数）：s 是从「起」算的毫秒（正常是力到的那一刻，少是这一下开始）。回 { scale, alpha }，不画回 null。 */
export function checkMarkAt(s, motion = "normal") {
  const M = CHECK_MARK;
  if (motion === "off" || s < 0) return null;
  if (motion !== "normal") {
    const L = M.less;
    const total = L.in + L.hold + L.fade;
    if (s >= total) return null;
    const a = s < L.in ? s / L.in : s < L.in + L.hold ? 1 : 1 - (s - L.in - L.hold) / L.fade;
    return { scale: 1, alpha: M.alpha * clamp(a) };
  }
  const total = M.pop + M.hold + M.fade;
  if (s >= total) return null;
  const p = clamp(s / M.pop);
  const scale = 1.25 - 0.25 * ease.out(p);
  const a = s < M.pop ? Math.min(1, s / 60) : s < M.pop + M.hold ? 1 : 1 - (s - M.pop - M.hold) / M.fade;
  return { scale, alpha: M.alpha * clamp(a) };
}

/** 将军那一下（web/feel-key.js 的 checkMove）每帧叫：c 是 feel 的 frame 上下文，t 这一下的毫秒，at 力到的那一刻。 */
export function drawCheckMark(c, t, at) {
  const B = c.big;
  if (!B) return;
  B.clear();
  const st = checkMarkAt(c.motion === "normal" ? t - at : t, c.motion);
  if (!st) return;
  const { W, H } = c;
  const col = c.colors;
  const G = glyph(BIG_TEXT.check, W * CHECK_MARK.size, col.vermilion, CHECK_GLYPH(col));
  drawGlyph(B.g, G, W / 2, H * 0.5, { scale: st.scale, alpha: st.alpha, rot: CHECK_MARK.rot });
}

// ---------- 关主登场：盘中竖着起大字「关主」（变体二） ----------
/**
 * 游历关主那一关摆好的那一下：棋盘正中竖着两个大字「关主」（终局大字同一个画法，一个字棋盘宽的 0.27），时间照样片：
 * 0.25 秒从 1.3 倍砸下（还淡）、停到 1.0 秒（盘面暗一点）、到 1.6 秒墨化开淡掉（大字层的 CSS 模糊、略放大）。停住时 main.js 在大字左下
 * 按一枚朱印（关主的名字，#bossseal），化开以后印落到盘左上角，这一关下完前一直在。少：不砸、不化，淡入淡出；关：不出（印直接在盘角）。
 */
export const BOSS_MARK = Object.freeze({ size: 0.27, pop: 250, hold: 750, fade: 600, seal: 420, dim: 0.1, rot: -0.035, less: { in: 150, hold: 600, fade: 300 } });

/** 一共多长（毫秒）。 */
export const bossMarkDur = (motion = "normal") => {
  const M = BOSS_MARK;
  if (motion === "off") return 0;
  return motion === "normal" ? M.pop + M.hold + M.fade : M.less.in + M.less.hold + M.less.fade;
};

/** 某一刻的样子（纯函数）：回 { scale, alpha, bleed（0–1，化开到哪）, dim（盘面暗多少） }，不画回 null。 */
export function bossMarkAt(s, motion = "normal") {
  const M = BOSS_MARK;
  if (motion === "off" || s < 0 || s >= bossMarkDur(motion)) return null;
  if (motion !== "normal") {
    const L = M.less;
    const a = s < L.in ? s / L.in : s < L.in + L.hold ? 1 : 1 - (s - L.in - L.hold) / L.fade;
    return { scale: 1, alpha: 0.95 * clamp(a), bleed: 0, dim: 0 };
  }
  const p = clamp(s / M.pop);
  if (s < M.pop) return { scale: 1.3 - 0.3 * ease.out(p), alpha: 0.55 + 0.4 * p, bleed: 0, dim: M.dim * p };
  if (s < M.pop + M.hold) return { scale: 1, alpha: 0.95, bleed: 0, dim: M.dim };
  const f = clamp((s - M.pop - M.hold) / M.fade);
  return { scale: 1 + 0.05 * f, alpha: 0.95 * (1 - f), bleed: f, dim: M.dim * (1 - f) };
}

/**
 * 播一遍关主登场。onSeal：该按印的那一刻（停住以后）叫一次；onDone：播完、被跳过时叫一次（印落到盘角）。动效「关」时不播，两个都当时叫。
 * 返回 feel.play 的句柄（end() 跳到最后），「关」时 null。
 * @param {import("./feel.js").Feel} feel
 * @param {{ motion?: string, onSeal?: () => void, onDone?: () => void }} o
 */
export function playBossMark(feel, { motion = "normal", onSeal = undefined, onDone = undefined } = {}) {
  let sealed = false;
  const seal = () => {
    if (sealed) return;
    sealed = true;
    onSeal?.();
  };
  if (motion === "off") {
    seal();
    onDone?.();
    return null;
  }
  const at = motion === "normal" ? BOSS_MARK.seal : BOSS_MARK.less.in;
  return feel.play({
    dur: bossMarkDur(motion),
    frame(c, t) {
      if (t >= at) seal();
      const B = c.big;
      if (!B) return;
      B.clear();
      const st = bossMarkAt(t, c.motion);
      if (!st) return;
      const { W, H } = c;
      const col = c.colors;
      const ink = col.inkHill || col.text;
      const size = W * BOSS_MARK.size;
      const [a, b] = [...BIG_TEXT.boss];
      const o = { seed: 11, dry: 0.45, angle: Math.PI / 2, halo: col.winUnder };
      const gap = size * 0.52 * st.scale;
      drawGlyph(B.g, glyph(a, size, ink, o), W / 2, H / 2 - gap, { scale: st.scale, alpha: st.alpha, rot: BOSS_MARK.rot });
      drawGlyph(B.g, glyph(b, size, ink, { ...o, seed: 12 }), W / 2, H / 2 + gap, { scale: st.scale, alpha: st.alpha, rot: BOSS_MARK.rot });
      if (st.bleed) B.style({ filter: `blur(${(1.6 * st.bleed).toFixed(2)}px)`, transform: `scale(${(1 + 0.04 * st.bleed).toFixed(3)})` });
      if (c.motion === "normal" && c.plate) c.plate({ filter: st.dim ? `brightness(${(1 - st.dim).toFixed(3)})` : "" });
    },
    done() {
      seal();
      onDone?.();
    },
  });
}
