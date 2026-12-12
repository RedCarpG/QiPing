// @ts-check
// 象棋硝烟（「L4」，设计 docs/board-games-lighting.md §3、§6；样子见 docs/board-games-ui.md「象棋硝烟」）。
// 只在象棋、光影没关、动效没关时起来，三个时刻：
//   将军（xqCheckHaze，feel-key.js 的 checkMove 叫）：力打到将身上那一下，硝烟从将那边贴着盘面漫开、往外卷、慢慢淡；
//     车、炮那一路扬起一溜尘；烟里飘十几片灰烬（不规则的暗小片，边飘边落到盘上）；收光：只有将军那一条亮着，盘上别处暗三成，1 秒内回来。
//     自己单起一下（tail：不挡终局大字、不挡她落子），整段 2.5 秒，烟尾巴淡到最后。
//   吃子（capHaze，feel-capture.js 的 xqCapture 在碎块后面画）：被吃那一格扬起一小团尘 + 几片灰烬，压实以后 1 秒内淡完。
//   终局（drawEndHaze，feel-end.js 的 playEnd 在大字层最底下画）：盘面上再贴一层很淡的硝烟，大字化开时跟着一起化开（同一层 CSS）。
//   平时的浮尘不在这里：是光照层上静的一张（web/feel-lighting.js 的 motes）。
// 烟用 web/feel-smoke.js 同一个着色器（ground、streak 两种包络）；颜色受光（hazeTint：白天窗光里偏灰白，夜里灯下边上被照暖，黄昏按比例混）。
// 灰烬的位置是解析式（ashAt：同一个 t 同一个样子，录两次一样），一下最多 ASH_MAX 片。不发光、没有火星。
// 动效「少」：将军只一层淡烟（一半浓、不卷，淡入淡出），不收光、不扬尘、没有灰烬；吃子、终局不加。「关」：都不出。
// 烟「中」、收光暗三成、灰烬 14 片、平时浮尘要（原话在设计 §5）。

import { motion } from "./motion.js";
import { feelNow } from "./feel-hand.js";
import { drawSmoke } from "./feel-smoke.js";
import { shadowDirAt } from "./feel-light.js";
import { sceneOf } from "./feel-lighting.js";
import { arriveAt } from "./feel-moments.js";

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const seg = (t, a, d) => clamp((t - a) / d);
const easeOut = (t) => 1 - Math.pow(1 - clamp(t), 3);
const lerp = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

export const HAZE = Object.freeze({
  /** 烟最浓多少（中）。 */
  smoke: 0.6,
  /** 收光：盘上别处暗几成（三成）。 */
  dim: 0.3,
  /** 将军的灰烬几片（14），吃子用三分之一。 */
  ash: 14,
  capAsh: 5,
  /** 一下最多几片（§3）。 */
  max: 32,
  /** 将军这一下多长（毫秒，烟尾巴淡到这时）；「少」。 */
  dur: 2500,
  lessDur: 1400,
  /** 烟漫开：半径从 r0 到 r1 格（兵轻，r1 小），grow 毫秒；最浓停到力到以后 hold 毫秒，再淡到底。 */
  r0: 0.6,
  r1: 2.4,
  r1Bing: 1.6,
  grow: 1100,
  hold: 600,
  /** 收光：力到时 in 毫秒暗下去，停 hold，out 毫秒回来（in + hold + out ≤ 1000）。 */
  dimIn: 120,
  dimHold: 250,
  dimOut: 630,
  /** 一溜尘（车、炮）：最浓多少。 */
  dust: 0.75,
  /** 吃子那团尘：多浓、多大（格）、压实以后多久淡完。 */
  capSmoke: 0.66,
  capR0: 0.5,
  capR1: 1.25,
  capDur: 1000,
  /** 终局那层淡烟：多浓。 */
  end: 0.27,
});
export const ASH_MAX = HAZE.max;

/** 现在的光（光照层给的）：{ sky: { phase, weather }, dark }；光影「关」、没有光照层（单元测试）回 null。 */
export function hazeScene() {
  const s = sceneOf();
  return s && s.sky ? s : null;
}

