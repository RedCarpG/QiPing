// @ts-check
// 新局笺（#sheet，docs/board-games-ui.md 方案乙）：笺开没开、执子和指点那两行、开始 / 收起 / 开新局（下着一盘时算认负或直接重开）、renderSheet。
// 从 main.js 拆出来的（S、H 见 web/page-state.js）。

import { H, S } from "../page-state.js";
import { SHEET_VARIANTS, canUse, firstBy, freshVariants, variantsFor, withSeen } from "../variants.js";
import { GAME } from "../games/index.js";
import { boardTight, slipEdge } from "../board-edge.js";
import { PIECE_R, xqGeometry } from "../xq-geometry.js";
import { KIND_NAME, SIDE_NAME, rollNext, sheetLine, sheetModes, sheetRows, sideOf, withSide } from "../kinds.js";
import { motion } from "../motion.js";
import { WASH_MS, washBoard } from "../board-wash.js";
import { SLIDE_MS, armSlide } from "../board-slide.js";
import { dropInPlace } from "../feel-hand.js";
import { closeMenu } from "./index.js";
import { renderNoModel } from "./pages.js";
import { TIERS, limitOf, tierLabel, tierNote } from "../timing.js";
import { closeRows, initRows } from "./row.js";
import { backToReview } from "../review/branch.js";
import { dropReview } from "../review/index.js";

/** id 写死在 index.html 里的元素，一定在。 @param {string} id */
const $ = (id) => /** @type {HTMLElement} */ (document.getElementById(id));

// ── 棋签、新局笺（docs/board-games-ui.md 方案乙，U1）─────────────────────────────

/** 正下着一局（换签前要问）：五子棋你下过子了；围棋、象棋（含启蒙第十课那一盘）下过子了。看记录、复盘、换一手不算。 */
export function playingNow() {
  if (S.viewing || S.review || S.branch) return false;
  return H.alt().inProgress();
}

/** 棋盘那一块空着（这种棋还没开局，不在启蒙、残局、游历、记录、复盘里）：新局笺一直在。 */
export function sheetIdle() {
  if (S.viewing || S.review || S.branch || H.primerOn()) return false;
  return !H.alt().started;
}
export const sheetShown = () => sheetIdle() || (S.sheetPinned && !S.viewing && !S.review && !S.branch);

/** 有新局页的棋种（三种都有；揭棋是象棋的一种玩法，也在这一页）。 */
const NP_KINDS = ["gomoku", "go", "xiangqi"];
/**
 * 新局页（空盘落子）：棋盘空着（象棋摆着开局的子）的时候没有纸笺、不虚化，棋盘右边一列字，天元（象棋是河界正中）上的子点了就开局。
 * 第一次下围棋、象棋她问「会下吗」时右栏只有这一问。换玩法在上沿的玩法签上（menu 外面，main.js 的 renderModes）。
 */
export const npOn = () => NP_KINDS.includes(S.kind) && sheetIdle();
/** 盖在棋盘上的笺（虚化、藏摆件、藏对话）开着：新局页不算。 */
export const sheetCovers = () => sheetShown() && !npOn();
S.npOn = false;
initRows();

/** 启蒙、残局、游历里棋盘那一块现在是哪一种（笺上挑的还是它就只是收起，挑了别的才是「开始」）。 */
export function sideNow() {
  if (!H.sideMode()) return null;
  return H.which[S.kind];
}
/** 笺上的主按钮是「收起」（下着一盘，或者在启蒙、残局、游历里没挑别的玩法）还是「开始」。 */
const sheetCloses = () => playingNow() || (H.sideMode() && S.prefs.mode === sideNow());

/** 赌注「执后手」定了下一盘谁先（"you" / "her"，盖过执子），没有是 null。和三种棋开局时判的一样（让子局不算）。 */
function wagerFirst() {
  return firstBy(S.prefs.mode, GAME[S.kind].handicap(S.prefs));
}

/** 新局页上执子三个字（猜先替掉「随机」；字不带「先下」，谁先写在天元底下）。 */
const NP_SIDE = { random: "猜先", first: "执黑", second: "执白" };
const NP_SIDE_XQ = { random: "猜先", first: "执红", second: "执黑" };
/**
 * 新局笺「执子」那一行：随机 · 执先走的 · 执后走的，按棋种记（prefs.sides）。启蒙、残局、游历没有这一行；
 * 围棋让子局照让子（受让的执黑）、象棋让先照谁让谁，这一行点不了、底下一句说为什么。
 */
function renderSides() {
  const row = $("sheet-side");
  const pm = S.prefs.mode;
  row.hidden = H.asking() || !sheetRows(S.kind, H.modeShown()).side;
  if (row.hidden) return;
  const fixed = GAME[S.kind].handicapNote(S.prefs, pm);
  const first = wagerFirst();
  const cur = sideOf(S.prefs, S.kind);
  const np = npOn();
  for (const b of /** @type {NodeListOf<HTMLButtonElement>} */ (row.querySelectorAll("[data-side]"))) {
    b.textContent = np ? (S.kind === "xiangqi" ? NP_SIDE_XQ : NP_SIDE)[b.dataset.side] : SIDE_NAME[S.kind][b.dataset.side];
    H.setRadio(b, b.dataset.side === cur);
    b.disabled = !!fixed;
  }
  $("side-note").textContent = fixed || (first ? `赌注：这一盘${first === "you" ? "你" : "她"}先${GAME[S.kind].verb}。` : "");
}
for (const b of document.querySelectorAll("[data-side]"))
  b.addEventListener("click", () => {
    S.prefs = withSide(S.prefs, S.kind, /** @type {string} */ (b.dataset.side));
    H.savePrefs();
    H.render();
  });
/**
 * 新局笺「限时」那一行（执子下面）：不限时 · 短香 · 中香 · 长香，按棋种记（prefs.limit）；只限你每一手（一炷香），香尽判负，她不限时。
 * 对弈里出；她提过才有（棋缘 blitz）；围棋的秒数照新局页上挑的路数。
 */
function renderLimit() {
  const row = $("sheet-limit");
  row.hidden = H.asking() || sheetRows(S.kind, H.modeShown()).variants !== "all" || !canUse("blitz");
  if (row.hidden) return;
  const cur = limitOf(S.prefs, S.kind);
  const size = S.kind === "go" ? (S.prefs.goSize ?? 9) : 0;
  for (const b of /** @type {NodeListOf<HTMLButtonElement>} */ (row.querySelectorAll("[data-limit]"))) {
    const t = /** @type {import("../timing.js").Tier} */ (b.dataset.limit);
    b.textContent = tierLabel(S.kind, t, size);
    H.setRadio(b, t === cur);
  }
  $("limit-note").textContent = tierNote(S.kind, cur, size);
}
for (const b of document.querySelectorAll("[data-limit]"))
  b.addEventListener("click", () => {
    const t = /** @type {any} */ (b.dataset.limit);
    if (!TIERS.includes(t)) return;
    S.prefs = { ...S.prefs, limit: { ...(S.prefs.limit ?? {}), [S.kind]: t } };
    H.savePrefs();
    H.render();
  });
