// @ts-check
// 她的象棋开局库（自己手写的，不拿别人的库文件；docs/xiangqi.md §2.3）。X1 放了 21 路最常见的，X3 补到 34 路、加了开局名。
// 一行一路：名字、权重（越大越常走）、主流（全力那档只走主流的）、中文记谱、同一串的 ICCS（载入时用这个，不用逐步认中文——
// 页面第一次走子不卡；两串对不对得上测试查）。载入时按局面展开（局面键 → 着法），左右对称的自动补上（炮二平五 ↔ 炮八平五）。
// 只在不让子的开局局面里用。
// 开局名（X3）：一路走到哪一步叫什么——这一路在这里走完了叫这一路的名字；只有这一路经过的局面也叫它；几路共用的局面叫 STAGES 里
// 写的大名（「中炮」「中炮对屏风马」）。按局面认，换了着法次序走到同一个局面也认得。
// X1_ICCS：X1 那 21 路（不改）。棋缘 Q2 的开局起名按它认「你从哪一步出谱」，库补全以后已经起好的名字照旧对得上（src/openings-name.ts）。

import { Position, START_FEN, fileOf, fromOf, moveOf, parseIccs, rankOf, square, toOf } from "./xiangqi-rules.js";

/** [名字, 权重, 主流, 中文记谱, ICCS] @type {[string, number, boolean, string, string][]} */
export const LINES = [
  ["中炮过河车对屏风马平炮兑车", 10, true, "炮二平五 马8进7 马二进三 车9平8 车一平二 马2进3 兵七进一 卒7进1 车二进六 炮8平9 车二平三 炮9退1 马八进七 士4进5 车九进一 炮9平7 车三平四 马7进8", "h2e2 h9g7 h0g2 i9h9 i0h0 b9c7 c3c4 g6g5 h0h6 h7i7 h6g6 i7i8 b0c2 d9e8 a0a1 i8g8 g6f6 g7h5"],
  ["中炮过河车对屏风马左马盘河", 6, true, "炮二平五 马8进7 马二进三 车9平8 车一平二 马2进3 兵七进一 卒7进1 车二进六 马7进6 马八进七 象3进5", "h2e2 h9g7 h0g2 i9h9 i0h0 b9c7 c3c4 g6g5 h0h6 g7f5 b0c2 c9e7"],
  ["中炮七路马对屏风马", 6, true, "炮二平五 马8进7 马二进三 车9平8 车一平二 马2进3 马八进七 卒7进1 车九平八 象3进5", "h2e2 h9g7 h0g2 i9h9 i0h0 b9c7 b0c2 g6g5 a0b0 c9e7"],
  ["中炮巡河车对屏风马", 5, true, "炮二平五 马8进7 马二进三 车9平8 车一平二 马2进3 车二进四 卒3进1 兵三进一 象7进5 马八进七", "h2e2 h9g7 h0g2 i9h9 i0h0 b9c7 h0h4 c6c5 g3g4 g9e7 b0c2"],
  ["五七炮对屏风马", 4, true, "炮二平五 马8进7 马二进三 车9平8 车一平二 马2进3 兵三进一 卒3进1 马八进九 象7进5 炮八平七 马3进2", "h2e2 h9g7 h0g2 i9h9 i0h0 b9c7 g3g4 c6c5 b0a2 g9e7 b2c2 c7b5"],
  ["中炮急进中兵对屏风马", 2, false, "炮二平五 马8进7 马二进三 车9平8 车一平二 马2进3 兵五进一 士4进5", "h2e2 h9g7 h0g2 i9h9 i0h0 b9c7 e3e4 d9e8"],
  ["中炮对反宫马", 5, true, "炮二平五 马8进7 马二进三 炮2平6 车一平二 马2进3 兵三进一 车9平8 马八进九 卒3进1", "h2e2 h9g7 h0g2 b7f7 i0h0 b9c7 g3g4 i9h9 b0a2 c6c5"],
  ["中炮对屏风马炮封车", 3, false, "炮二平五 马8进7 马二进三 车9平8 车一平二 炮8进4 兵三进一 马2进3", "h2e2 h9g7 h0g2 i9h9 i0h0 h7h3 g3g4 b9c7"],
  ["中炮对三步虎", 3, false, "炮二平五 马8进7 马二进三 炮8平9 车一平二 车9平8 兵七进一 马2进3", "h2e2 h9g7 h0g2 h7i7 i0h0 i9h9 c3c4 b9c7"],
  ["中炮对单提马", 2, false, "炮二平五 马8进7 马二进三 车9平8 车一平二 马2进1 兵七进一 车1平2", "h2e2 h9g7 h0g2 i9h9 i0h0 b9a7 c3c4 a9b9"],
  ["顺炮直车对横车", 5, true, "炮二平五 炮8平5 马二进三 马8进7 车一平二 车9进1 车二进六 车9平4 马八进七 马2进3", "h2e2 h7e7 h0g2 h9g7 i0h0 i9i8 h0h6 i8d8 b0c2 b9c7"],
  ["顺炮横车对直车", 3, false, "炮二平五 炮8平5 马二进三 马8进7 车九进一 车9平8 车九平六 车8进6", "h2e2 h7e7 h0g2 h9g7 a0a1 i9h9 a1d1 h9h3"],
  ["中炮对列炮", 3, false, "炮二平五 炮2平5 马二进三 马2进3 车一平二 车1平2 马八进七 马8进7", "h2e2 b7e7 h0g2 b9c7 i0h0 a9b9 b0c2 h9g7"],
  ["飞相对左过宫炮", 4, true, "相三进五 炮8平4 马二进三 马8进7 车一平二 车9平8 兵三进一 马2进3", "g0e2 h7d7 h0g2 h9g7 i0h0 i9h9 g3g4 b9c7"],
  ["飞相对进卒", 3, true, "相三进五 卒7进1 兵七进一 马8进7 马八进七 车9进1", "g0e2 g6g5 c3c4 h9g7 b0c2 i9i8"],
  ["仙人指路对卒底炮", 4, true, "兵七进一 炮2平3 炮二平五 象7进5 马二进三 卒7进1 车一平二 马8进7", "c3c4 b7c7 h2e2 g9e7 h0g2 g6g5 i0h0 h9g7"],
  ["仙人指路对飞象", 3, true, "兵七进一 象3进5 马八进七 卒3进1 马二进三 马2进3", "c3c4 c9e7 b0c2 c6c5 h0g2 b9c7"],
  ["对兵局", 2, false, "兵七进一 卒7进1 马八进七 马8进7", "c3c4 g6g5 b0c2 h9g7"],
  ["起马对挺卒", 3, true, "马二进三 卒7进1 兵七进一 马8进7 马八进七", "h0g2 g6g5 c3c4 h9g7 b0c2"],
  ["过宫炮", 2, false, "炮二平六 马8进7 马二进三 车9平8 车一平二 马2进3", "h2d2 h9g7 h0g2 i9h9 i0h0 b9c7"],
  ["士角炮", 2, false, "炮二平四 马8进7 马二进三 车9平8 车一平二", "h2f2 h9g7 h0g2 i9h9 i0h0"],
  ["五七炮对反宫马", 3, true, "炮二平五 马8进7 马二进三 炮2平6 车一平二 马2进3 兵三进一 车9平8 马八进九 卒3进1 炮八平七", "h2e2 h9g7 h0g2 b7f7 i0h0 b9c7 g3g4 i9h9 b0a2 c6c5 b2c2"],
  ["五六炮对屏风马", 3, true, "炮二平五 马8进7 马二进三 车9平8 车一平二 马2进3 兵七进一 卒7进1 炮八平六 象3进5 马八进七", "h2e2 h9g7 h0g2 i9h9 i0h0 b9c7 c3c4 g6g5 b2d2 c9e7 b0c2"],
  ["中炮巡河炮对屏风马", 2, false, "炮二平五 马8进7 马二进三 车9平8 车一平二 马2进3 兵七进一 卒7进1 炮八进二 象3进5", "h2e2 h9g7 h0g2 i9h9 i0h0 b9c7 c3c4 g6g5 b2b4 c9e7"],
  ["中炮直横车对屏风马", 2, false, "炮二平五 马8进7 马二进三 车9平8 车一平二 马2进3 车九进一 象3进5 车九平六", "h2e2 h9g7 h0g2 i9h9 i0h0 b9c7 a0a1 c9e7 a1d1"],
  ["中炮进三兵对屏风马", 3, true, "炮二平五 马8进7 马二进三 车9平8 车一平二 马2进3 兵三进一 卒3进1 马八进七", "h2e2 h9g7 h0g2 i9h9 i0h0 b9c7 g3g4 c6c5 b0c2"],
  ["中炮对后补列炮", 2, false, "炮二平五 马8进7 马二进三 车9平8 车一平二 炮2平5 马八进七 马2进3", "h2e2 h9g7 h0g2 i9h9 i0h0 b7e7 b0c2 b9c7"],
  ["顺炮直车对缓开车", 2, false, "炮二平五 炮8平5 马二进三 马8进7 车一平二 马2进3 马八进七", "h2e2 h7e7 h0g2 h9g7 i0h0 b9c7 b0c2"],
  ["飞相对士角炮", 2, false, "相三进五 炮8平6 马二进三 马8进7 车一平二 车9平8", "g0e2 h7f7 h0g2 h9g7 i0h0 i9h9"],
  ["飞相对左中炮", 3, true, "相三进五 炮8平5 马二进三 马8进7 车一平二 车9平8 马八进七", "g0e2 h7e7 h0g2 h9g7 i0h0 i9h9 b0c2"],
  ["仙人指路对中炮", 2, false, "兵七进一 炮8平5 马八进七 马8进7 马二进三 车9平8", "c3c4 h7e7 b0c2 h9g7 h0g2 i9h9"],
  ["过宫炮对左中炮", 2, false, "炮二平六 炮8平5 马二进三 马8进7 车一平二 车9平8", "h2d2 h7e7 h0g2 h9g7 i0h0 i9h9"],
  ["起马对中炮", 2, false, "马二进三 炮8平5 兵三进一 马8进7 车一平二", "h0g2 h7e7 g3g4 h9g7 i0h0"],
  ["中兵局", 1, false, "兵五进一 马8进7 炮二平五 马2进3", "e3e4 h9g7 h2e2 b9c7"],
];

