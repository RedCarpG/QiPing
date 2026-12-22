// @ts-check
// 游历一关的规则（docs/board-games/journey-design.md §4.4「卡是规则模块里的开关」）：手上的卡 + 这一关带的（关主的规则）→ 一份开关，
// 按「哪一方」查（你受禁手只管你、她受禁手只管她）。没有卡时就是游历的规矩：15 路、黑先、正好五个才算赢（长连不算），不禁手。
// 卡和卡按固定顺序合（§4.4）：开局摆法（小盘、先手）→ 合法着（禁手、石头）→ 判胜（长连）→ 引擎参数（浅算、镜像，在 her.js）。
// 不碰 DOM；页面、插件、模拟、单测共用。

import { BLACK, DIRS, EMPTY, SIZE, WHITE, inside, other } from "../gomoku-rules.js";
import { LEND_ALL } from "../gomoku-ai.js";
import { forbidden } from "../renju.js";
import { rng, salt, shuffled, waysMade } from "./cards.js";

/** 石头（落石、小盘外圈）：谁都不能下，线上算挡住（gomoku-ai.js 的形表、solvers/gomoku.js 都把 3 当挡住）。 */
export const ROCK = 3;
export const CENTER = 7 * SIZE + 7;
/** 镜像开局管她前几手（初 / 精）。 */
export const MIRROR_MOVES = 2;
export const MIRROR_FINE = 3;
/** 每下几手落一块。 */
export const ROCK_EVERY = 10;
/** 落石磨过：每几手落一块。 */
export const ROCK_EVERY_FINE = 8;
/** 小盘（13 路）的一盘限手多几手：地方小了她更好挡。 */
export const SMALL_LIMIT = 4;
/** 题里靠卡最多多几手。 */
export const ROOMY_MAX = 3;
/** 小盘的局、精英的局她在梯子上低几级（光多几手不够：小盘上她挡得住，多 12 手也只多赢一点）。 */
export const SMALL_RUNG = 1;
/** 成路「石墙」：每盘开局你先摆几块石头。 */
export const WALL_ROCKS = 1;
/** 成路「宽限」：局的限手多几手、守少守几手。 */
export const GRACE_LIMIT = 8;
export const GRACE_SURVIVE = 3;
/** 借石：初一条线借一块，精不限几块（gomoku-ai.js 的 shapesAt 认的 lend）。 */
export const LEND = 1;
export { LEND_ALL };
/** 蓄势的子能摆的星位：四个角上的星和天元。 */
export const STARS = [3 * SIZE + 3, 3 * SIZE + 11, 11 * SIZE + 3, 11 * SIZE + 11, CENTER];

/**
 * 开关。cards：这一关起作用的卡（手上的 + 关主带的）；you：你执哪一方；type：puzzle | game。
 * 卡只在它 applies 里写了的关里起作用（cards.js），这里按 type 过一遍。
 * fine：磨过（「精」）的卡（底子，一趟 v2 起）：先手那颗在天元、双子两颗不限、镜像管她前 3 手（模拟以前削掉的强版本）；
 *   路数那一步加的：落石的落点你挑、投石两次、她执白也受禁手、只有你的长连算、浅算连冲四也只看 2 步、宽裕多 3 手。
 * hand：手上的卡（不算关主带的、赌注背的），成没成路按它算（cards.js 的 waysMade）；没给就是没有成路（旧一趟、单测）。
 * charge：蓄势攒了几颗（run.js 记在这一关上），带着「蓄势」的一盘开局摆上。
 */
