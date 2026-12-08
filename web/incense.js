// @ts-check
// 卧香（docs/board-games/timer-design.md §1）：限时的局，盘右边一只竖放的长条枣木香盒（俯视），一炷香平躺在香灰上，
// 你这一手的时间从上往下烧：烧过的成一条淡灰的香灰线（断几处），火头是一颗小朱橙点、一圈很淡的光，一缕极淡的烟往影子那边飘（静的）。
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

const ASH = { bed: "#bdb5a8", speck: "rgba(90,80,70,0.22)", light: "rgba(255,252,245,0.35)" };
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

/** 香盒的底色：木框（枣木纹，和棋盒一样四边顺边走纹）、里面一床香灰（几粒深浅的灰点）。 */
export function incenseAlbedo(/** @type {CanvasRenderingContext2D} */ g, /** @type {{ x: number, y: number, w: number, h: number }} */ p) {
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
  const bw = bed.x1 - bed.x0;
  const bh = bed.y1 - bed.y0;
  g.fillStyle = ASH.bed;
  roundRect(g, x0 + bed.x0, y0 + bed.y0, bw, bh, bed.round * 0.5);
  g.fill();
  // 香灰：中间压平的一道略亮（香躺的地方），四周几粒细灰
  const ridge = g.createLinearGradient(x0 + bed.x0, 0, x0 + bed.x1, 0);
  ridge.addColorStop(0, "rgba(60,50,40,0.18)");
  ridge.addColorStop(0.5, ASH.light);
  ridge.addColorStop(1, "rgba(60,50,40,0.18)");
  g.fillStyle = ridge;
  roundRect(g, x0 + bed.x0, y0 + bed.y0, bw, bh, bed.round * 0.5);
  g.fill();
  const R = rand(211);
  g.fillStyle = ASH.speck;
  for (let k = 0; k < Math.round(bh / 3); k++) {
    g.beginPath();
    g.arc(x0 + bed.x0 + R() * bw, y0 + bed.y0 + R() * bh, 0.4 + R() * 0.7, 0, Math.PI * 2);
    g.fill();
  }
}

/** 香盒的高度和材质（光照层）：四边一圈木框只比香灰床高一点（盒子窄，框高了槽里全是阴影、香灰看着发黑），香灰不反光。 */
export function incenseRelief(hg, mg, e, /** @type {{ x: number, y: number, w: number, h: number }} */ p) {
  const x0 = p.x - p.w / 2;
  const y0 = p.y - p.h / 2;
  const bed = incenseBed(p);
  hg.fillStyle = e.hv(3.5);
  roundRect(hg, x0, y0, p.w, p.h, bed.round);
  hg.fill();
  hg.fillStyle = e.hv(2.4);
  roundRect(hg, x0 + bed.x0, y0 + bed.y0, bed.x1 - bed.x0, bed.y1 - bed.y0, bed.round * 0.5);
  hg.fill();
  mg.fillStyle = e.mv(0.3, 0);
  roundRect(mg, x0, y0, p.w, p.h, bed.round);
  mg.fill();
  woodBoxRelief(hg, mg, e, x0, y0, p.w, p.h, bed.frame, bed.round);
  mg.fillStyle = e.mv(0.02, 0);
  roundRect(mg, x0 + bed.x0, y0 + bed.y0, bed.x1 - bed.x0, bed.y1 - bed.y0, bed.round * 0.5);
  mg.fill();
}

// ── SVG：香、火头、烟、刻度、数字 ──────

/**
 * 香盒上那张 SVG 的骨架（盒子左上角为原点、和盒子一样大，overflow 可见：数字写在盒外的桌上）。perSec 变了、盒子大小变了才重建。
 * 烟从火头往右下（影子的方向）飘，是一笔静的淡烟。
 */
