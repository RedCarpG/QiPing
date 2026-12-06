// @ts-check
// 窗外的鸟（docs/board-games-lighting.md §2.5）：白天晴、阴天，隔一阵有一两只麻雀飞来、落在窗外的树枝上，停几秒、转身、歪头、
// 低头啄一下，再飞走；影子是窗影里的剪影，和树影一样糊、跟着枝一起摇（画在 web/feel-lighting.js 的窗影那一层）。
// 刮大风时不停留，只偶尔一只掠过窗光。这里只有纯函数：什么天气来、一次来访怎么排（planVisit）、t 秒时每只鸟在哪（birdsAt）。
// 坐标都是样片坐标（web/feel-lighting.js 的 REF，和树枝一样）；画布外的边界由调用的一方给（bounds）。

import { GLASS_DOWN, rng } from "./feel-drift.js";

// 窗影是上下倒过来的（feel-drift.js 的 GLASS_DOWN）：窗外往上的方向，投在桌上顺着窗格竖条往画面下方。
// UP 是「窗外往上」在样片坐标里的方向；鸟的剪影（本来头朝上画）用 FLIP 换过去：头在脚的下方（顺着竖条），整只倒挂在枝下面。
const UP = [-GLASS_DOWN[0], -GLASS_DOWN[1]];
const FLIP = [1, 0, -UP[0] / UP[1], -1];

export const BIRDS = Object.freeze({
  /** 两次来访隔多久（秒）：在这个范围里均匀抽（平均两分半）。 */
  gap: Object.freeze([60, 240]),
  /** 打开以后第一次来要等多久（秒）。 */
  first: Object.freeze([25, 90]),
  /** 停多久（秒）。 */
  stay: Object.freeze([4, 12]),
  /** 飞来、飞走各多久（秒）。 */
  flyIn: 0.9,
  flyOut: 0.7,
  /** 掠过（大风天）多久（秒）。 */
  flyBy: 1.3,
  /** 两只一起来的机会。 */
  pair: 0.25,
  /** 第二只晚到多久（秒）。 */
  lag: Object.freeze([0.6, 2.2]),
  /** 停着时隔多久换一个样子（秒）：歪头、低头啄、转身。 */
  pose: Object.freeze([1.4, 3.8]),
  /** 多大（× 样片坐标；麻雀身长约 33 × size，大约两片叶子）。 */
  size: 1.2,
  /** 风多大（米/秒）起只掠过、不停。 */
  gale: 8,
  /** 白天到哪儿（光照层的 phase：0 白天 … 1 夜里）还来。 */
  phaseMax: 0.5,
  /** 最多几只。 */
  max: 2,
});

/** 这样的天来不来：null 不来；"perch" 落下停一会；"pass" 只掠过（大风）。晴、阴的白天（含黄昏前半）才来，雨、雪、雷雨不来。 */
export function birdsWeather(sky) {
  if (!sky || !(sky.phase < BIRDS.phaseMax)) return null;
  if (sky.weather !== "clear" && sky.weather !== "cloudy") return null;
  return (sky.wind ?? 0) >= BIRDS.gale ? "pass" : "perch";
}

/** @param {() => number} r @param {readonly number[]} ab */
const between = (r, [a, b]) => a + (b - a) * r();

/** 下一次来访要等多久（毫秒）。first：刚开始转。 */
export function nextGap(r, first = false) {
  return Math.round(between(r, first ? BIRDS.first : BIRDS.gap) * 1000);
}

/**
 * 排一次来访：seed 定随机（同一个 seed 同一样）；perches 是能落的地方 [{ x, y }]（样片坐标，已经挑过窗光照得到、在画面里的）；
 * bounds：画布在样片坐标里的 { left, right, top, bottom }；kind 是 birdsWeather 回的。
 * 回 { dur（秒）, birds: [...] , lands: [落下的时刻（秒）] }；没地方落回 null（掠过不要地方落）。
 */
