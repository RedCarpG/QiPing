// @ts-check
// 复盘页：五子棋、象棋、围棋的复盘卡（#rv-card）和棋录怎么画。从 main.js 拆出来的（S、H 见 web/page-state.js）。

import { H, S } from "../page-state.js";
import { gomokuBest, liveTrend, renderAlbumKeep, trendWord } from "../menu/pages.js";
import { fillAsk, pointAt, reviewMoves, reviewable, setAt, sumReady, tryFrom } from "./index.js";
import { GAME, gameEntry } from "../games/index.js";
import { brushable, coordOf, plyLine, pointLabel, renderChart, renderFeed, richText, thinkingNode, turningPoints } from "../side.js";
import { retryEntries, retryLive, retrySlip } from "./retry.js";
import { contestEntries, contestKind, contestLabel, contestLine, contestSlip } from "./contest.js";
import { LINE_MAX, stepOf, stepTo } from "./line-step.js";
import { BLACK as XQ_BLACK, Game as XqGame, START_FEN as XQ_START } from "../xiangqi-rules.js";
import { openingName as openingNameOf } from "../xiangqi-book.js";
import { dotClass, lineGhosts, lineText, positionAt as xqPos, shapeName, xqPlyLine, xqPointLabel } from "../xiangqi-review.js";
import { goDotClass, goGameAt, goLineGhosts, goPlyLine, goPointLabel } from "../go-review.js";
import { coordName as goCoord } from "../go-rules.js";
import { motion } from "../motion.js";

/** id 写死在 index.html 里的元素，一定在。 @param {string} id */
const $ = (id) => /** @type {HTMLElement} */ (document.getElementById(id));

// ── 复盘页：五子棋、象棋、围棋的复盘和棋录 ──────────────

/** 记谱里只看转折点那几行（默认开着：别的手折成一道细线，点线或「全部 N 手」展开）。 */
S.rvOnly = true;
/** 「这一手」那张小笺（她讲的、你问的、能做的事）：不在 DOM 里时（列表重画会把它摘下来）也拿得到。 */
const rvCard = $("rv-card");

/** 「更多」点开着（杀法、全部翻开、形势图那一排）。 */
S.rvMore = false;

/** 复盘页。小笺先放回列表下面（列表要重画），画完再挂到记谱里正看着的那一行底下。 */
export function renderReview() {
  // 换了一手才量（量要排版）：旧的那一手的底色在哪
  const was = S.review && `${S.review.id}|${S.review.at}` !== recAt ? onSpot() : null;
  $("rv-points").after(rvCard);
  renderReviewBody();
  renderMore();
  dockCard();
  slideOn(was);
}

/** 记谱里正看着的那一手的底色换到别的一手时滑多久（毫秒）；动效「少」时新的那一块淡出来。 */
export const REC_SLIDE_MS = 150;
/** 记谱里底色上一次停在哪一局的哪一手（换了一手才滑）。 */
let recAt = "";
/** 滑着的那一块、到点收掉它的定时器。 */
let recGhost = /** @type {HTMLElement | null} */ (null);
let recTimer = 0;

/** 记谱里正看着的那一手（按钮）现在在窗口里哪儿；没有、看不见回 null。 */
function onSpot() {
  const b = $("rv-points").querySelector(":scope button.mv.on");
  if (!b) return null;
  const r = b.getBoundingClientRect();
  return r.width && r.height ? { x: r.left, y: r.top, w: r.width, h: r.height } : null;
}

/**
 * 记谱换了一手：那一块底色从旧的那一手滑到新的一手（一块跟着记谱滚的底色，从 was 那里过渡到新按钮的位置，到了就撤掉，
 * 这时新按钮自己的底色先不显）。又换了一手：上一下直接到最后、从那里接着滑。动效「少」新的那一块淡出来；「关」直接换。
 * @param {{ x: number, y: number, w: number, h: number } | null} was
 */
