// 复盘（docs/minigames-ai.md §3.6）：转折点讲解、总评、复盘里问这一手的文字。纯函数：只拼字，判断都是页面的算法算好的。
// 转折点由页面按分差挑（web/side.js 的 turningPoints），这里按那一局的记录再查一遍再用；拼给模型的字、叫不了模型时那一句都在这里。

import type { Ply } from "./plies.js";
import { LABEL_TEXT, MODE_NAME, LEVEL_NAME, coord, grade, missedReason, moveLine, type GameView, type Level, type Mode } from "./talk-text.js";

/** 转折点：bad 你大错（朱红）、good 你好棋（石青）、near 她快赢 / 快输那一刻（灰）。 */
export type PointKind = "bad" | "good" | "near";
export const POINT_KINDS: readonly PointKind[] = ["bad", "good", "near"];
/** 一局最多标几个转折点（§3.6）。 */
export const MAX_POINTS = 6;
/** 讲解最多多少字（§3.6）。 */
export const REVIEW_CHARS = 120;

export interface ReviewPoint {
  turn: number;
  kind: PointKind;
}

export interface ReviewMeta {
  mode: Mode;
  level: Level;
  you: "black" | "white";
  result: "you" | "her" | "draw" | null;
  resigned?: boolean;
}

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0");
const sure = (s: number) => (s >= 100 ? "主人必胜" : s <= -100 ? "她必胜" : "");

/** 这个转折点的种类和这一手对得上吗（bad、good 只能是你的手）。 */
export function pointFits(kind: PointKind, ply: Ply): boolean {
  return kind === "near" || ply.by === "you";
}

/** 一个转折点在列表里那一行（也是叫不了模型时的那一句的开头）：「第 9 手 F8 · 没挡活三」。 */
export function pointLabel(kind: PointKind, ply: Ply): string {
  const head = `第 ${ply.turn} 手${ply.by === "her" ? "她" : ""} ${coord(ply.cell)}`;
  if (kind === "bad") return `${head} · ${missedReason(ply) || "大错"}`;
  if (kind === "good") return `${head} · ${LABEL_TEXT[ply.label]}`;
  return `${head} · ${ply.score > 0 ? "她快输了" : "她快赢了"}`;
}

/** 叫不了模型时（今天的用完了、关着、聊天接口用不了）讲解换成这一句（算法拼的）。 */
export function pointPlain(kind: PointKind, ply: Ply): string {
  const best = ply.best.find((s) => s.cell !== ply.cell);
  if (kind === "bad")
    return `第 ${ply.turn} 手：${missedReason(ply) || "这一手不好"}，差 ${ply.diff ?? 0} 分${best ? `；该下 ${coord(best.cell)}（${LABEL_TEXT[best.label]}）` : ""}。`;
  if (kind === "good") return `第 ${ply.turn} 手 ${coord(ply.cell)}：${LABEL_TEXT[ply.label]}，好棋（局势 ${signed(ply.before)} → ${signed(ply.score)}）。`;
  const who = ply.by === "her" ? `她下 ${coord(ply.cell)} ${LABEL_TEXT[ply.label]}` : `主人下 ${coord(ply.cell)}`;
  return `第 ${ply.turn} 手：${who}，${ply.score > 0 ? "从这里起她快输了" : "从这里起她快赢了"}${sure(ply.score) ? `（${sure(ply.score)}）` : ""}。`;
}

/** 讲某一个转折点：event 和 style。view 里有这一手（plies[turn - 1]），有她下一手的话也写上。 */
export function pointText(kind: PointKind, ply: Ply, view: GameView): { event: string; style: string } {
  const reply = view.plies[ply.turn];
  const replyText =
    reply && reply.by !== ply.by ? `；下一手${reply.by === "her" ? "她" : "主人"}下 ${coord(reply.cell)}，${LABEL_TEXT[reply.label]}${sure(reply.score) ? `（${sure(reply.score)}）` : ""}` : "";
  const head = `复盘，讲第 ${ply.turn} 手。${moveLine(ply)}；局势 ${signed(ply.before)} → ${signed(ply.score)}`;
  if (kind === "bad") {
    const best = ply.best.filter((s) => s.cell !== ply.cell).slice(0, 2);
    return {
      event: `${head}${best.length ? `；该下 ${best.map((s) => `${coord(s.cell)}（${LABEL_TEXT[s.label]}）`).join("，其次 ")}` : ""}${replyText}。这一手是这局的转折点（大错）。`,
      style: "像坐在旁边复盘：一到三句，说这一手为什么不好、该下哪（最多两个坐标，棋盘上标了 1）；可以心疼也可以笑他，别挖苦。",
    };
  }
  if (kind === "good")
    return {
      event: `${head}${replyText}。这一手是这局的转折点（好棋，${grade(ply.diff ?? 0)}）。`,
      style: "一两句，说好在哪，夸他一下或者假装不服气；最多一个坐标。",
    };
  return {
    event: `${head}${replyText}。从这一手起${ply.score > 0 ? "她快输了" : "她快赢了"}（算法算的${sure(ply.score) ? `，${sure(ply.score)}` : ""}）。`,
    style: ply.score > 0 ? "一两句，说这一手以后她为什么挡不住了；有点不服气；最多一个坐标。" : "一两句，说这一手以后为什么定了；可以得意一点；最多一个坐标。",
  };
}

