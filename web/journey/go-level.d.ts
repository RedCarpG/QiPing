// web/journey/go-level.js 的类型。
import type { Game } from "../go-rules.js";
import type { GoLifeSolver, GoPuzzleRun, GoPuzzle } from "../solvers/go.js";
import type { GoRules } from "./go-rules.js";
import type { LevelSpec } from "./run.js";
import type { Memory } from "../go-engine.js";
export const PUZZLE_TRIES: number;
export const GO_NODES: number;
export const PASS_CODE: number;
export const SCORE_SEED: number;
export const SCORE_SIMS: number;
export interface GoCount {
  mine: number;
  margin: number;
  dead: number[];
  owner: Int8Array | number[];
  black: number;
  white: number;
  caps: number;
}
export class GoLevelGame {
  constructor(spec: LevelSpec, rules: GoRules);
  spec: LevelSpec;
  rules: GoRules;
  you: number;
  her: number;
  n: number;
  need: number;
  game: Game;
  log: unknown[][];
  yourMoves: number;
  herMoves: number;
  over: boolean;
  result: "win" | "lose" | null;
  why: string;
  final: GoCount | null;
  undoLeft: number;
  usedUndo: boolean;
  twiceLeft: number;
  twiceArmed: boolean;
  memory: Memory;
  readonly cells: Int8Array;
  readonly turn: number;
  readonly yourTurn: boolean;
  copyGame(): Game;
  whyNot(cell: number): string | null;
  useTwice(): boolean;
  play(cell: number): { ok: boolean; why?: string; over?: boolean; result?: string; again?: boolean };
  herPlay(cell: number): { ok: boolean; why?: string; over?: boolean; result?: string };
  count(): GoCount;
  undo(): boolean;
  apply(e: unknown[]): boolean;
}
export function replayGo(spec: LevelSpec, rules: GoRules, log: unknown): { game: GoLevelGame; ok: boolean };
export function goPuzzleSolver(p: GoPuzzle, nodeLimit?: number): GoLifeSolver;
export function goRecheck(p: GoPuzzle, solver: GoLifeSolver): Generator<void, boolean>;
export class GoPuzzleLevel {
  constructor(p: GoPuzzle, rules: GoRules, solver?: GoLifeSolver);
  p: GoPuzzle;
  run: GoPuzzleRun;
  errors: number;
  tries: number;
  undoLeft: number;
  usedUndo: boolean;
  peekLeft: number;
  over: boolean;
  result: "win" | "lose" | null;
  log: unknown[][];
  move(cell: number): Generator<void, PuzzleMoveResult>;
  play(cell: number): PuzzleMoveResult;
  timeout(): PuzzleMoveResult | null;
  peek(cell: number): Generator<void, { reply: number | null; ok: boolean; done?: boolean } | null>;
}
export interface PuzzleMoveResult {
  ok: boolean;
  done?: boolean;
  reply?: number;
  why?: string;
  illegal?: boolean;
  refute?: number | null;
  key?: string;
  forgiven?: boolean;
  failed?: boolean;
  left?: number;
}
export function replayGoPuzzle(p: GoPuzzle, rules: GoRules, log: unknown, solver?: GoLifeSolver): GoPuzzleLevel;
export const BLACK: 1;
export const WHITE: 2;
export const PASS: -1;