/**
 * 新局笺「指点」那一行：对弈里一个开关，和难度各管各的（难度管她下多强，指点管她帮不帮你）。
 * 只在对弈里有（启蒙、残局、游历、揭棋没有）；开着的那一局照指点局记。
 */
function renderCoach() {
  const row = $("sheet-coach");
  row.hidden = H.asking() || !sheetRows(S.kind, H.modeShown()).coach;
  if (row.hidden) return;
  // 内部照旧是玩法 guide（指点局）：开着 = prefs.mode "guide"，关着 = "play"
  const on = S.prefs.mode === "guide";
  for (const b of row.querySelectorAll("[data-coach]")) H.setRadio(b, (b.dataset.coach === "on") === on);
  $("coach-note").textContent = on ? "要提示、问为什么都行，下坏了她拦一下。指点局不算成绩。" : "";
  $("coach-sw").setAttribute("aria-checked", String(on));
}
$("coach-sw").addEventListener("click", () => {
  S.prefs.mode = S.prefs.mode === "guide" ? "play" : "guide";
  H.savePrefs();
  H.render();
});
for (const b of document.querySelectorAll("[data-coach]"))
  b.addEventListener("click", () => {
    S.prefs.mode = b.dataset.coach === "on" ? "guide" : "play";
    H.savePrefs();
    H.render();
  });

/**
 * 下着一盘时开新局：
 * 新局页的主按钮是「开新局」。这一盘最后一手（谁下的都算）离现在 STALE_MS 以上：直接重开，那一盘作废（不算输、不进记录）；
 * 不到：先问一句「现在开新局算你认输」（认输，开新局 · 接着下），认输照常收尾，接着开新的。
 * 最后一手的时间：这次开着窗时自己记（trackMove）；关了窗再开、Cirra 重开的，照封盘时存进去的 movedAt。
 */
const STALE_MS = 30 * 60 * 1000;
export const movedAt = {};
export const movedN = {};
export function trackMove() {
  if (S.viewing || S.review || S.branch) return;
  const n = H.alt().moves ?? 0;
  if (movedN[S.kind] === n) return;
  movedN[S.kind] = n;
  movedAt[S.kind] = Date.now();
}
/** 正下着的这一盘隔了很久（能直接重开）。 */
const staleGame = () => H.mustSettle() && Date.now() - (movedAt[S.kind] ?? Date.now()) >= STALE_MS;
function newOverPlaying() {
  S.sheetPinned = false;
  if (S.menuOpen || S.menuPage) closeMenu();
  else H.render();
  // 隔了很久的那一盘作废（不进记录），清盘回到新局页
  if (staleGame()) return backToNewPage();
  H.confirmAsk({
    say: "这一局还没下完，现在另开一局算你认负。",
    yes: "认负，另开一局",
    no: "接着下",
    from: $("act3"),
    onYes: () => {
      const id = S.recordId;
      H.resignNow();
      // 认负的那一局照常收尾进了棋录；回到新局页挑下一盘，标题底下留一行「上一局认负了 · 看看」，点错了一步回得去
      S.npResigned = { kind: S.kind, recordId: id };
      // 这一局不再是「刚下完的那一局」：棋录里点开它照以前的局看（openRecord 不当成回到这一盘）
      S.recordId = null;
      backToNewPage();
    },
  });
}

/**
 * 认负另开、清盘以后新局页上那一行「上一局认负了 · 看看」：哪种棋、那一局的记录 id（record-id 来之前是 null，只写字不给「看看」）。
 * 下一次开局（startGame）就收掉。
 */
S.npResigned = null;

/** 回到新局页（空盘）：盘上有子的旧局面先洗掉（照一张盖上去淡掉，board-wash.js），这种棋回到「还没开局」，焦点在天元。 */
function backToNewPage() {
  const m = motion();
  if (H.alt().moves > 0 && m !== "off") washBoard(WASH_MS[m]);
  H.alt().idle?.();
  H.render();
  if (!H.asking()) $("sheet-go").focus({ preventScroll: true });
}

/**
 * 开了一局以后：Esc 菜单、蒙层都收起，回到棋桌；
 * 焦点到棋盘（启蒙的课表那一块是 #primer-list）。菜单收起本来就是直接藏（hidden），动效「少」「关」一样。
 */
function boardAfterStart() {
  closeRows();
  if (S.menuOpen || S.menuPage) {
    S.menuOpen = false;
    S.menuPage = null;
  }
  S.sheetPinned = false;
  H.render();
  if (H.asking()) return;
  const list = $("primer-list");
  (list && !list.hidden && list.getClientRects().length ? list : $("board")).focus({ preventScroll: true });
}

/** 新局笺上的「开始」：下着的时候（从上沿打开的）是收起；下着对弈、指点时是「开新局」（newOverPlaying）。 */
export function sheetGo() {
  if (H.mustSettle()) return newOverPlaying();
  if (sheetCloses()) {
    S.sheetPinned = false;
    H.render();
    sheetBack();
    return;
  }
  if (S.npOn) return npStart();
  H.startGame();
  boardAfterStart();
  // 以前每天第一盘盘中浮一枚「请」（greetToday）；现在每开一局整窗墨雾里都有「请」（startGame 里播）
}

// ── 新局页开局那一下（docs/board-games/new-game-design.md §7、§11.1）──
// 点天元（象棋点河界）：右栏和天元上的子、字淡出（0.25 秒），同时开局——五子棋你先下时第一子就落在天元（落子本来的那一下），
// 她先下时她的第一手照常从她那边来。猜先先揭晓：两颗子抬一下，先走的那一色落下、另一颗淡掉，字换成「猜中了 / 猜错了」，停一下再开局；
// 揭晓时再点一下直接开局。这条路上不播开局的墨雾（天元落子就是开场）。动效「少」：不抬，淡进淡出；「关」：直接开局。

/** 新局页上你那只罐是哪一色（1 黑 2 白）：执白、围棋你让她（你执白）是白，别的（猜先、执黑、她让你）按执黑摆。 */
export function npYou() {
  const side = $("sheet-go").dataset.side;
  return side === "second" || side === "youw" ? 2 : 1;
}

/** 新局页收起来时是哪种棋（回来时还是它才淡入；换了棋种走换盘的淡出淡入）。 */
let npLeftKind = /** @type {string | null} */ (null);
/** 回新局页那一下的淡入播完、收掉 data-enter 的计时。 */
let enterT = 0;
/** 猜先揭晓在播：{ skip }（再点一下天元直接开局）。 */
let reveal = /** @type {{ skip: () => void } | null} */ (null);
/** 揭晓的几段时长（毫秒）：抬起、落下、停。 */
const GUESS_MS = { normal: [150, 250, 500], less: [0, 150, 400] };
/** 右栏、天元的影子淡出多久。 */
const LEAVE_MS = { normal: 250, less: 150 };

