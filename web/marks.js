// @ts-check
// 棋盘上的记号：三种棋（以后加的棋也是）一个意思一种样子，三块棋盘（board-view.js、go-board-view.js、xiangqi-board-view.js）
// 的 paintPass() 都调这里，不各画各的。
//
// 三样东西各管一件事：
//   颜色管「谁的」：墨蓝 --cursor = 你的（光标、你的选择、还没落定的你那一手）；
//                   石青 --hint   = 建议和讲解（提示、看这里、该下、数气、演示的路）；
//                   朱   --mark   = 刚发生的、错的（最后一手、错着、点错的 ×）。
//   线型管「真假」：实线 = 已经在盘上的、你点了的；虚线 = 还没下、只是建议。
//   形状管「是什么」：点 = 一手的位置；圈 = 说的是这一点；方 = 一块地；斜划 = 错；右上角小圆 = 顺序（不止一处才标）。
// 象棋的子大、带字，点盖在字上看不清：在子上的「点」换成贴着子的细圈（ringOn），颜色和线型不变；
// 「从哪来」用同色的空心小点（drawFrom）。
//
// 尺寸都按格距 step 算，常量在 MARK 里；颜色由 markColors() 从主题变量读出来，棋盘把它并进自己的 colors。

/** 尺寸（都是格距的倍数；min 开头的是像素下限）。 */
export const MARK = {
  /** 一手的点（最后一手）的半径。 */
  dot: 0.13,
  minDot: 2.2,
  /** 空点上的圈（提示、看这里）。 */
  ring: 0.42,
  /** 贴着子的圈（子上的提示、你的选择、象棋的最后一手）。 */
  ringOn: 0.5,
  /** 圈的线宽。 */
  line: 0.05,
  minLine: 1.5,
  /** 虚线的一段、一空。 */
  dash: [0.12, 0.09],
  minDash: [3, 2.2],
  /** 空心小点（象棋的来处）。 */
  from: 0.12,
  minFrom: 3,
  /** 提示的箭头（象棋）：线宽、箭头长（格距的倍数，min 开头的是像素下限）。 */
  arrow: 0.065,
  minArrow: 2,
  arrowHead: 0.22,
  minArrowHead: 7,
  /** 箭头起点离子心多远；起点到落点不到 arrowShort 格时靠里起，一步一格也看得出方向。 */
  arrowFrom: 0.44,
  arrowFromShort: 0.28,
  arrowShort: 1.6,
  /** 你的选择：空点上的那颗小点。 */
  pickDot: 0.12,
  minPickDot: 2.4,
  /** 光标：四角括号离中心多远、每只角多长（占 r 的几成）。 */
  cursor: 0.56,
  cursorArm: 0.5,
  minCursorLine: 2,
  cursorLine: 0.045,
  /** 斜划的长短（半径），起笔、收笔的粗细。 */
  strike: 0.66,
  strikeFrom: 0.21,
  strikeTo: 0.075,
  minStrike: 1.6,
  /** 点错的 × 的半边长、线宽。 */
  cross: 0.2,
  crossLine: 0.07,
  minCrossLine: 2,
  /** 右上角的小圆：半径（下限 7.5 像素，数字看得清）、离中心多远。 */
  badge: 0.19,
  minBadge: 7.5,
  badgeAt: 0.36,
};

/** 复盘「该下」的半透明子有多透（三种棋一样）。 */
export const SHOULD_ALPHA = 0.58;
/** 做错的那一手的子淡到多少（再划一笔）。 */
export const STRUCK_ALPHA = 0.35;
/** 还没落定的你那一手（指点）的子有多透。 */
export const PENDING_ALPHA = 0.5;

/**
 * 记号要的颜色，从主题变量读。v(name, fallback) 是棋盘读 CSS 变量的那个函数。
 * @param {(name: string, fallback: string) => string} v
 */
export function markColors(v) {
  const cursor = v("--cursor", "#1f4f86");
  return {
    cursor,
    cursorGlow: v("--cursor-glow", "rgb(31 79 134 / 0.18)"),
    hint: v("--hint", "#2f6f62"),
    hintGlow: v("--hint-glow", "rgb(47 111 98 / 0.14)"),
    mark: v("--mark", "#c23b22"),
  };
}

