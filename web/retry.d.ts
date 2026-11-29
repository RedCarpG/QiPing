// retry.js 的类型（测试从 TypeScript 引它时用这份）。
export const RETRY: { tries: number; near: { gomoku: number; xiangqi: number } };
export function retryable(o: { kind: string; by?: string; book?: boolean }): boolean;
export function retryVerdict(o: {
  game: "gomoku" | "xiangqi";
  before: unknown;
  move: number;
  original?: number | null;
  win?: boolean;
  after?: unknown;
}): { found: boolean | null; loss: number | null; same?: boolean };
export function retryState(tries: { found: boolean }[]): "ask" | "found" | "missed";
