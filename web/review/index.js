// @ts-check
// 复盘（docs/minigames-ai.md §3.6）：能不能复盘、进出复盘、停到第几手、补算各局面的分析、转折点、叫她讲、复盘里问她。
// 从 main.js 拆出来的；和 main.js 共用的状态在 web/page-state.js 的 S，main.js 的函数从 H 叫。
// 再想一手在 retry.js、争一手和亲手下在 contest.js、从这里接着下在 branch.js、复盘页怎么画在 page.js。

import { H, S } from "../page-state.js";
import { BLACK, SIZE, WHITE, fiveThrough } from "../gomoku-rules.js";
import { cellsOf, colorAt } from "../gomoku-play.js";
import { BLACK as XQ_BLACK, Game as XqGame, START_FEN as XQ_START } from "../xiangqi-rules.js";
import { jieqiOfRecord } from "../games/xiangqi/variants.js";
import { jieqiText, jieqiXr } from "../jieqi.js";
import { mateReplay, positionAt as xqPos, xqTurningPoints } from "../xiangqi-review.js";
import { toChinese as xqChinese } from "../xiangqi-notation.js";
import { BLACK as GO_BLACK, WHITE as GO_WHITE } from "../go-rules.js";
import { goFacts, goGameAt, goTurningPoints } from "../go-review.js";
import { contestAllowed, contestOf, onContestHer } from "./contest.js";
import { gameEntry } from "../games/index.js";
import { motion } from "../motion.js";
import { runSliced } from "../think.js";
import { Analysis as GoAnalysis, buildPly as goBuildPly } from "../go-analysis.js";
import { Analysis as XqAnalysis, buildPly as xqBuildPly, toRaw as xqToRaw } from "../xiangqi-analysis.js";
import { WON } from "../gomoku-ai.js";
import { Analysis, buildPly } from "../gomoku-analysis.js";
import { turningPoints } from "../side.js";
import { retryLive } from "./retry.js";
import { markHint } from "../hints.js";

/** id 写死在 index.html 里的元素，一定在。 @param {string} id */
const $ = (id) => /** @type {HTMLElement} */ (document.getElementById(id));
/** 复盘：在一个转折点停这么久才叫她讲（按住方向键一路走过去不叫）；两句之间至少隔这么久（主线 5 秒一次）。 */
export const REVIEW_DWELL_MS = 450;
export const REVIEW_GAP_MS = 5200;


// ── 复盘（docs/minigames-ai.md §3.6）─────────────────────────────
// review：{ src: "live" | "old", id（对局记录）, moves, you, meta, five（最后一手连五）, stored（记录里的分）, an（每个局面的分析）,
//   plies（第 k 手的分析）, notes（她每手搜索的结论）, at（停在第几手）, points（转折点）, said（第 k 手她讲的，0 是总评）,
//   asks（你在复盘里问的）, pending（等着回的那一句）, busy（在算的）, coolUntil、dwellUntil、timer（什么时候再叫她） }。
// 以前的局只存了每手的分：补算每个局面（和下棋时同一套分析，切片跑），先算正停着的那一手和转折点。

/** 点了小笺上的「问她这一手 ›」：左边对话的输入框问的是复盘里正看着的那一手（askingMove）。 */
S.askMove = false;

/** 能复盘的：看着以前的一局，或者这一局下完了（换一手的不算）。 */
export function reviewable() {
  if (S.branch || S.review) return null;
  const g = S.viewing ? H.gameOf(S.viewing) : S.kind;
  if (S.viewing) return { moves: S.viewing.moves.length };
  // 围棋（G4）：这一局下完了（启蒙那一盘、换一手的不算）
  if (g === "go") return !H.primerOn() && !S.primerGame && !S.goBranch && H.go.over && H.go.moves ? { moves: H.go.moves } : null;
  // 象棋（X3）：这一局下完了（启蒙那一盘、换一手的不算）
  if (g === "xiangqi") return !H.primerOn() && !S.primerGame && !S.xqBranch && H.xq.over && H.xq.moves ? { moves: H.xq.moves } : null;
  if (H.gm.over) return { moves: H.gm.moves };
  return null;
}

