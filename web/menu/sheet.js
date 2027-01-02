// @ts-check
// 新局笺（#sheet，docs/board-games-ui.md 方案乙）：笺开没开、执子和指点那两行、开始 / 收起 / 开新局（下着一盘时算认负或直接重开）、renderSheet。
// 从 main.js 拆出来的（S、H 见 web/page-state.js）。

import { H, S } from "../page-state.js";
import { SHEET_VARIANTS, canUse, firstBy, freshVariants, variantsFor, withSeen } from "../variants.js";
import { GAME } from "../games/index.js";
import { slipEdge } from "../board-edge.js";
import { PIECE_R, xqGeometry } from "../xq-geometry.js";
import { KIND_NAME, SIDE_NAME, rollNext, sheetLine, sheetModes, sheetRows, sideOf, withSide } from "../kinds.js";
import { motion } from "../motion.js";
import { WASH_MS, washBoard } from "../board-wash.js";
import { SLIDE_MS, armSlide, slideTarget } from "../board-slide.js";
import { dropInPlace } from "../feel-hand.js";
import { closeMenu } from "./index.js";
import { TIERS, limitOf, tierLabel, tierNote } from "../timing.js";
import { closeRows, initRows } from "./row.js";
import { hintSeen, markHint } from "../hints.js";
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
/** 开局你自己下了这么多手以内（点天元开局落的那一子不算），另开一局不算认负、直接清盘（三种棋一样）。 */
export const FREE_MOVES = 3;
/** 现在用的门槛：页面测试测「下着时认负另开」可以调成 0（test-hooks.js 的 __boardGamesFreeMoves）。 */
let freeMoves = FREE_MOVES;
export const setFreeMoves = (/** @type {number} */ n) => {
  freeMoves = n;
};
/** 这一盘还在开局（freeGame）：另开一局直接清盘，不进记录、不算输。 */
const earlyGame = () => H.mustSettle() && (H.alt().ownMoves?.() ?? Infinity) <= freeMoves;
/** 另开一局不用认负：隔了很久，或者还在开局。 */
const freeRestart = () => staleGame() || earlyGame();
function newOverPlaying() {
  S.sheetPinned = false;
  if (S.menuOpen || S.menuPage) closeMenu();
  else H.render();
  // 隔了很久、还在开局的那一盘作废（不进记录、不算输），清盘回到新局页
  if (freeRestart()) return backToNewPage();
  H.confirmAsk({
    say: "这一局还没下完，现在另开一局算你认负。",
    yes: "认负，另开一局",
    no: "接着下",
    from: $("act3"),
    onYes: () => {
      const id = S.recordId;
      const kind = S.kind;
      // 认负照常收尾：终局大字「负 · 认输」和印播完（被点掉、动效关也一样）再洗盘回新局页，不直接跳过去
      H.afterEnd(() => {
        if (S.kind !== kind || !H.alt().over || S.viewing || S.review || S.branch) return;
        H.heldRender(() => {
          // 认负的那一局照常收尾进了棋录；回到新局页挑下一盘，标题底下留一行「上一局认负了 · 看看」，点错了一步回得去
          S.npResigned = { kind, recordId: id };
          // 这一局不再是「刚下完的那一局」：棋录里点开它照以前的局看（openRecord 不当成回到这一盘）
          S.recordId = null;
          clearToNewPage();
        });
        focusNewPage();
      });
      H.resignNow();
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
  clearToNewPage();
  focusNewPage();
}
/** 洗掉旧局面、回到「还没开局」、重画（攒着重画时只记一笔）。 */
function clearToNewPage() {
  const m = motion();
  if (H.alt().moves > 0 && m !== "off") washBoard(WASH_MS[m]);
  H.alt().idle?.();
  H.render();
}
/** 回到新局页以后焦点在天元（重画过、笺露出来以后）。 */
function focusNewPage() {
  if (!H.asking()) $("sheet-go").focus({ preventScroll: true });
}

/**
 * 开了一局以后：Esc 菜单、蒙层都收起，回到棋桌；
 * 焦点到棋盘（启蒙的课表那一块是 #primer-list）。菜单收起本来就是直接藏（hidden），动效「少」「关」一样。
 */
function boardAfterStart() {
  leaveMenus();
  H.render();
  focusAfterStart();
}
/** 开局以后收起菜单、展开着的小单子，新局笺不再钉着（不重画）。 */
function leaveMenus() {
  closeRows();
  if (S.menuOpen || S.menuPage) {
    S.menuOpen = false;
    S.menuPage = null;
  }
  S.sheetPinned = false;
}
/** 开局以后焦点到棋盘（重画过以后才看得出课表露没露出来）。 */
function focusAfterStart() {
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
// 她先下时她的第一手照常从她那边来。猜先先揭晓：两颗子绕天元转、停成一上一下，停在你这边的是黑子（帅）就是猜中，字换成「猜中了 / 猜错了」，
// 黑子落回天元、另一颗淡掉，再开局（共约 1.5 秒）；揭晓时再点一下直接开局。这条路上不播开局的墨雾（天元落子就是开场）。
// 动效「少」：不转，淡到停的位置（约 1 秒）；「关」：直接开局。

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
/** 揭晓的几段（毫秒）：转多久、停稳后几时写字、黑子几时落回天元（落多久）、几时开局。 */
const GUESS_MS = { normal: { spin: 950, say: 980, land: 1060, landD: 260, end: 1480 }, less: { spin: 150, say: 150, land: 600, landD: 150, end: 1000 } };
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

/**
 * 猜先揭晓：天元上叠着的两颗（象棋帅、将）绕着天元转起来、越转越慢，停成一上一下；停在你这边（下）的是黑子 / 帅就是猜中，
 * 停稳了字写猜中没有，黑子 / 帅落回天元、另一颗淡掉，再开局。转的方向每次随机（看方向猜不出结果）。
 * 动效「少」：不转，两颗淡到停的位置，字马上写。都是平移和淡入淡出（俯视，不立起来）。
 */
function guess(/** @type {HTMLElement} */ go, /** @type {boolean} */ won, /** @type {"normal" | "less"} */ m) {
  const T = GUESS_MS[m];
  const xq = S.kind === "xiangqi";
  const r = parseFloat(getComputedStyle(go).getPropertyValue("--np-r")) || 16;
  const [sb, sw] = /** @type {HTMLElement[]} */ ([...go.querySelectorAll(".np-stone")]);
  go.dataset.reveal = won ? "you" : "her";
  // 起点是叠着时错开的那一点（sheet.css 的 .np-stone.b / .w），转的半径：五子棋、围棋 1.5 个子半径；象棋小一点，停下时挨不着卒、兵那一行
  const d0 = r * (xq ? 0.7 : 0.45);
  const R = r * (xq ? 1.15 : 1.5);
  // 黑子从左（π）出发，停在下（π/2，你这边）或上（3π/2，她那边）；顺转、倒转各取一种圈数，都是一圈多
  const ccw = Math.random() < 0.5;
  const delta = (won ? (ccw ? -2.5 : 3.5) : ccw ? -3.5 : 2.5) * Math.PI;
  const yb = won ? R : -R;
  const at = (/** @type {number} */ x, /** @type {number} */ y) => `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  const anims = /** @type {Animation[]} */ ([]);
  if (m === "normal") {
    const N = 36;
    for (const [el, a0] of /** @type {[HTMLElement, number][]} */ ([[sb, Math.PI], [sw, 0]])) {
      const frames = [];
      for (let i = 0; i <= N; i++) {
        const t = i / N;
        // 一出手最快、越转越慢；半径头三成时间里张开
        const p = 1 - Math.pow(1 - t, 3);
        const rr = d0 + (R - d0) * Math.sin(Math.min(1, t / 0.3) * (Math.PI / 2));
        const a = a0 + delta * p;
        frames.push({ transform: at(rr * Math.cos(a), rr * Math.sin(a)), offset: t });
      }
      anims.push(el.animate(frames, { duration: T.spin, fill: "both", easing: "linear" }));
    }
  } else
    for (const [el, y] of /** @type {[HTMLElement, number][]} */ ([[sb, yb], [sw, -yb]]))
      anims.push(el.animate([{ opacity: 1, transform: getComputedStyle(el).transform }, { opacity: 0.2, offset: 0.5 }, { opacity: 1, transform: at(0, y) }], { duration: T.spin, fill: "forwards" }));
  const [b, sub] = /** @type {HTMLElement[]} */ ([...$("np-hint").children]);
  const say = () => {
    b.textContent = won ? "猜中" : "猜错";
    sub.textContent = won ? (xq ? "你执红先走" : "你执黑先下") : xq ? "她执红先走" : "她执黑先下";
  };
  // 先走的那一色（黑子、帅）落回天元，另一颗淡掉
  const ease = "cubic-bezier(.2,.7,.2,1)";
  anims.push(sb.animate([{ transform: at(0, yb) }, { transform: "none" }], { delay: T.land, duration: T.landD, fill: "forwards", easing: ease }));
  anims.push(sw.animate([{ opacity: 1 }, { opacity: 0 }], { delay: T.land, duration: T.landD, fill: "forwards" }));
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    clearTimeout(t);
    clearTimeout(st);
    say();
    reveal = null;
    npBegin(() => {
      anims.forEach((a) => a.cancel());
      delete go.dataset.reveal;
    });
  };
  const st = setTimeout(say, T.say);
  const t = setTimeout(finish, T.end);
  reveal = { skip: finish };
}

/** 开局：右栏和天元的影子淡出，同时开这一局；五子棋你先下，第一子落在天元。after：影子立起来以后（收掉揭晓的动画）。 */
function npBegin(after = () => {}) {
  const m = motion();
  const kind = S.kind;
  // 五子棋你先下：第一子真的落在天元，影子里就不留那颗子（不然叠着两颗）
  const go = $("sheet-go");
  const youFirst = kind === "gomoku" && (go.dataset.side === "first" || go.dataset.reveal === "you");
  const place = m !== "off" ? leaveGhost(/** @type {"normal" | "less"} */ (m), youFirst) : undefined;
  after();
  if (markHint(S.prefs, "tengen")) H.savePrefs();
  // 右栏收了棋盘挪回正中：从现在的位置滑过去（web/board-slide.js），不跳
  if (m !== "off") armSlide(SLIDE_MS[/** @type {"normal" | "less"} */ (m)]);
  S.riteQuiet++;
  // 开局、收菜单、落第一子、右栏收了重排各要重画一次：攒成一次（先排后画），这一下的活少了，棋盘马上就滑
  try {
    H.heldRender(() => {
      H.startGame();
      leaveMenus();
      // 五子棋你先下：点天元就是落下第一子（读屏、键盘同这一下）
      const b = H.alt();
      if (kind === "gomoku" && b.started && !b.over && b.moves === 0 && b.youColor?.() === 1) {
        dropInPlace();
        b.placeAt?.(7, 7);
      }
      // 右栏收了：这里就重排（不等画完再排、再画一次）；滑在画完以后起（main.js 的 layout）
      if (syncNp(sheetShown() && !(S.menuPage && S.menuPage !== "new") && npOn())) H.layout();
    });
  } finally {
    S.riteQuiet--;
  }
  // 关键时刻的镜头（web/feel-cine.js）：开局这一下黑边压着、棋盘推近，跟着棋盘滑回正中退开；退开以后重摆一次（推近时量法跟着放大）
  const b = H.alt();
  if (b.started && !b.over) H.cine.open(m, () => H.layout());
  focusAfterStart();
  // 影子开局这一帧就对上棋盘挪到的地方（滑的那一截跟着 #stage 一起动，见 leaveGhost）
  place?.();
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
    const from = src[i].querySelector("canvas");
    const to = g.querySelector("canvas");
    if (from && to && from.width) to.getContext("2d")?.drawImage(from, 0, 0);
  });
  if (noStones) ghost.querySelectorAll(".np-stone").forEach((s) => s.remove());
  sheet.after(ghost);
  // 开局时棋盘挪回正中（不再给右栏让地方）：影子跟着棋盘挪，天元上的子还在天元上
  // 影子对上棋盘排好的正中（开局这一下、之后窗口变了由 ResizeObserver 再对）；滑的那一截由 web/board-slide.js 给它加一段动画跟着挪，
  // 不每帧量棋盘（滑的时候每帧量要重算一次样式）
  const before = $("board").getBoundingClientRect();
  const place = () => {
    const now = slideTarget() ?? $("board").getBoundingClientRect();
    const dx = now.left + now.width / 2 - (before.left + before.width / 2);
    const dy = now.top + now.height / 2 - (before.top + before.height / 2);
    if (now.width > 0) ghost.style.translate = `${Math.round(dx)}px ${Math.round(dy)}px`;
  };
  const ro = new ResizeObserver(place);
  ro.observe($("card"));
  const fade = ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: LEAVE_MS[m], easing: "ease-out", fill: "forwards" });
  const drop = () => {
    ro.disconnect();
    ghost.remove();
  };
  fade.finished.then(drop, drop);
  return place;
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
  // 新局页花样收在小单子里：小点挂在那一行的「换」上
  const sw = /** @type {HTMLElement} */ ($("variants").querySelector(".row-change"));
  const any = [...freshDots].some((k) => !$(`v-${k}`).hidden);
  sw.classList.toggle("fresh", any);
  sw.setAttribute("aria-label", any ? "换花样，有新的" : "换花样");
}

/** 新局页的右栏该不该在（np）跟 S.npOn 对上；变了回 true（要重排）。 */
function syncNp(/** @type {boolean} */ np) {
  if (np === S.npOn) return false;
  // 回到新局页（下完、认负另开、从残局游历回来）：右栏淡入，天元的子最后出来；第一次打开、换棋种不加。
  // 棋盘要给右栏让地方：从现在的位置滑过去（和开局时滑回正中是同一下，web/board-slide.js），天元的子等棋盘到了再出来
  // 换玩法时整块已经在淡出淡入（main.js 的 goMode，S.swapping）：不再叠这一下
  if (np && npLeftKind === S.kind && !S.swapping) {
    const sheet = $("sheet");
    const m = motion();
    const slide = m !== "off" && !!$("board").offsetWidth;
    if (slide) armSlide(SLIDE_MS[/** @type {"normal" | "less"} */ (m)]);
    sheet.setAttribute("data-enter", slide ? "slide" : "");
    clearTimeout(enterT);
    enterT = setTimeout(() => sheet.removeAttribute("data-enter"), slide ? 1100 : 700);
  }
  npLeftKind = np ? null : S.kind;
  S.npOn = np;
  return true;
}

export function renderSheet() {
  // 菜单里点进了别的页（棋录、棋缘、设置……）：只留那一页，新局笺先不出（免得在菜单里点了『棋录』再切换玩法或棋盘时，
  // 背景里能看到『新局』笺；换到一种还没开局的棋，sheetIdle 让笺出来，叠在棋录那一页后面）
  const shown = sheetShown() && !(S.menuPage && S.menuPage !== "new");
  const sheet = $("sheet");
  sheet.hidden = !shown;
  const np = shown && npOn();
  // 右边那一列要的地方（layout 里让出），进出时重排一次
  if (syncNp(np)) queueMicrotask(H.layout);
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
    $("sheet-go").title = H.mustSettle() ? (staleGame() ? "这一局隔了很久，直接重开（不算输）" : earlyGame() ? `开局 ${freeMoves} 手以内，直接重开（不算输）` : "这一局还没下完：现在另开一局算你认负") : "";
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
    row.textContent = gave.recordId ? "上一局认负 · " : "上一局认负";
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
  // 右栏摊开六行以上（围棋、象棋开了限时）放不下，行矮一点，免得压到底下的罐、盒
  sheet.toggleAttribute("data-dense", np && npRows() >= 6);
}

/** 新局页右栏摊开着的几行（路数那一行在标题底下，不算）。 */
const NP_ROWS = ["sheet-levels", "sheet-side", "sheet-limit", "sheet-coach", "variants", "sheet-hc", "sheet-xqhc", "jq-set"];
const npRows = () => NP_ROWS.filter((id) => !!document.getElementById(id)?.getClientRects().length).length;

/**
 * 新局页每一行中间「值」那一列（笺的样子里不出）：难度、限时写选着的那一档；
 * 花样写开着的几样，一样没开写「不开」。选项本身（单选、小签）的状态 renderSettings、renderLimit 已经摆好了。
 */
function paintRowVals() {
  for (const id of ["sheet-levels", "sheet-limit"]) {
    const row = $(id);
    const on = row.querySelector('.seg [aria-checked="true"]');
    /** @type {HTMLElement} */ (row.querySelector(".row-val")).textContent = on?.textContent ?? "";
  }
  // 揭棋、围棋 13 和 19 路没有「棋逢对手」：这一行写真用的那一档
  if (S.prefs.level === "adaptive" && ((S.kind === "xiangqi" && S.prefs.mode === "jieqi") || (S.kind === "go" && S.prefs.goSize !== 9)))
    /** @type {HTMLElement} */ ($("sheet-levels").querySelector(".row-val")).textContent = $("sheet-levels").querySelector('[data-level="normal"]')?.textContent ?? "";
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
  // 象棋：让子写谁让谁、让什么（「她让你单马」「你让她先」）；揭棋的规则花样：开了一样写名字，两样以上写「启用 N 项」
  const xk = S.prefs.xqHandicap ?? "none";
  const xv = /** @type {HTMLElement} */ ($("sheet-xqhc").querySelector(".row-val"));
  const xb = $("sheet-xqhc").querySelector('.hc [aria-checked="true"]');
  xv.textContent = xk === "none" ? "不让" : `${S.prefs.xqGiver === "you" ? "你让她" : "她让你"}${xk === "first" ? "先" : (xb?.textContent ?? "")}`;
  xv.classList.toggle("off", xk === "none");
  const jq = [.../** @type {NodeListOf<HTMLElement>} */ ($("jq-set").querySelectorAll(".chips button"))].filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.textContent);
  const jv = /** @type {HTMLElement} */ ($("jq-set").querySelector(".row-val"));
  // 开了一样写名字；两样以上写几项（中窗口一行放不下几个名字），名字挂在悬停上
  jv.textContent = !jq.length ? "不开" : jq.length === 1 ? String(jq[0]) : `启用 ${jq.length} 项`;
  if (jq.length > 1) jv.title = jq.join(" · ");
  else jv.removeAttribute("title");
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
    $("sheet-line").removeAttribute("data-gone");
    $("lbl-mode").textContent = "玩法";
    $("lbl-jq").textContent = "揭棋";
    return;
  }
  $("lbl-mode").textContent = "换玩法";
  // 不是对话框：它不盖别的东西
  sheet.setAttribute("role", "group");
  sheet.removeAttribute("aria-labelledby");
  sheet.setAttribute("aria-label", `新局 · ${KIND_NAME[S.kind]}`);
  // 标题底下一行：棋种名不显示（左列亮着哪种、棋盘长什么样已经说了；五子棋只有 15 路）；揭棋照写「揭棋」（玩法不同）。
  // 不显示的那一行位置留着（data-gone，看不见、读屏不念），下面几行不往上挪（右上壶、杯照这个版面摆）。
  // 围棋那一行藏着，路数在「围棋 · 9 路」那一行
  const xq = S.kind === "xiangqi";
  const jq = xq && S.prefs.mode === "jieqi";
  $("sheet-line").textContent = jq ? "揭棋" : xq ? KIND_NAME.xiangqi : sheetLine(S.kind, S.prefs, { first: null }).split(" · ").slice(0, 2).join(" · ");
  $("sheet-line").toggleAttribute("data-gone", !jq);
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
  // 底下不再写「你执黑先下」：右边「执子」一行亮着「执黑」，子也是黑的
  if (S.kind === "go" && eff === "first") text = ["点天元开局", "", "执黑，你先下"];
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
  // 从天元开过一局就知道悬着的子能点：只是执黑执白的不再写；赌注、让子、猜先讲的是这一盘的规矩，照写
  const xqK = xq ? (S.prefs.mode === "jieqi" ? "none" : (S.prefs.xqHandicap ?? "none")) : "none";
  const plain = !first && !hc && xqK === "none" && (side === "first" || side === "second");
  hint.hidden = plain && hintSeen(S.prefs, "tengen");
  const [b, sub] = /** @type {HTMLElement[]} */ ([...hint.children]);
  b.textContent = first ? `赌注：这一盘${first === "you" ? "你" : "她"}先下` : text[0];
  sub.textContent = first ? "点天元开局" : text[1];
  paintNpLit();
}

/** 天元（象棋河界正中）在棋盘画布上的哪一点（CSS 像素）：placeNewPage 摆的时候记下。 */
let npBoardAt = /** @type {[number, number] | null} */ (null);
/** 天元那两颗子里的小画布 → 它抄的是哪一张小图（同一张不重抄）。 */
const npFrom = new WeakMap();
/** 去掉天元上那颗子里的小画布（照 CSS 画）。 */
function bareStone(/** @type {HTMLElement} */ el) {
  el.removeAttribute("data-img");
  el.querySelector("canvas")?.remove();
}
/** 把小图抄到天元那颗子里的小画布上：画布抄画布都在显卡里走；转成图片地址要从显卡读回来，主线程得停下等它。 */
function inkStone(/** @type {HTMLElement} */ el, /** @type {HTMLCanvasElement} */ src, /** @type {number} */ side) {
  let cv = el.querySelector("canvas");
  if (!cv) el.append((cv = document.createElement("canvas")));
  const px = `${side.toFixed(2)}px`;
  if (cv.style.width !== px) cv.style.width = cv.style.height = px;
  if (npFrom.get(cv) === src) return;
  npFrom.set(cv, src);
  cv.width = src.width;
  cv.height = src.height;
  cv.getContext("2d")?.drawImage(src, 0, 0);
}
/**
 * 天元上悬着的子换成棋盘画好的一张小图，和盘上落着的子一个样：光照层开着、算过光时是按那一点的光算好的样子，
 * 光照层没开（或还没算过光）时是盘上的子不打光的样子。CSS 画的渐变只在棋盘还没摆过时用。
 * renderNewPage、placeNewPage 之后叫；光变了（main.js 的 onLight）再叫一次。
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
  // 开局那一下要用的子（天元上落下的那颗、猜先停下的那两点，黑白都要），闲着时按收起新局笺以后的光先算好
  if (on && c && !xq && a.stoneSpec)
    H.lighting.prefetch(
      () =>
        [1, 2].flatMap((col) =>
          [0, 1.5 * r, -1.5 * r].map((dy) => a.stoneSpec(col, /** @type {[number, number]} */ ([c[0], c[1] + dy]))).filter(Boolean),
        ),
      { tag: "np-stones", calm: false },
    );
  stones.forEach((el, i) => {
    let ls = null;
    if (on && c && r > 0 && getComputedStyle(el).display !== "none") {
      // 猜先时两颗左右错开（CSS 的 transform）：照错开以后那一点的光
      const t = getComputedStyle(el).transform;
      const dx = t && t !== "none" ? new DOMMatrixReadOnly(t).e : 0;
      const at = /** @type {[number, number]} */ ([c[0] + dx, c[1]]);
      // 黑子 / 帅是第一颗，白子 / 将是第二颗
      const lit = xq ? a.litKing?.(i, at) : a.litStone?.(i + 1, at);
      ls = lit ? { ...lit, how: "lit" } : null;
      if (!ls) {
        const rest = xq ? a.restKing?.(i) : a.restStone?.(i + 1);
        ls = rest ? { ...rest, how: "rest" } : null;
      }
    }
    if (!ls) return bareStone(el);
    el.setAttribute("data-img", ls.how);
    inkStone(el, ls.cv, (ls.side * r) / ls.r);
  });
}
$("sheet-modes").addEventListener("click", (e) => {
  // 新局页里「换玩法」点了就进（笺的样子里是选好、再按开始）；选好的那一下 main.js 里已经处理。
  // 程序转发的点击（菜单顶上挑的玩法）只是选好，不算
  if (e.isTrusted && S.npOn && /** @type {Element} */ (e.target).closest("[data-mode]")) sheetGo();
});

/**
 * 摆新局页：天元（棋盘正中）上的子、右栏。右栏在棋盘右边桌面上、上沿和棋盘齐、底在你那只罐上面。
 * g：棋盘在 #wrap 里的位置 { x, y, s }、窗口 { W, H }、纸签宽 tab、让给右栏的空隙 gap、右栏宽 w、右栏最低到哪 bottom
 */
export function placeNewPage(g) {
  if (!S.npOn) return;
  const sheet = $("sheet");
  // 点的地方：五子棋、围棋是天元，象棋是河界正中，都在画布正中。象棋那两枚子的半径照格距和 PIECE_R，和盘上的子一样大
  const xq = S.kind === "xiangqi" ? xqGeometry(g.s, slipEdge()) : null;
  const cy = g.s / 2;
  sheet.style.setProperty("--np-cx", `${Math.round(g.x + g.s / 2)}px`);
  sheet.style.setProperty("--np-cy", `${Math.round(g.y + cy)}px`);
  npBoardAt = [g.s / 2, cy];
  // 五子棋、围棋：子的半径照这种棋一格的宽（15 路约 0.031 个棋盘边长）
  const n = GAME[S.kind].board.size?.(S.prefs) ?? 15;
  const r = xq ? xq.step * PIECE_R : (g.s / (n + 1)) * 0.47;
  sheet.style.setProperty("--np-r", `${Math.round(r)}px`);
  // 象棋河上那两段字的字号按画布边长（约 1/12.8 格 × PIECE_R），不跟着子缩：矮的中窗口格距小、字照旧看得清
  if (xq) sheet.style.setProperty("--np-t", `${Math.round((g.s / 12.8) * PIECE_R)}px`);
  else sheet.style.removeProperty("--np-t");
  const col = /** @type {HTMLElement} */ (sheet.querySelector(".sheet-col"));
  const left = Math.round(g.x + g.s + g.gap);
  const top = Math.round(Math.max(8, g.y, g.top ?? 0));
  const width = Math.max(160, Math.min(g.w, g.W - left - g.tab - g.gap));
  const maxH = Math.max(120, g.bottom - top);
  col.style.left = `${left}px`;
  col.style.top = `${top}px`;
  col.style.width = `${width}px`;
  col.style.maxHeight = `${maxH}px`;
  paintNpLit();
}

