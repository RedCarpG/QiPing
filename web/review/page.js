// @ts-check
// 复盘页：五子棋、象棋、围棋的复盘卡（#rv-card）和棋录怎么画。从 main.js 拆出来的（S、H 见 web/page-state.js）。

import { H, S } from "../page-state.js";
import { gomokuBest, liveTrend, renderAlbumKeep, trendWord } from "../menu/pages.js";
import { fillAsk, pointAt, reviewMoves, reviewable, setAt, tryFrom } from "./index.js";
import { GAME, gameEntry } from "../games/index.js";
import { brushable, coordOf, plyLine, pointLabel, renderChart, renderFeed, richText, thinkingNode, tpLine, turningPoints } from "../side.js";
import { retryEntries, retryLive, retrySlip } from "./retry.js";
import { contestEntries, contestKind, contestLabel, contestSlip } from "./contest.js";
import { BLACK as XQ_BLACK, Game as XqGame, START_FEN as XQ_START } from "../xiangqi-rules.js";
import { openingName as openingNameOf } from "../xiangqi-book.js";
import { dotClass, lineText, positionAt as xqPos, shapeName, xqPlyLine, xqPointLabel } from "../xiangqi-review.js";
import { goDotClass, goPlyLine, goPointLabel } from "../go-review.js";
import { coordName as goCoord } from "../go-rules.js";

/** id 写死在 index.html 里的元素，一定在。 @param {string} id */
const $ = (id) => /** @type {HTMLElement} */ (document.getElementById(id));

// ── 复盘页：五子棋、象棋、围棋的复盘和棋录 ──────────────

/** 记谱（象棋、围棋）展开着没有（默认收着一行）。 */
S.rvMovesOpen = false;
/** 「这一手」那张小笺（她讲的、你问的、能做的事）：不在 DOM 里时（列表重画会把它摘下来）也拿得到。 */
const rvCard = $("rv-card");

/** 复盘页。小笺先放回列表下面（列表要重画），画完再挂到正看着的那个转折点底下。 */
export function renderReview() {
  $("rv-points").after(rvCard);
  renderReviewBody();
  dockCard();
}

/** 正看着的那一手是转折点：小笺挂在那一行底下（那一行展开）；不是：留在列表下面。 */
function dockCard() {
  const li = S.review ? $("rv-points").querySelector("button.on")?.closest("li") : null;
  for (const x of $("rv-points").querySelectorAll("li.open")) x.classList.remove("open");
  if (!li) return;
  li.classList.add("open");
  li.append(rvCard);
}

