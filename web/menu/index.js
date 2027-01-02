// @ts-check
// 菜单（Esc 出来的那一列，#menu）：开、收、点进去哪一页、退一层、render() 里画蒙层和勾、窄了缩字、能滚的那头渐隐。
// 点进去的页怎么画在 pages.js，新局笺在 sheet.js。从 main.js 拆出来的（S、H 见 web/page-state.js）。

import { H, S } from "../page-state.js";
import { npHome, npOn, sheetBack, sheetIdle, sheetShown, toggleSheet } from "./sheet.js";
import { backToReview } from "../review/branch.js";
import { dropReview, exitReview, reviewable } from "../review/index.js";
import { MODE_NAME as SHEET_MODE_NAME, sheetModes } from "../kinds.js";
import { GAME } from "../games/index.js";
import { Q2, canUse } from "../variants.js";
import { bondHidden } from "./pages.js";
import { inkRow } from "./brush.js";
import { still } from "../motion.js";

/** id 写死在 index.html 里的元素，一定在。 @param {string} id */
const $ = (id) => /** @type {HTMLElement} */ (document.getElementById(id));

/**
 * Esc 菜单：整窗一层蒙层，左边一列；点进去的页是侧边栏原来那几页（#side 挪到蒙层右边）。
 *   menuOpen：菜单开着；menuPage：点进去的那一页（talk 和她说话 · review 复盘 · old 棋录 · stats 战绩 · bond 棋缘 · settings 设置 · primer 启蒙 / 残局 / 游历 · debug 调试）；
 *   新局笺开着（sheetShown）就是「新局」那一页（开局前一直是）。和她说话、复盘要看着棋盘：不糊，菜单那一列收起来。
 *   Esc 一层层退：页 → 菜单 → 棋桌；什么都没开时 Esc 开菜单。
 */
