// gomoku-export.js 的类型。
export interface GomokuExportMeta {
  you: string;
  result: "you" | "her" | "draw" | null;
  resigned?: boolean;
  herResigned?: boolean;
  mode?: string;
  level?: string;
  startedAt?: number;
}
export function toText(meta: GomokuExportMeta, moves: number[]): string;
export function parseText(text: string): { moves: number[]; result: string | null };
export function exportName(meta: { startedAt?: number }): string;
