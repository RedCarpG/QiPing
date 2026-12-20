export type Board = { x: number; y: number; s: number };
export type Prop = { type: string; x: number; y: number; [k: string]: any };
export type Move = { from: Prop | null; to: Prop | null };

export const SETTLE_MS: number;
export function planGlide(prev: { props: Prop[]; board: Board }, next: { props: Prop[]; board: Board }): Move[];
export function propId(p: Prop): string;
export function createPropGlide(o: {
  box: HTMLElement;
  dark: () => boolean;
  done: () => void;
  lit?: () => boolean;
  sprite?: (p: Prop, ready: () => void) => { cv: HTMLCanvasElement; side: number } | null;
}): {
  start(moves: Move[], prev: Board, next: Board): void;
  settle(moves: Move[], prev: Board, next: Board, ms: number): void;
  retarget(moves: Move[], next: Board): void;
  play(t: { ms: number; delay: number; ease: string; dx: number; dy: number }): void;
  finish(): void;
  stop(): void;
  busy(): boolean;
  has(p: Prop): boolean;
};
export function splitFar(moves: Move[], max: number): Move[];
