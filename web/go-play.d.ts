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
  readonly thinking: boolean;
}
export function createGo(ctx: unknown): GoPlay;
