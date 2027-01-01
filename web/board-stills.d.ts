// board-stills.js 的类型（测试从 TypeScript 引它时用这份）。
export function createStills(o: { key: (k: string) => string; copy: () => HTMLElement }): {
  put(k: string): void;
  has(k: string): boolean;
  take(k: string): HTMLElement | null;
  prune(): void;
  readonly size: number;
};
export function copyOf(el: HTMLElement, keep?: boolean): HTMLElement;
