// rungs.js 的类型（测试从 TypeScript 引它时用这份）。
import type { Level, Persona } from "./gomoku-ai.js";
import type { Persona as XqPersona } from "./xiangqi-engine.js";
import type { Persona as GoPersona } from "./go-engine.js";
export interface Rung {
  id: string;
  level?: Level;
  persona?: Persona & XqPersona & Partial<GoPersona>;
  rating: number;
  sigma: number;
}
export const GOMOKU: Rung[];
export const GOMOKU_QUALITY: { beta: number[]; sigmaQ30: number; clamp: [number, number] };
export const XIANGQI: Rung[];
export const XIANGQI_QUALITY: { beta: number[]; sigmaQ30: number; clamp: [number, number] } | null;
export const GOMOKU_DEEP_QUALITY: { beta: number[]; sigmaQ30: number; clamp: [number, number] };
export const XIANGQI_DEEP_QUALITY: { beta: number[]; sigmaQ30: number; clamp: [number, number] };
export const GO: Rung[];
export const GO_QUALITY: { beta: number[]; sigmaQ30: number; clamp: [number, number] };
export const LADDERS: { gomoku: Rung[]; xiangqi: Rung[]; go: Rung[] };
export function rungSearch(rung: Rung): { level: Level; persona: (Persona & XqPersona) | null };
export const ADAPTIVE_SAFE: Record<string, boolean>;
export function adaptiveSearch(rung: Rung): { level: Level; persona: (Persona & XqPersona) | null; safeLevel: boolean };
export function findRung(game: string, id: string): Rung | null;