function slideOn(was) {
  const ol = $("rv-points");
  const key = S.review ? `${S.review.id}|${S.review.at}` : "";
  const moved = key !== recAt && recAt !== "" && key !== "" && key.split("|")[0] === recAt.split("|")[0];
  recAt = key;
  if (!moved) return;
  clearTimeout(recTimer);
  recGhost?.remove();
  recGhost = null;
  ol.classList.remove("slide", "fade");
  const m = motion();
  const now = onSpot();
  if (m === "off" || !now || !ol.clientHeight) return;
  if (m === "less" || !was) {
    void ol.offsetWidth;
    ol.classList.add("fade");
    recTimer = window.setTimeout(() => ol.classList.remove("fade"), REC_SLIDE_MS);
    return;
  }
  // 窗口坐标换成记谱里的坐标（跟着记谱一起滚）
  const box = ol.getBoundingClientRect();
  const at = (/** @type {{ x: number, y: number }} */ p) => [p.x - box.left - ol.clientLeft + ol.scrollLeft, p.y - box.top - ol.clientTop + ol.scrollTop];
  const g = document.createElement("li");
  g.className = "mv-hi";
  g.setAttribute("aria-hidden", "true");
  g.setAttribute("role", "presentation");
  const [x0, y0] = at(was);
  const [x1, y1] = at(now);
  Object.assign(g.style, { width: `${was.w}px`, height: `${was.h}px`, transform: `translate(${x0}px, ${y0}px)` });
  ol.prepend(g);
  ol.classList.add("slide");
  void g.offsetWidth;
  Object.assign(g.style, { width: `${now.w}px`, height: `${now.h}px`, transform: `translate(${x1}px, ${y1}px)` });
  recGhost = g;
  recTimer = window.setTimeout(() => {
    g.remove();
    if (recGhost === g) recGhost = null;
    ol.classList.remove("slide");
  }, REC_SLIDE_MS + 20);
}

/**
 * 页底那一行：引擎还在逐手分析这一局时只写「分析中」加三个跳的点（小字；不写几 / 几，也不说成她在看），算完了换成 text。
 * 字没变就不重画（三个点的动画不被每次重画打断）。
 */
function setNote(busy, text) {
  const note = $("rv-note");
  const same = busy ? !!note.querySelector(":scope > .think") : !note.classList.contains("busy") && note.textContent === text;
  if (same) return;
  note.classList.toggle("busy", busy);
  note.textContent = busy ? "" : text;
  if (busy) note.append(thinkingNode("分析中"));
}

/** 「更多」：里面有东西才出这个圆钮；点开了才出那一排。 */
function renderMore() {
  const any = ["rv-mate", "rv-reveal", "rv-own"].some((id) => !$(id).hidden);
  if (!any) S.rvMore = false;
  const more = $("rv-more");
  more.hidden = !S.review || !any;
  more.setAttribute("aria-expanded", String(S.rvMore));
  $("rv-show").hidden = !S.review || !S.rvMore;
}

/**
 * 小笺里那几个钮：叫法写在悬停和读屏上；看得见的是一行短字（data-text，css/ledger.css 用它当字，不画图）。
 * short 不给时和叫法一样。
 */
function iconLabel(b, label, short = label) {
  b.title = label;
  b.setAttribute("aria-label", label);
  b.dataset.text = short;
}

/** 小笺头上那枚签的字：「第 39 手 J9 · 大错（送吃 5 子）」→「大错 · 送吃 5 子」（哪一手记谱那一行写着，整句在悬停）。 */
export function tagText(full) {
  return full.replace(/^第 \d+ (?:手|步)[^·]*· /, "").replace(/（(.+)）$/, " · $1");
}

/**
 * 小笺：头一句（这一手是什么）成一枚签，颜色同记谱里那一手前面的点；其余照旧（再想一手、争一手那几行）。
 * 「该走的 N 步，盘上标了……」「形势图：……」不占地方，挪进那两个钮的悬停（回给调用的人去写）。
 */
function renderCard(entries) {
  const box = $("rv-talk");
  const [head, ...rest] = entries;
  renderFeed(
    box,
    // 小笺里她的话（再想一手、争一手）一律正文小字，不用书法大字
    rest.filter((e) => !e.line && !e.own).map((e) => (e.kind === "her" ? { ...e, long: true } : e)),
    { stickBottom: false },
  );
  if (head) {
    const dot = document.querySelector("#rv-points button.mv.on .dot")?.className.replace(/^dot\s*/, "") ?? "";
    const t = document.createElement("div");
    t.className = `rv-tag${dot ? ` ${dot}` : ""}`;
    const [kind, ...more] = tagText(head.text).split(" · ");
    // 转折点：前半（大错、好棋……）成一枚小印，后半小字；平常一手照旧一行
    if (dot && more.length) {
      const seal = document.createElement("span");
      seal.className = `seal ${dot}`;
      seal.textContent = kind;
      t.append(seal, more.join(" · "));
    } else t.append(tagText(head.text));
    t.title = head.text;
    box.prepend(t);
  }
  return { line: rest.find((e) => e.line), own: rest.find((e) => e.own) };
}

/** 「该走的」那个钮的悬停：摆出 / 收起，加上盘上标了几步、是哪几步。 */
function lineTitle(label, note) {
  return note ? `${label}\n${note.text}${note.title ? `：${note.title}` : ""}` : label;
}

// ── 一步步摆的线：「摆出该下的 / 该走的」、争一手罚你的那条（docs/board-games/review-line-design.md 方案 A）──
// 打开只摆第 1 手；‹ ›（盘下那一行）、左右键、点小笺里那一行记谱往下摆、往回退。收起（或换一手）以后左右键回到走对局。

