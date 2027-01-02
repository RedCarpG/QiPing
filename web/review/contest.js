// @ts-check
// 复盘里「争一手」（docs/board-games/gufeng-refs.md §4）：你觉得那一手没错，深算一遍看翻不翻得过来；第二步「亲手下」：从那一手接着和她下完。
// 判定、深算的拼法在 web/contest.js；这里是复盘里的流程、签和亲手下那一盘。从 main.js 拆出来的（S、H 见 web/page-state.js）。

import { H, S } from "../page-state.js";
import { gameEntry } from "../games/index.js";
import { retryOf } from "./retry.js";
import { thinkingNode } from "../side.js";
import { REVIEW_GAP_MS, dropReview, kickLater, reviewMoves, setAt } from "./index.js";
import { CONTEST, GomokuContest, HAND, contestVerdict, gomokuHandEval, handEnd, handVerdict, handWords, xqContestAnalysis, xqCp } from "../contest.js";
import { runSliced } from "../think.js";
import { cellsOf, colorAt, createGomoku } from "../gomoku-play.js";
import { SIZE, fiveThrough } from "../gomoku-rules.js";
import { rapfiContest } from "../gomoku-rapfi.js";
import { positionAt as xqPos } from "../xiangqi-review.js";
import { buildPly as xqBuildPly } from "../xiangqi-analysis.js";
import { cue } from "../sound.js";
import { createXiangqi } from "../xiangqi-play.js";
import { BLACK as XQ_BLACK } from "../xiangqi-rules.js";

/** id 写死在 index.html 里的元素，一定在。 @param {string} id */
const $ = (id) => /** @type {HTMLElement} */ (document.getElementById(id));

// ── 争一手（docs/board-games/gufeng-refs.md §4 第一步）─────────────
// 复盘里你下的、被标成大错的那一手旁边一枚纸签「争一手」：点了她深算那一手。翻案了她认、那个转折点改标；没翻案她把罚你的那条线
// 在盘上摆一遍（「该走的」同一个画法）、说一句为什么。只在刚下完的这一局（src "live"）、五子棋和象棋（揭棋没有分析）；一局最多争 2 手。
// rv.contest：{ n（争了几手）, at: { [第几手]: { state: "thinking" | "overturned" | "upheld", line（罚你的那几手，从你这一手以后）, text, plain } } }。

const CONTEST_MAX = 2;

/** 这一局能不能争（打开复盘时定）。 */
export function contestAllowed(rv) {
  return rv.src === "live" && !!rv.id && gameEntry(rv.game).review.contest && !rv.jieqi;
}

export const contestOf = (rv, turn) => rv.contest?.at[turn] ?? null;

/** 这个转折点旁边出不出纸签：你的大错；争过的那几手一直在（显示结果），没争的在用完以前出。 */
function contestable(rv, p) {
  if (!rv.contest || p.kind !== "bad") return false;
  // 再想一手：想对了（你认了那一手是错的）、正在判的那一手不出争一手
  const r = retryOf(rv, p.turn);
  if (r && !contestOf(rv, p.turn) && (r.state === "judging" || r.state === "found")) return false;
  return !!contestOf(rv, p.turn) || rv.contest.n < CONTEST_MAX;
}

/** 转折点那一行的点和字：翻了案的那一手改标（空心朱圈、「不算错」）。 */
export const contestKind = (rv, p, kind) => (contestOf(rv, p.turn)?.state === "overturned" ? "fair" : kind);
export const contestLabel = (rv, p, text) => (contestOf(rv, p.turn)?.state === "overturned" ? `${text.split(" · ")[0]} · 不算错` : text);

