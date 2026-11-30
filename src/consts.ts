// 棋枰各处共用的常量：小窗名、通知来源、三种棋、难度、玩法、围棋路数和让子上限、纪录名、问她的字数上限。

import { LEVEL_NAME, type Mode } from "./talk-text.js";

export const WINDOW = "board";
/** 她的台词登记在这个通知来源下（plugin.json 的 contributes.sources）。 */
export const SOURCE = "board-games";
export const LEVELS = ["easy", "normal", "hard"] as const;
export type Level = (typeof LEVELS)[number];
export { LEVEL_NAME };
export const MODES = ["play", "guide"] as const;
/** 现在有的棋。 */
export const GAMES = { gomoku: "五子棋", go: "围棋", xiangqi: "象棋" } as const;
export const GO_SIZES = [9, 13, 19] as const;
/** 每种路数最多让几子（和 web/go-rules.js 的 MAX_HANDICAP 一样）。 */
export const GO_MAX_HANDICAP: Record<number, number> = { 9: 4, 13: 5, 19: 9 };
/** 围棋一局最多记这么多手（19 路正常 200–300 手，留足打劫、悔棋）。 */
export const GO_MAX_TURNS = 1200;
export type GameId = keyof typeof GAMES;
/** 成绩的名字（「扩展 ▸ 小游戏」那一行写着）：只算对弈的认真、全力两档。 */
export const RECORD_STREAK = "最长连胜";
export const RECORD_FASTEST = "最快赢她";
/** 象棋的成绩（最多 12 字）。 */
export const XQ_STREAK = "象棋最长连胜";
export const XQ_FASTEST = "最快将死她";
/** 侧边栏里你打的字最多这么长。 */
export const ASK_MAX = 200;

export type AskPreset = "this-move" | "losing" | "hint" | "why";
/** 「跟着你」管的三种棋。 */
export type AdaptGame = "gomoku" | "xiangqi" | "go";

// 页面发来的值先过这几个（protocol.ts、prefs.ts 都用）
export const int = (v: unknown, max: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(max, Math.round(v))) : null);
export const isLevel = (v: unknown): v is Level => typeof v === "string" && (LEVELS as readonly string[]).includes(v);
export const isMode = (v: unknown): v is Mode => typeof v === "string" && (MODES as readonly string[]).includes(v);
export const isGame = (v: unknown): v is GameId => typeof v === "string" && Object.hasOwn(GAMES, v);
