// gomoku-rapfi.js 的类型（测试从 TypeScript 引它时用这份）。
import type { AnalysisResult } from "./gomoku-analysis.js";
import type { EngineMsg, EngineState } from "./xiangqi-pika.js";

export const GM_MSG: EngineMsg;
/** 插件回来的 raw：和自带分析同一个格子，多一个 pv（最好那一条的着法）。 */
export type RapfiRaw = Omit<AnalysisResult, "note"> & { note: string; pv?: number[]; by?: string };
export function rapfiRawOk(raw: unknown): boolean;
export interface RapfiClient {
  readonly state: EngineState;
  readonly config: { on: boolean; path: string };
  readonly found: string[] | null;
  readonly programs: boolean;
  readonly last: "rapfi" | "builtin" | null;
  usable(): boolean;
  installed(): boolean;
  onMessage(m: unknown): boolean;
  analyze(
    input: { moves: readonly number[]; renju?: boolean },
    done: (raw: any, by: "rapfi" | "builtin") => void,
    local: (done: (raw: any) => void) => (() => void) | null,
    opts?: { ms?: number },
  ): () => void;
  pause(): void;
  set(c: Partial<{ on: boolean; path: string }>): void;
  find(): void;
  check(): void;
}
export function createRapfiClient(
  send: (m: unknown) => void,
  opts?: { setTimer?: (fn: () => void, ms: number) => unknown; clearTimer?: (h: unknown) => void },
): RapfiClient;
export function rapfiLabel(state: EngineState | null | undefined): string;
export function rapfiContest(o: {
  moves: readonly number[];
  turn: number;
  before: RapfiRaw | null;
  after: RapfiRaw | null;
  linePlies?: number;
}): { loss: number | null; before: number | null; line: number[] };