function renderReviewBody() {
  // 看以前的局（从棋录挪来）：收进棋谱本、象棋导出
  renderAlbumKeep();
  H.renderExport();
  const page = $("p-review");
  const rv = S.review;
  const can = !rv && reviewable();
  page.classList.toggle("dim", !rv && !can);
  $("rv-start").hidden = !can;
  $("rv-try").hidden = !rv;
  $("rv-askform").hidden = !rv;
  fillAsk(rv);
  $("rv-show").hidden = true;
  // 记谱（象棋、围棋）：默认收着，点「记谱 ›」展开
  const hasMoves = !!rv && gameEntry(rv.game).review.moves;
  $("rv-moves-t").hidden = !hasMoves;
  $("rv-moves-t").textContent = S.rvMovesOpen ? "收起记谱" : `记谱 · ${rv?.moves.length ?? 0} ${gameEntry(rv?.game).unit} ›`;
  $("rv-moves-t").setAttribute("aria-expanded", String(S.rvMovesOpen));
  $("rv-moves").hidden = !hasMoves || !S.rvMovesOpen;
  $("rv-try").textContent = `从这里接着${gameEntry(rv?.game).verb}`;
  page.classList.toggle("xq", rv?.game === "xiangqi");
  page.classList.toggle("gor", rv?.game === "go");
  // 没有记录的局（她讲不了）：「这一手」那一块不留空，转折点下面直接是按钮
  page.toggleAttribute("data-quiet", !!rv && !rv.id);
  if (!rv) {
    const sum = $("rv-sum");
    sum.className = "sum";
    const other = S.viewing ? H.gameOf(S.viewing) : S.kind;
    const unit = gameEntry(other).unit;
    for (const id of ["rv-chart", "rv-points", "rv-talk", "rv-moves"]) $(id).textContent = "";
    $("rv-slow").hidden = true;
    // 下着的时候：这一局的「势」——一笔水墨的线（复盘那条）、转折点几条；下完了这一页接着就是一步步复盘
    const lt = !can && !S.branch && !$("p-review").hidden ? liveTrend() : null;
    const scored = lt ? lt.src.filter((m) => m.score !== null && m.score !== undefined) : [];
    page.classList.toggle("live", scored.length > 0);
    if (lt && scored.length) {
      page.classList.remove("dim");
      sum.classList.add("live");
      sum.textContent = "";
      const shi = document.createElement("span");
      shi.className = "shi";
      shi.textContent = "势";
      sum.append(shi, ` 第 ${lt.src.length} ${lt.unit} · ${trendWord(scored.at(-1).score)}`);
      const pts = turningPoints(lt.src);
      renderChart($("rv-chart"), lt.src, pts);
      const ul = $("rv-points");
      for (const p of pts) {
        const li = document.createElement("li");
        li.className = `live ${p.kind}`;
        const dot = document.createElement("span");
        dot.className = `dot ${p.kind}`;
        const t = document.createElement("span");
        t.className = "t";
        t.textContent = lt.label({ ...p, score: lt.src[p.turn - 1]?.score ?? 0 });
        li.append(dot, t);
        ul.append(li);
      }
      $("rv-note").textContent = "下完了，这一页接着就是一步步复盘：线上点哪一手，棋盘跳到哪一手。";
      return;
    }
    sum.textContent = can ? `这一局 ${can.moves} ${unit}下完了。` : S.branch ? `正在从这里接着${unit === "步" ? "走" : "下"}。` : "一局完了就能复盘。";
    $("rv-note").textContent = can
      ? `棋盘标手数一步步看；转折点她逐个讲，任一${unit}都能从那里接着${unit === "步" ? "走" : "下"}。`
      : S.branch
        ? "下完了点上沿「‹ 回到复盘」。"
        : "复盘里有局势折线、转折点，她逐个讲；往局在「棋录」里点那一局，再点「看复盘」。";
    return;
  }
  if (H.REVIEW[rv.game]) return H.REVIEW[rv.game].render(rv);
  const src = reviewMoves(rv);
  const n = rv.moves.length;
  // 摆出该下的（和象棋、围棋一样一个开关，开着才在盘上标）：你这手不好时才有
  const best0 = gomokuBest(rv);
  const lineBtn = $("rv-line");
  for (const id of ["rv-mate", "rv-reveal", "rv-own"]) $(id).hidden = true;
  lineBtn.hidden = !best0;
  lineBtn.textContent = retryLive(rv) ? "看该下的" : rv.show === "line" ? "收起该下的" : "摆出该下的";
  lineBtn.setAttribute("aria-pressed", String(rv.show === "line"));
  lineBtn.classList.toggle("on", rv.show === "line");
  $("rv-show").hidden = !best0;
  // 总评：她说的（短的用书法），没有就是算法的一句
  const sum = $("rv-sum");
  const s0 = rv.said[0];
  sum.textContent = "";
  sum.className = "sum";
  if (s0?.thinking && !s0.text) sum.append(thinkingNode("她在看这一局"));
  else if (s0?.text) {
    richText(sum, s0.text);
    if (brushable(s0.text)) sum.classList.add("brush");
  } else {
    sum.classList.add("plain");
    richText(sum, s0?.plain ?? `这一局 ${n} 手，${rv.points ? (rv.points.length ? `有 ${rv.points.length} 个转折点` : "没什么大起大落") : "她在看"}。`);
  }
  renderChart($("rv-chart"), src, (rv.points ?? []).map((p) => ({ ...p, kind: contestKind(rv, p, p.kind) })), { at: rv.at, onPick: (k) => setAt(k) });
  const ul = $("rv-points");
  ul.textContent = "";
  for (const p of rv.points ?? []) {
    const m = src[p.turn - 1];
    const ply = rv.plies[p.turn];
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    b.className = p.turn === rv.at ? "on" : "";
    b.setAttribute("aria-current", String(p.turn === rv.at));
    const dot = document.createElement("span");
    dot.className = `dot ${contestKind(rv, p, p.kind)}`;
    const t = document.createElement("span");
    t.className = "t";
    tpLine(t, contestLabel(rv, p, ply ? pointLabel(p.kind, ply) : `第 ${p.turn} 手${m.by === "her" ? "她" : ""} ${coordOf(m.cell)} · ${p.kind === "bad" ? "大错" : p.kind === "good" ? "好棋" : m.score > 0 ? "她快输了" : "她快赢了"}`));
    const d = document.createElement("span");
    d.className = "d num";
    // 不写给引擎看的数（「−91」），话在前面那一行里
    d.textContent = "";
    b.append(dot, t, d);
    // 放不下时省略号、悬停写全
    b.title = t.dataset.full ?? t.textContent;
    b.setAttribute("aria-label", b.title);
    b.addEventListener("click", () => setAt(p.turn));
    li.append(b);
    const slip = retrySlip(rv, p) ?? contestSlip(rv, p);
    if (slip) li.append(slip);
    ul.append(li);
  }
  // 这一手：算法的一行；转折点她讲（讲过的直接显示）；你在这一手问的
  const entries = [];
  const ply = rv.plies[rv.at];
  const pt = pointAt(rv);
  // 转折点那一手的那一行在上面的列表里亮着，这里不重复
  if (rv.at === 0) entries.push({ kind: "mv", text: "开局，还没下子" });
  else if (ply && !pt) entries.push({ kind: "note", text: plyLine(ply) });
  else if (!ply) entries.push({ kind: "note", text: `第 ${rv.at} 手 ${coordOf(rv.moves[rv.at - 1])} · 在算……` });
  // 再想一手还在想：她那一句先不显示（往局里讲过的也先收着）
  if (pt && !retryLive(rv)) {
    const sp = rv.said[pt.turn];
    if (sp?.text || sp?.thinking) entries.push({ kind: "her", id: `p${pt.turn}`, text: sp.text ?? "", thinking: !!sp.thinking && !sp.text });
    else if (sp?.plain) entries.push({ kind: "note", text: sp.plain });
  }
  entries.push(...retryEntries(rv));
  entries.push(...contestEntries(rv));
  for (const q of rv.asks.filter((x) => x.turn === rv.at)) {
    entries.push({ kind: "you", text: q.q });
    if (q.text || q.thinking) entries.push({ kind: "her", text: q.text, thinking: q.thinking && !q.text });
    else if (q.plain) entries.push({ kind: "note", text: q.plain });
  }
  renderFeed($("rv-talk"), entries);
  /** @type {HTMLButtonElement} */ ($("rv-try")).disabled = tryFrom(rv) === null;
  const done = rv.an.filter(Boolean).length;
  // 复盘里补算用的是哪个引擎（Rapfi，docs/board-games/rapfi.md）：装了 Rapfi 写一句，和象棋那一句一样
  const by = rv.by === "rapfi" ? "复盘用的分析：Rapfi。" : rv.by === "builtin" && (H.rapfi.installed() || H.rapfi.state.kind === "error") ? "复盘用的分析：自带引擎。" : "";
  $("rv-note").textContent =
    done < n + 1 && !rv.points ? `她在看这一局…… ${done} / ${n + 1}` : rv.id ? by : `这一局没有记录，她讲不了，只有算法的标注。${by}`;
}

