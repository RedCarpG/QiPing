// web/journey/go-rules.js 的类型。
export interface GoRules {
  you: number;
  her: number;
  type: string;
  undo: number;
  twice: number;
  komiBonus: number;
  corner: boolean;
  cornerStar: boolean;
  zone: boolean;
  zoneMoves: number;
  edge: boolean;
  edgeMoves: number;
  caps: boolean;
  peek: number;
  tries: number;
  small: boolean;
  stone: boolean;
  fastMs: number;
  seed: number;
}
export const KOMI_BONUS: number;
export const KOMI_FINE: number;
export const ZONE_FINE: number;
export const EDGE_ALWAYS: number;
export const ZONE_MOVES: number;
export const EDGE_MOVES: number;
export const TWICE_FROM: number;
export const FAST_MS: number;
export function goRulesOf(cards: string[], o?: { you?: number; type?: string; seed?: number; node?: string; fresh?: boolean; fine?: string[] }): GoRules;
export function sizeOf(spec: { size?: number }, rules: GoRules): number;
export function zoneOf(n: number, seed: number): number[];
export function edgeOf(n: number): number[];
export function startOf(spec: unknown, rules: GoRules): { size: number; black: number[]; white: number[]; turn: number; ko: number | null; komi: number };
export function herBan(rules: GoRules, n: number, moves: number): number[];
export const BLACK: 1;
export const WHITE: 2;
