// @ts-check
// 拿起和落下（「E2」，设计 docs/board-games-feel.md §6 E2、§10.6、§11.5；样子见 docs/board-games-ui.md「拿起和落下」）。
// 三个 board-view 都从这里起效果（动作曲线在 web/feel-moves.js），效果画在效果层（web/feel.js 的 #fx）上：
//   dropStone   五子棋、围棋落子（你从下方来、她从上方来；她犹豫时先悬在另一点上方）；紧挨着的子被带得一动、整盘 1 像素一颤。
//   carryPiece  象棋走子：拿起 → 划弧平移 → 落下压实。
//   hoverHold   准备落子的呼吸悬停（一半透明、高 1.2、有影子，换点时弹簧带过去）：挂着的效果，只在挂着时转 rAF。
//   selectHold  象棋选着的子：抬到 1.8、呼吸；放下时 putDown 0.13 秒落回去。
// 棋盘那边给一个 adapter：point(i) → { x, y, step }、draw(g, x, y, v, opts)（画子：五子棋、围棋的 drawStone，象棋的 drawPiece）、
//   lift(cells, on)（这些格子棋盘先不画 / 画回来）、cells()、size；lit()（可选）光照层开着、在算光。
// 效果层是整页一个（main.js 里 useFeel(feel)）；没有（单元测试、别的页面）或动效「关」时什么也不播，棋盘直接画最后的样子。
// 只有正在下的那一局播：复盘、看以前的局画的时候 moves 是 -1（或传 drop: false），board-view 都不叫这里；换一手的那一盘照播。

import { motion } from "./motion.js";
import { HEIGHT } from "./feel-light.js";
import { drawSmoke, prepareSmoke } from "./feel-smoke.js";
import { DUST, landDust, surfaceKind } from "./feel-dust.js";
import { DUR, breath, carry, carryDur, clamp, createSpring, doubtDrop, goApproach, goDrop, gomokuDrop, nearKick, nearOf, putDown, selectPose } from "./feel-moves.js";

/** @type {import("./feel.js").Feel | null} */
let current = null;
/** 整页的效果层（main.js 开头调一次）；传 null 就不播。 */
export const useFeel = (f) => {
  current = f;
};
export const feelNow = () => current;

/**
 * 子从棋罐里来：桌上两只棋罐在窗口里的位置（main.js 每次摆完桌子给 { you, her }，各 { x, y, r }，窗口 CSS 像素；没有罐是 null）。
 * 五子棋、围棋落子前，那颗子先从下这一手那一方的罐口拈起来，划一道高弧送到落点上方（飞行层 #fly，盖住整个窗口），接着照原来的落法落下。
 * 你用鼠标下的那一手子已经悬在手上（呼吸悬停），就不再从罐里飞；键盘、触屏下的才飞。「少」「关」不飞。
 */
let bowls = null;
export const useBowls = (b) => {
  bowls = b;
};
/** 象棋桌上两只棋盒在窗口里的位置（main.js 每次摆完桌子给 { you, her }，各 { x, y }，窗口 CSS 像素；没有是 null）：归位时吃掉的子从这里出来。 */
let boxes = null;
export const useBoxes = (b) => {
  boxes = b;
};
/** 从罐里送到落点上方多久（毫秒）。 */
export const REACH = 220;
/**
 * 下完收子：点「再来一局」开新局时，盘上的子一颗颗被拈回各自那一色的罐里（离罐近的先收），
 * 新局的棋盘这时已经是空的，飞着的子画在飞行层上。那一色没有罐（摆件放不下罐）的子原地淡掉。
 * 「少」、一只罐都没有（窄窗口）：原地淡掉；「关」、没有飞行层：不播。点一下跳到最后（同别的效果）。
 * cells：收之前的局面（格子 → 0 空、1 黑、2 白）。回 true 表示播了。
 */
export function sweepStones(A, { cells }) {
  const feel = current;
  const m = motion();
  if (!feel || m === "off") return false;
  const byColor = (v) => (bowls ? ([bowls.you, bowls.her].find((b) => b?.color === v) ?? null) : null);
  const list = [];
  for (let i = 0; i < cells.length; i++) if (cells[i] === 1 || cells[i] === 2) list.push({ i, v: cells[i], P: A.point(i) });
  if (!list.length) return false;
  if (m !== "normal" || !bowls) {
    feel.play({
      dur: SWEEP.less,
      frame(c, t) {
        const a = 1 - clamp(t / SWEEP.less);
        const fl = c.fly;
        if (!fl) return;
        for (const s of list) A.draw(fl.g, fl.x0 + s.P.x, fl.y0 + s.P.y, s.v, { h: 0, alpha: a, at: [s.P.x, s.P.y] });
      },
      done() {},
    });
    return true;
  }
  // 离罐近的先收；一颗接一颗，最多拖 SWEEP.spread 毫秒
  let base = null;
  const gap = Math.min(SWEEP.gap, SWEEP.spread / Math.max(1, list.length - 1));
  feel.play({
    dur: SWEEP.spread + SWEEP.fly + 20,
    frame(c, t) {
      const fl = c.fly;
      if (!fl) return;
      if (!base) {
        base = { x0: fl.x0, y0: fl.y0 };
        for (const s of list) {
          s.to = byColor(s.v);
          s.d = s.to ? Math.hypot(fl.x0 + s.P.x - s.to.x, fl.y0 + s.P.y - s.to.y) : 0;
        }
        list.sort((a, b) => a.d - b.d);
        list.forEach((s, k) => (s.at = k * gap));
      }
      for (const s of list) {
        const x0 = base.x0 + s.P.x;
        const y0 = base.y0 + s.P.y;
        const u = (t - s.at) / SWEEP.fly;
        if (!s.to) {
          // 这一色没有罐：原地淡掉
          const a = 1 - clamp((t - s.at) / SWEEP.less);
          if (a > 0) A.draw(fl.g, x0, y0, s.v, { h: 0, alpha: a, at: [s.P.x, s.P.y] });
          continue;
        }
        if (u <= 0) {
          A.draw(fl.g, x0, y0, s.v, { h: 0, at: [s.P.x, s.P.y] });
          continue;
        }
        if (u >= 1) continue;
        const e = u < 0.5 ? 2 * u * u : 1 - (2 - 2 * u) ** 2 / 2;
        const [x, y] = reachArc(x0, y0, s.to.x, s.to.y - s.to.r * 0.2, e);
        // 拈起来升到 1.6，落进罐里时缩一点、最后一段淡掉（进了罐）
        const h = u < 0.4 ? 1.6 * (u / 0.4) : 1.6 * (1 - (u - 0.4) / 0.6);
        A.draw(fl.g, x, y, s.v, { h, scale: 1 - 0.18 * e, alpha: u > 0.8 ? 1 - (u - 0.8) / 0.2 : 1, at: [s.P.x, s.P.y] });
      }
    },
    done() {},
  });
  return true;
}
/**
 * 摆子：一盘（下一道题、再来一局）开出来时盘上本来就有的子，一颗颗从那一色的罐里拈过来摆上（离罐近的先摆）。
 * 刚收过子（sweepStones 还在播）就等它收完再摆。摆上之前那几格先不画（A.lift），落定一颗放一颗。那一色没有罐的子原地淡入。
 * 「少」、一只罐都没有：原地淡入；「关」、没有飞行层：不播。cells：摆好以后的局面。回 true 表示播了。
 */
