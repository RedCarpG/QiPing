// 下象棋时给模型的文字（docs/xiangqi.md §3.3）：10 × 9 字母格（红大写、黑小写）+ 子力表（每个子「中文名 + ICCS 坐标（第几路）」）
// + 中文纵线记谱 + 子力对比 + 形势 + 威胁 + 这一步 + 推荐 + 棋风笔记。记谱、纵线、子力差、威胁都是插件按自己的局面算好的，
// 模型只照着说，不自己换算纵线、不数 FEN。纯函数。

import type { XqPly } from "../web/xiangqi-analysis.js";
import { openingName } from "../web/xiangqi-book.js";
import { lossWords } from "../web/xiangqi-review.js";
import { fileName, rounds, toChinese } from "../web/xiangqi-notation.js";
import { ADVISOR, BISHOP, BLACK, CANNON, HIDDEN, KING, KNIGHT, PAWN, Position, RED, ROOK, START_FEN, colorOf, ownSide, type Color } from "../web/xiangqi-rules.js";
import type { MoveLabel } from "../web/xiangqi-tactics.js";
import { LETTING, LEVEL_NAME, adaptLine, lettingTalk, type Level, type Mode } from "./talk-text.js";
import type { XqMoment } from "./xiangqi-moments.js";
import { handicapText, type Handicap } from "./xiangqi.js";

export interface XqView {
  mode: Mode;
  level: Level;
  /** 主人执什么。 */
  you: Color;
  startFen: string;
  moves: number[];
  /** 每一步的中文记谱（插件算的）。 */
  texts: string[];
  /** 第 k 步的分析在 plies[k - 1]（还没算完是 undefined）。 */
  plies: (XqPly | undefined)[];
  handicap: Handicap;
  giver: "her" | "you";
  /** 指导：第 k 步走之前你用了哪些帮助（help[k - 1]）。 */
  help?: string[][];
  /** 「跟着你」：这局是不是试探局（§4.7）、试探局里她是不是已经往上换过了。 */
  adapt?: { probe: boolean; raised?: boolean };
}

const HELP_TEXT: Record<string, string> = {
  hint: "要了提示",
  why: "问了「为什么」",
  threats: "开着威胁标记",
  retracted: "被她拦下以后收回、换了一步",
  followed: "走的就是她标出来的推荐",
  undo: "悔棋以后重下",
};

/** 指导局里你这一步用了哪些帮助（一句话；没用回 ""）。 */
export function helpText(v: XqView, k: number): string {
  const list = (v.help?.[k - 1] ?? []).map((h) => HELP_TEXT[h]).filter(Boolean);
  return list.length ? `这是指点局，主人第 ${k} 步用了提示：${list.join("、")}` : "";
}

const FILES = "abcdefghi";
/** 格子号 → ICCS 坐标（e0）。 */
export const sq = (s: number) => `${FILES[s % 9]}${Math.floor(s / 9)}`;
const LETTER = ["", "K", "A", "B", "N", "R", "C", "P"];
const RED_NAME = ["", "帅", "仕", "相", "马", "车", "炮", "兵"];
const BLACK_NAME = ["", "将", "士", "象", "马", "车", "炮", "卒"];
/** 子名（兵种 + 颜色）。 */
export const roleName = (role: number, color: Color) => (color === RED ? RED_NAME : BLACK_NAME)[role] ?? "子";
const sideName = (c: Color) => (c === RED ? "红" : "黑");
const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0");

/** 第 k 步是第几回合（一回合 = 红一步 + 黑一步；没走是 1）。报给主线的 turn 也用它（§3.1 节奏）。 */
export function xqRound(v: Pick<XqView, "startFen">, k: number): number {
  const blackFirst = new Position(v.startFen).side === BLACK;
  return Math.max(1, Math.ceil((k + (blackFirst ? 1 : 0)) / 2));
}

/** 下了 k 步以后的局面。 */
export function positionOf(v: Pick<XqView, "startFen" | "moves">, k = v.moves.length): Position {
  const pos = new Position(v.startFen);
  for (const m of v.moves.slice(0, k)) pos.make(m);
  return pos;
}

/** 第 k 步（从 1 起）是谁走的。 */
export function moverOf(v: Pick<XqView, "startFen" | "you">, k: number): "you" | "her" {
  const first = new Position(v.startFen).side;
  const c = (k - 1) % 2 === 0 ? first : first ^ 1;
  return c === v.you ? "you" : "her";
}

