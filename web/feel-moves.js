// @ts-check
// 拿起和落下的动作曲线（「E2」，设计 docs/board-games-feel.md §6 E2、§10.6、§11.5；从样片 feel/tactile.js、scenes-d.js、scenes-e.js 来）。
// 全是纯函数：给「这一下开始以后过了多少毫秒」，回这一刻子在哪、多高、扁不扁、斜不斜。假时钟逐帧录、真时钟播、跳到最后，结果都一样。
// 单位：偏移按「格」（格距 step 的倍数），高度 h 按子的半径（web/feel-light.js 的 HEIGHT）。
// 方向：dir = 1 是你那边（棋盘下方）来，-1 是她那边（上方）来（§10.6「她在对面」）。
// 三档动效（web/motion.js）：normal 全有；less 不提、不弹、不浮、不摇、邻子不动（平移、淡入照旧）；off 不播（棋盘直接画）。
// 棋盘一颤（c.tremble）只在 normal 有，效果层自己管；这里只给出「哪一刻拍到盘面」（impact）。

import { springKick } from "./feel-physics.js";
import { HEIGHT } from "./feel-light.js";

export const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const easeOut = (k) => 1 - Math.pow(1 - k, 3);
const easeInOut = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);

/** 几下的时长（毫秒）。落子约 0.9 秒（§11.5）；「少」短得多。 */
export const DUR = Object.freeze({ drop: 900, dropLess: 260, doubt: 1650, carry: 760, carryLess: 420, put: 130 });

/** 她犹豫：想了这么久（毫秒，搜索本身用的时间）、或前两个候选差这么少（百分制分），且这一手不是定了胜负的（§10.6）。 */
export const DOUBT = Object.freeze({ ms: 1500, gap: 4, decisive: 90 });

/**
 * 「空中落下」的高度曲线（D 的做法）：hang > 0 时先在 hang 毫秒里往上提 rise（预备，像手抬一下再拍下去），
 * 然后从顶点越落越快到 0，碰到盘面压扁 press、弹起 bounce、再小弹一次落定。less：不提不弹。返回 { h, squash, landed }。
 */
export function dropCurve(t, { h0 = 2, fall = 200, bounce = 0.12, settle = 140, press = 0.06, hang = 0, rise = 0.2, less = false } = {}) {
  if (!less && hang > 0) {
    if (t < hang) return { h: h0 * (1 + rise * Math.sin((Math.PI / 2) * easeOut(clamp(t / hang)))), squash: 1, landed: false };
    t -= hang;
    h0 *= 1 + rise;
  }
  if (t < fall) {
    const k = clamp(t / fall);
    return { h: h0 * (1 - k * k), squash: 1, landed: false };
  }
  const k = t - fall;
  if (less || bounce <= 0) return { h: 0, squash: k < 60 ? 0.97 + 0.03 * (k / 60) : 1, landed: true };
  const sq = k < 70 ? 1 - press * Math.sin((Math.PI * k) / 70) : 1;
  let b = 0;
  if (k > 25 && k < settle) b = bounce * Math.sin((Math.PI * (k - 25)) / (settle - 25));
  else if (k >= settle && k < settle * 1.6) b = bounce * 0.28 * Math.sin((Math.PI * (k - settle)) / (settle * 0.6));
  return { h: Math.max(0, b), squash: sq, landed: true };
}

/**
 * 落定前左右摇两三下、越摇越小（衰减的摆动，9 Hz）：kt 从停住那一刻算，回倾斜 [tx, ty]。
 * @returns {[number, number]}
 */
export function rock(kt, amp = 0.3) {
  if (kt <= 0) return [0, 0];
  const d = Math.exp(-kt / 110);
  const w = (kt / 1000) * 2 * Math.PI * 9;
  return [amp * d * Math.sin(w), 0.4 * amp * d * Math.sin(w + 1.2)];
}

/** 拍到盘面那一下接触影一下变深（0 … 1，260 毫秒退掉）。 */
export const pressOf = (t, at) => {
  const k = (t - at) / 260;
  return k <= 0 || k >= 1 ? 0 : 0.9 * (1 - k);
};

/**
 * @typedef {{ dx: number, dy: number, h: number, squash: number, tilt: [number, number], press: number, alpha?: number }} Pose
 *   dx、dy：离落点的偏移（格）；h 高度；squash 压扁（< 1）；tilt 斜着（圆面沿这个方向压扁）；press 接触影加深多少。
 */

/**
 * 五子棋落子（§11.5）：从你那边送上来、先提一下、越落越快地拍下去；空中是斜的（像两指夹着，越接近盘面越平）；
 * 落地压扁、接触影一下变深；落定前左右摇两三下。impact 是拍到盘面的时刻（邻子一动、整盘一颤从这里算）。
 * @returns {Pose & { impact: number }}
 */
