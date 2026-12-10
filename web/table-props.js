// @ts-check
// 桌上的小摆件（棋罐、棋盒以外的）：一卷半展开的竹简、一只粗瓷茶杯、一把紫砂壶。
//   放哪由 feel-props.js 的 extrasFor 算（棋盘右边那一条：竹简靠下、挨着你那只罐；桌子右上角她的壶和杯；棋盘左下角你的杯）。
//   两只杯是一套（同样的瓷），茶剩得不一样多（tea）、茶渍按 seed 各不相同。
//   都是俯视，光从左上来、影子往右下，和罐、盒同一个方向；哑光、用旧了的样子；同一局里样子不变（按 seed 定），不动。
// 怎么画：
//   - 光照层关着（#props）：tablePropAlbedo(g, p, "light" | "dark") 自己带上光影（明暗、软影子）。
//   - 光照层开着：tablePropAlbedo(g, p, "lit") 只画底色和纹，tablePropRelief 画高度和材质，影子由光照层算。

import { rand } from "./feel-material.js";

const TAU = Math.PI * 2;
/** 影子往哪边（光从左上来）。 */
const LX = 0.55;
const LY = 0.75;

/** 竹简几根平摊的竹片。 */
export const SLIP_N = 7;

/** 竹简（不转时）多宽多高：u 是一只罐的半径。 */
export function slipsSize(/** @type {number} */ u, n = SLIP_N) {
  const ws = u * 0.16;
  const gap = Math.max(0.6, u * 0.008);
  return { w: n * (ws + gap) + u * 0.62, h: u * 2.9, ws, gap, roll: u * 0.62 };
}

/** 摆件占的外框（#wrap 里的 CSS 像素，含壶嘴、壶把、竹简的绳头；不含影子）。 */
export function tablePropBox(/** @type {any} */ p) {
  if (p.type === "cup") return { x0: p.x - p.r, y0: p.y - p.r, x1: p.x + p.r, y1: p.y + p.r };
  if (p.type === "teapot") {
    const R = p.R;
    const sx = Math.cos(p.ang);
    const sy = Math.sin(p.ang);
    const xs = [p.x - R, p.x + R, p.x + sx * R * 1.8, p.x - sx * R * 1.56];
    const ys = [p.y - R, p.y + R, p.y + sy * R * 1.8, p.y - sy * R * 1.56];
    return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
  }
  if (p.type === "bamboo") {
    const { w, h } = slipsSize(p.u, p.n);
    // 转了一点（rot 很小）：外框按转过的四角算，左边再加绳头
    const c = Math.abs(Math.cos(p.rot));
    const s = Math.abs(Math.sin(p.rot));
    const hw = (w * c + h * s) / 2 + p.u * 0.3;
    const hh = (w * s + h * c) / 2;
    return { x0: p.x - hw, y0: p.y - hh, x1: p.x + hw - p.u * 0.3, y1: p.y + hh };
  }
  return null;
}

/** 摆件的 key（变了光照层才重新合成）。 */
export function tablePropKey(/** @type {any} */ p) {
  const at = `${Math.round(p.x)},${Math.round(p.y)}`;
  if (p.type === "cup") return `c:${at},${Math.round(p.r)}:${p.tea ?? ""}:${p.seed}`;
  if (p.type === "teapot") return `t:${at},${Math.round(p.R)},${p.ang.toFixed(2)}:${p.seed}`;
  return `s:${at},${Math.round(p.u)},${p.n ?? SLIP_N}:${p.seed}`;
}

/**
 * @typedef {{ dark: boolean, lit: boolean }} Tone
 */
const toneOf = (/** @type {"lit" | "light" | "dark"} */ t) => ({
  lit: t === "lit",
  dark: t === "dark" || (t === "lit" && typeof document !== "undefined" && document.documentElement.dataset.theme === "dark"),
});

/** 一团软影子（光照层开着时不画：光照层自己算）。h：离桌面多高（影子挪多远、多糊）。 */
function shadow(/** @type {CanvasRenderingContext2D} */ g, /** @type {Tone} */ o, /** @type {(g: CanvasRenderingContext2D) => void} */ path, /** @type {number} */ h, a = 1) {
  if (o.lit) return;
  g.save();
  g.filter = `blur(${(2 + h * 0.8).toFixed(1)}px)`;
  g.fillStyle = o.dark ? `rgba(0,0,0,${0.6 * a})` : `rgba(40,24,10,${0.34 * a})`;
  g.translate(LX * h, LY * h);
  g.beginPath();
  path(g);
  g.fill();
  g.restore();
}
/** 细颗粒：在当前 clip 里撒点（紫砂的砂、釉里的杂点）。 */
function speckle(/** @type {CanvasRenderingContext2D} */ g, /** @type {() => number} */ R, /** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ w, /** @type {number} */ h, /** @type {number} */ n, /** @type {string[]} */ cols, /** @type {number} */ size) {
  for (let k = 0; k < n; k++) {
    g.fillStyle = cols[Math.floor(R() * cols.length)];
    g.beginPath();
    g.arc(x + R() * w, y + R() * h, size * (0.3 + R() * 0.9), 0, TAU);
    g.fill();
  }
}
/** 光照层开着：明暗交给光照层，渐变只留很弱的一点（颜色本身的深浅）。 */
const shade = (/** @type {Tone} */ o, /** @type {string} */ flat, /** @type {string} */ lit) => (o.lit ? flat : lit);

