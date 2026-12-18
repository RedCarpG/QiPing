// anim-clock.js 的类型（测试从 TypeScript 引它时用这份）。
export const ANIM_STEP: number;
export function animStep(dt: number, frameMs?: number): number;
export function createAnimClock(o?: { wall?: () => number; frameMs?: number; start?: number }): { now(): number; resync(): void };