export function gomokuDrop(t, { dir = 1, motion = "normal" } = {}) {
  const L = motion !== "normal";
  const o = L ? { h0: HEIGHT.hover, fall: 140, bounce: 0, hang: 0, less: true } : { h0: HEIGHT.drop, fall: 230, bounce: 0.2, settle: 140, press: 0.1, hang: 70 };
  const impact = o.hang + o.fall;
  const d = dropCurve(t, o);
  const k = clamp(t / impact);
  const dy = (1 - easeOut(k)) * (L ? 0.2 : 0.8) * dir;
  const air = L ? 0 : 0.55 * clamp(d.h / HEIGHT.drop);
  const rk = L ? /** @type {[number, number]} */ ([0, 0]) : rock(t - impact - 40);
  return { dx: 0, dy, h: d.h, squash: d.squash, tilt: [rk[0], air + rk[1]], press: L ? 0 : pressOf(t, impact), impact };
}

/**
 * 围棋落子（§11.5）：斜着夹下来，先碰到盘面（还差半格），被手指压着滑过去、越滑越慢；停住那一下接触影变深，子摇两三下才稳。
 * touch 是碰到盘面的时刻（轻轻一颤），impact 是停住的时刻（邻子一动、一颤）。
 * @returns {Pose & { impact: number, touch: number }}
 */
export function goDrop(t, { dir = 1, motion = "normal", rot = 0 } = {}) {
  if (motion !== "normal") {
    const d = dropCurve(t, { h0: 0.8, fall: 120, bounce: 0, less: true });
    return { dx: 0, dy: 0, h: d.h, squash: d.squash, tilt: [0, 0], press: 0, impact: 120, touch: 120 };
  }
  const TOUCH = 170;
  const STOP = TOUCH + 220;
  let dx = 0;
  let dy = 0;
  let h = 0;
  let squash = 1;
  let tilt = /** @type {[number, number]} */ ([0, 0]);
  if (t < TOUCH) {
    // 从你那边（右下）夹着送过来，空中是斜的
    const k = t / TOUCH;
    dx = 0.45 - 0.27 * k;
    dy = 0.8 - 0.33 * k;
    h = 1.1 * (1 - k * k);
    tilt = [0.25 * (1 - k), 0.45 * (1 - k)];
  } else if (t < STOP) {
    // 碰到盘面以后滑过去，越滑越慢（摩擦），子被手指压着略扁
    const k = easeOut((t - TOUCH) / (STOP - TOUCH));
    dx = 0.18 * (1 - k);
    dy = 0.47 * (1 - k);
    squash = t - TOUCH < 50 ? 0.95 : 1;
  } else tilt = rock(t - STOP, 0.26);
  // rot：从哪一边夹过来（转多少弧度；那一边紧挨着有子时换一边，别从子上面滑过去）
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const rx = (dx * c - dy * s) * dir;
  const ry = (dx * s + dy * c) * dir;
  const turn = (v) => /** @type {[number, number]} */ ([v[0] * c - v[1] * s, v[0] * s + v[1] * c]);
  return { dx: rx, dy: ry, h, squash, tilt: t < STOP ? turn(tilt) : tilt, press: pressOf(t, STOP), impact: STOP, touch: TOUCH };
}

/**
 * 她犹豫的那一手（§10.6）：子从她那边（上方）来，先悬在 A 点上方停 0.6 秒（极轻地晃，中途往上提一下，像想了想），
 * 挪到 B 点上方，再落下去（落地同样压扁、摇、接触影变深）。ax、ay 是 A 相对 B 的偏移（格）。「少」：不晃不提。
 * @returns {Pose & { impact: number }}
 */
export function doubtDrop(t, { ax = 0, ay = 0, motion = "normal" } = {}) {
  const L = motion !== "normal";
  const COME = 220;
  const HANG = COME + 600;
  const MOVE = HANG + 220;
  let dx;
  let dy;
  let h;
  if (t < COME) {
    const k = easeOut(t / COME);
    dx = ax;
    dy = ay - (1 - k) * 1.1;
    h = 2.2 - 0.7 * k;
  } else if (t < HANG) {
    dx = ax + (L ? 0 : Math.sin((t - COME) / 90) * 0.05);
    dy = ay;
    h = 1.5 + (L ? 0 : 0.35 * Math.sin(Math.PI * clamp((t - 380) / 300)));
  } else if (t < MOVE) {
    const k = easeInOut((t - HANG) / (MOVE - HANG));
    dx = ax * (1 - k);
    dy = ay * (1 - k);
    h = 1.5;
  } else {
    const d = dropCurve(t - MOVE, { h0: 1.5, fall: 170, bounce: L ? 0 : 0.14, press: 0.08, less: L });
    const impact = MOVE + 170;
    const rk = L ? /** @type {[number, number]} */ ([0, 0]) : rock(t - impact - 40, 0.26);
    return { dx: 0, dy: 0, h: d.h, squash: d.squash, tilt: rk, press: L ? 0 : pressOf(t, impact), impact };
  }
  return { dx, dy, h, squash: 1, tilt: [0, L ? 0 : 0.3 * clamp(h / 2.2)], press: 0, impact: MOVE + 170 };
}

