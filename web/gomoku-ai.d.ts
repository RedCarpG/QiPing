// gomoku-ai.js 的类型（测试从 TypeScript 引它时用这份）。
import type { Color } from "./gomoku-rules.js";
export { BLACK, WHITE } from "./gomoku-rules.js";
export type Level = "easy" | "normal" | "hard";
export const LEVELS: Level[];
export const SHAPE: { NONE: 0; TWO: 1; OPEN2: 2; THREE: 3; OPEN3: 4; FOUR: 5; OPEN4: 6; FIVE: 7 };
export const POW: number[];
export const SHAPES: Uint8Array;
export const SCORE: { WIN: number; LIVE4: number; FOUR_THREE: number; DOUBLE3: number };
/** 石头在格子里的值；lend 到 LEND_ALL 是「不限几块」（游历的「借石」）。 */
export const ROCK_CELL: 3;
export const LEND_ALL: 2;
/** lend：color 能借几块石头（0 不借、1 一条线一块、≥ 2 不限）。 */
export function shapesAt(cells: ArrayLike<number>, x: number, y: number, color: Color, lend?: number): number[];
export function combine(shapes: number[]): number;
export function pointScore(cells: ArrayLike<number>, x: number, y: number, color: Color, lend?: number): number;
export function makesFour(cells: ArrayLike<number>, x: number, y: number, color: Color, lend?: number): boolean;
export interface Candidate {
  i: number;
  a: number;
  d: number;
  f: boolean;
}
export class Board {
  constructor(cells: ArrayLike<number>);
  cells: Int8Array;
  /** 连珠：黑的候选去掉禁手点（Search 的 renju 打开时设）。 */
  renju?: boolean;
  /** 借石：每一方能借几块石头（没有就谁都不借）。 */
  lend: Partial<Record<Color, number>> | null;
  lendOf(color: Color): number;
  put(i: number, color: Color): void;
  take(i: number): void;
  /** lost：连珠里对方的连五点黑下是禁手（挡不住）。 */
  candidates(color: Color): Candidate[] & { lost?: boolean };
}
export interface Result {
  move: number;
  score: number;
  depth: number;
  note: "five" | "win" | "lose" | "forced" | "search" | "easy" | "none";
  nodes: number;
  ms: number;
}
/** 梯子上的一级（web/rungs.js）：漏看、偏好、浅、挑（docs/adaptive-level.md §5.1）。 */
export interface Persona {
  depth?: number;
  oddOnly?: boolean;
  rootWidth?: number;
  vcf?: number;
  budgetMs?: number;
  jitter?: number;
  noise?: number;
  pick?: number[];
  attack?: number;
  defense?: number;
  defenseFour?: number;
  fourBonus?: number;
  miss?: { three?: number; threeDiag?: number; four?: number; fourDiag?: number; far?: number; farDist?: number; farOnly?: boolean };
}
/** 一局里 persona 记的：每条线看没看见、她上一手、漏看过的线。 */
export interface PersonaMemory {
  seen: Map<string, boolean>;
  last: number | null;
  misses: { kind: "three" | "four"; dir: number; stones: number[] }[];
}
export interface SearchOptions {
  rng?: () => number;
  budgetMs?: number;
  now?: () => number;
  persona?: Persona | null;
  memory?: PersonaMemory;
  /** 页面的分析认为保得住胜势的点（persona 用；原来三档要 safeLevel）。 */
  safe?: number[];
  /** 原来三档也看 safe（「跟着你」里的让着你，web/rungs.js 的 ADAPTIVE_SAFE）。 */
  safeLevel?: boolean;
  /** 连珠：黑有禁手（三三、四四、长连，web/renju.js），黑的候选不含禁手点。 */
  renju?: boolean;
  /** 借石：每一方能借几块石头（游历的卡，形表和连续冲四都按它认石头）。 */
  lend?: Partial<Record<Color, number>>;
}
export function newMemory(): PersonaMemory;
export function threatLines(cells: ArrayLike<number>, color: Color, lend?: number): { kind: "three" | "four"; dir: number; stones: number[]; points: number[] }[];
export class Search {
  constructor(cells: ArrayLike<number>, color: Color, level: Level, opts?: SearchOptions);
  done: boolean;
  /** 这一步的预算（毫秒）。 */
  budget: number;
  /** 到这个时刻（now() 的读数）就收。 */
  deadline: number;
  /** 最多几层、连续冲四看几步、根上的随机、候选的排序（游历的浅算、关主状态改它们，web/journey/her.js）。 */
  maxDepth: number;
  vcfDepth: number;
  jitterAmp: number;
  prio: (c: Candidate) => number;
  best: Result | null;
  step(sliceMs?: number): boolean;
  run(): Result;
  /** 时间到了：用算完的最深一层；还没有就用排在最前的候选。 */
  timeUp(): void;
  board: Board;
  /** 连续冲四：depth 步以内能连五回第一步，不能回 null（生成器，每算一阵让一次）。 */
  vcf(color: Color, depth: number): Generator<undefined, number | null, unknown>;
  negamax(depth: number, alpha: number, beta: number, color: Color, ply: number): Generator<undefined, number, unknown>;
}
export function bestMove(cells: ArrayLike<number>, color: Color, level: Level, opts?: SearchOptions): Result;
export function isStrongMove(cells: ArrayLike<number>, i: number, color: Color): boolean;
export const INF: number;
export const WON: number;
export function priority(c: Candidate): number;
export function forced(cands: Candidate[]): { win?: number; lose?: number; move?: Candidate; moves?: Candidate[] } | null;
export function noteOf(score: number): "win" | "lose" | "search";
export interface Search {
  /** 迭代加深每次加几层（只看奇数层时是 2）。 */
  depthStep: number;
}