const hasHidden = (pos: Position) => pos.cells.some((p) => !!(p & HIDDEN));

/** 10 × 9 的字母格：左边横线 9–0，上面纵线 a–i，河的位置一行「楚河 汉界」。 */
export function boardText(pos: Position): string {
  const rows = ["   a b c d e f g h i"];
  for (let r = 9; r >= 0; r--) {
    const row: string[] = [];
    for (let f = 0; f < 9; f++) {
      const p = pos.cells[r * 9 + f];
      if (!p) row.push(".");
      // 揭棋的暗子：谁都不知道是什么（不写真身份，她不偷看）
      else if (p & HIDDEN) row.push(colorOf(p) === RED ? "X" : "x");
      else {
        const l = LETTER[pos.roleAt(r * 9 + f)] ?? "?";
        row.push(colorOf(p) === RED ? l : l.toLowerCase());
      }
    }
    rows.push(` ${r} ${row.join(" ")}`);
    if (r === 5) rows.push("   ~~~ 楚河 汉界 ~~~");
  }
  rows.push(`图例：K 帅/将 A 仕/士 B 相/象 N 马 R 车 C 炮 P 兵/卒${hasHidden(pos) ? "；X 是扣着的暗子（揭棋：谁都不知道是什么，按它站的位置的子走一步就翻开）" : ""}；大写红、小写黑；横线 0 是红方底线`);
  return rows.join("\n");
}

/** 「四路车」这类：纵线名 + 子名（红方中文数字、黑方阿拉伯数字）。 */
export function filePiece(pos: Position, s: number): string {
  const p = pos.cells[s];
  if (!p) return sq(s);
  const c = colorOf(p) as Color;
  const role = pos.roleAt(s);
  return `${fileName(s % 9, c)}${c === BLACK ? " " : ""}路${p & HIDDEN ? "暗子" : roleName(role, c)}`;
}

/** 「主人的四路车（f6）」「她的 7 路马（g3）」。 */
export function pieceAt(pos: Position, s: number, you: Color): string {
  const p = pos.cells[s];
  if (!p) return sq(s);
  return `${colorOf(p) === you ? "主人" : "她"}的${filePiece(pos, s)}（${sq(s)}）`;
}

/** 子力表的一行：帅 e0；仕 d0 f0；…；车 d1（六路）、f6（四路）；兵 a3 c4（过河 c5）。 */
export function pieceList(pos: Position, color: Color): string {
  const by: Record<number, number[]> = {};
  const hidden: number[] = [];
  for (let s = 0; s < 90; s++) {
    const p = pos.cells[s];
    if (p && colorOf(p) === color) (p & HIDDEN ? hidden : (by[pos.roleAt(s)] ??= [])).push(s);
  }
  const parts: string[] = [];
  if (hidden.length) parts.push(`扣着的暗子 ${hidden.length} 个（${hidden.map(sq).join(" ")}）`);
  for (const role of [KING, ADVISOR, BISHOP, ROOK, KNIGHT, CANNON, PAWN]) {
    const list = by[role];
    if (!list?.length) continue;
    const name = roleName(role, color);
    if (role === ROOK || role === KNIGHT || role === CANNON)
      parts.push(`${name} ${list.map((s) => `${sq(s)}（${fileName(s % 9, color)}${color === BLACK ? " " : ""}路${role === CANNON && s % 9 === 4 && ownSide(s, color) ? "，中炮" : ""}${!ownSide(s, color) ? "，过河" : ""}）`).join("、")}`);
    else if (role === PAWN) {
      const home = list.filter((s) => ownSide(s, color));
      const over = list.filter((s) => !ownSide(s, color));
      parts.push(`${name} ${[...home.map(sq), ...(over.length ? [`过河的 ${over.map(sq).join(" ")}`] : [])].join(" ")}`);
    } else parts.push(`${name} ${list.map(sq).join(" ")}`);
  }
  return parts.join("；");
}

