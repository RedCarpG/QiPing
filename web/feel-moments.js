// @ts-check
// 关键时刻的动作曲线和挑子（「E5」，设计 docs/board-games-feel.md §6 E5、§10.3、§10.4、§11.5；样子见 docs/board-games-ui.md「关键时刻」）。
// 全是纯函数：给「这一下开始以后过了多少毫秒」回高度、偏移；给棋盘回该亮哪几颗、该用哪种将军。起效果在 web/feel-key.js。
// 单位同 web/feel-moves.js：偏移按「格」，高度按子的半径（web/feel-light.js 的 HEIGHT）。动效三档：normal 全有；less 不弹不浮不震不推；off 不播。

import { springKick, springStep } from "./feel-physics.js";
import { HEIGHT } from "./feel-light.js";
import { clamp, dropCurve } from "./feel-moves.js";

const easeOut = (k) => 1 - Math.pow(1 - k, 3);
const easeInOut = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
/** t 在 [a, a + d] 里走 0 → 1。 */
export const seg = (t, a, d) => clamp((t - a) / d);

// ── 连五：关键一手 + 「敲」 ─────────────────────────────

/**
 * 关键一手（赢的那一手，五子棋）的时间（毫秒）：举高 up（到 HEIGHT.key 3.6）→ 屏气 hold → 拍下 fall → impact 那一刻四周的子被震起来、整盘一颤
 * → knock 起五颗从头到尾依次「敲」一下（隔 gap、每颗 tap）→ dots 起每颗一点 → dur 播完。R：震得到的半径（格）。
 * less：从 1.2 直接落下，不震不敲，点依次出来，lessDur 播完。
 */
export const KEY = Object.freeze({ up: 200, hold: 220, fall: 140, impact: 560, knock: 980, gap: 80, tap: 220, dots: 1100, dot: 120, dur: 1750, R: 3.2, less: 180, lessDur: 700 });

/**
 * 关键一手那颗子：dir 1 从你那边（下方）来、-1 从她那边来。回 { h, squash, dy（格，离落点）, landed }。
 * 拍下去比平常重：压扁 14%、弹起 0.28、再小弹一次（§10.3「关键一手」）。
 */
export function keyPose(t, { dir = 1, motion = "normal" } = {}) {
  if (motion !== "normal") {
    const d = dropCurve(t, { h0: HEIGHT.hover, fall: KEY.less, less: true });
    return { h: d.h, squash: d.squash, dy: (1 - easeOut(clamp(t / KEY.less))) * 0.2 * dir, landed: d.landed };
  }
  if (t < KEY.up) {
    const k = easeOut(t / KEY.up);
    return { h: 2.4 + (HEIGHT.key - 2.4) * k, squash: 1, dy: (1 - k) * 0.9 * dir, landed: false };
  }
  if (t < KEY.up + KEY.hold) return { h: HEIGHT.key + 0.06 * Math.sin((t - KEY.up) / 60), squash: 1, dy: 0, landed: false };
  const d = dropCurve(t - KEY.up - KEY.hold, { h0: HEIGHT.key, fall: KEY.fall, bounce: 0.28, press: 0.14, settle: 170 });
  return { h: d.h, squash: d.squash, dy: 0, landed: d.landed };
}

/** 落点四周 d 格（< R）的子被震起来：越远越晚、越轻。 */
export function quakeH(t, d, impact = KEY.impact) {
  const kt = t - impact - 15 - d * 40;
  return kt > 0 && kt < 200 ? 0.85 * Math.max(0, 1 - d / 3.4) * Math.sin((Math.PI * kt) / 200) : 0;
}

/** 五颗里第 k 颗（按敲的顺序）被「敲」一下：轻跳到 1 再落（影子跟着）。 */
export function knockH(t, k) {
  const kw = t - KEY.knock - k * KEY.gap;
  return kw > 0 && kw < KEY.tap ? Math.sin((Math.PI * kw) / KEY.tap) : 0;
}

/** 第 k 颗上那一点出来了多少（0 … 1）。 */
export const dotA = (t, k, motion = "normal") => (motion === "normal" ? seg(t, KEY.dots + k * KEY.gap, KEY.dot) : seg(t, KEY.less + 60 + k * KEY.gap, KEY.dot));