/** X1 那 21 路的 ICCS（不改；Q2 开局起名认「出谱」用它，见文件头）。 */
export const X1_ICCS = LINES.slice(0, 21).map((l) => l[4]);

/**
 * 几路共用的局面叫什么（大名）：[ICCS 前缀, 名字]。左右对称的自动认。
 * 只写分岔的地方；一路自己独有的局面叫这一路的名字。
 */
export const STAGES = [
  ["h2e2", "中炮"],
  ["h2e2 h7e7", "顺炮"],
  ["h2e2 h7e7 h0g2 h9g7 i0h0", "顺炮直车"],
  ["h2e2 b7e7", "中炮对列炮"],
  ["h2e2 h9g7", "中炮对进马"],
  ["h2e2 h9g7 h0g2 i9h9 i0h0", "中炮直车"],
  ["h2e2 h9g7 h0g2 i9h9 i0h0 b9c7", "中炮对屏风马"],
  ["h2e2 h9g7 h0g2 i9h9 i0h0 b9c7 c3c4 g6g5", "中炮对屏风马"],
  ["h2e2 h9g7 h0g2 i9h9 i0h0 b9c7 c3c4 g6g5 h0h6", "中炮过河车对屏风马"],
  ["h2e2 h9g7 h0g2 b7f7", "中炮对反宫马"],
  ["h2e2 h9g7 h0g2 h7i7", "中炮对三步虎"],
  ["g0e2", "飞相局"],
  ["c3c4", "仙人指路"],
  ["c3c4 b7c7", "仙人指路对卒底炮"],
  ["h0g2", "起马局"],
  ["h2d2", "过宫炮"],
  ["h2f2", "士角炮"],
  ["e3e4", "中兵局"],
];

