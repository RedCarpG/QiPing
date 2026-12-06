// @ts-check
// 菜单里点进去的页（装在 #side 里，renderSide 切哪一页露着）：题签 #prdesk、棋缘、棋谱本、「本局」那一页，还有几处共用的局势小工具（gomokuBest、liveTrend、trendWord）。
// 从 main.js 拆出来的（S、H 见 web/page-state.js）。

import { H, S } from "../page-state.js";
import { Q2 } from "../variants.js";
import { brushable, pointLabel, renderFeed, renderRecords, richText, thinkingNode } from "../side.js";
import { moveName, renderReview, rvTalkEntries } from "../review/page.js";
import { askingMove } from "../review/index.js";
import { foldFocusKey, foldLong, measureFolds } from "../fold.js";
import { sheetShown, sideNow } from "./sheet.js";
import { openPage, pageNow, showTabPage, sidePageShown } from "./index.js";
import { motion, still } from "../motion.js";
import { renderAlbumList, renderAlbumOffer, renderAlbumPage, renderBond, renderWager } from "../bond-view.js";
import { KIND_NAME } from "../kinds.js";
import { handFeed } from "../review/contest.js";
import { GAME } from "../games/index.js";

/** id 写死在 index.html 里的元素，一定在。 @param {string} id */
const $ = (id) => /** @type {HTMLElement} */ (document.getElementById(id));
/** 落款、盖印一共多久（style.css 的 st-write、st-stamp、st-bleed）。 */
const CEREMONY_MS = 2400;
const QUICK = { play: ["这步怎么样", "我是不是要输了"], guide: ["提示", "这步怎么样"] };


// ── 菜单里的页：renderSide、棋缘、棋谱本、「本局」那一页 ─────────

export function renderSide() {
  // 启蒙里「启蒙」页替掉「复盘」那一格（docs/primer.md §9）
  const pr = H.primerOn();
  if (pr && S.prefs.tab === "review") S.prefs.tab = "primer";
  if (!pr && S.prefs.tab === "primer") S.prefs.tab = "game";
  // 调试页：设置里的调试开关打开才有。
  // 存着的是调试页、调试又没开（或者插件的 access 还没到）：这时看设置，存着的不改（开着时重开小窗还回到调试页）
  const tabNow = !Q2.access.debug && S.prefs.tab === "debug" ? "settings" : S.prefs.tab;
  paintBondTab();
  $("p-game").hidden = tabNow !== "game";
  $("p-review").hidden = tabNow !== "review";
  $("p-primer").hidden = tabNow !== "primer";
  $("p-bond").hidden = tabNow !== "bond";
  $("p-settings").hidden = tabNow !== "settings";
  $("p-ai").hidden = tabNow !== "ai";
  $("p-debug").hidden = tabNow !== "debug";
  // 她最新的一句：窄窗口棋盘下一行（启蒙里是那一课她说的，写死的提示也算）
  const her = pr ? H.pp().sayText() : H.latestHer();
  const node = $("oneline");
  node.textContent = "";
  if (her?.thinking && !her.text) node.append(thinkingNode());
  else if (her) {
    richText(node, her.text);
    node.classList.toggle("plain", !brushable(her.text));
  }
  H.writeIn(node, her?.text ?? "", false);
  renderGamePage();
  renderReview();
  // 总评照搬复盘页刚画好的那一段（renderReview 之后）
  renderSumTalk(S.chatOpen && !pageNow() && !sheetShown() ? true : S.sub === "live");
  renderRvTalk(S.chatOpen && !pageNow() && !sheetShown() ? true : S.sub === "live");
  if (S.prefs.tab === "primer" && pr) {
    // 长说明（游历的规矩、卡的说明）默认只露一行，点「展开」才全（web/fold.js）
    const page = $("primer-page");
    const focusKey = foldFocusKey(page);
    H.pp().renderPage(page);
    foldLong(page, { onToggle: H.markOverflow, focusKey });
  }
  // 窄窗口：题面放在棋盘上面一行（抽屉里是她的话和按钮）
  const pq = $("pq");
  const snap = pr ? H.pp().snapshot() : null;
  pq.hidden = !(pr && snap.mode !== "list" && (snap.phase === "try" || snap.phase === "puzzle" || snap.phase === "level") && snap.ask);
  pq.textContent = pq.hidden ? "" : snap.ask;
  if (S.prefs.tab === "bond") renderBondPage();
  H.renderSettings();
}