/** 总评那一段（她说的，短的用书法；没有就是算法的一句）。 */
function renderSum(rv, plain) {
  const sum = $("rv-sum");
  const s0 = rv.said[0];
  sum.textContent = "";
  sum.className = "sum";
  if (s0?.thinking && !s0.text) sum.append(thinkingNode("她在看这一局"));
  else if (s0?.text) {
    richText(sum, s0.text);
    if (brushable(s0.text)) sum.classList.add("brush");
  } else {
    sum.classList.add("plain");
    richText(sum, s0?.plain ?? plain);
  }
}

/** 象棋的复盘页（docs/xiangqi.md §3.4）：总评、折线、转折点、这一步、pv 摆出来、杀法回放、记谱（点一步跳过去）。 */
export function renderXqReview(rv) {
  const src = reviewMoves(rv);
  const n = rv.moves.length;
  const opening = rv.fen === XQ_START ? openingNameOf(rv.moves) : null;
  renderSum(rv, `这一局 ${n} 步${opening ? `，${opening}` : ""}，${rv.points ? (rv.points.length ? `有 ${rv.points.length} 个转折点` : "没什么大起大落") : "她在看"}。`);
  const points = rv.points ?? [];
  renderChart($("rv-chart"), src, points.map((p) => ({ ...p, kind: contestKind(rv, p, dotClass(p.kind)) })), { at: rv.at, onPick: (k) => setAt(k) });
  const ul = $("rv-points");
  ul.textContent = "";
  for (const p of points) {
    const m = src[p.turn - 1];
    const ply = rv.plies[p.turn];
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    b.className = p.turn === rv.at ? "on" : "";
    b.setAttribute("aria-current", String(p.turn === rv.at));
    const dot = document.createElement("span");
    dot.className = `dot ${contestKind(rv, p, dotClass(p.kind))}`;
    const t = document.createElement("span");
    t.className = "t";
    tpLine(t, contestLabel(rv, p, xqPointLabel({ turn: p.turn, text: rv.texts[p.turn - 1], by: m.by, kind: p.kind, loss: m.diff, score: m.score, captured: rv.caps[p.turn - 1], capName: capName(rv, p.turn), why: ply?.why, mate: ply?.mate })));
    const d = document.createElement("span");
    d.className = "d num";
    const prev = p.turn > 1 ? (src[p.turn - 2].score ?? 0) : 0;
    // 不写「−499」这种数：亏多少在前面那一行里按子力说
    d.textContent = "";
    void prev;
    b.append(dot, t, d);
    // 放不下时省略号、悬停写全
    b.title = t.dataset.full ?? t.textContent;
    b.setAttribute("aria-label", b.title);
    b.addEventListener("click", () => setAt(p.turn));
    li.append(b);
    const slip = retrySlip(rv, p) ?? contestSlip(rv, p);
    if (slip) li.append(slip);
    ul.append(li);
  }
  scrollInto(ul, ul.querySelector("button.on"));
  const entries = [];
  const ply = rv.plies[rv.at];
  const pt = pointAt(rv);
  const k = rv.at;
  if (k === 0) entries.push({ kind: "mv", text: `开局${opening ? "" : "，还没走"}` });
  else if (ply && !pt)
    entries.push({ kind: "note", text: xqPlyLine({ turn: k, text: rv.texts[k - 1], by: ply.by, labels: ply.labels, capName: capName(rv, k), loss: ply.loss, grade: ply.grade, mate: ply.mate }) });
  else if (!ply && !pt) entries.push({ kind: "note", text: `第 ${k} 步 ${rv.texts[k - 1]} · 在算……` });
  // 再想一手还在想：她那一句先不显示（往局里讲过的也先收着）
  if (pt && !retryLive(rv)) {
    const sp = rv.said[pt.turn];
    if (sp?.text || sp?.thinking) entries.push({ kind: "her", id: `p${pt.turn}`, text: sp.text ?? "", thinking: !!sp.thinking && !sp.text });
    else if (sp?.plain) entries.push({ kind: "note", text: sp.plain });
  }
  // 再想一手的几行在「该走的」记谱前面（先你试、她报正解，再摆）
  entries.push(...retryEntries(rv));
  // 摆出该走的：那几步的记谱
  const canLine = !!ply && ply.by === "you" && (ply.loss ?? 0) >= 60 && ply.line?.length > 0 && ply.line[0] !== rv.moves[k - 1];
  if (rv.show === "line" && canLine) {
    const words = lineText(xqPos(rv.fen, rv.moves, k - 1), ply.line.slice(0, 6));
    // 盘上已经标了 1、2、3……（web/marks.js）：这里只说一句，记谱放悬停
    entries.push({ kind: "note", text: `该走的 ${words.length} 步，盘上标了 1–${words.length}`, title: words.map((w, j) => `${j + 1}. ${w}`).join("  ") });
  }
  // 杀法回放：最后一步（摆着的时候她讲一句）
  if (rv.mate && (k === n || rv.show === "mate")) {
    const m = rv.mate;
    entries.push({ kind: "mv", text: `杀法：${shapeName(m.shape)}（第 ${m.from + 1}–${m.to} 步，${m.winner === rv.you ? "你" : "她"}杀的）` });
    if (rv.show === "mate") {
      const sm = rv.said[n + 1];
      if (sm?.text || sm?.thinking) entries.push({ kind: "her", id: "mate", text: sm.text ?? "", thinking: !!sm.thinking && !sm.text });
      else if (sm?.plain) entries.push({ kind: "note", text: sm.plain });
    }
  }
  entries.push(...contestEntries(rv));
  for (const q of rv.asks.filter((x) => x.turn === rv.at)) {
    entries.push({ kind: "you", text: q.q });
    if (q.text || q.thinking) entries.push({ kind: "her", text: q.text, thinking: q.thinking && !q.text });
    else if (q.plain) entries.push({ kind: "note", text: q.plain });
  }
  renderFeed($("rv-talk"), entries);
  /** @type {HTMLButtonElement} */ ($("rv-try")).disabled = tryFrom(rv) === null;
  $("rv-try").title = S.kind !== rv.game ? `要接着${rv.game === "xiangqi" ? "走" : "下"}，先点上沿的「${GAME[rv.game].char}」` : "";
  // 摆出该走的 · 摆一遍杀法
  const lineBtn = $("rv-line");
  const mateBtn = $("rv-mate");
  $("rv-own").hidden = true;
  lineBtn.hidden = !canLine;
  mateBtn.hidden = !rv.mate;
  lineBtn.setAttribute("aria-pressed", String(rv.show === "line"));
  mateBtn.setAttribute("aria-pressed", String(rv.show === "mate"));
  lineBtn.classList.toggle("on", rv.show === "line");
  mateBtn.classList.toggle("on", rv.show === "mate");
  lineBtn.textContent = retryLive(rv) ? "看该走的" : rv.show === "line" ? "收起该走的" : "摆出该走的";
  mateBtn.textContent = rv.show === "mate" ? "收起杀法" : "摆一遍杀法";
  // 揭棋：「全部翻开」（扣着的子写真身份，外圈虚线）
  const revealBtn = /** @type {HTMLButtonElement} */ ($("rv-reveal"));
  revealBtn.hidden = !rv.jieqi;
  revealBtn.setAttribute("aria-pressed", String(!!rv.reveal));
  revealBtn.classList.toggle("on", !!rv.reveal);
  revealBtn.textContent = rv.reveal ? "扣回去" : "全部翻开";
  // 停在最后一步时本来就都翻开了，这一下没东西可翻
  revealBtn.disabled = rv.at === n;
  $("rv-show").hidden = lineBtn.hidden && mateBtn.hidden && revealBtn.hidden;
  renderXqMoves(rv);
  const done = rv.an.filter(Boolean).length;
  // 复盘里补算用的是哪个引擎（X4）：装了 Pikafish 写一句
  const by = rv.by === "pikafish" ? "复盘用的分析：Pikafish。" : rv.by === "builtin" && (H.engine.installed() || H.engine.state.kind === "error") ? "复盘用的分析：自带引擎。" : "";
  $("rv-note").textContent = rv.jieqi
    ? "揭棋的复盘只摆着法：扣着的子照那时的样子（最后一步都翻开），点「全部翻开」看下面是什么。没有分析和转折点（分析会看到暗子）。"
    : (!rv.points ? `她在看这一局…… ${done} / ${n + 1}` : rv.id ? "" : "这一局没有记录，她讲不了，只有算法的标注。") + by;
}

