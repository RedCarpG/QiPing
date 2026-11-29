// feel-capture.js 的类型（测试从 TypeScript 引它时用这份）。
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Hand } from "./feel-hand.js";
export interface CapHand extends Hand {
  wood?(): string;
  edge?(): string;
  shadow?(): string;
}
export interface Shard {
  poly: [number, number][];
  cx: number;
  cy: number;
  vx: number;
  vy: number;
  vz: number;
  va: number;
}
export interface CapPart {
  trem: number;
  dur(impact: number): number;
  draw(c: any, t: number, impact: number): void;
  done(): void;
}
export const SHATTER: {
  big: { strips: number; speed: number; up: number; spin: number; trem: number };
  mid: { strips: number; speed: number; up: number; spin: number; trem: number };
  small: { strips: number; speed: number; up: number; spin: number; trem: number };
  crack: number;
  fadeAt: number;
  dur: number;
  lessAt: number;
  lessDur: number;
};
export const SLOT_IN: { delay: number; dur: number; rise: number; scale: number };
export const FLOAT: { lift: number; fly: number; land: number; gap: number; big: number; lead: number; leadH: number; max: number; h: number; arc: number; end: number };
export const FADE: { gap: number; dur: number; h: number; hLess: number; max: number };
export function rng(seed: number): () => number;
export function shatterKind(p: number): "big" | "mid" | "small";
export let lastCapture: { cell: number; piece: number; seed: number; grain: number | null } | null;
export function shardsOf(p: number, seed?: number, grain?: number | null): Shard[];
export function shatterAt(shards: Shard[], k: number, step: number, r: number): { x: number; y: number; z: number; a: number; alpha: number }[];
export function xqCapture(A: CapHand, o: { cell: number; piece: number; by?: string; seed?: number; grain?: number | null }): CapPart | null;
export function xqCaptureAlone(A: CapHand, o: { cell: number; piece: number; by?: string; seed?: number; grain?: number | null }): boolean;
export function floatPlan(n: number): { lead: number; gap: number; total: number };
export function floatPose(t: number, i: number, n: number): { phase: "wait" | "lift" | "fly" | "in"; h: number; k: number; scale: number; alpha: number };
export function fadePose(t: number, i: number, n: number, less?: boolean): { h: number; alpha: number };
export function goCapture(A: Hand, o: { cells: number[]; color: number; slot: string; at?: number; from?: number; count?: number | null }): boolean;
export function slotTarget(key: string): { el(): any; rect(): any } | null;
export function rectOf(el: any): any;
export function paintSlot(el: any): void;
