// feel-moves.js 的类型（测试从 TypeScript 引它时用这份）。
export type Motion = "normal" | "less" | "off";
export interface Pose {
  dx: number;
  dy: number;
  h: number;
  squash: number;
  tilt: [number, number];
  press: number;
  impact: number;
}
export const DUR: { drop: number; dropLess: number; doubt: number; carry: number; carryLess: number; put: number };
export const DOUBT: { ms: number; gap: number; decisive: number };
export function clamp(v: number, a?: number, b?: number): number;
export function dropCurve(
  t: number,
  o?: { h0?: number; fall?: number; bounce?: number; settle?: number; press?: number; hang?: number; rise?: number; less?: boolean },
): { h: number; squash: number; landed: boolean };
export function rock(kt: number, amp?: number): [number, number];
export function pressOf(t: number, at: number): number;
export function gomokuDrop(t: number, o?: { dir?: number; motion?: Motion }): Pose;
export function goDrop(t: number, o?: { dir?: number; motion?: Motion; rot?: number }): Pose & { touch: number };
export function goApproach(dir: number, free: (dx: number, dy: number) => boolean): number;
export function doubtDrop(t: number, o?: { ax?: number; ay?: number; motion?: Motion }): Pose;
export function nearKick(t: number, impact: number, d: number, o?: { hop?: number; push?: number }): { push: number; h: number };
export function nearOf(cells: ArrayLike<number>, size: number, i: number, R?: number): { i: number; v: number; d: number; ux: number; uy: number }[];
export function breath(t: number, a?: number): { ox: number; oy: number; lift: number; tilt: [number, number] };
export function selectPose(t: number, motion?: Motion): { h: number; ox: number; oy: number; tilt: [number, number]; settled: boolean };
export function putDown(t: number, h0: number): number;
export function carry(
  t: number,
  o: { fx: number; fy: number; tx: number; ty: number; h0?: number; motion?: Motion },
): { x: number; y: number; h: number; squash: number; impact: number; done: boolean };
export function carryDur(h0?: number, motion?: Motion): number;
export function herDoubts(o?: { ms?: number; best?: number | null; second?: number | null; fast?: boolean; loose?: number }): boolean;
export function createSpring(o?: { k?: number; c?: number }): {
  at(t: number): { x: number; y: number; vx: number; vy: number; still: boolean };
  place(t: number, x: number, y: number): void;
  retarget(t: number, x: number, y: number): void;
  target(): [number, number];
};