const mirror = (m) => {
  const f = (s) => square(8 - fileOf(s), rankOf(s));
  return moveOf(f(fromOf(m)), f(toOf(m)));
};

let table = null;
let names = null;
let legacy = null;

/** 一串 ICCS 走一遍（原样、左右对称各一遍），每走一步回调 (走之前的局面键, 着法, 第几步, 走之后的局面)。 */
function walk(line, fn) {
  const moves = line.split(/\s+/).map(parseIccs);
  for (const flip of [false, true]) {
    const p = new Position(START_FEN);
    for (let ply = 0; ply < moves.length; ply++) {
      const m = flip ? mirror(moves[ply]) : moves[ply];
      const pc = m < 0 ? 0 : p.cells[m & 127];
      // 只查是不是自己的子（合不合法测试里逐步查过；载入时逐步查要 15 毫秒）
      if (!pc || pc >> 3 !== p.side) return false;
      const key = p.key();
      p.make(m);
      fn(key, m, ply, p);
    }
  }
  return true;
}

/** 把每一路走一遍，记下每个局面能走的（同一着法的权重加起来）和每个局面叫什么。走不通的着法丢错（测试会查）。 */
export function buildBook() {
  const map = new Map();
  const add = (key, move, weight, main, name, ply) => {
    let list = map.get(key);
    if (!list) map.set(key, (list = []));
    const hit = list.find((e) => e.move === move);
    if (hit) {
      hit.weight += weight;
      hit.main ||= main;
    } else list.push({ move, weight, main, name, ply });
  };
  // 开局名：每个局面（走之后）有哪几路经过、哪几路在这里走完
  const through = new Map();
  const ends = new Map();
  const errors = [];
  for (const [name, weight, main, , line] of LINES) {
    const n = line.split(/\s+/).length;
    const ok = walk(line, (key, m, ply, after) => {
      add(key, m, weight, main, name, ply);
      const k = after.key();
      if (!through.has(k)) through.set(k, new Set());
      through.get(k).add(name);
      if (ply === n - 1 && !ends.has(k)) ends.set(k, name);
    });
    if (!ok) errors.push(name);
  }
  const stage = new Map();
  for (const [line, name] of STAGES) walk(line, (key, m, ply, after) => ply === line.split(/\s+/).length - 1 && stage.set(after.key(), name));
  names = new Map();
  for (const [k, set] of through) {
    const name = ends.get(k) ?? (set.size === 1 ? [...set][0] : stage.get(k));
    if (name) names.set(k, name);
  }
  // 库里的着法带上走到的局面的名字（她说「按库走」时用）
  for (const list of map.values()) for (const e of list) e.name = e.name ?? null;
  table = map;
  return { map, errors };
}

