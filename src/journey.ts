// 游历（docs/board-games/journey-design.md §4，R2 五子棋、R3 象棋）：插件这一半——存（journey.json：正在走的一趟、最近 50 趟、局外留下的）、
// 核对（一关的输赢照页面报的事件重放一遍，web/journey/level.js）、局外成长（卡池、关主、奇遇格、「险途」几档，§4.6）、
// 给页面的那一份（journeyView）。一趟的状态机在 web/journey/run.js（页面、模拟共用）；这里只调它、存它。
// 她说什么、默契加多少由 src/index.ts 照 handle() 回的 events 去做（§5：没有主线 nextLeg 之前一趟当一局，模型只给开头、每关结束、关主）。
// 存档：journey*.json 自己的 v 还是 1（局外那几块没变）；正在走的一趟有自己的 v——1 是旧规矩（再来一次），2 是底子
// （干粮、起手卡、初 / 精、赌注，docs/board-games/journey-cards-redesign.md §2）。读到 v1 的一趟照旧规矩走完（run.js 按 run.v 分）。
// 一趟一种棋（§4.1）：每种棋一份 journey*.json（五子棋 journey.json，象棋 journey-xiangqi.json），各自的卡池、题库、关主、局外记录；
// 同时每种棋最多一趟在走。棋不一样的地方都在 Kit 里（GOMOKU_KIT、XIANGQI_KIT）。

import type { Access } from "./access.js";
import bankJson from "../web/puzzles/gomoku-win.json" with { type: "json" };
import xqMateJson from "../web/puzzles/xiangqi-mate.json" with { type: "json" };
import xqHoldJson from "../web/puzzles/xiangqi-hold.json" with { type: "json" };
import xqPlayJson from "../web/puzzles/xiangqi-play.json" with { type: "json" };
import goLifeJson from "../web/puzzles/go-life.json" with { type: "json" };
import { GO_BOSSES } from "../web/journey/go-her.js";
import { GO_NODES, GoPuzzleLevel, goPuzzleSolver, goRecheck, replayGo } from "../web/journey/go-level.js";
import type { GoPuzzle } from "../web/solvers/go.js";
import { GRADES, START_POOLS, UNLOCKS_BY, WAYS, cardById, cardsOf, offPool, waysMade, type JourneyGame } from "../web/journey/cards.js";
import { BAG_MAX, START_BAG, stoneById } from "../web/journey/bag.js";
import { BOSSES } from "../web/journey/her.js";
import { XQ_BOSSES } from "../web/journey/xq-her.js";
import { XQ_NODES, XqPuzzleLevel, replayXq, resignOk, xqPuzzleSolver, xqRecheck } from "../web/journey/xq-level.js";
import { JOURNEY_NODES, PuzzleLevel, puzzleSolver, recheckGen, replayLevel } from "../web/journey/level.js";
import { TYPE_NAME, nodeById } from "../web/journey/map.js";
import { skyFact, skyOfRun } from "../web/journey/weather.js";
import { placeFact } from "../web/poems.js";
import {
  JourneyError,
  RATIONS,
  SERIOUS,
  SERIOUS_MAX,
  UNDOS_MAX,
  choose,
  endRun,
  finishLevel,
  gradeOf,
  isV2,
  levelRules,
  newRun,
  pick,
  progress,
  puzzleRules,
  retry,
  runBoss,
  runMs,
  setPuzzle,
  stall,
  tea,
  useCard,
  type GoGrudge,
  type Run,
} from "../web/journey/run.js";
import { JsonFile, objectOf, type JsonFileOptions } from "./json-file.js";
import type { WinPuzzle } from "./puzzle.js";

export const BANK = bankJson as WinPuzzle[];
const BY_ID = new Map(BANK.map((p) => [p.id, p]));

/** 象棋的三份题库（bench/gen-xq-puzzles.mjs）：杀、守、局。 */
export interface XqMate {
  id: string;
  fen: string;
  n: number;
  first: string;
  level: number;
  src: string;
  seed: number;
  full: boolean;
}
export interface XqHold {
  id: string;
  fen: string;
  n: number;
  exact: number;
  lose: number;
  level: number;
  src: string;
  seed: number;
  rook?: number[];
}
export interface XqPlay {
  id: string;
  fen: string;
  ev: number;
  level: number;
  src: string;
  seed: number;
  rook?: number[];
}
export const XQ_BANK = { mate: xqMateJson as XqMate[], hold: xqHoldJson as XqHold[], play: xqPlayJson as XqPlay[] };
const XQ_MATE_BY_ID = new Map(XQ_BANK.mate.map((p) => [p.id, p]));

/** 围棋的死活题库（bench/gen-go-puzzles.mjs）。 */
export const GO_BANK = goLifeJson as GoPuzzle[];
const GO_BY_ID = new Map(GO_BANK.map((p) => [p.id!, p]));

