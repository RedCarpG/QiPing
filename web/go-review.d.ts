// go-review.js 的类型。
import type { Game } from "./go-rules.js";
import type { TacticError, TacticGood } from "./go-analysis.js";
export type GoPointKind = "bad" | "good" | "take" | "dragon" | "ko";
export const GO_POINT_KINDS: GoPointKind[];
export const GO_MAX_POINTS: number;
export const TAKE_MIN: Record<number, number>;
export const GO_ERROR_WORD: Record<string, string>;
export const GO_GOOD_WORD: Record<string, string>;
export interface GoPoint {
  turn: number;
  kind: GoPointKind;
  weight: number;
}
export interface GoFact {
  turn: number;
  cell: number;
  by: "you" | "her";
  errors: TacticError[];
  good: TacticGood[];
  captured: number;
  ko: boolean;
}
export interface GoStart {
  size: number;
  handicap?: number;
  komi?: number;
}
export function goGameAt(start: GoStart, moves: number[], k: number): Game;
export function goFacts(o: GoStart & { moves: number[]; you: number }): GoFact[];
export function goTurningPoints(o: GoStart & { moves: number[]; you: number; scores?: (number | null)[]; losses?: (number | null)[]; facts?: GoFact[] }): GoPoint[];
export function goLineStep(game: Game, line: number[], k: number): { cells: Int8Array; ghosts: number[]; labels: { s: number; n: number; cur: boolean }[]; moves: number[] };
export function goLineGhosts(game: Game, line: number[]): { cells: Int8Array; ghosts: number[]; labels: { s: number; n: number }[]; moves: number[] };
export function lineCoords(line: number[], size: number): string;
export function goPointLabel(o: { turn: number; cell: number; size: number; by: "you" | "her"; kind: GoPointKind; errors?: TacticError[]; good?: TacticGood[]; captured?: number }): string;
export function goDotClass(kind: string): "bad" | "good" | "near";
export function goPlyLine(o: { turn: number; cell: number; size: number; by: "you" | "her"; grade: string | null; errors?: TacticError[]; captured?: number }): string;
