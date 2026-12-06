// timing.js 的类型（插件、测试从 TypeScript 引它时用这份）。
export interface LimitSpec {
  mainMs: number;
  byoN: number;
  byoMs: number;
}
export interface TimeState {
  main: number;
  byo: boolean;
  cur: number;
  byoLeft: number;
  per: number;
}
export type Tier = "off" | "fast" | "mid" | "slow";
export interface SealSide {
  text: string;
  red: boolean;
  dots: number;
  on: boolean;
}
export const TIERS: readonly Tier[];
export const TIER_NAME: Record<Tier, string>;
export const BYO_N: number;
export function limitSpec(game: string, tier: string, size?: number): LimitSpec | null;
export function tierLabel(game: string, tier: Tier, size?: number): string;
export function tierNote(game: string, tier: Tier, size?: number): string;
export function limitOf(prefs: { limit?: Record<string, unknown>; blitz?: unknown } | undefined | null, game: string): Tier;
export function newState(spec: LimitSpec): TimeState;
export function spend(st: TimeState, dt: number): { st: TimeState; out: boolean };
export function moved(st: TimeState): TimeState;
export function shown(st: TimeState): number;
export function redAt(st: TimeState): number;
export function isRed(st: TimeState): boolean;
export function fmt(ms: number): string;
export function sealView(st: TimeState, spec: LimitSpec, youTurn: boolean): { you: SealSide; her: SealSide };
export const timeSeals: { view: null | { kind: string; you: SealSide; her: SealSide } };
export interface Clock {
  start(v: number | LimitSpec): void;
  stop(): void;
  pause(): void;
  hold(ms: unknown): void;
  resume(): void;
  moved(): void;
  turn(you: boolean): void;
  readonly left: number | null;
  readonly running: boolean;
  readonly persistent: boolean;
}
export function createClock(opts?: {
  onTick?: (left: number) => void;
  onOut?: () => void;
  now?: () => number;
  timers?: { setInterval: (f: () => void, ms: number) => unknown; clearInterval: (id: any) => void };
  kind?: string;
  limit?: () => LimitSpec | null;
}): Clock;
