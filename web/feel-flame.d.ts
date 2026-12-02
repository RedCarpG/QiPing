// feel-flame.js 的类型（测试从 TypeScript 引它时用这份）。
/* eslint-disable @typescript-eslint/no-explicit-any */
export type Flame = "brazier" | "oil";
export const FLAMES: readonly Flame[];
export const FLAME: Readonly<{
  brazier: Readonly<{ amp: number; waves: readonly (readonly number[])[]; flare: Readonly<{ gain: number; rise: number; decay: number }>; drift: readonly (readonly number[])[]; gust: null }>;
  oil: Readonly<{ amp: number; waves: readonly (readonly number[])[]; flare: null; drift: readonly (readonly number[])[]; gust: Readonly<{ every: number; p: number; dur: number; lean: readonly number[]; dip: number }> }>;
  flares: number;
}>;
export function seasonOf(date: Date, place?: { lat: number; lon: number } | null): "warm" | "cold";
export function flameOf(date: Date, place?: { lat: number; lon: number } | null): Flame;
export function flameAt(kind: string, t: number, flares?: number[]): number;
export function flameDrift(kind: string, t: number): [number, number, number];
export function flicker<T extends { flame?: Flame; col: number[] } | null | undefined>(cfg: T, m: number): T;
export function flameIn(L: { a: any; b: any; mix: number } | null | undefined): Flame | null;
export function flickerAll<T extends { a: any; b: any; mix: number }>(L: T, m: number, d?: number[] | null): T;
