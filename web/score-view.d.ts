export const TREND_MAX: number;
export const STREAK_HOT: number;
export interface KindScore {
  kind: string;
  you: number;
  her: number;
  draw: number;
  total: number;
  rate: number | null;
  streak: number;
  best: number;
  streakOf: string;
}
export function kindScore(stats: any, kind: string): KindScore;
export function kindTrend(rows: any[], kind: string): ("you" | "her" | "draw")[];
export function renderScore(root: HTMLElement, stats: any, rows: any[], opts: { onNew: () => void }): void;
