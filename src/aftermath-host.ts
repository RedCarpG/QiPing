// 一盘下完以后（src/aftermath.ts 管规则）：五子棋的终局（endGame：记成绩、交给棋缘和「跟着你」、她说终局那句）、
// 关键一手、情绪延续、回到桌面后她提一句（desk）、棋风笔记存盘。三种棋的终局都用这里的 keyEnding、noteAfter、moodFor。
// 从 index.ts 的 activate() 里拆出来：各块都要的在 ctx（src/ctx.ts），别的从 deps 进来。

import type { PluginReactionLine } from "cirra-plugins-kit/api";

import { pickLine } from "./lines.js";

import { dropTalk } from "./talk-pace.js";
import * as after from "./aftermath.js";

import { FINALE, endLine, finaleOf, type Face } from "./finale.js";

import type { Shift, YourMove } from "./level.js";

import { addGame, sideOf } from "./style-notes.js";

import { roundSummary } from "./bond-q3.js";

import type { PluginTalkRequest } from "./talk-host.js";
import { stateText, type Mode } from "./talk-text.js";

import { RECORD_STREAK, type Level, RECORD_FASTEST, type AdaptGame } from "./consts.js";

import { type GameEnd, summary, tally, endKind } from "./stats.js";

import { type AdaptLive, yourMovesOf, type Live } from "./live.js";

import type { Ctx, SpeakExtra } from "./ctx.js";
import { graduateTalk } from "./ask-text.js";
import type { Settled } from "./state.js";
import type { bondPlay } from "./bond-play.js";
import type { bondQ3 } from "./bond-q3.js";
import type { KeyPly } from "./aftermath.js";
export interface AftermathDeps extends Ctx {
  aft: after.AftermathStore;
  q2: ReturnType<typeof bondPlay>;
  q3: ReturnType<typeof bondQ3>;
  /** 赌注那一句（没押是 null）。 */
  betNow(): string | null;
  /** 五子棋这一局交给棋缘。 */
  bondEnd(game: Live, m: GameEnd): Settled;
  /** 终局那句：有模型叫模型、没有说台词，带着神色。 */
  endWith(line: { id: string; values: Record<string, string | number> }, face: Face, req: Omit<PluginTalkRequest, "onText">, extra?: SpeakExtra): void;
  /** 「跟着你」（index.ts）：这局完了水平分怎么动、突变时她说的、升品那句、换档以后推给页面。 */
  levelEnd(kind: AdaptGame, o: { adapt?: AdaptLive; mine: YourMove[]; level: Level; mode: Mode; result: "you" | "her" | "draw"; turns: number; handicap?: boolean }, counted: boolean, deep?: { moves: number[]; startFen?: string; turns: number[]; state: string; keyPlies: KeyPly[] }): Shift | null;
  shiftEnd(kind: AdaptGame, shift: Shift, o: { adaptive: boolean; level: Level; mode: Mode }): { event: string; style: string; fallback: string };
  takePin(): { event: string; style: string; fallback: PluginReactionLine } | null;
  sendPlan(kind?: AdaptGame): void;
  noteRun(): void;
  notes(): string[];
  sendLeft(): unknown;
  sendStats(): unknown;
  writeStyleFile(value: unknown, space: number): void;
  /** 存成绩（stats.json）。 */
  save(): void;
}