/** 象棋、围棋的线从哪个局面摆：「该下的」从你这一手之前，争一手罚你的从你这一手以后。 */
const lineFrom = (rv) => (rv.show === "line" ? rv.at - 1 : rv.at);

/**
 * 现在盘上一步步摆的那条线（着法，最多 LINE_MAX 手，走不通的后面不算）；没摆是 null。
 * 五子棋「摆出该下的」只一点，不算（不用一步步摆）。
 */
export function shownLine(rv) {
  if (!rv) return null;
  /** @type {number[] | null | undefined} */
  let line = null;
  if (rv.show === "punish") line = contestLine(rv);
  else if (rv.show === "line") line = rv.game === "go" ? goLineAt(rv) : rv.game === "xiangqi" ? rv.plies[rv.at]?.line : null;
  if (!line?.length) return null;
  line = line.slice(0, LINE_MAX);
  if (rv.game === "xiangqi") line = lineGhosts(xqPos(rv.fen, rv.moves, lineFrom(rv)), line).moves;
  else if (rv.game === "go") line = goLineGhosts(goGameAt(rv, rv.moves, lineFrom(rv)), line).moves;
  return line.length ? line : null;
}

/** 摆到了第几手（没摆线是 0）。 */
export function lineStep(rv) {
  return rv ? stepOf(rv.lineStep, rv.show ?? null, rv.at, shownLine(rv)?.length ?? 0) : 0;
}

/** 线不止一手（‹ ›、左右键走这条线）。 */
export function lineSteppable(rv) {
  return (shownLine(rv)?.length ?? 0) > 1;
}

/** 摆到第 k 手（夹在头尾之间）。没变不重画。 */
export function setLineStep(k) {
  const rv = S.review;
  if (!rv) return;
  const next = stepTo(rv.lineStep, rv.show ?? null, rv.at, shownLine(rv)?.length ?? 0, k);
  if (!next) return;
  rv.lineStep = next;
  rv.lastAct = performance.now();
  H.render();
}

/** 那条线每一手的写法（象棋中文记谱，围棋、五子棋坐标）。 */
function lineWords(rv, line) {
  if (rv.game === "xiangqi") return lineText(xqPos(rv.fen, rv.moves, lineFrom(rv)), line);
  if (rv.game === "go") return line.map((c) => goCoord(c, rv.size));
  return line.map((c) => coordOf(c));
}

/**
 * 小笺底下那一行：整条线的记谱，正摆的那一手亮着，点哪一手摆到哪一手；后面写第几 / 几手。
 * 窄窗口、触屏也看得见（不只在钮的悬停里）。焦点在这一行上时左右键也走这条线（重画以后焦点放回正摆的那一手）。
 */
function appendLineRow(rv) {
  const line = shownLine(rv);
  if (!line || line.length < 2) return;
  const k = lineStep(rv);
  const unit = rv.game === "xiangqi" ? "步" : "手";
  const words = lineWords(rv, line);
  const box = $("rv-talk");
  const row = document.createElement("div");
  row.className = "e rv-steps";
  row.setAttribute("role", "group");
  row.setAttribute("aria-label", `${rv.show === "punish" ? "罚你的那条线" : rv.game === "xiangqi" ? "该走的" : "该下的"}：点一${unit}摆到那一${unit}`);
  words.forEach((w, j) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `step${j + 1 === k ? " on" : ""}${j + 1 < k ? " done" : ""}`;
    b.setAttribute("aria-current", String(j + 1 === k));
    const n = document.createElement("span");
    n.className = "no";
    n.textContent = String(j + 1);
    b.append(n, w);
    b.addEventListener("click", () => {
      setLineStep(j + 1);
      focusStep();
    });
    b.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      e.preventDefault();
      e.stopPropagation();
      setLineStep(lineStep(rv) + (e.key === "ArrowRight" ? 1 : -1));
      focusStep();
    });
    row.append(b);
  });
  const at = document.createElement("span");
  at.className = "at";
  at.textContent = `第 ${k} / ${line.length} ${unit}`;
  row.append(at);
  box.append(row);
}

/** 小笺那一行重画过：焦点放回正摆的那一手。 */
function focusStep() {
  /** @type {HTMLElement | null} */ (document.querySelector("#rv-talk .rv-steps button.on"))?.focus();
}

/**
 * 复盘里你问的、她答的：在左边对话里（她只在你问了才讲）。问哪一手先写一行「第 39 手 J9」，问这一局写「这一局」；
 * 以前存下来的她讲过的转折点也列在这里。
 */