/** 一种棋的游历和别的不一样的地方。 */
export interface Kit {
  game: JourneyGame;
  /** 这种棋叫什么（给她、对局记录）。 */
  name: string;
  /** choose() 挑题用的题库。 */
  bank: unknown;
  /** 一关的事件里一个着法 / 格子最大是多少（不含）、终局的盘多少格、每格最大值。 */
  cellMax: number;
  boardSize: number;
  /** 终局的盘还能是几格（围棋的小盘 7 路）。 */
  boardSizes?: number[];
  /** 一关的事件有哪几种。 */
  kinds: string[];
  pieceMax: number;
  /** 「解出 10 道」算几步（手）以上的题。 */
  hardN: number;
  puzzleN(id: string): number | null;
  judgePuzzle(run: Run, log: unknown[]): { ok: boolean; why?: string };
  /** 这道题在这一趟现在的规则下证不证得过（和页面再证用一样的求解器、一样多的节点）。 */
  provable(run: Run, q: unknown): boolean;
  judgeGame(run: Run, log: unknown[]): { ok: boolean; why?: string };
  bosses: { id: string; name: string; after: number; stage?: number; plain: string; style: string }[];
}
/** 游历什么时候能玩（§11 第 6 条：「熟识」以后）。 */
export const JOURNEY_STAGE = 1;
/** 记几趟。 */
export const HISTORY_MAX = 50;
/** 奇遇格：走完 2 趟、或者到了「棋友」。 */
const ODD_WALKED = 2;

export interface JourneyEntry {
  seed: number;
  serious: number;
  boss: string;
  /** clear 打通 · fail 输了 · quit 放弃。 */
  why: "clear" | "fail" | "quit";
  /** 走到第几层（0–5）、过了几关。 */
  layer: number;
  levels: number;
  /** 走过的格（种类）。 */
  path: string[];
  cards: string[];
  minutes: number;
  at: number;
}

export interface JourneyStats {
  /** 走完几趟（打通、输了都算；放弃不算）。 */
  walked: number;
  /** 打通几趟。 */
  cleared: number;
  /** 在关主「捉弄」那里赢过。 */
  beatTease: boolean;
  /** 一趟里不用「悔一手」打通过。 */
  cleanClear: boolean;
  /** 游历里解出的 5 手以上的题（题 id）。 */
  puzzles5: string[];
  /** 「险途」解锁到几档（打通第 t 档解锁 t + 1）。 */
  seriousMax: number;
}

export interface JourneyData {
  v: 1;
  active: Run | null;
  history: JourneyEntry[];
  stats: JourneyStats;
  /** 解锁了的卡（START_POOL 以外的）、她提过的（解锁时她说一句，提过不再提）。 */
  unlocked: string[];
  told: string[];
}

export const emptyJourney = (): JourneyData => ({
  v: 1,
  active: null,
  history: [],
  stats: { walked: 0, cleared: 0, beatTease: false, cleanClear: false, puzzles5: [], seriousMax: 0 },
  unlocked: [],
  told: [],
});

const num = (v: unknown, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v : d);
const strs = (v: unknown, max: number) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(-max) : []);

/** journey.json → 数据（格式不对抛错，JsonFile 放到一边）。正在走的那一趟看不懂就丢掉（不影响局外的）。 */
export function parseJourney(raw: unknown): JourneyData {
  const o = objectOf(raw);
  if (o.v !== 1) throw new Error(`不认得的版本 ${String(o.v)}`);
  const d = emptyJourney();
  const s = objectOf(o.stats ?? {});
  d.stats = {
    walked: Math.max(0, Math.floor(num(s.walked))),
    cleared: Math.max(0, Math.floor(num(s.cleared))),
    beatTease: s.beatTease === true,
    cleanClear: s.cleanClear === true,
    puzzles5: strs(s.puzzles5, 500),
    seriousMax: Math.max(0, Math.min(SERIOUS_MAX, Math.floor(num(s.seriousMax)))),
  };
  d.unlocked = strs(o.unlocked, 50).filter((id) => !!cardById(id));
  d.told = strs(o.told, 100);
  if (Array.isArray(o.history))
    d.history = o.history
      .filter((e): e is JourneyEntry => !!e && typeof e === "object" && typeof (e as JourneyEntry).seed === "number" && typeof (e as JourneyEntry).at === "number")
      .slice(-HISTORY_MAX);
  d.active = activeOf(o.active);
  return d;
}

/**
 * 正在走的那一趟：v1（旧规矩，照旧走完）、v2（底子）、v3（五子棋的棋袋）都认；别的版本、看不懂的丢掉。
 * v3 的袋子只留认识的棋子、最多 BAG_MAX 颗；空了就补成出发时的那一袋。
 * v2 多的两块（干粮、磨过的卡）不对就补成说得通的：干粮 1–3 份（走完了的可以是 0），磨过的只留手上有的。
 */
function activeOf(raw: unknown): Run | null {
  const a = raw as Run | null | undefined;
  if (!a || typeof a !== "object" || (a.v !== 1 && a.v !== 2 && a.v !== 3) || !a.map || !Array.isArray(a.map.layers) || typeof a.phase !== "string" || !Array.isArray(a.cards)) return null;
  if (a.v === 3) {
    const bag = strs(a.bag, BAG_MAX).filter((id) => stoneById(id));
    a.bag = bag.length ? bag : START_BAG.slice();
  }
  if (a.v >= 2) {
    const n = Math.floor(num(a.rations, RATIONS));
    a.rations = Math.max(a.end ? 0 : 1, Math.min(RATIONS, n));
    a.fine = strs(a.fine, 10).filter((id) => a.cards.includes(id));
    a.undos = Math.max(0, Math.min(UNDOS_MAX, Math.floor(num(a.undos))));
  }
  return a;
}

