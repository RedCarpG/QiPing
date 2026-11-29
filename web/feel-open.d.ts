// feel-open.js 的类型。
export const OPEN_MS: number;
export const OPEN_LESS_MS: number;
export const QING_IN: number;
export const QING_PEAK: number;
export function qingAt(p: number): { alpha: number; scale: number; blur: number };
export function lessAt(p: number): { veil: number; qing: number };
export function createOpening(o: {
  host: HTMLElement;
  motion: () => string;
  dark: () => boolean;
  paper: () => string;
  glOk?: (gl: WebGLRenderingContext) => boolean;
}): { play(onDone?: () => void): "mist" | "less" | null; finish(): void; live(): boolean; mode(): "mist" | "less" | null };
