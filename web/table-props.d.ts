// table-props.js 的类型（测试从 TypeScript 引它时用这份）。
export const SLIP_N: number;
export function slipsSize(u: number, n?: number): { w: number; h: number; ws: number; gap: number; roll: number };
export function tablePropBox(p: any): { x0: number; y0: number; x1: number; y1: number } | null;
export function tablePropKey(p: any): string;
export function tablePropAlbedo(g: CanvasRenderingContext2D, p: any, tone?: "lit" | "light" | "dark"): void;
export function tablePropRelief(hg: CanvasRenderingContext2D, mg: CanvasRenderingContext2D, e: any, p: any): void;