S.menuOpen = false;
S.menuPage = null;
export const PANEL_PAGES = ["talk", "review"];
/** 现在是哪一页（新局笺开着就是 new；五子棋的新局页不算一页，菜单不跟着出来）。 */
export const pageNow = () => S.menuPage ?? (sheetShown() && !npOn() ? "new" : null);
/** 点进去的页（#side）露着：有一页、又不是新局那一页（新局是 #sheet）。 */
export const sidePageShown = () => !!pageNow() && pageNow() !== "new";
export function openMenu() {
  S.menuOpen = true;
  H.render();
  focusMenu();
}
function focusMenu() {
  const first = [...document.querySelectorAll("#menu .menu-items button")].find((b) => !b.hidden && b.offsetParent);
  (document.querySelector('#menu .menu-items button[aria-current="page"]') ?? first)?.focus();
}
export function closeMenu() {
  const relayout = PANEL_PAGES.includes(S.menuPage);
  S.menuOpen = false;
  S.menuPage = null;
  if (S.sheetPinned && !sheetIdle()) S.sheetPinned = false;
  if (relayout) H.layout();
  else H.render();
  $("menubtn").focus();
}
/** 点进去：p 见上面。 */
export function openPage(p) {
  // 「和她说话」那一页并进了右边那张「这一局」：别处要开它的，收起菜单、拉开那张笺
  if (p === "talk") {
    if (S.menuOpen || S.menuPage) closeMenu();
    // 复盘着（笺里是复盘那一页）：换回对话那一页
    if (S.review) return H.showPanel("talk");
    return H.toggleChat(true);
  }
  // 复盘也在那张笺里
  if (p === "review") {
    if (S.menuOpen || S.menuPage) closeMenu();
    return H.showPanel("review");
  }
  S.menuOpen = true;
  if (p === "new") {
    // 已经在新局页上（宽、中、窄窗口都是，新局页就在菜单底下）：点「新局」就是收起菜单、回到这一页刚进来的样子
    if (npOn()) {
      S.menuPage = null;
      closeMenu();
      return npHome();
    }
    S.menuPage = null;
    // 一局下完在复盘（自动进）、看着以前的局、换一手时，toggleSheet 不理，点「新局」什么都不出、菜单干开着：
    // 先回到这一局（不复盘了），再开新局页
    if (S.branch) backToReview(false);
    if (S.viewing) H.closeRecord(true);
    if (S.review) dropReview();
    if (!sheetShown()) {
      toggleSheet();
      // 五子棋一局下完回到新局页：新局页不是菜单里的一页，收起菜单看它（焦点在天元）
      if (npOn() && !S.menuPage) return closeMenu(), $("sheet-go").focus();
    } else H.render();
    return;
  }
  if (S.sheetPinned && !sheetIdle()) S.sheetPinned = false;
  const relayout = PANEL_PAGES.includes(p) || PANEL_PAGES.includes(S.menuPage);
  S.menuPage = p;
  if (p === "talk" || p === "old" || p === "review") document.querySelector(`#p-game .sub2 [data-sub="${p === "talk" ? "live" : p}"]`)?.click();
  else {
    S.prefs.tab = p;
    H.savePrefs();
    // 战绩的走势取棋录里最近的几局：进这一页时要一次
    if (p === "stats") H.send({ type: "records", offset: 0 });
  }
  if (relayout) H.layout();
  else H.render();
  // 焦点进那一页：第一个能点的（和她说话：输入框）；设置页左边的分组目录不算，焦点落在第一项设置上（目录往回按 Tab 就到）
  const side = $("side");
  const into = p === "talk" && !H.noModel() ? $("ask") : side.querySelector(".page:not([hidden]) :is(button, input, select, [tabindex='0']):not([hidden]):not(:disabled):not(.set-toc *)");
  into?.focus();
}
/** 退一层：页 → 菜单（和她说话、复盘直接回棋桌）；菜单 → 棋桌。回 true 表示接住了。 */
export function menuBack() {
  if (S.menuPage) {
    const panel = PANEL_PAGES.includes(S.menuPage);
    if (S.menuPage === "review" && S.review) exitReview();
    S.menuPage = null;
    if (panel || !S.menuOpen) return closeMenu(), true;
    H.render();
    focusMenu();
    return true;
  }
  if (pageNow() === "new") {
    if (sheetIdle()) return false;
    S.sheetPinned = false;
    H.render();
    if (S.menuOpen) focusMenu();
    else sheetBack();
    return true;
  }
  if (S.menuOpen) {
    closeMenu();
    return true;
  }
  return false;
}
/** 别处直接翻到侧边栏某一页（prefs.tab、sub 已经设好）：现在就是开菜单里那一页（复盘、棋谱本、调试那几处）。 */
export function showTabPage() {
  const t = S.prefs.tab;
  // 对局那一格（她的话、题跋笺……）在右边那张「这一局」里，不在菜单
  if (t === "game" && S.sub !== "old") {
    S.menuPage = null;
    S.menuOpen = false;
    S.chatOpen = true;
    return;
  }
  S.menuPage = t === "game" ? "old" : t;
  S.menuOpen = true;
}

/** 菜单里启蒙那一项的名字：棋盘那一块现在是哪一页（启蒙、残局、游历）。 */
function primerName() {
  return SHEET_MODE_NAME[H.which[S.kind]];
}

/**
 * 换到这几页时，页里各段淡入、往上浮一点（menu.css 的 #side[data-enter]）。只在真换了页时挂一下，同一页重画不播；
 * 播完（最晚 0.34 秒）收掉，免得以后重画出来的段又播一遍。窗口藏起来时直接收掉（直接是最后的样子）。
 */
const ENTER_PAGES = ["old", "stats", "bond", "ai", "settings"];
const ENTER_MS = 400;
/** @type {string | null} */
let pageWas = null;
/** @type {ReturnType<typeof setTimeout> | undefined} */
let enterT;
function endEnter() {
  clearTimeout(enterT);
  $("side").removeAttribute("data-enter");
}
function markEnter(/** @type {string | null} */ pg) {
  if (pg === pageWas) return;
  pageWas = pg;
  if (!pg || !ENTER_PAGES.includes(pg) || still()) return endEnter();
  $("side").setAttribute("data-enter", "");
  clearTimeout(enterT);
  enterT = setTimeout(endEnter, ENTER_MS);
}
if (typeof document !== "undefined")
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) endEnter();
  });

