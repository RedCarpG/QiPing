// board-loading.js 的类型（测试从 TypeScript 引它时用这份）。
export const SWAP_OUT_MS: number;
export const SWAP_IN_MS: number;
export const HINT_MS: number;
export const STILL_IN_MS: number;
export const STILL_OUT_MS: number;
export type Rect = { left: number; top: number; width: number; height: number };
export function createBoardSwap(o: {
  wrap: HTMLElement;
  board: () => Rect | null;
  next: () => { kind: string; n: number };
  reduced: () => boolean;
  timers?: { setTimeout: typeof setTimeout; clearTimeout: typeof clearTimeout };
  doc?: Document;
  ready?: (go: () => void) => void;
  lead?: () => number;
}): { run(before: () => void, swap: () => void, covered?: boolean, still?: HTMLElement | null): void; after(fn: () => void): void; readonly busy: boolean; readonly moving: boolean };
export function createWarmup(o: {
  kinds: readonly string[];
  current: () => string;
  warm: (k: string) => void;
  idle?: (fn: () => void) => void;
  hidden?: () => boolean;
  onShow?: (fn: () => void) => void;
}): { start(): void; readonly done: boolean };
