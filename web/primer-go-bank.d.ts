// primer-go-bank.js 的类型（插件、测试从 TypeScript 引它时用）。
import type { PrimerLesson } from "./primer-xq-bank.js";
export type { PrimerLesson };
export interface GoGoal {
  capture?: string[];
  minCaptured?: number;
  moreLibs?: string;
  newAtari?: boolean;
  escape?: string;
  ladder?: string;
  life?: "alive" | "dead";
  defender?: "x" | "o";
  target?: string[];
  region?: string[];
}
export interface GoPuzzle {
  id: string;
  lesson: string;
  role: "try" | "drill" | "final" | "exam";
  kind: "points" | "move" | "choice" | "game";
  ask: string;
  hints: unknown[];
  board?: string[];
  turn?: "x" | "o";
  ko?: string;
  focus?: [string, string];
  rule?: string;
  of?: string;
  at?: string;
  color?: "x" | "o";
  one?: boolean;
  verify?: "dead" | "falseEye";
  eye?: string;
  squares?: string[];
  expect?: number;
  goal?: GoGoal;
  goals?: GoGoal[];
  reply?: "life" | "ladder" | "save";
  steps?: number;
  max?: number;
  toPlay?: "x" | "o";
  target?: string[];
  region?: string[];
  dead?: string[];
  options?: { text: string; value: unknown; wrong?: string }[];
  miss?: string;
  wrongAt?: Record<string, string>;
}
export const LESSONS: PrimerLesson[];
export const NUMERALS: string[];
export function lessonTitle(k: number): string;
export const PUZZLES: GoPuzzle[];
export const FINAL_EXAM: string[];
export function lessonPuzzles(id: string): GoPuzzle[];
export function examOf(id: string): GoPuzzle | null;
export function puzzleById(id: string): GoPuzzle | null;
export function lessonIndex(id: string): number;