/** 起不起：象棋的这几处才叫；光影没关、动效没关。 */
export const hazeOn = (m = motion()) => m !== "off" && !!hazeScene();

/**
 * 烟、尘、灰烬、收光的颜色（纯函数）：sky 的 phase 0 白天 … 1 夜里。白天窗光里的烟偏灰白，夜里灯下的烟芯暗、边上被照暖；
 * 阴雨天受光那层偏冷一点。回的都是 [r, g, b]（0–1）。
 */
export function hazeTint(sky, dark = false) {
  const n = clamp(sky?.phase ?? 0);
  const wet = ["cloudy", "rain", "storm", "snow"].includes(sky?.weather) ? 1 - n : 0;
  const cool = (c) => lerp(c, [c[0] * 0.95, c[1] * 0.97, c[2] * 1.0], wet);
  return {
    smoke: lerp([0.42, 0.4, 0.37], [0.14, 0.12, 0.105], n),
    lit: cool(lerp([0.93, 0.92, 0.89], [0.86, 0.66, 0.43], n)),
    dust: lerp([0.52, 0.47, 0.41], [0.62, 0.48, 0.33], n),
    ash: lerp(dark ? [0.2, 0.17, 0.15] : [0.23, 0.2, 0.18], [0.11, 0.09, 0.075], n),
    dim: lerp([0.08, 0.07, 0.09], [0.03, 0.02, 0.01], n),
  };
}

/**
 * 将军这一下的包络（纯函数）：t 从走子开始算，kind 将军的种类（che / ma / pao / bing），motion。
 * 回 { smoke（烟多浓）, r（烟的半径，格）, tt（着色器的时间，毫秒；「少」时停住不卷）, dim（收光多暗）, dust（一溜尘多浓） }。
 */
export function checkHaze(t, kind, m = "normal") {
  const arr = arriveAt(kind, m);
  const k = t - arr;
  const r1 = kind === "bing" ? HAZE.r1Bing : HAZE.r1;
  if (m !== "normal") {
    const smoke = HAZE.smoke * 0.5 * easeOut(seg(k, 0, 150)) * (1 - seg(t, arr + 400, HAZE.lessDur - arr - 400));
    return { smoke, r: r1, tt: arr, dim: 0, dust: 0 };
  }
  if (k < -120) return { smoke: 0, r: HAZE.r0, tt: t, dim: 0, dust: 0 };
  const smoke = HAZE.smoke * easeOut(seg(k, 0, 200)) * (1 - seg(t, arr + HAZE.hold, HAZE.dur - arr - HAZE.hold));
  const r = HAZE.r0 + (r1 - HAZE.r0) * easeOut(seg(k, 0, HAZE.grow));
  const dim = HAZE.dim * seg(k, 0, HAZE.dimIn) * (1 - seg(k, HAZE.dimIn + HAZE.dimHold, HAZE.dimOut));
  const dust = kind === "che" || kind === "pao" ? HAZE.dust * easeOut(seg(k, -120, 200)) * (1 - seg(k, 250, 750)) : 0;
  return { smoke, r, tt: t, dim, dust };
}

/** 吃子那团尘（纯函数）：k 从压实那一刻算。回 { smoke, r（格） }。 */
export function capHaze(k) {
  if (k < 0 || k >= HAZE.capDur) return { smoke: 0, r: HAZE.capR0 };
  return { smoke: HAZE.capSmoke * easeOut(seg(k, 0, 120)) * (1 - seg(k, 220, HAZE.capDur - 220)), r: HAZE.capR0 + (HAZE.capR1 - HAZE.capR0) * easeOut(seg(k, 0, 700)) };
}

/** 终局那层淡烟（纯函数）：t 从起大字算；之后跟着大字层一起化开（CSS），这里只管淡入。 */
export const endHaze = (t) => HAZE.end * easeOut(seg(t, 150, 450));