/** 转折点那一行右边的纸签（没有就 null）。 */
export function contestSlip(rv, p) {
  if (!contestable(rv, p)) return null;
  const c = contestOf(rv, p.turn);
  const b = document.createElement("button");
  b.type = "button";
  b.className = "contest";
  if (!c) {
    b.textContent = "争一手";
    b.title = "不服这一手：她再深算一遍";
    b.addEventListener("click", () => contestStart(rv, p.turn));
  } else if (c.state === "thinking") {
    b.classList.add("thinking");
    b.disabled = true;
    b.setAttribute("aria-label", "她在想");
    b.append(thinkingNode(""));
  } else if (c.state === "overturned") {
    b.classList.add("won");
    b.disabled = true;
    b.textContent = "翻案";
    b.title = "深算以后这一手不算错";
  } else {
    const on = rv.show === "punish" && rv.at === p.turn;
    b.classList.add("held");
    b.textContent = on ? "收起" : "再摆一遍";
    b.setAttribute("aria-pressed", String(on));
    b.title = "她没看错：罚你的那条线";
    b.addEventListener("click", () => contestShow(rv, p.turn));
  }
  return b;
}

/** 点了「争一手」：停到那一手，她在想；深算在后台跑完了 contestSettle。 */
function contestStart(rv, turn) {
  if (S.review !== rv || !rv.contest || contestOf(rv, turn) || rv.contest.n >= CONTEST_MAX) return;
  const r = retryOf(rv, turn);
  if (r?.state === "judging" || r?.state === "found") return;
  if (r && r.state === "ask") (r.state = "gave"), (r.sel = null);
  rv.contest.n++;
  rv.contest.at[turn] = { state: "thinking", line: [], text: null, plain: null };
  rv.lastAct = performance.now();
  if (rv.at !== turn) setAt(turn);
  contestRun(rv, turn);
  H.render();
}

/**
 * 在后台深算第 turn 手（切片跑，页面不卡；web/contest.js）。五子棋：一份 GomokuContest。象棋：走之前、走了以后两个局面，
 * 装了 Pikafish 的走它（engine.analyze，出错退回自带的），拼成一步的分析（buildPly）取 loss 和她罚你的那几步（lineNext）。
 * 同一时间只算一手：上一手还在算时点的那一手排在后面。
 */
function contestRun(rv, turn) {
  const ct = rv.contest;
  if (ct.stop) return (ct.queue ??= []).push(turn);
  const done = (res) => {
    ct.stop = null;
    const v = contestVerdict({ game: /** @type {"gomoku" | "xiangqi"} */ (gameEntry(rv.game).id), loss: res.loss, before: res.before });
    contestSettle(rv, turn, { ...res, overturned: v.overturned, reason: v.reason });
    const next = ct.queue?.shift();
    if (next !== undefined && S.review === rv) contestRun(rv, next);
  };
  if (rv.game !== "xiangqi") {
    const builtin = () => (ct.stop = runSliced(new GomokuContest({ moves: rv.moves, turn }), (/** @type {any} */ r) => done({ loss: r.loss, before: r.before, best: r.before, line: r.line }), { sliceMs: CONTEST.gomoku.sliceMs }));
    if (!H.rapfi.usable()) return void builtin();
    // 装了 Rapfi：下之前、下了以后两个局面各问一次（各 3 秒）；哪一个出错就整手用自带的深算（两把尺子不混）
    const ask = (k, cb) => {
      let local = false;
      const stop = H.rapfi.analyze(
        { moves: rv.moves.slice(0, k), renju: !!rv.renju },
        (raw) => cb(raw),
        // 插件回 null、迟迟不回：这一手整个换成自带的深算（ct.stop 换成它的）
        () => ((local = true), builtin(), null),
        { ms: CONTEST.gomoku.rapfiMs },
      );
      return local ? ct.stop : stop;
    };
    const five = (() => {
      const cells = cellsOf(rv.moves, turn);
      const c = rv.moves[turn - 1];
      return !!fiveThrough(cells, c % SIZE, Math.floor(c / SIZE), colorAt(turn - 1));
    })();
    ct.stop = ask(turn - 1, (before) => {
      const finish = (after) => {
        const r = rapfiContest({ moves: rv.moves, turn, before, after, linePlies: CONTEST.gomoku.linePlies });
        done({ loss: r.loss, before: r.before, best: r.before, line: r.line });
      };
      if (five) return finish(null);
      ct.stop = ask(turn, finish);
    });
    return;
  }
  const pos = xqPos(rv.fen, rv.moves, turn - 1);
  const move = rv.moves[turn - 1];
  const after = pos.copy();
  after.make(move);
  const over = !after.legalMoves().length;
  const one = (k, exact, cb) =>
    H.engine.analyze(
      { startFen: rv.fen, moves: rv.moves.slice(0, k) },
      (raw) => cb(raw),
      (d) => runSliced(xqContestAnalysis({ startFen: rv.fen, moves: rv.moves.slice(0, k), legalMoves: () => xqPos(rv.fen, rv.moves, k).legalMoves() }, { exact }), d, { sliceMs: CONTEST.xiangqi.sliceMs }),
      { ms: CONTEST.xiangqi.pikaMs },
    );
  ct.stop = one(turn - 1, move, (before) => {
    const finish = (afterRaw) => {
      const p = xqBuildPly({ pos, move, by: "you", turn, before, after: afterRaw, you: rv.you });
      // best：「该走的」的局势（分，你那一方看），亲手下到头和它比
      done({ loss: p.loss, before: p.before, best: xqCp(before), line: p.lineNext ?? [] });
    };
    if (over) return finish(null);
    ct.stop = one(turn, null, finish);
  });
}