/**
 * 启蒙、残局做题、游历一关里的题签（#prdesk，docs/primer.md §9.2）：这一题的题面、她讲的、选项、下一步、小圆点（#p-primer 那一页；游历是这一关的规矩、干粮、卡）
 * 摆在桌上——宽窗口棋盘右边（替掉她那一句竖写），窄窗口棋盘下面（替掉题面那一行和她那一句）。
 * 课表、游历舆图和选卡（棋盘藏着）、菜单里点进去的页、新局笺、复盘、看以前的局时不出，#p-primer 回侧边栏（菜单「启蒙 / 残局」那一页照旧是它）。
 */
S.deskOn = false;
/** 这一块有题签（启蒙、残局、游历一关，棋盘露着）——不管菜单开没开。 */
function deskKind() {
  const w = sideNow();
  return (w === "primer" || w === "puzzle" || w === "journey") && !$("board").hidden && !!H.pp().renderPage;
}
/** 题签现在摆不摆：有题签、菜单里没开着哪一页。 */
function wantDesk() {
  return deskKind() && !pageNow();
}
export function renderDesk() {
  const on = wantDesk();
  // 菜单里点过别的页（设置、棋录……）再回到棋桌：那一页（prefs.tab）还停在别处，题签那一页没画。回到「启蒙」那一页再画一次
  if (on && S.prefs.tab !== "primer") {
    S.prefs.tab = "primer";
    renderSide();
  }
  const desk = $("prdesk");
  const pg = $("p-primer");
  if (on && pg.parentNode !== desk) desk.append(pg);
  if (!on && pg.parentNode !== $("side")) $("side").insertBefore(pg, $("side").querySelector(".page"));
  if (on) pg.hidden = false;
  desk.hidden = !on;
  H.card.classList.toggle("desk", on);
  if (on) {
    // 题面、她的话都在题签里：窄窗口棋盘上面那一行、下面那一句不再重复
    $("pq").hidden = true;
    $("pq").textContent = "";
  }
  if (on !== S.deskOn) {
    S.deskOn = on;
    queueMicrotask(H.layout);
  }
  if (on) writeDeskSay();
}
/**
 * 题签里她那一句也逐字写出（同她竖写在桌上的那一句，writeIn）：换了一句新的从头写；
 * 题签每次 render 都整页重画（元素是新的），所以记着这一句什么时候出来的，新元素接着播到那一刻。
 */
const deskSay = { text: "", at: 0 };
function writeDeskSay() {
  const el = $("primer-page").querySelector(".pr-say");
  const text = el?.textContent ?? "";
  const now = performance.now();
  if (text !== deskSay.text) {
    deskSay.text = text;
    deskSay.at = now;
  }
  const m = motion();
  if (!el || !text || m === "off" || !el.animate) return;
  const t = now - deskSay.at;
  if (m !== "normal") {
    if (t < 200) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: "ease-out" }).currentTime = t;
    return;
  }
  const dur = Math.max(280, Math.min(1300, [...text].length * 70));
  if (t >= dur) return;
  el.classList.add("writein-h");
  const a = el.animate(
    [
      { maskPosition: "100% 0%", webkitMaskPosition: "100% 0%", filter: "blur(0.8px)" },
      { maskPosition: "0% 0%", webkitMaskPosition: "0% 0%", filter: "blur(0px)" },
    ],
    { duration: dur, easing: "cubic-bezier(0.3, 0.1, 0.4, 1)" },
  );
  a.currentTime = t;
  const done = () => el.classList.remove("writein-h");
  a.addEventListener("finish", done);
  a.addEventListener("cancel", done);
}


