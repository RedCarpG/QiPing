// primer-xq.js 的类型。
import type { PrimerPuzzle } from "./primer-xq-bank.js";
import type { Game, Position } from "./xiangqi-rules.js";
export function sq(name: string): number;
export function sqName(s: number): string;
export function mv(t: string): number;
export function mvName(m: number): string;
export function place(spec: string, side?: "w" | "b"): string;
export function fenOf(p: PrimerPuzzle): string;
export function answerType(pos: Position, m: number): "dodge" | "block" | "capture";
export const ANSWER_TEXT: Record<"dodge" | "block" | "capture", string>;
export function forcedMate(pos: Position, n: number): boolean;
export function matesInOne(pos: Position): number[];
export function stubbornReply(pos: Position, left: number): number;
export interface MoveResult { ok: boolean; done?: boolean; why?: string; key?: string; illegal?: boolean; reply?: number; note?: string }
export interface PickResult { toggled?: boolean; ok?: boolean; done?: boolean; why?: string; at?: number; extra?: number[]; lack?: number[] }
export class Puzzle {
  constructor(p: PrimerPuzzle);
  p: PrimerPuzzle;
  start: string;
  game: Game;
  played: { move: number; role: number }[];
  picked: number[];
  done: boolean;
  readonly pos: Position;
  readonly cells: Int8Array;
  readonly steps: number;
  reset(): void;
  move(from: number, to: number): MoveResult;
  yourMoves(): number;
  pick(s: number): PickResult;
  submit(): PickResult;
  choose(i: number): { ok: boolean; done?: boolean; why?: string };
}
export function options(p: PrimerPuzzle): { text: string; wrong?: string; key?: string; move?: number }[];
export function answerOf(p: PrimerPuzzle): number[] | number | null;
export function blockers(pos: Position, from: number, to: number, key: string): number[];
export function hintOf(p: PrimerPuzzle, level: number): { text?: string; mark?: number[]; demo?: number[]; points?: number[]; choose?: number };
export function demoOf(p: PrimerPuzzle): { demo?: number[]; points?: number[]; from?: number; choose?: number };
export function replay(p: PrimerPuzzle, trace: { moves?: number[]; picks?: number[]; choose?: number }): boolean;
export function checkPuzzle(p: PrimerPuzzle): string[];
export function solutions(p: PrimerPuzzle): number[];
export function checkBank(): { problems: string[]; count: number };
export const RED: 0;
export const BLACK: 1;