const COUNT = ["", "一", "两", "三", "四", "五"];
/** 子力对比（主人看）：「主人多一个车、少一个马」；一样回「子力相同」。 */
export function materialText(pos: Position, you: Color): string {
  // 揭棋：暗子不知道是什么，只比明着的，后面说各有几个暗子
  if (hasHidden(pos)) {
    const plain = new Position(pos.fen().replace(/\*[a-zA-Z]/g, "1").replace(/\d+/g, (d) => String([...d].reduce((x, y) => x + Number(y), 0))));
    const n = (c: number) => pos.cells.filter((p) => !!(p & HIDDEN) && colorOf(p) === c).length;
    return `${materialText(plain, you)}（只算翻开的；扣着的主人 ${n(you)} 个、她 ${n(you ^ 1)} 个）`;
  }
  const a = pos.material(you);
  const b = pos.material((you ^ 1) as Color);
  const more: string[] = [];
  const less: string[] = [];
  for (const role of [ROOK, KNIGHT, CANNON, ADVISOR, BISHOP, PAWN]) {
    const d = a[role] - b[role];
    const name = role === ADVISOR ? "士" : role === BISHOP ? "象" : role === PAWN ? "兵" : roleName(role, RED);
    if (d > 0) more.push(`${COUNT[d] ?? d}个${name}`);
    if (d < 0) less.push(`${COUNT[-d] ?? -d}个${name}`);
  }
  if (!more.length && !less.length) return "子力相同";
  return `主人${more.length ? `多${more.join("、")}` : ""}${more.length && less.length ? "、" : ""}${less.length ? `少${less.join("、")}` : ""}`;
}

/** 双方「车 = 2、马炮 = 1」合计（进入残局用）。 */
export function majorsOf(pos: Position): number {
  let n = 0;
  for (const c of [RED, BLACK] as Color[]) {
    const m = pos.material(c);
    n += m[ROOK] * 2 + m[KNIGHT] + m[CANNON];
  }
  return n;
}

/** 标签的说法（targets：捉的、保的子）。 */
export function labelText(label: MoveLabel, captured = 0, color: Color = RED): string {
  const cap = captured ? roleName(captured, (color ^ 1) as Color) : "子";
  const t: Record<MoveLabel, string> = {
    mate: "将死",
    check: "将军",
    evade: "解将",
    discover: "抽将",
    capture: `吃${cap}`,
    trade: `兑${cap}`,
    fork: "捉双",
    chase: "捉子",
    threat: "叫杀",
    escape: "躲开被捉的子",
    protect: "保住被捉的子",
    center: "架中炮",
    rookOut: "出车",
    knightOut: "跳马",
    cross: "过河",
    quiet: "调整",
  };
  return t[label];
}

/** 一步的标签连起来（「吃车、将军」）。 */
export function labelsText(labels: MoveLabel[], captured: number, color: Color): string {
  return labels.map((l) => labelText(l, captured, color)).join("、");
}

const GRADE_TEXT = { ok: "没问题", slack: "亏了", blunder: "大错" } as const;
/** 杀形的名字。 */
export const SHAPE_NAME: Record<NonNullable<XqPly["shape"]>, string> = { knightCannon: "马后炮", doubleCannon: "重炮", smother: "闷宫", trough: "卧槽马", double: "双将" };

/** 威胁那几行（主人看）：将军、叫杀、几步杀、捉子、抽将、捉双、空头炮；每条写清是谁的、哪个子、在哪。 */
export function threatLines(pos: Position, ply: XqPly | undefined, you: Color): string[] {
  const out: string[] = [];
  if (!ply) return out;
  const who = (by: "you" | "her") => (by === "you" ? "主人" : "她");
  if (ply.mate > 0) out.push(`主人有 ${ply.mate} 步杀`);
  if (ply.mate < 0) out.push(`她有 ${-ply.mate} 步杀`);
  for (const t of ply.threats) {
    const [a, b, c] = t.at;
    switch (t.kind) {
      case "check":
        out.push(`${t.by === "you" ? "她" : "主人"}被将军`);
        break;
      case "mateThreat": {
        const m = a | (b << 7);
        out.push(`${who(t.by)}叫杀：${t.by === "you" ? "她" : "主人"}不应的话，${who(t.by)}下一步 ${toChinese(pos.cells, m)}（${sq(a)}→${sq(b)}）就将死`);
        break;
      }
      case "chase":
        out.push(`${pieceAt(pos, a, you)}被${who(t.by)}捉着（没根，或者攻击它的子更便宜）`);
        break;
      case "emptyCannon":
        out.push(`${pieceAt(pos, a, you)}是空头炮（在对方将的纵线上，中间没子）`);
        break;
      case "discover":
        out.push(`${who(t.by)}有抽将：${toChinese(pos.cells, a | (b << 7))}（${sq(a)}→${sq(b)}），将军以后能吃${c !== undefined ? ` ${pieceAt(pos, c, you)}` : "子"}`);
        break;
      case "fork":
        out.push(`${who(t.by)}能捉双：${toChinese(pos.cells, a | (b << 7))}（${sq(a)}→${sq(b)}），同时捉 ${[c, t.at[3]].filter((x) => x !== undefined).map((s) => pieceAt(pos, s!, you)).join(" 和 ")}`);
        break;
    }
  }
  return out;
}

