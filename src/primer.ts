// 启蒙的进度（docs/primer.md §6、§7）：插件数据目录的 primer.json（JsonFile 那一套：先写临时文件再改名、读不出来放一边、带 v）。
// 页面做完一道把你做的那几下报上来，这里按同一套判法（web/primer-xq.js 的 replay）再核一次才记；一课学完、考过记进度，
// 棋缘只记三件「师」（开蒙、难关、结业，一辈子各一次），默契：学完一课 +1（一天最多 3 课的分）、结业 +3。
// 只记这么多，不记每一手（题都是摆好的）。第十课那一盘指点局在对局记录里。

import type { BoardGame } from "./bond.js";
import { GAME_TEXT, PRIMER_GAMES, bankOf, type BankPuzzle, type PrimerGame } from "./primer-banks.js";
import { JsonFile, dayOf, objectOf, type JsonFileOptions } from "./json-file.js";
import type { LedgerEvent } from "./ledger.js";

/** 象棋、围棋有启蒙（五子棋不做）。 */
export { PRIMER_GAMES, type PrimerGame };
/** 第一次选这种棋时她问「会下吗」你怎么答的：play 会 · exam 会一点 · teach 不会。 */
export type AskAnswer = "play" | "exam" | "teach";
export type LessonState = "learning" | "done" | "skipped";

/** 一天最多几课加默契（§6.2）。 */
export const LESSONS_PER_DAY = 3;

export interface LessonProgress {
  state: LessonState;
  at: number;
  /** 最近一次学这一课：自己做对几道、看过演示几道、一共错了几次。 */
  own?: number;
  demo?: number;
  tries?: number;
}

export interface PrimerProgress {
  current: { lesson: string; puzzle: number } | null;
  lessons: Record<string, LessonProgress>;
  /** 整套结业题错了的那几课：「建议学一下」。 */
  suggest: string[];
  /** 结业（学完最后一课，或者整套结业题全对）的时间。 */
  doneAt: number | null;
  examPassed: boolean;
  /** 三件「师」记过没有（一辈子一次，重学不再记）。 */
  told: { start: boolean; hard: boolean; done: boolean };
  /** 学完以后第一盘「棋逢对手」的试探局她换过那句开局的话了。 */
  probeTold: boolean;
}

export interface PrimerData {
  v: 1;
  asked: Record<PrimerGame, AskAnswer | null>;
  xiangqi: PrimerProgress | null;
  go: PrimerProgress | null;
  /** 今天加了几课的默契（本机日期）。 */
  today: { day: string; lessons: number };
}

export const emptyProgress = (): PrimerProgress => ({
  current: null,
  lessons: {},
  suggest: [],
  doneAt: null,
  examPassed: false,
  told: { start: false, hard: false, done: false },
  probeTold: false,
});
export const emptyPrimer = (): PrimerData => ({ v: 1, asked: { xiangqi: null, go: null }, xiangqi: null, go: null, today: { day: "", lessons: 0 } });

const progressOf = (d: PrimerData, game: PrimerGame): PrimerProgress => (d[game] ??= emptyProgress());
const lessonIds = (game: PrimerGame) => bankOf(game).LESSONS.map((l) => l.id);

/** 给页面的那一份（课表、学到哪、建议学一下、结业了没有）。 */
export function primerView(d: PrimerData, game: PrimerGame) {
  const p = d[game] ?? emptyProgress();
  const lessons: Record<string, { state: LessonState; own?: number; demo?: number }> = {};
  for (const [id, l] of Object.entries(p.lessons)) lessons[id] = { state: l.state, ...(l.own !== undefined ? { own: l.own, demo: l.demo } : {}) };
  return { asked: d.asked[game], lessons, current: p.current, suggest: [...p.suggest], doneAt: p.doneAt, examPassed: p.examPassed };
}

/** 第一次选这种棋时要不要问「会下吗」：没问过、没下过、没学过（§7.3）。 */
export function needAsk(d: PrimerData, game: PrimerGame, played: boolean): boolean {
  if (d.asked[game] !== null || played) return false;
  const p = d[game];
  return !p || (!p.current && !Object.keys(p.lessons).length);
}

