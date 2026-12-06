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
/** 斜着：圆面沿 tilt 的方向压扁一点，绕 (x, y) 变换 g（调用的人自己 save / restore）；null 不动。 */
export function tiltAt(g: any, x: number, y: number, tilt: [number, number] | null): void;
/** 拍到盘面那一下接触影变深：子底下再垫一层落着的影子，浓度 press（0 … 1）。 */
export function drawPress(g: any, x: number, y: number, r: number, color: string, press: number, rest?: { soft?: number; drop?: number }): void;