/** 这个局面库里有的着法：[{ move, weight, main, name }]；没有回 []。 */
export function bookMoves(pos) {
  if (!table) buildBook();
  return table.get(pos.key()) ?? [];
}

/**
 * 一串着法（从开局起）走到哪一路了：走过的局面里最后一个有名字的（按局面认，换了着法次序走到库里的局面也认得）；
 * 只看前 30 步；一个有名字的局面都没走到回 null。
 */
export function openingName(moves) {
  if (!table) buildBook();
  const pos = new Position(START_FEN);
  let name = null;
  for (const m of moves.slice(0, 30)) {
    const pc = pos.cells[m & 127];
    if (!pc || pc >> 3 !== pos.side) break;
    pos.make(m);
    name = names.get(pos.key()) ?? name;
  }
  return name;
}

/** 一串着法在库里走了几步（第一步出谱前的步数）。 */
export function bookDepth(moves) {
  if (!table) buildBook();
  const pos = new Position(START_FEN);
  let k = 0;
  for (; k < moves.length; k++) {
    if (!(table.get(pos.key()) ?? []).some((e) => e.move === moves[k])) break;
    pos.make(moves[k]);
  }
  return k;
}

/** X1 那 21 路的库里这个局面有没有这一步（Q2 开局起名用，库补全以后它不变）。 */
export function inX1Book(pos, move) {
  if (!legacy) {
    legacy = new Map();
    for (const line of X1_ICCS)
      walk(line, (key, m) => {
        if (!legacy.has(key)) legacy.set(key, new Set());
        legacy.get(key).add(m);
      });
  }
  return !!legacy.get(pos.key())?.has(move);
}
