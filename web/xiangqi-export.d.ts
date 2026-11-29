// xiangqi-export.js 的类型。
export interface ExportMeta {
  fen?: string;
  you: string;
  result: "you" | "her" | "draw" | null;
  reason?: string;
  resigned?: boolean;
  herResigned?: boolean;
  mode: string;
  level: string;
  xqHandicap?: string;
  giver?: string;
  startedAt?: number;
}
export function toText(meta: ExportMeta, moves: number[]): string;
export function toPgn(meta: ExportMeta, moves: number[]): string;
export function parsePgn(text: string): { tags: Record<string, string>; fen: string; moves: number[]; result: string };
export function exportName(meta: ExportMeta): string;