/** 「敲」的顺序：从离赢的那一颗最远的一头敲到它（line 是连成的格子，cell 是赢的那一手）。 */
export function knockOrder(line, cell) {
  const s = [...line];
  return s.indexOf(cell) >= 0 && s.indexOf(cell) < s.length / 2 ? s.reverse() : s;
}

// ── 将军：按棋子 ─────────────────────────────

/**
 * 四种将军的参数（§11.5）。carry：走子（拿起 lift、平移 carry、落下 fall，h1 拿多高）；late：力打到将身上比落下晚多少；
 * push：将被冲开多远（格）；spring：将回位的弹簧；force：四周的子（R 半径格、push 推多远、hop 跳多高、king 将跳多高、trem 整盘震几像素）。
 * 「重」档的共同部分（将一跳一颤、四周的子被推开再弹回、整盘一震）照 HEAVY；兵自己一份（最轻）。
 */
export const HEAVY = Object.freeze({ R: 11, push: 0.2, hop: 0.5, king: 1.2, trem: 3 });
export const CHECK = Object.freeze({
  che: { carry: { lift: 140, move: 280, fall: 140, h1: 1.5 }, late: 60, push: 0.28, spring: { w: 26, zeta: 0.32 }, force: HEAVY },
  ma: { carry: { lift: 160, move: 340, fall: 150, h1: 2.2 }, late: 0, push: 0.24, spring: { w: 26, zeta: 0.32 }, force: HEAVY, pre: 1.6 },
  pao: { carry: { lift: 140, move: 260, fall: 140, h1: 1.5 }, late: 150, push: 0.16, spring: { w: 26, zeta: 0.32 }, force: HEAVY, pre: 1.6 },
  bing: { carry: { lift: 90, move: 150, fall: 100, h1: 0.7 }, late: 0, push: 0.5, spring: { w: 15, zeta: 0.62 }, force: { R: 2.6, push: 0.08, hop: 0.15, king: 0.4, trem: 1.2 } },
});
export const CHECK_DUR = 1500;
export const CHECK_LESS = 520;

/** 一跳（240 毫秒）再小跳一下（100 毫秒）。 */
export const hop1 = (kt, A) => (kt <= 0 ? 0 : kt < 240 ? A * Math.sin((Math.PI * kt) / 240) : kt < 340 ? A * 0.25 * Math.sin((Math.PI * (kt - 240)) / 100) : 0);

/** 将军的走子：拿起 → 平移（中途抬 0.5 划弧；马抬到 2.2）→ 落下压实。回 { k（平移走了多少 0 … 1）, h, squash, impact }。 */
export function checkCarry(t, kind, motion = "normal") {
  const c = CHECK[kind].carry;
  const L = motion !== "normal";
  const lift = L ? 100 : c.lift;
  const move = L ? 220 : c.move;
  const fall = L ? 120 : c.fall;
  const h1 = L ? Math.min(1.5, c.h1) : c.h1;
  const impact = lift + move + fall;
  if (t < lift) return { k: 0, h: h1 * easeOut(t / lift), squash: 1, impact };
  if (t < lift + move) {
    const k = easeInOut((t - lift) / move);
    return { k, h: h1 + (L ? 0 : 0.5) * Math.sin(Math.PI * k), squash: 1, impact };
  }
  const d = dropCurve(t - lift - move, { h0: h1, fall, bounce: L ? 0 : kind === "ma" ? 0.16 : 0.12, settle: 110, press: kind === "ma" ? 0.12 : 0.07, less: L });
  return { k: 1, h: d.h, squash: d.squash, impact };
}

/** 力打到将身上的时刻（毫秒）：炮要先穿过炮架、车顺着那条线冲过去，晚一点。 */
export const arriveAt = (kind, motion = "normal") => {
  const c = CHECK[kind].carry;
  return motion !== "normal" ? 440 : c.lift + c.move + c.fall + CHECK[kind].late;
};

/**
 * 将被打的样子：ux、uy 是从攻来的那颗子指向将的方向（单位向量），回 { dx, dy（格）, h }。
 * 车冲得往后一顿，马从来的方向斜着撞开，炮晚一拍，兵往后挪半步再慢慢回（弹簧阻尼大）。
 */