/** 走之前的局面上一步的记谱（插件算）。 */
const moveText = (pos: Position, m: number) => toChinese(pos.cells, m);

/** 推荐那一行：「马三退五（解将）、炮五平六（躲开被捉的子）」。 */
export function suggestText(pos: Position, list: XqPly["best"]): string {
  const c = pos.side as Color;
  return list.map((s) => `${moveText(pos, s.move)}（${labelsText(s.labels, pos.cells[s.move >> 7] ? pos.roleAt(s.move >> 7) : 0, c)}）`).join("、");
}

/** 「主人上一步（第 19 步 车九平六）：损失 180 分 → 亏了（第 1 推荐是 兵三进一）」/「她这一步（第 20 步 马8进7）：吃兵，过河」。 */
export function moveLine(v: XqView, ply: XqPly): string {
  const pos = positionOf(v, ply.turn - 1);
  const text = v.texts[ply.turn - 1] ?? moveText(pos, ply.move);
  const color = pos.side as Color;
  const what = labelsText(ply.labels, ply.captured, color);
  const shape = ply.shape ? `（${SHAPE_NAME[ply.shape]}）` : "";
  if (ply.by === "her") return `她这一步（第 ${ply.turn} 步 ${text}）：${what}${shape}`;
  const head = `主人上一步（第 ${ply.turn} 步 ${text}）：${what}${shape}`;
  if (ply.loss === null) return `${head}；（这一步的损失没算出来）`;
  const best = ply.best[0];
  const isBest = !best || best.move === ply.move;
  let why = "";
  if (ply.why === "allowMate") why = `走了以后她有 ${-ply.mate} 步杀`;
  else if (ply.why === "missedMate") why = `错过了 ${ply.mateBefore} 步杀`;
  const rec = !isBest && best ? `第 1 推荐是 ${moveText(pos, best.move)}` : "";
  const tail = [why, rec].filter(Boolean).join("；");
  return `${head}；损失 ${ply.loss} 分 → ${GRADE_TEXT[ply.grade]}${isBest ? "（就是最好的一手）" : ""}${tail ? `（${tail}）` : ""}`;
}

export interface XqStateOptions {
  /** 写到第几步（默认最后一步）。 */
  at?: number;
  /** 带不带推荐（对弈里只在「你问」时给）。 */
  recommend?: boolean;
  notes?: string[];
  /** 一局完了。 */
  result?: { text: string };
}

/** 局势一句话（局势分，主人看）。 */
export function xqLeaning(score: number): string {
  if (score >= 100) return "主人有杀";
  if (score <= -100) return "她有杀";
  if (score >= 60) return "主人大优";
  if (score >= 20) return "主人好";
  if (score >= 8) return "主人稍好";
  if (score > -8) return "差不多";
  if (score > -20) return "她稍好";
  if (score > -60) return "她好";
  return "她大优";
}

/** 叫不了模型时她直接说给主人听的局势（第一人称、不报分；xqLeaning 是给模型看的）。 */
export function xqLeaningSaid(score: number): string {
  if (score >= 100) return "你有杀了";
  if (score <= -100) return "我有杀了";
  if (score >= 60) return "你占大优";
  if (score >= 20) return "你占优";
  if (score >= 8) return "你稍好";
  if (score > -8) return "差不多";
  if (score > -20) return "我稍好";
  if (score > -60) return "我占优";
  return "我占大优";
}