export function rvTalkEntries(rv) {
  if (!rv) return [];
  const out = [];
  for (const [t, s] of Object.entries(rv.said)) {
    const k = Number(t);
    if (!(k > 0 && k <= rv.moves.length) || !(s?.text || s?.thinking || s?.plain)) continue;
    // 再想一手还在想那一手：她讲过的先收着（讲了就是给答案）
    if (k === rv.at && retryLive(rv)) continue;
    out.push({ kind: "mv", text: moveName(rv, k) });
    out.push(s.text || s.thinking ? { kind: "her", text: s.text ?? "", thinking: !!s.thinking && !s.text } : { kind: "note", text: s.plain });
  }
  for (const q of rv.asks) {
    out.push({ kind: "mv", text: q.turn > 0 ? moveName(rv, q.turn) : "这一局" });
    out.push({ kind: "you", text: q.q });
    if (q.text || q.thinking) out.push({ kind: "her", text: q.text, thinking: q.thinking && !q.text });
    else if (q.plain) out.push({ kind: "note", text: q.plain });
  }
  return out;
}

/** 小笺挂在记谱里正看着的那一行底下；停在开局（第 0 手）时挂在最上面。换了一手才把那一行滚进来（不和你自己翻记谱抢）。 */
function dockCard() {
  const ol = $("rv-points");
  for (const x of ol.querySelectorAll(":scope > li.cardrow")) x.remove();
  if (!S.review || !ol.classList.contains("rec")) return;
  const li = document.createElement("li");
  li.className = "cardrow";
  li.append(rvCard);
  const on = ol.querySelector(":scope > li.row.on");
  if (on) on.after(li);
  else ol.prepend(li);
  // 纸收着、在别处藏着时量不到高：等量得到的那一次再滚
  const key = `${S.review.id}|${S.review.at}`;
  // 同一手重画（小笺换了一个 li）：还在跟着滚的话跟着新的那个
  if (dockFollow && ol.dataset.seen === key) dockFollow = { row: on ?? li, card: li };
  if (ol.dataset.seen === key || !ol.clientHeight) return;
  ol.dataset.seen = key;
  showRow(ol, on ?? li, li);
  dockFollow = { row: on ?? li, card: li };
}

// 滚进来之后记谱那一格又变矮了（「本局」的栏收窄、底下让出罐，换行变多）：你还没自己翻过，就按新的高再滚一次
/** @type {{ row: Element, card: HTMLElement } | null} */
let dockFollow = null;
{
  const ol = $("rv-points");
  const stop = () => (dockFollow = null);
  for (const ev of ["wheel", "pointerdown", "keydown", "touchstart"]) ol.addEventListener(ev, stop, { passive: true });
  new ResizeObserver(() => dockFollow?.card.isConnected && showRow(ol, dockFollow.row, dockFollow.card)).observe(ol);
  // 滚下去了：上沿也淡出去（css/ledger.css），不露半行硬切的字
  ol.addEventListener("scroll", () => ol.toggleAttribute("data-scrolled", ol.scrollTop > 1), { passive: true });
}

/** 记谱滚到看得见正看着的那一行和它底下的小笺：放得下就整个露出来，放不下那一行停在上面三分之一处。 */
function showRow(box, row, card) {
  if (box.scrollHeight <= box.clientHeight) return;
  const y = (e) => e.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
  const top = y(row);
  const bottom = y(card) + card.offsetHeight;
  // 底下渐隐的那一段（padding-bottom）不算看得见
  const fade = parseFloat(getComputedStyle(box).paddingBottom) || 0;
  if (top >= box.scrollTop && bottom <= box.scrollTop + box.clientHeight - fade) return;
  const room = box.clientHeight - fade - (bottom - top);
  box.scrollTop = Math.max(0, top - Math.max(8, Math.min(box.clientHeight / 3, room - 8)));
}

/**
 * 复盘的记谱：两栏一回合一行（先走的一方在左栏），每一手一个按钮（点了跳到那一手，正看着的那一手亮着）。
 * 转折点那一手前面一枚点（颜色同折线上的点），悬停写那个转折点；「再想」「争一手」那枚纸签跟在那一手后面。
 * texts[k] 是第 k + 1 手的写法；side(k) 是那一手的栏色（象棋 r / b，五子棋、围棋你 y / 她 h）；lead 为 1 时第一行左栏空着（黑先的象棋）。
 */
