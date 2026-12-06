// @ts-check
// 粒子（设计 docs/board-games-feel.md §14）：落子、吃子和提子、胜负时刻扬起的一点点东西，和棋桌是同一种材料。
// 「特效和主题同源，不炫技」（§10.0）：五子棋是宣纸盘，落子扬起几根纸毛、一点纸屑；围棋、象棋是木头，扬起木粉、木屑；
// 胜是墨（大字砸下以后墨尘往上散），负是纸灰（往下飘）。不发光、没有火星、没有彩纸。
//
// 规矩（§4.4）：
//   - 位置是解析式：起点 + 速度（带阻力，指数衰减）+ ½ 加速度 × t²，离盘多高 z 是抛物线、落到盘上就停（不逐帧累加）：
//     同一个 t 同一个样子，假时钟录、真时钟播、跳到最后都一样。grainAt 是纯函数。
//   - 总量：效果层每一帧最多 GRAINS_MAX 颗（web/feel.js 的 c.spend：几下一起播时先到先得），另有象棋硝烟的灰烬（≤ 32，web/feel-haze.js）
//     和光照层平时的浮尘（≤ 36，web/feel-lighting.js 的 drift），合起来 ≤ 116，在 §4.4 的整页 120 以内。
//   - 动效「少」「关」：不起（「少」= 不泼、不甩，同终局大字的规矩）；每一颗的寿命都在它那一下的 dur 以内，
//     finish()（点一下、Esc、暂停、窗口藏起来）跳到最后时一颗都不剩。
//   - 不另起循环：都画在已有的那一下的 frame 里（效果层只在有效果时转 rAF）。

import { shadowDirAt } from "./feel-light.js";
import { sceneOf } from "./feel-lighting.js";

/** 效果层一帧最多几颗（定在 web/feel.js，它的 c.spend 按这个发）。 */
export { GRAINS_MAX } from "./feel.js";

/**
 * 每一处起几颗、什么样（px 都按「格距」step 的倍数给，实际像素 × step）：
 *   n 几颗；speed 往外的初速（格/秒）；up 往上的初速（格/秒，0 = 不离盘）；drag 阻力（/秒）；g 重力（格/秒²）；life 寿命（毫秒）；
 *   size 大小（格）；ring 从离中心多远起（格）；delay 晚多久起（毫秒，各颗随机 0 … delay）。
 */
export const DUST = Object.freeze({
  /** 五子棋落子：宣纸盘，几根纸毛 + 纸屑，贴着盘面往外一蹭。 */
  paper: { n: 8, speed: [2.4, 4.8], up: [1.2, 2.2], drag: 7, g: 14, life: [420, 580], size: [0.035, 0.065], ring: 0.4, delay: 30 },
  /** 围棋落子：木盘，一圈细木粉，比纸重一点、落得快。 */
  goWood: { n: 8, speed: [2.2, 4.4], up: [1.1, 2], drag: 8, g: 16, life: [400, 560], size: [0.03, 0.055], ring: 0.42, delay: 30 },
  /** 象棋走子落定：木子拍在木盘上，几粒木粉。短：走子那一下（落定以后 ≤ 330 毫秒）就淡完，不拖长「忙着」（test/feel-e2.test.ts）。 */
  xqMove: { n: 6, speed: [2.6, 4.6], up: [1, 1.6], drag: 9, g: 18, life: [240, 320], size: [0.03, 0.055], ring: 0.42, delay: 10 },
  /** 象棋吃子：木子震碎时崩出的木屑（细长、转着），比碎块小得多。 */
  xqCap: { n: 12, speed: [3, 7], up: [1.6, 3], drag: 3.2, g: 14, life: [600, 900], size: [0.03, 0.06], ring: 0.2, delay: 60 },
  /** 围棋提子：每颗被拿起来时，底下落下两三粒木粉（从子底往外散一点、落回盘上）。 */
  goCap: { n: 3, speed: [1, 2.4], up: [0.5, 1.1], drag: 6, g: 12, life: [340, 480], size: [0.03, 0.05], ring: 0.3, delay: 40 },
  /** 一次提很多时最多几颗（提 6 颗以上不再加）。 */
  goCapMax: 15,
  /** 胜：大字砸下以后，墨尘从字身上往上、往外散（像墨粉扬起来），越飘越慢、淡掉。 */
  win: { n: 18, speed: [0.3, 1], up: [0, 0], drag: 1.4, g: -0.4, life: [800, 1150], size: [0.009, 0.018], ring: 0.36, delay: 260 },
  /** 负：几片纸灰从上面慢慢飘下来、左右摆，落过沉下去的字。 */
  lose: { n: 12, speed: [0.02, 0.08], up: [0, 0], drag: 0.4, g: 0.75, life: [1000, 1300], size: [0.012, 0.022], ring: 0.42, delay: 380 },
});

