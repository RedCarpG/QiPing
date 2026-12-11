// cine-look.js 的类型（测试从 TypeScript 引它时用这份）。
export const BANDS: { readonly day: readonly [number, number]; readonly dusk: readonly [number, number] };
export function bandOf(h: number): "day" | "dusk" | "night";
export function msToNextBand(d: Date): number;
export function leafTexture(doc: Document): string;
export type Look = { place(board: { x: number; y: number; w: number; h: number }, lit: boolean): void; band(): string; dispose(): void };
export function createLook(o: { card: HTMLElement; wrap: HTMLElement; after: HTMLElement; now?: () => Date; timer?: (f: () => void, ms: number) => unknown; clear?: (id: unknown) => void; doc?: Document }): Look;