function renderRecord(rv, { texts, side, lead = 0, points, label, unit }) {
  const ol = $("rv-points");
  ol.className = `tps rec${S.rvOnly && points.length ? " only" : ""}`;
  ol.setAttribute("aria-label", "记谱：点一手，棋盘跳到那一手；带点的是转折点");
  // 每次重画（她讲的字一段段来）都整张重排太费（围棋两三百手），焦点也会丢：手数、停在哪、转折点和签都没变就不重排
  const slips = new Map(points.map((p) => [p.turn, retrySlip(rv, p) ?? contestSlip(rv, p)]));
  const sig = (e) => (e ? `${e.className}:${e.textContent}:${e.getAttribute("aria-pressed") ?? ""}:${e.disabled}` : "");
  const key = JSON.stringify([rv.id, rv.at, texts.length, lead, points.map((p) => [p.turn, p.dot, label(p), sig(slips.get(p.turn))])]);
  if (ol.dataset.key === key && ol.querySelector(":scope > li.row")) return renderRecordBar(rv, points, texts.length, unit);
  ol.dataset.key = key;
  ol.textContent = "";
  const at = new Map(points.map((p) => [p.turn, p]));
  const list = [...Array(lead).fill(null), ...texts];
  /** @type {string[]} */
  let run = [];
  const gap = () => {
    if (!run.length) return;
    ol.append(gapRow(run));
    run = [];
  };
  for (let r = 0; r * 2 < list.length; r++) {
    const li = document.createElement("li");
    li.className = "row";
    const no = document.createElement("span");
    no.className = "n";
    no.textContent = String(r + 1);
    li.append(no);
    for (const j of [r * 2, r * 2 + 1]) {
      const cell = document.createElement("span");
      cell.className = "cell";
      li.append(cell);
      const text = list[j];
      if (text === null || text === undefined) continue;
      const turn = j + 1 - lead;
      const p = at.get(turn);
      const b = document.createElement("button");
      b.type = "button";
      b.className = `mv ${side(turn - 1)}${turn === rv.at ? " on" : ""}`;
      b.setAttribute("aria-current", String(turn === rv.at));
      if (p) {
        const full = label(p);
        const dot = document.createElement("span");
        dot.className = `dot ${p.dot}`;
        b.append(dot);
        cell.classList.add("tp");
        li.classList.add("tp");
        b.title = full;
        b.setAttribute("aria-label", `${text}（${full}）`);
      } else b.title = `第 ${turn} ${unit}`;
      b.append(text);
      b.addEventListener("click", () => setAt(turn));
      cell.append(b);
      if (turn === rv.at) li.classList.add("on");
      const slip = p ? slips.get(turn) : null;
      if (slip) cell.append(slip);
    }
    if (li.classList.contains("tp")) gap();
    else run.push(String(r + 1));
    ol.append(li);
  }
  gap();
  renderRecordBar(rv, points, texts.length, unit);
}

/** 只看转折点时，两个转折点之间那几行折成的一道细线（「1–7」）；点了展开整局。整局记谱时不出（CSS）。 */
function gapRow(run) {
  const li = document.createElement("li");
  li.className = "gap";
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = run.length > 1 ? `${run[0]}–${run.at(-1)}` : run[0];
  b.title = "展开整局记谱";
  b.addEventListener("click", () => {
    S.rvOnly = false;
    renderReview();
  });
  li.append(b);
  return li;
}

/** 记谱头上那一行：转折点几处、「只看转折点」。 */
function renderRecordBar(rv, points, n, unit) {
  // 记谱头上那一行：转折点几处、「只看转折点」（揭棋没有转折点：不出）
  $("rv-bar").hidden = !!rv.jieqi;
  $("rv-npts").textContent = !rv.points ? "在找转折点……" : points.length ? `转折点 ${points.length} 处` : "没有转折点";
  const only = $("rv-only");
  only.hidden = !points.length;
  only.classList.toggle("on", S.rvOnly);
  only.setAttribute("aria-pressed", String(S.rvOnly));
  only.textContent = S.rvOnly ? `全部 ${n} ${unit} ▾` : "只看转折点";
}