export function enterReview() {
  if (!reviewable()) return;
  H.gm.hush();
  // 围棋、象棋的复盘各摆一份（REVIEW），五子棋照下面摆
  const own = H.REVIEW[S.viewing ? H.gameOf(S.viewing) : S.kind];
  if (own) return openReview(own.of());
  let rv;
  if (S.viewing) {
    const rec = S.viewing;
    rv = {
      src: "old",
      id: rec.id,
      moves: rec.moves.map((m) => m.cell),
      you: rec.meta.you === "black" ? BLACK : WHITE,
      meta: { mode: rec.meta.mode, level: rec.meta.level, result: rec.meta.result, resigned: !!rec.meta.resigned },
      stored: rec.moves.map((m) => ({ score: m.score ?? null, diff: m.diff ?? null })),
      an: [],
      plies: [],
      notes: [],
      said: {},
    };
    // 讲过的直接显示，不再叫她
    if (rec.review?.summary) rv.said[0] = { text: rec.review.summary, final: true };
    for (const [t, text] of Object.entries(rec.review?.points ?? {})) if (Number(t) > 0) rv.said[Number(t)] = { text, final: true };
  } else rv = { src: "live", id: S.recordId, ...H.gm.reviewSource(), said: {} };
  const n = rv.moves.length;
  const last = rv.moves[n - 1];
  rv.five = n > 0 && !rv.meta.resigned && rv.meta.result !== null && rv.meta.result !== "draw" && !!fiveThrough(cellsOf(rv.moves, n), last % SIZE, Math.floor(last / SIZE), colorAt(n - 1));
  openReview(rv);
}

/**
 * 象棋的复盘（docs/xiangqi.md §3.4）：着法、开局 FEN、你执什么、每一步记录里的分（局势分、损失）；转折点一打开就按记录挑好
 * （xiangqi-review.js），每个局面的分析（摆 pv、她讲要的标签）先算正停着的那一步和转折点。
 */
export function xqReviewOf() {
  /** @type {any} */
  let rv;
  if (S.viewing) {
    const rec = S.viewing;
    const fen = typeof rec.meta.fen === "string" ? rec.meta.fen : XQ_START;
    // 揭棋的记录（R5）：带着这一局的规则（士象自由、暗着吃；新记录是花样 id，旧记录是 { free, dark }）
    const jqr = jieqiOfRecord(rec.meta);
    // 记录里的着法照规则走一遍（走不通的停住）
    const g = new XqGame({ fen, xr: jqr ? jieqiXr(jqr) : null });
    const moves = [];
    for (const m of rec.moves) {
      if (!g.play(m.cell)) break;
      moves.push(m.cell);
    }
    rv = {
      game: "xiangqi",
      src: "old",
      id: rec.id,
      fen,
      moves,
      you: rec.meta.you === "black" ? XQ_BLACK : 0,
      meta: { mode: rec.meta.mode, level: rec.meta.level, result: rec.meta.result, resigned: !!rec.meta.resigned, reason: rec.meta.reason ?? null },
      hc: { handicap: rec.meta.xqHandicap ?? "none", giver: rec.meta.giver ?? "her" },
      jieqi: jqr,
      stored: moves.map((_, k) => ({ score: rec.moves[k].score ?? null, diff: rec.moves[k].diff ?? null })),
      an: [],
      said: {},
    };
    if (rec.review?.summary) rv.said[0] = { text: rec.review.summary, final: true };
    for (const [t, text] of Object.entries(rec.review?.points ?? {})) if (Number(t) > 0) rv.said[Number(t)] = { text, final: true };
  } else {
    const src = H.xq.reviewSource();
    rv = {
      game: "xiangqi",
      src: "live",
      id: S.recordId,
      fen: src.fen,
      moves: src.moves,
      you: src.you,
      meta: { ...src.meta, resigned: src.meta.resigned },
      hc: { handicap: src.handicap, giver: src.giver },
      jieqi: src.jieqi ?? null,
      stored: src.stored,
      an: src.raws.slice(),
      said: {},
    };
  }
  // 每一步谁走的、记谱、吃了什么；最后一个局面是不是走不动了（将死、困毙：那个局面不用算）
  const pos = xqPos(rv.fen, [], 0);
  if (rv.jieqi) pos.xr = jieqiXr(rv.jieqi);
  rv.byAt = [];
  rv.texts = [];
  rv.caps = [];
  // 揭棋：复盘里扣着的子照那时的样子（扣着）；「全部翻开」看真身份（rv.reveal）
  rv.reveal = false;
  for (const m of rv.moves) {
    rv.byAt.push(pos.side === rv.you ? "you" : "her");
    rv.texts.push(rv.jieqi ? jieqiText(pos.cells, m) : xqChinese(pos.cells, m));
    const cap = pos.cells[m >> 7];
    rv.caps.push(cap ? (rv.jieqi ? (cap & 16 && rv.jieqi.dark ? 0 : cap & 7) : pos.roleAt(m >> 7)) : 0);
    pos.make(m);
  }
  rv.endOver = rv.moves.length > 0 && !pos.legalMoves().length;
  rv.plies = [];
  rv.notes = [];
  rv.show = null;
  rv.mate = rv.endOver && !rv.jieqi ? mateReplay({ startFen: rv.fen, moves: rv.moves, scores: rv.stored.map((x) => x.score), you: rv.you }) : null;
  return rv;
}

