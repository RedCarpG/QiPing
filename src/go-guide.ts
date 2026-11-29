// 围棋 G2 的插件那一半（docs/go.md §3.1、§3.2、§3.3，docs/board-games/coaching.md §3.9）：页面报一手的两个 raw（下之前、下了以后的胜率和访问最多的几手），
// 这里按自己记的着法重摆局面、自己算战术（web/go-analysis.js 的 tactics，准的那些），拼成一手的分析；判关键时刻（大错、好棋、大龙、快输快赢）；
// 拼给模型的那几行（只说档、不说目数：自带引擎估得粗）；指点局记「她教你」要的事实。纯函数（局面从着法重摆），测试直接调。

import { buildPly, observation, tactics, type GoPly, type GoRaw } from "../web/go-analysis.js";
import { BLACK, Game, WHITE, coordName } from "../web/go-rules.js";
import { GO_THRESHOLDS } from "./go-moments.js";
import type { GoView } from "./go-talk-text.js";

/** 指点局一局最多拦几次（9、13 路 5 次，19 路 8 次；go.md §3.2）。 */
export const GO_INTERCEPTS: Record<number, number> = { 9: 5, 13: 5, 19: 8 };

/** 页面报来的 raw（只留用得到的，照外来的数据查一遍）。 */
export function cleanGoRaw(v: unknown, size: number): GoRaw | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const wr = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : null);
  const winrate = wr(o.winrate);
  if (winrate === null) return null;
  const n = size * size;
  const top = (Array.isArray(o.top) ? o.top : [])
    .slice(0, 5)
    .map((t) => (t && typeof t === "object" ? (t as Record<string, unknown>) : {}))
    .filter((t) => Number.isInteger(t.cell) && (t.cell as number) >= -1 && (t.cell as number) < n && wr(t.winrate) !== null)
    .map((t) => ({
      cell: t.cell as number,
      visits: typeof t.visits === "number" && t.visits >= 0 ? Math.min(1e7, Math.round(t.visits)) : 0,
      winrate: wr(t.winrate)!,
      score: 0,
    }));
  // 主变（G4 复盘摆出来、讲「该下的那一路」）：最多 8 手，格子号或停一手
  const pv = (Array.isArray(o.pv) ? o.pv : []).slice(0, 8).filter((c): c is number => Number.isInteger(c) && (c as number) >= -1 && (c as number) < n);
  return { winrate, score: 0, sims: 0, top, own: new Float32Array(0), over: o.over === true, pv };
}

/** 照着这一局的开局（路数、让子、贴目）把前 k 手摆出来。 */
export function goGameAt(v: Pick<GoView, "size" | "handicap" | "komi" | "moves">, k: number): Game | null {
  const g = new Game({ size: v.size, handicap: v.handicap, komi: v.komi });
  for (const c of v.moves.slice(0, k)) if (!g.play(c)) return null;
  return g;
}

/** 第 turn 手（从 1 起）的分析：插件自己摆局面、自己算战术，胜率用页面的 raw。 */
export function goPlyOf(v: GoView, turn: number, before: GoRaw | null, after: GoRaw | null): GoPly | null {
  if (turn < 1 || turn > v.moves.length) return null;
  const g = goGameAt(v, turn - 1);
  if (!g) return null;
  const cell = v.moves[turn - 1];
  if (g.whyIllegal(cell) !== null) return null;
  const you = v.you === "black" ? BLACK : WHITE;
  const by = g.turn === you ? "you" : "her";
  const tactic = tactics(g, cell);
  return buildPly({ game: g, cell, by, turn, before, after, you, tactic });
}

/** 给水平分的观测（以后围棋梯子用；现在先存进对局记录）。 */
export const goObservation = (ply: GoPly) => observation(ply);

// ── 关键时刻（go.md §3.1，自带引擎那一列）─────────────────────────────

export interface GoTalkState {
  /** 上一句「必须说」是第几手。 */
  mustAt: number;
  /** 上一句（不论轻重）是第几手。 */
  lastAt: number;
  losingSaid: boolean;
  winningSaid: boolean;
}
export const freshGoTalk = (): GoTalkState => ({ mustAt: -99, lastAt: -99, losingSaid: false, winningSaid: false });

