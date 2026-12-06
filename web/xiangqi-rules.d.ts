// xiangqi-rules.js 的类型（页面直接跑 .js；测试、插件从 TypeScript 引它时用这份）。
export type Color = 0 | 1;
export const RED: 0;
export const BLACK: 1;
export const KING: 1;
export const ADVISOR: 2;
export const BISHOP: 3;
export const KNIGHT: 4;
export const ROOK: 5;
export const CANNON: 6;
export const PAWN: 7;
export const HIDDEN: 16;
export const START_FEN: string;
export function piece(color: Color, type: number): number;
export function colorOf(p: number): Color;
export function typeOf(p: number): number;
export function fileOf(s: number): number;
export function rankOf(s: number): number;
export function square(f: number, r: number): number;
export function moveOf(from: number, to: number): number;
export function fromOf(m: number): number;
export function toOf(m: number): number;
export function other(c: Color): Color;
export function ownSide(s: number, color: Color): boolean;
export const ROUGH: number[];
export const Z_LO: Int32Array;
export const Z_HI: Int32Array;
/** 游历的规则卡（只放开一方的走法；照面不算是双方的）。 */
export interface SideRules {
  legless?: boolean;
  fly?: boolean;
  advisor?: boolean;
  pawn?: boolean;
  /** 揭棋「士象自由」：翻开的仕斜走一格哪里都去、翻开的相能过河（暗子不管）。 */
  free?: boolean;
}
export interface XRules {
  noFace?: boolean;
  c: [SideRules | null, SideRules | null];
}
export function xrKey(xr: XRules | null): string;
export const BISHOP_FREE: number[][];
export const ADVISOR_ANY: number[][];
/** 开局位置上是什么兵种（揭棋的暗子按这个走）。 */
export function startRole(s: number): number;
export const ADVISOR_FREE: number[][][];
/** KNIGHT_MOVES[s]：[to, leg, …]。 */
export const KNIGHT_MOVES: number[][];
/** PAWN_MOVES[color][s]。 */
export const PAWN_MOVES: number[][][];
export const PAWN_FREE: number[][][];
export class Position {
  constructor(fen?: string);
  xr: XRules | null;
  cells: Int8Array;
  ids: Int8Array;
  kings: Int8Array;
  side: Color;
  lo: number;
  hi: number;
  variant: string;
  setFen(fen: string): void;
  fen(): string;
  key(): string;
  copy(): Position;
  roleAt(s: number): number;
  /** 揭棋：暗子走了翻开；不知道真身份的（公开局面）用 reveal。 */
  make(m: number, reveal?: number): number;
  unmake(m: number): void;
  makeNull(): void;
  unmakeNull(): void;
  generate(out: number[] | Int32Array, capturesOnly?: boolean, color?: Color): number;
  attacked(s: number, by: Color): boolean;
  kingsFacing(): boolean;
  inCheck(color?: Color): boolean;
  /** 走了 m 以后（已经 make 过）color 的将会不会被将。 */
  checkedAfter(m: number, color: Color, wasInCheck: boolean): boolean;
  /** 走了 m 以后（已经 make 过）轮到的一方被将了吗。 */
  givesCheckAfter(m: number): boolean;
  safe(m: number): boolean;
  legalMoves(capturesOnly?: boolean): number[];
  material(color: Color): number[];
}
export function perft(pos: Position, depth: number): number;
export type WhyKey =
  | "notYours" | "notYourTurn" | "own" | "kingPalace" | "kingStep" | "advisorPalace" | "advisorStep" | "bishopRiver" | "bishopShape" | "bishopEye"
  | "knightShape" | "knightLeg" | "rookLine" | "rookBlocked" | "cannonLine" | "cannonBlocked" | "cannonScreen" | "pawnBack" | "pawnRiver" | "pawnStep"
  | "check" | "facing" | "inCheck" | "perpetualCheck" | "perpetualChase" | "over" | "cant";
export const WHY: Record<WhyKey, string>;
export function nameOf(p: number): string;
export function faceOf(p: number): string;
export type Handicap = "none" | "first" | "knight" | "knights" | "rook" | "rookKnight";
export const HANDICAPS: Handicap[];
export const HANDICAP_NAMES: Record<Handicap, string>;
export function handicapFen(kind: Handicap, giver: Color): string;
export type Reason = "mate" | "stalemate" | "resign" | "rule60" | "repetition" | "agreed" | "material";
export const REASONS: Record<Reason, string>;
export interface Result {
  winner: Color | null;
  reason: Reason;
}
export function chasedBy(pos: Position, mover: Color): Set<number>;
export class Game {
  constructor(opts?: { fen?: string; xr?: XRules | null });
  startFen: string;
  pos: Position;
  moves: number[];
  captures: number[];
  checks: boolean[];
  chases: number[][];
  keys: string[];
  quiet: number[];
  result: Result | null;
  readonly turn: Color;
  readonly over: boolean;
  readonly round: number;
  repetition(m: number): { ban: "perpetualCheck" | "perpetualChase" } | { draw: true } | null;
  whyNot(from: number, to: number): { key: WhyKey; text: string } | null;
  legalMoves(): number[];
  targets(from: number): number[];
  play(m: number): boolean;
  undo(n?: number): number;
  resign(color: Color): void;
  agreeDraw(): void;
  roundsToRule60(): number;
  evaluate(): Result | null;
}
export function iccs(m: number): string;
export function parseIccs(text: string): number;
export interface Position {
  /** 改了 cells、side 以后重算哈希。 */
  rehash(): void;
}