/**
 * 围棋的复盘（docs/go.md §3.4，G4）：路数、让子、贴目、着法、你执什么、每一手记录里的分（局势分、9 路的损失）；每一手的战术事实
 * （go-review.js 的 goFacts）、转折点一打开就按记录挑好；每个局面的分析（形势图、pv、她讲要的档）先算正停着的那一手和转折点。
 */
export function goReviewOf() {
  let rv;
  if (S.viewing) {
    const rec = S.viewing;
    const size = [9, 13, 19].includes(rec.meta.size) ? rec.meta.size : 9;
    const handicap = rec.meta.handicap ?? 0;
    rv = {
      game: "go",
      src: "old",
      id: rec.id,
      size,
      handicap,
      komi: typeof rec.meta.komi === "number" ? rec.meta.komi : handicap ? 0.5 : 7.5,
      moves: rec.moves.map((m) => m.cell),
      you: rec.meta.you === "white" ? GO_WHITE : GO_BLACK,
      meta: { mode: rec.meta.mode, level: rec.meta.level, result: rec.meta.result, resigned: !!rec.meta.resigned, herResigned: !!rec.meta.herResigned, margin: rec.meta.margin ?? null },
      stored: rec.moves.map((m) => ({ score: m.score ?? null, diff: m.diff ?? null })),
      an: [],
      said: {},
    };
    if (rec.review?.summary) rv.said[0] = { text: rec.review.summary, final: true };
    for (const [t, text] of Object.entries(rec.review?.points ?? {})) if (Number(t) > 0) rv.said[Number(t)] = { text, final: true };
  } else {
    const src = H.go.reviewSource();
    rv = { game: "go", src: "live", id: S.recordId, ...src, an: src.raws.slice(), said: {} };
  }
  // 每一手的事实（走不通的那一手以后不要）、谁下的
  rv.facts = goFacts({ size: rv.size, handicap: rv.handicap, komi: rv.komi, moves: rv.moves, you: rv.you });
  rv.moves = rv.moves.slice(0, rv.facts.length);
  rv.stored = rv.stored.slice(0, rv.facts.length);
  rv.byAt = rv.facts.map((f) => f.by);
  rv.plies = [];
  rv.show = S.prefs.goOwn ? "own" : null;
  rv.goPoints = goTurningPoints({
    size: rv.size,
    handicap: rv.handicap,
    komi: rv.komi,
    moves: rv.moves,
    you: rv.you,
    facts: rv.facts,
    scores: rv.stored.map((x) => x.score),
    losses: rv.stored.map((x, k) => (rv.byAt[k] === "you" ? x.diff : null)),
  });
  return rv;
}

/** 打开复盘（五子棋、象棋共用的那一半）。 */
function openReview(rv) {
  const n = rv.moves.length;
  Object.assign(rv, { at: n, points: null, asks: [], pending: null, busy: null, coolUntil: 0, dwellUntil: 0, timer: 0 });
  rv.contest = contestAllowed(rv) ? { n: 0, at: {} } : null;
  // 再想一手（gufeng-refs.md §9.1）：五子棋、象棋（揭棋没有分析），往局也有
  rv.retry = !gameEntry(rv.game).review.retry || rv.jieqi ? null : {};
  // 棋缘：真复盘过（停过 2 个转折点，或者开着、有操作 60 秒）告诉插件一次
  Object.assign(rv, { visited: new Set(), openedAt: performance.now(), lastAct: performance.now(), bondSent: false });
  // 第一次复盘：「左右键一步步走」「对你有利」写出来；以后收进悬停（savePrefs 在下面）
  rv.firstTime = markHint(S.prefs, "review");
  S.review = rv;
  S.prefs.tab = "review";
  // 复盘在右边「本局」那张纸里（压在记谱上面）：收起菜单、拉开那张纸
  if (S.menuOpen || S.menuPage) {
    S.menuOpen = false;
    S.menuPage = null;
  }
  H.openPaper("ledger");
  queueMicrotask(H.layout);
  H.savePrefs();
  H.send({ type: "view", live: false });
  reviewData();
  reviewTick();
  H.render();
  $("board").focus({ preventScroll: true });
}