// ── 紫砂壶：俯视看到壶身、肩、盖、钮，一侧壶嘴、一侧把 ──────

function teapotPaths(/** @type {{ x: number, y: number, R: number, ang: number }} */ p) {
  const { x, y, R, ang: sa } = p;
  const ha = sa + Math.PI;
  const nx = -Math.sin(sa);
  const ny = Math.cos(sa);
  const spout = (/** @type {CanvasRenderingContext2D} */ gg) => {
    const L = R * 0.78;
    const b0 = R * 0.3;
    const b1 = R * 0.12;
    const bx = x + Math.cos(sa) * R * 0.82;
    const by = y + Math.sin(sa) * R * 0.82;
    const tx = x + Math.cos(sa) * (R + L);
    const ty = y + Math.sin(sa) * (R + L);
    gg.moveTo(bx + nx * b0, by + ny * b0);
    gg.quadraticCurveTo(bx + Math.cos(sa) * L * 0.55 + nx * b0 * 0.55, by + Math.sin(sa) * L * 0.55 + ny * b0 * 0.55, tx + nx * b1, ty + ny * b1);
    gg.lineTo(tx - nx * b1, ty - ny * b1);
    gg.quadraticCurveTo(bx + Math.cos(sa) * L * 0.55 - nx * b0 * 0.55, by + Math.sin(sa) * L * 0.55 - ny * b0 * 0.55, bx - nx * b0, by - ny * b0);
    gg.closePath();
  };
  const hc = { x: x + Math.cos(ha) * R * 1.2, y: y + Math.sin(ha) * R * 1.2 };
  const hR = R * 0.34;
  const hT = R * 0.15;
  const handle = (/** @type {CanvasRenderingContext2D} */ gg) => {
    gg.ellipse(hc.x, hc.y, hR, hR * 0.86, ha, 0, TAU);
    gg.ellipse(hc.x, hc.y, hR - hT, (hR - hT) * 0.8, ha, 0, TAU, true);
  };
  return { spout, handle, hc, hR, hT, ha, nx, ny, tip: { x: x + Math.cos(sa) * R * 1.78, y: y + Math.sin(sa) * R * 1.78 }, lid: R * 0.54, knob: R * 0.15 };
}