export class JourneyStore {
  data: JourneyData;
  private readonly file: JsonFile<JourneyData>;
  constructor(path: string, hooks: Pick<JsonFileOptions<JourneyData>, "report" | "clear" | "now">) {
    this.file = new JsonFile({ path, fallback: emptyJourney, parse: parseJourney, what: "游历", ...hooks });
    this.data = this.file.load();
  }
  save() {
    return this.file.save(this.data);
  }
}

// ── 局外 ─────────────────────────────

/** 只看局外记录就判得了的解锁条件（棋缘那一头的另算）。 */
const statsMet = (d: JourneyData): Record<string, boolean> => {
  const s = d.stats;
  return {
    walked1: s.walked >= 1,
    walked2: s.walked >= 2,
    walked3: s.walked >= 3,
    cleared1: s.cleared >= 1,
    beatTease: s.beatTease,
    cleanClear: s.cleanClear,
    puzzles10: s.puzzles5.length >= 10,
  };
};

/**
 * 现在的卡池：一开始的 + 解锁了的 + 照局外记录已经够条件的（五子棋改成按路数解锁以后，老玩家走过的趟数早就够了，
 * 不用等下一趟走完才拿到新的那几张；她在那一趟走完时照旧提一句）。以前一张一张解锁过的都在 d.unlocked 里，不会丢。
 */
export const poolOf = (d: JourneyData, kit: Kit = GOMOKU_KIT) => {
  const start = START_POOLS[kit.game];
  const met = statsMet(d);
  const due = UNLOCKS_BY[kit.game].filter((u) => met[u.when]).map((u) => u.card);
  // 退役的、挪出卡池的（老存档的 d.unlocked 里可能还有「复盘券」）不算
  return [...new Set([...start, ...d.unlocked, ...due])].filter((id) => !offPool(id));
};

/**
 * 棋缘那一头：一个数（到了哪一段，测试、老调用）或者 src/access.ts 的 Access（插件里都给这个）。
 * Access 时按棋缘开的走 reach()（调试模式都开）；调试模式里「走完几趟」才有的关主也都有。存档里的解锁卡只看真的那一段。
 */
export type BondGate = number | Pick<Access, "debug" | "real" | "reach">;
const reachOf = (g: BondGate, n: number) => (typeof g === "number" ? g >= n : g.reach(n));
const debugOf = (g: BondGate) => typeof g !== "number" && g.debug;
const realOf = (g: BondGate) => (typeof g === "number" ? g : g.real);

/** 关主状态（§4.5「什么时候有」）：较真、捉弄一开始就有，急性子走完 1 趟；象棋的护短到「棋友」、学你到「老对手」。 */
export const bossesOf = (d: JourneyData, kit: Kit = GOMOKU_KIT, stage: BondGate = 0) =>
  kit.bosses.filter((b) => (debugOf(stage) || d.stats.walked >= b.after) && reachOf(stage, b.stage ?? 0)).map((b) => b.id);

/** 奇遇格（五子棋、象棋）：走完 2 趟或者到「棋友」。象棋的奇遇是揭棋小局（R5；暗棋没做）；围棋的是盲下（以后），现在没有。 */
export const oddOf = (d: JourneyData, stage: BondGate, kit: Kit = GOMOKU_KIT) => (kit.game === "gomoku" || kit.game === "xiangqi") && (d.stats.walked >= ODD_WALKED || reachOf(stage, 2));

/** 照现在的局外记录（和棋缘的阶段）该解锁哪些卡（还没解锁的）。卡存进 journey.json，只看真的那一段（调试不送卡）。 */
export function unlocksFor(d: JourneyData, gate: BondGate, kit: Kit = GOMOKU_KIT): string[] {
  const stage = realOf(gate);
  const met: Record<string, boolean> = {
    ...statsMet(d),
    stage2: stage >= 2,
    stage3: stage >= 3,
    odd: oddOf(d, stage, kit),
  };
  return UNLOCKS_BY[kit.game].filter((u) => met[u.when] && !d.unlocked.includes(u.card)).map((u) => u.card);
}

// ── 页面来的消息 ─────────────────────────────

/** 页面来的游历消息都带 game（没带的是五子棋，R2 的页面）。 */
export type JourneyMsg = JourneyMsgBody & { game?: JourneyGame };
type JourneyMsgBody =
  | { type: "journey-open" }
  | { type: "journey-start"; serious: number }
  | { type: "journey-choose"; node: string; wager?: boolean }
  | { type: "journey-puzzle"; id: string }
  | { type: "journey-bad"; id: string; why: string }
  | { type: "journey-progress"; log: unknown[]; ms: number }
  | { type: "journey-finish"; result: "win" | "lose"; why: string; log: unknown[]; ms: number; board: number[] | null; moves: number; trapped: boolean; guarded?: boolean }
  | { type: "journey-retry" }
  | { type: "journey-quit" }
  | { type: "journey-pick"; id: string | null; drop: string | null }
  | { type: "journey-tea"; drop: string | null; retry?: boolean; ration?: boolean; hone?: string | null; undo?: boolean; pass?: boolean }
  | { type: "journey-stall"; id: string | null; drop: string | null }
  | { type: "journey-use"; card: string; at: number }
  | { type: "journey-review" }
  | { type: "journey-moment"; key: "trap" | "hurry" | "foresee" | "guard" | "reveal" | "timeout" | "tight" | "stone" };

