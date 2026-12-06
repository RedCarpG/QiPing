// web/gomoku-puzzle.js 的类型（单测只用到常数）。
export const PAGE_NODES: number;
/* eslint-disable @typescript-eslint/no-explicit-any */
/** 页面（main.js）用到的那几样。 */
export interface GomokuPuzzle {
  data: any;
  setData(d: any): void;
  leave(): void;
  stop(): void;
  [k: string]: any;
}
export function createGomokuPuzzle(ctx: Record<string, any>): GomokuPuzzle;
