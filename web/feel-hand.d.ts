// feel-hand.js 的类型（测试从 TypeScript 引它时用这份）。
/* eslint-disable @typescript-eslint/no-explicit-any */
export interface Hand {
  point(i: number): { x: number; y: number; step: number };
  draw(g: any, x: number, y: number, v: number, o: Record<string, unknown>): void;
  lift(cells: number[], on: boolean): void;
  cells?(): ArrayLike<number>;
  size?: number;
  drops?: { end(): void }[];
  /** 光照层开着、在算光（落子时紧挨着的子不拿到效果层上）。 */
  lit?(): boolean;
}
export function useFeel(f: any): void;
export function feelNow(): any;
export function settleTouched(o: { lifted: Map<number, number>; drops: { end(): void }[]; before: ArrayLike<number>; after: ArrayLike<number>; held?: number }): boolean;
export function dropStone(A: Hand, o: { kind: "gomoku" | "go"; cell: number; color: number; by?: string; doubt?: number | null }): boolean;
export function carryPiece(A: Hand, o: { from: number; to: number; piece: number; h0?: number; doubt?: boolean; cap?: any }): boolean;
export function dropImpact(o: { kind: "gomoku" | "go"; by?: string; doubt?: number | null; cell?: number }): number;
export function hoverHold(A: Hand, key: string, o: { cell: number | null; color: number; alpha?: number }): boolean;
export interface RehearseSpec {
  kind: "gomoku" | "go" | "xiangqi";
  cell: number;
  pieces: number[];
  look: string;
  to?: number;
}
/** 预热拿起、落下：在效果层 cell 那一个设备像素里按真曲线画几个姿势，让显卡先编好管线。 */
export function rehearse(A: Hand, o: RehearseSpec, stage?: "flat" | "tilt"): boolean;
/** 闲下来再预热（每种棋 × 画法 × 动效只一次）。 */
export function rehearseSoon(A: Hand, spec: () => RehearseSpec | null): void;
export function forgetWarm(): void;
/** 登记会放不透明度动画的元素：预热时给它们放一段看不出来的动画。 */
export function warmLayers(f: () => any[]): void;
export function selectHold(A: Hand, key: string, o: { cell: number | null; piece: number; moved?: boolean }): { drawn: boolean; h: number };
export function useBowls(b: { you: { x: number; y: number; r: number } | null; her: { x: number; y: number; r: number } | null } | null): void;
export function dropInPlace(): void;
export function reachMs(by?: string): number;
export const REACH: number;
export function homeMoves(before: ArrayLike<number>, after: ArrayLike<number>): { to: number; from: number | null; p: number }[];
/** 下完收子：cells（收之前的局面）的子一颗颗飞回那一色的罐里；回 true 表示播了。 */
export function sweepStones(A: Hand, o: { cells: ArrayLike<number> }): boolean;
/** 摆子：cells（摆好以后的局面）的子一颗颗从罐里摆上来；回 true 表示播了。 */
export function layStones(A: Hand, o: { cells: ArrayLike<number> }): boolean;
/** 象棋桌上两只棋盒在窗口里的位置（没有是 null）。 */
export function useBoxes(b: { you: { x: number; y: number } | null; her: { x: number; y: number } | null } | null): void;
/** 复盘一步步走：一下多久（毫秒）、新的那颗从多大起。 */
export const STEP: { readonly in: number; readonly out: number; readonly slide: number; readonly less: number; readonly scale: number };
/** 复盘往后、往回一手（五子棋、围棋）：come 淡入落定，gone 淡掉；回句柄，没播回 null。 */
export function stepStones(A: Hand, o: { come?: { cell: number; v: number }[]; gone?: { cell: number; v: number }[] }): { end(): void } | null;
/** 复盘往后、往回一步（象棋）：子滑过去 / 滑回来，吃掉的淡掉 / 淡回来；回句柄，没播回 null。 */
export function stepPiece(A: Hand, o: { from: number; to: number; piece: number; cap?: number; back?: boolean }): { end(): void } | null;
export function homePieces(A: Hand, o: { before: ArrayLike<number>; after: ArrayLike<number>; colorOf: (p: number) => number; isKing: (p: number) => boolean; youColor?: number }): boolean;
/** 页面测试看：现在挂着的悬停子。 */
export function handsNow(): { key: string; blocked: boolean; target: unknown }[];
