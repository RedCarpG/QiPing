// 启蒙的两套题库（象棋 web/primer-xq-bank.js、围棋 web/primer-go-bank.js）和各自的判法（重放核对）放在一起，
// 插件这边按棋取（docs/primer.md §10.2：页面报做完一道，插件按同一套判法再核一次）。

import * as goBank from "../web/primer-go-bank.js";
import { replay as goReplay } from "../web/primer-go.js";
import * as xqBank from "../web/primer-xq-bank.js";
import { replay as xqReplay } from "../web/primer-xq.js";

export type PrimerGame = "xiangqi" | "go";
export const PRIMER_GAMES: readonly PrimerGame[] = ["xiangqi", "go"];
export const isPrimerGame = (v: unknown): v is PrimerGame => v === "xiangqi" || v === "go";

/** 两种棋共用的那几项（题的字段只用到这些）。 */
export interface BankPuzzle {
  id: string;
  lesson: string;
  role: "try" | "drill" | "final" | "exam";
  kind: string;
  ask: string;
}
export interface Bank {
  LESSONS: { id: string; name: string; goal: string; talk: string[]; rule: string }[];
  FINAL_EXAM: string[];
  lessonTitle(k: number): string;
  lessonPuzzles(id: string): BankPuzzle[];
  puzzleById(id: string): BankPuzzle | null;
  replay(p: BankPuzzle, trace: { moves?: number[]; picks?: number[]; choose?: number }): boolean;
  /** 最后一手的格子号上限（象棋着法号、围棋格子号）。 */
  moveMax: number;
  pickMax: number;
}

const XQ: Bank = {
  LESSONS: xqBank.LESSONS,
  FINAL_EXAM: xqBank.FINAL_EXAM,
  lessonTitle: xqBank.lessonTitle,
  lessonPuzzles: xqBank.lessonPuzzles,
  puzzleById: xqBank.puzzleById,
  replay: (p, t) => xqReplay(p as never, t),
  moveMax: 90 << 7,
  pickMax: 90,
};
const GO: Bank = {
  LESSONS: goBank.LESSONS,
  FINAL_EXAM: goBank.FINAL_EXAM,
  lessonTitle: goBank.lessonTitle,
  lessonPuzzles: goBank.lessonPuzzles,
  puzzleById: goBank.puzzleById,
  replay: (p, t) => goReplay(p as never, t),
  moveMax: 81,
  pickMax: 81,
};

export const bankOf = (game: PrimerGame): Bank => (game === "go" ? GO : XQ);
export const GAME_TEXT: Record<PrimerGame, string> = { xiangqi: "象棋", go: "围棋" };
/** 每种棋最后一课（一盘指点局）的 id。 */
export const LAST_LESSON: Record<PrimerGame, string> = { xiangqi: "ju", go: "ju" };
