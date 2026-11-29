// 五子棋「残局」（docs/board-games/journey-design.md §4.2、§4.3、plan-done.md §9 R1）：题库（web/puzzles/gomoku-win.json，构建时 bench/gen-puzzles.mjs 生成、证过）、
// 按难度挑一道、你做完了照同一套判法重放核一次（web/solvers/gomoku.js 的 replay）、记进度、默契。
// 「游历」（R2）还没做；现在入口是五子棋玩法里的「残局」，和休息提醒的「玩一局」（主线 game.breakRound，onStart 的 by: "break"）。
//
// 默契（§3.1「闯关」那一行、§3.7 休息提醒那一行）：做完一道（没跳过、核过）+1，记一笔 level；一道题只算第一次；一天最多 3 道。
// 看了演示的也算做完（「过一关」）；跳过不算。都算进每天 20。

import bankJson from "../web/puzzles/gomoku-win.json" with { type: "json" };
import { replay } from "../web/solvers/gomoku.js";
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
const BY_ID = new Map(BANK.map((p) => [p.id, p]));
export const puzzleById = (id: unknown): WinPuzzle | null => (typeof id === "string" ? (BY_ID.get(id) ?? null) : null);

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

export interface PuzzleData {
  /** 现在出第几档（1–5）。 */
  level: number;
  /** 这一档连着自己做对了几道。 */
  streak: number;
  done: Record<string, PuzzleRow>;
  /** 跳过的（下次先不出）。 */
  skipped: string[];
  /** 这一天给过几道题的默契（day 是本机日期）。 */
  bondDay: { day: string; n: number };
}

export const emptyPuzzles = (): PuzzleData => ({ level: 1, streak: 0, done: {}, skipped: [], bondDay: { day: "", n: 0 } });

export function parsePuzzles(raw: unknown): PuzzleData {
  const o = objectOf(raw);
  const d = emptyPuzzles();
  if (typeof o.level === "number" && LEVELS.includes(o.level as 1)) d.level = o.level;
  if (typeof o.streak === "number" && o.streak >= 0 && o.streak < 100) d.streak = Math.floor(o.streak);
  if (o.done && typeof o.done === "object")
    for (const [id, v] of Object.entries(o.done as Record<string, unknown>)) {
      const r = v as Partial<PuzzleRow> | null;
      if (!r || typeof r.at !== "number") continue;
      d.done[id] = { at: r.at, own: !!r.own, tries: typeof r.tries === "number" ? Math.max(1, Math.floor(r.tries)) : 1 };
    }
  if (Array.isArray(o.skipped)) d.skipped = o.skipped.filter((x): x is string => typeof x === "string").slice(-200);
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
export function pickPuzzle(d: PuzzleData, o: { brk?: boolean; avoid?: string | null; bank?: WinPuzzle[] } = {}): WinPuzzle | null {
  const bank = o.bank ?? BANK;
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
  id: string;
  /** 你下的那几手（格子号）。 */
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
 * 记一道题：跳过的记下（降一档）；做完的先照你下的重放核一次（不在 n 手内连五的不认），再记进度、算默契、调难度。
 * bond：这一道给不给默契（第一次做完、这一天还没满 3 道）——给了的话由调用的地方加进棋缘。
 */
export function recordPuzzle(d: PuzzleData, r: PuzzleReport, at: number): PuzzleOutcome {
  const p = puzzleById(r.id);
  if (!p) return { ok: false, why: "unknown" };
  if (r.skipped) {
    if (!d.skipped.includes(p.id)) d.skipped.push(p.id);
    d.level = Math.max(1, d.level - 1);
    d.streak = 0;
    return { ok: true, skipped: true, level: d.level };
  }
  if (!replay(p, r.moves)) return { ok: false, why: "replay" };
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
  if (d.bondDay.day !== day) d.bondDay = { day, n: 0 };
  const bond = first && d.bondDay.n < PUZZLE_BOND_PER_DAY;
  if (bond) d.bondDay.n++;
  return { ok: true, skipped: false, own, first, bond, level: d.level, levelUp };
}

/** 给页面的：这一道题、做过几道、现在第几档。 */
export function puzzleView(d: PuzzleData) {
  const done = Object.keys(d.done).filter((id) => BY_ID.has(id)).length;
  const own = Object.entries(d.done).filter(([id, r]) => BY_ID.has(id) && r.own).length;
  return { level: d.level, done, own, total: BANK.length };
}

/** 一题的事实（给她说话用，src/index.ts 拼）：几手、哪一种。 */
export function puzzleText(p: WinPuzzle): string {
  return `${p.turn === "b" ? "黑" : "白"}先，${p.n} 手内连五（${p.kind === "vcf" ? "只许冲四" : "冲四、活三都行"}）`;
}

// ── 页面来的消息 ─────────────────────────────

export type PuzzleMsg =
  | { type: "puzzle-want"; brk: boolean; avoid: string | null }
  | ({ type: "puzzle-done" } & PuzzleReport)
  | { type: "puzzle-checked"; id: string; ms: number; nodes: number }
  | { type: "puzzle-bad"; id: string | null; why: string }
  | { type: "puzzle-stuck"; id: string };

const isId = (v: unknown): v is string => typeof v === "string" && /^[a-z0-9-]{1,16}$/.test(v);
const intIn = (v: unknown, lo: number, hi: number) => (typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi ? v : null);

export function parsePuzzleMsg(m: Record<string, unknown>): PuzzleMsg | null {
  switch (m.type) {
    case "puzzle-want":
      return { type: "puzzle-want", brk: m.brk === true, avoid: isId(m.avoid) ? m.avoid : null };
    case "puzzle-done": {
      if (!isId(m.id) || !Array.isArray(m.moves) || m.moves.length > 20 || !m.moves.every((x) => intIn(x, 0, 224) !== null)) return null;
      return { type: "puzzle-done", id: m.id, moves: m.moves as number[], errors: intIn(m.errors, 0, 999) ?? 0, level: intIn(m.level, 0, 3) ?? 0, skipped: m.skipped === true };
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
