// go-life.js 的类型（测试用）。
import type { Game } from "./go-rules.js";
export const ALIVE: "alive";
export const DEAD: "dead";
export const KO: "ko";
export const UNKNOWN: "unknown";
export const MAX_NODES: number;
export type LifeStatus = "alive" | "dead" | "ko" | "unknown";
export interface LifeOpts {
  region: (number | string)[];
  target?: (number | string)[];
  defender?: number;
  toPlay?: number;
  forbid?: (number | string)[];
  maxNodes?: number;
  moves?: boolean;
  open?: boolean;
  connect?: boolean;
}
export interface LifeResult {
  status: LifeStatus;
  best: number[];
  moves: { cell: number; status: LifeStatus }[];
  toPlay: number;
  defender: number;
  nodes: number;
  ms: number;
}
export function solveLife(game: Pick<Game, "size" | "board" | "turn">, opts: LifeOpts): LifeResult;
export function eyeStatus(
  game: Pick<Game, "size" | "board" | "turn">,
  cell: number,
  color: number,
  opts?: { region?: (number | string)[]; maxNodes?: number },
): "none" | "real" | "false" | "ko" | "unknown";
