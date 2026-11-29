// xiangqi-play.js 的类型（测试用；只写测试碰到的那几样）。
export interface XiangqiPlay {
  setup(moves: number[], opts?: Record<string, unknown>): void;
  stop(): void;
  snapshot(): { moves: number; over: boolean; [k: string]: unknown };
  readonly started: boolean;
  inProgress(): boolean;
  drawBoard(): void;
  /** 换签（U1）：认输不再问一次；回到还没开局。 */
  resignNow(): void;
  idle(): void;
  /** 封盘（U2）。 */
  sealGame(): void;
  unsealGame(stillPaused?: boolean): void;
  freeze(): Record<string, unknown> | null;
  thaw(s: Record<string, unknown>): void;
}
export function createXiangqi(ctx: unknown): XiangqiPlay;
