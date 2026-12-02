// @ts-check
// 定品（docs/board-games/gufeng-refs.md §2）：九品的名字和每一品的说法。照《棋经十三篇 · 品格篇》，从低到高
// （下标就是存下来的 rank）。判定、给模型的事实在 src/pin.ts；棋缘页的小印在 bond-view.js（renderPins）。
// 门（PIN_GATES）和「一级在梯子上算哪一品」（pinOfRung）也在这里：src/pin.ts 和页面（游历关主的名帖）共用一套。
// 放在 web/ 里：页面的字体子集（fonts/subset.py）和 test/fonts.test.ts 扫这里的字。

import { GO, GOMOKU, XIANGQI } from "./rungs.js";

/**
 * words：这一品的说法——通用的描述（照《棋经》古注的意思写成白话），不是她的口气（原来那几句
 * 「手上有活儿了。」「开始算计我了。」表述不好，换成通用的对这几品的描述）。棋缘页点开小印看到的是它，
 * 也是给模型的意思、兜底台词的后半句。
 */
export const PINS = Object.freeze([
  { name: "守拙", words: "不跟人斗巧，守住自己的棋。" },
  { name: "若愚", words: "布子看着平常，其实不好欺负。" },
  { name: "斗力", words: "敢战，靠力气和对手相抗。" },
  { name: "小巧", words: "不图长远，手上常有小手段。" },
  { name: "用智", words: "会用计谋取胜。" },
  { name: "通幽", words: "看得懂局面，能随机应变。" },
  { name: "具体", words: "入神的样子都有了，只差火候。" },
  { name: "坐照", words: "不用苦算，一望便知。" },
  { name: "入神", words: "变化莫测，已入化境。" },
]);

const LADDER = { gomoku: GOMOKU, xiangqi: XIANGQI, go9: GO };

/**
 * 八道门：过了第 k 道（μ − σ ≥ 那一级的分）就是第 k 品（从 0 数；一道都没过是「守拙」）。最后一道是「全力以赴」那一级，
 * 所以「入神」只表示「赢得了她的全力」。五子棋的梯子 9 级，一级一品；象棋 15 级、围棋 14 级，按级数匀着挑 8 级
 * （第 k 道 = 第 round(k × (级数 − 1) / 8) 级），象棋正好带上手下留情（X2）、认真（X12）、全力以赴（X14）。
 * 13、19 路围棋没有梯子，定不了品。
 */
export const PIN_GATES = Object.freeze({
  gomoku: ["G1", "G2", "G3", "G4", "G5", "G6", "G7", "G8"],
  xiangqi: ["X2", "X4", "X5", "X7", "X9", "X11", "X12", "X14"],
  go9: ["Go2", "Go3", "Go5", "Go7", "Go8", "Go10", "Go11", "Go13"],
});

/** 梯子上的一级算哪一品（0–8）：它的分过了几道门。游历关主的名帖用；认不得的级、没有梯子的回 null。纯函数。 */
export function pinOfRung(kind, rungId) {
  const ladder = LADDER[kind];
  const ids = PIN_GATES[kind];
  const rung = ladder?.find((r) => r.id === rungId);
  if (!ladder || !ids || !rung) return null;
  let rank = 0;
  for (const id of ids) {
    const g = ladder.find((r) => r.id === id);
    if (!g || rung.rating < g.rating) break;
    rank++;
  }
  return rank;
}

/** 关主名帖上写的品（「通幽」）；换算不出来回空串。 */
export const bossPinName = (kind, rungId) => {
  const r = pinOfRung(kind, rungId);
  return r === null ? "" : PINS[r].name;
};