/** render() 里叫：蒙层、菜单、点进去的页、菜单里的勾。 */
export function renderMenu() {
  // 调试关掉时停在调试那一页：回到设置（同侧边栏以前的做法）
  if (S.menuPage === "debug" && !Q2.access.debug) S.menuPage = "settings";
  if (S.menuPage === "primer" && !H.primerOn()) S.menuPage = "talk";
  // 棋缘藏着（没有模型）：那一页只用来看棋谱本的一页；没在看就回棋录
  if (S.menuPage === "bond" && bondHidden() && !S.albumAt) {
    S.menuPage = "old";
    S.sub = "old";
  }
  const pg = pageNow();
  const show = S.menuOpen || !!pg;
  if (pg) H.card.dataset.page = pg;
  else delete H.card.dataset.page;
  markEnter(pg);
  H.card.toggleAttribute("data-menu", show);
  $("veil").hidden = !show;
  $("menu").hidden = !show;
  $("menubtn").setAttribute("aria-expanded", String(show));
  $("side").inert = !sidePageShown();
  for (const b of document.querySelectorAll("#menu [data-mk]")) {
    const on = b.dataset.mk === S.kind;
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", String(on));
  }
  // 玩法：这种棋有的几种（同新局笺）；现在的那个一笔朱墨
  const box = /** @type {HTMLElement} */ (document.querySelector("#menu .menu-modes"));
  const jOpen = !!H.JOURNEY[S.kind].data?.open;
  const modes = sheetModes(S.kind, { journeyOpen: jOpen, jieqi: canUse("jieqi") });
  // 指点是对弈里的开关，指点局亮「对弈」
  const cur = S.prefs.mode === "guide" ? "play" : S.prefs.mode;
  if (box.dataset.k !== `${S.kind}|${modes.join(",")}|${cur}`) {
    box.dataset.k = `${S.kind}|${modes.join(",")}|${cur}`;
    box.replaceChildren(
      ...modes.map((m) => {
        const b = document.createElement("button");
        b.type = "button";
        b.dataset.mm = m;
        b.textContent = H.MODE_NAME[m] ?? m;
        b.classList.toggle("on", m === cur);
        b.setAttribute("aria-pressed", String(m === cur));
        b.title = H.MODE_SAY[m] ?? "";
        return b;
      }),
    );
  }
  const started_ = !!H.alt().started;
  for (const b of document.querySelectorAll("#menu [data-go]")) {
    const g = b.dataset.go;
    if (g === "back") b.hidden = sheetIdle();
    // 下完了（或看着以前的局）才有复盘，下着时没有这一项
    if (g === "review") b.hidden = !S.review && !reviewable();
    if (g === "primer") b.hidden = !H.primerOn();
    if (g === "debug") b.hidden = !Q2.access.debug;
    if (g === "bond") b.hidden = bondHidden();
    if (pg && g === pg) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  }
  $("menu-primer-name").textContent = primerName();
  // 这一局下完了（或在复盘、看以前的局）：没有可以接着下的，第一项写「棋桌」（同菜单底下「Esc 回到棋桌」）
  $("menu-back-name").textContent = H.alt().started && !H.alt().over && !S.review && !S.viewing ? "续弈" : "棋桌";
  // 「新局」后面写下一局开的是什么（以前照抄上沿那一行，玩法换成残局、游历，这里还写「对弈 · 棋逢对手」；复盘时写成「左右键一步步走」）
  const nextMode = H.modeShown();
  $("menu-new-sub").textContent = nextMode === "play" || nextMode === "guide" ? H.playNow().modeLine() : H.MODE_NAME[nextMode];
  if (show) fitMenu();
}
/**
 * 菜单：从窗口上沿排到下沿，「棋枰」、换棋、玩法不动，下面那一列（接着下……设置）自己滚、没有滚动条
 * （菜单栏本身可以滚动但不显示滚动条，只有下方的内容（从接着下开始）滚。）
 * 下面那一列放不下时标 data-fit="1"：按键提示不写、行距收紧，多露几项；滚得动的那一头渐隐（markMenuScroll）。
 * 左上「枰」压着菜单左边时（窄窗口）菜单往右挪开它（三枚棋签菜单开着时藏起来，菜单里有大的）。
 */