/** 可重复的随机数（同一手同一个样子）。 */
export function rng(seed) {
  let s = (Math.floor(seed * 2654435761) ^ 0x9e3779b9) >>> 0 || 1;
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
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));

/**
 * 一把（纯函数）：spec 照 DUST 的一项；n 可以另给（提子按颗数）；room：这一下还剩多少毫秒（寿命不超过它，跳到最后时一颗不剩）。
 * dir、spread：往哪边散（弧度；默认一整圈）。回每颗的参数。
 */
export function grains(spec, seed, { n = spec.n, room = Infinity, dir = 0, spread = Math.PI * 2 } = {}) {
  const R = rng(seed);
  const out = [];
  for (let i = 0; i < Math.max(0, n | 0); i++) {
    const th = dir + (spread >= Math.PI * 2 ? R() * Math.PI * 2 : (R() - 0.5) * spread);
    const delay = R() * (spec.delay ?? 0);
    const life = Math.min(between(R, spec.life), room - delay - 1);
    if (life <= 40) continue;
    out.push({
      th,
      r0: spec.ring * (0.85 + R() * 0.3),
      v: between(R, spec.speed),
      vz: between(R, spec.up),
      drag: spec.drag,
      g: spec.g,
      delay,
      life,
      size: between(R, spec.size),
      wob: R() * 0.06,
      wf: 0.8 + R() * 1.6,
      ph: R() * 6.283,
      rot: R() * 6.283,
      spin: (R() - 0.5) * 9,
      shape: R(),
    });
  }
  return out;
}

/**
 * 一颗在 u 毫秒（从这一把开始算）时在哪（纯函数）：x、y 离中心多远（格），z 离盘多高（格；不离盘的一直 0），rot 转了多少，a 多不透明。
 * 还没起、已经淡完回 null。上抛的：z = vz·s − ½g·s²，落到 0 就停在盘上（不弹），x、y 同时被阻力拖慢（指数衰减）。
 * 不离盘的（vz = 0：墨尘、纸灰）：g 当竖直方向的加速度（负的往上飘），左右轻轻摆。
 */
export function grainAt(q, u) {
  const k = u - q.delay;
  if (k < 0 || k > q.life) return null;
  const s = k / 1000;
  const p = k / q.life;
  const reach = q.drag > 0 ? (q.v * (1 - Math.exp(-q.drag * s))) / q.drag : q.v * s;
  const sway = q.wob * Math.sin(q.wf * s * 6.283 + q.ph);
  let x = Math.cos(q.th) * (q.r0 + reach);
  let y = Math.sin(q.th) * (q.r0 + reach);
  let z = 0;
  if (q.vz > 0) {
    // 落回盘上那一刻（之后不动、慢慢淡）
    const land = (2 * q.vz) / q.g;
    const sl = Math.min(s, land);
    z = Math.max(0, q.vz * sl - 0.5 * q.g * sl * sl);
    if (s > land) {
      const r = q.drag > 0 ? (q.v * (1 - Math.exp(-q.drag * land))) / q.drag : q.v * land;
      x = Math.cos(q.th) * (q.r0 + r);
      y = Math.sin(q.th) * (q.r0 + r);
    }
  } else {
    x += sway;
    y += 0.5 * q.g * s * s;
  }
  // 出来快、走到后三成慢慢淡掉；落回盘上的再淡得快一点（落定的末子留久了像脏东西）
  let a = clamp(k / 60) * (1 - clamp((p - 0.6) / 0.4));
  if (q.vz > 0) {
    const land = (2 * q.vz) / q.g;
    if (s > land) a *= Math.exp(-(s - land) / 0.18);
  }
  const spin = q.vz > 0 && z <= 0 ? 0 : q.spin * s;
  return { x, y, z, rot: q.rot + spin, a };
}

