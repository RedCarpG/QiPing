// xiangqi-book.js 的类型。
import type { Position } from "./xiangqi-rules.js";
export const LINES: [name: string, weight: number, main: boolean, chinese: string, iccs: string][];
export interface BookMove {
  move: number;
  weight: number;
  main: boolean;
  name: string;
  ply: number;
}
export function buildBook(): { map: Map<string, BookMove[]>; errors: string[] };
export function bookMoves(pos: Position): BookMove[];
export function openingName(moves: number[]): string | null;
export const X1_ICCS: string[];
export const STAGES: [iccs: string, name: string][];
export function bookDepth(moves: number[]): number;
export function inX1Book(pos: Position, move: number): boolean;
