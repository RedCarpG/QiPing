// go-analysis.js 的类型（测试用；以后插件的 level.ts、go-talk-text.ts 也照这份）。
import type { Game } from "./go-rules.js";
export const SIMS: Record<number, number>;
export const LOSS: Record<number, { good: number; slack: number; blunder: number }>;
export const WINRATE_TRUSTED: Record<number, boolean>;
export const TACTIC_MIN: number;
export const GOOD_MIN: number;
export const DRAGON: Record<number, number>;
export const DRAGON_SPACE: number;
export const LIFE_NODES: number;
export const DECIDED: number;
export type ErrorKind = "selfAtari" | "ignoredAtari" | "ladder" | "fillEye" | "selfFill" | "missedCapture" | "dragon";
export type GoodKind = "capture" | "save" | "ladder" | "kill";
export const ERROR_KINDS: ErrorKind[];
export const INTERCEPT_KINDS: ErrorKind[];
export interface GoRaw {
  winrate: number;
  score: number;
  sims: number;
  top: { cell: number; visits: number; winrate: number; score: number }[];
  own: Float32Array;
  over: boolean;
  /** 主变（每层访问最多的那手，最多 8 手；没有是空）。 */
  pv?: number[];
}
export class Analysis {
  constructor(game: Game, opts?: { sims?: number; ms?: number; seed?: number; now?: () => number });
  done: boolean;
  best: GoRaw | null;
  step(sliceMs?: number): boolean;
  run(): GoRaw;
}
export function toPct(winrate: number): number;
export interface TacticError {
  kind: ErrorKind;
  size: number;
  stones: number[];
  at?: number;
}
export interface TacticGood {
  kind: GoodKind;
  size: number;
  stones: number[];
}
export interface Tactics {
  captured: number;
  errors: TacticError[];
  good: TacticGood[];
}
export function tactics(game: Game, cell: number): Tactics;
export function tacticsSteps(game: Game, cell: number): Generator<void, Tactics>;
export function shouldIntercept(t: { errors?: TacticError[] } | null | undefined): boolean;
export type GoGrade = "good" | "ok" | "slack" | "blunder";
export function grade(loss: number, size?: number): GoGrade;
export interface GoPly {
  turn: number;
  cell: number;
  by: "you" | "her";
  before: number;
  score: number;
  loss: number | null;
  rough: boolean;
  grade: GoGrade | null;
  top: boolean;
  best: number[];
  errors: TacticError[];
  good: TacticGood[];
  captured: number;
  decided: boolean;
}
export function buildPly(o: {
  game: Pick<Game, "size" | "turn"> | Game;
  cell: number;
  by: "you" | "her";
  turn: number;
  before: GoRaw | null;
  after: GoRaw | null;
  you: number;
  tactic?: Tactics;
}): GoPly;
export function observation(ply: GoPly): { before: number; diff: number | null; only: boolean; blunder: boolean; best: boolean; tactical: number };
export function startOf(game: Game): Game;
export class GameAnalysis {
  constructor(game: Game, opts?: { you?: number; sims?: number; seed?: number; from?: number; now?: () => number });
  done: boolean;
  plies: GoPly[];
  raws: GoRaw[];
  longest: number;
  step(sliceMs?: number): boolean;
  run(): GoPly[];
}