export function planVisit(seed, perches, bounds, kind = "perch") {
  const r = rng(seed);
  const { left, right, top, bottom } = bounds;
  const h = bottom - top;
  if (kind === "pass") {
    // 从右上往左掠过窗光，稍往下坠一点
    const y0 = top + h * (0.15 + 0.35 * r());
    const y1 = y0 + h * (0.1 + 0.25 * r());
    const bird = { pass: true, from: [right + 60, y0], to: [left - 60, y1], t0: 0, dur: BIRDS.flyBy };
    return { dur: BIRDS.flyBy, birds: [bird], lands: [] };
  }
  if (!perches || perches.length === 0) return null;
  const n = r() < BIRDS.pair && perches.length > 1 ? 2 : 1;
  const used = [];
  const birds = [];
  let end = 0;
  for (let i = 0; i < n; i++) {
    // 第二只落得离第一只远一点
    let p = perches[Math.floor(r() * perches.length) % perches.length];
    for (let k = 0; k < 6 && used.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 50); k++) p = perches[Math.floor(r() * perches.length) % perches.length];
    used.push(p);
    const t0 = i === 0 ? 0 : between(r, BIRDS.lag);
    const stay = between(r, BIRDS.stay);
    // 从画面右边外飞进来（窗外那棵树在右边），从高处落下来：影子从枝的「上方」（画面下方）靠过来；飞走往高处去，影子往画面下方
    const from = [right + 50 + 40 * r(), p.y + 60 + 80 * r()];
    const to = [right + 60 + 40 * r(), Math.min(bottom + 40, p.y + 140 + 80 * r())];
    // 一开始朝左（朝飞来的方向），停着时换样子
    const poses = [];
    let face = 1;
    for (let at = BIRDS.flyIn + between(r, BIRDS.pose); at < BIRDS.flyIn + stay - 0.4; at += between(r, BIRDS.pose)) {
      const x = r();
      if (x < 0.3) face = -face;
      poses.push({ at, pose: x < 0.3 ? "rest" : x < 0.65 ? "look" : "peck", face });
    }
    birds.push({ perch: p, from, to, t0, stay, poses });
    end = Math.max(end, t0 + BIRDS.flyIn + stay + BIRDS.flyOut);
  }
  return { dur: end, birds, lands: birds.map((b) => b.t0 + BIRDS.flyIn) };
}

const ease = (u) => 1 - (1 - u) * (1 - u);
const easeIn = (u) => u * u;
/** 二次曲线上一点（控制点往窗外的「上」拱一点，像一道弧；窗影倒着，所以在画面上往下拱）。 */
function arc(a, b, u, lift) {
  const cx = (a[0] + b[0]) / 2;
  const cy = Math.max(a[1], b[1]) + lift;
  const v = 1 - u;
  return [v * v * a[0] + 2 * v * u * cx + u * u * b[0], v * v * a[1] + 2 * v * u * cy + u * u * b[1]];
}
/** 扇翅膀：1 张平，越小收得越紧（每秒三下多）。 */
const flapAt = (t) => 0.35 + 0.65 * Math.abs(Math.sin(t * Math.PI * 3.4));

/**
 * 来访开始后 t 秒，每只鸟在哪：[{ kind: "fly", x, y, a（朝向，弧度）, flap } | { kind: "perch", x, y, face（1 朝左、-1 朝右）, pose }]。
 * 还没到、已经飞走的不在里面。纯函数。
 */
export function birdsAt(visit, t) {
  if (!visit) return [];
  const out = [];
  for (const b of visit.birds) {
    const u0 = t - b.t0;
    if (b.pass) {
      if (u0 < 0 || u0 > b.dur) continue;
      const u = u0 / b.dur;
      const x = b.from[0] + (b.to[0] - b.from[0]) * u;
      const y = b.from[1] + (b.to[1] - b.from[1]) * u + Math.sin(u * Math.PI) * 12;
      out.push({ kind: "fly", x, y, a: Math.atan2(b.to[1] - b.from[1], b.to[0] - b.from[0]) + Math.PI, flap: flapAt(t) });
      continue;
    }
    const p = [b.perch.x, b.perch.y];
    if (u0 < 0) continue;
    if (u0 < BIRDS.flyIn) {
      const u = u0 / BIRDS.flyIn;
      const [x, y] = arc(b.from, p, ease(u), 25);
      // 快落下时翅膀张开滑一下
      out.push({ kind: "fly", x, y: y + 8, a: Math.atan2(p[1] - b.from[1], p[0] - b.from[0]) + Math.PI, flap: u > 0.75 ? 1 : flapAt(t) });
      continue;
    }
    const sat = u0 - BIRDS.flyIn;
    if (sat < b.stay) {
      let pose = "rest";
      let face = 1;
      for (const q of b.poses) if (q.at <= u0) ({ pose, face } = q);
      out.push({ kind: "perch", x: p[0], y: p[1], face, pose });
      continue;
    }
    const v = (sat - b.stay) / BIRDS.flyOut;
    if (v > 1) continue;
    const [x, y] = arc(p, b.to, easeIn(v), 20);
    out.push({ kind: "fly", x, y: y + 8, a: Math.atan2(b.to[1] - p[1], b.to[0] - p[0]) + Math.PI, flap: flapAt(t) });
  }
  return out;
}

