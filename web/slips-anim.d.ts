// slips-anim.js 的类型（测试从 TypeScript 引它时用这份）。
export const SLIP_IN_MS: number;
export const SLIP_STAGGER_MS: number;
export const SLIP_OUT_MS: number;
export function slipsKey(dir: string, texts: string[]): string;
export function slipsDiff(before: string[], after: string[]): { stay: string[]; add: string[]; drop: string[] };
export function slipsAnim(deps: { motion: () => "normal" | "less" | "off" }): { after(slips: HTMLElement, wrap: HTMLElement): void; ghosts(): number };