const isNode = (v: unknown): v is string => typeof v === "string" && /^[0-5]-[0-2]$/.test(v);
const isPid = (v: unknown): v is string => typeof v === "string" && /^[a-z0-9-]{1,16}$/.test(v);
const cardOrNull = (v: unknown) => (typeof v === "string" && cardById(v) ? v : null);
const ms = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.min(Math.round(v), 6 * 3_600_000) : 0);
/** 一关的事件：最多 600 个，每个是 [种类, 格 / 着法?]（五子棋 y h x d u r f，象棋 y h x u r w g，围棋 y h x u r t s）。 */
function logOf(v: unknown, kit: Kit): unknown[] | null {
  if (!Array.isArray(v) || v.length > 600) return null;
  for (const e of v) {
    if (!Array.isArray(e) || e.length > 2 || !kit.kinds.includes(e[0] as string)) return null;
    if (e.length === 2 && !(Number.isInteger(e[1]) && (e[1] as number) >= 0 && (e[1] as number) < kit.cellMax)) return null;
  }
  return v;
}

/** 页面来的一条：哪种棋（没写是五子棋）。 */
export const gameOfMsg = (m: Record<string, unknown>): JourneyGame => (m.game === "xiangqi" || m.game === "go" ? m.game : "gomoku");

export function parseJourneyMsg(m: Record<string, unknown>): JourneyMsg | null {
  const game = gameOfMsg(m);
  const body = parseBody(m, kitOf(game));
  return body ? { ...body, game } : null;
}

function parseBody(m: Record<string, unknown>, kit: Kit): JourneyMsgBody | null {
  switch (m.type) {
    case "journey-open":
    case "journey-retry":
    case "journey-quit":
    case "journey-review":
      return { type: m.type };
    case "journey-start":
      return { type: "journey-start", serious: typeof m.serious === "number" ? Math.max(0, Math.min(SERIOUS_MAX, Math.floor(m.serious))) : 0 };
    case "journey-choose":
      return isNode(m.node) ? { type: "journey-choose", node: m.node, wager: m.wager === true } : null;
    case "journey-puzzle":
      return isPid(m.id) ? { type: "journey-puzzle", id: m.id } : null;
    case "journey-bad":
      return isPid(m.id) ? { type: "journey-bad", id: m.id, why: typeof m.why === "string" ? m.why.slice(0, 80) : "" } : null;
    case "journey-progress": {
      const log = logOf(m.log, kit);
      return log ? { type: "journey-progress", log, ms: ms(m.ms) } : null;
    }
    case "journey-finish": {
      const log = logOf(m.log, kit);
      if (!log || (m.result !== "win" && m.result !== "lose")) return null;
      const board = Array.isArray(m.board) && (m.board.length === kit.boardSize || !!kit.boardSizes?.includes(m.board.length)) && m.board.every((x) => Number.isInteger(x) && x >= 0 && x <= kit.pieceMax) ? (m.board as number[]) : null;
      return {
        type: "journey-finish",
        result: m.result,
        why: typeof m.why === "string" ? m.why.slice(0, 40) : "",
        log,
        ms: ms(m.ms),
        board,
        moves: typeof m.moves === "number" ? Math.max(0, Math.min(400, Math.floor(m.moves))) : 0,
        trapped: m.trapped === true,
        guarded: m.guarded === true,
      };
    }
    case "journey-pick":
      return { type: "journey-pick", id: cardOrNull(m.id), drop: cardOrNull(m.drop) };
    case "journey-tea":
      return { type: "journey-tea", drop: cardOrNull(m.drop), retry: m.retry === true, ration: m.ration === true, hone: cardOrNull(m.hone), undo: m.undo === true, pass: m.pass === true };
    case "journey-stall":
      return { type: "journey-stall", id: cardOrNull(m.id), drop: cardOrNull(m.drop) };
    case "journey-use": {
      const card = cardOrNull(m.card);
      return card && Number.isInteger(m.at) ? { type: "journey-use", card, at: m.at as number } : null;
    }
    case "journey-moment":
      return m.key === "trap" || m.key === "hurry" || m.key === "foresee" || m.key === "guard" || m.key === "reveal" || m.key === "timeout" || m.key === "tight" || m.key === "stone" ? { type: "journey-moment", key: m.key } : null;
  }
  return null;
}

// ── 核对一关 ─────────────────────────────

/**
 * 页面报的一关的输赢对不对：一盘的照事件重放（规则、手数、谁赢），题的照最后一次（退回题面以后）下的那几手重放。
 * 输了不核（报输没有好处；急性子超时、你认输都是输），只核赢。
 */
