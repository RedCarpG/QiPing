// xiangqi-tactics.js 的类型。
import type { Color, Position } from "./xiangqi-rules.js";
export const WORTH: number[];
export const MAJOR: number;
export function worth(pos: Position, s: number): number;
export function capturesTo(pos: Position, s: number, by: Color): number[];
export function guarded(pos: Position, s: number): boolean;
export function see(pos: Position, m: number): number;
export function bestCapture(pos: Position): { gain: number; move: number };
export function mateInOne(pos: Position): number;
export function mateThreat(pos: Position): number;
export function chasedSquares(pos: Position, mover: Color): number[];
export function newChases(pos: Position, m: number): number[];
export function discoverGain(pos: Position, m: number): { gain: number; target: number } | null;
export function emptyCannon(pos: Position, color: Color): number;
export type MateShape = "knightCannon" | "doubleCannon" | "smother" | "trough" | "double";
export function mateShape(pos: Position): MateShape | null;
export type MoveLabel =
  | "mate" | "check" | "evade" | "discover" | "capture" | "trade" | "fork" | "chase" | "threat" | "escape" | "protect"
  | "center" | "rookOut" | "knightOut" | "cross" | "quiet";
export const LABELS: MoveLabel[];
export function describeMove(pos: Position, m: number): { labels: MoveLabel[]; captured: number; targets: number[]; shape: MateShape | null; see: number };
export type ThreatKind = "check" | "mateThreat" | "chase" | "emptyCannon" | "discover" | "fork";
export interface Threat {
  kind: ThreatKind;
  by: Color;
  at: number[];
  move?: number;
}
export function threatsOf(pos: Position): Threat[];