/** 这一刻的样子的 key（画面一样就不重画窗影）：位置取到半个样片像素。 */
export function birdsKey(list) {
  return list.map((b) => (b.kind === "perch" ? `p${Math.round(b.x * 2)},${Math.round(b.y * 2)},${b.face},${b.pose}` : `f${Math.round(b.x * 2)},${Math.round(b.y * 2)},${Math.round(b.flap * 10)}`)).join("|");
}

/**
 * 画鸟的剪影（只要形状，颜色、深浅由调用的一方定）：g 已经换算到样片坐标。list 是 birdsAt 回的。
 */
export function paintBirds(g, list, size = BIRDS.size) {
  for (const b of list) {
    g.save();
    g.translate(b.x, b.y);
    if (b.kind === "perch") {
      // 倒挂：头朝窗外的「上」（画面上顺着竖条往下）
      g.transform(...FLIP, 0, 0);
      g.translate(0, -2);
      g.scale(b.face * size, size);
      sparrow(g, b.pose);
    } else {
      g.rotate(b.a);
      g.scale(size, size);
      flyer(g, b.flap);
    }
    g.restore();
  }
}

/** 麻雀侧影（朝左，原点在脚下，身长约 33）。pose：rest 平常、look 抬头、peck 低头。 */
function sparrow(g, pose) {
  const hd = pose === "look" ? -2.5 : pose === "peck" ? 6 : 0;
  g.beginPath();
  g.moveTo(-14, -13 + hd);
  g.lineTo(-10, -14.5 + hd);
  g.bezierCurveTo(-9, -18.5 + hd, -4, -19.5 + hd, -1.5, -16 + hd);
  g.bezierCurveTo(3, -15, 7, -13.5, 9, -11);
  g.lineTo(19, -8.5);
  g.lineTo(18.5, -6);
  g.lineTo(8, -5.5);
  g.bezierCurveTo(5, -1.5, -2, -1, -6, -3.5);
  g.bezierCurveTo(-9, -5.5, -10.5, -9 + hd * 0.5, -10, -11.5 + hd);
  g.lineTo(-14, -12.2 + hd);
  g.closePath();
  g.fill();
  g.lineWidth = 1.2;
  g.beginPath();
  g.moveTo(-2.5, -2.5);
  g.lineTo(-3, 0.5);
  g.moveTo(1, -2.5);
  g.lineTo(1.5, 0.5);
  g.stroke();
}

/** 飞着（从下往上看的影子：身子、两只圆翅、尾巴，头朝 -x）；flap 1 翅膀张平、0.35 收着。 */
function flyer(g, flap) {
  g.beginPath();
  g.ellipse(0, 0, 11, 3.6, 0, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.arc(-11, -0.5, 3.3, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.moveTo(9, -1.5);
  g.lineTo(19, -4.5);
  g.lineTo(19.5, 3.5);
  g.lineTo(9, 1.5);
  g.fill();
  for (const side of [-1, 1]) {
    g.beginPath();
    g.moveTo(-5, 0);
    g.bezierCurveTo(-7, side * 10 * flap, -2, side * 20 * flap, 4, side * 21 * flap);
    g.bezierCurveTo(7, side * 15 * flap, 6, side * 6 * flap, 4, 0);
    g.fill();
  }
}
