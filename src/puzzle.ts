// 「残局」（docs/board-games/journey-design.md §4.2、§4.3、plan-done.md §9 R1）：三种棋各一份题库（构建时生成、证过），
// 按难度挑一道、你做完了照同一套判法重放核一次（web/solvers/）、记进度、默契。
//   五子棋：限手连五（web/puzzles/gomoku-win.json）；象棋：连将杀（xiangqi-mate.json）；围棋：死活（go-life.json）——后两份和「游历」共用。
// 入口是玩法里的「残局」；休息提醒的「玩一局」（主线 game.breakRound，onStart 的 by: "break"）只出五子棋的。
//
// 默契（§3.1「闯关」那一行、§3.7 休息提醒那一行）：做完一道（没跳过、核过）+1，记一笔 level；一道题只算第一次；一天最多 3 道。
// 看了演示的也算做完（「过一关」）；跳过不算。都算进每天 20。

import bankJson from "../web/puzzles/gomoku-win.json" with { type: "json" };
import xqJson from "../web/puzzles/xiangqi-mate.json" with { type: "json" };
import goJson from "../web/puzzles/go-life.json" with { type: "json" };
import { replay } from "../web/solvers/gomoku.js";
import { MatePuzzleRun, type MatePuzzle } from "../web/solvers/xiangqi.js";
import { GoPuzzleRun, type GoPuzzle } from "../web/solvers/go.js";
import { XQ_NODES } from "../web/journey/xq-level.js";
import { GO_NODES } from "../web/journey/go-level.js";
import { JsonFile, dayOf, objectOf, type JsonFileOptions } from "./json-file.js";

export interface WinPuzzle {
  id: string;
  level: number;
  kind: "vcf" | "vct";
  n: number;
  turn: "b" | "w";
  b: string;
  w: string;
  first: string;
  line: string;
  spread?: number;
  nodes?: number;
  seed?: number;
}

export const BANK: WinPuzzle[] = bankJson as WinPuzzle[];

export type PuzzleGame = "gomoku" | "xiangqi" | "go";
export const PUZZLE_GAMES: readonly PuzzleGame[] = ["gomoku", "xiangqi", "go"];
/** 挑题、记进度只看这两样；别的各棋自己的页面认。 */
export type AnyPuzzle = { id: string; level: number };
export type XqPuzzle = MatePuzzle & AnyPuzzle;
export type LifePuzzle = GoPuzzle & AnyPuzzle;

/** 各棋的题。围棋里主线太长、页面上算不完的（没有 line，bench/gen-go-lines.mjs）不出。 */
export const BANKS: { gomoku: WinPuzzle[]; xiangqi: XqPuzzle[]; go: LifePuzzle[] } = {
  gomoku: BANK,
  xiangqi: xqJson as XqPuzzle[],
  go: (goJson as LifePuzzle[]).filter((p) => p.line),
};
const BY_ID = Object.fromEntries(PUZZLE_GAMES.map((g) => [g, new Map((BANKS[g] as AnyPuzzle[]).map((p) => [p.id, p]))])) as Record<PuzzleGame, Map<string, AnyPuzzle>>;
export const puzzleById = (id: unknown): WinPuzzle | null => (typeof id === "string" ? ((BY_ID.gomoku.get(id) as WinPuzzle | undefined) ?? null) : null);

/** 照你走的那几手重放：做完了回 true。页面里那一份求解器带着前几次的置换表，这里从头算，算不清（节点超了）的一手不当错。 */
function solved(game: PuzzleGame, p: AnyPuzzle, moves: number[]): boolean {
  if (game === "gomoku") return replay(p as WinPuzzle, moves);
  const run = game === "xiangqi" ? new MatePuzzleRun(p as XqPuzzle, { nodeLimit: XQ_NODES }) : new GoPuzzleRun(p as LifePuzzle, { nodeLimit: GO_NODES });
  for (const m of moves) {
    if (run.done) return false;
    const r = run.play(m);
    if (!r.ok) return r.key === "unknown";
  }
  return run.done;
}

/** 难度 1–5（gomoku.js 的 levelOf）；休息时只出 1–2（两分钟以内）。 */
export const LEVELS = [1, 2, 3, 4, 5] as const;
export const BREAK_MAX_LEVEL = 2;
/** 一天里做题最多给几道题的默契。 */
export const PUZZLE_BOND_PER_DAY = 3;
/** 连着自己做对（没看标点、演示）几道升一档；看了演示或跳过降一档。 */
const UP_AFTER = 2;

export interface PuzzleRow {
  /** 第一次做完的时间。 */
  at: number;
  /** 自己做对过（没看标点、演示）。 */
  own: boolean;
  /** 做过几次（跳过不算）。 */
  tries: number;
}

/** 一种棋的进度。 */
export interface PuzzleProgress {
  /** 现在出第几档（1–5）。 */
  level: number;
  /** 这一档连着自己做对了几道。 */
  streak: number;
  done: Record<string, PuzzleRow>;
  /** 跳过的（下次先不出）。 */
  skipped: string[];
}