/**
 * 深算完了：res { overturned, reason, loss, before, line, plain? }。没翻案的把罚你的线摆上；翻了案响一句（声音开着时，只这里有）。
 * 报给插件：她讲一句（叫不了模型时插件给兜底的那句），翻了案插件记旧事、加默契。plain 是截图、页面测试直接给的那句（不报插件）。
 */
export function contestSettle(rv, turn, res) {
  const c = contestOf(rv, turn);
  if (!c || c.state !== "thinking") return;
  c.state = res.overturned ? "overturned" : "upheld";
  c.line = res.line ?? [];
  c.best = Number.isFinite(res.best) ? res.best : null;
  c.plain = res.plain ?? null;
  if (S.review !== rv) return;
  if (!res.overturned && rv.at === turn) rv.show = "punish";
  if (res.overturned) cue("concede", { at: 0 });
  if (!c.plain) {
    c.speaking = true;
    const shallow = reviewMoves(rv)[turn - 1]?.diff ?? null;
    H.send({ type: "contest", id: rv.id, game: gameEntry(rv.game).id, turn, overturned: !!res.overturned, reason: res.reason ?? null, loss: res.loss ?? null, shallow, line: c.line });
  }
  H.render();
}

/** 插件回的她那一句（review-her 带 contest）：一段段的字、完了；没说成的用插件给的兜底那句。 */
export function onContestHer(m) {
  // 亲手下比完了她讲的那一句（棋盘可能还停在亲手下那一盘，复盘在 branch.back 里留着）
  if (m.hand) return onHandHer(m);
  const rv = S.review ?? S.branch?.back;
  const c = rv && m.id === rv.id ? contestOf(rv, m.turn) : null;
  if (!c) return;
  if (typeof m.delta === "string" && m.delta) c.text = (c.text ?? "") + m.delta;
  if (m.done) {
    c.speaking = false;
    kickLater(REVIEW_GAP_MS);
    if (typeof m.text === "string" && m.text) c.text = m.text;
    else if (!c.text) c.plain = typeof m.plain === "string" && m.plain ? m.plain : c.state === "overturned" ? "……是我看浅了。" : "再算一遍也一样。";
  }
  H.render();
}

