// sound.js 的类型（测试从 TypeScript 引它时用这份）。
/* eslint-disable @typescript-eslint/no-explicit-any */
export interface SoundState {
  on: boolean;
  /** 音效（cue 那些声）开着吗。 */
  fx: boolean;
  /** 0–100。 */
  volume: number;
  ctx: boolean;
  live: number;
  cued: number;
  dropped: number;
  log: [string, number, boolean][];
  paused: boolean;
  gestured: boolean;
  /** 「底」压着吗（打开菜单时）。 */
  ducked: boolean;
}
export interface Sound {
  cue(kind: string, o?: { at?: number } & Record<string, unknown>): boolean;
  skip(): void;
  stop(): void;
  pause(p: boolean): void;
  setPrefs(o?: { sound?: boolean; volume?: unknown; sfx?: boolean }): void;
  /** 能出声时回 AudioContext、总出口的入口、「底」（会被 duck 压低的那一条），不能回 null（「环境」、曲借用）。 */
  graph(): { ctx: any; input: any; bed: any } | null;
  /** 打开菜单（true）/ 回到棋盘（false）：「底」压低、低通 / 复原。 */
  duck(on: boolean): void;
  /** 能不能出声可能变了时叫 f；回取消的函数。 */
  onChange(f: () => void): () => void;
  /** 排上一声带 sting 的短句（终局大字、升品）时叫 f：从现在起 from 毫秒开始响、to 毫秒响完。回取消的函数。 */
  onSting(f: (w: { from: number; to: number }) => void): () => void;
  state(): SoundState;
  dispose(): void;
}
export function useSound(s: Pick<Sound, "cue"> | null): void;
export function soundNow(): Sound | null;
export function cue(kind: string, o?: { at?: number } & Record<string, unknown>): boolean;
/** 打开菜单时「底」压多少（dB）、低通到多少（Hz）、平时低通开到多少、压下去和回来各多久（秒）。 */
export const DUCK: { readonly db: number; readonly hz: number; readonly open: number; readonly time: number; readonly back: number };
export function createSound(o?: { make?: () => any; doc?: any; win?: any; setTimeout?: (f: () => void, ms: number) => unknown }): Sound;