export function layStones(A, { cells }) {
  const feel = current;
  const m = motion();
  if (!feel || m === "off") return false;
  const byColor = (v) => (bowls ? ([bowls.you, bowls.her].find((b) => b?.color === v) ?? null) : null);
  const list = [];
  for (let i = 0; i < cells.length; i++) if (cells[i] === 1 || cells[i] === 2) list.push({ i, v: cells[i], P: A.point(i) });
  if (!list.length) return false;
  const wait = feel.remaining();
  const all = list.map((s) => s.i);
  A.lift(all, true);
  const down = new Set();
  const land = (i) => {
    if (down.has(i)) return;
    down.add(i);
    A.lift([i], false);
  };
  if (m !== "normal" || !bowls) {
    feel.play({
      dur: wait + SWEEP.less,
      frame(c, t) {
        const a = clamp((t - wait) / SWEEP.less);
        const fl = c.fly;
        if (!fl || a <= 0) return;
        for (const s of list) A.draw(fl.g, fl.x0 + s.P.x, fl.y0 + s.P.y, s.v, { h: 0, alpha: a, at: [s.P.x, s.P.y] });
      },
      done: () => all.forEach(land),
    });
    return true;
  }
  let base = null;
  const gap = Math.min(SWEEP.gap * 2, SWEEP.spread / Math.max(1, list.length - 1));
  feel.play({
    dur: wait + SWEEP.spread + SWEEP.fly + 20,
    frame(c, t) {
      const fl = c.fly;
      if (!fl) return;
      if (!base) {
        base = { x0: fl.x0, y0: fl.y0 };
        for (const s of list) {
          s.from = byColor(s.v);
          s.d = s.from ? Math.hypot(fl.x0 + s.P.x - s.from.x, fl.y0 + s.P.y - s.from.y) : 0;
        }
        list.sort((a, b) => a.d - b.d);
        list.forEach((s, k) => (s.at = wait + k * gap));
      }
      for (const s of list) {
        if (!s.from) {
          // 这一色没有罐：原地淡入
          const a = clamp((t - s.at) / SWEEP.less);
          if (a >= 1) land(s.i);
          else if (a > 0) A.draw(fl.g, base.x0 + s.P.x, base.y0 + s.P.y, s.v, { h: 0, alpha: a, at: [s.P.x, s.P.y] });
          continue;
        }
        const u = (t - s.at) / SWEEP.fly;
        if (u <= 0) continue;
        if (u >= 1) {
          land(s.i);
          continue;
        }
        const x1 = base.x0 + s.P.x;
        const y1 = base.y0 + s.P.y;
        const e = u < 0.5 ? 2 * u * u : 1 - (2 - 2 * u) ** 2 / 2;
        const [x, y] = reachArc(s.from.x, s.from.y - s.from.r * 0.2, x1, y1, e);
        // 从罐口拈起来（先淡入、小一点），升到 1.6 再落到盘面
        const h = u < 0.6 ? 1.6 * (u / 0.6) : 1.6 * (1 - (u - 0.6) / 0.4);
        A.draw(fl.g, x, y, s.v, { h, scale: 0.82 + 0.18 * e, alpha: u < 0.2 ? u / 0.2 : 1, at: [s.P.x, s.P.y] });
      }
    },
    done: () => all.forEach(land),
  });
  return true;
}
/** 象棋归位：一颗滑多久、最晚那颗什么时候起、「少」时多久（毫秒）。 */
export const HOME = { move: 520, spread: 320, less: 240 };

/**
 * 两个局面怎么对上（纯函数，测试用）：after 上每一颗子从 before 的哪一格来（同一种子、离得近的先配）；
 * 原地没动的不算；配不上的（吃掉了的）from 是 null。回 [{ to, from, p }]。
 */
export function homeMoves(before, after) {
  const out = [];
  const left = new Map();
  for (let s = 0; s < before.length; s++) {
    const p = before[s];
    if (!p || after[s] === p) continue;
    if (!left.has(p)) left.set(p, []);
    left.get(p).push(s);
  }
  const want = [];
  for (let s = 0; s < after.length; s++) if (after[s] && before[s] !== after[s]) want.push(s);
  // 先配离得近的：所有（目标, 来处）按距离排，挨个占
  const pairs = [];
  for (const to of want) for (const from of left.get(after[to]) ?? []) pairs.push({ to, from, d: Math.hypot((to % 9) - (from % 9), ((to / 9) | 0) - ((from / 9) | 0)) });
  pairs.sort((a, b) => a.d - b.d || a.to - b.to || a.from - b.from);
  const got = new Map();
  const used = new Set();
  for (const q of pairs) {
    if (got.has(q.to) || used.has(q.from)) continue;
    got.set(q.to, q.from);
    used.add(q.from);
  }
  for (const to of want) out.push({ to, from: got.has(to) ? got.get(to) : null, p: after[to] });
  return out;
}

/**
 * 象棋「再来一局」归位：盘上的子各自滑回开局的位置，吃掉的从棋盒里出来补回原位（红子从吃它的那一方的盒里来）。
 * 新局已经摆在盘上了；这几格先不画（A.lift），滑到了一颗放一颗。帅、将先动，别的离得近的先动，最多拖 HOME.spread。
 * 「少」：在新位置上淡入；「关」：不播。before：上一盘最后的局面；after：新局；colorOf(p) 是 0 红 1 黑；youColor：你执哪色。回 true 表示播了。
 */
