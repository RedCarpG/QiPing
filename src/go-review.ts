// 围棋复盘（docs/go.md §3.4，G4）：转折点讲解、总评、复盘里问这一手的文字。纯函数：只拼字。
// 转折点插件按对局记录自己挑一遍（web/go-review.js，和页面同一个函数），页面要讲的那一手对得上才讲；
// 一手的分析（档、推荐、pv）由页面报的两个 raw 按插件自己的局面重拼（src/go-guide.ts 的 goPlyOf，战术插件自己算）。
// 讲解的规矩照五子棋、象棋（src/review.ts、src/xiangqi-review.ts）：一到三句，最多两个坐标；讲过的存进对局记录。
// 自带引擎估得粗（G2a）：**只说档，不说目数**，也不报胜率的数；形势只说方向。

import type { GoPly } from "../web/go-analysis.js";
import { GO_ERROR_WORD, GO_GOOD_WORD, type GoFact, type GoPointKind } from "../web/go-review.js";
import { coordName } from "../web/go-rules.js";
import { plyText, trendText } from "./go-guide.js";
import { rulesLine, type GoView } from "./go-talk-text.js";

/** 讲解最多多少字（§3.4）。 */
export const GO_REVIEW_CHARS = 120;

const KIND_TEXT: Record<GoPointKind, string> = { bad: "大错", good: "好棋", take: "提了一块", dragon: "大龙被杀", ko: "开劫" };
/** 给模型的规矩（每一段都带）：只说档，别说目数和胜率的数。 */
const NO_NUMBERS = "自带引擎估得粗：只说档（好、亏了、大错）和战术上的事（送吃、逃征子、吃掉几子），别说目数，也别报胜率的数；最多两个坐标。";

/** 转折点的种类和这一手对得上吗（大错、好棋只能是主人的手）。 */
export function goPointFits(kind: GoPointKind, fact: GoFact): boolean {
  return (kind !== "bad" && kind !== "good") || fact.by === "you";
}

const where = (cell: number, size: number) => (cell < 0 ? "停一手" : coordName(cell, size));
const who = (by: "you" | "her") => (by === "you" ? "主人" : "她");

/** 一手的事实说成字（只说战术上准的，不说目数）：「送吃 4 子」「吃掉一块（5 子）」「提了 3 子」。 */
export function factWords(f: GoFact): string {
  const out: string[] = [];
  for (const e of f.errors) out.push(`${GO_ERROR_WORD[e.kind] ?? "战术错"}（${e.size} 子）`);
  for (const g of f.good) out.push(`${GO_GOOD_WORD[g.kind] ?? "好"}一块（${g.size} 子）`);
  if (f.captured && !f.good.some((g) => g.kind === "capture" || g.kind === "kill")) out.push(`提了 ${f.captured} 子`);
  if (f.ko) out.push("开劫");
  return out.join("、");
}

/** 该下的那一路（下之前的 pv）写成坐标，最多 max 手；第一手就是下了的那手（主人下对了）回空。 */
export function pvWords(ply: Pick<GoPly, "cell">, pv: readonly number[] | undefined, size: number, max = 5): string {
  const line = (pv ?? []).filter((c) => c >= 0).slice(0, max);
  if (!line.length || line[0] === ply.cell) return "";
  return line.map((c) => coordName(c, size)).join(" ");
}

/** 那时更好的点（推荐里不是下了的那几手），坐标。 */
const betterWords = (ply: GoPly | null, size: number) =>
  (ply?.best ?? [])
    .filter((c) => c >= 0 && c !== ply!.cell)
    .slice(0, 2)
    .map((c) => coordName(c, size));

/** 叫不了模型时讲解换成这一句（算法拼的）。 */
export function goPointPlain(kind: GoPointKind, f: GoFact, ply: GoPly | null, v: GoView): string {
  const head = `第 ${f.turn} 手${f.by === "her" ? "她" : ""} ${where(f.cell, v.size)}`;
  const facts = factWords(f);
  if (kind === "bad") {
    const better = betterWords(ply, v.size);
    return `${head}：${facts || "这手亏了"}${better.length ? `；该下 ${better[0]}` : ""}。`;
  }
  if (kind === "good") return `${head}：好棋${facts ? `（${facts}）` : ""}。`;
  if (kind === "take") return `${head}：提了${f.by === "her" ? "你" : "她"} ${f.captured} 子。`;
  if (kind === "dragon") return `${head}：杀掉了你的大龙${facts ? `（${facts}）` : ""}。`;
  return `${head}：${KIND_TEXT[kind]}。`;
}

/** 形势的方向（下之前 → 下了以后），没算的不写。 */
function trendWords(ply: GoPly | null, size: number): string {
  if (!ply) return "";
  return `；形势（自带引擎粗估，只看方向）：${trendText(ply.before, size)} → ${trendText(ply.score, size)}`;
}