/** 没翻案的那一手：摆 / 收起罚你的那条线。 */
function contestShow(rv, turn) {
  if (S.review !== rv) return;
  if (rv.at !== turn) setAt(turn);
  rv.show = rv.show === "punish" ? null : "punish";
  rv.lastAct = performance.now();
  H.render();
}

/** 停在争过的那一手时，「这一手」底下加的几行：你不服、她在想 / 她认 / 她说为什么。 */
export function contestEntries(rv) {
  const c = contestOf(rv, rv.at);
  if (!c) return [];
  const out = [{ kind: "you", text: "这一手我不服。" }];
  if (c.state === "thinking" || (c.speaking && !c.text)) out.push({ kind: "her", text: "", thinking: true });
  else out.push({ kind: "her", id: `c${rv.at}`, text: c.text ?? c.plain ?? "" });
  out.push(...handEntries(rv, rv.at, c));
  return out;
}

/** 盘上摆的罚你的那条线（没摆是 null）：从你那一手以后的着法。 */
export function contestLine(rv) {
  if (rv.show !== "punish") return null;
  const c = contestOf(rv, rv.at);
  return c?.state === "upheld" && c.line.length ? c.line.slice(0, 6) : null;
}

// ── 争一手第二步：亲手下（docs/board-games/gufeng-refs.md §4）─────────────
// 没翻案的那一手，她说完为什么以后底下一句你的「那我下给你看」：点了另起一盘（和「从这里接着下」一样的换一手，web/*-play.js 的 hand），
// 从你那一手以后接着下，她用全力罚；两边加起来五子棋 8 手、象棋 10 步（contest.js 的 HAND）。下满了（或分出胜负）深算到头的局面，
// 和第一步深算记下的「该走的」比（handVerdict）：差得不多算你有理——和翻案一样改标、报插件记旧事、加默契；不算的什么都不扣。
// 一手只能亲手下一次（没下完回复盘也算下过）；一局最多争 2 手的额度和第一步共用（亲手下的就是争过的那一手，不另算）。
// c.hand（复盘里那一手的）：{ state: "playing" | "won" | "lost" | "left", plies（下了几手）, gap, reason, text, plain, speaking }。
// branch.hand（亲手下那一盘的）：{ turn, plies（最多几手）, best（该走的局势）, state: "playing" | "judging" | "won" | "lost", played, stop }。

/** 这一手能不能亲手下：没翻案、她说完了、还没下过；象棋要在象棋这边（看的是别的棋时先点上沿的「象」签）。 */
function handable(rv, turn) {
  const c = contestOf(rv, turn);
  if (!c || c.state !== "upheld" || c.speaking || c.hand) return false;
  return rv.game === "xiangqi" ? S.kind === "xiangqi" : rv.game !== "go";
}

const handUnit = (game) => gameEntry(game).unit;

/** 复盘「这一手」底下亲手下那几行：你的「那我下给你看」（一个按钮）；下过了是你下了几手、比的结果、她怎么说。 */
function handEntries(rv, turn, c) {
  const u = handUnit(rv.game);
  const n = HAND[gameEntry(rv.game).id].plies;
  if (handable(rv, turn))
    return [{ kind: "act", text: "那我下给你看", title: `照你这一${u}接着下，她用全力罚；两边加起来最多 ${n} ${u}，到头比局势`, onClick: () => handStart(rv, turn) }];
  const h = c.hand;
  if (!h) return [];
  const out = [{ kind: "you", text: h.state === "left" ? `亲手下了 ${h.plies} ${u}，没下完。` : `我亲手下了 ${h.plies} ${u}。` }];
  if (h.state === "won" || h.state === "lost") {
    out.push({ kind: "note", text: handLine(rv.game, h), ...(h.state === "won" ? { stamp: "有理" } : {}) });
    if (h.speaking && !h.text) out.push({ kind: "her", text: "", thinking: true });
    else if (h.text || h.plain) out.push({ kind: "her", id: `h${turn}`, text: h.text ?? h.plain });
  }
  return out;
}