export type GoMomentId = "go-blunder" | "go-dragon" | "losing" | "winning" | "good" | "go-followed";
export interface GoTalkMoment {
  id: GoMomentId;
  weight: "must" | "normal";
  /** 叫不了模型时说的台词。 */
  line: string;
}

const ERROR_TEXT: Record<string, string> = {
  selfAtari: "送吃",
  ignoredAtari: "该逃没逃",
  ladder: "逃征子",
  fillEye: "填了自己的眼",
  selfFill: "自己紧了自己的气",
  missedCapture: "该提不提",
  dragon: "大龙危险",
};
const GOOD_TEXT: Record<string, string> = { capture: "吃掉", save: "救活", ladder: "征子吃住", kill: "杀掉大龙" };

/**
 * 这一手值不值得她说一句（同一手只挑最要紧的）。aided：主人这一手用了帮助（指点局）。改 state。
 * 前 4 手（9 路；13、19 路前 10 手）不算好棋；快输快赢只在 9 路（13、19 路胜率估不准）。
 */
export function judgeGo(ply: GoPly, size: number, state: GoTalkState, o: { guide: boolean; aided: boolean }): GoTalkMoment | null {
  const early = ply.turn <= (size <= 9 ? 4 : 10);
  const gap = GO_THRESHOLDS.gap[size] ?? 4;
  const free = ply.turn - state.lastAt >= gap;
  // must 前一句说完不到 2 手：降成 normal
  const must = (id: GoMomentId, line: string): GoTalkMoment => {
    const w = ply.turn - state.mustAt >= 2 ? "must" : "normal";
    state.lastAt = ply.turn;
    if (w === "must") state.mustAt = ply.turn;
    return { id, weight: w, line };
  };
  const normal = (id: GoMomentId, line: string): GoTalkMoment | null => {
    if (!free) return null;
    state.lastAt = ply.turn;
    return { id, weight: "normal", line };
  };
  const dragonErr = ply.errors.some((e) => e.kind === "dragon");
  const dragonKill = ply.good.some((g) => g.kind === "kill");
  if (ply.by === "you" && (dragonErr || dragonKill)) return must("go-dragon", "go-dragon");
  if (ply.by === "her" && dragonKill) return must("go-dragon", "go-dragon");
  if (ply.by === "you" && ply.errors.some((e) => e.kind !== "missedCapture")) return must("go-blunder", "go-blunder");
  if (size <= 9 && !early) {
    if (ply.score >= 70 && !state.losingSaid) {
      state.losingSaid = true;
      return must("losing", "losing");
    }
    if (ply.score <= -70 && !state.winningSaid) {
      state.winningSaid = true;
      return must("winning", "winning");
    }
  }
  if (ply.by === "you" && !early && ply.good.length) {
    // 用了帮助的好棋：老师的口气（board-games/coaching.md §3.9）
    if (o.guide && o.aided) return normal("go-followed", "go-followed");
    return normal("good", "good");
  }
  return null;
}

/** 一手的档说成字（只说档，不说目数）。 */
export function plyText(ply: GoPly): string {
  const facts: string[] = [];
  for (const e of ply.errors) facts.push(`${ERROR_TEXT[e.kind] ?? e.kind}（${e.size} 子）`);
  for (const g of ply.good) facts.push(`${GOOD_TEXT[g.kind] ?? g.kind}一块（${g.size} 子）`);
  const grade =
    ply.grade === "blunder" ? "大错" : ply.grade === "slack" ? "亏了" : ply.grade === "ok" || ply.grade === "good" ? "没问题" : "看不准（只看战术）";
  return `${grade}${facts.length ? `；${facts.join("、")}` : ""}`;
}

/** 形势：从主人那边看，只说方向（自带引擎粗估；13、19 路更粗）。 */
export function trendText(score: number, size: number): string {
  const s = size <= 9 ? score : Math.round(score / 2);
  if (s >= 60) return "主人好不少";
  if (s >= 20) return "主人稍好";
  if (s > -20) return "差不多";
  if (s > -60) return "她稍好";
  return "她好不少";
}

/** 给模型 state 多的那几行（形势、这一手）。 */
export function goAnalysisLines(v: GoView, ply: GoPly | null): string[] {
  if (!ply) return [];
  const where = ply.cell >= 0 ? coordName(ply.cell, v.size) : "停一手";
  return [
    `形势（自带引擎粗估，不准，只当方向；别说目数和死活）：${trendText(ply.score, v.size)}`,
    `${ply.by === "you" ? "主人" : "她"}这一手（第 ${ply.turn} 手 ${where}）：${plyText(ply)}`,
  ];
}