function npStart() {
  if (reveal) return reveal.skip();
  const go = $("sheet-go");
  const m = motion();
  if (go.dataset.side === "random") {
    const won = S.rng() < 0.5;
    rollNext(won);
    if (m !== "off") return guess(go, won, /** @type {"normal" | "less"} */ (m));
  }
  npBegin();
}

/** 猜先揭晓：先走的那一色（黑子 / 帅）落在天元，另一颗淡掉，字写猜中没有。 */
function guess(/** @type {HTMLElement} */ go, /** @type {boolean} */ won, /** @type {"normal" | "less"} */ m) {
  const [lift, land, hold] = GUESS_MS[m];
  const xq = S.kind === "xiangqi";
  const [b, sub] = /** @type {HTMLElement[]} */ ([...$("np-hint").children]);
  b.textContent = won ? "猜中了" : "猜错了";
  sub.textContent = won ? (xq ? "你执红先走" : "你执黑先下") : xq ? "她执红先走" : "她执黑先下";
  go.dataset.reveal = won ? "you" : "her";
  const [sb, sw] = /** @type {HTMLElement[]} */ ([...go.querySelectorAll(".np-stone")]);
  const r = parseFloat(getComputedStyle(go).getPropertyValue("--np-r")) || 16;
  const anims = [];
  const opt = (/** @type {number} */ delay, /** @type {number} */ dur) => ({ delay, duration: dur, fill: /** @type {const} */ ("forwards"), easing: "cubic-bezier(.2,.7,.2,1)" });
  if (lift) for (const s of [sb, sw]) anims.push(s.animate([{ translate: "0 0" }, { translate: `0 ${-r * 0.4}px` }], opt(0, lift)));
  // 先走的那一色（黑子、帅）落到正中，另一颗淡掉
  anims.push(sb.animate([{ translate: lift ? `0 ${-r * 0.4}px` : "0 0", transform: getComputedStyle(sb).transform }, { translate: "0 0", transform: "none" }], opt(lift, land)));
  anims.push(sw.animate([{ opacity: 1 }, { opacity: 0 }], opt(lift, land)));
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    clearTimeout(t);
    reveal = null;
    npBegin(() => {
      anims.forEach((a) => a.cancel());
      delete go.dataset.reveal;
    });
  };
  const t = setTimeout(finish, lift + land + hold);
  reveal = { skip: finish };
}

/** 开局：右栏和天元的影子淡出，同时开这一局；五子棋你先下，第一子落在天元。after：影子立起来以后（收掉揭晓的动画）。 */
function npBegin(after = () => {}) {
  const m = motion();
  const kind = S.kind;
  // 五子棋你先下：第一子真的落在天元，影子里就不留那颗子（不然叠着两颗）
  const go = $("sheet-go");
  const youFirst = kind === "gomoku" && (go.dataset.side === "first" || go.dataset.reveal === "you");
  const follow = m !== "off" ? leaveGhost(/** @type {"normal" | "less"} */ (m), youFirst) : undefined;
  after();
  // 右栏收了棋盘挪回正中：从现在的位置滑过去（web/board-slide.js），不跳
  if (m !== "off") armSlide(SLIDE_MS[/** @type {"normal" | "less"} */ (m)]);
  S.riteQuiet++;
  try {
    H.startGame();
  } finally {
    S.riteQuiet--;
  }
  boardAfterStart();
  // 影子开局这一帧就对上棋盘挪到的地方，往后每帧跟着
  follow?.();
  // 五子棋你先下：点天元就是落下第一子（读屏、键盘同这一下）
  const a = H.alt();
  if (kind === "gomoku" && a.started && !a.over && a.moves === 0 && a.youColor?.() === 1) {
    dropInPlace();
    a.placeAt?.(7, 7);
    H.render();
  }
}

/** 新局页的一份影子（右栏、天元上的子和字）盖在原处淡出，真的那一份已经收了（开局了）。 */
function leaveGhost(/** @type {"normal" | "less"} */ m, /** @type {boolean} */ noStones) {
  const sheet = $("sheet");
  if (!sheet.hasAttribute("data-np") || sheet.hidden) return;
  document.querySelectorAll(".np-ghost").forEach((g) => g.remove());
  const ghost = /** @type {HTMLElement} */ (sheet.cloneNode(true));
  ghost.classList.add("np-ghost");
  ghost.setAttribute("aria-hidden", "true");
  ghost.inert = true;
  ghost.removeAttribute("aria-live");
  for (const el of ghost.querySelectorAll("[id], [aria-live], [role=status]")) {
    el.removeAttribute("aria-live");
    if (el.getAttribute("role") === "status") el.removeAttribute("role");
  }
  // 揭晓那一下停在哪就从哪淡：抄下动画末了的样子
  const src = [...sheet.querySelectorAll(".np-stone")];
  [...ghost.querySelectorAll(".np-stone")].forEach((g, i) => {
    const cs = getComputedStyle(src[i]);
    Object.assign(/** @type {HTMLElement} */ (g).style, { opacity: cs.opacity, translate: cs.translate, transform: cs.transform, animation: "none" });
  });
  if (noStones) ghost.querySelectorAll(".np-stone").forEach((s) => s.remove());
  sheet.after(ghost);
  // 开局时棋盘挪回正中（不再给右栏让地方）：影子跟着棋盘挪，天元上的子还在天元上
  // 棋盘重排在开局后的 ResizeObserver 里（main.js 的 layout），之后还可能滑：影子在那之后、每一帧都对上它的正中，淡完为止
  const before = $("board").getBoundingClientRect();
  const place = () => {
    const now = $("board").getBoundingClientRect();
    const dx = now.left + now.width / 2 - (before.left + before.width / 2);
    const dy = now.top + now.height / 2 - (before.top + before.height / 2);
    if (now.width > 0) ghost.style.translate = `${Math.round(dx)}px ${Math.round(dy)}px`;
  };
  const ro = new ResizeObserver(place);
  ro.observe($("card"));
  const follow = () => {
    if (!ghost.isConnected) return;
    place();
    requestAnimationFrame(follow);
  };
  const fade = ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: LEAVE_MS[m], easing: "ease-out", fill: "forwards" });
  const drop = () => {
    ro.disconnect();
    ghost.remove();
  };
  fade.finished.then(drop, drop);
  return follow;
}

/**
 * 已经在新局页上又点了菜单「新局」：回到这一页刚进来的样子——展开着的「换」小单子收起、右栏滚回顶上、焦点回天元。
 * 挑好的难度、执子这些偏好不动（进这一页本来也不重置它们）。菜单由叫的人收。
 */
export function npHome() {
  closeRows();
  const col = /** @type {HTMLElement | null} */ (document.querySelector("#sheet[data-np] .sheet-col"));
  if (col) col.scrollTop = 0;
  if (!H.asking()) $("sheet-go").focus({ preventScroll: true });
}

