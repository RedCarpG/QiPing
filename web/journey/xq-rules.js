// @ts-check
// 象棋游历一关的规则（docs/board-games/journey-design.md §4.4，R3）：手上的卡 + 关主带的 → 一份开关，按「哪一方」查。
// 「你的规则」四张（马不蹩腿、飞象、出宫士、过河兵）是花样表里 layer "xr" 的几条（web/games/xiangqi/variants.js），变成 Position.xr 里你那一方的开关（web/xiangqi-rules.js），
// 照面不算是双方的；她的搜索、求解器、插件核对都拿同一份 xr，所以她知道卡在场、照着下。
// 卡和卡按固定顺序合（§4.4）：开局摆法（让她一车、暗哨、先走两步）→ 合法着（xr）→ 判胜（照象棋）→ 引擎参数（催子，在 xq-her.js）。
// 没有卡时就是标准象棋（xiangqi.md §1：长将不许、困毙算输）。不碰 DOM；页面、插件、模拟、单测共用。

import { BLACK, CANNON, KNIGHT, PAWN, RED, ROOK, colorOf, piece, typeOf } from "../xiangqi-rules.js";
import { cardById, rng, salt } from "./cards.js";
import { xrFlags } from "../games/xiangqi/variants.js";

/**
 * 开关。cards：这一关起作用的卡；you：你执哪一方（RED / BLACK）；type：puzzle | game。卡只在它 applies 里写了的关里起作用。
 */
export function xqRulesOf(cards, { you = RED, type = "game", seed = 0, node = "" } = {}) {
  const on = (id) => cards.includes(id);
  const isGame = type !== "puzzle";
  // 改走法、改揭棋的卡都是花样表里的一条（cards.js 的 variant）
  const vs = cards.map((id) => cardById(id)?.variant).filter(Boolean);
  const has = (v) => vs.includes(v);
  return {
    you,
    her: you ^ 1,
    type,
    mine: xrFlags(vs),
    noFace: on("xFace"),
    undo: on("undo") ? 1 : 0,
    warn: isGame && on("xWarn") ? 1 : 0,
    think: isGame && on("xThink"),
    sentry: isGame && on("xSentry"),
    two: isGame && on("xTwo"),
    rook: isGame && on("xRook"),
    // 揭棋的三张（奇遇格，R5）：只在 spec.jieqi 的关里用（xq-level.js）
    jqHers: on("xReveal"),
    jqFree: has("free-guard"),
    jqDark: has("dark-capture"),
    seed: salt(seed >>> 0, `xq:${node}`),
  };
}

/** 规则 → Position.xr（没有一张改走法的卡时 null，走原来的快路）。 */
export function xrOf(rules) {
  const m = rules.mine;
  const any = m.legless || m.fly || m.advisor || m.pawn;
  if (!any && !rules.noFace) return null;
  const c = [null, null];
  if (any) c[rules.you] = { ...m };
  return { noFace: !!rules.noFace, c };
}

/**
 * 让她一车：她的一个卒（兵）换成车（种子挑），没有卒就换马、炮；都没有的不换。回新的格子（不改传进来的）。
 * 不换士、象：那等于白添一个车，残局里差得太多。
 * fair(格子)：换上以后开局公不公平（0 不行 · 1 将就 · 2 好）——种子挑中的那个不好就往后找好的，都没有就用将就的，再没有就不换。
 * only：只许换这几格上的（题库里量好、换了你还赢得了的，bench/xq-rook-fair.mjs）；给了空的就不换。
 */
export function withExtraRook(cells, her, seed, fair = (_cells) => 2, only = /** @type {number[] | null} */ (null)) {
  const out = Int8Array.from(cells);
  const of = (/** @type {number[]} */ types) => [...out.keys()].filter((s) => out[s] && colorOf(out[s]) === her && types.includes(typeOf(out[s])));
  const pawns = of([PAWN]);
  const swaps = only ? of([PAWN, KNIGHT, CANNON]).filter((s) => only.includes(s)) : pawns.length ? pawns : of([KNIGHT, CANNON]);
  if (!swaps.length) return out;
  const r = rng(salt(seed, "rook"));
  const from = Math.floor(r() * swaps.length);
  let spare = null;
  for (let k = 0; k < swaps.length; k++) {
    const t = Int8Array.from(out);
    t[swaps[(from + k) % swaps.length]] = piece(her, ROOK);
    const f = fair(t);
    if (f === 2) return t;
    if (f === 1) spare ??= t;
  }
  return spare ?? out;
}

/** 暗哨：你的哪个兵其实是车（种子挑；没有兵回 -1）。 */
export function sentryOf(cells, you, seed) {
  const pawns = [];
  for (let s = 0; s < 90; s++) if (cells[s] && colorOf(cells[s]) === you && typeOf(cells[s]) === PAWN) pawns.push(s);
  if (!pawns.length) return -1;
  const r = rng(salt(seed, "sentry"));
  return pawns[Math.floor(r() * pawns.length)];
}

export { RED, BLACK };