function teapot(/** @type {CanvasRenderingContext2D} */ g, /** @type {Tone} */ o, /** @type {any} */ p) {
  const { x, y, R, ang: sa } = p;
  const Rn = rand(p.seed * 31 + 7);
  const P = teapotPaths(p);
  const body = (/** @type {CanvasRenderingContext2D} */ gg) => gg.arc(x, y, R, 0, TAU);
  shadow(g, o, body, R * 0.34);
  shadow(
    g,
    o,
    (gg) => {
      P.spout(gg);
      gg.moveTo(P.hc.x + P.hR, P.hc.y);
      gg.ellipse(P.hc.x, P.hc.y, P.hR, P.hR * 0.86, P.ha, 0, TAU);
    },
    R * 0.22,
    0.7,
  );
  const clay = o.dark ? ["#4a2618", "#5e3020", "#2e160c"] : ["#7a3f28", "#8e4d36", "#4f2516"];
  // 把：一圈厚泥条，外侧暗
  g.save();
  g.beginPath();
  P.handle(g);
  const hg = g.createLinearGradient(P.hc.x - P.hR, P.hc.y - P.hR, P.hc.x + P.hR, P.hc.y + P.hR);
  hg.addColorStop(0, clay[1]);
  hg.addColorStop(1, shade(o, clay[0], clay[2]));
  g.fillStyle = hg;
  g.fill("evenodd");
  g.restore();
  // 嘴：一根往外收的泥管，背光那面暗；嘴口一个黑口子
  g.save();
  g.beginPath();
  P.spout(g);
  const sg = g.createLinearGradient(x + P.nx * R * 0.3, y + P.ny * R * 0.3, x - P.nx * R * 0.3, y - P.ny * R * 0.3);
  const lightSide = P.nx * -LX + P.ny * -LY > 0;
  sg.addColorStop(0, shade(o, clay[0], lightSide ? clay[1] : clay[2]));
  sg.addColorStop(0.5, clay[0]);
  sg.addColorStop(1, shade(o, clay[0], lightSide ? clay[2] : clay[1]));
  g.fillStyle = sg;
  g.fill();
  g.clip();
  speckle(g, Rn, x - R * 2.2, y - R * 2.2, R * 4.4, R * 4.4, 220, ["rgba(190,120,80,0.1)", "rgba(30,12,6,0.12)"], R * 0.014);
  g.restore();
  g.fillStyle = o.dark ? "#120804" : "#1e0e06";
  g.beginPath();
  g.ellipse(P.tip.x, P.tip.y, R * 0.07, R * 0.105, sa, 0, TAU);
  g.fill();
  // 壶身：哑光的泥，球面上左上亮、外沿转下去暗；把那一侧一层很淡的包浆（润，不反光）
  g.save();
  g.beginPath();
  body(g);
  const bg = g.createRadialGradient(x - R * 0.35, y - R * 0.42, R * 0.1, x, y, R);
  bg.addColorStop(0, shade(o, clay[0], clay[1]));
  bg.addColorStop(0.6, clay[0]);
  bg.addColorStop(0.92, shade(o, clay[0], clay[2]));
  bg.addColorStop(1, shade(o, clay[2], o.dark ? "#1c0c06" : "#361709"));
  g.fillStyle = bg;
  g.fill();
  g.clip();
  speckle(g, Rn, x - R, y - R, 2 * R, 2 * R, Math.round(R * R * 0.5), ["rgba(200,130,90,0.10)", "rgba(220,170,120,0.07)", "rgba(30,10,4,0.12)", "rgba(60,25,10,0.1)"], R * 0.014);
  const px = x + Math.cos(P.ha) * R * 0.45;
  const py = y + Math.sin(P.ha) * R * 0.45;
  const pat = g.createRadialGradient(px, py, 0, px, py, R * 0.7);
  pat.addColorStop(0, "rgba(255,200,160,0.07)");
  pat.addColorStop(1, "rgba(255,200,160,0)");
  g.fillStyle = pat;
  g.fillRect(x - R, y - R, 2 * R, 2 * R);
  // 肩线：最宽处往里一圈很淡的棱
  g.strokeStyle = "rgba(30,12,4,0.22)";
  g.lineWidth = Math.max(0.6, R * 0.012);
  g.beginPath();
  g.arc(x, y, R * 0.8, 0, TAU);
  g.stroke();
  // 盖：一道缝，盖面略鼓
  const lr = P.lid;
  if (!o.lit) {
    g.fillStyle = "rgba(25,10,4,0.3)";
    g.beginPath();
    g.arc(x + 0.6, y + 0.8, lr + R * 0.05, 0, TAU);
    g.fill();
  }
  const lg = g.createRadialGradient(x - lr * 0.4, y - lr * 0.5, lr * 0.1, x, y, lr);
  lg.addColorStop(0, shade(o, clay[0], clay[1]));
  lg.addColorStop(0.8, clay[0]);
  lg.addColorStop(1, shade(o, clay[0], clay[2]));
  g.fillStyle = lg;
  g.beginPath();
  g.arc(x, y, lr, 0, TAU);
  g.fill();
  g.strokeStyle = o.dark ? "rgba(6,2,0,0.85)" : "rgba(20,8,2,0.7)";
  g.lineWidth = Math.max(0.8, R * 0.022);
  g.beginPath();
  g.arc(x, y, lr + R * 0.012, 0, TAU);
  g.stroke();
  if (!o.lit) {
    g.strokeStyle = "rgba(220,160,120,0.16)";
    g.lineWidth = Math.max(0.6, R * 0.014);
    g.beginPath();
    g.arc(x, y, lr - R * 0.03, Math.PI * 0.9, Math.PI * 1.65);
    g.stroke();
  }
  // 钮：一粒扁圆珠；边上一个出气的小孔
  const kr = P.knob;
  shadow(g, o, (gg) => gg.arc(x, y, kr, 0, TAU), kr * 0.7, 0.7);
  const kg = g.createRadialGradient(x - kr * 0.4, y - kr * 0.45, kr * 0.1, x, y, kr);
  kg.addColorStop(0, shade(o, clay[1], o.dark ? "#6a3a26" : "#a05c42"));
  kg.addColorStop(0.7, clay[0]);
  kg.addColorStop(1, shade(o, clay[0], clay[2]));
  g.fillStyle = kg;
  g.beginPath();
  g.arc(x, y, kr, 0, TAU);
  g.fill();
  g.fillStyle = "rgba(12,4,0,0.8)";
  g.beginPath();
  g.arc(x + Math.cos(sa + 0.9) * lr * 0.55, y + Math.sin(sa + 0.9) * lr * 0.55, Math.max(0.9, R * 0.022), 0, TAU);
  g.fill();
  // 用旧了：口沿几处磨浅、盖缝靠嘴那边一点茶垢
  for (let k = 0; k < 5; k++) {
    const a = Rn() * TAU;
    const d = R * (0.85 + Rn() * 0.12);
    const rr = R * (0.04 + Rn() * 0.05);
    const gr = g.createRadialGradient(x + Math.cos(a) * d, y + Math.sin(a) * d, 0, x + Math.cos(a) * d, y + Math.sin(a) * d, rr);
    gr.addColorStop(0, "rgba(210,150,110,0.16)");
    gr.addColorStop(1, "rgba(210,150,110,0)");
    g.fillStyle = gr;
    g.fillRect(x - R, y - R, 2 * R, 2 * R);
  }
  const ta = sa + 0.3;
  const tg = g.createRadialGradient(x + Math.cos(ta) * lr, y + Math.sin(ta) * lr, 0, x + Math.cos(ta) * lr, y + Math.sin(ta) * lr, R * 0.2);
  tg.addColorStop(0, "rgba(30,14,4,0.32)");
  tg.addColorStop(1, "rgba(30,14,4,0)");
  g.fillStyle = tg;
  g.fillRect(x - R, y - R, 2 * R, 2 * R);
  g.restore();
}

