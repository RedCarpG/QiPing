// go-export.js 的类型。
import type { Game } from "./go-rules.js";
export interface GoExportMeta {
  size?: number;
  handicap?: number;
  komi?: number;
  you: string;
  result: "you" | "her" | "draw" | null;
  margin?: number;
  resigned?: boolean;
  herResigned?: boolean;
  /** 限时里你那炷香烧完了。 */
  timeout?: boolean;
  mode?: string;
  level?: string;
  startedAt?: number;
}
export function sgfPoint(cell: number, n: number): string;
export function sgfCell(s: string, n: number): number | null;
export function toSgf(meta: GoExportMeta, moves: number[], comments?: Record<number, string>): string;
export function parseSgf(text: string): {
  props: Record<string, string[]>;
  size: number;
  komi: number;
  handicap: number;
  black: number[];
  white: number[];
  moves: number[];
  colors: ("B" | "W")[];
  result: string | null;
  comments: Record<number, string>;
  game: Game;
};
export function exportName(meta: { size?: number; startedAt?: number }): string;