/** 上沿「玩法 · 难度」：打开 / 收起新局笺。 */
export function toggleSheet() {
  // 刚下完的这一局自动进了复盘（或在复盘里换一手）：上沿照样回新局页，先收起复盘
  if (liveDoneReview()) {
    if (S.branch) backToReview(false);
    dropReview();
  }
  if (S.viewing || S.review || S.branch) return;
  if (sheetIdle()) return $("sheet-go").focus();
  // 下着时点「新局」「玩法 · 难度」：不盖笺，直接问认负；开了局、还没下过子的，一局下完了的，就回到空盘（新局页）
  if (NP_KINDS.includes(S.kind) && !H.primerOn() && !S.sheetPinned && H.alt().started) {
    if (!H.alt().over && H.mustSettle()) return newOverPlaying();
    return backToNewPage();
  }
  S.sheetPinned = !S.sheetPinned;
  H.render();
  // 启蒙、残局、游历里打开：焦点在现在这个玩法上（宽窗口新局页上没有玩法那一行，是菜单顶上那一枚）
  const curMode = () => [...document.querySelectorAll('#sheet [data-mode][aria-checked="true"]:not([hidden]), #menu [data-mm].on')].find((x) => x.offsetParent);
  if (S.sheetPinned) ((H.primerOn() ? curMode() : null) ?? $("sheet-go")).focus();
  else sheetBack();
}

/** 复盘着的是刚下完的这一局（三种棋的对弈、指点，不是棋录里点开的以前的局、不在启蒙残局游历里）：上沿「玩法 · 难度」点得动，点了回新局页。 */
export function liveDoneReview() {
  if (!(S.review || S.branch) || S.viewing || !NP_KINDS.includes(S.kind) || H.primerOn() || S.primerGame) return false;
  const a = H.alt();
  return !!(a.started && a.over);
}

/** 笺收起以后焦点回哪：启蒙、残局、游历里回亮着的那枚玩法签，别的回棋盘。 */
export function sheetBack() {
  const rail = /** @type {HTMLElement | null} */ (document.querySelector("#modes [data-rail].on"));
  if (H.primerOn() && rail?.offsetParent) rail.focus();
  else $("board").focus();
}

/**
 * 刚解锁的花样：这次打开新局笺时细则自动展开着（sheetPeek，不改「细则展开着」那个偏好）、
 * 那几个按钮带小点（freshDots）。笺收起、点了「收起细则」、点了那个按钮就没了；「看过了」当场存进偏好（seenNew），下次不再来。
 */
S.sheetPeek = false;
export const freshDots = new Set();
/** 花样各是什么（新局笺上那一排的悬停）。 */
function variantTip(k) {
  const what = {
    mirror: "镜子局：她整盘照你的习惯下，只在差不多好的几手里挑，不放水。",
    blitz: "限时：在「限时」那一行挑，你每一手点一炷香，香尽判负。",
    series: "三局两胜：先赢两盘的算赢这一场，和棋不算；让子局不算。",
    renju: "连珠禁手：黑方三三、四四、长连不能下（谁执黑都一样）。",
  }[k];
  // 连珠禁手指点局里也用（kinds.js 的 sheetRows），别的只在对弈里
  return `${what}${k === "renju" ? "" : "只在对弈里用，"}下一局起生效。`;
}
/** 「棋逢对手」是什么（新局笺上那一档的悬停）。 */
export const ADAPT_TIP = "棋逢对手：她照你最近几盘的下法调自己的力气，一局里不变。";
/** 对弈（不开指点）怎么下：挂在笺头那一行小字和「对弈」的悬停上。 */
function playTip(k) {
  return GAME[k].playTip;
}
function paintFresh() {
  for (const k of SHEET_VARIANTS) {
    const b = $(`v-${k}`);
    const on = freshDots.has(k);
    b.classList.toggle("fresh", on);
    // 不只靠小点：悬停、读屏都说「新」
    const name = b.textContent;
    // 悬停写这一样是什么（笺上不再每次摆一段说明）；新的时候前面加「新 · 快棋」
    b.title = on ? `新 · ${name}\n${variantTip(k)}` : variantTip(k);
    if (on) b.setAttribute("aria-label", `${name}，新`);
    else b.removeAttribute("aria-label");
  }
  // 宽、中窗口的新局页花样收在小单子里：小点挂在那一行的「换」上
  const sw = /** @type {HTMLElement} */ ($("variants").querySelector(".row-change"));
  const any = [...freshDots].some((k) => !$(`v-${k}`).hidden);
  sw.classList.toggle("fresh", any);
  sw.setAttribute("aria-label", any ? "换花样，有新的" : "换花样");
  // 窄窗口花样并在「更多」里：小点挂在「更多」的「换」上
  const ex = /** @type {HTMLElement} */ ($("sheet-extra").querySelector(".row-change"));
  ex.classList.toggle("fresh", any);
  ex.setAttribute("aria-label", any ? "换更多，有新的" : "换更多");
}