/** 「她和你」页：插件给的照画；点一条看那一局（侧边栏切到「对局 ▸ 以前的」）。 */
export function renderBondPage() {
  if (S.albumAt) {
    renderAlbumPage($("bond"), S.albumPage && S.albumPage.id === S.albumAt ? S.albumPage : null, {
      exported: H.albumExported.has(S.albumAt) ? H.albumExported.get(S.albumAt) : undefined,
      inscribing: H.albumInscribing.has(S.albumAt),
      hidden: bondHidden(),
      onBack: () => {
        S.albumAt = null;
        // 棋缘藏着：从「棋录」进来的，回「棋录」
        if (bondHidden()) return openPage("old");
        renderBondPage();
        $("bond").querySelector("button")?.focus();
      },
      onView: (id) => H.send({ type: "album-open", id, how: "view" }),
      onReview: (id) => H.send({ type: "album-open", id, how: "review" }),
      onExport: (id) => {
        H.albumExported.set(id, null);
        H.send({ type: "album-export", id });
        renderBondPage();
      },
      onRemove: (id) => {
        H.send({ type: "album-remove", id });
        S.albumAt = null;
      },
      onInscribe: (id) => {
        H.albumInscribing.add(id);
        H.send({ type: "album-inscribe", id });
        renderBondPage();
      },
    });
    return;
  }
  // 手卷上刚走到、还没看过的那一段：这一页看得见时落款、盖印一次（动效「关」直接是盖好的样子）。
  // 看页开没开，不读 #side.inert：这里在 renderSide 里叫，renderMenu 还没把 inert 改成这一次的
  const fresh = bondFresh();
  const visible = sidePageShown();
  if (fresh !== null && visible && !S.bondCeremony) {
    S.prefs.bondSeen = fresh;
    H.savePrefs();
    if (!still()) S.bondCeremony = { stage: fresh, t0: performance.now() };
    paintBondTab();
  }
  const since = S.bondCeremony ? performance.now() - S.bondCeremony.t0 : 0;
  if (S.bondCeremony && since > CEREMONY_MS) S.bondCeremony = null;
  renderBond($("bond"), S.bondData, {
    fresh: S.bondCeremony?.stage ?? null,
    since,
    album: S.album,
    albumExported: H.albumExported.has("*") ? H.albumExported.get("*") : undefined,
    onAlbumPick: (id) => openAlbumPage(id),
    onAlbumExportAll: () => {
      H.albumExported.set("*", null);
      H.send({ type: "album-export", id: null });
      renderBondPage();
    },
    onRename: (key, name) => H.send({ type: "opening-rename", key, name }),
    onDropName: (key) => H.send({ type: "opening-forget", key }),
    onOpen: (id) => {
      S.sub = "old";
      S.prefs.tab = "game";
      H.savePrefs();
      H.send({ type: "records", offset: 0 });
      H.send({ type: "record", id });
      H.render();
    },
    onForget: (id) => H.send({ type: "bond-forget", id }),
  });
}

/** 手卷上走到了、还没看过的那一段（没有是 null）。 */
function bondFresh() {
  const st = S.bondData?.bond?.stage;
  if (!Number.isInteger(st) || typeof S.prefs.bondSeen !== "number") return null;
  return st > S.prefs.bondSeen ? st : null;
}

/** 棋缘藏起来了（没有模型；插件推来的 access 说的，页面不自己猜，docs/standalone.md §15）。 */
export function bondHidden() {
  // 插件推来的 access 里有 hidden（没有模型时棋缘藏起来），页面那份默认值没写
  return !!Q2.access?.hidden;
}

/** 棋缘藏着时棋谱本挂在「棋录」下面（列表在往局下面，点一页照旧在那一页看）；不藏时这里空着。 */
function renderOldAlbum() {
  const box = $("olds-album");
  box.textContent = "";
  box.hidden = !bondHidden();
  if (box.hidden) return;
  renderAlbumList(box, S.album, {
    hidden: true,
    exported: H.albumExported.has("*") ? H.albumExported.get("*") : undefined,
    onPick: (id) => openAlbumPage(id),
    onExportAll: () => {
      H.albumExported.set("*", null);
      H.send({ type: "album-export", id: null });
      H.render();
    },
  });
}

/** 「棋缘」页签上的小朱点：手卷上有刚走到、还没看过的一段（不在这一页时）。 */
export function paintBondTab() {
  const on = S.prefs.tab !== "bond" && bondFresh() !== null;
  // 菜单里「棋缘」那一项带小朱点
  const mb = /** @type {HTMLElement} */ (document.querySelector('#menu [data-go="bond"]'));
  mb.classList.toggle("fresh", on);
  if (on) mb.setAttribute("aria-label", "棋缘，有新的");
  else mb.removeAttribute("aria-label");
}

/** 棋谱本的一页：切到「棋缘」页、跟插件要那一页。 */
function openAlbumPage(id) {
  S.albumAt = id;
  if (!S.albumPage || S.albumPage.id !== id) S.albumPage = null;
  S.prefs.tab = "bond";
  showTabPage();
  H.savePrefs();
  H.send({ type: "album-page", id });
  H.render();
  $("bond").querySelector(".alb-back")?.focus();
}