/** 确定性的「随机」：同一个种子同一串数。 */
function rng(seed) {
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
 * 灰烬（纯函数）：n 片（最多 ASH_MAX），seed 定样子；span 毫秒内都落完（从开始飘算）。每片：从烟里哪儿起（角度、离心多远）、
 * 多高（z，格）、晚多久起、飘多久、往外飘多快、左右摆多大多快、转多快、多大。
 */
/** @param {number} n @param {number} seed @param {number} [span] */
export function ashFlakes(n, seed, span = HAZE.dur) {
  const R = rng(seed * 7919 + 13);
  const out = [];
  for (let i = 0; i < Math.min(ASH_MAX, Math.max(0, n | 0)); i++) {
    const delay = R() * 320;
    out.push({
      th: R() * Math.PI * 2,
      rr: Math.sqrt(R()),
      z0: 0.25 + R() * 0.75,
      delay,
      life: Math.min(900 + R() * 700, Math.max(200, span - delay)),
      v: 0.2 + R() * 0.4,
      wob: 0.06 + R() * 0.12,
      wf: 1.5 + R() * 2.5,
      ph: R() * 6.283,
      spin: (R() - 0.5) * 4,
      rot: R() * 6.283,
      size: 0.05 + R() * 0.045,
      shape: [0.9 + R() * 0.5, 0.6 + R() * 0.4, 0.8 + R() * 0.5, 0.5 + R() * 0.4, 0.4 + R() * 0.3],
    });
  }
  return out;
}

/**
 * 一片灰烬在 u 毫秒（从这一下的灰烬开始飘算）时在哪（纯函数）：(x, y) 盘上的点（像素），z 离盘多高（格，落到盘上是 0），
 * rot 转了多少，a 多不透明；还没起、已经淡完回 null。cx、cy 烟心，step 格距，rad 烟的半径（格）。
 */
export function ashAt(f, u, { cx, cy, step, rad }) {
  const k = u - f.delay;
  if (k < 0 || k > f.life) return null;
  const p = k / f.life;
  const s = k / 1000;
  const d = (f.rr * rad * 0.85 + f.v * s) * step;
  const x = cx + Math.cos(f.th) * d * 1.25 + f.wob * step * Math.sin(f.wf * s * 6.283 + f.ph);
  const y = cy + Math.sin(f.th) * d * 0.85 + f.wob * 0.5 * step * Math.cos(f.wf * s * 6.283 + f.ph);
  const z = f.z0 * (1 - easeOut(p) * 0.85 - p * 0.15);
  const a = easeOut(seg(k, 0, 160)) * (1 - seg(p, 0.72, 0.28));
  return { x, y, z, rot: f.rot + f.spin * s, a };
}

/** 画几片灰烬：先画影子（按场景的光往外错开，离盘越高错得越远、越淡），再画片。 */
export function drawAsh(g, flakes, u, o, color) {
  const css = `rgb(${color.map((v) => Math.round(v * 255)).join(" ")})`;
  const pts = [];
  for (const f of flakes) {
    const q = ashAt(f, u, o);
    if (q && q.a > 0.003) pts.push([f, q]);
  }
  if (!pts.length) return 0;
  const flake = (f, q, x, y) => {
    const r = f.size * o.step * (1 + q.z * 0.35);
    const s = f.shape;
    g.save();
    g.translate(x, y);
    g.rotate(q.rot);
    g.beginPath();
    g.moveTo(-r * 1.4 * s[0], 0);
    g.lineTo(-r * 0.2, -r * 0.8 * s[1]);
    g.lineTo(r * 1.2 * s[2], -r * 0.35);
    g.lineTo(r * 0.6, r * 0.7 * s[3]);
    g.lineTo(-r * 0.5, r * 0.5 * s[4] + r * 0.2);
    g.closePath();
    g.fill();
    g.restore();
  };
  g.save();
  g.fillStyle = "rgb(0 0 0)";
  for (const [f, q] of pts) {
    const d = shadowDirAt(q.x, q.y) ?? [0.55, 0.83];
    const off = q.z * o.step * 0.35;
    g.globalAlpha = q.a * 0.22 * (1 - q.z * 0.5);
    flake(f, q, q.x + d[0] * off, q.y + d[1] * off);
  }
  g.fillStyle = css;
  for (const [f, q] of pts) {
    g.globalAlpha = q.a * (0.62 + 0.25 * (1 - q.z));
    flake(f, q, q.x, q.y);
  }
  g.restore();
  return pts.length;
}

/**
 * 收光的遮罩（每次将军建一张，每帧按浓淡贴）：盘上走子的那一块（box：格线外再出半格多，坐标字不压暗——playcheck 量过，
 * 压暗了底下那排纵线号对比度掉到 3:1 以下）是暗色、边软，将军那一条（攻来的子到将）和将那一圈挖空。
 */
function dimMask(W, H, S, K, step, color, dpr, box) {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(W * dpr));
  c.height = Math.max(1, Math.round(H * dpr));
  // 新建的画布，一定拿得到 2d
  const g = /** @type {CanvasRenderingContext2D} */ (c.getContext("2d"));
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = `rgb(${color.map((v) => Math.round(v * 255)).join(" ")})`;
  g.filter = `blur(${(step * 0.2).toFixed(1)}px)`;
  g.fillRect(box[0], box[1], box[2] - box[0], box[3] - box[1]);
  g.globalCompositeOperation = "destination-out";
  g.filter = `blur(${(step * 0.35).toFixed(1)}px)`;
  g.lineCap = "round";
  g.lineWidth = step * 0.95;
  g.strokeStyle = "#000";
  g.fillStyle = "#000";
  g.beginPath();
  g.moveTo(S.x, S.y);
  g.lineTo(K.x, K.y);
  g.stroke();
  g.beginPath();
  g.arc(K.x, K.y, step * 0.7, 0, Math.PI * 2);
  g.fill();
  return c;
}

