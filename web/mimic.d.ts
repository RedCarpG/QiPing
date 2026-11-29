// mimic.js 的类型（插件、测试从 TypeScript 引它时用这份）。
import type { Position } from "./xiangqi-rules.js";

export type MimicGame = "gomoku" | "xiangqi" | "go";
export type Feats = Record<string, string>;
export interface Profile {
  game: MimicGame;
  games: number;
  f: Record<string, Record<string, number>>;
}
export interface PastForMimic {
  you: string;
  moves: number[];
  size?: number;
  fen?: string;
  handicap?: number;
}
export const DELTA: Record<MimicGame, number>;
export const RATE: number[];
export const MIN_GAMES: number;
export const MIN_MOVES: number;
export const KEEP: number;
export function gomokuFeatures(cells: ArrayLike<number>, color: number, i: number, nth: number): Feats;
export function xiangqiFeatures(pos: Position, move: number, nth: number): Feats;
export function goPoint(n: number, cell: number): string;
export function goFeatures(cells: ArrayLike<number>, n: number, color: number, cell: number, nth: number): Feats;
export function yourFeatures(game: MimicGame, g: PastForMimic): Feats[];
export function profileOf(game: MimicGame, games: PastForMimic[]): Profile | null;
export function likeness(profile: Profile | null, feats: Feats): number;
export function pickLike<M>(o: {
  cands: { move: M; score: number }[];
  engine: M;
  delta: number;
  profile: Profile | null;
  featsOf: (m: M) => Feats;
  decisive?: (top: number) => boolean;
}): { move: M; mimic: boolean };
export function describe(profile: Profile | null): string[];