export function homePieces(A, { before, after, colorOf, isKing, youColor = 0 }) {
  const feel = current;
  const m = motion();
  if (!feel || m === "off") return false;
  const list = homeMoves(before, after);
  if (!list.length) return false;
  const all = list.map((q) => q.to);
  A.lift(all, true);
  let back = false;
  const land = () => {
    if (back) return;
    back = true;
    A.lift(all, false);
  };
  const T = (q) => A.point(q.to);
  if (m !== "normal") {
    feel.play({
      dur: HOME.less,
      lead: true,
      frame(c, t) {
        const fl = c.fly;
        if (!fl) return;
        const a = clamp(t / HOME.less);
        for (const q of list) {
          const P = T(q);
          A.draw(fl.g, fl.x0 + P.x, fl.y0 + P.y, q.p, { h: 0, alpha: a, cell: q.to });
        }
      },
      done: land,
    });
    return true;
  }
  // 吃掉的那一颗从吃它那一方的盒里来：你执红，红子被她吃了在她的盒里
  const boxOf = (p) => (boxes ? boxes[colorOf(p) === youColor ? "her" : "you"] : null);
  const kings = list.filter((q) => isKing(q.p));
  const rest = list.filter((q) => !isKing(q.p));
  rest.sort((a, b) => Number(a.from === null) - Number(b.from === null) || a.to - b.to);
  // at：这一颗什么时候动（下一行挂上）
  const order = /** @type {(typeof list[number] & { at: number })[]} */ ([...kings, ...rest]);
  const gap = HOME.spread / Math.max(1, order.length - 1);
  order.forEach((q, k) => (q.at = kings.includes(q) ? 0 : Math.min(HOME.spread, 80 + k * gap)));
  feel.play({
    dur: HOME.spread + HOME.move + 20,
    lead: true,
    frame(c, t) {
      const fl = c.fly;
      if (!fl) return;
      for (const q of order) {
        const u = (t - q.at) / HOME.move;
        const P = T(q);
        const x1 = fl.x0 + P.x;
        const y1 = fl.y0 + P.y;
        let x0;
        let y0;
        if (q.from !== null) {
          const F = A.point(q.from);
          x0 = fl.x0 + F.x;
          y0 = fl.y0 + F.y;
        } else {
          const b = boxOf(q.p);
          if (!b) {
            // 没有盒（窄窗口放不下）：原地淡入
            if (u > 0) A.draw(fl.g, x1, y1, q.p, { h: 0, alpha: clamp(u), cell: q.to, at: [P.x, P.y] });
            continue;
          }
          x0 = b.x;
          y0 = b.y;
        }
        if (u <= 0) {
          // 还没起：盘上的照原样画在原处；盒里的还在盒里
          if (q.from !== null) A.draw(fl.g, x0, y0, q.p, { h: 0, cell: q.from, at: [P.x, P.y] });
          continue;
        }
        if (u >= 1) {
          // 落定了也先画在飞行层上，播完一次放回棋盘（一颗一放，每放一颗整盘连光照层重画一次）
          A.draw(fl.g, x1, y1, q.p, { h: 0, cell: q.to, at: [P.x, P.y] });
          continue;
        }
        const e = u < 0.5 ? 2 * u * u : 1 - (2 - 2 * u) ** 2 / 2;
        // 拿起来贴着盘面滑过去：低低抬一点，从盒里出来的抬高一点、先淡入
        const lift = q.from === null ? 1.2 : 0.5;
        const h = lift * Math.sin(Math.PI * u);
        A.draw(fl.g, x0 + (x1 - x0) * e, y0 + (y1 - y0) * e, q.p, { h, alpha: q.from === null && u < 0.25 ? u / 0.25 : 1, cell: q.to, at: [P.x, P.y] });
      }
    },
    done: land,
  });
  return true;
}

/** 收子：一颗飞多久、一颗接一颗隔多久（最多）、最晚那颗什么时候起飞、「少」时淡掉多久（毫秒）。 */
export const SWEEP = { fly: 300, gap: 18, spread: 380, less: 200 };

/** 你拈子：悬停那颗子从罐里飞到手上多久（毫秒）。 */
const HOVER_TRIP = 360;
/** 每个悬停的 key 上一次从罐里拈子时盘上几颗子（同一手里不再飞）。 */
const hoverTurn = new Map();
/** 到这个时刻（performance.now）以前落的子不从罐里飞（新局页点天元：悬着的那颗直接落下）。 */
let noReachUntil = 0;
/** 接下来这一手（同一刻里）不从罐里飞过来，直接在落点落下。 */
export function dropInPlace() {
  noReachUntil = performance.now() + 30;
}
/** 这一手要不要先从罐里飞过来：要的话回 REACH，不要回 0（dropStone、dropImpact、声音都照这个算，同一刻叫结果一样）。 */
export function reachMs(by = "you") {
  if (!current || motion() !== "normal" || !bowls?.[by === "her" ? "her" : "you"]) return 0;
  if (performance.now() < noReachUntil) return 0;
  if (by !== "her" && [...hands.keys()].some((k) => current?.holding(k))) return 0;
  return REACH;
}
/** 罐口到落点上方：往上拱的二次曲线（窗口坐标）。 */
function reachArc(x0, y0, x1, y1, k) {
  const d = Math.hypot(x1 - x0, y1 - y0);
  const mx = (x0 + x1) / 2;
  const my = Math.max(Math.min(y0, y1) * 0.4, (y0 + y1) / 2 - d * 0.22);
  const u = 1 - k;
  return [u * u * x0 + 2 * u * k * mx + k * k * x1, u * u * y0 + 2 * u * k * my + k * k * y1];
}

/**
 * 局面变了、碰到效果层拿着的子：效果层拿着一颗子时棋盘不画它、效果层在原处画；这时局面要是变了、那一格的子换了
 * （她把被将的将走开了、她提了正在被震的子、悔棋……），效果层还会在原处再画一颗——「两个将」。所以先把这些效果跳到最后
 * （board-view 自己的 drops 先；还拿着就整个效果层 finish），再画新局面。
 * lifted：格子 → 几下在拿着；before：上一次画的格子（抄的那份）；after：这一次的；held：挂着的（象棋选着的子）占的那一格，它那一下不算。
 * 回 true 表示跳过了。
 * @param {{ lifted: Map<number, number>, drops: { end(): void }[], before: ArrayLike<number>, after: ArrayLike<number>, held?: number }} o
 */
export function settleTouched({ lifted, drops, before, after, held = -1 }) {
  if (!lifted.size || !before.length) return false;
  const touched = () => {
    for (const [i, k] of lifted) if (k - (i === held ? 1 : 0) > 0 && (before[i] || 0) !== (after[i] || 0)) return true;
    return false;
  };
  if (!touched()) return false;
  for (const d of drops.splice(0)) d.end();
  if (touched()) current?.finish();
  return true;
}

/** 预热过的：棋种 + 画法（光照层的小图 / 2D 小图）+ 动效。显卡编好的管线整个页面共用，一种只预热一次。 */
const warmed = new Set();

/** 预热分两样：显卡的管线还按一块画布这一帧的渲染通道分——这一帧里有斜着的子（tilt），整块走多重采样（MSAA），
 * 编出来的是 MSAA 版；真拿起、落下时多半一帧只有一颗不斜的子，走的是非 MSAA 版。所以一样去掉斜（flat）、一样原样（tilt），
 * 各画在自己的离屏画布上（feel.warm），各编各的。 */
const STAGES = /** @type {const} */ (["flat", "tilt"]);
const keyOf = (s, m, stage) => `${s.kind}|${s.look}|${m}|${stage}`;

