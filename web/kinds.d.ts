// kinds.js 的类型（测试从 TypeScript 引它时用这份）。
export type Kind = "gomoku" | "go" | "xiangqi";
export type SheetMode = "play" | "guide" | "primer" | "puzzle" | "journey" | "jieqi";
export const KINDS: Kind[];
export const KIND_CHAR: Record<Kind, string>;
export const KIND_NAME: Record<Kind, string>;
export const MODE_NAME: Record<SheetMode, string>;
export type Side = "random" | "first" | "second";
export const SIDES: Side[];
export const SIDE_NAME: Record<Kind, Record<Side, string>>;
export function sideOf(prefs: Record<string, unknown> | null | undefined, k: Kind): Side;
export function withSide<T extends Record<string, unknown>>(prefs: T, k: Kind, side: string): T;
export function youFirst(side: string, rng?: () => number): boolean;
export function rollNext(youWin: boolean | null): void;
/** 她邀请开的那一盘她先手时，第一手前停多久（毫秒）。 */
export const OPEN_PAUSE_MS: number;
/** 这一盘她第一手前至少停多久：页面自己开的 0，她邀请开的 OPEN_PAUSE_MS。 */
export function openPause(by: string): number;
export function kindOfKey(e: { altKey?: boolean; ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean; code?: string; key?: string } | null): Kind | null;
export function switchPlan(o: { from: string; to: string }): "same" | "switch";
export interface KindPrefs {
  game?: string;
  level?: string;
  levels?: Partial<Record<Kind, string>>;
  [k: string]: unknown;
}
export function levelOf(prefs: KindPrefs, k: Kind): string;
export function withKind<T extends KindPrefs>(prefs: T, k: Kind): T & { levels: Partial<Record<Kind, string>>; game: Kind; level: string };
export function withLevel<T extends KindPrefs>(prefs: T, level: string): T;
export function sheetModes(k: Kind, o?: { journeyOpen?: boolean; jieqi?: boolean }): SheetMode[];
/** 新局页上这种棋、这种玩法要哪几样。 */
export interface SheetRows {
  level: boolean;
  side: boolean;
  goSet: boolean;
  xqHc: boolean;
  jq: boolean;
  variants: "all" | "renju" | null;
}
export function sheetRows(k: Kind, mode: string): SheetRows;
/** 新局笺细则里这种棋、这种玩法出的规则花样开关。 */
export function ruleVariants(k: Kind, mode: string): { id: string; name: string; for: string[]; sheet?: { pref: string; id: string; on: string; off: string }; engines: string[] }[];
export function sheetLine(k: Kind, prefs: Record<string, unknown>, o?: { first?: "you" | "her" | null }): string;
export interface Timers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
}
export function createFader(o: {
  el: { classList: { add(c: string): void; remove(c: string): void } };
  reduced?: () => boolean;
  timers?: Timers;
  outMs?: number;
  inMs?: number;
}): { run(swap: () => void): void; readonly busy: boolean };
export function turnLine(o: { count?: number; unit?: string; side: string; what: string }): { text: string; short: string };
export function fitLine(first: { text: string; short?: string }, second: string, fits: (s: string) => boolean): string;
export function sideShort(text: string): string | undefined;
export function fitSide(first: { text: string; short?: string }, second: string, fits: (s: string) => boolean): string;
/** 新局页「指点」那一行（对弈、指点局才有）。 */
export interface SheetRows { coach: boolean }
