// 页面报来的启蒙消息（docs/primer.md §7、§10.2）：象棋、围棋共用一套，照外来的数据查一遍（课、题都要在那种棋的题库里）。

import { bankOf, isPrimerGame, type PrimerGame } from "./primer-banks.js";

export type PrimerMsg =
  | { type: "primer-asking"; game: PrimerGame }
  | { type: "primer-ask"; game: PrimerGame; answer: "play" | "exam" | "teach" }
  | { type: "primer-list"; game: PrimerGame }
  | { type: "primer-open"; game: PrimerGame; lesson: string; restart: boolean; puzzle: number }
  | {
      type: "primer-step";
      game: PrimerGame;
      lesson: string;
      id: string;
      own: boolean;
      demo: boolean;
      errors: number;
      trace: unknown;
      skipped: boolean;
      exam: string | null;
      failed: boolean;
    }
  | { type: "primer-stuck"; game: PrimerGame; lesson: string; id: string }
  | { type: "primer-done"; game: PrimerGame; lesson: string }
  | { type: "primer-exam"; game: PrimerGame; scope: string; results: { id: string; ok: boolean; trace: unknown }[] }
  | { type: "primer-reset"; game: PrimerGame }
  | { type: "primer-q"; game: PrimerGame; text: string; lesson: string | null };

const int = (v: unknown, max: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(max, Math.round(v))) : null);

export function parsePrimerMsg(m: Record<string, unknown>, cleanText: (v: unknown) => string | null | undefined): PrimerMsg | null {
  const game = m.game;
  if (!isPrimerGame(game)) return null;
  const bank = bankOf(game);
  const isLesson = (v: unknown): v is string => typeof v === "string" && bank.LESSONS.some((l) => l.id === v);
  const known = (v: unknown): v is string => typeof v === "string" && !!bank.puzzleById(v);
  switch (m.type) {
    case "primer-asking":
    case "primer-list":
    case "primer-reset":
      return { type: m.type, game };
    case "primer-ask":
      return m.answer === "play" || m.answer === "exam" || m.answer === "teach" ? { type: "primer-ask", game, answer: m.answer } : null;
    case "primer-open":
      return isLesson(m.lesson) ? { type: "primer-open", game, lesson: m.lesson, restart: m.restart === true, puzzle: int(m.puzzle, 20) ?? 0 } : null;
    case "primer-step": {
      if (!isLesson(m.lesson) || !known(m.id)) return null;
      const exam = typeof m.exam === "string" && (m.exam === "all" || isLesson(m.exam)) ? m.exam : null;
      return {
        type: "primer-step",
        game,
        lesson: m.lesson,
        id: m.id,
        own: m.own === true,
        demo: m.demo === true,
        errors: int(m.errors, 99) ?? 0,
        trace: m.trace ?? null,
        skipped: m.skipped === true,
        exam,
        failed: m.failed === true,
      };
    }
    case "primer-stuck":
      return isLesson(m.lesson) && known(m.id) ? { type: "primer-stuck", game, lesson: m.lesson, id: m.id } : null;
    case "primer-done":
      return isLesson(m.lesson) ? { type: "primer-done", game, lesson: m.lesson } : null;
    case "primer-exam": {
      const scope = m.scope === "all" || isLesson(m.scope) ? (m.scope as string) : null;
      if (!scope || !Array.isArray(m.results)) return null;
      const results = m.results
        .slice(0, bank.FINAL_EXAM.length)
        .map((r) => (r && typeof r === "object" ? (r as Record<string, unknown>) : {}))
        .filter((r) => known(r.id))
        .map((r) => ({ id: r.id as string, ok: r.ok === true, trace: r.trace ?? null }));
      return { type: "primer-exam", game, scope, results };
    }
    case "primer-q": {
      const text = cleanText(m.text);
      if (!text) return null;
      return { type: "primer-q", game, text, lesson: isLesson(m.lesson) ? m.lesson : null };
    }
  }
  return null;
}