export function judge(run: Run, result: "win" | "lose", log: unknown[], kit: Kit = GOMOKU_KIT): { ok: boolean; why?: string } {
  if (result === "lose") return { ok: true };
  const lv = run.level;
  if (!lv) return { ok: false, why: "不在一关里" };
  return lv.spec.type === "puzzle" ? kit.judgePuzzle(run, log) : kit.judgeGame(run, log);
}

function gomokuPuzzle(run: Run, log: unknown[]): { ok: boolean; why?: string } {
  const lv = run.level!;
  const p = lv.puzzle ? BY_ID.get(lv.puzzle) : null;
  // 这一档的题带着这些卡都证不出来（页面报的，log 是空的；定过的那道也算在里面）：插件自己再证一遍，真都死了这一关算过
  if (!log.length) return allDead(run, GOMOKU_KIT) ? { ok: true } : { ok: false, why: "有证得过的题" };
  if (!p) return { ok: false, why: "没定题" };
  const rules = puzzleRules(run, p);
  const pl = new PuzzleLevel(p, rules, puzzleSolver(p, rules, 400_000));
  for (const e of log as [string, number?][]) if (e[0] === "y" || e[0] === "x") pl.move(e[1] as number);
  return pl.over && pl.result === "win" ? { ok: true } : { ok: false, why: "重放没连成" };
}

function gomokuGame(run: Run, log: unknown[]): { ok: boolean; why?: string } {
  const lv = run.level!;
  const { game, ok } = replayLevel(lv.spec, levelRules(run), log);
  if (!ok) return { ok: false, why: "有一步不合规则" };
  return game.over && game.result === "win" ? { ok: true } : { ok: false, why: "重放不是你赢" };
}

/** 这一关的候选题在现在的规则下是不是都证不过。 */
function allDead(run: Run, kit: Kit): boolean {
  return !(run.level?.spec.candidates ?? []).some((q) => kit.provable(run, q));
}

function gomokuProvable(run: Run, q: unknown): boolean {
  const p = q as WinPuzzle;
  const rules = puzzleRules(run, p);
  const s = puzzleSolver(p, rules, JOURNEY_NODES);
  return s.run(recheckGen(p, s, rules)) === true;
}
function xqProvable(run: Run, q: unknown): boolean {
  const p = q as XqMate;
  const s = xqPuzzleSolver(p, puzzleRules(run, p as never), XQ_NODES);
  return s.run(xqRecheck(p, s)) === true;
}
function goProvable(_run: Run, q: unknown): boolean {
  const p = q as GoPuzzle;
  const s = goPuzzleSolver(p, GO_NODES);
  return s.run(goRecheck(p, s)) === true;
}

function xqPuzzle(run: Run, log: unknown[]): { ok: boolean; why?: string } {
  const lv = run.level!;
  const p = lv.puzzle ? XQ_MATE_BY_ID.get(lv.puzzle) : null;
  // 候选题带卡都证不过（定过的那道也算在里面）：插件再证一遍
  if (!log.length) return allDead(run, XIANGQI_KIT) ? { ok: true } : { ok: false, why: "有证得过的题" };
  if (!p) return { ok: false, why: "没定题" };
  const rules = puzzleRules(run, p as never);
  const pl = new XqPuzzleLevel(p, rules, xqPuzzleSolver(p, rules, 2_000_000));
  for (const e of log as [string, number?][]) if (e[0] === "y" || e[0] === "x") pl.play(e[1] as number);
  return pl.over && pl.result === "win" ? { ok: true } : { ok: false, why: "重放没杀成" };
}

function xqGame(run: Run, log: unknown[]): { ok: boolean; why?: string } {
  const lv = run.level!;
  const { game, ok } = replayXq(lv.spec, levelRules(run), log);
  if (!ok) return { ok: false, why: "有一步不合规则" };
  if (!(game.over && game.result === "win")) return { ok: false, why: "重放不是你赢" };
  // 她认输：证你几步内杀得了
  if ((log.at(-1) as unknown[] | undefined)?.[0] === "r" && !resignOk(game)) return { ok: false, why: "她认输得没道理" };
  return { ok: true };
}

function goPuzzle(run: Run, log: unknown[]): { ok: boolean; why?: string } {
  const lv = run.level!;
  const p = lv.puzzle ? GO_BY_ID.get(lv.puzzle) : null;
  // 候选题都证不过（不该发生：卡不改死活题的规矩；定过的那道也算在里面）：插件再证一遍
  if (!log.length) return allDead(run, GO_KIT) ? { ok: true } : { ok: false, why: "有证得过的题" };
  if (!p) return { ok: false, why: "没定题" };
  const rules = puzzleRules(run, p as never);
  const pl = new GoPuzzleLevel(p, rules, goPuzzleSolver(p, 4_000_000));
  for (const e of log as [string, number?][]) if (e[0] === "y" || e[0] === "x") (e[1] === 100 ? pl.timeout() : pl.play(e[1] as number));
  return pl.over && pl.result === "win" ? { ok: true } : { ok: false, why: "重放没做成" };
}

