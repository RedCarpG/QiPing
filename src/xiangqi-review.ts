// 象棋复盘（docs/xiangqi.md §3.4，X3）：转折点讲解、总评、杀法回放、复盘里问这一步的文字。纯函数：只拼字。
// 转折点插件按对局记录自己挑一遍（web/xiangqi-review.js，和页面同一个函数），页面要讲的那一步对得上才讲；
// 一步的分析（标签、推荐、pv）由页面报的两个 raw 按插件自己的局面重拼（src/xiangqi.ts 的 parseRaw + buildPly）。
// 讲解的规矩照五子棋（src/review.ts）：一到三句，最多两个着法；讲过的存进对局记录。

import type { XqPly } from "../web/xiangqi-analysis.js";
import { lineText, lossWords, shapeName, type XqPointKind } from "../web/xiangqi-review.js";
import type { MateShape } from "../web/xiangqi-tactics.js";
import { labelsText, moveLine, positionOf, suggestText, type XqView } from "./xiangqi-talk-text.js";
import type { Color } from "../web/xiangqi-rules.js";

/** 讲解最多多少字（§3.4）。 */
export const XQ_REVIEW_CHARS = 120;

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0");

const KIND_TEXT: Record<XqPointKind, string> = { bad: "大错", good: "好棋", mate: "杀开始的那一步", check: "抽将", take: "吃大子", sac: "弃子" };

/** 转折点的种类和这一步对得上吗（大错、好棋只能是主人的步）。 */
export function xqPointFits(kind: XqPointKind, ply: XqPly): boolean {
  return (kind !== "bad" && kind !== "good") || ply.by === "you";
}

/** 走之前的主变（该走的那几步）写成记谱：「兵三进一 卒3进1 马八进七」。 */
export function lineWords(v: Pick<XqView, "startFen" | "moves">, ply: XqPly, max = 5): string {
  return lineText(positionOf(v, ply.turn - 1), (ply.line ?? []).slice(0, max)).join(" ");
}

/** 主线后面那几步（走了以后）：「马7进6 车二平四」。 */
function nextWords(v: Pick<XqView, "startFen" | "moves">, ply: XqPly, max = 4): string {
  return lineText(positionOf(v, ply.turn), (ply.lineNext ?? []).slice(0, max)).join(" ");
}

/** 叫不了模型时讲解换成这一句（算法拼的）。 */
export function xqPointPlain(kind: XqPointKind, ply: XqPly, v: XqView): string {
  const text = v.texts[ply.turn - 1];
  const head = `第 ${ply.turn} 步${ply.by === "her" ? "她" : ""} ${text}`;
  if (kind === "bad") {
    const pv = lineWords(v, ply, 3);
    const why = ply.why === "allowMate" ? `走了以后她有 ${-ply.mate} 步杀` : ply.why === "missedMate" ? `错过了 ${ply.mateBefore} 步杀` : lossWords(ply.loss ?? 0);
    return `${head}：${why}${pv ? `；该走 ${pv}` : ""}。`;
  }
  if (kind === "good") return `${head}：好棋（局势 ${signed(ply.before)} → ${signed(ply.score)}）。`;
  if (kind === "mate") return `${head}：从这里起${ply.score >= 100 ? "你" : "她"}有杀了${ply.mate ? `（${Math.abs(ply.mate)} 步）` : ""}。`;
  return `${head}：${KIND_TEXT[kind]}${ply.labels.length ? `（${labelsText(ply.labels.slice(0, 2), ply.captured, positionOf(v, ply.turn - 1).side as Color)}）` : ""}。`;
}

/** 讲某一个转折点：event 和 style。 */
export function xqPointText(kind: XqPointKind, ply: XqPly, v: XqView): { event: string; style: string } {
  const head = `复盘，讲第 ${ply.turn} 步。${moveLine(v, ply)}；局势 ${signed(ply.before)} → ${signed(ply.score)}`;
  const reply = v.moves[ply.turn] !== undefined ? `；下一步${ply.by === "you" ? "她" : "主人"}走了 ${v.texts[ply.turn]}` : "";
  if (kind === "bad") {
    const pos = positionOf(v, ply.turn - 1);
    const best = ply.best.filter((b) => b.move !== ply.move).slice(0, 2);
    const pv = lineWords(v, ply);
    return {
      event: `${head}${best.length ? `；该走 ${suggestText(pos, best)}` : ""}${pv ? `；该走的那一路（算法算的，棋盘上摆出来了，标 1 2 3）：${pv}` : ""}${reply}。这一步是这局的转折点（大错）。`,
      style: "像坐在旁边复盘：一到三句，说这一步为什么亏、该怎么走（最多两步记谱，棋盘上摆着）；可以心疼也可以笑他，别挖苦。",
    };
  }
  if (kind === "good")
    return {
      event: `${head}${reply}。这一步是这局的转折点（好棋）。`,
      style: "一两句，说好在哪，夸他一下或者假装不服气；最多一步记谱。",
    };
  const after = nextWords(v, ply);
  const what = kind === "mate" ? `从这一步起${ply.score >= 100 ? "主人" : "她"}有杀了（算法算的${ply.mate ? `，${Math.abs(ply.mate)} 步杀` : ""}）` : `这一步是${KIND_TEXT[kind]}`;
  return {
    event: `${head}${reply}${after ? `；接下来算法看的是：${after}` : ""}。${what}。`,
    style:
      ply.by === "her"
        ? "一两句，说她这一步厉害在哪；可以得意一点；最多一步记谱。"
        : "一两句，说主人这一步为什么好或者为什么是关键；有点不服气也行；最多一步记谱。",
  };
}

