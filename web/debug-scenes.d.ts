// debug-scenes.js 的类型（页面直接跑 .js；测试从 TypeScript 引它时用这份）。
export type SceneGame = "gomoku" | "xiangqi" | "go";
export type SceneEffect = "five" | "check" | "capture" | "flip" | "block" | "good" | "end" | "drop";
export type SceneEnd = { youResigned?: boolean; herResigned?: boolean; agreed?: boolean };
export interface Scene {
  name: string;
  game: SceneGame;
  group: string;
  label: string;
  setup: { moves: number[]; opts?: Record<string, unknown> };
  pre?: number;
  next: "you" | "her";
  move?: number;
  reply?: number;
  end?: SceneEnd;
  effect: SceneEffect;
  say: string;
}
export interface SceneApi {
  setup(moves: number[], opts: Record<string, unknown>): void;
  hush(): void;
  xqTry(from: number, to: number): void;
  goTry(cell: number): void;
  tryCell(cell: number): void;
  her(move: number, o?: { think?: number; hush?: boolean }): void;
  end(o: SceneEnd): void;
}
export const at15: (n: string) => number;
export const xqSq: (t: string) => number;
export const xq: (t: string) => number;
export const g9: (x: number, y: number) => number;
export const SCENES: Scene[];
export const REPLAYS: [string, [string, string][]][];
export function sceneOf(name: string): Scene | null;
export function replay(s: Scene): { ok: boolean; over: boolean; next: "you" | "her" | null; text: string; legal: boolean; did: string[] };
export const sayOf: (s: Scene) => string;
export function setScene(s: Scene, api: SceneApi): void;
export function actScene(s: Scene, api: SceneApi): void;
