// web/journey/rules.js 的类型。
export interface LevelRules {
  you: number;
  her: number;
  type: string;
  exact: boolean;
  exactHer: boolean;
  renjuHer: boolean;
  rocksPick: boolean;
  /** 每几手落一块石头（落石磨过是 8）。 */
  rockEvery: number;
  /** 借石：你能借几块（0 不借、1 一条线一块、LEND_ALL 不限）；她能借几块（现在总是 0）。 */
  lend: number;
  lendHer: number;
  toss: number;
  charge: number;
  shallowFine: boolean;
  wall: number;
  edge: boolean;
  grace: boolean;
  renju: boolean;
  small: boolean;
  rocks: boolean;
  mirror: boolean;
  mirrorMoves: number;
  shallow: boolean;
  first: boolean;
  firstFine: boolean;
  blind: boolean;
  roomy: number;
  /** 一盘里宽裕多几手。 */
  roomyGame: number;
  /** 题里多错几次（双子、浅算）。 */
  spare: number;
  /** 题里头一手下错不算（先手）。 */
  firstFree: boolean;
  double: number;
  doubleFree: boolean;
  undo: number;
  foresee: number;
  seed: number;
}
export const ROCK: 3;
export const CENTER: number;
export const ROCK_EVERY: number;
export const ROCK_EVERY_FINE: number;
export const SMALL_LIMIT: number;
export const ROOMY_MAX: number;
export const SMALL_RUNG: number;
export const MIRROR_MOVES: number;
export const MIRROR_FINE: number;
export const WALL_ROCKS: number;
export const GRACE_LIMIT: number;
export const GRACE_SURVIVE: number;
export const STARS: number[];
export const LEND: number;
export const LEND_ALL: number;
export function lendFor(rules: LevelRules, color: number): number;
export function lendMap(rules: LevelRules): Record<number, number> | null;
export function swapped(cells: ArrayLike<number>): Int8Array;
export function rulesOf(cards: string[], o?: { you?: number; type?: string; seed?: number; node?: string; fine?: string[]; hand?: string[]; charge?: number }): LevelRules;
export function onRing(i: number): boolean;
export function baseCells(rules: LevelRules): Int8Array;
export function rockOrder(rules: LevelRules): number[];
export function nextRock(cells: ArrayLike<number>, order: number[]): number | null;
export function whyNot(cells: ArrayLike<number>, i: number, color: number, rules: LevelRules): string | null;
export function fiveAt(cells: ArrayLike<number>, i: number, color: number, rules: LevelRules): number[] | null;
export function mirrorOf(i: number): number;
export const BLACK: 1;
export const WHITE: 2;
export const EMPTY: 0;
export const SIZE: number;
