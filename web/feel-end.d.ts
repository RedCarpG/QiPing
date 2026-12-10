// feel-end.js 的类型（测试从 TypeScript 引它时用这份）。
/* eslint-disable @typescript-eslint/no-explicit-any */
export const BIG_TEXT: Readonly<{ win: string; lose: string; draw: string; resign: string; resignLine: string; check: string; boss: string; pass: string }>;
export const END_DUR: Readonly<{ win: number; lose: number; draw: number; resign: number }>;
export const STILL_MS: number;
export const LEAD_MAX: number;
export const LEAD_KEY_MAX: number;
export const LOSE_SINK: { px: number; at: number; down: number; back: number; up: number };
export function loseSink(t: number): number;
export const BIG_FONT: string;
export function sealStyleOf(text: string): "solid" | "line";
export const END_SCENES: Record<"win" | "lose" | "draw" | "resign", { dur: number; frame(c: any, t: number, o: any): void; still(c: any, o?: any): void }>;
export function glyph(text: string, size: number, color: string, o?: Record<string, unknown>): { cv: any; w: number; h: number; size: number };
export function makeDrops(seed: number, n: number, o: Record<string, unknown>): any[];
export function playEnd(feel: any, o: { scene: "win" | "lose" | "draw" | "resign"; text?: string; seal?: any; onLand?: () => void; onDone?: () => void; haze?: boolean; cine?: import("./feel-cine.js").Cine | null; motion?: () => string }): { end(): void; live(): boolean } | null;
export function warmEnd(W: number, colors: Record<string, string>): void;
export const CHECK_MARK: Readonly<{ size: number; pop: number; hold: number; fade: number; alpha: number; rot: number; less: { in: number; hold: number; fade: number } }>;
export function checkMarkDur(motion?: string): number;
export function checkMarkAt(s: number, motion?: string): { scale: number; alpha: number } | null;
export function drawCheckMark(c: any, t: number, at: number): void;
/** 游历关主登场：竖写大字「关主」。 */
export const BOSS_MARK: Readonly<{ size: number; pop: number; hold: number; fade: number; seal: number; dim: number; rot: number; less: { in: number; hold: number; fade: number } }>;
export function bossMarkDur(motion?: string): number;
export function bossMarkAt(s: number, motion?: string): { scale: number; alpha: number; bleed: number; dim: number } | null;
export function playBossMark(feel: any, o?: { motion?: string; onSeal?: () => void; onDone?: () => void }): { end(): void } | null;
