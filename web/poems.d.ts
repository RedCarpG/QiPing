// poems.js 的类型。
export type PoemTime = "day" | "dusk" | "night";
export type PoemSeason = "spring" | "summer" | "autumn" | "winter";
export interface Poem {
  readonly id: string;
  readonly text: string;
  readonly poet: string;
  readonly title: string;
  readonly sky?: readonly string[];
  readonly time?: readonly PoemTime[];
  readonly motif?: readonly string[];
  readonly season?: PoemSeason;
  readonly place?: string;
}
export const POEMS: readonly Poem[];
export function poemById(id: string): Poem | undefined;
export const POEM_MOTIF: Readonly<{ gomoku: string; go: string; xiangqi: string }>;
export const POEM_CHANCE: number;
export const POEM_RECENT: number;
export const POEM_DAY_MAX: number;
export const SCENE_SKIES: readonly string[];
export function sceneOf(sky: string | null | undefined, time: PoemTime | null | undefined): { sky: string | null; time: PoemTime | null | undefined } | null;
export function fitsScene(p: Poem, sky: string | null | undefined, time: PoemTime | null | undefined, season?: PoemSeason | null): boolean;
export function timeOfHour(hour: number): PoemTime;
export function timeOfPhase(phase: number): PoemTime;
export function seasonOfMonth(month: number, lat?: number): PoemSeason;
export function poemsFor(when?: { sky?: string | null; time?: PoemTime | null; season?: PoemSeason | null; motif?: string | null }): Poem[];
export function pickPoem(list: readonly Poem[], recent?: readonly string[], r?: () => number): Poem | null;
export function rememberPoem(recent: readonly string[], id: string, max?: number): string[];
export function quoted(text: string | null | undefined, poem: Poem | null | undefined): boolean;
export function nowWords(sky: string | null | undefined, time: PoemTime | null | undefined): string;
export function poemFact(poem: Poem, lead?: string): string;
export const POEM_STYLE: string;
/** 只放在最上面两层的地名（山顶、高楼）。 */
export const HIGH_PLACES: readonly string[];
export function placeNames(seed: number, game: string, skies: readonly { phase: number; kind: string }[]): { place: string; poem: string }[];
export function placesOfRun(run: { seed: number; game?: string; serious?: number; map: { layers: unknown[] }; at?: string | null; level?: { node: string } | null } | null | undefined): { place: string; poem: string }[];
export function placeFact(run: { seed: number; game?: string; serious?: number; map: { layers: unknown[] }; at?: string | null; level?: { node: string } | null } | null | undefined): string;