// ── 茶杯：粗瓷、米白釉带一点灰，杯里半杯茶；茶面上一圈茶渍 ──────

function cup(/** @type {CanvasRenderingContext2D} */ g, /** @type {Tone} */ o, /** @type {any} */ p) {
  const { x, y, r } = p;
  const Rn = rand(p.seed * 17 + 3);
  const body = (/** @type {CanvasRenderingContext2D} */ gg) => gg.arc(x, y, r, 0, TAU);
  shadow(g, o, body, r * 0.42);
  const glaze = o.dark ? ["#a39a88", "#867d6c", "#655e51"] : ["#e6dcc8", "#d3c7b0", "#b2a68c"];
  g.save();
  g.beginPath();
  body(g);
  const og = g.createRadialGradient(x - r * 0.3, y - r * 0.35, r * 0.2, x, y, r);
  og.addColorStop(0, shade(o, glaze[1], glaze[0]));
  og.addColorStop(0.85, glaze[1]);
  og.addColorStop(1, shade(o, glaze[1], glaze[2]));
  g.fillStyle = og;
  g.fill();
  g.clip();
  // 杯里：内壁左上那面背光，右下那面迎光
  const ri = r * 0.84;
  const ig = g.createLinearGradient(x - ri * LX, y - ri * LY, x + ri * LX, y + ri * LY);
  ig.addColorStop(0, shade(o, glaze[1], o.dark ? "#5f584b" : "#b0a389"));
  ig.addColorStop(1, shade(o, glaze[1], o.dark ? "#968d7b" : "#e2d8c2"));
  g.fillStyle = ig;
  g.beginPath();
  g.arc(x, y, ri, 0, TAU);
  g.fill();
  // 茶面：比杯口小一圈，琥珀色，边上深
  const tr = r * (p.tea ?? 0.66);
  const tcx = x + r * 0.02;
  const tcy = y + r * 0.03;
  const tg = g.createRadialGradient(tcx, tcy, tr * 0.1, tcx, tcy, tr);
  tg.addColorStop(0, o.dark ? "#4e3212" : "#8e6224");
  tg.addColorStop(0.75, o.dark ? "#42290c" : "#7a5018");
  tg.addColorStop(1, o.dark ? "#2a1806" : "#563410");
  g.fillStyle = tg;
  g.beginPath();
  g.arc(tcx, tcy, tr, 0, TAU);
  g.fill();
  // 茶渍：茶面上面断续一圈淡褐
  g.lineWidth = Math.max(0.7, r * 0.03);
  for (let k = 0; k < 7; k++) {
    const a0 = Rn() * TAU;
    g.strokeStyle = `rgba(120,74,26,${(0.16 + Rn() * 0.16).toFixed(2)})`;
    g.beginPath();
    g.arc(tcx, tcy, tr + r * (0.05 + Rn() * 0.04), a0, a0 + 0.4 + Rn() * 0.9);
    g.stroke();
  }
  // 喝下去一截的：原先茶面那一圈留一道淡渍
  if (tr < r * 0.64) {
    g.lineWidth = Math.max(0.8, r * 0.04);
    g.strokeStyle = "rgba(120,74,26,0.18)";
    g.beginPath();
    g.arc(tcx, tcy, r * 0.7, 0, TAU);
    g.stroke();
  }
  if (!o.lit) {
    // 杯沿投在茶上的一弯影子、对面一块很淡的窗光倒影
    g.save();
    g.beginPath();
    g.arc(tcx, tcy, tr, 0, TAU);
    g.clip();
    const sh = g.createLinearGradient(tcx - tr * LX, tcy - tr * LY, tcx, tcy);
    sh.addColorStop(0, "rgba(20,10,2,0.42)");
    sh.addColorStop(1, "rgba(20,10,2,0)");
    g.fillStyle = sh;
    g.fillRect(tcx - tr, tcy - tr, 2 * tr, 2 * tr);
    const hx = tcx + tr * 0.28;
    const hy = tcy + tr * 0.3;
    const hg = g.createRadialGradient(hx, hy, 0, hx, hy, tr * 0.45);
    hg.addColorStop(0, o.dark ? "rgba(255,230,190,0.08)" : "rgba(255,240,215,0.18)");
    hg.addColorStop(1, "rgba(255,240,215,0)");
    g.fillStyle = hg;
    g.fillRect(tcx - tr, tcy - tr, 2 * tr, 2 * tr);
    g.restore();
  }
  // 釉里的杂点、几道开片细纹
  speckle(g, Rn, x - r, y - r, 2 * r, 2 * r, Math.round(r * r * 0.22), ["rgba(70,55,40,0.2)", "rgba(110,90,60,0.14)"], r * 0.018);
  g.lineWidth = 0.5;
  for (let k = 0; k < 6; k++) {
    const a = Rn() * TAU;
    let px = x + Math.cos(a) * r * 0.97;
    let py = y + Math.sin(a) * r * 0.97;
    g.strokeStyle = "rgba(90,72,50,0.2)";
    g.beginPath();
    g.moveTo(px, py);
    for (let s = 0; s < 3; s++) {
      px -= Math.cos(a + (Rn() - 0.5)) * r * 0.05;
      py -= Math.sin(a + (Rn() - 0.5)) * r * 0.05;
      g.lineTo(px, py);
    }
    g.stroke();
  }
  g.restore();
  // 杯口：一圈厚的口沿（光照关着时左上亮、右下暗）；口沿一处小磕
  g.lineWidth = Math.max(1, r * 0.1);
  if (o.lit) g.strokeStyle = glaze[0];
  else {
    const rg = g.createLinearGradient(x - r * LX, y - r * LY, x + r * LX, y + r * LY);
    rg.addColorStop(0, o.dark ? "rgba(200,190,170,0.5)" : "rgba(252,246,232,0.8)");
    rg.addColorStop(1, o.dark ? "rgba(70,64,54,0.6)" : "rgba(150,138,112,0.7)");
    g.strokeStyle = rg;
  }
  g.beginPath();
  g.arc(x, y, r * 0.9, 0, TAU);
  g.stroke();
  g.strokeStyle = "rgba(60,48,34,0.35)";
  g.lineWidth = 0.7;
  g.beginPath();
  g.arc(x, y, r - 0.4, 0, TAU);
  g.stroke();
  const ca = 0.6 + Rn() * 0.6;
  g.fillStyle = "rgba(150,130,100,0.6)";
  g.beginPath();
  g.arc(x + Math.cos(ca) * r * 0.93, y + Math.sin(ca) * r * 0.93, r * 0.045, 0, TAU);
  g.fill();
}

