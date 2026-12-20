// activate()（src/index.ts）里各块都要的那十几样，建一次、传给拆出去的各个 host：
// 各 host 的 deps 写成 `Ctx & { 只有它要的几样 }`（或者 Pick<Ctx, …>），不用每块把这些再列一遍。
// 读写共用的状态用 ctx.S（src/state.ts）。

import type { CirraHost, PluginTalkRequest } from "cirra-plugins-kit/api";
import type { Access } from "./access.js";
import type { BondStore } from "./bond.js";
import type { Face } from "./finale.js";
import type { LedgerStore } from "./ledger.js";
import type { ToPage } from "./protocol.js";
import type { Records } from "./records.js";
import type { ActivateState } from "./state.js";
import type { TalkHost } from "./talk-host.js";

/** 叫她用模型说一句时的附加（index.ts 的 speak）。 */
export interface SpeakExtra {
  /** 关键时刻（照 talk-pace.ts 的节奏）。 */
  moment?: boolean;
  at?: number;
  question?: { text: string; via: "sidebar" };
  onEnd?: (text: string | null) => void;
  see?: { recordId: string; turn: number };
  lead?: string;
}

export interface Ctx {
  cirra: CirraHost;
  /** 推给小窗页面。 */
  post(m: ToPage): void;
  now(): number;
  rng(): number;
  /** 共用、会改的状态。 */
  S: ActivateState;
  records: Records;
  talk: TalkHost;
  /** 按棋缘开的东西（src/access.ts）。 */
  access(): Access;
  bond: BondStore;
  ledger: LedgerStore;
  saveBond(): unknown;
  saveLedger(): unknown;
  sendBond(): void;
  /** 说一句台词（lines.ts），记进这一局。 */
  sayLine(id: string, values?: Record<string, string | number>, kind?: string, record?: boolean, face?: Face, lead?: string): string | null;
  /** 「为什么」「提示」：算法那一句马上说，不叫模型（index.ts 的 answerNow）。 */
  answerNow(kind: "asked" | "hint", question: string, text: string): void;
  /** 叫她用模型说一句。 */
  speak(req: Omit<PluginTalkRequest, "onText">, extra?: SpeakExtra): void;
  /** 把局面推给主线（桌宠输入框里问到棋时她看得到）。 */
  pushContext(): void;
}
