// @ts-check
// 手感的小物理层（设计 docs/board-games-feel.md §11.2；从样片 feel/physics.js 来）。
// 所有「像真东西」的动（碎块飞、子被震起来、弹簧、棋盘一颤）都走这里，参数只在 PHYS 里定。
// 坐标：棋盘平面上的 x、y（像素），离盘面的高度 z（像素，0 = 盘面）。时间一律是「这一下开始以后过了多少毫秒」。
// 确定性：simulate() 每次都从 t = 0 用固定步长（1/240 秒）重新算到 t，所以假时钟逐帧录、真时钟播、跳到最后，结果都一样
// （碎块 ≤ 8 块、每块几百步，几十微秒）。弹簧、一颤用解析式（不积分）。

export const PHYS = Object.freeze({
  // 重力，像素/秒²（棋盘约 450 像素宽，子从 1 个半径高落下约 0.09 秒）
  g: 2600,
  // 空气阻尼，1/秒
  air: 1.1,
  // 碰到盘面竖直速度反弹 32%（木头、石头都不太弹）
  e: 0.32,
  // 贴着盘面滑时的摩擦，1/秒（滑一小段就停）
  mu: 7,
  // 转动的阻尼，1/秒
  spinDrag: 2.5,
  // 固定步长
  dt: 1 / 240,
  // 竖直速度小于这个（像素/秒）落地就不再弹，停在盘面上
  rest: 60,
});

/** 上限（和第一版的粒子上限同一个量级）：碎块、被推开的子。 */
export const LIMITS = Object.freeze({ shards: 8, pushed: 32 });

/** 棋盘一颤的上限：幅度（像素）、时长（毫秒）。 */
export const TREMBLE_MAX = Object.freeze({ amp: 3, dur: 260 });

/**
 * @typedef {{ x: number, y: number, z: number, vx: number, vy: number, vz: number, a?: number, va?: number }} Body
 * 一组刚体从 0 模拟到 tMs 毫秒，返回每块此刻的状态（不改输入）。a 是平面里的转角，va 转速。
 * 落地：z ≤ 0 时 z = 0、竖直速度反弹 e 倍；|vz| 很小就算停在盘面上，开始受摩擦。
 * @param {Body[]} bodies
 * @param {number} tMs
 * @returns {(Body & { a: number, va: number, rest: boolean })[]}
 */
export function simulate(bodies, tMs, P = PHYS) {
  const out = bodies.map((b) => ({ a: 0, va: 0, ...b, rest: false }));
  const steps = Math.max(0, Math.floor(tMs / 1000 / P.dt));
  const dt = P.dt;
  const air = Math.exp(-P.air * dt);
  const spin = Math.exp(-P.spinDrag * dt);
  const fric = Math.exp(-P.mu * dt);
  for (let s = 0; s < steps; s++) {
    for (const b of out) {
      b.vz -= P.g * dt;
      b.vx *= air;
      b.vy *= air;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;
      b.a += b.va * dt;
      b.va *= spin;
      if (b.z <= 0) {
        b.z = 0;
        if (b.vz < -P.rest) {
          b.vz = -b.vz * P.e;
          b.va *= 0.6;
        } else {
          b.vz = 0;
          b.rest = true;
          b.vx *= fric;
          b.vy *= fric;
          b.va *= fric;
        }
      }
    }
  }
  return out;
}

/**
 * 弹簧被冲一下以后的位移（冲量响应，归一到最大约 1）：内力推开再弹回、将被震得一颤。
 * w 角频率（1/秒，28–55）、zeta 阻尼比（0.25–0.4）。
 */
export function springKick(tMs, { w = 30, zeta = 0.35 } = {}) {
  if (tMs <= 0) return 0;
  const t = tMs / 1000;
  const wd = w * Math.sqrt(1 - zeta * zeta);
  const peak = Math.exp((-zeta * w * Math.atan(wd / (zeta * w))) / wd);
  return (Math.exp(-zeta * w * t) * Math.sin(wd * t)) / peak;
}

/** 弹簧的阶跃响应（从 0 走到 1，冲过头一点再回来）：「好棋」两个字弹出来（ω 18、阻尼比 0.45，冲过约 20%）。 */
export function springStep(tMs, { w = 18, zeta = 0.45 } = {}) {
  if (tMs <= 0) return 0;
  const t = tMs / 1000;
  const wd = w * Math.sqrt(1 - zeta * zeta);
  return 1 - Math.exp(-zeta * w * t) * (Math.cos(wd * t) + ((zeta * w) / wd) * Math.sin(wd * t));
}

/**
 * 棋盘一颤：拍下去那一下整盘往下一沉再来回几下（衰减的正弦，竖直为主、带一点水平）。
 * tMs 是现在、at 是拍下去的时刻；返回 [dx, dy] 像素，|dx|、|dy| ≤ 3、只在 [at, at + dur] 里不为 0（dur ≤ 260）。
 * 只给棋盘层用（棋盘 + 效果那两张 canvas）；光标框、大字、印、小笺不动。「少」「关」时效果层不调它。
 */
export function tremble(tMs, at, amp, dur = 220, freq = 34) {
  const d0 = Math.min(TREMBLE_MAX.dur, dur);
  const k = tMs - at;
  if (k < 0 || k > d0) return [0, 0];
  const A = Math.max(0, Math.min(TREMBLE_MAX.amp, amp));
  const d = Math.pow(1 - k / d0, 2);
  const s = Math.sin((k / 1000) * freq * Math.PI * 2);
  return [A * 0.35 * d * Math.sin((k / 1000) * freq * 1.3 * Math.PI * 2 + 1), A * d * s];
}

/**
 * 跟手的二阶弹簧：target(t) 给出每一时刻想去的偏移，弹簧追过去（有惯性、会冲过头再回来）。
 * 固定步长从 0 算到 t（确定性）；返回 { x, y, vx, vy }。悬停换点时被带过去用（E2）。
 * @param {(tMs: number) => [number, number]} target
 */
export function follow(target, tMs, { k = 170, c = 13 } = {}) {
  let x = 0;
  let y = 0;
  let vx = 0;
  let vy = 0;
  const dt = PHYS.dt;
  const steps = Math.floor(tMs / 1000 / dt);
  for (let s = 0; s < steps; s++) {
    const [tx, ty] = target(s * dt * 1000);
    vx += (k * (tx - x) - c * vx) * dt;
    vy += (k * (ty - y) - c * vy) * dt;
    x += vx * dt;
    y += vy * dt;
  }
  return { x, y, vx, vy };
}
