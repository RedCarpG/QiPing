// feel-smoke.js 的类型。
/* eslint-disable @typescript-eslint/no-explicit-any */
export const SMOKE_MODES: Readonly<{ ring: 0; rise: 1; band: 2; trail: 3; ground: 4; streak: 5 }>;
type Rgb = string | number[];
export function drawSmoke(
  g: any,
  W: number,
  H: number,
  o: { mode: "ring" | "rise" | "band" | "trail" | "ground" | "streak"; t: number; k?: number[]; color: Rgb; lit?: Rgb; from?: number[]; to?: number[]; width?: number; alpha: number; cx: number; cy: number; seed?: number },
): boolean;
/** 闲着时先编烟的着色器：回 true 表示好了（或没有 WebGL）。不等。 */
export function prepareSmoke(): boolean;
export function smokeReady(): boolean;