export function rulesOf(cards, { you = BLACK, type = "game", seed = 0, node = "", fine = [], hand = [], charge = 0 } = {}) {
  const on = (id) => cards.includes(id);
  const honed = (id) => on(id) && fine.includes(id);
  const her = other(you);
  const isGame = type !== "puzzle";
  const made = isGame ? waysMade(hand) : [];
  return {
    you,
    her,
    type,
    exact: !on("overline"),
    // 「长连也算」磨过：一盘里她的长连不算（只认正好五个），你的照算
    exactHer: isGame && honed("overline"),
    // 连珠只管黑：黑是你、带着「你受禁手」，或者黑是她、带着「她受禁手」
    renju: (you === BLACK && on("yourRenju")) || (her === BLACK && on("herRenju")),
    // 「她受禁手」磨过：一盘里她执白也受（判的时候把黑白对调，白就成了受禁手的黑；her.js 给她算的时候也对调）
    renjuHer: isGame && her === WHITE && honed("herRenju"),
    small: on("small"),
    rocks: isGame && on("rocks"),
    // 你手上带着落石：落点你挑（关主多带的那一条不在你手上，照旧开局定好落点）；磨过每 8 手一块
    rocksPick: isGame && on("rocks") && (hand.includes("rocks") || honed("rocks")),
    rockEvery: isGame && honed("rocks") ? ROCK_EVERY_FINE : ROCK_EVERY,
    // 借石（第 4 步）：石头在你的连线里算你的子（判胜按「哪一方」认，她的估值也知道）；题里不起作用（求解器不认）
    lend: isGame && on("borrow") ? (honed("borrow") ? LEND_ALL : LEND) : 0,
    lendHer: 0,
    toss: isGame && on("toss") ? (honed("toss") ? 2 : 1) : 0,
    // 题里：双子、浅算各多错一次；先手是头一手下错不算
    spare: isGame ? 0 : (on("double") ? 1 : 0) + (on("shallow") ? 1 : 0),
    firstFree: !isGame && on("first"),
    charge: isGame && on("charge") ? Math.max(0, charge | 0) : 0,
    mirror: isGame && on("mirror"),
    mirrorMoves: isGame && on("mirror") ? (honed("mirror") ? MIRROR_FINE : MIRROR_MOVES) : 0,
    shallow: isGame && on("shallow"),
    shallowFine: isGame && honed("shallow"),
    first: isGame && on("first"),
    firstFine: isGame && honed("first"),
    blind: on("blind"),
    // 题里多几手：宽裕 2（磨过 3），落石、借石、镜像开局各 1；一共最多 ROOMY_MAX。一盘里宽裕也多这么多手
    roomy: isGame ? 0 : Math.min(ROOMY_MAX, (on("roomy") ? (honed("roomy") ? 3 : 2) : 0) + ["rocks", "borrow", "mirror"].filter(on).length),
    roomyGame: isGame && on("roomy") ? (honed("roomy") ? 3 : 2) : 0,
    double: isGame && on("double") ? 1 : 0,
    doubleFree: isGame && honed("double"),
    undo: on("undo") ? 1 : 0,
    // 题里投石当一次预判用（标她最想应的点），磨过两次
    foresee: (on("foresee") ? 1 : 0) + (!isGame && on("toss") ? (honed("toss") ? 2 : 1) : 0),
    // 成路（手上同一路 3 张）：石墙、先机、宽限
    wall: made.includes("stone") ? WALL_ROCKS : 0,
    edge: made.includes("lead"),
    grace: made.includes("ban"),
    seed: salt(seed >>> 0, `rocks:${node}`),
  };
}

/** 小盘：外面一圈当石头（15 路 → 13 路）。 */
export const onRing = (i) => {
  const x = i % SIZE;
  const y = (i - x) / SIZE;
  return x === 0 || y === 0 || x === SIZE - 1 || y === SIZE - 1;
};

/** 空盘（小盘时外圈摆上石头）。 */
export function baseCells(rules) {
  const cells = new Int8Array(SIZE * SIZE);
  if (rules.small) for (let i = 0; i < cells.length; i++) if (onRing(i)) cells[i] = ROCK;
  return cells;
}

/** 落石的落点顺序（种子定，开局就算好）：离天元 5 格以内的格子洗一遍；第 k 块落在顺序里第一个空着的。 */
export function rockOrder(rules) {
  const r = rng(rules.seed);
  const near = [];
  for (let i = 0; i < SIZE * SIZE; i++) {
    const x = i % SIZE;
    const y = (i - x) / SIZE;
    if (Math.abs(x - 7) <= 5 && Math.abs(y - 7) <= 5 && i !== CENTER) near.push(i);
  }
  return shuffled(near, r);
}

/** 下一块石头落在哪（现在盘上第一个空着的）。 */
export function nextRock(cells, order) {
  for (const i of order) if (cells[i] === EMPTY) return i;
  return null;
}