export function incenseSvg(/** @type {{ w: number, h: number }} */ p, /** @type {number} */ perSec) {
  const bed = incenseBed(p);
  const ticks = incenseTicks(perSec);
  const perMs = perSec * 1000;
  const tx0 = p.w - bed.frame * 0.85;
  const tx1 = p.w - bed.frame * 0.15;
  const marks = ticks
    .map((t) => {
      const y = burnY(bed, t * 1000, perMs).toFixed(1);
      return `<line class="tick" x1="${tx0.toFixed(1)}" x2="${tx1.toFixed(1)}" y1="${y}" y2="${y}"/><text class="num" data-t="${t}" x="${(p.w + 6).toFixed(1)}" y="${y}" dy="0.36em">${t}</text>`;
    })
    .join("");
  const L = bed.bottom - bed.top;
  return (
    `<svg class="incense" width="${p.w}" height="${p.h}" viewBox="0 0 ${p.w} ${p.h}" aria-hidden="true">` +
    `<defs><radialGradient id="inc-glow"><stop offset="0" stop-color="#ff8a4a" stop-opacity="0.7"/><stop offset="0.45" stop-color="#ff6a30" stop-opacity="0.26"/><stop offset="1" stop-color="#ff6a30" stop-opacity="0"/></radialGradient>` +
    `<filter id="inc-blur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="1.6"/></filter></defs>` +
    marks +
    `<line class="ash" x1="${bed.cx}" x2="${bed.cx}" y1="${bed.top}" y2="${bed.top}" stroke-dasharray="${ashDash(L)}"/>` +
    `<line class="stick" x1="${bed.cx}" x2="${bed.cx}" y1="${bed.top}" y2="${bed.bottom}"/>` +
    `<path class="smoke" d="" filter="url(#inc-blur)"/>` +
    `<circle class="glow" cx="${bed.cx}" cy="${bed.top}" r="${Math.max(8, p.w * 0.24).toFixed(1)}" fill="url(#inc-glow)"/>` +
    `<circle class="ember" cx="${bed.cx}" cy="${bed.top}" r="${Math.max(1.6, p.w * 0.045).toFixed(1)}"/>` +
    `</svg>`
  );
}

/** 香灰线断几处（同一长度每次一样）：长段、短缝交替。 */
function ashDash(/** @type {number} */ L) {
  const R = rand(Math.round(L) + 7);
  const out = [];
  let at = 0;
  while (at < L + 40) {
    const seg = 34 + R() * 60;
    const gap = 2 + R() * 2;
    out.push(seg.toFixed(1), gap.toFixed(1));
    at += seg + gap;
  }
  return out.join(" ");
}

/**
 * 这一刻的样子：on（轮到你，香点着）、left / per（毫秒）、red（剩得少了：没烧的那一截变朱）。
 * 轮到她：香没点，整炷满着、没有火头和烟。
 * @param {SVGSVGElement} svg
 * @param {{ w: number, h: number }} p
 * @param {{ left: number, per: number, on: boolean, red: boolean }} st
 */
export function incenseUpdate(svg, p, st) {
  const bed = incenseBed(p);
  const y = st.on ? burnY(bed, st.left, st.per) : bed.top;
  const lit = st.on && st.left > 0;
  const q = (/** @type {string} */ s) => /** @type {SVGElement} */ (svg.querySelector(s));
  const set = (/** @type {Element} */ el, /** @type {Record<string, string | number>} */ a) => {
    for (const [k, v] of Object.entries(a)) el.setAttribute(k, String(v));
  };
  set(q(".ash"), { y2: y.toFixed(1) });
  q(".ash").style.display = y > bed.top + 0.5 ? "" : "none";
  set(q(".stick"), { y1: y.toFixed(1) });
  q(".stick").style.display = y < bed.bottom - 0.5 ? "" : "none";
  svg.classList.toggle("red", !!st.red);
  svg.classList.toggle("lit", lit);
  set(q(".ember"), { cy: y.toFixed(1) });
  set(q(".glow"), { cy: y.toFixed(1) });
  // 烟：从火头往右下飘出盒子一点，弯两下
  const x = bed.cx;
  const d = `M${x.toFixed(1)} ${(y - 1).toFixed(1)} c4 -3 7 3 11 1 s7 2 10 6 s6 3 9 8`;
  set(q(".smoke"), { d });
  for (const n of svg.querySelectorAll(".num")) {
    const t = Number(/** @type {Element} */ (n).getAttribute("data-t")) * 1000;
    n.classList.toggle("past", st.on && st.left < t);
    n.classList.toggle("hot", t <= Math.min(10_000, st.per / 3) + 1);
  }
}

/** 读屏念的：「这一炷香还剩 18 秒」；轮到她「香还没点，每手 30 秒」。 */
export const incenseLabel = (/** @type {{ left: number, per: number, on: boolean }} */ st) =>
  st.on ? `这一炷香还剩 ${Math.max(0, Math.ceil(st.left / 1000))} 秒` : `香还没点，每手 ${Math.round(st.per / 1000)} 秒`;