export function answerAsk(d: PrimerData, game: PrimerGame, answer: AskAnswer) {
  d.asked[game] = answer;
}

/** 开一课（重学也是）：学到哪记下来；没学过的记「正在学」。 */
export function openLesson(d: PrimerData, game: PrimerGame, lesson: string, puzzle: number, at: number) {
  if (!lessonIds(game).includes(lesson)) return;
  const p = progressOf(d, game);
  const n = bankOf(game).lessonPuzzles(lesson).length;
  p.current = { lesson, puzzle: Math.max(0, Math.min(n - 1, puzzle)) };
  if (!p.lessons[lesson]) p.lessons[lesson] = { state: "learning", at };
}

/** 一道题做完（已经核过了）：学到下一道。 */
export function stepDone(d: PrimerData, game: PrimerGame, lesson: string, id: string) {
  const p = progressOf(d, game);
  const list = bankOf(game).lessonPuzzles(lesson);
  const k = list.findIndex((x) => x.id === id);
  if (k < 0) return;
  if (p.current?.lesson === lesson) p.current.puzzle = Math.min(list.length - 1, Math.max(p.current.puzzle, k + 1));
}

/** 页面报来的一道：按同一套判法重放一遍，对得上才算（§10.2）。看过演示、跳过的没有 trace，只认「做完了」。 */
export function verifyStep(id: string, trace: unknown, skipped: boolean, game: PrimerGame = "xiangqi"): BankPuzzle | null {
  const bank = bankOf(game);
  const p = bank.puzzleById(id);
  if (!p) return null;
  if (skipped || p.kind === "game") return p;
  if (!trace || typeof trace !== "object") return null;
  return bank.replay(p, cleanTrace(trace, game)) ? p : null;
}

/** 你做的那几下（照外来的数据查）。 */
export function cleanTrace(raw: unknown, game: PrimerGame = "xiangqi"): { moves?: number[]; picks?: number[]; choose?: number } {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const { moveMax, pickMax } = bankOf(game);
  const ints = (v: unknown, max: number) => (Array.isArray(v) ? v.slice(0, 32).filter((x): x is number => Number.isInteger(x) && (x as number) >= 0 && (x as number) < max) : undefined);
  return {
    ...(ints(o.moves, moveMax) ? { moves: ints(o.moves, moveMax) } : {}),
    ...(ints(o.picks, pickMax) ? { picks: ints(o.picks, pickMax) } : {}),
    ...(Number.isInteger(o.choose) && (o.choose as number) >= 0 && (o.choose as number) < 8 ? { choose: o.choose as number } : {}),
  };
}

/** 一课里一道题的结果（页面报的，核过的才留）。 */
export interface StepRow {
  id: string;
  kind: string;
  errors: number;
  demo: boolean;
  own: boolean;
}

/** 这一课学完（第一次学完才算）会出的事：要不要加默契（lesson）、结业了没有（done）、几件「师」。 */
export interface LessonOutcome {
  /** 第一次学完（重学、跳过以后再学不算）。 */
  first: boolean;
  /** 这一课加不加默契（第一次学完、今天还没到 3 课）。 */
  point: boolean;
  /** 这一下结业了。 */
  graduated: boolean;
  events: LedgerEvent[];
}

/**
 * 一课学完。rows 是这一课核过的每一道（顺序和课里一样）。改 d。
 * 开蒙：第一课学完（跳过的不算）；难关：看过演示的那道之后，同一种题一次就对；结业：最后一课学完。都一辈子一次。
 */
