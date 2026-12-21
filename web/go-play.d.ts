// go-play.js 的类型（测试用；只写测试碰到的那几样）。
export const GO_SIZES: number[];
export function levelNote(level: "easy" | "normal" | "hard", size: number): string;
export interface GoPlay {
  start(by?: string, opts?: { herColor?: number }): void;
  setup(moves: number[], opts?: { score?: boolean }): void;
  stop(): void;
  snapshot(): { size: number; handicap: number; moves: number; you: number; her: number; phase: string; [k: string]: unknown };
  readonly started: boolean;
  readonly over: boolean;
  readonly moves: number;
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
  readonly thinking: boolean;
  /** 性子：带着性子下时她现在的情绪，不带是 null。 */
  readonly temper: string | null;
  /** 页面要动画都停下（换页、收起时）。 */
  halt(): void;
  resize(px: number): void;
  pause(): void;
  /** 插件说试探局要换一级（rung-switch）。 */
  switchRung(rung: string): void;
  /** 复盘时画棋盘：从开局摆到第 at 手，line 接着摆出来。 */
  drawReview(o: { size: number; handicap?: number; komi?: number; moves: number[]; at: number; line?: number[] | null; step?: number; own?: unknown; numbers?: boolean; good?: boolean; walk?: { seq: number; dir: number } | null }): void;
}
export function createGo(ctx: Record<string, any>): GoPlay; // eslint-disable-line @typescript-eslint/no-explicit-any