export function kingHit(t, kind, ux, uy, motion = "normal") {
  if (motion !== "normal") return { dx: 0, dy: 0, h: 0 };
  const P = CHECK[kind];
  const kt = t - arriveAt(kind);
  const sp = P.push * springKick(kt, P.spring);
  const jit = 0.05 * springKick(kt, { w: 55, zeta: 0.25 });
  return { dx: ux * sp + jit, dy: uy * sp, h: hop1(kt, P.force.king) };
}

/** 四周的子（离将 d 格、往外的单位向量 ox、oy）被内力推开再弹回、轻轻一跳。回 { dx, dy, h }。 */
export function pushed(t, kind, d, ox, oy, motion = "normal") {
  if (motion !== "normal") return { dx: 0, dy: 0, h: 0 };
  const F = CHECK[kind].force;
  if (d >= F.R) return { dx: 0, dy: 0, h: 0 };
  const kt = t - arriveAt(kind) - d * 35;
  const A = F.push * (1 - d / F.R) * springKick(kt, { w: 28, zeta: 0.4 });
  return { dx: ox * A, dy: oy * A, h: hop1(kt, F.hop * (1 - d / F.R)) };
}

/** 炮架先被震得高高一跳。 */
export const screenH = (t, motion = "normal") => (motion !== "normal" ? 0 : hop1(t - (CHECK.pao.carry.lift + CHECK.pao.carry.move + CHECK.pao.carry.fall) - 10, 0.9));

/** 车：车和将之间那条格线像被拨的琴弦，左右抖几下停住。s 是沿线的位置（0 … 1），k 是落下以后过了多久；回偏移（格）。 */
export function stringOff(s, k, ph = 0) {
  if (k <= 0 || k >= 900) return 0;
  const decay = Math.exp(-k / 260);
  return 0.16 * decay * (Math.sin(Math.PI * s) * Math.sin((k / 1000) * 2 * Math.PI * 7 + ph) + 0.3 * Math.sin(2 * Math.PI * s) * Math.sin((k / 1000) * 2 * Math.PI * 13 + ph));
}
/** 琴弦抖着的时候亮多少（残影那一道淡一些）。 */
export const stringA = (k) => (k <= 0 || k >= 900 ? 0 : Math.min(1, Math.exp(-k / 260) * 1.4));

// 象棋的格子号：rank * 9 + file（web/xiangqi-rules.js）。子：(color << 3) | type；type 1 将、4 马、5 车、6 炮、7 兵。
const T_KING = 1;
const T_KNIGHT = 4;
const T_ROOK = 5;
const T_CANNON = 6;
const T_PAWN = 7;
const fileOf = (s) => s % 9;
const rankOf = (s) => (s / 9) | 0;

/**
 * 谁在将 king 这颗将（格子号）：回 [{ s, kind, screen? }]（kind：che / ma / pao / bing；炮带炮架那一格）。
 * 只看几何（不管走不走得了），和规则里的「将军」一样：车一条线中间没子；马不别腿；炮中间正好一个子；兵在将的前面或旁边（过了河）。
 */
export function checkersOf(cells, king) {
  const kp = cells[king];
  if (!kp || (kp & 7) !== T_KING) return [];
  const me = (kp >> 3) & 1;
  const kf = fileOf(king);
  const kr = rankOf(king);
  const out = [];
  const foe = (s) => cells[s] && ((cells[s] >> 3) & 1) !== me;
  const at = (f, r) => (f < 0 || f > 8 || r < 0 || r > 9 ? -1 : r * 9 + f);
  // 车、炮：四条线
  for (const [df, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    let n = 0;
    let screen = -1;
    for (let f = kf + df, r = kr + dr; at(f, r) >= 0; f += df, r += dr) {
      const s = at(f, r);
      if (!cells[s]) continue;
      const t = cells[s] & 7;
      if (n === 0 && foe(s) && t === T_ROOK) out.push({ s, kind: "che" });
      if (n === 1 && foe(s) && t === T_CANNON) out.push({ s, kind: "pao", screen });
      if (n === 0) screen = s;
      if (++n > 1) break;
    }
  }
  // 马：日字，别腿的那一格（靠马那边）要空
  for (const [df, dr] of [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]]) {
    const s = at(kf + df, kr + dr);
    if (s < 0 || !foe(s) || (cells[s] & 7) !== T_KNIGHT) continue;
    const leg = at(kf + df - Math.sign(df) * (Math.abs(df) === 2 ? 1 : 0), kr + dr - Math.sign(dr) * (Math.abs(dr) === 2 ? 1 : 0));
    if (leg >= 0 && !cells[leg]) out.push({ s, kind: "ma" });
  }
  // 兵：红兵往 rank 大的走，黑卒往 rank 小的走；将在它前面或旁边
  for (const [df, dr] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
    const s = at(kf + df, kr + dr);
    if (s < 0 || !foe(s) || (cells[s] & 7) !== T_PAWN) continue;
    const pc = (cells[s] >> 3) & 1;
    const fwd = pc === 0 ? 1 : -1;
    // 兵在 s，将在 king：前面是 king = s 往前一步；旁边要过了河
    const ahead = -dr === fwd && df === 0;
    const crossed = pc === 0 ? rankOf(s) >= 5 : rankOf(s) <= 4;
    if (ahead || (dr === 0 && crossed)) out.push({ s, kind: "bing" });
  }
  return out;
}

