// primer.js 的类型。
export interface PuzzleRecord {
  id: string;
  errors: number;
  level: number;
  demo: boolean;
  done: boolean;
  own: boolean;
  trace: unknown;
}
export function freshRecord(id: string): PuzzleRecord;
export function levelForErrors(n: number): number;
export class LessonRun {
  constructor(o: { lesson: string; puzzles: { id: string; kind: string }[]; mode?: "lesson" | "exam"; start?: number; intro?: boolean });
  lesson: string;
  mode: "lesson" | "exam";
  records: PuzzleRecord[];
  index: number;
  intro: boolean;
  phase: "intro" | "try" | "talk" | "puzzle" | "done";
  tryRight: boolean;
  stuckSaid: boolean;
  readonly puzzle: { id: string; kind: string } | null;
  readonly record: PuzzleRecord | null;
  readonly last: boolean;
  wrong(): number;
  stuckNow(): boolean;
  hint(): number;
  solved(trace: unknown): PuzzleRecord;
  skip(): void;
  next(): string;
  dots(): { state: "own" | "demo" | "done" | "todo"; current: boolean }[];
  summary(): { id: string; kind: string; errors: number; demo: boolean; own: boolean; done: boolean }[];
  hardWon(): { seen: string; own: string } | null;
}
export function hardWonOf(rows: { id: string; kind: string; demo: boolean; own: boolean; errors: number }[]): { seen: string; own: string } | null;