/**
 * 预热拿起、落下（docs/board-games-ui.md「落子不卡」）：按真的动作曲线取几个姿势（拿起、悬着、选着、走着、拍下去、
 * 压实、落定，你那边、她那边，两种颜色 / 红黑；每个姿势再来一份半透明的），照真的样子画一遍（feel.warm：画在离屏画布上，cell 那一点一个设备像素贴到效果层），
 * 让显卡在闲着时把这些画法的着色器管线编好，第一次真落子时不再卡一两百毫秒。看不见、不排 rAF、不改局面。
 * look：这块棋盘现在怎么画子（光照层开着是 "lit"，不然 "2d"）——两种用的画法不一样，各预热一次。
 * stage：flat（去掉斜）/ tilt（原样），见 STAGES；不给就做下一个还没做的。回 true 表示画了。
 * @param {{ point(i: number): { x: number, y: number, step: number }, draw(g: any, x: number, y: number, v: number, o: object): void }} A
 * @param {{ kind: "gomoku" | "go" | "xiangqi", cell: number, pieces: number[], look: string, to?: number }} spec
 * @param {"flat" | "tilt"} [stage]
 */
export function rehearse(A, spec, stage) {
  const { kind, cell, pieces, to = cell } = spec;
  const feel = current;
  const m = motion();
  if (!feel?.warm || m === "off" || cell < 0) return false;
  const st = stage ?? STAGES.find((x) => !warmed.has(keyOf(spec, m, x)));
  if (!st || warmed.has(keyOf(spec, m, st))) return false;
  const P = A.point(cell);
  const T = A.point(to);
  /** @type {{ h?: number, squash?: number, tilt?: number[], press?: number, alpha?: number }[]} */
  const poses = [];
  if (kind === "xiangqi") {
    for (const s of [0, 120, 400, 900]) poses.push({ ...selectPose(s, m), squash: 1 });
    for (const h0 of [0, HEIGHT.select]) {
      const c0 = carry(0, { fx: P.x, fy: P.y, tx: T.x, ty: T.y, h0, motion: m });
      const dur = carryDur(h0, m);
      for (const t of [0, 40, dur * 0.3, dur * 0.6, c0.impact - 20, c0.impact, c0.impact + 20, c0.impact + 60, dur]) {
        const p = carry(Math.max(0, t), { fx: P.x, fy: P.y, tx: T.x, ty: T.y, h0, motion: m });
        poses.push({ h: p.h, squash: p.squash });
      }
    }
    for (const t of [0, DUR.put / 2, DUR.put]) poses.push({ h: putDown(t, HEIGHT.select) });
  } else {
    for (const dir of [1, -1]) {
      const curve = (t) => (kind === "go" ? goDrop(t, { dir, motion: m, rot: 0 }) : gomokuDrop(t, { dir, motion: m }));
      const imp = curve(0).impact;
      const dur = m !== "normal" ? DUR.dropLess : DUR.drop;
      for (const t of [0, imp * 0.5, imp - 20, imp, imp + 20, imp + 60, imp + 140, dur]) poses.push(curve(Math.max(0, t)));
      const dd = doubtDrop(0, { ax: 1, ay: 0, motion: m });
      for (const t of [200, dd.impact, dd.impact + 40]) poses.push(doubtDrop(t, { ax: 1, ay: 0, motion: m }));
    }
    // 悬停（半透明）、被带动的邻子
    poses.push({ h: HEIGHT.hover, alpha: 0.5 }, { h: HEIGHT.hover, alpha: 0.82 }, { h: 0.2 });
  }
  const tilted = poses.some((p) => p.tilt && (p.tilt[0] || p.tilt[1]));
  // 没有斜着的姿势：两样一样，第二样不用画
  if (st === "tilt" && !tilted) {
    warmed.add(keyOf(spec, m, st));
    return false;
  }
  const did = feel.warm(P.x, P.y, (g) => {
    for (const v of pieces)
      for (const p of poses)
        // 每个姿势再画一份半透明的（不透明度不到 1 又是另一种管线：接触影、虚影都会碰到）
        for (const fade of [1, 0.6]) {
          const o = { h: p.h ?? 0, cell, alpha: (p.alpha ?? 1) * fade };
          if (p.squash !== undefined) o.squash = p.squash;
          if (st === "tilt" && p.tilt) o.tilt = p.tilt;
          if (p.press) o.press = p.press;
          // 画在 cell 那一点上（姿势的位移不要：裁剪那一个像素要落在子身上）
          A.draw(g, P.x, P.y, v, o);
        }
  });
  if (did) warmed.add(keyOf(spec, m, st));
  return did;
}

/** 要预热的图层（main.js 登记）：会放不透明度动画的元素。 */
let layersOf = () => /** @type {Element[]} */ ([]);
/** 登记会放不透明度动画（走合成器）的元素：预热时给它们放一段看不出来的动画。 */
export const warmLayers = (f) => {
  layersOf = f;
};

/**
 * 预热图层：合成器第一次把一块带不透明度的图层贴上去（她在想时 #status 的呼吸）也要现编管线，几十毫秒，
 * 那一帧显卡的主线程等它，光照层的读回跟着等。闲着时给登记的元素放一段 0.12 秒、不透明度 1 → 0.98 → 1 的动画（走合成器，看不出来；太接近 1 合成器当它不透明，编的不是那一条）。
 * 回 true 表示这一步做完了（或用不着做）。
 */
function warmLayer() {
  if (warmed.has("layers")) return true;
  warmed.add("layers");
  for (const el of layersOf())
    if (el && typeof el.animate === "function" && el.getClientRects().length) el.animate([{ opacity: 1 }, { opacity: 0.98 }, { opacity: 1 }], { duration: 120 });
  return true;
}

/** 拿起和落下都预热过了没有。 */
const stonesDone = (s) => STAGES.every((x) => warmed.has(keyOf(s, motion(), x)));

/** 排着的预热（每块棋盘一个）。 */
const soon = new WeakMap();

/**
 * 预热烟：终局的墨烟、象棋将军的硝烟用的那个 WebGL 着色器先编好（feel-smoke.js 的 prepareSmoke），
 * 编好以后在效果层那一个像素里画一下烟（把烟贴回 2D 那一步的管线也编好）。回 true 表示这一步做完了（或用不着做）。
 */
function warmSmoke(A, cell) {
  if (warmed.has("smoke")) return true;
  if (!prepareSmoke()) return false;
  const feel = current;
  if (!feel?.warm) return true;
  const P = A.point(cell);
  const W = Math.max(96, P.step * 10);
  const did = feel.warm(P.x, P.y, (g) => {
    for (const mode of /** @type {const} */ (["ground", "streak"]))
      drawSmoke(g, W, W, { mode, t: 400, k: [0.4, 1.4, 0, 0], color: "#2a2520", lit: "#d8cdb8", from: [P.x - P.step, P.y], to: [P.x, P.y], width: P.step, alpha: 0.6, cx: P.x, cy: P.y });
  });
  if (did) warmed.add("smoke");
  return did;
}

