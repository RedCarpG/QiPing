// feel-light.js 的类型（测试从 TypeScript 引它时用这份）。
export const LIGHT: Readonly<{ dx: number; dy: number; grow: number; spread: number; fade: number; gain: number; core: number }>;
export const HEIGHT: Readonly<{ rest: number; lift: number; carry: number; arc: number; select: number; hover: number; drop: number; key: number }>;
export function liftScale(h: number): number;
export function setSceneLight(fn: ((x: number, y: number) => [number, number] | null) | null): void;
export function shadowDirAt(x: number, y: number): [number, number] | null;
export function shadowOf(r: number, h: number, o?: { soft?: number; drop?: number; dir?: [number, number] | null }): { dx: number; dy: number; R: number; inner: number; alpha: number; contact: number };
export function clearOf(color: string): string;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function drawShadow(g: any, x: number, y: number, r: number, h: number, color: string, o?: { alpha?: number; soft?: number; drop?: number; contact?: number }): void;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function drawRim(g: any, x: number, y: number, r: number, h: number, color: string, alpha?: number): void;