/** puzzles.json：最外面一层是五子棋的（最早只有五子棋），象棋、围棋各一份；默契一天的上限三种棋合着算。 */
export interface PuzzleData extends PuzzleProgress {
  xiangqi: PuzzleProgress;
  go: PuzzleProgress;
  /** 这一天给过几道题的默契（day 是本机日期）。 */
  bondDay: { day: string; n: number };
}

const emptyProgress = (): PuzzleProgress => ({ level: 1, streak: 0, done: {}, skipped: [] });
export const emptyPuzzles = (): PuzzleData => ({ ...emptyProgress(), xiangqi: emptyProgress(), go: emptyProgress(), bondDay: { day: "", n: 0 } });
/** 那种棋的那一份。 */
export const progressOf = (d: PuzzleData, game: PuzzleGame): PuzzleProgress => (game === "gomoku" ? d : d[game]);

function parseProgress(o: Record<string, unknown>): PuzzleProgress {
  const d = emptyProgress();
  if (typeof o.level === "number" && LEVELS.includes(o.level as 1)) d.level = o.level;
  if (typeof o.streak === "number" && o.streak >= 0 && o.streak < 100) d.streak = Math.floor(o.streak);
  if (o.done && typeof o.done === "object")
    for (const [id, v] of Object.entries(o.done as Record<string, unknown>)) {
      const r = v as Partial<PuzzleRow> | null;
      if (!r || typeof r.at !== "number") continue;
      d.done[id] = { at: r.at, own: !!r.own, tries: typeof r.tries === "number" ? Math.max(1, Math.floor(r.tries)) : 1 };
    }
  if (Array.isArray(o.skipped)) d.skipped = o.skipped.filter((x): x is string => typeof x === "string").slice(-200);
  return d;
}

/** 以前的文件没有象棋、围棋那两份；哪一份坏了只当那一份是空的，别的照旧。 */
const partOf = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export function parsePuzzles(raw: unknown): PuzzleData {
  const o = objectOf(raw);
  const d: PuzzleData = { ...emptyPuzzles(), ...parseProgress(o), xiangqi: parseProgress(partOf(o.xiangqi)), go: parseProgress(partOf(o.go)) };
  const bd = o.bondDay as { day?: unknown; n?: unknown } | undefined;
  if (bd && typeof bd.day === "string" && typeof bd.n === "number") d.bondDay = { day: bd.day, n: Math.max(0, Math.floor(bd.n)) };
  return d;
}

export class PuzzleStore {
  data: PuzzleData;
  private readonly file: JsonFile<PuzzleData>;
  constructor(path: string, hooks: Pick<JsonFileOptions<PuzzleData>, "report" | "clear" | "now">) {
    this.file = new JsonFile({ path, fallback: emptyPuzzles, parse: parsePuzzles, what: "做题的进度", ...hooks });
    this.data = this.file.load();
  }
  save() {
    return this.file.save(this.data);
  }
}

/**
 * 挑一道：这一档（休息时不超过 2 档）里没做过、没跳过的，按题号；都做过了挑做得最早的（没自己做对的先）。
 * avoid：刚做完的那一道（「再来一道」不出同一道）。
 */
export function pickPuzzle<G extends PuzzleGame = "gomoku">(all: PuzzleData, o: { game?: G; brk?: boolean; avoid?: string | null; bank?: (typeof BANKS)[G] } = {}): (typeof BANKS)[G][number] | null {
  const game = (o.game ?? "gomoku") as G;
  const d = progressOf(all, game);
  const bank = (o.bank ?? BANKS[game]) as (typeof BANKS)[G][number][];
  if (!bank.length) return null;
  const level = o.brk ? Math.min(d.level, BREAK_MAX_LEVEL) : d.level;
  // 这一档没有题就往下找、再往上找
  const order = [level, ...[1, 2, 3, 4, 5].filter((l) => l !== level).sort((a, b) => Math.abs(a - level) - Math.abs(b - level) || a - b)];
  for (const l of order) {
    if (o.brk && l > BREAK_MAX_LEVEL) continue;
    const pool = bank.filter((p) => p.level === l && p.id !== o.avoid);
    if (!pool.length) continue;
    const fresh = pool.find((p) => !d.done[p.id] && !d.skipped.includes(p.id));
    if (fresh) return fresh;
    const notSkipped = pool.filter((p) => !d.skipped.includes(p.id));
    const again = (notSkipped.length ? notSkipped : pool).slice().sort((a, b) => Number(!!d.done[a.id]?.own) - Number(!!d.done[b.id]?.own) || (d.done[a.id]?.at ?? 0) - (d.done[b.id]?.at ?? 0));
    if (again[0]) return again[0];
  }
  return null;
}

/** 页面报来的一道题（还没核）。 */
export interface PuzzleReport {
  /** 哪种棋（不写是五子棋）。 */
  game?: PuzzleGame;
  id: string;
  /** 你下的那几手（格子号；象棋是一步的编码 from | to << 7）。 */
  moves: number[];
  errors: number;
  /** 提示到了第几级（2 标点、3 演示）。 */
  level: number;
  skipped: boolean;
}

