// pins.js 的类型。
export const PINS: readonly { readonly name: string; readonly words: string }[];
export const PIN_GATES: Readonly<{ gomoku: readonly string[]; xiangqi: readonly string[]; go9: readonly string[] }>;
export function pinOfRung(kind: "gomoku" | "xiangqi" | "go9", rungId: string): number | null;
export function bossPinName(kind: "gomoku" | "xiangqi" | "go9", rungId: string): string;