function goGame(run: Run, log: unknown[]): { ok: boolean; why?: string } {
  const lv = run.level!;
  const { game, ok } = replayGo(lv.spec, levelRules(run), log);
  if (!ok) return { ok: false, why: "有一手不合规则" };
  return game.over && game.result === "win" ? { ok: true } : { ok: false, why: "重放不是你赢" };
}

export const GOMOKU_KIT: Kit = {
  game: "gomoku",
  name: "五子棋",
  bank: BANK,
  kinds: ["y", "h", "x", "d", "u", "r", "f", "p", "t", "e", "k", "w"],
  cellMax: 225,
  boardSize: 225,
  pieceMax: 3,
  hardN: 5,
  puzzleN: (id) => BY_ID.get(id)?.n ?? null,
  judgePuzzle: gomokuPuzzle,
  provable: gomokuProvable,
  judgeGame: gomokuGame,
  bosses: BOSSES,
};

export const XIANGQI_KIT: Kit = {
  game: "xiangqi",
  name: "象棋",
  bank: XQ_BANK,
  kinds: ["y", "h", "x", "u", "r", "w", "g"],
  cellMax: 1 << 14,
  boardSize: 90,
  pieceMax: 15,
  hardN: 3,
  puzzleN: (id) => XQ_MATE_BY_ID.get(id)?.n ?? null,
  judgePuzzle: xqPuzzle,
  provable: xqProvable,
  judgeGame: xqGame,
  bosses: XQ_BOSSES,
};

export const GO_KIT: Kit = {
  game: "go",
  name: "围棋",
  bank: GO_BANK,
  kinds: ["y", "h", "x", "u", "r", "t", "s"],
  cellMax: 101,
  boardSize: 81,
  boardSizes: [49],
  pieceMax: 2,
  hardN: 3,
  puzzleN: (id) => GO_BY_ID.get(id)?.n ?? null,
  judgePuzzle: goPuzzle,
  provable: goProvable,
  judgeGame: goGame,
  bosses: GO_BOSSES,
};

export const kitOf = (game: JourneyGame): Kit => (game === "xiangqi" ? XIANGQI_KIT : game === "go" ? GO_KIT : GOMOKU_KIT);

// ── 一条消息 ─────────────────────────────

/** handle 回的：插件照着去做的事（说话、默契、日志）。 */
export type JourneyEvent =
  | { kind: "start"; run: Run }
  | { kind: "level"; run: Run; node: string; type: string; boss: boolean; attempt: number }
  | { kind: "passed"; run: Run; node: string; type: string; game: boolean; boss: boolean; moves: number; first: boolean }
  /** retries：还能重来几次（旧一趟是「再来一次」的次数，新的是干粮还剩几份；0 就是这一趟到头了）。 */
  | { kind: "failed"; run: Run; node: string; type: string; boss: boolean; retries: number; why: string }
  | { kind: "end"; run: Run; entry: JourneyEntry; firstClear: boolean; unlocked: string[] }
  /** way：拿了这一张正好凑成一路，成的那条规则叫什么（「先机」）；没成是 null。 */
  | { kind: "picked"; card: string | null; way: string | null }
  | { kind: "tea"; run: Run }
  | { kind: "tight" }
  | { kind: "stone" }
  | { kind: "trap" }
  | { kind: "hurry" }
  | { kind: "guard" }
  | { kind: "reveal" }
  | { kind: "review"; run: Run }
  | { kind: "error"; why: string }
  | { kind: "warn"; text: string };

/**
 * 处理一条页面消息（改 d，回要做的事）。stage：棋缘的阶段（解锁用）。seed：开新的一趟用的种子（插件给，测试固定）。
 * 不合规矩的消息（走不到的格、不是这三张……）回 error，不改。
 */
