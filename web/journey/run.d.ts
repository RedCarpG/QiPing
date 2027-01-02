// web/journey/run.js 的类型。
import type { JourneyMap } from "./map.js";
import type { LevelRules } from "./rules.js";
import type { PuzzleSpec } from "../solvers/gomoku.js";
import type { Engine, Boss } from "./her.js";
import type { XqBoss, XqEngine } from "./xq-her.js";
import type { XqRules } from "./xq-rules.js";
import type { JourneyGame } from "./cards.js";
import type { GoBoss, GoEngine } from "./go-her.js";
import type { GoRules } from "./go-rules.js";
import type { GoPuzzle } from "../solvers/go.js";
export class JourneyError extends Error {}
export const SERIOUS: { n: number; text: string }[];
export const SERIOUS_MAX: number;
export const RATIONS: number;
export const RATIONS_SERIOUS: number;
export const UNDOS_MAX: number;
export function isV2(run: Run | null | undefined): boolean;
export function isBag(run: { bag?: unknown } | null | undefined): boolean;
export function wagerFor(run: Run, id: string): string | null;
export function fineCards(run: Run): string[];
export function honable(run: Run): string[];
export function gradeOf(run: Run, id: string): number;
export function useCard(run: Run, id: string, o?: { at?: number }): Run;
export interface BankPuzzle extends PuzzleSpec {
  id: string;
  level: number;
}
export interface LevelSpec {
  type: "puzzle" | "game";
  elite?: boolean;
  /** 围棋：守（救活一块，是题）、几路、贴目、让子、摆好的局面（记仇）、要赢几目以上、那盘的记录。 */
  size?: number;
  komi?: number;
  hc?: number;
  start?: GoStart;
  margin?: number;
  rec?: string | null;
  tier?: number;
  candidates?: BankPuzzle[];
  boss?: string;
  defend?: boolean;
  odd?: "renju" | "blind" | "jieqi";
  /** 天气管奇遇：这一格的奇遇是在什么天遇上的（fog 起雾 · rain 下雨）；旧一趟不合天气的奇遇格没有。 */
  met?: "fog" | "rain";
  /** 象棋奇遇的揭棋（R5）：摆暗子的种子、走满 limit 步时要领先几分。 */
  jieqi?: { seed: number; lead: number };
  you: number;
  limit?: number;
  /** 棋袋：这一趟的袋子（棋子的 id）；没有是旧一趟。 */
  bag?: string[];
  survive?: number;
  setup?: [number, number][];
  engine?: Engine & XqEngine & GoEngine;
  /** 象棋：开局的局面（题库）、从哪道来、她先走。 */
  fen?: string | null;
  from?: string | null;
  /** 象棋「让她一车」：只许换这几格上她的子（题库里量好的）；没有这张卡时不写。 */
  rook?: number[];
  herFirst?: boolean;
  /** 关主带的路数（五子棋）：stone 每 10 手她挑一格落石；lead 开局她多一颗子。 */
  herWay?: "stone" | "lead";
  clockMs?: number;
  fade?: number;
  turn?: number;
}
export interface Level {
  node: string;
  attempt: number;
  spec: LevelSpec;
  log: unknown[];
  puzzle: string | null;
  ms: number;
  /** 这一关下的赌注：背着的那张诅咒（只管这一关）。 */
  wager?: string;
  /** 蓄势：这一盘开局摆几颗（走进这一关时攒着的）。 */
  charge?: number;
  /** 解局用过了：标你的几手（初 1、精 2、化 99）、用的时候这一次已经下了几手。 */
  reveal?: { steps: number; at: number };
}
export interface GoStart {
  black: number[];
  white: number[];
  turn: number;
  ko?: number | null;
}
/** 围棋「记仇」那一盘：插件从「旧事」里的「仇」摆出来的。 */
export interface GoGrudge {
  rec: string;
  turn: number;
  you: number;
  komi: number;
  start: GoStart;
  text: string;
}
export interface Run {
  /** 1：旧规矩的一趟（再来一次、茶歇二选一）；2：底子（干粮、起手卡、初 / 精、赌注）。 */
  v: 1 | 2 | 3;
  /** 棋袋（五子棋，v3 起）：这一趟的袋子，棋子的 id。 */
  bag?: string[];
  game: JourneyGame;
  seed: number;
  serious: number;
  pool: string[];
  startedAt: number;
  playMs: number;
  map: JourneyMap;
  boss: { id: string; rules: string[]; extra?: string | null };
  grudge?: GoGrudge;
  at: string | null;
  path: string[];
  phase: "map" | "level" | "pick" | "tea" | "stall" | "failed" | "end";
  cards: string[];
  /** 磨过（「精」）的卡（v2）；磨了两次（「化」）的记两次。 */
  fine?: string[];
  /** 「再来一次」还有几次（v1；v2 恒为 0）。 */
  retries: number;
  /** 干粮还剩几份（v2）。 */
  rations?: number;
  /** 茶歇讨来、还没用掉的悔棋（v2，最多 1 次）。 */
  undos?: number;
  /** 蓄势攒着的子（v2，五子棋，最多 2 颗）。 */
  charge?: number;
  level: Level | null;
  offer: { kind: "pick"; cards: string[]; start?: boolean; wager?: boolean } | { kind: "tea" } | { kind: "stall"; curse: string | null; choices: string[] } | null;
  passed: { node: string; type: string; ms: number; attempt: number; wager?: string }[];
  bonus: boolean;
  usedPuzzles: string[];
  usedUndo: boolean;
  lastBoard: { node: string; type: string; cells: number[]; result: string; moves: number } | null;
  end: { why: "clear" | "fail" | "quit"; at: number | null; layer: number; levels: number } | null;
}
/** 只在奇遇起作用的卡：前面碰不到奇遇格时不出。 */
export function poolAhead(run: Run, from: string): string[];
export const JQ_LIMIT: number;
export const JQ_LEAD: number;
export const ODD_WEIGHT_SKY: Readonly<Record<"gomoku" | "xiangqi", readonly number[]>>;
export function oddWeightOf(game: string, serious: number): number;
export function newRun(o: { game?: JourneyGame; seed: number; serious?: number; pool?: string[]; bosses?: string[]; odd?: boolean; at?: number; grudge?: GoGrudge | null }): Run;
export function bossesFor(game: JourneyGame): (Boss | XqBoss | GoBoss)[];
export function runBoss(run: Run): Boss | XqBoss | GoBoss;
export function choices(run: Run): string[];
export function choose(run: Run, id: string, bank?: BankPuzzle[] | GoPuzzle[] | Record<string, unknown>, opts?: { wager?: boolean }): Run;
export function activeCards(run: Run): string[];
export function madeWays(run: Run): string[];
export function levelRules(run: Run): LevelRules & XqRules & GoRules;
export function puzzleRules(run: Run, p: PuzzleSpec | { you?: number }): LevelRules & XqRules & GoRules;
export function levelSpec(run: Run, node: { id: string; layer: number; type: string }, bank?: BankPuzzle[] | GoPuzzle[] | Record<string, unknown>, wager?: string | null): LevelSpec;
export function setPuzzle(run: Run, id: string, o?: { replace?: boolean }): Run;
export function progress(run: Run, o: { log: unknown[]; ms: number }): Run;
export function finishLevel(run: Run, result: "win" | "lose", info?: { usedUndo?: boolean; board?: number[]; moves?: number }): Run;
export function retry(run: Run): Run;
export function endRun(run: Run, why: "clear" | "fail" | "quit", at?: number): Run;
export function pick(run: Run, id: string | null, drop?: string | null): Run;
export function tea(run: Run, choice: { drop?: string; retry?: boolean; ration?: boolean; hone?: string; undo?: boolean; pass?: boolean }): Run;
export function stall(run: Run, id: string | null, drop?: string | null): Run;
export function runMs(run: Run): number;
export const BLACK: 1;
export const WHITE: 2;
export const XQ_BLACK: 1;
export const GO_BLACK: 1;
export const GO_WHITE: 2;
export const GO_GAME_KOMI: number;
export const GO_BOSS_KOMI: number;
export function rungIndex(id: string): number;
export const GAME_RUNG: number[];
export const GAME_RUNG_V1: number[];
export const PUZZLE_TIER: number[];
export const PUZZLE_TIER_V1: number[];
export const RAMP_FROM: number;
