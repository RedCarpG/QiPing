// coord-label.js 的类型（测试从 TypeScript 引它时用这份）。
export const COORD_MIN_PX: number;
export function coordPx(step: number, ratio?: number, max?: number): number;
export function coordBand(fs: number, chars?: number): number;
export function coordStride(step: number, need: number): number;
export function coordIndices(n: number, k?: number): number[];
export function coordMargin(px: number, span: number, band: number, stone: number): number;
export function coordsQuiet(): boolean;
export function setCoordsQuiet(on: boolean): void;
