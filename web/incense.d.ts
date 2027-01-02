// incense.js 的类型（测试从 TypeScript 引它时用这份）。
export function incenseTicks(perSec: number): number[];
export function incenseSize(s: number): { w: number; h: number };
export function incenseSpot(o: { W: number; H: number; board: { x: number; y: number; s: number }; bottom?: number }): { type: "incense"; x: number; y: number; w: number; h: number } | null;
export function incenseBed(p: { w: number; h: number }): { frame: number; x0: number; y0: number; x1: number; y1: number; cx: number; top: number; bottom: number; round: number };
export function burnY(bed: { top: number; bottom: number }, leftMs: number, perMs: number): number;
export function incenseAlbedo(g: CanvasRenderingContext2D, p: { x: number; y: number; w: number; h: number; seed?: number }, tone?: "lit" | "light" | "dark"): void;
export function warmIncense(p: { x: number; y: number; w: number; h: number; seed?: number }, tone: "lit" | "light" | "dark"): void;
export function incenseShade2d(g: CanvasRenderingContext2D, p: { x: number; y: number; w: number; h: number; seed?: number }, dark?: boolean): void;
export function incenseRelief(hg: any, mg: any, e: any, p: { x: number; y: number; w: number; h: number; seed?: number }): void;
export function stickWidth(p: { w: number }): number;
export function stickShape(p: { w: number; h: number; seed?: number }): { sw: number; L: number; x(y: number): number; w(y: number): number };
export function incenseSvg(p: { w: number; h: number; seed?: number }, perSec: number): string;
export function incenseUpdate(svg: SVGSVGElement, p: { w: number; h: number; seed?: number }, st: { left: number; per: number; on: boolean; red: boolean }): void;
export function incenseLabel(st: { left: number; per: number; on: boolean }): string;