/** 给 talk 的 state（最多 4000 字）：§3.3 那一段。 */
export function xqStateText(v: XqView, opts: XqStateOptions = {}): string {
  const at = Math.min(opts.at ?? v.moves.length, v.moves.length);
  const pos = positionOf(v, at);
  const youName = sideName(v.you);
  const herName = sideName((v.you ^ 1) as Color);
  const mode = v.mode === "guide" ? "指点（她教主人：不抢着赢，坏棋会拦）" : `对弈（${LEVEL_NAME[v.level]}）`;
  const next = pos.side === v.you ? "轮到主人" : "轮到她";
  const first = new Position(v.startFen).side;
  const where = opts.result ? `一共 ${at} 步，${opts.result.text}` : at ? `第 ${at} 步刚下完（第 ${xqRound(v, at)} 回合），${next}` : `还没走，${next}`;
  const hc = v.handicap !== "none" ? ` · ${handicapText(v.handicap, v.giver)}` : "";
  const lines = [
    `棋枰 · ${/[*]/.test(v.startFen) ? "揭棋（扣着的子谁都不知道是什么，她也不知道）" : "象棋"} · ${mode}${hc} · 主人执${youName}（${v.you === RED ? "大写" : "小写"}），她执${herName}（${v.you === RED ? "小写" : "大写"}） · ${where}`,
  ];
  // 「跟着你」（§4.4）：不带数、不说难度 / 档 / 让你；没有故意让
  const adapt = adaptLine(v);
  if (adapt) lines.push(adapt);
  const name = v.startFen === START_FEN ? openingName(v.moves.slice(0, at)) : null;
  if (name) lines.push(`开局：${name}`);
  lines.push("", boardText(pos), "");
  lines.push(`${youName}（主人）：${pieceList(pos, v.you)}`);
  lines.push(`${herName}（她）：${pieceList(pos, (v.you ^ 1) as Color)}`);
  lines.push(`子力：${materialText(pos, v.you)}`);
  if (at) {
    const all = rounds(v.texts.slice(0, at), first === BLACK);
    const recent = all.slice(-10);
    lines.push("", `记谱${all.length > 10 ? `（最近 10 回合；前 ${all.length - 10} 回合${name ? "是上面那路开局" : "略"}）` : ""}：${recent.join(" ")}`);
    const prevPos = positionOf(v, at - 1);
    const m = v.moves[at - 1];
    const cap = prevPos.cells[m >> 7];
    const by = moverOf(v, at);
    lines.push(
      `最后一步：${by === "you" ? "主人" : "她"} ${v.texts[at - 1]}（${sq(m & 127)}→${sq(m >> 7)}）${cap ? `，吃了${pieceAt(prevPos, m >> 7, v.you)}` : ""}`,
    );
  }
  const ply = at ? v.plies[at - 1] : undefined;
  if (at && !ply) lines.push("", "（这一步的分析还在算：别评价谁好谁坏）");
  if (ply) {
    const back = at >= 3 ? v.plies[at - 3] : undefined;
    lines.push("");
    lines.push(`形势（主人这边看，−100 到 100）：第 ${at} 步前 ${signed(ply.before)}，现在 ${signed(ply.score)}（${xqLeaning(ply.score)}）${back ? `；一个来回前 ${signed(back.score)}` : ""}`);
    const th = threatLines(pos, ply, v.you);
    lines.push(th.length ? `威胁：\n${th.map((t) => `- ${t}`).join("\n")}` : "威胁：没有（没有将军、叫杀、捉子、抽将、空头炮）");
    const yours = ply.by === "you" ? ply : at >= 2 ? v.plies[at - 2] : undefined;
    if (yours && yours.by === "you") lines.push(moveLine(v, yours));
    if (ply.by === "her") lines.push(moveLine(v, ply));
    if (v.mode === "guide" && yours && yours.by === "you") {
      const h = helpText(v, yours.turn);
      lines.push(h ? `${h}（靠这些拿到的好处是正常的，别当惊喜）` : `这是指点局，主人第 ${yours.turn} 步没用提示，是自己走的`);
    }
    // 推荐：指导、让着你里默认给；对弈只在「你问」时（调的一方传 recommend）
    const rec = opts.recommend ?? (v.mode === "guide" || v.level === "easy");
    if (rec && !opts.result && pos.side === v.you && ply.next.length && at === v.moves.length) lines.push(`推荐（轮到主人）：${suggestText(pos, ply.next)}`);
    // 讲的是前面一步（分析晚到），后面已经走了的写成「接下来」
    const later = v.moves.slice(at, at + 2).map((_, j) => `${moverOf(v, at + j + 1) === "you" ? "主人" : "她"} ${v.texts[at + j]}`);
    if (later.length && !opts.result) lines.push(`接下来已经走了：${later.join("，")}`);
  }
  if (opts.notes?.length) lines.push("", `棋风笔记（插件本机记的，最近 10 局象棋）：${opts.notes.join("；")}。`);
  return lines.join("\n").slice(0, 4000);
}