const TAU = Math.PI * 2;
const lineOf = (step) => Math.max(MARK.minLine, step * MARK.line);
/** 虚线的样子（按格距）。 */
export const dashOf = (step) => [Math.max(MARK.minDash[0], step * MARK.dash[0]), Math.max(MARK.minDash[1], step * MARK.dash[1])];

/** 复盘「该下」的圈、小圆的尺寸（和提示同一套）。 */
export function shouldGeometry(step) {
  const badge = Math.max(MARK.minBadge, step * MARK.badge);
  return {
    ring: step * 0.49,
    line: lineOf(step),
    dash: dashOf(step),
    badge,
    dx: step * MARK.badgeAt,
    dy: -step * MARK.badgeAt,
    font: Math.max(10, Math.round(badge * 1.35)),
  };
}

function ring(g, x, y, r, color, width, dash) {
  g.strokeStyle = color;
  g.lineWidth = width;
  g.setLineDash(dash ?? []);
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.stroke();
  g.setLineDash([]);
}

/**
 * 右上角的小圆写顺序（n）。color 底色，on 字色。
 * @param {CanvasRenderingContext2D} g
 */
export function drawBadge(g, x, y, step, n, color, on, font) {
  const k = shouldGeometry(step);
  const bx = x + k.dx;
  const by = y + k.dy;
  g.save();
  g.fillStyle = color;
  g.beginPath();
  g.arc(bx, by, k.badge, 0, TAU);
  g.fill();
  g.fillStyle = on;
  g.font = `700 ${k.font}px ${font}`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(String(n), bx, by + k.badge * 0.06);
  g.restore();
}

/**
 * 复盘「该下」：(x, y) 那颗半透明的子（棋盘自己画）外面一圈石青虚线 + 右上角石青小圆写第几手；只一手不写号。
 * @param {CanvasRenderingContext2D} g
 * @param {{ x: number, y: number, step: number, n: number, count: number, hint: string, on: string, font: string }} o
 */
export function drawShould(g, { x, y, step, n, count, hint, on, font }) {
  const k = shouldGeometry(step);
  g.save();
  ring(g, x, y, k.ring, hint, k.line, k.dash);
  g.restore();
  if (count > 1) drawBadge(g, x, y, step, n, hint, on, font);
}

/**
 * 提示、看这里：石青虚线圈 + 淡底；n、count 给了且 count > 1 才在右上角标号。onStone：圈套在子外面。
 * @param {CanvasRenderingContext2D} g
 * @param {{ x: number, y: number, step: number, C: { hint: string, hintGlow: string }, onStone?: boolean, n?: number, count?: number, on?: string, font?: string }} o
 */
export function drawHint(g, { x, y, step, C, onStone = false, n = 0, count = 0, on = "#fff", font = "serif" }) {
  const r = step * (onStone ? MARK.ringOn : MARK.ring);
  g.save();
  if (!onStone) {
    g.fillStyle = C.hintGlow;
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
    g.fill();
  }
  ring(g, x, y, r, C.hint, lineOf(step), dashOf(step));
  g.restore();
  if (count > 1) drawBadge(g, x, y, step, n, C.hint, on, font);
}

/**
 * 象棋的提示：从起点到落点一支石青虚线直箭头；起点那颗子外面一圈淡虚线，落点同 drawHint。moves 是几步建议
 * （from、to 是 [x, y]，onStone：落点有子），两步以上才标号。号标在起点子上；两步出自同一颗子时那两步标在各自的落点上。
 * 圈和箭头全画完再画号，号不被线压住。
 * @param {CanvasRenderingContext2D} g
 * @param {{ from: [number, number], to: [number, number], onStone: boolean }[]} moves
 * @param {number} step
 * @param {{ hint: string, hintGlow: string }} C
 * @param {string} on
 * @param {string} font
 */
