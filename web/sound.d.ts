// sound.js 的类型（测试从 TypeScript 引它时用这份）。
/* eslint-disable @typescript-eslint/no-explicit-any */
export interface SoundState {
  on: boolean;
  volume: "s" | "m" | "l";
  ctx: boolean;
  live: number;
  cued: number;
  dropped: number;
  log: [string, number, boolean][];
  paused: boolean;
  gestured: boolean;
}
export interface Sound {
  cue(kind: string, o?: { at?: number } & Record<string, unknown>): boolean;
  skip(): void;
  stop(): void;
  pause(p: boolean): void;
  setPrefs(o?: { sound?: boolean; volume?: string }): void;
  /** 能出声时回 AudioContext 和总出口的入口，不能回 null（「窗外」环境声借用）。 */
  graph(): { ctx: any; input: any } | null;
  /** 能不能出声可能变了时叫 f；回取消的函数。 */
  onChange(f: () => void): () => void;
  state(): SoundState;
  dispose(): void;
}
export function useSound(s: Pick<Sound, "cue"> | null): void;
export function soundNow(): Sound | null;
export function cue(kind: string, o?: { at?: number } & Record<string, unknown>): boolean;
export function isVolume(v: unknown): boolean;
export const VOLUME_KEYS: readonly ["s", "m", "l"];
export function createSound(o?: { make?: () => any; doc?: any; win?: any; setTimeout?: (f: () => void, ms: number) => unknown }): Sound;
