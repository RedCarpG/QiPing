// web/solvers/xiangqi.js 的类型。
import type { Position, XRules } from "../xiangqi-rules.js";
export class Unknown extends Error {}
export interface MatePuzzle {
  id?: string;
  fen: string;
  n: number;
  first?: string;
  level?: number;
}
export class XqSolver {
  constructor(pos: Position, opts?: { nodeLimit?: number; checksOnly?: boolean });
  pos: Position;
  att: number;
  def: number;
  nodes: number;
  nodeLimit: number;
  checksOnly: boolean;
  run<T>(gen: Generator<unknown, T, unknown>): T | undefined;
  legal(ply?: number): number[];
  hasMove(ply?: number): boolean;
  attackMoves(ply: number): number[];
  win(n: number, ply?: number): Generator<unknown, boolean, unknown>;
  lose(n: number, ply: number): Generator<unknown, boolean, unknown>;
  dist(max: number, ply?: number): Generator<unknown, number, unknown>;
  stubborn(max: number, ply?: number): Generator<unknown, { dist: number; reply: number | null }, unknown>;
}
export function positionOf(p: { fen: string }, xr?: XRules | null): Position;
export interface ProveResult {
  ok: boolean;
  why?: string;
  first?: string;
  nodes?: number;
}
export function proveMate(p: MatePuzzle, opts?: { xr?: XRules | null; mode?: "checks" | "full"; nodeLimit?: number }): Generator<unknown, ProveResult, unknown>;
export function checkMate(p: MatePuzzle, opts?: { xr?: XRules | null; mode?: "checks" | "full"; nodeLimit?: number }): ProveResult;
export function recheckMate(p: MatePuzzle, solver: XqSolver): Generator<unknown, boolean, unknown>;
export function mainLine(p: MatePuzzle, xr?: XRules | null, nodeLimit?: number): string[] | null;
export interface MateMove {
  ok: boolean;
  done?: boolean;
  reply?: number;
  why?: string;
  illegal?: boolean;
  refute?: number | null;
  key?: string;
  forgiven?: boolean;
  failed?: boolean;
}
export class MatePuzzleRun {
  constructor(p: MatePuzzle, opts?: { xr?: XRules | null; solver?: XqSolver; nodeLimit?: number });
  p: MatePuzzle;
  solver: XqSolver;
  pos: Position;
  played: number[];
  yours: number[];
  done: boolean;
  left: number;
  readonly cells: Int8Array;
  reset(): void;
  move(m: number): Generator<unknown, MateMove, unknown>;
  play(m: number): MateMove;
}
export function lostWithin(fen: string, k: number, opts?: { xr?: XRules | null; nodeLimit?: number }): boolean | undefined;
export function moveOfIccs(text: string): number;
export function kingsOk(pos: Position): boolean;
export function iccs(m: number): string;