// ── 竹简：一卷半展开，左边几根平摊、右边卷着；两道麻绳编着；竹片上旧墨淡得认不出字 ──────

function slips(/** @type {CanvasRenderingContext2D} */ g, /** @type {Tone} */ o, /** @type {any} */ p) {
  const { u, n = SLIP_N } = p;
  const Rn = rand(p.seed * 13 + 11);
  const { w: W, h: L, ws, gap, roll: rollW } = slipsSize(u, n);
  g.save();
  g.translate(p.x, p.y);
  g.rotate(p.rot);
  g.translate(-W / 2, -L / 2);
  const cordY = [L * 0.2, L * 0.8];
  const rx = n * (ws + gap);
  // 影子：平摊的一片很薄，影子近；卷着的那一捆高，影子远
  shadow(g, o, (gg) => gg.rect(0, 0, rx, L), u * 0.05, 0.9);
  shadow(g, o, (gg) => gg.roundRect(rx, -u * 0.02, rollW, L + u * 0.04, rollW * 0.3), u * 0.3);
  // 光照开着时窗光会把它提亮一大截：底色压深一档，免得和盘面一样淡
  const tones = o.dark && o.lit ? ["#4c3b22", "#524027", "#45351e", "#4a3922"] : o.dark ? ["#6a5332", "#735b38", "#5e4a2c", "#655030"] : o.lit ? ["#8f7446", "#977c4e", "#84693e", "#8c7245"] : ["#ad9566", "#b39c6e", "#a0875a", "#a88f62"];
  for (let i = 0; i < n; i++) {
    const sx = i * (ws + gap);
    // 每根长短、上下错一点
    const jt = (Rn() - 0.5) * u * 0.05;
    g.save();
    g.beginPath();
    g.roundRect(sx, jt, ws, L - Math.abs(jt) * 0.5, ws * 0.18);
    g.fillStyle = tones[Math.floor(Rn() * tones.length)];
    g.fill();
    g.clip();
    // 削过的棱：两边略暗（光照开着时交给高度）
    if (!o.lit) {
      const eg = g.createLinearGradient(sx, 0, sx + ws, 0);
      eg.addColorStop(0, "rgba(255,240,200,0.16)");
      eg.addColorStop(0.2, "rgba(0,0,0,0)");
      eg.addColorStop(0.8, "rgba(0,0,0,0)");
      eg.addColorStop(1, "rgba(60,36,10,0.28)");
      g.fillStyle = eg;
      g.fillRect(sx, 0, ws, L);
    }
    g.lineWidth = 0.4;
    for (let f = 0; f < 5; f++) {
      const fx = sx + ws * (0.12 + Rn() * 0.76);
      g.strokeStyle = Rn() < 0.6 ? "rgba(90,60,20,0.14)" : "rgba(255,235,190,0.1)";
      g.beginPath();
      g.moveTo(fx, 0);
      g.lineTo(fx + (Rn() - 0.5) * 1.2, L);
      g.stroke();
    }
    // 旧：几块水渍、手摸深了的两头
    for (let s = 0; s < 2; s++) {
      const yy = Rn() * L;
      const rr = u * (0.08 + Rn() * 0.18);
      const sg = g.createRadialGradient(sx + ws / 2, yy, 0, sx + ws / 2, yy, rr);
      sg.addColorStop(0, `rgba(90,58,20,${(0.1 + Rn() * 0.14).toFixed(2)})`);
      sg.addColorStop(1, "rgba(90,58,20,0)");
      g.fillStyle = sg;
      g.fillRect(sx, yy - rr, ws, 2 * rr);
    }
    const end = g.createLinearGradient(0, 0, 0, L);
    end.addColorStop(0, "rgba(70,40,12,0.24)");
    end.addColorStop(0.08, "rgba(70,40,12,0)");
    end.addColorStop(0.92, "rgba(70,40,12,0)");
    end.addColorStop(1, "rgba(70,40,12,0.26)");
    g.fillStyle = end;
    g.fillRect(sx, 0, ws, L);
    // 旧墨：每根一行，避开绳；褪得只剩短短的淡痕（像年深的字，不成形），有的空着
    if (i !== 0 && Rn() > 0.15) inkColumn(g, o, Rn, sx + ws / 2, ws, L, cordY, i === n - 1);
    g.restore();
    // 竹片之间的缝
    g.fillStyle = o.dark ? "rgba(0,0,0,0.5)" : "rgba(60,36,12,0.32)";
    g.fillRect(sx + ws, jt, gap, L);
  }
  // 卷着的那一捆：俯视是一根圆柱（光照关着时左边迎光、右边转下去暗），上面一圈圈竹片的边
  g.save();
  g.beginPath();
  g.roundRect(rx, -u * 0.02, rollW, L + u * 0.04, rollW * 0.12);
  const base = o.dark && o.lit ? ["#5a4729", "#4a3920", "#2e2010"] : o.dark ? ["#7a623e", "#665030", "#3a2a14"] : o.lit ? ["#a08658", "#8a7046", "#5e4828"] : ["#b9a274", "#a0885a", "#6a5230"];
  if (o.lit) g.fillStyle = base[1];
  else {
    const cg = g.createLinearGradient(rx, 0, rx + rollW, 0);
    cg.addColorStop(0, base[1]);
    cg.addColorStop(0.28, base[0]);
    cg.addColorStop(0.7, base[1]);
    cg.addColorStop(1, base[2]);
    g.fillStyle = cg;
  }
  g.fill();
  g.clip();
  for (let k = 1; k < 9; k++) {
    const xx = rx + rollW * (0.5 - 0.5 * Math.cos((k / 9) * Math.PI));
    g.strokeStyle = `rgba(70,44,14,${(0.16 + Rn() * 0.14).toFixed(2)})`;
    g.lineWidth = 0.6;
    g.beginPath();
    g.moveTo(xx, -u * 0.02 + Rn() * 2);
    g.lineTo(xx + (Rn() - 0.5), L + u * 0.02 - Rn() * 2);
    g.stroke();
  }
  const end2 = g.createLinearGradient(0, 0, 0, L);
  end2.addColorStop(0, "rgba(60,36,10,0.3)");
  end2.addColorStop(0.06, "rgba(60,36,10,0)");
  end2.addColorStop(0.94, "rgba(60,36,10,0)");
  end2.addColorStop(1, "rgba(60,36,10,0.3)");
  g.fillStyle = end2;
  g.fillRect(rx, -u * 0.05, rollW, L + u * 0.1);
  g.restore();
  // 两道麻绳：在竹片上一上一下地编，过卷那一段绕过去，左头留一段松的
  const twine = o.dark ? "#56462f" : o.lit ? "#6a5638" : "#85704f";
  const cw = Math.max(1.2, u * 0.028);
  g.lineCap = "round";
  for (const cy of cordY) {
    if (!o.lit) {
      g.strokeStyle = o.dark ? "rgba(0,0,0,0.45)" : "rgba(50,30,10,0.28)";
      g.lineWidth = cw * 1.6;
      g.beginPath();
      g.moveTo(-u * 0.05, cy + cw * 0.9);
      for (let i = 0; i <= n; i++) g.lineTo(i * (ws + gap), cy + cw * 0.9 + (i % 2 ? 0.6 : -0.6));
      g.lineTo(rx + rollW, cy + cw * 1.1);
      g.stroke();
    }
    for (let i = 0; i < n; i++) {
      // 压在上面的那几根看得见绳，压在下面的只露一点
      const over = i % 2 === 0;
      g.strokeStyle = twine;
      g.lineWidth = cw * (over ? 1 : 0.7);
      g.globalAlpha = over ? 1 : 0.55;
      g.beginPath();
      g.moveTo(i * (ws + gap), cy + (i % 2 ? 0.4 : -0.4));
      g.lineTo((i + 1) * (ws + gap), cy + ((i + 1) % 2 ? 0.4 : -0.4));
      g.stroke();
    }
    g.globalAlpha = 1;
    g.strokeStyle = twine;
    g.lineWidth = cw * 1.1;
    g.beginPath();
    g.moveTo(rx, cy);
    g.lineTo(rx + rollW, cy + 0.6);
    g.stroke();
    // 绳的捻纹
    g.strokeStyle = "rgba(40,24,8,0.4)";
    g.lineWidth = 0.5;
    for (let xx = 0; xx < rx + rollW; xx += cw * 1.3) {
      g.beginPath();
      g.moveTo(xx, cy - cw * 0.45);
      g.lineTo(xx + cw * 0.6, cy + cw * 0.45);
      g.stroke();
    }
    // 松的绳头
    const up = cy < L / 2;
    g.strokeStyle = twine;
    g.lineWidth = cw;
    g.beginPath();
    g.moveTo(0, cy);
    g.bezierCurveTo(-u * 0.15, cy - u * 0.02, -u * 0.2, cy + u * (up ? 0.12 : -0.08), -u * (0.22 + Rn() * 0.06), cy + u * (up ? 0.2 : 0.02));
    g.stroke();
    g.fillStyle = twine;
    g.beginPath();
    g.arc(-u * 0.02, cy, cw * 1.1, 0, TAU);
    g.fill();
  }
  g.restore();
}