export interface XqReviewMeta {
  mode: "play" | "guide";
  level: string;
  result: "you" | "her" | "draw" | null;
  /** 结果的说法（xqResultText）。 */
  resultText: string;
  opening: string | null;
}

/** 转折点那一串（总评、叫不了模型时都用）：「第 19 步 车九平六 大错（亏了 280 分）」。 */
function pointBrief(kind: XqPointKind, ply: XqPly, v: XqView): string {
  const where = `第 ${ply.turn} 步${ply.by === "her" ? "她" : ""} ${v.texts[ply.turn - 1]}`;
  if (kind === "bad") return `${where} 大错（${ply.why === "allowMate" ? "让她有了杀" : ply.why === "missedMate" ? "错过了杀" : lossWords(ply.loss ?? 0)}）`;
  if (kind === "mate") return `${where}（从这里起${ply.score >= 100 ? "主人" : "她"}有杀）`;
  return `${where} ${KIND_TEXT[kind]}`;
}

/** 打开复盘时她先说的总评：event、style、叫不了模型时那一句。 */
export function xqSummaryText(meta: XqReviewMeta, v: XqView, points: { kind: XqPointKind; ply: XqPly }[], styleLine = ""): { event: string; style: string; plain: string } {
  const list = points.map((p) => pointBrief(p.kind, p.ply, v));
  const mode = meta.mode === "guide" ? "指点" : `对弈`;
  const head = `${mode} · 一共 ${v.moves.length} 步 · ${meta.resultText}${meta.opening ? ` · 开局：${meta.opening}` : ""}`;
  return {
    event: `复盘总评。${head}。${list.length ? `这一局有 ${list.length} 个转折点：${list.join("；")}。` : "这一局没什么大起大落（算法没找到转折点）。"}${styleLine ? `棋风笔记：${styleLine}。` : ""}`,
    style: `一两句总评：这局${meta.result === "draw" ? "怎么和的" : "输赢在哪"}，最要紧的是哪一步${meta.opening ? "；开局名可以提" : ""}。棋风笔记里有相关的可以带一句。别报一串记谱（最多一步）。`,
    plain: list.length ? `这一局有 ${list.length} 个转折点：${list.join("；")}。` : `${head}，没什么大起大落。`,
  };
}

/** 杀法回放（§3.4）：她讲一句那个杀。 */
export function xqMateText(v: XqView, r: { from: number; to: number; shape: MateShape | null; winner: Color }): { event: string; style: string; plain: string } {
  const who = r.winner === v.you ? "主人" : "她";
  const words = v.texts.slice(r.from, r.to);
  const name = shapeName(r.shape);
  return {
    event: `复盘最后，把这局的杀法单独摆一遍：从第 ${r.from + 1} 步到第 ${r.to} 步，${who}杀的，杀形「${name}」${r.shape ? "" : "（算法认不出名字，别编一个）"}。这几步：${words.join(" ")}。`,
    style: r.shape ? `一两句，说这个${name}是怎么成的；${who === "她" ? "可以得意一点" : "夸他一下"}；最多一步记谱。` : `一两句，说这几步是怎么把将逼死的；别给杀法起名字；最多一步记谱。`,
    plain: `杀法：${name}（第 ${r.from + 1}–${r.to} 步，${who}杀的）：${words.slice(-3).join(" ")}。`,
  };
}

/** 复盘里你问这一步（输入框「问她这一手…」）。 */
export function xqReviewAskText(ply: XqPly | undefined, kind: XqPointKind | null, v: XqView): { event: string; style: string; plain: string } {
  if (!ply) return { event: "复盘里，主人问开局还没走的时候。", style: "一两句，口语；照【游戏给的】回答，不知道的别编。", plain: "还没走呢。" };
  const point = kind ? `（这一步是转折点：${KIND_TEXT[kind]}）` : "";
  const pv = ply.by === "you" && (ply.loss ?? 0) >= 60 ? lineWords(v, ply, 4) : "";
  return {
    event: `复盘里，主人在看第 ${ply.turn} 步${point}。${moveLine(v, ply)}；局势 ${signed(ply.before)} → ${signed(ply.score)}${pv ? `；该走的那一路：${pv}` : ""}。`,
    style: "一到三句，照分析回答他问的；最多两步记谱；分析里没有的别编。",
    plain: `第 ${ply.turn} 步 ${v.texts[ply.turn - 1]}：${labelsText(ply.labels.slice(0, 2), ply.captured, positionOf(v, ply.turn - 1).side as Color)}${ply.by === "you" && ply.loss !== null ? `，${lossWords(ply.loss)}` : ""}。`,
  };
}