export function lessonDone(d: PrimerData, game: PrimerGame, lesson: string, rows: StepRow[], at: number): LessonOutcome {
  const p = progressOf(d, game);
  const bank = bankOf(game);
  const k = lessonIds(game).indexOf(lesson);
  const before = p.lessons[lesson]?.state;
  const first = before !== "done";
  p.lessons[lesson] = {
    state: "done",
    at,
    own: rows.filter((r) => r.own).length,
    demo: rows.filter((r) => r.demo).length,
    tries: rows.reduce((a, r) => a + r.errors, 0),
  };
  p.suggest = p.suggest.filter((x) => x !== lesson);
  if (p.current?.lesson === lesson) p.current = null;
  const out: LessonOutcome = { first, point: false, graduated: false, events: [] };
  if (first) {
    // 一天最多 3 课的分；重学的不加（考一道跳过的，后来真学完了，算第一次学完）
    const day = dayOf(at);
    if (d.today.day !== day) d.today = { day, lessons: 0 };
    if (d.today.lessons < LESSONS_PER_DAY) {
      d.today.lessons++;
      out.point = true;
    }
    if (k === 0 && !p.told.start) {
      p.told.start = true;
      out.events.push({ kind: "shi", key: `primer-start-${game}`, text: `她教你下${GAME_TEXT[game]}的${bank.lessonTitle(0)}` });
    }
    const hard = hardWon(rows);
    if (hard && !p.told.hard) {
      p.told.hard = true;
      out.events.push({ kind: "shi", key: `primer-hard-${game}`, text: `${bank.lessonTitle(k)}有一道她摆了一遍你才会，后来自己做对了` });
    }
  }
  if (k === bank.LESSONS.length - 1 && !p.doneAt) {
    p.doneAt = at;
    out.graduated = true;
  }
  if (out.graduated && !p.told.done) {
    p.told.done = true;
    out.events.push({ kind: "shi", key: `primer-done-${game}`, text: `你学完了${GAME_TEXT[game]}的启蒙` });
  }
  return out;
}


/** 一课的记录里有没有「难关」（和 web/primer.js 的 hardWonOf 一样）。 */
export function hardWon(rows: StepRow[]): boolean {
  for (let a = 0; a < rows.length; a++) {
    if (!rows[a].demo) continue;
    for (let b = a + 1; b < rows.length; b++) if (rows[b].kind === rows[a].kind && rows[b].own && rows[b].errors === 0) return true;
  }
  return false;
}

export interface ExamOutcome {
  passed: boolean;
  /** 这一下记成「学过（跳过）」的课。 */
  skipped: string[];
  graduated: boolean;
  events: LedgerEvent[];
}

/**
 * 考完（已经核过：ok 是核过、第一次就对的）。scope：一课的 id（考一道）或 all（整套结业题）。改 d。
 * 考一道对了：这一课记学过（跳过）；整套全对：前九课都记学过，结业（「你考过了象棋的启蒙」）；有错的那几课标「建议学一下」。
 */
export function examDone(d: PrimerData, game: PrimerGame, scope: string, results: { id: string; ok: boolean }[], at: number): ExamOutcome {
  const p = progressOf(d, game);
  const bank = bankOf(game);
  const out: ExamOutcome = { passed: false, skipped: [], graduated: false, events: [] };
  const skip = (id: string) => {
    const s = p.lessons[id]?.state;
    if (s === "done" || s === "skipped") return;
    p.lessons[id] = { state: "skipped", at };
    if (p.current?.lesson === id) p.current = null;
    out.skipped.push(id);
  };
  if (scope === "all") {
    const want = bank.FINAL_EXAM;
    const ok = want.every((id) => results.some((r) => r.id === id && r.ok));
    out.passed = ok;
    if (ok) {
      for (const id of lessonIds(game).slice(0, -1)) skip(id);
      p.examPassed = true;
      p.suggest = [];
      if (!p.doneAt) {
        p.doneAt = at;
        out.graduated = true;
      }
      if (!p.told.done) {
        p.told.done = true;
        out.events.push({ kind: "shi", key: `primer-done-${game}`, text: `你考过了${GAME_TEXT[game]}的启蒙` });
      }
    } else {
      p.suggest = [...new Set(want.filter((id) => !results.some((r) => r.id === id && r.ok)).map((id) => bank.puzzleById(id)!.lesson))];
    }
    return out;
  }
  if (!lessonIds(game).includes(scope)) return out;
  const exam = results[0];
  const want = bank.puzzleById(exam?.id ?? "");
  if (want && want.lesson === scope && want.role === "exam" && exam.ok) {
    out.passed = true;
    skip(scope);
  }
  return out;
}

