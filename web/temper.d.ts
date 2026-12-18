export const MOODS: string[];
export const ENTER: number;
export const EXIT: number;
export const HOLD: Record<string, number>;
export const S_CAP: number;
export const S_FLOOR: number;
export const MAX_SWAPS: Record<string, number>;
export const GAP: number;
export const MAX_HOT: number;
export const DELTA_K: number;
export const DELTA_MAX: Record<string, number>;
export const LEAD: Record<string, { high: number; full: number; swing: number; bite: number; drop: number }>;
export const R_BASE: Record<string, [number, number]>;
export const TEMPER_PREF: Record<string, (f: { heat: number; act: string }) => number>;
export function paceOf(mood: string): { mul: number; doubt: number };
export const SLOW_MAX: number;
export function paceWait(mood: string, minMs: number, floor: number, blitz?: boolean): number;
export const TEMPER_STAMP: Record<string, { ch: string; say: string }>;
export function restraintOf(game: string, idx: number, count: number): number;
export function situationOf(game: string, pcts: number[]): { lead: number; swing: number; bite: boolean; tempo: number };
export type TemperState = { mood: string; held: number; hot: number; swaps: number; hotSwaps: number; lastSwap: number; leads: number[] };
export function freshState(): TemperState;
export function temperOf(
  ctx: { game: string; nth: number; pcts: number[]; r: number; temperament?: number; base?: { k: string; w: number } | null },
  prev?: TemperState,
): { mood: string; s: number; impulse: number; state: TemperState };
export function gomokuSurface(cells: ArrayLike<number>, color: number, i: number, SIZE?: number): { heat: number; act: string };
export function xiangqiSurface(pos: { side: number; cells: ArrayLike<number>; copy(): any; make(m: number): void; inCheck(c?: number): boolean; attacked(s: number, by: number): boolean }, move: number): { heat: number; act: string };
export function goSurface(board: any, cell: number, color: number): { heat: number; act: string };
export function temperPick(
  game: string,
  o: {
    mood: string;
    s: number;
    state: TemperState;
    nth: number;
    cands: { move: any; score: number }[];
    engine: any;
    featsOf: (m: any) => any;
    decisive?: (top: number) => boolean;
    rng?: () => number;
  },
): { move: any; swapped: boolean; state: TemperState };
export const TEMPER_NOTE: { her: string; calm: string };
