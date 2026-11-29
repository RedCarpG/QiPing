// xiangqi-analysis.js 的类型。
import type { SearchInput } from "./xiangqi-engine.js";
import type { Color, Position } from "./xiangqi-rules.js";
import type { MateShape, MoveLabel, ThreatKind } from "./xiangqi-tactics.js";
export const SCALE: number;
export const LOSS: { slack: number; blunder: number };
export const NEAR: number;
export const MATE_MAX: number;
export const ANALYSIS_MS: number;
export const ROOT_MARGIN: number;
export function toPct(cp: number, mate?: number, scale?: number): number;
export type Grade = "ok" | "slack" | "blunder";
export function grade(loss: number): Grade;
/** 一个局面算出来的数（从轮到的一方看）。 */
export interface Raw {
  score: number;
  mate: number;
  depth: number;
  best: { move: number; score: number }[];
  /** 主变（第一步就是 best[0]；X3 复盘摆出来用）。老的 raw 没有。 */
  pv?: number[];
  over?: boolean;
}
export function toRaw(result: unknown): Raw;
export class Analysis {
  constructor(input: SearchInput, opts?: { margin?: number; budgetMs?: number; maxDepth?: number; now?: () => number; exact?: number[] });
  done: boolean;
  best: Raw | null;
  step(sliceMs?: number): boolean;
  run(): Raw;
}
export interface Suggest {
  move: number;
  labels: MoveLabel[];
}
export interface XqPly {
  turn: number;
  move: number;
  by: "you" | "her";
  before: number;
  score: number;
  loss: number | null;
  grade: Grade;
  why: "" | "allowMate" | "missedMate" | "loss";
  best: Suggest[];
  next: Suggest[];
  labels: MoveLabel[];
  captured: number;
  targets: number[];
  shape: MateShape | null;
  mate: number;
  mateBefore: number;
  hang: number;
  net: number;
  sac: boolean;
  over: boolean;
  threats: { kind: ThreatKind; by: "you" | "her"; at: number[] }[];
  depth: number;
  /** 走之前的主变（最好的一手起）、走了以后的主变（X3；老的分析没有）。 */
  line?: number[];
  lineNext?: number[];
}
export function buildPly(o: { pos: Position; move: number; by: "you" | "her"; turn: number; before: Raw | null; after: Raw | null; you: Color; scale?: number }): XqPly;
export const INTERCEPT: { loss: number; mate: number; hang: number; hangLoss: number; missed: number };
export function shouldIntercept(ply: XqPly): boolean;
export function positionAt(startFen: string, moves: number[], k: number): Position;
