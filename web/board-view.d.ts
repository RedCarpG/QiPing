// web/board-view.js 的类型（单测只用到 newStones）。
export function newStones(before: ArrayLike<number>, after: ArrayLike<number>): number[];
/* eslint-disable @typescript-eslint/no-explicit-any */
/** 页面（main.js、残局、游历）用到的那几样；整套在 web/stone-board.js。 */
export interface BoardView {
  resize(sizePx: number): void;
  draw(next: any): void;
  cellAt(x: number, y: number): [number, number] | null;
  pointOf(i: number): { x: number; y: number; step: number };
  sweep(cells: number[]): boolean;
  [k: string]: any;
}
export function createBoardView(canvas: HTMLCanvasElement, o?: Record<string, any>): BoardView;
