// web/journey/xq-rules.js 的类型。
import type { SideRules, XRules } from "../xiangqi-rules.js";
export interface XqRules {
  you: number;
  her: number;
  type: "puzzle" | "game";
  mine: Required<SideRules>;
  noFace: boolean;
  undo: number;
  warn: number;
  think: boolean;
  sentry: boolean;
  two: boolean;
  rook: boolean;
  jqHers: boolean;
  jqFree: boolean;
  jqDark: boolean;
  seed: number;
}
export function xqRulesOf(cards: string[], o?: { you?: number; type?: string; seed?: number; node?: string }): XqRules;
export function xrOf(rules: XqRules): XRules | null;
export function withExtraRook(cells: ArrayLike<number>, her: number, seed: number, fair?: (cells: Int8Array) => 0 | 1 | 2, only?: number[] | null): Int8Array;
export function sentryOf(cells: ArrayLike<number>, you: number, seed: number): number;
export const RED: 0;
export const BLACK: 1;
