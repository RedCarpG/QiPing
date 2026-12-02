// @ts-check
// 复盘里「从这里接着下」（指导，不算成绩；下完能回到原来的复盘）：五子棋、象棋、围棋各另起一盘（gmBranch、xqBranch、goBranch）。
// 从 main.js 拆出来的（S、H 见 web/page-state.js）。

import { H, S } from "../page-state.js";
import { dropReview, kickLater, reviewTick, tryFrom } from "./index.js";
import { createGomoku } from "../gomoku-play.js";
import { createXiangqi } from "../xiangqi-play.js";
import { BLACK as XQ_BLACK } from "../xiangqi-rules.js";
import { createGo } from "../go-play.js";
import { BLACK as GO_BLACK, WHITE as GO_WHITE } from "../go-rules.js";
import { contestOf } from "./contest.js";

/** id 写死在 index.html 里的元素，一定在。 @param {string} id */
const $ = (id) => /** @type {HTMLElement} */ (document.getElementById(id));

// ── 从这里接着下（指导，不算成绩；下完能回到原来的复盘）─────────────

/** 五子棋换一手：另起一份五子棋从第 from 手以后接着下（指点，不算成绩）；原来那一局停着（park），复盘留着。 */
export function tryFromHere() {
  const rv = S.review;
  if (!rv) return;
  const from = tryFrom(rv);
  if (from === null) return;
  if (H.REVIEW[rv.game]) return H.REVIEW[rv.game].tryFrom(rv, from);
  dropReview();
  H.gm.park();
  S.branch = { from, back: rv, gomoku: true, viewing: S.viewing, feed: S.feed, lastSep: S.lastSep };
  S.viewing = null;
  S.gmBranch = createGomoku(H.gmCtx);
  S.prefs.tab = "game";
  S.sub = "live";
  H.savePrefs();
  S.gmBranch.start("page", { branch: { from, moves: rv.moves, you: rv.you, an: rv.an, plies: rv.plies, notes: rv.notes, inherit: H.gm.inherit() } });
  $("board").focus({ preventScroll: true });
}

/** 象棋换一手：另起一份象棋从第 from 步以后接着下（指点，不算成绩）；原来那一局、复盘都留着。 */
export function xqTryFrom(rv, from) {
  dropReview();
  S.branch = { from, back: rv, xq: true, viewing: S.viewing };
  S.viewing = null;
  S.xqBranch = createXiangqi(H.altCtx);
  const wrap = $("wrap");
  S.xqBranch.resize(Math.min(wrap.clientWidth, wrap.clientHeight));
  S.prefs.tab = "game";
  S.sub = "live";
  H.savePrefs();
  S.xqBranch.start("page", {
    branch: { fen: rv.fen, moves: rv.moves.slice(0, from), her: rv.you === XQ_BLACK ? 0 : XQ_BLACK, handicap: rv.hc.handicap, giver: rv.hc.giver, raws: rv.an.slice(0, from + 1) },
  });
  H.render();
  $("board").focus({ preventScroll: true });
}

/** 围棋换一手：另起一份围棋从第 from 手以后接着下（指点，不算成绩）；原来那一局、复盘都留着。 */
export function goTryFrom(rv, from) {
  dropReview();
  S.branch = { from, back: rv, go: true, viewing: S.viewing };
  S.viewing = null;
  S.goBranch = createGo(H.altCtx);
  const wrap = $("wrap");
  S.goBranch.resize(Math.min(wrap.clientWidth, wrap.clientHeight));
  S.prefs.tab = "game";
  S.sub = "live";
  H.savePrefs();
  S.goBranch.start("page", {
    branch: { size: rv.size, handicap: rv.handicap, komi: rv.komi, moves: rv.moves.slice(0, from), her: rv.you === GO_BLACK ? GO_WHITE : GO_BLACK, raws: rv.an.slice(0, from + 1) },
  });
  H.render();
  $("board").focus({ preventScroll: true });
}

/**
 * 换一手以后「回到复盘」，棋盘回到复盘了，右边那张笺却还停在对话
 * （dropReview 把 panelView 换成了 talk），笺头「本局 · 复盘 ›」、棋盘却是复盘的局面。回来时笺也回到复盘那一页。
 */
function backToPanel() {
  S.chatOpen = true;
  S.panelView = "review";
  queueMicrotask(H.layout);
}
/** 回到原来的复盘（换一手下没下完都行）。tab：切回「复盘」页。 */
export function backToReview(tab = true) {
  if (!S.branch) return;
  const b = S.branch;
  // 亲手下没下完 / 还在比就回来了：停，这一手算亲手下过了（没下完）
  if (b.hand) {
    b.hand.stop?.();
    b.hand.stop = null;
    const c = contestOf(b.back, b.hand.turn);
    if (c?.hand && (c.hand.state === "playing" || c.hand.state === "judging")) {
      c.hand.state = "left";
      c.hand.plies = H.alt().hand?.played ?? c.hand.plies;
    }
  }
  S.xqBranch?.stop();
  S.xqBranch = null;
  S.goBranch?.stop();
  S.goBranch = null;
  S.gmBranch?.stop();
  S.gmBranch = null;
  S.branch = null;
  S.viewing = b.viewing;
  // 五子棋：「本局」的记录摆回原来那一局的（围棋、象棋向来留着换一手的那几行）
  if (b.gomoku) {
    S.feed = b.feed;
    S.lastSep = b.lastSep;
  }
  H.send({ type: "view", live: false });
  S.review = b.back;
  for (const s of Object.values(S.review.said)) if (!s.final) s.thinking = false;
  S.review.pending = null;
  if (tab) {
    S.prefs.tab = "review";
    H.savePrefs();
    backToPanel();
    reviewTick();
    kickLater(0);
    H.render();
  }
}