/** 不复盘了（没讲完的那句撤掉）。 */
export function dropReview() {
  if (S.review) slideReviewOut();
  // 右边那张纸换回记谱（五子棋没有记谱：纸签也收掉，renderLedgerShown 看）
  if (S.review) queueMicrotask(H.layout);
  if (S.menuPage === "review") {
    S.menuPage = null;
    S.menuOpen = false;
  }
  const rv = S.review;
  if (!rv) return;
  rv.busy?.();
  rv.busy = null;
  // 争一手还在算的：停（没算完的那一手不算争过）
  if (rv.contest?.stop) {
    rv.contest.stop();
    rv.contest.stop = null;
  }
  // 停掉的、排着队的那几手：「她在想」一起收掉（换一手回来时复盘还是这一份）
  if (rv.contest) {
    rv.contest.queue = [];
    for (const [turn, c] of Object.entries(rv.contest.at)) {
      if (c.state !== "thinking") continue;
      delete rv.contest.at[turn];
      rv.contest.n--;
    }
  }
  clearTimeout(rv.timer);
  if (rv.pending) H.send({ type: "review-stop" });
  rv.pending = null;
  S.review = null;
  // 不复盘了：左边输入框里替你填的那一句（问这一手的）拿掉，换回和她说
  S.askMove = false;
  const input = /** @type {HTMLInputElement} */ ($("ask"));
  if (input.dataset.auto === "1") (input.value = ""), (input.dataset.auto = "");
}

/**
 * 不复盘了、「本局」那张还开着（比如复盘着开下一局）：复盘那一页淡出去时里面已经清空了（renderReview 没有 review 时
 * 把讲解、记谱都收掉），看着像一张白纸一闪就没。这里先照下一份（cloneNode，读屏、键盘都不进），压在上面跟着一起淡出去，
 * 淡完拿掉。动效「少」「关」照旧直接换。
 */
function slideReviewOut() {
  const rp = $("p-review");
  const body = $("ledger-body");
  if (!S.ledgerOpen || !S.review || motion() !== "normal" || rp.parentNode !== body || rp.hidden) return;
  for (const old of body.querySelectorAll(":scope > .rv-ghost")) old.remove();
  const g = /** @type {HTMLElement} */ (rp.cloneNode(true));
  g.classList.add("rv-ghost");
  g.setAttribute("aria-hidden", "true");
  g.inert = true;
  body.append(g);
  g.scrollTop = rp.scrollTop;
  // 先按「还在复盘」那一刻的样子算一次样式，等 .chat 去掉 rv 时才有过渡
  void getComputedStyle(g).opacity;
  setTimeout(() => g.remove(), 500);
}

export function exitReview() {
  if (!S.review) return;
  dropReview();
  H.render();
}

/** 第 k 手（从 1 起）的 by / score / diff：记录里存的优先，没有就用补算的。 */
export function reviewMoves(rv) {
  if (rv.game === "go")
    return rv.moves.map((cell, k) => ({
      cell,
      by: rv.byAt[k],
      score: rv.stored[k].score ?? rv.plies[k + 1]?.score ?? null,
      diff: rv.stored[k].diff ?? (rv.byAt[k] === "you" && !rv.plies[k + 1]?.rough ? (rv.plies[k + 1]?.loss ?? null) : null),
    }));
  if (rv.game === "xiangqi")
    return rv.moves.map((cell, k) => ({
      cell,
      by: rv.byAt[k],
      score: rv.stored[k].score ?? rv.plies[k + 1]?.score ?? null,
      diff: rv.stored[k].diff ?? rv.plies[k + 1]?.loss ?? null,
    }));
  return rv.moves.map((cell, k) => ({
    cell,
    by: colorAt(k) === rv.you ? "you" : "her",
    score: rv.stored[k].score ?? rv.plies[k + 1]?.score ?? null,
    diff: rv.stored[k].diff ?? rv.plies[k + 1]?.diff ?? null,
  }));
}

export const pointAt = (rv) => rv.points?.find((p) => p.turn === rv.at) ?? null;
export const prevPoint = (rv) => [...(rv.points ?? [])].reverse().find((p) => p.turn < rv.at) ?? null;
export const nextPoint = (rv) => (rv.points ?? []).find((p) => p.turn > rv.at) ?? null;

/** 「从这里接着下」从第几手以后接着下：停在你的那一手就换掉它，停在她的那一手就从你下一手开始。下完了的局面换不了。 */
export function tryFrom(rv) {
  const k = rv.at;
  if (rv.game === "go") {
    // 换一手要在围棋这边下（看的是别的棋时先点上沿的「围」签）
    if (S.kind !== "go") return null;
    const from = k > 0 && rv.byAt[k - 1] === "you" ? k - 1 : k;
    return from >= rv.moves.length ? null : from;
  }
  // 揭棋不换一手（换一手是指点局，要分析）
  if (rv.game === "xiangqi" && rv.jieqi) return null;
  if (rv.game === "xiangqi") {
    // 换一手要在象棋这边下（看的是别的棋时先点上沿的「象」签）
    if (S.kind !== "xiangqi") return null;
    const from = k > 0 && rv.byAt[k - 1] === "you" ? k - 1 : k;
    return from >= rv.moves.length ? null : from;
  }
  const from = k > 0 && colorAt(k - 1) === rv.you ? k - 1 : k;
  if (from >= rv.moves.length && (rv.five || rv.moves.length >= SIZE * SIZE)) return null;
  return from;
}