/** 测试看：上一次将军、吃子起了什么（几片灰烬、收光没有、哪种烟）。 */
export const hazeLog = { checks: 0, caps: 0, endFrames: 0, lastAsh: 0, lastDim: false, lastDust: false, peakAsh: 0 };

/**
 * 将军的硝烟（checkMove 叫，和将军那一下同一刻起）：king 被将的那一格、from 攻来的那颗、kind 将军的种类。回句柄或 null（没起）。
 * 单起一下（tail：不算进 remaining，终局大字、她落子都不等它），整段 HAZE.dur（「少」HAZE.lessDur）。
 * @param {{ point(i: number): { x: number, y: number, step: number } }} A
 */
export function xqCheckHaze(A, { king, from, kind }) {
  const feel = feelNow();
  const m = motion();
  const sc = hazeScene();
  if (!feel || m === "off" || !sc) return null;
  const K = A.point(king);
  const S = A.point(from);
  const step = K.step;
  // 走子的那一块（象棋 9 × 10，格子号 0 … 89）：四角的格点往外各出 0.6 格
  const P0 = A.point(0);
  const P1 = A.point(89);
  const box = [Math.min(P0.x, P1.x) - step * 0.6, Math.min(P0.y, P1.y) - step * 0.6, Math.max(P0.x, P1.x) + step * 0.6, Math.max(P0.y, P1.y) + step * 0.6];
  const tint = hazeTint(sc.sky, sc.dark);
  const normal = m === "normal";
  const arr = arriveAt(kind, m);
  const flakes = normal ? ashFlakes(HAZE.ash, king + 1, HAZE.dur - arr) : [];
  const dust = normal && (kind === "che" || kind === "pao");
  let mask = null;
  let maskKey = "";
  hazeLog.checks++;
  hazeLog.lastAsh = flakes.length;
  hazeLog.lastDim = normal;
  hazeLog.lastDust = dust;
  hazeLog.peakAsh = 0;
  // 烟往将军那条线的反方向偏一点（往外卷），横着铺开（贴着将那一边的底线）
  let ux = K.x - S.x;
  let uy = K.y - S.y;
  const ul = Math.hypot(ux, uy) || 1;
  ux /= ul;
  uy /= ul;
  return feel.play({
    dur: normal ? HAZE.dur : HAZE.lessDur,
    tail: true,
    // 和将军那一下一起对时（见 checkMove）
    anchor: true,
    frame(c, t) {
      const h = checkHaze(t, kind, c.motion);
      const { W, H, g } = c;
      if (h.dim > 0.003) {
        const dpr = g.getTransform?.()?.a || 1;
        const key = `${W}|${H}|${dpr}`;
        if (key !== maskKey) {
          mask = dimMask(W, H, S, K, step, tint.dim, dpr, box);
          maskKey = key;
        }
        if (mask) {
          g.save();
          g.globalAlpha = h.dim;
          g.drawImage(mask, 0, 0, W, H);
          g.restore();
        }
      }
      if (h.dust > 0.003) drawSmoke(g, W, H, { mode: "streak", t: h.tt, from: [S.x, S.y], to: [K.x, K.y], width: step * 0.55, color: tint.dust.map((v) => v * 0.8), lit: tint.dust, alpha: h.dust, cx: K.x, cy: K.y, seed: 0.77 });
      if (h.smoke > 0.003) {
        const R = (step * h.r) / (H / 2);
        drawSmoke(g, W, H, { mode: "ground", t: h.tt, k: [R, 1.6, -ux * R * 0.45, uy * R * 0.45], color: tint.smoke, lit: tint.lit, alpha: h.smoke, cx: K.x, cy: K.y, seed: 0.41 + (king % 7) * 0.05 });
      }
      if (flakes.length) {
        const n = drawAsh(g, flakes, t - arr, { cx: K.x, cy: K.y, step, rad: h.r }, tint.ash);
        hazeLog.peakAsh = Math.max(hazeLog.peakAsh, n);
      }
    },
  });
}