/** 「以前的」那一局下面：收进棋谱本（已经在了写「在棋谱本里了 · 去看」；满了挑一页换掉）。 */
export function renderAlbumKeep() {
  const box = $("album-keep");
  const rec = S.viewing;
  box.textContent = "";
  if (!rec || rec.meta?.result == null) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  if (S.album.list.some((p) => p.id === rec.id)) {
    box.append(document.createTextNode("这一局在棋谱本里了 · "));
    const see = document.createElement("button");
    see.className = "link";
    see.textContent = "去看";
    see.addEventListener("click", () => openAlbumPage(rec.id));
    box.append(see);
    return;
  }
  const mine = S.albumAdded && S.albumAdded.recordId === rec.id ? S.albumAdded : null;
  if (mine?.full) {
    const wrap = document.createElement("div");
    renderAlbumOffer(wrap, mine.full, {
      hidden: bondHidden(),
      onKeep: (recordId, replace) => H.send({ type: "album-add", recordId, ...(replace ? { replace } : {}) }),
      onDecline: () => {
        S.albumAdded = null;
        H.render();
      },
    });
    box.append(wrap);
    return;
  }
  const keep = document.createElement("button");
  keep.className = "link";
  keep.textContent = "收进棋谱本";
  keep.addEventListener("click", () => H.send({ type: "album-add", recordId: rec.id }));
  box.append(keep);
  if (mine?.error) box.append(document.createTextNode(` ${mine.error}`));
}

/** 设置里会变的说明：收成一行的那几段（fold.js）字写在里面那一层，不冲掉「展开」；写完再量要不要按钮。 */
export function setNote(id, text) {
  const el = $(id);
  const inner = el.querySelector(":scope > .fold-text") ?? el;
  if (inner.textContent === text) return;
  inner.textContent = text;
  if (inner !== el) measureFolds(el.parentElement ?? el);
}

/**
 * 新局笺上一块醒目的说明：没有模型（单独运行）时她不会用模型说话、不能和她聊天；起不了程序（网页版）时对手只用自带的算法。
 * 两样都有（Cirra 里）时不出。docs/standalone.md §21。
 */
export function renderNoModel() {
  const box = $("sheet-nomodel");
  const talk = H.noModel();
  const progs = !H.engine.programs && !H.rapfi.programs;
  box.hidden = !talk && !progs;
  if (box.hidden) return;
  const parts = [];
  if (talk) parts.push("没有接模型：她只说写好的台词，不能聊天");
  if (progs) parts.push("对手用自带的算法，接不了 Pikafish、Rapfi");
  $("sheet-nomodel-text").textContent = `${parts.join("；")}。`;
}

/** 她能不能用模型说话、去哪开（设置「今天」那一段；对局页叫不了时「她现在只说台词」的悬停也是这一句）。 */
export function modelNote() {
  return !S.modelAvailable
    ? "没接上模型，她先用台词陪你。"
    : S.left && !S.left.ready
      ? "现在叫不了模型（「让她用模型说话」关着、聊天接口用不了，或者全屏），她先用台词陪你。「让她用模型说话」在「扩展 ▸ 小游戏」里开关。"
      : "「让她用模型说话」在「扩展 ▸ 小游戏」里开关。";
}

/** 对话页她的神色（moodOf）：宽窗口在那一行下面、中间一个大字；窄窗口挪进那一行右边（「今天还能说」让出来），不另占一行。 */
function renderMood() {
  const box = $("mood");
  const narrow = H.card.dataset.layout === "narrow";
  const row = /** @type {HTMLElement} */ ($("p-game").querySelector(".sub2"));
  const want = narrow ? row : row.parentNode;
  if (box.parentNode !== want || (!narrow && box.previousElementSibling !== row)) {
    if (narrow) row.insertBefore(box, $("left"));
    else row.after(box);
  }
  const m = S.sub === "live" && S.prefs.tab === "game" ? moodOf() : null;
  // 叫不了模型时那一格要说「她现在只说台词」：窄窗口里让给它
  const warn = !!$("left").title;
  box.hidden = !m || (narrow && warn);
  $("left").classList.toggle("yield", narrow && !box.hidden);
  if (!m || box.hidden) return;
  if ($("mood-ch").textContent !== m.ch) {
    $("mood-ch").textContent = m.ch;
    box.classList.remove("turn");
    void box.offsetWidth;
    box.classList.add("turn");
  }
  $("mood-say").textContent = m.say;
}

