// @ts-check
// 关键时刻（「E5」，设计 docs/board-games-feel.md §6 E5、§10.3、§10.4、§11.5；样子见 docs/board-games-ui.md「关键时刻」）。
// 三个 board-view 从这里起效果（曲线和挑子在 web/feel-moments.js），画在效果层（web/feel.js 的 #fx）上；adapter 同 web/feel-hand.js：
//   keyDrop     五子棋赢的那一手：举高、屏气、拍下、四周的子被震起来、整盘一颤，再从头到尾「敲」一遍，停在五个点上。lead：终局大字等它播完。
//   checkMove   象棋将军（替掉这一步的 carryPiece）：车弦震（弦是朱红的）、马踏蹄、炮隔山打牛、兵顶一下；共同的将一跳一颤、将底下洇开一团朱晕、
//               四周的子被推开再弹回、整盘一震。drawBloom：被将着的时候棋盘也画那一层淡朱晕（xiangqi-board-view 叫）。
//              「L4」：同一刻另起硝烟（web/feel-haze.js 的 xqCheckHaze：烟、一溜尘、灰烬、收光；单起一下的尾巴）。
//   blockFocus  指点局大错被拦：只亮你那颗（悬停那一颗，本来就在效果层上）、她要紧的三颗（轻轻抬起）、她能连的两点；棋盘那一层糊开变淡，0.4 秒后慢慢回清。
//   goodMark    好棋：子落定那一刻起，石青圆相圈住，「好棋」两个字弹出来、往上漂、淡掉。drawGood：复盘里静态画（board-view 叫）。
// 没有效果层或动效「关」时不播（棋盘直接画最后的样子）；「少」：不弹不浮不震不推——敲、震、推、跳都没有，好棋的字直接在、照样淡掉，被拦只变淡不模糊。

import { motion } from "./motion.js";
import { LIMITS } from "./feel-physics.js";
import { feelNow } from "./feel-hand.js";
import { xqCheckHaze } from "./feel-haze.js";
import { checkMarkDur, drawCheckMark } from "./feel-end.js";
import {
  BLOCK,
  CHECK,
  CHECK_DUR,
  CHECK_LESS,
  GOOD,
  KEY,
  arriveAt,
  bloomAt,
  checkCarry,
  dofK,
  dotA,
  goodRing,
  goodText,
  keyLift,
  keyPose,
  kingHit,
  knockH,
  knockOrder,
  plateStyle,
  pushed,
  quakeH,
  screenH,
  seg,
  stringA,
  stringOff,
} from "./feel-moments.js";

const BRUSH = '"BG Brush", "STKaiti", "KaiTi", serif';

/** 正在播的关键时刻：最多留两下（§4.2），第三下来了先把最早的跳到最后。 */
function admit(list, handle) {
  if (!list) return;
  while (list.length >= 2) list.shift()?.end();
  list.push(handle);
}

