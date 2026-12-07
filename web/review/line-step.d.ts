// line-step.js 的类型（测试从 TypeScript 引它时用这份）。
export type LineStepSaved = { show: string | null; at: number; k: number };
export const LINE_MAX: number;
export function stepOf(saved: LineStepSaved | null | undefined, show: string | null, at: number, len: number): number;
export function stepTo(saved: LineStepSaved | null | undefined, show: string | null, at: number, len: number, to: number): LineStepSaved | null;