export function renderSheet() {
  // 菜单里点进了别的页（棋录、棋缘、设置……）：只留那一页，新局笺先不出（免得在菜单里点了『棋录』再切换玩法或棋盘时，
  // 背景里能看到『新局』笺；换到一种还没开局的棋，sheetIdle 让笺出来，叠在棋录那一页后面）
  const shown = sheetShown() && !(S.menuPage && S.menuPage !== "new");
  const sheet = $("sheet");
  sheet.hidden = !shown;
  const np = shown && npOn();
  if (np !== S.npOn) {
    // 回到新局页（下完、认负另开、从残局游历回来）：右栏淡入，天元的子最后出来；第一次打开、换棋种不加。
    // 棋盘要给右栏让地方：从现在的位置滑过去（和开局时滑回正中是同一下，web/board-slide.js），天元的子等棋盘到了再出来
    if (np && npLeftKind === S.kind) {
      const m = motion();
      const slide = m !== "off" && !!$("board").offsetWidth;
      if (slide) armSlide(SLIDE_MS[/** @type {"normal" | "less"} */ (m)]);
      sheet.setAttribute("data-enter", slide ? "slide" : "");
      clearTimeout(enterT);
      enterT = setTimeout(() => sheet.removeAttribute("data-enter"), slide ? 1100 : 700);
    }
    npLeftKind = np ? null : S.kind;
    S.npOn = np;
    // 右边那一列要的地方（layout 里让出），进出时重排一次
    queueMicrotask(H.layout);
  }
  sheet.toggleAttribute("data-np", np);
  $("wrap").toggleAttribute("data-sheet", shown && !np);
  // 新局笺开着：虚化的盘上不画窗影、树影（新局页不虚化）
  H.lighting.setCalm(shown && !np);
  if (!shown) {
    S.sheetPeek = false;
    freshDots.clear();
    paintFresh();
    return;
  }
  // 她还在问「会下吗」时笺上只有那一问，细则露不出来：等答了再算
  const fresh = H.asking() ? [] : freshVariants(S.prefs, S.kind);
  if (fresh.length) {
    if (!S.prefs.sheetMore) S.sheetPeek = true;
    for (const id of fresh) freshDots.add(id);
    S.prefs.seenNew = withSeen(S.prefs, fresh);
    H.savePrefs();
  }
  paintFresh();
  const playing = playingNow();
  const line = sheetLine(S.kind, S.prefs, { first: wagerFirst() });
  $("sheet-line").textContent = playing ? `下一局起 · ${line}` : line;
  sheet.setAttribute("aria-label", `新局 · ${KIND_NAME[S.kind]}`);
  // 细则（路数、让子、执红执黑、花样、长说明）：收着时只露玩法、难度、开始；小字后面带上开着的花样
  const more = !!S.prefs.sheetMore || S.sheetPeek;
  sheet.toggleAttribute("data-more", more);
  $("sheet-more").setAttribute("aria-expanded", String(more));
  $("sheet-more").textContent = more ? "收起细则" : "细则";
  const v = variantsFor(S.kind, S.prefs, { mode: S.prefs.mode, handicap: GAME[S.kind].handicap(S.prefs) });
  const on = [v.blitz && `限时 · ${tierLabel(S.kind, limitOf(S.prefs, S.kind), S.kind === "go" ? (S.prefs.goSize ?? 9) : 0)}`, v.series && "三局两胜", v.renju && "连珠禁手", v.mirror && "镜子局"].filter(Boolean);
  if (!more && on.length) $("sheet-line").textContent += ` · ${on.join(" · ")}`;
  $("sheet-x").hidden = sheetIdle();
  if (!np) {
    $("sheet-go").textContent = H.mustSettle() ? "另开一局" : sheetCloses() ? "收起" : "开始";
    $("sheet-go").title = H.mustSettle() ? (staleGame() ? "这一局隔了很久，直接重开（不算输）" : "这一局还没下完：现在另开一局算你认负") : "";
  }
  // 第一次下围棋、象棋：她问「会下吗」——答之前笺上只有这一问
  const ask = H.asking();
  $("sheet-ask").hidden = !ask;
  $("sheet-ask-q").textContent = `你会下${KIND_NAME[S.kind]}吗？`;
  for (const id of ["sheet-modes", "sheet-levels"]) $(id).hidden = ask;
  // 答之前笺上只有这一问（围棋的路数、让子、两段说明、花样以前还露着）
  if (ask) for (const id of ["go-set", "xq-set", "jq-set", "variants"]) $(id).hidden = true;
  /** @type {HTMLElement} */ (sheet.querySelector(".sheet-go")).hidden = ask;
  $("sheet-more").hidden = ask;
  sheet.toggleAttribute("data-ask", ask);
  renderNoModel();
  // 别的棋还封着一盘：笺上一行「五子棋那一局还封着 · 回去」
  const others = ["gomoku", "go", "xiangqi"].filter((k) => k !== S.kind && H.sealed[k]);
  const box = $("sheet-sealed");
  const gave = np && S.npResigned?.kind === S.kind ? S.npResigned : null;
  box.hidden = !others.length && !gave;
  box.replaceChildren();
  // 认负另开以后：一行很淡的「上一局认负了 · 看看」，点了进那一局的复盘（点错了「认负，另开一局」一步回得去）
  if (gave) {
    const row = document.createElement("span");
    row.className = "np-resigned";
    row.textContent = gave.recordId ? "上一局认负了 · " : "上一局认负了";
    if (gave.recordId) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "link";
      b.textContent = "看看";
      b.title = "进上一局的复盘";
      b.setAttribute("aria-label", "看看上一局（进复盘）");
      b.addEventListener("click", () => H.send({ type: "record", id: gave.recordId }));
      row.append(b);
    }
    box.append(row);
  }
  for (const k of others) {
    const row = document.createElement("span");
    row.textContent = `${KIND_NAME[k]}那一局还封着（第 ${H.sealed[k].turn} ${GAME[k].unit}）· `;
    const b = document.createElement("button");
    b.type = "button";
    b.className = "link";
    b.textContent = "回去";
    b.addEventListener("click", () => H.pickKind(k));
    row.append(b);
    box.append(row);
  }
  const jOpen = !!H.JOURNEY[S.kind].data?.open;
  const modes = sheetModes(S.kind, { journeyOpen: jOpen, jieqi: canUse("jieqi") });
  for (const b of sheet.querySelectorAll("[data-mode]")) {
    b.hidden = !modes.includes(/** @type {import("../kinds.js").SheetMode} */ (b.dataset.mode));
    b.title = b.dataset.mode === "play" ? playTip(S.kind) : "";
  }
  // 只放这种玩法要的几样（kinds.js 的 sheetRows）；renderSettings 先按棋种摆过，这里再收
  const md = H.modeShown();
  const rows = sheetRows(S.kind, md);
  const bare = !rows.level && !rows.side && !rows.goSet && !rows.xqHc && !rows.jq && !rows.variants;
  sheet.toggleAttribute("data-bare", bare && !ask);
  if (!ask) {
    $("sheet-levels").hidden = !rows.level;
    if (!rows.goSet) $("go-set").hidden = true;
    if (!rows.xqHc && !rows.jq) $("xq-set").hidden = true;
    if (!rows.jq) $("jq-set").hidden = true;
    if (!rows.variants) $("variants").hidden = true;
    else if (rows.variants === "renju") {
      for (const k of ["series", "mirror"]) $(`v-${k}`).hidden = true;
      $("variants").hidden = $("v-renju").hidden;
    }
  }
  $("sheet-more").hidden = ask || bare;
  // 笺头那一行小字打头写玩法（新局页上不再挑玩法，看这里知道开的是什么）
  if (!ask) {
    const head = bare ? `${H.MODE_NAME[md]} · ${KIND_NAME[S.kind]}` : md === "jieqi" ? null : md === "guide" ? "对弈 · 指点 · " : `${H.MODE_NAME[md]} · `;
    if (bare) $("sheet-line").textContent = playing ? `下一局起 · ${head}` : head;
    else if (head) $("sheet-line").textContent = playing ? $("sheet-line").textContent.replace(/^下一局起 · /, `下一局起 · ${head}`) : head + $("sheet-line").textContent;
  }
  $("sheet-line").title = !ask && md === "play" ? playTip(S.kind) : "";
  renderSides();
  renderLimit();
  renderCoach();
  paintRowVals();
  renderNewPage(np, sheet);
  const narrow = np && document.getElementById("card")?.dataset.layout === "narrow";
  foldMore(narrow);
  // 宽、中窗口：右栏摊开六行以上（围棋、象棋开了限时）放不下，行矮一点，免得压到底下的罐、盒
  sheet.toggleAttribute("data-dense", np && !narrow && npRows() >= 6);
  // 窄窗口：底下那一栏变高变矮了（让子局多一行小字、开了限时……），棋盘跟着重排
  if (narrow && Math.abs(colNeed() - needAt) > 2) queueMicrotask(H.layout);
  // 宽、中窗口：多了、少了一行，压不压到罐跟着变
  else if (np) veilCol();
}

