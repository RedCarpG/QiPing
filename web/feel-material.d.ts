// feel-material.js 的类型（测试从 TypeScript 引它时用这份）。
/* eslint-disable @typescript-eslint/no-explicit-any */
export const GRAIN_SPAN: number;
export const OVERSAMPLE: number;
export const BLEED_KINDS: number;
export const BLEED_R: number;
export const QUANT: number;
export function quant(v: number, q?: number): number;
export type Mat = { surface: string; fiber: number; fiberInk: string; sheen: string; bleed: number; bleedInk: string; gloss: number; warm: string; deep: string };
export function rand(seed: number): () => number;
export function grainOf(square: number, piece: number): number;
export function materialStats(): { renders: number; cached: number };
export function clearMaterial(): void;
export function sprite(key: string, side: number, dpr: number, build: (g: any, side: number) => void, o?: { over?: number }): { cv: any; side: number } | null;
export function stamp(g: any, sp: { cv: any; side: number }, x: number, y: number, side: number): void;
export function rgba(c: string): [number, number, number, number] | null;
export function alphaOf(c: string, k: number): string;
export function mixOf(a: string, b: string, t: number): string;
export function matOf(o: Partial<Record<keyof Mat, string>>): Mat;
export function paintStone(g: any, cx: number, cy: number, r: number, color: number, c: Record<string, string>, m: Mat): void;
export function paintBleed(g: any, cx: number, cy: number, r: number, ink: string, alpha: number, kind?: number): void;
export function paintSurface(g: any, w: number, h: number, m: Mat, o?: { seed?: number; feather?: number }): void;
export function paintWoodGrain(g: any, cx: number, cy: number, r: number, angle: number, ink: string, alpha: number, seed?: number): void;
export function paintLacquer(g: any, cx: number, cy: number, r: number, lacquer: number): void;
export function carvedText(g: any, text: string, x: number, y: number, ink: string, carve: string, lip: string, d: number): void;
export function carvedRing(g: any, cx: number, cy: number, rr: number, ink: string, carve: string, lip: string, width: number, d: number): void;