/** 比完了那一行（算法的，contest.js 的 handWords）。 */
const handLine = (game, h) => handWords(game === "xiangqi" ? "xiangqi" : "gomoku", { ok: h.state === "won", gap: h.gap ?? null, reason: h.reason ?? null });

/** 点了「那我下给你看」：另起一盘从那一手以后接着下（她先）。原来的复盘留着，下完回去。 */
function handStart(rv, turn) {
  if (S.review !== rv || !handable(rv, turn)) return;
  const c = contestOf(rv, turn);
  const game = gameEntry(rv.game).id;
  const plies = HAND[game].plies;
  c.hand = { state: "playing", plies: 0, gap: null, reason: null, text: null, plain: null };
  rv.at = turn;
  dropReview();
  const hand = { turn, plies, best: c.best ?? null, state: "playing", played: 0, stop: null };
  if (game === "gomoku") {
    H.gm.park();
    S.branch = { from: turn, back: rv, gomoku: true, viewing: S.viewing, feed: S.feed, lastSep: S.lastSep, hand };
    S.viewing = null;
    S.gmBranch = createGomoku(H.gmCtx);
    S.prefs.tab = "game";
    S.sub = "live";
    H.savePrefs();
    S.gmBranch.start("page", { branch: { from: turn, moves: rv.moves, you: rv.you, an: rv.an, plies: rv.plies, notes: rv.notes, inherit: H.gm.inherit(), hand: { plies } } });
  } else {
    S.branch = { from: turn, back: rv, xq: true, viewing: S.viewing, hand };
    S.viewing = null;
    S.xqBranch = createXiangqi(H.altCtx);
    const wrap = $("wrap");
    S.xqBranch.resize(Math.min(wrap.clientWidth, wrap.clientHeight));
    S.prefs.tab = "game";
    S.sub = "live";
    H.savePrefs();
    S.xqBranch.start("page", {
      branch: { fen: rv.fen, moves: rv.moves.slice(0, turn), her: rv.you === XQ_BLACK ? 0 : XQ_BLACK, handicap: rv.hc.handicap, giver: rv.hc.giver, raws: rv.an.slice(0, turn + 1), hand: { plies } },
    });
  }
  H.render();
  $("board").focus({ preventScroll: true });
}

/** 亲手下停了（web/*-play.js 的 onHandEnd）：深算到头的局面，和「该走的」比。 */
export function handEnd_({ moves, winner }) {
  const b = S.branch;
  if (!b?.hand || b.hand.state !== "playing") return;
  const h = b.hand;
  h.state = "judging";
  h.played = moves.length - b.from;
  const c = contestOf(b.back, h.turn);
  if (c?.hand) c.hand.plies = h.played;
  const game = b.xq ? "xiangqi" : "gomoku";
  // 到头的局面轮到谁：着法数的奇偶和你那一手（第 turn 手，你下的）比
  const youToMove = (moves.length - h.turn) % 2 === 0 ? false : true;
  if (h.forced) return handSettle(b, h.forced);
  const settle = (raw) => {
    h.stop = null;
    const v = handVerdict({ game, best: h.best, end: winner ? null : handEnd(game, raw, youToMove), winner });
    handSettle(b, { ok: v.ok, gap: v.gap, reason: v.reason });
  };
  H.render();
  if (winner) return settle(null);
  if (game === "gomoku") {
    h.stop = runSliced(gomokuHandEval(moves), settle, { sliceMs: HAND.gomoku.sliceMs });
    return;
  }
  const rv = b.back;
  h.stop = H.engine.analyze(
    { startFen: rv.fen, moves },
    (raw) => settle(raw),
    (d) => runSliced(xqContestAnalysis({ startFen: rv.fen, moves, legalMoves: () => xqPos(rv.fen, moves, moves.length).legalMoves() }, { budgetMs: HAND.xiangqi.budgetMs }), d, { sliceMs: HAND.xiangqi.sliceMs }),
    { ms: HAND.xiangqi.pikaMs },
  );
}