/** 光照层开着时颗粒受光：白天窗光偏白，夜里灯下偏暖，下雨偏冷（乘在材料色上）。 */
export function lightTint(sc = sceneOf()) {
  if (!sc?.sky) return [1, 1, 1];
  const n = clamp(sc.sky.phase ?? 0);
  const wet = /rain|drizzle|storm/.test(sc.sky.weather ?? "") ? 1 : 0;
  const day = wet ? [0.9, 0.93, 0.98] : [1, 0.99, 0.95];
  const lamp = [1, 0.86, 0.64];
  return day.map((v, i) => v + (lamp[i] - v) * n);
}

/**
 * 材料的样子（画法、颜色）：paper 纸毛（细短的弯线）+ 纸屑；wood 木粉（小圆点）；chip 木屑（细长条，转）；ink 墨尘；ash 纸灰（不规则的小片）。
 * dark：深色主题（颗粒稍淡、偏亮一点，深色盘上看得见又不扎眼）。
 */
export function lookOf(kind, dark = false) {
  switch (kind) {
    case "paper":
      // 浅色纸面盘上纸毛要比纸深一点才看得见（灰褐），深色纸面盘上是浅的
      return { shape: "fiber", rgb: dark ? [206, 196, 178] : [150, 132, 106], edge: null, alpha: dark ? 0.6 : 0.7 };
    case "wood":
      return { shape: "dot", rgb: dark ? [200, 164, 116] : [150, 112, 66], edge: null, alpha: dark ? 0.65 : 0.7 };
    case "chip":
      return { shape: "chip", rgb: dark ? [176, 136, 88] : [176, 136, 86], edge: [70, 46, 22], alpha: 0.9 };
    case "ash":
      return { shape: "flake", rgb: dark ? [158, 150, 140] : [96, 88, 80], edge: null, alpha: 0.75 };
    default:
      return { shape: "dot", rgb: null, edge: null, alpha: 0.75 };
  }
}

/** 测试、调试看：上一帧画了几颗、一共起过几把、上一把在哪（at：[x, y, "fx" 效果层 | "big" 大字层]，截图脚本放大那一块用）。 */
export const dustLog = { bursts: 0, lastDrawn: 0, peak: 0, at: /** @type {null | [number, number, string]} */ (null) };

/**
 * 画一把（在 (cx, cy)，格距 step）。c：效果层的上下文（要 c.spend 管总量；没有就不限）；g 画在哪张上（默认 c.g）。
 * o.color：墨这类直接给颜色（CSS），不受光。回画了几颗。
 */
export function drawGrains(c, list, u, { cx, cy, step, kind, dark = false, g = c.g, color = null, scale = 1, flat = 1 }) {
  const pts = [];
  for (const q of list) {
    const p = grainAt(q, u);
    if (p && p.a > 0.01) pts.push([q, p]);
  }
  const n = c.spend ? c.spend(pts.length) : pts.length;
  if (!n) return 0;
  const L = lookOf(kind, dark);
  const tint = color ? [1, 1, 1] : lightTint();
  // 没有自己颜色（rgb 是 null）的只有墨，墨一定给 color
  const css = color ?? `rgb(${/** @type {number[]} */ (L.rgb).map((v, i) => Math.round(v * tint[i])).join(" ")})`;
  const edge = L.edge ? `rgb(${L.edge.join(" ")} / 0.5)` : null;
  g.save();
  // 影子：离盘越高错得越远、越淡（按场景的光往外错，和子的影子同一个方向）
  if (!color) {
    g.fillStyle = "rgb(0 0 0)";
    for (let i = 0; i < n; i++) {
      const [q, p] = pts[i];
      if (p.z <= 0.005) continue;
      const x = cx + p.x * step;
      const y = cy + p.y * step * flat;
      const d = shadowDirAt(x, y) ?? [0.55, 0.83];
      const off = p.z * step * 0.9;
      g.globalAlpha = p.a * 0.18 / (1 + p.z * 4);
      g.beginPath();
      g.arc(x + d[0] * off, y + d[1] * off, Math.max(0.5, q.size * step * scale), 0, Math.PI * 2);
      g.fill();
    }
  }
  for (let i = 0; i < n; i++) {
    const [q, p] = pts[i];
    const x = cx + p.x * step;
    const y = cy + p.y * step * flat - p.z * step * 0.9;
    const r = Math.max(0.45, q.size * step * scale * (1 + p.z * 0.5));
    g.globalAlpha = p.a * L.alpha;
    g.fillStyle = css;
    g.strokeStyle = css;
    drawOne(g, L.shape, x, y, r, p.rot, q.shape, edge);
  }
  g.restore();
  dustLog.lastDrawn = n;
  dustLog.peak = Math.max(dustLog.peak, n);
  dustLog.at = [cx, cy, g === c.g ? "fx" : "big"];
  return n;
}

