// 一盘下完以后（src/aftermath.ts 管规则）：五子棋的终局钩子（endGame；流水线在 src/game-host.ts）、
// 情绪延续（moodFor）、局后深算换关键一手（deepKey）、回到桌面后她提一句（desk）。
// 从 index.ts 的 activate() 里拆出来：各块都要的在 ctx（src/ctx.ts），别的从 deps 进来。

import type { PluginGameRecord, PluginReactionLine } from "cirra-plugins-kit/api";

import { pickLine } from "./lines.js";
import * as after from "./aftermath.js";
import { FINALE, endLine, finaleOf } from "./finale.js";
import { addGame, sideOf } from "./style-notes.js";
import { roundSummary } from "./bond-q3.js";
import { stateText } from "./talk-text.js";
import { RECORD_STREAK, RECORD_FASTEST } from "./consts.js";
import { type GameEnd, summary, tally, endKind } from "./stats.js";
import { yourMovesOf, type Live } from "./live.js";
import type { Ctx } from "./ctx.js";
import type { GameAdapter, GameHost } from "./game-host.js";

export interface AftermathDeps extends Ctx {
  aft: after.AftermathStore;
  /** 终局流水线（src/game-host.ts）。 */
  game: GameHost;
  /** 定品那句（这一局升了品才有；拿了就清掉）。 */
  takePin(): { event: string; style: string; fallback: PluginReactionLine } | null;
  notes(): string[];
  sendLeft(): unknown;
  sendStats(): unknown;
  /** 存成绩（stats.json）。 */
  save(): void;
}