/** 围棋：摆得出「该下的那一路」吗（你这一手是大错、亏了；下之前那个局面算完了、pv 第一手不是你下的那手）。回 pv 或 null。 */
export function goLineAt(rv) {
  const k = rv.at;
  if (k < 1) return null;
  const f = rv.facts[k - 1];
  const ply = rv.plies[k];
  if (!f || f.by !== "you") return null;
  const weak = f.errors.length > 0 || ply?.grade === "blunder" || ply?.grade === "slack";
  const pv = (rv.an[k - 1]?.pv ?? []).filter((c) => c >= 0);
  return weak && pv.length && pv[0] !== f.cell ? pv : null;
}

/** 形势图开关（复盘里的按钮、键盘 O）：开着记在偏好里，下次复盘照样。 */
export function toggleOwn() {
  const rv = S.review;
  if (!rv || rv.game !== "go") return;
  rv.show = rv.show === "own" ? null : "own";
  S.prefs.goOwn = rv.show === "own";
  H.savePrefs();
  rv.lastAct = performance.now();
  H.render();
}

/** 围棋的复盘页（docs/go.md §3.4）：总评、折线（9 路胜率；13、19 路只给方向）、转折点、这一手、pv 摆出来、形势图、手数（点一手跳过去）。 */
export function renderGoReview(rv) {
  const src = reviewMoves(rv);
  const n = rv.moves.length;
  const trusted = rv.size === 9;
  renderSum(rv, `这一局 ${n} 手，${rv.points ? (rv.points.length ? `有 ${rv.points.length} 个转折点` : "没什么大起大落") : "她在看"}。`);
  const points = rv.points ?? [];
  // 13、19 路的胜率只当方向：折线压扁（只看往哪边偏）
  const chart = trusted ? src : src.map((m) => ({ ...m, score: m.score === null ? null : Math.sign(m.score) * Math.min(40, Math.abs(m.score) * 0.4) }));
  renderChart($("rv-chart"), chart, points.map((p) => ({ ...p, kind: goDotClass(p.kind) })), { at: rv.at, onPick: (k) => setAt(k) });
  const ul = $("rv-points");
  ul.textContent = "";
  for (const p of points) {
    const f = rv.facts[p.turn - 1];
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    b.className = p.turn === rv.at ? "on" : "";
    b.setAttribute("aria-current", String(p.turn === rv.at));
    const dot = document.createElement("span");
    dot.className = `dot ${goDotClass(p.kind)}`;
    const t = document.createElement("span");
    t.className = "t";
    tpLine(t, goPointLabel({ turn: p.turn, cell: f.cell, size: rv.size, by: f.by, kind: p.kind, errors: f.errors, good: f.good, captured: f.captured }));
    b.append(dot, t);
    // 放不下时省略号、悬停写全
    b.title = t.dataset.full ?? t.textContent;
    b.setAttribute("aria-label", b.title);
    b.addEventListener("click", () => setAt(p.turn));
    li.append(b);
    const slip = retrySlip(rv, p) ?? contestSlip(rv, p);
    if (slip) li.append(slip);
    ul.append(li);
  }
  scrollInto(ul, ul.querySelector("button.on"));
  const entries = [];
  const k = rv.at;
  const ply = rv.plies[k];
  const pt = pointAt(rv);
  if (k === 0) entries.push({ kind: "mv", text: rv.handicap ? `开局：让 ${rv.handicap} 子，白先` : "开局，还没下子" });
  else if (!pt) {
    const f = rv.facts[k - 1];
    const line = goPlyLine({ turn: k, cell: f.cell, size: rv.size, by: f.by, grade: ply?.grade ?? null, errors: f.errors, captured: f.captured });
    entries.push({ kind: "note", text: !ply && trusted && f.by === "you" && !f.errors.length ? `${line} · 在算……` : line });
  }
  // 再想一手还在想：她那一句先不显示（往局里讲过的也先收着）
  if (pt && !retryLive(rv)) {
    const sp = rv.said[pt.turn];
    const f = rv.facts[pt.turn - 1];
    if (sp?.text || sp?.thinking) entries.push({ kind: "her", id: `p${pt.turn}`, text: sp.text ?? "", thinking: !!sp.thinking && !sp.text });
    else if (sp?.plain) entries.push({ kind: "note", text: sp.plain });
    // 她还没讲（在算这一手、没有记录）：先写这一手是什么转折点
    else entries.push({ kind: "note", text: goPointLabel({ turn: pt.turn, cell: f.cell, size: rv.size, by: f.by, kind: pt.kind, errors: f.errors, good: f.good, captured: f.captured }) });
  }
  // 摆出该下的：那几手的坐标
  const line = goLineAt(rv);
  if (rv.show === "line" && line) {
    const six = line.slice(0, 6);
    entries.push({ kind: "note", text: `该下的 ${six.length} 手，盘上标了 1–${six.length}`, title: six.map((c, j) => `${j + 1}. ${goCoord(c, rv.size)}`).join("  ") });
  }
  if (rv.show === "own")
    entries.push({
      kind: "note",
      text: rv.an[k] ? "形势图：深的一片是黑的地，浅的一片是白的地，空着的是还在争的（估得粗，看个大概）。" : "形势图：这一手还在算……",
    });
  entries.push(...retryEntries(rv));
  entries.push(...contestEntries(rv));
  for (const q of rv.asks.filter((x) => x.turn === rv.at)) {
    entries.push({ kind: "you", text: q.q });
    if (q.text || q.thinking) entries.push({ kind: "her", text: q.text, thinking: q.thinking && !q.text });
    else if (q.plain) entries.push({ kind: "note", text: q.plain });
  }
  renderFeed($("rv-talk"), entries);
  /** @type {HTMLButtonElement} */ ($("rv-try")).disabled = tryFrom(rv) === null;
  $("rv-try").title = S.kind !== rv.game ? `要接着${rv.game === "xiangqi" ? "走" : "下"}，先点上沿的「${GAME[rv.game].char}」` : "";
  // 摆出该下的 · 形势图
  const lineBtn = $("rv-line");
  const ownBtn = $("rv-own");
  lineBtn.hidden = !line;
  $("rv-mate").hidden = true;
  $("rv-reveal").hidden = true;
  ownBtn.hidden = false;
  lineBtn.setAttribute("aria-pressed", String(rv.show === "line"));
  ownBtn.setAttribute("aria-pressed", String(rv.show === "own"));
  lineBtn.classList.toggle("on", rv.show === "line");
  ownBtn.classList.toggle("on", rv.show === "own");
  lineBtn.textContent = rv.show === "line" ? "收起该下的" : "摆出该下的";
  ownBtn.textContent = rv.show === "own" ? "收起形势图" : "形势图";
  ownBtn.title = "每一点大概归谁（O）";
  $("rv-show").hidden = false;
  renderGoMoves(rv);
  const done = rv.an.filter(Boolean).length;
  $("rv-note").textContent = !rv.id
    ? "这一局没有记录，她讲不了，只有算法的标注。"
    : trusted
      ? done < n + 1
        ? `她在看这一局…… ${done} / ${n + 1}`
        : ""
      : `${rv.size} 路的胜率只看方向；转折点只标战术上准的（送吃、提子、大龙……）。`;
}

