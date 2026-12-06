// @ts-check
// 五子棋用哪个引擎分析（docs/board-games/rapfi.md，gufeng-refs.md §9.2 第一步）：装了 Rapfi、检查过能用时，复盘的分析和争一手的裁决
// 问插件（插件起 Rapfi，src/rapfi.ts）；没装、出错、超时就用页面自带的（gomoku-analysis.js、contest.js）。她落子、对局里的分析照旧是自带的。
// 页面只认插件回来的 raw（和自带分析同一个格子：{ score, ranked, depth, note }，多一个 pv），后面的 buildPly、复盘不用改。不碰 DOM。

import { createEngineClient } from "./xiangqi-pika.js";
import { BLACK, SIZE, WHITE, fiveThrough } from "./gomoku-rules.js";
import { reviewMove } from "./gomoku-analysis.js";

export const GM_MSG = { engine: "gm-engine", ask: "gm-rapfi", stop: "gm-rapfi-stop", off: "gm-rapfi-off", set: "gm-engine-set", find: "gm-engine-find", check: "gm-engine-check" };

/** 插件回的 raw 认不认：ranked 是 { i, score } 的列表、i 在盘上。 */
export function rapfiRawOk(raw) {
  return (
    !!raw &&
    Number.isFinite(raw.score) &&
    Array.isArray(raw.ranked) &&
    raw.ranked.length > 0 &&
    raw.ranked.every((r) => Number.isInteger(r?.i) && r.i >= 0 && r.i < SIZE * SIZE && Number.isFinite(r.score))
  );
}

/** 五子棋的引擎客户端（和象棋的同一套，消息名、默认设置换掉）。 */
export function createRapfiClient(send, opts = {}) {
  return createEngineClient(send, {
    ...opts,
    msg: GM_MSG,
    by: "rapfi",
    config: { on: true, path: "" },
    valid: rapfiRawOk,
    extra: (input) => ({ moves: [...input.moves], renju: !!input.renju }),
  });
}

/** 状态的一句话。 */
export function rapfiLabel(state) {
  if (state?.kind === "ok") return state.version ? `${state.name || "Rapfi"} ${state.version}` : state.name || "Rapfi";
  return "自带引擎";
}

/**
 * 争一手用 Rapfi 的两个局面拼出裁决要的数（和 contest.js 的 GomokuContest 结果一样：{ loss, before, line }）：
 * before 是下之前的 raw（该下的是你）、after 是你那一手下了以后的（该下的是她；你那一手连五了给 null）。
 * loss 照复盘同一个算法（reviewMove：这一手在候选里用同一次搜索的差，不在就下之前 − 下了以后）；line 是 after 的主变（她先），连五就停，最多 linePlies 手。
 */
export function rapfiContest({ moves, turn, before, after, linePlies = 5 }) {
  const move = moves[turn - 1];
  const color = (turn - 1) % 2 === 0 ? BLACK : WHITE;
  if (!before?.ranked?.length) return { loss: null, before: null, line: [] };
  const afterRaw = after ?? { score: -1e9, ranked: [], depth: 0, note: "lose" };
  const r = reviewMove(before, afterRaw, move);
  const cells = new Int8Array(SIZE * SIZE);
  moves.slice(0, turn).forEach((c, j) => (cells[c] = j % 2 === 0 ? BLACK : WHITE));
  const line = [];
  let c = color === BLACK ? WHITE : BLACK;
  for (const i of after?.pv ?? []) {
    if (line.length >= linePlies || cells[i]) break;
    cells[i] = c;
    line.push(i);
    if (fiveThrough(cells, i % SIZE, Math.floor(i / SIZE), c)) break;
    c = c === BLACK ? WHITE : BLACK;
  }
  return { loss: r.diff, before: r.before, line };
}