export type PuzzleOutcome =
  | { ok: false; why: "unknown" | "replay" }
  | { ok: true; skipped: true; level: number }
  | { ok: true; skipped: false; own: boolean; first: boolean; bond: boolean; level: number; levelUp: boolean };

/**
 * 记一道题：跳过的记下（降一档）；做完的先照你下的重放核一次（没在 n 手内做完的不认），再记进度、算默契、调难度。
 * bond：这一道给不给默契（第一次做完、这一天还没满 3 道）——给了的话由调用的地方加进棋缘。
 */
export function recordPuzzle(all: PuzzleData, r: PuzzleReport, at: number): PuzzleOutcome {
  const game = r.game ?? "gomoku";
  const d = progressOf(all, game);
  const p = BY_ID[game].get(r.id);
  if (!p) return { ok: false, why: "unknown" };
  if (r.skipped) {
    if (!d.skipped.includes(p.id)) d.skipped.push(p.id);
    d.level = Math.max(1, d.level - 1);
    d.streak = 0;
    return { ok: true, skipped: true, level: d.level };
  }
  if (!solved(game, p, r.moves)) return { ok: false, why: "replay" };
  const own = r.level < 2;
  const was = d.done[p.id];
  const first = !was;
  d.done[p.id] = { at: was?.at ?? at, own: own || !!was?.own, tries: (was?.tries ?? 0) + 1 };
  d.skipped = d.skipped.filter((x) => x !== p.id);
  // 难度：自己做对（错几次都行）连两道升一档；看了演示降一档
  let levelUp = false;
  if (own) {
    d.streak++;
    if (d.streak >= UP_AFTER && d.level < 5) {
      d.level++;
      d.streak = 0;
      levelUp = true;
    }
  } else {
    d.streak = 0;
    if (r.level >= 3) d.level = Math.max(1, d.level - 1);
  }
  const day = dayOf(at);
  if (all.bondDay.day !== day) all.bondDay = { day, n: 0 };
  const bond = first && all.bondDay.n < PUZZLE_BOND_PER_DAY;
  if (bond) all.bondDay.n++;
  return { ok: true, skipped: false, own, first, bond, level: d.level, levelUp };
}

/** 给页面的：这一道题、做过几道、现在第几档。 */
export function puzzleView(all: PuzzleData, game: PuzzleGame = "gomoku") {
  const d = progressOf(all, game);
  const ids = BY_ID[game];
  const done = Object.keys(d.done).filter((id) => ids.has(id)).length;
  const own = Object.entries(d.done).filter(([id, r]) => ids.has(id) && r.own).length;
  return { game, level: d.level, done, own, total: ids.size };
}

// ── 页面来的消息 ─────────────────────────────

export type PuzzleMsg =
  | { type: "puzzle-want"; game: PuzzleGame; brk: boolean; avoid: string | null }
  | ({ type: "puzzle-done" } & PuzzleReport & { game: PuzzleGame })
  | { type: "puzzle-checked"; id: string; ms: number; nodes: number }
  | { type: "puzzle-bad"; id: string | null; why: string }
  | { type: "puzzle-stuck"; id: string };

const isId = (v: unknown): v is string => typeof v === "string" && /^[a-z0-9-]{1,16}$/.test(v);
const intIn = (v: unknown, lo: number, hi: number) => (typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi ? v : null);

/** 一手最大的编号：五子棋、围棋（9 路）是格子，象棋是 from | to << 7。 */
const MOVE_MAX: Record<PuzzleGame, number> = { gomoku: 224, xiangqi: 89 | (89 << 7), go: 80 };

export function parsePuzzleMsg(m: Record<string, unknown>): PuzzleMsg | null {
  // 页面不写哪种棋的是五子棋；写了又不认得的不收
  const game = m.game === undefined ? "gomoku" : PUZZLE_GAMES.find((g) => g === m.game);
  if (!game) return null;
  switch (m.type) {
    case "puzzle-want":
      return { type: "puzzle-want", game, brk: m.brk === true, avoid: isId(m.avoid) ? m.avoid : null };
    case "puzzle-done": {
      if (!isId(m.id) || !Array.isArray(m.moves) || m.moves.length > 20 || !m.moves.every((x) => intIn(x, 0, MOVE_MAX[game]) !== null)) return null;
      return { type: "puzzle-done", game, id: m.id, moves: m.moves as number[], errors: intIn(m.errors, 0, 999) ?? 0, level: intIn(m.level, 0, 3) ?? 0, skipped: m.skipped === true };
    }
    case "puzzle-checked":
      return isId(m.id) ? { type: "puzzle-checked", id: m.id, ms: intIn(m.ms, 0, 600_000) ?? 0, nodes: intIn(m.nodes, 0, 10_000_000) ?? 0 } : null;
    case "puzzle-bad":
      return { type: "puzzle-bad", id: isId(m.id) ? m.id : null, why: typeof m.why === "string" ? m.why.slice(0, 80) : "" };
    case "puzzle-stuck":
      return isId(m.id) ? { type: "puzzle-stuck", id: m.id } : null;
  }
  return null;
}
