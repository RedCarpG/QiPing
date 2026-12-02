// @ts-check
// 中文纵线记谱（《中国象棋竞赛规则》的写法，docs/xiangqi.md §1.1）↔ ICCS 着法。页面和插件共用，纯函数。
//
// - 红方纵线从红方右边数，用中文数字「一」–「九」；黑方从黑方右边数，用「1」–「9」。ICCS 的 a 线是红「九」、黑「1」。
// - 一步四个字：子名 + 原来的纵线 + 进 / 退 / 平 + 数字。直着走的（车、炮、兵卒、帅将）进退写走几步；
//   斜着走的（马、相象、仕士）进退写到哪条纵线；平写到哪条纵线。
// - 同一纵线上两个同样的子：「前」「后」代替纵线（前炮平四）；三个兵卒：前、中、后；四五个：一、二、三、四、五（从前往后）；
//   两条纵线上都有好几个兵卒时，后面再带纵线（前兵四平五）。仕相在同一条纵线上不用前后（进退方向就分得开）。

import { ADVISOR, BISHOP, HIDDEN, KING, KNIGHT, PAWN, RED, colorOf, fileOf, fromOf, moveOf, nameOf, piece, rankOf, startRole, toOf, typeOf } from "./xiangqi-rules.js";

const CN = "一二三四五六七八九";
const AR = "123456789";
// 全角数字、繁体的子名写成转义：只在认字时用，不显示（字体子集按源码里的字切，别把它们切进去）
const FW = "\uff11\uff12\uff13\uff14\uff15\uff16\uff17\uff18\uff19";

/** color 一方怎么叫这条纵线（f 是 ICCS 的 0–8）。 */
export function fileName(f, color) {
  return color === RED ? CN[8 - f] : AR[f];
}

/** 数字（步数）的写法：红中文、黑阿拉伯。 */
function numberName(n, color) {
  return color === RED ? CN[n - 1] : AR[n - 1];
}

/** 「前、后」从走的一方看：红方往上是前，黑方往下是前。 */
const ahead = (color) => (color === RED ? (a, b) => rankOf(b) - rankOf(a) : (a, b) => rankOf(a) - rankOf(b));

/**
 * cells 上 m 这一步的中文记谱（走之前的局面）。揭棋的暗子写「暗」+ 它站的位置的子名（暗马二进三：不管它其实是什么，
 * 走完翻出来是什么另写，web/jieqi.js 的 jieqiText）；一条纵线上不会有两个同名的暗子，不用前后。
 */
export function toChinese(cells, m) {
  const from = fromOf(m);
  const to = toOf(m);
  const p = cells[from];
  if (!p) return "";
  if (p & HIDDEN) {
    const c = colorOf(p);
    const role = startRole(from);
    const fw = c === RED ? 1 : -1;
    const d = (rankOf(to) - rankOf(from)) * fw;
    const diag = role === KNIGHT || role === BISHOP || role === ADVISOR;
    return `暗${nameOf(piece(c, role))}${fileName(fileOf(from), c)}${d > 0 ? "进" : d < 0 ? "退" : "平"}${d === 0 || diag ? fileName(fileOf(to), c) : numberName(Math.abs(d), c)}`;
  }
  const color = colorOf(p);
  const t = typeOf(p);
  const name = nameOf(p);
  const fwd = color === RED ? 1 : -1;
  const dr = (rankOf(to) - rankOf(from)) * fwd;
  const action = dr > 0 ? "进" : dr < 0 ? "退" : "平";
  const diagonal = t === KNIGHT || t === BISHOP || t === ADVISOR;
  const num = dr === 0 || diagonal ? fileName(fileOf(to), color) : numberName(Math.abs(dr), color);

  // 同一条纵线上同样的子
  const f = fileOf(from);
  const same = [];
  for (let r = 0; r < 10; r++) if (cells[r * 9 + f] === p) same.push(r * 9 + f);
  if (same.length < 2 || t === KING || t === ADVISOR || t === BISHOP) return name + fileName(f, color) + action + num;
  // 从前往后排
  same.sort((a, b) => ahead(color)(a, b));
  const k = same.indexOf(from);
  let prefix;
  if (same.length === 2) prefix = k === 0 ? "前" : "后";
  else if (same.length === 3) prefix = "前中后"[k];
  else prefix = "一二三四五"[k];
  if (t === PAWN) {
    // 别的纵线上也有两个以上的兵卒：带上纵线
    let otherFiles = 0;
    for (let x = 0; x < 9; x++) {
      if (x === f) continue;
      let n = 0;
      for (let r = 0; r < 10; r++) if (cells[r * 9 + x] === p) n++;
      if (n >= 2) otherFiles++;
    }
    if (otherFiles) return prefix + name + fileName(f, color) + action + num;
  }
  return prefix + name + action + num;
}

