// web/journey/her.js 的类型。
import type { Search } from "../gomoku-ai.js";
import type { LevelRules } from "./rules.js";
export interface Engine {
  rung: string;
  steady?: boolean;
  trap?: boolean;
  attack?: number;
  budgetMs?: number;
}
export interface Boss {
  id: "serious" | "tease" | "hasty";
  name: string;
  engine: Engine;
  rules: string[][];
  /** 新规矩的一趟里她先下（较真，第 4 步）。 */
  first?: boolean;
  clockMs: number;
  after: number;
  plain: string;
  style: string;
  /** 她带的路数（cards.js 的 WAYS 的 id）、她那一手卡签上写的。 */
  way?: string;
  hand?: { name: string; note: string }[];
}
export const BOSSES: Boss[];
export function bossById(id: string): Boss | null;
export function rungAt(k: number): { id: string };
export function rungIndex(id: string): number;
export function makeSearch(cells: ArrayLike<number>, color: number, engine: Engine, rules: LevelRules, opts?: { rng?: () => number; now?: () => number; memory?: unknown; budgetMs?: number }): Search;
export function herRockCell(cells: ArrayLike<number>, you: number, rules: LevelRules): number | null;
export function boardOf(cells: ArrayLike<number>, rules: LevelRules): import("../gomoku-ai.js").Board;
export function foresee(cells: ArrayLike<number>, color: number, rules: LevelRules): number[];
export function trapMove(cells: ArrayLike<number>, color: number, rules: LevelRules, quick: (cells: Int8Array, color: number) => boolean): { move: number; trap: number } | null;
export function quickWin(now?: () => number, budgetMs?: number): (cells: Int8Array, color: number) => boolean;
export const SHALLOW_FINE_VCF: number;
export const SHALLOW: { depth: number; vcf: number };
export function fakeClock(step?: number): () => number;
