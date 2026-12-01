// 启蒙（docs/primer.md）和残局：一课一课地教（开课、做题、卡住了她提一句、学完了报给棋缘），残局题的进度。
// 从 index.ts 的 activate() 里拆出来，要用的从 deps 进来；正在上的那一课（primerRun）只有这里用，跟着搬过来。

import type { Ctx } from "./ctx.js";

import { reportDeed, type DeedHost } from "./deeds.js";

import { STAGES, addPrimer, addPuzzleBond } from "./bond.js";
import { record as recordMemory } from "./ledger.js";

import { dropTalk } from "./talk-pace.js";

import { FINALE, PRIMER_APPLAUD_MS } from "./finale.js";
import {
  PrimerStore,
  answerAsk as primerAnswer,
  cleanTrace,
  examDone as primerExamDone,
  lessonDone as primerLessonDone,
  openLesson as primerOpenLesson,
  resetPrimer,
  stepDone as primerStepDone,
  verifyStep,
  type StepRow,
} from "./primer.js";
import { askedTalk, lessonEndTalk, primerState, stuckTalk, type PrimerFacts } from "./primer-text.js";
import { GAME_TEXT as PRIMER_GAME_TEXT, LAST_LESSON, bankOf, type PrimerGame } from "./primer-banks.js";
import type { PrimerMsg } from "./primer-msg.js";
import { PuzzleStore, pickPuzzle, puzzleView, recordPuzzle, type PuzzleMsg } from "./puzzle.js";

export interface PrimerDeps extends Ctx {
  primer: PrimerStore;
  puzzles: PuzzleStore;
  deedHost: DeedHost;
  savePrefs(): void;
  sendLeft(): unknown;
  sendPrimer(game?: PrimerGame): void;
}

