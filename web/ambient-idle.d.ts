// ambient-idle.js 的类型（测试从 TypeScript 引它时用这份）。
export const IDLE_MS: number;
export const POKES: readonly string[];
export type Idle = { still(): boolean; on(f: (still: boolean) => void): () => void; poke(e?: unknown): void; dispose(): void };
export function createIdle(o?: { doc?: unknown; win?: unknown; ms?: number; now?: () => number; timer?: (f: () => void, ms: number) => unknown; clear?: (id: unknown) => void }): Idle;