function drawOne(g, shape, x, y, r, rot, v, edge) {
  if (shape === "dot") {
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
    return;
  }
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  if (shape === "fiber") {
    // 纸毛：一根细的弯线（2–3 颗里一颗是纸屑：小的扁圆）
    if (v < 0.65) {
      g.beginPath();
      g.ellipse(0, 0, r * 1.3, r * 0.8, 0, 0, Math.PI * 2);
      g.fill();
    } else {
      g.lineWidth = Math.max(0.5, r * 0.5);
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(-r * 1.8, 0);
      g.quadraticCurveTo(0, -r * 0.5 * v, r * 1.8, r * 0.25);
      g.stroke();
    }
  } else if (shape === "chip") {
    // 木屑：两头尖的细刺（顺木纹撕下来的），中间略弯，一道深色的边——不是方的小片（方的小片像彩纸）
    const w = r * (0.28 + v * 0.18);
    const L = r * (1.6 + v * 0.8);
    g.beginPath();
    g.moveTo(-L, 0);
    g.quadraticCurveTo(-L * 0.2, -w * 1.6, L, -w * 0.2);
    g.quadraticCurveTo(L * 0.1, w * 1.3, -L, 0);
    g.closePath();
    g.fill();
    if (edge) {
      g.strokeStyle = edge;
      g.lineWidth = Math.max(0.4, r * 0.18);
      g.stroke();
    }
  } else {
    // 纸灰：不规则的小片
    g.beginPath();
    g.moveTo(-r * 1.3, 0);
    g.lineTo(-r * 0.2, -r * (0.7 + v * 0.4));
    g.lineTo(r * 1.2, -r * 0.3);
    g.lineTo(r * 0.5, r * 0.8);
    g.lineTo(-r * 0.6, r * 0.6);
    g.closePath();
    g.fill();
  }
  g.restore();
}

/** 深色主题（颗粒的颜色）：光照层开着问它，没开看页面的 data-theme / 系统。 */
export function darkNow() {
  const sc = sceneOf();
  if (sc) return !!sc.dark;
  if (typeof document === "undefined") return false;
  const t = document.documentElement?.dataset?.theme;
  if (t) return t === "dark";
  return typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches;
}

/**
 * 盘面是什么做的（落子扬起纸毛还是木粉）：围棋都是木盘；五子棋、象棋光照层开着时看盘的底板（浅色木棋墩、深色纸面盘，
 * --lit-slab-kind），没开时看盘面的纹（--mat-surface：五子棋是纸）。
 */
export function surfaceKind(game) {
  if (game === "go" || typeof document === "undefined" || typeof getComputedStyle !== "function") return game === "gomoku" ? "paper" : "wood";
  const el = document.getElementById("board");
  if (!el) return game === "gomoku" ? "paper" : "wood";
  const v = getComputedStyle(el).getPropertyValue(sceneOf() ? "--lit-slab-kind" : "--mat-surface").trim();
  return v === "paper" ? "paper" : "wood";
}

/**
 * 落子、走子落定那一把（五子棋 paper、围棋 goWood、象棋 xqMove）：在一下的 frame 里叫 draw(c, k)，k 从拍到盘面那一刻算。
 * 「少」「关」回 null。room：拍到盘面以后这一下还剩多少毫秒。
 */
export function landDust(spec, kind, { x, y, step, seed = 1, room = Infinity, motion = "normal" }) {
  if (motion !== "normal") return null;
  const list = grains(spec, seed, { room });
  dustLog.bursts++;
  const dark = darkNow();
  return {
    n: list.length,
    /** 最后一颗淡完是拍到盘面以后多久（毫秒）。 */
    span: list.reduce((m, q) => Math.max(m, q.delay + q.life), 0) + 1,
    draw(c, k) {
      if (k < 0) return 0;
      return drawGrains(c, list, k, { cx: x, cy: y, step, kind, dark });
    },
  };
}