let menuFitKey = "";
function fitMenu() {
  const m = $("menu");
  if (m.hidden || !m.getClientRects().length) return;
  const list = /** @type {HTMLElement} */ (m.querySelector(".menu-items"));
  const items = [...m.querySelectorAll("button")].filter((b) => !b.hidden).length;
  const key = `${innerWidth}x${innerHeight}|${H.card.dataset.layout}|${getComputedStyle(document.documentElement).fontSize}|${items}|${H.card.dataset.page ?? ""}|${/** @type {HTMLElement} */ (m.querySelector(".menu-modes")).dataset.k}`;
  if (key !== menuFitKey) {
    menuFitKey = key;
    m.style.left = "";
    const pin = $("menubtn").getBoundingClientRect();
    const r = m.getBoundingClientRect();
    if (r.left < pin.right + 6 && r.top < pin.bottom + 4) m.style.left = `${Math.ceil(pin.right + 12)}px`;
    m.dataset.fit = "0";
    if (list.scrollHeight > list.clientHeight + 1) m.dataset.fit = "1";
    // 量的时候窗口多大（页面测试等它跟上新的窗口大小再看）
    m.dataset.fitAt = `${innerWidth}x${innerHeight}`;
  }
  markInkEnd(list);
  markMenuScroll();
}
/**
 * 每一行底下那一笔朱：从这一行左边 1.4rem 写到这一行的右沿（菜单那一列的右沿，不伸到右边开着的页里），
 * 字写到哪（从这一行左沿量）决定墨足到哪；都是排版的 px，不算整体缩放。小字（「新局」后面那行）跟着下一局变，每次开菜单都量。
 * 一笔一笔分段画（menu/brush.js），当前那一行、悬停和键盘挑到的先画；平时 warmMenuInk 早画好了。
 * @param {HTMLElement} list
 */