/** 围棋复盘的手数：一手一个按钮（「12 D4」，点了跳到那一手，正看着的那一手亮着）。 */
function renderGoMoves(rv) {
  const ol = $("rv-moves");
  const key = `go|${rv.id}|${rv.at}|${rv.moves.length}`;
  if (ol.dataset.key === key) return;
  ol.dataset.key = key;
  ol.textContent = "";
  const li = document.createElement("li");
  li.className = "go-row";
  rv.moves.forEach((c, j) => {
    const turn = j + 1;
    const b = document.createElement("button");
    b.type = "button";
    b.className = `${rv.byAt[j] === "you" ? "y" : "h"}${turn === rv.at ? " on" : ""}`;
    b.setAttribute("aria-current", String(turn === rv.at));
    b.title = `第 ${turn} 手${rv.byAt[j] === "her" ? "（她）" : ""}`;
    const no = document.createElement("span");
    no.className = "n";
    no.textContent = String(turn);
    b.append(no, document.createTextNode(c < 0 ? "停" : goCoord(c, rv.size)));
    b.addEventListener("click", () => setAt(turn));
    li.append(b);
  });
  ol.append(li);
  scrollInto(ol, ol.querySelector(".on"));
}

/** 第 k 步吃的子叫什么（没吃回 undefined）。 */
function capName(rv, k) {
  if (!rv.caps[k - 1]) return undefined;
  const pos = xqPos(rv.fen, rv.moves, k - 1);
  const p = pos.cells[rv.moves[k - 1] >> 7];
  return p ? XQ_NAME[(p >> 3) & 1][rv.caps[k - 1]] : undefined;
}
const XQ_NAME = [
  ["", "帅", "仕", "相", "马", "车", "炮", "兵"],
  ["", "将", "士", "象", "马", "车", "炮", "卒"],
];