/** 第 k 手怎么叫（「第 15 步 车九平八」「第 12 手 H8」）：「问她这一手」那一行写问的是哪一手。 */
export function moveName(rv, k) {
  if (!rv || k < 1) return "";
  if (rv.game === "xiangqi") return `第 ${k} 步 ${rv.texts[k - 1]}`;
  const c = rv.moves[k - 1];
  return `第 ${k} 手 ${rv.game === "go" ? (c < 0 ? "停一手" : goCoord(c, rv.size)) : coordOf(c)}`;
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
  // 问她：有记录、叫得了她（再想一手还在想时不问：问了就是让她给答案）。停在某一手上问这一手；停在开局问这一局（讲过了不再出）
  const ask = $("rv-askbtn");
  const sum0 = rv?.said[0];
  ask.hidden = !rv || !rv.id || H.noModel() || retryLive(rv) || (rv.at < 1 && !!(sum0?.text || sum0?.thinking));
  if (rv) {
    iconLabel(ask, rv.at < 1 ? "问她这一局怎么样" : `问她这一手（${moveName(rv, rv.at)}）`, rv.at < 1 ? "问她这一局" : "问她这一手");
    /** @type {HTMLButtonElement} */ (ask).disabled = rv.at < 1 && !sumReady(rv);
    if (rv.at < 1 && !sumReady(rv)) iconLabel(ask, "她还在看这一局，看完了能问", "问她这一局");
  }
  fillAsk(rv);
  $("rv-show").hidden = true;
  iconLabel($("rv-try"), `从这里接着${gameEntry(rv?.game).verb}`, `从这里接着${gameEntry(rv?.game).verb} ›`);
  page.classList.toggle("xq", rv?.game === "xiangqi");
  page.classList.toggle("gor", rv?.game === "go");
  // 没有记录的局（她讲不了）：「这一手」那一块不留空，转折点下面直接是按钮
  page.toggleAttribute("data-quiet", !!rv && !rv.id);
  if (!rv) {
    const sum = $("rv-sum");
    sum.className = "sum";
    const other = S.viewing ? H.gameOf(S.viewing) : S.kind;
    const unit = gameEntry(other).unit;
    for (const id of ["rv-chart", "rv-points", "rv-talk"]) $(id).textContent = "";
    $("rv-points").dataset.key = "";
    $("rv-points").className = "tps";
    $("rv-points").setAttribute("aria-label", "转折点");
    $("rv-bar").hidden = true;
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
      setNote(false, "下完了，这一页接着就是一步步复盘：线上点哪一手，棋盘跳到哪一手。");
      return;
    }
    sum.textContent = can ? `这一局 ${can.moves} ${unit}下完了。` : S.branch ? `正在从这里接着${unit === "步" ? "走" : "下"}。` : "一局完了就能复盘。";
    setNote(
      false,
      can
        ? `棋盘标手数一步步看；转折点标在记谱里，想听她讲哪一手就问她，任一${unit}都能从那里接着${unit === "步" ? "走" : "下"}。`
        : S.branch
          ? "下完了点上沿「‹ 回到复盘」。"
          : "复盘里有局势折线、转折点，想听她讲就问她；往局在「棋录」里点那一局，再点「看复盘」。",
    );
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
  lineBtn.setAttribute("aria-pressed", String(rv.show === "line"));
  lineBtn.classList.toggle("on", rv.show === "line");
  // 总评：她说的（短的用书法），没有就是算法的一句
  renderSum(rv, `这一局 ${n} 手，${rv.points ? (rv.points.length ? `有 ${rv.points.length} 个转折点` : "没什么大起大落") : "她在看"}。`);
  const gmLabel = (p) => {
    const m = src[p.turn - 1];
    const ply = rv.plies[p.turn];
    return contestLabel(rv, p, ply ? pointLabel(p.kind, ply) : `第 ${p.turn} 手${m.by === "her" ? "她" : ""} ${coordOf(m.cell)} · ${p.kind === "bad" ? "大错" : p.kind === "good" ? "好棋" : m.score > 0 ? "她快输了" : "她快赢了"}`);
  };
  const gmPoints = (rv.points ?? []).map((p) => ({ ...p, dot: contestKind(rv, p, p.kind) }));
  renderChart($("rv-chart"), src, gmPoints.map((p) => ({ ...p, kind: p.dot })), { at: rv.at, onPick: (k) => setAt(k) });
  renderRecord(rv, { texts: rv.moves.map((c) => coordOf(c)), side: (j) => (src[j]?.by === "her" ? "h" : "y"), points: gmPoints, label: gmLabel, unit: "手" });
  // 这一手：算法的一行；转折点先写是什么转折点，再是她讲的（讲过的直接显示）；你在这一手问的
  const entries = [];
  const ply = rv.plies[rv.at];
  const pt = pointAt(rv);
  if (rv.at === 0) entries.push({ kind: "mv", text: "开局，还没下子" });
  else if (pt) entries.push({ kind: "note", text: gmLabel(pt) });
  else if (ply) entries.push({ kind: "note", text: plyLine(ply) });
  else if (!ply) entries.push({ kind: "note", text: `第 ${rv.at} 手 ${coordOf(rv.moves[rv.at - 1])} · 分析中…` });
  entries.push(...retryEntries(rv));
  entries.push(...contestEntries(rv));
  const extra = renderCard(entries);
  appendLineRow(rv);
  const lineWord = retryLive(rv) ? "看该下的" : rv.show === "line" ? "收起该下的" : "摆出该下的";
  iconLabel(lineBtn, lineTitle(lineWord, extra.line), lineWord);
  /** @type {HTMLButtonElement} */ ($("rv-try")).disabled = tryFrom(rv) === null;
  const done = rv.an.filter(Boolean).length;
  // 复盘里补算用的是哪个引擎（Rapfi，docs/board-games/rapfi.md）：装了 Rapfi 写一句，和象棋那一句一样
  const by = rv.by === "rapfi" ? "复盘用的分析：Rapfi。" : rv.by === "builtin" && (H.rapfi.installed() || H.rapfi.state.kind === "error") ? "复盘用的分析：自带引擎。" : "";
  setNote(done < n + 1 && !rv.points, rv.id ? by : `这一局没有记录，她讲不了，只有算法的标注。${by}`);
}