/**
 * 吃子那团尘（xqCapture 用）：回一个零件 { draw(c, k) }（k 从压实那一刻算），没起回 null。
 * @param {{ x: number, y: number, step: number }} P 被吃那一格
 */
export function capHazePart(P, seed = 1) {
  const m = motion();
  const sc = hazeScene();
  if (m !== "normal" || !sc) return null;
  const tint = hazeTint(sc.sky, sc.dark);
  const flakes = ashFlakes(HAZE.capAsh, seed + 101, HAZE.capDur);
  hazeLog.caps++;
  hazeLog.lastAsh = flakes.length;
  return {
    draw(c, k) {
      const h = capHaze(k);
      if (h.smoke > 0.003) {
        const R = (P.step * h.r) / (c.H / 2);
        drawSmoke(c.g, c.W, c.H, { mode: "ground", t: k, k: [R, 1.3, 0, 0], color: tint.dust.map((v) => v * 0.75), lit: tint.dust, alpha: h.smoke, cx: P.x, cy: P.y, seed: 0.23 });
      }
      if (k >= 0) drawAsh(c.g, flakes, k, { cx: P.x, cy: P.y, step: P.step, rad: 0.9 }, tint.ash);
    },
  };
}

/**
 * 终局那层淡烟：画在大字层（c.big）已经画好的东西底下（destination-over），大字层化开时跟着一起化开。t 从起大字算。
 * 回 true 表示画了。
 */
export function drawEndHaze(c, t) {
  const sc = hazeScene();
  if (!sc || c.motion !== "normal" || !c.big) return false;
  const a = endHaze(t);
  if (a <= 0.003) return false;
  const tint = hazeTint(sc.sky, sc.dark);
  const g = c.big.g;
  g.save();
  g.globalCompositeOperation = "destination-over";
  drawSmoke(g, c.W, c.H, { mode: "ground", t, k: [0.62, 1.9, 0, 0], color: tint.smoke, lit: tint.lit, alpha: a, cx: c.W / 2, cy: c.H * 0.475, seed: 0.61 });
  g.restore();
  hazeLog.endFrames++;
  return true;
}