/** 下一个要算的局面：正停着的那一手、转折点、最后一手，再从头补。 */
function reviewNeed(rv) {
  const n = rv.moves.length;
  const order = [];
  const want = (t) => t >= 1 && t <= n && order.push(t - 1, t);
  want(rv.at);
  // 围棋：停在开局时算开局那个局面（形势图）；13、19 路一个局面要 1 秒左右，只算看到的那几手和转折点，不从头补
  if (rv.game === "go" && rv.at === 0) order.push(0);
  for (const p of rv.points ?? []) want(p.turn), want(p.turn + 1);
  want(n);
  if (rv.game !== "go" || rv.size === 9) for (let k = 0; k <= n; k++) order.push(k);
  return order.find((k) => !rv.an[k]) ?? -1;
}

export function reviewTick() {
  const rv = S.review;
  if (!rv || rv.busy || S.paused) return;
  const k = reviewNeed(rv);
  if (k < 0) return;
  if (rv.game === "go") {
    // 同一个局面每次算出来一样（种子跟着手数）：和下棋时同一套分析
    rv.busy = runSliced(new GoAnalysis(goGameAt(rv, rv.moves, k), { seed: k + 1 }), (res) => {
      rv.busy = null;
      if (S.review !== rv) return;
      rv.an[k] = res;
      reviewData();
      reviewTick();
      H.render();
    });
    return;
  }
  // 揭棋不算分析（自带的分析看得到暗子的真身份，算出来的不作数）：只摆着法
  if (rv.game === "xiangqi" && rv.jieqi) return;
  if (rv.game === "xiangqi") {
    // 将死、困毙的最后一个局面不用算
    if (k === rv.moves.length && rv.endOver) {
      rv.an[k] = xqToRaw(null);
      reviewData();
      return reviewTick();
    }
    const moves = rv.moves.slice(0, k);
    const input = { startFen: rv.fen, moves, legalMoves: () => xqPos(rv.fen, rv.moves, k).legalMoves() };
    const local = (d) => runSliced(new XqAnalysis(input), d);
    rv.busy = H.engine.analyze({ startFen: rv.fen, moves }, (res, by) => {
      rv.busy = null;
      if (S.review !== rv) return;
      rv.an[k] = res;
      rv.by = by;
      reviewData();
      reviewTick();
      H.render();
    }, local);
    return;
  }
  // 最后一手连五了：那个局面不用算（该下的那一方已经输了）
  if (k === rv.moves.length && rv.five) {
    rv.an[k] = { score: -WON, ranked: [], depth: 0, note: "lose" };
    reviewData();
    return reviewTick();
  }
  // 装了 Rapfi 的问插件（每个局面 1 秒），出错、超时用自带的
  const local = (d) => runSliced(new Analysis(cellsOf(rv.moves, k), colorAt(k), rv.renju ? { renju: true } : {}), d);
  rv.busy = H.rapfi.analyze({ moves: rv.moves.slice(0, k), renju: !!rv.renju }, (res, by) => {
    rv.busy = null;
    if (S.review !== rv) return;
    rv.an[k] = res;
    rv.by = by;
    reviewData();
    reviewTick();
    H.render();
  }, local);
}

/** 算完了几个局面：补上能拼的几手分析；分都齐了定转折点；看看要不要叫她。 */
function reviewData() {
  const rv = S.review;
  if (!rv) return;
  const n = rv.moves.length;
  // 再想一手：等着走之前那个局面算完的那一手接着判
  for (const r of Object.values(rv.retry ?? {})) r.wait?.();
  if (H.REVIEW[rv.game]) return H.REVIEW[rv.game].data(rv);
  for (let t = 1; t <= n; t++) {
    if (rv.plies[t] || !rv.an[t - 1] || !rv.an[t]) continue;
    const p = buildPly({ moves: rv.moves, k: t, cell: rv.moves[t - 1], before: rv.an[t - 1], after: rv.an[t], you: rv.you, note: rv.notes[t] });
    // 记录里存的分是下棋时算的：折线、转折点用它，这里也对上
    const st = rv.stored[t - 1];
    if (st.score !== null) p.score = st.score;
    if (st.diff !== null && p.by === "you") p.diff = st.diff;
    rv.plies[t] = p;
  }
  const src = reviewMoves(rv);
  if (!rv.points && src.every((m) => m.score !== null)) rv.points = turningPoints(src);
  kick();
}