/**
 * 闲下来再预热（board-view 画完一次就叫；都预热过、已经排着都不再排）：拿起和落下两样（rehearse 的 flat、tilt），再烟（warmSmoke），再图层（warmLayer）。
 * 一次空闲只做一样（各自几毫秒到几十毫秒；flat、tilt 各画在自己的离屏画布上，挤在同一帧也不碍事）。
 * spec() 到时候再取（光照层开没开可能变了）；正在播（warm 不画）、烟还在后台编就下次再试，最多试 40 次。
 * 空闲用 requestIdleCallback（最多等 2 秒），没有就 setTimeout。
 * @param {object} A @param {() => ({ kind: "gomoku" | "go" | "xiangqi", cell: number, pieces: number[], look: string, to?: number } | null)} spec
 */
export function rehearseSoon(A, spec) {
  const m = motion();
  if (!current?.warm || m === "off" || soon.has(A)) return;
  const s0 = spec();
  const allDone = (s) => stonesDone(s) && warmed.has("smoke") && warmed.has("layers");
  if (!s0 || allDone(s0)) return;
  const idle = typeof requestIdleCallback === "function" ? (f) => requestIdleCallback(f, { timeout: 2000 }) : (f) => setTimeout(f, 300);
  let tries = 0;
  const go = () => {
    const s = spec();
    if (s && motion() !== "off") {
      if (!stonesDone(s)) rehearse(A, s);
      else if (!warmed.has("smoke")) warmSmoke(A, s.cell);
      else warmLayer();
    }
    if (!s || motion() === "off" || ++tries >= 40 || allDone(s)) {
      soon.delete(A);
      return;
    }
    idle(go);
  };
  soon.set(A, true);
  idle(go);
}

/** 测试用：忘掉预热过的（新页面本来就是空的）。 */
export const forgetWarm = () => warmed.clear();

/** 正在播的落子（board-view 自己的），最多留两下（§4.2：同一时刻最多两样在动）；第三下来了先把最早的跳到最后。 */
function admit(list, handle) {
  while (list.length >= 2) list.shift()?.end();
  list.push(handle);
}

/**
 * 落下一颗子（五子棋、围棋）。by：you / her；doubt：她犹豫时先悬在哪一点上方（格子号，和落点不同才算）。返回 true 表示播了。
 * @param {{ point(i: number): { x: number, y: number, step: number }, draw(g: any, x: number, y: number, v: number, o: object): void,
 *   lift(cells: number[], on: boolean): void, cells(): ArrayLike<number>, size: number, drops: any[], lit?: () => boolean }} A
 * @param {{ kind: "gomoku" | "go", cell: number, color: number, by?: string, doubt?: number | null }} o
 */
export function dropStone(A, { kind, cell, color, by = "you", doubt = null }) {
  const feel = current;
  const m = motion();
  if (!feel || m === "off") return false;
  // 紧挨着的子被带得一动（跳起不到 0.1 个子高、挪不到 1 像素）。光照层开着时不拿：盘上的子是光照层整盘算的（投在盘上的影、窗影、
  // 邻子的遮挡），效果层上画的是单颗算光的小图 + 平面的影子，一拿到效果层上光影就变了样，落定交回去才变回来；这一下小到看不出，留在盘上不动
  const near = m === "normal" && !A.lit?.() ? nearOf(A.cells(), A.size, cell) : [];
  const cells = [cell, ...near.map((n) => n.i)];
  const dir = by === "her" ? -1 : 1;
  const P = A.point(cell);
  const D = doubt !== null && doubt !== undefined && doubt >= 0 && doubt !== cell ? A.point(doubt) : null;
  // 先从罐里飞过来（reach 毫秒），后面整段往后挪这么久
  const reach = reachMs(by);
  const src = reach ? bowls[by === "her" ? "her" : "you"] : null;
  const dur = (m !== "normal" ? DUR.dropLess : D ? DUR.doubt : DUR.drop) + reach;
  const kick = kind === "go" ? { hop: 0.25, push: 0.07 } : {};
  // 围棋从哪一边夹过来：你那边 / 她那边紧挨着有子就换一边，别从子上面滑过去
  const board = A.cells();
  const x0 = cell % A.size;
  const y0 = Math.floor(cell / A.size);
  const rot =
    kind === "go"
      ? goApproach(dir, (dx, dy) => {
          const x = x0 + dx;
          const y = y0 + dy;
          return x >= 0 && y >= 0 && x < A.size && y < A.size && !board[y * A.size + x];
        })
      : 0;
  A.lift(cells, true);
  let off = false;
  // 粒子：拍到盘面那一下扬起一点（纸面盘的纸毛、木盘的木粉，web/feel-dust.js 的 surfaceKind），寿命在这一下以内
  const imp0 = D ? doubtDrop(0, { motion: m }).impact : kind === "go" ? goDrop(0, { motion: m }).impact : gomokuDrop(0, { motion: m }).impact;
  const surf = m === "normal" ? surfaceKind(kind) : "wood";
  const dust = landDust(surf === "paper" ? DUST.paper : DUST.goWood, surf, { x: P.x, y: P.y, step: P.step, seed: cell * 3 + color, room: dur - reach - imp0, motion: m });
  /** 从罐口拈起来、划弧送到落点上方（落法第一帧那个位置、高度），画在飞行层；罐口一圈淡淡的亮（拈起那一下）。 */
  const first = (() => {
    const p0 = D ? doubtDrop(0, { ax: (D.x - P.x) / P.step, ay: (D.y - P.y) / P.step, motion: m }) : kind === "go" ? goDrop(0, { dir, motion: m, rot }) : gomokuDrop(0, { dir, motion: m });
    const T = D ?? P;
    return { x: T.x + p0.dx * P.step, y: T.y + p0.dy * P.step, h: p0.h, tilt: p0.tilt };
  })();
  const reachFrame = (c, t) => {
    // 紧挨着的子已经从棋盘上拿到效果层（落下时要被带得一动），飞过来这一段照原样画在原处
    for (const n of near) {
      const Q = A.point(n.i);
      A.draw(c.g, Q.x, Q.y, n.v, { h: 0 });
    }
    const fl = c.fly;
    const k = t / reach;
    if (!fl || !src) return;
    const g = fl.g;
    // 罐口一圈亮：拈起那一下（前 40%）
    if (k < 0.45) {
      const a = 0.32 * (1 - k / 0.45);
      const gr = g.createRadialGradient(src.x, src.y, src.r * 0.2, src.x, src.y, src.r * 0.95);
      gr.addColorStop(0, `rgba(255,248,232,${a.toFixed(3)})`);
      gr.addColorStop(1, "rgba(255,248,232,0)");
      g.fillStyle = gr;
      g.beginPath();
      g.arc(src.x, src.y, src.r * 0.95, 0, Math.PI * 2);
      g.fill();
    }
    const e = k < 0.5 ? 2 * k * k : 1 - (2 - 2 * k) ** 2 / 2;
    const [x, y] = reachArc(src.x, src.y - src.r * 0.3, fl.x0 + first.x, fl.y0 + first.y, e);
    // 高度：拈起来升到 2，到落点上方降到落法开始的高度；离开罐口时由小变大（从罐里出来）
    const h = k < 0.5 ? 0.4 + 1.6 * (k / 0.5) : 2 - (2 - first.h) * ((k - 0.5) / 0.5);
    const sc = 0.82 + 0.18 * Math.min(1, k * 3);
    A.draw(g, x, y, color, { h, scale: sc, tilt: first.tilt, at: [first.x, first.y] });
  };
  const handle = feel.play({
    dur,
    frame(c, t0) {
      if (t0 < reach) return reachFrame(c, t0);
      const t = t0 - reach;
      const pose = D
        ? doubtDrop(t, { ax: (D.x - P.x) / P.step, ay: (D.y - P.y) / P.step, motion: c.motion })
        : kind === "go"
          ? goDrop(t, { dir, motion: c.motion, rot })
          : gomokuDrop(t, { dir, motion: c.motion });
      for (const n of near) {
        const Q = A.point(n.i);
        const k = nearKick(t, pose.impact, n.d, kick);
        A.draw(c.g, Q.x + n.ux * k.push * Q.step, Q.y + n.uy * k.push * Q.step, n.v, { h: k.h });
      }
      dust?.draw(c, t - pose.impact);
      A.draw(c.g, P.x + pose.dx * P.step, P.y + pose.dy * P.step, color, { h: pose.h, squash: pose.squash, tilt: pose.tilt, press: pose.press });
      if (kind === "go" && !D && "touch" in pose) c.tremble(/** @type {number} */ (pose.touch) + reach, 0.8, 120);
      c.tremble(pose.impact + reach, 1, 140);
    },
    done() {
      if (off) return;
      off = true;
      A.lift(cells, false);
    },
  });
  admit(A.drops, handle);
  return true;
}

