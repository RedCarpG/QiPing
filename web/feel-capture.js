// @ts-check
// 吃子、提子（「E3」，设计 docs/board-games-feel.md §6 E3、§11.1「象棋吃子 · 震碎」、§11.5「围棋提子」；样子见 docs/board-games-ui.md「吃子」）。
//   象棋：吃的那颗落下压实那一下，被吃的木子顺木纹裂成几块（兵卒 4、士象 6、车马炮将 8，≤ 物理层上限 8），字跟着碎块走；
//         碎块带重力、旋转、落在棋盘上弹一下、滑一小段、淡掉。同时侧边栏「你吃的 / 她吃的」那一格里这颗子从淡到实、轻轻落进格子。
//         xqCapture() 回一个「吃子」零件，carryPiece / checkMove（走子、将军那一下）在自己的帧里画它（同一下，不另起），拖过去的单独起一下。
//   围棋：被提的子一颗接一颗被拿起来，划弧飘进侧边栏「提子」那一行吃子那一方的数（飞行层 #fly，盖住整个窗口），落进去数字加一；
//         一次提 ≥ 6 颗时先整块一起抬一下（有分量），再一串飘走，整段 ≤ 1.2 秒。goCapture() 和落子同时起，从落子停住那一刻开始。
//   那一格看不见（侧边栏收起、窄窗口抽屉没开、不在「对局」页）：退回原地——象棋照碎、碎完淡掉；围棋拿起来淡掉。侧边栏的数字照常加。
//  「L4」：象棋碎块落点再扬起一小团尘 + 几片灰烬（web/feel-haze.js 的 capHazePart；光影关、没走光照层、「少」时没有）。
//   「少」：象棋只淡出（不碎）、围棋拿起来淡出（不飘）；「关」：直接没了。复盘、看以前的局不播（board-view 不叫这里）；换一手的那一盘照播。
// 曲线、碎块的形状都是纯函数（同一个 t 结果一样）；碎块的运动走 web/feel-physics.js 的 simulate（每帧从 0 重算）。

import { motion } from "./motion.js";
import { LIMITS, simulate } from "./feel-physics.js";
import { feelNow } from "./feel-hand.js";
import { liftScale } from "./feel-light.js";
import { capHazePart } from "./feel-haze.js";
import { DUST, darkNow, drawGrains, dustLog, grains } from "./feel-dust.js";

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const easeOut = (t) => 1 - Math.pow(1 - clamp(t), 3);
const easeInOut = (t) => {
  const k = clamp(t);
  return k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
};

