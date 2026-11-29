// web/journey/xq-level.js 的类型。
import type { Game, Position, XRules } from "../xiangqi-rules.js";
import type { MateMove, MatePuzzle, MatePuzzleRun, XqSolver } from "../solvers/xiangqi.js";
import type { LevelSpec } from "./run.js";
import type { XqRules } from "./xq-rules.js";
export const PUZZLE_TRIES: number;
export const XQ_NODES: number;
export const RESIGN_MATE: number;
export type XqEvent = [string, number?];
export function startFen(spec: LevelSpec, rules: XqRules): string;
export interface XqJieqi {
  sides: [boolean, boolean];
  free: [boolean, boolean];
  dark: boolean;
}
export function jqRules(spec: LevelSpec, rules: XqRules): XqJieqi;
export function leadOf(game: Game, you: number, dark?: boolean): number;
/** 揭棋比子力的那一句：「你多吃了 2 分」「她多吃了 13 分」「吃的子一样多」。 */
export function leadText(d: number): string;
export class XqLevelGame {
  constructor(spec: LevelSpec, rules: XqRules);
  spec: LevelSpec;
  rules: XqRules;
  you: number;
  her: number;
  xr: XRules | null;
  /** 奇遇的揭棋（R5）；不是揭棋 null。 */
  jq: XqJieqi | null;
  lead(): number;
  fen0: string;
  game: Game;
  log: XqEvent[];
  yourMoves: number;
  herMoves: number;
  over: boolean;
  result: "win" | "lose" | null;
  why: string;
  undoLeft: number;
  usedUndo: boolean;
  warnLeft: number;
  guarded: number;
  twoLeft: number;
  sentryId: number;
  revealed: number | null;
  readonly pos: Position;
  readonly cells: Int8Array;
  readonly turn: number;
  readonly yourTurn: boolean;
  reset(): void;
  sentryAt(): number;
  whyNot(from: number, to: number): string | null;
  herMoves0(): number[];
  play(m: number): { ok: boolean; why?: string; over?: boolean; result?: string; reveal?: boolean };
  herPlay(m: number): { ok: boolean; why?: string; over?: boolean; result?: string; again?: boolean };
  herResign(): boolean;
  useWarn(): { take: number[]; check: number[] } | null;
  noteGuard(m: number): void;
  rounds(): number;
  undo(): boolean;
  apply(e: XqEvent): boolean;
}
export function threats(pos: Position, by: number): { take: number[]; check: number[] };
export function replayXq(spec: LevelSpec, rules: XqRules, log: unknown): { game: XqLevelGame; ok: boolean };
export function resignOk(game: XqLevelGame, nodeLimit?: number): boolean;
export function puzzleXr(rules: XqRules): XRules | null;
export function xqPuzzleSolver(p: MatePuzzle, rules: XqRules, nodeLimit?: number): XqSolver;
export function xqRecheck(p: MatePuzzle, solver: XqSolver): Generator<unknown, boolean, unknown>;
export class XqPuzzleLevel {
  constructor(p: MatePuzzle, rules: XqRules, solver?: XqSolver);
  p: MatePuzzle;
  rules: XqRules;
  solver: XqSolver;
  run: MatePuzzleRun;
  errors: number;
  undoLeft: number;
  usedUndo: boolean;
  over: boolean;
  result: "win" | "lose" | null;
  log: XqEvent[];
  readonly you: number;
  move(m: number): Generator<unknown, MateMove, unknown>;
  play(m: number): MateMove;
}
export function replayXqPuzzle(p: MatePuzzle, rules: XqRules, log: unknown, solver?: XqSolver): XqPuzzleLevel;
export const RED: 0;
export const BLACK: 1;
export function iccs(m: number): string;
export function moveOf(from: number, to: number): number;