/** 连五的一点（和 board-view 静态画的一样：底下一圈纸色，你的朱点、她的墨点）。 */
export function drawDot(g, x, y, step, ink, under, a = 1) {
  if (a <= 0.003) return;
  const r = Math.max(2.4, step * 0.12);
  g.save();
  g.globalAlpha = a;
  g.fillStyle = under;
  g.beginPath();
  g.arc(x, y, r + Math.max(1, step * 0.04), 0, Math.PI * 2);
  g.fill();
  g.fillStyle = ink;
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

/**
 * 关键一手 +「敲」（五子棋，赢的那一手）。line：连成的五颗；lineBy：谁连的（点的颜色）。回 true 表示播了。
 * @param {{ point(i: number): { x: number, y: number, step: number }, draw(g: any, x: number, y: number, v: number, o: object): void,
 *   lift(cells: number[], on: boolean): void, cells(): ArrayLike<number>, size: number, drops: any[] }} A
 */
export function keyDrop(A, { cell, color, by = "you", line, lineBy = "you" }) {
  const feel = feelNow();
  const m = motion();
  if (!feel || m === "off" || !line?.includes(cell)) return false;
  const order = knockOrder(line, cell);
  const P = A.point(cell);
  const board = A.cells();
  const near = [];
  if (m === "normal") {
    for (let i = 0; i < board.length; i++) {
      const v = board[i];
      if (!v || v === 3 || line.includes(i)) continue;
      const Q = A.point(i);
      const d = Math.hypot(Q.x - P.x, Q.y - P.y) / P.step;
      if (d < KEY.R) near.push({ i, v, d });
    }
    near.sort((a, b) => a.d - b.d).splice(LIMITS.pushed);
  }
  const lifted = [...line, ...near.map((n) => n.i)];
  const dir = by === "her" ? -1 : 1;
  A.lift(lifted, true);
  let off = false;
  const handle = feel.play({
    dur: m === "normal" ? KEY.dur : KEY.lessDur,
    lead: true,
    frame(c, t) {
      const L = c.motion !== "normal";
      const step = P.step;
      for (const n of near) {
        const Q = A.point(n.i);
        A.draw(c.g, Q.x, Q.y, n.v, { h: quakeH(t, n.d) });
      }
      const ink = lineBy === "her" ? c.colors.text : c.colors.vermilion;
      order.forEach((i, k) => {
        const Q = A.point(i);
        if (i === cell && t < KEY.knock - 80 && !L) {
          const p = keyPose(t, { dir });
          A.draw(c.g, Q.x, Q.y + p.dy * step, color, { h: p.h, squash: p.squash });
        } else if (i === cell && L) {
          const p = keyPose(t, { dir, motion: c.motion });
          A.draw(c.g, Q.x, Q.y + p.dy * step, color, { h: p.h, squash: p.squash });
        } else {
          const d = Math.hypot(Q.x - P.x, Q.y - P.y) / step;
          const h = L ? 0 : Math.max(i === cell ? 0 : quakeH(t, d), knockH(t, k));
          A.draw(c.g, Q.x, Q.y, color, { h });
        }
        drawDot(c.g, Q.x, Q.y, step, ink, c.colors.winUnder, dotA(t, k, c.motion));
      });
      c.tremble(KEY.impact, 3, 260);
    },
    done() {
      if (off) return;
      off = true;
      A.lift(lifted, false);
    },
  });
  admit(A.drops, handle);
  return true;
}

/**
 * 象棋将军（替掉这一步的 carryPiece）：from → to 走的那颗，king 被将的那颗（格子号）；check 是 checkKind() 的结果。回 true 表示播了。
 * @param {{ point(i: number): { x: number, y: number, step: number }, draw(g: any, x: number, y: number, v: number, o: object): void,
 *   lift(cells: number[], on: boolean): void, cells(): ArrayLike<number>, drops: any[], grid?: () => string, check?: () => string }} A
 * @param {{ from: number, to: number, piece: number, king: number, check: { kind: import("./feel-moments.js").CheckKindName, from: number, screen?: number, mover: boolean },
 *   h0?: number, cap?: import("./feel-capture.js").CapPart | null, mark?: boolean }} o
 *   mark：棋盘正中起一个朱色的大「将」（web/feel-end.js 的 drawCheckMark；象棋对弈、指点里、不是将死的那一步才给）
 */
export function checkMove(A, { from, to, piece, king, check, h0 = 0, cap = null, mark = false }) {
  const feel = feelNow();
  const m = motion();
  if (!feel || m === "off" || !check) return false;
  const kind = check.kind;
  // 走的那颗不是将军的（闪将）：它照平常走（车的走法），力从将军的那颗来
  const moveKind = check.mover ? kind : "che";
  const F = A.point(from);
  const T = A.point(to);
  const K = A.point(king);
  const S = A.point(check.from);
  const board = A.cells();
  const kp = board[king];
  const scr = kind === "pao" ? (check.screen ?? -1) : -1;
  const R = CHECK[kind].force.R;
  const others = [];
  if (m === "normal") {
    for (let s = 0; s < board.length; s++) {
      if (!board[s] || s === to || s === king || s === scr) continue;
      const Q = A.point(s);
      const d = Math.hypot(Q.x - K.x, Q.y - K.y) / K.step;
      if (d < R) others.push({ s, p: board[s], d, ox: (Q.x - K.x) / (d * K.step || 1), oy: (Q.y - K.y) / (d * K.step || 1) });
    }
    others.sort((a, b) => a.d - b.d).splice(LIMITS.pushed);
  }
  let ux = K.x - S.x;
  let uy = K.y - S.y;
  const ul = Math.hypot(ux, uy) || 1;
  ux /= ul;
  uy /= ul;
  const lifted = [to, king, ...(scr >= 0 ? [scr] : []), ...others.map((o) => o.s)];
  A.lift(lifted, true);
  const sp = screenH;
  let off = false;
  // 吃子同时将军：被吃的子压实那一下碎开（力打到将身上之前，碎和将军是同一下里的两样，不各播各的）
  const IMP0 = checkCarry(0, moveKind, m).impact;
  const handle = feel.play({
    dur: Math.max(m === "normal" ? CHECK_DUR : CHECK_LESS, cap ? cap.dur(IMP0) : 0, mark ? (m === "normal" ? arriveAt(kind, m) : 0) + checkMarkDur(m) : 0),
    lead: true,
    // 将军要把将和附近二三十颗子拿到效果层上，起了以后棋盘重画、光照层算光常常卡一下：从露面那一帧算起
    anchor: true,
    frame(c, t) {
      const step = K.step;
      const mo = c.motion;
      const p = checkCarry(t, moveKind, mo);
      const IMP = p.impact;
      if (cap) cap.draw(c, t, IMP);
      const ARR = arriveAt(kind, mo);
      if (mark) drawCheckMark(c, t, ARR);
      const red = A.check?.() || c.colors.vermilion;
      // 朱晕：将底下的纸洇开一团淡朱，压在效果层上所有子的底下；播完退到 BLOOM.rest，棋盘接着画
      const kh = kingHit(t, kind, ux, uy, mo);
      const bl = bloomAt(t, ARR, mo === "normal" ? CHECK_DUR : CHECK_LESS, mo);
      drawBloom(c.g, K.x + kh.dx * step, K.y + kh.dy * step, step, red, bl.a, bl.r);
      // 车：车和将之间那条格线像被拨的琴弦，抖起来是朱红的（带一道淡的残影；静着的那条在棋盘上）
      if (kind === "che" && mo === "normal") {
        const k = t - IMP;
        const a = stringA(k);
        if (a > 0) {
          const g = c.g;
          const col = red;
          const N = 48;
          const vx = K.x - S.x;
          const vy = K.y - S.y;
          const nx = -uy;
          const ny = ux;
          for (const [ph, al] of [[0, 0.9], [Math.PI * 0.85, 0.35]]) {
            g.save();
            g.strokeStyle = col;
            g.globalAlpha = al * a;
            g.lineWidth = Math.max(1.2, step * 0.045);
            g.beginPath();
            for (let j = 0; j <= N; j++) {
              const s = j / N;
              const o = stringOff(s, k, ph) * step;
              const x = S.x + vx * s + nx * o;
              const y = S.y + vy * s + ny * o;
              if (j) g.lineTo(x, y);
              else g.moveTo(x, y);
            }
            g.stroke();
            g.restore();
          }
        }
      }
      // 被冲开的、炮架、将都按原来那一格的光（at）：只挪开几像素，光差不了多少；按挪到的地方取，每挪 6 像素光照层就得现算一张小图
      for (const o of others) {
        const Q = A.point(o.s);
        const q = pushed(t, kind, o.d, o.ox, o.oy, mo);
        A.draw(c.g, Q.x + q.dx * step, Q.y + q.dy * step, o.p, { h: q.h, cell: o.s, at: [Q.x, Q.y] });
      }
      if (scr >= 0) {
        const Q = A.point(scr);
        A.draw(c.g, Q.x, Q.y, board[scr], { h: sp(t, mo), cell: scr, at: [Q.x, Q.y] });
      }
      A.draw(c.g, K.x + kh.dx * step, K.y + kh.dy * step, kp, { h: kh.h, cell: king, at: [K.x, K.y] });
      // 将上那一圈朱红：力到了才出来（棋盘那一圈先不画）
      const ra = seg(t, ARR + 60, 200);
      if (ra > 0) {
        c.g.save();
        c.g.globalAlpha = ra;
        c.g.strokeStyle = red;
        c.g.lineWidth = Math.max(1.5, step * 0.06);
        c.g.beginPath();
        c.g.arc(K.x + kh.dx * step, K.y + kh.dy * step, step * 0.5, 0, Math.PI * 2);
        c.g.stroke();
        c.g.restore();
      }
      const x = F.x + (T.x - F.x) * p.k;
      const y = F.y + (T.y - F.y) * p.k;
      A.draw(c.g, x, y, piece, { h: t < 60 && h0 ? Math.max(p.h, h0) : p.h, squash: p.squash, cell: to });
      if (kind === "ma" || kind === "pao") c.tremble(IMP, CHECK[kind].pre ?? 1.6, 160);
      else if (cap) c.tremble(IMP, cap.trem * 0.7, 160);
      c.tremble(ARR, CHECK[kind].force.trem, 260);
    },
    done() {
      if (off) return;
      off = true;
      cap?.done();
      A.lift(lifted, false);
    },
  });
  admit(A.drops, handle);
  // 硝烟（「L4」）：和将军同一刻起，自己是尾巴（不挡终局大字、她落子）；光影关、没走光照层时不起
  xqCheckHaze(A, { king, from: check.from, kind });
  return true;
}

/** 将军的朱晕（将底下一团淡朱，边上软）：a 浓淡，r 半径（格）。效果层播的时候画，棋盘被将着的时候也用它画静的那一层。 */
export function drawBloom(g, x, y, step, color, a, r) {
  if (a <= 0.003 || r <= 0) return;
  const R = step * r;
  const grd = g.createRadialGradient(x, y, step * 0.2, x, y, R);
  grd.addColorStop(0, color);
  grd.addColorStop(1, "transparent");
  g.save();
  g.globalAlpha = a;
  g.fillStyle = grd;
  g.beginPath();
  g.arc(x, y, R, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

/** 一点淡朱洇开（她能连的那两点）。 */
function bloom(g, x, y, r, a, color) {
  if (a <= 0.003) return;
  const grd = g.createRadialGradient(x, y, 0, x, y, r);
  grd.addColorStop(0, color);
  grd.addColorStop(1, "transparent");
  g.save();
  g.globalAlpha = a;
  g.fillStyle = grd;
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

/**
 * 大错被拦的景深（指点局）：keys 她要紧的子（≤ 3，轻轻抬起）、points 她能连的点（≤ 2，淡朱洇开；onPieces：象棋的落点上有子也洇）；
 * 你那颗：五子棋是悬停（web/feel-hand.js 的 hoverHold），本来就清楚；围棋、象棋传 mine { cell, v }，悬在 1.2、0.82 不透明画在效果层上。
 * 棋盘那一层（c.plate）糊开变淡，停 0.4 秒慢慢回清，约 1.1 秒。回句柄（小笺收起时 end()）或 null。
 * @param {{ point(i: number): { x: number, y: number, step: number }, draw(g: any, x: number, y: number, v: number, o: object): void,
 *   lift(cells: number[], on: boolean): void, cells(): ArrayLike<number>, drops?: any[] }} A
 * @param {{ keys?: number[], points?: number[], mine?: { cell: number, v: number, src?: number } | null, onPieces?: boolean }} o
 */
export function blockFocus(A, { keys = [], points = [], mine = null, onPieces = false }) {
  const feel = feelNow();
  const m = motion();
  if (!feel || m === "off") return null;
  const board = A.cells();
  const ks = keys.filter((s) => board[s] && s !== mine?.cell).slice(0, 3);
  const ps = points.filter((s) => onPieces || !board[s]).slice(0, 2);
  // 你那颗：五子棋是悬停（效果层本来就画着）；围棋、象棋是棋盘画的半透明子，这里拿起来在效果层上画（不跟着糊）
  const own = mine && mine.cell >= 0 ? [mine.cell] : [];
  A.lift([...ks, ...own], true);
  let off = false;
  return feel.play({
    dur: BLOCK.dur,
    frame(c, t) {
      const k = dofK(t);
      c.plate(plateStyle(k, c.motion));
      if (own.length) {
        // own 不空就一定有 mine
        const my = /** @type {NonNullable<typeof mine>} */ (mine);
        const Q = A.point(my.cell);
        A.draw(c.g, Q.x, Q.y, my.v, { h: 1.2, alpha: 0.82, cell: my.src ?? my.cell });
      }
      for (const s of ks) {
        const Q = A.point(s);
        A.draw(c.g, Q.x, Q.y, board[s], { h: keyLift(t, c.motion), cell: s });
      }
      ps.forEach((s, j) => {
        const Q = A.point(s);
        bloom(c.g, Q.x, Q.y, Q.step * 0.62, 0.55 * Math.min(k * 1.4, 1) * seg(t, 120 + j * 90, 200), c.colors.vermilion);
      });
    },
    done() {
      if (off) return;
      off = true;
      A.lift([...ks, ...own], false);
    },
  });
}

/** 种子随机数（圆相的飞白，录两次一样）。 */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 石青圆相：起笔重、收笔细，末段飞白，留一个口（不画满一圈）。p 写了多少（0 … 1）。 */
export function drawRing(g, x, y, step, color, p, a = 1) {
  if (p <= 0 || a <= 0.003) return;
  const R = rng(13);
  const r0 = step * 0.62;
  const a0 = -2.0;
  const sweep = Math.PI * 1.8;
  const W = step * 0.1;
  const n = 90;
  const end = Math.floor(n * p);
  const wob = Array.from({ length: 6 }, () => R() - 0.5);
  g.save();
  g.fillStyle = color;
  for (let i = 0; i <= end; i++) {
    const s = i / n;
    const th = a0 + sweep * s;
    const rr = r0 * (1 + 0.04 * Math.sin(s * 5 + 1) + 0.02 * wob[Math.min(5, Math.floor(s * 6))]);
    const head = s < 0.08 ? 0.6 + 0.4 * Math.sin((s / 0.08) * Math.PI * 0.5) : 1;
    const tail = s > 0.7 ? 1 - 0.8 * Math.pow((s - 0.7) / 0.3, 1.3) : 1;
    const w = W * head * tail;
    if (s > 0.78 && R() < (s - 0.78) * 3) continue;
    g.globalAlpha = a * (s > 0.78 ? 0.8 : 0.95);
    g.beginPath();
    g.arc(x + rr * Math.cos(th), y + rr * Math.sin(th), w / 2, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();
}

/** 「好棋」两个字（石青，底下垫一道纸色）：在子的右上，s 大小、a 不透明、up 往上漂了几格。 */
export function drawGoodText(g, x, y, step, colors, { s = 1, a = 1, up = 0 } = {}) {
  if (a <= 0.003 || s <= 0) return;
  g.save();
  g.globalAlpha = a;
  g.translate(x + step * 1.15, y - step * 0.85 - up * step);
  g.scale(s, s);
  g.font = `${Math.round(step * 0.62)}px ${BRUSH}`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.lineJoin = "round";
  g.strokeStyle = colors.winUnder;
  g.lineWidth = step * 0.16;
  g.strokeText("好棋", 0, 0);
  g.fillStyle = colors.good;
  g.fillText("好棋", 0, 0);
  g.restore();
}

/** 复盘里静态画好棋（圆相 + 字，不漂）：board-view 的 paint 里叫。 */
export function drawGood(g, x, y, step, colors) {
  drawRing(g, x, y, step, colors.good, 1, 0.9);
  drawGoodText(g, x, y, step, colors, { s: 1, a: 1, up: 0 });
}

/**
 * 好棋（指点局里你这一手）：at 毫秒以后（这一手的子落定那一刻）圆相圈住，「好棋」弹出来、往上漂、淡掉。回 true 表示播了。
 * @param {{ point(i: number): { x: number, y: number, step: number } }} A
 */
export function goodMark(A, { cell, at = 0 }) {
  const feel = feelNow();
  if (!feel || motion() === "off") return false;
  const P = A.point(cell);
  feel.play({
    dur: at + GOOD.dur,
    frame(c, t) {
      const k = t - at;
      if (k <= 0) return;
      const fade = 1 - seg(k, GOOD.dur - 280, 280);
      drawRing(c.g, P.x, P.y, P.step, c.colors.good, goodRing(k), fade);
      drawGoodText(c.g, P.x, P.y, P.step, c.colors, goodText(k, c.motion));
    },
  });
  return true;
}
