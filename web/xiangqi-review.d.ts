// xiangqi-review.js 的类型。
import type { Color, Position } from "./xiangqi-rules.js";
import type { MateShape } from "./xiangqi-tactics.js";
export type XqPointKind = "bad" | "good" | "mate" | "check" | "take" | "sac";
export const XQ_POINT_KINDS: XqPointKind[];
export const XQ_MAX_POINTS: number;
export const XQ_BAD: number;
export const XQ_GOOD: number;
export interface XqPoint {
  turn: number;
  kind: XqPointKind;
  weight: number;
}
export function positionAt(startFen: string, moves: number[], k: number): Position;
export function xqTurningPoints(o: { startFen: string; moves: number[]; scores: (number | null)[]; losses: (number | null)[]; you: Color }): XqPoint[];
export function mateReplay(o: { startFen: string; moves: number[]; scores?: (number | null)[]; you?: Color }): { from: number; to: number; shape: MateShape | null; winner: Color } | null;
export function lineStepAt(pos: Position, line: number[], k: number): { cells: Int8Array | number[]; marks: { s: number; n: number; cur: boolean; gone: boolean }[]; from: number; moves: number[] };
export function lineGhosts(pos: Position, line: number[]): { cells: Int8Array | number[]; ghosts: { s: number; n: number }[]; moves: number[] };
export function lineText(pos: Position, line: number[]): string[];
export function shapeName(shape: MateShape | null | undefined): string;
export function xqPointLabel(o: { turn: number; text: string; by: "you" | "her"; kind: XqPointKind; loss?: number | null; score?: number | null; captured?: number; capName?: string; why?: string; mate?: number }): string;
export function dotClass(kind: string): "bad" | "good" | "near";
export function xqPlyLine(o: { turn: number; text: string; by: "you" | "her"; labels: string[]; capName?: string; loss: number | null; grade: string; mate: number }): string;

/** 亏了多少，按子力说（「亏了差不多一个马（炮）」）。 */
export function lossWords(loss: number): string;
