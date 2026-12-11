// tea-steam.js 的类型。
/* eslint-disable @typescript-eslint/no-explicit-any */
export const COOL: { hot: number; cold: number; floor: number };
export function steamStrength(ms: number): number;
export function seedOf(s: string): number;
export type Wisp = { ox: number; oy: number; lean: number; amp: number; wave: number; period: number; phase: number; breath: number; bphase: number; width: number; rise: number };
export function steamWisps(seed: number, n?: number): Wisp[];
export function paintSteam(g: any, cup: { r: number }, wisps: Wisp[], t: number, o?: { strength?: number; dark?: boolean }): void;
type Rect = { x0: number; y0: number; x1: number; y1: number };
export function createSteam(
  root: any,
  env?: { now?: () => number; raf?: (f: (t: number) => void) => number; caf?: (h: number) => void; doc?: any },
): {
  set(cups: { x: number; y: number; r: number; who?: string }[], o?: { game?: string; dark?: boolean; avoid?: Rect[] }): void;
  hold(on: boolean): void;
  setStill(on: boolean): void;
  info(): { cups: number; running: boolean; frames: number; requests: number; strength: number; clock: number };
  stop(): void;
};