const RESULT: Record<"you" | "her" | "draw", string> = { you: "主人赢了", her: "她赢了", draw: "下满了，和棋" };

/** 一局的结果：「对弈（认真）· 12 手 · 她连五赢了」。 */
export function resultLine(meta: ReviewMeta, turns: number): string {
  const mode = meta.mode === "guide" ? MODE_NAME.guide : `${MODE_NAME.play}（${LEVEL_NAME[meta.level]}）`;
  const res = meta.result === null ? "没下完" : meta.resigned ? "主人认输，她赢了" : RESULT[meta.result];
  return `${mode} · 一共 ${turns} 手 · ${res}`;
}

/** 转折点那一串（总评、叫不了模型时都用）：「第 9 手 F8 大错（没挡活三，差 136 分，该下 J9）」。 */
function pointBrief(kind: PointKind, ply: Ply): string {
  const where = `第 ${ply.turn} 手${ply.by === "her" ? "她" : ""} ${coord(ply.cell)}`;
  if (kind === "bad") {
    const best = ply.best.find((s) => s.cell !== ply.cell);
    const why = missedReason(ply);
    return `${where} 大错（${why ? `${why}，` : ""}差 ${ply.diff ?? 0} 分${best ? `，该下 ${coord(best.cell)}` : ""}）`;
  }
  if (kind === "good") return `${where} 好棋（${LABEL_TEXT[ply.label]}）`;
  return `${where} ${LABEL_TEXT[ply.label]}（${ply.score > 0 ? "她快输了" : "她快赢了"}）`;
}

/** 打开复盘时她先说的总评（§3.6）：event、style、叫不了模型时那一句。 */
export function summaryText(meta: ReviewMeta, turns: number, points: { kind: PointKind; ply: Ply }[]): { event: string; style: string; plain: string } {
  const list = points.map((p) => pointBrief(p.kind, p.ply));
  const bads = points.filter((p) => p.kind === "bad").length;
  return {
    event: `复盘总评。${resultLine(meta, turns)}。${list.length ? `这一局有 ${list.length} 个转折点：${list.join("；")}。` : "这一局没什么大起大落（算法没找到转折点）。"}`,
    style: `一两句总评：这局${meta.result === "draw" ? "怎么和的" : "输赢在哪"}${bads ? "，最要紧的是哪一手" : ""}。棋风笔记里有相关的可以提一句。别报一串坐标（最多一个）。`,
    plain: list.length ? `这一局有 ${list.length} 个转折点：${list.join("；")}。` : `${resultLine(meta, turns)}，没什么大起大落。`,
  };
}

/** 复盘里你问这一手（输入框「问她这一手…」）。ply 是棋盘上正停着的那一手（第 0 手没有）。 */
export function reviewAskText(ply: Ply | undefined, kind: PointKind | null): { event: string; style: string; plain: string } {
  if (!ply) return { event: "复盘里，主人问开局还没下子的时候。", style: "一两句，口语；照【游戏给的】回答，不知道的别编。", plain: "还没下子呢。" };
  const point = kind ? `（这一手是转折点：${kind === "bad" ? "大错" : kind === "good" ? "好棋" : ply.score > 0 ? "她快输了" : "她快赢了"}）` : "";
  return {
    event: `复盘里，主人在看第 ${ply.turn} 手${point}。${moveLine(ply)}；局势 ${signed(ply.before)} → ${signed(ply.score)}。`,
    style: "一到三句，照分析回答他问的；最多两个坐标；分析里没有的别编。",
    plain: `${moveLine(ply).replace(/^这一手：/, `第 ${ply.turn} 手：`)}。`,
  };
}