export function createAftermathHost(d: AftermathDeps) {
  const { save, cirra, post, now, rng, S, records, talk, access, sayLine, aft, q2, q3, betNow, bondEnd, endWith, levelEnd, shiftEnd, takePin, sendPlan, noteRun, notes, sendLeft, sendStats, writeStyleFile } = d;

  /** 关键一手（A）：ending 多带的事实、口气、叫不了模型时那句；侧边栏「看那一手」跳到哪。 */
  function keyEnding(key: after.KeyMove | null, words: after.KeyWords, recordId: string | undefined, mode?: string) {
    if (!key) return null;
    return {
      event: after.keyFacts(key, words),
      // 对弈里只点出是第几手，不讲为什么
      style: mode === "play" ? after.KEY_STYLE_PLAY : after.KEY_STYLE,
      fallback: after.keyLine(key, words.unit) as PluginReactionLine,
      ...(recordId ? { see: { recordId, turn: key.turn } } : {}),
    };
  }

  /** 一局完了记下（情绪延续、桌面那句看它）。 */
  function noteAfter(g: Parameters<typeof after.noteGame>[1]) {
    after.noteGame(aft.data, g);
    aft.save();
  }

  /**
   * 开局的情绪（B）：上一局输给你、被翻盘、连赢你、你连输；隔了 6 小时以上不提，一局只提一次。
   * 用了就换掉开局那句台词（mood-<由头>-<口气档>），opening 的 event、style 多一段。
   */
  function moodFor(game: after.GameKind) {
    const mood = after.moodOf(aft.data, now(), access().stage, game);
    if (!mood) return null;
    aft.data.moodTold = aft.data.last!.at;
    aft.save();
    return mood;
  }

  /**
   * 局后深算交来的每一手（deepResult 调它）：
   * 按深算再挑一次关键一手；和对局时挑的不一样就只更新「看那一手」的位置（ending 已经说过，不再说）和桌面那句提的那一手。
   */
  function deepKey(recordId: string, plies: after.KeyPly[], unit: "手" | "步") {
    const key = after.pickKey(plies, "deep");
    const last = aft.data.last;
    if (last?.recordId === recordId) {
      last.key = key ? { turn: key.turn, kind: key.kind, unit } : null;
      aft.save();
    }
    post({ type: "key-move", recordId, turn: key?.turn ?? null });
    return key;
  }

  const desk = after.deskTimer({
    store: aft,
    now,
    rng,
    // 「回到桌面」那句是桌宠在桌面上说的：没有模型（单独运行，没有桌面）时不说；Cirra 里（接口 1.31 起都有 talk）照旧
    on: () => S.prefs.afterTalk && talk.available,
    open: () => S.ready,
    status: () => {
      try {
        return cirra.status.get();
      } catch {
        return null;
      }
    },
    say: (line) => {
      const l = pickLine(line.kind, line.values, rng);
      const face = line.face ?? (l ? { emotion: l.emotion ?? "neutral", moment: l.moment } : undefined);
      return talk.react({ line: { kind: line.kind, values: line.values }, say: l?.say, emotion: face?.emotion, moment: face?.moment }).said !== null;
    },
    log: (why) => cirra.log.info(`局后那句没说：${why}`),
  });

  function endGame(m0: GameEnd) {
    const game = S.live;
    const m: GameEnd = game?.adapt?.probe ? { ...m0, probe: true } : m0;
    if (game?.branch) {
      // 换一手下完了：不算成绩、不进记录、不交代给她；说一句台词
      if (game.over) return;
      game.over = true;
      dropTalk(game);
      talk.setContext(null);
      sayLine(endKind(m), { moves: m.moves });
      sendLeft();
      return;
    }
    S.stats = tally(S.stats, m);
    save();
    sendStats();
    if (game) {
      game.over = true;
      dropTalk(game);
    }
    talk.setContext(null);
    // 棋缘先算（出师那一局终局那句要说）
    const settled = game ? bondEnd(game, m) : null;
    const bet = betNow();
    const q = game
      ? q2.end({ game: "gomoku", mode: m.mode, result: m.result, counted: !!settled?.counted, undos: m.undos, lite: { you: game.view.you, moves: [...game.view.moves] }, handicap: false, mimic: m.mimic ?? 0, ...(records.current ? { recordId: records.current.id } : {}) })
      : null;
    // 水平分先更新（突变那句要在这一局的 ending 里说，§6.2）
    let sw: ReturnType<typeof shiftEnd> | null = null;
    if (game) {
      noteRun();
      const mine = yourMovesOf(game.view);
      const first = game.view.you === "black" ? 1 : 2;
      const shift = levelEnd(
        "gomoku",
        { adapt: game.adapt, mine, level: m.level, mode: m.mode, result: m.result, turns: m.moves },
        !!settled?.counted,
        {
          moves: [...game.view.moves],
          turns: mine.map((_, i) => first + 2 * i),
          state: stateText(game.view, { result: m.result, resigned: m.resigned, notes: notes() }),
          keyPlies: after.gomokuKeyPlies(game.view.plies),
        },
      );
      if (shift) sw = shiftEnd("gomoku", shift, { adaptive: !!game.adapt, level: m.level, mode: m.mode });
    }
    // 定品（src/pin.ts）：这一局升了品，终局那句带上
    const pn = takePin();
    // 她的表情、动作（finale.ts 的表）：险胜、翻盘换那两句台词
    const fin = finaleOf({
      result: m.result,
      resigned: m.resigned,
      hard: m.level === "hard" && m.mode === "play" && !m.adaptive,
      scores: game?.view.plies.map((p) => p?.score) ?? [],
      graduated: !!settled?.graduated,
    });
    const endId = m.timeout ? "blitz-timeout" : endLine(endKind(m), fin);
    if (!game) sayLine(endId, { moves: m.moves }, undefined, true, FINALE[fin]);
    if (game) {
      const result = m.timeout ? "快棋里主人超时了，她赢了" : m.resigned ? "主人认输，她赢了" : m.result === "you" ? "主人连五赢了" : m.result === "her" ? "她连五赢了" : m.agreed ? "主人求和，她答应了，和棋" : "下满了，和棋";
      const grad = settled?.graduated ? graduateTalk("gomoku") : null;
      // 关键一手：出师、水平突变那一局 ending 说那件事，不点评
      const key = after.pickKey(after.gomokuKeyPlies(game.view.plies));
      const ke = grad || sw || pn ? null : keyEnding(key, after.gomokuWords(game.view), records.current?.id, game.view.mode);
      endWith({ id: endId, values: { moves: m.moves } }, FINALE[fin],
        {
          kind: "ending",
          turn: m.moves,
          state: stateText(game.view, { result: m.result, resigned: m.resigned, notes: notes() }),
          event: `一局完了：${result}，一共 ${m.moves} 手${game.blunders ? `；主人这局大错 ${game.blunders} 次` : ""}${game.goods ? `、好棋 ${game.goods} 次` : ""}。${grad?.event ?? sw?.event ?? ke?.event ?? ""}${pn?.event ?? ""}${q?.event ?? ""}`,
          style: (grad?.style ?? sw?.style ?? `一两句。${ke?.style ?? ""}`) + (pn?.style ?? "") + (q?.style ?? ""),
          filler: false,
          maxChars: ke || pn ? 80 : 60,
          emotion: FINALE[fin].emotion,
          ...(grad ? { fallback: { kind: "guide-graduate" } as PluginReactionLine } : pn ? { fallback: pn.fallback } : sw ? { fallback: { kind: sw.fallback } as PluginReactionLine } : ke ? { fallback: ke.fallback } : {}),
        },
        { ...(ke?.see ? { see: ke.see } : {}), ...(q?.onEnd ? { onEnd: q.onEnd } : {}) },
      );
      noteAfter({
        game: "gomoku",
        finale: fin,
        mode: m.mode,
        result: m.result,
        at: now(),
        resigned: m.resigned,
        moves: m.moves,
        ...(records.current ? { recordId: records.current.id } : {}),
        key: key ? { turn: key.turn, kind: key.kind, unit: "手" } : null,
        lowest: after.lowest(game.view.plies.map((p) => p?.score)),
      });
    }
    records.end(m.result, m.resigned, m.agreed ? { reason: "agreed" } : {});
    // 先叫 ending、再 round：主线的 round() 会收掉这一局的对话（ending 那句主线等它说完）
    if (m.mode === "play" && m.level !== "easy" && !m.probe) {
      cirra.games.record({ name: RECORD_STREAK, value: S.stats.bestStreak, better: "higher", unit: "局" });
      // 最快赢她：没悔棋、自己连五赢的才算（你下了几手）
      if (m.result === "you" && m.undos === 0) cirra.games.record({ name: RECORD_FASTEST, value: m.yourMoves, better: "lower", unit: "手" });
    }
    // Q3：棋谱本提议、写进长期记忆；小结带棋缘的事（「主人第 31 手翻盘，她记下了」）
    const extras = game
      ? q3.afterGame({
          game: "gomoku",
          mode: m.mode,
          level: m.probe ? "easy" : m.level,
          result: m.result,
          counted: !!settled?.counted,
          out: settled?.out ?? null,
          kept: settled?.kept ?? [],
          scores: Array.from({ length: game.view.moves.length }, (_, k) => game.view.plies[k]?.score ?? null),
          goods: game.goods,
          blunders: game.blunders,
          yourMoves: m.yourMoves,
          bet,
          lite: { you: game.view.you, moves: [...game.view.moves] },
          ...(records.current ? { recordId: records.current.id } : {}),
        })
      : [];
    talk.round({ summary: roundSummary(summary(m, S.stats), extras), ...(records.current ? { recordId: records.current.id } : {}) });
    cirra.diary.count("棋枰");
    if (game) sendPlan("gomoku");
    if (game) {
      const yours = game.view.moves.filter((_, k) => (k % 2 === 0) === (game.view.you === "black")).slice(0, 3);
      S.style = addGame(S.style, {
        at: now(),
        mode: m.mode,
        level: game.view.level,
        you: game.view.you,
        result: m.result,
        turns: m.moves,
        undos: m.undos,
        blunders: game.blunders,
        goods: game.goods,
        missed: game.missed,
        ...(sideOf(yours) ? { side: sideOf(yours) } : {}),
      });
      writeStyle();
    }
    sendLeft();
  }

  function writeStyle() {
    writeStyleFile(S.style, 1);
  }

  return { keyEnding, noteAfter, moodFor, deepKey, desk, endGame, writeStyle };
}

export type AftermathHost = ReturnType<typeof createAftermathHost>;