/**
 * 下完了她的总评：接在左边对话最后（复盘那一页算好的那一段照搬过来）。下完就在这里，复盘收起、回到「本局」了也留着，
 * 直到开下一局（记下是哪一盘的：换了一盘就不出）。往局的复盘不往这里搬（左边对话是正下着的这一局）。
 */
let sumKeep = null;
/** 复盘里你问的、她答的：接在左边对话最后（review/page.js 的 rvTalkEntries）。字没变就不重画（她的字一段段来时才画）。 */
function renderRvTalk(live) {
  const box = $("rvtalk");
  // 字照画（对话那一页没在看时也备好），只在看着对话时出
  const entries = rvTalkEntries(S.review);
  box.hidden = !live || !entries.length;
  const key = JSON.stringify(entries);
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  renderFeed(box, entries, { stickBottom: false });
  // 新的一句出来了：滚到看得见
  if (entries.length) box.lastElementChild?.scrollIntoView?.({ block: "nearest" });
}

function renderSumTalk(live) {
  const box = $("sumtalk");
  const src = $("rv-sum");
  const s0 = S.review?.said?.[0];
  const g = H.alt();
  const over = !!g?.started && !!g.over;
  if (S.review && !S.viewing && S.review.src === "live" && (s0?.text || s0?.thinking)) sumKeep = { rec: S.recordId, cls: src.className, html: src.innerHTML };
  if (!over || (sumKeep && sumKeep.rec !== S.recordId)) sumKeep = null;
  const her = live && !S.viewing && !!sumKeep;
  box.hidden = !her;
  // 这一局的复盘页头上不写总评（她说的在左边对话里，算法那一句「这一局 N 手……」也不要）；往局的复盘照旧写
  src.classList.toggle("in-talk", !!S.review && !S.viewing && S.review.src === "live");
  if (!her) return;
  const say = $("sumtalk-say");
  const key = sumKeep.cls + sumKeep.html;
  if (say.dataset.key === key) return;
  say.dataset.key = key;
  say.className = sumKeep.cls;
  say.innerHTML = sumKeep.html;
}

