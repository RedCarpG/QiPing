// xiangqi-play.js 的类型（测试用；只写测试碰到的那几样）。
export interface XiangqiPlay {
  setup(moves: number[], opts?: Record<string, unknown>): void;
  stop(): void;
  snapshot(): { moves: number; over: boolean; [k: string]: unknown };
  readonly started: boolean;
  /** 性子：带着性子下时她现在的情绪，不带是 null。 */
  readonly temper: string | null;
  inProgress(any?: boolean): boolean;
  ownMoves(): number;
  drawBoard(): void;
  /** 换签（U1）：认输不再问一次；回到还没开局。 */
  resignNow(): void;
  idle(): void;
  /** 封盘（U2）。 */
  sealGame(): void;
  unsealGame(stillPaused?: boolean): void;
  freeze(): Record<string, unknown> | null;
  thaw(s: Record<string, unknown>): void;
  readonly over: boolean;
  /** 页面要动画都停下（换页、收起时）。 */
  halt(): void;
  resize(px: number): void;
  pause(): void;
  /** 插件说试探局要换一级（rung-switch）。 */
  switchRung(rung: string): void;
  /** 复盘时画棋盘：从开局摆到第 at 步，line 接着摆出来。 */
  drawReview(o: { fen?: string; moves: number[]; at: number; you?: number; line?: number[] | null; step?: number; jieqi?: unknown; reveal?: boolean; good?: boolean; selected?: number | null; targets?: number[]; noLast?: boolean; crossed?: number; walk?: { seq: number; dir: number } | null }): void;
}
export function createXiangqi(ctx: Record<string, any>): XiangqiPlay; // eslint-disable-line @typescript-eslint/no-explicit-any
export const XQ_HANDICAPS: import("./xiangqi-rules.js").Handicap[];
export { HANDICAP_NAMES } from "./xiangqi-rules.js";
export function xqLevelNote(level: string): string;
