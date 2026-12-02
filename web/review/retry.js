// @ts-check
// 复盘里「再想一手」（docs/board-games/gufeng-refs.md §9.1 第一步）：大错那一手你再下一次，对没对、给不给看答案。
// 判定在 web/retry.js；这里是复盘里的流程和签。从 main.js 拆出来的（共用状态 S、main.js 的函数 H 见 web/page-state.js）。

import { H, S } from "../page-state.js";
import { SIZE, fiveThrough } from "../gomoku-rules.js";
import { gameEntry } from "../games/index.js";
import { cellsOf, colorAt } from "../gomoku-play.js";
import { START_FEN as XQ_START } from "../xiangqi-rules.js";
import { bookDepth as xqBookDepth } from "../xiangqi-book.js";
import { retryState, retryVerdict, retryable } from "../retry.js";
import { contestOf } from "./contest.js";
import { lineText, positionAt as xqPos } from "../xiangqi-review.js";
import { gomokuBest } from "../menu/pages.js";
import { coordOf } from "../side.js";
import { toChinese as xqChinese } from "../xiangqi-notation.js";
import { REVIEW_GAP_MS, kickLater, setAt } from "./index.js";
import { runSliced } from "../think.js";
import { Analysis as XqAnalysis } from "../xiangqi-analysis.js";
import { Analysis } from "../gomoku-analysis.js";


// ── 再想一手（docs/board-games/gufeng-refs.md §9.1 第一步，照 lichess 的 Learn from your mistakes）─────────────
// 复盘停到你的大错那一手：先不摆「该走的」、她先不讲，棋盘退回你下之前，让你自己再找一次（点棋盘；象棋先点子再点落点）。
// 找对了（和最好的一手差不多，web/retry.js 的 RETRY.near，同复盘「该走的」那条线）她点个头、你那一手画好棋的圆相；
// 两次没找对摆正解。只出转折点里你的大错（错数和复盘标的对得上），象棋开局库里的着不出；五子棋、象棋（揭棋没有分析；围棋自带引擎靠不住，不出）。
// 往局、指点局的复盘也能用（不记成绩、不报插件）。和争一手：先再想；没想对、或者不想（点「看该下的」）以后右边照旧一枚「争一手」；
// 点了「争一手」就不再想了；想对了（你认了那一手是错的）那一行不出「争一手」，换成一方石青小印「想到了」。
// rv.retry：{ [第几手]: { state: "ask" | "judging" | "found" | "missed" | "gave", tries: [{ move, text, found, loss }], sel（象棋选着的子）, same, stop, wait } }。

/** 再想一手时鼠标在哪一格（[x, y]，只五子棋；不在想、在象棋、触屏时 null）。 */
S.retryHover = null;
export function setRetryHover(c) {
  const rt = S.review && S.review.game !== "xiangqi" ? retryLive(S.review) : null;
  const k = S.review?.at ?? 0;
  // 空着的格才挂（原来那一手划掉的那一格也算空）
  const next = rt && rt.state === "ask" && c && !S.review.moves.slice(0, k - 1).includes(c[1] * SIZE + c[0]) ? c : null;
  if ((next?.[0] ?? -1) === (S.retryHover?.[0] ?? -1) && (next?.[1] ?? -1) === (S.retryHover?.[1] ?? -1)) return;
  S.retryHover = next;
  H.renderBoard();
}


/** 这个转折点出不出再想一手。 */
function retryOk(rv, p) {
  if (!rv.retry || !gameEntry(rv.game).review.retry || rv.jieqi) return false;
  const by = rv.game === "xiangqi" ? rv.byAt[p.turn - 1] : colorAt(p.turn - 1) === rv.you ? "you" : "her";
  const book = rv.game === "xiangqi" && rv.fen === XQ_START && xqBookDepth(rv.moves) >= p.turn;
  return retryable({ kind: p.kind, by, book });
}