/** 确定性的「随机」：同一个种子同一串数。 */
export function rng(seed) {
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

// —— 象棋：木子震碎 ——

/** 象棋子的种类（web/xiangqi-rules.js：1 将 2 士 3 象 4 马 5 车 6 炮 7 兵；暗子 0）。 */
const XQ_TYPE = (p) => p & 7;

/**
 * 震碎的参数。大子（车马炮，还有将帅）碎得狠：8 块、崩得远、跳得高、整盘震 1.6；士象 6 块；兵卒 4 块、崩得近，整盘震 1。
 * strips：顺木纹先裂成几条；每条再横着断一次（块数 = strips × 2）。speed、up：往外崩、往上跳的速度（× 格距 / 秒）。
 */
export const SHATTER = Object.freeze({
  big: { strips: 4, speed: 4.4, up: 7.0, spin: 9, trem: 1.6 },
  mid: { strips: 3, speed: 3.5, up: 6.0, spin: 7, trem: 1.2 },
  small: { strips: 2, speed: 2.7, up: 5.0, spin: 5.5, trem: 1.0 },
  /** 落下压实以后先「咔」一下：碎纹出来、块还在原处（毫秒），再崩开。 */
  crack: 40,
  /** 碎块从压实那一刻起多久开始淡、多久淡完（毫秒）。 */
  fadeAt: 620,
  dur: 1000,
  /** 「少」：被吃的子淡出（不碎），从落下前 100 毫秒起 300 毫秒。 */
  lessAt: -100,
  lessDur: 300,
});

/** 侧边栏那一格里这颗子浮现：压实以后 delay 毫秒起，dur 毫秒里从淡到实、从上面一点轻轻落进格子。 */
export const SLOT_IN = Object.freeze({ delay: 120, dur: 420, rise: 7, scale: 1.25 });

/** 这颗子碎得多狠。 */
export function shatterKind(p) {
  const t = XQ_TYPE(p);
  if (t === 7) return "small";
  if (t === 2 || t === 3 || t === 0) return "mid";
  return "big";
}

/**
 * 碎块的形状（单位圆里，以子的圆心为原点；半径 1）和初速度。纯函数，seed 一样结果一样。
 * grain：木纹角度（弧度；不给按种子随机）。先顺木纹（angle 方向）裂成 strips 条，每条再横着断一次；裂口带一点毛刺（相邻两块共用同一条裂口）。
 * 回 [{ poly: [[x, y]…], cx, cy, vx, vy, vz, va }]（速度 × 格距 / 秒、转速 弧度 / 秒）；块数 ≤ LIMITS.shards。
 */
export function shardsOf(p, seed = 1, grain = null) {
  const kind = shatterKind(p);
  const S = SHATTER[kind];
  const R = rng(seed * 2654435761 + 17);
  const n = Math.min(S.strips, Math.floor(LIMITS.shards / 2));
  // 木纹方向：大致横着（−35° … 35°），每颗子不一样。子上真画了木纹：grain 是那颗子画的角度（web/feel-material.js 的
  // grainOf，跟着子走），裂口顺着看得见的纹；不给（单元测试、老的调用）照旧按种子随机一个
  const r0 = R();
  const ang = grain ?? (r0 - 0.5) * 1.2;
  const ca = Math.cos(ang);
  const sa = Math.sin(ang);
  // u：横过木纹，v：顺着木纹。裂成 n 条的边界 c0 = −1 … cn = 1
  const cut = [-1];
  for (let k = 1; k < n; k++) cut.push(-1 + (2 * k) / n + (R() - 0.5) * (0.5 / n));
  cut.push(1);
  // 裂口的毛刺：第 k 条边界 / 第 k 条横断口上，按位置给一个小偏移（相邻两块用同一个函数，拼得上）
  const jag = (line, t) => {
    const a = Math.sin(t * 11.3 + line * 3.7) * 0.5 + Math.sin(t * 23.9 + line * 1.3) * 0.3 + Math.sin(t * 41.1 + line * 5.1) * 0.2;
    return a * 0.045;
  };
  const rim = (u) => Math.sqrt(Math.max(0, 1 - u * u));
  const M = 6;
  const out = [];
  for (let k = 0; k < n; k++) {
    const a = cut[k];
    const b = cut[k + 1];
    const mid = (a + b) / 2;
    const cv = (R() - 0.5) * 0.7 * rim(mid);
    const cutAt = (u) => cv + jag(100 + k, u);
    const edgeA = (v) => (k === 0 ? a : a + jag(k, v));
    const edgeB = (v) => (k === n - 1 ? b : b + jag(k + 1, v));
    for (const top of [true, false]) {
      const pts = [];
      // 横断口：从 a 到 b
      for (let j = 0; j <= M; j++) {
        const u = a + ((b - a) * j) / M;
        pts.push([u, cutAt(u)]);
      }
      // 右边（b）：从断口到圆边
      const vb0 = cutAt(b);
      const vb1 = top ? rim(b) : -rim(b);
      for (let j = 1; j < M; j++) {
        const v = vb0 + ((vb1 - vb0) * j) / M;
        pts.push([edgeB(v), v]);
      }
      // 圆边：从 b 回到 a
      for (let j = 0; j <= M; j++) {
        const u = b + ((a - b) * j) / M;
        pts.push([u, top ? rim(u) : -rim(u)]);
      }
      // 左边（a）：从圆边回到断口
      const va0 = top ? rim(a) : -rim(a);
      const va1 = cutAt(a);
      for (let j = 1; j < M; j++) {
        const v = va0 + ((va1 - va0) * j) / M;
        pts.push([edgeA(v), v]);
      }
      // 出了圆的点按回圆上；转到棋盘方向（v 是木纹方向）
      const poly = pts.map(([u, v]) => {
        const l = Math.hypot(u, v);
        if (l > 1) {
          u /= l;
          v /= l;
        }
        return [u * -sa + v * ca, u * ca + v * sa];
      });
      let cx = 0;
      let cy = 0;
      for (const [x, y] of poly) {
        cx += x;
        cy += y;
      }
      cx /= poly.length;
      cy /= poly.length;
      const d = Math.hypot(cx, cy) || 1;
      const sp = S.speed * (0.75 + 0.5 * R());
      out.push({
        poly,
        cx,
        cy,
        vx: (cx / d) * sp + (R() - 0.5) * 0.8,
        vy: (cy / d) * sp + (R() - 0.5) * 0.8,
        vz: S.up * (0.7 + 0.5 * R()),
        va: (R() < 0.5 ? -1 : 1) * S.spin * (0.5 + 0.6 * R()),
      });
    }
  }
  return out.slice(0, LIMITS.shards);
}

/**
 * 碎块在压实以后 k 毫秒时在哪（像素，以子的圆心为原点）：simulate 每次从 0 重算（确定性）。
 * step：格距（速度按它放大：大棋盘崩得远一点，看起来一样）。回 [{ x, y, z, a, alpha }]。
 */
export function shatterAt(shards, k, step, r) {
  const scale = step;
  const t = Math.max(0, k - SHATTER.crack);
  const bodies = shards.map((s) => ({ x: s.cx * r, y: s.cy * r, z: 0, vx: s.vx * scale, vy: s.vy * scale, vz: s.vz * scale, a: 0, va: s.va }));
  const now = k <= SHATTER.crack ? bodies.map((b) => ({ ...b, rest: false })) : simulate(bodies, t);
  const alpha = 1 - clamp((k - SHATTER.fadeAt) / (SHATTER.dur - SHATTER.fadeAt));
  // 「咔」那一下：块还在原处，只往外让开一点点（裂缝看得见）
  const open = k <= SHATTER.crack ? 0.04 * r * (k / SHATTER.crack) : 0;
  return now.map((b, i) => {
    const s = shards[i];
    const d = Math.hypot(s.cx, s.cy) || 1;
    return { x: b.x + (s.cx / d) * open, y: b.y + (s.cy / d) * open, z: b.z, a: b.a, alpha };
  });
}

/** 一块碎块的轮廓（像素，以子的圆心为原点）。 */
function polyPath(g, poly, r) {
  g.beginPath();
  poly.forEach(([x, y], j) => (j ? g.lineTo(x * r, y * r) : g.moveTo(x * r, y * r)));
  g.closePath();
}

/** 把这颗子画成一张小图（字、圈、木面都在上面），碎块从这张图上剪。没有 document（单元测试）回 null。 */
/** @param {number | null} [grain] @param {[number, number] | null} [at] */
function spriteOf(A, piece, r, dpr, grain = null, at = null) {
  if (typeof document === "undefined") return null;
  const side = Math.ceil(r * 2.6);
  const cv = document.createElement("canvas");
  cv.width = Math.ceil(side * dpr);
  cv.height = Math.ceil(side * dpr);
  const sg = cv.getContext("2d");
  if (!sg) return null;
  sg.setTransform(dpr, 0, 0, dpr, 0, 0);
  // at：这颗子在棋盘上的那一点（光照层开着时按那一点的光画）
  A.draw(sg, side / 2, side / 2, piece, { h: 0, shadow: false, grain, at });
  return { cv, side };
}

/** 最近一次象棋吃子用的子、种子、木纹角度（页面测试、截图对「裂口顺着子上画的纹」用）。 */
/** @type {{ cell: number, piece: number, seed: number, grain: number | null } | null} */
export let lastCapture = null;

/**
 * 象棋吃子的零件：cell 被吃的那一格、piece 被吃的子、by 谁吃的（you / her，侧边栏哪一格）、seed（同一步同一个样子）。
 * 走子、将军那一下在自己的帧里叫 draw(c, t, impact)（impact：吃的那颗压实的时刻）、播完叫 done()；dur(impact) 是这一下至少要多长。
 * 「关」或没有效果层回 null（被吃的子直接没了）。
 * @param {{ point(i: number): { x: number, y: number, step: number }, draw(g: any, x: number, y: number, v: number, o: object): void,
 *   wood?(): string, edge?(): string, shadow?(): string }} A
 */
export function xqCapture(A, { cell, piece, by = "you", seed = 1, grain = null }) {
  const feel = feelNow();
  const m = motion();
  if (!feel || m === "off" || !piece) return null;
  lastCapture = { cell, piece, seed, grain };
  const P = A.point(cell);
  const r = P.step * 0.44;
  const shards = m === "normal" ? shardsOf(piece, seed, grain) : [];
  const S = SHATTER[shatterKind(piece)];
  // 吃子那一下桌上棋盒里那一格可能还没摆出来（main.js 在吃子动画开始以后才放 .capnew），每一帧没找到就再找一次
  let slot = slotTarget(`xq-${by}`);
  let sprite = null;
  let painted = false;
  const paint = (el, k) => {
    // 侧边栏那一格里新进来的那颗：从淡到实、从上面一点落进格子（「少」只淡入）
    const one = el.querySelector?.("[data-cap-new]");
    if (!one) return;
    const q = easeOut((k - SLOT_IN.delay) / SLOT_IN.dur);
    if (q >= 1) {
      one.style.opacity = "";
      one.style.transform = "";
      return;
    }
    one.style.opacity = String(q);
    one.style.transform = m === "normal" ? `translateY(${(-(1 - q) * SLOT_IN.rise).toFixed(2)}px) scale(${(1 + (SLOT_IN.scale - 1) * (1 - q)).toFixed(3)})` : "";
  };
  let impactAt = 0;
  let nowK = -1;
  const dust = capHazePart(P, seed);
  // 粒子：震碎时崩出的木屑（细长、转着，落回盘上淡掉；碎块 ≤ 8 块以外的「碎末」），压实 crack 毫秒以后起
  const chips = m === "normal" ? grains(DUST.xqCap, seed * 13 + cell, { room: SHATTER.dur - SHATTER.crack }) : [];
  if (chips.length) dustLog.bursts++;
  const dark = chips.length ? darkNow() : false;
  const painter = { key: `xq-${by}`, paint: (el) => paint(el, nowK) };
  if (slot) setPainter(painter);
  const findSlot = () => {
    if (slot) return;
    slot = slotTarget(`xq-${by}`);
    if (slot) setPainter(painter);
  };
  return {
    trem: S.trem,
    /** 这一下至少要多长（毫秒）。 */
    dur: (impact) => impact + (m === "normal" ? SHATTER.dur : Math.max(SLOT_IN.delay + SLOT_IN.dur, SHATTER.lessAt + SHATTER.lessDur)),
    /** 画（在吃的那颗底下画）：impact 前是完好的子，压实以后碎开。 */
    draw(c, t, impact) {
      impactAt = impact;
      const k = t - impact;
      nowK = k;
      const g = c.g;
      findSlot();
      if (slot) {
        const el = slot.el();
        if (el) paint(el, k);
        painted = true;
      }
      if (m !== "normal") {
        // 少：落下前一点起淡出（不碎）
        const q = clamp((k - SHATTER.lessAt) / SHATTER.lessDur);
        if (q < 1) A.draw(g, P.x, P.y, piece, { alpha: 1 - easeOut(q), scale: 1 - 0.2 * easeOut(q), grain });
        return;
      }
      if (k < 0) {
        A.draw(g, P.x, P.y, piece, { h: 0, grain });
        return;
      }
      if (k >= SHATTER.dur) return;
      if (!sprite) sprite = spriteOf(A, piece, r, g.getTransform?.()?.a || 1, grain, [P.x, P.y]);
      const st = shatterAt(shards, k, P.step, r);
      const wood = A.wood?.() || "#a8865a";
      const edge = A.edge?.() || "rgb(60 45 30 / 0.55)";
      const shade = A.shadow?.() || "rgb(60 45 30 / 0.35)";
      // 影子先画（都在碎块底下），再按高低画碎块（低的先画）
      const order = st.map((b, i) => i).sort((i, j) => st[i].z - st[j].z);
      for (const i of order) {
        const b = st[i];
        const s = shards[i];
        const h = b.z / r;
        g.save();
        g.globalAlpha = b.alpha * clamp(0.55 / (1 + 0.6 * h));
        g.fillStyle = shade;
        g.translate(P.x + b.x + 0.5 * b.z, P.y + b.y + 0.75 * b.z + r * 0.06);
        g.rotate(b.a);
        g.translate(-s.cx * r, -s.cy * r);
        polyPath(g, s.poly, r);
        g.fill();
        g.restore();
      }
      for (const i of order) {
        const b = st[i];
        const s = shards[i];
        const h = b.z / r;
        const sc = liftScale(h * 0.6);
        g.save();
        g.globalAlpha = b.alpha;
        g.translate(P.x + b.x, P.y + b.y);
        g.rotate(b.a);
        g.scale(sc, sc);
        g.translate(-s.cx * r, -s.cy * r);
        // 木头的厚度：往下错一点的木色（碎块翻起来时看得见断面）
        g.save();
        g.translate(0, r * 0.07);
        g.fillStyle = wood;
        polyPath(g, s.poly, r);
        g.fill();
        g.restore();
        polyPath(g, s.poly, r);
        g.save();
        g.clip();
        if (sprite) g.drawImage(sprite.cv, -sprite.side / 2, -sprite.side / 2, sprite.side, sprite.side);
        else {
          g.fillStyle = wood;
          g.fill();
        }
        g.restore();
        // 裂口：一道细的深色
        g.strokeStyle = edge;
        g.lineWidth = Math.max(0.6, r * 0.03);
        polyPath(g, s.poly, r);
        g.stroke();
        g.restore();
      }
      // 木屑（碎块上面：崩得高的先看得见）
      if (chips.length) drawGrains(c, chips, k - SHATTER.crack, { cx: P.x, cy: P.y, step: P.step, kind: "chip", dark });
      // 碎块落点扬起的一小团尘 + 几片灰烬（盖在碎块上，吃的那颗还在上面）
      dust?.draw(c, k);
    },
    done() {
      clearPainter(painter);
      if (!painted || !slot) return;
      const el = slot.el();
      if (el) paint(el, Infinity);
      void impactAt;
    },
  };
}

/**
 * 拖过去吃的（拖着的子已经在手上，放下就压实）：单独起一下，压实就是现在。回 true 表示播了。
 */
export function xqCaptureAlone(A, o) {
  const feel = feelNow();
  const cap = xqCapture(A, o);
  if (!feel || !cap) return false;
  let off = false;
  const handle = feel.play({
    dur: cap.dur(0),
    lead: true,
    frame(c, t) {
      cap.draw(c, t, 0);
      c.tremble(0, cap.trem, 180);
    },
    done() {
      if (off) return;
      off = true;
      cap.done();
    },
  });
  if (A.drops) {
    while (A.drops.length >= 2) A.drops.shift()?.end();
    A.drops.push(handle);
  }
  return true;
}

// —— 围棋：飘出 ——

/** 飘出的节奏。lift：拿起来；fly：飘到侧边栏；lead：一大块（≥ big 颗）先整块一起抬一下；max：整段（从开始到最后一颗落进去）不超过。 */
export const FLOAT = Object.freeze({ lift: 100, fly: 420, land: 90, gap: 70, big: 6, lead: 180, leadH: 0.5, max: 1100, h: 1.5, arc: 0.14, end: 0.36 });
/** 看不见那一格、「少」：拿起来淡掉。 */
export const FADE = Object.freeze({ gap: 40, dur: 300, h: 0.7, hLess: 0.35, max: 600 });

/** 一次提 n 颗：每颗隔多久起（毫秒）、先整块抬多久。整段 ≤ FLOAT.max。 */
export function floatPlan(n) {
  const lead = n >= FLOAT.big ? FLOAT.lead : 0;
  const per = FLOAT.lift + FLOAT.fly;
  const room = FLOAT.max - lead - per;
  const gap = n > 1 ? Math.min(FLOAT.gap, room / (n - 1)) : 0;
  return { lead, gap, total: lead + gap * Math.max(0, n - 1) + per };
}

/**
 * 第 i 颗（共 n 颗）在 t 毫秒时：phase（"wait" 还在盘上 / "lift" / "fly" / "in" 落进去了）、h 高度、k 飘到哪（0 盘上 … 1 那一格）、
 * scale 大小、alpha。
 */
export function floatPose(t, i, n) {
  const p = floatPlan(n);
  const t0 = p.lead + i * p.gap;
  let pre = 0;
  if (p.lead) {
    // 一大块：先整块一起抬一下（0 → leadH），屏一下
    pre = FLOAT.leadH * easeOut(t / (p.lead * 0.7));
  }
  if (t < t0) return { phase: "wait", h: pre, k: 0, scale: 1, alpha: 1 };
  const a = t - t0;
  if (a < FLOAT.lift) {
    const q = easeOut(a / FLOAT.lift);
    return { phase: "lift", h: pre + (FLOAT.h - pre) * q, k: 0, scale: 1, alpha: 1 };
  }
  const b = a - FLOAT.lift;
  if (b < FLOAT.fly) {
    const q = easeInOut(b / FLOAT.fly);
    const alpha = 1 - clamp((b - (FLOAT.fly - FLOAT.land)) / FLOAT.land) * 0.85;
    return { phase: "fly", h: FLOAT.h * (1 - 0.6 * q), k: q, scale: 1 - (1 - FLOAT.end) * q, alpha };
  }
  return { phase: "in", h: 0, k: 1, scale: FLOAT.end, alpha: 0 };
}

/** 拿起来淡掉（看不见那一格、「少」）：第 i 颗。 */
export function fadePose(t, i, n, less = false) {
  const gap = n > 1 ? Math.min(FADE.gap, (FADE.max - FADE.dur) / (n - 1)) : 0;
  const a = t - i * gap;
  if (a < 0) return { h: 0, alpha: 1 };
  const q = clamp(a / FADE.dur);
  return { h: (less ? FADE.hLess : FADE.h) * easeOut(q), alpha: 1 - easeInOut(q) };
}

/** 弧线：从 (x0, y0) 到 (x1, y1)，中间往上拱 arc × 距离。 */
function arcAt(x0, y0, x1, y1, k) {
  const d = Math.hypot(x1 - x0, y1 - y0);
  const mx = (x0 + x1) / 2;
  // 往上拱，但别拱出窗口（棋盘最上一排飞向侧边栏时）
  const my = Math.max(Math.min(y0, y1) * 0.5, (y0 + y1) / 2 - d * FLOAT.arc);
  const u = 1 - k;
  return [u * u * x0 + 2 * u * k * mx + k * k * x1, u * u * y0 + 2 * u * k * my + k * k * y1];
}

/**
 * 围棋提子：cells 被提的子（格子号）、color 它们的颜色、by 谁提的（侧边栏那一行吃子那一方的数：go-1 黑 / go-2 白）、
 * at 从什么时候开始（落子停住那一刻，毫秒）、from 落下的那颗（先提离它近的）、count 提完以后那一方一共提了几颗。
 * 回 true 表示播了。
 * @param {{ point(i: number): { x: number, y: number, step: number }, draw(g: any, x: number, y: number, v: number, o: object): void,
 *   size: number, drops?: any[] }} A
 */
export function goCapture(A, { cells, color, slot: slotKey, at = 0, from = -1, count = null }) {
  const feel = feelNow();
  const m = motion();
  if (!feel || m === "off" || !cells?.length) return false;
  const n = cells.length;
  const F = from >= 0 ? A.point(from) : null;
  const pts = cells.map((i) => ({ i, ...A.point(i) }));
  if (F) pts.sort((a, b) => Math.hypot(a.x - F.x, a.y - F.y) - Math.hypot(b.x - F.x, b.y - F.y) || a.i - b.i);
  const slot = m === "normal" ? slotTarget(slotKey) : null;
  // 还没提过子时「提 0」藏着（main.js 的 .capmark.zero，字透明、位置在）：第一颗飘进去时露出来
  slot?.el()?.closest(".zero")?.classList.remove("zero");
  const fly = !!slot;
  const plan = floatPlan(n);
  const dur = at + (fly ? plan.total : FADE.max);
  let nowT = 0;
  // 数字：一颗落进去加一（count 是提完的数）
  const shown = () => {
    if (count === null) return null;
    let landed = 0;
    for (let k = 0; k < n; k++) if (floatPose(nowT - at, k, n).phase === "in") landed++;
    return count - (n - landed);
  };
  const paint = (el) => {
    const v = shown();
    if (v === null) return;
    el.textContent = String(v);
    // 刚落进去那一下数字轻轻一跳
    let bump = 0;
    for (let k = 0; k < n; k++) {
      const p = floatPose(nowT - at, k, n);
      if (p.phase === "fly" && p.k > 0.85) bump = Math.max(bump, (p.k - 0.85) / 0.15);
    }
    el.style.display = "inline-block";
    el.style.transform = bump > 0 ? `scale(${(1 + 0.18 * Math.sin(Math.PI * bump)).toFixed(3)})` : "";
  };
  const painter = { key: slotKey, paint };
  if (fly) setPainter(painter);
  let target = null;
  let off = false;
  // 粒子：每颗被拿起来时，子底落下两三粒木粉（只在飘进侧边栏那一路；提得多时总数封顶 DUST.goCapMax）
  const per = fly ? Math.max(1, Math.min(DUST.goCap.n, Math.floor(DUST.goCapMax / n))) : 0;
  const puffs = fly ? pts.map((P, k) => {
    const t0 = plan.lead + k * plan.gap;
    return { P, t0, list: k * per < DUST.goCapMax ? grains(DUST.goCap, P.i * 5 + 3, { n: per, room: plan.total - t0 }) : [] };
  }) : [];
  if (puffs.length) dustLog.bursts++;
  const dark = puffs.length ? darkNow() : false;
  const handle = feel.play({
    dur,
    frame(c, t) {
      nowT = t;
      const g = c.g;
      const u = t - at;
      if (!fly) {
        for (let k = 0; k < n; k++) {
          const p = fadePose(u, k, n, m !== "normal");
          if (p.alpha > 0.003) A.draw(g, pts[k].x, pts[k].y, color, { h: p.h, alpha: p.alpha });
        }
        return;
      }
      const el = slot.el();
      if (el) paint(el);
      const fl = c.fly;
      // 那一格在哪：开始时量一次（每帧量要往上走一遍祖先的样式，贵）
      if (!target) {
        const r = slot.rect();
        target = r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : { x: 0, y: 0, none: true };
      }
      for (const f of puffs) if (f.list.length && u >= f.t0) drawGrains(c, f.list, u - f.t0, { cx: f.P.x, cy: f.P.y, step: f.P.step, kind: "wood", dark });
      // 还没飘的、拿起来的画在棋盘上（效果层），飘着的画在飞行层（盖住整个窗口，飞得出棋盘）
      for (let k = n - 1; k >= 0; k--) {
        const p = floatPose(u, k, n);
        const P = pts[k];
        if (p.phase === "in") continue;
        if (p.phase !== "fly" || !fl || target.none) {
          A.draw(g, P.x, P.y, color, { h: p.h });
          continue;
        }
        const [x, y] = arcAt(fl.x0 + P.x, fl.y0 + P.y, target.x, target.y, p.k);
        A.draw(fl.g, x, y, color, { h: p.h, scale: p.scale, alpha: p.alpha, at: [P.x, P.y] });
      }
    },
    done() {
      if (off) return;
      off = true;
      nowT = Infinity;
      clearPainter(painter);
      const el = slot?.el();
      if (el && count !== null) {
        el.textContent = String(count);
        el.style.transform = "";
      }
    },
  });
  if (A.drops) {
    while (A.drops.length >= 2) A.drops.shift()?.end();
    A.drops.push(handle);
  }
  return true;
}

// —— 侧边栏那一格 ——

/**
 * 侧边栏那一格（`[data-cap-slot="<key>"]`，xiangqi-play / go-play 画侧边栏时标上）：找得到又看得见才回 { el(), rect() }。
 * 看不见：侧边栏收起（display: none）、窄窗口抽屉没开（visibility: hidden）、不在「对局」页、滚出去了、在窗口外。
 */
export function slotTarget(key) {
  if (typeof document === "undefined" || !key) return null;
  const find = () => document.querySelector(`[data-cap-slot="${key}"]`);
  const el = find();
  if (!el || !rectOf(el)) return null;
  return { el: find, rect: () => rectOf(find()) };
}

/** 看得见的话回它在窗口里的位置，不然 null。 */
export function rectOf(el) {
  if (!el || !el.isConnected) return null;
  if (typeof el.checkVisibility === "function" && !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return null;
  const r = el.getBoundingClientRect();
  if (r.width < 1 || r.height < 1) return null;
  const W = window.innerWidth;
  const H = window.innerHeight;
  if (r.right <= 0 || r.bottom <= 0 || r.left >= W || r.top >= H) return null;
  // 在会滚的那一栏里滚出去了也算看不见
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const s = getComputedStyle(p);
    if (!/(auto|scroll|hidden)/.test(s.overflowX + s.overflowY)) continue;
    const q = p.getBoundingClientRect();
    if (r.bottom <= q.top || r.top >= q.bottom || r.right <= q.left || r.left >= q.right) return null;
  }
  return r;
}

/** 正在动的那一格（一次只有一下在动这一格：新的盖掉旧的）。侧边栏重画时（renderPanel）叫 paintSlot，接着动、不闪。 */
const painters = new Map();
function setPainter(p) {
  painters.set(p.key, p);
}
function clearPainter(p) {
  if (painters.get(p.key) === p) painters.delete(p.key);
}
/** 侧边栏画完那一格以后叫一下：正在动就照现在的样子画上（不然重画那一下会闪成最后的样子）。 */
export function paintSlot(el) {
  const key = el?.dataset?.capSlot;
  const p = key && painters.get(key);
  if (p) p.paint(el);
}