/** 新局页右栏摊开着的几行（路数那一行在标题底下，不算）。 */
const NP_ROWS = ["sheet-levels", "sheet-side", "sheet-limit", "sheet-coach", "variants", "sheet-hc", "sheet-xqhc", "jq-set"];
const npRows = () => NP_ROWS.filter((id) => !!document.getElementById(id)?.getClientRects().length).length;

/** 窄窗口并进「更多」的几行：行的 id → 它原来在哪个外框里（外框藏着这一行也不出）。 */
const MORE_ROWS = /** @type {const} */ ([
  ["sheet-hc", "go-set"],
  ["sheet-xqhc", "xq-set"],
  ["sheet-limit", null],
  ["variants", null],
  ["jq-set", "xq-set"],
]);
/** 搬走的行原来的位置（一个空注释占着，搬回去插在它前面）。 */
const moreHome = new Map();

/**
 * 窄窗口（手机）新局页：限时、花样、让子并成一行「更多」——把那几行搬进「更多」的小单子，一段一样；
 * 不窄了、不在新局页了就搬回原处。行上写看得见的那几样现在是什么（「不限时 · 不开花样」）。
 * @param {boolean} on
 */
export function foldMore(on) {
  const extra = $("sheet-extra");
  const pop = /** @type {HTMLElement} */ (extra.querySelector(".more-pop"));
  const shownNow = (/** @type {string} */ id, /** @type {string | null} */ wrap) => !$(id).hidden && !(wrap && $(wrap).hidden);
  const parts = [];
  for (const [id, wrap] of MORE_ROWS) {
    const row = $(id);
    if (on) {
      if (!moreHome.has(id)) {
        const mark = document.createComment(id);
        row.before(mark);
        moreHome.set(id, mark);
      }
      if (row.parentElement !== pop) pop.append(row);
      const vis = shownNow(id, wrap);
      row.toggleAttribute("data-gone", !vis);
      if (vis) parts.push(moreVal(id, row));
    } else {
      const mark = moreHome.get(id);
      if (mark) {
        mark.before(row);
        mark.remove();
        moreHome.delete(id);
      }
      row.removeAttribute("data-gone");
    }
  }
  extra.hidden = !on || !parts.length;
  if (extra.hidden && extra.hasAttribute("data-open")) closeRows();
  /** @type {HTMLElement} */ (extra.querySelector(".row-val")).textContent = parts.join(" · ");
}

/** 「更多」那一行上这一样怎么写：关着的写「不限时」「不让子」「不开花样」，开着的写值（限时只写档，「限时中」）。 */
function moreVal(/** @type {string} */ id, /** @type {HTMLElement} */ row) {
  const val = /** @type {HTMLElement} */ (row.querySelector(".row-val"));
  const v = val.textContent ?? "";
  if (id === "sheet-limit") return v === "不限时" || !v ? "不限时" : `限时${v.split(" ")[0]}`;
  if (!val.classList.contains("off")) return v;
  return id === "sheet-hc" || id === "sheet-xqhc" ? "不让子" : "不开花样";
}

/**
 * 新局页每一行中间「值」那一列（宽、中窗口；窄窗口、笺的样子里不出）：难度、限时写选着的那一档；
 * 花样写开着的几样，一样没开写「不开」。选项本身（单选、小签）的状态 renderSettings、renderLimit 已经摆好了。
 */
function paintRowVals() {
  for (const id of ["sheet-levels", "sheet-limit"]) {
    const row = $(id);
    const on = row.querySelector('.seg [aria-checked="true"]');
    /** @type {HTMLElement} */ (row.querySelector(".row-val")).textContent = on?.textContent ?? "";
  }
  const vr = $("variants");
  const on = [.../** @type {NodeListOf<HTMLElement>} */ (vr.querySelectorAll(".chips button"))].filter((b) => !b.hidden && b.getAttribute("aria-pressed") === "true").map((b) => b.textContent);
  const val = /** @type {HTMLElement} */ (vr.querySelector(".row-val"));
  val.textContent = on.length ? on.join(" · ") : "不开";
  val.classList.toggle("off", !on.length);
  // 围棋：路数写成标题底下那一行（「围棋 · 9 路」）；让子写谁让谁几子
  const size = $("sheet-size").querySelector('.seg [aria-checked="true"]');
  /** @type {HTMLElement} */ ($("sheet-size").querySelector(".row-val")).textContent = `${KIND_NAME.go} · ${size?.textContent ?? ""}`;
  const hc = goHc();
  const hv = /** @type {HTMLElement} */ ($("sheet-hc").querySelector(".row-val"));
  hv.textContent = hc ? `${S.prefs.goGiver === "you" ? "你让她" : "她让你"} ${hc} 子` : "不让";
  hv.classList.toggle("off", !hc);
  // 象棋：让子写谁让谁、让什么（「她让你单马」「你让她先」）；揭棋的规则花样写开着的几样
  const xk = S.prefs.xqHandicap ?? "none";
  const xv = /** @type {HTMLElement} */ ($("sheet-xqhc").querySelector(".row-val"));
  const xb = $("sheet-xqhc").querySelector('.hc [aria-checked="true"]');
  xv.textContent = xk === "none" ? "不让" : `${S.prefs.xqGiver === "you" ? "你让她" : "她让你"}${xk === "first" ? "先" : (xb?.textContent ?? "")}`;
  xv.classList.toggle("off", xk === "none");
  const jq = [.../** @type {NodeListOf<HTMLElement>} */ ($("jq-set").querySelectorAll(".chips button"))].filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.textContent);
  const jv = /** @type {HTMLElement} */ ($("jq-set").querySelector(".row-val"));
  jv.textContent = jq.length ? jq.join(" · ") : "不开";
  jv.classList.toggle("off", !jq.length);
}
/**
 * 象棋新局页河界正中悬什么、底下写什么：猜先帅将叠着，执红一枚帅，执黑一枚淡帅（她的）；
 * 让先定了谁先走（受让的执黑先走）：先走的是你就一枚将，是她就一枚淡将。让马让车照执子，前面写让的什么。
 * @param {"you" | "her" | null} first 赌注定了谁先
 * @returns {[string, string[]]} [天元上的样子（data-side）, [大字, 小字, 读屏]]
 */
function xqCenter(first) {
  const p = S.prefs;
  const k = p.mode === "jieqi" ? "none" : (p.xqHandicap ?? "none");
  const give = p.xqGiver === "you" ? "你让她" : "她让你";
  if (k === "first") {
    const you = p.xqGiver !== "you";
    return you ? ["bfirst", [`${give}先`, "点河界，走第一步", `${give}先，你执黑先走`]] : ["bsecond", [`${give}先`, "点河界请她走", `${give}先，她执黑先走`]];
  }
  const side = first ? (first === "you" ? "first" : "second") : sideOf(p, "xiangqi");
  const base = {
    random: ["点河界猜先", "猜中你执红先走，猜错她先", "猜先，开局：猜中你执红先走，猜错她先"],
    first: ["点河界，走第一步", "", "执红，走第一步"],
    second: ["她执红先走", "点河界请她走", "执黑，请她先走"],
  }[side];
  if (k === "none") return [side, base];
  const what = `${give}${/** @type {HTMLElement | null} */ ($("sheet-xqhc").querySelector('.hc [aria-checked="true"]'))?.textContent ?? ""}`;
  return [side, [what, side === "random" ? base[0] : side === "first" ? base[0] : `${base[0]}，${base[1]}`, `${what}，${base[2]}`]];
}