/**
 * 落子拍到 / 停在盘面的时刻（毫秒；和 dropStone 播的那一下同一条曲线）：围棋提子从这一刻起。
 * @param {{ kind: "gomoku" | "go", by?: string, doubt?: number | null, cell?: number }} o
 */
export function dropImpact({ kind, by = "you", doubt = null, cell = -1 }) {
  const m = motion();
  const D = doubt !== null && doubt !== undefined && doubt >= 0 && doubt !== cell;
  // 先从罐里飞过来的，拍到盘面晚 REACH
  const r = reachMs(by);
  if (D) return doubtDrop(0, { motion: m }).impact + r;
  return (kind === "go" ? goDrop(0, { motion: m }).impact : gomokuDrop(0, { motion: m }).impact) + r;
}

/**
 * 象棋走一步：from → to，h0 是起始高度（选着的子已经抬到 1.8）。doubt：她犹豫——先拿起来悬在原处 0.6 秒（中途提一下），再走。
 * @param {{ point(i: number): { x: number, y: number, step: number }, draw(g: any, x: number, y: number, v: number, o: object): void,
 *   lift(cells: number[], on: boolean): void, drops: any[] }} A
 * cap：吃子的零件（web/feel-capture.js 的 xqCapture；），被吃的子在落点上、压实那一下碎开。
 * @param {{ from: number, to: number, piece: number, h0?: number, doubt?: boolean, cap?: any }} o
 */
export function carryPiece(A, { from, to, piece, h0 = 0, doubt = false, cap = null }) {
  const feel = current;
  const m = motion();
  if (!feel || m === "off") return false;
  const F = A.point(from);
  const T = A.point(to);
  const HANG = doubt ? 760 : 0;
  const move = HANG + carryDur(doubt ? HEIGHT.carry : h0, m);
  // 吃子：被吃的子在落点上，压实那一下碎开（web/feel-capture.js）；这一下拉长到碎完，走的那颗落定就交回棋盘
  const IMP = HANG + carry(0, { fx: F.x, fy: F.y, tx: T.x, ty: T.y, h0: doubt ? HEIGHT.carry : h0, motion: m }).impact;
  const dur = cap ? Math.max(move, cap.dur(IMP)) : move;
  A.lift([to], true);
  let off = false;
  let back = false;
  // 粒子：没吃子的落定扬起几粒木粉（吃子的木屑在 web/feel-capture.js）。走子这一下落定就完，木粉另起一下尾巴
  // （tail：不算进 remaining()，她接着走、终局大字都不等它；跳到最后时一起收）
  const surf = !cap && m === "normal" ? surfaceKind("xiangqi") : "wood";
  const dust = cap ? null : landDust(surf === "paper" ? DUST.paper : DUST.xqMove, surf, { x: T.x, y: T.y, step: T.step, seed: to * 7 + from, room: DUST.xqMove.life[1] + DUST.xqMove.delay, motion: m });
  if (dust?.n) feel.play({ dur: IMP + dust.span, tail: true, frame: (c, t) => void dust.draw(c, t - IMP) });
  const handle = feel.play({
    dur,
    lead: !!cap,
    frame(c, t) {
      if (cap) {
        cap.draw(c, t, IMP);
        c.tremble(IMP, cap.trem, 180);
        if (t >= move) {
          if (!back) {
            back = true;
            A.lift([to], false);
          }
          return;
        }
      }
      const L = c.motion !== "normal";
      if (t < HANG) {
        // 犹豫：拿起来悬着，极轻地晃，中途往上提一下（想了想）
        const k = clamp(t / 160);
        const h = HEIGHT.carry * (1 - (1 - k) ** 3) + (L ? 0 : 0.35 * Math.sin(Math.PI * clamp((t - 260) / 300)));
        A.draw(c.g, F.x + (L ? 0 : Math.sin(t / 90) * 0.04 * F.step), F.y, piece, { h, cell: to });
        return;
      }
      const p = carry(t - HANG, { fx: F.x, fy: F.y, tx: T.x, ty: T.y, h0: doubt ? HEIGHT.carry : h0, motion: c.motion });
      A.draw(c.g, p.x, p.y, piece, { h: p.h, squash: p.squash, cell: to });
      if (!cap) c.tremble(HANG + p.impact, 0.6, 120);
    },
    done() {
      if (off) return;
      off = true;
      cap?.done();
      if (!back) A.lift([to], false);
    },
  });
  admit(A.drops, handle);
  return true;
}

/**
 * 复盘一步步走（往后一手、往回一手）：一下多久（毫秒）。in：新的那颗淡入、0.94 倍到 1；out：退掉的那颗淡掉；
 * slide：象棋子从起点滑到落点（往回退时滑回去）；less：动效「少」时只淡、不缩不滑。
 */
export const STEP = Object.freeze({ in: 160, out: 120, slide: 140, less: 100, scale: 0.94 });
const easeOut3 = (/** @type {number} */ t) => 1 - (1 - t) ** 3;

