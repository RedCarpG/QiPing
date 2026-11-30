// 争一手（docs/board-games/gufeng-refs.md §4，src/contest.ts 管文字）：复盘里你不服她判的那一手，页面深算完了报过来；
// 翻了案她认、改标、记「趣」、默契 +1，没翻案说为什么。第二步「亲手下」：没翻案的那一手另起一盘下给你看，比完了在这里认。
// 只认最近下完的那一局、一局 2 手、一手亲手下一次。从 index.ts 的 activate() 里拆出来，要用的从 deps 进来。

import type { Ctx } from "./ctx.js";
import { addContest } from "./bond.js";
import { record as recordMemory } from "./ledger.js";
import { pickLine } from "./lines.js";

import type { Ply } from "./plies.js";
import type { GameRecord } from "./records.js";

import { CONTEST_CHARS, CONTEST_MAX, contestEvent, contestText, handEvent, handText, heldWhy, type ContestFacts, type HandFacts } from "./contest.js";

import { xqStateText } from "./xiangqi-talk-text.js";

import { stateText } from "./talk-text.js";
import type { FromPage } from "./protocol.js";

import type { ReviewTalk } from "./review-host.js";
import type { GameView } from "./talk-text.js";
import type { XqReviewView } from "./xq-review-host.js";
export interface ContestDeps extends Ctx {
  /** 叫她讲一句（src/review-host.ts）。 */
  reviewTalk: ReviewTalk;
  /** 五子棋复盘那一局的样子（src/review-host.ts）。 */
  reviewView(r: GameRecord, plies: Ply[]): GameView;
  /** 象棋复盘那一局的样子（src/xq-review-host.ts）。 */
  xqReviewView: XqReviewView;
}

export function createContestHost(d: ContestDeps) {
  const { post, records, bond, ledger, saveBond, saveLedger, sendBond, now, rng, reviewTalk, reviewView, xqReviewView } = d;
  // 只认这种棋最近下完的那一局（刚下完的这一局；棋录里的旧局页面不出签）、你下的那一手；一局最多 2 手（关了窗、重开插件就是新的一局了）。
  // 翻了案：旧事记一条「趣」、默契 +1（算进每天的上限）；没翻案什么都不扣。水平分不动。

  const contested = new Map<string, number[]>();

  function contestSay(m: Extract<FromPage, { type: "contest" }>) {
    const gone = (reason: string) => post({ type: "review-her", id: m.id, turn: m.turn, contest: true, done: true, text: null, reason });
    const r = records.load(m.id);
    const game = r?.meta.game ?? "gomoku";
    // 揭棋没有分析，不争
    if (!r || game !== m.game || r.meta.result === null || r.meta.jieqi) return gone("gone");
    const latest = records.list(0, 30).rows.find((x) => (x.game ?? "gomoku") === m.game);
    if (latest?.id !== m.id) return gone("old");
    if (r.moves[m.turn - 1]?.by !== "you") return gone("bad");
    const turns = contested.get(m.id) ?? [];
    const first = !turns.includes(m.turn);
    if (first && turns.length >= CONTEST_MAX) return gone("full");
    if (first) contested.set(m.id, [...turns, m.turn]);
    const g = { moves: r.moves.map((x) => x.cell), ...(typeof r.meta.fen === "string" ? { startFen: r.meta.fen } : {}) };
    const facts: ContestFacts = { ...m, shallow: m.shallow ?? r.moves[m.turn - 1]?.diff ?? null };
    if (first && m.overturned) {
      const at = now();
      if (recordMemory(ledger.data, [contestEvent(facts)], { at, game: m.game, rec: m.id }).length) saveLedger();
      if (addContest(bond.data, { at, game: m.game, recordId: m.id }).entry) saveBond();
      sendBond();
    }
    const t = contestText(facts, g);
    const said = m.overturned
      ? (pickLine("contest-won", { turn: String(m.turn) }, rng)?.say ?? "……是我看浅了。")
      : (pickLine("contest-held", { why: heldWhy(facts, g) }, rng)?.say ?? heldWhy(facts, g));
    const xv = m.game === "xiangqi" ? xqReviewView(r, {}) : null;
    const state = xv ? xqStateText(xv.v, { at: Math.min(m.turn, xv.v.moves.length) }) : stateText(reviewView(r, []), { at: m.turn });
    reviewTalk(
      {
        kind: "review",
        turn: m.turn,
        state,
        event: t.event,
        style: t.style,
        maxChars: CONTEST_CHARS,
        fallback: { say: said },
      },
      { id: m.id, turn: m.turn, contest: true },
      said,
    );
  }

  // ── 争一手第二步：亲手下（docs/board-games/gufeng-refs.md §4，src/contest.ts）──────
  // 页面比完了报过来：只认第一步争过、没翻案的那一手（contested 里有），一手只认一次。算你有理的和翻案一样：旧事「趣」、默契 +1；
  // 不算的什么都不扣。水平分不动。

  const handDone = new Map<string, number[]>();

  function handSay(m: Extract<FromPage, { type: "contest-hand" }>) {
    const gone = (reason: string) => post({ type: "review-her", id: m.id, turn: m.turn, contest: true, hand: true, done: true, text: null, reason });
    const r = records.load(m.id);
    const game = r?.meta.game ?? "gomoku";
    if (!r || game !== m.game || r.meta.result === null || r.meta.jieqi) return gone("gone");
    if (!(contested.get(m.id) ?? []).includes(m.turn)) return gone("bad");
    const done = handDone.get(m.id) ?? [];
    const first = !done.includes(m.turn);
    if (first) handDone.set(m.id, [...done, m.turn]);
    const g = { moves: r.moves.map((x) => x.cell), ...(typeof r.meta.fen === "string" ? { startFen: r.meta.fen } : {}) };
    const facts: HandFacts = { game: m.game, turn: m.turn, ok: m.ok, reason: m.reason, gap: m.gap, plies: m.plies };
    if (first && m.ok) {
      const at = now();
      if (recordMemory(ledger.data, [handEvent(facts)], { at, game: m.game, rec: m.id }).length) saveLedger();
      if (addContest(bond.data, { at, game: m.game, recordId: m.id }).entry) saveBond();
      sendBond();
    }
    const t = handText(facts, g);
    const said = m.ok ? (pickLine("contest-hand-won", { turn: String(m.turn) }, rng)?.say ?? "……行，这一手算你的。") : (pickLine("contest-hand-held", {}, rng)?.say ?? "下到这儿，还是我占着。");
    const xv = m.game === "xiangqi" ? xqReviewView(r, {}) : null;
    const state = xv ? xqStateText(xv.v, { at: Math.min(m.turn, xv.v.moves.length) }) : stateText(reviewView(r, []), { at: m.turn });
    reviewTalk(
      { kind: "review", turn: m.turn, state, event: t.event, style: t.style, maxChars: CONTEST_CHARS, fallback: { say: said } },
      { id: m.id, turn: m.turn, contest: true, hand: true },
      said,
    );
  }

  return { contestSay, handSay };
}
