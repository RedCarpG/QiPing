// activate()（src/index.ts）里好几块共用、会改的状态的类型。

import type { BoardGame, GameOutcome } from "./bond.js";
import type { LedgerItem } from "./ledger.js";
import type { GoLive, Live } from "./live.js";
import type { Prefs } from "./prefs.js";
import type { FromPage } from "./protocol.js";
import type { SealGame } from "./seals.js";
import type { Stats } from "./stats.js";
import type { StyleData } from "./style-notes.js";
import type { XqLive } from "./xiangqi.js";

/**
 * activate() 里好几块共用、会改的状态（原来是各自的 let）：现在这一局（三种棋各一个，只有一个不是 null）、开局那一条、
 * 页面的样子、偏好、成绩……拆出去的块拿着 S 读写。只有一两块用的状态不放这里，跟着那块走。
 */
export interface ActivateState {
  stats: Stats;
  prefs: Prefs;
  style: StyleData;
  activeStart: Extract<FromPage, { type: "game-start" }> | null;
  activeSnap: { game: SealGame; snap: Record<string, unknown> } | null;
  replaying: { recordId: string | null } | null;
  ready: boolean;
  live: Live | null;
  goLive: GoLive | null;
  xqLive: XqLive | null;
  viewingLive: boolean;
  gameStart: number;
  openedAway: number | null;
  debugPin: Partial<Record<BoardGame, number>>;
}

/** 一局交给棋缘的结果：算没算、这局出没出师；Q3 要的：棋缘的结算、这一局真记下的旧事。 */
export interface Settled {
  counted: boolean;
  graduated: boolean;
  out?: GameOutcome;
  kept?: LedgerItem[];
}