/** 时刻的 event、style（go.md §3.3：只说表里写了的，别说目数）。 */
export function goMomentText(mo: GoTalkMoment, ply: GoPly, v: GoView, o: { guide: boolean; aided: boolean }): { event: string; style: string } {
  const where = ply.cell >= 0 ? coordName(ply.cell, v.size) : "停一手";
  const base = "一两句；自带引擎估得粗：别说目数和死活，只说表里写了的；最多提一个坐标。";
  switch (mo.id) {
    case "go-blunder":
      return {
        event: `主人第 ${ply.turn} 手下在 ${where}：${plyText(ply)}。${o.guide ? "这是指点局。" : ""}`,
        style: `${base}${o.guide ? "像师姐提醒，说清这手哪里不对，别笑他。" : "可以吐槽一句，别说该下哪。"}`,
      };
    case "go-dragon":
      return { event: `第 ${ply.turn} 手 ${where}：${plyText(ply)}，一大块棋的死活定了。`, style: `${base}紧张或者得意都行。` };
    case "losing":
      return { event: "她这边的形势很差了（粗估）。", style: `${base}嘴硬一点也行。` };
    case "winning":
      return { event: "她这边的形势很好了（粗估）。", style: `${base}${o.guide ? "这是指点局，别得意，提醒他还能怎么挽回一点。" : "可以得意一下。"}` };
    case "go-followed":
      return {
        event: `这是指点局，主人第 ${ply.turn} 手用了提示：${plyText(ply)}（靠这些拿到的好处是正常的，别当惊喜）。`,
        style: "一句，老师的口气，别惊讶、别夸张。",
      };
    case "good":
      return {
        event: `主人第 ${ply.turn} 手 ${where}：${plyText(ply)}。${o.guide ? "没用提示，是自己下的。" : ""}`,
        style: `${base}${o.guide ? "是他自己找到的，可以夸，口气像老师看到学生开窍了。" : "可以夸一句。"}`,
      };
  }
}

// ── 指点局记「她教你」要的事实（board-games/coaching.md §3.9 围棋那一列）─────────────────────────────

/**
 * 一手的帮助记完以后：被拦下收回、改下的那手不是战术错 → fixed；用了帮助、救活或吃掉一块 ≥ 4 子 → hint；
 * 没用帮助的「你好棋」 → ownGood。改 x。
 */
export function guideFactsOf(x: { fixed: number; hint: boolean; ownGood: boolean }, ply: GoPly, help: string[]) {
  if (ply.by !== "you") return;
  const aided = help.some((h) => h !== "confirm");
  if (help.includes("retracted") && !ply.errors.length) x.fixed++;
  const big = ply.good.some((g) => (g.kind === "capture" || g.kind === "save" || g.kind === "kill") && g.size >= 4);
  if (aided && big) x.hint = true;
  if (!aided && ply.good.length) x.ownGood = true;
}

// ── 一局完了的「关键一手」（src/aftermath.ts 的 pickKey，局后反应）─────────────────────────────

/** 关键一手用的每一手：只有 9 路（13、19 路胜率只当方向，不挑关键一手）。 */
export function goKeyPlies(size: number, plies: readonly (GoPly | null | undefined)[]) {
  if (size > 9) return [];
  return plies.filter((p): p is GoPly => !!p).map((p) => ({ turn: p.turn, by: p.by, before: p.before, score: p.score }));
}

/** 说关键一手的那几样词（单位「手」、坐标、当时更好的一点）。只说局势的方向，不说目数。 */
export function goKeyWords(v: GoView, plies: readonly (GoPly | null | undefined)[]) {
  return {
    unit: "手",
    lean: (s: number) => `形势${trendText(s, v.size).replace(/^主人/, "你")}`,
    move: (k: number) => (v.moves[k - 1] >= 0 ? coordName(v.moves[k - 1], v.size) : "停一手"),
    better: (k: number) => {
      const p = plies[k - 1];
      const b = p?.best.find((c) => c !== p.cell && c >= 0);
      return p && p.by === "you" && p.grade && p.grade !== "good" && p.grade !== "ok" && b !== undefined ? coordName(b, v.size) : null;
    },
  };
}
