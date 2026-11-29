// feel-haze.js 的类型（「L4」象棋硝烟）。
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Sky } from "./feel-lighting.js";
import type { CheckKindName } from "./feel-moments.js";

type Point = { x: number; y: number; step: number };
type Adapter = { point(i: number): Point };
export const HAZE: Readonly<{
  smoke: number; dim: number; ash: number; capAsh: number; max: number; dur: number; lessDur: number; r0: number; r1: number; r1Bing: number; grow: number; hold: number;
  dimIn: number; dimHold: number; dimOut: number; dust: number; capSmoke: number; capR0: number; capR1: number; capDur: number; end: number;
}>;
export const ASH_MAX: number;
export function hazeScene(): { sky: Sky; dark: boolean } | null;
export function hazeOn(m?: string): boolean;
export function hazeTint(sky: { phase: number; weather: string } | null, dark?: boolean): { smoke: number[]; lit: number[]; dust: number[]; ash: number[]; dim: number[] };
export function checkHaze(t: number, kind: CheckKindName, m?: string): { smoke: number; r: number; tt: number; dim: number; dust: number };
export function capHaze(k: number): { smoke: number; r: number };
export function endHaze(t: number): number;
export type Flake = { th: number; rr: number; z0: number; delay: number; life: number; v: number; wob: number; wf: number; ph: number; spin: number; rot: number; size: number; shape: number[] };
export function ashFlakes(n: number, seed: number, span?: number): Flake[];
export function ashAt(f: Flake, u: number, o: { cx: number; cy: number; step: number; rad: number }): { x: number; y: number; z: number; rot: number; a: number } | null;
export function drawAsh(g: any, flakes: Flake[], u: number, o: { cx: number; cy: number; step: number; rad: number }, color: number[]): number;
export const hazeLog: { checks: number; caps: number; endFrames: number; lastAsh: number; lastDim: boolean; lastDust: boolean; peakAsh: number };
export function xqCheckHaze(A: Adapter, o: { king: number; from: number; kind: CheckKindName }): { end(): void; live(): boolean } | null;
export function capHazePart(P: Point, seed?: number): { draw(c: any, k: number): void } | null;
export function drawEndHaze(c: any, t: number): boolean;