/** 「清掉启蒙的进度」：只清它（问过的也清，下次选这种棋她再问），不动棋缘。 */
export function resetPrimer(d: PrimerData, game: PrimerGame) {
  d[game] = null;
  d.asked[game] = null;
}

// ── 读、存 ─────────────────────────────

const STATES: LessonState[] = ["learning", "done", "skipped"];
const ANSWERS: AskAnswer[] = ["play", "exam", "teach"];

export function parsePrimer(raw: unknown): PrimerData {
  const o = objectOf(raw);
  if (o.v !== 1) throw new Error(`不认得的版本 ${String(o.v)}`);
  const d = emptyPrimer();
  const asked = o.asked && typeof o.asked === "object" ? (o.asked as Record<string, unknown>) : {};
  for (const g of PRIMER_GAMES) d.asked[g] = ANSWERS.includes(asked[g] as AskAnswer) ? (asked[g] as AskAnswer) : null;
  const t = o.today && typeof o.today === "object" ? (o.today as Record<string, unknown>) : {};
  d.today = { day: typeof t.day === "string" ? t.day.slice(0, 10) : "", lessons: Number.isInteger(t.lessons) ? Math.max(0, Math.min(99, t.lessons as number)) : 0 };
  for (const g of PRIMER_GAMES) {
    const x = o[g];
    if (!x || typeof x !== "object") continue;
    const r = x as Record<string, unknown>;
    const p = emptyProgress();
    const ids = lessonIds(g);
    const cur = r.current as Record<string, unknown> | null;
    if (cur && typeof cur === "object" && ids.includes(cur.lesson as string) && Number.isInteger(cur.puzzle))
      p.current = { lesson: cur.lesson as string, puzzle: Math.max(0, Math.min(bankOf(g).lessonPuzzles(cur.lesson as string).length - 1, cur.puzzle as number)) };
    const ls = r.lessons && typeof r.lessons === "object" ? (r.lessons as Record<string, unknown>) : {};
    for (const id of ids) {
      const l = ls[id] as Record<string, unknown> | undefined;
      if (!l || !STATES.includes(l.state as LessonState) || typeof l.at !== "number") continue;
      const n = (v: unknown) => (Number.isInteger(v) && (v as number) >= 0 ? Math.min(999, v as number) : undefined);
      p.lessons[id] = {
        state: l.state as LessonState,
        at: l.at,
        ...(n(l.own) !== undefined ? { own: n(l.own) } : {}),
        ...(n(l.demo) !== undefined ? { demo: n(l.demo) } : {}),
        ...(n(l.tries) !== undefined ? { tries: n(l.tries) } : {}),
      };
    }
    p.suggest = Array.isArray(r.suggest) ? r.suggest.filter((s): s is string => ids.includes(s as string)) : [];
    p.doneAt = typeof r.doneAt === "number" ? r.doneAt : null;
    p.examPassed = r.examPassed === true;
    const told = r.told && typeof r.told === "object" ? (r.told as Record<string, unknown>) : {};
    p.told = { start: told.start === true, hard: told.hard === true, done: told.done === true };
    p.probeTold = r.probeTold === true;
    d[g] = p;
  }
  return d;
}

export class PrimerStore {
  data: PrimerData;
  private readonly file: JsonFile<PrimerData>;

  constructor(path: string, hooks: Pick<JsonFileOptions<PrimerData>, "report" | "clear" | "now">) {
    this.file = new JsonFile({ path, fallback: emptyPrimer, parse: parsePrimer, what: "启蒙的进度", ...hooks });
    this.data = this.file.load();
  }

  save() {
    return this.file.save(this.data);
  }
}

export type { BoardGame };
export { GAME_TEXT };
