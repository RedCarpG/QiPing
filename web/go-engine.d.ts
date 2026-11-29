// go-engine.js 的类型（测试用）。
import type { Game } from "./go-rules.js";
export const LEVELS: Record<"easy" | "normal" | "hard", Record<number, { sims?: number; ms?: number }>>;
export interface SearchResult {
  cell: number;
  winrate: number;
  sims: number;
  own: Float32Array;
  top: { cell: number; visits: number; winrate: number }[];
  ms: number;
  longest: number;
}
export interface Persona {
  sims: number;
  top?: number;
  power?: number;
  near?: number;
  capOne?: number;
  edge?: boolean;
  line3?: number;
  center?: number;
  escape?: number;
  capMin?: number;
  tactMargin?: number;
  miss?: { ladder?: number; atari?: number };
}
export interface Memory {
  blind: Map<string, boolean>;
  misses: { kind: string; key: number }[];
}
export const MISS_KINDS: string[];
export function newMemory(): Memory;
export function searchSpec(level: "easy" | "normal" | "hard", persona: Persona | null, size: number): { sims?: number; ms?: number; pick: "best" | "soft"; extend: boolean };
export class Search {
  constructor(
    game: Game,
    opts?: { sims?: number; ms?: number; pick?: "best" | "soft"; extend?: boolean; rng?: () => number; now?: () => number; persona?: Persona | null; memory?: Memory; safe?: number[]; ban?: number[] },
  );
  blind: Set<string> | null;
  step(sliceMs?: number): boolean;
  best: SearchResult | null;
  sims: number;
}
export class DeadStones {
  constructor(game: Game, opts?: { sims?: number; rng?: () => number });
  step(sliceMs?: number): boolean;
  best: { dead: number[]; own: Float32Array; sims: number } | null;
}
export function makeRng(seed?: number): () => number;
export function deadGroupOf(game: Game, cell: number): number[];
export function decide(game: Game, best: SearchResult | null): number;
export function deadFromOwn(game: Game, own: Float32Array): number[];
export function randomPlayer(game: Game, rng: () => number): number;
export function simplePlayer(game: Game, rng: () => number): number;
