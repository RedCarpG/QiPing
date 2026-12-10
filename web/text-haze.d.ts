// text-haze.js 的类型（测试从 TypeScript 引它时用这份）。
export type HazeBlob = { cx: number; cy: number; a: number; b: number; solid: number; peak: number };
export function hazeSeed(str: string): number;
export function hazeRand(seed: number): () => number;
export function hazeBlobs(r: { x0: number; y0: number; x1: number; y1: number }, seed: number): HazeBlob[];
export function blobsBox(blobs: { cx: number; cy: number; a: number; b: number }[]): { x0: number; y0: number; x1: number; y1: number };
export function hazeMask(blobs: HazeBlob[], l: number, t: number): string;
