// feel-drift.js 的类型（平时的环境粒子）。
export const DRIFT: Readonly<{ max: number; fps: number; rain: number; roam: number[]; period: number[]; glint: number[]; size: number[] }>;
export type Home = { x: number; y: number; b: number };
export type Mote = { hx: number; hy: number; b: number; ax: number; ay: number; w1: number; w2: number; p1: number; p2: number; tw: number; tp: number; r: number; z: number };
export type Streak = { x0: number; y0: number; b: number; ux: number; uy: number; run: number; span: number; ph: number; jerk: number; jf: number; len: number; w: number };
export function rng(seed: number): () => number;
export function homesOf(bright: (x: number, y: number) => number, W: number, H: number, n?: number, seed?: number, tries?: number): Home[];
export function driftMotes(homes: Home[], seed?: number, k?: number): Mote[];
export function driftAt(m: Mote, T: number): { x: number; y: number; a: number };
export function rainStreaks(homes: Home[], dir: number[], seed?: number, k?: number): Streak[];
export function streakAt(s: Streak, T: number): { x: number; y: number; len: number; a: number };

/** 窗外的树影摇（光照层 L3）。 */
export const SWAY: Readonly<{
  fps: number;
  weather: Readonly<Record<string, Readonly<{ amp: number; speed: number }>>>;
  wind: Readonly<{ calm: number; max: number; at: number }>;
  period: number;
  gust: Readonly<{ period: number; gain: number }>;
}>;
export type Sway = { amp: number; speed: number };
export const GALE: number;
export function windOf(v: unknown): number | null;
export function swayOf(weather: string, wind?: number | boolean | null): Sway;
export const SWAY_HARM: readonly number[];
export function swayAt(sw: Sway, t: number): { x: number; y: number; ph: number[] };
export function swayMax(sw: Sway): number;

/** 窗上的雨滴往下滑（光照层 L3 的后一半）。 */
/** 窗上的「往下」投在桌上的方向（单位向量；窗影上下倒过来，朝窗那边）。 */
export const GLASS_DOWN: readonly [number, number];
export const RAIN_SLIDE: Readonly<{
  n: Readonly<{ rain: number; storm: number }>;
  cycle: readonly [number, number];
  move: readonly [number, number];
  dist: readonly [number, number];
  r: readonly [number, number];
  fadeIn: number;
  fadeOut: number;
  down: readonly [number, number];
}>;
export function slidesOf(weather: string): number;
export type RainSlide = { seed: number; cycle: number; ph: number };
export function rainSlides(n: number, seed?: number): RainSlide[];
export function slideAt(s: RainSlide, T: number, spots: { x: number; y: number }[]): { x: number; y: number; x0: number; y0: number; r: number; a: number; k: number } | null;