/** 围棋这一盘让几子（0：不让；按路数夹过，同棋盘上摆的）。 */
function goHc() {
  const k = Number($("sheet-hc").querySelector('.hc [aria-checked="true"]')?.getAttribute("data-hc")) || 0;
  return k >= 2 ? k : 0;
}

/**
 * 新局页（五子棋）：标题底下一行、天元上的子和它底下的字、右栏里「换玩法」只留残局和游历。
 * 笺的样子里把这些还原（role、名字、开始按钮的字）。
 */
function renderNewPage(np, sheet) {
  const go = $("sheet-go");
  if (!np) {
    sheet.setAttribute("role", "dialog");
    sheet.setAttribute("aria-labelledby", "sheet-h");
    sheet.removeAttribute("aria-live");
    if (go.dataset.np) {
      delete go.dataset.np;
      delete go.dataset.side;
      delete go.dataset.kind;
      go.removeAttribute("aria-label");
      go.className = "chip ink big";
    }
    $("np-hint").hidden = true;
    $("lbl-mode").textContent = "玩法";
    $("lbl-jq").textContent = "揭棋";
    return;
  }
  $("lbl-mode").textContent = "换玩法";
  // 不是对话框：它不盖别的东西
  sheet.setAttribute("role", "group");
  sheet.removeAttribute("aria-labelledby");
  sheet.setAttribute("aria-label", `新局 · ${KIND_NAME[S.kind]}`);
  // 标题底下一行：五子棋「五子棋 · 15 路」；象棋只写「象棋」「揭棋」（执子、让子各有一行）
  const xq = S.kind === "xiangqi";
  $("sheet-line").textContent = xq ? (S.prefs.mode === "jieqi" ? "揭棋" : KIND_NAME.xiangqi) : sheetLine(S.kind, S.prefs, { first: null }).split(" · ").slice(0, 2).join(" · ");
  // 揭棋的规则开关在新局页上就是这一盘的「花样」
  $("lbl-jq").textContent = "花样";

  for (const b of sheet.querySelectorAll("#sheet-modes [data-mode]")) if (b.dataset.mode === "play" || b.dataset.mode === "guide") b.hidden = true;
  // 天元：一黑一白叠着（猜先）、一颗黑子（执黑）、一颗淡黑子（执白，是她的）。
  // 围棋让子局（盘上星位已经摆好黑子，白先下）：她让你，天元一圈朱环、请她先下；你让她，天元悬一颗你的白子
  const first = wagerFirst();
  const hc = S.kind === "go" ? goHc() : 0;
  const eff = hc ? (S.prefs.goGiver === "you" ? "youw" : "ring") : first === "you" ? "first" : first === "her" ? "second" : sideOf(S.prefs, S.kind);
  let text = {
    random: ["点天元猜先", "猜中你执黑先下，猜错她先", "猜先，开局：猜中你执黑先下，猜错她先"],
    first: ["点天元，落下第一子", "", "执黑，落下第一子"],
    second: ["她执黑先落", "点天元请她落子", "执白，请她先落"],
    ring: [`她让你 ${hc} 子`, "点天元，请她先下", `她让你 ${hc} 子，请她先下`],
    youw: [`你让她 ${hc} 子`, "点天元，落下第一子", `你让她 ${hc} 子，你执白先下`],
  }[eff];
  // 围棋：点天元只是开局，第一子你自己挑地方下（五子棋的第一子就落在天元）
  if (S.kind === "go" && eff === "first") text = ["点天元开局", "你执黑先下", "执黑，你先下"];
  if (S.kind === "go" && eff === "youw") text = [`你让她 ${hc} 子`, "点天元开局，你执白先下", `你让她 ${hc} 子，你执白先下`];
  let side = eff;
  if (xq) [side, text] = xqCenter(first);
  if (go.dataset.np !== "1") {
    go.dataset.np = "1";
    go.className = "np-center";
    go.replaceChildren(...["b", "w"].map((c) => Object.assign(document.createElement("i"), { className: `np-stone ${c}` })));
  }
  // 象棋：河界正中悬的是帅（红）、将（黑），不是棋子圆片
  go.dataset.kind = S.kind;
  const [sb, sw] = /** @type {HTMLElement[]} */ ([...go.children]);
  sb.textContent = xq ? "帅" : "";
  sw.textContent = xq ? "将" : "";
  go.dataset.side = side;
  go.setAttribute("aria-label", first ? `赌注：${first === "you" ? "你" : "她"}先下，${text[2]}` : text[2]);
  go.title = "";
  const hint = $("np-hint");
  hint.hidden = false;
  const [b, sub] = /** @type {HTMLElement[]} */ ([...hint.children]);
  b.textContent = first ? `赌注：这一盘${first === "you" ? "你" : "她"}先下` : text[0];
  sub.textContent = first ? "点天元开局" : text[1];
  paintNpLit();
}

/** 天元（象棋河界正中）在棋盘画布上的哪一点（CSS 像素）：placeNewPage 摆的时候记下。 */
let npBoardAt = /** @type {[number, number] | null} */ (null);
/** 光照层算好的小图 → 它的 data URL（同一张图不重复转）。 */
const litUrls = new WeakMap();
/**
 * 光照层开着：天元上悬着的子换成光照层按那一点的光算好的样子（和盘上落着的子一个样），CSS 画的渐变只在光照层没开、
 * 还没算过光时用。renderNewPage、placeNewPage 之后叫；光变了（main.js 的 onLight）再叫一次。
 */