/**
 * 复盘往后、往回一手（五子棋、围棋）：come 是这一手多出来的子（往后那颗；往回时被提的子回来），轻轻落定：淡入、0.94 → 1，
 * 不提、不颤、没声音；gone 是没了的子（往回退掉的那颗；往后时被提掉的），原地淡掉。
 * 一次跳好几手不叫这里（直接画）。「少」只淡、短一点；「关」、没有效果层不播。回这一下的句柄（{ end() }），没播回 null。
 * @param {{ point(i: number): { x: number, y: number, step: number }, draw(g: any, x: number, y: number, v: number, o: object): void,
 *   lift(cells: number[], on: boolean): void, drops: any[] }} A
 * @param {{ come?: { cell: number, v: number }[], gone?: { cell: number, v: number }[] }} o
 */
export function stepStones(A, { come = [], gone = [] }) {
  const feel = current;
  const m = motion();
  if (!feel || m === "off" || (!come.length && !gone.length)) return null;
  const less = m !== "normal";
  const tin = less ? STEP.less : STEP.in;
  const tout = less ? STEP.less : STEP.out;
  const cells = come.map((s) => s.cell);
  A.lift(cells, true);
  let off = false;
  const handle = feel.play({
    dur: Math.max(come.length ? tin : 0, gone.length ? tout : 0),
    frame(c, t) {
      const ko = clamp(t / tout);
      if (ko < 1) {
        for (const s of gone) {
          const P = A.point(s.cell);
          A.draw(c.g, P.x, P.y, s.v, { h: 0, alpha: 1 - easeOut3(ko) });
        }
      }
      const e = easeOut3(clamp(t / tin));
      for (const s of come) {
        const P = A.point(s.cell);
        A.draw(c.g, P.x, P.y, s.v, { h: 0, alpha: e, scale: less ? 1 : STEP.scale + (1 - STEP.scale) * e });
      }
    },
    done() {
      if (off) return;
      off = true;
      A.lift(cells, false);
    },
  });
  admit(A.drops, handle);
  return handle;
}

/**
 * 复盘往后、往回一步（象棋）：往后，子从 from 贴着盘面滑到 to，吃掉的那颗在 to 上淡掉；往回（back），子从 to 滑回 from，
 * 吃掉的那颗在 to 上淡回来。不拿起、不压实、没声音。「少」：不滑，起点淡掉、终点淡出来；「关」、没有效果层不播。
 * piece：走的那颗；cap：吃掉的那颗（没吃是 0）。回这一下的句柄，没播回 null。
 * @param {{ point(i: number): { x: number, y: number, step: number }, draw(g: any, x: number, y: number, v: number, o: object): void,
 *   lift(cells: number[], on: boolean): void, drops: any[] }} A
 * @param {{ from: number, to: number, piece: number, cap?: number, back?: boolean }} o
 */
export function stepPiece(A, { from, to, piece, cap = 0, back = false }) {
  const feel = current;
  const m = motion();
  if (!feel || m === "off" || !piece || from === to) return null;
  const less = m !== "normal";
  const dur = less ? STEP.less : STEP.slide;
  // 往后：落点上是走来的这颗；往回：起点上是退回去的这颗、落点上是吃掉又回来的那颗
  const held = back ? (cap ? [from, to] : [from]) : [to];
  const [a, b] = back ? [to, from] : [from, to];
  A.lift(held, true);
  let off = false;
  const handle = feel.play({
    dur,
    frame(c, t) {
      const e = easeOut3(clamp(t / dur));
      const T = A.point(to);
      if (cap) A.draw(c.g, T.x, T.y, cap, { h: 0, alpha: back ? e : 1 - e, cell: to });
      const P = A.point(a);
      const Q = A.point(b);
      if (less) {
        if (e < 1) A.draw(c.g, P.x, P.y, piece, { h: 0, alpha: 1 - e, cell: b });
        A.draw(c.g, Q.x, Q.y, piece, { h: 0, alpha: e, cell: b });
        return;
      }
      A.draw(c.g, P.x + (Q.x - P.x) * e, P.y + (Q.y - P.y) * e, piece, { h: 0, cell: b });
    },
    done() {
      if (off) return;
      off = true;
      A.lift(held, false);
    },
  });
  admit(A.drops, handle);
  return handle;
}

/** 悬停、选中各自的弹簧和样子（按 key）。 */
const hands = new Map();
/**
 * 子一直拿在手上：下不了的地方子的样子。
 * 不淡，抬高（影子拉开，「还拿着、没往下放」），不吸附、不呼吸（另一个「甲」是淡、缩一点、贴近盘面，停在黑子上看不见）。
 */
export const BLOCK = Object.freeze({ alpha: 0.5, scale: 1.04, h: 2.8 });
/** 换进换出「下不了」的样子多久（「少」直接换）；拿着的子收起（出了窗口、碰到按钮）时淡掉多久。 */
const BLOCK_MS = 140;
const PUT_AWAY_MS = 160;
/** 页面测试看：现在挂着的悬停子（五子棋、围棋），各在哪（弹簧的目标，画布 CSS 像素）、是不是「下不了」的样子。 */
export const handsNow = () =>
  [...hands]
    .filter(([k]) => k.startsWith("hover:") && current?.holding(k))
    .map(([k, s]) => ({ key: k, blocked: !!s.blocked, target: s.spring.target() }));

/**
 * 准备落子的呼吸悬停（五子棋、围棋）：cell 是鼠标、键盘光标或两步落子第一下的那一点（空着才挂），null 就收起。
 * 回 true 表示效果层在画（棋盘别再画虚影）；「关」时回 false，棋盘照旧画半透明虚影。
 * @param {{ point(i: number): { x: number, y: number, step: number }, draw(g: any, x: number, y: number, v: number, o: object): void, cells(): ArrayLike<number> }} A
 * @param {string} key
 * @param {{ cell: number | null, color: number, alpha?: number, free?: { x: number, y: number } | null }} o  alpha：0.5；大错被拦时0.82，糊开的棋盘上看得清是你那颗。
 *   free（子一直拿在手上）：cell 是 null（盘外、有子的点、禁手）但光标还在桌上时，光标在棋盘画布上的位置（CSS 像素，可以在画布外）：
 *   子照样跟着光标走，不吸附到交叉点，换成「这里下不了」的样子（BLOCK）；回到能下的点再吸附过去。
 */
