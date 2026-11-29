// renju.js 的类型（测试从 TypeScript 引它时用这份）。
export type Forbid = "long" | "44" | "33";
export const FORBID_NAME: { long: string; "44": string; "33": string };
/** 黑下在空格 i 是不是禁手（不改 cells）。 */
export function forbidden(cells: ArrayLike<number>, i: number): Forbid | null;
/** 盘上黑下了是禁手的空格。 */
export function forbiddenPoints(cells: ArrayLike<number>): number[];
