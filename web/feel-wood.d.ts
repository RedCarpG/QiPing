// feel-wood.js 的类型（测试从 TypeScript 引它时用这份）。
export const WOODS: readonly ["elm", "rosewood", "kaya", "jujube"];
export const PROP_WOOD: "jujube";
export function woodOf(theme: { table: string; tableWood?: string; slabWood?: string }, what: "table" | "slab"): string;
export function woodStats(): { loadMs: number; paintMs: number; surfaces: number; state: "idle" | "loading" | "ready" | "failed" };
export function woodReady(): boolean;
export function loadWoods(base?: string): Promise<boolean>;
type Surface = { w: number; h: number; res: number; alb: CanvasImageSource; hgt: CanvasImageSource; gls: CanvasImageSource };
type Theme = { table: string; tableGrain: string; slab: string; slabGrain: string; slabHi?: string; slabKind: string; tableWood?: string; slabWood?: string };
export function woodTable(W: number, H: number, res: number, theme: Theme, hand?: { x: number; y: number } | null): Surface | null;
export function woodSlab(w: number, h: number, res: number, theme: Theme): Surface | null;
export function woodBowlAlbedo(g: CanvasRenderingContext2D, x: number, y: number, r: number, seed?: number): boolean;
export function woodBowlRelief(hg: CanvasRenderingContext2D, mg: CanvasRenderingContext2D, e: { hmax: number }, x: number, y: number, r: number, seed?: number): boolean;
export function woodBoxAlbedo(g: CanvasRenderingContext2D, x0: number, y0: number, w: number, h: number, inset: number, round: number): boolean;
export function woodBoxRelief(hg: CanvasRenderingContext2D, mg: CanvasRenderingContext2D, e: { hmax: number }, x0: number, y0: number, w: number, h: number, inset: number, round: number): boolean;
export function woodSurface2d(g: CanvasRenderingContext2D, w: number, h: number, m: { surface: string; fiberInk?: string }): boolean;