function renderGamePage() {
  // 在右边「本局」那张笺里时这一页只当对话（棋录那一格是菜单里的；以前 sub 停在 old 时，笺里对话那一页是棋录列表，
  // 复盘压在上面时透出来「留最近 200 局」盖住笺头，切回对话时看到的是往局）
  const shown = S.chatOpen && !pageNow() && !sheetShown() ? "live" : S.sub;
  const subNow = S.prefs.tab === "review" ? "review" : shown;
  for (const b of document.querySelectorAll(".sub2 [data-sub]")) {
    b.classList.toggle("on", b.dataset.sub === subNow);
    b.setAttribute("aria-pressed", String(b.dataset.sub === subNow));
    // 启蒙、残局、游历里没有复盘（那一格是「启蒙」页）
    if (b.dataset.sub === "review") b.hidden = H.primerOn();
  }
  $("feed").hidden = shown !== "live";
  $("olds").hidden = shown !== "old";
  renderMood();
  $("askbox").hidden = shown !== "live";
  // 没有模型（后台 left 那条说 available: false，比如单独运行）：随便打字问她的输入框不出，「这步怎么样」「提示」这些按钮留着（docs/standalone.md §13）
  $("askform").hidden = H.noModel();
  const l = $("left");
  l.title = "";
  l.classList.remove("count");
  if (shown === "live" && S.leftKnown && (!S.modelAvailable || (S.left && !S.left.ready))) {
    // 叫不了模型：照样能问，她用台词回；说一声，悬停写为什么（和设置「今天」那一段同一句）
    l.textContent = "她现在只说台词";
    l.title = modelNote();
    l.classList.remove("low");
  } else if (shown === "old") {
    // 棋录：只说留多少局；「今天还能说」是对话页的
    l.textContent = "留最近 200 局";
    l.classList.remove("low");
  } else if (S.modelAvailable && S.left && S.left.dayMax > 0) {
    // 笺头右上一枚小印式的数：数字大、两边小字（字连起来还是「今日还能说 N 句」）
    const n = document.createElement("b");
    n.textContent = String(S.left.day);
    l.replaceChildren("今日还能说 ", n, " 句");
    l.classList.add("count");
    l.classList.toggle("low", !!S.left.low);
  } else l.textContent = shown === "old" ? `留最近 200 局` : "";
  // 记谱、吃子、形势（#gopanel）在右边「本局」那张纸里（main.js renderLedgerShown 画）
  // 赌注那一行：这一局在下、没在看别的局
  const wbox = $("wager");
  // 棋缘藏着（没有模型）：没有赌注那一行
  if (shown === "live" && !S.viewing && !S.review && !H.primerOn() && !bondHidden())
    renderWager(wbox, Q2.wager, {
      onSet: (stake) => H.send({ type: "wager-set", stake }),
      onWelch: () => H.send({ type: "wager-welch" }),
      onSaid: () => H.send({ type: "wager-said" }),
      onSwap: () => H.send({ type: "wager-swap" }),
      onSkip: () => H.send({ type: "wager-skip" }),
      onGrip: () => H.send({ type: "wager-grip" }),
      onLine: (line) => H.send({ type: "wager-line", line }),
      onNick: (name) => H.send({ type: "wager-nick", name }),
      onInk: (text) => H.send({ type: "wager-ink", text }),
    });
  else wbox.hidden = true;
  // 棋谱本：一局完了她问收不收（这一局在看、没开下一局时）
  const obox = $("album-offer");
  const justKept = S.albumAdded?.fromOffer && S.albumAdded.id ? S.albumAdded : null;
  if (shown === "live" && !S.viewing && !S.review && !H.primerOn() && (S.album.offer || justKept))
    renderAlbumOffer(obox, S.album.offer, {
      hidden: bondHidden(),
      added: S.album.offer ? (S.albumAdded?.recordId === S.album.offer.recordId ? S.albumAdded : null) : justKept,
      onKeep: (recordId, replace) => {
        S.albumAdded = { recordId, fromOffer: true };
        H.send({ type: "album-add", recordId, ...(replace ? { replace } : {}) });
      },
      onDecline: () => H.send({ type: "album-decline" }),
      onSee: (id) => openAlbumPage(id),
    });
  else obox.hidden = true;
  // 第一次选象棋：她问「会下吗」，三个按钮（docs/primer.md §7.3）
  // 答案在新局笺上；笺不在的时候（很少：比如正看着以前的对局）才在侧边栏
  $("primer-ask").hidden = !(S.primerAsking && H.hasPrimer(S.kind) && shown === "live" && !sheetShown());
  $("primer-ask").setAttribute("aria-label", `你会下${KIND_NAME[S.kind]}吗？`);
  const live = H.alt().started;
  if (shown === "live") {
    // 亲手下：比完了的那一行、她说的接在「本局」最底下
    renderFeed($("feed"), S.branch?.hand ? [...S.feed, ...handFeed()] : S.feed, { onSee: H.seeMove });
    const quick = $("quick");
    // 围棋的快捷问题（G2）：指点「提示 · 这步怎么样」，对弈「这步怎么样 · 我是不是要输了」（和五子棋、象棋一样两个）；停一手在上面那一块
    // 下着的那一盘（围棋在启蒙里时不出）：五子棋、象棋照玩法，围棋不是指点就当对弈
    const a = H.playNow();
    // 亲手下：不问她（她在罚你，问了等于让她指点）
    const list = a.started && !a.over && !S.branch?.hand && !(S.kind === "go" && H.primerOn()) ? (S.kind === "go" ? (a.mode === "guide" ? QUICK.guide : QUICK.play) : (QUICK[a.mode] ?? [])) : [];
    if (quick.dataset.list !== list.join("|")) {
      quick.dataset.list = list.join("|");
      quick.textContent = "";
      for (const q of list) {
        const b = document.createElement("button");
        b.className = "chip";
        b.type = "button";
        b.textContent = q;
        b.addEventListener("click", () => (q === "提示" ? H.playNow().hint() : H.ask(q, H.PRESET[q])));
        quick.append(b);
      }
    }
    // 问着复盘里的那一手：输入框上面一行写问的是哪一手（× 换回和她说）；看以前的局时也能问
    const am = askingMove();
    $("askmove").hidden = !am;
    if (am) $("askmove-t").textContent = `问的是${moveName(S.review, S.review.at)}`;
    /** @type {HTMLInputElement} */ ($("ask")).disabled = !live && !am;
    /** @type {HTMLInputElement} */ ($("ask")).placeholder = am ? "问她这一手…" : live ? "和她说…" : "开一局再和她说";
  } else {
    renderRecords($("recs"), S.records.rows, {
      selected: S.viewing?.id,
      liveId: H.alt().started && !H.alt().over ? S.recordId : null,
      sealedIds: new Set(Object.values(H.sealed).flatMap((x) => (x?.recordId ? [x.recordId] : []))),
      now: Date.now(),
      onPick: (id) => H.send({ type: "record", id }),
      onNew: () => openPage("new"),
    });
    $("recs-more").hidden = S.records.rows.length >= S.records.total;
    renderOldAlbum();
    // 点开的那一局在右边那张笺的复盘页里看；这里只是列表（铺满）
    $("oldhead").hidden = true;
  }
}

