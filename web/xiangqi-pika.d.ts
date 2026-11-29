// xiangqi-pika.js 的类型。
import type { Raw } from "./xiangqi-analysis.js";

export const REPLY_GRACE_MS: number;
/** 象棋那一路的消息名（五子棋 web/gomoku-rapfi.js 换一套 gm-…）。 */
export interface EngineMsg {
  engine: string;
  ask: string;
  stop: string;
  off: string;
  set: string;
  find: string;
  check: string;
}
export const XQ_MSG: EngineMsg;
/** 插件报的状态（src/pikafish.ts 的 PikaState）。 */
export type EngineState =
  | { kind: "none" | "off" | "idle" | "checking" }
  | { kind: "ok"; name: string; version: string }
  | { kind: "error"; note: string; fallback?: boolean };
export interface EngineConfig {
  on: boolean;
  path: string;
  evalFile: string;
  ms: number;
}
export type EngineBy = "pikafish" | "builtin";
export function engineLabel(state: EngineState | null | undefined): string;
export interface EngineClient {
  readonly state: EngineState;
  readonly config: EngineConfig;
  readonly found: string[] | null;
  /** 后台起得了别的程序（Pikafish）没有（xq-engine 那条的 programs，没说是 true）。 */
  readonly programs: boolean;
  readonly last: EngineBy | null;
  usable(): boolean;
  installed(): boolean;
  onMessage(m: unknown): boolean;
  analyze(
    input: { startFen: string; moves: readonly number[] },
    done: (raw: Raw, by: EngineBy) => void,
    local: (done: (raw: Raw) => void) => () => void,
    opts?: { purpose?: "analyze" | "move"; ms?: number },
  ): () => void;
  pause(): void;
  set(c: Partial<EngineConfig>): void;
  find(): void;
  check(): void;
}
export function createEngineClient(
  send: (m: unknown) => void,
  opts?: {
    setTimer?: (fn: () => void, ms: number) => unknown;
    clearTimer?: (h: unknown) => void;
    /** 消息名（默认 XQ_MSG）、插件算的标在 raw 上的名字、默认设置、插件回的 raw 认不认、问插件时多带的。 */
    msg?: EngineMsg;
    by?: string;
    config?: object;
    valid?: (raw: any) => boolean;
    extra?: (input: any) => object;
  },
): EngineClient;