export function createPrimerHost(d: PrimerDeps) {
  const { S, cirra, post, now, access, talk, primer, puzzles, bond, ledger, deedHost, saveBond, saveLedger, savePrefs, sendBond, sendLeft, sendPrimer, sayLine, speak } = d;
  let primerRun: { game: PrimerGame; lesson: string; rows: Map<string, StepRow>; stuckSaid: boolean } | null = null;
  /** 开了一局棋：正在上的那一课算放下了。 */
  const resetPrimerRun = () => {
    primerRun = null;
  };

  const savePrimer = () => primer.save();
  /** 进启蒙：正下着的局（第十课那一盘没下完就回课表的）不要了，她的话也不记进哪一局。 */
  function leaveGames() {
    dropTalk(S.live);
    dropTalk(S.xqLive);
    dropTalk(S.goLive);
    S.live = null;
    S.goLive = null;
    S.xqLive = null;
    talk.setContext(null);
  }
  /** 启蒙里说台词：不记进对局记录（课不是一局）。 */
  const primerLine = (id: string, values?: Record<string, string | number>) => sayLine(id, values, id, false);
  const sumLevels = (l?: Record<string, { you: number; her: number; draw: number }>) => (l ? Object.values(l).reduce((a, v) => a + v.you + v.her + v.draw, 0) : 0);
  function playedCounts() {
    const go = Object.values(S.stats.go ?? {}).reduce((a, g) => a + sumLevels(g?.levels), 0);
    return { gomoku: sumLevels(S.stats.levels) + S.stats.guide.you + S.stats.guide.her + S.stats.guide.draw, go, xiangqi: sumLevels(S.stats.xiangqi?.levels) };
  }
  function primerFacts(game: PrimerGame, lesson: string): PrimerFacts {
    const p = primer.data[game];
    const before = p
      ? Object.entries(p.lessons)
          .filter(([id, l]) => l.state === "done" && id !== lesson)
          .map(([id, l]) => [id, l.at] as [string, number])
          .sort((a, b) => a[1] - b[1])
      : [];
    const run = primerRun?.game === game && primerRun.lesson === lesson ? primerRun : null;
    const rows = run ? bankOf(game).lessonPuzzles(lesson).flatMap((q) => (run.rows.has(q.id) ? [run.rows.get(q.id)!] : [])) : [];
    return { game, lesson, rows, before, played: playedCounts(), stage: STAGES[access().stage]?.name ?? "初识" };
  }

  /** 一课学完（核过每一道）：进度、默契（一天最多 3 课）、三件「师」、课末她那一句。viaGame：第十课那一盘的终局那句已经说了。 */
  function finishLesson(game: PrimerGame, lesson: string, o: { viaGame?: boolean; recordId?: string } = {}) {
    const run = primerRun?.game === game && primerRun.lesson === lesson ? primerRun : null;
    const { LESSONS, lessonTitle, lessonPuzzles } = bankOf(game);
    const list = lessonPuzzles(lesson).filter((q) => q.kind !== "game");
    if (!o.viaGame && (!run || list.some((q) => !run.rows.has(q.id)))) return false;
    const facts = primerFacts(game, lesson);
    const at = now();
    const out = primerLessonDone(primer.data, game, lesson, facts.rows, at);
    savePrimer();
    if (out.point) addPrimer(bond.data, { at, game, kind: "lesson" });
    if (out.graduated) {
      addPrimer(bond.data, { at, game, kind: "done" });
      reportDeed(deedHost, "primer-done", { game });
    }
    if (out.events.length) {
      recordMemory(ledger.data, out.events, { at, game, ...(o.recordId ? { rec: o.recordId } : {}) });
      saveLedger();
    }
    saveBond();
    sendBond();
    sendPrimer(game);
    if (run) primerRun = null;
    if (o.viaGame) return true;
    const t = lessonEndTalk(facts, { graduated: out.graduated });
    const k = LESSONS.findIndex((l) => l.id === lesson);
    speak({
      kind: "ending",
      state: primerState(facts),
      event: t.event,
      style: t.style,
      filler: false,
      maxChars: 60,
      ...(out.graduated ? { emotion: FINALE.primer.emotion } : {}),
      fallback: out.graduated ? { kind: "primer-done" } : { kind: "primer-lesson-done", values: { lesson: lessonTitle(k) } },
    }, out.graduated ? { onEnd: () => applaudLater() } : {});
    sendLeft();
    return true;
  }

  /**
   * 结业（不是下那一盘结的：考过结业题、学完最后一课）她拍拍手（applaud）：ending 那句说完再做。
   * 主线的 pet.react 两秒一次，ending 退回台词那一下刚用过，所以等 PRIMER_APPLAUD_MS 再叫；小窗关了也照做（动作在桌面上）。
   */
  function applaudLater() {
    const t = setTimeout(() => talk.react({ emotion: FINALE.primer.emotion, moment: FINALE.primer.moment }), PRIMER_APPLAUD_MS);
    (t as { unref?: () => void }).unref?.();
  }

  /** 第十课那一盘下完：这一课学过、结业（记进度、默契、旧事），回给终局那句的事实。 */
  function primerGameEnd(game: PrimerGame, recordId?: string): string {
    const before = !!primer.data[game]?.doneAt;
    primerRun = null;
    finishLesson(game, LAST_LESSON[game], { viaGame: true, ...(recordId ? { recordId } : {}) });
    // 结业以后侧边栏的「玩法」默认换成指点（docs/primer.md §5.3；你能改）
    if (S.prefs.mode === "primer") {
      S.prefs.mode = "guide";
      savePrefs();
      post({ type: "prefs", prefs: S.prefs, talkLevel: talk.level() });
    }
    const nth = game === "go" ? "第八课" : "第十课";
    return before
      ? `这是启蒙${nth}那一盘（主人之前已经考过了结业题），下完这一课也学过了。`
      : `这是启蒙${nth}那一盘，下完主人就学完了${PRIMER_GAME_TEXT[game]}的启蒙（结业）。`;
  }

  /**
   * 五子棋「残局」（docs/board-games/journey-design.md §4.2、plan-done.md §9 R1）：页面要一道就按难度挑一道（休息时只出 1–2 档）；做完照同一套判法重放核一次，
   * 记进度、调难度；第一次做完 +1 默契（§3.1「闯关」那一行，一天最多 3 道），跳过不算。
   */
  function onPuzzle(m: PuzzleMsg) {
    const sendPuzzle = (brk: boolean, avoid: string | null) => {
      const p = pickPuzzle(puzzles.data, { brk, avoid });
      post({ type: "puzzle", view: { ...puzzleView(puzzles.data), puzzle: p, brk } });
    };
    switch (m.type) {
      case "puzzle-want":
        leaveGames();
        sendPuzzle(m.brk, m.avoid);
        return;
      case "puzzle-done": {
        const at = now();
        const out = recordPuzzle(puzzles.data, m, at);
        if (!out.ok) {
          cirra.log.warn(`残局核不过：${m.id}（${out.why}）`);
          return;
        }
        puzzles.save();
        if (!out.skipped) {
          if (out.bond) {
            addPuzzleBond(bond.data, { at });
            saveBond();
            sendBond();
          }
          sayLine(out.own ? "puzzle-right" : "puzzle-done", undefined, out.own ? "puzzle-right" : "puzzle-done", false);
        }
        post({ type: "puzzle-progress", view: puzzleView(puzzles.data) });
        return;
      }
      case "puzzle-checked":
        // 页面里再证一次用了多久（看 200 ms 够不够）
        if (m.ms > 200) cirra.log.info(`残局再证用了 ${m.ms} ms（${m.nodes} 个节点）：${m.id}`);
        return;
      case "puzzle-bad":
        cirra.log.warn(`残局页面里证不过：${m.id ?? "?"}（${m.why}）`);
        return;
      case "puzzle-stuck":
        sayLine("puzzle-stuck", undefined, "puzzle-stuck", false);
        return;
    }
  }

  function onPrimer(m: PrimerMsg) {
    const game = m.game;
    const { LESSONS, lessonTitle, lessonPuzzles } = bankOf(game);
    switch (m.type) {
      case "primer-asking":
        primerLine(game === "go" ? "primer-ask-go" : "primer-ask-xq");
        return;
      case "primer-ask":
        primerAnswer(primer.data, game, m.answer);
        savePrimer();
        sendPrimer(game);
        if (m.answer === "teach") primerLine(game === "go" ? "primer-open-go" : "primer-open");
        return;
      case "primer-list": {
        leaveGames();
        primerRun = null;
        const cur = primer.data[game]?.current;
        const k = cur ? LESSONS.findIndex((l) => l.id === cur.lesson) : -1;
        if (k >= 0 && cur!.puzzle > 0) primerLine("primer-list", { lesson: lessonTitle(k) });
        sendPrimer(game);
        return;
      }
      case "primer-open":
        leaveGames();
        primerOpenLesson(primer.data, game, m.lesson, m.restart ? 0 : m.puzzle, now());
        savePrimer();
        // 这一课从头核：从中间接着学的，前面那几道上次核过了（进度里记着学到哪）
        primerRun = { game, lesson: m.lesson, rows: new Map(), stuckSaid: false };
        if (!m.restart && m.puzzle > 0)
          for (const q of lessonPuzzles(m.lesson).slice(0, m.puzzle)) primerRun.rows.set(q.id, { id: q.id, kind: q.kind, errors: 0, demo: false, own: true });
        sendPrimer(game);
        return;
      case "primer-step": {
        if (m.exam) return; // 考的那几道在 primer-exam 一起核
        const q = verifyStep(m.id, m.trace, m.skipped, game);
        if (!q || q.lesson !== m.lesson) return;
        if (!primerRun || primerRun.game !== game || primerRun.lesson !== m.lesson) primerRun = { game, lesson: m.lesson, rows: new Map(), stuckSaid: false };
        // 跳过、看过演示的不算自己做对；核不过的不记
        const own = m.own && !m.skipped && !m.demo;
        primerRun.rows.set(q.id, { id: q.id, kind: q.kind, errors: m.errors, demo: m.demo || m.skipped, own });
        primerStepDone(primer.data, game, m.lesson, q.id);
        savePrimer();
        const list = lessonPuzzles(m.lesson);
        const last = list[list.length - 1]?.id === q.id;
        if (!last && !m.skipped) primerLine(q.role === "try" && own && m.errors === 0 ? "primer-try-right" : "primer-right");
        return;
      }
      case "primer-stuck": {
        if (!primerRun || primerRun.game !== game || primerRun.lesson !== m.lesson || primerRun.stuckSaid) return;
        primerRun.stuckSaid = true;
        const facts = primerFacts(game, m.lesson);
        const t = stuckTalk(facts, m.id);
        // 接了模型：叫不了就不说（不带 fallback，照旧）；没有模型（单独运行）：说台词（docs/standalone.md §13）
        if (!talk.available) {
          primerLine(game === "go" ? "primer-stuck-go" : "primer-stuck");
          return;
        }
        speak({ kind: "moment", weight: "normal", state: primerState(facts), event: t.event, style: t.style, maxChars: 40, filler: false });
        return;
      }
      case "primer-done":
        finishLesson(game, m.lesson);
        return;
      case "primer-exam": {
        const results = m.results.map((r) => ({ id: r.id, ok: r.ok && !!verifyStep(r.id, r.trace, false, game) && !!cleanTrace(r.trace, game) }));
        const at = now();
        const out = primerExamDone(primer.data, game, m.scope, results, at);
        savePrimer();
        if (out.graduated) {
          addPrimer(bond.data, { at, game, kind: "done" });
          reportDeed(deedHost, "primer-done", { game });
          saveBond();
        }
        if (out.events.length) {
          recordMemory(ledger.data, out.events, { at, game });
          saveLedger();
        }
        sendBond();
        sendPrimer(game);
        const k = LESSONS.findIndex((l) => l.id === m.scope);
        // 结业题全过、就此结业：她拍拍手（finale.ts 的 primer 那一行）
        if (m.scope === "all") sayLine(out.passed ? "primer-exam-pass" : "primer-exam-miss", undefined, undefined, false, out.graduated ? FINALE.primer : undefined);
        else primerLine(out.passed ? "primer-skip-pass" : "primer-skip-miss", { lesson: k >= 0 ? lessonTitle(k) : "" });
        return;
      }
      case "primer-reset":
        resetPrimer(primer.data, game);
        primerRun = null;
        savePrimer();
        sendPrimer(game);
        return;
      case "primer-q": {
        const t = askedTalk(game, m.lesson);
        speak(
          { kind: "asked", question: m.text, state: t.state, event: "主人在启蒙里问了一句。", style: t.style, maxChars: 120, fallback: { kind: "ask-plain", values: { why: "这个以后会碰到，先把这一课做完。" } } },
          { question: { text: m.text, via: "sidebar" } },
        );
        return;
      }
    }
  }

  return { savePrimer, leaveGames, primerGameEnd, onPuzzle, onPrimer, resetPrimerRun };
}

export type PrimerHost = ReturnType<typeof createPrimerHost>;
