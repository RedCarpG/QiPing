// num-fade.js 的类型（测试从 TypeScript 引它时用这份）。
export const NUM_FADE_MS: number;
export const NUM_FADE_LESS_MS: number;
export function numFade(): {
  step(now: number, want: Map<number, string>, has: (cell: number) => boolean, ms: number): { list: { cell: number; text: string; alpha: number }[]; busy: boolean };
  clear(): void;
};
