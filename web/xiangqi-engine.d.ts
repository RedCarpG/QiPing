// xiangqi-engine.js 的类型。
import type { Game, Position } from "./xiangqi-rules.js";
export type Level = "easy" | "normal" | "hard";
export const LEVELS: Level[];
export const MATE: number;
export const BAN: number;
export const INF: number;
export const VALUE: number[];
export const PST: Int16Array;
export function clearTable(): void;
export interface Result {
  /** 着法；没有能走的是 -1。 */
  move: number;
  /** 分（轮到的一方看，红方 900 一个车的尺度）。 */
  score: number;
  depth: number;
  note: "book" | "search" | "none";
  nodes: number;
  ms: number;
  /** 几步杀：正是她杀对方，负是被杀，0 没有。 */
  mate: number;
  pv: number[];
  /** 根上算准了的候选（分从高到低）。 */
  scores: { move: number; score: number; avg: number }[];
  /** 开局库那一路的名字（按库走的时候）。 */
  book: string | null;
}
/** 「跟着你」梯子上的一级（web/rungs.js 的 XIANGQI，docs/adaptive-level.md §5.3）。 */
export interface Persona {
  depth?: number;
  budgetMs?: number;
  qs?: number;
  margin?: number;
  book?: number;
  bookRandom?: boolean;
  pref?: { material?: number; position?: number; kingOwn?: number; kingOpp?: number; emptyCannon?: number; trade?: number };
  miss?: { cannon?: number; fork?: number; discover?: number; longRook?: number; backRank?: number };
}
export type MissKind = "cannon" | "fork" | "discover" | "longRook" | "backRank";
export const MISS_KINDS: MissKind[];
export interface PersonaMemory {
  seen: Map<number, { sq: number; blind: boolean }>;
  misses: { kind: MissKind; role: number; ply: number }[];
}
export function newMemory(): PersonaMemory;
export function moveKinds(pos: Position, m: number): MissKind[];
export function directCheck(pos: Position, at: number, k: number): boolean;
export function forkCount(pos: Position, at: number, victim: number): number;
export interface SearchOptions {
  rng?: () => number;
  now?: () => number;
  budgetMs?: number;
  /** 游历的规则卡（没给时跟着 input 的 Game）。 */
  xr?: import("./xiangqi-rules.js").XRules | null;
  maxDepth?: number;
  book?: boolean;
  rootMargin?: number;
  noMate?: boolean;
  persona?: Persona | null;
  memory?: PersonaMemory;
  /** 页面的分析认为能保住胜势的几步（persona 的几级、safeLevel 时只在这里面挑）。 */
  safe?: number[];
  safeLevel?: boolean;
  /** 根上一定算准的几步（局后深算，web/deep-review.js）。 */
  exact?: number[];
}
export type SearchInput = Game | { fen?: string; startFen?: string; moves?: number[]; legalMoves?: () => number[] };
export class Search {
  constructor(input: SearchInput, level?: Level, opts?: SearchOptions);
  done: boolean;
  best: Result | null;
  nodes: number;
  rootMoves: number[];
  /** 这一步看不见的「对方子的编号 × 8 + 类」；null 没有。 */
  blind: Set<number> | null;
  secure: boolean;
  step(sliceMs?: number): boolean;
  run(): Result;
}
export function bestMove(input: SearchInput, level: Level, opts?: SearchOptions): Result;
export function mateIn(score: number): number;
export interface Search {
  /** 根上差多少分以内的几步里随手挑。 */
  pickMargin: number;
}