const PRIORITY = { che: 0, pao: 1, ma: 2, bing: 3 };
/**
 * 这一步的将军按哪种播（§11.5「双将、其他子按最主要那个子来」）：走的那颗在将就按它；不然（闪将）按将得最凶的那颗（车 > 炮 > 马 > 兵）。
 * 回 { kind, from（力从哪一格来）, screen?, mover（走的那颗是不是就是它） } 或 null（没在将）。
 */
export function checkKind(cells, king, to) {
  const list = checkersOf(cells, king);
  if (!list.length) return null;
  const own = list.find((c) => c.s === to);
  const main = own ?? [...list].sort((a, b) => PRIORITY[a.kind] - PRIORITY[b.kind])[0];
  return { kind: main.kind, from: main.s, ...(main.kind === "pao" ? { screen: main.screen } : {}), mover: !!own };
}

// ── 大错被拦：景深 ─────────────────────────────

/**
 * 大错被拦的景深（§11.5）：0.25 秒糊开（模糊 2.4 像素、饱和度 −35%、透明度 −30%），停到 0.65 秒（停 0.4 秒），0.45 秒里慢慢回清，共 1.1 秒。
 * 回 0 … 1（多糊）。less：只变淡（不模糊），同样的包络。
 */
export const BLOCK = Object.freeze({ in: 250, hold: 650, out: 450, dur: 1100, blur: 2.4, sat: 0.35, fade: 0.3, lift: 0.3 });
export const dofK = (t) => easeOut(seg(t, 0, BLOCK.in)) * (1 - easeInOut(seg(t, BLOCK.hold, BLOCK.out)));
/** 要紧的几颗轻轻抬起一点（0.3），回清时放回去。 */
export const keyLift = (t, motion = "normal") => (motion !== "normal" ? 0 : BLOCK.lift * easeOut(seg(t, 80, 260)) * (1 - easeInOut(seg(t, BLOCK.hold, BLOCK.out))));
/** 棋盘那一层的 CSS（k 是 dofK）。 */
export const plateStyle = (k, motion = "normal") =>
  k <= 0.001 ? { filter: "", opacity: "" } : { filter: motion === "normal" ? `blur(${(BLOCK.blur * k).toFixed(2)}px) saturate(${(1 - BLOCK.sat * k).toFixed(2)})` : "", opacity: (1 - BLOCK.fade * k).toFixed(3) };

/**
 * 五子棋被拦时亮哪几颗（§11.5）：放上你那颗以后她最凶的那条线（threats() 的 stones、能连的点），子取离那几点最近的三颗、点取两个。
 * her 是她的颜色；reply 是她的最佳应手（分析里来的，没有她现成的线时用：下了那一手以后再找线）。threatsOf 注入（web/gomoku-analysis.js 的 threats）。
 * 回 { keys: 格子[≤ 3], points: 格子[≤ 2] }。
 */
