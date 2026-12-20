// entrance.js 的类型（测试从 TypeScript 引它时用这份）。
export type Band = "late" | "dawn" | "morning" | "noon" | "dusk" | "evening";
export const BANDS: readonly (readonly [Band, number, number])[];
export const ENTRANCE_LINES: Record<Band, string[]>;
export function bandOf(hour: number): Band;
export function entranceLine(now: Date, rnd?: () => number): string;
export function dayOf(d: Date): string;
export type Season = "plum" | "orchid" | "bamboo" | "chrys";
export const SEASONS: readonly Season[];
export const ORCHIDS: number;
export function seasonOf(d: Date): { season: Season; orchid: number };
export const PARALLAX_EASE: number;
export const LATE_MS: number;
export const AWAY_MS: number;
export function shouldWait(o: { today: string; seenDay?: unknown; now?: number; leftAt?: unknown; automated: boolean; forced: boolean; late: boolean }): boolean;
export const LEAVE_MS: number;
export const PREVIEW_MS: number;
export const PREPARE_MAX_MS: number;
export const STAGED: string;
export const KIND_NAMES: { gomoku: string; go: string; xiangqi: string };
export function createEntrance(o: {
  el: HTMLElement;
  still: () => boolean;
  onPick?: (kind: string) => void;
  onStage?: (on: boolean) => void;
  preview?: (kind: string) => void;
  prepare?: (kind: string, done: () => void) => void;
  doc?: Document;
  now?: () => Date;
}): {
  write(text?: string): void;
  sky(band: "day" | "dusk" | "night"): void;
  mark(kind: string, unfinished?: string | null): void;
  veil(on: boolean): void;
  ready(wait: boolean): void;
  leave(): void;
  readonly state: "loading" | "waiting" | "picking" | "gone";
};