export function drawHintMoves(g, moves, step, C, on, font) {
  for (const { from, to, onStone } of moves) {
    const len = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
    const ux = (to[0] - from[0]) / len;
    const uy = (to[1] - from[1]) / len;
    g.save();
    g.globalAlpha = 0.6;
    ring(g, from[0], from[1], step * MARK.ringOn, C.hint, lineOf(step), dashOf(step));
    g.restore();
    drawHint(g, { x: to[0], y: to[1], step, C, onStone });
    const near = step * (len < step * MARK.arrowShort ? MARK.arrowFromShort : MARK.arrowFrom);
    const stop = step * (onStone ? MARK.ringOn : MARK.ring);
    const head = Math.max(MARK.minArrowHead, step * MARK.arrowHead);
    const tip = [to[0] - ux * stop, to[1] - uy * stop];
    const ang = Math.atan2(uy, ux);
    g.save();
    g.strokeStyle = C.hint;
    g.fillStyle = C.hint;
    g.globalAlpha = 0.88;
    g.lineCap = "round";
    g.lineWidth = Math.max(MARK.minArrow, step * MARK.arrow);
    g.setLineDash(dashOf(step));
    g.beginPath();
    g.moveTo(from[0] + ux * near, from[1] + uy * near);
    g.lineTo(tip[0] - ux * head * 0.6, tip[1] - uy * head * 0.6);
    g.stroke();
    g.setLineDash([]);
    g.beginPath();
    g.moveTo(tip[0], tip[1]);
    g.lineTo(tip[0] - head * Math.cos(ang - 0.46), tip[1] - head * Math.sin(ang - 0.46));
    g.lineTo(tip[0] - head * Math.cos(ang + 0.46), tip[1] - head * Math.sin(ang + 0.46));
    g.closePath();
    g.fill();
    g.restore();
  }
  if (moves.length < 2) return;
  moves.forEach(({ from, to }, k) => {
    const shared = moves.some((m, j) => j !== k && m.from[0] === from[0] && m.from[1] === from[1]);
    const [x, y] = shared ? to : from;
    drawBadge(g, x, y, step, k + 1, C.hint, on, font);
  });
}

/**
 * 最后一手：朱点（五子棋、围棋；子中间）。
 * @param {CanvasRenderingContext2D} g
 */
export function drawLast(g, x, y, step, C) {
  g.save();
  g.fillStyle = C.mark;
  g.beginPath();
  g.arc(x, y, Math.max(MARK.minDot, step * MARK.dot), 0, TAU);
  g.fill();
  g.restore();
}

/**
 * 贴着子的朱色细圈：象棋的最后一手（点盖在字上看不清），复盘里正在看的那一手（子上标着手数）。
 * @param {CanvasRenderingContext2D} g
 */
export function drawLastRing(g, x, y, step, C) {
  g.save();
  ring(g, x, y, step * MARK.ringOn, C.mark, lineOf(step));
  g.restore();
}

/**
 * 空心小点：象棋一步「从哪来」。color 跟着这一步的意思走（最后一手朱、提示石青、你还没落定的墨蓝）。
 * @param {CanvasRenderingContext2D} g
 */
export function drawFrom(g, x, y, step, color) {
  g.save();
  ring(g, x, y, Math.max(MARK.minFrom, step * MARK.from), color, Math.max(1.2, step * 0.04));
  g.restore();
}

/**
 * 你的选择（启蒙多选题点了的点）：墨蓝实线圈；空点上再加一颗墨蓝小点。
 * @param {CanvasRenderingContext2D} g
 */
export function drawPicked(g, x, y, step, C, empty) {
  g.save();
  ring(g, x, y, step * (empty ? MARK.ring : MARK.ringOn), C.cursor, Math.max(2, step * 0.06));
  if (empty) {
    g.fillStyle = C.cursor;
    g.beginPath();
    g.arc(x, y, Math.max(MARK.minPickDot, step * MARK.pickDot), 0, TAU);
    g.fill();
  }
  g.restore();
}

/**
 * 你那一手还没落定（指点里先摆着的、象棋点了还没确认的）：半透明的子由棋盘画（PENDING_ALPHA），外面一圈墨蓝虚线。
 * @param {CanvasRenderingContext2D} g
 */
export function drawPending(g, x, y, step, C) {
  g.save();
  ring(g, x, y, step * MARK.ringOn, C.cursor, lineOf(step), dashOf(step));
  g.restore();
}