/**
 * 一根竹片上的旧墨：一个个「字」只是一两笔很淡、很短的痕（横、点、短竖），大小、间距像一行竖写的字，
 * 褪得认不出——看着是年深的字迹，不是记号。
 */
function inkColumn(/** @type {CanvasRenderingContext2D} */ g, /** @type {Tone} */ o, /** @type {() => number} */ Rn, /** @type {number} */ cx, /** @type {number} */ ws, /** @type {number} */ L, /** @type {number[]} */ cordY, /** @type {boolean} */ last) {
  const ink = o.dark ? "16,9,3" : "34,22,12";
  const fade = (o.dark ? 0.26 : o.lit ? 0.24 : 0.15) + Rn() * 0.1;
  const ch = ws * 0.62;
  let yy = L * 0.06 + Rn() * ch;
  const stop = last ? L * (0.3 + Rn() * 0.4) : L * 0.95;
  g.lineCap = "round";
  // 墨渗进竹纤维里：边上糊一点
  g.filter = `blur(${Math.max(0.4, ws * 0.03).toFixed(2)}px)`;
  while (yy < stop) {
    if (Math.abs(yy - cordY[0]) > ch && Math.abs(yy - cordY[1]) > ch && Rn() > 0.12) {
      g.strokeStyle = `rgba(${ink},${(fade * (0.5 + Rn() * 0.5)).toFixed(2)})`;
      g.lineWidth = Math.max(0.6, ws * 0.09);
      g.beginPath();
      const k = 1 + Math.floor(Rn() * 2);
      for (let q = 0; q < k; q++) {
        const t = Rn();
        const py = yy + ch * (0.2 + Rn() * 0.5);
        if (t < 0.55) {
          // 横（略往右上挑）
          const hw = ch * (0.18 + Rn() * 0.2);
          g.moveTo(cx - hw, py + hw * 0.08);
          g.lineTo(cx + hw, py - hw * 0.08);
        } else if (t < 0.8) {
          // 短竖
          g.moveTo(cx + (Rn() - 0.5) * ch * 0.3, py - ch * 0.18);
          g.lineTo(cx + (Rn() - 0.5) * ch * 0.3, py + ch * 0.18);
        } else {
          // 点
          const dx = cx + (Rn() - 0.5) * ch * 0.4;
          g.moveTo(dx, py);
          g.lineTo(dx + ch * 0.06, py + ch * 0.08);
        }
      }
      g.stroke();
    }
    yy += ch * (1.2 + Rn() * 0.25);
  }
  g.filter = "none";
}

