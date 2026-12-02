// web/solvers/gomoku.js 的类型（插件、单测用到的那些）。
export const NODE_LIMIT: number;
export interface PuzzleSpec {
  b: string;
  w: string;
  turn: "b" | "w";
  kind: "vcf" | "vct";
  n: number;
  first?: string;
  renju?: boolean;
}
export class Solver {
  constructor(cells: ArrayLike<number>, attacker: number, opts?: { mode?: "vcf" | "vct"; renju?: boolean; exact?: boolean; nodeLimit?: number });
  exact: boolean;
  cells: Int8Array;
  att: number;
  def: number;
  mode: "vcf" | "vct";
  renju: boolean;
  nodes: number;
  nodeLimit: number;
  put(i: number, color: number): void;
  take(i: number): void;
  fivePoints(color: number): number[];
  kindOf(m: number, budget?: number): "five" | "four" | "double" | "three" | null;
  replies(): number[];
  run<T>(gen: Generator<unknown, T, unknown>): T | undefined;
  distance(max: number): number | null | undefined;
  distanceGen(max: number): Generator<unknown, number | null, unknown>;
  winners(n: number): number[] | undefined;
  winnersGen(n: number): Generator<unknown, number[], unknown>;
  win(n: number): Generator<unknown, boolean, unknown>;
}
export function cellOf(name: string): number;
export function nameOf(i: number): string;
export function cellsOfPuzzle(p: PuzzleSpec): Int8Array;
export function attackerOf(p: PuzzleSpec): number;
export function solverOf(p: PuzzleSpec, opts?: { nodeLimit?: number; exact?: boolean; renju?: boolean }): Solver;
export interface Verdict {
  ok: boolean | null;
  problems: string[];
  n: number;
  first: string | null;
  nodes: number;
}
export function verifyGen(p: PuzzleSpec, solver?: Solver): Generator<unknown, Verdict, unknown>;
export function verify(p: PuzzleSpec, opts?: { nodeLimit?: number }): Verdict;
export function mainLine(p: PuzzleSpec, solver?: Solver): number[] | null;
export function stubbornGen(solver: Solver, left: number): Generator<unknown, { i: number; dist: number } | null, unknown>;
export type MoveResult =
  | { ok: false; why: string; at?: number; key?: string; illegal?: boolean; reply?: number }
  | { ok: true; done: boolean; reply?: number };
export class PuzzleRun {
  constructor(p: PuzzleSpec, opts?: { solver?: Solver; nodeLimit?: number });
  p: PuzzleSpec;
  solver: Solver;
  played: number[];
  yours: number[];
  done: boolean;
  left: number;
  readonly cells: Int8Array;
  readonly attacker: number;
  reset(): void;
  move(i: number): MoveResult;
  bestNow(): number | null;
}
export function replay(p: PuzzleSpec, moves: unknown): boolean;
export function levelOf(o: { n: number; kind: "vcf" | "vct"; spread?: number }): number;
export const BLACK: 1;
export const WHITE: 2;
export function mainLineGen(solver: Solver, n: number): Generator<unknown, number[] | null, unknown>;
