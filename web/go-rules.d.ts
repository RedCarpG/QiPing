// go-rules.js 的类型（页面直接跑 .js；测试从 TypeScript 引它时用这份）。
export const EMPTY: 0;
export const BLACK: 1;
export const WHITE: 2;
export const EDGE: 3;
export const PASS: -1;
export const SIZES: number[];
export const SMALL_SIZE: 7;
export const COLS: string;
export const KOMI: number;
export const HANDICAP_KOMI: number;
export const MAX_HANDICAP: Record<number, number>;
export function opp(c: number): number;
export class Board {
  constructor(n: number);
  n: number;
  W: number;
  len: number;
  dirs: number[];
  diag: number[];
  c: Uint8Array;
  head: Int16Array;
  nxt: Int16Array;
  libs: Int16Array;
  sz: Int16Array;
  empt: Int16Array;
  ne: number;
  ko: number;
  last: number;
  last2: number;
  caps: number[];
  copyFrom(o: Board): this;
  clone(): Board;
  pt(cell: number): number;
  cell(p: number): number;
  key(): number;
  legal(p: number, color: number): boolean;
  play(p: number, color: number): number;
  place(p: number, color: number): void;
  liberties(h: number, max?: number, out?: number[] | null): number;
  stones(h: number): number[];
  isEye(p: number, color: number): boolean;
  area(): AreaResult;
}
export interface AreaResult {
  black: number;
  white: number;
  dame: number;
  owner: Uint8Array;
}
export function areaOf(board: Board, dead: Iterable<number> | null): AreaResult;
export function coordName(cell: number, n: number): string;
export function cellOf(name: string, n: number): number | null;
export function starPoints(n: number): number[];
export function handicapPoints(n: number, k: number): number[];
export const ILLEGAL_TEXT: Record<"occupied" | "ko" | "superko" | "suicide" | "over", string>;
export type Illegal = keyof typeof ILLEGAL_TEXT;
export interface GoMove {
  cell: number;
  color: number;
  captured: number[];
}
export interface Score {
  black: number;
  white: number;
  dame: number;
  komi: number;
  bonus: number;
  margin: number;
  winner: number;
  owner: Uint8Array;
  need: number;
}
/** 摆好的局面：格子号或者「E5」这种坐标。 */
export interface Setup {
  black?: (number | string)[];
  white?: (number | string)[];
  turn?: number;
  ko?: number | string | null;
  captures?: [number, number];
}
export class Game {
  constructor(opts?: { size?: number; handicap?: number; komi?: number; setup?: Setup });
  setup: { black: number[]; white: number[]; turn: number; ko: number | null; captures: [number, number] } | null;
  size: number;
  handicap: number;
  komi: number;
  bonus: number;
  stonesAtStart: number[];
  board: Board;
  moves: GoMove[];
  turn: number;
  passes: number;
  over: boolean;
  seen: Set<number>;
  keys: number[];
  readonly n: number;
  readonly cells: Int8Array;
  readonly captures: [number, number];
  readonly koCell: number | null;
  reset(): this;
  whyIllegal(cell: number, color?: number): Illegal | null;
  legal(cell: number, color?: number): boolean;
  play(cell: number): boolean;
  undo(): boolean;
  score(dead?: Iterable<number>): Score;
}
export function marginText(points: number): string;
