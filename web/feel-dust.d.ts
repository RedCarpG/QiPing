// feel-dust.js 的类型（粒子）。
/* eslint-disable @typescript-eslint/no-explicit-any */
export { GRAINS_MAX } from "./feel.js";
export type DustSpec = { n: number; speed: number[]; up: number[]; drag: number; g: number; life: number[]; size: number[]; ring: number; delay: number };
export const DUST: Readonly<{ paper: DustSpec; goWood: DustSpec; xqMove: DustSpec; xqCap: DustSpec; goCap: DustSpec; goCapMax: number; win: DustSpec; lose: DustSpec }>;
export type Grain = { th: number; r0: number; v: number; vz: number; drag: number; g: number; delay: number; life: number; size: number; wob: number; wf: number; ph: number; rot: number; spin: number; shape: number };
export function rng(seed: number): () => number;
export function grains(spec: DustSpec, seed: number, o?: { n?: number; room?: number; dir?: number; spread?: number }): Grain[];
export function grainAt(q: Grain, u: number): { x: number; y: number; z: number; rot: number; a: number } | null;
export function lightTint(sc?: { sky: { phase: number; weather: string } | null; dark: boolean } | null): number[];
export function lookOf(kind: string, dark?: boolean): { shape: string; rgb: number[] | null; edge: number[] | null; alpha: number };
export const dustLog: { bursts: number; lastDrawn: number; peak: number; at: null | [number, number, string] };
export function surfaceKind(game: string): "paper" | "wood";
export function drawGrains(c: any, list: Grain[], u: number, o: { cx: number; cy: number; step: number; kind: string; dark?: boolean; g?: any; color?: string | null; scale?: number; flat?: number }): number;
export function darkNow(): boolean;
export function landDust(spec: DustSpec, kind: string, o: { x: number; y: number; step: number; seed?: number; room?: number; motion?: string }): { n: number; span: number; draw(c: any, k: number): number } | null;
