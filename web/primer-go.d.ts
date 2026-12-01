// primer-go.js 的类型。
import type { GoPuzzle } from "./primer-go-bank.js";
import type { Game } from "./go-rules.js";
export const N: 9;
export function cell(name: string): number;
export function cellName(c: number): string;
export function colorName(c: number): string;
export function gameOf(p: GoPuzzle): Game;
export function youOf(p: GoPuzzle): number;
export function focusOf(p: GoPuzzle): number[] | null;
export function groupOf(g: Game, c: number): { color: number; stones: number[]; libs: number[] };
export function aliveAt(g: Game, c: number): boolean;
export function escaped(g: Game, c: number): boolean;
export function lifeAfter(p: GoPuzzle, g: Game): { status: string; moves: { cell: number; status: string }[]; best: number[] };
export function lifeReply(p: GoPuzzle, g: Game): number;
export interface GoMoveResult { ok: boolean; done?: boolean; why?: string; illegal?: boolean; key?: string; reply?: number; outside?: boolean }
export interface GoPickResult { toggled?: boolean; ok?: boolean; done?: boolean; why?: string; at?: number; extra?: number[]; lack?: number[]; outside?: boolean }
export class Puzzle {
  constructor(p: GoPuzzle);
  p: GoPuzzle;
  you: number;
  game: Game;
  played: number[];
  replies: number[];
  picked: number[];
  done: boolean;
  readonly cells: Int8Array;
  readonly steps: number;
  reset(): void;
  yourMoves(): number;
  move(c: number): GoMoveResult;
  pick(c: number): GoPickResult;
  submit(): GoPickResult;
  choose(i: number): { ok: boolean; done?: boolean; why?: string };
}
export function answerOf(p: GoPuzzle): number[] | number | null;
export function valueOf(p: GoPuzzle, g?: Game): unknown;
export function resultText(margin: number): string;
export function hintOf(p: GoPuzzle, level: number): { text?: string; mark?: number[]; area?: number[]; demo?: number[]; points?: number[]; choose?: number };
export function demoOf(p: GoPuzzle): { demo?: number[]; points?: number[]; choose?: number; count?: boolean };
export function isCountChoice(p: GoPuzzle): boolean;
export function countLabels(p: GoPuzzle): { cells: Int8Array; numbers: { s: number; n: number }[]; tint: Float32Array };
export function countFrames(p: GoPuzzle): { cells: Int8Array; owner: Int8Array | null; numbers: { s: number; n: number }[]; say: string | null; hold: number }[];
export function demoFrames(p: GoPuzzle): { cells: Int8Array; numbers: { s: number; n: number }[]; links?: { from: number; to: number }[] }[];
export function replay(p: GoPuzzle, trace: { moves?: number[]; picks?: number[]; choose?: number }): boolean;
export function solutions(p: GoPuzzle): number[];
export function firstMoves(p: GoPuzzle): number[];
export function autoDemo(p: GoPuzzle, prefer?: string[]): { demo: string[]; done: boolean };
export function checkPuzzle(p: GoPuzzle): string[];
export function checkBank(): { problems: string[]; count: number };
export const BLACK: 1;
export const WHITE: 2;
export const PASS: -1;