/** 象棋：两个局面都算完的那一步拼成一步的分析（记录里存的分优先，折线、转折点用它）；分都齐了挑转折点。 */
export function xqReviewData(rv) {
  const n = rv.moves.length;
  for (let t = 1; t <= n; t++) {
    if (rv.plies[t] || !rv.an[t - 1] || !rv.an[t]) continue;
    const pos = xqPos(rv.fen, rv.moves, t - 1);
    const after = t === n && rv.endOver ? null : rv.an[t];
    const p = xqBuildPly({ pos, move: rv.moves[t - 1], by: rv.byAt[t - 1], turn: t, before: rv.an[t - 1], after, you: rv.you });
    const st = rv.stored[t - 1];
    if (st.score !== null) p.score = st.score;
    if (st.diff !== null) p.loss = st.diff;
    rv.plies[t] = p;
  }
  const src = reviewMoves(rv);
  // 揭棋：没有分析、没有转折点（只一步步摆）
  if (rv.jieqi) rv.points ??= [];
  if (!rv.points && src.every((m) => m.score !== null))
    rv.points = xqTurningPoints({ startFen: rv.fen, moves: rv.moves, scores: src.map((m) => m.score), losses: src.map((m) => m.diff), you: rv.you });
  kick();
}

/** 围棋：两个局面都算完的那一手拼成一手的分析（战术用 goFacts 算好的；记录里存的分优先）；转折点一打开就挑好了。 */
export function goReviewData(rv) {
  const n = rv.moves.length;
  for (let t = 1; t <= n; t++) {
    if (rv.plies[t] || !rv.an[t - 1] || !rv.an[t]) continue;
    const f = rv.facts[t - 1];
    const g = goGameAt(rv, rv.moves, t - 1);
    const after = rv.an[t].over ? null : rv.an[t];
    const p = goBuildPly({ game: { size: rv.size, turn: g.turn }, cell: f.cell, by: f.by, turn: t, before: rv.an[t - 1], after, you: rv.you, tactic: { captured: f.captured, errors: f.errors, good: f.good } });
    const st = rv.stored[t - 1];
    if (st.score !== null) p.score = st.score;
    if (st.diff !== null && p.by === "you") p.loss = st.diff;
    rv.plies[t] = p;
  }
  rv.points ??= rv.goPoints;
  kick();
}

/** 围棋：报给插件的那几手的两个局面的 raw（胜率、访问最多的几手、pv；归属不带）。 */
const goSlim = (r) => (r ? { winrate: r.winrate, over: !!r.over, top: (r.top ?? []).slice(0, 5).map((t) => ({ cell: t.cell, visits: t.visits, winrate: t.winrate })), pv: (r.pv ?? []).slice(0, 8) } : null);
function goRawsFor(rv, turns) {
  const out = {};
  const n = rv.moves.length;
  for (const t of turns) if (t >= 1 && t <= n && rv.an[t - 1] && rv.an[t]) out[t] = [goSlim(rv.an[t - 1]), rv.an[t].over ? null : goSlim(rv.an[t])];
  return out;
}

/** 象棋：报给插件的那几步的两个局面的 raw（插件按自己的局面重拼）。 */
function xqRawsFor(rv, turns) {
  const out = {};
  const n = rv.moves.length;
  for (const t of turns) if (t >= 1 && t <= n && rv.an[t - 1] && rv.an[t]) out[t] = [rv.an[t - 1], t === n && rv.endOver ? null : rv.an[t]];
  return out;
}

/** 过 ms 再看要不要叫她。 */
export function kickLater(ms) {
  const rv = S.review;
  if (!rv) return;
  clearTimeout(rv.timer);
  rv.timer = setTimeout(kick, Math.max(0, ms));
}

/** 要不要叫她讲：正停在一个转折点（停够了）就讲那一个；不然总评还没说就说总评。一次只等一句。 */
function kick() {
  const rv = S.review;
  if (!rv || !rv.id || rv.pending || !rv.points) return;
  // 争一手她正在讲：讲完了再接着讲转折点（插件那边一次只讲一句，后叫的会把前一句顶掉）
  if (Object.values(rv.contest?.at ?? {}).some((c) => c.speaking)) return;
  const wait = Math.max(rv.coolUntil, rv.dwellUntil) - performance.now();
  if (wait > 0) return kickLater(wait + 20);
  const pt = pointAt(rv);
  if (pt) {
    rv.visited.add(pt.turn);
    bondReview(rv);
  }
  // 她不自己讲（总评、转折点、杀法都不）：你问了才讲。
  // 小笺上的「问她」：停在某一手上，左边对话的输入框里预先填一句 ASK_DEFAULT（fillAsk），回车才问；停在开局问这一局（askSum）
}