export function hoverHold(A, key, { cell, color, alpha = 0.5, free = null }) {
  const feel = current;
  if (!feel) return false;
  const none = cell === null || cell === undefined || cell < 0;
  const blocked = none && !!free;
  if ((none && !blocked) || motion() === "off") {
    const was = hands.get(key);
    feel.release(key);
    hands.delete(key);
    // 跟着光标的那颗（下不了的地方）收起：在最后的地方淡掉（落子、换到能下的点不经过这里：那时 cell 有值）
    if (was?.blocked && was.last && motion() !== "off") {
      const { x, y, o, fly } = was.last;
      feel.play({
        dur: PUT_AWAY_MS,
        frame(c, t) {
          const f = 1 - clamp(t / PUT_AWAY_MS);
          const fo = fly ? c.fly : null;
          if (fo) A.draw(fo.g, fo.x0 + x, fo.y0 + y, was.color, { ...o, alpha: o.alpha * f, at: [x, y] });
          else A.draw(c.g, x, y, was.color, { ...o, alpha: o.alpha * f });
        },
      });
    }
    return false;
  }
  const P = blocked ? { x: free.x, y: free.y, step: A.point(0).step } : A.point(/** @type {number} */ (cell));
  // 下不了时目标是光标那一点（每动一下都换目标），能下时是那个交叉点
  if (blocked) cell = /** @type {any} */ (`free:${P.x},${P.y}`);
  let st = hands.get(key);
  if (!st || !feel.holding(key)) {
    // 子从棋罐里来：这一手里第一次拈子（盘上的子数变了才算，鼠标出了棋盘再进来不再飞）——从右下角你的罐里飞到手上
    const n = /** @type {number} */ (Array.prototype.reduce.call(A.cells(), (/** @type {any} */ k, v) => k + (v ? 1 : 0), 0));
    const trip = motion() === "normal" && !!bowls?.you && hoverTurn.get(key) !== n;
    if (trip) hoverTurn.set(key, n);
    st = { spring: createSpring(), cell, color, trip: trip ? { x: bowls.you.x, y: bowls.you.y, r: bowls.you.r } : null, blocked, mixT: -1e9 };
    st.spring.place(0, P.x, P.y);
    hands.set(key, st);
  } else if (st.cell !== cell) {
    // 跟着光标时弹簧硬一点（几乎贴着光标），吸附到交叉点时照旧弹过去
    if (motion() === "normal") st.spring.retarget(feel.holdT(key), P.x, P.y);
    else st.spring.place(feel.holdT(key), P.x, P.y);
    st.cell = cell;
  }
  if (st.blocked !== blocked) {
    st.blocked = blocked;
    st.mixT = feel.holdT(key);
  }
  st.color = color;
  st.alpha = alpha;
  st.step = P.step;
  const s = st;
  feel.hold(key, {
    frame(c, t) {
      const L = c.motion !== "normal";
      const a = clamp(t / 160);
      const p = s.spring.at(t);
      // 「这里下不了」的样子换进换出 BLOCK_MS（「少」直接换）；m = 0 能下的样子，1 下不了的样子
      const k = L ? 1 : clamp((t - s.mixT) / BLOCK_MS);
      const m = s.blocked ? k : 1 - k;
      const bs = BLOCK;
      const b = L || m >= 1 ? null : breath(t, a);
      const x = p.x + (b ? b.ox * s.step * (1 - m) : 0);
      const y = p.y + (b ? b.oy * s.step * (1 - m) : 0);
      const fl = s.trip && t < HOVER_TRIP ? c.fly : null;
      if (fl) {
        // 从罐口拈起来、划弧送到手上（飞行层，飞得出棋盘）：先是实的，到手上变成一半透明的悬停
        const k = t / HOVER_TRIP;
        const e = k < 0.5 ? 2 * k * k : 1 - (2 - 2 * k) ** 2 / 2;
        const [wx, wy] = reachArc(s.trip.x, s.trip.y - s.trip.r * 0.3, fl.x0 + x, fl.y0 + y, e);
        const h = k < 0.5 ? 0.4 + 1.6 * (k / 0.5) : 2 - (2 - HEIGHT.hover) * ((k - 0.5) / 0.5);
        A.draw(fl.g, wx, wy, s.color, { h, alpha: 1 - (1 - s.alpha) * e, scale: 0.82 + 0.18 * Math.min(1, k * 3), at: [x, y] });
        return false;
      }
      const h = HEIGHT.hover * (b ? b.lift : 1);
      const o = { h: h + (bs.h - h) * m, alpha: (s.alpha + (bs.alpha - s.alpha) * m) * a, scale: 1 + (bs.scale - 1) * m };
      // 跟着光标出了棋盘：画在飞行层上（盖住整个窗口），不被棋盘画布切掉
      const fo = m > 0 && (x < 0 || y < 0 || x > c.W || y > c.H) ? c.fly : null;
      if (fo) A.draw(fo.g, fo.x0 + x, fo.y0 + y, s.color, { ...o, at: [x, y] });
      else A.draw(c.g, x, y, s.color, o);
      s.last = { x, y, o, fly: !!fo };
      return (L || m >= 1 || m <= 0) && (L || k >= 1) && a >= 1 && p.still && (!b || L);
    },
  });
  return true;
}

/**
 * 象棋选着的子：抬到 1.8、呼吸（不跟鼠标）。cell null 就收起（这时 putDown：0.13 秒落回去，moved 为真时不落——走子接着从 1.8 起）。
 * 回 { drawn: 效果层在画, h: 现在多高 }。「关」时不挂，棋盘直接画抬起的样子。
 * @param {{ point(i: number): { x: number, y: number, step: number }, draw(g: any, x: number, y: number, v: number, o: object): void,
 *   lift(cells: number[], on: boolean): void }} A
 */
export function selectHold(A, key, { cell, piece, moved = false }) {
  const feel = current;
  const st = hands.get(key);
  if (!feel || motion() === "off" || cell === null || cell === undefined || cell < 0) {
    let h = 0;
    if (feel && st && feel.holding(key)) {
      h = selectPose(feel.holdT(key), motion()).h;
      feel.release(key);
      hands.delete(key);
      if (!moved && motion() !== "off") {
        const P = A.point(st.cell);
        const h0 = h;
        // 选着时那一格已经拿着了（棋盘不画），落完再交回去
        const pc = st.piece;
        let off = false;
        feel.play({
          dur: DUR.put,
          frame(c, t) {
            A.draw(c.g, P.x, P.y, pc, { h: putDown(t, h0), cell: st.cell });
          },
          done() {
            if (off) return;
            off = true;
            A.lift([st.cell], false);
          },
        });
      } else A.lift([st.cell], false);
    }
    return { drawn: false, h };
  }
  if (st && st.cell !== cell) selectHold(A, key, { cell: null, piece: st.piece });
  const cur = hands.get(key);
  if (!cur || !feel.holding(key)) {
    hands.set(key, { cell, piece });
    A.lift([cell], true);
  }
  const P = A.point(cell);
  feel.hold(key, {
    frame(c, t) {
      const s = selectPose(t, c.motion);
      A.draw(c.g, P.x + s.ox * P.step, P.y + s.oy * P.step, piece, { h: s.h, tilt: s.tilt, cell });
      return s.settled;
    },
  });
  return { drawn: true, h: selectPose(feel.holdT(key), motion()).h };
}