/** 第 turn 手的再想一手（没有是 null；头一回问到那一手时建）。争过的那一手不再想。 */
export function retryOf(rv, turn) {
  if (!rv?.retry || turn < 1) return null;
  let r = rv.retry[turn];
  if (!r) {
    const p = rv.points?.find((q) => q.turn === turn);
    if (!p || !retryOk(rv, p)) return null;
    r = rv.retry[turn] = { state: "ask", tries: [], sel: null, same: false, stop: null, wait: null };
  }
  if (r.state === "ask" && contestOf(rv, turn)) r.state = "gave";
  return r;
}

/** 正停着、还在想的那一手（棋盘退回你下之前、她先不讲）。 */
export function retryLive(rv) {
  const r = rv ? retryOf(rv, rv.at) : null;
  return r && (r.state === "ask" || r.state === "judging") ? r : null;
}

/** 想对了的那一手（停在它上面、没开「该下的」时盘上摆你这次下的）。 */
export function retryFound(rv) {
  const r = rv && rv.show !== "line" ? retryOf(rv, rv.at) : null;
  return r?.state === "found" ? r.tries.at(-1) : null;
}

/** 该下的那一手怎么说（两次没找对时她报的）。 */
function retryAnswer(rv) {
  const k = rv.at;
  if (rv.game === "xiangqi") {
    const m = rv.plies[k]?.line?.[0];
    return m === undefined ? null : lineText(xqPos(rv.fen, rv.moves, k - 1), [m])[0];
  }
  const b = gomokuBest(rv);
  return b ? coordOf(b.cell) : null;
}

/** 在棋盘上点了（还在想时）：五子棋落一子；象棋点自己的子是选、再点落点是走。回 true 是用掉了。 */
export function retryClick(rv, e) {
  const r = retryLive(rv);
  if (!r) return false;
  if (r.state === "judging") return true;
  const k = rv.at;
  if (rv.game === "xiangqi") {
    const s = H.xq.cellAt(...H.local(e));
    if (s === null || s === undefined) return true;
    retryPick(rv, k, s);
    return true;
  }
  const c = H.pointer(e);
  if (!c) return true;
  const cell = c[1] * SIZE + c[0];
  if (cellsOf(rv.moves, k - 1)[cell]) return true;
  retryTry(rv, k, cell);
  return true;
}

/** 象棋：点了第 s 格（自己的子是选 / 放下，选着子时点落点是走）。 */
export function retryPick(rv, k, s) {
  const r = retryOf(rv, k);
  if (!r || r.state !== "ask") return;
  const legal = xqPos(rv.fen, rv.moves, k - 1).legalMoves();
  if (legal.some((m) => (m & 127) === s)) r.sel = r.sel === s ? null : s;
  else if (r.sel !== null) {
    const m = legal.find((x) => (x & 127) === r.sel && x >> 7 === s);
    if (m !== undefined) return retryTry(rv, k, m);
  }
  H.render();
}

/** 试一手：先拿复盘那份分析判；不在候选里的再算一遍走了以后那个局面（切片跑）。 */
export function retryTry(rv, turn, move) {
  const r = retryOf(rv, turn);
  if (!r || r.state !== "ask") return;
  rv.lastAct = performance.now();
  const xqg = rv.game === "xiangqi";
  r.sel = null;
  r.same = move === rv.moves[turn - 1];
  if (r.same) return H.render();
  let win = false;
  let afterInput;
  let text;
  if (xqg) {
    const pos = xqPos(rv.fen, rv.moves, turn - 1);
    text = xqChinese(pos.cells, move);
    const after = pos.copy();
    after.make(move);
    win = !after.legalMoves().length;
    const moves = [...rv.moves.slice(0, turn - 1), move];
    afterInput = { startFen: rv.fen, moves, legalMoves: () => xqPos(rv.fen, moves, turn).legalMoves() };
  } else {
    text = coordOf(move);
    const cells = cellsOf(rv.moves, turn - 1);
    cells[move] = colorAt(turn - 1);
    win = !!fiveThrough(cells, move % SIZE, Math.floor(move / SIZE), colorAt(turn - 1));
    afterInput = cells;
  }
  const game = xqg ? "xiangqi" : "gomoku";
  const original = rv.moves[turn - 1];
  const settle = (v) => {
    r.stop = null;
    r.tries.push({ move, text, found: !!v.found, loss: v.loss });
    r.state = retryState(r.tries);
    if (r.state === "missed" && S.review === rv && rv.at === turn) rv.show = "line";
    if (r.state !== "ask") kickLater(REVIEW_GAP_MS);
    if (S.review === rv) H.render();
  };
  r.state = "judging";
  const judge = () => {
    const before = rv.an[turn - 1];
    // 走之前那个局面还没算完：reviewData 算完再接着判
    if (!before) return void (r.wait = judge);
    r.wait = null;
    const v = retryVerdict({ game, before, move, original, win });
    if (v.found !== null) return settle(v);
    const done = (after) => settle(retryVerdict({ game, before, move, original, win, after }));
    // 象棋那一路 afterInput 是对象、五子棋是局面，跟着 xqg 走
    r.stop = xqg ? runSliced(new XqAnalysis(/** @type {any} */ (afterInput)), done) : runSliced(new Analysis(/** @type {Int8Array} */ (afterInput), colorAt(turn)), done);
  };
  judge();
  H.render();
}