/** 底色（光照开着 tone 给 "lit"，只画颜色和纹）；光照关着 "light" / "dark"（带光影）。 */
export function tablePropAlbedo(/** @type {CanvasRenderingContext2D} */ g, /** @type {any} */ p, /** @type {"lit" | "light" | "dark"} */ tone = "lit") {
  const o = toneOf(tone);
  g.save();
  if (p.type === "teapot") teapot(g, o, p);
  else if (p.type === "cup") cup(g, o, p);
  else if (p.type === "bamboo") slips(g, o, p);
  g.restore();
}

/**
 * 高度和材质（光照层）：e.hv(像素高) 是高度，e.mv(光泽, 透光) 是材质。
 *   壶：一个圆鼓的壶身（中间高、外沿落下去），盖、钮再高一点，嘴、把矮；泥是哑光的。
 *   杯：杯口一圈最高，里面落到茶面；釉有一点光，茶面更亮一点。
 *   竹简：平摊的一片很薄，卷着的那一捆是半根圆柱；竹子哑光。
 */
export function tablePropRelief(/** @type {CanvasRenderingContext2D} */ hg, /** @type {CanvasRenderingContext2D} */ mg, /** @type {any} */ e, /** @type {any} */ p) {
  if (p.type === "teapot") teapotRelief(hg, mg, e, p);
  else if (p.type === "cup") cupRelief(hg, mg, e, p);
  else if (p.type === "bamboo") slipsRelief(hg, mg, e, p);
}