function markInkEnd(list) {
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  let i = 0;
  for (const b of /** @type {NodeListOf<HTMLElement>} */ (list.querySelectorAll("button"))) {
    const seed = 17 + 31 * i++;
    if (b.hidden || !b.offsetWidth) continue;
    let end = 0;
    for (const c of b.children) {
      if (c instanceof HTMLElement && c.textContent) end = Math.max(end, c.offsetLeft + c.offsetWidth);
    }
    const em = parseFloat(getComputedStyle(b).fontSize) || rem;
    const w = Math.ceil(1.4 * rem + b.offsetWidth);
    inkPlan.set(b, { w, h: 2 * em, text: 1.4 * rem + end, seed });
  }
  for (const b of list.querySelectorAll("button")) if (b instanceof HTMLElement) inkOf(b, b.getAttribute("aria-current") === "page");
}
/** @type {WeakMap<HTMLElement, { w: number, h: number, text: number, seed: number }>} */
const inkPlan = new WeakMap();
/** 画这一行的那一笔（画过同样大小的不再画）；now：正要看见的先画。 @param {HTMLElement} b */
function inkOf(b, now = false) {
  const at = inkPlan.get(b);
  if (!at || b.hidden || !b.offsetWidth) return;
  // 屏幕像素比（stage.js 已经乘上整体缩放）：图按屏幕上真有多少像素画，不糊也不多画
  inkRow(b, { ...at, scale: devicePixelRatio || 1 }, now);
}
/** 菜单还没开过、窗口刚换了大小：闲着时先把每一行那一笔画好。菜单藏着量不出多宽，摆出来量一下就收（同一段里，画面上看不见）。 */
export function warmMenuInk() {
  const m = $("menu");
  if (!m.hidden) return;
  m.style.visibility = "hidden";
  m.hidden = false;
  // 「续弈 / 棋桌」「复盘」要有一局才出，也先备着
  const later = /** @type {HTMLElement[]} */ ([...m.querySelectorAll('[data-go="back"], [data-go="review"]')]).filter((b) => b.hidden);
  for (const b of later) b.hidden = false;
  markInkEnd(/** @type {HTMLElement} */ (m.querySelector(".menu-items")));
  for (const b of later) b.hidden = true;
  m.hidden = true;
  m.style.visibility = "";
}
for (const ev of ["pointerover", "focusin"]) {
  /** @type {HTMLElement} */ ($("menu").querySelector(".menu-items")).addEventListener(ev, (e) => {
    const b = e.target instanceof Element ? e.target.closest(".menu-items button") : null;
    if (b instanceof HTMLElement) inkOf(b, true);
  });
}
/** 下面那一列滚得动的那一头渐隐（没有滚动条，靠这个看出来还有）。 */
function markMenuScroll() {
  const list = /** @type {HTMLElement} */ ($("menu").querySelector(".menu-items"));
  list.toggleAttribute("data-more-below", list.scrollHeight - list.clientHeight - list.scrollTop > 4);
  list.toggleAttribute("data-more-above", list.scrollTop > 4);
}
/** @type {HTMLElement} */ ($("menu").querySelector(".menu-items")).addEventListener("scroll", markMenuScroll);
// 拖窗口时菜单开着：马上再收一次（不等 layout）
window.addEventListener("resize", () => fitMenu());
$("askoff").addEventListener("click", () => openPage("ai"));
$("menubtn").addEventListener("click", () => (S.menuOpen || pageNow() ? (pageNow() === "new" && sheetIdle() ? null : closeMenu()) : openMenu()));
$("veil").addEventListener("click", () => {
  // 笺开着（围棋、象棋的新局页）菜单是它的一列、点蒙层不收；五子棋空盘的新局页没有笺，点蒙层收菜单
  if (sheetIdle() && !npOn()) return;
  closeMenu();
});
$("menu").addEventListener("click", (e) => {
  const b = /** @type {HTMLElement} */ (e.target).closest("button");
  if (!b) return;
  if (b.dataset.mk) {
    H.pickKind(b.dataset.mk);
    return H.render();
  }
  if (b.dataset.mm) {
    // 她正问「会下吗」时在菜单里点「启蒙」：就是答「不会，你教我」（以前点了没反应，笺上还在问）
    if (H.asking() && b.dataset.mm === "primer") return H.answerAsk("teach");
    // 正下着时挑启蒙、残局、游历：和左边那一列一样，这一盘封着、直接过去，不算认负
    if (H.mustSettle() && ["primer", "puzzle", "journey"].includes(b.dataset.mm)) return H.goMode(b.dataset.mm);
    // 玩法：打开新局笺、挑上这一种（下着的时候改的是下一局）。别的页（棋录……）开着时换到新局这一页，不叠着
    S.menuPage = null;
    if (!sheetShown()) toggleSheet();
    document.querySelector(`#sheet [data-mode="${b.dataset.mm}"]`)?.click();
    return H.render();
  }
  const g = b.dataset.go;
  if (g === "back") return closeMenu();
  if (g) openPage(g);
});
// 上下键在菜单里挪（只挪看得见的按钮）
$("menu").addEventListener("keydown", (e) => {
  // 换棋那三枚（菜单开着时左上的棋签藏起来了，键盘在这里左右换，同左上棋签）
  const mk = /** @type {HTMLElement} */ (e.target).closest?.("[data-mk]");
  if (mk && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
    e.preventDefault();
    const list = [...$("menu").querySelectorAll("[data-mk]")];
    const k = (list.findIndex((x) => x.dataset.mk === S.prefs.game) + (e.key === "ArrowRight" ? 1 : list.length - 1)) % list.length;
    H.pickKind(list[k].dataset.mk, true);
    H.render();
    list[k].focus();
    return;
  }
  if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
  $("menu").dataset.keyed = "";
  const list = [...$("menu").querySelectorAll("button")].filter((b) => !b.hidden && b.offsetParent);
  const i = list.indexOf(/** @type {HTMLButtonElement} */ (document.activeElement));
  const j = (i + (e.key === "ArrowDown" ? 1 : -1) + list.length) % list.length;
  list[j]?.focus();
  e.preventDefault();
});