/** 还在想的那一手点了「看该下的」：不想了，摆正解（她接着讲那一手）。 */
export function retryGiveUp(rv) {
  const r = retryLive(rv);
  if (!r || r.state !== "ask") return false;
  r.state = "gave";
  r.sel = null;
  kickLater(REVIEW_GAP_MS);
  return true;
}

/**
 * 转折点那一行右边：还没想过的大错先是一枚「再想」签（点了停到那一手；试过一手、不想了以后才换成「争一手」）；
 * 想对了的一方石青小印「想到了」。都不是回 null，照旧看争一手的签。
 */
export function retrySlip(rv, p) {
  const r = p.kind === "bad" ? retryOf(rv, p.turn) : null;
  if (r && r.state === "ask" && r.tries.length === 0 && !contestOf(rv, p.turn)) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "contest retry";
    b.textContent = "再想";
    b.title = `停到这一${gameEntry(rv.game).unit}，自己再${gameEntry(rv.game).verb}一次`;
    b.addEventListener("click", () => {
      if (S.review === rv && rv.at !== p.turn) setAt(p.turn);
    });
    return b;
  }
  if (rv.retry?.[p.turn]?.state !== "found") return null;
  const b = document.createElement("button");
  b.type = "button";
  b.className = "contest won found";
  b.disabled = true;
  b.textContent = "想到了";
  b.title = "这一手你自己找到了该下的";
  return b;
}

/** 停在这一手时「这一手」底下的几行：让你再想、你试的、她点头 / 不是 / 报正解。 */
export function retryEntries(rv) {
  const r = retryOf(rv, rv.at);
  if (!r || r.state === "gave") return [];
  const xqg = rv.game === "xiangqi";
  const orig = xqg ? rv.texts[rv.at - 1] : coordOf(rv.moves[rv.at - 1]);
  // 不再是灰色旁白，是她问的一句（书法那一行是「再想想这一手？」）；
  // 只问一句（复盘那一格矮，三行会把书法那一行顶出去）；怎么答就是点棋盘（象棋先点子再点落点）
  const out = [{ kind: "her", text: xqg ? `再想想这一步？原来走的是${orig}。` : `再想想这一手？原来下在 ${orig}。` }];
  r.tries.forEach((t, j) => {
    out.push({ kind: "you", text: `${t.text}？` });
    if (t.found) out.push({ kind: "her", text: xqg ? "嗯，这一步对。" : "嗯，就是这儿。" });
    else if (j === r.tries.length - 1 && r.state === "missed") {
      const a = retryAnswer(rv);
      out.push({ kind: "her", text: a ? `也不是。${xqg ? `该走${a}` : `该下在 ${a}`}，我摆给你看。` : "也不是。该下的我摆给你看。" });
    } else out.push({ kind: "her", text: xqg ? "不是这一步，再想想。" : "不是这儿，再想想。" });
  });
  if (r.state === "judging") out.push({ kind: "her", text: "", thinking: true });
  else if (r.same && r.state === "ask") out.push({ kind: "her", text: xqg ? "这就是原来那一步。" : "这就是原来那一手。" });
  return out;
}
