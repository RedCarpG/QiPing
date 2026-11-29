// web/solvers/xiangqi-hold.js 的类型。
import type { XRules } from "../xiangqi-rules.js";
export const HOLD_DEPTH: { def: number; att: number };
export const QUICK: number;
export function loseShare(fen: string, xr?: XRules | null): number;
export function engineHolds(fen: string, rounds: number, xr?: XRules | null): boolean;
export function checkHold(p: { fen: string; n: number; exact: number; lose: number }, opts?: { nodeLimit?: number }): { ok: boolean; why?: string };
