// web/journey/level.js 的类型。
import type { PuzzleRun, PuzzleSpec, Solver, MoveResult } from "../solvers/gomoku.js";
import type { LevelRules } from "./rules.js";
import type { LevelSpec } from "./run.js";
export const PUZZLE_TRIES: number;
export const MIRROR_MOVES: number;
export const FIRST_DIST: number;
export function nearOnLine(a: number, b: number): boolean;
export function firstStone(cells: ArrayLike<number>, seed: number): number | null;
export const JOURNEY_NODES: number;
export type LevelEvent = [string, number?];
export class LevelGame {
  constructor(spec: LevelSpec, rules: LevelRules);
  spec: LevelSpec;
  rules: LevelRules;
  you: number;
  her: number;
  cells: Int8Array;
  setup: [number, number][];
  seq: [number, number, number][];
  log: LevelEvent[];
  rocks: { at: number; cell: number; by?: string }[];
  /** 这一关实际的限手、要守几手（成路「宽限」算进去了；没有是 0）。 */
  limit: number;
  survive: number;
  pend: { kind: "stone" | "rock" | "take" | "petrify"; from: string; at?: number }[];
  placed: [number, number][];
  tossLeft: number;
  edgeLeft: number;
  readonly placing: { kind: "stone" | "rock" | "take" | "petrify"; from: string; at?: number } | null;
  placeable(p?: { kind: "stone" | "rock" | "take" | "petrify"; from: string; at?: number } | null): number[];
  place(i: number): { ok: boolean; why?: string };
  toss(i: number): { ok: boolean; why?: string };
  startEdge(): boolean;
  turn: number;
  yourMoves: number;
  herMoves: number;
  over: boolean;
  result: "win" | "lose" | null;
  why: string;
  line: number[] | null;
  doubleLeft: number;
  doubling: number;
  undoLeft: number;
  usedUndo: boolean;
  foreseeLeft: number;
  useForesee(): boolean;
  readonly yourTurn: boolean;
  reset(): void;
  whyNot(i: number, color?: number): string | null;
  mirrorWant(): number | null;
  nextRock(): { at: number; cell: number | null; pick?: boolean; her?: boolean } | null;
  /** 关主带石阵：落石她挑。 */
  herRocks: boolean;
  every: number;
  /** 她挑好的下一块落在哪（提前一手亮出来）；没有是 null。 */
  herNext: number | null;
  startDouble(): boolean;
  play(i: number): { ok: boolean; why?: string; over?: boolean; result?: string; again?: boolean };
  herPlay(i: number): { ok: boolean; why?: string; over?: boolean; result?: string };
  undo(): boolean;
  apply(e: LevelEvent): boolean;
  hidden(): Set<number>;
  /** 双子、先机的第二颗下不了的空格；别的时候是空的。 */
  shutCells(): number[];
  /** 棋袋：这一盘的袋子（没有袋子的一盘是 null）；pile 是还没抽的（末尾先抽）、hand 手上亮着的、sel 挑的第几颗。 */
  bag0: string[] | null;
  pile: string[];
  hand: string[];
  sel: number;
  swapLeft: number;
  cur: string | null;
  curAt: number;
  /** 两颗的那一手，第一颗落在哪一格（不在下第二颗时是 null）。 */
  firstAt: number | null;
  grew?: number;
  taken: number[];
  readonly stonesLeft: number;
  drawUp(): void;
  pick(k: number): boolean;
  swap(): boolean;
  hersBeside(i: number): number[];
}
export function longestAt(cells: ArrayLike<number>, i: number, color: number): number;
export function replayLevel(spec: LevelSpec, rules: LevelRules, log: unknown): { game: LevelGame; ok: boolean };
export function fitsSmall(p: PuzzleSpec): boolean;
export function puzzleSolver(p: PuzzleSpec, rules: LevelRules, nodeLimit?: number): Solver;
export function puzzleN(p: PuzzleSpec, rules: LevelRules): number;
export function recheckGen(p: PuzzleSpec, solver: Solver, rules: LevelRules): Generator<unknown, boolean, unknown>;
export class PuzzleLevel {
  constructor(p: PuzzleSpec, rules: LevelRules, solver?: Solver);
  p: PuzzleSpec;
  rules: LevelRules;
  solver: Solver;
  run: PuzzleRun;
  errors: number;
  undoLeft: number;
  spareLeft: number;
  firstFree: boolean;
  usedUndo: boolean;
  foreseeLeft: number;
  useForesee(): boolean;
  over: boolean;
  result: "win" | "lose" | null;
  log: LevelEvent[];
  readonly you: number;
  readonly yours: number[];
  move(i: number): MoveResult & { failed?: boolean; forgiven?: boolean; by?: "first" | "spare" | "undo" };
}
export function revealLine(lv: PuzzleLevel, steps: number): { s: number; n: number; color: number }[] | null;
export function replayPuzzle(p: PuzzleSpec, rules: LevelRules, log: unknown, solver?: Solver): PuzzleLevel;
export const BLACK: 1;
export const WHITE: 2;
export const SIZE: number;
export function cellOf(name: string): number;
