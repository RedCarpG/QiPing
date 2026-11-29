// feel-physics.js 的类型（测试从 TypeScript 引它时用这份）。
export interface Body {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  a?: number;
  va?: number;
}
export const PHYS: Readonly<{ g: number; air: number; e: number; mu: number; spinDrag: number; dt: number; rest: number }>;
export const LIMITS: Readonly<{ shards: number; pushed: number }>;
export const TREMBLE_MAX: Readonly<{ amp: number; dur: number }>;
export function simulate(bodies: Body[], tMs: number, P?: typeof PHYS): (Body & { a: number; va: number; rest: boolean })[];
export function springKick(tMs: number, o?: { w?: number; zeta?: number }): number;
export function springStep(tMs: number, o?: { w?: number; zeta?: number }): number;
export function tremble(tMs: number, at: number, amp: number, dur?: number, freq?: number): [number, number];
export function follow(target: (tMs: number) => [number, number], tMs: number, o?: { k?: number; c?: number }): { x: number; y: number; vx: number; vy: number };