/**
 * 总评那一段（她说的，没有就是算法的一句）：开头那一截（到第一个冒号、逗号、句号，4–14 个字）当一行大字，
 * 后面的小字淡一点、最多两行，整句在悬停。切不出来的短句照旧（短的用书法）。
 */
function renderSum(rv, plain) {
  const sum = $("rv-sum");
  const s0 = rv.said[0];
  sum.textContent = "";
  sum.className = "sum";
  sum.removeAttribute("title");
  if (s0?.thinking && !s0.text) return sum.append(thinkingNode("她在看这一局"));
  const text = s0?.text || (s0?.plain ?? plain);
  if (!s0?.text) sum.classList.add("plain");
  const cut = sumHead(text);
  if (!cut) {
    richText(sum, text);
    if (s0?.text && brushable(text)) sum.classList.add("brush");
    return;
  }
  sum.classList.add("split");
  sum.title = text;
  const head = document.createElement("span");
  head.className = "head";
  richText(head, cut.head);
  const sub = document.createElement("span");
  sub.className = "sub";
  richText(sub, cut.sub);
  sum.append(head, sub);
}

/** 总评切成「一行大字 + 小字」：开头到第一个冒号、逗号、句号、分号（4–14 个字），后面还有字才切。 */
export function sumHead(text) {
  const m = /^(.{4,14}?)[：:，,。；;]\s*(.+)$/su.exec(String(text).trim());
  if (!m) return null;
  return { head: m[1], sub: m[2].replace(/[。.]$/, "") };
}

