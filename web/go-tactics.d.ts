// go-tactics.js 的类型（测试用）。
import type { Board } from "./go-rules.js";
export function groupAt(b: Board, p: number): { head: number; color: number; stones: number[]; libs: number[] };
export function groups(b: Board, color?: number): number[];
export function ladderCaptured(b: Board, h: number, depth?: number): boolean;
export function ladderAttack(b: Board, h: number): number;
export function bensonAlive(b: Board, color: number): Set<number>;
export function inAtari(b: Board, color?: number): number[];
