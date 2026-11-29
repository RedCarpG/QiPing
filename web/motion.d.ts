// motion.js 的类型（测试从 TypeScript 引它时用这份）。
export type Motion = "normal" | "less" | "off";
export const MOTIONS: readonly Motion[];
export function systemReduced(): boolean;
export function isMotion(m: unknown): m is Motion;
export function motion(): Motion;
export function still(): boolean;
export function full(): boolean;
export function setMotionPref(p: unknown): void;
export function onMotion(fn: (m: Motion) => void): () => boolean;