export function createAftermathHost(d: AftermathDeps) {
  const { save, cirra, post, now, rng, S, records, talk, access, sayLine, aft, takePin, notes, sendLeft, sendStats } = d;
  const { endGameWith } = d.game;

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

  /** 报给主线成绩榜的：连胜；最快赢她（没悔棋、自己连五赢的才算，你下了几手）。 */
  function bests(m: GameEnd): PluginGameRecord[] {
    if (m.mode !== "play" || m.level === "easy" || m.probe) return [];
    return [
      { name: RECORD_STREAK, value: S.stats.bestStreak, better: "higher", unit: "局" },
      ...(m.result === "you" && m.undos === 0 ? [{ name: RECORD_FASTEST, value: m.yourMoves, better: "lower" as const, unit: "手" }] : []),
    ];
  }

  /** 五子棋的终局钩子（src/game-host.ts 的流水线照它填）。 */
  const gomokuEnd: GameAdapter<Live> = {
    id: "gomoku",
    unit: "手",
    // 先记成绩，再撤她没说完的那句
    order: { statsFirst: true },
    branchValues: (m) => ({ moves: m.moves }),
    tag: (game, m0) => (game.adapt?.probe ? { ...m0, probe: true } : m0),
    mode: (_game, m) => m.mode,
    viewMode: (game) => game.view.mode,
    bond: (game, m) => ({
      game: {
        game: "gomoku",
        mode: m.mode,
        // 「跟着你」当「认真」（§4.5，level 已经是 normal）；试探局按「让着你」（§4.7）
        level: m.probe ? "easy" : m.level,
        result: m.result,
        resigned: m.resigned,
        turns: m.moves,
        yourMoves: m.yourMoves,
        ...(m.thinkMs !== undefined ? { thinkMs: m.thinkMs } : {}),
        blunders: game.blunders,
        goods: game.goods,
        intercepts: game.intercepts,
        ...(m.guideOff ? { guideOff: true } : {}),
        undos: m.undos,
        scores: gomokuEnd.scores(game),
        moves: [...game.view.moves],
        ...(records.current ? { recordId: records.current.id } : {}),
        at: now(),
      },
      guide: game.guideFacts,
    }),
    lite: (game) => ({ you: game.view.you, moves: [...game.view.moves] }),
    handicap: () => false,
    primer: () => false,
    level: (game, m, s) => {
      const mine = yourMovesOf(game.view);
      const first = game.view.you === "black" ? 1 : 2;
      return {
        o: { adapt: game.adapt, mine, level: m.level, mode: m.mode, result: m.result, turns: m.moves },
        counted: s.counted,
        deep: {
          moves: [...game.view.moves],
          turns: mine.map((_, i) => first + 2 * i),
          state: stateText(game.view, { result: m.result, resigned: m.resigned, notes: notes() }),
          keyPlies: after.gomokuKeyPlies(game.view.plies),
        },
      };
    },
    pins: () => true,
    finale: (game, m, o) => ({
      result: m.result,
      resigned: m.resigned,
      hard: m.level === "hard" && m.mode === "play" && !m.adaptive,
      scores: game.view.plies.map((p) => p?.score),
      graduated: o.graduated,
    }),
    keyPlies: (game) => after.gomokuKeyPlies(game.view.plies),
    keyWords: (game) => after.gomokuWords(game.view),
    ending: (game, m) => ({
      values: { moves: m.moves },
      turn: m.moves,
      state: stateText(game.view, { result: m.result, resigned: m.resigned, notes: notes() }),
      head: `一局完了：${m.timeout ? "限时里主人超时了，她赢了" : m.resigned ? "主人认输，她赢了" : m.result === "you" ? "主人连五赢了" : m.result === "her" ? "她连五赢了" : m.agreed ? "主人求和，她答应了，和棋" : "下满了，和棋"}，一共 ${m.moves} 手`,
    }),
    style: (_game, { q, pn, grad, sw, ke }) => (grad?.style ?? sw?.style ?? `一两句。${ke?.style ?? ""}`) + (pn?.style ?? "") + q.style,
    lowest: (game) => after.lowest(game.view.plies.map((p) => p?.score)),
    recordEnd: (m) => (m.agreed ? { reason: "agreed" } : {}),
    bests: (_game, m) => bests(m),
    scores: (game) => Array.from({ length: game.view.moves.length }, (_, k) => game.view.plies[k]?.score ?? null),
    plan: () => true,
    styleNote: (game, m) => {
      const yours = game.view.moves.filter((_, k) => (k % 2 === 0) === (game.view.you === "black")).slice(0, 3);
      return (s) =>
        addGame(s, {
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
    },
  };

  function endGame(m0: GameEnd) {
    const game = S.live;
    if (!game) return endBare(m0);
    // 换一手那一盘收过了就不再收（真下的那一盘不看 over）
    if (game.branch && game.over) return;
    endGameWith(gomokuEnd, game, m0);
  }

  /** 页面报了终局、后台没有在下的那一局：记成绩、说输赢那句台词、记录和小结照常，不交给棋缘和「跟着你」。 */
  function endBare(m: GameEnd) {
    S.stats = tally(S.stats, m);
    save();
    sendStats();
    talk.setContext(null);
    // 没有这一局的定品那句：清掉
    takePin();
    const fin = finaleOf({ result: m.result, resigned: m.resigned, hard: m.level === "hard" && m.mode === "play" && !m.adaptive, scores: [], graduated: false });
    const endId = m.timeout ? "blitz-timeout" : endLine(endKind(m), fin);
    sayLine(endId, { moves: m.moves }, undefined, true, FINALE[fin]);
    records.end(m.result, m.resigned, { ...gomokuEnd.recordEnd(m), ...(m.timeout ? { timeout: true as const } : {}) });
    for (const r of bests(m)) cirra.games.record(r);
    talk.round({ summary: roundSummary(summary(m, S.stats), []), ...(records.current ? { recordId: records.current.id } : {}) });
    cirra.diary.count("棋枰");
    sendLeft();
  }

  return { moodFor, deepKey, desk, endGame };
}

export type AftermathHost = ReturnType<typeof createAftermathHost>;
