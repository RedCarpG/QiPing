// primer-xq-bank.js 的类型（插件、测试从 TypeScript 引它时用）。
export interface PrimerLesson {
  id: string;
  name: string;
  goal: string;
  talk: string[];
  rule: string;
}
export interface PrimerGoal {
  capture?: string | string[];
  minWorth?: number;
  safe?: boolean;
  to?: string | string[];
  check?: boolean;
  answer?: "dodge" | "block" | "capture" | "any";
  noLoss?: boolean;
  piece?: string;
  keep?: string;
  notTarget?: [string, string];
  canTake?: [string, string];
  emptyCannon?: boolean;
  fewerKing?: boolean;
  guarded?: string;
  mate?: number;
  stalemate?: boolean;
  shape?: "knightCannon" | "doubleCannon" | "smother" | "trough" | "double";
  book?: boolean;
  soft?: boolean;
  develop?: string[];
}
export interface PrimerPuzzle {
  id: string;
  lesson: string;
  role: "try" | "drill" | "final" | "exam";
  kind: "square" | "targets" | "why" | "choice" | "move" | "game";
  ask: string;
  hints: [string, { mark?: string[] }, { demo?: string[] }] | unknown[];
  fen?: string;
  place?: string;
  moves?: string[];
  squares?: string[];
  all?: boolean;
  expect?: number;
  from?: string;
  to?: string;
  pick?: "blocker" | "reason";
  reasons?: string[];
  quiet?: boolean;
  capturesOnly?: boolean;
  rule?: "first" | "badOpening";
  options?: { text: string; wrong?: string; red?: boolean; move?: string }[];
  goal?: PrimerGoal;
  steps?: number;
  max?: number;
  show?: string[];
  miss?: string;
  wrongAt?: Record<string, string>;
}
export const MATE_SHAPES_TEXT: Record<string, string>;
export const LESSONS: PrimerLesson[];
export const NUMERALS: string[];
export function lessonTitle(k: number): string;
export const PUZZLES: PrimerPuzzle[];
export const FINAL_EXAM: string[];
export function lessonPuzzles(id: string): PrimerPuzzle[];
export function examOf(id: string): PrimerPuzzle | null;
export function puzzleById(id: string): PrimerPuzzle | null;
export function lessonIndex(id: string): number;
