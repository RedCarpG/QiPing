// open-probe.js 的类型（测试从 TypeScript 引它时用这份）。
export const OPEN_PROBE_MS: number;
export function frameStats(gaps: number[]): { frames: number; drops: number; worst: number; p95: number };
export function probeLine(r: Record<string, any>): string;
export function loafText(e: any, most?: number): string;
export const BOOT_MS: number;
export function bootLine(b: Record<string, any>): string;
export function createOpenProbe(o: { info: () => Record<string, any>; lit: () => Record<string, number> | null }): {
  start(): void;
  synced(): void;
  slid(): void;
  landed(): void;
  readonly on: boolean;
  enable(): void;
  bootMark(k: "ready" | "gone"): void;
  bootLine(more?: { sizes?: any[]; from?: string }): string;
  lines(): string[];
};