/**
 * 键盘光标：一圈淡光 + 墨蓝四角括号。
 * @param {CanvasRenderingContext2D} g
 */
export function drawCursor(g, x, y, step, C) {
  const r = step * MARK.cursor;
  const k = r * MARK.cursorArm;
  g.save();
  g.fillStyle = C.cursorGlow;
  g.beginPath();
  g.arc(x, y, r * 0.9, 0, TAU);
  g.fill();
  g.strokeStyle = C.cursor;
  g.lineWidth = Math.max(MARK.minCursorLine, step * MARK.cursorLine);
  g.lineCap = "square";
  g.beginPath();
  for (const [sx, sy] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ]) {
    g.moveTo(x + sx * r, y + sy * (r - k));
    g.lineTo(x + sx * r, y + sy * r);
    g.lineTo(x + sx * (r - k), y + sy * r);
  }
  g.stroke();
  g.restore();
}

/**
 * 错着：子上一笔朱色斜划，起笔重、收笔轻（像批改划掉）。子淡下去（STRUCK_ALPHA）由棋盘画。
 * @param {CanvasRenderingContext2D} g
 */
export function drawStrike(g, x, y, step, C) {
  const r = step * MARK.strike;
  const at = (t) => [x - r * 0.78 + r * 1.6 * t, y - r * 0.62 + r * 1.2 * t + Math.sin(t * Math.PI) * r * 0.12];
  g.save();
  g.strokeStyle = C.mark;
  g.lineCap = "round";
  g.globalAlpha = 0.92;
  // 一笔由粗到细：几段越来越细的线叠出来
  const pts = 8;
  for (let k = 0; k < pts; k++) {
    const t0 = k / pts;
    const [x0, y0] = at(t0);
    const [x1, y1] = at((k + 1) / pts);
    g.lineWidth = Math.max(MARK.minStrike, step * (MARK.strikeFrom - (MARK.strikeFrom - MARK.strikeTo) * t0));
    g.beginPath();
    g.moveTo(x0, y0);
    g.lineTo(x1, y1);
    g.stroke();
  }
  g.restore();
}

/**
 * 点错了（下不了、走不了、这一手不对）：朱 × 一闪。alpha 由棋盘按时间给。
 * @param {CanvasRenderingContext2D} g
 */
export function drawFlash(g, x, y, step, C, alpha = 1) {
  const a = step * MARK.cross;
  g.save();
  g.strokeStyle = C.mark;
  g.globalAlpha = alpha;
  g.lineWidth = Math.max(MARK.minCrossLine, step * MARK.crossLine);
  g.lineCap = "round";
  g.beginPath();
  g.moveTo(x - a, y - a);
  g.lineTo(x + a, y + a);
  g.moveTo(x + a, y - a);
  g.lineTo(x - a, y + a);
  g.stroke();
  g.restore();
}

/**
 * 演示里一颗子走的路：石青虚线 + 末端箭头（演示 = 还没下）。pts 是折线的点（已经让出了子的半径）。
 * @param {CanvasRenderingContext2D} g
 * @param {[number, number][]} pts
 */
export function drawPath(g, pts, step, C) {
  const end = pts[pts.length - 1];
  const [px0, py0] = pts[pts.length - 2];
  g.save();
  g.strokeStyle = C.hint;
  g.fillStyle = C.hint;
  g.globalAlpha = 0.85;
  g.lineWidth = Math.max(2, step * 0.07);
  g.lineCap = "round";
  g.lineJoin = "round";
  g.setLineDash(dashOf(step));
  g.beginPath();
  g.moveTo(pts[0][0], pts[0][1]);
  for (const [x, y] of pts.slice(1)) g.lineTo(x, y);
  g.stroke();
  g.setLineDash([]);
  const ang = Math.atan2(end[1] - py0, end[0] - px0);
  const ah = Math.max(7, step * 0.2);
  g.beginPath();
  g.moveTo(end[0], end[1]);
  g.lineTo(end[0] - ah * Math.cos(ang - 0.45), end[1] - ah * Math.sin(ang - 0.45));
  g.lineTo(end[0] - ah * Math.cos(ang + 0.45), end[1] - ah * Math.sin(ang + 0.45));
  g.closePath();
  g.fill();
  g.restore();
}
