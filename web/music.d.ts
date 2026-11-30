// music.js 的类型（测试从 TypeScript 引它时用这份）。
/* eslint-disable @typescript-eslint/no-explicit-any */
export type ListKey = "day" | "night" | "xq-day" | "xq-night";
export type Sky = { phase: number; weather?: string; kind?: string | null } | null;
export const TRACKS: Readonly<Record<ListKey, readonly string[]>>;
export const LEVEL: number;
export const FADE_IN: number;
export const FADE: number;
export const CUT: number;
export const GAP: readonly [number, number];
export const SWITCH_LEFT: number;
export const HOLD: Readonly<{ db: number; down: number; after: number; back: number }>;
export const FORCE_FADE: number;
export function musicOf(o: { sky: Sky; game: string }): ListKey | null;
export function nextTrack(list: readonly string[], bag: string[], last: string | null, rnd: () => number): string;
export interface MusicState {
  enabled: boolean;
  key: ListKey | null;
  track: string | null;
  waiting: boolean;
  started: number;
  played: string[];
  forced: ListKey | null;
  held: boolean;
}
export interface Music {
  sync(): void;
  setEnabled(v: boolean): void;
  /** 一声短句从 from 毫秒以后响到 to 毫秒以后：曲让一让（压 HOLD.db，响完 HOLD.after 秒回来）。 */
  hold(from: number, to: number): void;
  /** 调试：临时指定放哪一组（null 回到跟着时辰和棋种）。 */
  force(k: ListKey | null): void;
  forced(): ListKey | null;
  state(): MusicState;
  dispose(): void;
}
export function createMusic(o: {
  sound: {
    graph: () => { ctx: any; input: any; bed?: any } | null;
    onChange: (f: () => void) => unknown;
    onSting?: (f: (w: { from: number; to: number }) => void) => unknown;
  };
  sky: () => Sky;
  game: () => string;
  media?: () => any;
  base?: string;
  timer?: (f: () => void, ms: number) => any;
  clearTimer?: (id: any) => void;
  random?: () => number;
}): Music;