/** color 下 i 合不合规则：空格、不是石头、黑受禁手时不是禁手点。回 null（能下）或者原因。 */
export function whyNot(cells, i, color, rules) {
  if (!(i >= 0 && i < SIZE * SIZE)) return "出界了";
  if (cells[i] === ROCK) return "这里是石头";
  if (cells[i] !== EMPTY) return "这里已有棋子";
  if ((rules.renju && color === BLACK) || (rules.renjuHer && color === rules.her)) {
    const f = forbidden(color === BLACK ? cells : swapped(cells), i);
    if (f) return `禁手（${f === "33" ? "三三" : f === "44" ? "四四" : "长连"}）`;
  }
  return null;
}

/** 黑白对调的一份（石头不动）：白受禁手时用——连珠的判定只认黑。 */
export function swapped(cells) {
  const out = new Int8Array(cells.length);
  for (let k = 0; k < cells.length; k++) out[k] = cells[k] === BLACK ? WHITE : cells[k] === WHITE ? BLACK : cells[k];
  return out;
}

/**
 * i（已经下了 color）连成了没有：回连成的那几格（按格子号排），没有回 null。
 * 游历的规矩只认正好五个；「长连也算」时五个以上都算；连珠的黑只认正好五个。
 * 借石（lend）：石头在 color 的连线里算它的子——过 i 的五格里全是 color 的子或石头、石头不超过能借的块数就算；
 * 正好五个时，五格两头挨着的不能是 color 的子（挨着的是石头不算长连：借不借由你）。回的那几格含借的石头。
 */
export function fiveAt(cells, i, color, rules) {
  const x = i % SIZE;
  const y = (i - x) / SIZE;
  const exact = rules.exact || (rules.renju && color === BLACK) || ((rules.exactHer || rules.renjuHer) && color === rules.her);
  const lend = lendFor(rules, color);
  if (lend) return borrowedFive(cells, x, y, color, exact, lend);
  for (const [dx, dy] of DIRS) {
    const run = [i];
    for (const s of [1, -1]) {
      let cx = x + dx * s;
      let cy = y + dy * s;
      while (inside(cx, cy) && cells[cy * SIZE + cx] === color) {
        run.push(cy * SIZE + cx);
        cx += dx * s;
        cy += dy * s;
      }
    }
    if (exact ? run.length === 5 : run.length >= 5) return run.sort((a, b) => a - b);
  }
  return null;
}

/** color 能借几块石头（借石）。 */
export const lendFor = (rules, color) => (color === rules.you ? (rules.lend ?? 0) : color === rules.her ? (rules.lendHer ?? 0) : 0);
/** 给引擎的那一份：{ [color]: 能借几块 }（没人借回 null）。 */
export function lendMap(rules) {
  if (!rules.lend && !rules.lendHer) return null;
  return { [rules.you]: rules.lend ?? 0, [rules.her]: rules.lendHer ?? 0 };
}

/** 借石的判胜（fiveAt 用）：每个方向上过 (x, y) 的五格窗口挨个看。 */
function borrowedFive(cells, x, y, color, exact, lend) {
  const at = (cx, cy) => (inside(cx, cy) ? cells[cy * SIZE + cx] : -1);
  const most = lend >= LEND_ALL ? Infinity : lend;
  for (const [dx, dy] of DIRS) {
    for (let s = -4; s <= 0; s++) {
      const win = [];
      let rocks = 0;
      let ok = true;
      for (let k = s; k < s + 5; k++) {
        const v = at(x + dx * k, y + dy * k);
        if (v === color) win.push((y + dy * k) * SIZE + x + dx * k);
        else if (v === ROCK && rocks < most) {
          rocks++;
          win.push((y + dy * k) * SIZE + x + dx * k);
        } else {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      if (exact && (at(x + dx * (s - 1), y + dy * (s - 1)) === color || at(x + dx * (s + 5), y + dy * (s + 5)) === color)) continue;
      return win.sort((a, b) => a - b);
    }
  }
  return null;
}

/** 关于天元的对称点（镜像开局）。 */
export const mirrorOf = (i) => SIZE * SIZE - 1 - i;

export { BLACK, WHITE, EMPTY, SIZE };
