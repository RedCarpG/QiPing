// feel-sound.js 的类型（测试从 TypeScript 引它时用这份）。
export function dropSound(o: { kind: "gomoku" | "go"; by?: string; doubt?: number | null; cell?: number }): boolean;
export function keySound(o?: { by?: string }): boolean;
export function kindOf(p: number): string;
export function shardsOf(p: number): number;
export function moveSound(o: {
  piece: number;
  eaten?: number;
  by?: string;
  h0?: number;
  doubt?: boolean;
  dragged?: boolean;
  check?: { kind: string; mover: boolean } | null;
  lag?: number;
}): void;
export function goCaptureSound(n: number, at: number): void;
export const END_HIT: Readonly<{ win: number; lose: number; draw: number; resign: number }>;
export function endSound(scene: "win" | "lose" | "draw" | "resign", lead?: number): boolean;
export const PIN_AFTER: number;
export function pinSound(): boolean;
export function blockSound(): boolean;
export function illegalSound(key: string): boolean;
