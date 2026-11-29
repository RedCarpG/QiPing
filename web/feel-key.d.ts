// feel-key.js 的类型（测试从 TypeScript 引它时用这份）。
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Hand } from "./feel-hand.js";
export interface KeyHand extends Hand {
  grid?(): string;
  check?(): string;
}
export function drawDot(g: any, x: number, y: number, step: number, ink: string, under: string, a?: number): void;
export function keyDrop(A: Hand, o: { cell: number; color: number; by?: string; line: number[]; lineBy?: string }): boolean;
export function checkMove(A: KeyHand, o: { from: number; to: number; piece: number; king: number; check: { kind: string; from: number; screen?: number; mover: boolean } | null; h0?: number; cap?: any; mark?: boolean }): boolean;
export function drawBloom(g: any, x: number, y: number, step: number, color: string, a: number, r: number): void;
export function blockFocus(A: Hand, o: { keys?: number[]; points?: number[]; mine?: { cell: number; v: number } | null; onPieces?: boolean }): { end(): void; live(): boolean } | null;
export function drawRing(g: any, x: number, y: number, step: number, color: string, p: number, a?: number): void;
export function drawGoodText(g: any, x: number, y: number, step: number, colors: Record<string, string>, o?: { s?: number; a?: number; up?: number }): void;
export function drawGood(g: any, x: number, y: number, step: number, colors: Record<string, string>): void;
export function goodMark(A: Hand, o: { cell: number; at?: number }): boolean;