/**
 * 比完了：res { ok, gap, reason, plain? }。算你有理的那一手在复盘里改标（和翻案一样）、响一声；报给插件（她讲一句；算你有理的记旧事、加默契）。
 * plain 是截图、页面测试直接给的那句（不报插件）。
 */
function handSettle(b, res) {
  const h = b.hand;
  if (!h || (h.state !== "judging" && h.state !== "playing")) return;
  h.state = res.ok ? "won" : "lost";
  const rv = b.back;
  const c = contestOf(rv, h.turn);
  if (c) {
    c.hand = { ...(c.hand ?? {}), state: h.state, plies: h.played ?? c.hand?.plies ?? 0, gap: res.gap ?? null, reason: res.reason ?? null, text: null, plain: res.plain ?? null };
    if (res.ok) {
      c.state = "overturned";
      c.via = "hand";
    }
  }
  if (res.ok) cue("concede", { at: 0 });
  if (c && !res.plain && rv.id) {
    c.hand.speaking = true;
    H.send({ type: "contest", id: rv.id, game: gameEntry(rv.game).id, turn: h.turn, hand: true, overturned: !!res.ok, reason: res.reason ?? null, gap: res.gap ?? null, plies: c.hand.plies, loss: null, shallow: null, line: [] });
  }
  H.render();
}

/** 插件回的亲手下那一句（review-her 带 contest、hand）。 */
function onHandHer(m) {
  const rv = S.review ?? S.branch?.back;
  const c = rv && m.id === rv.id ? contestOf(rv, m.turn) : null;
  const h = c?.hand;
  if (!h) return;
  if (typeof m.delta === "string" && m.delta) h.text = (h.text ?? "") + m.delta;
  if (m.done) {
    h.speaking = false;
    if (typeof m.text === "string" && m.text) h.text = m.text;
    else if (!h.text) h.plain = typeof m.plain === "string" && m.plain ? m.plain : h.state === "won" ? "……行，这一手算你的。" : "下到这儿，还是我占着。";
  }
  H.render();
}

/** 亲手下停了以后上沿第一格。 */
export function handStatus() {
  const h = S.branch?.hand;
  if (!h) return null;
  if (h.state === "judging" || h.state === "playing") return { text: "手数已满 · 判定中……", win: false };
  return { text: h.state === "won" ? "算你有理" : "还是她占着", win: h.state === "won" };
}

/** 亲手下的上沿第二格：她用全力、还剩几手。 */
export function handModeLine() {
  const p = H.alt().hand;
  if (!S.branch?.hand || !p) return "";
  const u = handUnit(S.branch.xq ? "xiangqi" : "gomoku");
  return p.done ? `亲手下 · 下了 ${p.played} ${u}` : `亲手下 · 她全力以赴 · 还剩 ${p.total - p.played} ${u}`;
}

/** 亲手下那一盘「本局」最底下的几行：在比、比完了的那一行、她说的。 */
export function handFeed() {
  const h = S.branch?.hand;
  if (!h) return [];
  if (h.state === "judging") return [{ kind: "her", text: "", thinking: true }];
  const c = contestOf(S.branch.back, h.turn);
  if (!c?.hand || (h.state !== "won" && h.state !== "lost")) return [];
  /** @type {{ kind: string, text: string, stamp?: string, thinking?: boolean }[]} */
  const out = [{ kind: "note", text: handLine(S.branch.xq ? "xiangqi" : "gomoku", c.hand), ...(h.state === "won" ? { stamp: "有理" } : {}) }];
  if (c.hand.speaking && !c.hand.text) out.push({ kind: "her", text: "", thinking: true });
  else if (c.hand.text || c.hand.plain) out.push({ kind: "her", text: c.hand.text ?? c.hand.plain });
  return out;
}