/** 紧挨着的子（距离 d 格，≤ 1.6）被带得一动：轻轻一跳、往外挪一点再回来。回 { push（格）, h }。 */
export function nearKick(t, impact, d, { hop = 0.22, push = 0.05 } = {}) {
  const kt = t - impact - d * 30;
  const w = Math.max(0, 1 - d / 1.8);
  const h = kt > 0 && kt < 170 ? hop * w * Math.sin((Math.PI * kt) / 170) : 0;
  return { push: push * w * springKick(kt, { w: 32, zeta: 0.45 }), h };
}

/**
 * 围棋夹过来的方向（goDrop 的 rot）：先照你 / 她那一边（dir），那一边紧挨着有子（或出了盘）就依次试左、右、对面；都有子就照原样。
 * free(dx, dy) 回那个方向紧挨着的点空不空。
 */
export function goApproach(dir, free) {
  for (const rot of [0, Math.PI / 2, -Math.PI / 2, Math.PI]) {
    const ux = -Math.sin(rot) * dir;
    const uy = Math.cos(rot) * dir;
    if (free(Math.round(ux), Math.round(uy))) return rot;
  }
  return 0;
}

/** 落点四周被带动的子（1.6 格内）：cells 是棋盘格子（0 空），size 路数。回 [{ i, v, d, ux, uy }]（ux、uy 往外的方向）。 */
export function nearOf(cells, size, i, R = 1.6) {
  const x0 = i % size;
  const y0 = Math.floor(i / size);
  const out = [];
  for (let y = Math.max(0, y0 - 1); y <= Math.min(size - 1, y0 + 1); y++)
    for (let x = Math.max(0, x0 - 1); x <= Math.min(size - 1, x0 + 1); x++) {
      const j = y * size + x;
      const v = cells[j];
      if (j === i || !v || v === 3) continue;
      const d = Math.hypot(x - x0, y - y0);
      if (d < R) out.push({ i: j, v, d, ux: (x - x0) / d, uy: (y - y0) / d });
    }
  return out;
}

/**
 * 呼吸（象棋选子、准备落子的悬停，§11.5）：几个周期不同的正弦叠起来，偏移 ≤ 0.1 格、斜 ≤ 0.15，高度轻轻起伏（± 10%，1.6 秒一回）。
 * a 是渐入（0 … 1）。回 { ox, oy（格）, lift（高度乘的倍数）, tilt }。
 */
export function breath(t, a = 1) {
  return {
    ox: a * 0.065 * (Math.sin(t / 700) + 0.5 * Math.sin(t / 330 + 1.3)),
    oy: a * 0.05 * (Math.sin(t / 610 + 2) + 0.5 * Math.sin(t / 270)),
    lift: 1 + a * 0.1 * Math.sin(((t / 1600) * Math.PI * 2)),
    tilt: /** @type {[number, number]} */ ([a * 0.12 * Math.cos(t / 700), a * 0.08 * Math.cos(t / 610 + 2)]),
  };
}

/** 象棋选中：抬到 1.8（180 毫秒，先冲过一点再回来），之后呼吸；「少」只抬不冲不呼吸。回 { h, ox, oy, tilt, settled }。 */
export function selectPose(t, motion = "normal") {
  const L = motion !== "normal";
  const up = 180;
  const k = clamp(t / up);
  const lift = HEIGHT.select * (easeOut(k) + (L ? 0 : 0.14 * Math.sin(Math.PI * k)));
  if (L) return { h: lift, ox: 0, oy: 0, tilt: [0, 0], settled: t >= up };
  const b = breath(Math.max(0, t - up), clamp((t - up) / 400));
  return { h: lift * (t > up ? b.lift : 1), ox: b.ox, oy: b.oy, tilt: b.tilt, settled: false };
}

/** 放下（取消选中）：从 h0 用 130 毫秒落回 0。 */
export const putDown = (t, h0) => {
  const k = clamp(t / DUR.put);
  return h0 * (1 - k * k);
};

/**
 * 象棋走子（§10.3、样片 tactile.js）：拿起（到 1.5，已经选着的从 1.8 起）→ 平移，中途再抬高 0.5 划一道弧 → 落下压扁、弹两下停住；不在盘上滑。
 * 「少」：不划弧、不弹。fx、fy → tx、ty 是格子在画布上的位置（像素）；h0 起始高度。回 { x, y, h, squash, impact, done }。
 */
