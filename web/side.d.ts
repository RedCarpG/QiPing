// web/side.js 的类型（测试用；只写测试里用到的）。
/** 书法写这一句：短（≤ 40 字）、马善政里都有这些字。 */
export function brushable(text: string): boolean;
/** 最新一句的书法头：切得出回 { head, rest }，整句短的 rest 是空的，切不出回 null。 */
export function brushHead(text: string): { head: string; rest: string } | null;
/** 复盘里不是转折点的那一手：「第 7 手 J6 · 做活三 · 差 2 分」「第 9 手她 H6 · 连五」。 */
export function plyLine(ply: { turn: number; by: "you" | "her"; cell: number; label: string; score: number; diff?: number; best: { cell: number; label?: string }[] }): string;