/** 推给主线的一行（最多 80 字）：「在和主人下象棋（对弈·认真），第 10 回合，轮到主人，她多一个兵、局势她稍好」。 */
export function xqContextLine(v: XqView): string {
  const pos = positionOf(v);
  const at = v.moves.length;
  const mode = v.mode === "guide" ? "指点" : `对弈·${LEVEL_NAME[v.level]}`;
  const round = xqRound(v, at);
  // 最近一步算好了的分析（后面的还在算）
  const ply = [...v.plies.slice(0, at)].reverse().find((p) => p);
  const mat = materialText(pos, v.you);
  return `在和主人下象棋（${mode}），第 ${round} 回合，${pos.side === v.you ? "轮到主人" : "轮到她"}，${mat}${ply ? `，局势${xqLeaning(ply.score)}` : ""}`.slice(0, 80);
}

/** 桌宠输入框带全文时（最多 3000 字）：和 state 一样，不带棋风笔记。 */
export function xqContextFull(v: XqView): string {
  return xqStateText(v, { recommend: v.mode === "guide" || v.level === "easy" }).slice(0, 3000);
}


const whoName = (by: "you" | "her") => (by === "you" ? "主人" : "她");

/** 关键时刻的 event 和 style（§3.1、§3.3）。对弈里不教怎么解（推荐只在他问时说）。 */
export function xqMomentText(m: XqMoment, v: XqView, ply: XqPly): { event: string; style: string } {
  const k = ply.turn;
  const text = v.texts[k - 1] ?? "";
  const pos = positionOf(v, k);
  const prevPos = positionOf(v, k - 1);
  const guide = v.mode === "guide";
  const reply = v.moves.length > k && moverOf(v, k + 1) === "her" ? `，她接下来走了 ${v.texts[k]}` : "";
  const one = "最多提一个记谱，别说表里没有的威胁。";
  switch (m.id) {
    case "you-blunder": {
      const why =
        ply.why === "allowMate" ? `，走了以后她有 ${-ply.mate} 步杀` : ply.why === "missedMate" ? `，错过了 ${ply.mateBefore} 步杀` : ply.net <= -300 ? "，白送了子" : "";
      const best = ply.best[0] && ply.best[0].move !== ply.move ? `（第 1 推荐是 ${toChinese(prevPos.cells, ply.best[0].move)}）` : "";
      return {
        event: `主人第 ${k} 步 ${text} 大错：损失 ${ply.loss ?? 0} 分${why}${guide ? best : ""}${reply}。`,
        style: `一两句。可以得意，也可以心疼他；${guide ? "可以点一下该走哪（就说推荐里那一个）；" : "对弈里别告诉他该怎么走；"}${one}`,
      };
    }
    case "her-mate":
      return {
        event: `她搜到了杀：${-ply.mate} 步之内主人怎么走都挡不住${ply.shape ? `（最后是${SHAPE_NAME[ply.shape]}）` : ""}。`,
        style: "一两句，得意一下，别说具体怎么杀；别报记谱。",
      };
    case "missed-mate":
      return {
        event: `主人第 ${k} 步 ${text} 错过了 ${ply.mateBefore} 步杀${guide && ply.best[0] ? `（${toChinese(prevPos.cells, ply.best[0].move)} 能杀）` : ""}。`,
        style: guide ? "一两句，替他可惜，点一下刚才那一步能杀。" : "一两句，替他可惜，或者偷偷松一口气；对弈里别说那一步是什么。",
      };
    case "discover": {
      const first = v.texts[k - 3] ?? "";
      return {
        event: `${whoName(ply.by)}抽将得手：第 ${k - 2} 步 ${first} 将军，这一步 ${text} 吃了${roleName(ply.captured, (prevPos.side ^ 1) as Color)}。`,
        style: `一两句，${ply.by === "her" ? "得意" : "惊讶、不服"}；${one}`,
      };
    }
    case "capture-you":
    case "capture-her": {
      const by = m.id === "capture-you" ? "you" : "her";
      return {
        event: `${whoName(by)}净赚了一个${m.values?.what ?? "子"}：第 ${k - 1} 步 ${v.texts[k - 2] ?? ""}、第 ${k} 步 ${text}，一来一回以后 ${materialText(pos, v.you)}。`,
        style: `一两句，${by === "her" ? "得意，或者逗他" : "心疼自己的子、不服气"}；${one}`,
      };
    }
    case "sacrifice":
      return {
        event: `${whoName(ply.by)}第 ${k} 步 ${text} 弃子：送了子，可局势没掉（${signed(ply.before)} → ${signed(ply.score)}）。`,
        style: ply.by === "her" ? "一两句，卖个关子，别说后手是什么。" : "一两句，惊讶、警惕：这是送的还是陷阱？别说怎么应。",
      };
    case "threat": {
      const victim = ply.by === "her" ? "主人" : "她";
      return {
        event: `${whoName(ply.by)}第 ${k} 步 ${text} 叫杀：${victim}不应的话下一步就被将死。`,
        style: ply.by === "her" ? (guide ? "一两句，提醒他有杀，可以说一句怎么防。" : "一两句，提醒他小心，但别说怎么解。") : "一两句，有点慌；别报记谱。",
      };
    }
    case "her-losing":
      return {
        event: ply.score >= 100 ? `她快输了：主人有 ${ply.mate} 步杀。` : `她快输了：局势对主人很有利（${signed(ply.score)}，${materialText(pos, v.you)}）。`,
        style: "一两句，有点慌、不服气；别报记谱。",
      };
    case "her-winning":
      return {
        event: ply.score <= -100 ? "她快赢了：她已经搜到杀了。" : `她快赢了：局势对她很有利（${signed(ply.score)}，${materialText(pos, v.you)}）。`,
        style: "一两句，得意一下，别说太满；别报记谱。",
      };
    case "you-good":
      return {
        event: `主人第 ${k} 步 ${text} 是好棋：${labelsText(ply.labels, ply.captured, prevPos.side as Color)}，就是最好的一手（局势 ${signed(ply.before)} → ${signed(ply.score)}）。`,
        style:
          v.mode === "guide"
            ? `一句，是他自己找到的（没用提示），可以夸，口气像老师看到学生开窍了；${one}`
            : `一句，夸他，或者假装不在意；${one}`,
      };
    case "empty-cannon": {
      const by = ply.by === "you" ? "her" : "you";
      const at = ply.threats.find((t) => t.kind === "emptyCannon" && t.by === by)?.at[0];
      return {
        event: `${whoName(by)}摆成了空头炮${at !== undefined ? `：${pieceAt(pos, at, v.you)}` : ""}，${whoName(ply.by)}这一步没解掉。`,
        style: `一句；${by === "her" ? "得意" : "有点紧张"}；${one}`,
      };
    }
    case "trade":
      return { event: `双方兑了车（第 ${k - 1}、${k} 步）：${materialText(pos, v.you)}。`, style: "一句，说说兑车以后的样子；别报记谱。" };
    case "swing": {
      const prev = v.plies[k - 3];
      return {
        event: `一个来回局势变了：${signed(prev?.score ?? 0)} → ${signed(ply.score)}，现在${xqLeaning(ply.score)}。`,
        style: "一句，说说局势变了；别报记谱。",
      };
    }
    case "you-followed":
      return {
        event: `主人第 ${k} 步 ${text}：${helpText(v, k) || "这是指点局，主人用了提示"}，走对了（局势 ${signed(ply.before)} → ${signed(ply.score)}）。`,
        style: "一句，老师的口气（照我说的走了，不错），别惊讶、别夸张；别报记谱。",
      };
    case "endgame":
      return { event: `进入残局了：双方的车马炮不多了（${materialText(pos, v.you)}）。`, style: "一句，说说进残局了；别报记谱。" };
  }
}