export function paintNpLit() {
  const go = $("sheet-go");
  const stones = /** @type {HTMLElement[]} */ ([...go.querySelectorAll(".np-stone")]);
  if (!stones.length) return;
  const a = /** @type {any} */ (H.alt());
  const xq = S.kind === "xiangqi";
  const c = npBoardAt;
  const on = S.npOn && c && go.dataset.np === "1" && go.dataset.side !== "ring";
  const r = parseFloat(getComputedStyle(go).getPropertyValue("--np-r")) || 0;
  stones.forEach((el, i) => {
    let ls = null;
    if (on && c && r > 0 && getComputedStyle(el).display !== "none") {
      // 猜先时两颗左右错开（CSS 的 transform）：照错开以后那一点的光
      const t = getComputedStyle(el).transform;
      const dx = t && t !== "none" ? new DOMMatrixReadOnly(t).e : 0;
      const at = /** @type {[number, number]} */ ([c[0] + dx, c[1]]);
      // 黑子 / 帅是第一颗，白子 / 将是第二颗
      ls = xq ? a.litKing?.(i, at) : a.litStone?.(i + 1, at);
    }
    if (!ls) {
      el.removeAttribute("data-lit");
      el.style.removeProperty("--np-lit");
      el.style.removeProperty("--np-lit-size");
      return;
    }
    let url = litUrls.get(ls.cv);
    if (!url) litUrls.set(ls.cv, (url = ls.cv.toDataURL()));
    el.setAttribute("data-lit", "");
    el.style.setProperty("--np-lit", `url("${url}")`);
    el.style.setProperty("--np-lit-size", `${((ls.side * r) / ls.r).toFixed(2)}px`);
  });
}
$("sheet-modes").addEventListener("click", (e) => {
  // 新局页里「换玩法」点了就进（笺的样子里是选好、再按开始）；选好的那一下 main.js 里已经处理。
  // 程序转发的点击（菜单顶上挑的玩法）只是选好，不算
  if (e.isTrusted && S.npOn && /** @type {Element} */ (e.target).closest("[data-mode]")) sheetGo();
});

/**
 * 摆新局页：天元（棋盘正中）上的子、右栏。宽窗口右栏在棋盘右边桌面上、上沿和棋盘齐、底在你那只罐上面；窄窗口在棋盘下面。
 * g：棋盘在 #wrap 里的位置 { x, y, s }、窗口 { W, H }、纸签宽 tab、让给右栏的空隙 gap、右栏宽 w、宽窗口右栏最低到哪 bottom、
 * 宽窗口你那只罐（盒）的上沿 propTop、narrow
 */
/** 窄窗口新局页：棋盘下面那一栏整个摊开要多高（layout 照它让棋盘小一点，不滚、行不挤在一起）；不在新局页是 0。 */
export function npNeed() {
  needAt = colNeed();
  return needAt;
}
/** 栏里排着的那几样（不算浮着的小单子、悬停说明）最下沿到栏顶多高，加上栏的下边距。 */
const colNeed = () => {
  const col = /** @type {HTMLElement | null} */ (document.querySelector("#sheet[data-np] .sheet-col"));
  if (!S.npOn || !col) return 0;
  const top = col.getBoundingClientRect().top - col.scrollTop;
  let bottom = top;
  for (const el of col.querySelectorAll("h2, #sheet-sealed, #sheet-nomodel, #sheet-ask, #sheet-side, #sheet-coach, [data-row]")) {
    if (el.closest(".more-pop")) continue;
    const r = el.getBoundingClientRect();
    if (r.height) bottom = Math.max(bottom, r.bottom);
  }
  return Math.ceil(bottom - top + parseFloat(getComputedStyle(col).paddingBottom));
};
/** 上次 layout 照着让棋盘的那个高（npNeed 量的）。 */
let needAt = 0;

export function placeNewPage(g) {
  if (!S.npOn) return;
  foldMore(g.narrow);
  const sheet = $("sheet");
  // 点的地方：五子棋、围棋是天元，象棋是河界正中，都在画布正中；窄窗口象棋盘贴着上沿排（web/xq-geometry.js），
  // 河界照格距算。象棋那两枚子的半径照格距和 PIECE_R，和盘上的子一样大
  const tight = boardTight();
  const xq = S.kind === "xiangqi" ? xqGeometry(g.s, slipEdge(), tight) : null;
  const cy = xq && tight ? xq.y0 + 4.5 * xq.step : g.s / 2;
  sheet.style.setProperty("--np-cx", `${Math.round(g.x + g.s / 2)}px`);
  sheet.style.setProperty("--np-cy", `${Math.round(g.y + cy)}px`);
  npBoardAt = [g.s / 2, cy];
  // 五子棋、围棋：子的半径照这种棋一格的宽（15 路约 0.031 个棋盘边长）
  const n = GAME[S.kind].board.size?.(S.prefs) ?? 15;
  const r = xq ? xq.step * PIECE_R : (g.s / (n + 1)) * 0.47;
  sheet.style.setProperty("--np-r", `${Math.round(r)}px`);
  // 象棋河上那两段字的字号按画布边长（约 1/12.8 格 × PIECE_R），不跟着子缩：矮的中窗口格距小、字照旧看得清
  if (xq) sheet.style.setProperty("--np-t", `${Math.round(tight ? r : (g.s / 12.8) * PIECE_R)}px`);
  else sheet.style.removeProperty("--np-t");
  const col = /** @type {HTMLElement} */ (sheet.querySelector(".sheet-col"));
  let left;
  let top;
  let width;
  let maxH;
  if (g.narrow) {
    left = 8;
    top = Math.round(g.y + g.s + 6);
    width = Math.max(160, g.W - 16 - g.tab);
    maxH = Math.max(90, g.H - top - 8);
  } else {
    left = Math.round(g.x + g.s + g.gap);
    top = Math.round(Math.max(8, g.y, g.top ?? 0));
    width = Math.max(160, Math.min(g.w, g.W - left - g.tab - g.gap));
    maxH = Math.max(120, g.bottom - top);
  }
  col.style.left = `${left}px`;
  col.style.top = `${top}px`;
  col.style.width = `${width}px`;
  col.style.maxHeight = `${maxH}px`;
  propTopAt = g.narrow ? null : (g.propTop ?? null);
  veilCol();
  paintNpLit();
}

/** 宽、中窗口你那只罐（盒）的上沿（#wrap 里的 y）；窄窗口 null（罐从窗口边露进来，压不到栏）。 */
let propTopAt = /** @type {number | null} */ (null);
/** 最后一行压进罐（盒）不到这么多（px）算贴着，不垫纸：只是那条虚线碰到罐边，字压不到。 */
const VEIL_TOUCH = 8;
/**
 * 宽、中窗口右栏不滚，矮窗口放不下的那几行就排在你的罐（盒）上面，深色木纹上字看不清：
 * 这时栏底下从罐上沿起垫一层糊开的纸（.sheet-col[data-veil]），罐照旧在原处、开局照旧从原处走。
 */
function veilCol() {
  const col = /** @type {HTMLElement | null} */ (document.querySelector("#sheet[data-np] .sheet-col"));
  if (!col) return;
  const narrow = document.getElementById("card")?.dataset.layout === "narrow";
  const top = col.getBoundingClientRect().top - ($("wrap").getBoundingClientRect().top);
  const need = colNeed();
  const pad = parseFloat(getComputedStyle(col).paddingBottom);
  const at = propTopAt;
  const over = !S.npOn || narrow || at == null ? 0 : top + need - pad - at;
  col.toggleAttribute("data-veil", over > VEIL_TOUCH);
  if (at != null && over > VEIL_TOUCH) {
    col.style.setProperty("--np-veil-top", `${Math.round(at - top)}px`);
    col.style.setProperty("--np-veil-bottom", `${Math.round(need - pad)}px`);
  } else {
    col.style.removeProperty("--np-veil-top");
    col.style.removeProperty("--np-veil-bottom");
  }
}