function teapotRelief(/** @type {CanvasRenderingContext2D} */ hg, /** @type {CanvasRenderingContext2D} */ mg, /** @type {any} */ e, /** @type {any} */ p) {
  const { x, y, R } = p;
  const P = teapotPaths(p);
  const top = Math.min(e.hmax * 0.9, R * 0.9);
  // 把、嘴：矮的泥条
  hg.fillStyle = e.hv(top * 0.45);
  hg.beginPath();
  P.handle(hg);
  hg.fill("evenodd");
  hg.fillStyle = e.hv(top * 0.4);
  hg.beginPath();
  P.spout(hg);
  hg.fill();
  // 壶身：球面
  const gr = hg.createRadialGradient(x, y, 0, x, y, R);
  for (const t of [0, 0.3, 0.5, 0.65, 0.78, 0.88, 0.95, 1]) gr.addColorStop(t, e.hv(top * (0.2 + 0.8 * Math.sqrt(Math.max(0, 1 - t * t)))));
  hg.fillStyle = gr;
  hg.beginPath();
  hg.arc(x, y, R, 0, TAU);
  hg.fill();
  // 盖缝一道细槽，钮凸起
  hg.strokeStyle = e.hv(top * 0.8);
  hg.lineWidth = Math.max(1, R * 0.03);
  hg.beginPath();
  hg.arc(x, y, P.lid, 0, TAU);
  hg.stroke();
  const kg = hg.createRadialGradient(x, y, 0, x, y, P.knob);
  kg.addColorStop(0, e.hv(top + R * 0.12));
  kg.addColorStop(1, e.hv(top * 0.98));
  hg.fillStyle = kg;
  hg.beginPath();
  hg.arc(x, y, P.knob, 0, TAU);
  hg.fill();
  mg.fillStyle = e.mv(0.22, 0);
  mg.beginPath();
  mg.arc(x, y, R, 0, TAU);
  P.spout(mg);
  mg.fill();
  mg.beginPath();
  P.handle(mg);
  mg.fill("evenodd");
}

function cupRelief(/** @type {CanvasRenderingContext2D} */ hg, /** @type {CanvasRenderingContext2D} */ mg, /** @type {any} */ e, /** @type {any} */ p) {
  const { x, y, r } = p;
  const rim = Math.min(e.hmax * 0.8, r * 0.62);
  const tea = rim * 0.83 * (p.tea ?? 0.66);
  const gr = hg.createRadialGradient(x, y, 0, x, y, r);
  const t = p.tea ?? 0.66;
  gr.addColorStop(0, e.hv(tea));
  gr.addColorStop(t, e.hv(tea));
  gr.addColorStop(t + 0.06, e.hv(tea + rim * 0.12));
  gr.addColorStop(0.86, e.hv(rim));
  gr.addColorStop(0.94, e.hv(rim * 0.96));
  gr.addColorStop(1, e.hv(rim * 0.55));
  hg.fillStyle = gr;
  hg.beginPath();
  hg.arc(x, y, r, 0, TAU);
  hg.fill();
  mg.fillStyle = e.mv(0.42, 0.05);
  mg.beginPath();
  mg.arc(x, y, r, 0, TAU);
  mg.fill();
  mg.fillStyle = e.mv(0.7, 0);
  mg.beginPath();
  mg.arc(x + r * 0.02, y + r * 0.03, r * (p.tea ?? 0.66), 0, TAU);
  mg.fill();
}

function slipsRelief(/** @type {CanvasRenderingContext2D} */ hg, /** @type {CanvasRenderingContext2D} */ mg, /** @type {any} */ e, /** @type {any} */ p) {
  const { u, n = SLIP_N } = p;
  const { w: W, h: L, ws, gap, roll } = slipsSize(u, n);
  for (const g of [hg, mg]) {
    g.save();
    g.translate(p.x, p.y);
    g.rotate(p.rot);
    g.translate(-W / 2, -L / 2);
  }
  const flat = 1.6;
  for (let i = 0; i < n; i++) {
    const sx = i * (ws + gap);
    const gr = hg.createLinearGradient(sx, 0, sx + ws, 0);
    gr.addColorStop(0, e.hv(flat * 0.6));
    gr.addColorStop(0.2, e.hv(flat));
    gr.addColorStop(0.8, e.hv(flat));
    gr.addColorStop(1, e.hv(flat * 0.6));
    hg.fillStyle = gr;
    hg.fillRect(sx, 0, ws, L);
  }
  const rx = n * (ws + gap);
  const hh = Math.min(e.hmax * 0.8, roll * 0.48);
  const cg = hg.createLinearGradient(rx, 0, rx + roll, 0);
  for (const t of [0, 0.15, 0.3, 0.5, 0.7, 0.85, 1]) cg.addColorStop(t, e.hv(flat + hh * Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2))));
  hg.fillStyle = cg;
  hg.fillRect(rx, -u * 0.02, roll, L + u * 0.04);
  // 麻绳：比竹片高一点
  hg.strokeStyle = e.hv(flat + 1.4);
  hg.lineWidth = Math.max(1.2, u * 0.028);
  for (const cy of [L * 0.2, L * 0.8]) {
    hg.beginPath();
    hg.moveTo(0, cy);
    hg.lineTo(rx, cy);
    hg.stroke();
  }
  mg.fillStyle = e.mv(0.14, 0);
  mg.fillRect(0, -u * 0.02, W, L + u * 0.04);
  hg.restore();
  mg.restore();
}
