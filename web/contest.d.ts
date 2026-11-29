// contest.js 的类型（测试从 TypeScript 引它时用这份）。
export const CONTEST: {
  gomoku: { depth: number; top: number; vcf: number; budgetMs: number; lineDepth: number; lineMs: number; linePlies: number; sliceMs: number; rapfiMs?: number };
  xiangqi: { budgetMs: number; pikaMs: number; sliceMs: number };
};
export const OVERTURN: { gomoku: number; xiangqi: number };
export type ContestReason = "fine" | "lost" | "bad" | "unsure";
export function contestVerdict(o: { game: "gomoku" | "xiangqi"; loss: number | null | undefined; before?: number | null }): { overturned: boolean; reason: ContestReason };
export interface GomokuContestResult {
  loss: number | null;
  before: number | null;
  line: number[];
}
export class GomokuContest {
  constructor(o: { moves: number[]; turn: number; now?: () => number; config?: (typeof CONTEST)["gomoku"] });
  done: boolean;
  result: GomokuContestResult | null;
  best: GomokuContestResult | null;
  step(sliceMs?: number): boolean;
  run(): GomokuContestResult;
}
export function xqContestAnalysis(
  input: { startFen: string; moves: number[]; legalMoves: () => number[] },
  o?: { exact?: number | null; now?: (() => number) | null; budgetMs?: number },
): { step(sliceMs?: number): boolean; run(): unknown; done: boolean; best: unknown };
export const HAND: {
  gomoku: { plies: number; depth: number; top: number; vcf: number; budgetMs: number; sliceMs: number };
  xiangqi: { plies: number; budgetMs: number; pikaMs: number; sliceMs: number };
};
export const HAND_OK: { gomoku: number; xiangqi: number };
export function xqCp(raw: { mate?: number; score?: number; best?: { score: number }[] } | null | undefined): number | null;
export function handVerdict(o: { game: "gomoku" | "xiangqi"; best: number | null | undefined; end: number | null | undefined; winner?: "you" | "her" | null }): {
  ok: boolean;
  gap: number | null;
  reason: "won" | "lost" | "unsure" | "close" | "far";
};
export function gomokuHandEval(moves: number[], o?: { now?: (() => number) | null; config?: (typeof HAND)["gomoku"] }): { step(sliceMs?: number): boolean; done: boolean; best: unknown };
export function handWords(game: "gomoku" | "xiangqi", v: { ok: boolean; gap: number | null; reason: string | null }): string;
export function handEnd(game: "gomoku" | "xiangqi", raw: unknown, youToMove: boolean): number | null;