export function gomokuFocus(cells, cell, you, her, reply, threatsOf) {
  const c = Int8Array.from(cells);
  c[cell] = you;
  const RANK = { open4: 4, four: 3, open3: 2, three: 1 };
  const pick = (list) => list.filter((t) => t.color === her).sort((p, q) => RANK[q.shape] - RANK[p.shape] || q.stones.length - p.stones.length)[0];
  let t = pick(threatsOf(c));
  let extra = [];
  if (!t && reply !== null && reply !== undefined && reply >= 0 && !c[reply]) {
    const c2 = Int8Array.from(c);
    c2[reply] = her;
    t = pick(threatsOf(c2).filter((x) => x.stones.includes(reply)));
    extra = [reply];
  }
  if (!t) return { keys: [], points: reply !== null && reply !== undefined && reply >= 0 ? [reply] : [] };
  const pts = [...extra, ...(t.five.length ? t.five : t.open4.length ? t.open4 : t.four)].filter((p, k, a) => a.indexOf(p) === k).slice(0, 2);
  const size = Math.round(Math.sqrt(cells.length));
  const dist = (a, b) => Math.hypot((a % size) - (b % size), Math.floor(a / size) - Math.floor(b / size));
  const near = (s) => Math.min(...pts.map((p) => dist(s, p)), 99);
  const keys = t.stones.filter((s) => !extra.includes(s)).sort((a, b) => near(a) - near(b)).slice(0, 3);
  return { keys, points: pts };
}

// ── 好棋 ─────────────────────────────

/**
 * 好棋（§11.5）：圆相 ring 起笔、写 ringDur；字 text 起从子旁边弹出来（弹簧冲过一点再回来）、往上漂 rise 格、fadeAt 起慢慢淡掉，dur 播完。
 * less：圆相照写，字不弹不浮（直接在、照样淡掉）。
 */
export const GOOD = Object.freeze({ ring: 120, ringDur: 260, text: 200, rise: 1.1, riseDur: 900, fadeAt: 820, fade: 280, dur: 1300 });
/** 字的样子：回 { s（大小）, a（不透明）, up（往上漂了几格） }。 */
export function goodText(t, motion = "normal") {
  const k = t - GOOD.text;
  if (k <= 0) return { s: 0, a: 0, up: 0 };
  const L = motion !== "normal";
  return { s: L ? 1 : springStep(k), a: clamp(k / 80) * (1 - seg(k, GOOD.fadeAt, GOOD.fade)), up: L ? 0 : GOOD.rise * easeOut(seg(k, 0, GOOD.riseDur)) };
}
/** 圆相写了多少（0 … 1）。 */
export const goodRing = (t) => easeOut(seg(t, GOOD.ring, GOOD.ringDur));

// ── 什么时候算好棋（只看这一手的分析，和插件 src/ 里她夸你的那一条同一个标准；测试 test/feel-e5.test.ts 对着 src 的阈值查） ─────

/** 用了帮助的（提示、威胁点、照着推荐下；被拦一下不算）好棋不夸——那是老师教的（src/plies.ts 的 aidedBy）。 */
export const aided = (help) => !!help && [...help].some((h) => h !== "confirm");
/** 五子棋（src/moments.ts 的 you-good）：前 4 手不算；这手差 ≤ 3 分，局势涨 ≥ 25 或成了活四、四三、双活三。 */
export const GOOD_GOMOKU = Object.freeze({ quiet: 4, diff: 3, gain: 25, labels: ["open4", "four-three", "double-three"] });
export function gomokuGood(ply, help) {
  const t = GOOD_GOMOKU;
  if (!ply || ply.by !== "you" || ply.turn <= t.quiet || aided(help)) return false;
  return (ply.diff ?? 99) <= t.diff && (ply.score - ply.before >= t.gain || t.labels.includes(ply.label));
}
/** 围棋（src/go-guide.ts 的 good）：前几手不算（9 路 4 手，别的 10 手）；这手有战术上的好（吃掉、救活 ≥ 4 子，web/go-analysis.js）。 */
export function goGood(ply, size, help) {
  if (!ply || ply.by !== "you" || aided(help)) return false;
  const early = ply.turn <= (size <= 9 ? 4 : 10);
  return !early && !!ply.good?.length;
}
/** 象棋（src/xiangqi-moments.ts 的 you-good）：开局库里、前 5 回合不算；损失 ≤ 20、走的就是最好的那步，局势涨 ≥ 15、解了杀、闪击或捉双。 */
export const GOOD_XQ = Object.freeze({ quietRounds: 5, loss: 20, gain: 15 });
export function xiangqiGood(ply, { round = 99, book = false } = {}, help) {
  const t = GOOD_XQ;
  if (!ply || ply.by !== "you" || book || round <= t.quietRounds || aided(help)) return false;
  return (
    ply.loss !== null &&
    ply.loss !== undefined &&
    ply.loss <= t.loss &&
    ply.best?.[0]?.move === ply.move &&
    (ply.score - ply.before >= t.gain || (ply.mateBefore < 0 && ply.mate >= 0) || !!ply.labels?.includes("discover") || !!ply.labels?.includes("fork"))
  );
}

