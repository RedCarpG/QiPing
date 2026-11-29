// 启蒙给模型的文字（docs/primer.md §8）：课末那一句、第 3 次错以后宽心的一句、你在侧边栏问的。
// 讲规则的句子写死在题库（web/primer-xq-bank.js），这里只拼事实：这一课讲什么（规则原文）、这一课做得怎么样、以前学到哪、下过几盘、棋缘到哪一段。
// 模型不出题、不判题、不讲事实里没有的规则。

import { GAME_TEXT as GAME, bankOf, type PrimerGame } from "./primer-banks.js";
import type { StepRow } from "./primer.js";

const md = (t: number) => {
  const d = new Date(t);
  return `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export interface PrimerFacts {
  game: PrimerGame;
  lesson: string;
  /** 这一课做过的每一道（核过的）。 */
  rows: StepRow[];
  /** 以前学完的课：[课的 id, 什么时候]。 */
  before: [string, number][];
  /** 和她下过几盘（五子棋、围棋、象棋）。 */
  played: { gomoku: number; go: number; xiangqi: number };
  /** 棋缘的阶段名（初识 · 熟识 · 棋友 · 老对手 · 知己）。 */
  stage: string;
}

/** 「棋枰 · 启蒙 · 象棋 · 第二课 · 车（这一课讲：……）」那一行。 */
export function lessonLine(game: PrimerGame, lesson: string): string {
  const { LESSONS, lessonTitle } = bankOf(game);
  const k = LESSONS.findIndex((l) => l.id === lesson);
  if (k < 0) return `棋枰 · 启蒙 · ${GAME[game]}`;
  return `棋枰 · 启蒙 · ${GAME[game]} · ${lessonTitle(k)}（这一课讲：${LESSONS[k].rule}）`;
}

/** 一道题怎么说（第几道、题面的头几个字）。 */
function rowText(game: PrimerGame, lesson: string, r: StepRow): string {
  const list = bankOf(game).lessonPuzzles(lesson);
  const k = list.findIndex((p) => p.id === r.id);
  const ask = list[k]?.ask.replace(/[，。（].*$/, "").slice(0, 14) ?? "";
  return `第 ${k + 1} 道（${ask}）`;
}

/** 给模型的 state：这一课的规则原文、做得怎么样、以前、棋缘。 */
export function primerState(f: PrimerFacts): string {
  const lines = [lessonLine(f.game, f.lesson)];
  const n = f.rows.length;
  const own = f.rows.filter((r) => r.own).length;
  const { LESSONS, lessonTitle, lessonPuzzles } = bankOf(f.game);
  const parts = [`这一课 ${lessonPuzzles(f.lesson).length} 道，做了 ${n} 道：自己做对 ${own} 道`];
  for (const r of f.rows) {
    if (r.demo) parts.push(`${rowText(f.game, f.lesson, r)}错了 ${r.errors} 次，她摆了一遍，主人才下对`);
    else if (r.errors >= 2) parts.push(`${rowText(f.game, f.lesson, r)}错了 ${r.errors} 次`);
  }
  const clean = f.rows.filter((r) => r.own && r.errors === 0).length;
  if (clean && clean === n) parts.push("每道都是第一次就对");
  lines.push(parts.join("；"));
  const done = f.before.map(([id, at]) => {
    const k = LESSONS.findIndex((l) => l.id === id);
    return `${lessonTitle(k)}（${md(at)}）`;
  });
  lines.push(
    `以前：${done.length ? `主人已经学完${done.slice(-3).join("、")}${done.length > 3 ? ` 等 ${done.length} 课` : ""}` : "这是主人学的第一课"}；和她下过五子棋 ${f.played.gomoku} 盘、围棋 ${f.played.go} 盘、象棋 ${f.played.xiangqi} 盘`,
  );
  lines.push(`棋缘：${f.stage}`);
  return lines.join("\n");
}

/** 阶段不同，口气不同（§6.3）。 */
const STAGE_STYLE: Record<string, string> = {
  初识: "话少，别多夸，像「嗯。下一课。」",
  熟识: "可以提他哪道错了、这次快多了。",
  棋友: "可以挑一句毛病，短。",
  老对手: "教也带着较劲（「学会了别拿来对付我」）。",
  知己: "可以说一句真心的，别肉麻。",
};

/** 课末那一句（ending）。 */
export function lessonEndTalk(f: PrimerFacts, o: { graduated: boolean }): { event: string; style: string } {
  const { LESSONS, lessonTitle } = bankOf(f.game);
  const k = LESSONS.findIndex((l) => l.id === f.lesson);
  const hard = f.rows.find((r) => r.demo);
  return {
    event: o.graduated
      ? `主人学完了${GAME[f.game]}启蒙的最后一课，结业了。`
      : `主人学完了${GAME[f.game]}启蒙的${lessonTitle(k)}。${hard ? `${rowText(f.game, f.lesson, hard)}她摆了一遍才会。` : ""}`,
    style: `一两句，像师姐教完一课。${STAGE_STYLE[f.stage] ?? ""}${o.graduated ? "提议他以后先下指点局，她看着。" : ""}别夸张，别讲新的规则，别说事实里没有的事；不要说「太棒了」。`,
  };
}

/** 第 3 次错以后宽心的一句（一课最多一次，叫不了就不说）。 */
export function stuckTalk(f: PrimerFacts, id: string): { event: string; style: string } {
  const row = f.rows.find((r) => r.id === id) ?? { id, kind: "", errors: 3, demo: false, own: false };
  return {
    event: `主人在${rowText(f.game, f.lesson, row)}上错了第 3 次，她刚摆了一遍给他看，接着让他自己下。`,
    style: "一句，宽心的，像「这道是难一点」。别讲答案，别讲新的规则，别说「加油」。",
  };
}

/** 你在侧边栏问的（asked）：事实里给这一课的规则原文，让她照着讲；课里没讲的，照实说以后会碰到。 */
export function askedTalk(game: PrimerGame, lesson: string | null): { state: string; style: string } {
  const { LESSONS } = bankOf(game);
  const k = lesson ? LESSONS.findIndex((l) => l.id === lesson) : -1;
  const taught = LESSONS.slice(0, Math.max(0, k) + 1)
    .map((l) => l.rule)
    .join(" ");
  return {
    state: `${lesson ? lessonLine(game, lesson) : `棋枰 · 启蒙 · ${GAME[game]} · 课表`}\n启蒙到这一课讲过的规则（原文）：${taught}\n${game === "go" ? "这几条以外的（双活、定式、布局、官子……）启蒙没讲。" : "这几条以外的（长将长捉、残局、开局的变化……）启蒙没讲。"}`,
    style: "照规则原文讲，一两句，别讲原文以外的规则；问到启蒙没讲的，就说「以后会碰到，先不用管」。",
  };
}
