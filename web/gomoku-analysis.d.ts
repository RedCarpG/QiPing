// gomoku-analysis.js 的类型（测试从 TypeScript 引它时用这份）。
import type { Color } from "./gomoku-rules.js";
export { BLACK, WHITE } from "./gomoku-rules.js";
/** 搜索分数换成局势分的尺度（局势分 = 100 × tanh(分 / SCALE)）。 */
export const SCALE: number;
export function toPct(score: number): number;
export interface Ranked {
  i: number;
  score: number;
}
export interface AnalysisResult {
  score: number;
  ranked: Ranked[];
  depth: number;
  note: "five" | "win" | "lose" | "search" | "none";
}
export class Analysis {
  /** renju：连珠，黑的候选不含禁手点（web/renju.js）。 */
  constructor(cells: ArrayLike<number>, color: Color, opts?: { now?: () => number; budgetMs?: number; top?: number; depth?: number; vcf?: number; include?: number | null; renju?: boolean });
  done: boolean;
  best: AnalysisResult | null;
  step(sliceMs?: number): boolean;
  run(): AnalysisResult;
}
export function analyze(cells: ArrayLike<number>, color: Color, opts?: { now?: () => number; budgetMs?: number; top?: number; depth?: number; renju?: boolean }): AnalysisResult;
export interface ThreatLine {
  color: Color;
  dir: number;
  stones: number[];
  shape: "open4" | "four" | "open3" | "three";
  five: number[];
  open4: number[];
  four: number[];
}
export function threats(cells: ArrayLike<number>): ThreatLine[];
export function threePoints(cells: ArrayLike<number>, color: Color, n?: number): number[];
export type Label = "five" | "block-four" | "open4" | "four-three" | "block-three" | "double-three" | "four" | "three" | "block" | "build";
export function moveLabel(cells: ArrayLike<number>, i: number, color: Color): Label;
export const STRONG: Label[];
export function suggest(
  cells: ArrayLike<number>,
  before: AnalysisResult,
  color: Color,
  n?: number,
  within?: number,
  opts?: { renju?: boolean },
): { cell: number; label: Label }[];
export function reviewMove(before: AnalysisResult, after: AnalysisResult, move: number): { before: number; after: number; diff: number; best: number | null };
export function guidePick(
  cells: ArrayLike<number>,
  color: Color,
  res: AnalysisResult,
  opts?: { allowWin?: boolean; rng?: () => number; slack?: number; renju?: boolean },
): number;
export interface PagePly {
  turn: number;
  cell: number;
  by: "you" | "her";
  before: number;
  score: number;
  diff: number | null;
  best: { cell: number; label: Label }[];
  next: { cell: number; label: Label }[];
  label: Label;
  note?: string;
  threats: { who: "you" | "her"; dir: number; stones: number[]; shape: ThreatLine["shape"]; five: number[]; open4: number[]; four: number[] }[];
  threes: number[];
  only?: true;
}
export function buildPly(o: { moves: number[]; k: number; cell: number; before: AnalysisResult; after: AnalysisResult; you: Color; note?: string; renju?: boolean }): PagePly;
