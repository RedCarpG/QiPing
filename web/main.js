// @ts-check
// 棋枰的页面。界面是「整窗一张棋桌」（0.58 起，docs/board-games-ui.md 按版本分节）：没有上沿和侧边栏，左上「枰」+ 五 · 围 · 象，
// Esc 出菜单（菜单里的页挪到蒙层右边，窄窗口整屏）；纸签按钮、棋罐棋盒；右沿「本局」是一张抽出来的纸，对话和复盘都在里面。
// 菜单里的页装在 #side 里（renderSide 画；名字是侧边栏时代留下的，0.58 前它是右边一栏，docs/code-map.md「界面名 → 代码名」）。鼠标、键盘（方向键 + 回车）都能下。
// 一局完了（或者看以前的一局）能复盘：棋盘标手数一步步看，转折点她讲，任一步「从这里接着下」接着下（指导，不算成绩）。
// 五子棋的一局在 gomoku-play.js、围棋（docs/go.md）在 go-play.js、象棋（docs/xiangqi.md）在 xiangqi-play.js：棋盘和「本局」顶上那一块
// 交给它们（alt() 是现在那一个，启蒙、残局、游历时是那一页）。复盘在 review/、菜单和新局笺在 menu/、测试钩子在 test-hooks.js，
// 它们和这里共用的状态在 page-state.js 的 S，要叫这里的函数走 H（这里一开头 host() 登记）；记录、「本局」的对话、和插件说话还是这里。
// 这个文件很大：先 Grep "── " 拿分区目录和行号（分区注释都是「// ── 名字 ──」），再分段读。
// 五子棋的画法 board-view.js（和残局、游历、复盘共用一张，这里建好传给 gomoku-play.js）、
// 她的话、记录、局势折线怎么画 side.js；这里把它们接起来，再和插件的 sidecar 那一半说话：每一手报落子和算好的数，
// 她说什么、记录、棋风笔记都在那边（页面只给数，你打的话是唯一的自由文字）。

import { SLIDE_ID, delaySlide, onSlideEnd, onSlidePlay, padMax, playSlide, prePad, slideEnd, slidePad, sliding } from "./board-slide.js";
import { SETTLE_MS, createPropGlide, planGlide, splitFar } from "./prop-glide.js";
import { createOpenProbe } from "./open-probe.js";
import { resumeAnalysis } from "./play/index.js";
import { createBoardView } from "./board-view.js";
import { finishPlays, full, motion, onMotion, play as playFx, setMotionPref, still } from "./motion.js";
import { LATE_MS, createEntrance, dayOf, shouldWait } from "./entrance.js";
import { setCoordsQuiet } from "./coord-label.js";
import { slipsAnim } from "./slips-anim.js";
import { boardReach, setSlipEdge, slipEdge, slipLine } from "./board-edge.js";
import { bindFinish, createFeel } from "./feel.js";
import { createLighting, edgesOf, isLighting, isSoftware, useLighting, yieldTask } from "./feel-lighting.js";
import { loadWoods } from "./feel-wood.js";
import { clearMaterial } from "./feel-material.js";
import { createOpening } from "./feel-open.js";
import { createBowlSwap, SWAP_MS } from "./bowl-swap.js";
import { createSteam } from "./tea-steam.js";
import { bowlSprite, boxSlots, leftPropBottom, leftPropSpan, litPainter, paintProps2d, propBox, propSprite, propsFor, propsKey, rightPropTop } from "./feel-props.js";
import { useBowls, useBoxes, useFeel, warmLayers } from "./feel-hand.js";
import { createSound, cue, useSound } from "./sound.js";
import { VOLUME_DEFAULT, cleanVolume, volumeIcon } from "./volume.js";
import { createAmbient } from "./ambient.js";
import { createMusic } from "./music.js";
import { pinSound } from "./feel-sound.js";
import { playEnd, sealStyleOf, warmEnd, playBossMark } from "./feel-end.js";
import { bandOf as skyBandOf, createLook } from "./cine-look.js";
import { createIdle } from "./ambient-idle.js";
import { CINE_ANIM, createCine } from "./feel-cine.js";
import { exportFull, exportWhere, NOT_SAVED, renameError, showFull } from "./bond-view.js";
import { Q2, canUse, limitNow, onQ2 } from "./variants.js";
import { fmt, limitOf, redAt, timeSeals } from "./timing.js";
import { incenseLabel, incenseSvg, incenseUpdate, warmIncense } from "./incense.js";
import { SIZE, fiveThrough } from "./gomoku-rules.js";
import { runSliced } from "./think.js";
import { cellsOf, colorAt, createGomoku } from "./gomoku-play.js";
import { DEEP, DeepReview } from "./deep-review.js";
import { GO_SIZES, createGo, levelNote } from "./go-play.js";
import { MAX_HANDICAP } from "./go-rules.js";
import { HANDICAP_NAMES, XQ_HANDICAPS, createXiangqi, xqLevelNote } from "./xiangqi-play.js";
import { createEngineClient, engineLabel } from "./xiangqi-pika.js";
import { createRapfiClient, rapfiLabel } from "./gomoku-rapfi.js";
import { createXqPrimer } from "./xiangqi-primer.js";
import { positionAt as xqPos } from "./xiangqi-review.js";
import { exportName as xqExportName, toPgn as xqPgn, toText as xqText } from "./xiangqi-export.js";
import { createGoPrimer } from "./go-primer.js";
import { runStep } from "./next-step.js";
import { hintNotes, measureFolds, setToc } from "./fold.js";
import { createGomokuPuzzle } from "./gomoku-puzzle.js";
import { createXiangqiPuzzle } from "./xiangqi-puzzle.js";
import { createGoPuzzle } from "./go-puzzle.js";
import { createGomokuJourney } from "./journey-view.js";
import { createXiangqiJourney } from "./xiangqi-journey-view.js";
import { createGoJourney } from "./go-journey-view.js";
import { skyOfRun } from "./journey/weather.js";
import { GAME, KINDS, gameEntry } from "./games/index.js";
import { createBoardSwap, createWarmup, STILL_OUT_MS, SWAP_OUT_MS } from "./board-loading.js";
import { copyOf, createStills } from "./board-stills.js";
import { KIND_NAME, createFader, kindOfKey, ruleVariants, sheetModes, sideOf, sideShort, switchPlan, withKind, withLevel } from "./kinds.js";
import { inkSvg, plateInkSvg } from "./ink.js";
import { colophon, endFacts, endHead } from "./end-card.js";
import { exportName as goExportName, toSgf } from "./go-export.js";
import { brushable, feedFollow, feedToEnd, modeText, richText, thinkingNode, whenText } from "./side.js";
import { S, host } from "./page-state.js";
import { backToReview, goTryFrom, tryFromHere, xqTryFrom } from "./review/branch.js";
import { contestLine, handEnd_, handModeLine, handStatus } from "./review/contest.js";
import { ADAPT_TIP, freshDots, liveDoneReview, movedAt, movedN, npOn, npYou, paintNpLit, placeNewPage, playingNow, renderSheet, sheetBack, sheetCovers, sheetGo, sheetIdle, sheetShown, toggleSheet, trackMove } from "./menu/sheet.js";
import { askSum, askingMove, dropReview, enterReview, exitReview, goReviewData, goReviewOf, nextPoint, onReviewHer, pointAt, prevPoint, reviewAsk, reviewTick, reviewable, setAt, xqReviewData, xqReviewOf } from "./review/index.js";
import { goLineAt, lineStep, lineSteppable, renderGoReview, renderReview, renderXqReview, setLineStep, shownLine, toggleOwn } from "./review/page.js";
import { PANEL_PAGES, closeMenu, menuBack, openMenu, openPage, pageNow, renderMenu, showTabPage, warmMenuInk } from "./menu/index.js";
import { closeRows } from "./menu/row.js";
import { TEMPER_NOTE, TEMPER_STAMP } from "./temper.js";
import { bondHidden, gomokuBest, modelNote, moodOf, paintBondTab, renderBondPage, renderDesk, renderSide, setNote } from "./menu/pages.js";
import { retryClick, retryFound, retryGiveUp, retryLive, setRetryHover } from "./review/retry.js";
import { installTestHooks, sceneApi } from "./test-hooks.js";
import { idleQuiet, setBusy as setIdleBusy } from "./idle-quiet.js";
import { quietFocus } from "./focus-quiet.js";
/** 入场时棋盘中心在窗口左起的几成（黄金分割）；挑了棋以后整桌往右滑回原位，滑多久（毫秒） */
const ENTRY_GOLD = 0.382;
const ENTRY_SLIDE_MS = 760;
/** 入场的月洞窗：圆心比棋盘中心往左几个棋盘、半径几个棋盘（css/base.css「入场」没量之前的默认照这两个数算）。 */
const GATE_SHIFT = 0.33;
const GATE_R = 0.974;
/** 入场时 #wrap 往左挪了多少（px，负数）；不在入场时是 0 */
let entryDx = 0;

const cirra = window.cirra;
/** id 写死在 index.html 里的元素，一定在。 @param {string} id */
const $ = (id) => /** @type {HTMLElement} */ (document.getElementById(id));
// 拆出去的复盘、菜单、新局笺、测试钩子要叫的（web/page-state.js 的 H）：函数直接给，常量给 getter（用到时才读）
host({
  get albumExported() {
    return albumExported;
  },
  get albumInscribing() {
    return albumInscribing;
  },
  get alt() {
    return alt;
  },
  get altCtx() {
    return altCtx;
  },
  answerAsk,
  ask,
  get asking() {
    return asking;
  },
  askPrimer,
  get card() {
    return card;
  },
  closeRecord,
  confirmAsk,
  get engine() {
    return engine;
  },
  get feel() {
    return feel;
  },
  get look() {
    return look;
  },
  get idle() {
    return idle;
  },
  get cine() {
    return cine;
  },
  get gameOf() {
    return gameOf;
  },
  get gm() {
    return gm;
  },
  get gmCtx() {
    return gmCtx;
  },
  get gmNow() {
    return gmNow;
  },
  get go() {
    return go;
  },
  get goNow() {
    return goNow;
  },
  get hasPrimer() {
    return hasPrimer;
  },
  idleSwitch,
  get JOURNEY() {
    return JOURNEY;
  },
  latestHer,
  layout,
  openPaper,
  get lighting() {
    return lighting;
  },
  get local() {
    return local;
  },
  markOverflow,
  get MODE_NAME() {
    return MODE_NAME;
  },
  get MODE_SAY() {
    return MODE_SAY;
  },
  modeShown,
  goMode: (/** @type {string} */ m) => goMode(m),
  get mustSettle() {
    return mustSettle;
  },
  get noModel() {
    return noModel;
  },
  pickKind,
  get playNow() {
    return playNow;
  },
  get playOf() {
    return playOf;
  },
  get pointer() {
    return pointer;
  },
  get pp() {
    return pp;
  },
  get PRESET() {
    return PRESET;
  },
  get primerCtx() {
    return primerCtx;
  },
  get primerOn() {
    return primerOn;
  },
  get rapfi() {
    return rapfi;
  },
  heldRender,
  render,
  renderBoard,
  renderExport,
  renderSettings,
  resignNow,
  afterEnd: (/** @type {() => void} */ fn) => {
    endThen = fn;
  },
  get REVIEW() {
    return REVIEW;
  },
  savePrefs,
  get sealed() {
    return sealed;
  },
  seeMove,
  get send() {
    return send;
  },
  setKind,
  setRadio,
  showPanel,
  get sideMode() {
    return sideMode;
  },
  get sound() {
    return sound;
  },
  startGame,
  toggleChat,
  get which() {
    return which;
  },
  writeIn,
  get xq() {
    return xq;
  },
  get xqNow() {
    return xqNow;
  },
  get xqp() {
    return xqp;
  },
});
const card = $("card");

const LEVEL_NAME = { easy: "陪你玩", normal: "认真下", hard: "不留手", adaptive: "棋逢对手" };
const PRESET = { 这步怎么样: "this-move", 我是不是要输了: "losing", 提示: "hint" };
const TALK_RULE = { chatty: "别的至少隔 2 手、15 秒", normal: "别的至少隔 4 手、30 秒", quiet: "别的至少隔 8 手、60 秒" };

const view = createBoardView(/** @type {HTMLCanvasElement} */ ($("board")), {
  size: SIZE,
  coords: true,
  stars: [
    [3, 3],
    [11, 3],
    [7, 7],
    [3, 11],
    [11, 11],
  ],
});
// 手感的效果层（web/feel.js）：棋盘上叠一张 #fx、#stage 里一张大字层 #big；一颤只动棋盘和 #fx
// 声音层（web/sound.js）：默认关；开了也要等第一次点、按键才建 AudioContext。跳到最后时还没响的不再补响
const sound = createSound();
useSound(sound);
// 光照层（web/feel-lighting.js）：#lit 盖住棋盘那一栏，桌子、盘、子的光在这里一次算好；一颤、景深跟着棋盘一起动。
// 没 WebGL、软件渲染时是「2d」：照老样子画，只有影子的方向跟着光（钟定白天夜里）。换模式（context 丢了）时重画一次
// 地址带 ?litsoft 时软件渲染也照算（只给截图、页面测试用：无头浏览器默认是 swiftshader；Cirra 打开时不带）
const lighting = createLighting({
  lit: $("lit"),
  board: $("board"),
  stage: $("stage"),
  wrap: $("wrap"),
  allowSoftware: typeof location !== "undefined" && new URLSearchParams(location.search).has("litsoft"),
  // ?litq=low：测试、截图用的低精度（阴影步数、接触影方向少，半分辨率算光），Cirra 里不带
  quality: typeof location !== "undefined" && new URLSearchParams(location.search).get("litq") === "low" ? "low" : "fine",
  onMode: () => {
    syncTableTone();
    layout();
  },
  // 动效「关」时换光不淡变、雷雨不闪
  motion,
  // 算过光以后记号那一层重画（坐标字按新的亮度挑深墨、浅墨）：只重画棋盘，盘面的 key 没变，不会再算光
  // 新局页天元上悬着的子也照新的光换一张
  onLight: () => {
    alt().refreshColors();
    paintNpLit();
  },
  // 闲时读回、预热：效果层在播、开局时棋盘在滑、镜头压着时让开（读回压在这几帧上，显卡正忙，主线程要等它）
  // 换棋种那一整段（到盖着的画面淡没）、预演另外两种棋时也让开
  busy: () => feel.busy() || sliding() || cine.live() || boardSwap.moving || !!dry,
  // 木纹贴图和偏好都到了才算第一遍光（openLight）
  hold: true,
  gap: () => pickFrame,
  // 新局页上：开局时棋盘往右挪多少（大小不变才算得准）
  nextX: () => (npTo && npTo.side === $("board").clientWidth ? npTo.dx : 0),
});
window.__boardGamesLighting = lighting;
/** 茶杯上的热气（web/tea-steam.js）：placeSlips 摆完桌面把杯交进去。 */
const steam = createSteam(/** @type {HTMLElement} */ ($("steam")));
// 页面测试：热气现在几只杯、动没动、画了几帧
window.__boardGamesSteam = () => steam.info();
// 截图、页面测试：桌上摆件现在摆在哪（#wrap 里的 CSS 像素，带外框 x0 y0 x1 y1、宽高 bw bh）
window.__boardGamesProps = () =>
  propsLast.map((p) => {
    const b = propBox(p);
    return { ...p, pieces: undefined, ...b, bw: b.x1 - b.x0, bh: b.y1 - b.y0 };
  });
useLighting(lighting);
/**
 * 光照层开着时桌面在哪一档光下（:root 的 data-lit-table，css/table.css 按它和主题给桌上的字换墨色）：黄昏过半起灯照着的桌子是暗的（"night"），
 * 之前是窗光（"day"）。光影关着、退回 2d 不标（照主题的颜色）。按光的那一档定，不读像素。
 */
function syncTableTone() {
  const sky = lighting.on() ? lighting.sky() : null;
  const tone = sky ? (sky.phase >= 0.5 ? "night" : "day") : null;
  const was = document.documentElement.dataset.litTable ?? null;
  if (tone) document.documentElement.dataset.litTable = tone;
  else delete document.documentElement.dataset.litTable;
  // 盘边的按钮刻不刻跟着这一档（litNight）：换了档重摆一次（开页时那一次不用，后面本来就要排）
  if (toneReady && was !== tone) queueMicrotask(() => render());
}
let toneReady = false;
syncTableTone();
toneReady = true;
lighting.onSky(syncTableTone);
// 「环境」环境声（web/ambient.js）：和光同一个来源（调试页指定的光和天气也跟着）；闪电亮起后雷声晚一点到
const ambient = createAmbient({
  sound,
  sky: () => lighting.liveSky(),
  place: () => lighting.place(),
  flashing: () => lighting.flashing(),
  // 游历里照那一层的天和时辰（lighting.journey），整点不敲更鼓
  journey: () => !!lighting.journeySky(),
  // 曲关着时只留雨声
  music: () => S.prefs.music === true,
  // 炭火噼啪一声，夜里的火光跟着亮一下
  onCrackle: () => lighting.crackle(),
});
lighting.onSky(() => ambient.sync());
lighting.onFlash(() => ambient.thunder());
lighting.onBird(() => ambient.chirp());
window.__boardGamesAmbient = ambient;
// 背景音乐「曲」（web/music.js）：默认关；跟光同一个时辰、跟棋盘上那一种棋换组，接在声音层的「底」上（打开菜单时压低）
const music = createMusic({
  sound,
  sky: () => lighting.liveSky(),
  game: () => S.prefs.game,
});
lighting.onSky(() => music.sync());
window.__boardGamesMusic = music;
/** 光照层开着时棋盘占这一栏的多少（四边露出桌子）。 */
const LIT_INSET = 0.93;
const feel = createFeel({ fx: $("fx"), big: $("big"), fly: $("fly"), shake: [$("board"), $("fx"), $("lit")], plate: [$("board"), $("lit")], onFinish: () => sound.skip() });
// 画面的电影感（web/cine-look.js、css/cine-look.css）：桌面、棋盘之上、字之下一层暗角；光影关着时灯火明暗、白天叶影慢慢动
const look = createLook({ card: $("card"), wrap: $("wrap"), after: $("stage") });
// 会自己动的东西有人在跟前才动（web/ambient-idle.js）：60 秒没操作、页面藏起来、窗口失焦就停——
// 这一层的灯火、叶影（CSS 看 data-still），茶的热气，光影层的浮尘、树影、火光
const idle = createIdle();
const markStill = (still) => {
  if (still) $("card").dataset.still = "";
  else delete $("card").dataset.still;
  steam.setStill(still);
  lighting.setStill(still);
};
markStill(idle.still());
idle.on(markStill);
// 关键时刻的镜头（web/feel-cine.js）：开局、终局那一下压黑边、推近、四周淡下去；平常什么都没有
const cine = createCine({ card: $("card"), wrap: $("wrap"), board: $("board") });
// 终局大字在播时点棋盘：这一下只用来跳过（不然下完以后点棋盘就是「再来一盘」，结果还没看清就没了）。
// 要在 bindFinish 之前挂：它会先把大字跳到最后
let endSkipAt = -1;
document.addEventListener(
  "pointerdown",
  (e) => {
    if (endFx?.live() && e.target instanceof Element && $("board").contains(e.target)) endSkipAt = e.timeStamp;
    // 大字还在播时你点了、按了（把它跳过）：你已经在动手了（比如点「再来一局」），不自动去复盘——
    // 不然这一下跳完大字就去复盘，棋盘往左一让，纸签挪了位置，这一下的 click 落空
    if (endFx?.live()) autoReviewArm = false;
  },
  true,
);
document.addEventListener(
  "keydown",
  () => {
    if (endFx?.live()) autoReviewArm = false;
  },
  true,
);
bindFinish(feel, { board: $("board") });
// 动画跳到最后（点一下、Esc、窗口藏起来）时，刚吃的那一颗也马上画进棋盒（不等 CAP_HOLD 的计时器）
{
  const finish0 = feel.finish;
  feel.finish = (...a) => {
    const r = finish0(...a);
    if (capHoldUntil) {
      capHoldUntil = 0;
      render();
    }
    return r;
  };
}
// 拿起和落下（web/feel-hand.js）：三种棋的 board-view 落子、悬停、选子都画在这一层上
useFeel(feel);
// 落子不卡：她在想时上沿那一行一明一暗（#status.thinking 的 breathe，走合成器、带不透明度），第一次要现编合成器的管线：闲着时先预热
warmLayers(() => [$("status")]);

/** 象棋引擎（X4）：装了 Pikafish 时分析、「最强」问插件，没装、出错用自带的。 */
const engine = createEngineClient((d) => send(d));
/** 五子棋引擎（docs/board-games/rapfi.md）：装了 Rapfi 时复盘的分析、争一手问插件，没装、出错用自带的；她落子、对局里的分析不用它。 */
const rapfi = createRapfiClient((d) => send(d));
/** 随机先手掷的那一下（页面测试用 window.__boardGamesRng 换成定的）。 */
S.rng = Math.random;
/**
 * 等你坐好：Cirra 替你开的那一盘（startGame 的 by 不是 "page"）
 * 轮到她先，她不马上想：等你在这个小窗里点一下、按个键（不管点在哪），再照 openPause 停一下落第一手。上沿写「她先走 · 点一下就开始」。
 * 你按「开始」「再来一局」开的（by = "page"）照旧不等。seatFrom：最近一次外面开局的时刻；inputAt：你最近一次点、按键的时刻。
 */
let seatFrom = -1;
let inputAt = -1;
/** 排着的「她的第一手」：need 是要不要等你坐好（外面开的那一盘），cb 是轮到她时再叫的。 */
let seatQueue = [];
const seated = () => inputAt > seatFrom;
/**
 * 开局的墨雾（web/feel-open.js）：每开一局（对弈、指点）整窗墨雾散开、中间浮出「请」（「再来一局」收了子的不播：relayed）。墨雾在播（动效「正常」）时她的第一手也等它散完；
 * 「少」那一版短，不等。点一下、按个键就收掉。
 */
const opening = createOpening({
  host: $("open-rite"),
  motion,
  dark: () => document.documentElement.dataset.theme === "dark",
  paper: () => getComputedStyle($("open-rite")).getPropertyValue("--paper"),
  glOk: (gl) => !isSoftware(gl),
});
/** 这一局要播墨雾（startGame 开局前先立起来：开局时她的第一手就排上，不等 play 开始） */
let ritePending = false;
// 开局时罐收走、棋盘滑到正中、罐再进来（web/bowl-swap.js、web/board-slide.js）：她的第一手也等这一整下
const riteHold = () => ritePending || opening.mode() === "mist" || sliding() || bowlSwap.busy();
// 空闲时的预热（落子的手、终局大字……）在开局这一下动着时往后挪（web/idle-quiet.js）
// 开窗还没停好时也不做：插在中间，入场要晚出来一截
setIdleBusy(() => booting || lighting.held() || opening.mode() === "mist" || sliding() || bowlSwap.busy() || boardSwap.moving || !!dry);
/** 排着的里面能走的走掉（坐好了、墨雾散了） */
function flushSeat() {
  if (!seatQueue.length || riteHold()) return;
  const go = seatQueue.filter((x) => !x.need || seated());
  if (!go.length) return;
  seatQueue = seatQueue.filter((x) => !go.includes(x));
  for (const x of go) x.cb();
  render();
}
// 棋盘滑完（或不用滑）：等着的第一手接着走，开局时压着的分析接着算
onSlideEnd(() => {
  openProbe.landed();
  propGlide.finish();
  flushSeat();
  resumeAnalysis();
});
/** 她要落第一手前问一句：要等（你还没坐好、墨雾还在）就排上、回 true；不用等回 false。 */
function waitSeat(need, cb) {
  if (!(need && !seated()) && !riteHold()) return false;
  seatQueue.push({ need, cb });
  render();
  return true;
}
/** 上沿第一格「谁走」那一截：等你坐好、等墨雾散时写什么（不在等回 null）。 */
function seatWaiting() {
  if (!seatQueue.length) return null;
  if (seatQueue.some((x) => x.need && !seated())) return "她先走 · 点一下就开始";
  return "她先走";
}
function takeSeat() {
  inputAt = performance.now();
  if (opening.live()) opening.finish();
  flushSeat();
}
for (const ev of ["pointerdown", "keydown"]) window.addEventListener(ev, takeSeat, true);
const altCtx = {
  // 全局停着没有（主线叫停、你按的）：围棋、象棋开新局时照它重设自己的 paused
  paused: () => S.paused,
  // 一段里好几处都要重画（落一手：分析到了、她开始想、落完）：攒着，最后画一次
  held: (/** @type {() => void} */ fn) => heldRender(fn),
  // 上沿写不写「暂停了」：只是菜单开着停的不写（菜单盖着，收起就接着下）
  pauseShown: () => pauseWhy() !== "menu",
  waitSeat,
  seatWaiting,
  engine,
  rng: () => S.rng(),
  canvas: $("board"),
  send: (d) => send(d),
  render: () => render(),
  // sep：记录里从第几手往后分隔（五子棋换一手从接着下的那一手起，围棋、象棋从头）
  feedStart: (text, sep = 0) => {
    S.feed = [{ kind: "mv", text }];
    S.lastSep = sep;
  },
  say: (text) => {
    tip = { text, until: Date.now() + 2500 };
    render();
    setTimeout(render, 2600);
  },
  prefs: () => S.prefs,
  tick: () => tickModeline(),
  busy: () => !!S.viewing || !!S.review,
  // 开局时棋盘在滑：她的分析先不算（算完一个局面要重画整页），滑完接着算
  analysisHeld: () => sliding(),
  ask: (text, preset, ply) => ask(text, preset, ply),
  adaptPlan: () => xqAdaptPlan,
  goAdaptPlan: () => goAdaptPlan,
  focusSlip: () => $("slip-back").focus({ preventScroll: true }),
  backToPrimer: () => backToPrimer(),
  backToReview: () => backToReview(),
  // 争一手「亲手下」（下面「亲手下」那一段）：下满了、分出胜负；停了以后上沿第一格写什么
  onHandEnd: (o) => handEnd_(o),
  handStatus: () => handStatus(),
};
const go = createGo(altCtx);
const xq = createXiangqi(altCtx);
/** 五子棋那一局（gomoku-play.js）：棋盘画布和残局、游历、复盘共用（view），其余和围棋、象棋一样。 */
const gmCtx = {
  ...altCtx,
  view,
  viewing: () => !!S.viewing,
  paused: () => S.paused,
  // 上沿写不写「暂停了」：只是菜单开着停的不写（菜单盖着，收起就接着下）
  pauseShown: () => pauseWhy() !== "menu",
  onBoard: () => S.kind === "gomoku",
  gomokuAdaptPlan: () => adaptPlan,
  floatAt: () => floatLocal(),
};
const gm = createGomoku(gmCtx);
/** 五子棋复盘里「从这里接着下」的那一盘：另起一份五子棋，和象棋、围棋一样。 */
S.gmBranch = null;
const gmNow = () => S.gmBranch ?? gm;
/** 象棋复盘里「从这里接着下」的那一盘：另起一份象棋（原来那一局不动，回到复盘、退出复盘都还是它）。 */
S.xqBranch = null;
const xqNow = () => S.xqBranch ?? xq;
/** 围棋复盘里「从这里接着下」的那一盘（G4）：另起一份围棋，和象棋一样。 */
S.goBranch = null;
const goNow = () => S.goBranch ?? go;
// 象棋启蒙（docs/primer.md）：玩法选「启蒙」时棋盘那一块交给它（课表、一课里的题）；第十课那一盘指点局交回 xq。
// 围棋、象棋两个启蒙页共用一个壳（web/primer/view-shell.js），都只拿 primerCtx；游历、残局也拿它（各自多带几样）
// 动效「关」（web/motion.js：设置里挑的，没挑过跟系统的「减少动态效果」）：直接画成最后的样子
const reducedMotion = still;
const primerCtx = {
  // 全局停着没有：游历进来时照它重设自己的 paused
  paused: () => S.paused,
  // 上沿写不写「暂停了」：只是菜单开着停的不写（菜单盖着，收起就接着下）
  pauseShown: () => pauseWhy() !== "menu",
  canvas: /** @type {HTMLCanvasElement} */ ($("board")),
  listBox: $("primer-list"),
  send: (d) => send(d),
  render: () => render(),
  prefs: () => S.prefs,
  startGame: () => startPrimerGame(),
  reduced: reducedMotion,
  // 不能反悔的事先问一句（游历的「放弃这一关」）
  confirm: (o) => confirmAsk({ ...o, from: document.activeElement }),
  // 开一课、考：侧边栏翻到「启蒙」页（题面、她的话在那里）
  showPage: () => {
    if (S.prefs.tab !== "primer") {
      S.prefs.tab = "primer";
      savePrefs();
    }
  },
};
const xqp = createXqPrimer(primerCtx);
// 象棋「游历」（docs/board-games/plan-done.md §9 R3）：和五子棋的一样，占启蒙那个位置（棋盘那一块 + 侧边栏那一页）
const xqj = createXiangqiJourney(primerCtx);
// 围棋启蒙（docs/primer.md §3）：同一套做法；第八课那一盘指点局交回 go
const gop = createGoPrimer(primerCtx);
// 围棋「游历」（docs/board-games/plan-done.md §9 R4）：和象棋的一样，占启蒙那个位置
const goj = createGoJourney(primerCtx);
// 五子棋「残局」（docs/board-games/plan-done.md §9 R1）：同一套做法，题和判法是 solvers/gomoku.js；画用五子棋的棋盘
const gzp = createGomokuPuzzle({ ...primerCtx, view, floatAt: () => floatLocal() });
// 象棋、围棋「残局」（杀法题、死活题）：共用壳 web/puzzle/view-shell.js，题和判法同各自的游历
const xqz = createXiangqiPuzzle(primerCtx);
const goz = createGoPuzzle(primerCtx);
// 五子棋「游历」（docs/board-games/journey-design.md §4、plan-done.md §9 R2）：同一个位置（棋盘那一块 + 侧边栏那一页），地图、选卡、一关都在 journey-view.js
const gzj = createGomokuJourney({ ...primerCtx, view, floatAt: () => floatLocal() });
/** 各棋启蒙那一格的几页：启蒙（五子棋没有）、残局、游历。 */
const PRACTICE = { go: gop, xiangqi: xqp };
const PUZZLE = { gomoku: gzp, go: goz, xiangqi: xqz };
const JOURNEY = { gomoku: gzj, go: goj, xiangqi: xqj };
const SIDE_PAGES = [xqp, xqz, xqj, gop, goz, goj, gzp, gzj];
/** 各棋那一格现在是哪一页：primer / puzzle / journey（startGame 时定的）。 */
/** @type {Record<string, string>} */
const which = Object.fromEntries(KINDS.map((k) => [k, GAME[k].practice]));
/** 那种棋启蒙那一格现在的那一页。 */
const prOf = (k) => (which[k] === "journey" ? JOURNEY[k] : which[k] === "puzzle" ? PUZZLE[k] : PRACTICE[k]);
const gz = () => prOf("gomoku");
/** 现在这种棋的启蒙、残局或者游历。 */
const pp = () => prOf(S.kind);
const hasPrimer = (k) => !!GAME[k];
/** 存着的玩法在这种棋里占启蒙那一格的话是哪一页（primer / puzzle / journey），不占（对弈、指点、揭棋，这种棋没有、还没开的）回 null。 */
function sidePage(k) {
  const m = S.prefs.mode;
  if (m === "puzzle") return PUZZLE[k] ? m : null;
  if (m === "primer") return PRACTICE[k] ? m : null;
  return m === "journey" && JOURNEY[k]?.data?.open ? m : null;
}
/** 开着启蒙（startGame 时定的）；第十课那一盘正在下（这时是 xq 在下）。 */
S.primerShown = false;
S.primerGame = false;
/** 第一次选象棋 / 围棋、没下过、没问过：她问「会下吗」（插件算的，primer 消息带来；每种棋一份）。 */
const primerNeed = { xiangqi: false, go: false };
/** 正在问（侧边栏「对局」页三个按钮）。 */
S.primerAsking = false;
/** 新局笺（docs/board-games-ui.md 方案乙）：下着的时候从上沿「玩法 · 难度」打开的（改下一局）；没在下的时候它一直在，不用这个。 */
S.sheetPinned = false;
/** 封着的局（docs/board-games-ui.md U2）：每种棋一份 { feed, lastSep, recordId, primerGame, turn }。那一局本身原样留在页面里（三种棋各自那一份）。 */
const sealed = { gomoku: null, go: null, xiangqi: null };
const primerOn = () => hasPrimer(S.kind) && S.primerShown && !S.primerGame;
/** 那种棋棋盘上下着的那一盘（换一手时是换一手的那一盘）。 */
const NOW = { gomoku: () => gmNow(), go: () => goNow(), xiangqi: () => xqNow() };
/** 棋盘上下着的那一盘（换一手时是换一手的那一盘）。 */
const playNow = () => NOW[S.kind]();
/** 棋盘那一块现在交给谁：启蒙、残局、游历时是那一页，不然是下着的那一盘。 */
const alt = () => (primerOn() ? pp() : playNow());
/** 记录里是哪种棋（旧存档里没写的都是五子棋）。 */
const gameOf = (rec) => rec?.meta?.game ?? "gomoku";

/** 换棋：页面上记一下（主题文件 go-theme.css 按 <html data-game> 换颜色），画布重读颜色。 */
function setKind(k) {
  if (S.kind === k) return;
  S.kind = k;
  document.documentElement.dataset.game = k;
}

/** 插件存的偏好（收没收起、哪一页、玩法、难度、棋风笔记进不进长期记忆）。 */
/** 「她和你」页（插件给的，没有数）。 */
S.bondData = null;
/** 手卷上刚走到的那一段正在落款、盖印：{ stage, t0 }；重画时接着播，播完清掉。 */
S.bondCeremony = null;
/**
 * 棋缘 Q3（docs/board-games/bond.md §3.4、§3.7、§3.8）：棋谱本的目录和她的提议（album）、正在看的那一页（albumAt：id，albumPage：插件给的）、
 * 导出的结果（id → 文件名 / false 没存成 / null 在存；整本是 "*"）、在写题记的那几页、刚收好的那一局；长期记忆、邀约的设置。
 */
S.album = { list: [], counts: {}, offer: null };
S.albumAt = null;
S.albumPage = null;
const albumExported = new Map();
const albumInscribing = new Set();
S.albumAdded = null;
let inviteView = null;
S.prefs = {
  collapsed: false,
  tab: "game",
  mode: "play",
  level: "adaptive",
  adaptOffered: false,
  adaptSeen: false,
  invite: "sometimes",
  game: "gomoku",
  goSize: 9,
  goHandicap: 0,
  goGiver: "her",
  goPlace: "auto",
  xqHandicap: "none",
  xqGiver: "her",
  xqCoords: "files",
  xqBar: true,
  xqStrong: false,
  afterTalk: true,
  textSize: "l",
};
/** 棋盘上现在是哪种棋（下完、没开始时跟着设置里的「下什么」）。 */
S.kind = "gomoku";
/** 上沿临时的一行（「这里没气，不能下」），过两秒半恢复。 */
let tip = null;
let talkLevel = "normal";
S.left = null;
S.modelAvailable = false;
/** 后台说了没有模型（left 那条的 available 是 false）。还没收到 left 时当作有（Cirra 里照旧）。 */
const noModel = () => S.leftKnown && !S.modelAvailable;
/** 单独运行（网页版、桌面版）：起不了外面的程序。 */
const alone = () => !engine.programs && !rapfi.programs;
/** 插件报过能不能说话没有（没报之前不说「她现在只说台词」，免得一打开先闪一下）。 */
S.leftKnown = false;
/**
 * 限时的这一手（没有是 null）：对弈里是这种棋这一局的钟（web/timing.js 的 timeSeals，看别的局、复盘时不出）；
 * 游历里是那一关的「每手几秒」（快手卡、限时的关主）。{ left, per（毫秒）, on（轮到你）, red（剩得少了）, text }。
 */
function incenseNow() {
  const v = timeSeals.view;
  if (v && v.kind === S.kind && !S.viewing && !S.review) return { left: v.left, per: v.per, on: v.you.on, red: v.you.red, text: v.you.text };
  const j = sideMode() ? journeyNow() : null;
  const c = j?.incense?.();
  if (!c || !(c.per > 0)) return null;
  return { left: c.left, per: c.per, on: !!c.on, red: !!c.on && c.left <= redAt({ left: c.left, per: c.per }), text: fmt(c.on ? c.left : c.per) };
}
/** 上一次摆的香盒（#wrap 里的坐标；placeSlips 摆，钟跳一下时照着改香）。 */
let incenseLast = null;
/**
 * 限时的局盘右边那一炷香（web/incense.js）：盒子是桌上的摆件（placeSlips 摆、光照层画），这里只改香烧到哪、火头、变朱。
 * 窄窗口、右边放不下香盒时照旧是一枚写秒数的小印（.tseal）。
 */
function renderTimeSeals() {
  const v = incenseNow();
  const box = $("tseals");
  box.hidden = !v;
  if (!v) return;
  const p = incenseLast;
  box.dataset.mode = p ? "incense" : "seal";
  box.setAttribute("aria-label", incenseLabel(v));
  if (p) {
    const b = propsBoard;
    box.style.left = `${Math.round(p.x - p.w / 2 - b.x)}px`;
    box.style.top = `${Math.round(p.y - p.h / 2 - b.y)}px`;
    const perSec = Math.round(v.per / 1000);
    const k = `${p.w}x${p.h}:${perSec}:${p.seed ?? 1}`;
    if (box.dataset.k !== k) {
      box.dataset.k = k;
      box.querySelector("svg.incense")?.remove();
      box.insertAdjacentHTML("beforeend", incenseSvg(p, perSec));
    }
    incenseUpdate(/** @type {SVGSVGElement} */ (box.querySelector("svg.incense")), p, v);
    return;
  }
  box.style.left = "";
  box.style.top = "";
  const el = /** @type {HTMLElement} */ (box.querySelector(".you"));
  el.classList.toggle("on", v.on);
  el.classList.toggle("low", v.red);
  el.children[1].textContent = v.text;
  placeTimeSeal(box);
}
/** 小印离窗口右沿至少留多少、离上沿那一行的字和窗口按钮多远。 */
const TSEAL_EDGE = 6;
const TSEAL_GAP = 12;
/** 挪到上沿那一行时，印的下沿可以压进棋盘画布上沿这么多（那一条是坐标字母上面的空边，不是盘面）。 */
const TSEAL_TOP_SLACK = 6;
/**
 * 写秒数的小印照 CSS 挂在棋盘右沿外、竖着居中。窗口偏高（棋盘按宽撑满）时棋盘右边那条桌面比印还窄，印就伸出窗口：
 * 这时挪到上沿那一行，状态（#mid）右边、窗口按钮左边，竖着和状态那一行居中，不压棋盘；那里也放不下（窗口按钮挤着）就贴着窗口右沿收回来。
 */
function placeTimeSeal(/** @type {HTMLElement} */ box) {
  delete box.dataset.at;
  const seal = /** @type {HTMLElement} */ (box.querySelector(".tseal")).getBoundingClientRect();
  const host = /** @type {HTMLElement | null} */ (box.offsetParent);
  if (!seal.width || !host) return;
  const wr = $("wrap").getBoundingClientRect();
  if (seal.right <= wr.right - TSEAL_EDGE) return;
  const at = host.getBoundingClientRect();
  const board = $("board").getBoundingClientRect();
  const mid = $("mid").getBoundingClientRect();
  const acts = /** @type {HTMLElement} */ (document.querySelector("#bar .acts")).getBoundingClientRect();
  const x0 = mid.right + TSEAL_GAP;
  const y0 = Math.max(wr.top + 2, mid.top + mid.height / 2 - seal.height / 2);
  const right = acts.width ? acts.left - TSEAL_GAP : wr.right - TSEAL_EDGE;
  let x = wr.right - TSEAL_EDGE - seal.width;
  let y = seal.top;
  if (mid.width && x0 + seal.width <= right && y0 + seal.height <= board.top + TSEAL_TOP_SLACK) {
    x = x0;
    y = y0;
  }
  box.dataset.at = "moved";
  box.style.left = `${Math.round(x - at.left)}px`;
  box.style.top = `${Math.round(y - at.top)}px`;
}
/** 快棋的表走一下：改上沿那一格。 */
function tickModeline() {
  renderTimeSeals();
  $("modeline").textContent = modeLine();
}
/** 五子棋「跟着你」：插件推来的下一局用哪一级 { rung, probe, guide }（gomoku-play.js 开局时要）。 */
let adaptPlan = null;
/** 象棋那一份（xiangqi-play.js 开局时要）。 */
let xqAdaptPlan = null;
/** 围棋 9 路「棋逢对手」：插件推来的下一局用哪一级（和象棋那份一样）。 */
let goAdaptPlan = null;
/** 设置页里「跟着你」那一点亮过了（老玩家，§4.6）。 */
let offerShown = false;
S.paused = false;
/** 光标在窗口里的位置（桌面上才有；子一直拿在手上，见 floatLocal）。 */
let floatClient = null;
/**
 * 右边「本局」那张纸开着没有（左边「对话」是 S.chatOpen）。纸里下着时是记谱，有复盘（S.review）时复盘那一页压在上面。
 * 窄窗口两张纸都在棋盘下面，一次只开一张：lastPaper 记后开的是哪张。
 */
S.ledgerOpen = false;
S.lastPaper = "chat";
/** 下完一局、大字和印播完以后自动去复盘（autoReview）：这一局还没去过时为真。 */
let autoReviewArm = false;
/** 开了几局（startGame 一次加一）：自动去复盘等的那一下看它，等的时候开了新局就不去。 */
let startSeq = 0;
let stats = null;
/** 出师了（插件说的）：上沿玩法那一行旁边一个「换成对弈」，下一局开始就不显示。 */
let graduated = false;
/** 水平突变（docs/adaptive-level.md §6.1）：手动选档的，这局完了她提议换成哪一档（{ game, level }）；下一局开始就收起来。 */
let shiftOffer = null;
/** 这一局的记录（侧边栏「对局」页）。 */
S.feed = [];
S.lastSep = 0;
S.recordId = null;
/** 侧边栏「对局」页上面：这一局 / 以前的。 */
S.sub = "live";
S.records = { rows: [], total: 0 };
/** 攒着的胜负（插件推来的那份，战绩页用）。 */
S.stats = null;
/** 正在看的以前的那一局（棋盘换成它的终局）。 */
S.viewing = null;
/** 「看那一手」：看记录时棋盘停在第几步（围棋用；五子棋、象棋进复盘）；等着记录回来再跳的那一手（{ recordId, turn }）。 */
let seeAt = null;
let seeWant = null;
let localAsk = 0;
/** 正在复盘的那一局（见下面「复盘」）。 */
S.review = null;
/** 复盘里「从这里接着下」接着下的：{ from, back（回去的复盘）, viewing, xq | go | gomoku: true }；五子棋还带 feed、lastSep（回去时摆回原来那一局的记录）。 */
S.branch = null;
/** 象棋导出棋谱（对局记录里那个按钮）：{ id, text, pgn, saved（插件存好的文件名）, copied（刚复制的是哪一种）}。 */
let xqExport = null;
/** 围棋导出棋谱（G4）：{ id, sgf, saved（插件存好的文件名）, copied }。 */
let goExport = null;
/** 她提议改让子（docs/xiangqi.md §1.4、docs/go.md §1.5）：{ game, handicap, giver, dir }；点了才改，下一局开始就收。 */
let hcOffer = null;

/** 刚下完的那一局（「E4」终局大字）：对弈、指点的 game-end 发出去那一刻记下，下一次 renderSeal 起大字时用掉。 */
let endFresh = null;
/** 一盘下完的收尾：game-end 发出去那一刻记下的那一盘（+ 用了多久、几点下完）；题跋笺、落款看它。开新局清掉。 */
let endCard = null;
/** 上一次摆的桌上摆件（#wrap 里的坐标；placeSeal 挪印时要躲开左上那只罐）。 */
let propsLast = [];
/** 印挪到左边、落款放不下（placeSeal 定，renderEndCard 照着藏落款）；落款上一次量的高。 */
let colophonSqueezed = false;
let colophonH = 0;
/** 每种棋这一盘几点开的（game-start 发出去那一刻；题跋笺上的「几分钟」）。 */
const startedAt = {};
/** 正在播的终局大字（web/feel-end.js，feel.play 的句柄）。 */
let endFx = null;
/**
 * 调试页「播一遍」摆的那一盘：摆局面、走那一步、终局都走真的那一套
 * （__boardGamesSetup、Try、End），页面照常发 game-start、move、ply、confirm、game-end……插件收到就让她评一句（talk，Cirra 那边「在想」）、
 * 记对局、报事迹、动棋缘。播一遍只是看动画：这一盘的对局消息不发给插件（页面自己的题跋笺、终局大字照常，下面 send 里先记再拦）。
 * 摆的时候记下 startSeq（摆局面里 startGame 加一）；你自己再开一局（startSeq 又变了）就不拦了。
 */
let rehearsalSeq = -1;
const rehearsing = () => rehearsalSeq === startSeq;
/**
 * 播一遍以前就是真开一局（startGame 还把另一种棋停掉），你正下着的那一盘没了。
 * 现在：播之前把三种棋各自那一盘冻住（freezeOf，和封盘、关窗再开同一份），连同偏好、这一局的话、封着的、右边那张笺；
 * 摆一盘只给画面用的、播完（效果层、终局大字都停了以后再停 REPLAY_HOLD）照冻住的摆回去，原来那一局接着下（她该想就接着想）。
 * 冻、摆都不发消息（摆回去时还在 rehearsing 里，unseal 也拦了；摆完才放开）。
 */
const REPLAY_HOLD = 1600;
let rehearsalStash = null;
let rehearsalT = 0;
function beginRehearsal() {
  clearTimeout(rehearsalT);
  rehearsalT = 0;
  // 接连播几遍：只记第一遍之前真的那一份
  if (!rehearsalStash) {
    const snaps = {};
    for (const k of ["gomoku", "go", "xiangqi"]) {
      const live = k === S.kind && playingNow();
      if (!live && !sealed[k]) continue;
      // 封着的（别的棋）各自的那一盘还在各自的模块里：照样冻
      const f = freezeOf(k);
      if (f) snaps[k] = f;
    }
    rehearsalStash = {
      kind: S.kind,
      prefs: structuredClone(S.prefs),
      live: playingNow() ? S.kind : null,
      primer: primerOn(),
      snaps,
      sealed: { ...sealed },
      feed: S.feed,
      lastSep: S.lastSep,
      recordId: S.recordId,
      primerGame: S.primerGame,
      movedAt: { ...movedAt },
      movedN: { ...movedN },
      chatOpen: S.chatOpen,
      ledgerOpen: S.ledgerOpen,
      endCard,
      endFresh,
    };
  }
  rehearsalSeq = startSeq + 1;
}
/** 播完了（走了那一步、或终局）：等效果、终局大字都停了，再停一会儿，摆回去。 */
function afterRehearsal() {
  clearTimeout(rehearsalT);
  const tick = () => {
    if (!rehearsalStash) return;
    if (feel.busy() || endFx?.live()) {
      rehearsalT = setTimeout(tick, 200);
      return;
    }
    rehearsalT = setTimeout(endRehearsal, REPLAY_HOLD);
  };
  rehearsalT = setTimeout(tick, 200);
}
function endRehearsal() {
  clearTimeout(rehearsalT);
  rehearsalT = 0;
  const st = rehearsalStash;
  rehearsalStash = null;
  if (!st) return;
  // 播的时候你自己开了一局（不是播一遍摆的）：那就是你要的，不摆回去
  if (!rehearsing()) return;
  feel.finish?.();
  for (const p of SIDE_PAGES) p.stop();
  dropReview();
  closeRecord();
  S.prefs = st.prefs;
  savePrefs();
  // 三种棋都先空着，再照冻住的摆回去（摆的是封着的样子，现在这种棋由 applyKind 解封、接着下）
  gm.idle();
  go.idle();
  xq.idle();
  for (const k of ["gomoku", "go", "xiangqi"]) sealed[k] = null;
  for (const [k, f] of Object.entries(st.snaps)) {
    playOf(k).thaw(f);
    sealed[k] = st.sealed[k] ?? (k === st.live ? { feed: st.feed, lastSep: st.lastSep, recordId: st.recordId, primerGame: st.primerGame, turn: Array.isArray(f.moves) ? f.moves.length : 0 } : null);
  }
  Object.assign(movedAt, st.movedAt);
  Object.assign(movedN, st.movedN);
  if (!st.live) {
    S.feed = st.feed;
    S.lastSep = st.lastSep;
    S.recordId = st.recordId;
  }
  applyKind(st.kind);
  endCard = st.endCard;
  endFresh = st.endFresh;
  S.chatOpen = st.chatOpen;
  S.ledgerOpen = !!st.ledgerOpen;
  rehearsalSeq = -1;
  // 播之前在启蒙、残局、游历里：回到那一页（进度在插件那边）
  if (st.primer) startGame();
  layout();
}
const QUIET_TYPES = new Set(["game-start", "move", "xq-move", "go-move", "ply", "xq-ply", "go-ply", "confirm", "xq-confirm", "go-confirm", "game-end", "snap", "seal", "unseal", "draw", "xq-draw", "go-score", "undo", "ask", "rung-used", "wager-said", "wager-welch", "wager-swap", "wager-skip", "wager-grip", "wager-line", "wager-nick", "wager-ink", "xq-illegal", "deep-result"]);
const send = (data) => {
  // 预演另一种棋的桌面：不是真的换了，什么都不告诉插件
  if (dry) return;
  if (data?.type === "game-end" && (data.mode === "play" || data.mode === "guide")) {
    endFresh = { game: data.game, result: data.result, resigned: !!data.resigned && !data.timeout };
    // 一盘下完：往上翻着的也不算了，对话跟到她终局说的那句
    delete $("feed").dataset.stuck;
    const t0 = startedAt[data.game];
    if (!S.branch) endCard = { ...data, ms: t0 ? Date.now() - t0 : null, at: new Date() };
  }
  if (data?.type === "game-start") {
    startedAt[data.game] = Date.now();
    if (!S.branch && endCard?.game === data.game) endCard = null;
  }
  if (rehearsing() && QUIET_TYPES.has(data?.type)) return;
  return cirra?.send(data);
};
/** 那种棋的那一盘（不管换一手）：封盘、摆回来、存一份时用。 */
const PLAY = { gomoku: gm, go, xiangqi: xq };
/**
 * 围棋、象棋各自的复盘（这一页里写的那几个函数）：摆成复盘、补算的分析整理成每一手、从这里接着下、画复盘页。
 * 五子棋的复盘是这一页原来那一份（没有这一项的照它走）。
 */
const REVIEW = {
  go: { of: () => goReviewOf(), data: (rv) => goReviewData(rv), tryFrom: (rv, from) => goTryFrom(rv, from), render: (rv) => renderGoReview(rv) },
  xiangqi: { of: () => xqReviewOf(), data: (rv) => xqReviewData(rv), tryFrom: (rv, from) => xqTryFrom(rv, from), render: (rv) => renderXqReview(rv) },
};
/** 对局记录导出棋谱（登记里 canExport 的那几种）。 */
const EXPORT = { go: (rec) => exportGo(rec), xiangqi: (rec) => exportXq(rec) };
/** 「确定吗？」小笺各棋自己摆的（五子棋照 renderSlip 里那一份）。 */
const SLIP = { go: (slip, say) => renderGoSlip(slip, say), xiangqi: (slip) => renderXqSlip(slip) };
const playOf = (k) => PLAY[k];

// ── 一局 ─────────────────────────────

/**
 * 开一局，再播开局的墨雾：对弈、指点开出来了才播（启蒙、残局、游历、她问「会下吗」、看记录、复盘、换一手不播）；
 * 摆局面（截图、页面测试的 __boardGamesSetup）不播。
 */
S.riteQuiet = 0;
// 开局耗时记录（web/open-probe.js）：按 Ctrl+Alt+L 开始记，之后每次点「开始」量 5 秒；再按复制最近几局，一局一行
const openProbe = createOpenProbe({
  info: () => ({ kind: S.kind, lit: lighting.mode() === "gl" ? "开" : "关", quality: lighting.mode() === "gl" ? lighting.quality() : "", motion: motion(), w: Math.round(innerWidth), h: Math.round(innerHeight), dpr: Math.round((devicePixelRatio || 1) * 100) / 100 }),
  lit: () => (lighting.mode() === "gl" ? /** @type {any} */ (lighting).stats() : null),
});
document.addEventListener(
  "keydown",
  (e) => {
    if (!(e.ctrlKey && e.altKey && !e.shiftKey && e.code === "KeyL")) return;
    e.preventDefault();
    e.stopPropagation();
    // 每次按都摊开一张小纸（能选、能点「复制」）：头一行是开窗那一段，下面是记下的几局；第一次按同时开始记开局
    const first = !openProbe.on;
    openProbe.enable();
    const stage = /** @type {any} */ (window).__qipingStage;
    const boot = openProbe.bootLine({ sizes: stage?.sizes?.() ?? [], from: /** @type {any} */ (window).__qipingStandalone ? "网页" : "Cirra" });
    const lines = openProbe.lines();
    const tail = first ? ["（开始记开局了：开几局，再按一次 Ctrl+Alt+L）"] : lines.length ? lines : ["（还没记到开局：点「开始」开一局，再按 Ctrl+Alt+L）"];
    probeSheet([boot, ...tail].join("\n"));
  },
  true,
);
/** 记下的几局摊开在一张小纸上：字能选，「复制」复制全部，「关」或 Esc 收起。 */
function probeSheet(/** @type {string} */ text) {
  document.querySelector(".probe-sheet")?.remove();
  const box = document.createElement("div");
  box.className = "probe-sheet";
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-label", "开局耗时");
  const area = document.createElement("textarea");
  area.readOnly = true;
  area.value = text;
  area.rows = Math.min(10, text.split("\n").length + 1);
  const row = document.createElement("div");
  const copy = document.createElement("button");
  copy.type = "button";
  copy.textContent = "复制";
  const close = document.createElement("button");
  close.type = "button";
  close.textContent = "关";
  row.append(copy, close);
  box.append(area, row);
  document.body.append(box);
  const shut = () => box.remove();
  copy.addEventListener("click", () => {
    area.select();
    copyText(text).then((ok) => (copy.textContent = ok ? "已复制" : "没复制上，手动选中复制"));
  });
  close.addEventListener("click", shut);
  box.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Escape") shut();
  });
  area.focus();
  area.select();
}
/** 这一次开局收了子（再来一局）：不播「请」，收子、摆子就是开场。 */
let relayed = false;
/** 玩法签换过去的（goMode）：去残局、游历、启蒙那一页，上一盘下完的子不收（不是再来一局）。 */
let modeHop = false;
function startGame(by = "page") {
  if (by === "page") openProbe.start();
  relayed = false;
  const want = !S.riteQuiet && by !== "break";
  ritePending = want && motion() === "normal";
  let r;
  try {
    r = startGame_(by);
  } finally {
    ritePending = false;
  }
  openProbe.synced();
  if (want && !relayed && !primerOn() && !asking() && !S.viewing && !S.review && !S.branch && alt().started && !alt().over && !$("board").hidden) {
    opening.play(() => flushSeat());
    // 推近时 #wrap 的量法跟着放大：退开以后重摆一次
    cine.open(motion(), () => layout());
  } else {
    opening.finish();
    cine.finish();
  }
  flushSeat();
  return r;
}
function startGame_(by = "page") {
  sealTip = null;
  // 等你坐好：外面开的这一盘从现在起算；上一盘没等完的作废（新的一盘她自己再排）
  seatQueue = [];
  if (by !== "page") seatFrom = performance.now();
  startSeq++;
  autoReviewArm = false;
  endThen = null;
  S.chatUnseen = false;
  // 新局页上「上一局认负了 · 看看」只留到下一次开局
  S.npResigned = null;
  // 她在问「会下吗」：先答（「开始」、棋盘上回车、上沿「开始」都不跳过这一问）
  if (by === "page" && asking()) {
    render();
    return sheetFocus();
  }
  S.sheetPinned = false;
  // 下完收子：这种棋上一盘下完了，开新局前盘上的子先飞回各自的罐里；象棋不收，盘上的子直接滑回开局的位置、吃掉的从棋盒里出来（归位）
  // 先抄下盘上的子，新局摆好（这一轮同步代码跑完、棋罐换好颜色）以后再飞：每颗飞进那一色现在的罐里
  // 下完了会自动去复盘，在复盘这一局时点「再来一局」也收子（看以前的局时不收）
  if (by === "page" && !modeHop && !S.viewing && !S.branch && !primerOn() && S.kind === S.prefs.game) {
    const a = playOf(S.kind);
    const old = a?.started && a.over ? (a.boardCells?.() ?? []) : [];
    if (GAME[S.kind].board.reset === "home" && old.some((v) => v)) {
      relayed = true;
      queueMicrotask(() => a.home?.(old));
    } else if (old.some((v) => v)) {
      relayed = true;
      queueMicrotask(() => {
        a.sweep(old);
        // 新局盘上本来就有的子（围棋让子）：收完再一颗颗摆上来
        const now = a.boardCells?.() ?? [];
        if (now.some((v) => v === 1 || v === 2)) a.lay?.(now);
      });
    }
  }
  // 老玩家在新局笺上看过「棋逢对手」那一点了（以前是离开设置页时记）
  if (offerShown && !S.prefs.adaptSeen) {
    S.prefs.adaptSeen = true;
    savePrefs();
  }
  graduated = false;
  shiftOffer = null;
  gm.stop();
  dropReview();
  S.branch = null;
  S.gmBranch?.stop();
  S.gmBranch = null;
  S.xqBranch?.stop();
  S.xqBranch = null;
  S.goBranch?.stop();
  S.goBranch = null;
  hcOffer = null;
  closeRecord();
  // 五子棋走下面那一段：残局、游历和那一盘共用一块棋盘；休息提醒开的（by = "break"）也是五子棋的残局
  const k = S.prefs.game;
  if (k !== "gomoku" && by !== "break") {
    // 别的棋封着的不动（它们自己停着），只开这一种（五子棋那一盘上面停过了）
    const others = KINDS.filter((o) => o !== k && o !== "gomoku");
    for (const o of others) PLAY[o].stop();
    setKind(k);
    // 启蒙：开课表（不是一盘棋）
    S.primerGame = false;
    // 残局、游历也占启蒙那个位置
    const page = sidePage(k);
    S.primerShown = !!page;
    prOf(k).stop();
    which[k] = page ?? GAME[k].practice;
    if (S.primerShown) {
      for (const o of [...others, k]) PLAY[o].stop();
      // 进启蒙、游历就停在那一页（以前课表时停在空的「对局」页）
      if (S.prefs.tab === "review" || S.prefs.tab === "game") S.prefs.tab = "primer";
    } else if (S.prefs.tab === "primer") S.prefs.tab = "game";
    // 玩法签回到残局：上次那道题还在做就接着它，不另要一道
    if (page === "puzzle" && modeHop && PUZZLE[k].held()) render();
    else alt().start(by);
    return;
  }
  for (const o of KINDS) if (o !== "gomoku") PLAY[o].stop();
  setKind("gomoku");
  // 五子棋「残局」（休息提醒开的也走这里，by = "break"）：不开一局，插件挑一道题；「游历」：插件推这一趟
  if (S.prefs.mode === "puzzle" || S.prefs.mode === "journey" || by === "break") {
    // 封着的那一盘（玩法签走开的）留着，回到对弈接着下
    gm.shelve(!!sealed.gomoku);
    S.primerGame = false;
    S.primerShown = true;
    if (S.prefs.tab === "review" || S.prefs.tab === "game") S.prefs.tab = "primer";
    const page = S.prefs.mode === "journey" && by !== "break" ? "journey" : GAME.gomoku.practice;
    // 玩法签回到残局：上次那道题还在做（没做完、没换）就接着它，不另要一道
    const keep = modeHop && which.gomoku === page && !!gz().held?.();
    if (!keep) gz().stop();
    which.gomoku = page;
    if (!keep) gz().start(by);
    render();
    return;
  }
  S.primerShown = false;
  gzp.stop();
  gzj.stop();
  gm.start(by);
}

/** 启蒙最后一课：和她下一盘指点局（象棋第十课她让双马；围棋第八课 9 路她让 4 子，docs/primer.md §3.1、§4.1）。下完上沿「回课表」。 */
function startPrimerGame() {
  S.primerGame = true;
  S.prefs.tab = "game";
  PLAY[S.kind].start("page", { primer: true });
  render();
}

function backToPrimer() {
  S.primerGame = false;
  // 有启蒙那一盘的几种棋（登记里有 primer）
  for (const k of KINDS) if (GAME[k].primer) PLAY[k].stop();
  S.primerShown = true;
  S.prefs.tab = "primer";
  pp().start();
  render();
}

/** 第一次选象棋时她问「会下吗」：三个按钮各走到哪（docs/primer.md §7.3）。 */
function answerAsk(answer) {
  S.primerAsking = false;
  primerNeed[S.kind] = false;
  send({ type: "primer-ask", game: S.kind, answer });
  // 会下：不直接开局，收起这一问、露出新局笺（执子、难度照常挑，默认照存着的），焦点给「开始」
  if (answer === "play") {
    answered = herNow()?.text ?? "";
    if (S.prefs.mode === "primer" || S.prefs.mode === "puzzle") S.prefs.mode = "play";
    savePrefs();
    render();
    sheetFocus();
    return;
  }
  S.prefs.mode = "primer";
  S.prefs.tab = "primer";
  savePrefs();
  startGame();
  if (answer === "exam") pp().openExam("all");
  else pp().openLesson(0);
}

/** 她问一句（台词由插件说），侧边栏「对局」页露出三个按钮。 */
function askPrimer() {
  S.primerAsking = true;
  S.prefs.tab = "game";
  send({ type: "primer-asking", game: S.kind });
  render();
}

/** 正在问「会下吗」（答案在新局笺上）。 */
const asking = () => S.primerAsking && !!GAME[S.kind].primer && !playingNow();
quietFocus($("sheet-go"));
/** 新局笺上该先拿焦点的：在问就是第一个答案，不然是「开始」。 */
function sheetFocus() {
  const a = asking() && $("sheet").querySelector("[data-ask]");
  (a || $("sheet-go")).focus({ preventScroll: true });
}

/** 快棋的钟跟着局面走（每次 render 对一遍；各自的 syncClock 管轮到谁、暂停、看别的局）。五子棋那一局不在棋盘上时：封着的表停着（留着剩的），没有封着的就清掉。 */
function syncClock() {
  if (alt() !== gm) gm.holdClock(!!sealed.gomoku);
  alt().syncClock?.();
}

/** 悔棋（三种棋、换一手）。看以前的局时不悔。 */
function takeBack() {
  return S.viewing ? undefined : alt().takeBack?.();
}

/**
 * 不能反悔的事（认输、作废这一盘开新局）先问一句（以前是原地再点一下，手快双击就认输了）。
 * 一张小笺贴在上沿下面：她问的话、「做」和「不做」两个按钮，焦点在「不做」；Esc、点「不做」收起，焦点回到点开它的按钮。
 */
/** @typedef {HTMLElement & { _yes?: (() => void) | null, _alt?: (() => void) | null }} ConfirmBox 小笺上挂着两个按钮要做的事 */
/** @type {HTMLElement | null} */
let confirmBack = null;
/**
 * @param {{ say: string, yes: string, no: string, from?: HTMLElement | Element | null, onYes: () => void, alt?: { text: string, onClick: () => void } | null }} o
 */
function confirmAsk({ say, yes, no, from, onYes, alt: other = null }) {
  const box = /** @type {ConfirmBox} */ ($("confirm"));
  $("confirm-say").textContent = say;
  $("confirm-yes").textContent = yes;
  $("confirm-no").textContent = no;
  // 第三个按钮（新局那张的「求和」）
  $("confirm-alt").hidden = !other;
  $("confirm-alt").textContent = other?.text ?? "";
  box._alt = other?.onClick ?? null;
  box.hidden = false;
  confirmBack = /** @type {HTMLElement | null} */ (from ?? null);
  box._yes = onYes;
  $("confirm-no").focus();
}
function confirmClose(back = true) {
  const box = /** @type {ConfirmBox} */ ($("confirm"));
  if (box.hidden) return false;
  box.hidden = true;
  box._yes = null;
  box._alt = null;
  if (back && confirmBack && confirmBack.isConnected) confirmBack.focus();
  confirmBack = null;
  return true;
}

/**
 * 纸签「新局」：正下着的那一盘要先了结——不能作废重开，小笺上「认输」「求和」「接着下」。
 * 认输、她接了求和：这一盘照常收尾（终局大字、题跋笺、记录），再按「再来一盘」或新局开下一盘；她不接：她说一句，接着下。
 * 启蒙、残局、游历不是对局，照各自的规矩（alt().act(3) 自己管）。换棋种照旧封盘，不用了结。
 */
function newGame_() {
  if (S.viewing && !S.review) return closeRecord(true);
  if (mustSettle()) return askSettle($("act3"));
  startGame();
  if (!asking()) $("board").focus();
}

/** 正下着一盘对弈、指点（不算启蒙、残局、游历的课表和题）：开新局前要了结。和封盘、换棋签问不问用的是同一个 playingNow。 */
const mustSettle = () => playingNow() && !primerOn();

/** 「这一盘还没下完」小笺：认输 · 求和 · 接着下。 */
function askSettle(from) {
  return confirmAsk({
    say: "这一局还没下完：认负，或者求和。",
    yes: "认负",
    alt: { text: "求和", onClick: () => askDrawNow() },
    no: "接着下",
    from,
    onYes: () => resignNow(),
  });
}

/**
 * 纸签「求和」（替掉了下着时的「新局」）：先问一句（同认输，她接了这一盘就和了，手快双击不能就和），
 * 「求和」她照形势答（askDrawNow），「接着下」收起。新局在菜单里、下完了的「再来一盘」。
 */
function askDrawSlip() {
  if (!playingNow()) return;
  return confirmAsk({
    say: "向她求和？她看这局的形势答。",
    yes: "求和",
    no: "接着下",
    from: $("act3"),
    onYes: () => askDrawNow(),
  });
}

/** 认输（三种棋，启蒙第十课那一盘也是）。 */
function resignNow() {
  return alt().resign?.();
}

/** 求和（三种棋）：她照形势答（web/draw.js）。 */
function askDrawNow() {
  return alt().askDraw?.({ any: true });
}

/** 换签、换玩法时棋盘那一块淡出、换、淡入（减少动效时直接换）。 */
const fader = createFader({ el: $("wrap"), reduced: reducedMotion });
/** 正在淡出淡入里换（新局页回来时不再叠自己的进场）。 */
S.swapping = false;
/**
 * 换棋种：#wrap 照原样抄一份盖着、慢慢淡到一半，真的那个藏着照新棋种排；新盘摆好以后交叉淡入（右栏、罐、盒跟着盘一起换）；
 * 等过 1 秒还没好才在旧盘上淡淡画出新盘的线（web/board-loading.js）。左列的签不在 #wrap 里，点下去就换。「关」时直接同步换。
 */
const boardSwap = createBoardSwap({
  wrap: $("wrap"),
  ready: (go) => lighting.softReady(() => lighting.drained(go)),
  // 没有存好的画面：光影开着时先让旧桌暗完（board.css 的 bs-lamp 0.36 秒）再摆，两样同时走会顿
  lead: () => (lighting.on() ? 400 : SWAP_OUT_MS),
  reduced: reducedMotion,
  board() {
    const b = $("board");
    return b.hidden || !b.getClientRects().length ? null : b.getBoundingClientRect();
  },
  next: () => ({ kind: S.prefs.game, n: S.prefs.game === "go" ? Number(S.prefs.goSize) || 9 : 15 }),
});

/** 点了签（或者 Alt+1/2/3）。stay：焦点留在签上（签上左右键换的时候），不然换完焦点到笺上的「开始」或者棋盘。 */
function pickKind(k, stay = false) {
  endDry();
  if (switchPlan({ from: S.prefs.game, to: k }) === "same") return false;
  dropCovers();
  return switchKind(k, stay);
}

/**
 * 换到 k（docs/board-games-ui.md U2）：正下着的这一局封盘（原样留着），k 有封着的局就接着那盘，没有就是新局笺。
 * 难度换成那种棋记的那一份；启蒙、残局、游历不带过去；第一次下那种棋她问「会下吗」。
 */
function switchKind(k, stay = false) {
  // 开窗第一遍光还没算、入场盖着：交叉淡入看不见，直接换好，光只照新的这种算一遍
  const covered = entrance.state !== "gone";
  const run = lighting.held() && covered ? (/** @type {() => void} */ out, /** @type {() => void} */ set) => (out(), set()) : boardSwap.run;
  // 有存好的整桌画面就只淡入它：点下去只记下换了哪种、左列的签先亮，别的等淡完一起摆
  const pic = run === boardSwap.run && !reducedMotion() && !lighting.held() ? stills.take(k) : null;
  // 现在这桌也存一份，切回来用。有画面盖着时留到动手摆之前再抄（那时画面停着，点下去这一下轻）
  if (!boardSwap.moving) leaving = !lighting.held() && !reducedMotion() && stillable() ? S.kind : null;
  if (leaving && !pic) keepLeaving();
  run(
    () => {
      S.sheetPinned = false;
      const was = sealCurrent();
      if (was) wasSealed = was;
      S.prefs = withKind(S.prefs, k);
      if (S.prefs.mode !== "play" && S.prefs.mode !== "guide") S.prefs.mode = "play";
      savePrefs();
      if (pic) renderKinds();
      else render();
    },
    () => {
      keepLeaving();
      const was = wasSealed;
      wasSealed = null;
      lighting.softSwap();
      // 摆新盘只重画一次：换主题（data-game）重读颜色那一遍也收进这一次，不在后面再整个重画
      heldRender(() => {
        applyKind(S.prefs.game);
        reThemeNow();
        if (was) showSealTip(was);
        render();
      });
      if (!sealed[S.kind] && !playingNow() && hasPrimer(S.kind) && primerNeed[S.kind] && !S.primerAsking) askPrimer();
      if (stay) return;
      if (sheetShown()) sheetFocus();
      else $("board").focus({ preventScroll: true });
    },
    covered && !pic,
    pic,
  );
  return !!pic;
}

// ── 换棋种用的整桌画面（web/board-stills.js）─────────────────────────────
/** 正要离开、还没存画面的那种棋。 @type {string | null} */
let leaving = null;
function keepLeaving() {
  if (leaving) stills.put(leaving);
  leaving = null;
}
/** 和画面无关、或者每种棋各记各的偏好：不算进画面的条件。 */
const STILL_SKIP = new Set(["game", "level", "levels", "tab", "collapsed", "debug", "entranceDay", "leftAt", "adaptOffered", "adaptSeen", "invite", "hintsSeen", "seenNew", "bondSeen", "talkLevel", "afterTalk", "textV"]);
const stills = createStills({
  copy: () => copyOf($("wrap"), true),
  key(k) {
    const w = $("wrap");
    const root = document.documentElement;
    const sky = lighting.sky();
    const rest = Object.fromEntries(Object.entries(S.prefs).filter(([n]) => !STILL_SKIP.has(n)));
    if (rest.mode !== "guide") rest.mode = "play";
    const at = sealed[k] ? sealed[k].turn : k === S.kind && playingNow() ? alt().moves : -1;
    return JSON.stringify([
      w.clientWidth,
      w.clientHeight,
      window.devicePixelRatio,
      root.classList.contains("entering"),
      root.dataset.theme,
      root.dataset.motion,
      lighting.mode(),
      // 光一天里慢慢走：差一点看不出来，揭开时淡一下就接上
      sky ? [Math.round(sky.phase * 8), sky.weather] : null,
      withKind(S.prefs, /** @type {any} */ (k)).level,
      at,
      rest,
    ]);
  },
});
/** 现在桌上的样子，下回切回来还是这样吗：新局页、正下着（会封盘）的是；复盘、看记录、做题的不是。 */
const stillable = () => !dry && !S.review && !S.viewing && !S.branch && !S.sheetPinned && (S.npOn || playingNow()) && S.kind === S.prefs.game;

/**
 * 预演：没人动的时候，在一张和现在一模一样的抄本底下把还没有画面的那种棋真的摆一遍、抄下来，再摆回来。
 * 一次只做一种。碰一下鼠标、按一下键、插件来了消息就先摆回来（endDry）再照常往下。
 * 摆的时候不发消息、不换曲、不动焦点。
 * @type {{ back: () => void } | null}
 */
let dry = null;
/** 上一次有人动（鼠标、键）是什么时候。 */
let touchedAt = 0;
const REST_MS = 2000;
/** 上一回看的时候入场已经走完了。 */
let seenHere = false;
/** 连着几次没演完就被打断：越断隔得越久再试。 */
let dryFails = 0;
/** 盖着的两张抄本（桌面、上沿）。 @type {HTMLElement[]} */
let covers = [];
function dropCovers() {
  for (const c of covers) c.remove();
  covers = [];
  $("bar").classList.remove("bs-bare");
  if (!boardSwap.moving) $("wrap").classList.remove("bs-under");
}
const endDry = () => dry?.back();
for (const type of ["pointermove", "pointerdown", "wheel", "keydown"])
  window.addEventListener(
    type,
    () => {
      touchedAt = performance.now();
      endDry();
    },
    { capture: true, passive: true },
  );
// 页面测试、看数：哪几种有能用的画面、正不正在预演
window.__boardGamesStills = () => ({ ready: KINDS.filter((k) => stills.has(k)), dry: !!dry, covers: covers.length });
/** 还缺画面、能预演的那一种；没有回 null。 */
function dryNext() {
  if (dry || booting || document.hidden || lighting.held() || !lighting.on() || reducedMotion()) return null;
  // 入场那一页上不做（会和挑棋、入场的动画撞在一起）；收走、棋桌滑到位以后再从头数
  const here = entrance.state === "gone" && !$("wrap").dataset.slide;
  if (!here || !seenHere) {
    seenHere = here;
    touchedAt = performance.now();
    return null;
  }
  if (covers.length || performance.now() - touchedAt < REST_MS * 2 ** Math.min(dryFails, 6)) return null;
  if (!S.npOn || !stillable() || playingNow() || S.paused || S.menuOpen || pageNow()) return null;
  if (boardSwap.moving || S.swapping || sliding() || bowlSwap.busy() || feel.busy() || cine.live() || riteHold()) return null;
  if (!$("confirm").hidden) return null;
  return KINDS.find((k) => k !== S.kind && !sealed[k] && !stills.has(k)) ?? null;
}
/** 摆成 k（预演用：只换桌面）。 */
function layDry(/** @type {string} */ k) {
  lighting.softSwap();
  heldRender(() => {
    applyKind(k);
    S.primerAsking = hasPrimer(k) && !!primerNeed[k];
    reThemeNow();
    render();
  });
}
async function rehearse(/** @type {string} */ k) {
  const home = S.kind;
  const keep = { prefs: S.prefs, feed: S.feed, lastSep: S.lastSep, recordId: S.recordId, asking: S.primerAsking, shown: S.primerShown, tab: S.prefs.tab };
  covers = [$("wrap"), $("bar")].map((el) => {
    const c = copyOf(el, true);
    c.classList.add("bs-ghost", "bs-still", "bs-cover");
    for (const b of c.querySelectorAll("[data-k]")) b.removeAttribute("data-k");
    el.after(c);
    return c;
  });
  const mine = covers;
  $("wrap").classList.add("bs-under");
  $("bar").classList.add("bs-bare");
  let done = false;
  const back = () => {
    if (done) return;
    done = true;
    S.prefs = keep.prefs;
    if (S.kind !== home) {
      layDry(home);
      Object.assign(S, { feed: keep.feed, lastSep: keep.lastSep, recordId: keep.recordId, primerAsking: keep.asking, primerShown: keep.shown });
      S.prefs.tab = keep.tab;
    }
    dry = null;
    render();
  };
  dry = { back };
  /** 光好了、显卡也排空了；到点光还没好回 false。 @returns {Promise<boolean>} */
  const settled = () => new Promise((end) => lighting.softReady((ok) => lighting.drained(() => end(ok)), 3000));
  try {
    // 抄本先画出来，底下才动
    await nextPaint();
    await nextPaint();
    if (done) return;
    S.prefs = { ...withKind(S.prefs, /** @type {any} */ (k)) };
    if (S.prefs.mode !== "guide") S.prefs.mode = "play";
    layDry(k);
    // 光没好就不存（字、子还是没打光的样子），下回再来
    if (!(await settled()) || done) return;
    stills.put(k);
    dryFails = -1;
  } finally {
    dryFails++;
    // 隔一阵再备下一种：备的时候热气、灯火停着，别连着停
    touchedAt = performance.now() + 1000;
    back();
    await settled();
    // 这中间点了换棋种的话已经拿掉了
    if (covers === mine) {
      // 上沿一模一样，直接换回真的；桌面灯火晃过一点，淡着接上
      $("bar").classList.remove("bs-bare");
      mine[1].remove();
      mine[0].classList.add("gone");
      setTimeout(() => covers === mine && dropCovers(), STILL_OUT_MS);
    }
  }
}
/** 页面测试、截图里不自己预演（?stills 才开）：那里数渲染几遍、按假时钟走。 */
const dryOn = typeof location !== "undefined" && (!navigator.webdriver || new URLSearchParams(location.search).has("stills"));
if (dryOn)
  setInterval(() => {
    stills.prune();
    const k = dryNext();
    if (k) void rehearse(k);
  }, 1000);
/** 换棋种时刚封起来的那一盘（点下去封、新盘摆好时在上沿提一句；淡的时候又点了别的，留最早封的那一盘）。 */
let wasSealed = /** @type {ReturnType<typeof sealCurrent>} */ (null);

/**
 * 封盘：这一局下着就原样留着——她不再想、分析停、快棋的表停；侧边栏这一局的话、记录 id 跟着收起来。
 * 返回 { kind, turn }（上沿那一行提示用），没在下返回 null。插件那边也收起这一局（seal：不再算、关窗了也留着）。
 */
function sealCurrent() {
  if (!playingNow()) return null;
  const k = S.kind;
  const turn = alt().moves;
  alt().sealGame();
  sealed[k] = { feed: S.feed, lastSep: S.lastSep, recordId: S.recordId, primerGame: S.primerGame, turn };
  const snap = freezeOf(k);
  send({ type: "seal", game: k, snap: snap ? { ...snap, feed: S.feed.slice(-40), recordId: S.recordId, primerGame: S.primerGame, movedAt: movedAt[k] ?? Date.now() } : null });
  lastSnap = "";
  return { kind: k, turn };
}

/** 切回封着的那一局：原样接着下（轮到她就接着想，快棋的表接着走）。 */
function unsealKind(k) {
  const s = sealed[k];
  if (!s) return false;
  sealed[k] = null;
  S.feed = s.feed ?? [];
  S.lastSep = s.lastSep ?? 0;
  S.recordId = s.recordId ?? null;
  S.primerGame = !!s.primerGame;
  send({ type: "unseal", game: k });
  playOf(k).unsealGame(S.paused);
  return true;
}

/** 棋盘那一块换成 k 这种棋：有封着的局就接着那盘；没有就是还没开局（新局笺）。别的棋封着的不动。 */
function applyKind(k) {
  if (S.branch) backToReview(false);
  dropReview();
  if (S.viewing) {
    S.viewing = null;
    seeAt = null;
    send({ type: "view", live: true });
  }
  for (const p of SIDE_PAGES) p.stop();
  S.primerShown = false;
  S.primerGame = false;
  S.primerAsking = false;
  if (S.prefs.tab === "primer") S.prefs.tab = "game";
  // 画布是几种棋共用的：别的棋没跑完的动画（落子、提子）停下，不然会盖掉这一种（五子棋还收起悬停、光标、拦着的那颗）
  gm.halt();
  go.halt();
  xq.halt();
  setKind(k);
  if (unsealKind(k)) return;
  // 没有封着的：这种棋回到还没开局；侧边栏「这一局」空着
  playOf(k).idle();
  S.feed = [];
  S.lastSep = 0;
}

/** 封盘以后上沿下面一行「五子棋那一局封盘了（第 23 手）· 回去」；留到你下一次点棋盘、开局（以前 3 秒就淡掉，来不及看、来不及点）。 */
let sealTip = null;
function showSealTip(w) {
  sealTip = { ...w };
}
function dropSealTip() {
  if (!sealTip) return;
  sealTip = null;
  render();
}

/** 存一份这一局的样子（关了窗、Cirra 重开以后摆回来）：三种棋各自 freeze()。 */
function freezeOf(k) {
  return playOf(k).freeze();
}

/**
 * 插件存着的封盘（开窗时给，关窗、Cirra 重开都还在）：摆回各自那一种棋，记成封着的；
 * 页面里已经有的（窗口一直开着、这一局在页面里）不再摆。开窗停在的那种棋有封着的就接着那盘。
 */
function restoreSeals(list) {
  // 现在这种棋空着（新局笺）才能直接接着封着的那盘；摆回去之前先看（摆完五子棋的 started 就是真的了）
  const idleHere = !S.viewing && !S.review && !primerOn() && !playingNow() && (!alt().started || alt().over);
  for (const k of ["gomoku", "go", "xiangqi"]) {
    const s = list?.[k];
    if (!s || typeof s !== "object" || sealed[k] || (S.kind === k && playingNow())) continue;
    playOf(k).thaw(s);
    const turn = Array.isArray(s.moves) ? s.moves.length : 0;
    sealed[k] = { feed: Array.isArray(s.feed) ? settledFeed(s.feed) : [{ kind: "mv", text: `封盘 · 接着第 ${turn} 手` }], lastSep: 0, recordId: typeof s.recordId === "string" ? s.recordId : null, primerGame: !!s.primerGame, turn };
    // 最后一手是什么时候（以前存的没有：当作封盘的时候，插件那边不给，就当现在）
    if (typeof s.movedAt === "number") {
      movedAt[k] = s.movedAt;
      movedN[k] = turn;
    }
  }
  if (sealed[S.kind] && idleHere) {
    fader.run(() => {
      applyKind(S.kind);
      render();
    });
  }
  render();
}

/** 存下来的「本局」：存的那一刻她还在说的那几条不会再有下文了，三个点收掉，一个字没出的那条不要。 */
function settledFeed(feed) {
  return feed.filter((e) => !(e?.kind === "her" && e.thinking && !e.text)).map((e) => (e?.kind === "her" && e.thinking !== undefined ? { ...e, thinking: false, settled: true } : e));
}

/** 下着的这一局隔一手报一次它的样子（插件存着，关窗时封起来）；没变不报。 */
let lastSnap = "";
function sendSnap() {
  if (!playingNow()) return;
  const n = alt().moves;
  const key = `${S.kind}:${n}`;
  if (key === lastSnap) return;
  lastSnap = key;
  const snap = freezeOf(S.kind);
  if (snap) send({ type: "snap", game: S.kind, snap: { ...snap, feed: S.feed.slice(-40), recordId: S.recordId, primerGame: S.primerGame, movedAt: movedAt[S.kind] ?? Date.now() } });
}

/**
 * 盘中一个墨色书法「请」（不盖章、不加框）：0.15 秒淡入、0.4 秒最浓（也只有一半不透明）、0.8 秒化开淡掉。
 * 动效「少」：只淡入淡出，不放大、不化开；「关」：不出（最后的样子就是没有）。
 */
let greetAnim = null;
function playGreet() {
  const g = $("greet");
  greetAnim?.cancel();
  greetAnim = null;
  if (still() || $("board").hidden) return;
  const side = Math.min($("board").clientWidth, $("board").clientHeight) || 300;
  g.style.setProperty("--greet", `${Math.round(side * 0.2)}px`);
  g.hidden = false;
  const base = "translate(-50%, -50%)";
  const less = motion() === "less";
  const frames = less
    ? [{ opacity: 0 }, { opacity: 0.32, offset: 0.1875 }, { opacity: 0.5, offset: 0.5 }, { opacity: 0 }]
    : [
        { opacity: 0, transform: `${base} scale(0.94)`, filter: "blur(0px)" },
        { opacity: 0.32, transform: `${base} scale(0.97)`, filter: "blur(0px)", offset: 0.1875 },
        { opacity: 0.5, transform: `${base} scale(1)`, filter: "blur(0px)", offset: 0.5 },
        { opacity: 0, transform: `${base} scale(1.08)`, filter: "blur(3px)" },
      ];
  const a = g.animate(frames, { duration: 800, easing: "linear", fill: "both" });
  greetAnim = a;
  const done = () => {
    if (greetAnim !== a) return;
    greetAnim = null;
    g.hidden = true;
  };
  a.addEventListener("finish", done);
  a.addEventListener("cancel", done);
}

/** 现在棋盘那一块是游历吗（是的话回那一页，不是 null）。 */
const journeyNow = () => {
  if (!primerOn()) return null;
  return which[S.kind] === "journey" ? pp() : null;
};
/**
 * 游历的天气（docs/board-games/gufeng-refs.md §5）：在游历里、看得见棋盘（没开菜单、没点进棋录设置那些页）时，光跟这一层的天；
 * 出了游历（回对弈、看棋录、回菜单）回到实际的。光照层自己比较，一样就不动；变了 2 秒淡变。和她说话、游历那一页照旧算在游历里。
 */
function syncJourneySky() {
  const j = journeyNow();
  const seen = !S.menuOpen && (!S.menuPage || S.menuPage === "primer" || PANEL_PAGES.includes(S.menuPage));
  lighting.journey(j && sideMode() && seen ? skyOfRun(j.data?.active) : null);
}

/** 在启蒙、残局、游历里（棋盘那一块是它们的，没有「开始」）：换玩法在玩法签上，笺上的主按钮是「收起」。 */
const sideMode = () => !S.viewing && !S.review && !S.branch && primerOn();


/**
 * 整窗一张棋桌第二步：她最新那一句、对话记录都在桌上。
 *   #herline：宽、中窗口竖写在棋盘右边（纸签外面那一条），上面一枚神色小印（moodOf），下面跟她的提议（placeOffers 挂进来）；
 *   #chat：棋盘下面一抹淡墨，平常空着写「▴ 对话记录」；点了往上展开最近几句（越早越淡）、「和她说…」（#askbox 挪进来）；Esc 收起。
 *   菜单「和她说话」那一页照旧是整页（#askbox 回到那一页）。
 */
S.chatOpen = false;
/** 下完了一次只开一张纸的窗口没自动拉开对话：她那一句还没看（autoReview）。 */
S.chatUnseen = false;
/** 左下那一列收着时她新说了几句的起点（她说过的句数）；-1：还没画过。 */
let chatSeenN = -1;
const AUTO_REVIEW_MS = 520;
/** 下完一局、大字和印播完以后，停多久再拉开笺去复盘（动效「少」「关」不停）。 */
const AUTO_REVIEW_WAIT = 900;
function herNow() {
  const pr = primerOn();
  return pr ? pp().sayText() : latestHer();
}
/**
 * 她那一句逐字写出：换了一句新的，从头到尾一个个字洇出来（竖写的从上往下，横着的从左往右），
 * 像毛笔落在纸上：一道软边的遮罩往下走，刚出来的字带一点糊、马上清楚。约每字 70 毫秒（0.28–1.3 秒）。
 * 「少」：整句淡入 0.2 秒；「关」：直接是写好的。同一句再画（每次 render 都重写一遍字）不重播。
 */
const writeSeen = new WeakMap();
function writeIn(el, text, vertical) {
  if (writeSeen.get(el) === text) return;
  writeSeen.set(el, text);
  const m = motion();
  if (!text || m === "off" || !el.animate) return;
  // 镜头压着时挂的淡（web/feel-cine.js）不是这一句的，留着
  for (const a of el.getAnimations()) if (a.id !== CINE_ANIM) a.cancel();
  if (m !== "normal") {
    el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: "ease-out" });
    return;
  }
  const n = [...text].length;
  const cls = vertical ? "writein-v" : "writein-h";
  el.classList.add(cls);
  const from = vertical ? "0% 100%" : "100% 0%";
  const a = el.animate(
    [
      { maskPosition: from, webkitMaskPosition: from, filter: "blur(0.8px)" },
      { maskPosition: "0% 0%", webkitMaskPosition: "0% 0%", filter: "blur(0px)" },
    ],
    { duration: Math.max(280, Math.min(1300, n * 70)), easing: "cubic-bezier(0.3, 0.1, 0.4, 1)" },
  );
  const done = () => el.classList.remove(cls);
  a.addEventListener("finish", done);
  a.addEventListener("cancel", done);
}
/**
 * 她那一句上次写进去的是什么（renderHerline）、写完时最后一个子节点（缩字、分列会换掉它：换了就当没写过），
 * 写过以后还没摆（herlineDirty）；摆的时候量过的那一组尺寸（herlinePlaced）：都没变就不再量。
 */
let herlineSaid = "";
/** @type {ChildNode | null} */
let herlineSaidAt = null;
let herlineDirty = true;
let herlinePlaced = "";
/** 你已经答过的那一问（「会下吗」答了「会」）：棋盘边上不再挂着，她说下一句就照常。「对话」里还在。 */
let answered = "";
function renderHerline() {
  const box = $("herline");
  const now = herNow();
  if (now?.text !== answered) answered = "";
  const her = answered ? null : now;
  const offer = OFFERS.some((id) => !$(id).hidden);
  box.hidden = (!her?.text && !her?.thinking && !offer) || !!pageNow() || S.deskOn;
  if (box.hidden) return;
  const say = $("herline-say");
  // 这一句和上次摆好的一样（字、在不在想都没变）就不重写：重写了 placeSlips 得再缩字、分列量一遍，一次要好几回样式重算
  const sayKey = JSON.stringify([her?.text ?? "", !!her?.thinking]);
  if (sayKey !== herlineSaid || herlineSaidAt !== say.lastChild) {
    herlineSaid = sayKey;
    herlineDirty = true;
    say.textContent = "";
    if (her?.thinking && !her.text) say.append(thinkingNode());
    else if (her) richText(say, her.text);
    // 开局的官话写上了、她的话还在路上：后面三个点
    if (her?.thinking && her.text) say.append(thinkingNode(""));
    writeIn(say, her?.text ?? "", true);
    const plain = !!her?.text && !brushable(her.text);
    say.classList.toggle("plain", plain);
    // 长句竖着放不下：字小一号
    say.classList.toggle("long", (her?.text?.length ?? 0) > 14);
    herlineSaidAt = say.lastChild;
  }
  // 神色：带着性子下的那一局（三种棋）印她局里的情绪（web/temper.js，平不出印）；不带性子的照旧只在五子棋下着时出（moodOf 三种棋都会算）
  const tm = alt() === playNow() ? playNow()?.temper : null;
  const m = tm ? (TEMPER_STAMP[tm] ?? null) : alt() === gmNow() ? moodOf() : null;
  const el = $("herline-mood");
  el.textContent = m?.ch ?? "";
  el.hidden = !m;
  el.title = m?.say ?? "";
  // 印法（css/table.css）：得意朱文、急白文、上头破边、沉墨色淡
  if (tm && m) el.dataset.temper = tm;
  else delete el.dataset.temper;
  stampMood(m?.ch ?? "");
}
/**
 * 她的神色换了：小印盖一下（1.12 倍落下、压实到 1，带一点淡入，0.25 秒）。同一个神色再画（每次 render）不重播；
 * 「思」（她在想）每手都来回换，只是在想，不盖：想完回到原来的神色也不盖，换成别的才盖。
 * 神色收起（不是五子棋）再出来算换了。「少」：淡入 0.15 秒；「关」：直接换。
 */
let moodShown = "";
function stampMood(ch) {
  if (ch === "思" || ch === moodShown) return;
  moodShown = ch;
  const m = motion();
  if (!ch || m === "off") return;
  const el = $("herline-mood");
  for (const a of el.getAnimations?.() ?? []) if (a.id === "mood-stamp") a.cancel();
  const frames =
    m === "normal"
      ? [
          { scale: 1.12, opacity: 0, easing: "linear" },
          { scale: 1.08, opacity: 1, offset: 0.25, easing: "cubic-bezier(0.5, 0, 0.9, 0.6)" },
          { scale: 0.97, opacity: 1, offset: 0.62, easing: "cubic-bezier(0.2, 0.6, 0.4, 1)" },
          { scale: 1, opacity: 1 },
        ]
      : [{ opacity: 0 }, { opacity: 1 }];
  const a = playFx(el, frames, { duration: m === "normal" ? 250 : 150, easing: m === "normal" ? "linear" : "ease-out" });
  if (a) a.id = "mood-stamp";
}
/**
 * 竖着写她那一句：
 * 句子在结尾之前有句读（不止一个分句）就分开写（`.split`），一列放得下也分：开头到第一个句读
 * （1–14 个字，`.herline-head`，结尾那个句读不写）一列大字，后面的话（`.herline-tail`）在它左边宋体淡小字（最多两列，放不下先缩一点），还放不下在末尾截断、补「…」。
 * 只有一个分句：一列放得下照默认大字；放不下先缩字，缩到 HERLINE_MIN 一列放得下就这样，
 * 还放不下也分开写，开头八个字一列大字。
 * 窄的地方（maxW 放不下两列）小字只写一列。坐标、数字照旧包 .num 直立（截断时也重包，不丢）。
 * 缩到下限一列还放不下的、小字截断了的是 `.split.cut`：悬停是整句，点了、回车拉开「对话」。
 * 分开写时看得见的那几段 aria-hidden，整句另放在 `.herline-full` 给读屏。
 */
const HERLINE_MIN = 24;
// 后面的小字两列放不下时最小缩到多大
const HERLINE_TAIL_MIN = 13;
// 分开写以前那一句原来的节点：再排一次（按钮换一套的动画播完、窗口改大小）先放回原句再量，不拿截过的半句当整句。
// 只在里面还是分开写时放的那几段才放回（renderHerline 换了一句就不是）
const herlineWhole = new WeakMap();
/** 截到第 k 个字（不把一个坐标、数字截成两半），去掉结尾的标点，补「…」。 */
function herlineCut(/** @type {string[]} */ chars, /** @type {number} */ k) {
  while (k > 1 && /[A-Za-z0-9]/.test(chars[k - 1]) && /[A-Za-z0-9]/.test(chars[k] ?? "")) k--;
  return chars.slice(0, k).join("").replace(/[，、；：。,;:\s]+$/, "") + "…";
}
function fitHerline(say, avail, minFs, maxW = Infinity) {
  const was = herlineWhole.get(say);
  if (was && say.childNodes.length === was.cut.length && was.cut.every((n, i) => say.childNodes[i] === n)) {
    say.replaceChildren(...was.whole);
    say.classList.toggle("plain", was.plain);
  }
  herlineWhole.delete(say);
  say.style.fontSize = "";
  say.style.height = "";
  say.classList.remove("cut", "split");
  say.removeAttribute("tabindex");
  say.title = "";
  const full = say.textContent ?? "";
  if (!full.trim()) return;
  const base = parseFloat(getComputedStyle(say).fontSize) || 28;
  // 定住一列的高（竖写的行长），字多了自己往左折；量一共几列
  say.style.height = `${Math.round(avail)}px`;
  const lineOf = (/** @type {Element} */ e) => parseFloat(getComputedStyle(e).lineHeight) || 1;
  const cols = () => Math.round(say.scrollWidth / lineOf(say));
  const at = (fs) => {
    say.style.fontSize = `${fs}px`;
    return cols();
  };
  say.style.fontSize = "";
  // 竖写里坐标前后的半角空格是一段空白：挨着汉字的空格不写
  const text = full.trim().replace(/(?<=[^\x00-\x7f])\s+|\s+(?=[^\x00-\x7f])/g, "");
  // 开头那一句（到第一个句读）；后面还有话才算不止一个分句
  const m0 = /^(.{1,14}?)[，。、：；！？,:;!?]+/.exec(text);
  const m = m0 && /[^\s，。、：；！？,:;!?…]/.test(text.slice(m0[0].length)) ? m0 : null;
  const fits = cols() <= 1;
  if (fits && !m) {
    say.style.height = "";
    return;
  }
  // 一列放得下的最大字号（不小于下限）
  let lo = minFs;
  let hi = Math.floor(base);
  // 缩到下限一列还放不下：分开写以后算截断的（悬停整句、点了拉开对话）
  const tooLong = !fits && at(lo) > 1;
  if (!m && !tooLong) {
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (at(mid) <= 1) lo = mid;
      else hi = mid - 1;
    }
    at(lo);
    say.style.height = "";
    return;
  }
  // 分开写：开头一句一列大字，后面两列淡小字
  const whole = [...say.childNodes];
  const plain = say.classList.contains("plain");
  const chars = [...text];
  // 没有早早的逗号、句号：开头八个字（不截断坐标）
  let k8 = 8;
  while (!m && k8 > 2 && /[A-Za-z0-9]/.test(chars[k8 - 1]) && /[A-Za-z0-9]/.test(chars[k8] ?? "")) k8--;
  // 大字不写结尾那个句读（悬停、读屏是整句）
  const headChars = m ? [...m[1]] : chars.slice(0, k8);
  const head = headChars.join("");
  let rest = (m ? text.slice(m[0].length) : chars.slice(k8).join("")).trim();
  const hd = document.createElement("span");
  hd.className = "herline-head";
  hd.setAttribute("aria-hidden", "true");
  richText(hd, head);
  const tl = document.createElement("span");
  tl.className = "herline-tail";
  tl.setAttribute("aria-hidden", "true");
  const sr = document.createElement("span");
  sr.className = "herline-full";
  sr.textContent = full;
  say.replaceChildren(hd, tl, sr);
  herlineWhole.set(say, { whole, plain, cut: [hd, tl, sr] });
  say.classList.add("split");
  say.classList.toggle("plain", !brushable(head));
  // 截断了（看得见的不是整句）：悬停整句，点了、回车拉开对话
  const cut = () => {
    say.classList.add("cut");
    say.tabIndex = 0;
    say.title = full;
  };
  if (tooLong) cut();
  say.style.fontSize = "";
  // 开头那一列：默认大字放不下就缩，缩到下限还放不下就少写几个字，剩下的接在小字开头（不丢字）
  const big = parseFloat(getComputedStyle(say).fontSize) || base;
  const headCols = () => Math.round(hd.getBoundingClientRect().width / lineOf(hd));
  tl.hidden = true;
  lo = minFs;
  hi = Math.floor(big);
  if (headCols() > 1) {
    if (at(lo) <= 1) {
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        if (at(mid) <= 1) lo = mid;
        else hi = mid - 1;
      }
      at(lo);
    } else {
      let k = headChars.length - 1;
      const keep = (/** @type {number} */ n) => {
        while (n > 1 && /[A-Za-z0-9]/.test(headChars[n - 1]) && /[A-Za-z0-9]/.test(headChars[n] ?? "")) n--;
        return n;
      };
      while (k > 1 && (richText(hd, headChars.slice(0, keep(k)).join("")), headCols() > 1)) k--;
      k = keep(k);
      richText(hd, headChars.slice(0, k).join(""));
      rest = (headChars.slice(k).join("") + (m ? m[0].slice(m[1].length) : "") + rest).trim();
    }
  }
  if (!rest) return;
  tl.hidden = false;
  // 后面的话：两列（maxW 放不下就一列），放不下截断
  const rc = [...rest];
  const tailCols = () => Math.round(tl.getBoundingClientRect().width / lineOf(tl));
  tl.style.fontSize = "";
  for (const n of [2, 1]) {
    if (n === 1) tl.style.fontSize = "";
    richText(tl, rest);
    // 两列放不下先把小字缩一点（到 HERLINE_TAIL_MIN），整句写得下就不截断
    if (n === 2 && tailCols() > n) {
      const fs0 = parseFloat(getComputedStyle(tl).fontSize) || 15;
      for (let fs = fs0 - 0.5; fs >= HERLINE_TAIL_MIN && tailCols() > n; fs -= 0.5) tl.style.fontSize = `${fs}px`;
      if (tailCols() > n) tl.style.fontSize = "";
    }
    if (tailCols() > n) {
      let k0 = 1;
      let k1 = rc.length - 1;
      while (k0 < k1) {
        const mid = Math.ceil((k0 + k1) / 2);
        richText(tl, herlineCut(rc, mid));
        if (tailCols() <= n) k0 = mid;
        else k1 = mid - 1;
      }
      richText(tl, herlineCut(rc, k0));
      cut();
    }
    if (say.getBoundingClientRect().width <= maxW) break;
  }
  // 整句都写得下（短句分开写）：不定高，提议紧跟在字下面
  if (!say.classList.contains("cut") && tailCols() <= 1) say.style.height = "";
}
// 分开写（截断）了的那一句：点了、回车拉开左边「对话」（里面有整句）
$("herline-say").addEventListener("click", () => {
  if ($("herline-say").classList.contains("cut")) openPage("talk");
});
$("herline-say").addEventListener("keydown", (e) => {
  if ((e.key === "Enter" || e.key === " ") && $("herline-say").classList.contains("cut")) {
    e.preventDefault();
    openPage("talk");
  }
});
function renderChat() {
  const chat = $("chat");
  const show = !pageNow() && !sheetShown() && !$("board").hidden;
  chat.hidden = !show;
  if (!show && S.chatOpen) S.chatOpen = false;
  // 下完了没自动拉开的那一句（onePaperNow 时）：纸签上的字是朱色，拉开看过就算看了
  if (S.chatOpen) S.chatUnseen = false;
  chat.classList.toggle("unseen", !!S.chatUnseen && !S.chatOpen);
  renderLedgerShown(show);
  // 不够宽的窗口两张一起开会盖掉大半个棋盘（placeSlips 的 onePaper）：一次只开一张（后开的那张留着）
  if (card.dataset.onePaper === "1" && S.chatOpen && S.ledgerOpen) {
    if (S.lastPaper === "ledger") S.chatOpen = false;
    else S.ledgerOpen = false;
  }
  // 左下角一列（css/talk.css）
  chat.classList.add("stack");
  const opened = S.chatOpen && show && !chat.classList.contains("open");
  chat.classList.toggle("open", S.chatOpen);
  chat.classList.toggle("peek", S.chatOpen && peek.chat);
  // 收着时她新说了几句：开着、头一次画、换了一局（句数变少）时记下看到哪儿
  const herN = S.feed.filter((e) => e.kind === "her" && e.text).length;
  if (chatSeenN < 0 || S.chatOpen || herN < chatSeenN) chatSeenN = herN;
  const fresh = !S.chatOpen ? herN - chatSeenN : 0;
  $("chat-new").textContent = fresh > 0 ? String(fresh) : "";
  $("chat-toggle").setAttribute("aria-expanded", String(S.chatOpen));
  // 左沿那一条竖写的「对话」一直是这两个字（开着时挪到纸的右沿，再点收回）
  $("chat-toggle").setAttribute("aria-label", S.chatOpen ? "收起对话" : fresh > 0 ? `对话（她新说了 ${fresh} 句）` : S.chatUnseen ? "对话（她有一句新的）" : "对话");
  $("chat-toggle").title = S.chatOpen ? "收起（Esc）" : "对话：她说的、和她说";
  $("chat-panel").inert = !S.chatOpen;
  // 「这一局」那一页（#p-game：她的神色、对话、和她说）：开着时挪进左边那张纸（一直看得见），收起时回侧边栏（菜单「棋录」那一页也是它）
  const pg = $("p-game");
  const body = $("chat-body");
  if (S.chatOpen && pg.parentNode !== body) body.append(pg);
  if (!S.chatOpen && pg.parentNode !== $("side")) backToSide(pg);
  if (S.chatOpen) pg.hidden = false;
  pg.inert = false;
  // 拉开（点开、悬停、下完自动拉开）一律从最新那一句看起：挪进纸里以后才量得到高，直接跳过去不滑
  if (opened) feedToEnd($("feed"));
  if (S.chatOpen) ageFeed();
  if (opened) queueMicrotask(riseTalk);
  renderLedger();
}
/** 左下那一列里旧话一层比一层淡、糊：从最新那条（0）往上数第几条，取这一档（再往上都是最后一档）。 */
const TALK_FADE = [1, 0.82, 0.64, 0.48, 0.34, 0.24, 0.16];
const TALK_BLUR = [0, 0.3, 0.7, 1.1, 1.6, 2.1, 2.6];
/** 指上去、滚、在里面打字时整列清楚；移开这么久再淡回去。 */
const TALK_CLEAR_MS = 2000;
function ageFeed() {
  const rows = [.../** @type {HTMLCollectionOf<HTMLElement>} */ ($("feed").children)];
  rows.forEach((r, k) => {
    const age = Math.min(rows.length - 1 - k, TALK_FADE.length - 1);
    r.style.setProperty("--o", String(TALK_FADE[age]));
    r.style.setProperty("--bl", `${TALK_BLUR[age]}px`);
  });
}
/** 拉开那一下：最下面几条（和她说、她的神色、最新几句）一条条升上来，0.3 秒内到齐；动效「少」只淡入，「关」直接在。 */
function riseTalk() {
  const m = motion();
  if (m === "off") return;
  const rows = [.../** @type {HTMLCollectionOf<HTMLElement>} */ ($("feed").children)].slice(-5).reverse();
  const items = [$("askbox"), $("mood"), ...rows].filter((e) => e && !e.hidden && e.getClientRects().length);
  items.forEach((e, k) =>
    e.animate(m === "normal" ? [{ opacity: 0, translate: "0 10px" }, {}] : [{ opacity: 0 }, {}], {
      duration: 180,
      delay: Math.min(k, 6) * 20,
      easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
      fill: "backwards",
    }),
  );
}
let talkClearT = 0;
function clearTalk(on) {
  const c = $("chat");
  clearTimeout(talkClearT);
  if (on) c.classList.add("clear");
  else
    talkClearT = window.setTimeout(() => {
      if (!$("chat-panel").matches(":hover") && !talkFocus()) c.classList.remove("clear");
    }, TALK_CLEAR_MS);
}
/** 键盘在这一列里（输入框不算：拉开时焦点本来就在那儿，算了整列就一直清楚）。 */
const talkFocus = () => {
  const a = document.activeElement;
  return !!a && a !== $("ask") && $("chat-panel").contains(a);
};
feedFollow($("feed"));
$("chat-panel").addEventListener("pointerenter", () => clearTalk(true));
$("chat-panel").addEventListener("focusin", () => talkFocus() && clearTalk(true));
for (const ev of ["pointerleave", "focusout"]) $("chat-panel").addEventListener(ev, () => clearTalk(false));
// 往上滚（滚轮、手指）：拉开时代码滚到底那一下不算
for (const ev of ["wheel", "touchmove"])
  $("chat-panel").addEventListener(
    ev,
    () => {
      clearTalk(true);
      clearTalk(false);
    },
    { passive: true },
  );
/** 一页从桌上的纸里挪回侧边栏，排在「启蒙」那一页前面；那一页这时可能在题签里（不在侧边栏），就排到最后。 */
function backToSide(page) {
  const ref = $("p-primer");
  $("side").insertBefore(page, ref.parentNode === $("side") ? ref : null);
}
/** 右边「本局」那张纸有没有东西：象棋的记谱、围棋的形势（#gopanel 看得见），或者有得复盘。五子棋下着时没有，纸签也不出。 */
function renderLedgerShown(show) {
  const led = $("ledger");
  const gp = $("gopanel");
  // 记谱、形势：这一盘在下就画进右边那张纸。启蒙、残局、游历那几页右边是那一页（题签、舆图），不出这张纸
  const on = show && !sideMode();
  if (on) alt().renderPanel(gp);
  else gp.hidden = true;
  const has = on && (!gp.hidden || !!S.review || !!reviewable());
  led.hidden = !has;
  if (!has && S.ledgerOpen) S.ledgerOpen = false;
}
/** 右边「本局」：下着时是记谱（#gopanel）；下完了就地换成复盘（#p-review：局势折线淡入，记谱里标着转折点）。 */
function renderLedger() {
  const led = $("ledger");
  led.classList.toggle("open", S.ledgerOpen);
  led.classList.toggle("peek", S.ledgerOpen && peek.ledger);
  $("ledger-toggle").setAttribute("aria-expanded", String(S.ledgerOpen));
  $("ledger-toggle").setAttribute("aria-label", S.ledgerOpen ? "收起本局" : "本局");
  $("ledger-toggle").title = S.ledgerOpen ? "收起（Esc）" : "本局：记谱、复盘";
  $("ledger-panel").inert = !S.ledgerOpen;
  const rp = $("p-review");
  const body = $("ledger-body");
  if (S.ledgerOpen && rp.parentNode !== body) body.append(rp);
  if (!S.ledgerOpen && rp.parentNode !== $("side")) backToSide(rp);
  const rv = S.ledgerOpen && !!S.review;
  // 下着时（没得复盘）复盘那一页藏着：不画、也不在每次重画时算这一局的势（renderReview 看 hidden）
  if (S.ledgerOpen) rp.hidden = !S.review && !reviewable();
  rp.inert = S.ledgerOpen && !rv;
  $("gopanel").inert = rv;
  led.classList.toggle("rv", rv);
  renderLedgerHead(rv);
}
/**
 * 「本局」笺头：一直是「本局」（下完了复盘就在这张纸里，不另换一页）。看着以前的一局时写「往局」，左边挂「‹ 回到这一局」。
 */
function renderLedgerHead(rv) {
  const head = $("ledger-head");
  const old = rv && !!S.viewing;
  const key = String(old);
  if (head.dataset.key === key) return;
  head.dataset.key = key;
  head.textContent = "";
  head.classList.toggle("can", old);
  if (!old) {
    head.setAttribute("aria-hidden", "true");
    head.textContent = "本局";
    return;
  }
  head.removeAttribute("aria-hidden");
  const b = document.createElement("button");
  b.type = "button";
  b.className = "ch-go back";
  b.dataset.view = "game";
  b.innerHTML = '<b aria-hidden="true">‹</b> 回到这一局';
  b.addEventListener("click", () => showPanel("game"));
  const t = document.createElement("span");
  t.className = "ch-title";
  t.textContent = "往局";
  head.append(b, t);
}
/**
 * 右边那张纸换到记谱或复盘。复盘：没在复盘就进（这一局下完了、或看着以前的局）；本局：不复盘了——
 * 看着以前的局时回到这一局（棋盘回到正下着 / 刚下完的样子）。
 */
function showPanel(view) {
  if (view === "review") {
    if (S.review) {
      openPaper("ledger");
      render();
      queueMicrotask(layout);
      return;
    }
    return enterReview();
  }
  if (S.branch) backToReview(false);
  if (S.viewing) closeRecord(true);
  else exitReview();
  // 左边对话那一页一定是这一局（不是棋录那一格、不停在以前的哪一手）
  S.sub = "live";
  seeAt = null;
  if (S.prefs.tab === "review") S.prefs.tab = "game";
  render();
  queueMicrotask(layout);
}
/** 两张纸一次只开一张的窗口（不够宽的窗口两张一起开会盖掉大半个棋盘）。 */
const onePaperNow = () => card.dataset.onePaper === "1";
/**
 * 一局下完、大字和印播完（renderAgain 里 done 了）：左边对话拉开（她最后说的、总评跟着来），停一下右边「本局」拉开、换到复盘。
 * 一次只开一张纸的窗口（onePaperNow）：不拉开对话（拉开半秒又被复盘换掉，两张先后弹），直接进复盘；
 * 她那一句照旧进对话记录，「对话」纸签的字变朱色，拉开看过就复原。
 * 你赢了不去，停在终局。动效「少」「关」：直接是复盘。去看别的、正开着菜单 / 新局笺时不去；等的时候开了新局（gen 变了）也不去。
 */
function autoReview() {
  if (S.review || S.viewing || S.branch || primerOn() || S.primerGame || S.menuOpen || pageNow() || !reviewable()) return;
  // 赢了停在终局：印、落款、她那一句都留着看，复盘点「复盘」再去（总评、关键手在那里面，不抢着挑错）
  if (endCard?.game === S.kind && endCard.result === "you") {
    S.chatUnseen = true;
    return render();
  }
  if (motion() !== "normal") return enterReview();
  // 大字和印播完以后先停一会儿，让人看清棋盘上的印、落款，再拉开纸
  const seq = startSeq;
  const still = () => seq === startSeq && !S.review && !S.viewing && !S.branch && !S.menuOpen && !pageNow() && !!reviewable();
  setTimeout(() => {
    if (!still()) return;
    if (S.chatOpen || S.ledgerOpen) return enterReview();
    if (onePaperNow()) {
      S.chatUnseen = true;
      return enterReview();
    }
    openPaper("chat");
    render();
    setTimeout(() => {
      if (still()) enterReview();
    }, AUTO_REVIEW_MS);
  }, AUTO_REVIEW_WAIT);
}
/** 这张纸是悬停拉开的（移开就收），不是点了钉住的。 */
const peek = { chat: false, ledger: false };
/** 拉开一张纸（钉住；悬停拉开的另算 peek）。窄窗口两张纸在同一处：开这张收那张（renderChat 里看 lastPaper）。 */
function openPaper(which, { hover = false } = {}) {
  if (which === "chat") S.chatOpen = true;
  else S.ledgerOpen = true;
  peek[which] = hover;
  S.lastPaper = which;
}
/** 开 / 收左边那张「对话」（菜单「和她说话」那一页并进来了）。开时看的是对话那一格（不是棋录）。 */
function toggleChat(open = !S.chatOpen, { hover = false } = {}) {
  if (open) openPaper("chat", { hover });
  else {
    S.chatOpen = false;
    peek.chat = false;
  }
  // 换回对话那一格；不走那一格的点击（它会关掉右边正看着的以前那一局）
  if (open && S.sub !== "live") S.sub = "live";
  render();
  // preventScroll：纸刚开始滑进来时还在窗口外面，聚焦会把整张桌子（溢出藏起来的那一层）卷过去
  // 没有模型时没有输入框：焦点留在「对话」那个纸签上。悬停拉开的不抢焦点（手还在棋盘边上，键盘照旧给棋盘）
  if (hover) return;
  if (S.chatOpen && !noModel()) $("ask").focus({ preventScroll: true });
  else if (!S.chatOpen) $("chat-toggle").focus({ preventScroll: true });
}
/** 开 / 收右边那张「本局」（记谱；下完了是复盘）。下完了没在复盘（按过 Esc）时拉开就进复盘；复盘着收起、再拉开都照旧。 */
function toggleLedger(open = !S.ledgerOpen, { hover = false } = {}) {
  if (open && !S.review && reviewable()) {
    enterReview();
    peek.ledger = hover;
    render();
    return;
  }
  if (open) openPaper("ledger", { hover });
  else {
    S.ledgerOpen = false;
    peek.ledger = false;
  }
  queueMicrotask(layout);
  render();
  // 记谱从最新那几手看起（收着时画的那一次量不到高，滚不到底）
  if (S.ledgerOpen)
    requestAnimationFrame(() => {
      const list = document.querySelector("#gopanel .xq-moves");
      if (list) list.scrollTop = list.scrollHeight;
    });
  if (hover) return;
  if (!S.ledgerOpen) $("ledger-toggle").focus({ preventScroll: true });
}
/** @type {Record<string, { toggle: (open?: boolean, o?: { hover?: boolean }) => void, open: () => boolean }>} */
const PAPERS = { chat: { toggle: toggleChat, open: () => !!S.chatOpen }, ledger: { toggle: toggleLedger, open: () => !!S.ledgerOpen } };
/** 悬停纸签停这么久才拉开（鼠标去棋盘边上落子时擦过不算），移开纸这么久才收回。 */
const PEEK_IN = 300;
const PEEK_OUT = 500;
for (const [which, p] of Object.entries(PAPERS)) {
  const box = $(which);
  const tog = $(`${which}-toggle`);
  let tIn = 0;
  let tOut = 0;
  // 一次只开一张的窗口：另一张开着时悬停不拉开（不然鼠标擦过纸签就把钉住的那张换掉）
  const other = which === "chat" ? "ledger" : "chat";
  const hoverable = () =>
    matchMedia("(hover: hover)").matches && !(card.dataset.onePaper === "1" && PAPERS[other].open());
  // 点纸签：收着就拉开并钉住；悬停拉开着就钉住；钉住着就收起
  tog.addEventListener("click", () => {
    clearTimeout(tIn);
    if (p.open() && peek[which]) {
      peek[which] = false;
      render();
      return;
    }
    p.toggle();
  });
  tog.addEventListener("pointerenter", (e) => {
    if (e.pointerType !== "mouse" || !hoverable() || p.open()) return;
    clearTimeout(tIn);
    tIn = window.setTimeout(() => {
      if (!p.open() && hoverable() && tog.matches(":hover")) p.toggle(true, { hover: true });
    }, PEEK_IN);
  });
  tog.addEventListener("pointerleave", () => clearTimeout(tIn));
  box.addEventListener("pointerenter", () => clearTimeout(tOut));
  box.addEventListener("pointerleave", (e) => {
    if (e.pointerType !== "mouse" || !p.open() || !peek[which]) return;
    clearTimeout(tOut);
    tOut = window.setTimeout(() => {
      if (p.open() && peek[which] && !box.matches(":hover")) p.toggle(false, { hover: true });
    }, PEEK_OUT);
  });
  // 点了纸里任何东西、键盘进了纸里：钉住
  for (const ev of ["pointerdown", "focusin"])
    $(`${which}-panel`).addEventListener(ev, () => {
      if (!peek[which]) return;
      peek[which] = false;
      render();
    });
}

function renderKinds() {
  for (const b of document.querySelectorAll("#kinds [data-k]")) {
    const on = b.dataset.k === S.prefs.game;
    b.classList.toggle("on", on);
    b.setAttribute("aria-selected", String(on));
    b.tabIndex = on ? 0 : -1;
  }
  // 封着的那种棋：签右上角一个小圈（形状，不只靠颜色），悬停、读屏写「象棋（封盘）」
  for (const b of document.querySelectorAll("#kinds [data-k]")) {
    const k = /** @type {string} */ (b.dataset.k);
    const on = !!sealed[k] && k !== S.kind;
    b.classList.toggle("sealed", on);
    b.title = `${KIND_NAME[k]}${on ? "（封盘）" : ""}（Alt+${["gomoku", "go", "xiangqi"].indexOf(k) + 1}）`;
    b.setAttribute("aria-label", on ? `${KIND_NAME[k]}，封盘` : KIND_NAME[k]);
  }
  // 刚封的那一局：上沿下面一行「五子棋那一局封盘了（第 23 手）· 回去」
  const tip = $("ktip");
  const st = sealTip && sealed[sealTip.kind] ? sealTip : null;
  // 新局笺开着时笺里有一行「……那一局还封着 · 回去」，上沿下面这条不再出（笺收起后再出）
  tip.hidden = !st || sheetShown();
  if (st) {
    $("ktip-say").textContent = `${KIND_NAME[st.kind]}那一局封盘了（第 ${st.turn} ${GAME[st.kind].unit}）`;
    $("ktip-back").dataset.k = st.kind;
  }
  // 上沿「玩法 · 难度」：看记录、复盘、换一手时只是一行字
  const mb = $("modeline");
  const side = sideMode();
  // 启蒙、残局、游历里上沿那一格写的是进度（「第 2 / 5 题」），只是一行字；换玩法走玩法签
  // 刚下完的这一局在复盘：点得动，点了收起复盘回新局页（liveDoneReview）
  const plain = (!!(S.viewing || S.review || S.branch) && !liveDoneReview()) || side;
  mb.classList.toggle("plain", plain);
  mb.setAttribute("aria-disabled", String(plain));
  mb.setAttribute("aria-expanded", String(sheetShown()));
  // 换玩法在玩法签上（竖在最左一列）
  $("modes").setAttribute("aria-orientation", "vertical");
  renderModes();
}

/** 左边一列的玩法签现在亮哪个：棋盘上是什么（启蒙、残局、游历那一页，或者对弈、揭棋那一盘；还没开局按下一局的玩法）。 */
function railMode() {
  if (primerOn()) return which[S.kind];
  const a = playNow();
  const m = a.started && !a.over ? a.mode : modeShown();
  return m === "jieqi" ? "jieqi" : "play";
}

/**
 * 玩法签（宽、中窗口，和棋签一起竖在画面最左边）：这种棋有的几种玩法各一枚，现在棋盘上的那种一道朱线；
 * 对弈那一盘封着（走开去了残局、游历、启蒙）时，「对弈」右上角一枚小「封」印。窄窗口 CSS 藏着。
 */
function renderModes() {
  const box = $("modes");
  const modes = sheetModes(S.kind, { journeyOpen: !!JOURNEY[S.kind].data?.open, jieqi: canUse("jieqi") });
  const key = `${S.kind}|${modes.join(",")}`;
  if (box.dataset.k !== key) {
    box.dataset.k = key;
    box.replaceChildren(
      ...modes.map((m) => {
        const b = document.createElement("button");
        b.type = "button";
        b.setAttribute("role", "tab");
        b.dataset.rail = m;
        b.textContent = MODE_NAME[m] ?? m;
        b.setAttribute("aria-controls", "wrap");
        return b;
      }),
    );
  }
  const cur = railMode();
  const held = !!sealed[S.kind] && cur !== "play";
  for (const b of /** @type {NodeListOf<HTMLButtonElement>} */ (box.querySelectorAll("[data-rail]"))) {
    const m = /** @type {string} */ (b.dataset.rail);
    const on = m === cur;
    b.classList.toggle("on", on);
    b.setAttribute("aria-selected", String(on));
    b.tabIndex = on ? 0 : -1;
    const seal = m === "play" && held;
    b.classList.toggle("sealed", seal);
    b.setAttribute("aria-label", seal ? `${MODE_NAME[m]}，封盘` : MODE_NAME[m]);
    b.title = seal ? `回到对弈 · 那一局接着下（第 ${sealed[S.kind].turn} ${GAME[S.kind].unit}）` : `${MODE_NAME[m]}：${MODE_SAY[m] ?? ""}`;
  }
}

// ── 本局的对话：这一局的记录、问她 ─────────────────────────────

/** 记录里插一条「第几手」的分隔。 */
function sepTo(turn) {
  if (turn <= S.lastSep) return;
  const a = S.lastSep + 1;
  const u = GAME[S.kind].unit;
  S.feed.push({ kind: "mv", text: turn === a ? `第 ${turn} ${u}` : turn === a + 1 ? `第 ${a} ${u} · 第 ${turn} ${u}` : `第 ${a}–${turn} ${u}` });
  S.lastSep = turn;
}

function addEntry(entry, turn) {
  sepTo(turn ?? alt().moves);
  S.feed.push(entry);
  if (S.feed.length > 300) S.feed.splice(1, S.feed.length - 300);
}

function ask(text, preset, ply) {
  if (!alt().started) return;
  // 残局里不问（她的话是写死的那几句）
  if (primerOn() && which[S.kind] === "puzzle") return;
  if (primerOn()) {
    // 启蒙里问的：插件把这一课的规则原文给她，让她照着讲（docs/primer.md §8）
    const id = `a${++localAsk}`;
    addEntry({ kind: "you", text, via: "sidebar", id });
    send({ type: "primer-q", game: S.kind, text, lesson: pp().snapshot().lesson ?? null });
    render();
    return;
  }
  const id = `a${++localAsk}`;
  addEntry({ kind: "you", text, via: "sidebar", id });
  send({ type: "ask", text, ...(preset ? { preset } : {}), ...(ply ? { ply } : {}) });
  $("slow").hidden = true;
  render();
}

function onHer(m) {
  // 你在侧边栏点的「认了」（插件记进这一局，发回来写一行）
  if (m.you) {
    if (typeof m.text === "string" && m.text) addEntry({ kind: "you", text: m.text }, m.turn);
    return render();
  }
  // 她还在说时「本局」那份可能换走了（封盘切到别的棋、换一手）：还没说完的那一条到换走的那几份里找
  let feed = S.feed;
  let e = feed.find((x) => x.kind === "her" && x.id === m.id);
  for (const held of /** @type {(any[] | undefined)[]} */ ([...Object.values(/** @type {Record<string, any>} */ (sealed)).map((s) => s?.feed), /** @type {any} */ (S.branch)?.feed])) {
    if (e || !held) continue;
    e = held.find((x) => x.kind === "her" && x.id === m.id && x.thinking !== undefined && !x.settled);
    if (e) feed = held;
  }
  if (!e) {
    if (m.done && !m.text) return;
    // 开局的官话：先写「开阵。」「请。」，后面三个点跳着，她的话接在后面
    const lead = typeof m.lead === "string" ? m.lead : "";
    e = { kind: "her", id: m.id, text: lead, lead, thinking: true, long: m.kind === "hint" || m.kind === "review" };
    addEntry(e, m.turn);
  }
  if (typeof m.delta === "string") {
    e.text += m.delta;
    e.thinking = false;
  }
  if (m.done) {
    if (typeof m.text === "string" && m.text) e.text = (e.lead ?? "") + m.text;
    // 过时撤掉的（src/talk-pace.ts）：已经出的半句也收掉
    if (m.dropped) e.text = "";
    e.thinking = false;
    e.settled = true;
    if (m.see && typeof m.see.turn === "number" && typeof m.see.recordId === "string") e.see = { recordId: m.see.recordId, turn: m.see.turn, unit: GAME[S.kind].unit };
    if (!e.text) feed.splice(feed.indexOf(e), 1);
    else if (primerOn()) pp().hear(e.text);
  }
  render();
}

/** 她最新说的那一句（收起时棋盘下一行、窄窗口底下一条）。 */
function latestHer() {
  if (S.review) {
    const s = S.review.said[pointAt(S.review)?.turn ?? 0];
    if (s?.thinking && !s.text) return { thinking: true, text: "" };
    if (s?.text) return { text: s.text };
    if (s?.plain) return { text: s.plain };
    return null;
  }
  for (let k = S.feed.length - 1; k >= 0; k--) if (S.feed[k].kind === "her") return S.feed[k];
  return null;
}

// ── 以前的对局 ─────────────────────────────

function openRecord(rec) {
  if (!rec) {
    S.viewing = null;
    $("oldhead").hidden = true;
    $("oldfeed").textContent = "";
    addOldNote("这局的记录已经清掉了");
    // 列表下面只剩这一句（点开的局在右边那张笺里看）
    $("oldfeed").hidden = false;
    render();
    return;
  }
  $("oldfeed").hidden = true;
  if (rec.id === S.recordId && !playOf(S.kind).over) return closeRecord(true);
  if (S.branch) backToReview(false);
  dropReview();
  // 在启蒙、残局、游历里点开的：那一页停着（进度都留着），棋盘让给这一局
  if (primerOn()) {
    pp().stop();
    S.primerShown = false;
    if (S.prefs.mode !== "guide") S.prefs.mode = "play";
    savePrefs();
  }
  S.viewing = rec;
  seeAt = null;
  S.sub = "old";
  send({ type: "view", live: false });
  gm.hush();
  // 从棋录点开一局，直接进右边那张笺的复盘页
  if (S.menuOpen || S.menuPage) {
    S.menuOpen = false;
    S.menuPage = null;
  }
  enterReview();
  if (!S.review) render();
}

function addOldNote(text) {
  const box = $("oldfeed");
  box.textContent = "";
  const p = document.createElement("div");
  p.className = "e note";
  p.textContent = text;
  box.append(p);
}

function closeRecord(back = false) {
  if (!S.viewing) return;
  dropReview();
  S.viewing = null;
  seeAt = null;
  send({ type: "view", live: true });
  if (back) S.sub = "live";
  if (!S.paused) alt().resume();
  render();
}

/** 侧边栏「看那一手」：打开复盘停在那一手（五子棋、象棋；刚下完的这一局直接进，以前的等记录回来）。 */
function seeMove(see) {
  // 正在复盘的就是这一局：直接跳过去（以前又把它当「往局」打开一遍）
  const shown = S.viewing ? S.viewing.id : S.recordId;
  if (S.review && shown === see.recordId) {
    if (S.branch) backToReview(false);
    return setAt(see.turn);
  }
  const done = !S.branch && playOf(S.kind).over;
  if (done && !S.viewing && !S.review && see.recordId === S.recordId && reviewable()) {
    enterReview();
    if (S.review) return setAt(see.turn);
  }
  seeWant = see;
  send({ type: "record", id: see.recordId });
}

/** 「看那一手」要的记录回来了。 */
function seeOpen(rec) {
  const want = seeWant;
  seeWant = null;
  if (S.branch) backToReview(false);
  dropReview();
  gm.hush();
  S.viewing = rec;
  S.sub = "old";
  S.prefs.tab = "game";
  send({ type: "view", live: false });
  seeAt = null;
  // 五子棋、象棋、围棋（G4）都进复盘停在那一手
  enterReview();
  if (S.review) return setAt(want.turn);
  seeAt = Math.max(0, Math.min(rec.moves.length, want.turn));
  render();
}

// ── 画 ─────────────────────────────

function statusText() {
  // 新局笺在：这一盘是什么笺上写着；上沿不写字（新局页本身就是「等你开」），读屏照旧念「等待开局」
  if (sheetIdle() && !S.paused) return { text: "等待开局", win: false, quiet: true };
  if (!S.review && !S.viewing) {
    if (tip && tip.until > Date.now() && alt().started && !alt().over) return { text: tip.text, win: false };
    const st = alt().statusText();
    // 启蒙、残局、游历：挤的时候退到短的（kinds.js 的 sideShort）
    return st.short ? st : { ...st, short: sideShort(st.text) };
  }
  if (S.review) {
    // 象棋上沿多一个字（步）、按钮宽：写短一点
    if (S.review.game === "xiangqi") return { text: `复盘 · ${S.review.at} / ${S.review.moves.length} 步`, win: false };
    if (S.review.game === "go") return { text: `复盘 · ${S.review.at} / ${S.review.moves.length} 手`, win: false };
    return { text: `复盘 · 第 ${S.review.at} / ${S.review.moves.length} 手`, win: false };
  }
  // 「看那一手」：象棋的记录停在那一步
  if (S.viewing && seeAt !== null && gameOf(S.viewing) === "xiangqi") return { text: `记录 · 第 ${seeAt} / ${S.viewing.moves.length} 步`, win: false };
  return { text: `${whenText(S.viewing.meta.startedAt)} 的一局`, win: false };
}

/** 复盘的键盘提示。 */
const REVIEW_KEYS = "左右键一步步走";

function modeLine() {
  // 头一回复盘写出来；以后不写，悬停在上沿状态那一格（render 里）
  if (S.review) return !S.review.firstTime ? "" : REVIEW_KEYS;
  if (S.branch?.hand) return handModeLine();
  if (S.branch) return "接着下 · 指点（不算成绩）";
  if (S.viewing) {
    const m = S.viewing.meta;
    const res = m.result === null ? "没下完" : m.result === "draw" ? "和棋" : m.result === "you" ? "胜" : "负";
    const head = gameEntry(m.game).recordHead(m);
    return `${head}${modeText(m.mode, m.level).replace(" ", " · ")} · ${res}（${S.viewing.moves.length} ${gameEntry(m.game).unit}）`;
  }
  // 上沿不写打头的「对弈 · 」：「认真 · 指点」「棋逢对手」「认真 · 9 路」；菜单「新局」后面的小字照旧写全
  return alt().modeLine().replace(/^对弈 · /, "");
}

// ── 菜单里的页放不下（那时是侧边栏）：能滚的那块底下渐隐，浮一个「往下还有」 ──
const SCROLLERS = ["#feed", ".recs", "#p-review", "#rv-points", "#p-settings", "#p-ai", ".bond", "#p-stats", "#primer-page"];
/** 「往下还有」的 top：贴着滚动区底边（相对侧边栏），落在底下全透明的那 2rem 里（以前在底下让出的一条里）。 */
const moreTop = (bottom, h) => bottom - h - 2;
let moreFor = null;
function markOverflow() {
  const side = $("side");
  // 宽度变了、抽屉拉开了：收着的长说明再量一遍要不要「展开」
  measureFolds($("primer-page"));
  measureFolds($("p-settings"));
  measureFolds($("p-ai"));
  const btn = $("side-more");
  // 「往下还有」浮在滚动区底边渐隐的那一段里（以前底下让出一条放它，滚到底收回去，版面跳一下）。
  // 能滚的那几块里挑最高的一块：没滚到底时露字，滚到底只把字淡掉（data-off），位置、版面都不动
  // 先全量完、再一起改（以前量一块改一块，每改一次属性下一块的 getClientRects 就得重算样式和版面，
  // 量到过一次 52 ms；这几个属性只换遮罩，不动版面，先量后改结果一样）
  const seen = [];
  for (const sel of SCROLLERS)
    for (const el of side.querySelectorAll(sel)) {
      const shown = el.getClientRects().length > 0;
      const r = shown ? el.getBoundingClientRect() : null;
      const h = r ? r.height : 0;
      const can = shown && h > 40 && el.scrollHeight - el.clientHeight > 4;
      const below = can && el.scrollHeight - el.clientHeight - el.scrollTop > 4;
      // 往下滚过了，上沿也渐隐一段，字不会贴着「‹ 菜单」、× 那一行被硬切
      seen.push({ el, can, below, above: shown && h > 40 && el.scrollTop > 4, r });
    }
  // 「本局」那张纸里放不下时这一页自己滚（paper.css「笺里的字不出纸」），底边渐隐
  const pg = $("p-game");
  const pgBelow = pg.parentNode === $("chat-body") && pg.scrollHeight - pg.clientHeight - pg.scrollTop > 4;
  const sr = side.getBoundingClientRect();
  /** @type {{ el: HTMLElement, below: boolean, r: DOMRect }[]} */
  const scrollers = [];
  for (const x of seen) {
    x.el.toggleAttribute("data-more-below", x.below);
    x.el.toggleAttribute("data-more-above", x.above);
    // can 为真时一定量过（shown），r 不是 null
    if (x.can) scrollers.push(/** @type {typeof scrollers[number]} */ (x));
  }
  pg.toggleAttribute("data-more-below", pgBelow);
  // 复盘那张纸也是：放不下时整张在纸里滚，没到底时底边一层纸色渐隐 +「往下还有 ⌄」（不在侧边栏里，上面那一圈管不到）
  const rvp = $("p-review");
  const rvShown = rvp.parentNode === $("ledger-body") && rvp.getClientRects().length > 0;
  rvp.toggleAttribute("data-more-below", rvShown && rvp.scrollHeight - rvp.clientHeight - rvp.scrollTop > 4);
  let best = null;
  for (const x of scrollers) if (!best || x.r.height > best.r.height) best = x;
  moreFor = best?.below ? best.el : null;
  btn.hidden = !best;
  btn.toggleAttribute("data-off", !best?.below);
  if (best) {
    btn.style.top = `${moreTop(best.r.bottom - sr.top, btn.offsetHeight)}px`;
  }
}
$("side").addEventListener("scroll", () => markOverflow(), true);
$("p-game").addEventListener("scroll", () => markOverflow());
$("p-review").addEventListener("scroll", () => markOverflow());
new ResizeObserver(() => markOverflow()).observe($("side"));
// 「本局」那一页里的块（她的话、赌注、象棋那一块……）在 render 之后才长高时（字体到了、她的话写出来），
// 渐隐标记还是上一次量的（放不下却没标）。哪一块大小变了都重量一次
{
  const ro = new ResizeObserver(() => markOverflow());
  for (const c of $("p-game").children) ro.observe(c);
}

/**
 * 宽窗口上沿挤的时候：第一格带着「你执什么」放不下——第一格自己被截、把第二格挤成「对弈 · 棋…」、
 * 或者把右边的按钮挤出去——就退到不带执什么的那一份（悬停写全）。按钮都画完了再量。
 */
/** 上沿上次量的那一组（字、窗口宽、哪几个藏着）和量出来退成了什么：一样就照抄，不再量（量一次就是一回样式重算）。 */
let stripFit = { key: "", st: "", title: "", mb: "" };
function fitStrip(s) {
  const st = $("status");
  st.title = st.dataset.tip ?? "";
  const mb = $("modeline");
  const bar = $("bar");
  const key = JSON.stringify([s.text, s.short, s.quiet, st.textContent, mb.textContent, bar.textContent, [...bar.querySelectorAll("*")].map((e) => (/** @type {HTMLElement} */ (e).hidden ? 0 : 1)).join(""), bar.className, $("card").className, JSON.stringify($("card").dataset), innerWidth, innerHeight, rootEm(), !!S.review]);
  if (key === stripFit.key) {
    // 上次没退（字一样）就不重写：上沿里有关主名帖这类子节点，重写 textContent 会把它们抹成一串字
    if (st.textContent !== stripFit.st) st.textContent = stripFit.st;
    st.title = stripFit.title;
    if (mb.textContent !== stripFit.mb) mb.textContent = stripFit.mb;
    return;
  }
  fitStripNow(s, st, mb, bar);
  stripFit = { key, st: st.textContent ?? "", title: st.title, mb: mb.textContent ?? "" };
}
function fitStripNow(s, st, mb, bar) {
  // 只给读屏的（.sr-only，1px 宽）不算挤
  const over = (e) => e.getClientRects().length > 0 && !e.classList.contains("sr-only") && e.scrollWidth > e.clientWidth + 1;
  const tight = () => over(st) || over(mb) || bar.scrollWidth > bar.clientWidth + 1;
  if (!tight()) return;
  if (s.short && s.short !== s.text && !s.quiet) {
    st.textContent = s.short;
    st.title = s.text;
    if (!tight()) return;
  }
  // 第一格退了还挤，第二格从后往前一项项去掉（「第 1 / 6 题 · 试试看」→「第 1 / 6 题」），
  // 不截半个词；悬停（title）写全
  const parts = mb.textContent.split(" · ");
  for (let n = parts.length - 1; n >= 1 && over(mb); n--) mb.textContent = parts.slice(0, n).join(" · ");
  // 760 宽附近复盘时上沿挤，先不写第二格的键盘提示（「左右键一步步走」）。
  // 现在「‹ 上一步」「下一步 ›」这些按钮不在上沿了（纸签），不用再收成箭头
  if (!(bar.scrollWidth > bar.clientWidth + 1)) return;
  if (S.review) mb.textContent = "";
}

/** 她的提议（出师、换一档、让子）：挂到她那一句底下（#herline-offer），不占上沿。按钮还是那几个，只是换个地方挂（点了照旧）。 */
const OFFERS = ["grad", "shift", "hcoffer"];
function placeOffers() {
  const to = $("herline-offer");
  for (const id of OFFERS) {
    const b = $(id);
    if (b.parentNode !== to) to.append(b);
  }
}

/**
 * 游历关主那一关（变体二）：上沿「关主「捉弄」」写朱色书法；
 * 这一关刚摆好时盘中竖着起大字「关主」（web/feel-end.js 的 playBossMark），停住时大字左下按一枚朱印（关主的名字，#bossseal），
 * 化开以后印落到盘左上角（右上角留给终局的印），这一关下完前一直在。关了再开接着下的不再播，印直接在盘角。
 */
const bossSeen = new Set();
let bossPlaying = null;
function renderBoss(s) {
  const b = s.boss && !S.review && !S.viewing ? s.boss : null;
  const seal = $("bossseal");
  if (!b) {
    seal.hidden = true;
    return;
  }
  const st = $("status");
  if (s.text.endsWith(" · 关主")) {
    st.textContent = s.text.slice(0, -2);
    const n = document.createElement("span");
    n.className = "bossname";
    n.textContent = `关主「${b.name}」`;
    st.append(n);
    // 名帖上写这位关主的品（「关主「捉弄」· 通幽」）：从她那一级在梯子上的位置换（web/pins.js 的 bossPinName），只是一句话，不报数
    if (b.pin) {
      const pn = document.createElement("span");
      pn.className = "bosspin";
      pn.textContent = `· ${b.pin}`;
      st.append(pn);
    }
  }
  if (seal.dataset.name !== b.name) {
    seal.textContent = "";
    for (const ch of b.name) seal.append(Object.assign(document.createElement("span"), { textContent: ch }));
    seal.dataset.name = b.name;
  }
  if (b.fresh && b.ready && !bossSeen.has(b.key)) {
    bossSeen.add(b.key);
    bossPlaying = b.key;
    seal.hidden = true;
    seal.dataset.at = "mid";
    const m = motion();
    playBossMark(feel, {
      motion: m,
      onSeal: () => {
        seal.hidden = false;
        if (m === "off") seal.dataset.at = "corner";
      },
      onDone: () => {
        bossPlaying = null;
        seal.hidden = false;
        seal.dataset.at = "corner";
      },
    });
    return;
  }
  if (bossPlaying === b.key) return;
  if (b.ready || !b.fresh) {
    seal.hidden = false;
    seal.dataset.at = "corner";
  }
}

// ── 重画：render()、棋盘、按钮、键位提示 ───────────────────

/** 攒着重画：held 里 render() 只记一笔，最外一层放开时画一次（开局那一下好几处都要重画，画一次就够，棋盘才能马上滑）。 */
let renderHeld = 0;
let renderOwed = false;
/** 攒着的时候排过版：画完再起滑（playSlide 要量画完以后的纸签、摆件藏没藏）。 */
let slideOwed = false;
function heldRender(/** @type {() => void} */ fn) {
  renderHeld++;
  try {
    fn();
  } finally {
    if (--renderHeld === 0) {
      if (renderOwed) {
        renderOwed = false;
        render();
      }
      if (slideOwed) {
        slideOwed = false;
        playSlide();
      }
    }
  }
}

function render() {
  if (renderHeld) {
    renderOwed = true;
    return;
  }
  syncMenuPause();
  for (const g of /** @type {const} */ (["gomoku", "go", "xiangqi"])) limitNow[g] = limitOf(S.prefs, g);
  syncClock();
  renderTimeSeals();
  syncJourneySky();
  // 菜单开着（含菜单里点进去的页）：「环境」和曲压低、压沉；换了棋种，曲跟着换组
  sound.duck(S.menuOpen || !!pageNow());
  if (!dry) music.sync();
  const s = statusText();
  $("status").textContent = s.text;
  $("status").classList.toggle("sr-only", !!s.quiet);
  // 悬停：复盘时是键盘提示（fitStrip 量挤不挤时照这个还原）
  $("status").dataset.tip = S.review ? REVIEW_KEYS : "";
  renderBoss(s);
  const ml = modeLine();
  // 她的提议（出师、换一档、让子）出不出
  $("grad").hidden = !graduated || S.prefs.mode !== "guide" || !!S.viewing || !!S.review;
  const so = shiftOffer && shiftOffer.game === S.kind && S.prefs.mode === "play" && S.prefs.level !== shiftOffer.level && !S.viewing && !S.review ? shiftOffer : null;
  $("shift").hidden = !so;
  if (so) {
    $("shift").textContent = `换成${LEVEL_NAME[so.level]}`;
    $("shift").title = `下一局起用「${LEVEL_NAME[so.level]}」`;
  }
  const ho = hcOffer && S.kind === hcOffer.game && !S.viewing && !S.review && !S.branch ? hcOffer : null;
  $("hcoffer").hidden = !ho;
  if (ho && ho.game === "go") {
    // 围棋（G4）：「她让 3 子」「你让 2 子」「分先」
    $("hcoffer").textContent = ho.handicap ? `${ho.giver === "her" ? "她" : "你"}让 ${ho.handicap} 子` : "分先";
    $("hcoffer").title = go.inProgress() ? "下一局起照这个让子" : "现在就照这个让子重新开一局";
  } else if (ho) {
    $("hcoffer").textContent = ho.handicap === "none" ? "不让子" : `${ho.giver === "her" ? "她" : "你"}${HANDICAP_NAMES[ho.handicap]}`;
    $("hcoffer").title = xq.inProgress() ? "下一局起照这个让子" : "现在就照这个让子重新开一局";
  }
  placeOffers();
  $("status").classList.toggle("win", s.win);
  const busy = S.viewing ? gm.thinking : alt().thinking;
  $("status").classList.toggle("thinking", busy && !S.paused);
  $("modeline").textContent = ml;
  // 悬停写全（宽窗口里也可能截成「……」），照实写点了干什么：
  // 复盘、看往局、换一手时，刚下完的这一局点了收起复盘回新局页（liveDoneReview），别的点了不动；
  // 启蒙、残局、游历里点了不动；对局、新局页上点了改下一局的玩法、难度
  const back = liveDoneReview() ? "点了回新局页" : "";
  const what = S.review || S.viewing || S.branch ? back : sideMode() ? "" : "点了改下一局的玩法、难度";
  $("modeline").title = ml ? (what ? `${ml}（${what}）` : ml) : what;
  $("board").classList.toggle("thinking", busy);
  if (alt() !== xqp && alt() !== gop && alt() !== xqj && alt() !== goj) {
    $("primer-list").hidden = true;
    $("board").hidden = false;
  }
  renderActs();
  renderSeal();
  renderBoard();
  renderSlip();
  renderSide();
  renderMenu();
  renderDesk();
  renderHerline();
  renderChat();
  renderKinds();
  renderSheet();
  renderAgain();
  renderIntro();
  fitStrip(s);
  placeSlips();
  trackMove();
  sendSnap();
  // 只是菜单开着停的：菜单盖着棋盘，收起就接着下，不出「暂停了」那一块
  $("paused").hidden = !S.paused || pauseWhy() === "menu";
  if (S.paused) {
    // 停着时三处里至少有一处，why 不是 null
    const why = /** @type {string} */ (pauseWhy());
    $("paused").dataset.why = why;
    $("paused-why").textContent = why === "you" ? "你按了暂停，棋先停着。" : "电脑全屏了或开着打游戏模式，棋先停着。";
  }
  markOverflow();
}

function renderBoard() {
  // 围棋、象棋的那一盘自己会摆记录（象棋停在「看那一手」那一步）；五子棋照下面画
  const rec = S.viewing && !S.review ? PLAY[gameOf(S.viewing)] : null;
  if (rec?.drawRecord) return rec.drawRecord(S.viewing, seeAt);
  if (!S.viewing && !S.review) return alt().drawBoard();
  if (S.review?.game === "go") {
    const rv = S.review;
    const base = { size: rv.size, handicap: rv.handicap, komi: rv.komi, moves: rv.moves };
    const line = goLineAt(rv);
    // 摆出该下的：一手一手摆，摆到第 lineStep 手（web/review/page.js）
    if (rv.show === "line" && line) return go.drawReview({ ...base, at: rv.at - 1, line: shownLine(rv), step: lineStep(rv) });
    return go.drawReview({ ...base, at: rv.at, own: rv.show === "own" ? (rv.an[rv.at]?.own ?? null) : null, good: pointAt(rv)?.kind === "good", walk: rv.walk ?? null });
  }
  if (S.review?.game === "xiangqi") {
    const rv = S.review;
    // 揭棋：停在最后一步（这一局下完的样子）时扣着的子是翻开的，同下完那一刻、同看往局（以前下完翻开，
    // 一进复盘又扣回去，看着像闪一下）；往前翻照那时的样子扣着，「全部翻开」照旧
    const base = { fen: rv.fen, moves: rv.moves, you: rv.you, jieqi: rv.jieqi ?? null, reveal: !!rv.reveal || rv.at === rv.moves.length };
    const ply = rv.plies[rv.at];
    if (rv.show === "mate" && rv.mate) return xq.drawReview({ ...base, at: rv.mate.from, line: rv.moves.slice(rv.mate.from) });
    // 摆出该走的：一步步摆，摆到第 lineStep 步；这一步画来处和箭头
    if (rv.show === "line" && ply?.line?.length) return xq.drawReview({ ...base, at: rv.at - 1, line: shownLine(rv), step: lineStep(rv) });
    // 再想一手：还在想时退回你走之前（选着的子、能走的点）；想对了摆你这次走的（好棋的圆相）
    const rt = retryLive(rv);
    if (rt) {
      const pos = xqPos(rv.fen, rv.moves, rv.at - 1);
      const targets = rt.sel === null ? [] : pos.legalMoves().filter((m) => (m & 127) === rt.sel).map((m) => m >> 7);
      // 标她上一步（你要应的那一步），以前 noLast 不标
      // 你原来那一步也标上：起点虚线圈、落点淡子朱笔划掉；选着子时不标，免得和能走的点混在一起
      return xq.drawReview({ ...base, reveal: false, at: rv.at - 1, selected: rt.sel, targets, crossed: rt.sel === null ? rv.moves[rv.at - 1] : -1 });
    }
    const rf = retryFound(rv);
    if (rf) return xq.drawReview({ ...base, moves: [...rv.moves.slice(0, rv.at - 1), rf.move], at: rv.at, good: true });
    // 争一手没翻案：罚你的那条线（从你这一手以后）
    const punish = contestLine(rv);
    if (punish) return xq.drawReview({ ...base, at: rv.at, line: shownLine(rv), step: lineStep(rv) });
    return xq.drawReview({ ...base, at: rv.at, good: pointAt(rv)?.kind === "good", walk: rv.walk ?? null });
  }
  if (S.review) {
    const rv = S.review;
    const k = rv.at;
    const n = rv.moves.length;
    // 再想一手：还在想时退回你下之前（不标上一手）；想对了摆你这次下的，画好棋的圆相
    const rt = retryLive(rv);
    const rf = rt ? null : retryFound(rv);
    if (rt || rf) {
      const list = rf ? [...rv.moves.slice(0, k - 1), rf.move] : rv.moves.slice(0, k - 1);
      // 还在想：原来那一手淡淡摆着、朱笔划掉；鼠标下一颗你的虚影（看得出是要在盘上下）
      const think = rt && rt.state === "ask";
      return view.draw({
        cells: cellsOf(list, list.length),
        moves: -1,
        line: null,
        dots: true,
        numbers: true,
        moveList: list,
        ring: rf ? rf.move : null,
        goodMark: rf ? rf.move : null,
        should: [],
        crossed: rt ? { cell: rv.moves[k - 1], color: colorAt(k - 1) } : null,
        hover: think ? S.retryHover : null,
        ghost: think ? colorAt(k - 1) : 0,
      });
    }
    const cells = cellsOf(rv.moves, k);
    const last = rv.moves[n - 1];
    const line = k === n && rv.five ? fiveThrough(cells, last % SIZE, Math.floor(last / SIZE), colorAt(n - 1)) : null;
    // 朱圈是正在看的那一手；你这手不好、开着「摆出该下的」时，该下的那一点摆一颗子、加粗的石青虚线圈（只一手不带号）。
    // 争一手罚你的那条线一手一手摆（同象棋、围棋），摆着时盘上真子的手数拿掉，免得和线上的号混在一起
    const best = rv.show === "line" ? gomokuBest(rv) : null;
    const punish = best ? null : shownLine(rv);
    const kp = lineStep(rv);
    return view.draw({
      cells,
      moves: -1,
      line,
      dots: true,
      lineBy: rv.meta?.result === "her" ? "her" : "you",
      numbers: !punish,
      moveList: rv.moves.slice(0, k),
      ring: k ? rv.moves[k - 1] : null,
      goodMark: k && pointAt(rv)?.kind === "good" ? rv.moves[k - 1] : null,
      // 复盘又走了一手（web/review/index.js 的 setAt）：只走一手时那颗子落定 / 淡掉
      walk: rv.walk ?? null,
      should: best
        ? [{ s: best.cell, n: 1, color: colorAt(k - 1), cur: true, total: 1 }]
        : (punish?.slice(0, kp).map((s, j) => ({ s, n: j + 1, color: colorAt(k + j), cur: j + 1 === kp, total: punish.length })) ?? []),
    });
  }
  if (S.viewing) {
    const cells = new Int8Array(SIZE * SIZE);
    const list = S.viewing.moves.map((m) => m.cell);
    list.forEach((c, k) => (cells[c] = colorAt(k)));
    const last = list.at(-1);
    const line =
      last !== undefined && S.viewing.meta.result && S.viewing.meta.result !== "draw"
        ? fiveThrough(cells, last % SIZE, Math.floor(last / SIZE), colorAt(list.length - 1))
        : null;
    return view.draw({ cells, moves: -1, line, dots: true, lineBy: S.viewing.meta.result === "her" ? "her" : "you", numbers: true, moveList: list });
  }
}

function setBtn(b, text, { on = true, disabled = false, primary = false } = {}) {
  b.hidden = !on;
  b.textContent = text;
  // fitStrip 挤的时候收成箭头写的名字，每次重摆先清掉
  b.removeAttribute("aria-label");
  b.title = "";
  b.disabled = disabled;
  b.classList.toggle("ink", primary);
}

/** 几种玩法各一句（侧边栏开场那一块）。 */
const MODE_SAY = {
  play: "认真下一盘，难度照你挑的",
  guide: "她看着你下，下坏了拦你一下，能要提示",
  puzzle: "给一个局面，几步之内分胜负",
  primer: "从头教，一课几道小题",
  journey: "一趟六层小关，顶上她当关主",
  jieqi: "除了将帅都扣着，走一步翻一个",
};
const MODE_NAME = { play: "对弈", guide: "指点", puzzle: "残局", primer: "启蒙", journey: "游历", jieqi: "揭棋" };
const INTRO_SAY = { gomoku: "来一盘？想怎么下，在左边挑。", go: "下围棋？左边挑路数、让几子，挑好了就开始。", xiangqi: "来盘象棋？左边挑执红执黑，挑好了就开始。" };

/** 侧边栏开场：没开局、这一局还没话的时候。 */
/**
 * 游历一关下完、终局留着：大字和印播完以后，盘边第三个纸签（下一关、看这一趟）朱色一晕一晕（.beckon，
 * 动效「少」「关」只描一圈朱边不动）。以前棋盘下沿还浮一行「点「下一关」或棋盘往下走」，有了题签以后拿掉了。
 */
function renderGoHint() {
  const text = primerOn() && !S.viewing && !S.review ? (pp().goHint?.() ?? "") : "";
  const live = !!text && !$("board").hidden && !endFx?.live() && !$("seal").classList.contains("waiting");
  $("act3").classList.toggle("beckon", live);
}

function renderIntro() {
  const show = sheetIdle() && S.sub === "live" && !S.feed.some((e) => e.kind !== "mv") && !S.primerAsking;
  $("intro").hidden = !show;
  if (!show) return;
  $("intro-say").textContent = INTRO_SAY[S.kind];
  const jOpen = !!JOURNEY[S.kind].data?.open;
  const dl = $("intro-modes");
  dl.replaceChildren();
  for (const m of sheetModes(S.kind, { journeyOpen: jOpen, jieqi: canUse("jieqi") })) {
    const dt = document.createElement("dt");
    dt.textContent = MODE_NAME[m] ?? m;
    const dd = document.createElement("dd");
    dd.textContent = MODE_SAY[m] ?? "";
    dl.append(dt, dd);
  }
}

/**
 * 这一局的按钮：字照场景（renderActs_ 定），再收一下——新局、开始、再来一局是主按钮（朱墨）；悔棋的次数写小。
 */
function renderActs() {
  renderActs_();
  // 第三个是「求和」（三种棋下着时）：点了先问一句，不走新局那条路
  $("act3").dataset.act = $("act3").textContent === "求和" ? "draw" : "";
  const acts = [$("act1"), $("act2"), $("act3")];
  for (const b of acts) {
    const t = b.textContent;
    // 别的按钮是这一条的主按钮（围棋点目的「定胜负」）时「新局」不再抢朱色
    const other = acts.some((x) => x !== b && !x.hidden && x.classList.contains("ink"));
    b.classList.toggle("red", /^(新局|开始|再来一局)$/.test(t) && !other);
    // 悔棋（3）：次数写成一个小圈（括号藏起来，字还是「悔棋（3）」，读屏照念）
    const n = /^悔棋（(\d+)）$/.exec(t);
    if (n) {
      b.innerHTML = `悔棋<span class="cnt"><i>（</i>${n[1]}<i>）</i></span>`;
      continue;
    }
    // 「再来一局」只剩纸签这一个（棋盘下面那一条拿掉了），悬停写回车也行
    if (t === "再来一局" && b.id === "act3") b.title = "再来一局（回车）";
  }
}
function renderActs_() {
  const [a1, a2, a3] = [$("act1"), $("act2"), $("act3")];
  // 没开局（新局笺在）：上沿不放灰着的悔棋、认输和第二个「开始」
  $("bar").toggleAttribute("data-idle", sheetIdle() && !primerOn());
  $("act4").hidden = true;
  $("act5").hidden = true;
  const stepEl = $("act-step");
  stepEl.hidden = true;
  if (S.review) {
    const u = gameEntry(S.review.game).unit;
    // 一步步摆着那条线（该下的、罚你的）：这两个钮走这条线，中间写摆到第几手
    const line = shownLine(S.review);
    if (line && line.length > 1) {
      const k = lineStep(S.review);
      setBtn(a1, "‹", { disabled: k <= 1 });
      setBtn(a2, "›", { disabled: k >= line.length });
      a1.title = `退一${u}（←）`;
      a1.setAttribute("aria-label", `退一${u}`);
      a2.title = `摆下一${u}（→）`;
      a2.setAttribute("aria-label", `摆下一${u}`);
      stepEl.hidden = false;
      stepEl.textContent = `${k} / ${line.length}`;
      stepEl.title = `摆到第 ${k} ${u}，一共 ${line.length} ${u}`;
    } else {
      setBtn(a1, `‹ 上一${u}`, { disabled: S.review.at <= 0 });
      setBtn(a2, `下一${u} ›`, { disabled: S.review.at >= S.review.moves.length });
    }
    if (S.review.src === "old") setBtn(a3, "回到这一局 ›");
    else setBtn(a3, "再来一局", { primary: true });
    return;
  }
  if (S.viewing) {
    setBtn(a1, "看复盘", { disabled: !S.viewing.moves.length });
    // 象棋：导出棋谱（中文记谱 + PGN）；围棋：SGF（G4）
    setBtn(a2, "导出棋谱", { on: gameEntry(gameOf(S.viewing)).canExport, disabled: !S.viewing.moves.length });
    setBtn(a3, "回到这一局 ›");
    return;
  }
  alt().renderActs(a1, a2, a3, setBtn, false);
  // 围棋的「停一手」：下着时多一枚纸签
  const ps = alt().passSlip?.() ?? null;
  $("act4").hidden = !ps;
  /** @type {HTMLButtonElement} */ ($("act4")).disabled = !!ps?.disabled;
  // 指点局下着：多一枚「退出指点」
  $("act5").hidden = !alt().canLeaveGuide?.();
  // 启蒙、残局：「下一课」「下一题」侧边栏有大按钮、棋盘边上有一行，上沿不再放第三个
  const st = primerOn() && !S.viewing && !S.review ? pp().nextStep?.() : null;
  if (st && !st.disabled) {
    const name = st.label.replace(/\s*→$/, "");
    for (const a of [a1, a2, a3]) if (a.textContent.replace(/\s*→$/, "") === name) setBtn(a, "", { on: false });
  }
}

// ── 印章、再来一盘、终局卡、「确定吗？」小笺 ───────────────────

/**
 * 一局完了右上角盖一方印：胜（白文朱印）、负、和棋（墨框印）。
 * 正在下的那一局（对弈、指点）刚下完时，先起终局大字（web/feel-end.js），印是大字化开时压下去的那一方；
 * 复盘、看以前的局、换一手试试、启蒙里的那一盘、封盘回来都不播，印直接在。
 */
function renderSeal() {
  renderSeal_();
  placeSeal();
}

/**
 * 印放在哪：以前固定在盘的右上角（top 4%、right 4%），窄窗口压着最右两列的坐标和第一行，
 * 宽窗口象棋挨着第 9 列。现在印的左边让过最右一列（子的半径再空一点），上边和第一行的子顶齐，多出来的骑在盘边上（像骑缝印）；
 * 只在 #wrap 看得见的地方里（窄窗口右边桌子窄，往回收，最多压到最右一列子的边）。算不出（棋盘藏着）就照 CSS。
 */
function placeSeal() {
  colophonSqueezed = false;
  const seal = $("seal");
  seal.style.left = seal.style.top = seal.style.right = "";
  if (seal.hidden) return;
  try {
    const a = alt();
    const at = (i) => ((p) => (Array.isArray(p) ? p : [p.x, p.y]))(a?.pointOf ? a.pointOf(i) : view.pointOf(i));
    const side = $("stage").clientWidth;
    const [x0, y0] = at(0);
    const [x1] = at(1);
    const step = Math.abs(x1 - x0);
    if (!side || !step || !Number.isFinite(x0)) return;
    const gl = Math.min(x0, side - x0);
    // 第一行（画布上最上面那一行）的 y：象棋你执红时格子 0 在最下面
    const top = Math.min(y0, $("stage").clientHeight - y0);
    const w = seal.offsetWidth;
    const room = ($("wrap").clientWidth - side) / 2 + side; // 从盘左边算，#wrap 右边在哪
    let left = Math.min(side - gl + step * 0.5 + 3, room - w - 4);
    // 拉开「本局」（记谱、复盘）时那一栏字紧挨着棋盘右框，印（和跟着它的落款）竖在中间挤：挪到棋盘左边的桌面上。左边放不下就照旧
    if (S.ledgerOpen && !$("ledger").hidden) {
      const sr = $("stage").getBoundingClientRect();
      const flip = -w - 10;
      if (sr.left + flip >= 4) {
        // 左上角是她的罐（棋盒）。先试让到它底下；落款那样会碰到左下的纸签，就试不让（只许蹭着罐沿 8 像素以内）；都不行就不挪（照旧在右边）
        const wr = $("wrap").getBoundingClientRect();
        const sealX = sr.left - wr.left + flip;
        const y0 = sr.top - wr.top + Math.max(2, top - step * 0.5);
        // 只看棋盘左边的（她的罐在左上；右边的茶壶、竹简不算）
        const boardL = sr.left - wr.left;
        const her = propsLast.filter((p) => p.type !== "incense" && p.x < boardL).reduce((a, p) => (!a || p.y < a.y ? p : a), null);
        const hRight = her ? (her.type === "bowl" ? her.x + her.r : her.x + her.w / 2) : -Infinity;
        const hBottom = her ? (her.type === "bowl" ? her.y + her.r : her.y + her.h / 2) : -Infinity;
        // 落款的高：藏着时用上一次量的（不然藏了量出 0、下一回又放得下，来回闪）
        const colEl = $("colophon");
        if (!colEl.hidden && colEl.offsetHeight) colophonH = colEl.offsetHeight;
        const colH = endCard ? colophonH + 6 : 0;
        const sl = $("slips").getBoundingClientRect();
        const slipsLeft = $("slips").dataset.dir === "v" && sl.width > 0 && sealX < sl.right - wr.left + 4;
        const fits = (y) => !slipsLeft || y + seal.offsetHeight + colH <= sl.top - wr.top - 6;
        const tries = [];
        if (sealX < hRight + 4) tries.push(Math.max(y0, hBottom + 8));
        if (sealX >= hRight - 8 || y0 >= hBottom) tries.push(y0);
        // 连落款放不下：只挪印，落款这会儿不出（印说的是谁胜，要紧；落款是日子、时辰）
        let y = tries.find(fits);
        colophonSqueezed = false;
        if (y === undefined && colH) {
          y = tries.find((t) => (!slipsLeft || t + seal.offsetHeight <= sl.top - wr.top - 6));
          colophonSqueezed = y !== undefined;
        }
        if (y !== undefined) {
          seal.style.left = `${Math.round(flip)}px`;
          seal.style.right = "auto";
          seal.style.top = `${Math.round(y - (sr.top - wr.top))}px`;
          return;
        }
      }
    }
    seal.style.left = `${Math.round(left)}px`;
    seal.style.right = "auto";
    seal.style.top = `${Math.round(Math.max(2, top - step * 0.5))}px`;
  } catch {
    seal.style.left = seal.style.top = seal.style.right = "";
  }
}

function renderSeal_() {
  const seal = $("seal");
  let text = "";
  if (S.review) {
    const r = S.review.meta.result;
    if (S.review.at === S.review.moves.length) text = r === "you" ? "胜" : r === "her" ? "负" : r === "draw" ? "和棋" : "";
  } else if (S.viewing) {
    const r = S.viewing.meta.result;
    text = r === "you" ? "胜" : r === "her" ? "负" : r === "draw" ? "和棋" : "";
  } else text = alt().seal();
  // 游历一关刚下完：照对局终局一样起大字（印写「过关」「未过」，打通这一趟「通关」）
  const jEnd = primerOn() ? (alt().takeEnd?.() ?? null) : null;
  const fresh = endFresh ?? jEnd;
  endFresh = null;
  if (seal.dataset.text === text) return;
  // 换了字（新局、去复盘、换棋）：还在播的大字跳到最后
  if (endFx?.live()) endFx.end();
  endFx = null;
  holdStatus(false);
  seal.dataset.text = text;
  seal.hidden = !text;
  seal.className = text ? sealStyleOf(text) : "";
  const [a, b] = seal.children;
  a.textContent = text[0] ?? "";
  b.textContent = text[1] ?? "";
  const live = !S.review && !S.viewing && !S.branch && (jEnd ? true : !primerOn()) && !S.primerGame;
  if (!fresh || !text || !live || fresh.game !== S.kind) return;
  const scene = fresh.result === "you" ? "win" : fresh.result === "draw" ? "draw" : fresh.resigned ? "resign" : "lose";
  // 等这一次 render 画完棋盘（最后一手的落下已经起了），再起大字：它会等那一手落定
  seal.classList.add("waiting");
  // 上沿的结果等大字砸下那一刻再亮；字已经写进 #status，读屏照旧马上念
  holdStatus(true);
  queueMicrotask(() => {
    if (seal.dataset.text === text) {
      // 其实播了，可大字画在棋盘正中，
      // 那张纸盖住棋盘右半边，大字和墨被挡掉一大半。拉开着就先收起来；大字和印播完，autoReview 照旧再拉开、换到复盘
      if (S.chatOpen || S.ledgerOpen) {
        S.chatOpen = false;
        S.ledgerOpen = false;
        render();
      }
      // 象棋另在盘面上贴一层很淡的硝烟
      // 游历：一关过了大字写「过」，打通这一趟才是「胜」（jEnd.big）
      endFx = playEnd(feel, { scene, text: jEnd?.big, seal, onDone: renderAgain, onLand: () => holdStatus(false), haze: S.kind === "xiangqi", cine });
      // 这一局刚下完，大字和印播完以后去复盘（renderAgain 里）；游历没有复盘
      if (!jEnd) autoReviewArm = true;
      renderAgain();
    } else {
      seal.classList.remove("waiting");
      holdStatus(false);
    }
  });
}

/**
 * 终局时上沿那一行先藏着：连五、将死那一手一落，上沿马上写「你赢了！」，大字出来时已经没有悬念。
 * 只藏看得见的（透明），字照写（#status 是 role=status，读屏马上念；测试读字也照旧）；大字砸下那一刻（playEnd 的 onLand）淡出来。
 */
function holdStatus(on) {
  $("status").classList.toggle("hold", on);
}

/**
 * 下完了：终局大字和印播完（含「少」「关」、被跳过）以后的收尾——题跋笺、落款，现在接着去复盘。
 * 棋盘下面「下完了 · 回车 再来一局」那一条拿掉了，
 * 只留纸签「再来一局」（和下着时第三个纸签同一个位置）。「下完了」上沿、印、题跋已经写着；「回车」：棋盘上回车照旧开下一局
 * （复盘着在 reviewKey 里接），写在纸签的悬停和按键提示里。点棋盘本身照旧不开新局。
 */
function renderAgain() {
  const over = alt().started && alt().over;
  // 题跋笺、落款：和这一条同一个时机（大字和印播完以后），只是不管新局笺开没开、棋盘藏没藏
  // 下完了会自动复盘这一局，复盘着照旧留着（落款跟着印：复盘停在别的手、印收起时落款也收）
  const done = over && !primerOn() && !S.primerGame && !(S.review && S.review.src !== "live") && !S.viewing && !S.branch && !S.xqBranch && !S.goBranch && !endFx?.live() && !$("seal").classList.contains("waiting");
  renderEndCard(done && endCard?.game === S.kind ? endCard : null);
  renderGoHint();
  if (done && endThen) {
    // 认负另开：大字和印播完回新局页，不去复盘
    const then = endThen;
    endThen = null;
    autoReviewArm = false;
    queueMicrotask(then);
  } else if (done && autoReviewArm) {
    autoReviewArm = false;
    queueMicrotask(autoReview);
  }
}
/** 这一局下完、大字和印播完以后接着做的（认负另开回新局页，menu/sheet.js）；开新局时作废。 */
let endThen = null;

/**
 * 一盘下完的收尾：
 * 甲 右边「本局」复盘那一页头上一张题跋笺（书法一行 + 小字一行 + 收进棋谱本；不在复盘时多一个「复盘」）；乙 棋盘上那枚印的正下方竖着一行落款。
 */
function renderEndCard(d) {
  const box = $("endcard");
  const col = $("colophon");
  box.hidden = !d;
  col.hidden = !d || $("seal").hidden || colophonSqueezed;
  if (!d) {
    box.dataset.key = "";
    return;
  }
  const kept = S.albumAdded && S.albumAdded.recordId === S.recordId ? S.albumAdded : null;
  // 复盘着（它就在复盘页头上）不用再挂「复盘」
  const inRv = !!S.review;
  const key = [d.game, d.moves, d.result, S.recordId ?? "", kept?.id ?? "", kept?.error ?? "", inRv].join("|");
  if (box.dataset.key !== key) {
    box.dataset.key = key;
    box.textContent = "";
    const head = document.createElement("div");
    head.className = "endcard-head";
    head.textContent = endHead(d);
    const facts = document.createElement("div");
    facts.className = "endcard-facts";
    facts.textContent = endFacts(d, d.ms);
    const links = document.createElement("div");
    links.className = "endcard-links";
    const rv = document.createElement("button");
    rv.type = "button";
    rv.className = "link";
    rv.textContent = "复盘";
    rv.addEventListener("click", () => {
      S.prefs.tab = "review";
      savePrefs();
      if (reviewable()) enterReview();
      else render();
    });
    if (!inRv) links.append(rv);
    if (S.recordId) {
      if (!inRv) links.append(document.createTextNode(" · "));
      if (kept?.id) links.append(document.createTextNode("已收进棋谱本"));
      else {
        const keep = document.createElement("button");
        keep.type = "button";
        keep.className = "link";
        keep.textContent = "收进棋谱本";
        keep.addEventListener("click", () => send({ type: "album-add", recordId: S.recordId }));
        links.append(keep);
        if (kept?.error) links.append(document.createTextNode(` ${kept.error}`));
      }
    }
    box.append(head, facts);
    if (links.childNodes.length) box.append(links);
  }
  if (col.hidden) return;
  col.textContent = colophon(d, d.at);
  // 印是斜着的（rotate），offset* 不算旋转：竖在印的正下方、居中
  const seal = $("seal");
  col.style.left = `${seal.offsetLeft + seal.offsetWidth / 2 - col.offsetWidth / 2}px`;
  col.style.top = `${seal.offsetTop + seal.offsetHeight + 6}px`;
}

/** 「确定吗？」小笺：贴在那颗半透明的子旁边，放在它空着的一边，不挡别的子。 */
function renderSlip() {
  const slip = $("slip");
  const say = /** @type {HTMLElement} */ (slip.querySelector(".slip-say"));
  say.textContent = "确定吗？";
  // 拦下来那张小笺左下的「退出指点」：只在能退的指点局（启蒙那一盘、换一手没有）
  $("slip-leave").hidden = !alt().canLeaveGuide?.();
  if (SLIP[S.kind]) return SLIP[S.kind](slip, say);
  $("slip-go").textContent = "就下这里";
  const at = !S.viewing ? gmNow().slip() : null;
  slip.hidden = !at;
  if (!at) return;
  if (at.why) say.append(Object.assign(document.createElement("span"), { className: "slip-reason", textContent: `${at.why}。` }));
  const { x, y, step } = view.pointOf(at.cell);
  const side = $("board").clientWidth;
  const w = slip.offsetWidth || 150;
  const h = slip.offsetHeight || 90;
  // 挑一边：左右看哪边空的地方多（子少），上下看离边远的那边
  const cells = gmNow().game.cells;
  const cx = at.cell % SIZE;
  const cy = Math.floor(at.cell / SIZE);
  const busy = (dx, dy) => {
    let n = 0;
    for (let k = 1; k <= 4; k++)
      for (let j = -2; j <= 2; j++) {
        const xx = cx + dx * k;
        const yy = cy + dy * k + j * (dx ? 1 : 0);
        const xx2 = dx ? xx : cx + j;
        if (xx2 >= 0 && yy >= 0 && xx2 < SIZE && yy < SIZE && cells[yy * SIZE + xx2]) n++;
      }
    return n;
  };
  const toRight = x + step + w < side && (busy(1, 0) <= busy(-1, 0) || x - step - w < 0);
  const below = y + step * 0.75 + h < side && (y < side * 0.55 || y - step * 0.75 - h < 0);
  let left_ = toRight ? x + step * 0.7 : x - step * 0.7 - w;
  let top = below ? y + step * 0.7 : y - step * 0.7 - h;
  left_ = Math.max(2, Math.min(side - w - 2, left_));
  top = Math.max(2, Math.min(side - h - 2, top));
  slip.style.left = `${left_}px`;
  slip.style.top = `${top}px`;
  slip.dataset.side = `${toRight ? "r" : "l"}${below ? "b" : "t"}`;
}

/** 象棋的「确定吗？」小笺：放在那一步落点旁边，左右上下挑离边远的一边。 */
function renderXqSlip(slip) {
  const at = !S.viewing && !S.review ? xqNow().slip() : null;
  slip.hidden = !at;
  if (!at) return;
  $("slip-go").textContent = "就走这步";
  if (at.why) slip.querySelector(".slip-say")?.append(Object.assign(document.createElement("span"), { className: "slip-reason", textContent: `${at.why}。` }));
  // pointOf 是画布的 CSS 像素（画布按 devicePixelRatio 放大过，坐标没变）
  const [px, py] = xqNow().pointOf(at.to);
  const step = xqNow().step() || 40;
  const side = $("board").clientWidth;
  const w = slip.offsetWidth || 150;
  const h = slip.offsetHeight || 90;
  const toRight = px + step + w < side || px - step - w < 0;
  const below = py + step * 0.75 + h < side && (py < side * 0.55 || py - step * 0.75 - h < 0);
  const left_ = Math.max(2, Math.min(side - w - 2, toRight ? px + step * 0.6 : px - step * 0.6 - w));
  const top = Math.max(2, Math.min(side - h - 2, below ? py + step * 0.6 : py - step * 0.6 - h));
  slip.style.left = `${left_}px`;
  slip.style.top = `${top}px`;
  slip.dataset.side = `${toRight ? "r" : "l"}${below ? "b" : "t"}`;
}

/** 围棋指点的「确定吗？」小笺：贴在那颗半透明的子旁边，下面一行写规则查出来的理由（送吃、该逃没逃……）。 */
function renderGoSlip(slip, say) {
  const at = !S.viewing && !S.review && !primerOn() ? goNow().slip() : null;
  slip.hidden = !at;
  if (!at) return;
  $("slip-go").textContent = "就下这里";
  if (at.why) say.append(Object.assign(document.createElement("span"), { className: "slip-reason", textContent: `${at.why}。` }));
  const [px, py] = goNow().pointOf(at.cell);
  const step = goNow().step() || 40;
  const side = $("board").clientWidth;
  const w = slip.offsetWidth || 150;
  const h = slip.offsetHeight || 90;
  // 左右挑子少的那边（不挡着棋）；放不下的那边不挑
  const g = goNow().snapshot();
  const n = g.size;
  const cx = at.cell % n;
  const cy = Math.floor(at.cell / n);
  const span = Math.ceil(w / step) + 1;
  const busy = (dx) => {
    let k = 0;
    for (let i = 1; i <= span; i++) for (let j = -2; j <= 2; j++) if (g.cells[(cy + j) * n + cx + dx * i] && cx + dx * i >= 0 && cx + dx * i < n && cy + j >= 0 && cy + j < n) k++;
    return k;
  };
  const fitsR = px + step + w < side;
  const fitsL = px - step - w >= 0;
  const toRight = fitsR && (!fitsL || busy(1) <= busy(-1));
  const below = py + step * 0.75 + h < side && (py < side * 0.55 || py - step * 0.75 - h < 0);
  const left_ = Math.max(2, Math.min(side - w - 2, toRight ? px + step * 0.6 : px - step * 0.6 - w));
  const top = Math.max(2, Math.min(side - h - 2, below ? py + step * 0.6 : py - step * 0.6 - h));
  slip.style.left = `${left_}px`;
  slip.style.top = `${top}px`;
  slip.dataset.side = `${toRight ? "r" : "l"}${below ? "b" : "t"}`;
}

// ── 象棋导出棋谱（对局记录里那个按钮）─────────────────────────────

/** 点「导出棋谱」：页面这边写好两份（复制用），插件存成文件（数据文件夹 exports\）。 */
function exportXq(rec) {
  const moves = rec.moves.map((m) => m.cell);
  xqExport = { id: rec.id, text: xqText(rec.meta, moves), pgn: xqPgn(rec.meta, moves), name: xqExportName(rec.meta), saved: null, copied: null };
  send({ type: "xq-export", id: rec.id });
  render();
}

function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text).then(() => true, () => copyByHand(text));
  } catch {
    // 退回老办法
  }
  return Promise.resolve(copyByHand(text));
}
function copyByHand(text) {
  const t = document.createElement("textarea");
  t.value = text;
  t.style.position = "fixed";
  t.style.opacity = "0";
  document.body.append(t);
  t.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  t.remove();
  return ok;
}

/** 围棋导出：页面这边写好 SGF（复制用，带她讲过的复盘），插件存成文件（数据文件夹 exports\）。 */
function exportGo(rec) {
  /** @type {Record<number, string>} */
  const comments = {};
  if (rec.review?.summary) comments[0] = rec.review.summary;
  for (const [t, text] of Object.entries(rec.review?.points ?? {})) if (Number(t) > 0) comments[Number(t)] = text;
  goExport = { id: rec.id, sgf: toSgf(rec.meta, rec.moves.map((m) => m.cell), comments), name: goExportName(rec.meta), saved: null, copied: null };
  send({ type: "go-export", id: rec.id });
  render();
}

/** 「以前的」那一局下面：导出的结果（存在哪、复制哪一种）。 */
function renderExport() {
  const box = $("xq-export");
  const ge = goExport && S.viewing && goExport.id === S.viewing.id ? goExport : null;
  if (ge) {
    box.hidden = false;
    box.textContent = "";
    const line = document.createElement("p");
    line.className = "note";
    // 单独运行时插件交给浏览器下载了、桌面版另存为了（docs/standalone.md §18、§19）
    const gw = exportWhere(ge.how, ge.where);
    line.textContent = ge.saved
      ? gw === null
        ? NOT_SAVED
        : `已保存：${gw} ${ge.saved[0]}（SGF，Sabaki、KaTrain 能打开）。`
      : ge.failed
        ? "没存成文件，可以复制下来。"
        : "在存……";
    if (ge.saved) showFull(line, exportFull(ge.how, ge.where, ge.saved));
    box.append(line);
    const row = document.createElement("p");
    row.className = "xq-copy";
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip";
    b.textContent = ge.copied ? "已复制" : "复制 SGF";
    b.addEventListener("click", () => {
      void copyText(ge.sgf).then((ok) => {
        ge.copied = ok;
        render();
      });
    });
    row.append(b);
    box.append(row);
    return;
  }
  const e = xqExport && S.viewing && xqExport.id === S.viewing.id ? xqExport : null;
  box.hidden = !e;
  if (!e) return;
  box.textContent = "";
  const line = document.createElement("p");
  line.className = "note";
  const xw = exportWhere(e.how, e.where);
  line.textContent = e.saved
    ? xw === null
      ? NOT_SAVED
      : `已保存：${xw} ${e.saved.join("、")}（PGN 能用别的象棋软件打开）。`
    : e.failed
      ? "没存成文件，可以复制下来。"
      : "在存……";
  if (e.saved) showFull(line, exportFull(e.how, e.where, e.saved));
  box.append(line);
  const row = document.createElement("p");
  row.className = "xq-copy";
  for (const [what, label] of [
    ["text", "复制记谱"],
    ["pgn", "复制 PGN"],
  ]) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip";
    b.textContent = e.copied === what ? "已复制" : label;
    b.addEventListener("click", () => {
      void copyText(what === "text" ? e.text : e.pgn).then((ok) => {
        e.copied = ok ? what : null;
        if (!ok) e.copyFailed = true;
        render();
      });
    });
    row.append(b);
  }
  box.append(row);
}

/** 新局页上选着的玩法：这种棋没有的（五子棋的启蒙、还没开的游历、揭棋）按对弈。 */
function modeShown() {
  const g = S.prefs.game;
  const isGo = g === "go";
  const isXq = g === "xiangqi";
  const jOpen = isXq ? !!xqj.data?.open : isGo ? !!goj.data?.open : !!gzj.data?.open;
  const jqOpen = isXq && canUse("jieqi");
  return (!isXq && !isGo && S.prefs.mode === "primer") || (S.prefs.mode === "journey" && !jOpen) || (S.prefs.mode === "jieqi" && !jqOpen) ? "play" : S.prefs.mode;
}

/**
 * 新局笺细则里的规则花样开关（登记的 variants，kinds.js 的 ruleVariants）：一条一个按钮，插在 #jq-note 前面；
 * 底下那句说明照每条开着关着拼起来。设置存在各条的 sheet.pref 里。
 */
function renderRuleChips(vs) {
  const box = /** @type {HTMLElement} */ ($("jq-set").querySelector(".chips"));
  for (const v of vs) {
    let b = /** @type {HTMLButtonElement | null} */ (box.querySelector(`[data-variant="${v.id}"]`));
    if (!b) {
      b = document.createElement("button");
      b.id = v.sheet.id;
      b.className = "chip";
      b.type = "button";
      b.dataset.variant = v.id;
      b.textContent = v.name;
      box.append(b);
    }
    const on = !!S.prefs[v.sheet.pref];
    // 悬停写这一样是什么（开着的那句说明就是规则本身）
    b.title = v.sheet.on;
    b.setAttribute("aria-pressed", String(on));
    b.classList.toggle("on", on);
  }
  $("jq-note").textContent = `${vs.map((v) => (S.prefs[v.sheet.pref] ? v.sheet.on : v.sheet.off)).join("")}下一局起用。`;
}

function renderSettings() {
  for (const b of document.querySelectorAll("[data-textsize]")) setRadio(b, b.dataset.textsize === textSize());
  for (const b of document.querySelectorAll("[data-fx]")) setRadio(b, b.dataset.fx === motion());
  for (const b of document.querySelectorAll("[data-openmax]")) setRadio(b, b.dataset.openmax === (S.prefs.openMax !== false ? "on" : "off"));
  for (const b of document.querySelectorAll("[data-sound]")) setRadio(b, b.dataset.sound === (S.prefs.sound === true ? "on" : "off"));
  $("volume-row").hidden = S.prefs.sound !== true;
  $("sfx-row").hidden = S.prefs.sound !== true;
  renderVolume();
  // 「环境」：声音关着时这一行不出现；没挑过就是开
  $("ambient-row").hidden = S.prefs.sound !== true;
  for (const b of document.querySelectorAll("[data-ambient]")) setRadio(b, b.dataset.ambient === (S.prefs.ambient !== false ? "on" : "off"));
  // 「曲」：声音关着时这一行不出现；没挑过就是关
  $("music-row").hidden = S.prefs.sound !== true;
  for (const b of document.querySelectorAll("[data-music]")) setRadio(b, b.dataset.music === (S.prefs.music === true ? "on" : "off"));
  for (const b of document.querySelectorAll("[data-lighting]")) setRadio(b, b.dataset.lighting === lightingOf());
  const isGo = S.prefs.game === "go";
  const isXq = S.prefs.game === "xiangqi";
  $("go-set").hidden = !isGo;
  $("xq-set").hidden = !isXq;
  $("go-board").hidden = !isGo;
  $("xq-board").hidden = !isXq;
  renderAiPage(isXq);
  const playing = alt().inProgress();
  // 设置「行棋」那一节开头：这种棋的规矩，第一个字就是棋名（换棋种在左上的签）
  setNote("game-note", isGo
    ? "围棋：中国规则数子，贴 3¾ 子（7.5 目）；全局同形禁止（劫要先找劫材）。"
    : isXq
      ? "象棋：红先；将死、困毙都算输。长将、长捉第三次那一步走不了；60 回合没吃子、三次重复判和。"
      : "五子棋：15 路，黑先，连成五个就赢。没有别的要设的。");
  if (isXq) renderXqSettings(playing);
  if (isGo) {
    for (const b of document.querySelectorAll("[data-size]")) setRadio(b, Number(b.dataset.size) === S.prefs.goSize);
    const max = MAX_HANDICAP[S.prefs.goSize] ?? 4;
    for (const b of document.querySelectorAll("[data-hc]")) {
      b.hidden = Number(b.dataset.hc) > max;
      setRadio(b, Number(b.dataset.hc) === Math.min(max, S.prefs.goHandicap));
    }
    for (const b of document.querySelectorAll("[data-giver]")) {
      setRadio(b, b.dataset.giver === S.prefs.goGiver);
      /** @type {HTMLButtonElement} */ (b).disabled = S.prefs.goHandicap < 2;
    }
    for (const b of document.querySelectorAll("[data-place]")) setRadio(b, b.dataset.place === S.prefs.goPlace);
    const hc = Math.min(max, S.prefs.goHandicap);
    $("hc-note").textContent =
      hc >= 2
        ? `${S.prefs.goGiver === "you" ? "她执黑" : "你执黑"}，先在星位摆 ${hc} 子，白先下；贴 0.5 目，黑还白 ${hc} 目。${S.prefs.goSize === 19 && S.prefs.goGiver === "you" ? "19 路她自己算不太清，默认你让她 3 子。" : ""}`
        : `分先：贴 3¾ 子（7.5 目），一局轮流执黑。9 路最多让 4 子、13 路 5 子、19 路 9 子。`;
    $("engine-note").textContent = "用的是自带引擎：9 路像样，13 路是入门陪练，19 路只够陪新手；路数越大，她每手想得越久。";
  }
  // 最强（X4）：只有象棋的对弈、装了 Pikafish 时出现；选着它时「全力以赴」不亮
  const strongShown = isXq && S.prefs.mode === "play" && engine.installed();
  $("lv-strong").hidden = !strongShown;
  $("ai-lv-strong").hidden = !strongShown;
  const lvShown = strongShown && S.prefs.xqStrong ? "strong" : S.prefs.level;
  for (const b of document.querySelectorAll("[data-level]")) setRadio(b, b.dataset.level === lvShown);
  // 老玩家：她问过一句「要不要换个下法」，「跟着你」那一档点一下（减少动效时不亮，只有那个点；§4.6）
  const offer = S.prefs.adaptOffered && !S.prefs.adaptSeen && S.prefs.level !== "adaptive";
  $("lv-adaptive").classList.toggle("offer", offer);
  if (offer && sheetShown()) offerShown = true;
  // 围棋只有 9 路有「棋逢对手」（13、19 路没有梯子，按认真）
  const goNoAdapt = isGo && S.prefs.level === "adaptive" && S.prefs.goSize !== 9;
  const lv = goNoAdapt ? "normal" : S.prefs.level;
  const notYet = goNoAdapt ? "13、19 路还没有「棋逢对手」，按「认真下」下。" : "";
  // 启蒙：象棋、围棋有（五子棋不做）；五子棋选着启蒙时按对弈。残局三种棋都有
  // 游历：五子棋、到了「熟识」才有（§11 第 6 条；插件推来的 open）
  // 游历：五子棋（R2）、象棋（R3）、围棋（R4），到了「熟识」才有
  const jOpen = isXq ? !!xqj.data?.open : isGo ? !!goj.data?.open : !!gzj.data?.open;
  // 揭棋：象棋，到了「老对手」、她提过才有（§3.5；插件推来的 bond-unlocks）
  const jqOpen = isXq && canUse("jieqi");
  const md = modeShown();
  for (const b of document.querySelectorAll("[data-mode]")) {
    setRadio(b, b.dataset.mode === (md === "guide" ? "play" : md));
    b.hidden = (b.dataset.mode === "primer" && !isXq && !isGo) || (b.dataset.mode === "journey" && !jOpen) || (b.dataset.mode === "jieqi" && !jqOpen);
  }
  // 揭棋的细则：规则花样（士象自由、过河兵……）；让子不用（揭棋不让子）
  $("jq-set").hidden = md !== "jieqi";
  /** @type {HTMLElement} */ ($("lbl-xqhc").parentElement).hidden = md === "jieqi";
  $("xqhc-note").hidden = md === "jieqi";
  renderRuleChips(ruleVariants("xiangqi", "jieqi"));
  for (const b of document.querySelectorAll("[data-talk]")) setRadio(b, b.dataset.talk === talkLevel);
  const later = S.kind === "gomoku" && gm.inProgress();
  $("level-note").textContent = isGo
    ? S.prefs.mode === "guide" && lv === "adaptive"
      ? goAdaptPlan?.guide && S.prefs.goSize === 9
        ? "指点局里她拦你、给提示用分析；她自己下得比你强一点。"
        : "指点局里她用「陪你玩」那档下。"
      : `${playing ? "下一局起用。" : ""}${notYet}`
    : isXq && md === "jieqi"
      ? `${playing ? "下一局起用。" : ""}${lv === "adaptive" ? "揭棋没有「棋逢对手」，按「认真下」下。" : ""}`
      : isXq
      ? `${playing ? "下一局起用。" : ""}${notYet}`
      : S.prefs.mode === "guide" && S.prefs.level === "adaptive"
        ? adaptPlan?.guide
          ? "指点局里她拦你、给提示用最准的分析；她自己下得比你强一点。"
          : "指点局里她用「认真下」那档的分析，在差不多好的几手里挑着下，不抢着赢。"
        : later && S.prefs.level !== gm.level ? "下一局起用。" : "";
  // 每一档是什么意思：挂在那一档的悬停上（笺上不每次都摆一句）
  for (const b of $("sheet").querySelectorAll("[data-level]")) {
    const l = /** @type {string} */ (b.dataset.level);
    b.title = b.hidden
      ? ""
      : isGo
        ? levelNote(/** @type {"easy" | "normal" | "hard"} */ (l), S.prefs.goSize)
        : isXq && md === "jieqi"
          ? l === "adaptive"
            ? "揭棋没有「棋逢对手」，按「认真下」下。"
            : `${{ easy: "每步约 0.3 秒、往前看两步，在差不多好的几步里随手挑。", hard: "每步约 3 秒。" }[l] ?? "每步约 1.5 秒。"}扣着的子她按还没露面的子的期望算，翻出什么看运气。`
          : isXq
            ? xqLevelNote(l)
            : l === "adaptive"
              ? ADAPT_TIP
              : "";
  }
  const goBusy = S.primerGame || (go.started && !go.over && go.inProgress() && !S.primerShown);
  $("mode-note").textContent = isGo
    ? S.prefs.mode === "journey" && jOpen
      ? `游历：一趟 6 层，死活题、9 路的局、守（救活一块）、茶歇、棋摊，顶上是她当关主；过一关三选一拿一张规则卡，带 3 份干粮，输一关吃一份、这一关重来，吃完这一趟到头。一趟 15–30 分钟，能停，下回接着走。${goBusy ? "这一局下完再换。" : ""}`
      : S.prefs.mode === "puzzle"
      ? `残局：死活题，你执黑先走，几手之内杀净白棋或者做活，打成劫不算；她每一手挑最难缠的应法。做错了她一级一级帮你：先说方向，再标第一手，再摆一遍。${goBusy ? "这一局下完再换。" : ""}`
      : S.prefs.mode === "primer"
      ? `启蒙：她从数气教起，一共八课，一课几道小题，题摆在 9 路盘的一角；做不出来她一级一级帮你。第八课和她下一盘 9 路，她让你 4 子。${goBusy ? "这一局下完再换。" : ""}`
      : S.prefs.mode === "guide"
        ? `她在旁边指点${lv !== "adaptive" ? "，难度照你挑的" : goAdaptPlan?.guide && S.prefs.goSize === 9 ? "，她下得比你强一点" : "，她用「陪你玩」那档下"}；你要下战术上的错（送吃、该逃没逃、逃征子、填眼）时先拦一句「确定吗？」，能要提示、问「这步怎么样」。指点局不算成绩。${goBusy ? "这一局下完再换。" : ""}`
        : ""
    : isXq
      ? md === "jieqi"
        ? `揭棋：将帅明着，别的子都扣着、在原来的位置上洗过；扣着的子按它站的位置走一步就翻开，以后按翻出来的走。被吃的暗子翻开给双方看。她也不知道扣着的是什么，只按还没露面的子算。不能悔棋，没有「棋逢对手」（按认真下）。${xq.started && !xq.over && xq.inProgress() && !S.primerShown ? "这一局下完再换。" : ""}`
        : S.prefs.mode === "journey" && jOpen
        ? `游历：一趟 6 层，杀题、局、守、茶歇、棋摊，顶上是她当关主；过一关三选一拿一张规则卡（有的只改你的走法），带 3 份干粮，输一关吃一份、这一关重来，吃完这一趟到头。一趟 15–30 分钟，能停，下回接着走。${xq.started && !xq.over && xq.inProgress() && !S.primerShown ? "这一局下完再换。" : ""}`
        : S.prefs.mode === "puzzle"
        ? `残局：杀法题，你执红，几步之内将死，每一步都要将军；她每一步挑最难缠的应法。做错了她一级一级帮你：先说方向，再标第一步，再摆一遍。${xq.started && !xq.over && xq.inProgress() && !S.primerShown ? "这一局下完再换。" : ""}`
        : S.prefs.mode === "primer"
        ? `启蒙：她从棋盘教起，一共十课，一课几道小题；做不出来她一级一级帮你。会的课能考一道跳过，学过的能重学。${S.primerGame || (xq.started && !xq.over && xq.inProgress() && !S.primerShown) ? "这一局下完再换。" : ""}`
        : S.prefs.mode === "guide"
        ? `她在旁边指点${lv !== "adaptive" ? "，难度照你挑的" : xqAdaptPlan?.guide ? "，她下得比你强一点" : "，她用「陪你玩」那档下"}；你要走坏棋时先拦一句「确定吗？」，能要提示、按 T 看威胁。指点局不算成绩。`
        : ""
      : later && S.prefs.mode !== gm.mode
      ? "下一局起用。"
      : S.prefs.mode === "guide"
        ? S.prefs.level !== "adaptive"
          ? "她在旁边指点，难度照你挑的；你要下坏棋时先拦一句「确定吗？」，能要提示。指点局不算成绩。"
          : adaptPlan?.guide
          ? "她下得比你强一点，不抢着赢；你要下坏棋时先拦一句「确定吗？」，能要提示。指点局不算成绩。"
          : "她在差不多好的几手里挑着下，不抢着赢；你要下坏棋时先拦一句「确定吗？」，能要提示。指点局不算成绩。"
        : S.prefs.mode === "puzzle"
          ? "残局：给一个局面，你在几手内连五，每一手都要冲四（有的题活三也行），她每一步挑最难缠的挡法。做错了她一级一级帮你：先说方向，再标第一手，再摆一遍。"
          : S.prefs.mode === "journey" && jOpen
          ? "游历：一趟 6 层，题、局、守、茶歇、棋摊，顶上是她当关主；过一关三选一拿一张规则卡，带 3 份干粮，输一关吃一份、这一关重来，吃完这一趟到头。一趟 15–30 分钟，能停，下回接着走。"
          : S.prefs.mode === "primer"
          ? "启蒙有象棋、围棋；五子棋按对弈下。"
          : "";
  const round = S.left && S.modelAvailable ? `这一局照现在的长度她大约还会自己说 ${S.left.round} 句。` : "";
  setNote("talk-note", `大错、快赢快输、终局她一定说；${TALK_RULE[talkLevel]}。${round}`);
  const day = $("day");
  const low = $("daylow");
  if (S.modelAvailable && S.left && S.left.dayMax > 0) {
    const used = S.left.dayMax - S.left.day;
    day.textContent = `今日还能说 ${S.left.day} 句（所有小游戏一共 ${S.left.dayMax} 句）`;
    $("daybar").style.width = `${Math.min(100, (used / S.left.dayMax) * 100)}%`;
    /** @type {HTMLElement} */ ($("daybar").parentElement).hidden = false;
    low.hidden = !S.left.low;
    low.textContent =
      S.left.day > 0
        ? `今日额度快用完：再 ${S.left.day} 句后改用台词，明天恢复。上限在「扩展 ▸ 小游戏」里改。`
        : "今日额度已用完：改用台词，明天恢复。上限在「扩展 ▸ 小游戏」里改。";
  } else {
    day.textContent = S.modelAvailable ? "今天还没和她说话。" : `没接模型，她只说备好的台词，下棋、复盘照常。${alone() ? "想打字聊天，要在 Cirra 里打开棋枰。" : ""}`;
    /** @type {HTMLElement} */ ($("daybar").parentElement).hidden = true;
    low.hidden = true;
  }
  setNote("model-note", modelNote());
  // 「局后她提一句」是关了棋盘以后她在桌面上说的：没有模型（单独运行，没有桌面）时不出
  /** @type {HTMLElement} */ ($("lbl-aftertalk").parentElement).hidden = noModel();
  // 棋缘藏着：旧记里不出「清掉棋缘」（后台照旧记着，接上模型还在）
  $("clear-bond-row").hidden = bondHidden();
  renderQ3Settings();
  // 「棋伴」底下两项（局后她提一句、她约你下棋）都不出时，标题也不出（单独运行时只剩一个空标题）
  $("set-h-companion").hidden = /** @type {HTMLElement} */ ($("lbl-aftertalk").parentElement).hidden && $("invite-set").hidden;
  renderDebug();
  // 花样：她提过才出现；连珠禁手只给五子棋；限时在笺上自己那一行（这枚不出）
  const vshow = { mirror: canUse("mirror"), blitz: false, series: canUse("series"), renju: canUse("renju") && S.prefs.game === "gomoku" };
  $("variants").hidden = !Object.values(vshow).some(Boolean);
  for (const k of Object.keys(vshow)) {
    const b = $(`v-${k}`);
    b.hidden = !vshow[k];
    b.classList.toggle("on", !!S.prefs[k]);
    b.setAttribute("aria-pressed", String(!!S.prefs[k]));
  }
  for (const b of document.querySelectorAll("[data-aftertalk]")) setRadio(b, (b.dataset.aftertalk === "on") === (S.prefs.afterTalk !== false));
  const temper = S.prefs.temper === "calm" ? "calm" : "her";
  for (const b of document.querySelectorAll("[data-temper]")) setRadio(b, b.dataset.temper === temper);
  $("temper-note").textContent = TEMPER_NOTE[temper];
  $("stats").textContent = statsText();
}

/** 设置最底下「调试」开关、调试页的「把棋缘当作」（从设置挪来），上沿的「调试」印（插件推来的 access 说开没开；页面不自己算）。 */
function renderDebug() {
  const a = Q2.access;
  const on = !!a.debug;
  $("debug-mark").hidden = !on;
  // 单独运行、地址没带 ?debug：设置里没有调试开关（插件推来的 debuggable，docs/standalone.md §21）
  $("debug-set").hidden = a.debuggable === false;
  /** @type {HTMLInputElement} */ ($("debug-on")).checked = on;
  const as = a.as ?? null;
  for (const b of document.querySelectorAll("[data-debugas]")) setRadio(b, b.dataset.debugas === (as === null ? "real" : String(as)));
  $("debug-note").textContent = on ? `她照这时的棋缘说话（开局那句、语气）；换了以后下一局开局她说一次。实际是「${STAGE_NAMES[a.real] ?? ""}」。` : "";
  syncDebugPanel(on);
}
// 调试页（web/debug-panel.js）：调试开着才 import、挂上；关掉就拆（光回到实际、停计时器），关着时什么都不加载、不跑
/** @type {{ refresh(): void, destroy(): void, longs(): { at: number, ms: number }[] } | null} */
S.debugPanel = null;
let debugLoading = false;
function syncDebugPanel(on) {
  if (!on) {
    S.debugPanel?.destroy();
    S.debugPanel = null;
    return;
  }
  if (S.debugPanel) return S.debugPanel.refresh();
  if (debugLoading) return;
  debugLoading = true;
  import("./debug-panel.js")
    .then(({ mountDebugPanel }) => {
      debugLoading = false;
      // 加载的这一会儿又关掉了
      if (!Q2.access.debug || S.debugPanel) return;
      S.debugPanel = mountDebugPanel($("debug-tools"), {
        stage: /** @type {HTMLElement} */ ($("ktip").parentElement),
        lighting,
        feel,
        api: sceneApi,
        soundOn: () => S.prefs.sound === true,
        // 「播一遍」：先把现在的几盘原样收起来，接下来摆的那一盘（摆局面里 startGame 一次）不发对局消息给插件；播完摆回去
        rehearse: () => beginRehearsal(),
        // 定品：升品 / 降品交给插件（现在这种棋的；只在调试里，不改存档）
        pin: (dir) => send({ type: "debug-pin", dir, game: S.kind }),
        replayed: () => afterRehearsal(),
        // 曲：临时指定一组（不改设置；关掉调试时 destroy 回到跟着时辰）
        music: {
          force: (k) => music.force(/** @type {import("./music.js").ListKey | null} */ (k)),
          forced: () => music.forced(),
          on: () => S.prefs.sound === true && S.prefs.music === true,
        },
        rites: {
          greet: () => {
            playGreet();
          },
          // 手卷上现在那一段再落款、盖印一次：切到棋缘页
          seal: () => {
            if (!Number.isInteger(S.bondData?.bond?.stage)) return;
            S.prefs.tab = "bond";
            S.bondCeremony = still() ? null : { stage: S.bondData.bond.stage, t0: performance.now() };
            render();
          },
        },
        onScene: () => {
          // 摆好了就收起菜单回到棋桌（看得见棋盘、那一行字和「她走」）
          if (S.menuOpen || S.menuPage) closeMenu();
        },
      });
    })
    .catch((e) => {
      debugLoading = false;
      console.error("调试窗口加载不了", e);
    });
}
const STAGE_NAMES = ["初识", "熟识", "棋友", "老对手", "知己"];

/** 棋缘 Q3：她约你下棋（「老对手」以后才出现）。现在没有「写进她的长期记忆」那一项（大事走报事迹）。 */
function renderQ3Settings() {
  const can = !!inviteView?.can;
  $("invite-set").hidden = !can;
  if (can) {
    for (const b of document.querySelectorAll("[data-invite]")) setRadio(b, b.dataset.invite === (S.prefs.invite ?? "sometimes"));
    const how = { often: "一天最多两次、一周五次", sometimes: "一天最多一次、一周三次", never: "她不约你" }[S.prefs.invite ?? "sometimes"];
    const stop = inviteView.stopped ? "已连续拒绝 3 次，邀约暂停；自己开一局即恢复。" : "";
    setNote("invite-note", S.prefs.invite === "never"
        ? `${how}。`
        : `${how}；全屏、专注、免打扰、打游戏、不在电脑前、23 点以后都不约。${stop}现在只在你打开棋盘开局时她提一句；桌面上约你要等 Cirra 主程序支持。`);
  }
}

/** 象棋那几项：执红执黑、让子、谁让谁、坐标写法。 */
function renderXqSettings(playing) {
  for (const b of document.querySelectorAll("[data-xqhc]")) setRadio(b, b.dataset.xqhc === S.prefs.xqHandicap);
  for (const b of document.querySelectorAll("[data-xqgiver]")) {
    setRadio(b, b.dataset.xqgiver === S.prefs.xqGiver);
    /** @type {HTMLButtonElement} */ (b).disabled = S.prefs.xqHandicap === "none";
  }
  for (const b of document.querySelectorAll("[data-xqcoords]")) setRadio(b, b.dataset.xqcoords === S.prefs.xqCoords);
  const hc = S.prefs.xqHandicap;
  const who = S.prefs.xqGiver === "you" ? "你让她" : "她让你";
  const what = { knight: "一匹马", knights: "两匹马", rook: "一个车", rookKnight: "左车和右马" }[hc];
  $("xqhc-note").textContent =
    hc === "none"
      ? `不让子。${{ random: "谁执红先走开局时随机。", first: "你执红先走。", second: "你执黑，她先走。" }[sideOf(S.prefs, "xiangqi")]}`
      : hc === "first"
        ? `${who}先：${S.prefs.xqGiver === "you" ? "她" : "你"}执黑，但是先走。${playing ? "下一局起用。" : ""}`
        : `${who}${what}：开局拿掉让子那一方的（马、车是她自己左手边的）。让子局不按开局库走。${playing ? "下一局起用。" : ""}`;
  renderEngine();
  renderGmEngine();
}

/**
 * 「对手」那一页（docs/standalone.md §10、§14）：难度（同新局页那一个，按棋种记）、象棋引擎和每步分析（没有形势条）、她的话和今天。
 * 象棋的那几项只在象棋时出；起不了程序（后台 xq-engine 那条 programs: false，比如网页版）时 Pikafish 那一块换成一行说明。
 */
function renderAiPage(isXq) {
  const k = S.prefs.game;
  const isGm = k === "gomoku";
  $("ai-level-note").textContent = `${KIND_NAME[k] ?? ""}的难度，按棋种记；新局页挑的也是这一个，换了下一局起用。`;
  $("ai-xq-engine").hidden = !isXq;
  $("xq-engine").hidden = !engine.programs;
  $("ai-noprog").hidden = engine.programs;
  // 五子棋引擎（Rapfi）：只在五子棋时出；起不了程序（网页版）时换成一行说明
  $("ai-gm-engine").hidden = !isGm;
  $("gm-engine").hidden = !rapfi.programs;
  $("ai-gm-noprog").hidden = rapfi.programs;
  $("ai-xq-ana").hidden = !isXq;
  $("ai-ana-note").textContent = isXq ? "每步分析：用 Pikafish 时每一步算多久，越久越准。" : "";
  anaShown();
}

/** 「分析」这一组只有象棋装了 Pikafish 时有得设；没得设就整组收起，不留一个空标题。 */
function anaShown() {
  const on = !$("ai-xq-ana").hidden && !$("xqeng-steps").hidden;
  $("ai-ana-h").hidden = !on;
  $("ai-ana-note").hidden = !on;
}

/** 「五子棋引擎」那一块没装时点了「怎么装 ›」（这次打开小窗里一直展开着）。 */
let gmEngineOpen = false;
/** 「对手」页「五子棋引擎」那一块（docs/board-games/rapfi.md）：状态、开关、程序的位置、没装时怎么装。照象棋那一块（renderEngine）。 */
function renderGmEngine() {
  const st = rapfi.state;
  const c = rapfi.config;
  const folded = st.kind === "none" && !c.path && !rapfi.found && !gmEngineOpen;
  $("gm-engine").toggleAttribute("data-folded", folded);
  $("gmeng-more").hidden = !folded;
  const text = {
    none: "现在用的是自带引擎。装了 Rapfi，复盘和争一手她算得更准；她落子还是自带的。",
    off: "关着：只用自带引擎。",
    idle: "已填写，开五子棋局时先检查 Rapfi。",
    checking: "正在检查 Rapfi……",
    ok: `可用：${rapfiLabel(st)}。复盘、争一手都用它；对局里的分析和她落子还是自带引擎。`,
    error: st.kind === "error" ? `不可用：${st.note}，改用自带引擎。` : "",
  }[st.kind] ?? "";
  $("gmeng-state").textContent = text;
  $("gmeng-state").classList.toggle("bad", st.kind === "error");
  for (const b of document.querySelectorAll("[data-gmeng]")) setRadio(b, (b.dataset.gmeng === "on") === (c.on !== false));
  const path = /** @type {HTMLInputElement} */ ($("gmeng-path"));
  if (document.activeElement !== path) path.value = c.path ?? "";
  $("gmeng-how").hidden = st.kind === "ok" || st.kind === "checking";
  $("gmeng-onoff").hidden = !c.path;
  const found = rapfi.found;
  $("gmeng-found").hidden = !found;
  $("gmeng-found").textContent = found ? (found.length ? `已找到：${found.join("；")}` : "常见位置里没找到，把程序的完整路径贴到上面。") : "";
  $("gmeng-note").textContent = "插件不带、也不帮你下载 Rapfi：它是开源程序（GPL v3），网络文件是 CC0（谁都能用），你自己装、自己用。它只在复盘五子棋、争一手时起，关了棋盘就结束；不联网、不开端口。";
}

/** 「象棋引擎」那一块没装时点了「怎么装 ›」（这次打开小窗里一直展开着）。 */
let engineOpen = false;
/** 设置里「象棋引擎」那一块（X4）：现在的状态、开关、程序和网络文件的位置、每步多久、没装时怎么装。 */
function renderEngine() {
  const st = engine.state;
  const c = engine.config;
  // 没装、没找过时只留状态那一行 +「怎么装 ›」，不想装的人不用每次翻过路径框和三步说明
  const folded = st.kind === "none" && !c.path && !engine.found && !engineOpen;
  $("xq-engine").toggleAttribute("data-folded", folded);
  $("xqeng-more").hidden = !folded;
  const text = {
    none: "现在用的是自带引擎（大约业余中等）。装了 Pikafish 她讲得更准，难度里还多一档「最强」。",
    off: "关着：只用自带引擎。",
    idle: "已填写，开象棋局时先检查 Pikafish。",
    checking: "正在检查 Pikafish……",
    ok: `可用：${engineLabel(st)}。对局里的分析、复盘都用它；她落子还是自带引擎（「最强」那档除外）。`,
    error: st.kind === "error" ? `不可用：${st.note}，改用自带引擎。` : "",
  }[st.kind] ?? "";
  $("xqeng-state").textContent = text;
  $("xqeng-state").classList.toggle("bad", st.kind === "error");
  for (const b of document.querySelectorAll("[data-xqeng]")) setRadio(b, (b.dataset.xqeng === "on") === (c.on !== false));
  for (const b of document.querySelectorAll("[data-xqengms]")) setRadio(b, Number(b.dataset.xqengms) === c.ms);
  const path = /** @type {HTMLInputElement} */ ($("xqeng-path"));
  const nnue = /** @type {HTMLInputElement} */ ($("xqeng-nnue"));
  if (document.activeElement !== path) path.value = c.path ?? "";
  if (document.activeElement !== nnue) nnue.value = c.evalFile ?? "";
  // 没装过、或者用不了：三步说明；能用了收起来
  $("xqeng-how").hidden = st.kind === "ok" || st.kind === "checking";
  $("xqeng-steps").hidden = !c.path || !engine.programs;
  anaShown();
  // 还没填程序：开关先不出（没得开）
  $("xqeng-onoff").hidden = !c.path;
  const found = engine.found;
  $("xqeng-found").hidden = !found;
  $("xqeng-found").textContent = found ? (found.length ? `已找到：${found.join("；")}` : "常见位置里没找到，把程序的完整路径贴到上面。") : "";
  $("xqeng-note").textContent = "插件不带、也不帮你下载 Pikafish：它是开源程序（GPL v3），网络文件另有许可（不许商用），你自己装、自己用。它只在下象棋时起，关了棋盘就结束；不联网、不开端口。";
}

function setRadio(b, on) {
  if (on !== b.classList.contains("on")) inkFrom(b, on);
  b.classList.toggle("on", on);
  b.setAttribute("aria-checked", String(on));
}

/**
 * 分段按钮换了选中那格：记下深底从哪边洇过来（pages.css 的 .set .seg）——原来选中的那格在左边就从左边、在右边就从右边。
 * 一排里各格是挨个设的，旧格可能先取消（记在这一排的 data-was 上）、也可能还没取消（还带着 on）。
 */
function inkFrom(b, on) {
  const seg = b.parentElement;
  if (!seg) return;
  const kids = [...seg.children];
  const i = kids.indexOf(b);
  if (!on) {
    seg.dataset.was = String(i);
    return;
  }
  const old = kids.findIndex((x) => x !== b && x.classList.contains("on"));
  const from = old >= 0 ? old : seg.dataset.was !== undefined ? Number(seg.dataset.was) : -1;
  if (from < 0 || from === i) delete b.dataset.from;
  else b.dataset.from = from < i ? "l" : "r";
  delete seg.dataset.was;
}

function statsText() {
  if (!stats) return "";
  // 象棋「跟着你」单独一栏
  if (S.prefs.game === "xiangqi") {
    const g = stats.xiangqi;
    const lvXq = S.prefs.level;
    // 最强（X4）另记一栏
    const strong = S.prefs.xqStrong && engine.installed();
    const s = strong ? g?.strong : g?.levels?.[lvXq];
    const total = s ? s.you + s.her + s.draw : 0;
    const head = `象棋 · ${strong ? "最强" : LEVEL_NAME[lvXq]}`;
    if (!total) return `${head}：还没下过`;
    const streak = !strong && lvXq !== "easy" && g.streak >= 2 ? ` · ${g.streak} 连胜` : "";
    const fast = g.fastestMate ? ` · 最快 ${g.fastestMate} 步将死她` : "";
    return `${head}：胜 ${s.you}、负 ${s.her}${s.draw ? `、和 ${s.draw}` : ""}，胜率 ${Math.round((s.you / total) * 100)}%${streak}${fast}`;
  }
  if (S.prefs.game === "go") {
    // 9 路「棋逢对手」单独一栏；13、19 路按认真那一栏
    const lvGo = S.prefs.level === "adaptive" && S.prefs.goSize !== 9 ? "normal" : S.prefs.level;
    const g = stats.go?.[S.prefs.goSize];
    const s = g?.levels?.[lvGo];
    const total = s ? s.you + s.her + s.draw : 0;
    const head = `围棋 ${S.prefs.goSize} 路 · ${LEVEL_NAME[lvGo]}`;
    if (!total) return `${head}：还没下过`;
    const streak = lvGo !== "easy" && g.streak >= 2 ? ` · ${g.streak} 连胜` : "";
    return `${head}：胜 ${s.you}、负 ${s.her}${s.draw ? `、和 ${s.draw}` : ""}，胜率 ${Math.round((s.you / total) * 100)}%${streak}`;
  }
  if (S.prefs.mode === "guide") {
    const g = stats.guide ?? { you: 0, her: 0, draw: 0 };
    return g.you + g.her + g.draw ? `指点：胜 ${g.you}、负 ${g.her}${g.draw ? `、和 ${g.draw}` : ""}（不算成绩）` : "指点：还没下过";
  }
  const s = stats.levels[S.prefs.level] ?? { you: 0, her: 0, draw: 0 };
  const total = s.you + s.her + s.draw;
  const rate = total ? `，胜率 ${Math.round((s.you / total) * 100)}%` : "";
  const streak = S.prefs.level !== "easy" && stats.streak >= 2 ? ` · ${stats.streak} 连胜` : "";
  return total
    ? `${LEVEL_NAME[S.prefs.level]}：胜 ${s.you}、负 ${s.her}${s.draw ? `、和 ${s.draw}` : ""}${rate}${streak}`
    : `${LEVEL_NAME[S.prefs.level]}：还没下过`;
}

/** 这一局的按钮那一行：盘边至少多高（根字号的倍数：字 1.5rem 加上下留白，字离棋盘下沿要有一截；web/board-edge.js）、写在课表和舆图底下时占多高。
 * 和棋盘菜单页并排时（和她说话那一页）棋盘右边再让出的宽 PANEL_GAP。 */
const SLIP_EDGE_EM = 3;
const SLIP_ROW = 50;
const PANEL_GAP = 48;
/** 左上那一簇占多宽、多高；棋盘下面她那一句多高。 */
const CLUSTER_W = 190;
const CLUSTER_H = 46;
/** 课表、游历舆图、选卡那一块开着（不是方的棋盘）。 */
const listShown = () => !$("primer-list").hidden;
const ONELINE_H = 36;
/** 窗口右沿那一条竖写的「对话记录」占多宽：棋盘、纸签、她那一句都让开它。
 * 大窗口里字过了 26px 宽的签（「本局」被裁），跟着字号宽：和 table.css 的 --tab 同一个式子 max(26px, 1.75rem)。 */
const rootEm = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 12;
const chatTab = () => Math.max(26, rootEm() * 1.75);
/** 最左边一列（「枰」、棋签、玩法签）在 #wrap 里占到哪：右沿、下沿；一个都没画出来回 null。 */
function railBox() {
  const wr = $("wrap").getBoundingClientRect();
  let right = 0;
  let bottom = 0;
  for (const id of ["menubtn", "kinds", "modes"]) {
    const r = $(id).getBoundingClientRect();
    if (!r.width) continue;
    right = Math.max(right, r.right - wr.left);
    bottom = Math.max(bottom, r.bottom - wr.top);
  }
  return right ? { right, bottom } : null;
}
/** 「本局」那张笺（宽、中窗口）多宽：这么多个根字号（rem），最多窗口宽的这么多（以前是窗口宽的 0.34、最宽 380）。 */
const CHAT_EM = 27;
/** 中等窗口两边桌面放不下一张纸时，纸最窄多宽（压到棋盘边上一点）。 */
const CHAT_MIN = 300;
/**
 * 两张纸都开着时，一边最多压进棋盘这么多（棋盘边长的比例，约一两路）。再多（窗口不够宽）就一次只开一张，
 * 同窄窗口：不然两张纸把棋盘和底下那一行纸签盖掉一大半。
 */
const ONE_PAPER_K = 0.18;
const CHAT_MAX_K = 0.4;
/** 题签（#prdesk）：最窄多少个根字号、离棋盘多远。 */
const DESK_EM = 24;
const DESK_GAP = 16;
const deskMin = () => Math.max(230, Math.round(rootEm() * DESK_EM));
/**
 * 只开着「本局」那张纸（宽、中窗口）时棋盘往左让开（placeSlips 的 paperShift）：layout 定的居中位置（#stage 右外边距 rx，
 * 负的是左外边距）、这一次让了多少（px，往左是负的）、下一次让是不是直接到位（layout 刚重排过，不播挪动）。
 * reach：题签、新局页开着时，下着时棋盘右沿到窗口右边有多宽（按那时的棋盘边长的几倍；没开是 null）。
 */
let stageBase = /** @type {{ rx: number, free: boolean, reach: number | null } | null} */ (null);
/** 新局页开着时：开局时棋盘往右挪多少、边长多少（layout 算的，光照画布先按它排）；没开是 null。 */
let npTo = /** @type {{ dx: number, side: number } | null} */ (null);
let shiftNow = 0;
let shiftQuiet = true;
/** 纸边离棋盘边上那一路的子至少多远；棋盘往左让，最多让掉左边桌面的这么多（她的罐 / 盒、她那一句还在那边）。 */
const PAPER_CLEAR = 6;
/** 「本局」那一栏最窄多宽（再窄记谱一行放不下两手）。 */
const LEDGER_MIN = 216;
/**
 * 「本局」那一栏多宽：字直接写在桌上，不压棋盘。五子棋、围棋让开整块棋盘（右框、坐标都露全），象棋让到盘框（画布比盘宽，盘框就在子够得着的地方）；
 * 最宽同左边那张的宽加纸签那一截（没有纸签了，那一截留给「再想」）。
 */
function ledgerW(/** @type {{ x: number, s: number }} */ b, /** @type {number} */ W, /** @type {number} */ pw) {
  const r = S.kind === "xiangqi" ? (boardReach(b.s) ?? b.s) : b.s;
  return Math.round(Math.max(LEDGER_MIN, Math.min(pw + chatTab(), W - (b.x + r + PAPER_CLEAR + 4))));
}
const SHIFT_MAX_K = 0.5;
/** 上次 layout 给那一簇让的那一条（rt）和算它用的量：那一簇的字变长了（游历「过了 0 关 · 0 分钟 · 干粮 3 份」这类在 layout 之后才写上），重算一次 */
let layoutTop = null;
function layout() {
  unpushed(layout_);
}
function layout_() {
  card.dataset.layout = "wide";
  placeOffers();
  renderSide();
  const wrap = $("wrap");
  const stage = $("stage");
  // 光照层开着时盘往里收一点：四边露出一圈桌子，盘在桌上的投影看得见
  const inset = lighting.on() ? LIT_INSET : 1;
  // 这一局的纸签放在棋盘边的桌面上。宽窗口先看棋盘右边的桌面立不立得下一列竖签，
  // 立不下：窗口偏高就放到下面横着一排，偏宽就给右边让出一列。让出来的地方用 #stage 的外边距（棋盘照旧居中）
  const W = wrap.clientWidth;
  const H0 = wrap.clientHeight;
  // 「整窗一张棋桌」：#wrap 就是整个窗口。左上那一簇（枰、三枚签、状态）和棋盘的左上角撞上时上面让一条；
  // 棋盘下面让一行给她最新那一句
  const nat0 = Math.min(W, H0) * inset;
  // 那一簇有多宽：量（状态、玩法、提议的字长短不一）；量不到用 CLUSTER_W
  const wl = wrap.getBoundingClientRect().left;
  const cw = Math.max(0, ...[...$("bar").children].filter((c) => c.getClientRects().length && !c.classList.contains("acts")).map((c) => c.getBoundingClientRect().right - wl));
  const rt = (W - nat0) / 2 < (cw || CLUSTER_W) + 8 && (H0 - nat0) / 2 < CLUSTER_H ? CLUSTER_H : 0;
  layoutTop = { rt, W, H0, nat0 };
  const rb = ONELINE_H;
  // 课表、游历舆图、选卡那一页（#primer-list，不是方的棋盘，字有多长它就多高）：上面总是让出那一簇，高不超过剩下的（多了自己滚）。
  // 以前它按内容撑高、在 #wrap 里竖着居中，顶到上沿那一行底下
  wrap.style.setProperty("--list-top", `${CLUSTER_H}px`);
  wrap.style.setProperty("--list-h", `${Math.max(120, H0 - (CLUSTER_H + SLIP_ROW) - 8)}px`);
  const H = H0 - rt - rb;
  const nat = Math.min(W, H) * inset;
  // 按钮一律横着一行，写在棋盘下沿的盘边里（以前宽窗口竖着一列立在棋盘左边）
  const dir = "h";
  // 和她说话、复盘那一页：棋盘往左让出右边那一条（要看着棋盘）
  const menuPanel = typeof S.menuPage !== "undefined" && PANEL_PAGES.includes(S.menuPage) ? Math.round(Math.min(420, W * 0.4)) : 0;
  // 复盘在右边「本局」那张纸里，棋盘不动，纸浮在右边
  const panel = menuPanel;
  card.style.setProperty("--panel-w", `${panel}px`);
  // 两张纸收在两边窗沿（各一条竖写的纸签：左「对话」、右「本局」），棋盘那一块两边各让出一条（和她说话、复盘那一页时不出）
  const tab = menuPanel ? 0 : chatTab();
  let rx = panel + tab;
  let ry = 0;
  let side;
  if (!panel) {
    // 棋盘居中：两边的桌面一样宽，左边她（她的罐 / 盒、她竖写的那一句、「对话」），右边这一盘（你的罐 / 盒、「本局」）。
    // 左边让出的是「对话」那一条和最左边一列（棋签、玩法签）里宽的那个
    const lt = Math.max(tab, (railBox()?.right ?? 0) + 6);
    /** 棋盘多大（side）、左沿在 lt + L。dm：右边要让出的题签宽（没有是 0）。 */
    const place = (/** @type {number} */ dm) => {
      let side = Math.floor(Math.min(W - tab - lt - 8, H - ry) * inset);
      // 题签（启蒙、残局做题）：右边至少让出 deskMin() 宽，放不下棋盘就小一点；左边那条约占空出来的三分之一
      if (dm) side = Math.max(Math.min(side, 200), Math.min(side, W - tab - lt - dm - DESK_GAP * 2 - 8));
      const free = Math.max(0, W - tab - lt - side);
      const L = dm ? Math.max(8, Math.min(free / 2, Math.max(8, Math.round(free * 0.34)), free - dm - DESK_GAP * 2)) : free / 2;
      return { side, L };
    };
    const dm = S.deskOn || S.npOn ? deskMin() : 0;
    const at = place(dm);
    side = at.side;
    // #stage 在 #wrap 里居中：棋盘左沿要在 lt + L，左右外边距差这么多
    rx = W - side - 2 * (lt + at.L);
    setStageX(rx);
    // 题签、新局页让棋盘偏左：右边那一条的竹简、茶具照下着时（棋盘居中）那么宽的一条摆（按棋盘边长折算），开局滑回正中时不跳
    const play = dm ? place(0) : null;
    stageBase = { rx, free: !dm, reach: play ? (W - (lt + play.L + play.side)) / play.side : null };
    // 新局页：开局时棋盘排到哪（往右挪多少、多大），光照画布一开始就按滑过去要多画的那一截排
    npTo = S.npOn && play ? { dx: play.L - at.L, side: play.side } : null;
  } else {
    stageBase = null;
    npTo = null;
    stage.style.marginLeft = "";
    stage.style.marginRight = `${rx + PANEL_GAP}px`;
    side = Math.floor(Math.min(W - rx - PANEL_GAP, H - ry) * inset);
  }
  shiftNow = 0;
  shiftQuiet = true;
  $("slips").dataset.dir = dir;
  setSlipEdge(rootEm() * SLIP_EDGE_EM);
  stage.style.marginTop = rt ? `${rt}px` : "";
  stage.style.marginBottom = ry || rb ? `${ry + rb}px` : "";
  view.resize(side);
  // 棋盘马上要滑（新局页进出）：光照层整块跟着挪，四边多画一截，挪的时候窗口边上不露底。
  // 新局页上先按开局时要多画的那一截排（画布只长不缩）：开局那一帧画布大小不变，不用重建、不用等显卡
  lighting.resize(npTo && lighting.on() ? padMax(slidePad(), prePad(npTo)) : slidePad());
  feel.resize(side);
  warmEnd(side, feel.colors());
  go.resize(side);
  S.goBranch?.resize(side);
  xq.resize(side);
  S.xqBranch?.resize(side);
  for (const p of [xqp, xqz, xqj, gop, goz, goj]) p.resize(side);
  render();
  // 暗角的中心对到棋盘正中；光影开没开（css/cine-look.css 按它分强弱）
  {
    const w = wrap.getBoundingClientRect();
    const b = $("board").getBoundingClientRect();
    look.place({ x: b.left - w.left, y: b.top - w.top, w: b.width, h: b.height }, lighting.on());
  }
  // 新局页开局：棋盘从右栏旁边滑到正中（web/board-slide.js；开局前记下了位置才滑）
  if (renderHeld) slideOwed = true;
  else playSlide();
}

/** #stage 在 #wrap 里居中：右外边距 rx（负的给左外边距），棋盘就往左挪 rx / 2。 */
function setStageX(/** @type {number} */ rx) {
  const stage = $("stage");
  stage.style.marginRight = rx > 0 ? `${Math.round(rx)}px` : "";
  stage.style.marginLeft = rx < 0 ? `${Math.round(-rx)}px` : "";
}
/** 「本局」「对话」那张纸拉开时多宽（宽、中窗口）：按字宽，棋盘边上的桌面放得下就只铺在桌面上，放不下最窄 CHAT_MIN。 */
const paperW = (/** @type {number} */ W, /** @type {number} */ roomL, /** @type {number} */ roomR) =>
  Math.round(Math.max(CHAT_MIN, Math.min(rootEm() * CHAT_EM, W * CHAT_MAX_K, Math.min(roomL, roomR) - 8)));
/**
 * 只开着「本局」那张纸时，棋盘往左让多少（px，负的）：让到纸和挂在它外面的纸签不压最右那一路的子，最多让掉左边桌面的 SHIFT_MAX_K。
 * 「对话」那张不让（她一说话就拉开、下完了先开它再开「本局」，棋盘不能跟着来回挪）；两张都开不让（一边压进一点是定好的，ONE_PAPER_K）；
 * 题签和新局页（棋盘故意偏一边）、和她说话那一页不让。bx：棋盘居中（没让）时的左沿；s：棋盘边长。
 */
function paperShift(/** @type {number} */ bx, /** @type {number} */ s, /** @type {number} */ W) {
  if (!stageBase?.free || $("board").hidden || listShown()) return 0;
  if (!(S.ledgerOpen && !$("ledger").hidden) || (S.chatOpen && !$("chat").hidden)) return 0;
  const r = boardReach(s);
  if (r === null) return 0;
  const tabW = chatTab();
  const pw = paperW(W, bx - tabW, W - (bx + s) - tabW);
  const need = bx + r + PAPER_CLEAR - (W - pw - tabW);
  const room = bx - Math.max(tabW, (railBox()?.right ?? 0) + 6);
  return -Math.max(0, Math.min(need, room * SHIFT_MAX_K));
}
/** 棋盘让纸时那一下挪动（id「paper-shift」）：placeSlips 在它播着时按挪完的位置摆。 */
const STAGE_MOVES = ["rv-flip", "paper-shift", SLIDE_ID];

/**
 * 纸签、「下完了 · 再来一盘」、桌上的摆件放哪（每次 render 完量一次，便宜）：都按棋盘（#stage）在 #wrap 里的位置算。
 * 竖签：棋盘右边那条桌面的正中，底和棋盘底齐；横签：棋盘下面那条桌面的正中。「再来一盘」那一条贴在棋盘下沿外面。
 */
const darkTheme = () => document.documentElement.dataset.theme === "dark";
let propsDirty = false;
const slipsMotion = slipsAnim({ motion });
/** 左下那一列「对话」：离窗口左沿多远；收着那一行（和棋盘下沿齐）连上下空多高；
 * 左边桌面够宽（TALK_DESK）就只铺在桌面上、压进棋盘边一点；不够（中等窗口）至少 TALK_MIN 宽、压到棋盘上（底下糊开），最多窗口宽的 TALK_MAX_K。 */
const TALK_LEFT = 10;
const TALK_TAB = 40;
const TALK_DESK = 240;
const TALK_MIN = 340;
const TALK_MAX_K = 0.42;
/** 挪到棋盘左边的印连落款（placeSeal：拉开「本局」时）在 #wrap 里的外框；不在左边就是 null。 */
function noteOnLeft(/** @type {DOMRect} */ wr, /** @type {number} */ boardX) {
  /** @type {{ x0: number, y0: number, x1: number, y1: number } | null} */
  let out = null;
  for (const id of ["seal", "colophon"]) {
    const r = $(id).getBoundingClientRect();
    if (!(r.width > 0) || r.right - wr.left > boardX + 4) continue;
    const b = { x0: r.left - wr.left, y0: r.top - wr.top, x1: r.right - wr.left, y1: r.bottom - wr.top };
    out = out ? { x0: Math.min(out.x0, b.x0), y0: Math.min(out.y0, b.y0), x1: Math.max(out.x1, b.x1), y1: Math.max(out.y1, b.y1) } : b;
  }
  return out;
}
/**
 * 复盘时印和落款只在最后一手出来：走到前面几手也照有它的时候让，左下那一列不跟着一宽一窄。
 * @type {{ note: { x0: number, y0: number, x1: number, y1: number }, x: number, s: number } | null}
 */
let noteKept = null;
function talkNote(/** @type {ReturnType<typeof noteOnLeft>} */ note, /** @type {{ x: number, s: number }} */ b) {
  if (note) noteKept = { note, x: b.x, s: b.s };
  else if (!S.review || (noteKept && (noteKept.x !== b.x || noteKept.s !== b.s))) noteKept = null;
  return note ?? noteKept?.note ?? null;
}
/** 左下那一列最窄到多少（让开印和落款时）。 */
const TALK_NARROW = 180;
/**
 * 左下那一列摆在哪（#wrap 里）：上沿在最左那一列和她的罐 / 盒底下，下沿和棋盘下沿齐（收着那一行在最底下）。
 * note：挪到棋盘左边的印和落款；落款伸进这一列时，这一列右边收到它左边。
 */
function talkBox(b, W, H, rail, note = /** @type {{ x0: number, y0: number, x1: number, y1: number } | null} */ (null)) {
  const propsOn = !$("board").hidden && !sheetCovers();
  const bottom = Math.round(Math.min(H - 6, b.y + b.s));
  const top0 = Math.max(8, rail ? rail.bottom + 8 : 0, propsOn ? leftPropBottom(S.kind, b.s, b.y, b.x, rail) + 8 : 0);
  const top = Math.round(Math.min(top0, bottom - TALK_TAB - 120));
  const desk = b.x - TALK_LEFT;
  const own = desk >= TALK_DESK;
  let w = Math.round(own ? desk + 14 : Math.min(W * TALK_MAX_K, Math.max(TALK_MIN, desk + 150)));
  if (note && note.y1 > top && note.x0 - 6 - TALK_LEFT >= TALK_NARROW) w = Math.min(w, Math.round(note.x0 - 6 - TALK_LEFT));
  return { left: TALK_LEFT, top, bottom, w };
}
/** 摆盘边的纸签、桌上的摆件、她那一句……（placeSlips_）：推近的时候照不推近量（unpushed）。 */
function placeSlips() {
  unpushed(placeSlips_);
}
/**
 * 开局、终局镜头推近时（web/feel-cine.js 给 #wrap 挂一段暂停着的 scale）量位置、排版：先把那一段拨回不推近（currentTime 0），
 * 排完再拨回去（同一段脚本里，画面上看不出）。推着的时候量到的都被放大了（最左边那一列按没放大的量、#wrap 按放大的量，差出十来像素），
 * 照它排棋盘、摆件，画的时候又整栏一起放大：推近那一阵棋盘、摆件挪开一截，退开又跳回来，每挪一次光照层还要重新合成一遍。
 * @param {() => void} fn
 */
function unpushed(fn) {
  const push = $("wrap")
    .getAnimations()
    .find((a) => a.id === CINE_ANIM && a.playState === "paused" && Number(a.currentTime) > 0);
  if (!push) return fn();
  const t = push.currentTime;
  push.currentTime = 0;
  try {
    fn();
  } finally {
    push.currentTime = t;
  }
}
function placeSlips_() {
  const wrap = $("wrap");
  const W = wrap.clientWidth;
  const H = wrap.clientHeight;
  const wr = wrap.getBoundingClientRect();
  const st = $("stage");
  const sr = st.getBoundingClientRect();
  if (!(sr.width > 0)) return;
  // 窄窗口进出复盘时棋盘在播缩放（layout 的 flip）：按缩放完的位置摆，不按动画中途的样子。
  // 只认那一下（id「rv-flip」）。以前有动画就走 offsetTop，新局笺收起时 #stage 的 filter、opacity 过渡也算：
  // offsetTop 取整（71）、量出来的是 70.5，过渡完下一次摆放棋盒挪 1 像素、摆件的 key 变了，光照层整盘重新合成一次，
  // 那时手上拿着的子退回 2D 画（多画一张材质小图、那一帧样子不对）
  const measure = () => {
    const r = st.getBoundingClientRect();
    return st.getAnimations().some((a) => STAGE_MOVES.includes(a.id)) && st.offsetParent === wrap ? { x: st.offsetLeft, y: st.offsetTop, s: st.offsetWidth } : { x: r.left - wr.left, y: r.top - wr.top, s: r.width };
  };
  let b = measure();
  // 只开着「本局」：棋盘往左让开，纸不压最右那一路（挪了重新量）。纸的宽、一次开几张都按没让的位置算，让了不改它们
  const bx0 = b.x - shiftNow;
  const shift = paperShift(bx0, b.s, W);
  if (Math.abs(shift - shiftNow) >= 1 && stageBase) {
    const from = sr.left;
    st.getAnimations().find((a) => a.id === "paper-shift")?.cancel();
    setStageX(stageBase.rx - 2 * shift);
    shiftNow = shift;
    const to = st.getBoundingClientRect().left;
    const glide = !shiftQuiet && motion() === "normal" && Math.abs(from - to) > 1;
    // 光照层排的时候按棋盘没让时的位置盖住 #wrap：棋盘让了它跟着挪，窗口另一边露出一条没受光的桌面。按让完的位置重新量；
    // 要滑过去的话，滑的那一段（from - to）往外多画一截，滑的途中也盖得住
    const d = glide ? Math.ceil(Math.abs(from - to)) + 2 : 0;
    lighting.resize(from > to ? { l: d, t: 0, r: 0, b: 0 } : { l: 0, t: 0, r: d, b: 0 });
    if (glide) {
      const a = st.animate([{ transform: `translateX(${from - to}px)` }, { transform: "none" }], { duration: 320, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)", id: "paper-shift" });
      a.addEventListener("finish", () => placeSlips());
    }
    b = measure();
  }
  shiftQuiet = false;
  const slips = $("slips");
  // 第一个看得见的按钮（显隐在 renderKinds 里定，所以在这里量）
  const vis = [.../** @type {HTMLCollectionOf<HTMLElement>} */ (slips.children)].filter((b) => !b.hidden && b.getClientRects().length && b.textContent.trim());
  for (const b of slips.children) b.classList.toggle("first", b === vis[0]);
  // 最左边那一列（棋签、玩法签）：她那只罐 / 盒不给它让路（压上去时字描一圈晕）；「对话」那一条、她那一句从它和罐底下起
  const rail = railBox();
  // 这一行按钮写在棋盘外框线和画布下沿之间那一条盘边里（web/board-edge.js：layout 让棋盘留够这一条，棋盘画的时候报它从哪儿起）
  const lineY = slipLine(b.s) ?? b.s - slipEdge();
  const band = Math.max(0, b.s - lineY);
  st.style.setProperty("--slip-edge", `${Math.round(band)}px`);
  // 左右在外框里；下完了竖在棋盘右沿上的印、落款挡着时，在它左边
  let L = b.x + band;
  let R = b.x + b.s - band;
  slips.classList.remove("tight");
  let sh = slips.offsetHeight;
  const rowY = b.y + lineY + Math.max(0, (band - sh) / 2);
  // 两张纸的宽（下面摆纸时用）。宽：按字宽（CHAT_EM 个根字号，最多窗口宽的 CHAT_MAX_K），棋盘边上的桌面放得下就只铺在桌面上；
  // 放不下（中等窗口、方的棋盘）最窄 CHAT_MIN，压到棋盘边上一点，棋盘不动
  const tabW = chatTab();
  const roomL = bx0 - tabW;
  const roomR = W - (bx0 + b.s) - tabW;
  const pw = paperW(W, roomL, roomR);
  // 中等窗口纸拉开时压着棋盘沿：这一行停在纸中间。按纸拉开后的位置算（贴窗沿、pw 宽），不量正在滑进来的纸
  if (S.ledgerOpen && !$("ledger").hidden) R = Math.min(R, W - pw - tabW - 6);
  // 「对话」在左下一列：收着那一行、开着那一列压到棋盘时，这一行从它们右边起
  const ch = $("chat");
  const talk = !ch.hidden && ch.classList.contains("stack") ? talkBox(b, W, H, rail, talkNote(noteOnLeft(wr, b.x), b)) : null;
  if (talk) {
    const tog = $("chat-toggle");
    L = Math.max(L, talk.left + tog.offsetLeft + tog.offsetWidth + 6);
    if (S.chatOpen && talk.bottom - TALK_TAB > rowY) L = Math.max(L, talk.left + talk.w + 6);
  } else if (S.chatOpen && !ch.hidden) L = Math.max(L, pw + tabW + 6);
  for (const id of ["seal", "colophon"]) {
    const e = $(id);
    if (e.hidden) continue;
    const r = e.getBoundingClientRect();
    if (r.width && r.left - wr.left < R && r.bottom - wr.top > rowY && r.top - wr.top < rowY + sh) R = Math.min(R, r.left - wr.left - 6);
  }
  // 放不下就收紧一档（字小一点、挨近一点）
  let sw = slips.offsetWidth;
  if (sw > R - L) {
    slips.classList.add("tight");
    sw = slips.offsetWidth;
    sh = slips.offsetHeight;
  }
  let sx = Math.max(L, (L + R) / 2 - sw / 2);
  let sy = b.y + lineY + Math.max(0, (band - sh) / 2);
  // 课表、游历舆图、选卡（#primer-list，不是方的）：没有盘边，按钮在这一块底下正中（layout 给 --list-h 时在底下让出了 SLIP_ROW）
  if (listShown()) {
    slips.classList.remove("tight");
    sw = slips.offsetWidth;
    sh = slips.offsetHeight;
    const bottom = b.y + sr.height;
    sx = b.x + sr.width / 2 - sw / 2;
    sy = Math.min(H - sh - 4, bottom + 6);
  }
  // 题签：在棋盘右边（上沿和棋盘齐，下面让出你那只罐 / 盒）
  const desk = $("prdesk");
  if (!desk.hidden) {
    const x = b.x + b.s + DESK_GAP;
    const w = Math.max(160, Math.min(rootEm() * 34, W - x - chatTab() - DESK_GAP));
    const bottom = Math.max(b.y + 160, rightPropTop(S.kind, b.s, H) - 12);
    desk.style.left = `${Math.round(x)}px`;
    desk.style.width = `${Math.round(w)}px`;
    const top = Math.max(8, b.y);
    desk.style.top = `${Math.round(top)}px`;
    desk.style.maxHeight = `${Math.round(bottom - top)}px`;
  }
  // 新局页（五子棋）：右栏和天元上的子
  if (S.npOn) placeNewPage({ x: b.x, y: b.y, s: b.s, W, H, tab: chatTab(), gap: DESK_GAP, w: Math.min(deskMin() + 40, rootEm() * 26), bottom: Math.max(b.y + 160, rightPropTop(S.kind, b.s, H) - 12), top: 0 });
  // 她那一句：她那一边（棋盘左边那条桌面）的正中，从她的罐 / 盒底下往下到棋盘下沿
  const hl = $("herline");
  const ld = $("ledger");
  if (!hl.hidden) {
    const say = $("herline-say");
    // 左上角是她那只罐 / 盒，这一句先从它底下起（罐 / 盒不给字让路，字自己挑地方）
    const propsOn = !$("board").hidden && !sheetCovers();
    // 左下那一行「对话」在棋盘下沿那一截：让开它
    const bottom = b.y + b.s - (talk ? TALK_TAB + 8 : 30);
    const minFs = HERLINE_MIN;
    // 左沿让出那一条竖写的「对话」
    const lx = ch.hidden || talk ? 0 : chatTab();
    // 最高到哪：棋盘上沿往下一点；横着压到最左那一列（棋签、玩法签）时到那一列底下（字不压字）
    const textTop = b.y + Math.min(24, b.s * 0.04);
    // 她那一句从罐 / 盒底下起，空一点（像落款）
    const propBottom = propsOn ? leftPropBottom(S.kind, b.s, b.y, b.x, rail) + Math.round(rootEm() * 0.8) : 0;
    // 字和摆的地方都和上次一样：上次摆好的留着（缩字、分列要反复量，一次好几回样式重算）
    const offers = OFFERS.map((id) => ($(id).hidden ? "" : $(id).textContent)).join("|");
    const mood = $("herline-mood");
    const placeKey = JSON.stringify([herlineSaid, b.x, b.y, b.s, W, H, bottom, minFs, lx, textTop, propBottom, rail?.right, rail?.bottom, mood.hidden ? "" : mood.textContent, offers, rootEm(), say.className.replace(/\s*\b(cut|split|beside)\b/g, "")]);
    const placed = !herlineDirty && placeKey === herlinePlaced && herlineSaidAt === say.lastChild;
    herlineDirty = false;
    herlinePlaced = placeKey;
    const fitAt = (/** @type {number} */ top) => {
      // 提议照常跟在那一句下面；竖着放不下（那一句要截断）时，神色、那一句、提议横着排，那一句用整段高
      hl.classList.remove("beside");
      hl.style.height = "";
      hl.style.width = "";
      // 上一次摆的最高（罐底下那一段）不能卡住这一次量的列高
      hl.style.maxHeight = "";
      // 小印挂在右上角外边，不占列高；横着最多多宽、往右最多摆到哪都要给它留出那一条
      const pad = mood.hidden ? 0 : mood.offsetWidth + rootEm() * 0.6;
      const offer = $("herline-offer").offsetHeight;
      // 横着最多多宽：棋盘左沿往左到最左那一列（同一段高时）或窗沿；字不压棋盘
      const railR = rail && top < rail.bottom + 4 ? rail.right : 0;
      const room = b.x - 6 - (railR ? Math.max(lx, railR + 6) : lx + 4);
      fitHerline(say, Math.max(60, bottom - top - (offer ? offer + 40 : 16)), minFs, room - pad);
      if (offer && say.classList.contains("cut")) {
        hl.classList.add("beside");
        hl.style.height = `${Math.round(Math.max(80, bottom - top))}px`;
        const side = $("herline-mood").offsetWidth + $("herline-offer").offsetWidth + 2 * rootEm() * 0.8;
        fitHerline(say, Math.max(60, bottom - top - 8), minFs, room - side);
      }
      // 竖写的那一句排完（分开写、截断）宽了，外面这一条按里面量的定宽（不然 Chrome 按排之前的宽算，字伸出去压到棋盘）
      const kids = [...hl.children].filter((e) => e.getClientRects().length && getComputedStyle(e).position !== "absolute").map((e) => e.getBoundingClientRect().width);
      const gap = parseFloat(getComputedStyle(hl).columnGap) || 0;
      hl.style.width = `${Math.ceil(hl.classList.contains("beside") ? kids.reduce((a, w) => a + w, 0) + gap * Math.max(0, kids.length - 1) : Math.max(0, ...kids))}px`;
      // 在她的罐 / 盒底下：整块和罐 / 盒左右居中（像落款），只往右让开最左那一列、往左让开棋盘；
      // 最左那一列和棋盘之间放不下这一块时照下面的摆法（挪到那一列底下）
      const span = propsOn && top >= propBottom ? leftPropSpan(S.kind, b.s, b.x) : null;
      const spanLo = railR ? Math.max(lx, railR + 6) : lx;
      if (span && spanLo + hl.offsetWidth + pad <= b.x - 4) {
        // 小印挂右边；右边挨着棋盘挂不下、左边挂得下就挂左边，那一句照样和罐居中
        const want = (span[0] + span[1]) / 2 - hl.offsetWidth / 2;
        const onLeft = pad > 0 && want + hl.offsetWidth + pad > b.x - 4 && want - pad >= spanLo;
        hl.dataset.moodSide = onLeft ? "left" : "right";
        const left = onLeft ? want : Math.max(0, spanLo, Math.min(want, b.x - 4 - hl.offsetWidth - pad));
        hl.style.left = `${Math.round(left)}px`;
        hl.style.top = `${Math.round(top)}px`;
        hl.style.maxHeight = `${Math.round(Math.max(80, bottom - top))}px`;
        return top;
      }
      // 和最左那一列（棋签、玩法签）同一段高时，只在它右边那一截里居中；那一截放不下，挪到那一列底下再排一次
      const mid = lx + Math.max(8, (b.x - lx - hl.offsetWidth) / 2);
      const lo = railR && mid < railR + 2 ? Math.max(lx, railR + 6) : lx;
      let left = lo > lx ? lo + Math.max(0, (b.x - lo - hl.offsetWidth) / 2) : mid;
      const under = (rail?.bottom ?? 0) + 12;
      if (lo > lx && left + hl.offsetWidth + pad > b.x - 4 && under + 80 < bottom) return fitAt(under);
      // 怎么也放不下时也不压棋盘：贴着棋盘左沿（小印也不压）
      hl.dataset.moodSide = "right";
      left = Math.max(0, Math.min(left, b.x - 4 - hl.offsetWidth - pad));
      hl.style.left = `${Math.round(left)}px`;
      hl.style.top = `${Math.round(top)}px`;
      hl.style.maxHeight = `${Math.round(Math.max(80, bottom - top))}px`;
      return top;
    };
    if (!placed) {
      const below = fitAt(Math.max(textTop, propBottom));
      // 罐 / 盒底下几乎没地方（写不下六个字）、整句又要截断：往上挪到罐 / 盒上写放得下整句就挪（字描一圈晕，markOnProps）；
      // 挪了还是截断就不挪。罐 / 盒底下写得下就留在底下，放不下的照常缩字、截断
      if (say.classList.contains("cut") && below > textTop + 20 && bottom - below < 6 * minFs + 40) {
        fitAt(textTop);
        if (say.classList.contains("cut")) fitAt(below);
      }
      herlineSaidAt = say.lastChild;
    }
  } else herlinePlaced = "";
  // 两张纸（左「对话」、右「本局」）：纸签贴着窗沿、和棋盘竖着居中；展开的那张纸上下和棋盘齐。
  // 没有题签时棋盘在两条纸签之间居中，只是让开最左边那一列（layout 的 lt）往右挪了一点：两张纸一起压进棋盘的量和居中时一样，
  // 按两边的平均算（按窄的那边算，挪的那几十像素就把够宽的窗口算成一次一张）。有题签时棋盘故意偏左，按窄的那边算
  const room = S.deskOn || S.npOn ? Math.min(roomL, roomR) : (roomL + roomR) / 2;
  const onePaper = pw - room > b.s * ONE_PAPER_K;
  if (onePaper !== (card.dataset.onePaper === "1")) {
    if (onePaper) card.dataset.onePaper = "1";
    else delete card.dataset.onePaper;
    if (onePaper && S.chatOpen && S.ledgerOpen) queueMicrotask(render);
  }
  if (talk) {
    ch.style.left = `${talk.left}px`;
    ch.style.top = `${talk.top}px`;
    ch.style.height = `${talk.bottom - talk.top}px`;
    const cw = `${talk.w}px`;
    if (ch.style.getPropertyValue("--chat-w") !== cw) {
      ch.style.setProperty("--chat-w", cw);
      // 宽窄变了重新断行：人没往上翻就还停在最新那一句
      if (S.chatOpen && $("feed").dataset.stuck !== "no") feedToEnd($("feed"));
    }
  } else ch.style.left = "";
  for (const paper of [ch, ld]) {
    if (paper.hidden || (paper === ch && talk)) continue;
    // 左边「对话」那张：从最左那一列（枰、棋签、玩法签）底下起，不压它们；下沿照旧和棋盘齐
    const belowRail = paper === ch && rail;
    const top = belowRail ? Math.max(8, b.y, rail.bottom + 8) : Math.max(8, b.y);
    const ht = Math.max(220, Math.min(H - top - 8, belowRail ? b.y + b.s - top : b.s));
    paper.style.top = `${Math.round(top)}px`;
    paper.style.height = `${Math.round(ht)}px`;
    paper.style.setProperty("--chat-w", `${paper === ld ? ledgerW(b, W, pw) : pw}px`);
    // 「本局」那一栏的字到右下角那只罐 / 盒上面为止：记谱放不下时在上面滚，正看着的那一手不写到罐、盒（象棋盒里还摆着吃掉的子）上
    if (paper === ld) paper.style.setProperty("--ledger-foot", `${Math.max(0, Math.round(top + ht - rightPropTop(S.kind, b.s, H) + 6))}px`);
    const tabH = /** @type {HTMLElement} */ (paper.querySelector(".chat-toggle")).offsetHeight;
    // 左边「对话」那一条：不压最左边那一列和她那只罐 / 盒，放不下居中就往下挪
    const minY = paper === ch && rail ? (!$("board").hidden && !sheetCovers() ? leftPropBottom(S.kind, b.s, b.y, b.x, rail) : rail.bottom) + 8 - top : 0;
    paper.style.setProperty("--tab-y", `${Math.round(Math.max(0, Math.min(ht - tabH, Math.max(minY, b.y + b.s / 2 - top - tabH / 2))))}px`);
  }
  slips.style.left = `${Math.round(Math.max(0, Math.min(sx, W - sw)))}px`;
  slips.style.top = `${Math.round(Math.max(0, Math.min(sy, H - sh)))}px`;
  // 书签换了一套（下完、进复盘……）：换下来的抽回去、新的一条条抽出来（web/slips-anim.js）
  slipsMotion.after(slips, wrap);
  const kr = $("keyrow");
  kr.style.top = `${Math.round(b.y + b.s + 4)}px`;
  // 桌上的摆件：棋盘看得见时才放（课表、游历地图那几页不放）；象棋盒里装着吃掉的子
  const on = !$("board").hidden && !sheetCovers();
  const capsAll = on && S.kind === "xiangqi" ? (alt()?.caps?.(S.review) ?? []) : [];
  // 刚吃的那一颗先不画进棋盒（桌上那一颗从淡到实落进去，CAP_HOLD 毫秒后再画进光照层）
  // 只在吃子动画真的在播时扣住（摆局面、悔棋、关了再开不扣）；到点还没被 finish 放掉才补画一次
  if (capsAll.length > capSeen && capSeen >= 0 && motion() !== "off" && feel.busy()) {
    capHoldUntil = performance.now() + CAP_HOLD;
    setTimeout(() => {
      if (!capHoldUntil) return;
      capHoldUntil = 0;
      render();
    }, CAP_HOLD + 20);
  }
  if (capsAll.length < capSeen) capHoldUntil = 0;
  capSeen = capsAll.length;
  const held = performance.now() < capHoldUntil;
  const caps = held ? capsAll.slice(0, -1) : capsAll;
  // 你执哪一色：你那只罐在右下角（五子棋、围棋）。残局、游历这些页先问它自己（以前一律问对弈那一局，残局执白时罐摆反了）
  // 新局页：照执子摆（执白、你让她是白罐在你这边；猜先按执黑摆）
  const you = S.kind === "xiangqi" ? 1 : S.npOn ? npYou() : (alt()?.youColor?.() ?? playNow().youColor?.() ?? 1);
  // 限时的局：棋盘右边一只香盒（web/incense.js），放不下（或窄窗口）就只出写秒数的小印
  const incense = on && !!incenseNow();
  // 竹简、茶壶、杯：不压窗口按钮、「对话」、「本局」那一栏（avoid），不进右边一栏字的禁放区（keep，放不下就不摆）
  const avoid = on ? propAvoid(wr, b.x) : [];
  const reach = stageBase?.reach != null ? stageBase.reach * b.s : null;
  const keep = on ? keepOut(wr, W, H) : [];
  const entering = document.documentElement.classList.contains("entering");
  const laid = on ? propsFor({ kind: S.kind, W, H, board: b, slips: { x: sx, y: sy, w: sw, h: sh }, caps, you, incense, avoid, reach, keep, rail }) : [];
  // 入场停着时（web/entrance.js）：一面墙上开个圆门（css/base.css「入场」），门对着棋盘，棋盘以外的摆件先不摆
  const placed = entering ? laid.filter((p) => p.x < b.x + b.s) : laid;
  if (entering) gateAt(wr, b);
  propsLast = placed;
  propsBoard = b;
  incenseLast = placed.find((p) => p.type === "incense") ?? null;
  renderTimeSeals();
  // 两只罐正在换位（web/bowl-swap.js）：罐先不画进光照层、#props
  const list = glideProps(swapBowls(placed, you), b, on, W, H);
  if (on && S.npOn) prefetchBowls(placed, b);
  /** 开局以后的那一桌：棋盘滑到正中。 */
  const laterProps = (/** @type {boolean} */ inc) =>
    npTo ? propsFor({ kind: S.kind, W, H, board: { x: b.x + npTo.dx, y: b.y + (b.s - npTo.side) / 2, s: npTo.side }, slips: { x: sx + npTo.dx, y: sy, w: sw, h: sh }, caps, you, incense: inc, avoid, reach: null, keep: [], rail }) : [];
  if (on && S.npOn) prefetchProps(placed, b, () => laterProps(incense));
  if (on && S.npOn && limitNow[S.kind] !== "off") warmIncenseBox(() => laterProps(true).find((p) => p.type === "incense"));
  const full = held && on ? propsFor({ kind: S.kind, W, H, board: b, slips: { x: sx, y: sy, w: sw, h: sh }, caps: capsAll, you, incense, avoid, reach, keep, rail }) : list;
  markOnProps(on ? list : [], wr);
  renderBacking(on, wr);
  // 杯上的热气：换了一局茶重新是热的；字压上来的那一块不画
  steam.set(on ? list.filter((p) => p.type === "cup") : [], { game: `${S.kind}|${S.recordId ?? ""}`, dark: darkTheme(), avoid: on ? textBoxes(wr) : [] });
  renderCapMarks(on ? full : [], capsAll, W, H);
  // 子从棋罐里来——告诉效果层两只罐在窗口里哪儿（五子棋、围棋；你执的那一色是你的罐）
  const bw = placed.filter((p) => p.type === "bowl");
  const at = (p) => (p ? { x: wr.left + p.x, y: wr.top + p.y, r: p.r, color: p.color } : null);
  useBowls(bw.length ? { you: at(bw.find((p) => p.color === you)), her: at(bw.find((p) => p.color !== you)) } : null);
  // 象棋的两只棋盒：再来一局归位时，吃掉的子从这里出来
  const bx = list.filter((p) => p.type === "box");
  useBoxes(bx.length ? { you: at(bx.find((p) => p.who === "you")), her: at(bx.find((p) => p.who === "her")) } : null);
  const key = `${propsKey(list)}|${darkTheme() ? "d" : "l"}`;
  // feel-lighting.d.ts 还没写 setProps、setCarve
  const changed = /** @type {any} */ (lighting).setProps(list, key, litPainter());
  paintProps(list, key, W, H);
  // 这一行字刻进盘边（光照层开着时）
  const carveChanged = carveSlips(b, wr);
  // 光照层的摆件、刻字变了：盘面要重新合成一次（begin 会重画）；同一轮里只补一次
  if ((changed || carveChanged) && lighting.on() && !propsDirty) {
    propsDirty = true;
    queueMicrotask(() => {
      propsDirty = false;
      renderBoard();
    });
  }
}
/**
 * 竹简、茶杯、茶壶不能压的地方（#wrap 里的 CSS 像素）：右上角那一排窗口按钮（音量、收起、关掉）、左下「对话」那一行和拉开的「对话」那一栏。
 * 背景画上的月不让：她的壶、杯就挨着棋盘右上角，压到月上也行。
 */
function propAvoid(/** @type {DOMRect} */ wr, /** @type {number} */ boardX) {
  const out = [];
  // 挪到棋盘左边的印和落款：你的杯从它左边让开
  const note = noteOnLeft(wr, boardX);
  if (note) out.push({ x0: note.x0 - 6, y0: note.y0 - 6, x1: note.x1 + 6, y1: note.y1 + 6, aside: true });
  const acts = document.querySelector("#bar .acts");
  const chat = $("chat-toggle");
  // 「本局」开着时字直接写在桌上：竹简、茶壶、杯让开那一栏（右下角的罐不让，压上去的字描窄晕）
  const ld = $("ledger");
  const col = !ld.hidden && ld.classList.contains("open") ? $("ledger-panel") : null;
  // 「对话」拉开了：你的杯不从那一栏底下露出来（压着输入框）
  const talk = $("chat");
  const said = !talk.hidden && talk.classList.contains("open") ? $("chat-panel") : null;
  // 四边多让一点
  for (const [e, pad] of /** @type {[Element | null, number][]} */ ([[acts, 6], [chat && !chat.hidden ? chat : null, 6], [col, 0], [said, 6]])) {
    const r = e?.getBoundingClientRect();
    if (r && r.width > 0 && r.height > 0) out.push({ x0: r.left - wr.left - pad, y0: r.top - wr.top - pad, x1: r.right - wr.left + pad, y1: r.bottom - wr.top + pad });
  }
  return out;
}
/** 禁放区比字框左右、上下各多让多少（CSS 像素）。 */
const KEEP_PAD_X = 10;
const KEEP_PAD_Y = 8;
/**
 * 右边一栏有字的页（新局页右栏、题签（启蒙、残局、游历一关）、菜单里点开的那一页）：那一栏的字框连上下留白，竹简、茶壶、杯不进去
 * （feel-props.js 的 extrasFor 的 keep）。一行一块：同一栏里竖着叠在一起的几样（一行设置的名字、值、右边的按钮）合成从左到右一整块，
 * 摆件挤不进行里；行和行之间留白也算进去，标题和紧跟的一行连成一片。按整栏一大块算的话右边一样都放不下，行短的地方（标题右边）留给茶具。
 * 只算窗口里的那一截。「本局」那一栏不在这里（propAvoid：罐不躲，竹简、壶、杯让开）。
 */
function keepOut(/** @type {DOMRect} */ wr, /** @type {number} */ W, /** @type {number} */ H) {
  /** @type {Map<string, { x0: number, y0: number, x1: number, y1: number }[]>} */
  const cols = new Map();
  for (const { key, el } of tableTexts([...TABLE_COLS, SIDE_COL])) {
    if (key !== "sheet-col" && key !== "prdesk" && key !== "side") continue;
    const r = el.getBoundingClientRect();
    const b = { x0: Math.max(0, r.left - wr.left), y0: Math.max(0, r.top - wr.top), x1: Math.min(W, r.right - wr.left), y1: Math.min(H, r.bottom - wr.top) };
    if (b.x1 > b.x0 && b.y1 > b.y0) cols.set(key, [...(cols.get(key) ?? []), b]);
  }
  const out = [];
  deskLowest(cols.get("prdesk"), W, H);
  for (const boxes of cols.values()) {
    boxes.sort((a, b) => a.y0 - b.y0);
    /** @type {{ x0: number, y0: number, x1: number, y1: number }[]} */
    const rows = [];
    for (const b of boxes) {
      // 竖着和上一行叠上（留 2 像素）就并进那一行
      const row = rows.find((w) => Math.min(w.y1, b.y1) - Math.max(w.y0, b.y0) > 2);
      if (row) Object.assign(row, { x0: Math.min(row.x0, b.x0), y0: Math.min(row.y0, b.y0), x1: Math.max(row.x1, b.x1), y1: Math.max(row.y1, b.y1) });
      else rows.push({ ...b });
    }
    out.push(...rows.map((w) => ({ x0: w.x0 - KEEP_PAD_X, y0: w.y0 - KEEP_PAD_Y, x1: w.x1 + KEEP_PAD_X, y1: w.y1 + KEEP_PAD_Y })));
  }
  return out;
}
/**
 * 同一题、同一关里，题签的字最低写到过哪就一直按那么低留：她那一句一行、两行地换，题签底下跟着伸缩，
 * 不记着的话茶具和竹简每换一句就互相让一次位。换了一题、一关（标题变了）、窗口变了重新记；题签收起来就忘掉。
 * @type {{ key: string, y: number }}
 */
let deskLow = { key: "", y: 0 };
function deskLowest(/** @type {{ x0: number, y0: number, x1: number, y1: number }[] | undefined} */ boxes, /** @type {number} */ W, /** @type {number} */ H) {
  if (!boxes?.length) return void (deskLow = { key: "", y: 0 });
  const key = [S.kind, W, H, $("primer-page").querySelector(".e")?.textContent ?? ""].join("|");
  const last = boxes.reduce((a, b) => (b.y1 > a.y1 ? b : a));
  const y = key === deskLow.key ? Math.max(deskLow.y, last.y1) : last.y1;
  deskLow = { key, y };
  if (y > last.y1) boxes.push({ x0: last.x0, y0: last.y1 - 3, x1: last.x1, y1: y });
}
/** 桌上那几样字（tableTexts）在 #wrap 里的外框：热气画到这里就擦掉。 */
function textBoxes(/** @type {DOMRect} */ wr) {
  return tableTexts().map(({ r }) => ({ x0: r.left - wr.left, y0: r.top - wr.top, x1: r.right - wr.left, y1: r.bottom - wr.top }));
}
/** 桌上这几样字压到摆件上时描一圈晕（她那一句、最左那一列、「对话」那一行）。 */
const TABLE_TEXT = ["herline", "kinds", "modes", "mid", "chat-toggle"];
/** 一栏写在桌上的字（新局页右栏、题签）：按一样一样的字算，压着摆件的那几样才描晕。 */
const TABLE_COLS = [
  // 开局时新局页那一份淡出的影子（.np-ghost，也带着 id、data-np）不算：竹简、茶具照开局以后的样子一次摆好，不等它淡完再挪一次
  ["sheet-col", "#sheet[data-np]:not(.np-ghost) .sheet-col"],
  ["prdesk", "#prdesk"],
  ["ledger", "#ledger.open #ledger-panel"],
];
/** 菜单里点开的那一页（棋缘、棋录、对手、设置……；新局页、「本局」那两页不算）：只给禁放区量（keepOut），压着摆件不描晕（摆件在蒙层底下）。 */
const SIDE_COL = /** @type {[string, string]} */ (["side", '#card[data-page]:not([data-page="new"], [data-page="review"], [data-page="talk"]) #side > .page:not([hidden])']);
/** 一栏里自己算一样字的：按钮、开关、图标，或者底下没有块级子元素的（一行字）。 */
const TEXT_LEAF = new Set(["BUTTON", "INPUT", "SELECT", "A", "svg", "IMG", "CANVAS"]);
/**
 * 桌上的字：{ key（哪一样 / 哪一栏）, r（窗口里的外框）, el }。藏着的、没大小的不算。
 * 一栏里的字按字本身的外框量（Range）：一行字的块比字宽（右边空着一截），按块量会把没压着摆件的字也算成压着。
 * cols：哪几栏（默认 TABLE_COLS）。
 * @returns {{ key: string, r: { left: number, top: number, right: number, bottom: number }, el: Element }[]}
 */
function tableTexts(cols = TABLE_COLS) {
  const out = [];
  const shown = (/** @type {Element} */ e, /** @type {DOMRect} */ r) => r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden";
  for (const id of TABLE_TEXT) {
    const e = $(id);
    if (!e || e.hidden) continue;
    const r = e.getBoundingClientRect();
    if (shown(e, r)) out.push({ key: id, r, el: e });
  }
  for (const [key, sel] of cols) {
    const col = document.querySelector(sel);
    if (!col || /** @type {HTMLElement} */ (col).hidden || !col.getBoundingClientRect().width) continue;
    const walk = (/** @type {Element} */ e) => {
      for (const c of e.children) {
        if (/** @type {HTMLElement} */ (c).hidden) continue;
        const cs = getComputedStyle(c);
        if (cs.display === "none") continue;
        const blocks = [...c.children].some((k) => !/^inline/.test(getComputedStyle(k).display) || TEXT_LEAF.has(k.tagName));
        if (!TEXT_LEAF.has(c.tagName) && (cs.display === "contents" || blocks)) {
          walk(c);
          continue;
        }
        let r = c.getBoundingClientRect();
        if (!TEXT_LEAF.has(c.tagName) && c.textContent?.trim()) {
          const rg = document.createRange();
          rg.selectNodeContents(c);
          const t = rg.getBoundingClientRect();
          if (t.width > 0 && t.height > 0) r = t;
        }
        if (shown(c, r)) out.push({ key, r, el: c });
      }
    };
    walk(col);
  }
  return out;
}
/**
 * 字压在摆件上：摆件不挪、不糊，压着摆件的那几样字（她那一句、最左那一列、新局页右栏和题签里的一样样字）标上 data-on-prop，
 * css/table.css 给它们贴着笔画描一圈很窄的晕（身后桌面的颜色往和字相反的方向偏一点），字从罐、壶、竹简上浮出来。
 */
function markOnProps(/** @type {any[]} */ list, /** @type {DOMRect} */ wr) {
  const boxes = list.map(propBox).filter(Boolean);
  const on = new Set();
  for (const { r, el } of boxes.length ? tableTexts() : []) {
    const t = { x0: r.left - wr.left, y0: r.top - wr.top, x1: r.right - wr.left, y1: r.bottom - wr.top };
    if (boxes.some((b) => Math.min(t.x1, b.x1) - Math.max(t.x0, b.x0) >= 2 && Math.min(t.y1, b.y1) - Math.max(t.y0, b.y0) >= 2)) on.add(el);
  }
  for (const e of document.querySelectorAll("[data-on-prop]")) if (!on.has(e)) e.removeAttribute("data-on-prop");
  for (const e of on) if (!e.hasAttribute("data-on-prop")) e.setAttribute("data-on-prop", "");
}
/**
 * 桌上一整块字的后面（css/backing.css）：块在哪、开没开。每块一层，比字的外框四边各大 BACKING_PAD，
 * 遮罩从字的外框往外慢慢淡到没有。字收起来（data-on 摘掉）这一层跟着淡出，位置留在原处不跳。
 */
const BACKING_PAD = 56;
/** @type {[string, () => (Element | null)[]][]} */
const BACKED = [
  ["col", () => (sheetShown() ? [document.querySelector("#sheet[data-np] .sheet-col")] : [])],
  ["desk", () => [$("prdesk")]],
  ["her", () => [$("herline")]],
  ["bar", () => [$("kinds"), $("modes")]],
  // 「本局」：笺头和那一页里看得见的几块（复盘时是复盘那一页的，下着时是记谱那一块）
  ["ledger", () => (ledgerShownOpen() ? [$("ledger-head"), ...($("ledger").classList.contains("rv") ? $("p-review").querySelectorAll(":scope > :not([hidden])") : [$("gopanel")])] : [])],
];
function ledgerShownOpen() {
  const ld = $("ledger");
  return !ld.hidden && ld.classList.contains("open");
}
function renderBacking(/** @type {boolean} */ on, /** @type {DOMRect} */ wr) {
  const layer = $("text-backing");
  if (!layer) return;
  for (const [key, els] of BACKED) {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const e of on ? els() : []) {
      if (!e || /** @type {HTMLElement} */ (e).hidden || getComputedStyle(e).visibility === "hidden") continue;
      const r = e.getBoundingClientRect();
      if (!(r.width > 0 && r.height > 0)) continue;
      x0 = Math.min(x0, r.left - wr.left);
      y0 = Math.min(y0, r.top - wr.top);
      x1 = Math.max(x1, r.right - wr.left);
      y1 = Math.max(y1, r.bottom - wr.top);
    }
    let d = /** @type {HTMLElement | null} */ (layer.querySelector(`[data-for="${key}"]`));
    const shown = x1 > x0;
    if (!shown) {
      if (d) delete d.dataset.on;
      continue;
    }
    if (!d) {
      d = document.createElement("div");
      d.className = "backing";
      d.dataset.for = key;
      layer.append(d);
    }
    const P = BACKING_PAD;
    Object.assign(d.style, { left: `${Math.round(x0 - P)}px`, top: `${Math.round(y0 - P)}px`, width: `${Math.round(x1 - x0 + 2 * P)}px`, height: `${Math.round(y1 - y0 + 2 * P)}px` });
    d.dataset.on = "";
  }
}
/**
 * 光照层开着：这一行字刻进盘边（光照层的底色和高度，跟着光走），按钮上的字藏起来；关着时 css/slips.css 用影子近似。回刻的字变没变。
 * 按钮换一套的动画（web/slips-anim.js）还在播：先照常显示字，播完再只刻一次（刻的位置按字落定的地方量）——
 * 不重摆整个桌面（她那一句竖写的排法再算一遍会变）。只认那几下（element.animate），不认 CSS 过渡（指上去的缩放、朱墨淡入）。
 */
function carveSlips(b, wr) {
  const slips = $("slips");
  const wrap = $("wrap");
  const moving = [...slips.getAnimations({ subtree: true }), ...[...wrap.querySelectorAll(".slips-ghost")].flatMap((g) => g.getAnimations())].filter(
    (a) => a.playState === "running" && !(typeof CSSTransition !== "undefined" && a instanceof CSSTransition),
  );
  if (moving.length && !carveWait) {
    carveWait = true;
    Promise.allSettled(moving.map((a) => a.finished)).then(() => {
      carveWait = false;
      const w = wrap.getBoundingClientRect();
      const r = $("stage").getBoundingClientRect();
      if (!(r.width > 0)) return;
      if (carveSlips({ x: r.left - w.left, y: r.top - w.top, s: r.width }, w) && lighting.on() && !propsDirty) {
        propsDirty = true;
        queueMicrotask(() => {
          propsDirty = false;
          renderBoard();
        });
      }
    });
  }
  // 浅色主题光影开着的夜里不刻：一处火照着的盘边明暗不匀，墨刻进去暗的那头看不出（量下来 1.6–2.7:1），
  // 这时字照光影关时那样写在按钮上，墨色跟着桌上的字换成浅的（css/table.css 的 data-lit-table="night"）
  const litNight = document.documentElement.dataset.litTable === "night" && document.documentElement.dataset.theme !== "dark";
  // 入场停着时（:root.entering）按钮那一行藏着，盘边上也不刻它的字
  // 围棋做题时盘边是暗的：浅色主题下也不刻，字照浅色写着（css/slips.css）
  const dim = $("board").hasAttribute("data-dim") && document.documentElement.dataset.theme !== "dark";
  const carved = lighting.on() && !litNight && !(dim && S.kind === "go") && !moving.length && !listShown() && !$("board").hidden && !slips.hidden && !document.documentElement.classList.contains("entering");
  slips.classList.toggle("carved", carved);
  const cv = carved ? carveOf(slips, b, wr) : [];
  return /** @type {any} */ (lighting).setCarve(cv, JSON.stringify(cv));
}
/** 等按钮换一套的动画播完再刻（只排一次）。 */
let carveWait = false;
/**
 * 这一行按钮刻进盘边的字（光照层 setCarve）：每个字一项，位置是字的中心（棋盘画布的 CSS 像素，按 DOM 里字真的摆在哪量），
 * tone：主按钮（.ink、.red）填朱 red、点不了的浅刻 off、别的墨色 ink；盘面是深色时后面加 -d（填淡粉）。
 * 深色主题里盘面也可以是浅色木头（主题写 --slab-light: 1），那时照浅色刻墨。悔棋的次数照它自己的字体、字号。
 */
function carveOf(slips, b, wr) {
  const out = [];
  const lightSlab = getComputedStyle(document.documentElement).getPropertyValue("--slab-light").trim() === "1";
  const dk = darkTheme() && !lightSlab ? "-d" : "";
  const range = document.createRange();
  for (const btn of slips.children) {
    if (!(btn instanceof HTMLElement) || btn.hidden || !btn.getClientRects().length) continue;
    const tone = (/** @type {HTMLButtonElement} */ (btn).disabled ? "off" : btn.matches(".ink, .red") ? "red" : "ink") + dk;
    const walk = document.createTreeWalker(btn, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const el = n.parentElement;
      if (!el || el.closest("i")) continue;
      const cs = getComputedStyle(el);
      const size = Math.round(parseFloat(cs.fontSize) * 10) / 10;
      const text = n.textContent ?? "";
      for (let k = 0; k < text.length; k++) {
        const ch = text[k];
        if (!ch.trim()) continue;
        range.setStart(n, k);
        range.setEnd(n, k + 1);
        const r = range.getBoundingClientRect();
        if (!r.width) continue;
        out.push({ ch, x: Math.round((r.left + r.width / 2 - wr.left - b.x) * 10) / 10, y: Math.round((r.top + r.height / 2 - wr.top - b.y) * 10) / 10, size, font: cs.fontFamily, tone });
      }
    }
  }
  return out;
}
/** 象棋：刚吃的那一颗在桌上从淡到实落进棋盒的那一小段（毫秒；SLOT_IN 120 + 420 再留一点）。 */
const CAP_HOLD = 700;
let capSeen = -1;
let capHoldUntil = 0;
/**
 * 吃子落进哪：围棋两只罐旁边各一个「提 N」（data-cap-slot go-1 黑提的、go-2 白提的，被提的子飘进来）；
 * 象棋棋盒里新进来那一颗的位置上一个 <i data-cap-new>（xq-you / xq-her 两个，同一处），web/feel-capture.js 让它从淡到实。
 */
/** 「提 N」的左上角离罐心横竖各多少个半径（0.8 → 斜着 1.13 个半径，在罐沿外面）。 */
const CAPMARK_OUT = 0.8;
function renderCapMarks(list, capsAll, W, H) {
  const box = $("capmarks");
  box.classList.toggle("held", performance.now() < capHoldUntil);
  const marks = [];
  const go = S.kind === "go" ? goNow().caps?.() : null;
  for (const p of list) {
    if (p.type === "bowl" && go) {
      // 黑罐旁边写黑提了几颗（被提的白子飘进来），白罐同理：写在罐右下外面（CAPMARK_OUT），不压罐沿；罐半露在窗口边上时数字挪进窗口里。0 颗时藏着（.zero）
      const n = go[p.color - 1] ?? 0;
      // 窗口右半边的罐（你那只）写在左下外面（字往左排，右边贴着窗口边会被挤回罐上）
      const west = p.x > W / 2;
      const x = west ? p.x - p.r * CAPMARK_OUT : Math.max(8, Math.min(W - 54, p.x + p.r * CAPMARK_OUT));
      const y = Math.min(H - 28, p.y + p.r * CAPMARK_OUT);
      marks.push(`<span class="capmark${n ? "" : " zero"}${west ? " west" : ""}" style="left:${Math.round(x)}px;top:${Math.round(y)}px"><small>提</small><span data-cap-slot="go-${p.color}">${n}</span></span>`);
    }
    // 让子局：让掉的子在受让那一方的盒里，盒边写「她让的马」（窄窗口盒子从窗口边露一截，不写）
    const gift = p.type === "box" ? capsAll.filter((q) => q.gift && q.by === p.who) : [];
    if (gift.length) {
      const names = gift.map((q) => q.name);
      const what = names.length === 2 && names[0] === names[1] ? `双${names[0]}` : names.join("");
      const top = p.who === "you" ? p.y - p.h / 2 - 30 : p.y + p.h / 2 + 6;
      marks.push(`<span class="capmark gift" data-gift="${p.who}" style="left:${Math.round(Math.max(8, Math.min(W - 120, p.x - p.w / 2)))}px;top:${Math.round(top)}px">${p.who === "you" ? "她" : "你"}让的${what}</span>`);
    }
    // 两只盒子，刚吃的那一颗落进吃它的那一方的盒子（左你、右她）
    const q0 = capsAll.at(-1);
    if (p.type === "box" && q0 && !q0.gift && (q0.by ?? "you") === (p.who ?? "you")) {
      const at = boxSlots(p).at(-1);
      const q = q0;
      if (at && q)
        for (const by of [q.by ?? "you"])
          marks.push(`<span class="capnew" data-cap-slot="xq-${by}" style="left:${Math.round(at.x - at.r)}px;top:${Math.round(at.y - at.r)}px;width:${Math.round(at.r * 2)}px;height:${Math.round(at.r * 2)}px"><i data-cap-new class="${q.red ? "red" : "black"}" style="font-size:${Math.max(7, Math.round(at.r * 1.12))}px">${q.dark ? "" : q.face}</i></span>`);
    }
  }
  const html = marks.join("");
  if (box.dataset.k !== html) {
    box.dataset.k = html;
    box.innerHTML = html;
  }
}

/**
 * 两只罐换位：上一次摆的和这一次你执的颜色不同，而且换的这一下和新局页有关（新局页上挑执子、从新局页开局猜错了、
 * 下完一局回新局页）——两只罐提起来、换过去、放下（web/bowl-swap.js）；残局、游历这些页进出照旧直接换。回这一次画进光照层、#props 的摆件。
 */
let bowlsAt = { kind: "", you: 0, np: false, bowls: /** @type {any[]} */ ([]) };
function swapBowls(/** @type {any[]} */ list, /** @type {number} */ you) {
  const bowls = list.filter((p) => p.type === "bowl");
  const prev = bowlsAt;
  bowlsAt = { kind: S.kind, you, np: S.npOn, bowls };
  if (!bowls.length) {
    bowlSwap.stop();
    return list;
  }
  const m = motion();
  const same = m !== "off" && prev.kind === S.kind && prev.bowls.length === bowls.length;
  const ms = SWAP_MS[m === "less" ? "less" : "normal"];
  // 从新局页开局、执子换了（猜错了）：两只罐先提起来，棋盘等提起来再滑；罐一路走到棋盘滑完的位置再放下。
  // 执子没换：罐画在新位置，跟着棋盘一起滑（光照层、#props 随 #stage 挪）。
  if (same && prev.np && !S.npOn && sliding()) {
    if (prev.you && prev.you !== you) {
      bowlSwap.start(prev.bowls, bowls, ms, { less: m === "less", wait: true });
      delaySlide(ms.lift);
    } else bowlSwap.stop();
  } else if (same && prev.you && prev.you !== you && (prev.np || S.npOn)) bowlSwap.start(prev.bowls, bowls, ms, { less: m === "less" });
  // 换着的时候棋盘重排了（开局那一下）：进来的落点跟着新的位置
  else if (bowlSwap.busy()) bowlSwap.retarget(bowls);
  return bowlSwap.busy() ? list.filter((p) => p.type !== "bowl") : list;
}
const bowlSwap = createBowlSwap({
  canvas: /** @type {HTMLCanvasElement} */ ($("props-fly")),
  wrap: $("wrap"),
  dark: () => darkTheme(),
  done: () => {
    render();
    flushSeat();
  },
  until: slideEnd,
  // 光照层开着：罐照光照层的光单独算一张（at 是棋盘坐标）
  sprite: (p) => (lighting.on() ? /** @type {any} */ (lighting).litSprite({ ...bowlSprite(p), at: [p.x - propsBoard.x, p.y - propsBoard.y], far: true }) : null),
});
/**
 * 新局页进出、棋盘滑的那一下：壶、杯、竹简这些照窗口摆的，开局前后离棋盘远近不一样，跟着棋盘滑起步就先跳一下；
 * 挑出来另挪（web/prop-glide.js），这一下先不画进光照层、#props。罐不在这里（换位走 swapBowls，没换就照棋盘摆、跟着滑正好）。
 */
let glideAt = { kind: "", np: false, on: false, W: 0, H: 0, props: /** @type {any[]} */ ([]), board: { x: 0, y: 0, s: 0 } };
/** 这一下另挪是从哪一次摆起的（新局页上最后那一次）。 @type {typeof glideAt | null} */
let glideFrom = null;
function glideProps(/** @type {any[]} */ list, /** @type {{ x: number, y: number, s: number }} */ b, /** @type {boolean} */ on, /** @type {number} */ W, /** @type {number} */ H) {
  const prev = glideAt;
  const props = list.filter((p) => p.type !== "bowl");
  glideAt = { kind: S.kind, np: S.npOn, on, W, H, props, board: { x: b.x, y: b.y, s: b.s } };
  if (!on || prev.kind !== S.kind) {
    propGlide.stop();
    return list;
  }
  if (motion() !== "off" && prev.np !== S.npOn && prev.board.s > 0 && sliding() && !propGlide.busy()) {
    glideFrom = prev;
    propGlide.start(planGlide(prev, glideAt), prev.board, glideAt.board);
  } else if (propGlide.busy() && glideFrom) propGlide.retarget(planGlide(glideFrom, glideAt), glideAt.board);
  else if (!propGlide.busy() && settles(prev, glideAt)) {
    // 没在滑：只有照窗口摆的竹简、壶、杯会自己换地方（罐、盒、香盒照棋盘摆）
    const extra = (/** @type {typeof glideAt} */ g) => ({ props: g.props.filter((p) => EXTRA_PROPS.has(p.type)), board: g.board });
    // 挪得远的（超过四分之一个棋盘）在原处淡掉、新处淡出来，不横穿过字
    const moves = splitFar(planGlide(extra(prev), extra(glideAt)), glideAt.board.s * FAR_GLIDE);
    propGlide.settle(moves, prev.board, glideAt.board, motion() === "less" ? SETTLE_MS / 2 : SETTLE_MS);
  }
  return propGlide.busy() ? list.filter((p) => !propGlide.has(p)) : list;
}
/** 没在滑时摆件挪多远（按棋盘边长算）以内平移过去，再远的淡出淡入。 */
const FAR_GLIDE = 0.25;
/** 照窗口摆的那几样（会在棋盘没动时自己换地方）。 */
const EXTRA_PROPS = new Set(["bamboo", "cup", "teapot"]);
/**
 * 两次摆之间摆件挪了要不要慢慢挪过去：动效开着、同一种棋、同一页（新局页进出走滑的那一下）、窗口和棋盘大小没变（拖窗口大小时照旧跟着走）、
 * 上一次棋盘也看得见（从课表、游历舆图回来照旧直接摆）。棋盘挪了位置也算（「本局」让棋盘时），按棋盘折算。
 */
function settles(/** @type {typeof glideAt} */ prev, /** @type {typeof glideAt} */ next) {
  if (motion() === "off" || sliding() || !prev.on || !next.on) return false;
  if (prev.kind !== next.kind || prev.np !== next.np || prev.W !== next.W || prev.H !== next.H) return false;
  return Math.abs(prev.board.s - next.board.s) < 1;
}
const propGlide = createPropGlide({
  box: $("props-glide"),
  // 影子、2d 的颜色：深色主题，或光照层开着、桌子在灯下（暗）
  dark: () => darkTheme() || (lighting.on() && document.documentElement.dataset.litTable === "night"),
  done: () => render(),
  lit: () => lighting.on(),
  // 光照层开着：照光照层的光单独算一张（at 是棋盘坐标）；缓存里没有先借同一样最近的，都没有就等算好
  sprite: (p, ready) => {
    if (!lighting.on()) return null;
    const sp = propSprite(p);
    if (!sp) return null;
    const spec = { ...sp, at: [sp.cx - propsBoard.x, sp.cy - propsBoard.y], far: true };
    let got = null;
    let sync = true;
    const now = /** @type {any} */ (lighting).litSprites([spec], true, {
      // 算好了（或这一批作废了：路上光变了、画布重排了）再叫一次，作废的那一次重新要（prop-glide 限着次数）
      done: () => {
        if (!sync && !got) ready();
      },
    });
    sync = false;
    got = now?.[0] ?? null;
    return got;
  },
});
onSlidePlay((t) => {
  openProbe.slid();
  propGlide.play(t);
});
/** 摆件那一次排的棋盘（#wrap 里的位置），换位时算罐打光的样子用。 */
let propsBoard = { x: 0, y: 0, s: 0 };
/**
 * 新局页闲着时先把开局换罐要用的样子算好：两只罐、两种颜色各一张，按收起新局笺以后的光（开局猜错了两只罐提起来换位，
 * 那时刚开局、显卡正忙，当场现算要等它）。罐的位置按棋盘算（棋盘滑到正中，罐跟着走，样子照用）。
 */
function prefetchBowls(/** @type {any[]} */ placed, /** @type {{ x: number, y: number }} */ b) {
  if (!lighting.on()) return;
  const bowls = placed.filter((p) => p.type === "bowl");
  if (!bowls.length) return;
  const colors = [...new Set(bowls.map((p) => p.color))];
  /** @type {any} */ (lighting).prefetch(() => bowls.flatMap((p) => colors.map((c) => ({ ...bowlSprite({ ...p, color: c }), at: [p.x - b.x, p.y - b.y] }))), { tag: "np-bowls", calm: false });
}

/**
 * 新局页闲着时先把壶、杯、竹简打过光的样子算好（按收起新局笺以后的光）：开局滑的时候它们另挪（web/prop-glide.js），要现算就得等显卡。
 * 新局页上摆着的，加上开局以后才摆得下的（later：照开局时棋盘的位置、没有右栏的字摆一遍，竹简多半这时才有），到时候借同一样的那张。
 */
function prefetchProps(/** @type {any[]} */ placed, /** @type {{ x: number, y: number }} */ b, /** @type {() => any[]} */ later) {
  if (!lighting.on()) return;
  const specs = () =>
    [...placed, ...later()].flatMap((p) => {
      const sp = propSprite(p);
      return sp ? [{ ...sp, at: [sp.cx - b.x, sp.cy - b.y] }] : [];
    });
  /** @type {any} */ (lighting).prefetch(specs, { tag: "np-props", calm: false });
}

/** 设了每手限时：新局页闲着时先把香盒的木纹、香灰画好（一种棋一个大小只画一次）。 */
let incenseWarm = "";
let incenseWait = false;
function warmIncenseBox(/** @type {() => any} */ box) {
  if (incenseWait) return;
  incenseWait = true;
  idleQuiet(() => {
    incenseWait = false;
    const p = S.npOn ? box() : null;
    if (!p) return;
    const tone = lighting.on() ? "lit" : darkTheme() ? "dark" : "light";
    const key = `${p.w}x${p.h}|${p.seed}|${tone}|${darkTheme()}`;
    if (key === incenseWarm) return;
    incenseWarm = key;
    warmIncense(p, tone);
  }, 2000);
}

/** 光照层没开（2d、关）时，摆件画在 #props 上；开着时这张藏起来。 */
let props2dKey = "";
function paintProps(list, key, W, H) {
  const cv = /** @type {HTMLCanvasElement} */ ($("props"));
  const gl = lighting.on();
  cv.hidden = gl || !list.length;
  if (cv.hidden) {
    props2dKey = "";
    return;
  }
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  // 和光照层一样伸到整张桌面的左、右、下沿：窗口边上的罐子被窗口边切，不在 #wrap 的边上切出一道硬边。
  // 棋盘正在滑（web/board-slide.js）：这张跟着整块挪，四边再多画一截（窗口外那半只罐、盒挪进来时是整的，边上不切出一道）
  const e0 = edgesOf($("wrap"));
  const pad = slidePad();
  const e = { l: e0.l + pad.l, t: e0.t + pad.t, r: e0.r + pad.r, b: e0.b + pad.b };
  const k2 = `${key}|${W}x${H}|${dpr}|${e.l},${e.t},${e.r},${e.b}`;
  if (k2 === props2dKey) return;
  props2dKey = k2;
  const cw = W + e.l + e.r;
  const ch = H + e.t + e.b;
  cv.width = Math.round(cw * dpr);
  cv.height = Math.round(ch * dpr);
  cv.style.left = `${-e.l}px`;
  cv.style.top = `${-e.t}px`;
  cv.style.width = `${cw}px`;
  cv.style.height = `${ch}px`;
  const g = cv.getContext("2d");
  if (!g) return;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, cw, ch);
  g.translate(e.l, e.t);
  paintProps2d(g, list, { dark: darkTheme() });
}

/** 字号：s · m · l（默认大，别的当 l）。 */
const textSize = () => (S.prefs.textSize === "s" || S.prefs.textSize === "m" ? S.prefs.textSize : "l");
/**
 * 默认字号从「中」改成「大」：以前的偏好里几乎都存着 "m"（默认值也会一起存），分不出是挑过的还是默认的，
 * 所以迁移一次——没到 textV 2 的，「中」（和没写的）改成「大」，「小」照旧；记下 textV: 2，以后照你挑的。
 */
function migrateTextSize() {
  if (S.prefs.textV === 2) return false;
  if (S.prefs.textSize !== "s") S.prefs.textSize = "l";
  S.prefs.textV = 2;
  return true;
}
/** 字号挂在 <html data-text> 上（style.css 的根字号乘 0.9 · 1 · 1.12）；中不挂。 */
function applyTextSize() {
  const t = textSize();
  if (t === "m") delete document.documentElement.dataset.text;
  else document.documentElement.dataset.text = t;
}

function savePrefs() {
  // 调试那一项只在设置里点了才发（saveDebug）：别拿页面上还没收到的旧值盖掉插件的
  const { debug: _debug, ...rest } = S.prefs;
  send({ type: "prefs", prefs: rest });
}
/** 设置最底下「调试」：开关、把棋缘当作哪一段（null 照实际）。插件拿住棋缘、重推 access。 */
function saveDebug(debug) {
  S.prefs.debug = debug;
  send({ type: "prefs", prefs: { debug } });
  render();
}

// ── 输入 ─────────────────────────────

const board = $("board");
const pointer = (e) => {
  const r = board.getBoundingClientRect();
  return view.cellAt(e.clientX - r.left, e.clientY - r.top);
};

const local = (e) => {
  const r = board.getBoundingClientRect();
  return [e.clientX - r.left, e.clientY - r.top];
};
board.addEventListener("pointermove", (e) => {
  // 再想一手（五子棋）：鼠标下一颗你的虚影
  if (S.review) return void setRetryHover(e.pointerType === "touch" ? null : pointer(e));
  if (S.viewing) return;
  if (alt().move?.(...local(e))) renderBoard();
});
// 象棋能拖着走：按住自己的子拖到目标点
board.addEventListener("pointerdown", (e) => {
  if (S.kind !== "xiangqi" || S.viewing || S.review) return;
  if (alt().down(...local(e))) board.setPointerCapture?.(e.pointerId);
});
board.addEventListener("pointerup", (e) => {
  if (S.kind !== "xiangqi" || S.viewing || S.review) return;
  if (alt().up(...local(e))) render();
});
// 子一直拿在手上：光标在桌面上（棋盘、桌面空处，
// 不在按钮、纸签、笺、菜单上）时记下它在窗口里的位置；下不了的地方那颗子跟着光标走（board-view 的 float），能下的点照旧吸附。
// 离开窗口、轮到她、键盘光标在用时收起。
const TABLE_IDS = new Set(["wrap", "props", "stage", "lit", "board", "fx", "big", "fly", "card"]);
const onTable = (t) => !!t && (TABLE_IDS.has(t.id) || (t.classList?.contains("main") ?? false) || t === document.body || t === document.documentElement);
/** 光标在棋盘画布上的位置（CSS 像素，可以在画布外）；不在桌面上、菜单开着时 null。 */
function floatLocal() {
  if (!floatClient || S.menuOpen || S.menuPage || S.viewing || S.review) return null;
  const r = board.getBoundingClientRect();
  return [floatClient[0] - r.left, floatClient[1] - r.top];
}
const floatNow = () => {
  if (S.viewing || S.review) return;
  // 五子棋、围棋（各自的 float 看轮没轮到你）；象棋、启蒙、残局、游历没有拿在手上的子
  alt().float?.(floatLocal());
};
window.addEventListener("pointermove", (e) => {
  floatClient = e.pointerType === "touch" || !onTable(e.target) ? null : [e.clientX, e.clientY];
  floatNow();
});
document.documentElement.addEventListener("pointerleave", () => {
  floatClient = null;
  floatNow();
});
// 窗口失焦：悬停收起
window.addEventListener("blur", () => {
  floatClient = null;
  floatNow();
  goNow().leave();
  xqNow().leave();
  for (const p of [gzj, gzp, goz]) p.leave();
  if (gmNow().leave(true)) renderBoard();
});
board.addEventListener("pointerleave", () => {
  setRetryHover(null);
  goNow().leave();
  xqNow().leave();
  gmNow().leave();
  for (const p of [gzj, gzp, goz]) p.leave();
  renderBoard();
});
board.addEventListener("click", (e) => {
  if (endSkipAt >= 0 && e.timeStamp - endSkipAt < 1500) {
    endSkipAt = -1;
    return;
  }
  if (S.review) {
    // 再想一手：还在想的那一手，点棋盘是下
    if (retryClick(S.review, e)) return;
    // 复盘：点哪颗子跳到那一手
    const c = pointer(e);
    const k = c ? S.review.moves.slice(0, S.review.at).indexOf(c[1] * SIZE + c[0]) : -1;
    if (k >= 0) setAt(k + 1);
    return;
  }
  if (S.viewing) return;
  // 下完了点棋盘不再开新局（用棋盘上「再来一盘」那一条、上沿按钮或回车）；启蒙、残局、游历照旧
  if (alt().started && alt().over && !primerOn()) return;
  // 新局页：点天元那颗子才开局，点盘上别处不算
  if (npOn()) return;
  if (!alt().started || alt().over) return startGame();
  const play = () => {
    alt().click(...local(e));
    render();
  };
  // 五子棋：点下去那一手里面（指点先画半透明的子、落子、她开始想）各自要重画的，和这里的合成一次。
  // 围棋、象棋的「确定吗？」可能当场弹出、当场要把焦点放上去（要先画出来），照旧
  if (alt() === gmNow()) heldRender(play);
  else play();
});

const KEYS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
/** 复盘的键：左右一步、上下一个转折点、Home / End 开头结尾。 */
function reviewKey(e) {
  const rv = S.review;
  // 棋盘下面「下完了 · 回车 再来一局」那一条拿掉了（和纸签「再来一局」重复）；下完了自动进的是复盘，回车在这里接：
  // 复盘刚下完的这一局时回车 = 纸签「再来一局」（以前回车要先落在那一条上）。终局大字在播时回车只跳到最后（下面那一段）
  if ((e.key === "Enter" || e.key === " ") && rv.src === "live" && !endFx?.live() && $("act3").textContent === "再来一局") {
    e.preventDefault();
    $("act3").click();
    return true;
  }
  // 一步步摆着那条线：左右键走这条线（摆到头了也不走对局）；收起以后照旧走对局
  if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && !e.ctrlKey && !e.metaKey && !e.altKey && lineSteppable(rv)) {
    e.preventDefault();
    setLineStep(lineStep(rv) + (e.key === "ArrowRight" ? 1 : -1));
    return true;
  }
  const to =
    e.key === "ArrowLeft"
      ? rv.at - 1
      : e.key === "ArrowRight"
        ? rv.at + 1
        : e.key === "ArrowUp"
          ? prevPoint(rv)?.turn
          : e.key === "ArrowDown"
            ? nextPoint(rv)?.turn
            : e.key === "Home"
              ? 0
              : e.key === "End"
                ? rv.moves.length
                : undefined;
  if (to === undefined && rv.game === "go" && (e.key === "o" || e.key === "O") && !e.ctrlKey && !e.metaKey && !e.altKey) {
    // 围棋复盘：O 开关形势图（go.md §4.1）
    e.preventDefault();
    toggleOwn();
    return true;
  }
  if (to === undefined) return false;
  e.preventDefault();
  setAt(to);
  return true;
}
// 棋盘的焦点框只在真用键盘下棋时画（board.css 的 #board.kbd）：方向键、回车、空格按在棋盘上，或用 Tab 走到棋盘。
// 代码里把焦点交回棋盘（开局、收起纸、关菜单、暂停回来）时浏览器常把它算成 :focus-visible，
// 那时用鼠标的人看到的是一圈莫名的红框；点一下棋盘、焦点离开就收起
let tabbed = false;
document.addEventListener("keydown", (e) => (tabbed = e.key === "Tab"), true);
document.addEventListener("pointerdown", () => (tabbed = false), true);
board.addEventListener("focus", () => board.classList.toggle("kbd", tabbed));
board.addEventListener("blur", () => board.classList.remove("kbd"));
board.addEventListener("pointerdown", () => board.classList.remove("kbd"));
board.addEventListener("keydown", (e) => {
  if (KEYS[e.key] || e.key === "Enter" || e.key === " ") board.classList.add("kbd");
  if (S.review && !(endFx?.live() && (e.key === "Enter" || e.key === " "))) return reviewKey(e);
  // 终局大字在播时回车、空格只用来跳到最后（和点棋盘一样，结果没看清就开了新局）
  if (endFx?.live() && (e.key === "Enter" || e.key === " ")) {
    e.preventDefault();
    feel.finish();
    return;
  }
  // 看以前的局：方向键、回车不动棋盘
  if (S.viewing) {
    if (KEYS[e.key] || e.key === "Enter" || e.key === " ") e.preventDefault();
    return;
  }
  if ((!alt().started || alt().over) && (e.key === "Enter" || e.key === " ")) {
    e.preventDefault();
    // 五子棋换一手下完了：回车不开新局（回复盘用纸签；围棋、象棋的换一手照旧开）
    if (S.branch?.gomoku) return;
    return startGame();
  }
  if (alt().key(e)) render();
});
// 启蒙的课表：上下挑一课、回车开始（课表露着的时候棋盘藏起来，键在这里接）
$("primer-list").addEventListener("keydown", (e) => {
  const jr = alt() === gzj || alt() === xqj || alt() === goj;
  if ((alt() !== xqp && alt() !== gop && !jr) || e.target !== $("primer-list") && !(jr && $("primer-list").contains(/** @type {Node | null} */ (e.target)))) return;
  if (alt().key(e)) render();
});
document.addEventListener("keydown", (e) => {
  // Alt+1/2/3：五子棋、围棋、象棋（只在小窗有焦点时；Cirra 主线的全局快捷键都带 Ctrl，见 docs/board-games-ui.md「U1 做了的」）
  const k = kindOfKey(e);
  if (k) {
    e.preventDefault();
    pickKind(k);
    return;
  }
  if (e.key === "Escape" && confirmClose()) {
    e.preventDefault();
    return;
  }
  // 两张纸展开着时 Esc 先收：右边「本局」先（复盘着按 Esc：不复盘了，同以前复盘那一页的 Esc；看着以前的局就回到这一局），再左边「对话」
  if (e.key === "Escape" && (S.chatOpen || S.ledgerOpen) && !S.menuOpen && !pageNow()) {
    e.preventDefault();
    if (S.ledgerOpen) {
      if (S.review) {
        if (S.viewing) closeRecord(true);
        else exitReview();
      }
      toggleLedger(false);
    } else toggleChat(false);
    return;
  }
  // 菜单、点进去的页开着时 Esc 一层层退（新局笺也是一页）；别的键不碰棋盘（上下键、回车菜单自己接）
  if (e.key === "Escape" && (S.menuOpen || pageNow())) {
    if (menuBack()) e.preventDefault();
    return;
  }
  if (S.menuOpen && !PANEL_PAGES.includes(S.menuPage)) return;
  if (e.key === "Escape" && S.sheetPinned && sheetShown() && !sheetIdle()) {
    e.preventDefault();
    S.sheetPinned = false;
    render();
    if (sideMode()) sheetBack();
    else $("modeline").focus();
    return;
  }
  // 启蒙、残局：焦点不在哪个控件上（按完侧边栏的按钮、它被重画掉了）时，回车也是「下一步」
  if (e.key === "Enter" && e.target === document.body && primerOn() && !e.ctrlKey && !e.metaKey && !e.altKey) {
    const st = pp().nextStep?.();
    if (st && !st.disabled) {
      e.preventDefault();
      runStep(st, primerCtx);
      render();
      return;
    }
  }
  // 游历：焦点不在哪个控件上（用鼠标点进一关、按钮被重画掉了），或停在棋袋的一颗子上时，它自己的键照样管用
  // （写在页面上的：挑卡的 ←→、回车、Esc，棋袋的 1、2、3、X……）。按住不放的回车不算，免得一路按过去
  const jrNow = alt() === gzj || alt() === xqj || alt() === goj;
  if (jrNow && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && !pageNow() && $("confirm").hidden) {
    const inBag = e.target instanceof Element && !!e.target.closest(".jr-bag") && e.key !== "Enter" && e.key !== " " && e.key !== "Tab";
    if ((e.target === document.body || inBag) && alt().key(e)) {
      e.preventDefault();
      render();
      return;
    }
  }
  // U 也是悔棋（和游历一样；Ctrl+Z 照旧）。游历、启蒙里的 U 它们自己接
  const typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName ?? "");
  // S（或键盘上的 Pause）暂停 / 接着下；P 是围棋的停一手，没用它
  if ((e.key === "s" || e.key === "S" || e.key === "Pause") && !e.ctrlKey && !e.metaKey && !e.altKey && !typing && (S.paused || canPause())) {
    e.preventDefault();
    togglePause();
    if (!S.paused) board.focus();
    return;
  }
  if ((e.key === "u" || e.key === "U") && !e.ctrlKey && !e.metaKey && !e.altKey && !typing && !primerOn() && !S.review && !S.viewing) {
    e.preventDefault();
    takeBack();
    render();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && document.activeElement?.id !== "ask") {
    e.preventDefault();
    takeBack();
  } else if (S.review && e.target === document.body && !e.ctrlKey && !e.metaKey && !e.altKey) {
    // 焦点不在哪个控件上时，左右键也能走
    reviewKey(e);
  } else if (e.key === "Escape") {
    if ((S.kind !== "go" || !primerOn()) && playNow().slip()) playNow().slipBack();
    else if (S.review && !(S.askMove && document.activeElement?.id === "ask")) exitReview();
    else if (!e.defaultPrevented) openMenu();
  }
});

$("act1").addEventListener("click", () => {
  if (S.review && lineSteppable(S.review)) return setLineStep(lineStep(S.review) - 1);
  if (S.review) return setAt(S.review.at - 1);
  if (S.viewing) return enterReview();
  return alt().act(1) === "review" ? enterReview() : undefined;
});
$("act2").addEventListener("click", () => {
  if (S.review && lineSteppable(S.review)) return setLineStep(lineStep(S.review) + 1);
  if (S.review) return setAt(S.review.at + 1);
  if (S.viewing) return EXPORT[gameOf(S.viewing)]?.(S.viewing);
  // 认输先问一句（三种棋、游历一样）
  const go = () => alt().act(2);
  if ($("act2").textContent === "认负") return confirmAsk({ say: "认负这一局？", yes: "认负", no: "再想想", from: $("act2"), onYes: go });
  return go();
});
$("confirm-yes").addEventListener("click", () => {
  const fn = /** @type {ConfirmBox} */ ($("confirm"))._yes;
  confirmClose(false);
  fn?.();
  render();
  if (document.activeElement === document.body) $("board").focus();
});
$("confirm-no").addEventListener("click", () => confirmClose());
$("confirm-alt").addEventListener("click", () => {
  const fn = /** @type {ConfirmBox} */ ($("confirm"))._alt;
  confirmClose(false);
  fn?.();
  render();
  if (document.activeElement === document.body) $("board").focus();
});
$("act4").addEventListener("click", () => {
  alt().pass?.();
  render();
});
/**
 * 退出指点（棋盘边的纸签、「确定吗？」小笺上那个）：先问一句；退了这一盘接着下，她照平常那一档（各棋的 leaveGuide），
 * 偏好也改回对弈（指点是新局笺上的开关，下一局起不再开）。
 */
function askLeaveGuide(from) {
  if (!alt().canLeaveGuide?.()) return;
  confirmAsk({
    say: "退出指点？这一盘她不再拦你、不给提示，照平常的难度下。",
    yes: "退出指点",
    no: "接着指点",
    from,
    onYes: () => {
      if (!alt().leaveGuide?.()) return;
      if (S.prefs.mode === "guide") {
        S.prefs.mode = "play";
        savePrefs();
      }
    },
  });
}
$("act5").addEventListener("click", () => askLeaveGuide($("act5")));
$("slip-leave").addEventListener("click", () => askLeaveGuide($("slip-leave")));
$("act3").addEventListener("click", () => {
  if ($("act3").dataset.act === "draw") return askDrawSlip();
  if (S.review?.src === "old") return closeRecord(true);
  if (S.branch) return backToReview();
  if (!S.viewing && alt().act(3) !== "new") return;
  newGame_();
});
$("rv-start").addEventListener("click", enterReview);
$("rv-only").addEventListener("click", () => {
  S.rvOnly = !S.rvOnly;
  renderReview();
});
// 问她：停在某一手上，拉开左边对话，输入框问的是复盘里正看着的那一手；停在开局请她讲这一局。她答在左边对话里
$("rv-askbtn").addEventListener("click", () => {
  if (!S.review) return;
  if (S.review.at < 1) {
    askSum();
    toggleChat(true);
    return;
  }
  S.askMove = true;
  toggleChat(true);
  const input = /** @type {HTMLInputElement} */ ($("ask"));
  if (input.dataset.auto === "1") input.select();
});
$("askmove-x").addEventListener("click", () => {
  S.askMove = false;
  render();
  $("ask").focus({ preventScroll: true });
});
$("rv-try").addEventListener("click", tryFromHere);
// 更多：杀法、全部翻开、形势图那一排
$("rv-more").addEventListener("click", () => {
  S.rvMore = !S.rvMore;
  renderReview();
});
// 象棋：摆出该走的（pv）、摆一遍杀法（再点收起）
$("rv-line").addEventListener("click", () => {
  if (!S.review) return;
  // 再想一手还在想：这一下是「看该下的」
  retryGiveUp(S.review);
  S.review.show = S.review.show === "line" ? null : "line";
  S.review.lastAct = performance.now();
  render();
});
$("rv-own").addEventListener("click", toggleOwn);
$("rv-reveal").addEventListener("click", () => {
  if (!S.review?.jieqi) return;
  S.review.reveal = !S.review.reveal;
  S.review.lastAct = performance.now();
  render();
});
$("rv-mate").addEventListener("click", () => {
  if (!S.review?.mate) return;
  S.review.show = S.review.show === "mate" ? null : "mate";
  S.review.lastAct = performance.now();
  render();
});
// 她提议改让子：点了下一局起照这个（这一局还没走就马上换）
$("hcoffer").addEventListener("click", () => {
  if (!hcOffer) return;
  const o = hcOffer;
  hcOffer = null;
  if (o.game === "go") {
    // 围棋：这一路的让子（0 是分先）、谁让谁
    S.prefs.goHandicap = o.handicap;
    if (o.handicap) S.prefs.goGiver = o.giver;
    savePrefs();
    if (S.kind === "go" && !S.goBranch && go.started && !go.over && !go.inProgress()) startGame();
    else render();
    return;
  }
  S.prefs.xqHandicap = o.handicap;
  S.prefs.xqGiver = o.giver;
  savePrefs();
  if (S.kind === "xiangqi" && !S.xqBranch && xq.started && !xq.over && !xq.inProgress()) startGame();
  else render();
});
// 「问她这一手」预先填的那一句（fillAsk）：一点进去整句选中，直接打字就换掉；打过字就算你的
$("ask").addEventListener("focus", (e) => {
  const t = /** @type {HTMLInputElement} */ (e.target);
  return t.dataset.auto === "1" && t.select();
});
$("ask").addEventListener("input", (e) => (/** @type {HTMLInputElement} */ (e.target).dataset.auto = ""));
// 围棋的 slipGo、slipBack 不自己重画（五子棋、象棋的自己画）
$("slip-go").addEventListener("click", () => (playNow().slipGo(), S.kind === "go" && render()));
$("slip-back").addEventListener("click", () => (playNow().slipBack(), S.kind === "go" && render()));
$("grad").addEventListener("click", () => {
  S.prefs.mode = "play";
  graduated = false;
  savePrefs();
  render();
});
$("shift").addEventListener("click", () => {
  if (!shiftOffer) return;
  S.prefs = withLevel(S.prefs, shiftOffer.level);
  S.prefs.adaptSeen = true;
  shiftOffer = null;
  savePrefs();
  render();
});
$("slip-why").addEventListener("click", () => playNow().slipWhy());
$("nclose").addEventListener("click", () => cirra?.close());
/** 打开时放大：读到存着的设置以后只做一次；之前主线发来的放大、还原（开窗那一下）不当你的选择。 */
let openMaxAsked = false;
// 右上的收起、放大（主线接口 1.41，cirra-deskpet docs/plugin-windows.md §7 W2、W3）：这台 Cirra 有这两样才出按钮；
// 放大着时换成「还原」。双击上沿放大、还原，按钮也跟着换（onMaximize）
{
  const nmin = $("nmin");
  const nmax = $("nmax");
  if (typeof cirra?.minimize === "function") {
    nmin.hidden = false;
    nmin.addEventListener("click", () => cirra.minimize());
  }
  if (typeof cirra?.maximize === "function") {
    $("openmax-row").hidden = false;
    const showMax = (on) => {
      /** @type {Element} */ (nmax.querySelector("use")).setAttribute("href", on ? "#wi-restore" : "#wi-max");
      nmax.title = on ? "还原（回到原来的大小；双击上沿也行）" : "放大（铺满屏幕；双击上沿也行）";
      nmax.setAttribute("aria-label", on ? "还原窗口" : "放大窗口");
      nmax.dataset.on = on ? "1" : "";
    };
    nmax.hidden = false;
    showMax(typeof cirra.maximized === "function" && !!cirra.maximized());
    cirra.onMaximize?.((on) => {
      showMax(!!on);
      // 你还原、放大了就记下来：下回照这个样子打开（设置「打开时放大」跟着变）
      if (!openMaxAsked || (S.prefs.openMax !== false) === !!on) return;
      S.prefs.openMax = !!on;
      rememberOpenMax();
      savePrefs();
      render();
    });
    nmax.addEventListener("click", () => cirra.maximize());
  }
}
function openMaxOnce() {
  if (openMaxAsked) return;
  openMaxAsked = true;
  rememberOpenMax();
  if (typeof cirra?.maximize !== "function" || typeof cirra.maximized !== "function") return;
  const want = S.prefs.openMax !== false;
  // 开窗头一刻已经照本机记的放大了（web/open-max.js）：偏好也是开就不用再叫；偏好是关（本机记的过时了）就还原。
  // 那一下放大的回音（onMaximize）可能还没到，cirra.maximized() 还是旧的，所以按叫没叫过算
  const now = /** @type {any} */ (window).__qipingOpenMax ? true : cirra.maximized();
  // maximize 是放大、还原来回换：和想要的不一样才叫
  if (want !== now) cirra.maximize();
}
/** 本机记一份「打开时放大」（web/open-max.js 开窗头一刻读，那时偏好还没到）。 */
function rememberOpenMax() {
  try {
    localStorage.setItem("qiping-openmax", S.prefs.openMax === false ? "0" : "1");
  } catch {
    // 拿不到 localStorage 就不记（下回开窗照默认）
  }
}
for (const b of document.querySelectorAll("[data-openmax]"))
  b.addEventListener("click", () => {
    S.prefs.openMax = b.dataset.openmax === "on";
    rememberOpenMax();
    savePrefs();
    render();
  });

// 对局里那一行：对话 · 复盘 · 棋录。复盘就是以前的「复盘」页（下着时看这一局的势，下完了一步步复盘）
for (const b of document.querySelectorAll(".sub2 [data-sub]"))
  b.addEventListener("click", () => {
    if (b.dataset.sub === "review") {
      S.prefs.tab = "review";
      savePrefs();
      if (reviewable()) return enterReview();
      return render();
    }
    S.prefs.tab = "game";
    savePrefs();
    S.sub = b.dataset.sub;
    if (S.sub === "old") send({ type: "records", offset: 0 });
    else closeRecord();
    render();
  });
$("more").addEventListener("click", () => send({ type: "records", offset: S.records.rows.length }));

$("askform").addEventListener("submit", (e) => {
  e.preventDefault();
  const input = /** @type {HTMLInputElement} */ ($("ask"));
  const text = input.value.trim().slice(0, 200);
  // 问着复盘里的那一手：问的是那一手，她答在左边对话里（就在你问的地方）
  if (text && askingMove()) {
    input.value = "";
    input.dataset.auto = "";
    S.askMove = false;
    reviewAsk(text);
    return;
  }
  if (!text || !alt().started) return;
  input.value = "";
  ask(text, PRESET[text]);
});

for (const b of document.querySelectorAll("[data-level]"))
  b.addEventListener("click", () => {
    // 最强（X4，只有象棋、装了 Pikafish）：存成全力 + xqStrong；点别的档就不是最强了
    S.prefs.xqStrong = b.dataset.level === "strong";
    // 难度按棋种记（docs/board-games-ui.md §6 第 8 条）：level 和这种棋那一份一起改
    S.prefs = withLevel(S.prefs, b.dataset.level === "strong" ? "hard" : /** @type {string} */ (b.dataset.level));
    S.prefs.adaptSeen = true;
    // 五子棋还没下子的这一局直接换（gomoku-play.js 的 relevel；围棋、象棋下一局起用）
    if (S.kind === "gomoku") gmNow().relevel(S.prefs.level);
    savePrefs();
    render();
  });
// 玩法：点了只是选好，棋盘上什么都不变；按笺上的「开始」才开
// （以前启蒙、残局、游历点了就开，换出它们时棋盘马上空出来）。正下着的那一盘照旧下完再说。
for (const b of document.querySelectorAll("[data-mode]"))
  b.addEventListener("click", () => {
    // 指点是对弈里的开关——开着指点时再点「对弈」不关它
    if (!(b.dataset.mode === "play" && S.prefs.mode === "guide")) S.prefs.mode = b.dataset.mode;
    savePrefs();
    render();
  });

/**
 * 左边一列的玩法签：点了马上去那一页，不经新局笺、不用按「开始」。走开的那一边留着：
 * 下着的对弈像换棋种一样封着（sealCurrent），回来接着下、不问认负；残局停在那道题（各页的 held）。
 * 「对弈」：有封着的那一盘就接着下，没有就是新局页（五子棋）/ 新局笺（围棋、象棋）。
 */
function goMode(m, stay = false) {
  closeRows();
  if (S.menuOpen || S.menuPage) closeMenu();
  // 第一次下围棋、象棋：她在问「会下吗」，先答
  if (asking()) return sheetFocus();
  const cur = railMode();
  const a = playOf(S.kind);
  // 换了玩法：和换棋种一样，棋盘那一块（#wrap：盘、新局页、盘边按钮、她那一句、题签）淡出、换、淡入（kinds.js 的 createFader）。
  // 玩法签先亮上；换的时候新局页自己的进场（data-enter、棋盘滑过去）不再叠一层。揭棋 ↔ 对弈那一盘还下着时只开新局笺，不换
  const swaps = m !== cur && !((m === "play" || m === "jieqi") && !primerOn() && a.started && !a.over);
  if (!swaps || reducedMotion()) return hopMode(m, stay);
  for (const b of /** @type {NodeListOf<HTMLElement>} */ ($("modes").querySelectorAll("[data-rail]"))) b.classList.toggle("on", b.dataset.rail === m);
  fader.run(() => {
    S.swapping = true;
    try {
      hopMode(m, stay);
    } finally {
      S.swapping = false;
    }
    if (stay) /** @type {HTMLElement | null} */ ($("modes").querySelector(`[data-rail="${m}"]`))?.focus();
  });
}
/** 换玩法里真换的那一半（goMode 在淡出以后叫；stay：焦点留在玩法签上，键盘在签上挑的时候）。 */
function hopMode(m, stay = false) {
  if (S.branch) backToReview(false);
  if (S.viewing) closeRecord(true);
  if (S.review) dropReview();
  S.sheetPinned = false;
  // 棋盘边上那一句是在上一页说的，不跟到新的一页（「对话」里还在）
  answered = herNow()?.text ?? "";
  const k = S.kind;
  const cur = railMode();
  if (m === "play" || m === "jieqi") {
    const a = playOf(k);
    // 揭棋 ↔ 对弈，那一盘还下着：改的是下一局（和上沿「玩法 · 难度」一样打开新局笺），这一盘照下
    if (!primerOn() && m !== cur && a.started && !a.over) {
      S.prefs.mode = m;
      savePrefs();
      return toggleSheet();
    }
    if (primerOn()) {
      pp().stop();
      S.primerShown = false;
      if (S.prefs.tab === "primer") S.prefs.tab = "game";
    }
    // 指点是对弈里的开关：开着指点回到对弈不关它
    if (!(m === "play" && S.prefs.mode === "guide")) S.prefs.mode = m;
    savePrefs();
    if (!unsealKind(k)) {
      if (!a.started || a.over) a.idle();
      else if (!S.paused) a.resume();
    }
    render();
    if (stay) return;
    if (sheetShown()) sheetFocus();
    else $("board").focus({ preventScroll: true });
    return;
  }
  if (m === cur && primerOn()) return;
  // 正下着的这一盘封着（同换棋种）；下完了的、还没下过子的不留
  if (!primerOn() && playingNow()) sealCurrent();
  S.prefs.mode = m;
  savePrefs();
  modeHop = true;
  try {
    startGame();
  } finally {
    modeHop = false;
  }
  if (asking() || stay) return;
  const list = $("primer-list");
  (list && !list.hidden && list.getClientRects().length ? list : $("board")).focus({ preventScroll: true });
}
$("modes").addEventListener("click", (e) => {
  const b = /** @type {HTMLElement | null} */ (e.target instanceof Element ? e.target.closest("[data-rail]") : null);
  if (b) goMode(/** @type {string} */ (b.dataset.rail));
});
// 玩法签是竖着的一列：上下（左右也行）键挑，挑到就去
$("modes").addEventListener("keydown", (e) => {
  const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
  if (!step) return;
  e.preventDefault();
  const list = /** @type {HTMLElement[]} */ ([...$("modes").querySelectorAll("[data-rail]")]);
  const i = list.indexOf(/** @type {HTMLElement} */ (document.activeElement));
  const to = list[(i + step + list.length) % list.length];
  if (!to) return;
  to.focus();
  goMode(/** @type {string} */ (to.dataset.rail), true);
  to.focus();
});
// 揭棋的细则：规则花样的开关（下一局起用）
$("jq-set").addEventListener("click", (e) => {
  const b = e.target instanceof Element ? e.target.closest("[data-variant]") : null;
  const v = b && ruleVariants("xiangqi", "jieqi").find((x) => x.id === b.dataset.variant);
  if (!v?.sheet) return;
  S.prefs[v.sheet.pref] = !S.prefs[v.sheet.pref];
  savePrefs();
  render();
});
// 下什么、路数、让子、谁让谁、落子方式（围棋）：没在下的时候直接换上棋盘，正下着的下一局起用
function idleSwitch() {
  if (alt().inProgress(true) || S.viewing || S.review) return;
  if (alt().started && !alt().over) return;
  if (S.prefs.game !== S.kind) {
    applyKind(S.prefs.game);
    // 启蒙：换过来就是课表（开窗时回到上次的课表、那一趟）
    if (sidePage(S.prefs.game) && !(S.prefs.game === "gomoku" && S.prefs.mode === "journey")) startGame();
  }
}
// 棋签：点了换（正下着先问）；Tab 到签上以后左右键换（docs/board-games-ui.md §3.2 键盘）
for (const b of document.querySelectorAll("#kinds [data-k]")) {
  b.addEventListener("click", () => pickKind(b.dataset.k));
  b.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const list = [...document.querySelectorAll("#kinds [data-k]")];
    const k = (list.findIndex((x) => x.dataset.k === S.prefs.game) + (e.key === "ArrowRight" ? 1 : list.length - 1)) % list.length;
    list[k].focus();
    pickKind(list[k].dataset.k, true);
  });
}
// 「……封盘了 · 回去」：切回那种棋
$("board").addEventListener("pointerdown", () => dropSealTip());
$("ktip-back").addEventListener("click", () => {
  const k = $("ktip-back").dataset.k;
  sealTip = null;
  if (k) pickKind(k);
});
$("modeline").addEventListener("click", () => {
  if (!sideMode()) toggleSheet();
});
$("sheet-x").addEventListener("click", () => {
  S.sheetPinned = false;
  render();
  if (sideMode()) sheetBack();
  else $("modeline").focus();
});
$("sheet-go").addEventListener("click", sheetGo);
// 「开始」旁边写着「回车」：用鼠标点过难度、执子、指点这些单选项以后，焦点停在那一项上，回车以前只是把它再点一次。
// 焦点在单选项上按回车也当「开始」（单选项本来就选上了，回车没有别的用处；花样那种开关不管）
$("sheet").addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
  // 新局页里回车只按焦点那一个键（开局是天元那一颗）
  if (S.npOn) return;
  const b = /** @type {HTMLElement} */ (e.target).closest?.("button[aria-checked]");
  if (!b || b.closest("#sheet-ask")) return;
  const go = /** @type {HTMLButtonElement} */ ($("sheet-go"));
  if (go.hidden || go.disabled || !go.offsetParent) return;
  e.preventDefault();
  go.click();
});
// 细则：只重排这张笺（不重画棋盘、侧边栏）；按钮钉在笺头右上角，展开收起都不挪地方
$("sheet-more").addEventListener("click", () => {
  // 因为刚解锁的花样自动展开着的那一次：点了就是收起（偏好没动过，不用存）；小点一起去掉
  if (S.sheetPeek && !S.prefs.sheetMore) {
    S.sheetPeek = false;
    freshDots.clear();
  } else {
    S.prefs.sheetMore = !S.prefs.sheetMore;
    if (!S.prefs.sheetMore) freshDots.clear();
    savePrefs();
  }
  renderSheet();
});
for (const b of document.querySelectorAll("[data-size]"))
  b.addEventListener("click", () => {
    const n = Number(b.dataset.size);
    if (!GO_SIZES.includes(n)) return;
    // 第一次选 19 路、没让子时：默认你让她 3 子（docs/go.md §9 第 6 条：19 路自带引擎太弱）
    if (n === 19 && S.prefs.goSize !== 19 && !S.prefs.goHandicap && !S.prefs.go19Set) {
      S.prefs.goHandicap = 3;
      S.prefs.goGiver = "you";
      S.prefs.go19Set = true;
    }
    S.prefs.goSize = n;
    S.prefs.goHandicap = Math.min(MAX_HANDICAP[n], S.prefs.goHandicap);
    savePrefs();
    render();
  });
for (const b of document.querySelectorAll("[data-hc]"))
  b.addEventListener("click", () => {
    S.prefs.goHandicap = Number(b.dataset.hc);
    if (S.prefs.goSize === 19) S.prefs.go19Set = true;
    savePrefs();
    render();
  });
for (const b of document.querySelectorAll("[data-giver]"))
  b.addEventListener("click", () => {
    S.prefs.goGiver = b.dataset.giver === "you" ? "you" : "her";
    if (S.prefs.goSize === 19) S.prefs.go19Set = true;
    savePrefs();
    render();
  });
// 字号（docs/board-games-ui.md「字号和窗口」）：小 · 中 · 大，三种棋一份；侧边栏宽、棋盘大小跟着变，重新排一次
for (const b of document.querySelectorAll("[data-textsize]"))
  b.addEventListener("click", () => {
    S.prefs.textSize = b.dataset.textsize;
    savePrefs();
    applyTextSize();
    layout();
  });
// 动效（web/motion.js）：正常 · 少 · 关；挑了就存，不再跟系统
for (const b of document.querySelectorAll("[data-fx]"))
  b.addEventListener("click", () => {
    S.prefs.motion = b.dataset.fx;
    savePrefs();
    setMotionPref(S.prefs.motion);
  });
onMotion(() => {
  feel.finish();
  cine.finish();
  render();
});
// 声音（web/sound.js）：开 · 关、音量 0–100（web/volume.js）；挑了就存。点「开」、松开音量滑块时出一声落子，听听多响。
// 静音就是声音关着；音量拖到 0 也算静音（声音层不出声）。打开声音、取消静音时音量是 0，回到默认那一格。
/** 音量（偏好里没有 / 不认得的当作默认；旧存档的小 · 中 · 大插件那边已经换成数）。 */
const volumeOf = () => cleanVolume(S.prefs.volume) ?? VOLUME_DEFAULT;
/** 现在听不听得见：声音开着而且音量不是 0。 */
const audible = () => S.prefs.sound === true && volumeOf() > 0;
/** 音效（落子、吃子这些声）开着吗；没挑过就是开。「环境」、曲不归它管。 */
function sfxOn() {
  return S.prefs.sfx !== false;
}
/**
 * 「环境」环境声这时响不响：设置里开着（没挑过就是开），而且光影没关——光影关着桌上没有火光、窗外没有鸟，
 * 也就不放窗外的声音。落子这些音效不归它管。
 */
function ambientOn() {
  return S.prefs.ambient !== false && lightingOf() !== "off";
}
const applySound = () => {
  sound.setPrefs({ sound: S.prefs.sound === true, volume: volumeOf(), sfx: sfxOn() });
  ambient.setEnabled(ambientOn());
  music.setEnabled(S.prefs.music === true);
};
const soundSample = () => cue(gameEntry(S.prefs.game).cue, { at: 0 });
/** 打开声音（设置「声音 ▸ 开」、音量板「静音 ▸ 关」）：音量是 0 的回到默认那一格。 */
function soundOn(on) {
  S.prefs.sound = on;
  if (on && volumeOf() === 0) S.prefs.volume = VOLUME_DEFAULT;
  savePrefs();
  applySound();
  if (on) soundSample();
  render();
}
for (const b of document.querySelectorAll("[data-sound]")) b.addEventListener("click", () => soundOn(b.dataset.sound === "on"));
for (const b of document.querySelectorAll("[data-mute]")) b.addEventListener("click", () => soundOn(b.dataset.mute !== "on"));
// 音效（设置「声响 ▸ 音效」、音量板「音效」）：开（默认）· 关；挑了就存，打开时出一声样音
for (const b of document.querySelectorAll("[data-sfx]"))
  b.addEventListener("click", () => {
    S.prefs.sfx = b.dataset.sfx === "on";
    savePrefs();
    applySound();
    if (S.prefs.sfx && audible()) soundSample();
    render();
  });
// 音量滑块（设置里那一条、音量板里那一条）：拖的时候当场改响度（不存、不整页重画），松开（change）才存、出一声样音。
// 声音关着时在音量板里拖到 0 以上，就是取消静音
for (const r of /** @type {NodeListOf<HTMLInputElement>} */ (document.querySelectorAll("input[data-vol]"))) {
  r.addEventListener("input", () => {
    const v = cleanVolume(Number(r.value)) ?? VOLUME_DEFAULT;
    S.prefs.volume = v;
    if (v > 0 && S.prefs.sound !== true) S.prefs.sound = true;
    applySound();
    renderVolume();
  });
  r.addEventListener("change", () => {
    savePrefs();
    if (audible()) soundSample();
    render();
  });
}
// 右上的音量按钮和音量板：点按钮开 / 收；开着时点板外面、Esc（先于菜单）、焦点离开板收起。Esc、再点按钮收起时焦点回到按钮
const volBtn = $("vol-btn");
const volPanel = $("vol-panel");
/** 音量按钮的图标、读屏的字，两条滑块和数，音量板里静音、音效那两排；静音时「音效」「环境」「曲」灰着（设置里是不出现）。
 *  图标在音效、窗外、曲全关着（什么也听不见）时也是静音，但「静音」那一排照声音开关和音量摆。
 *  （render() 在这一段跑到之前就会叫它，所以不用上面那两个 const。） */
function renderVolume() {
  const volBtn = $("vol-btn");
  const volPanel = $("vol-panel");
  const v = volumeOf();
  const muted = volumeIcon(S.prefs.sound === true, v) === "off";
  const icon = volumeIcon(S.prefs.sound === true, v, sfxOn() || ambientOn() || S.prefs.music === true);
  /** @type {Element} */ (volBtn.querySelector("use")).setAttribute("href", `#wi-vol-${icon}`);
  volBtn.dataset.icon = icon;
  const what = icon === "off" ? "静音" : `${v}`;
  volBtn.setAttribute("aria-label", `音量：${what}`);
  volBtn.title = icon === "off" ? "音量：静音（点开调）" : `音量：${v}`;
  for (const r of /** @type {NodeListOf<HTMLInputElement>} */ (document.querySelectorAll("input[data-vol]"))) {
    if (document.activeElement !== r || r.value !== String(v)) r.value = String(v);
    r.setAttribute("aria-valuetext", v === 0 ? "0，静音" : `${v}`);
    const out = /** @type {HTMLElement} */ (r.parentElement).querySelector(".vol-num");
    if (out) out.textContent = String(v);
  }
  for (const b of document.querySelectorAll("[data-mute]")) setRadio(b, b.dataset.mute === (muted ? "on" : "off"));
  for (const b of document.querySelectorAll("[data-sfx]")) setRadio(b, b.dataset.sfx === (sfxOn() ? "on" : "off"));
  for (const b of /** @type {NodeListOf<HTMLButtonElement>} */ (volPanel.querySelectorAll("[data-sfx], [data-ambient], [data-music]"))) b.disabled = muted;
}
const volOpen = () => !volPanel.hidden;
function toggleVolPanel(open, focusBack = false) {
  if (open === volOpen()) return;
  volPanel.hidden = !open;
  volBtn.setAttribute("aria-expanded", String(open));
  if (open) {
    renderVolume();
    $("vol-range").focus();
  } else if (focusBack) volBtn.focus();
}
volBtn.addEventListener("click", () => toggleVolPanel(!volOpen(), true));
document.addEventListener(
  "pointerdown",
  (e) => {
    const t = /** @type {Node | null} */ (e.target);
    if (volOpen() && !volPanel.contains(t) && !volBtn.contains(t)) toggleVolPanel(false);
  },
  true,
);
// Esc 先收音量板（捕获阶段、挡住后面菜单那一层的 Esc）
window.addEventListener(
  "keydown",
  (e) => {
    if (e.key !== "Escape" || !volOpen()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    toggleVolPanel(false, true);
  },
  true,
);
volPanel.addEventListener("focusout", (e) => {
  const to = /** @type {Node | null} */ (e.relatedTarget);
  if (to && !volPanel.contains(to) && to !== volBtn) toggleVolPanel(false);
});
// 窗外（web/ambient.js）：开（默认）· 关；挑了就存
for (const b of document.querySelectorAll("[data-ambient]"))
  b.addEventListener("click", () => {
    S.prefs.ambient = b.dataset.ambient === "on";
    savePrefs();
    applySound();
    render();
  });
// 曲（web/music.js）：开 · 关（默认）；挑了就存
for (const b of document.querySelectorAll("[data-music]"))
  b.addEventListener("click", () => {
    S.prefs.music = b.dataset.music === "on";
    savePrefs();
    applySound();
    render();
  });
// 光影（web/feel-lighting.js）：跟着时间和天气（默认）· 只跟主题 · 关；挑了就存
function lightingOf() {
  return isLighting(S.prefs.lighting) ? S.prefs.lighting : "live";
}
for (const b of document.querySelectorAll("[data-lighting]"))
  b.addEventListener("click", () => {
    S.prefs.lighting = b.dataset.lighting;
    savePrefs();
    lighting.setSetting(lightingOf());
    // 光影关了窗外的声音跟着停，开了接着响（ambientOn）
    applySound();
    render();
  });
for (const b of document.querySelectorAll("[data-place]"))
  b.addEventListener("click", () => {
    S.prefs.goPlace = b.dataset.place;
    savePrefs();
    render();
  });
// 象棋：执红执黑、让子、谁让谁、坐标写法（没在下的时候棋盘上直接换）
for (const [attr, key, ok] of /** @type {[string, string, string[]][]} */ ([
  ["xqhc", "xqHandicap", XQ_HANDICAPS],
  ["xqgiver", "xqGiver", ["her", "you"]],
  ["xqcoords", "xqCoords", ["files", "letters"]],
]))
  for (const b of document.querySelectorAll(`[data-${attr}]`))
    b.addEventListener("click", () => {
      const v = /** @type {string} */ (b.dataset[attr]);
      if (!ok.includes(v)) return;
      S.prefs[key] = v;
      savePrefs();
      render();
    });
// 象棋引擎（X4）：改了就交给插件存、检查
for (const b of document.querySelectorAll("[data-xqeng]")) b.addEventListener("click", () => engine.set({ on: b.dataset.xqeng === "on" }));
for (const b of document.querySelectorAll("[data-xqengms]")) b.addEventListener("click", () => engine.set({ ms: Number(b.dataset.xqengms) }));
for (const [id, key] of [
  ["xqeng-path", "path"],
  ["xqeng-nnue", "evalFile"],
])
  $(id).addEventListener("change", (e) => {
    const v = /** @type {HTMLInputElement} */ (e.target).value.trim().replace(/^"(.*)"$/, "$1");
    if (v !== (engine.config[key] ?? "")) engine.set({ [key]: v, ...(key === "path" && v ? { on: true } : {}) });
  });
$("xqeng-find").addEventListener("click", () => engine.find());
// 五子棋引擎（Rapfi）：同上
for (const b of document.querySelectorAll("[data-gmeng]")) b.addEventListener("click", () => rapfi.set({ on: b.dataset.gmeng === "on" }));
$("gmeng-path").addEventListener("change", (e) => {
  const v = /** @type {HTMLInputElement} */ (e.target).value.trim().replace(/^"(.*)"$/, "$1");
  if (v !== (rapfi.config.path ?? "")) rapfi.set({ path: v, ...(v ? { on: true } : {}) });
});
$("gmeng-find").addEventListener("click", () => rapfi.find());
$("gmeng-more").addEventListener("click", () => {
  gmEngineOpen = true;
  renderGmEngine();
  $("gmeng-path").focus();
});
$("gmeng-check").addEventListener("click", () => {
  const v = /** @type {HTMLInputElement} */ ($("gmeng-path")).value.trim().replace(/^"(.*)"$/, "$1");
  if (v && v !== rapfi.config.path) rapfi.set({ path: v, on: true });
  else rapfi.check();
});
$("xqeng-more").addEventListener("click", () => {
  engineOpen = true;
  renderEngine();
  $("xqeng-path").focus();
});
$("xqeng-check").addEventListener("click", () => {
  const v = /** @type {HTMLInputElement} */ ($("xqeng-path")).value.trim().replace(/^"(.*)"$/, "$1");
  if (v && v !== engine.config.path) engine.set({ path: v, on: true });
  else engine.check();
});
for (const b of document.querySelectorAll("[data-talk]"))
  b.addEventListener("click", () => {
    talkLevel = /** @type {string} */ (b.dataset.talk);
    send({ type: "talk-level", level: talkLevel });
    render();
  });
// 花样（新局笺上一排，点亮的就是这盘带的）
for (const k of ["mirror", "blitz", "series", "renju"])
  $(`v-${k}`).addEventListener("click", () => {
    freshDots.delete(k);
    S.prefs[k] = !S.prefs[k];
    savePrefs();
    render();
  });
for (const b of document.querySelectorAll("[data-invite]"))
  b.addEventListener("click", () => {
    S.prefs.invite = b.dataset.invite;
    savePrefs();
    render();
  });
armed($("clear-album"), "清掉棋谱本", () => send({ type: "clear-album" }));
$("debug-on").addEventListener("change", (e) => saveDebug({ on: /** @type {HTMLInputElement} */ (e.target).checked, as: /** @type {HTMLInputElement} */ (e.target).checked ? (S.prefs.debug?.as ?? Q2.access.as ?? null) : null }));
for (const b of document.querySelectorAll("[data-debugas]"))
  b.addEventListener("click", () => saveDebug({ on: true, as: b.dataset.debugas === "real" ? null : Number(b.dataset.debugas) }));
$("debug-mark").addEventListener("click", () => {
  S.prefs.tab = "settings";
  showTabPage();
  savePrefs();
  layout();
  $("debug-set").scrollIntoView({ block: "nearest" });
});
// 性子（设置「棋伴」里）：随她 · 收着，三种棋共用；下着时改了下一局起用（各 *-play.js 开局时记下）
for (const b of document.querySelectorAll("[data-temper]"))
  b.addEventListener("click", () => {
    S.prefs.temper = b.dataset.temper === "calm" ? "calm" : "her";
    savePrefs();
    render();
  });
for (const b of document.querySelectorAll("[data-aftertalk]"))
  b.addEventListener("click", () => {
    S.prefs.afterTalk = b.dataset.aftertalk === "on";
    savePrefs();
    render();
  });
/** 「清掉……」：再点一次才算。 */
function armed(btn, label, fn) {
  // data-short：按钮上只写短的（旁边已写着清掉什么），读屏念全的；点一下变朱色的「确定……？」
  const short = btn.dataset.short ?? label;
  let at = 0;
  const rest = () => {
    btn.textContent = short;
    btn.classList.remove("sure");
    if (short !== label) btn.setAttribute("aria-label", label);
  };
  rest();
  btn.addEventListener("click", () => {
    if (Date.now() - at < 3000) {
      at = 0;
      rest();
      return fn();
    }
    at = Date.now();
    btn.textContent = `确定${short}？`;
    btn.classList.add("sure");
    if (short !== label) btn.setAttribute("aria-label", `确定${label}？再点一次`);
    setTimeout(() => Date.now() - at >= 3000 && rest(), 3100);
  });
}
armed($("clear-notes"), "清掉棋风笔记", () => send({ type: "clear-notes" }));
// 存档导出、导入（docs/standalone.md §16）：导入点两次再选文件（会换掉现在的存档）；读进来整个交给插件，插件查过再放着、下次起来时换
// full：桌面版另存为存到的完整位置（悬停、读屏，bond-view.js 的 showFull）；别的时候没有
/** @param {string} t @param {string | null} [full] */
const savesNote = (t, full = null) => {
  $("saves-note").textContent = t;
  showFull($("saves-note"), full);
};
$("saves-export").addEventListener("click", () => {
  savesNote("在存……");
  send({ type: "saves-export" });
});
armed($("saves-import"), "导入存档", () => $("saves-file").click());
$("saves-file").addEventListener("change", async () => {
  const f = /** @type {HTMLInputElement} */ ($("saves-file")).files?.[0];
  /** @type {HTMLInputElement} */ ($("saves-file")).value = "";
  if (!f) return;
  if (f.size > 40 * 1024 * 1024) return savesNote("文件过大，不是棋枰的存档。");
  savesNote("正在检查……");
  try {
    send({ type: "saves-import", text: await f.text() });
  } catch {
    savesNote("这个文件读不出来。");
  }
});
armed($("clear-records"), "清掉对局记录", () => send({ type: "clear-records" }));
// 「让她重新看你的水平」（docs/adaptive-level.md §3.7）：五子棋的水平分清掉，下一局从对局记录重新补算（还没把握就再试探）
armed($("level-reset"), "让她重新看你的水平", () => send({ type: "level-reset" }));
// 清掉启蒙的进度（docs/primer.md §7.1）：只清它，不动棋缘
armed($("clear-primer"), "清掉启蒙的进度", () => {
  // 现在这种棋的（不是象棋、围棋时清象棋的）
  const g = PRACTICE[S.kind] ? S.kind : "xiangqi";
  send({ type: "primer-reset", game: g });
  // 残局、游历那一页没有课表可回
  if (primerOn()) pp().backToList?.();
});
for (const [id, answer] of [
  ["pa-play", "play"],
  ["pa-exam", "exam"],
  ["pa-teach", "teach"],
])
  $(id).addEventListener("click", () => answerAsk(answer));
for (const b of document.querySelectorAll("#sheet [data-ask]")) b.addEventListener("click", () => answerAsk(b.dataset.ask));
// 清掉棋缘问两次（docs/board-games/bond.md §3.6）：第二次点完再问一句「真的？」
armed($("clear-bond"), "清掉棋缘", () => {
  const b = $("bond-note");
  b.hidden = false;
  b.textContent = "";
  const say = document.createElement("span");
  say.textContent = "默契、旧事都清掉，她和你回到初识。真的清掉？ ";
  const yes = document.createElement("button");
  yes.className = "link";
  yes.textContent = "清掉";
  const no = document.createElement("button");
  no.className = "link";
  no.textContent = "取消";
  const done = () => {
    b.hidden = true;
    b.textContent = "";
    $("clear-bond").focus();
  };
  yes.addEventListener("click", () => {
    send({ type: "clear-bond" });
    done();
  });
  no.addEventListener("click", done);
  b.append(say, yes, " · ", no);
  no.focus();
});

// ── 局后深算（插件叫的：一局完了把你算数的那几手深算一遍，给水平分用；开新局、插件说停就停）───────────

let stopDeep = null;

function deepStop() {
  stopDeep?.();
  stopDeep = null;
}

function deepStart(m) {
  deepStop();
  if ((m.game !== "gomoku" && m.game !== "xiangqi") || !Array.isArray(m.moves) || !Array.isArray(m.turns)) return;
  const review = new DeepReview({ game: m.game, moves: m.moves, startFen: typeof m.startFen === "string" ? m.startFen : undefined, turns: m.turns });
  stopDeep = runSliced(
    review,
    (items) => {
      stopDeep = null;
      send({ type: "deep-result", game: m.game, token: m.token, items });
    },
    { sliceMs: DEEP[m.game].sliceMs },
  );
}

// ── 暂停───────────────────────────────────
// 三处来的分开记：主线叫停（全屏、打游戏模式，cirra.onPause）、你自己按的（S 键）、菜单开着（Esc 菜单和点进去的页，
// 「本局」那张纸、调试页不算）。主线 resume 只解主线那一处；「接着下」解主线和你按的（主线再叫停就再停）；收起菜单解菜单那一处。
// 菜单那一处只停棋（钟、她想、分析）：声音照响（只是压低压闷，sound.duck）、光照照走、引擎不关；另两处连这些一起停。
let hostPaused = false;
let selfPaused = false;
let menuPaused = false;
/** 现在为什么停着："host"（主线）、"you"（你按的）、"menu"（菜单开着）、null（没停）。页面测试也读 #paused 的 data-why。 */
function pauseWhy() {
  return selfPaused ? "you" : hostPaused ? "host" : menuPaused ? "menu" : null;
}
/** 改三处里的几处，照新旧停哪些、接哪些；不重画（叫的人自己 render）。 */
function applyPaused({ host = hostPaused, self = selfPaused, menu = menuPaused } = {}) {
  const was = S.paused;
  const wasFull = hostPaused || selfPaused;
  hostPaused = host;
  selfPaused = self;
  menuPaused = menu;
  const full = hostPaused || selfPaused;
  S.paused = full || menuPaused;
  if (S.paused && !was) pauseGame();
  if (full && !wasFull) pauseRest();
  if (!full && wasFull) resumeRest();
  if (!S.paused && was) resumeGame();
  // 主线叫停、你按的：热气也停在这一帧（菜单开着不停，桌面还看得见）
  steam.hold(full);
}
function setPaused(o) {
  applyPaused(o);
  render();
}
/** 菜单开着（菜单或点进去的页；「本局」那张纸、调试页不算：那两处是看着棋盘用的）就停棋，收起就接着下；render() 开头叫，变了才动。 */
function syncMenuPause() {
  const p = pageNow();
  const want = (S.menuOpen || (!!p && !PANEL_PAGES.includes(p))) && p !== "debug" && (menuPaused || canPause());
  if (want !== menuPaused) applyPaused({ menu: want });
}
/** S 键：你按的或主线的停着就接着下，没停就停（你按的）。没在下的时候不管。 */
function togglePause() {
  if (hostPaused || selfPaused) return setPaused({ host: false, self: false });
  if (!canPause()) return;
  setPaused({ self: true });
}
/** 正在下一盘（五子棋、围棋、象棋，含游历、残局）才能手动停；复盘、看往局、新局页、启蒙不停。 */
function canPause() {
  if (S.review || S.viewing || sheetIdle()) return false;
  return !!alt().started && !alt().over;
}
$("paused-go").addEventListener("click", () => {
  setPaused({ host: false, self: false });
  board.focus();
});
/** 停棋：效果跳到最后、钟停、她别想、分析停（三处都要）。 */
function pauseGame() {
  // 正在播的效果跳到最后（web/feel.js）
  feel.finish();
  cine.finish();
  go.pause();
  xq.pause();
  gzj.pause();
  xqj.pause();
  goj.pause();
  gm.pause();
  S.gmBranch?.pause();
  S.xqBranch?.pause();
  S.goBranch?.pause();
  if (S.review) {
    S.review.busy?.();
    S.review.busy = null;
  }
}
/** 主线叫停、你按的才停的：声音全停、暂停期间不出声（web/sound.js）；光影不闪电；全屏、打游戏时 Pikafish、Rapfi 马上关（回来用到时再起）。 */
function pauseRest() {
  sound.pause(true);
  lighting.pause(true);
  engine.pause();
  rapfi.pause();
}
function resumeRest() {
  sound.pause(false);
  // 光照层：停着的时候可能跨过了 7 点、18 点
  lighting.pause(false);
}
function resumeGame() {
  if (!S.review && !S.viewing) alt().resume();
  reviewTick();
}

// ── 入场（index.html 的 #boot，web/entrance.js）───────────────────────────────────
// 小窗一打开就盖着（只靠 CSS）；脚本一跑就写上她那一句。收到插件的第一份偏好、照它排好版（主题、字号、光影、动效都对了）以后：
// 每天第一次打开停着等你挑下哪样（挑了记 entranceDay），别的时候直接淡掉，免得先闪一下默认的样子。
// 没有 cirra（直接开网页看）时脚本跑完就算好了。只用 CSS 过渡和 transitionend 收：页面测试的假时钟停着时定时器、rAF 不走，盖子也不会卡住。
const entrance = createEntrance({
  el: $("boot"),
  still,
  // 指着哪枚签停了一会儿：左边的棋桌换成那种棋（换棋种那一下的交叉淡入）；回车、Esc 也进这一种
  preview(k) {
    if (k === S.prefs.game || !KINDS.includes(k)) return;
    entranceSwap(k);
  },
  // 挑了：还没换成那种棋的先换，换完（淡入也走完）这一页才收走
  prepare(k, done) {
    if (lighting.held()) pickFrame = nextPaint();
    if (k !== S.prefs.game && KINDS.includes(k)) entranceSwap(k);
    boardSwap.after(() => whenLit(done));
  },
  onPick() {
    S.prefs.entranceDay = dayOf(new Date());
    savePrefs();
    if (sheetShown()) sheetFocus();
    else $("board").focus({ preventScroll: true });
  },
  onStage(on) {
    if (!on) openProbe.bootMark("gone");
    setCoordsQuiet(on);
    const dx = on ? 0 : entryDx;
    if (!on) entryDx = 0;
    // 往右滑回原位：光照画布右边先多铺滑的那一截（feel-lighting edgesOf 读 data-slide），滑的时候右沿不露空
    const slide = dx !== 0 && full();
    if (slide) $("wrap").dataset.slide = String(-dx);
    render();
    if (!slide) return;
    const a = $("wrap").animate([{ translate: `${dx}px 0` }, { translate: "0px 0" }], { duration: ENTRY_SLIDE_MS, easing: "cubic-bezier(0.33, 0, 0.2, 1)" });
    const done = () => delete $("wrap").dataset.slide;
    a.onfinish = done;
    a.oncancel = done;
  },
});
entrance.write();
/**
 * 入场那面墙上的月洞窗（css/base.css「入场」的 --gate-x / --gate-y / --gate-r）：圆心在棋盘中心往左 0.33 个棋盘，
 * 半径差不多一个棋盘：窗的左半边出画，右边那圈格子压住棋盘最右一截，右边墙上留宽一些放字。
 * @param {DOMRect} wr #wrap 在窗口里的位置
 * @param {{ x: number, y: number, s: number }} b 棋盘（#wrap 里）
 */
function gateAt(wr, b) {
  // 入场时整个 #wrap 往左挪（:root.entering 的 --entry-dx），棋盘中心落在窗口左起 0.382（黄金分割）；量到的 wr 已经带着上次挪的那截，先扣掉
  const left = wr.left - entryDx;
  entryDx = Math.round(window.innerWidth * ENTRY_GOLD - (left + b.x + b.s / 2));
  const cx = left + entryDx + b.x + b.s * (0.5 - GATE_SHIFT);
  const cy = wr.top + b.y + b.s / 2;
  const r = b.s * GATE_R;
  const st = document.documentElement.style;
  st.setProperty("--entry-dx", `${entryDx}px`);
  st.setProperty("--gate-x", `${Math.round(cx)}px`);
  st.setProperty("--gate-y", `${Math.round(cy)}px`);
  st.setProperty("--gate-r", `${Math.round(r)}px`);
}
/** 入场那面墙的天色：深色主题一律夜里；浅色时光影跟着时间和天气就看几点（和 cine-look 同一套分段），只跟主题、关着就是白天。 */
function entranceSky() {
  if (document.documentElement.dataset.theme === "dark") return "night";
  if (S.prefs.lighting !== "theme" && S.prefs.lighting !== "off") return skyBandOf(new Date().getHours());
  return "day";
}
entrance.sky(entranceSky());
/** 入场停着时换棋种：糊着的棋桌先盖上（动效关着不盖），换好了揭开。 */
function entranceSwap(/** @type {string} */ k) {
  // 有存好的整桌画面（直接淡过去）就不盖
  if (!pickKind(k, true) && !still()) entrance.veil(true);
  entrance.mark(k, bootUnfinished);
  // 第一遍光还没算好时接着盖着（openLight 算好了揭）
  boardSwap.after(() => !lighting.held() && entrance.veil(false));
}
let booting = true;
/** 好了那一刻哪种棋有没下完的（入场那枚「续」；指着别的签换过去时不跟着变）。 @type {string | null} */
let bootUnfinished = null;
/** 聊天里叫的、休息提醒叫的开局：入场不等你挑。 */
let entranceSkip = false;
/** 哪种棋有没下完的：现在这种正下着、封着的优先，再看别的棋封着的。 */
function unfinishedKind() {
  const k = S.prefs.game;
  if ((S.kind === k && playingNow()) || sealed[k]) return k;
  return /** @type {const} */ (["gomoku", "go", "xiangqi"]).find((g) => sealed[g]) ?? null;
}
/** 开窗的两样：木纹贴图读完没有（null 还没，true 读到，false 读不到）、偏好到了没有。 */
/** @type {{ wood: boolean | null, asked: boolean, busy: boolean }} */
const startup = { wood: null, asked: false, busy: false };
/** 等第一遍光算好再做的（挑了棋、要收走入场）。 @type {(() => void)[]} */
const litWaits = [];
/** 光还没算就挑了签：挑中的样子画出来了没有（算光要堵一阵，先让人看见点上了）。 @type {Promise<void> | null} */
let pickFrame = null;
/** 等下一帧画出来；窗口看不见、帧一直不来时最多等 500 毫秒。 @returns {Promise<void>} */
const nextPaint = () =>
  new Promise((ok) => {
    const done = () => ok();
    // 画完排最高那一档接着：这时插件送来的消息正排着一串，普通的任务要等它们都走完
    requestAnimationFrame(() => void yieldTask().then(done));
    const sch = /** @type {any} */ (globalThis).scheduler;
    if (typeof sch?.postTask === "function") sch.postTask(done, { delay: 500, priority: "user-blocking" });
    else setTimeout(done, 500);
  });
/** 第一遍光算好了（或者不用算）就做，没有就等着。 */
function whenLit(/** @type {() => void} */ fn) {
  if (lighting.held()) litWaits.push(fn);
  else fn();
}
/** 木纹还没到时最多等多久（毫秒），到点照程序纹理先开。 */
const WOOD_WAIT_MS = 2500;
/** 木纹贴图读好了：盘面、摆件的小图缓存作废，整个重画一次。 */
function useWood() {
  clearMaterial();
  props2dKey = "";
  reTheme();
}
/**
 * 光影开着时，开窗只算一遍光：木纹、偏好都到了，先把铺桌面的几张大图分几段画好，再放开光照层、重画，只合成一次。
 * 入场停着等你挑的时候不等它：签先能点，窗里那张糊着的棋桌（entrance.veil）盖到光算好；直接淡掉的等算好了再淡。
 */
async function openLight(force = false) {
  if (!lighting.held() || startup.busy || !(force || (startup.asked && startup.wood !== null))) return;
  startup.busy = true;
  try {
    if (startup.wood) await lighting.warmWood();
    await pickFrame;
  } finally {
    lighting.release();
    if (startup.wood) useWood();
    else render();
    if (startup.asked) bootDone();
    // 光在这一段末尾（微任务）才算：排在它后面再揭开、收走
    queueMicrotask(() => {
      boardSwap.after(() => entrance.veil(false));
      for (const fn of litWaits.splice(0)) fn();
    });
  }
}
// 偏好一直没来（插件那边出错）：入场 12 秒后自己淡掉（base.css 的 boot-fail），那以前把棋盘画出来
setTimeout(() => openLight(true), 8000);
/** 菜单每一行底下那一笔：开窗以后、窗口换了大小以后闲下来先画好，第一次开菜单不用等。 */
let inkTimer = 0;
function warmInkSoon() {
  clearTimeout(inkTimer);
  inkTimer = window.setTimeout(() => {
    // 入场还停着：等收走再说，别和它抢
    if (document.documentElement.classList.contains("entering")) return warmInkSoon();
    idleQuiet(warmMenuInk, 3000);
  }, 1200);
}
addEventListener("resize", warmInkSoon);
/** 开局、终局的镜头：开窗以后闲下来先预演一次（看不出来），第一次点「开始」显卡不用现编（web/feel-cine.js 的 rehearse）。 */
function warmCine() {
  // 入场还停着：桌子盖着，放了也白放
  if (document.documentElement.classList.contains("entering")) return void setTimeout(warmCine, 500);
  idleQuiet(() => {
    // 放过真的镜头就都编好了，不用再放；窗口藏着就等露出来，不隔一会儿问一次
    if (motion() === "off" || cine.live() || cine.warm()) return;
    if (document.hidden) return void document.addEventListener("visibilitychange", warmCine, { once: true });
    // 中途被人点断的，过一会儿补
    cine.rehearse(motion(), () => cine.warm() || setTimeout(warmCine, 3000));
  }, 2000);
}
function bootDone() {
  if (!booting) return;
  const automated = typeof navigator !== "undefined" && !!navigator.webdriver;
  const forced = typeof location !== "undefined" && new URLSearchParams(location.search).has("entrance");
  const wait = !entranceSkip && shouldWait({ today: dayOf(new Date()), seenDay: S.prefs.entranceDay, now: Date.now(), leftAt: S.prefs.leftAt, automated, forced, late: performance.now() > LATE_MS });
  const held = lighting.held();
  if (held && !startup.asked) {
    startup.asked = true;
    setTimeout(() => openLight(true), WOOD_WAIT_MS);
    openLight();
  }
  // 不停着等你挑的：光算好再淡掉（openLight 回头再叫）
  if (held && !wait) return;
  // 光影关着开的窗不用等；也放开，之后打开光影才画得出来
  if (!held) lighting.release();
  booting = false;
  warmInkSoon();
  setTimeout(warmCine, 600);
  openProbe.bootMark("ready");
  entrance.sky(entranceSky());
  bootUnfinished = unfinishedKind();
  entrance.mark(S.prefs.game, bootUnfinished);
  entrance.ready(wait, held);
  if (held) entrance.veil(true);
}

/** 窗口藏起来、页面卸掉时记下这一刻（偏好的 leftAt）：隔 30 分钟以上再打开，入场停着等你挑。偏好还没到时不发（不拿默认的盖掉插件的）。 */
function markLeft() {
  if (booting) return;
  S.prefs.leftAt = Date.now();
  savePrefs();
}
document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && markLeft());
window.addEventListener("pagehide", markLeft);

// ── 和主线、sidecar ─────────────────────────────

if (cirra) {
  cirra.drag($("bar"));
  // 整个窗口是桌面，桌面空处都能拖（棋盘那一块不拖：#stage 标 data-no-drag）
  cirra.drag(document.querySelector(".main"));
  // Esc 菜单的蒙层、菜单那一列、点进去的页（#side：棋录、棋缘、设置……，
  // 以前只挂了它的头 .shead）空处也能拖。按钮、输入框、链接、data-no-drag 的上面主线不拖（cirra-deskpet 的 plugin-window/window.js）。
  // 主线按下就交给系统拖，这一下的 click 不一定到：蒙层上点一下收起菜单不再靠得住，收菜单用 Esc 或左上「枰」
  for (const el of [$("veil"), $("menu"), $("side")]) cirra.drag(el);
  cirra.onMessage((m) => {
    endDry();
    if (!m || typeof m !== "object") return;
    // 棋缘 Q2：学你、赌注、三局两胜、她提过的玩法（「bond」接着往下走）
    if (onQ2(m) && m.type !== "bond") return render();
    // 象棋引擎的状态、Pikafish 算回来的（X4）
    if (engine.onMessage(m)) {
      if (m.type === "xq-engine") render();
      return;
    }
    // 五子棋引擎的状态、Rapfi 算回来的
    if (rapfi.onMessage(m)) {
      if (m.type === "gm-engine") render();
      return;
    }
    switch (m.type) {
      case "opening-rename":
        renameError(m.key, m.error ?? null);
        return;
      case "opening-named":
        return;
      case "her":
        if (typeof m.id === "string") onHer(m);
        return;
      case "review-her":
        onReviewHer(m);
        return;
      case "xq-exported":
        // 插件把导出的棋谱存好了（或者没存成）
        if (xqExport && m.id === xqExport.id) {
          if (Array.isArray(m.files)) {
            xqExport.saved = m.files.map(String).slice(0, 2);
            xqExport.how = m.how;
            xqExport.where = m.where;
          }
          else xqExport.failed = true;
          render();
        }
        return;
      case "xq-hc-offer":
        // 她提议改让子（连赢、连输 3 局）：上沿一个小按钮，点了才改
        hcOffer = typeof m.handicap === "string" && XQ_HANDICAPS.includes(m.handicap) ? { game: "xiangqi", handicap: m.handicap, giver: m.giver === "you" ? "you" : "her", dir: m.dir } : null;
        render();
        return;
      case "go-hc-offer":
        // 围棋（G4）：同上；让几子（0 是分先）、谁让谁、哪一路
        hcOffer =
          Number.isInteger(m.handicap) && m.handicap >= 0 && m.handicap <= (MAX_HANDICAP[m.size] ?? 4) && m.handicap !== 1 && GO_SIZES.includes(m.size)
            ? { game: "go", handicap: m.handicap, giver: m.giver === "you" ? "you" : "her", dir: m.dir, size: m.size }
            : null;
        render();
        return;
      case "go-exported":
        // 插件把导出的 SGF 存好了（或者没存成）
        if (goExport && m.id === goExport.id) {
          if (Array.isArray(m.files)) {
            goExport.saved = m.files.map(String).slice(0, 1);
            goExport.how = m.how;
            goExport.where = m.where;
          }
          else goExport.failed = true;
          render();
        }
        return;
      case "chat":
        // 你在桌宠输入框里问到棋的那一问一答
        addEntry({ kind: "you", text: String(m.question).slice(0, 200), via: "pet" }, m.turn);
        addEntry({ kind: "her", id: `c${++localAsk}`, text: String(m.answer).slice(0, 400) }, m.turn);
        render();
        return;
      case "slow": {
        // 问得太快：你打的字放回输入框，记录里那一条撤掉
        const k = S.feed.findLastIndex((e) => e.kind === "you" && e.text === m.text);
        if (k >= 0) S.feed.splice(k, 1);
        const input = /** @type {HTMLInputElement} */ ($("ask"));
        if (!input.value && PRESET[m.text] === undefined && m.text !== "为什么？") input.value = m.text;
        $("slow").textContent = String(m.line ?? "慢一点");
        $("slow").hidden = false;
        render();
        return;
      }
      case "stats":
        stats = m.stats;
        S.stats = m.stats;
        render();
        return;
      case "adapt":
        // 下一局「跟着你」用哪一级（插件算的，五子棋、象棋各一份；页面上不写是哪一级，§4.4）
        if (m.game === "xiangqi") xqAdaptPlan = { rung: String(m.rung), probe: !!m.probe, guide: typeof m.guide === "string" ? m.guide : null };
        else if (m.game === "go") goAdaptPlan = { rung: String(m.rung), probe: !!m.probe, guide: typeof m.guide === "string" ? m.guide : null };
        else adaptPlan = { rung: String(m.rung), probe: !!m.probe, guide: typeof m.guide === "string" ? m.guide : null };
        render();
        return;
      case "deep-review":
        deepStart(m);
        return;
      case "deep-stop":
        deepStop();
        return;
      case "rung-switch":
        if (m.game === "xiangqi") {
          if (S.kind === "xiangqi") xq.switchRung(m.rung);
        } else if (m.game === "go") {
          if (S.kind === "go") go.switchRung(m.rung);
        } else if (S.kind === "gomoku") gmNow().switchRung(m.rung);
        return;
      case "seals":
        // 封着的局（关了窗、Cirra 重开都还在；docs/board-games-ui.md U2）
        restoreSeals(m.seals);
        if (entrance.state !== "gone" && !booting) entrance.mark(S.prefs.game, unfinishedKind());
        return;
      case "prefs":
        S.prefs = { ...S.prefs, ...m.prefs };
        setMotionPref(S.prefs.motion);
        applySound();
        lighting.setSetting(lightingOf());
        if (typeof m.talkLevel === "string") talkLevel = m.talkLevel;
        if (migrateTextSize()) savePrefs();
        applyTextSize();
        idleSwitch();
        layout();
        bootDone();
        openMaxOnce();
        return;
      case "sky":
        // 光影（src/sky.ts）：Cirra 那边的城市经纬度、天气种类（没设城市、没给天气权限时是 null）
        lighting.setSky({ place: m.place ?? null, kind: m.weather ?? null });
        return;
      case "left":
        S.left = m.left ?? null;
        S.modelAvailable = !!m.available;
        S.leftKnown = true;
        if (S.left?.level) talkLevel = S.left.level;
        render();
        return;
      case "record-id":
        S.recordId = m.id ?? null;
        // 开了新的一局：上一局「收好了」那一行收起来
        S.albumAdded = null;
        return;
      case "records":
        S.records = { rows: m.offset ? [...S.records.rows, ...m.rows] : m.rows, total: m.total };
        render();
        return;
      case "record":
        if (seeWant && m.record && m.record.id === seeWant.recordId) seeOpen(m.record);
        else openRecord(m.record);
        return;
      case "key-move":
        // 局后深算挑出了另一手：「看那一手」改跳那里（她不再说一遍）
        for (const e of S.feed) if (e.see && e.see.recordId === m.recordId) e.see = typeof m.turn === "number" ? { ...e.see, turn: m.turn } : undefined;
        render();
        return;
      case "open-record":
        // 对话记录里点了「看这局」：侧边栏切到「以前的」那一局
        S.sub = "old";
        S.prefs.tab = "game";
        send({ type: "records", offset: 0 });
        openRecord(m.record);
        return;
      case "notes-cleared":
        return;
      case "pin-up":
        // 定品：升了一品，终局的那一声过了以后响一声短句（声音开着才响）；别的都在她那句话、旧事、棋缘页里
        pinSound();
        return;
      case "shift-offer":
        // 水平突变、手动选的档：这局完了她提议换一档（飞跃高一档、下滑低一档）
        shiftOffer = (m.game === "gomoku" || m.game === "xiangqi") && ["easy", "normal", "hard"].includes(m.level) ? { game: m.game, level: m.level } : null;
        render();
        return;
      case "puzzle":
        // 「残局」：插件挑的那一道、做过几道（哪种棋写在 view.game）
        (PUZZLE[m.view?.game] ?? gzp).setData(m.view);
        render();
        return;
      case "puzzle-progress":
        {
          const z = PUZZLE[m.view?.game] ?? gzp;
          if (z.data) z.setData({ ...z.data, ...m.view, puzzle: z.data.puzzle });
        }
        render();
        return;
      case "journey":
        // 游历：这一趟（整份）、局外的；没在游历里也收着（设置里「游历」那一格要知道开没开）。一种棋一份（m.game）
        if (m.game === "go") {
          goj.setData(m.view);
          if (m.view?.open && S.prefs.game === "go" && S.prefs.mode === "journey" && S.kind === "go" && !S.primerShown && !(go.started && !go.over && go.inProgress()) && !S.viewing && !S.review) return startGame();
          render();
          return;
        }
        if (m.game === "xiangqi") {
          xqj.setData(m.view);
          if (m.view?.open && S.prefs.game === "xiangqi" && S.prefs.mode === "journey" && S.kind === "xiangqi" && !S.primerShown && !(xq.started && !xq.over && xq.inProgress()) && !S.viewing && !S.review) return startGame();
          render();
          return;
        }
        gzj.setData(m.view);
        // 关了小窗再开（§4.7）：上次在游历里，直接回到那一趟（没在下五子棋的一局时）
        if (m.view?.open && S.prefs.game === "gomoku" && S.prefs.mode === "journey" && S.kind === "gomoku" && !S.primerShown && !(gm.started && !gm.over) && !S.viewing && !S.review) return startGame();
        render();
        return;
      case "journey-error":
        (JOURNEY[m.game] ?? gzj).fail(typeof m.why === "string" ? m.why : "");
        return;
      case "primer":
        // 启蒙的进度（插件存的 primer.json）、要不要问「会下吗」
        if (GAME[m.game]?.primer) {
          PRACTICE[m.game].setData(m.view);
          primerNeed[m.game] = !!m.needAsk;
        }
        render();
        return;
      case "saves-exported":
        savesNote(
          m.error
            ? String(m.error)
            : exportWhere(m.how, m.where) === null
              ? NOT_SAVED
              : `已保存：${exportWhere(m.how, m.where)} ${m.name}（${m.files} 个文件）。`,
          m.error ? null : exportFull(m.how, m.where, [m.name]),
        );
        return;
      case "saves-imported":
        savesNote(
          m.error
            ? `没导入：${m.error}。现在的存档没动。`
            : m.when === "now"
              ? `查过了（${m.files} 个文件），马上重开、换上……`
              : `查过了（${m.files} 个文件）。重开一次 Cirra 就换上。换之前现在的存档先备份一份；这之前下的不算进去。`,
        );
        return;
      case "saves-applied":
        // 起来时换上了导入的存档：上沿说一声，设置那一行也写着
        savesNote(`换上了导入的存档（${m.files} 个文件）。原来的备份在插件数据文件夹的 ${m.backup}。`);
        tip = { text: "换上了导入的存档", until: Date.now() + 6000 };
        setTimeout(render, 6100);
        render();
        return;
      case "album":
        S.album = { list: Array.isArray(m.list) ? m.list : [], counts: m.counts ?? {}, offer: m.offer ?? null };
        // 看着的那一页被拿掉了（或者清掉了棋谱本）：回到棋缘
        if (S.albumAt && !S.album.list.some((p) => p.id === S.albumAt)) S.albumAt = null;
        render();
        return;
      case "album-page":
        if (m.page) {
          S.albumPage = m.page;
          albumInscribing.delete(m.page.id);
        }
        if (S.prefs.tab === "bond") renderBondPage();
        return;
      case "album-inscribing":
        albumInscribing.add(m.id);
        if (S.prefs.tab === "bond") renderBondPage();
        return;
      case "album-added":
        S.albumAdded = { ...(S.albumAdded?.recordId === m.recordId ? S.albumAdded : {}), recordId: m.recordId, ...(m.id ? { id: m.id, error: null } : { error: m.error ?? null, ...(m.full ? { full: m.full } : {}) }) };
        render();
        return;
      case "album-exported":
        // 单独运行时是浏览器下载的、桌面版另存为的（docs/standalone.md §18、§19）：带着 how，提示那一行照它写
        albumExported.set(m.id ?? "*", Array.isArray(m.files) ? (m.how && m.how !== "folder" ? { files: m.files, how: m.how, where: m.where } : m.files) : false);
        if (S.prefs.tab === "bond") renderBondPage();
        // 棋缘藏着时棋谱本挂在「棋录」下面（§15）：那里也要重画，不然一直写「在存……」
        else if (bondHidden()) render();
        return;
      case "album-opened":
        if (!m.ok) return;
        if (m.how === "review") {
          S.prefs.tab = "game";
          savePrefs();
          seeMove({ recordId: m.id, turn: typeof m.turn === "number" ? m.turn : 0 });
          return;
        }
        S.sub = "old";
        S.prefs.tab = "game";
        savePrefs();
        send({ type: "records", offset: 0 });
        send({ type: "record", id: m.id });
        render();
        return;
      case "invite":
        inviteView = m.invite ?? null;
        render();
        return;
      case "graduated":
        // 出师了：上沿玩法那一行旁边「换成对弈」（这局完了才来；下一局开始就收起来）
        graduated = m.game === "gomoku" || m.game === "xiangqi";
        render();
        return;
      case "bond":
        S.bondData = m.bond && Array.isArray(m.items) ? { bond: m.bond, items: m.items, openings: Array.isArray(m.openings) ? m.openings : [], pins: Array.isArray(m.pins) ? m.pins : [] } : null;
        // 手卷：没记过看到哪一段的当作看过现在这一段，不补播
        if (S.bondData && typeof S.prefs.bondSeen !== "number" && Number.isInteger(S.bondData.bond.stage)) {
          S.prefs.bondSeen = S.bondData.bond.stage;
          savePrefs();
        }
        if (S.prefs.tab === "bond") renderBondPage();
        else paintBondTab();
        return;
      case "start":
        // 不是你自己打开的（聊天里叫的、休息提醒）：入场不等你挑
        if (typeof m.by === "string" && m.by !== "you") {
          entranceSkip = true;
          if (entrance.state === "waiting") whenLit(() => entrance.leave());
        }
        // 休息提醒的「玩一局」（主线 game.breakRound）：不开整局，开一道五子棋的题（docs/board-games/bond.md §3.7）；正下着的不打断
        if (m.by === "break") {
          const busy = alt().inProgress(true);
          if (!busy && !S.viewing && !S.review) {
            setKind("gomoku");
            startGame("break");
          }
          board.focus();
          return;
        }
        // 聊天里叫的、「扩展 ▸ 小游戏」里点的：说了别的棋就换过去（正下着的封盘；那种棋有封着的就接着那盘）；
        // 这种棋正下着就接着下，不然开一局
        if (primerOn()) {
          // 在启蒙里：不打断，聊天里叫的象棋就留在课表
          board.focus();
          return;
        }
        if (GAME[m.game] && m.game !== S.kind && !S.viewing && !S.review) {
          sealCurrent();
          S.prefs = withKind(S.prefs, m.game);
          if (S.prefs.mode !== "play" && S.prefs.mode !== "guide") S.prefs.mode = "play";
          savePrefs();
          applyKind(m.game);
        }
        if (!playingNow() && (!alt().started || alt().over)) {
          // 第一次下象棋、围棋：先问「会下吗」（docs/primer.md §7.3）
          if (hasPrimer(S.kind) && primerNeed[S.kind]) {
            askPrimer();
            board.focus();
            return;
          }
          // 你打开小窗（by: "you"，右键「玩一局」、「扩展 ▸ 小游戏」）：对弈、指点不开局，新局笺等你按「开始」（Cirra 先手时也不直接开局）。
          // 残局、游历、启蒙照旧回到那一页。
          const opensMatch = S.prefs.mode === "play" || S.prefs.mode === "guide";
          // 封着的那盘正淡入（restoreSeals 的 fader 还没换上）：等它摆回去，不另开
          if (!(m.by === "you" && opensMatch) && !sealed[S.kind]) startGame(m.by);
        }
        render();
        board.focus();
        return;
    }
  });
  // 主线叫停（全屏、打游戏模式）：只记主线那一处；你自己按的暂停主线 resume 不解
  cirra.onPause(() => {
    finishPlays();
    setPaused({ host: true });
  });
  cirra.onResume(() => setPaused({ host: false }));
}

// 深色下的星点：画一次（一张 SVG），之后不动
function drawStars() {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  let dots = "";
  for (let k = 0; k < 70; k++) {
    const r = (0.3 + rnd() * rnd() * 1.1).toFixed(2);
    const o = (0.12 + rnd() * 0.5).toFixed(2);
    dots += `<circle cx="${(rnd() * 760).toFixed(1)}" cy="${(rnd() * 520).toFixed(1)}" r="${r}" fill="#f4e6cc" opacity="${o}"/>`;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 760 520" preserveAspectRatio="none">${dots}</svg>`;
  /** @type {HTMLElement} */ (document.querySelector(".stars")).style.backgroundImage = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}
drawStars();
// 水墨（远山、晕染、留白）：程序画一次，颜色、浓淡跟主题（web/ink.js、theme.css 的 --ink-*）
/** @type {HTMLElement} */ (document.querySelector(".atmo .ink")).innerHTML = inkSvg();
/** @type {HTMLElement} */ (document.querySelector("#stage .stage-ink")).innerHTML = plateInkSvg();
document.documentElement.dataset.game = S.kind;
// 字号先按默认（大）挂上，偏好到了再照偏好
applyTextSize();

new ResizeObserver(layout).observe(card);
// 固定画面里卡片总是 1600 × 900，窗口变大变小它自己不变；字号会变（stage.js 的 --text-fit），变了就重排
let laidEm = rootEm();
window.addEventListener("resize", () => {
  const em = rootEm();
  if (Math.abs(em - laidEm) < 0.01) return;
  laidEm = em;
  layout();
});
// 游历舆图顶上那块和上沿那一行不能压在一起：左上那一簇（状态、玩法、调试印）宽了窄了，看该不该改让不让那一条，要改就重排
const topObserver = new ResizeObserver(() => {
  const t = layoutTop;
  if (!t) return;
  const wl = $("wrap").getBoundingClientRect().left;
  const cw = Math.max(0, ...[...$("bar").children].filter((c) => c.getClientRects().length && !c.classList.contains("acts")).map((c) => c.getBoundingClientRect().right - wl));
  const rt = (t.W - t.nat0) / 2 < (cw || CLUSTER_W) + 8 && (t.H0 - t.nat0) / 2 < CLUSTER_H ? CLUSTER_H : 0;
  if (rt !== t.rt) layout();
});
for (const id of ["status", "modeline", "debug-mark", "kinds"]) topObserver.observe($(id));
/**
 * 上沿正中那一段（状态、玩法 · 难度）最多多宽：左上那一簇（枰、签、调试印）和右边按钮哪边宽，两边各让出那么多，
 * 挤了状态截「……」（fitStrip 再退）。写成 #bar 上的 --bar-side（px）。
 */
function sizeMid() {
  const bar = $("bar");
  const b = bar.getBoundingClientRect();
  const left = Math.max(0, ...["menubtn", "kinds", "debug-mark"].map((id) => $(id)).filter((e) => e.getClientRects().length).map((e) => e.getBoundingClientRect().right - b.left));
  const acts = bar.querySelector(".acts");
  const right = acts && acts.getClientRects().length ? Math.max(0, b.right - acts.getBoundingClientRect().left) : 0;
  bar.style.setProperty("--bar-side", `${Math.ceil(Math.max(left + 12, right + 12))}px`);
}
const sideObserver = new ResizeObserver(sizeMid);
for (const id of ["bar", "kinds", "debug-mark"]) sideObserver.observe($(id));
/** 换了主题、深浅色、棋种（或者木纹贴图刚读好）：各层重读颜色、作废缓存、重画。 */
function reTheme() {
  syncTableTone();
  feel.refresh();
  lighting.refresh();
  warmEnd($("fx").clientWidth, feel.colors());
  alt().refreshColors();
  render();
}
const themeWatch = new MutationObserver(reTheme);
themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "style", "data-game"] });
/** 刚改了主题、棋种：现在就重读颜色（在调用的那一段攒着的重画里画一次），不等观察者回头再整个重画一遍。 */
function reThemeNow() {
  if (themeWatch.takeRecords().length) reTheme();
}
// 木纹贴图（web/feel-wood.js）：后台读，读好以前照程序纹理画；读好了盘面、摆件的小图缓存作废，重画一次
loadWoods().then((ok) => {
  startup.wood = ok;
  // 光照层还等着：和偏好凑齐了一起（openLight）；没在等就现在换上
  if (lighting.held()) openLight();
  else if (ok) useWood();
  warmup.start();
});
/**
 * 另外两种棋的盘面、子的小图闲着时先画一遍（web/board-loading.js createWarmup；木纹读好以后才做，不然读好时又作废）。
 * 颜色跟着棋种的主题（<html data-game>）：那一下把 data-game 临时换成那种棋、读颜色、画、换回来，都在同一段同步代码里，
 * 中间不出帧，看不见；换回来以后丢掉观察者攒下的那两笔，不重画。画在一张和棋盘一样大的看不见的画布上（显卡那边也先建好）。
 */
const warmup = createWarmup({
  kinds: KINDS,
  current: () => S.kind,
  warm(k) {
    const target = k === "gomoku" ? view : playOf(k);
    const side = $("board").clientWidth;
    if (!target?.warm || !(side > 0)) return;
    const d = window.devicePixelRatio || 1;
    const cv = document.createElement("canvas");
    cv.width = cv.height = Math.round(side * d);
    const g = cv.getContext("2d");
    if (!g) return;
    g.setTransform(d, 0, 0, d, 0, 0);
    const root = document.documentElement;
    const was = root.dataset.game;
    root.dataset.game = k;
    try {
      target.warm(g, side);
    } finally {
      root.dataset.game = was;
      themeWatch.takeRecords();
    }
  },
});
// 设置里的说明收进项名旁的「?」：字不变，开页时包一次
hintNotes($("p-settings"), { onToggle: markOverflow });
// 设置左边那一列分组目录：跟着滚、点了跳到那一组
setToc($("p-settings"));
// 「对手」页同一套：引擎的许可说明、分析说明、她的话、今天的额度收进项名旁的「?」；引擎的状态行、难度那一句照常摆着
hintNotes($("p-ai"), { onToggle: markOverflow, selector: ".note.fold-note, #gmeng-note, #xqeng-note, #ai-ana-note" });
layout();
send({ type: "ready" });
if (!cirra) bootDone();
// 截图、页面测试、调试页用的 window.__boardGames…（web/test-hooks.js）
installTestHooks();
