// web/solvers/go.js 的类型。
import type { Board } from "../go-rules.js";
export class Unknown extends Error {}
export const LIVE: 1;
export const KILL: 0;
export const DEPTH_MAX: number;
export const PASS_CELL: -1;
export interface GoPuzzle {
  id?: string;
  size: number;
  black: number[];
  white: number[];
  region: number[];
  target?: number[];
  you: number;
  goal: "kill" | "live";
  n: number;
  first: number;
  ko?: number[];
  level?: number;
  shape?: string;
  seed?: number;
  /** 主线（格子号，你、她轮着，−1 她脱先）；页面上算不完的没有（bench/gen-go-lines.mjs）。 */
  line?: number[];
}
export class GoLifeSolver {
  constructor(p: Omit<GoPuzzle, "n" | "first"> & { n?: number; first?: number }, opts?: { nodeLimit?: number; kos?: "her" | "you" });
  root: Board;
  n: number;
  you: number;
  her: number;
  goal: "kill" | "live";
  nodes: number;
  nodeLimit: number;
  allowed: Uint8Array;
  moves(b: Board, color: number, ko?: boolean): number[];
  wins(b: Board, color: number): Generator<void, boolean>;
  settled(t: Board): Generator<void, boolean>;
  winIn(b: Board, d: number, depth?: number): Generator<void, boolean>;
  depthOf(b: Board, limit?: number): Generator<void, number>;
  firstMoves(): Generator<void, { cell: number; ok: boolean }[]>;
  run<T>(gen: Generator<void, T>): T | undefined;
}
export function analyze(p: Omit<GoPuzzle, "n" | "first">, o?: { nodeLimit?: number; depthMax?: number; depth?: boolean }): { ok: number[]; ko: number[]; already: boolean; depth: number; nodes: number } | undefined;
export class GoPuzzleRun {
  constructor(p: GoPuzzle, opts?: { solver?: GoLifeSolver; nodeLimit?: number });
  solver: GoLifeSolver;
  played: number[];
  yours: number[];
  done: boolean;
  left: number;
  readonly cells: Int8Array;
  readonly koCell: number | null;
  reset(): void;
  legal(): number[];
  move(cell: number): Generator<void, { ok: boolean; done?: boolean; reply?: number; why?: string; illegal?: boolean; refute?: number | null; key?: string }>;
  play(cell: number): { ok: boolean; done?: boolean; reply?: number; why?: string; illegal?: boolean; refute?: number | null; key?: string };
  peek(cell: number): Generator<void, { reply: number | null; ok: boolean; done?: boolean } | null>;
}
export function mainLine(p: GoPuzzle, nodeLimit?: number): number[] | null;
export function checkGoPuzzle(p: GoPuzzle, o?: { nodeLimit?: number }): { ok: boolean; why?: string };
