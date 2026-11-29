// web/journey/go-her.js 的类型。
import type { Search, SearchResult } from "../go-engine.js";
import type { GoRules } from "./go-rules.js";
import type { GoLevelGame } from "./go-level.js";
export interface GoEngine {
  rung: string;
  fast?: boolean;
  trap?: boolean;
}
export interface GoBoss {
  id: "serious" | "tease" | "hasty" | "grudge";
  name: string;
  engine: GoEngine;
  rules: string[][];
  clockMs: number;
  after: number;
  stage: number;
  grudge?: boolean;
  plain: string;
  style: string;
}
export const GO_BOSSES: GoBoss[];
export function goBossById(id: string): GoBoss | null;
export function goRungAt(k: number): { id: string };
export function goRungIndex(id: string): number;
export const FAST_SIMS: number;
export const TRAP_DELTA: number;
export function goSpec(rungId: string, size?: number): { sims: number; persona: unknown; pick: "best" | "soft" };
export function makeGoSearch(g: GoLevelGame, engine: GoEngine, rules: GoRules, opts?: { rng?: () => number; now?: () => number; sims?: number }): Search;
export function herCell(g: GoLevelGame, best: SearchResult | null, rules: GoRules): number;
export function goTrap(g: GoLevelGame, best: SearchResult | null, rules: GoRules, opts?: { seed?: number; now?: () => number }): { cell: number; trap: number } | null;
