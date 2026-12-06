// marks.js 的类型（测试从 TypeScript 引它时用这份）。
export type MarkColors = { cursor: string; cursorGlow: string; hint: string; hintGlow: string; mark: string };
export const MARK: {
  dot: number; minDot: number; ring: number; ringOn: number; line: number; minLine: number; dash: number[]; minDash: number[];
  from: number; minFrom: number; pickDot: number; minPickDot: number; cursor: number; cursorArm: number; minCursorLine: number; cursorLine: number;
  strike: number; strikeFrom: number; strikeTo: number; minStrike: number; cross: number; crossLine: number; minCrossLine: number;
  badge: number; minBadge: number; badgeAt: number;
  arrow: number; minArrow: number; arrowHead: number; minArrowHead: number; arrowFrom: number; arrowFromShort: number; arrowShort: number;
};
export const SHOULD_ALPHA: number;
export const STRUCK_ALPHA: number;
export const PENDING_ALPHA: number;
export function markColors(v: (name: string, fallback: string) => string): MarkColors;
export function dashOf(step: number): number[];
export function shouldGeometry(step: number): { ring: number; line: number; dash: number[]; badge: number; dx: number; dy: number; font: number };
export function drawBadge(g: unknown, x: number, y: number, step: number, n: number, color: string, on: string, font: string): void;
export function drawShould(g: unknown, o: { x: number; y: number; step: number; n: number; count: number; hint: string; on: string; font: string }): void;
export const LINE_STEP: {
  alpha: number; ring: number; ringXq: number; line: number; minLine: number; num: number; minNum: number; numDone: number; minNumDone: number;
  badge: number; minBadge: number; doneAlpha: number; onBlack: string; onWhite: string;
};
export function contrast(a: string, b: string): number;
export function inkOn(bg: string, light?: string, dark?: string): string;
export function drawLineStep(g: unknown, o: { x: number; y: number; step: number; n: number; count: number; cur: boolean; hint: string; font: string; stone?: number; xq?: boolean }): void;
export function drawLineBadge(g: unknown, x: number, y: number, step: number, n: number, cur: boolean, hint: string, font: string): void;
export function drawArrow(g: unknown, from: [number, number], to: [number, number], step: number, color: string, onStone: boolean): void;
export function drawHint(g: unknown, o: { x: number; y: number; step: number; C: MarkColors; onStone?: boolean; n?: number; count?: number; on?: string; font?: string }): void;
export function drawHintMoves(g: unknown, moves: { from: [number, number]; to: [number, number]; onStone: boolean }[], step: number, C: MarkColors, on: string, font: string): void;
export function drawLast(g: unknown, x: number, y: number, step: number, C: MarkColors): void;
export function drawLastRing(g: unknown, x: number, y: number, step: number, C: MarkColors): void;
export function drawFrom(g: unknown, x: number, y: number, step: number, color: string): void;
export function drawPicked(g: unknown, x: number, y: number, step: number, C: MarkColors, empty: boolean): void;
export function drawPending(g: unknown, x: number, y: number, step: number, C: MarkColors): void;
export function drawCursor(g: unknown, x: number, y: number, step: number, C: MarkColors): void;
export function drawStrike(g: unknown, x: number, y: number, step: number, C: MarkColors): void;
export function drawFlash(g: unknown, x: number, y: number, step: number, C: MarkColors, alpha?: number): void;
export function drawPath(g: unknown, pts: [number, number][], step: number, C: MarkColors): void;
