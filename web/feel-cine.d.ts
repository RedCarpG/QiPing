// feel-cine.js 的类型（测试从 TypeScript 引它时用这份）。
export const CINE: { readonly hold: number; readonly bars: number; readonly push: number; readonly fade: number; readonly end: { readonly in: number; readonly stay: number; readonly out: number }; readonly open: { readonly stay: number; readonly out: number } };
export const CINE_REHEARSE: { readonly ms: number; readonly frames: number; readonly push: number; readonly fade: number; readonly bar: number };
export const CINE_END_DUR: number;
export const CINE_OPEN_DUR: number;
export const CINE_ANIM: string;
export function cineK(kind: "end" | "open", t: number): number;
export function cineAt(kind: "end" | "open", t: number, motion: string): { bars: number; push: number; fade: number };
export function holdOf(scene: string, motion: string): number;
export type Cine = { at(kind: "end" | "open", t: number, motion: string): void; reset(): void; open(motion: string, onDone?: () => void): void; rehearse(motion: string, onDone?: () => void): boolean; warm(): boolean; live(): boolean; finish(): void };
export function createCine(o: { card: HTMLElement; wrap: HTMLElement; board: HTMLElement; now?: () => number; raf?: (f: FrameRequestCallback) => number; caf?: (id: number) => void; doc?: Document }): Cine;