/** 把写法统一一下：全角数字、繁体子名、「進」「後」。 */
export function normalize(text) {
  let s = String(text).trim().replace(/\s+/g, "");
  s = s.replace(/[\uff11-\uff19]/g, (c) => AR[FW.indexOf(c)]);
  // 車 俥 → 车，馬 傌 → 马，砲 包 → 炮，帥 → 帅，將 → 将，進 → 进，後 → 后
  const map = { "\u8eca": "车", "\u4ff1": "车", "\u99ac": "马", "\u508c": "马", "\u7832": "炮", "\u5305": "炮", "\u5e25": "帅", "\u5c07": "将", "\u9032": "进", "\u5f8c": "后" };
  return s.replace(/[\u8eca\u4ff1\u99ac\u508c\u7832\u5305\u5e25\u5c07\u9032\u5f8c]/g, (c) => map[c]);
}

/**
 * 中文记谱 → 着法：对每一个合法着法算记谱，对得上就是它（不管红黑写法混了没有：
 * 「马8进7」「马八进七」都认，按轮到谁算）。对不上回 -1。
 */
export function parseChinese(pos, text) {
  const want = normalize(text);
  const moves = pos.legalMoves();
  for (const m of moves) if (toChinese(pos.cells, m) === want) return m;
  // 红黑数字写混了：换成轮到的那一方的写法再对一次
  const swap = want.replace(/[一二三四五六七八九1-9]/g, (c) => (CN.includes(c) ? AR[CN.indexOf(c)] : CN[AR.indexOf(c)]));
  for (const m of moves) if (toChinese(pos.cells, m) === swap) return m;
  // 黑方的子写成红方的名字（马、车、炮同名；仕士相象帅将兵卒换一下）
  const names = { 帅: "将", 将: "帅", 仕: "士", 士: "仕", 相: "象", 象: "相", 兵: "卒", 卒: "兵" };
  const renamed = (s) => s.replace(/[帅将仕士相象兵卒]/g, (c) => names[c]);
  for (const cand of [renamed(want), renamed(swap)]) for (const m of moves) if (toChinese(pos.cells, m) === cand) return m;
  return -1;
}

/** 一串着法的记谱（从 pos 开始走，不改 pos）：[{ m, text }]。 */
export function lineToChinese(pos, moves) {
  const p = pos.copy();
  const out = [];
  for (const m of moves) {
    out.push({ m, text: toChinese(p.cells, m) });
    p.make(m);
  }
  return out;
}

/** 按回合排成一行一行：「1. 炮二平五 马8进7」。blackFirst：让先局黑先走，第一回合红方空着。 */
export function rounds(texts, blackFirst = false) {
  const list = blackFirst ? ["……", ...texts] : texts;
  const out = [];
  for (let k = 0; k < list.length; k += 2) out.push(`${k / 2 + 1}. ${list[k]}${list[k + 1] ? ` ${list[k + 1]}` : ""}`);
  return out;
}

export { moveOf };
