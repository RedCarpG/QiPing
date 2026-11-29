// gomoku-rules.js 的类型（页面直接跑 .js；测试从 TypeScript 引它时用这份）。
export const SIZE: 15;
export const EMPTY: 0;
export const BLACK: 1;
export const WHITE: 2;
export type Color = 1 | 2;
export const DIRS: [number, number][];
export interface Game {
  cells: Int8Array;
  moves: number[];
  turn: Color;
  winner: 0 | Color;
  line: number[] | null;
  over: boolean;
}
export function other(color: Color): Color;
export function inside(x: number, y: number): boolean;
export function index(x: number, y: number): number;
export function newGame(): Game;
export function copyGame(g: Game): Game;
export function legal(g: Game, x: number, y: number): boolean;
export function play(g: Game, x: number, y: number): boolean;
export function undo(g: Game): boolean;
export function fiveThrough(cells: ArrayLike<number>, x: number, y: number, color: Color): number[] | null;
export function coordName(i: number): string;
