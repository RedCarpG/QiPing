// @ts-check
// 围棋游历一关的规则（docs/board-games/journey-design.md §4.4，R4）：手上的卡 + 关主带的 → 一份开关。
// 卡和卡按固定顺序合（§4.4）：开局摆法（占角、再让一子、小盘）→ 合法着（禁区、封边：只管她）→ 判胜（贴目、提子翻倍）→ 引擎参数。
// 「她的搜索用同一套规则」：贴目算进 Game 的 komi（数子、她的搜索都照这个）；禁区、封边是她这一手的候选里去掉的点；
// 提子翻倍、连下她的搜索不知道（README 写着）。没有卡时就是平常的围棋（中国规则数子，贴 7.5 目）。
// 不碰 DOM；页面、插件、模拟、单测共用。

import { BLACK, SMALL_SIZE, WHITE, starPoints } from "../go-rules.js";
import { rng, salt } from "./cards.js";

/** 贴目卡多几目（初 / 精）。 */
export const KOMI_BONUS = 3;
export const KOMI_FINE = 5;
/** 禁区管前几手（双方一起数；初 / 精）。 */
export const ZONE_MOVES = 6;
export const ZONE_FINE = 10;
/** 封边管前几手（初；精是这一盘一直封，EDGE_ALWAYS 只是个够大的数）。 */
export const EDGE_MOVES = 20;
export const EDGE_ALWAYS = 9999;
/** 连下：你下到第几手以后才能用（开局连下两手太强）。 */
export const TWICE_FROM = 10;
/** 快手：你每手几毫秒。 */
export const FAST_MS = 15_000;

/**
 * 开关。cards：这一关起作用的卡；you：你执哪一方；type：puzzle | game；fresh：这一盘是不是从空棋盘开始（「记仇」那盘从摆好的局面开始，
 * 开局摆法的卡不起作用）。卡只在它 applies 里写了的关里起作用。
 * fine：磨过（「精」）的卡（底子，一趟 v2 起）：贴目 5 目、占角在星位、禁区管前 10 手、封边一直封（模拟以前削掉的强版本）。
 */
export function goRulesOf(cards, { you = BLACK, type = "game", seed = 0, node = "", fresh = true, fine = [] } = {}) {
  const on = (id) => cards.includes(id);
  const honed = (id) => on(id) && fine.includes(id);
  const isGame = type !== "puzzle";
  const s = salt(seed >>> 0, `go:${node}`);
  return {
    you,
    her: 3 - you,
    type,
    undo: on("undo") ? 1 : 0,
    twice: isGame && on("gTwice") ? 1 : 0,
    komiBonus: isGame && on("gKomi") ? (honed("gKomi") ? KOMI_FINE : KOMI_BONUS) : 0,
    corner: isGame && fresh && on("gCorner"),
    cornerStar: isGame && fresh && honed("gCorner"),
    zone: isGame && on("gZone"),
    zoneMoves: isGame && on("gZone") ? (honed("gZone") ? ZONE_FINE : ZONE_MOVES) : 0,
    edge: isGame && on("gEdge"),
    edgeMoves: isGame && on("gEdge") ? (honed("gEdge") ? EDGE_ALWAYS : EDGE_MOVES) : 0,
    caps: isGame && on("gCaps"),
    peek: !isGame && on("gPeek") ? 1 : 0,
    tries: !isGame && on("gTries") ? 1 : 0,
    small: isGame && fresh && on("gSmall"),
    stone: isGame && fresh && on("gStone"),
    fastMs: on("gFast") ? FAST_MS : 0,
    seed: s,
  };
}

/** 这一盘几路（小盘 7 路）。 */
export const sizeOf = (spec, rules) => (rules.small ? SMALL_SIZE : (spec.size ?? 9));

/** 禁区：一块 3×3（左上角那一点由种子定，不贴边）。回格子号。 */
export function zoneOf(n, seed) {
  const r = rng(salt(seed, "zone"));
  const x0 = 1 + Math.floor(r() * (n - 4));
  const y0 = 1 + Math.floor(r() * (n - 4));
  const out = [];
  for (let y = y0; y < y0 + 3; y++) for (let x = x0; x < x0 + 3; x++) out.push(y * n + x);
  return out;
}

/** 一线（最外一圈）。 */
export function edgeOf(n) {
  const out = [];
  for (let i = 0; i < n * n; i++) {
    const x = i % n;
    const y = Math.floor(i / n);
    if (x === 0 || y === 0 || x === n - 1 || y === n - 1) out.push(i);
  }
  return out;
}

/**
 * 开局的局面：spec（run.js 的 goLevelSpec）+ 开局摆法的卡。回 { size, black, white, turn, komi }（Game 的 setup + 贴目）。
 * 一般的局：你执黑先下，让子（spec.hc）摆在星位上、她先下（和平常的让子一样）；占角、再让一子各多一颗你的子（星位，种子定）。
 * 「记仇」那盘：spec.start 是摆好的局面（插件从那盘的转折点摆出来的）。贴目卡：你那边多 KOMI_BONUS 目（白贴目，所以你执黑时贴目减）。
 */
export function startOf(spec, rules) {
  const n = sizeOf(spec, rules);
  const you = spec.you ?? BLACK;
  const bonus = rules.komiBonus * (you === BLACK ? -1 : 1);
  // 再让一子（让先）：她不贴目（你执黑时）
  if (spec.start) {
    return { size: n, black: spec.start.black.slice(), white: spec.start.white.slice(), turn: spec.start.turn, ko: spec.start.ko ?? null, komi: (spec.komi ?? 7.5) + bonus };
  }
  const stars = starPoints(n);
  const mine = [];
  // 占角：一个角的二二路（离两边各一路）
  // 让子（规定的几个星位，照 handicapPoints 的顺序：右上、左下、右下、左上）
  const order = [stars[1], stars[2], stars[3], stars[0]];
  for (let k = 0; k < (spec.hc ?? 0) && k < order.length; k++) mine.push(order[k]);
  const free = () => order.filter((c) => !mine.includes(c));
  const r = rng(salt(rules.seed, "open"));
  if (rules.corner) {
    // 初：二二路（左上、右上、左下、右下）；精：同一个角的星位（星位被让子占了就挑空着的）
    const k = Math.floor(r() * 4);
    const corners = [n + 1, 2 * n - 2, n * (n - 2) + 1, n * (n - 1) - 2];
    const star = [stars[0], stars[1], stars[2], stars[3]][k];
    mine.push(rules.cornerStar ? (mine.includes(star) ? (free()[0] ?? corners[k]) : star) : corners[k]);
  }
  // 让子（spec.hc ≥ 1）：她先下；占角那一颗：还是你先下
  const turn = (spec.hc ?? 0) > 0 ? 3 - you : you;
  const komi = rules.stone && you === BLACK ? 0.5 + bonus : (spec.komi ?? 7.5) + bonus;
  return you === BLACK ? { size: n, black: mine, white: [], turn, ko: null, komi } : { size: n, black: [], white: mine, turn, ko: null, komi };
}

/** 她这一手不能下的点（禁区：前 ZONE_MOVES 手；封边：前 EDGE_MOVES 手）。moves：这一盘下了几手。 */
export function herBan(rules, n, moves) {
  const out = [];
  if (rules.zone && moves < (rules.zoneMoves ?? ZONE_MOVES)) out.push(...zoneOf(n, rules.seed));
  if (rules.edge && moves < (rules.edgeMoves ?? EDGE_MOVES)) out.push(...edgeOf(n));
  return out;
}

export { BLACK, WHITE };
