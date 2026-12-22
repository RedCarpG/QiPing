export interface Stone {
  id: string;
  ch: string;
  name: string;
  text: string;
  rare?: boolean;
}
export const BAG_MAX: number;
export const BAG_HAND: number;
export const BAG_SWAPS: number;
export const GROW_RUN: number;
export const GROW_ADD: number;
export const STONES: Stone[];
export function stoneById(id: string): Stone | null;
export const SPECIAL_STONES: string[];
export const START_BAG: string[];
export const STONE_COPIES: number;
export function swapIn(bag: string[], id: string, n?: number): string[];
export function bagFor(bag: string[], total?: number): string[];
export function shuffleBag<T>(list: T[], r: () => number): T[];
export function rng(seed: number): () => number;
