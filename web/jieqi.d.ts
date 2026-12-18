import type { Game, Position, XRules } from "./xiangqi-rules.js";
export const HIDDEN: 16;
export interface JieqiRules {
  /** 士象自由（双方，或 [红, 黑]）。 */
  free?: boolean | [boolean, boolean];
  /** 暗着吃：被吃的暗子不翻。 */
  dark?: boolean;
  /** 马不蹩腿：翻开的马不管蹩腿（双方）。 */
  legless?: boolean;
  /** 过河兵：翻开的兵、卒没过河也能横走（双方）。 */
  pawn?: boolean;
  /** 哪方扣着（[红, 黑]）。 */
  sides?: [boolean, boolean];
}
export const JQ_DEFAULT: Required<JieqiRules>;
export function seedOf(text: string): number;
export function dealFen(seed: number, opts?: { base?: string; sides?: [boolean, boolean] }): string;
export function jieqiXr(rules?: JieqiRules, xr?: XRules | null): XRules | null;
export function newJieqi(opts?: { seed?: number; rules?: JieqiRules; base?: string; xr?: XRules | null }): Game;
export function isJieqiFen(fen: string | null | undefined): boolean;
export interface JieqiStep {
  flip: number;
  cap: number;
  capShown: boolean;
}
export function jieqiSteps(startFen: string, moves: number[], rules?: JieqiRules): JieqiStep[];
export function jieqiText(cells: Int8Array, m: number): string;
export interface JieqiView {
  fen: string;
  pool: number[][];
  xr: XRules | null;
  legal: number[];
}
export function jieqiView(game: Game, rules?: JieqiRules): JieqiView;
export function publicFen(pos: Position): string;
export function hiddenWorth(pool: ArrayLike<number>): number;
/** 她的引擎静态搜索每走过这么多个结点让出一次时间片。 */
export const QS_YIELD: number;
export interface JieqiBest {
  move: number;
  score: number;
  depth: number;
  mate: number;
  note: "search";
  nodes: number;
  ms: number;
  pv: number[];
}
export class JieqiSearch {
  constructor(view: JieqiView, level?: string, opts?: { rng?: () => number; now?: () => number; budgetMs?: number; maxDepth?: number });
  pos: Position;
  best: JieqiBest | null;
  step(sliceMs?: number): boolean;
  run(): JieqiBest;
  evaluate(): number;
}
export function jieqiBest(view: JieqiView, level?: string, opts?: { rng?: () => number; now?: () => number; budgetMs?: number; maxDepth?: number }): JieqiBest;
export function jieqiBalance(view: JieqiView): number;
export const ADVISOR: 2;
export const BISHOP: 3;
export const KNIGHT: 4;
export const ROOK: 5;
export const CANNON: 6;
export const PAWN: 7;
