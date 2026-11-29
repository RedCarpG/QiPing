// web/journey/xq-her.js 的类型。
import type { Result, Search } from "../xiangqi-engine.js";
import type { Persona } from "../xiangqi-engine.js";
import type { Profile } from "../mimic.js";
import type { XqLevelGame } from "./xq-level.js";
import type { XqRules } from "./xq-rules.js";
export interface XqEngine {
  rung: string;
  persona?: Persona;
  steady?: boolean;
  trap?: boolean;
  guard?: boolean;
  mimic?: boolean;
  budgetMs?: number;
  /** 奇遇的揭棋：揭棋引擎的档（web/jieqi.js）。 */
  jq?: "easy" | "normal" | "hard";
}
export interface XqBoss {
  id: "serious" | "tease" | "hasty" | "guard" | "mirror";
  name: string;
  engine: XqEngine;
  rules: string[][];
  clockMs: number;
  after: number;
  stage: number;
  plain: string;
  style: string;
}
export const XQ_BOSSES: XqBoss[];
export function xqBossById(id: string): XqBoss | null;
export function xqRungAt(k: number): { id: string };
export function xqRungIndex(id: string): number;
export const THINK_MS: number;
export const TRAP_GAIN: number;
export const GUARD_LOSS: number;
export function makeXqSearch(g: XqLevelGame, engine: XqEngine, rules: XqRules, opts?: { rng?: () => number; now?: () => number; budgetMs?: number; maxDepth?: number; rootMargin?: number }): Search;
export function mimicMove(g: XqLevelGame, best: Result | null, profile: Profile | null): { move: number; mimic: boolean };
export function xqTrap(g: XqLevelGame, best: Result | null, opts?: { now?: () => number }): { move: number; trap: number } | null;
export function guardSearch(g: XqLevelGame, m: number, opts?: { now?: () => number; budgetMs?: number; maxDepth?: number }): Search;
export function guardVerdict(best: Result | null, m: number): { loss: number; best: number } | null;
export function ends(m: number): [number, number];