/** 象棋的复盘页（docs/xiangqi.md §3.4）：总评、折线、转折点、这一步、pv 摆出来、杀法回放、记谱（点一步跳过去）。 */
export function renderXqReview(rv) {
  const src = reviewMoves(rv);
  const n = rv.moves.length;
  const opening = rv.fen === XQ_START ? openingNameOf(rv.moves) : null;
  renderSum(rv, `这一局 ${n} 步${opening ? `，${opening}` : ""}，${rv.points ? (rv.points.length ? `有 ${rv.points.length} 个转折点` : "没什么大起大落") : "她在看"}。`);
  const points = rv.points ?? [];
  const xqLabel = (p) => {
    const m = src[p.turn - 1];
    const ply = rv.plies[p.turn];
    return contestLabel(rv, p, xqPointLabel({ turn: p.turn, text: rv.texts[p.turn - 1], by: m.by, kind: p.kind, loss: m.diff, score: m.score, captured: rv.caps[p.turn - 1], capName: capName(rv, p.turn), why: ply?.why, mate: ply?.mate }));
  };
  const xqPoints = points.map((p) => ({ ...p, dot: contestKind(rv, p, dotClass(p.kind)) }));
  renderChart($("rv-chart"), src, xqPoints.map((p) => ({ ...p, kind: p.dot })), { at: rv.at, onPick: (k) => setAt(k) });
  const blackFirst = new XqGame({ fen: rv.fen }).turn === XQ_BLACK;
  // 栏色照这一步是红走的还是黑走的（黑先时第一步在右栏）
  renderRecord(rv, { texts: rv.texts, lead: blackFirst ? 1 : 0, side: (j) => ((j + (blackFirst ? 1 : 0)) % 2 ? "b" : "r"), points: xqPoints, label: xqLabel, unit: "步" });
  const entries = [];
  const ply = rv.plies[rv.at];
  const pt = pointAt(rv);
  const k = rv.at;
  if (k === 0) entries.push({ kind: "mv", text: `开局${opening ? "" : "，还没走"}` });
  else if (pt) entries.push({ kind: "note", text: xqLabel(pt) });
  else if (ply)
    entries.push({ kind: "note", text: xqPlyLine({ turn: k, text: rv.texts[k - 1], by: ply.by, labels: ply.labels, capName: capName(rv, k), loss: ply.loss, grade: ply.grade, mate: ply.mate }) });
  else if (!ply && !pt) entries.push({ kind: "note", text: `第 ${k} 步 ${rv.texts[k - 1]} · 分析中…` });
  // 再想一手的几行在「该走的」记谱前面（先你试、她报正解，再摆）
  entries.push(...retryEntries(rv));
  // 摆出该走的：那几步的记谱
  const canLine = !!ply && ply.by === "you" && (ply.loss ?? 0) >= 60 && ply.line?.length > 0 && ply.line[0] !== rv.moves[k - 1];
  if (rv.show === "line" && canLine) {
    const words = lineText(xqPos(rv.fen, rv.moves, k - 1), ply.line.slice(0, LINE_MAX));
    // 一步步摆：整条记谱在小笺底下那一行（appendLineRow），钮的悬停里也写一遍
    entries.push({ kind: "note", line: true, text: words.length > 1 ? `该走的 ${words.length} 步，一步步摆（‹ › 或左右键）` : "该走的 1 步", title: words.map((w, j) => `${j + 1}. ${w}`).join("  ") });
  }
  // 杀法回放：最后一步（她不自己讲：要听问她）
  if (rv.mate && (k === n || rv.show === "mate")) {
    const m = rv.mate;
    entries.push({ kind: "mv", text: `杀法：${shapeName(m.shape)}（第 ${m.from + 1}–${m.to} 步，${m.winner === rv.you ? "你" : "她"}杀的）` });
  }
  entries.push(...contestEntries(rv));
  const extra = renderCard(entries);
  appendLineRow(rv);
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
  const lineWord = retryLive(rv) ? "看该走的" : rv.show === "line" ? "收起该走的" : "摆出该走的";
  iconLabel(lineBtn, lineTitle(lineWord, extra.line), lineWord);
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
  const done = rv.an.filter(Boolean).length;
  // 复盘里补算用的是哪个引擎（X4）：装了 Pikafish 写一句
  const by = rv.by === "pikafish" ? "复盘用的分析：Pikafish。" : rv.by === "builtin" && (H.engine.installed() || H.engine.state.kind === "error") ? "复盘用的分析：自带引擎。" : "";
  setNote(
    !rv.jieqi && !rv.points,
    rv.jieqi
      ? "揭棋的复盘只摆着法：扣着的子照那时的样子（最后一步都翻开），点「全部翻开」看下面是什么。没有分析和转折点（分析会看到暗子）。"
      : (rv.id ? "" : "这一局没有记录，她讲不了，只有算法的标注。") + by,
  );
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
  const goLabel = (p) => {
    const f = rv.facts[p.turn - 1];
    return goPointLabel({ turn: p.turn, cell: f.cell, size: rv.size, by: f.by, kind: p.kind, errors: f.errors, good: f.good, captured: f.captured });
  };
  const goPoints = points.map((p) => ({ ...p, dot: goDotClass(p.kind) }));
  renderChart($("rv-chart"), chart, goPoints.map((p) => ({ ...p, kind: p.dot })), { at: rv.at, onPick: (k) => setAt(k) });
  renderRecord(rv, { texts: rv.moves.map((c) => (c < 0 ? "停" : goCoord(c, rv.size))), side: (j) => (rv.byAt[j] === "her" ? "h" : "y"), points: goPoints, label: goLabel, unit: "手" });
  const entries = [];
  const k = rv.at;
  const ply = rv.plies[k];
  const pt = pointAt(rv);
  if (k === 0) entries.push({ kind: "mv", text: rv.handicap ? `开局：让 ${rv.handicap} 子，白先` : "开局，还没下子" });
  else if (pt) entries.push({ kind: "note", text: goLabel(pt) });
  else {
    const f = rv.facts[k - 1];
    const line = goPlyLine({ turn: k, cell: f.cell, size: rv.size, by: f.by, grade: ply?.grade ?? null, errors: f.errors, captured: f.captured });
    entries.push({ kind: "note", text: !ply && trusted && f.by === "you" && !f.errors.length ? `${line} · 分析中…` : line });
  }
  // 摆出该下的：那几手的坐标
  const line = goLineAt(rv);
  if (rv.show === "line" && line) {
    const six = line.slice(0, LINE_MAX);
    entries.push({ kind: "note", line: true, text: six.length > 1 ? `该下的 ${six.length} 手，一手手摆（‹ › 或左右键）` : "该下的 1 手", title: six.map((c, j) => `${j + 1}. ${goCoord(c, rv.size)}`).join("  ") });
  }
  if (rv.show === "own")
    entries.push({
      kind: "note",
      own: true,
      text: rv.an[k] ? "形势图：深的一片是黑的地，浅的一片是白的地，空着的是还在争的（估得粗，看个大概）。" : "形势图：这一手还在算……",
    });
  entries.push(...retryEntries(rv));
  entries.push(...contestEntries(rv));
  const extra = renderCard(entries);
  appendLineRow(rv);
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
  const lineWord = rv.show === "line" ? "收起该下的" : "摆出该下的";
  iconLabel(lineBtn, lineTitle(lineWord, extra.line), lineWord);
  ownBtn.textContent = rv.show === "own" ? "收起形势图" : "形势图";
  ownBtn.title = extra.own ? `每一点大概归谁（O）\n${extra.own.text}` : "每一点大概归谁（O）";
  $("rv-show").hidden = false;
  const done = rv.an.filter(Boolean).length;
  setNote(
    !!rv.id && trusted && done < n + 1,
    !rv.id ? "这一局没有记录，她讲不了，只有算法的标注。" : trusted ? "" : `${rv.size} 路的胜率只看方向；转折点只标战术上准的（送吃、提子、大龙……）。`,
  );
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