/** 转折点那几手和最后一手：她讲这一局要用的事实。 */
function sumNeed(rv) {
  return [...new Set([...(rv.points ?? []).map((p) => p.turn), rv.moves.length].filter((t) => t > 0))];
}

/** 问得了这一局了吗：转折点找完了（围棋的总评只用规则查的事实，不等分析；五子棋、象棋要那几手算完）。 */
export function sumReady(rv = S.review) {
  if (!rv?.points) return false;
  return rv.game === "go" || sumNeed(rv).every((t) => rv.plies[t]);
}

/** 停在开局点「问她」：请她讲讲这一局（讲在左边对话里「这一局 · 她的总评」）。讲过、正在讲就不再叫。 */
export function askSum() {
  const rv = S.review;
  if (!rv || !rv.id || rv.pending || !sumReady(rv) || rv.said[0]?.text || rv.said[0]?.thinking) return;
  rv.lastAct = performance.now();
  askReview(0, "sum", sumNeed(rv).map((t) => rv.plies[t]));
}

/** 「问她这一手」里预先填的那一句（回车就问；打字会换掉）。 */
const ASK_DEFAULT = "这一手怎么样？";

/**
 * 点了小笺上的「问她这一手 ›」（S.askMove）：左边对话的输入框问的是复盘里正看着的那一手，
 * 输入框上面一行写问的是哪一手。没在复盘、这一局没有记录、停在开局、再想一手还在想时不算（问了就是让她给答案）。
 */
export function askingMove(rv = S.review) {
  return !!S.askMove && !!rv?.id && rv.at > 0 && !retryLive(rv);
}

/**
 * 输入框里预先填的那一句：问着这一手、她还没讲过也还没问过时填 ASK_DEFAULT，不问这一手了拿掉。
 * 只动自己填的（dataset.auto）：你打的字不碰。争一手的那一手不填（和争一手撞）。
 */
export function fillAsk(rv) {
  if (!askingMove(rv)) S.askMove = false;
  const input = /** @type {HTMLInputElement} */ ($("ask"));
  const pt = askingMove(rv) ? pointAt(rv) : null;
  const want = askingMove(rv) && !(pt && (rv.said[pt.turn]?.text || contestOf(rv, pt.turn))) && !rv.asks.some((q) => q.turn === rv.at) ? ASK_DEFAULT : "";
  if (input.dataset.auto !== "1" && input.value) return;
  if (input.value !== want) input.value = want;
  input.dataset.auto = want ? "1" : "";
}

function askReview(turn, kind, list) {
  const rv = S.review;
  rv.pending = { turn };
  rv.said[turn] = { thinking: true, text: "" };
  rv.coolUntil = performance.now() + REVIEW_GAP_MS;
  if (rv.game === "go") {
    const turns = kind === "sum" ? (rv.points ?? []).map((p) => p.turn).slice(0, 8) : [turn];
    H.send({ type: "go-review-say", id: rv.id, turn, kind, raws: goRawsFor(rv, turns) });
  } else if (rv.game === "xiangqi") {
    const turns = kind === "sum" ? [...(rv.points ?? []).map((p) => p.turn), rv.moves.length] : kind === "mate" ? [] : [turn, turn + 1];
    H.send({ type: "xq-review-say", id: rv.id, turn, kind, raws: xqRawsFor(rv, turns) });
  } else H.send({ type: "review-say", id: rv.id, turn, kind, plies: list.filter(Boolean), points: (rv.points ?? []).map((p) => ({ turn: p.turn, kind: p.kind })) });
  H.render();
}

/** 复盘每走一次记一个号（棋盘按号认「又走了一次」，见 rv.walk）。 */
let walkSeq = 0;

export function setAt(k) {
  const rv = S.review;
  if (!rv) return;
  k = Math.max(0, Math.min(rv.moves.length, k));
  if (k === rv.at) return;
  // 这一次从哪走到哪：只走了一手的棋盘上那颗子落定 / 淡掉（三个棋盘视图的 walk），跳几手的直接换
  rv.walk = { seq: ++walkSeq, dir: k - rv.at };
  rv.at = k;
  // 形势图开着就一手一手跟着看（go.md §3.4 形势图逐步）；摆出来的 pv、杀法收起
  rv.show = rv.show === "own" ? "own" : null;
  rv.lastAct = performance.now();
  bondReview(rv);
  // 离开了那一步：她还没开口的那句不要了（总评、你问的不撤）
  if (rv.pending && !rv.pending.ask && rv.pending.turn !== 0 && rv.pending.turn !== k && !rv.pending.started) H.send({ type: "review-stop" });
  rv.dwellUntil = performance.now() + REVIEW_DWELL_MS;
  kickLater(REVIEW_DWELL_MS + 20);
  H.render();
}

