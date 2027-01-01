// sound-synth.js 的类型（测试从 TypeScript 引它时用这份）。
/* eslint-disable @typescript-eslint/no-explicit-any */
export interface VoiceOpts {
  rng?: () => number;
  far?: boolean;
  game?: "gomoku" | "go" | "xiangqi";
  piece?: string;
  by?: string;
  n?: number;
  i?: number;
  gain?: number;
  noLead?: boolean;
  /** drip：雨点打在什么上（DRIP_ON） */
  on?: string;
  /** bird：哪一种鸟（BIRDS） */
  kind?: string;
}
export type Voice = (ctx: any, out: any, t: number, o: VoiceOpts) => number;
export const VOICES: Readonly<Record<string, Voice>>;
export const TRIM: Readonly<Record<string, number>>;
export interface BedOpts {
  rng?: () => number;
  level?: "light" | "rain" | "storm";
}
export type Bed = (ctx: any, out: any, t: number, o?: BedOpts) => { stop(at: number): void };
export const BEDS: Readonly<{ rain: Bed; wind: Bed; insects: Bed; snow: Bed; fire: Bed }>;
export const BIRDS: readonly string[];
export const NIGHT_BIRDS: readonly string[];
export function birdBout(rng?: () => number): { at: number; kind: string }[];
export const DRIP_ON: readonly string[];
/** 「环境」整体多响（增益）。 */
export const AMBIENT_LEVEL: number;
export const BED_TRIM: Readonly<Record<string, number>>;
export const AMBIENT_GAPS: Readonly<{
  drip: Readonly<Record<"light" | "rain" | "storm", readonly [number, number]>>;
  thunder: readonly [number, number];
  bird: readonly [number, number];
  nightbird: readonly [number, number];
  crackle: readonly [number, number];
}>;
export const THUNDER_LAG: number;
export function wallOf(ctx: any, out: any): any;
export const WALL: Readonly<{ lp: number; shelf: number; gain: number }>;
export const VOLUMES: Readonly<{ s: number; m: number; l: number }>;
export function seeded(seed: number): () => number;
export function leadOf(kind: string, o?: VoiceOpts): number;
export function shardTimes(n: number, rng?: () => number): { at: number; gain: number }[];
export function clinkPlan(n: number, landAt: (i: number) => number): { at: number; gain: number }[];
export function master(ctx: any, volume?: number): { input: any; gain: any };