/** 复盘的记谱：两栏一回合一行，每一步一个按钮（点了跳到那一步，正看着的那一步亮着）。 */
function renderXqMoves(rv) {
  const ol = $("rv-moves");
  const blackFirst = new XqGame({ fen: rv.fen }).turn === XQ_BLACK;
  const list = blackFirst ? [null, ...rv.texts] : rv.texts;
  const key = `${rv.id}|${rv.at}|${list.length}`;
  if (ol.dataset.key === key) return;
  ol.dataset.key = key;
  ol.textContent = "";
  for (let r = 0; r * 2 < list.length; r++) {
    const li = document.createElement("li");
    const no = document.createElement("span");
    no.className = "n";
    no.textContent = String(r + 1);
    li.append(no);
    for (const j of [r * 2, r * 2 + 1]) {
      const text = list[j];
      const turn = j + 1 - (blackFirst ? 1 : 0);
      if (!text) {
        li.append(document.createElement("span"));
        continue;
      }
      const b = document.createElement("button");
      b.type = "button";
      b.className = `${j % 2 === 0 ? "r" : "b"}${turn === rv.at ? " on" : ""}`;
      b.textContent = text;
      b.setAttribute("aria-current", String(turn === rv.at));
      b.title = `第 ${turn} 步`;
      b.addEventListener("click", () => setAt(turn));
      li.append(b);
    }
    ol.append(li);
  }
  scrollInto(ol, ol.querySelector(".on"));
}

/** 列表自己滚到亮着的那一条（只滚列表，不滚整页）。 */
function scrollInto(box, on) {
  if (!on) return;
  const top = on.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
  if (top < box.scrollTop || top > box.scrollTop + box.clientHeight - on.offsetHeight) box.scrollTop = Math.max(0, top - (box.clientHeight - on.offsetHeight) / 2);
}
