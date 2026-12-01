// web/side.js 的类型（测试用；只写测试里用到的）。
/** 书法写这一句：短（≤ 40 字）、马善政里都有这些字。 */
export function brushable(text: string): boolean;
/** 最新一句的书法头：切得出回 { head, rest }，整句短的 rest 是空的，切不出回 null。 */
export function brushHead(text: string): { head: string; rest: string } | null;
/** 复盘里不是转折点的那一手：「第 7 手 J6 · 做活三 · 差 2 分」「第 9 手她 H6 · 连五」。 */
export function plyLine(ply: { turn: number; by: "you" | "her"; cell: number; label: string; score: number; diff?: number; best: { cell: number; label?: string }[] }): string;
/** 棋录小节头：今天、昨天，再早写「月-日」（按本地午夜算）。 */
export function dayText(ts: number, now?: number): string;
/** 棋录每行左边的棋种小字印：五 / 围 / 象 / 揭。 */
export function kindSeal(r: { game?: string; jieqi?: boolean }): string;
/** 转折点那一行的短写法：手数、着法、为什么；认不出来回 null。 */
export function tpShort(text: string): { n: number; what: string; why: string } | null;
export function tpLine(node: HTMLElement, text: string): void;