export function carry(t, { fx, fy, tx, ty, h0 = 0, motion = "normal" }) {
  const L = motion !== "normal";
  const h1 = Math.max(HEIGHT.carry, h0);
  const lift = h0 >= h1 ? 60 : 140;
  const move = L ? 220 : 280;
  const fall = 140;
  let x = fx;
  let y = fy;
  let h;
  let squash = 1;
  if (t < lift) h = h0 + (h1 - h0) * easeOut(t / lift);
  else if (t < lift + move) {
    const k = easeInOut((t - lift) / move);
    x = fx + (tx - fx) * k;
    y = fy + (ty - fy) * k;
    h = h1 + (L ? 0 : 0.5) * Math.sin(Math.PI * k);
  } else {
    x = tx;
    y = ty;
    const d = dropCurve(t - lift - move, { h0: h1, fall, bounce: L ? 0 : 0.12, settle: 110, press: 0.07, less: L });
    h = d.h;
    squash = d.squash;
  }
  const impact = lift + move + fall;
  return { x, y, h, squash, impact, done: t >= impact + (L ? 60 : 176) };
}

/** 象棋走子一共多久。 */
export const carryDur = (h0 = 0, motion = "normal") => (motion !== "normal" ? (h0 >= HEIGHT.carry ? 60 : 140) + 220 + 140 + 60 : (h0 >= HEIGHT.carry ? 60 : 140) + 280 + 140 + 176);

/**
 * 她这一手犹豫不犹豫（§10.6）：想得久（搜索用了 ≥ 1.5 秒），或前两个候选分差小（≤ 4 分），而且不是定了胜负的那一手。
 * 快棋不犹豫（fast：对弈的「快棋」花样；游历里有催子的关本来就不传犹豫点）。分都是她那一方看的百分制（-100 … 100）。
 * loose：她的性子（web/temper.js 的 paceOf().doubt）：0 不犹豫（急、上头），大于 1 前两个候选差得多一点也犹豫（沉）。
 * @param {{ ms?: number, best?: number | null, second?: number | null, fast?: boolean, loose?: number }} o
 */
export function herDoubts({ ms = 0, best = null, second = null, fast = false, loose = 1 } = {}) {
  if (fast || loose <= 0) return false;
  if (best !== null && Math.abs(best) >= DOUBT.decisive) return false;
  if (ms >= DOUBT.ms) return true;
  return best !== null && second !== null && Math.abs(best - second) <= DOUBT.gap * loose;
}

/**
 * 跟手的弹簧（悬停换点时被带过去、略冲过头再停，§11.5）：解析解（欠阻尼二阶），每次换目标从那一刻的位置、速度接着走。
 * 同一串 retarget、同一个 t，结果一样（确定性）。k 170–260、c 18–22：冲过头约 10%，0.4 秒停住。
 */
export function createSpring({ k = 260, c = 19 } = {}) {
  const w0 = Math.sqrt(k);
  const zeta = c / (2 * w0);
  const wd = w0 * Math.sqrt(1 - zeta * zeta);
  const s = zeta * w0;
  let t0 = 0;
  let tx = 0;
  let ty = 0;
  // 这一段开始时离目标多远、速度多少
  let ex = 0;
  let ey = 0;
  let vx = 0;
  let vy = 0;
  const axis = (e0, v0, dt) => {
    const A = e0;
    const B = (v0 + s * e0) / wd;
    const ex = Math.exp(-s * dt);
    const cs = Math.cos(wd * dt);
    const sn = Math.sin(wd * dt);
    return [ex * (A * cs + B * sn), ex * ((B * wd - s * A) * cs - (A * wd + s * B) * sn)];
  };
  const at = (tMs) => {
    const dt = Math.max(0, tMs - t0) / 1000;
    const [px, pvx] = axis(ex, vx, dt);
    const [py, pvy] = axis(ey, vy, dt);
    return { x: tx + px, y: ty + py, vx: pvx, vy: pvy, still: Math.hypot(px, py) < 0.05 && Math.hypot(pvx, pvy) < 0.5 };
  };
  return {
    at,
    /** 第一次：直接放在那里（不从 0 飞过去）。 */
    place(tMs, x, y) {
      t0 = tMs;
      tx = x;
      ty = y;
      ex = ey = vx = vy = 0;
    },
    /** 换目标：从这一刻的位置、速度接着走。 */
    retarget(tMs, x, y) {
      const p = at(tMs);
      t0 = tMs;
      ex = p.x - x;
      ey = p.y - y;
      vx = p.vx;
      vy = p.vy;
      tx = x;
      ty = y;
    },
    target: () => [tx, ty],
  };
}
