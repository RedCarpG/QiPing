// deep-review.js 的类型（测试从 TypeScript 引它时用这份）。
export const DEEP: {
  gomoku: { depth: number; top: number; vcf: number; moveMs: number; minMs: number; totalMs: number; sliceMs: number };
  xiangqi: { moveMs: number; minMs: number; totalMs: number; sliceMs: number };
};
export function moveBudget(game: "gomoku" | "xiangqi", n: number): number;
export interface DeepItem {
  turn: number;
  before: number | null;
  diff: number | null;
}
export class DeepReview {
  constructor(o: { game: "gomoku" | "xiangqi"; moves: number[]; startFen?: string; turns: number[]; now?: () => number; budgetMs?: number });
  done: boolean;
  best: DeepItem[] | null;
  results: DeepItem[];
  budget: number;
  step(sliceMs?: number): boolean;
  run(): DeepItem[];
}
