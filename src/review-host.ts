// 复盘里叫她讲一句（三种棋、争一手都用）：同时只留一句，新的一句开讲前撤掉还没出字的那句。
// 还有五子棋复盘的钩子（docs/minigames-ai.md §3.6）：讲总评、讲某一手、回你问的；先后在 src/game-host.ts 的 reviewSay、reviewAsk。
// 从 index.ts 的 activate() 里拆出来，要用的从 deps 进来。

import { pickLine } from "./lines.js";
import { withVoice } from "./voice.js";

import type { Ply } from "./plies.js";
import type { GameRecord } from "./records.js";

import {
  REVIEW_CHARS,
  pointFits,
  pointPlain,
  pointText,
  reviewAskText,
  summaryText,
  type PointKind,
} from "./review.js";

import type { PluginTalkRequest, TalkHost } from "./talk-host.js";
import { stateText, type GameView } from "./talk-text.js";
import type { ToPage } from "./protocol.js";

import { type FromPage, type ReviewHerPhase } from "./protocol.js";
import type { ReviewAdapter } from "./game-host.js";

import type { Access } from "./access.js";

export interface ReviewDeps {
  post(m: ToPage): void;
  talk: TalkHost;
  access(): Access;
  rng(): number;
  /** 下一个句子编号（和别处的「她」那几句共用一个计数）。 */
  nextSeq(): number;
  /** 今天还能说几句，推给页面。 */
  sendLeft(): void;
  /** 今天说累了（主线说到了一天的上限）。 */
  tired(): void;
  /** 棋风笔记那几行（给模型的局面里带上）。 */
  notes(): string[];
}

/** 叫她讲一句（复盘、争一手都用）：同时只留一句。 */
export type ReviewTalk = ReturnType<typeof createReviewHost>["reviewTalk"];

export function createReviewHost(d: ReviewDeps) {
  const { post, talk, access, rng, nextSeq, sendLeft, tired, notes } = d;
  /** 复盘里最近叫的那一句；说完了也留着（语音可能还在念）。 */
  let reviewPending: { cancel(): void; started: boolean; done: boolean; superseded: boolean } | null = null;

  /** 不要上一句了：没出字的撤掉；说完了的停语音；出了字还没说完的让它写完（要存下来），写完再停语音。 */
  function stopReview() {
    const m = reviewPending;
    reviewPending = null;
    if (!m) return;
    if (m.done || !m.started) m.cancel();
    else m.superseded = true;
  }

  /** 复盘那一局的样子：走子照记录（不照页面的），分析是页面算好、这里查过的那几手。 */
  function reviewView(r: GameRecord, plies: Ply[]): GameView {
    const moves = r.moves.map((x) => x.cell);
    // 复盘只有五子棋（围棋、象棋的复盘是以后的）：you 只会是 black / white
    const view: GameView = { mode: r.meta.mode, level: r.meta.level, you: r.meta.you === "black" ? "black" : "white", moves, plies: [] };
    for (const p of plies) {
      if (p.turn > moves.length || moves[p.turn - 1] !== p.cell) continue;
      const by = (p.turn % 2 === 1) === (r.meta.you === "black") ? "you" : "her";
      if (p.by === by) view.plies[p.turn - 1] = p;
    }
    return view;
  }

  /** 叫她讲一句（kind review，只在小窗里）；只有模型说的才存（台词那句下次还会再叫）。 */
  function reviewTalk(
    req: Omit<PluginTalkRequest, "onText">,
    at: { id: string; turn: number; ask?: string; contest?: boolean; hand?: boolean },
    plain: string,
    save?: (text: string) => void,
  ) {
    stopReview();
    const sid = `r${nextSeq()}`;
    const out = (o: ReviewHerPhase) =>
      post({ type: "review-her", sid, id: at.id, turn: at.turn, ...(at.ask ? { ask: at.ask } : {}), ...(at.contest ? { contest: true } : {}), ...(at.hand ? { hand: true } : {}), ...o });
    const mark = { cancel: () => h.cancel(), started: false, done: false, superseded: false };
    out({ thinking: true });
    const h = talk.talk({
      ...withVoice(req, access().stage),
      onText: (delta) => {
        // 主线先给一段空的（「她在想」），那不算出了字（当成出了字的话，旧的那句就撤不掉了）
        if (delta) mark.started = true;
        out({ delta });
      },
    });
    reviewPending = mark;
    void h.done.then(
      (r) => {
        mark.done = true;
        if (mark.superseded) h.cancel();
        if (r.status === "said") {
          save?.(r.text);
          out({ done: true, text: r.text, via: "model" });
        } else if (r.status === "fallback") {
          out({ done: true, text: null, reason: r.reason, plain, ...(r.reason === "rate" ? { line: pickLine("ask-slow", {}, rng)?.say ?? "慢一点" } : {}) });
          if (r.reason === "day") tired();
        } else out({ done: true, text: null, reason: "cancelled" });
        sendLeft();
      },
      () => out({ done: true, text: null, reason: "error", plain }),
    );
  }

  /** 五子棋复盘的钩子（流水线在 src/game-host.ts 的 reviewSay、reviewAsk）。 */
  const gomokuReview: ReviewAdapter<GameView, Extract<FromPage, { type: "review-say" }>, Extract<FromPage, { type: "review-ask" }>> = {
    view: (r, m) => reviewView(r, m.plies),
    chars: REVIEW_CHARS,
    say(view, r, m) {
      if (m.kind === "sum") {
        const points = m.points
          .map((p) => ({ kind: p.kind, ply: view.plies[p.turn - 1] }))
          .filter((p): p is { kind: PointKind; ply: Ply } => !!p.ply && pointFits(p.kind, p.ply));
        const s = summaryText({ ...r.meta, you: view.you }, view.moves.length, points);
        return {
          sum: true,
          turn: view.moves.length,
          state: stateText(view, { ...(r.meta.result ? { result: r.meta.result } : {}), resigned: !!r.meta.resigned, notes: notes() }),
          event: s.event,
          style: s.style,
          plain: s.plain,
        };
      }
      const ply = view.plies[m.turn - 1];
      if (!ply || !pointFits(m.kind, ply)) return null;
      const t = pointText(m.kind, ply, view);
      return { sum: false, turn: m.turn, state: stateText(view, { at: m.turn }), event: t.event, style: t.style, plain: pointPlain(m.kind, ply) };
    },
    ask(view, _r, m) {
      const ply = m.turn ? view.plies[m.turn - 1] : undefined;
      const a = reviewAskText(ply, ply && m.kind && pointFits(m.kind, ply) ? m.kind : null);
      return { turn: m.turn, state: stateText(view, { at: m.turn }), event: a.event, style: a.style, plain: a.plain };
    },
  };

  return { stopReview, reviewView, reviewTalk, gomokuReview };
}