/**
 * 围棋被拦时亮哪几颗（§11.5「围棋按 go-analysis 的战术错」）：cells 已经放上你那颗；errors 是 tactics() 的战术错（stones 是出事的那块）。
 * keys：贴着那块的她的子（离你那一手最近的三颗）；points：那块还剩的气（她下在那里就吃 / 叫吃，最近的两点），没有就用错里的 at。
 */
export function goFocus(cells, size, cell, you, errors) {
  const e = errors?.find((x) => x.stones?.length);
  if (!e) return { keys: [], points: [] };
  const her = 3 - you;
  const keys = new Set();
  const libs = new Set();
  for (const s of e.stones) {
    const x = s % size;
    const y = Math.floor(s / size);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
      const j = ny * size + nx;
      if (cells[j] === her) keys.add(j);
      else if (!cells[j]) libs.add(j);
    }
  }
  const dist = (a) => Math.hypot((a % size) - (cell % size), Math.floor(a / size) - Math.floor(cell / size));
  const by = (a, b) => dist(a) - dist(b) || a - b;
  const pts = [...libs].sort(by).slice(0, 2);
  if (!pts.length && e.at !== undefined && e.at >= 0 && !cells[e.at]) pts.push(e.at);
  return { keys: [...keys].sort(by).slice(0, 3), points: pts };
}

/**
 * 象棋被拦时亮哪几颗：after 是你这一步以后的分析（best：她的应着，按好坏排）。keys：她最好那一着要动的子、它要吃的子、第二着要动的子；
 * points：这两着的落点（有子也洇）。格子号同 web/xiangqi-rules.js（from = m & 127、to = m >> 7）。
 */
export function xiangqiFocus(cells, after) {
  const best = (after?.best ?? []).filter((b) => typeof b.move === "number" && b.move >= 0).slice(0, 2);
  const keys = [];
  const points = [];
  const add = (list, s) => {
    if (s >= 0 && !list.includes(s)) list.push(s);
  };
  best.forEach((b, k) => {
    const from = b.move & 127;
    const to = b.move >> 7;
    add(keys, from);
    if (k === 0 && cells[to]) add(keys, to);
    add(points, to);
  });
  return { keys: keys.filter((s) => cells[s]).slice(0, 3), points: points.slice(0, 2) };
}

/**
 * 将军的朱晕：力打到将身上那一下，将底下的纸洇开一团淡朱（朱砂滴进宣纸）。
 * grow 毫秒洇到最大（半径 r0 → r1 格、浓到 peak），再慢慢退到 rest；这一下播完就是 rest，棋盘接着画这一层（被将着的时候一直在，应将以后撤）。
 * 「少」：只淡入（80 毫秒），不洇开（半径直接是 r1）。arr：力到将身上的时刻；dur：这一下多长。回 { a, r（格） }。
 */
export const BLOOM = Object.freeze({ grow: 260, peak: 0.55, rest: 0.22, r0: 0.6, r1: 1.35, hold: 400 });
export function bloomAt(t, arr, dur, motion = "normal") {
  const k = t - arr;
  if (k <= 0) return { a: 0, r: 0 };
  const B = BLOOM;
  if (motion !== "normal") return { a: B.rest * clamp(k / 80), r: B.r1 };
  const e = easeOut(clamp(k / B.grow));
  const fade = seg(t, arr + B.hold, Math.max(1, dur - arr - B.hold));
  return { a: B.peak * e * (1 - (1 - B.rest / B.peak) * fade), r: B.r0 + (B.r1 - B.r0) * e };
}