export function handle(d: JourneyData, m: JourneyMsg, o: { at: number; stage: BondGate; seed: () => number; grudge?: () => GoGrudge | null }): JourneyEvent[] {
  const kit = kitOf(m.game ?? "gomoku");
  const out: JourneyEvent[] = [];
  const run = d.active;
  try {
    switch (m.type) {
      case "journey-open":
        return out;
      case "journey-start": {
        if (run && !run.end) return [{ kind: "error", why: "还有一趟没走完：先放弃那一趟" }];
        const serious = Math.min(m.serious, d.stats.seriousMax);
        // 围棋「记仇」：到了「老对手」才去旧事里找那一盘（找得到才有这个关主、「旧账」卡）
        const grudge = kit.game === "go" && reachOf(o.stage, 3) ? (o.grudge?.() ?? null) : null;
        d.active = newRun({ game: kit.game, seed: o.seed(), serious, pool: poolOf(d, kit), bosses: bossesOf(d, kit, o.stage), odd: oddOf(d, o.stage, kit), at: o.at, grudge });
        return [{ kind: "start", run: d.active }];
      }
      case "journey-choose": {
        if (!run) return [{ kind: "error", why: "没有在走的一趟" }];
        const next = choose(run, m.node, kit.bank as never, { wager: m.wager === true });
        d.active = next;
        const node = nodeById(next.map, m.node)!;
        if (next.phase === "level") out.push({ kind: "level", run: next, node: m.node, type: node.type, boss: node.type === "boss", attempt: 1 });
        else if (next.phase === "tea") out.push({ kind: "tea", run: next });
        return out;
      }
      case "journey-puzzle": {
        if (!run) return [{ kind: "error", why: "没有在走的一趟" }];
        // 定过的那道带着现在的卡证不过了（页面再证时换了一道）：插件自己证一遍，真证不过才让换、下到一半的作废
        const was = run.phase === "level" ? run.level?.spec.candidates?.find((q) => q.id === run.level?.puzzle && q.id !== m.id) : undefined;
        if (was && run.level!.log.length && kit.provable(run, was)) return [{ kind: "error", why: "定过的那道还证得过" }];
        d.active = setPuzzle(run, m.id, { replace: !!was });
        return out;
      }
      case "journey-bad":
        return [{ kind: "warn", text: `游历里一道题带卡证不过，换了一道：${m.id}（${m.why}）` }];
      case "journey-progress":
        if (!run || run.phase !== "level") return out;
        d.active = progress(run, { log: m.log, ms: m.ms });
        return out;
      case "journey-finish": {
        if (!run || run.phase !== "level" || !run.level) return [{ kind: "error", why: "不在一关里" }];
        const j = judge(run, m.result, m.log, kit);
        if (!j.ok) return [{ kind: "error", why: `核不过：${j.why}` }, { kind: "warn", text: `游历一关核不过：${j.why}` }];
        const lv = run.level;
        const node = nodeById(run.map, lv.node)!;
        const boss = node.type === "boss";
        // 用了「悔一手」（一盘里悔过、题里错的那一次没算）：事件里有 "u"
        const usedUndo = m.log.some((e) => Array.isArray(e) && e[0] === "u");
        let next = progress(run, { log: m.log, ms: m.ms });
        next = finishLevel(next, m.result, { usedUndo, board: m.board ?? undefined, moves: m.moves });
        if (m.result === "win") {
          // 难一点的题（五子棋 5 手以上、象棋 3 步杀以上；解锁「她受禁手」「照面不算」）；在关主「捉弄」那里赢
          const n = lv.puzzle ? kit.puzzleN(lv.puzzle) : null;
          if (lv.puzzle && n !== null && n >= kit.hardN && !d.stats.puzzles5.includes(lv.puzzle)) d.stats.puzzles5.push(lv.puzzle);
          if (boss && run.boss.id === "tease") d.stats.beatTease = true;
          out.push({ kind: "passed", run: next, node: lv.node, type: node.type, game: lv.spec.type === "game", boss, moves: m.moves, first: lv.attempt === 1 });
        } else out.push({ kind: "failed", run: next, node: lv.node, type: node.type, boss, retries: isV2(next) ? (next.rations ?? 0) : next.retries, why: m.why });
        d.active = next;
        if (next.end) out.push(closeRun(d, o, kit));
        return out;
      }
      case "journey-retry": {
        if (!run) return [{ kind: "error", why: "没有在走的一趟" }];
        const next = retry(run);
        d.active = next;
        const node = nodeById(next.map, next.level!.node)!;
        return [{ kind: "level", run: next, node: node.id, type: node.type, boss: node.type === "boss", attempt: next.level!.attempt }];
      }
      case "journey-quit": {
        if (!run) return out;
        d.active = run.end ? run : endRun(run, run.phase === "failed" ? "fail" : "quit", o.at);
        return [closeRun(d, o, kit)];
      }
      case "journey-pick":
        if (!run) return [{ kind: "error", why: "没有在走的一趟" }];
        d.active = pick(run, m.id, m.drop);
        return [{ kind: "picked", card: m.id, way: newWay(run, d.active) }];
      case "journey-tea":
        if (!run) return [{ kind: "error", why: "没有在走的一趟" }];
        d.active = tea(run, m.drop ? { drop: m.drop } : m.hone ? { hone: m.hone } : m.ration ? { ration: true } : m.undo ? { undo: true } : m.retry ? { retry: true } : m.pass ? { pass: true } : {});
        return out;
      case "journey-stall":
        if (!run) return [{ kind: "error", why: "没有在走的一趟" }];
        d.active = stall(run, m.id, m.drop);
        return out;
      case "journey-use":
        // 消耗卡（解局）：题里你自己点的，用了就从手上拿掉
        if (!run) return [{ kind: "error", why: "没有在走的一趟" }];
        d.active = useCard(run, m.card, { at: m.at });
        return out;
      case "journey-review":
        if (!run?.cards.includes("review") || !run.lastBoard) return [{ kind: "error", why: "没有复盘券" }];
        return [{ kind: "review", run }];
      case "journey-moment":
        if (!run || run.phase !== "level") return out;
        return m.key === "trap" ? [{ kind: "trap" }] : m.key === "hurry" || m.key === "timeout" ? [{ kind: "hurry" }] : m.key === "guard" ? [{ kind: "guard" }] : m.key === "reveal" ? [{ kind: "reveal" }] : m.key === "tight" ? [{ kind: "tight" }] : m.key === "stone" ? [{ kind: "stone" }] : out;
    }
  } catch (e) {
    if (e instanceof JourneyError) return [{ kind: "error", why: e.message }];
    throw e;
  }
  return out;
}