export type XqAskPreset = "this-move" | "losing" | "hint" | "why";

/** 「提示」马上说的那一句：走哪一步、为什么（标签），第二个推荐带一句。 */
function hintPlain(pos: Position, next: XqPly["best"]): string {
  const [a, b] = next;
  const what = labelsText(a.labels, pos.cells[a.move >> 7] ? pos.roleAt(a.move >> 7) : 0, pos.side as Color);
  return `走 ${toChinese(pos.cells, a.move)}${what ? `，${what}` : ""}${b ? `；${toChinese(pos.cells, b.move)} 也行` : ""}。`;
}

/** 你问的：event、style、问不到模型时算法的一句（ask-plain / hint-plain 的 {why}）、带不带推荐。 */
export function xqAskText(
  preset: XqAskPreset | undefined,
  text: string,
  v: XqView,
  hypo: XqPly | null = null,
): { kind: "asked" | "hint"; question: string; event: string; style: string; plain: string; recommend: boolean; maxChars: number; instant?: true } {
  const at = v.moves.length;
  const last = [...v.plies].reverse().find((p) => p);
  const lastYou = [...v.plies].reverse().find((p) => p?.by === "you");
  const strict = v.mode === "play" && v.level !== "easy";
  const pos = positionOf(v);
  if (preset === "hint") {
    const next = last && last.turn === at ? last.next : [];
    const top = next[0];
    return {
      kind: "hint",
      question: text || "提示",
      event: top ? `主人要提示：推荐 ${suggestText(pos, next.slice(0, 2))}。棋盘上已经标出来了（1、2）。` : "主人要提示，算法还没算完这一步。",
      style: "说为什么，提一个记谱就够。",
      plain: top ? hintPlain(pos, next.slice(0, 2)) : "我还在看……",
      recommend: true,
      maxChars: 80,
      // 算法那一句马上说，不叫模型
      instant: true,
    };
  }
  if (preset === "why" && hypo) {
    const before = positionOf(v);
    const best = hypo.best.filter((b) => b.move !== hypo.move).slice(0, 2);
    const hv: XqView = { ...v, moves: [...v.moves, hypo.move], texts: [...v.texts, toChinese(before.cells, hypo.move)], plies: [...v.plies.slice(0, at), hypo] };
    return {
      kind: "asked",
      question: text || "为什么这步不好",
      event: `主人想走第 ${hypo.turn} 步，还没落子。${moveLine(hv, hypo)}${best.length ? `；该走 ${suggestText(before, best)}（棋盘上标了 1、2）` : ""}。`,
      style: "说为什么这步不好、该走哪，最多两个记谱。",
      plain: `${hypo.why === "allowMate" ? (hypo.mate < 0 ? `走了这步，我有 ${-hypo.mate} 步杀` : "走了这步，我就有杀") : `${lossWords(hypo.loss ?? 0)}${hypo.net <= -300 ? "，白送子" : ""}`}${best.length ? `，走 ${toChinese(before.cells, best[0].move)} 好（标了 1）` : ""}。`,
      recommend: true,
      maxChars: 100,
      instant: true,
    };
  }
  if (!preset && v.mode === "play" && LETTING.test(text)) {
    // 「你是不是让我了」：照实答（§4.4），按难度分三种（talk-text.ts 的 lettingTalk）
    const l = lettingTalk(v.level, adaptLine(v));
    return { kind: "asked", question: text, ...l, recommend: !strict, maxChars: 60 };
  }
  if (preset === "this-move" || /这步|这一步|这着/.test(text)) {
    if (!lastYou) return { kind: "asked", question: text || "这步怎么样", event: "主人还没走。", style: "一两句，口语。", plain: "你还没走呢", recommend: !strict, maxChars: 60 };
    const g = lastYou.grade;
    return {
      kind: "asked",
      question: text || "这步怎么样",
      event: `主人问他第 ${lastYou.turn} 步怎么样。${moveLine(v, lastYou)}。`,
      style: g === "ok" ? "一两句，说好在哪；最多提一个记谱。" : "一两句，照分析说问题在哪；最多提一个记谱。",
      plain: g === "ok" ? "没什么问题" : lastYou.why === "allowMate" ? "这步让我有杀了" : lossWords(lastYou.loss ?? 0),
      recommend: !strict,
      maxChars: 60,
    };
  }
  if (preset === "losing" || /输|赢|局势|形势/.test(text)) {
    const sc = last?.score ?? 0;
    return {
      kind: "asked",
      question: text || "我是不是要输了",
      event: `主人问局势：${xqLeaning(sc)}（${signed(sc)}），${materialText(pos, v.you)}。`,
      style: "一两句，照局势说，别说分析里没有的胜负。",
      plain: xqLeaningSaid(sc),
      recommend: !strict,
      maxChars: 60,
    };
  }
  if (strict && /走哪|下哪|怎么走|怎么下|提示|该走/.test(text))
    return {
      kind: "asked",
      question: text,
      event: "主人在对弈里问走哪：对弈里不给提示，算法也不给推荐。",
      style: "对弈里不给提示，逗他一句；别说任何记谱。",
      plain: "对弈可不给提示哦",
      recommend: false,
      maxChars: 50,
    };
  return {
    kind: "asked",
    question: text,
    event: last ? `主人在下象棋时说的话。现在：${xqLeaning(last.score)}，${materialText(pos, v.you)}。` : "主人在下象棋时说的话。",
    style: "一两句，口语；照【游戏给的】回答，不知道的别编，别说表里没有的子和威胁。",
    plain: last ? xqLeaningSaid(last.score) : "我在想",
    recommend: !strict,
    maxChars: 80,
  };
}