/** 五子棋复盘：停在你不好的那一手时，该下的那一点（没有回 null）。 */
export function gomokuBest(rv) {
  const ply = rv.plies[rv.at];
  return ply && ply.by === "you" && (ply.diff ?? 0) > 3 ? (ply.best.find((b) => b.cell !== ply.cell) ?? null) : null;
}

/**
 * 下着的这一局到现在的「势」：每一手下了以后的局势分（她每手搜过的，上面对你有利），
 * 和复盘同一条线、同一套转折点。没在下（没开局、下完了、复盘、看以前的、换一手、启蒙）回 null。
 * 回 { src: [{ by, score, diff }], unit: "手" | "步", label(point) }。
 */
export function liveTrend() {
  if (S.review || S.viewing || S.branch || H.primerOn()) return null;
  const a = H.playOf(S.kind);
  const src = a.trend?.();
  if (!src) return null;
  const unit = GAME[S.kind].unit;
  // 五子棋下着时每一手都有分析（plyAt）：转折点照复盘那样说；围棋、象棋还没有，按分说
  const ply = (p) => a.plyAt?.(p.turn) ?? null;
  return { src, unit, label: (p) => (ply(p) ? pointLabel(p.kind, ply(p)) : trendPointText(p, unit)) };
}

/** 转折点那一行（象棋、围棋下着时：还没有复盘那套分析，按分说）。 */
function trendPointText(p, unit) {
  const head = `第 ${p.turn} ${unit}`;
  if (p.kind === "bad") return `${head} · 你这一${unit}亏得多`;
  if (p.kind === "good") return `${head} · 你这一${unit}好`;
  return `${head} · ${p.score > 0 ? "她快输了" : "她快赢了"}`;
}

/** 局势分（上面对你有利，-100–100）说成一句。 */
export function trendWord(s) {
  if (s >= 80) return "你快赢了";
  if (s >= 35) return "你占优";
  if (s >= 10) return "你稍好";
  if (s > -10) return "差不多";
  if (s > -35) return "她稍好";
  if (s > -80) return "她占优";
  return "她快赢了";
}

/**
 * 她的神色：对话页中间一个书法大字 + 一行小字。跟着这一局的局势分和她在不在想：
 * 她在想（轮到她）「思」；她快赢了「喜」、你快赢了「急」；你刚下的那一手让局势往你这边走了一大截「疑」、往她那边「喜」；别的「静」。
 * 没在下、没分的时候不出（回 null）。
 */
export function moodOf() {
  const t = liveTrend();
  if (!t || t.src.length < 2) return null;
  const herThinking = !!H.playOf(S.kind).thinking;
  if (herThinking) return { ch: "思", say: "她在想这一手" };
  const scored = t.src.filter((m) => m.score !== null && m.score !== undefined);
  if (!scored.length) return { ch: "静", say: "她在看你怎么下" };
  const last = t.src.at(-1);
  const s = scored.at(-1).score;
  const prev = scored.length > 1 ? scored.at(-2).score : 0;
  if (s <= -60) return { ch: "喜", say: "她觉得这盘稳了" };
  if (s >= 60) return { ch: "急", say: "她有点急了" };
  if (last.by === "you" && last.score !== null && last.score - prev >= 25) return { ch: "疑", say: "你那一手她没想到" };
  if (last.by === "you" && last.score !== null && last.score - prev <= -25) return { ch: "喜", say: "她看出你那一手的空子" };
  return { ch: "静", say: "她在看你怎么下" };
}