/** 一趟完了：记进最近 50 趟、局外的数、解锁；正在走的清掉。 */
function closeRun(d: JourneyData, o: { at: number; stage: BondGate }, kit: Kit): JourneyEvent {
  const run = d.active!;
  const end = run.end!;
  const entry: JourneyEntry = {
    seed: run.seed,
    serious: run.serious,
    boss: run.boss.id,
    why: end.why,
    layer: end.layer,
    levels: end.levels,
    path: run.path.map((id) => nodeById(run.map, id)?.type ?? "?"),
    cards: run.cards.slice(),
    minutes: Math.round(runMs(run) / 6000) / 10,
    at: o.at,
  };
  d.history = [...d.history, entry].slice(-HISTORY_MAX);
  const firstClear = end.why === "clear" && d.stats.cleared === 0;
  if (end.why !== "quit") d.stats.walked++;
  if (end.why === "clear") {
    d.stats.cleared++;
    if (!run.usedUndo) d.stats.cleanClear = true;
    if (run.serious >= d.stats.seriousMax && d.stats.seriousMax < SERIOUS_MAX) d.stats.seriousMax = run.serious + 1;
  }
  const unlocked = unlocksFor(d, o.stage, kit);
  d.unlocked = [...d.unlocked, ...unlocked];
  d.active = null;
  return { kind: "end", run, entry, firstClear, unlocked };
}

// ── 给页面的 ─────────────────────────────

/** 「游历」页的那一份：正在走的一趟（整份）、能开几档、卡池（解锁了的、没解锁的写怎么解锁）、最近几趟。 */
export function journeyView(d: JourneyData, stage: BondGate, kit: Kit = GOMOKU_KIT) {
  const pool = poolOf(d, kit);
  const unlocks = UNLOCKS_BY[kit.game];
  return {
    game: kit.game,
    open: reachOf(stage, JOURNEY_STAGE),
    active: d.active,
    seriousMax: d.stats.seriousMax,
    serious: SERIOUS.map((s) => s.text),
    pool,
    locked: cardsOf(kit.game)
      .filter((c) => !pool.includes(c.id) && !offPool(c.id))
      .map((c) => ({ id: c.id, how: c.later ? "要揭棋（以后）" : (unlocks.find((u) => u.card === c.id)?.text ?? "") })),
    bosses: bossesOf(d, kit, stage),
    stats: { walked: d.stats.walked, cleared: d.stats.cleared },
    history: d.history.slice(-5).reverse(),
  };
}

/** 拿了一张以后新凑成的那一路：成的那条规则叫什么（「石墙」「先机」）；没有新成的是 null。 */
function newWay(before: Run, after: Run): string | null {
  if (!isV2(after)) return null;
  const had = new Set(waysMade(before.cards));
  const id = waysMade(after.cards).find((w) => !had.has(w));
  return id ? (WAYS[id]?.made?.name ?? null) : null;
}

/** 一关的说法（给她、对局记录）：「第 3 层 · 局」。 */
export function levelText(run: Run, node: string): string {
  const n = nodeById(run.map, node);
  return n ? `第 ${n.layer + 1} 层 · ${TYPE_NAME[n.type] ?? n.type}` : "";
}

/**
 * 一趟的事实（给她）：哪种关主、带着什么卡（磨过的写「精」）、过了几关、干粮还剩几份（旧一趟：还有几次再来）、这一关下没下赌注、用了多久；
 * 再加一句这一层的天和时辰（游历路上的，从这一趟的种子算，不是窗外实际的，web/journey/weather.js）。
 */
export function runFacts(run: Run): string {
  const sky = skyOfRun(run);
  const boss = runBoss(run);
  const cards = run.cards.map((id) => (cardById(id) ? `${cardById(id)!.name}${gradeOf(run, id) ? `（${GRADES[gradeOf(run, id)]}）` : ""}` : null)).filter(Boolean);
  const left = isV2(run) ? `干粮还剩 ${run.rations ?? 0} 份（输一关吃一份，吃完这一趟到头）` : `还有 ${run.retries} 次再来一次`;
  const wager = run.level?.wager ? `；这一关主人下了赌注，多背一张诅咒「${cardById(run.level.wager)?.name ?? ""}」` : "";
  return [
    `游历（${kitOf(run.game).name}）：她当关主「${boss?.name ?? "?"}」${run.boss.rules.length ? `，带着「${run.boss.rules.map((id) => cardById(id)?.name).join("」「")}」` : ""}`,
    `「险途」${run.serious} 档；主人带着${cards.length ? `「${cards.join("」「")}」` : "没有卡"}；过了 ${run.passed.length} 关，${left}${(run.undos ?? 0) > 0 ? "，茶歇讨了一次悔棋还没用" : ""}${wager}；用了 ${Math.round(runMs(run) / 60_000)} 分钟`,
    ...(sky ? [`${skyFact(sky)}（游历路上的天，不是窗外的）`] : []),
    // 每层的地名（§9.3，web/poems.js）：从诗句里摘的，那句她想引可以引
    ...(placeFact(run) ? [placeFact(run)] : []),
  ].join("\n");
}
