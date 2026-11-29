export const COLOPHON_CHARS: string;
export function cnNum(n: number): string;
export function cnDay(d: number): string;
export function shichen(hour: number): string;
export type EndData = {
  game: string;
  result?: string;
  resigned?: boolean;
  herResigned?: boolean;
  reason?: string;
  /** 你求和、她接了（五子棋、围棋）。 */
  agreed?: boolean;
  moves?: number;
  margin?: number | null;
  timeout?: boolean;
  herColor?: string;
  mode?: string;
  level?: string;
  jieqi?: boolean;
};
export function endHead(d: EndData): string;
export function endFacts(d: EndData, ms?: number | null): string;
export function colophon(d: EndData, date: Date): string;