/** 真复盘过了（停过 ≥ 2 个转折点，或者开着、有操作 ≥ 60 秒）：告诉插件一次，插件判算不算。 */
function bondReview(rv) {
  if (rv.bondSent || !rv.id) return;
  const seconds = Math.floor((rv.lastAct - rv.openedAt) / 1000);
  if (rv.visited.size < 2 && seconds < 60) return;
  rv.bondSent = true;
  H.send({ type: "bond-review", id: rv.id, points: rv.visited.size, seconds });
}

/** 复盘里问她这一手。 */
export function reviewAsk(text) {
  const rv = S.review;
  if (!rv || !rv.id || !text) return;
  rv.lastAct = performance.now();
  bondReview(rv);
  const pt = pointAt(rv);
  rv.asks.push({ turn: rv.at, q: text, text: "", thinking: true });
  rv.pending = { turn: rv.at, ask: text };
  rv.coolUntil = performance.now() + REVIEW_GAP_MS;
  if (rv.game === "go") H.send({ type: "go-review-ask", id: rv.id, turn: rv.at, text, kind: pt?.kind ?? null, raws: goRawsFor(rv, [rv.at]) });
  else if (rv.game === "xiangqi") H.send({ type: "xq-review-ask", id: rv.id, turn: rv.at, text, kind: pt?.kind ?? null, raws: xqRawsFor(rv, [rv.at]) });
  else H.send({ type: "review-ask", id: rv.id, turn: rv.at, text, kind: pt?.kind ?? null, plies: [rv.plies[rv.at]].filter(Boolean) });
  $("slow").hidden = true;
  H.render();
}

/** 插件回的：她讲的一段段字、讲完了、叫不了模型（换成算法的一句）、太快了（等一下再叫）。 */
export function onReviewHer(m) {
  if (m.contest) return onContestHer(m);
  // 换一手时复盘收在 branch.back 里：她讲的照样记到那一份上
  const rv = S.review ?? S.branch?.back;
  if (!rv || m.id !== rv.id || typeof m.turn !== "number") return;
  const ask = typeof m.ask === "string" ? m.ask : null;
  const p = rv.pending;
  const mine = p && p.turn === m.turn && (p.ask ?? null) === ask && (!p.sid || !m.sid || p.sid === m.sid);
  if (mine && m.sid && !p.sid) p.sid = m.sid;
  if (mine && typeof m.delta === "string") p.started = true;
  let target;
  if (ask !== null) {
    // 同一句问了两次：按插件给的 sid 认；还没认过 sid 的从早问的起（插件照问的顺序回）
    const open = rv.asks.filter((x) => x.turn === m.turn && x.q === ask && !x.done);
    target = m.sid ? (open.find((x) => x.sid === m.sid) ?? open.find((x) => !x.sid)) : open.at(-1);
    if (!target) return;
    if (m.sid) target.sid = m.sid;
  } else target = rv.said[m.turn] ??= {};
  if (m.thinking) target.thinking = true;
  if (typeof m.delta === "string") {
    target.text = (target.text ?? "") + m.delta;
    target.thinking = false;
  }
  if (m.done) {
    target.thinking = false;
    if (typeof m.text === "string" && m.text) Object.assign(target, { text: m.text, final: true, done: true });
    else if (m.reason === "rate") {
      // 主线 5 秒一次：问的把字还回输入框；讲解等一下再叫
      target.text = "";
      rv.coolUntil = performance.now() + REVIEW_GAP_MS;
      if (ask !== null) {
        rv.asks.splice(rv.asks.indexOf(target), 1);
        const input = /** @type {HTMLInputElement} */ ($("ask"));
        if (!input.value) input.value = ask;
        S.askMove = true;
        $("slow").textContent = String(m.line ?? "慢一点");
        $("slow").hidden = false;
      }
    } else if (m.reason === "cancelled" || m.reason === "busy") {
      if (ask !== null) target.done = true;
      target.text = target.text ?? "";
    } else Object.assign(target, { text: "", plain: typeof m.plain === "string" ? m.plain : null, final: true, done: true });
    if (mine) {
      rv.pending = null;
      kickLater(0);
    }
  }
  H.render();
}