/** 讲某一个转折点：event 和 style。pv：下之前那个局面的主变（该下的那一路）。 */
export function goPointText(kind: GoPointKind, f: GoFact, ply: GoPly | null, v: GoView, pv?: readonly number[]): { event: string; style: string } {
  const facts = factWords(f);
  const grade = ply && f.by === "you" ? plyText(ply).split("；")[0] : "";
  const head = `复盘，讲第 ${f.turn} 手。${who(f.by)}下在 ${where(f.cell, v.size)}${facts ? `：${facts}` : ""}${grade && !facts ? `：${grade}` : ""}${trendWords(ply, v.size)}`;
  const next = v.moves[f.turn];
  const reply = next !== undefined ? `；下一手${f.by === "you" ? "她" : "主人"}下了 ${where(next, v.size)}` : "";
  if (kind === "bad") {
    const better = betterWords(ply, v.size);
    const line = ply ? pvWords(ply, pv, v.size) : "";
    return {
      event: `${head}${better.length ? `；当时更好的：${better.join("、")}` : ""}${line ? `；该下的那一路（算法算的，棋盘上摆出来了，标 1 2 3）：${line}` : ""}${reply}。这一手是这局的转折点（大错）。`,
      style: `像坐在旁边复盘：一到三句，说这一手为什么不好、该下哪（棋盘上摆着）；可以心疼也可以笑他，别挖苦。${NO_NUMBERS}`,
    };
  }
  if (kind === "good")
    return {
      event: `${head}${reply}。这一手是这局的转折点（好棋）。`,
      style: `一两句，说好在哪，夸他一下或者假装不服气。${NO_NUMBERS}`,
    };
  return {
    event: `${head}${reply}。这一手是这局的转折点（${KIND_TEXT[kind]}）。`,
    style:
      f.by === "her"
        ? `一两句，说她这一手厉害在哪；可以得意一点。${NO_NUMBERS}`
        : `一两句，说主人这一手为什么是关键；有点不服气也行。${NO_NUMBERS}`,
  };
}

export interface GoReviewMeta {
  mode: "play" | "guide";
  level: string;
  result: "you" | "her" | "draw" | null;
  resigned?: boolean;
  herResigned?: boolean;
}

/** 结果的说法（不带目数）：「数子她胜」「主人认输」「没下完」。 */
export function goReviewResult(m: GoReviewMeta): string {
  if (m.result === null) return "没下完";
  if (m.resigned) return "主人认输，她赢了";
  if (m.herResigned) return "她认输，主人赢了";
  if (m.result === "draw") return "数子和棋";
  return `数子${m.result === "her" ? "她" : "主人"}胜`;
}

/** 复盘时给模型的 state：规则、执色、结果（不带目数）、这一局到第几手。 */
export function goReviewState(v: GoView, meta: GoReviewMeta, at: number, notes: string[] = []): string {
  const youName = v.you === "black" ? "黑" : "白";
  return [
    rulesLine(v),
    `主人执${youName}，她执${v.you === "black" ? "白" : "黑"}；${meta.mode === "guide" ? "指点局" : "对弈"}；一共 ${v.moves.length} 手；结果：${goReviewResult(meta)}`,
    `复盘停在第 ${at} 手（自带引擎粗估：别说目数和胜率的数）`,
    ...notes,
  ].join("\n");
}

/** 转折点那一串（总评、叫不了模型时都用）：「第 23 手 C4 大错（送吃 4 子）」。 */
function pointBrief(kind: GoPointKind, f: GoFact, v: GoView): string {
  const facts = factWords(f);
  return `第 ${f.turn} 手${f.by === "her" ? "她" : ""} ${where(f.cell, v.size)} ${KIND_TEXT[kind]}${facts && kind !== "take" && kind !== "ko" ? `（${facts}）` : ""}`;
}

/** 打开复盘时她先说的总评：event、style、叫不了模型时那一句。 */
export function goSummaryText(meta: GoReviewMeta, v: GoView, points: { kind: GoPointKind; fact: GoFact }[], styleLine = ""): { event: string; style: string; plain: string } {
  const list = points.map((p) => pointBrief(p.kind, p.fact, v));
  const mode = meta.mode === "guide" ? "指点" : "对弈";
  const head = `${mode} · ${v.size} 路${v.handicap ? ` · 让 ${v.handicap} 子` : ""} · 一共 ${v.moves.length} 手 · ${goReviewResult(meta)}`;
  return {
    event: `复盘总评。${head}。${list.length ? `这一局有 ${list.length} 个转折点：${list.join("；")}。` : "这一局没什么大起大落（算法没找到转折点）。"}${styleLine ? `棋风笔记：${styleLine}。` : ""}`,
    style: `一两句总评：这局${meta.result === "draw" ? "怎么和的" : "输赢在哪"}，最要紧的是哪一手。棋风笔记里有相关的可以带一句。${NO_NUMBERS}`,
    plain: list.length ? `这一局有 ${list.length} 个转折点：${list.join("；")}。` : `${head}，没什么大起大落。`,
  };
}

/** 复盘里你问这一手（输入框「问她这一手…」）。 */
export function goReviewAskText(f: GoFact | undefined, ply: GoPly | null, kind: GoPointKind | null, v: GoView, pv?: readonly number[]): { event: string; style: string; plain: string } {
  if (!f) return { event: "复盘里，主人问开局还没下子的时候。", style: "一两句，口语；照【游戏给的】回答，不知道的别编。", plain: "还没下呢。" };
  const point = kind ? `（这一手是转折点：${KIND_TEXT[kind]}）` : "";
  const facts = factWords(f);
  const grade = ply && f.by === "you" ? plyText(ply).split("；")[0] : "";
  const line = ply && f.by === "you" && (f.errors.length || ply.grade === "blunder" || ply.grade === "slack") ? pvWords(ply, pv, v.size, 4) : "";
  return {
    event: `复盘里，主人在看第 ${f.turn} 手${point}。${who(f.by)}下在 ${where(f.cell, v.size)}${facts ? `：${facts}` : ""}${grade ? `；档：${grade}` : ""}${trendWords(ply, v.size)}${line ? `；该下的那一路：${line}` : ""}。`,
    style: `一到三句，照分析回答他问的；分析里没有的别编。${NO_NUMBERS}`,
    plain: `第 ${f.turn} 手 ${where(f.cell, v.size)}：${facts || grade || "看不出什么"}。`,
  };
}
