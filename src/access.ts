// 「能不能用某样东西」只看这一处（docs/board-games/debug-mode.md「调试模式」）：按棋缘解锁的玩法、花样、关主、游历入口、邀约……
// 插件里所有按棋缘判断的地方都问 Access（can / reach / stage），页面不各算各的：插件把 accessView 推过去（{ type: "access" }）。
//
// 两样东西分开：
//   · can(f) / reach(n)：能不能用。平时照存档（她提过的解锁、到了哪一段）；调试模式打开时一律能用。
//   · stage：她照哪一段说话（开局那句、语气、学你的比例）。平时是真的那一段；调试时可以「把棋缘当作」某一段。
// 没有模型（docs/standalone.md §11、§15）：棋缘藏起来（hidden），按棋缘开的玩法一律能用（她提议、她说的那几样除外，见 TALK_FEATURES），
// 她照「初识」说话；real 照旧是存档里那一段，棋缘照旧在后台记，接上模型接着往下走。
// real 永远是存档里真的那一段：记事、解锁卡、收进棋谱本「那时你们是……」都用它。调试模式不改存档（见 bond.ts 的 holdBond）。

import { INVITE } from "./invite.js";
import { JOURNEY_STAGE } from "./journey.js";
import { STAGES, UNLOCKS, hasUnlock, type BondData } from "./bond.js";

/**
 * 只按「到了哪一段」开的（不用她先提）。加新的往这里加一行：
 * journey 游历入口（熟识）、invite 她约你（老对手）。
 * 游历的关主、奇遇格按「第几段」开，在 journey.ts 里走 reach(n)（关主表里自己写着几段）。
 */
export const STAGE_FEATURES = {
  journey: JOURNEY_STAGE,
  invite: INVITE.stage,
} as const;

/** 她提过才开的（bond.ts 的 UNLOCKS：学你、开局起名、赌一盘、快棋、三局两胜、连珠禁手、镜子局……）。 */
export type UnlockFeature = (typeof UNLOCKS)[number]["id"];
export type StageFeature = keyof typeof STAGE_FEATURES;
export type Feature = StageFeature | UnlockFeature;

/**
 * 没有模型时也不开的：她提议、她开口说的（赌一盘、约你、提旧事、起名、评语、每月那句）。没有模型她说不了，开了也说不通。
 * 剩下的（游历、关主、揭棋、快棋、三局两胜、连珠禁手、镜子局、学你）一开始就能选。
 */
export const TALK_FEATURES: readonly Feature[] = ["wager", "wager2", "wager3", "invite", "recall", "naming", "critique", "month"];

export const FEATURES: readonly Feature[] = [...UNLOCKS.map((u) => u.id), ...(Object.keys(STAGE_FEATURES) as StageFeature[])];

/** 设置里「调试（Debug）」那一节：开没开、把棋缘当作哪一段（null：照实际）。 */
export interface DebugPrefs {
  on: boolean;
  as: number | null;
}
export const DEBUG_OFF: DebugPrefs = { on: false, as: null };

export interface Access {
  /** 调试模式开着。 */
  readonly debug: boolean;
  /** 棋缘藏起来（没有模型）：页面不出棋缘页，她不提棋缘的事。 */
  readonly hidden: boolean;
  /** 她照哪一段说话（调试时是「当作」的那一段）。 */
  readonly stage: number;
  /** 存档里真的那一段。 */
  readonly real: number;
  /** 这一样能不能用。 */
  can(f: Feature): boolean;
  /** 按棋缘算，到没到第 n 段（调试时都到）。 */
  reach(n: number): boolean;
}

const clampStage = (n: number) => Math.max(0, Math.min(STAGES.length - 1, Math.round(n)));
const isStageFeature = (f: string): f is StageFeature => Object.prototype.hasOwnProperty.call(STAGE_FEATURES, f);

/**
 * 照存档和调试设置算一份（便宜，每次用的时候现算，不缓存）。
 * o.noModel：说不了模型（单独运行；Cirra 里要主线给一个稳定的「配没配聊天模型」，还没有时当作有）。调试模式开着时照调试（什么都能用、棋缘照出）。
 */
export function accessOf(d: Pick<BondData, "stage" | "unlocked">, dbg: DebugPrefs = DEBUG_OFF, o: { noModel?: boolean } = {}): Access {
  const debug = !!dbg.on;
  const real = clampStage(d.stage);
  const hidden = !debug && !!o.noModel;
  const stage = debug && dbg.as !== null && Number.isFinite(dbg.as) ? clampStage(dbg.as) : hidden ? 0 : real;
  return {
    debug,
    hidden,
    stage,
    real,
    can: (f) => debug || (hidden ? !TALK_FEATURES.includes(f) : isStageFeature(f) ? real >= STAGE_FEATURES[f] : hasUnlock(d, f)),
    reach: (n) => debug || hidden || real >= n,
  };
}

/**
 * 推给页面的那一份：页面照 can 开关玩法、花样、游历入口，照 debug 挂「调试」印。
 * debuggable 为假（单独运行、地址没带 ?debug）：设置里不出调试开关。
 */
export function accessView(a: Access, dbg: DebugPrefs = DEBUG_OFF, debuggable = true) {
  const can: Record<string, boolean> = {};
  for (const f of FEATURES) can[f] = a.can(f);
  return { debug: a.debug, debuggable, hidden: a.hidden, as: a.debug ? dbg.as : null, stage: a.stage, real: a.real, stageName: STAGES[a.stage]?.name ?? "", can };
}

/** 调试设置从 prefs.json / 页面来的：认不出的当关着。 */
export function cleanDebug(raw: unknown): DebugPrefs {
  if (!raw || typeof raw !== "object") return { ...DEBUG_OFF };
  const o = raw as Record<string, unknown>;
  const as = typeof o.as === "number" && Number.isFinite(o.as) ? clampStage(o.as) : null;
  return { on: o.on === true, as };
}

/**
 * 新局笺「细则」里的花样（她提过才有）。刚解锁的那一样：下一次打开新局笺时细则自动展开一次、按钮带一个小点（
 * docs/board-games-ui.md）。「看没看过」存在偏好的 seenNew 里（页面看过了写回来）。
 */
export const SHEET_VARIANTS = ["blitz", "series", "renju", "mirror"] as const satisfies readonly UnlockFeature[];

/**
 * 偏好里还没有 seenNew 的（旧存档、新装的）：现在已经开了的花样都算看过，免得升级以后老花样全带小点。
 * 照存档里真的算（不看调试模式：调试开着时什么都能用，那不算解锁）。
 */
export function seedSeenNew(d: Pick<BondData, "stage" | "unlocked">): string[] {
  const real = accessOf(d);
  return SHEET_VARIANTS.filter((id) => real.can(id));
}

/** 偏好里的 seenNew 从 prefs.json / 页面来的：只留认得的花样、去重；不是数组回 undefined。 */
export function cleanSeenNew(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return SHEET_VARIANTS.filter((id) => raw.includes(id));
}
