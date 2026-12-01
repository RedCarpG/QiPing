// 棋枰的页面。界面是「整窗一张棋桌」（0.58 起，docs/board-games-ui.md 按版本分节）：没有上沿和侧边栏，左上「枰」+ 五 · 围 · 象，
// Esc 出菜单（菜单里的页挪到蒙层右边，窄窗口整屏）；纸签按钮、棋罐棋盒；右沿「本局」是一张抽出来的纸，对话和复盘都在里面。
// 菜单里的页装在 #side 里（renderSide 画；名字是侧边栏时代留下的，0.58 前它是右边一栏，docs/code-map.md「界面名 → 代码名」）。鼠标、键盘（方向键 + 回车）都能下。
// 一局完了（或者看以前的一局）能复盘：棋盘标手数一步步看，转折点她讲，任一步「从这里接着下」接着下（指导，不算成绩）。
// 五子棋的一局在 gomoku-play.js、围棋（docs/go.md）在 go-play.js、象棋（docs/xiangqi.md）在 xiangqi-play.js：棋盘和「本局」顶上那一块
// 交给它们（alt() 是现在那一个，启蒙、残局、游历时是那一页），菜单的页、记录、复盘、和插件说话还是这里。
// 这个文件很大：先 Grep "── " 拿分区目录和行号（分区注释都是「// ── 名字 ──」），再分段读。
// 五子棋的画法 board-view.js（和残局、游历、复盘共用一张，这里建好传给 gomoku-play.js）、
// 她的话、记录、局势折线怎么画 side.js；这里把它们接起来，再和插件的 sidecar 那一半说话：每一手报落子和算好的数，
// 她说什么、记录、棋风笔记都在那边（页面只给数，你打的话是唯一的自由文字）。

import { createBoardView } from "./board-view.js";
import { motion, onMotion, setMotionPref, still } from "./motion.js";
import { slipsAnim } from "./slips-anim.js";
import { setSlipEdge, slipEdge, slipLine } from "./board-edge.js";
import { bindFinish, createFeel } from "./feel.js";
import { createLighting, edgesOf, isLighting, isSoftware, useLighting } from "./feel-lighting.js";
import { loadWoods } from "./feel-wood.js";
import { clearMaterial } from "./feel-material.js";
import { createOpening } from "./feel-open.js";
import { boxSlots, litPainter, paintProps2d, propsFor, propsKey, rightPropTop } from "./feel-props.js";
import { handsNow, useBowls, useBoxes, useFeel, warmLayers } from "./feel-hand.js";
import { createSound, cue, useSound } from "./sound.js";
import { VOLUME_DEFAULT, cleanVolume, volumeIcon } from "./volume.js";
import { createAmbient } from "./ambient.js";
import { createMusic } from "./music.js";
import { pinSound } from "./feel-sound.js";
import { playEnd, sealStyleOf, warmEnd, playBossMark } from "./feel-end.js";
import { hazeLog } from "./feel-haze.js";
import { exportFull, exportWhere, NOT_SAVED, renameError, showFull, renderAlbumList, renderAlbumOffer, renderAlbumPage, renderBond, renderWager } from "./bond-view.js";
import { Q2, SHEET_VARIANTS, blitzMs, canUse, firstBy, freshVariants, onQ2, variantsFor, withSeen } from "./variants.js";
import { WON } from "./gomoku-ai.js";
import { Analysis, buildPly } from "./gomoku-analysis.js";
import { BLACK, SIZE, WHITE, fiveThrough } from "./gomoku-rules.js";
import { runSliced } from "./think.js";
import { cellsOf, colorAt, createGomoku } from "./gomoku-play.js";
import { DEEP, DeepReview } from "./deep-review.js";
import { CONTEST, GomokuContest, HAND, contestVerdict, gomokuHandEval, handEnd, handVerdict, handWords, xqContestAnalysis, xqCp } from "./contest.js";
import { GO_SIZES, createGo, levelNote } from "./go-play.js";
import { MAX_HANDICAP } from "./go-rules.js";
import { HANDICAP_NAMES, XQ_HANDICAPS, createXiangqi, xqLevelNote } from "./xiangqi-play.js";
import { createEngineClient, engineLabel } from "./xiangqi-pika.js";
import { createRapfiClient, rapfiContest, rapfiLabel } from "./gomoku-rapfi.js";
import { createXqPrimer } from "./xiangqi-primer.js";
import { Analysis as XqAnalysis, buildPly as xqBuildPly, toRaw as xqToRaw } from "./xiangqi-analysis.js";
import { dotClass, lineText, mateReplay, positionAt as xqPos, shapeName, xqPlyLine, xqPointLabel, xqTurningPoints } from "./xiangqi-review.js";
import { rounds as xqRounds, toChinese as xqChinese } from "./xiangqi-notation.js";
import { BLACK as XQ_BLACK, Game as XqGame, START_FEN as XQ_START } from "./xiangqi-rules.js";
import { bookDepth as xqBookDepth, openingName as openingNameOf } from "./xiangqi-book.js";
import { retryState, retryVerdict, retryable } from "./retry.js";
import { jieqiText, jieqiXr } from "./jieqi.js";
import { exportName as xqExportName, toPgn as xqPgn, toText as xqText } from "./xiangqi-export.js";
import { createGoPrimer } from "./go-primer.js";
import { pillText, runStep } from "./next-step.js";
import { foldFocusKey, foldLong, hintNotes, measureFolds } from "./fold.js";
import { createGomokuPuzzle } from "./gomoku-puzzle.js";
import { createGomokuJourney } from "./journey-view.js";
import { createXiangqiJourney } from "./xiangqi-journey-view.js";
import { createGoJourney } from "./go-journey-view.js";
import { skyOfRun } from "./journey/weather.js";
import { Analysis as GoAnalysis, buildPly as goBuildPly } from "./go-analysis.js";
import { KIND_NAME, SIDE_NAME, createFader, fitLine, fitSide, kindOfKey, sheetLine, sheetModes, sheetRows, sideOf, sideShort, switchPlan, withKind, withLevel, withSide } from "./kinds.js";
import { inkSvg, plateInkSvg } from "./ink.js";
import { colophon, endFacts, endHead } from "./end-card.js";
import { goDotClass, goFacts, goGameAt, goPlyLine, goPointLabel, goTurningPoints, lineCoords } from "./go-review.js";
import { exportName as goExportName, toSgf } from "./go-export.js";
import { BLACK as GO_BLACK, WHITE as GO_WHITE, coordName as goCoord } from "./go-rules.js";
import {
  brushable,
  coordOf,
  modeText,
  plyLine,
  pointLabel,
  renderChart,
  renderFeed,
  renderRecords,
  richText,
  thinkingNode,
  tpLine,
  turningPoints,
  whenText,
} from "./side.js";

const cirra = window.cirra;
const $ = (id) => document.getElementById(id);
const card = $("card");

const LEVEL_NAME = { easy: "手下留情", normal: "认真", hard: "全力以赴", adaptive: "棋逢对手" };
const NARROW = 600;
const QUICK = { play: ["这步怎么样", "我是不是要输了"], guide: ["提示", "这步怎么样"] };
const PRESET = { 这步怎么样: "this-move", 我是不是要输了: "losing", 提示: "hint" };
/** 复盘：在一个转折点停这么久才叫她讲（按住方向键一路走过去不叫）；两句之间至少隔这么久（主线 5 秒一次）。 */
const REVIEW_DWELL_MS = 450;
const REVIEW_GAP_MS = 5200;
const TALK_RULE = { chatty: "别的至少隔 2 手、15 秒", normal: "别的至少隔 4 手、30 秒", quiet: "别的至少隔 8 手、60 秒" };

const view = createBoardView($("board"), {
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
  onMode: () => layout(),
  // 动效「关」时换光不淡变、雷雨不闪
  motion,
  // 算过光以后记号那一层重画（坐标字按新的亮度挑深墨、浅墨）：只重画棋盘，盘面的 key 没变，不会再算光
  onLight: () => alt().refreshColors(),
});
window.__boardGamesLighting = lighting;
useLighting(lighting);
// 「环境」环境声（web/ambient.js）：和光同一个来源（调试页指定的光和天气也跟着）；闪电亮起后雷声晚一点到
const ambient = createAmbient({
  sound,
  sky: () => lighting.liveSky(),
  place: () => lighting.place(),
  flashing: () => lighting.flashing(),
  // 游历里照那一层的天和时辰（lighting.journey），整点不敲更鼓
  journey: () => !!lighting.journeySky(),
});
lighting.onSky(() => ambient.sync());
lighting.onFlash(() => ambient.thunder());
lighting.onBird(() => ambient.chirp());
window.__boardGamesAmbient = ambient;
// 背景音乐「曲」（web/music.js）：默认关；跟光同一个时辰、跟棋盘上那一种棋换组，接在声音层的「底」上（打开菜单时压低）
const music = createMusic({
  sound,
  sky: () => lighting.liveSky(),
  game: () => prefs.game,
});
lighting.onSky(() => music.sync());
window.__boardGamesMusic = music;
/** 光照层开着时棋盘占这一栏的多少（四边露出桌子）。 */
const LIT_INSET = 0.93;
const feel = createFeel({ fx: $("fx"), big: $("big"), fly: $("fly"), shake: [$("board"), $("fx"), $("lit")], plate: [$("board"), $("lit")], onFinish: () => sound.skip() });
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
let rng = Math.random;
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
const riteHold = () => ritePending || opening.mode() === "mist";
/** 排着的里面能走的走掉（坐好了、墨雾散了） */
function flushSeat() {
  if (!seatQueue.length || riteHold()) return;
  const go = seatQueue.filter((x) => !x.need || seated());
  if (!go.length) return;
  seatQueue = seatQueue.filter((x) => !go.includes(x));
  for (const x of go) x.cb();
  render();
}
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
  paused: () => paused,
  // 上沿写不写「暂停了」：只是菜单开着停的不写（菜单盖着，收起就接着下）
  pauseShown: () => pauseWhy() !== "menu",
  waitSeat,
  seatWaiting,
  engine,
  rng: () => rng(),
  canvas: $("board"),
  send: (d) => send(d),
  render: () => render(),
  // sep：记录里从第几手往后分隔（五子棋换一手从接着下的那一手起，围棋、象棋从头）
  feedStart: (text, sep = 0) => {
    feed = [{ kind: "mv", text }];
    lastSep = sep;
  },
  say: (text) => {
    tip = { text, until: Date.now() + 2500 };
    render();
    setTimeout(render, 2600);
  },
  prefs: () => prefs,
  tick: () => tickModeline(),
  busy: () => !!viewing || !!review,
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
  viewing: () => !!viewing,
  paused: () => paused,
  // 上沿写不写「暂停了」：只是菜单开着停的不写（菜单盖着，收起就接着下）
  pauseShown: () => pauseWhy() !== "menu",
  onBoard: () => kind === "gomoku",
  gomokuAdaptPlan: () => adaptPlan,
  floatAt: () => floatLocal(),
};
const gm = createGomoku(gmCtx);
/** 五子棋复盘里「从这里接着下」的那一盘：另起一份五子棋，和象棋、围棋一样。 */
let gmBranch = null;
const gmNow = () => gmBranch ?? gm;
/** 象棋复盘里「从这里接着下」的那一盘：另起一份象棋（原来那一局不动，回到复盘、退出复盘都还是它）。 */
let xqBranch = null;
const xqNow = () => xqBranch ?? xq;
/** 围棋复盘里「从这里接着下」的那一盘（G4）：另起一份围棋，和象棋一样。 */
let goBranch = null;
const goNow = () => goBranch ?? go;
// 象棋启蒙（docs/primer.md）：玩法选「启蒙」时棋盘那一块交给它（课表、一课里的题）；第十课那一盘指点局交回 xq
// 动效「关」（web/motion.js：设置里挑的，没挑过跟系统的「减少动态效果」）：直接画成最后的样子
const reducedMotion = still;
const primerCtx = {
  // 全局停着没有：游历进来时照它重设自己的 paused
  paused: () => paused,
  // 上沿写不写「暂停了」：只是菜单开着停的不写（菜单盖着，收起就接着下）
  pauseShown: () => pauseWhy() !== "menu",
  canvas: $("board"),
  listBox: $("primer-list"),
  send: (d) => send(d),
  render: () => render(),
  prefs: () => prefs,
  startGame: () => startPrimerGame(),
  reduced: reducedMotion,
  // 不能反悔的事先问一句（游历的「放弃这一关」）
  confirm: (o) => confirmAsk({ ...o, from: document.activeElement }),
  // 开一课、考：侧边栏翻到「启蒙」页（题面、她的话在那里）
  showPage: () => {
    if (prefs.tab !== "primer") {
      prefs.tab = "primer";
      savePrefs();
    }
  },
};
const xqp = createXqPrimer(primerCtx);
// 象棋「游历」（docs/board-games/plan-done.md §9 R3）：和五子棋的一样，占启蒙那个位置（棋盘那一块 + 侧边栏那一页）
const xqj = createXiangqiJourney(primerCtx);
/** 象棋那一格现在是「启蒙」还是「游历」（startGame 时定的）。 */
let xqWhich = "primer";
const xqPr = () => (xqWhich === "journey" ? xqj : xqp);
// 围棋启蒙（docs/primer.md §3）：同一套做法；第八课那一盘指点局交回 go
const gop = createGoPrimer(primerCtx);
// 围棋「游历」（docs/board-games/plan-done.md §9 R4）：和象棋的一样，占启蒙那个位置
const goj = createGoJourney(primerCtx);
/** 围棋那一格现在是「启蒙」还是「游历」（startGame 时定的）。 */
let goWhich = "primer";
const goPr = () => (goWhich === "journey" ? goj : gop);
// 五子棋「残局」（docs/board-games/plan-done.md §9 R1）：同一套做法，题和判法是 solvers/gomoku.js；画用五子棋的棋盘
const gzp = createGomokuPuzzle({ ...primerCtx, view, floatAt: () => floatLocal() });
// 五子棋「游历」（docs/board-games/journey-design.md §4、plan-done.md §9 R2）：同一个位置（棋盘那一块 + 侧边栏那一页），地图、选卡、一关都在 journey-view.js
const gzj = createGomokuJourney({ ...primerCtx, view, floatAt: () => floatLocal() });
/** 五子棋那一格现在是「残局」还是「游历」（startGame 时定的）。 */
let gzWhich = "puzzle";
const gz = () => (gzWhich === "journey" ? gzj : gzp);
/** 现在这种棋的启蒙（象棋、围棋）；五子棋是「残局」或者「游历」。 */
const pp = () => (kind === "go" ? goPr() : kind === "gomoku" ? gz() : xqPr());
const hasPrimer = (k) => k === "xiangqi" || k === "go" || k === "gomoku";
/** 这种棋的「启蒙那一格」是哪个玩法：五子棋是残局（puzzle），象棋、围棋是启蒙（primer）。 */
const primerMode = (k) => (k === "gomoku" ? "puzzle" : "primer");
/** 开着启蒙（startGame 时定的）；第十课那一盘正在下（这时是 xq 在下）。 */
let primerShown = false;
let primerGame = false;
/** 第一次选象棋 / 围棋、没下过、没问过：她问「会下吗」（插件算的，primer 消息带来；每种棋一份）。 */
const primerNeed = { xiangqi: false, go: false };
/** 正在问（侧边栏「对局」页三个按钮）。 */
let primerAsking = false;
/** 新局笺（docs/board-games-ui.md 方案乙）：下着的时候从上沿「玩法 · 难度」打开的（改下一局）；没在下的时候它一直在，不用这个。 */
let sheetPinned = false;
/** 封着的局（docs/board-games-ui.md U2）：每种棋一份 { feed, lastSep, recordId, primerGame, turn }。那一局本身原样留在页面里（三种棋各自那一份）。 */
const sealed = { gomoku: null, go: null, xiangqi: null };
const primerOn = () => hasPrimer(kind) && primerShown && !primerGame;
/** 棋盘上下着的那一盘（换一手时是换一手的那一盘）。 */
const playNow = () => (kind === "go" ? goNow() : kind === "xiangqi" ? xqNow() : gmNow());
/** 棋盘那一块现在交给谁：启蒙、残局、游历时是那一页，不然是下着的那一盘。 */
const alt = () => (primerOn() ? pp() : playNow());
/** 记录里是哪种棋（旧存档里没写的都是五子棋）。 */
const gameOf = (rec) => rec?.meta?.game ?? "gomoku";

/** 换棋：页面上记一下（主题文件 go-theme.css 按 <html data-game> 换颜色），画布重读颜色。 */
function setKind(k) {
  if (kind === k) return;
  kind = k;
  document.documentElement.dataset.game = k;
}

/** 插件存的偏好（收没收起、哪一页、玩法、难度、棋风笔记进不进长期记忆）。 */
/** 「她和你」页（插件给的，没有数）。 */
let bondData = null;
/** 手卷上刚走到的那一段正在落款、盖印：{ stage, t0 }；重画时接着播，播完清掉。 */
let bondCeremony = null;
/** 落款、盖印一共多久（style.css 的 st-write、st-stamp、st-bleed）。 */
const CEREMONY_MS = 2400;
/**
 * 棋缘 Q3（docs/board-games/bond.md §3.4、§3.7、§3.8）：棋谱本的目录和她的提议（album）、正在看的那一页（albumAt：id，albumPage：插件给的）、
 * 导出的结果（id → 文件名 / false 没存成 / null 在存；整本是 "*"）、在写题记的那几页、刚收好的那一局；长期记忆、邀约的设置。
 */
let album = { list: [], counts: {}, offer: null };
let albumAt = null;
let albumPage = null;
const albumExported = new Map();
const albumInscribing = new Set();
let albumAdded = null;
let inviteView = null;
let prefs = {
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
let kind = "gomoku";
/** 上沿临时的一行（「这里没气，不能下」），过两秒半恢复。 */
let tip = null;
let talkLevel = "normal";
let left = null;
let modelAvailable = false;
/** 后台说了没有模型（left 那条的 available 是 false）。还没收到 left 时当作有（Cirra 里照旧）。 */
const noModel = () => leftKnown && !modelAvailable;
/** 插件报过能不能说话没有（没报之前不说「她现在只说台词」，免得一打开先闪一下）。 */
let leftKnown = false;
/** 快棋的表走一下：宽窗口改上沿那一格；窄窗口那一格只写「玩法」，改第二行。 */
function tickModeline() {
  if (card.dataset.layout === "narrow") render();
  else $("modeline").textContent = modeLine();
}
/** 五子棋「跟着你」：插件推来的下一局用哪一级 { rung, probe, guide }（gomoku-play.js 开局时要）。 */
let adaptPlan = null;
/** 象棋那一份（xiangqi-play.js 开局时要）。 */
let xqAdaptPlan = null;
/** 围棋 9 路「棋逢对手」：插件推来的下一局用哪一级（和象棋那份一样）。 */
let goAdaptPlan = null;
/** 设置页里「跟着你」那一点亮过了（老玩家，§4.6）。 */
let offerShown = false;
let paused = false;
/** 光标在窗口里的位置（桌面上才有；子一直拿在手上，见 floatLocal）。 */
let floatClient = null;
/**
 * 「本局」那张笺里看哪一页：
 * 下完之后右侧的对话展开，再切到复盘页。talk 对话（#p-game）· review 复盘（#p-review）。下着时只有对话。
 * 复盘时棋盘往左让出这张笺（layout），窄窗口笺只占下面一截。
 */
let panelView = "talk";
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
let feed = [];
let lastSep = 0;
let recordId = null;
/** 侧边栏「对局」页上面：这一局 / 以前的。 */
let sub = "live";
let records = { rows: [], total: 0 };
/** 正在看的以前的那一局（棋盘换成它的终局）。 */
let viewing = null;
/** 「看那一手」：看记录时棋盘停在第几步（围棋用；五子棋、象棋进复盘）；等着记录回来再跳的那一手（{ recordId, turn }）。 */
let seeAt = null;
let seeWant = null;
let localAsk = 0;
/** 正在复盘的那一局（见下面「复盘」）。 */
let review = null;
/** 复盘里「从这里接着下」接着下的：{ from, back（回去的复盘）, viewing, xq | go | gomoku: true }；五子棋还带 feed、lastSep（回去时摆回原来那一局的记录）。 */
let branch = null;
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
      const live = k === kind && playingNow();
      if (!live && !sealed[k]) continue;
      // 封着的（别的棋）各自的那一盘还在各自的模块里：照样冻
      const f = freezeOf(k);
      if (f) snaps[k] = f;
    }
    rehearsalStash = {
      kind,
      prefs: structuredClone(prefs),
      live: playingNow() ? kind : null,
      primer: primerOn(),
      snaps,
      sealed: { ...sealed },
      feed,
      lastSep,
      recordId,
      primerGame,
      movedAt: { ...movedAt },
      movedN: { ...movedN },
      chatOpen,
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
  for (const p of [xqp, xqj, gop, goj, gzp, gzj]) p.stop();
  dropReview();
  closeRecord();
  prefs = st.prefs;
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
    feed = st.feed;
    lastSep = st.lastSep;
    recordId = st.recordId;
  }
  applyKind(st.kind);
  endCard = st.endCard;
  endFresh = st.endFresh;
  chatOpen = st.chatOpen;
  panelView = "talk";
  rehearsalSeq = -1;
  // 播之前在启蒙、残局、游历里：回到那一页（进度在插件那边）
  if (st.primer) startGame();
  layout();
}
const QUIET_TYPES = new Set(["game-start", "move", "xq-move", "go-move", "ply", "xq-ply", "go-ply", "confirm", "xq-confirm", "go-confirm", "game-end", "snap", "seal", "unseal", "draw", "xq-draw", "go-score", "undo", "ask", "rung-used", "wager-said", "wager-welch", "wager-swap", "wager-skip", "wager-grip", "wager-line", "wager-nick", "wager-ink", "xq-illegal", "deep-result"]);
const send = (data) => {
  if (data?.type === "game-end" && (data.mode === "play" || data.mode === "guide")) {
    endFresh = { game: data.game, result: data.result, resigned: !!data.resigned };
    const t0 = startedAt[data.game];
    endCard = { ...data, ms: t0 ? Date.now() - t0 : null, at: new Date() };
  }
  if (data?.type === "game-start") {
    startedAt[data.game] = Date.now();
    if (endCard?.game === data.game) endCard = null;
  }
  if (rehearsing() && QUIET_TYPES.has(data?.type)) return;
  return cirra?.send(data);
};
/** 那种棋的那一盘（不管换一手）：封盘、摆回来、存一份时用。 */
const playOf = (k) => (k === "go" ? go : k === "xiangqi" ? xq : gm);

// ── 一局 ─────────────────────────────

/**
 * 开一局，再播开局的墨雾：对弈、指点开出来了才播（启蒙、残局、游历、她问「会下吗」、看记录、复盘、换一手不播）；
 * 摆局面（截图、页面测试的 __boardGamesSetup）不播。
 */
let riteQuiet = 0;
/** 这一次开局收了子（再来一局）：不播「请」，收子、摆子就是开场。 */
let relayed = false;
function startGame(by = "page") {
  relayed = false;
  const want = !riteQuiet && by !== "break";
  ritePending = want && motion() === "normal";
  let r;
  try {
    r = startGame_(by);
  } finally {
    ritePending = false;
  }
  if (want && !relayed && !primerOn() && !asking() && !viewing && !review && !branch && alt().started && !alt().over && !$("board").hidden) opening.play(() => flushSeat());
  else opening.finish();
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
  // 她在问「会下吗」：先答（「开始」、棋盘上回车、上沿「开始」都不跳过这一问）
  if (by === "page" && asking()) {
    render();
    return sheetFocus();
  }
  sheetPinned = false;
  // 下完收子：这种棋上一盘下完了，开新局前盘上的子先飞回各自的罐里；象棋不收，盘上的子直接滑回开局的位置、吃掉的从棋盒里出来（归位）
  // 先抄下盘上的子，新局摆好（这一轮同步代码跑完、棋罐换好颜色）以后再飞：每颗飞进那一色现在的罐里
  // 下完了会自动去复盘，在复盘这一局时点「再来一局」也收子（看以前的局时不收）
  if (by === "page" && !viewing && !branch && !primerOn() && kind === prefs.game) {
    const a = playOf(kind);
    const old = a?.started && a.over ? (a.boardCells?.() ?? []) : [];
    if (kind === "xiangqi" && old.some((v) => v)) {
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
  if (offerShown && !prefs.adaptSeen) {
    prefs.adaptSeen = true;
    savePrefs();
  }
  graduated = false;
  shiftOffer = null;
  gm.stop();
  dropReview();
  branch = null;
  gmBranch?.stop();
  gmBranch = null;
  xqBranch?.stop();
  xqBranch = null;
  goBranch?.stop();
  goBranch = null;
  hcOffer = null;
  closeRecord();
  if ((prefs.game === "go" || prefs.game === "xiangqi") && by !== "break") {
    // 围棋、象棋：别的棋封着的不动（它们自己停着），只开这一种
    (prefs.game === "go" ? xq : go).stop();
    setKind(prefs.game);
    // 象棋、围棋启蒙：开课表（不是一盘棋）
    primerGame = false;
    // 象棋的「游历」也占启蒙那个位置
    const xqJourney = prefs.game === "xiangqi" && prefs.mode === "journey" && !!xqj.data?.open;
    const goJourney = prefs.game === "go" && prefs.mode === "journey" && !!goj.data?.open;
    primerShown = hasPrimer(prefs.game) && (prefs.mode === primerMode(prefs.game) || xqJourney || goJourney);
    if (prefs.game === "xiangqi") {
      xqPr().stop();
      xqWhich = xqJourney ? "journey" : "primer";
    }
    if (prefs.game === "go") {
      goPr().stop();
      goWhich = goJourney ? "journey" : "primer";
    }
    if (primerShown) {
      xq.stop();
      go.stop();
      // 进启蒙、游历就停在那一页（以前课表时停在空的「对局」页）
      if (prefs.tab === "review" || prefs.tab === "game") prefs.tab = "primer";
    } else if (prefs.tab === "primer") prefs.tab = "game";
    alt().start(by);
    return;
  }
  go.stop();
  xq.stop();
  setKind("gomoku");
  // 五子棋「残局」（休息提醒开的也走这里，by = "break"）：不开一局，插件挑一道题；「游历」：插件推这一趟
  if (prefs.mode === "puzzle" || prefs.mode === "journey" || by === "break") {
    gm.shelve();
    primerGame = false;
    primerShown = true;
    if (prefs.tab === "review" || prefs.tab === "game") prefs.tab = "primer";
    gz().stop();
    gzWhich = prefs.mode === "journey" && by !== "break" ? "journey" : "puzzle";
    gz().start(by);
    render();
    return;
  }
  primerShown = false;
  gzp.stop();
  gzj.stop();
  gm.start(by);
}

/** 启蒙最后一课：和她下一盘指点局（象棋第十课她让双马；围棋第八课 9 路她让 4 子，docs/primer.md §3.1、§4.1）。下完上沿「回课表」。 */
function startPrimerGame() {
  primerGame = true;
  prefs.tab = "game";
  if (kind === "go") go.start("page", { primer: true });
  else xq.start("page", { primer: true });
  render();
}

function backToPrimer() {
  primerGame = false;
  xq.stop();
  go.stop();
  primerShown = true;
  prefs.tab = "primer";
  pp().start();
  render();
}

/** 第一次选象棋时她问「会下吗」：三个按钮各走到哪（docs/primer.md §7.3）。 */
function answerAsk(answer) {
  primerAsking = false;
  primerNeed[kind] = false;
  send({ type: "primer-ask", game: kind, answer });
  if (answer === "play") {
    if (prefs.mode === "primer") prefs.mode = "play";
    savePrefs();
    return startGame();
  }
  prefs.mode = "primer";
  prefs.tab = "primer";
  savePrefs();
  startGame();
  if (answer === "exam") pp().openExam("all");
  else pp().openLesson(0);
}

/** 她问一句（台词由插件说），侧边栏「对局」页露出三个按钮。 */
function askPrimer() {
  primerAsking = true;
  prefs.tab = "game";
  send({ type: "primer-asking", game: kind });
  render();
}

/** 正在问「会下吗」（答案在新局笺上）。 */
const asking = () => primerAsking && hasPrimer(kind) && kind !== "gomoku" && !playingNow();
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
  return viewing ? undefined : alt().takeBack?.();
}

/**
 * 不能反悔的事（认输、作废这一盘开新局）先问一句（以前是原地再点一下，手快双击就认输了）。
 * 一张小笺贴在上沿下面：她问的话、「做」和「不做」两个按钮，焦点在「不做」；Esc、点「不做」收起，焦点回到点开它的按钮。
 */
let confirmBack = null;
function confirmAsk({ say, yes, no, from, onYes, alt: other = null }) {
  const box = $("confirm");
  $("confirm-say").textContent = say;
  $("confirm-yes").textContent = yes;
  $("confirm-no").textContent = no;
  // 第三个按钮（新局那张的「求和」）
  $("confirm-alt").hidden = !other;
  $("confirm-alt").textContent = other?.text ?? "";
  box._alt = other?.onClick ?? null;
  box.hidden = false;
  confirmBack = from ?? null;
  box._yes = onYes;
  $("confirm-no").focus();
}
function confirmClose(back = true) {
  const box = $("confirm");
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
  if (viewing && !review) return closeRecord(true);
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

// ── 棋签、新局笺（docs/board-games-ui.md 方案乙，U1）─────────────────────────────

/** 正下着一局（换签前要问）：五子棋你下过子了；围棋、象棋（含启蒙第十课那一盘）下过子了。看记录、复盘、换一手不算。 */
function playingNow() {
  if (viewing || review || branch) return false;
  return alt().inProgress();
}

/** 棋盘那一块空着（这种棋还没开局，不在启蒙、残局、游历、记录、复盘里）：新局笺一直在。 */
function sheetIdle() {
  if (viewing || review || branch || primerOn()) return false;
  return !alt().started;
}
const sheetShown = () => sheetIdle() || (sheetPinned && !viewing && !review && !branch);

/** 换签时棋盘那一块淡出、换、淡入（减少动效时直接换）。 */
const fader = createFader({ el: $("wrap"), reduced: reducedMotion });

/** 点了签（或者 Alt+1/2/3）。stay：焦点留在签上（签上左右键换的时候），不然换完焦点到笺上的「开始」或者棋盘。 */
function pickKind(k, stay = false) {
  if (switchPlan({ from: prefs.game, to: k }) === "same") return;
  switchKind(k, stay);
}

/**
 * 换到 k（docs/board-games-ui.md U2）：正下着的这一局封盘（原样留着），k 有封着的局就接着那盘，没有就是新局笺。
 * 难度换成那种棋记的那一份；启蒙、残局、游历不带过去；第一次下那种棋她问「会下吗」。
 */
function switchKind(k, stay = false) {
  sheetPinned = false;
  const was = sealCurrent();
  prefs = withKind(prefs, k);
  if (prefs.mode !== "play" && prefs.mode !== "guide") prefs.mode = "play";
  savePrefs();
  render();
  fader.run(() => {
    applyKind(prefs.game);
    if (was) showSealTip(was);
    render();
    if (!sealed[kind] && !playingNow() && hasPrimer(kind) && primerNeed[kind] && !primerAsking) askPrimer();
    if (stay) return;
    if (sheetShown()) sheetFocus();
    else $("board").focus({ preventScroll: true });
  });
}

/**
 * 封盘：这一局下着就原样留着——她不再想、分析停、快棋的表停；侧边栏这一局的话、记录 id 跟着收起来。
 * 返回 { kind, turn }（上沿那一行提示用），没在下返回 null。插件那边也收起这一局（seal：不再算、关窗了也留着）。
 */
function sealCurrent() {
  if (!playingNow()) return null;
  const k = kind;
  const turn = alt().moves;
  alt().sealGame();
  sealed[k] = { feed, lastSep, recordId, primerGame, turn };
  const snap = freezeOf(k);
  send({ type: "seal", game: k, snap: snap ? { ...snap, feed: feed.slice(-40), recordId, primerGame, movedAt: movedAt[k] ?? Date.now() } : null });
  lastSnap = "";
  return { kind: k, turn };
}

/** 切回封着的那一局：原样接着下（轮到她就接着想，快棋的表接着走）。 */
function unsealKind(k) {
  const s = sealed[k];
  if (!s) return false;
  sealed[k] = null;
  feed = s.feed ?? [];
  lastSep = s.lastSep ?? 0;
  recordId = s.recordId ?? null;
  primerGame = !!s.primerGame;
  send({ type: "unseal", game: k });
  playOf(k).unsealGame(paused);
  return true;
}

/** 棋盘那一块换成 k 这种棋：有封着的局就接着那盘；没有就是还没开局（新局笺）。别的棋封着的不动。 */
function applyKind(k) {
  if (branch) backToReview(false);
  dropReview();
  if (viewing) {
    viewing = null;
    seeAt = null;
    send({ type: "view", live: true });
  }
  for (const p of [xqp, xqj, gop, goj, gzp, gzj]) p.stop();
  primerShown = false;
  primerGame = false;
  primerAsking = false;
  if (prefs.tab === "primer") prefs.tab = "game";
  // 画布是几种棋共用的：别的棋没跑完的动画（落子、提子）停下，不然会盖掉这一种（五子棋还收起悬停、光标、拦着的那颗）
  gm.halt();
  go.halt();
  xq.halt();
  setKind(k);
  if (unsealKind(k)) return;
  // 没有封着的：这种棋回到还没开局；侧边栏「这一局」空着
  playOf(k).idle();
  feed = [];
  lastSep = 0;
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
  const idleHere = !viewing && !review && !primerOn() && !playingNow() && (!alt().started || alt().over);
  for (const k of ["gomoku", "go", "xiangqi"]) {
    const s = list?.[k];
    if (!s || typeof s !== "object" || sealed[k] || (kind === k && playingNow())) continue;
    playOf(k).thaw(s);
    const turn = Array.isArray(s.moves) ? s.moves.length : 0;
    sealed[k] = { feed: Array.isArray(s.feed) ? s.feed : [{ kind: "mv", text: `封盘 · 接着第 ${turn} 手` }], lastSep: 0, recordId: typeof s.recordId === "string" ? s.recordId : null, primerGame: !!s.primerGame, turn };
    // 最后一手是什么时候（以前存的没有：当作封盘的时候，插件那边不给，就当现在）
    if (typeof s.movedAt === "number") {
      movedAt[k] = s.movedAt;
      movedN[k] = turn;
    }
  }
  if (sealed[kind] && idleHere) {
    fader.run(() => {
      applyKind(kind);
      render();
    });
  }
  render();
}

/** 下着的这一局隔一手报一次它的样子（插件存着，关窗时封起来）；没变不报。 */
let lastSnap = "";
function sendSnap() {
  if (!playingNow()) return;
  const n = alt().moves;
  const key = `${kind}:${n}`;
  if (key === lastSnap) return;
  lastSnap = key;
  const snap = freezeOf(kind);
  if (snap) send({ type: "snap", game: kind, snap: { ...snap, feed: feed.slice(-40), recordId, primerGame, movedAt: movedAt[kind] ?? Date.now() } });
}

/** 启蒙、残局、游历里棋盘那一块现在是哪一种（笺上挑的还是它就只是收起，挑了别的才是「开始」）。 */
function sideNow() {
  if (!sideMode()) return null;
  if (kind === "gomoku") return gzWhich;
  return (kind === "xiangqi" ? xqWhich : goWhich) === "journey" ? "journey" : "primer";
}
/** 笺上的主按钮是「收起」（下着一盘，或者在启蒙、残局、游历里没挑别的玩法）还是「开始」。 */
const sheetCloses = () => playingNow() || (sideMode() && prefs.mode === sideNow());

/** 赌注「执后手」定了下一盘谁先（"you" / "her"，盖过执子），没有是 null。和三种棋开局时判的一样（让子局不算）。 */
function wagerFirst() {
  const hc = kind === "go" ? Number(prefs.goHandicap) >= 2 : kind === "xiangqi" ? (prefs.xqHandicap ?? "none") !== "none" : false;
  return firstBy(prefs.mode, hc);
}

/**
 * 新局笺「执子」那一行：随机 · 执先走的 · 执后走的，按棋种记（prefs.sides）。启蒙、残局、游历没有这一行；
 * 围棋让子局照让子（受让的执黑）、象棋让先照谁让谁，这一行点不了、底下一句说为什么。
 */
function renderSides() {
  const row = $("sheet-side");
  const pm = prefs.mode;
  row.hidden = asking() || !sheetRows(kind, modeShown()).side;
  if (row.hidden) return;
  const fixed = kind === "go" && Number(prefs.goHandicap) >= 2 ? "让子局：受让的一方执黑先下。" : kind === "xiangqi" && pm !== "jieqi" && prefs.xqHandicap === "first" ? "让先：受让的一方执黑先走。" : "";
  const first = wagerFirst();
  const cur = sideOf(prefs, kind);
  for (const b of row.querySelectorAll("[data-side]")) {
    b.textContent = SIDE_NAME[kind][b.dataset.side];
    setRadio(b, b.dataset.side === cur);
    b.disabled = !!fixed;
  }
  $("side-note").textContent = fixed || (first ? `赌注：这一盘${first === "you" ? "你" : "她"}先${kind === "xiangqi" ? "走" : "下"}。` : "");
}
for (const b of document.querySelectorAll("[data-side]"))
  b.addEventListener("click", () => {
    prefs = withSide(prefs, kind, b.dataset.side);
    savePrefs();
    render();
  });
/**
 * 新局笺「指点」那一行：对弈里一个开关，和难度各管各的（难度管她下多强，指点管她帮不帮你）。
 * 只在对弈里有（启蒙、残局、游历、揭棋没有）；开着的那一局照指点局记。
 */
function renderCoach() {
  const row = $("sheet-coach");
  row.hidden = asking() || !sheetRows(kind, modeShown()).coach;
  if (row.hidden) return;
  // 内部照旧是玩法 guide（指点局）：开着 = prefs.mode "guide"，关着 = "play"
  const on = prefs.mode === "guide";
  for (const b of row.querySelectorAll("[data-coach]")) setRadio(b, (b.dataset.coach === "on") === on);
  $("coach-note").textContent = on ? "要提示、问为什么都行，下坏了她拦一下。指点局不算成绩。" : "";
}
for (const b of document.querySelectorAll("[data-coach]"))
  b.addEventListener("click", () => {
    prefs.mode = b.dataset.coach === "on" ? "guide" : "play";
    savePrefs();
    render();
  });

/**
 * 下着一盘时开新局：
 * 新局页的主按钮是「开新局」。这一盘最后一手（谁下的都算）离现在 STALE_MS 以上：直接重开，那一盘作废（不算输、不进记录）；
 * 不到：先问一句「现在开新局算你认输」（认输，开新局 · 接着下），认输照常收尾，接着开新的。
 * 最后一手的时间：这次开着窗时自己记（trackMove）；关了窗再开、Cirra 重开的，照封盘时存进去的 movedAt。
 */
const STALE_MS = 30 * 60 * 1000;
const movedAt = {};
const movedN = {};
function trackMove() {
  if (viewing || review || branch) return;
  const n = alt().moves ?? 0;
  if (movedN[kind] === n) return;
  movedN[kind] = n;
  movedAt[kind] = Date.now();
}
/** 正下着的这一盘隔了很久（能直接重开）。 */
const staleGame = () => mustSettle() && Date.now() - (movedAt[kind] ?? Date.now()) >= STALE_MS;
function newOverPlaying() {
  sheetPinned = false;
  if (menuOpen || menuPage) closeMenu();
  else render();
  if (staleGame()) {
    startGame();
    boardAfterStart();
    return;
  }
  confirmAsk({
    say: "这一局还没下完，现在另开一局算你认负。",
    yes: "认负，另开一局",
    no: "接着下",
    from: $("act3"),
    onYes: () => {
      resignNow();
      startGame();
      boardAfterStart();
    },
  });
}

/**
 * 开了一局以后：Esc 菜单、蒙层都收起，回到棋桌；
 * 焦点到棋盘（启蒙的课表那一块是 #primer-list）。菜单收起本来就是直接藏（hidden），动效「少」「关」一样。
 */
function boardAfterStart() {
  if (menuOpen || menuPage) {
    menuOpen = false;
    menuPage = null;
  }
  sheetPinned = false;
  render();
  if (asking()) return;
  const list = $("primer-list");
  (list && !list.hidden && list.getClientRects().length ? list : $("board")).focus({ preventScroll: true });
}

/** 新局笺上的「开始」：下着的时候（从上沿打开的）是收起；下着对弈、指点时是「开新局」（newOverPlaying）。 */
function sheetGo() {
  if (mustSettle()) return newOverPlaying();
  if (sheetCloses()) {
    sheetPinned = false;
    render();
    sheetBack();
    return;
  }
  startGame();
  boardAfterStart();
  // 以前每天第一盘盘中浮一枚「请」（greetToday）；现在每开一局整窗墨雾里都有「请」（startGame 里播）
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

/** 上沿「玩法 · 难度」、启蒙残局游历里的「换玩法」：打开 / 收起新局笺。 */
function toggleSheet() {
  if (viewing || review || branch) return;
  if (sheetIdle()) return $("sheet-go").focus();
  sheetPinned = !sheetPinned;
  render();
  // 启蒙、残局、游历里打开：焦点在现在这个玩法上（宽窗口新局页上没有玩法那一行，是菜单顶上那一枚）
  const curMode = () => [...document.querySelectorAll('#sheet [data-mode][aria-checked="true"]:not([hidden]), #menu [data-mm].on')].find((x) => x.offsetParent);
  if (sheetPinned) ((primerOn() ? curMode() : null) ?? $("sheet-go")).focus();
  else sheetBack();
}

/** 笺收起以后焦点回哪：启蒙、残局、游历里回「换玩法」，别的回棋盘。 */
function sheetBack() {
  if (primerOn() && !$("swap").hidden) $("swap").focus();
  else $("board").focus();
}

/** 现在棋盘那一块是游历吗（是的话回那一页，不是 null）。 */
const journeyNow = () => {
  if (!primerOn()) return null;
  const which = kind === "gomoku" ? gzWhich : kind === "go" ? goWhich : xqWhich;
  return which === "journey" ? pp() : null;
};
/**
 * 游历的天气（docs/board-games/gufeng-refs.md §5）：在游历里、看得见棋盘（没开菜单、没点进棋录设置那些页）时，光跟这一层的天；
 * 出了游历（回对弈、看棋录、回菜单）回到实际的。光照层自己比较，一样就不动；变了 2 秒淡变。和她说话、游历那一页照旧算在游历里。
 */
function syncJourneySky() {
  const j = journeyNow();
  const seen = !menuOpen && (!menuPage || menuPage === "primer" || PANEL_PAGES.includes(menuPage));
  lighting.journey(j && sideMode() && seen ? skyOfRun(j.data?.active) : null);
}

/** 在启蒙、残局、游历里（棋盘那一块是它们的，没有「开始」）：上沿一直有「换玩法」，笺上的主按钮是「收起」。 */
const sideMode = () => !viewing && !review && !branch && primerOn();

/**
 * Esc 菜单：整窗一层蒙层，左边一列；点进去的页是侧边栏原来那几页（#side 挪到蒙层右边）。
 *   menuOpen：菜单开着；menuPage：点进去的那一页（talk 和她说话 · review 复盘 · old 棋录 · bond 棋缘 · settings 设置 · primer 启蒙 / 残局 / 游历 · debug 调试）；
 *   新局笺开着（sheetShown）就是「新局」那一页（开局前一直是）。和她说话、复盘要看着棋盘：不糊，菜单那一列收起来。
 *   Esc 一层层退：页 → 菜单 → 棋桌；什么都没开时 Esc 开菜单。
 */
let menuOpen = false;
let menuPage = null;
const PANEL_PAGES = ["talk", "review"];
/** 现在是哪一页（新局笺开着就是 new）。 */
const pageNow = () => menuPage ?? (sheetShown() ? "new" : null);
/** 点进去的页（#side）露着：有一页、又不是新局那一页（新局是 #sheet）。 */
const sidePageShown = () => !!pageNow() && pageNow() !== "new";
function openMenu() {
  menuOpen = true;
  render();
  focusMenu();
}
function focusMenu() {
  const first = [...document.querySelectorAll("#menu .menu-items button")].find((b) => !b.hidden && b.offsetParent);
  (document.querySelector('#menu .menu-items button[aria-current="page"]') ?? first)?.focus();
}
function closeMenu() {
  const relayout = PANEL_PAGES.includes(menuPage);
  menuOpen = false;
  menuPage = null;
  if (sheetPinned && !sheetIdle()) sheetPinned = false;
  if (relayout) layout();
  else render();
  $("menubtn").focus();
}
/** 点进去：p 见上面。 */
function openPage(p) {
  // 「和她说话」那一页并进了右边那张「这一局」：别处要开它的，收起菜单、拉开那张笺
  if (p === "talk") {
    if (menuOpen || menuPage) closeMenu();
    // 复盘着（笺里是复盘那一页）：换回对话那一页
    if (review) return showPanel("talk");
    return toggleChat(true);
  }
  // 复盘也在那张笺里
  if (p === "review") {
    if (menuOpen || menuPage) closeMenu();
    return showPanel("review");
  }
  menuOpen = true;
  if (p === "new") {
    menuPage = null;
    // 一局下完在复盘（自动进）、看着以前的局、换一手时，toggleSheet 不理，点「新局」什么都不出、菜单干开着：
    // 先回到这一局（不复盘了），再开新局页
    if (branch) backToReview(false);
    if (viewing) closeRecord(true);
    if (review) dropReview();
    if (!sheetShown()) toggleSheet();
    else render();
    return;
  }
  if (sheetPinned && !sheetIdle()) sheetPinned = false;
  const relayout = PANEL_PAGES.includes(p) || PANEL_PAGES.includes(menuPage);
  menuPage = p;
  if (p === "talk" || p === "old" || p === "review") document.querySelector(`#p-game .sub2 [data-sub="${p === "talk" ? "live" : p}"]`)?.click();
  else {
    prefs.tab = p;
    savePrefs();
  }
  if (relayout) layout();
  else render();
  // 焦点进那一页：第一个能点的（和她说话：输入框）
  const side = $("side");
  const into = p === "talk" && !noModel() ? $("ask") : side.querySelector(".page:not([hidden]) :is(button, input, select, [tabindex='0']):not([hidden]):not(:disabled)");
  into?.focus();
}
/** 退一层：页 → 菜单（和她说话、复盘直接回棋桌）；菜单 → 棋桌。回 true 表示接住了。 */
function menuBack() {
  if (menuPage) {
    const panel = PANEL_PAGES.includes(menuPage);
    if (menuPage === "review" && review) exitReview();
    menuPage = null;
    if (panel || !menuOpen) return closeMenu(), true;
    render();
    focusMenu();
    return true;
  }
  if (pageNow() === "new") {
    if (sheetIdle()) return false;
    sheetPinned = false;
    render();
    if (menuOpen) focusMenu();
    else sheetBack();
    return true;
  }
  if (menuOpen) {
    closeMenu();
    return true;
  }
  return false;
}
/** 别处直接翻到侧边栏某一页（prefs.tab、sub 已经设好）：现在就是开菜单里那一页（复盘、棋谱本、调试那几处）。 */
function showTabPage() {
  const t = prefs.tab;
  // 对局那一格（她的话、题跋笺……）在右边那张「这一局」里，不在菜单
  if (t === "game" && sub !== "old") {
    menuPage = null;
    menuOpen = false;
    chatOpen = true;
    return;
  }
  menuPage = t === "game" ? "old" : t;
  menuOpen = true;
}

/** 菜单里启蒙那一项的名字：五子棋叫「残局」（游历时叫「游历」），象棋、围棋叫「启蒙」。 */
function primerName() {
  if (kind === "gomoku") return gzWhich === "journey" ? "游历" : "残局";
  return (kind === "xiangqi" && xqWhich === "journey") || (kind === "go" && goWhich === "journey") ? "游历" : "启蒙";
}

/** render() 里叫：蒙层、菜单、点进去的页、菜单里的勾。 */
function renderMenu() {
  // 调试关掉时停在调试那一页：回到设置（同侧边栏以前的做法）
  if (menuPage === "debug" && !Q2.access.debug) menuPage = "settings";
  if (menuPage === "primer" && !primerOn()) menuPage = "talk";
  // 棋缘藏着（没有模型）：那一页只用来看棋谱本的一页；没在看就回棋录
  if (menuPage === "bond" && bondHidden() && !albumAt) {
    menuPage = "old";
    sub = "old";
  }
  const pg = pageNow();
  const narrow = card.dataset.layout === "narrow";
  const show = menuOpen || !!pg;
  if (pg) card.dataset.page = pg;
  else delete card.dataset.page;
  card.toggleAttribute("data-menu", show);
  $("veil").hidden = !show;
  $("menu").hidden = !show;
  $("menubtn").setAttribute("aria-expanded", String(show));
  $("side").inert = !sidePageShown();
  // 窄窗口整屏那一页：左上「‹ 菜单」（开局前的新局笺那一页回不去，不放；左上那一簇照旧能换棋）
  const back = narrow && !!pg && !PANEL_PAGES.includes(pg) && !(pg === "new" && sheetIdle());
  card.toggleAttribute("data-back", back);
  $("menuback").hidden = !(back || (narrow && PANEL_PAGES.includes(pg)));
  const names = { new: "新局", talk: "和她说话", review: "复盘", old: "棋录", bond: bondHidden() ? "棋谱本" : "棋缘", ai: "对手", settings: "设置", primer: primerName(), debug: "调试" };
  $("menuback-name").textContent = pg ? names[pg] ?? "" : "";
  for (const b of document.querySelectorAll("#menu [data-mk]")) {
    const on = b.dataset.mk === kind;
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", String(on));
  }
  // 玩法：这种棋有的几种（同新局笺）；现在的那个一笔朱墨
  const box = document.querySelector("#menu .menu-modes");
  const jOpen = kind === "xiangqi" ? !!xqj.data?.open : kind === "gomoku" ? !!gzj.data?.open : !!goj.data?.open;
  const modes = sheetModes(kind, { journeyOpen: jOpen, jieqi: canUse("jieqi") });
  // 指点是对弈里的开关，指点局亮「对弈」
  const cur = prefs.mode === "guide" ? "play" : prefs.mode;
  if (box.dataset.k !== `${kind}|${modes.join(",")}|${cur}`) {
    box.dataset.k = `${kind}|${modes.join(",")}|${cur}`;
    box.replaceChildren(
      ...modes.map((m) => {
        const b = document.createElement("button");
        b.type = "button";
        b.dataset.mm = m;
        b.textContent = MODE_NAME[m] ?? m;
        b.classList.toggle("on", m === cur);
        b.setAttribute("aria-pressed", String(m === cur));
        b.title = MODE_SAY[m] ?? "";
        return b;
      }),
    );
  }
  const started_ = !!alt().started;
  for (const b of document.querySelectorAll("#menu [data-go]")) {
    const g = b.dataset.go;
    if (g === "back") b.hidden = sheetIdle();
    // 下完了（或看着以前的局）才有复盘，下着时没有这一项
    if (g === "review") b.hidden = !review && !reviewable();
    if (g === "primer") b.hidden = !primerOn();
    if (g === "debug") b.hidden = !Q2.access.debug;
    if (g === "bond") b.hidden = bondHidden();
    if (pg && g === pg) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  }
  $("menu-primer-name").textContent = primerName();
  // 这一局下完了（或在复盘、看以前的局）：没有可以接着下的，第一项写「棋桌」（同菜单底下「Esc 回到棋桌」）
  $("menu-back-name").textContent = alt().started && !alt().over && !review && !viewing ? "续弈" : "棋桌";
  // 「新局」后面写下一局开的是什么（以前照抄上沿那一行，玩法换成残局、游历，这里还写「对弈 · 棋逢对手」；复盘时写成「左右键一步步走」）
  const nextMode = modeShown();
  $("menu-new-sub").textContent = nextMode === "play" || nextMode === "guide" ? playNow().modeLine() : MODE_NAME[nextMode];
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
  const list = m.querySelector(".menu-items");
  const items = [...m.querySelectorAll("button")].filter((b) => !b.hidden).length;
  const key = `${innerWidth}x${innerHeight}|${card.dataset.layout}|${document.documentElement.dataset.text ?? ""}|${items}|${card.dataset.page ?? ""}|${m.querySelector(".menu-modes").dataset.k}`;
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
  markMenuScroll();
}
/** 下面那一列滚得动的那一头渐隐（没有滚动条，靠这个看出来还有）。 */
function markMenuScroll() {
  const list = $("menu").querySelector(".menu-items");
  list.toggleAttribute("data-more-below", list.scrollHeight - list.clientHeight - list.scrollTop > 4);
  list.toggleAttribute("data-more-above", list.scrollTop > 4);
}
$("menu").querySelector(".menu-items").addEventListener("scroll", markMenuScroll);
// 拖窗口时菜单开着：马上再收一次（不等 layout）
window.addEventListener("resize", () => fitMenu());
$("menubtn").addEventListener("click", () => (menuOpen || pageNow() ? (pageNow() === "new" && sheetIdle() ? null : closeMenu()) : openMenu()));
$("menuback").addEventListener("click", () => menuBack());
$("veil").addEventListener("click", () => {
  if (sheetIdle()) return;
  closeMenu();
});
$("menu").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.mk) {
    pickKind(b.dataset.mk);
    return render();
  }
  if (b.dataset.mm) {
    // 她正问「会下吗」时在菜单里点「启蒙」：就是答「不会，你教我」（以前点了没反应，笺上还在问）
    if (asking() && b.dataset.mm === "primer") return answerAsk("teach");
    // 玩法：打开新局笺、挑上这一种（下着的时候改的是下一局）。别的页（棋录……）开着时换到新局这一页，不叠着
    menuPage = null;
    if (!sheetShown()) toggleSheet();
    document.querySelector(`#sheet [data-mode="${b.dataset.mm}"]`)?.click();
    return render();
  }
  const g = b.dataset.go;
  if (g === "back") return closeMenu();
  if (g) openPage(g);
});
// 上下键在菜单里挪（只挪看得见的按钮）
$("menu").addEventListener("keydown", (e) => {
  // 换棋那三枚（菜单开着时左上的棋签藏起来了，键盘在这里左右换，同左上棋签）
  const mk = e.target.closest?.("[data-mk]");
  if (mk && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
    e.preventDefault();
    const list = [...$("menu").querySelectorAll("[data-mk]")];
    const k = (list.findIndex((x) => x.dataset.mk === prefs.game) + (e.key === "ArrowRight" ? 1 : list.length - 1)) % list.length;
    pickKind(list[k].dataset.mk, true);
    render();
    list[k].focus();
    return;
  }
  if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
  const list = [...$("menu").querySelectorAll("button")].filter((b) => !b.hidden && b.offsetParent);
  const i = list.indexOf(document.activeElement);
  const j = (i + (e.key === "ArrowDown" ? 1 : -1) + list.length) % list.length;
  list[j]?.focus();
  e.preventDefault();
});


/**
 * 整窗一张棋桌第二步：她最新那一句、对话记录都在桌上。
 *   #herline：宽、中窗口竖写在棋盘右边（纸签外面那一条），上面一枚神色小印（moodOf），下面跟她的提议（placeOffers 挂进来）；
 *     窄窗口右边没地方，那一句照旧在棋盘下面（#oneline，浮在那一抹墨上）。
 *   #chat：棋盘下面一抹淡墨，平常空着写「▴ 对话记录」；点了往上展开最近几句（越早越淡）、「和她说…」（#askbox 挪进来）；Esc 收起。
 *   菜单「和她说话」那一页照旧是整页（#askbox 回到那一页）。
 */
let chatOpen = false;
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
  for (const a of el.getAnimations()) a.cancel();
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
function renderHerline() {
  const box = $("herline");
  const narrow = card.dataset.layout === "narrow";
  const her = herNow();
  const offer = OFFERS.some((id) => !$(id).hidden);
  box.hidden = narrow || (!her?.text && !her?.thinking && !offer) || !!pageNow() || deskOn;
  if (box.hidden) return;
  const say = $("herline-say");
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
  // 神色只在五子棋下着时出（这样；moodOf 三种棋都会算）
  const m = (alt() === gmNow() ? moodOf() : null) ?? null;
  $("herline-mood").textContent = m?.ch ?? "";
  $("herline-mood").hidden = !m;
  $("herline-mood").title = m?.say ?? "";
}
/**
 * 竖着那一句放不下一列时：
 * 先缩字，缩到 HERLINE_MIN（矮窗口 HERLINE_MIN_LOW）还放不下就折成两列（往左排），两列也放不下就在第二列末尾截断、补「…」，
 * 点那一句拉开右边「本局」看全句（读屏照旧念整句）。以前一直缩到 13 像素、一列写完，长句小得看不清。
 */
const HERLINE_MIN = 24;
const HERLINE_MIN_LOW = 20;
// 截断前那一句原来的节点：截断以后再排一次（按钮换一套的动画播完、窗口改大小）先放回原句再量，不拿截过的那半句当整句。
// 只在里面还是截断时放的那两段才放回（renderHerline 换了一句就不是）
const herlineWhole = new WeakMap();
function fitHerline(say, avail, minFs) {
  const was = herlineWhole.get(say);
  if (was && say.childNodes.length === was.cut.length && was.cut.every((n, i) => say.childNodes[i] === n)) say.replaceChildren(...was.whole);
  herlineWhole.delete(say);
  say.style.fontSize = "";
  say.style.height = "";
  say.classList.remove("cut");
  say.removeAttribute("tabindex");
  say.title = "";
  const full = say.textContent ?? "";
  if (!full.trim()) return;
  const base = parseFloat(getComputedStyle(say).fontSize) || 28;
  // 定住一列的高（竖写的行长），字多了自己往左折；量一共几列
  say.style.height = `${Math.round(avail)}px`;
  const cols = () => Math.round(say.scrollWidth / (parseFloat(getComputedStyle(say).lineHeight) || 1));
  const at = (fs) => {
    say.style.fontSize = `${fs}px`;
    return cols();
  };
  say.style.fontSize = "";
  if (cols() <= 1) {
    say.style.height = "";
    return;
  }
  // 一列放得下的最大字号（不小于下限）
  let lo = minFs;
  let hi = Math.floor(base);
  if (at(lo) <= 1) {
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (at(mid) <= 1) lo = mid;
      else hi = mid - 1;
    }
    at(lo);
    say.style.height = "";
    return;
  }
  // 下限的字号折成两列
  if (at(minFs) <= 2) return;
  // 两列也放不下：截断，最后补「…」；整句另给读屏
  const whole = [...say.childNodes];
  const chars = [...full];
  let k0 = 1;
  let k1 = chars.length - 1;
  const fits = (k) => {
    say.textContent = chars.slice(0, k).join("") + "…";
    return cols() <= 2;
  };
  while (k0 < k1) {
    const mid = Math.ceil((k0 + k1) / 2);
    if (fits(mid)) k0 = mid;
    else k1 = mid - 1;
  }
  const shown = document.createElement("span");
  shown.setAttribute("aria-hidden", "true");
  shown.textContent = chars.slice(0, k0).join("").replace(/[，、；：,;:\s]+$/, "") + "…";
  const sr = document.createElement("span");
  sr.className = "herline-full";
  sr.textContent = full;
  say.replaceChildren(shown, sr);
  herlineWhole.set(say, { whole, cut: [shown, sr] });
  say.classList.add("cut");
  say.tabIndex = 0;
  say.title = "全句在「本局」（点开）";
}
// 截断了的那一句：点了、回车拉开右边「本局」（对话里有整句）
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
  if (!show && chatOpen) chatOpen = false;
  chat.classList.toggle("open", chatOpen);
  // 窄窗口：笺开着时棋盘缩到上面、笺在下面（layout 里的 lowPaper），开、收了要重排
  if (card.dataset.layout === "narrow" && (chatOpen && show) !== rvWas) queueMicrotask(layout);
  $("chat-toggle").setAttribute("aria-expanded", String(chatOpen));
  // 右沿那一条竖写的「这一局」一直是这三个字（开着时挪到笺的左沿，再点收回）
  $("chat-toggle").setAttribute("aria-label", chatOpen ? "收起本局" : "本局");
  $("chat-toggle").title = chatOpen ? "收起（Esc）" : "本局：对话、记谱、题跋";
  $("chat-panel").inert = !chatOpen;
  // 「这一局」那一页（#p-game）：开着时挪进笺里（一直看得见），收起时回侧边栏（菜单「棋录」那一页也是它）
  // 复盘那一页（#p-review）也在笺里，和对话两页叠着，panelView 定看哪一页
  const pg = $("p-game");
  const rp = $("p-review");
  const body = $("chat-body");
  if (chatOpen && pg.parentNode !== body) body.append(pg);
  if (chatOpen && rp.parentNode !== body) body.append(rp);
  if (!chatOpen && pg.parentNode !== $("side")) $("side").insertBefore(pg, $("p-primer"));
  if (!chatOpen && rp.parentNode !== $("side")) $("side").insertBefore(rp, $("p-primer"));
  const rv = chatOpen && panelView === "review" && !!review;
  if (chatOpen) {
    pg.hidden = false;
    // 下着时（没得复盘）复盘那一页藏着：不画、也不在每次重画时算这一局的势（renderReview 看 hidden）
    rp.hidden = !review && !reviewable();
    pg.inert = rv;
    rp.inert = !rv;
  } else {
    pg.inert = false;
    rp.inert = false;
  }
  chat.classList.toggle("rv", rv);
  renderChatHead(rv);
}
/**
 * 笺头：下着、没得复盘时只写「本局」；下完了、看着以前的局时能在对话和复盘之间换。做法：复盘是压在对话上面的另一张笺，
 * 复盘页笺头「‹ 对话 复盘」，对话页笺头「本局」右边挂「复盘 ›」（另一种「甲」是笺头「对话 · 复盘」两个字、内容左右滑）。
 */
function renderChatHead(rv) {
  const head = $("chat-head");
  const can = rv || !!review || !!reviewable();
  const key = `${can}|${rv}`;
  if (head.dataset.key === key) return;
  head.dataset.key = key;
  head.textContent = "";
  head.classList.toggle("can", can);
  if (!can) {
    head.setAttribute("aria-hidden", "true");
    head.removeAttribute("role");
    head.removeAttribute("aria-label");
    head.textContent = "本局";
    return;
  }
  head.removeAttribute("aria-hidden");
  head.removeAttribute("role");
  head.removeAttribute("aria-label");
  const btn = (text, view, cls = "") => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `ch-go ${cls}`.trim();
    b.dataset.view = view;
    b.innerHTML = text;
    b.addEventListener("click", () => showPanel(view));
    return b;
  };
  const t = document.createElement("span");
  t.className = "ch-title";
  if (rv) {
    t.textContent = "复盘";
    head.append(btn('<b aria-hidden="true">‹</b> 对话', "talk", "back"), t);
  } else {
    t.textContent = "本局";
    head.append(t, btn('复盘 <b aria-hidden="true">›</b>', "review", "fwd"));
  }
}
/**
 * 笺里换到对话或复盘。复盘：没在复盘就进（这一局下完了、或看着以前的局）；对话：不复盘了——
 * 看着以前的局时回到这一局（棋盘回到正下着 / 刚下完的样子）。
 */
function showPanel(view) {
  if (view === "review") {
    if (review) {
      panelView = "review";
      chatOpen = true;
      render();
      queueMicrotask(layout);
      return;
    }
    return enterReview();
  }
  if (branch) backToReview(false);
  if (viewing) closeRecord(true);
  else exitReview();
  // 对话那一页一定是这一局（不是棋录那一格、不停在以前的哪一手）
  sub = "live";
  seeAt = null;
  if (prefs.tab === "review") prefs.tab = "game";
  panelView = "talk";
  render();
  queueMicrotask(layout);
}
/**
 * 一局下完、大字和印播完（renderAgain 里 done 了）：右边那张笺拉开（对话），停一下再换到复盘。
 * 动效「少」「关」：直接是复盘。去看别的、正开着菜单 / 新局笺时不去；等的时候开了新局（gen 变了）也不去。
 */
function autoReview() {
  if (review || viewing || branch || primerOn() || primerGame || menuOpen || pageNow() || !reviewable()) return;
  if (motion() !== "normal") return enterReview();
  // 大字和印播完以后先停一会儿，让人看清棋盘上的印、落款，再拉开笺
  const seq = startSeq;
  const still = () => seq === startSeq && !review && !viewing && !branch && !menuOpen && !pageNow() && !!reviewable();
  setTimeout(() => {
    if (!still()) return;
    if (chatOpen) return enterReview();
    chatOpen = true;
    panelView = "talk";
    render();
    setTimeout(() => {
      if (still() && chatOpen) enterReview();
    }, AUTO_REVIEW_MS);
  }, AUTO_REVIEW_WAIT);
}
/** 开 / 收右边那张「这一局」（菜单「和她说话」那一页并进来了）。开时看的是对话那一格（不是棋录）。 */
function toggleChat(open = !chatOpen) {
  chatOpen = open;
  // 复盘着（复盘在这张笺里）：收起、再拉开都照旧是复盘那一页，棋盘跟着让出 / 回来
  if (open && sub !== "live" && !review) document.querySelector('#p-game .sub2 [data-sub="live"]')?.click();
  if (review) queueMicrotask(layout);
  render();
  // 笺里的对话从最新那一句看起
  if (chatOpen) $("feed").scrollTop = $("feed").scrollHeight;
  // preventScroll：笺刚开始滑进来时还在窗口外面，聚焦会把整张桌子（溢出藏起来的那一层）卷过去
  // 没有模型时没有输入框：焦点留在「本局」那个按钮上
  if (chatOpen && !noModel()) $("ask").focus({ preventScroll: true });
  else if (!chatOpen) $("chat-toggle").focus({ preventScroll: true });
}
$("chat-toggle").addEventListener("click", () => toggleChat());

function renderKinds() {
  for (const b of document.querySelectorAll("#kinds [data-k]")) {
    const on = b.dataset.k === prefs.game;
    b.classList.toggle("on", on);
    b.setAttribute("aria-selected", String(on));
    b.tabIndex = on ? 0 : -1;
  }
  // 封着的那种棋：签右上角一个小圈（形状，不只靠颜色），悬停、读屏写「象棋（封盘）」
  for (const b of document.querySelectorAll("#kinds [data-k]")) {
    const k = b.dataset.k;
    const on = !!sealed[k] && k !== kind;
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
    $("ktip-say").textContent = `${KIND_NAME[st.kind]}那一局封盘了（第 ${st.turn} ${st.kind === "xiangqi" ? "步" : "手"}）`;
    $("ktip-back").dataset.k = st.kind;
  }
  // 上沿「玩法 · 难度」：看记录、复盘、换一手时只是一行字
  const mb = $("modeline");
  const side = sideMode();
  // 启蒙、残局、游历里上沿那一格写的是进度（「第 2 / 5 题」），只是一行字；换玩法走旁边的「换玩法」
  const plain = !!(viewing || review || branch) || side;
  mb.classList.toggle("plain", plain);
  mb.setAttribute("aria-disabled", String(plain));
  mb.setAttribute("aria-expanded", String(sheetShown()));
  $("swap").hidden = !side;
  $("swap").setAttribute("aria-expanded", String(side && sheetShown()));
}

/**
 * 刚解锁的花样：这次打开新局笺时细则自动展开着（sheetPeek，不改「细则展开着」那个偏好）、
 * 那几个按钮带小点（freshDots）。笺收起、点了「收起细则」、点了那个按钮就没了；「看过了」当场存进偏好（seenNew），下次不再来。
 */
let sheetPeek = false;
const freshDots = new Set();
/** 花样各是什么（新局笺上那一排的悬停）。 */
function variantTip(k) {
  const what = {
    mirror: "镜子局：她整盘照你的习惯下，只在差不多好的几手里挑，不放水。",
    blitz: `快棋：每手五子棋、9 路围棋 ${blitzMs("gomoku") / 1000} 秒，13、19 路 ${blitzMs("go", 13) / 1000} 秒，象棋 ${blitzMs("xiangqi") / 1000} 秒，超时算输。`,
    series: "三局两胜：先赢两盘的算赢这一场，和棋不算；让子局不算。",
    renju: "连珠禁手：黑方三三、四四、长连不能下（谁执黑都一样）。",
  }[k];
  // 连珠禁手指点局里也用（kinds.js 的 sheetRows），别的只在对弈里
  return `${what}${k === "renju" ? "" : "只在对弈里用，"}下一局起生效。`;
}
/** 「棋逢对手」是什么（新局笺上那一档的悬停）。 */
const ADAPT_TIP = "棋逢对手：她照你最近几盘的下法调自己的力气，一局里不变。";
/** 对弈（不开指点）怎么下：挂在笺头那一行小字和「对弈」的悬停上。 */
function playTip(k) {
  return k === "go" ? "照选的难度下，不给提示、不拦你。形势块只说谁好，不是提示。" : k === "xiangqi" ? "照选的难度下，不给提示、不拦你。" : "照选的难度下，不给提示、不拦你。复盘在菜单「复盘本局」。";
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
}

function renderSheet() {
  // 菜单里点进了别的页（棋录、棋缘、设置……）：只留那一页，新局笺先不出（免得在菜单里点了『棋录』再切换玩法或棋盘时，
  // 背景里能看到『新局』笺；换到一种还没开局的棋，sheetIdle 让笺出来，叠在棋录那一页后面）
  const shown = sheetShown() && !(menuPage && menuPage !== "new");
  const sheet = $("sheet");
  sheet.hidden = !shown;
  $("wrap").toggleAttribute("data-sheet", shown);
  // 新局笺开着：虚化的盘上不画窗影、树影
  lighting.setCalm(shown);
  if (!shown) {
    sheetPeek = false;
    freshDots.clear();
    paintFresh();
    return;
  }
  // 她还在问「会下吗」时笺上只有那一问，细则露不出来：等答了再算
  const fresh = asking() ? [] : freshVariants(prefs, kind);
  if (fresh.length) {
    if (!prefs.sheetMore) sheetPeek = true;
    for (const id of fresh) freshDots.add(id);
    prefs.seenNew = withSeen(prefs, fresh);
    savePrefs();
  }
  paintFresh();
  const playing = playingNow();
  const line = sheetLine(kind, prefs, { first: wagerFirst() });
  $("sheet-line").textContent = playing ? `下一局起 · ${line}` : line;
  sheet.setAttribute("aria-label", `新局 · ${KIND_NAME[kind]}`);
  // 细则（路数、让子、执红执黑、花样、长说明）：收着时只露玩法、难度、开始；小字后面带上开着的花样
  const more = !!prefs.sheetMore || sheetPeek;
  sheet.toggleAttribute("data-more", more);
  $("sheet-more").setAttribute("aria-expanded", String(more));
  $("sheet-more").textContent = more ? "收起细则" : "细则";
  const v = kind === "gomoku" ? variantsFor("gomoku", prefs, { mode: prefs.mode }) : variantsFor(kind, prefs, { mode: prefs.mode, handicap: kind === "go" ? Number(prefs.goHandicap) >= 2 : (prefs.xqHandicap ?? "none") !== "none" });
  const on = [v.blitz && "快棋", v.series && "三局两胜", v.renju && "连珠禁手", v.mirror && "镜子局"].filter(Boolean);
  if (!more && on.length) $("sheet-line").textContent += ` · ${on.join(" · ")}`;
  $("sheet-x").hidden = sheetIdle();
  $("sheet-go").textContent = mustSettle() ? "另开一局" : sheetCloses() ? "收起" : "开始";
  $("sheet-go").title = mustSettle() ? (staleGame() ? "这一局隔了很久，直接重开（不算输）" : "这一局还没下完：现在另开一局算你认负") : "";
  // 第一次下围棋、象棋：她问「会下吗」——答之前笺上只有这一问
  const ask = asking();
  $("sheet-ask").hidden = !ask;
  $("sheet-ask-q").textContent = kind === "go" ? "你会下围棋吗？" : "你会下象棋吗？";
  for (const id of ["sheet-modes", "sheet-levels"]) $(id).hidden = ask;
  // 答之前笺上只有这一问（围棋的路数、让子、两段说明、花样以前还露着）
  if (ask) for (const id of ["go-set", "xq-set", "jq-set", "variants"]) $(id).hidden = true;
  sheet.querySelector(".sheet-go").hidden = ask;
  $("sheet-more").hidden = ask;
  sheet.toggleAttribute("data-ask", ask);
  renderNoModel();
  // 别的棋还封着一盘：笺上一行「五子棋那一局还封着 · 回去」
  const others = ["gomoku", "go", "xiangqi"].filter((k) => k !== kind && sealed[k]);
  const box = $("sheet-sealed");
  box.hidden = !others.length;
  box.replaceChildren();
  for (const k of others) {
    const row = document.createElement("span");
    row.textContent = `${KIND_NAME[k]}那一局还封着（第 ${sealed[k].turn} ${k === "xiangqi" ? "步" : "手"}）· `;
    const b = document.createElement("button");
    b.type = "button";
    b.className = "link";
    b.textContent = "回去";
    b.addEventListener("click", () => pickKind(k));
    row.append(b);
    box.append(row);
  }
  const jOpen = kind === "xiangqi" ? !!xqj.data?.open : kind === "gomoku" ? !!gzj.data?.open : !!goj.data?.open;
  const modes = sheetModes(kind, { journeyOpen: jOpen, jieqi: canUse("jieqi") });
  for (const b of sheet.querySelectorAll("[data-mode]")) {
    b.hidden = !modes.includes(b.dataset.mode);
    b.title = b.dataset.mode === "play" ? playTip(kind) : "";
  }
  // 只放这种玩法要的几样（kinds.js 的 sheetRows）；renderSettings 先按棋种摆过，这里再收
  const md = modeShown();
  const rows = sheetRows(kind, md);
  const bare = !rows.level && !rows.side && !rows.goSet && !rows.xqHc && !rows.jq && !rows.variants;
  sheet.toggleAttribute("data-bare", bare && !ask);
  if (!ask) {
    $("sheet-levels").hidden = !rows.level;
    if (!rows.goSet) $("go-set").hidden = true;
    if (!rows.xqHc && !rows.jq) $("xq-set").hidden = true;
    if (!rows.jq) $("jq-set").hidden = true;
    if (!rows.variants) $("variants").hidden = true;
    else if (rows.variants === "renju") {
      for (const k of ["blitz", "series", "mirror"]) $(`v-${k}`).hidden = true;
      $("variants").hidden = $("v-renju").hidden;
    }
  }
  $("sheet-more").hidden = ask || bare;
  // 笺头那一行小字打头写玩法（新局页上不再挑玩法，看这里知道开的是什么）
  if (!ask) {
    const head = bare ? `${MODE_NAME[md]} · ${KIND_NAME[kind]}` : md === "jieqi" ? null : md === "guide" ? "对弈 · 指点 · " : `${MODE_NAME[md]} · `;
    if (bare) $("sheet-line").textContent = playing ? `下一局起 · ${head}` : head;
    else if (head) $("sheet-line").textContent = playing ? $("sheet-line").textContent.replace(/^下一局起 · /, `下一局起 · ${head}`) : head + $("sheet-line").textContent;
  }
  $("sheet-line").title = !ask && md === "play" ? playTip(kind) : "";
  renderSides();
  renderCoach();
}

// ── 本局的对话：这一局的记录、问她 ─────────────────────────────

/** 记录里插一条「第几手」的分隔。 */
function sepTo(turn) {
  if (turn <= lastSep) return;
  const a = lastSep + 1;
  const u = kind === "xiangqi" ? "步" : "手";
  feed.push({ kind: "mv", text: turn === a ? `第 ${turn} ${u}` : turn === a + 1 ? `第 ${a} ${u} · 第 ${turn} ${u}` : `第 ${a}–${turn} ${u}` });
  lastSep = turn;
}

function addEntry(entry, turn) {
  sepTo(turn ?? alt().moves);
  feed.push(entry);
  if (feed.length > 300) feed.splice(1, feed.length - 300);
}

function ask(text, preset, ply) {
  if (!alt().started) return;
  // 残局里不问（她的话是写死的那几句）
  if (primerOn() && kind === "gomoku") return;
  if (primerOn()) {
    // 启蒙里问的：插件把这一课的规则原文给她，让她照着讲（docs/primer.md §8）
    const id = `a${++localAsk}`;
    addEntry({ kind: "you", text, via: "sidebar", id });
    send({ type: "primer-q", game: kind, text, lesson: pp().snapshot().lesson ?? null });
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
  let e = feed.find((x) => x.kind === "her" && x.id === m.id);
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
    if (m.see && typeof m.see.turn === "number" && typeof m.see.recordId === "string") e.see = { recordId: m.see.recordId, turn: m.see.turn, unit: kind === "xiangqi" ? "步" : "手" };
    if (!e.text) feed.splice(feed.indexOf(e), 1);
    else if (primerOn()) pp().hear(e.text);
  }
  render();
}

/** 她最新说的那一句（收起时棋盘下一行、窄窗口底下一条）。 */
function latestHer() {
  if (review) {
    const s = review.said[pointAt(review)?.turn ?? 0];
    if (s?.thinking && !s.text) return { thinking: true, text: "" };
    if (s?.text) return { text: s.text };
    if (s?.plain) return { text: s.plain };
    return null;
  }
  for (let k = feed.length - 1; k >= 0; k--) if (feed[k].kind === "her") return feed[k];
  return null;
}

// ── 以前的对局 ─────────────────────────────

function openRecord(rec) {
  if (!rec) {
    viewing = null;
    $("oldhead").hidden = true;
    $("oldfeed").textContent = "";
    addOldNote("这局的记录已经清掉了");
    // 列表下面只剩这一句（点开的局在右边那张笺里看）
    $("oldfeed").hidden = false;
    render();
    return;
  }
  $("oldfeed").hidden = true;
  if (rec.id === recordId && !gm.game.over) return closeRecord(true);
  if (branch) backToReview(false);
  dropReview();
  viewing = rec;
  seeAt = null;
  sub = "old";
  send({ type: "view", live: false });
  gm.hush();
  // 从棋录点开一局，直接进右边那张笺的复盘页
  if (menuOpen || menuPage) {
    menuOpen = false;
    menuPage = null;
  }
  enterReview();
  if (!review) render();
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
  if (!viewing) return;
  dropReview();
  viewing = null;
  seeAt = null;
  send({ type: "view", live: true });
  if (back) sub = "live";
  if (!paused) alt().resume();
  render();
}

/** 侧边栏「看那一手」：打开复盘停在那一手（五子棋、象棋；刚下完的这一局直接进，以前的等记录回来）。 */
function seeMove(see) {
  const done = !branch && playOf(kind).over;
  if (done && !viewing && !review && see.recordId === recordId && reviewable()) {
    enterReview();
    if (review) return setAt(see.turn);
  }
  seeWant = see;
  send({ type: "record", id: see.recordId });
}

/** 「看那一手」要的记录回来了。 */
function seeOpen(rec) {
  const want = seeWant;
  seeWant = null;
  if (branch) backToReview(false);
  dropReview();
  gm.hush();
  viewing = rec;
  sub = "old";
  prefs.tab = "game";
  send({ type: "view", live: false });
  seeAt = null;
  // 五子棋、象棋、围棋（G4）都进复盘停在那一手
  enterReview();
  if (review) return setAt(want.turn);
  seeAt = Math.max(0, Math.min(rec.moves.length, want.turn));
  render();
}

// ── 复盘（docs/minigames-ai.md §3.6）─────────────────────────────
// review：{ src: "live" | "old", id（对局记录）, moves, you, meta, five（最后一手连五）, stored（记录里的分）, an（每个局面的分析）,
//   plies（第 k 手的分析）, notes（她每手搜索的结论）, at（停在第几手）, points（转折点）, said（第 k 手她讲的，0 是总评）,
//   asks（你在复盘里问的）, pending（等着回的那一句）, busy（在算的）, coolUntil、dwellUntil、timer（什么时候再叫她） }。
// 以前的局只存了每手的分：补算每个局面（和下棋时同一套分析，切片跑），先算正停着的那一手和转折点。

/** 能复盘的：看着以前的一局，或者这一局下完了（换一手的不算）。 */
function reviewable() {
  if (branch || review) return null;
  const g = viewing ? gameOf(viewing) : kind;
  if (viewing) return { moves: viewing.moves.length };
  // 围棋（G4）：这一局下完了（启蒙那一盘、换一手的不算）
  if (g === "go") return !primerOn() && !primerGame && !goBranch && go.over && go.moves ? { moves: go.moves } : null;
  // 象棋（X3）：这一局下完了（启蒙那一盘、换一手的不算）
  if (g === "xiangqi") return !primerOn() && !primerGame && !xqBranch && xq.over && xq.moves ? { moves: xq.moves } : null;
  if (gm.over) return { moves: gm.moves };
  return null;
}

function enterReview() {
  if (!reviewable()) return;
  gm.hush();
  if ((viewing ? gameOf(viewing) : kind) === "xiangqi") return openReview(xqReviewOf());
  if ((viewing ? gameOf(viewing) : kind) === "go") return openReview(goReviewOf());
  let rv;
  if (viewing) {
    const rec = viewing;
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
  } else rv = { src: "live", id: recordId, ...gm.reviewSource(), said: {} };
  const n = rv.moves.length;
  const last = rv.moves[n - 1];
  rv.five = n > 0 && !rv.meta.resigned && rv.meta.result !== null && rv.meta.result !== "draw" && !!fiveThrough(cellsOf(rv.moves, n), last % SIZE, Math.floor(last / SIZE), colorAt(n - 1));
  openReview(rv);
}

/**
 * 象棋的复盘（docs/xiangqi.md §3.4）：着法、开局 FEN、你执什么、每一步记录里的分（局势分、损失）；转折点一打开就按记录挑好
 * （xiangqi-review.js），每个局面的分析（摆 pv、她讲要的标签）先算正停着的那一步和转折点。
 */
function xqReviewOf() {
  let rv;
  if (viewing) {
    const rec = viewing;
    const fen = typeof rec.meta.fen === "string" ? rec.meta.fen : XQ_START;
    // 揭棋的记录（R5）：带着这一局的规则（士象自由、暗着吃）
    const jqr = rec.meta.jieqi && typeof rec.meta.jieqi === "object" ? rec.meta.jieqi : null;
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
    const src = xq.reviewSource();
    rv = {
      game: "xiangqi",
      src: "live",
      id: recordId,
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
function goReviewOf() {
  let rv;
  if (viewing) {
    const rec = viewing;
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
    const src = go.reviewSource();
    rv = { game: "go", src: "live", id: recordId, ...src, an: src.raws.slice(), said: {} };
  }
  // 每一手的事实（走不通的那一手以后不要）、谁下的
  rv.facts = goFacts({ size: rv.size, handicap: rv.handicap, komi: rv.komi, moves: rv.moves, you: rv.you });
  rv.moves = rv.moves.slice(0, rv.facts.length);
  rv.stored = rv.stored.slice(0, rv.facts.length);
  rv.byAt = rv.facts.map((f) => f.by);
  rv.plies = [];
  rv.show = prefs.goOwn ? "own" : null;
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
  rv.retry = rv.game === "go" || rv.jieqi ? null : {};
  // 棋缘：真复盘过（停过 2 个转折点，或者开着、有操作 60 秒）告诉插件一次
  Object.assign(rv, { visited: new Set(), openedAt: performance.now(), lastAct: performance.now(), bondSent: false });
  review = rv;
  prefs.tab = "review";
  // 复盘在右边「本局」那张笺里（以前是菜单里的一页）：收起菜单、拉开笺、换到复盘那一页，棋盘往左让
  if (menuOpen || menuPage) {
    menuOpen = false;
    menuPage = null;
  }
  chatOpen = true;
  panelView = "review";
  queueMicrotask(layout);
  savePrefs();
  send({ type: "view", live: false });
  reviewData();
  reviewTick();
  render();
  $("board").focus({ preventScroll: true });
}

/** 不复盘了（没讲完的那句撤掉）。 */
function dropReview() {
  if (review) slideReviewOut();
  // 笺里换回对话那一页（棋盘回到原来的位置）
  if (panelView === "review") {
    panelView = "talk";
    queueMicrotask(layout);
  }
  if (menuPage === "review") {
    menuPage = null;
    menuOpen = false;
  }
  const rv = review;
  if (!rv) return;
  rv.busy?.();
  rv.busy = null;
  // 争一手还在算的：停（没算完的那一手不算争过）
  if (rv.contest?.stop) {
    rv.contest.stop();
    rv.contest.stop = null;
  }
  clearTimeout(rv.timer);
  if (rv.pending) send({ type: "review-stop" });
  rv.pending = null;
  review = null;
}

/**
 * 不复盘了、笺还开着：复盘那张纸滑出去时里面已经清空了（renderReview 没有 review 时
 * 把讲解、转折点、手数导航都收掉），看着像一张白纸一闪就没。这里先照下一份（cloneNode，读屏、键盘都不进），压在上面跟着一起滑出去，
 * 滑完拿掉。和滑进来同样长、曲线倒过来（paper.css「笺里的字不出纸」那一节最后）。动效「少」「关」照旧直接换。
 */
function slideReviewOut() {
  const rp = $("p-review");
  const body = $("chat-body");
  if (!chatOpen || panelView !== "review" || motion() !== "normal" || rp.parentNode !== body || rp.hidden) return;
  for (const old of body.querySelectorAll(":scope > .rv-ghost")) old.remove();
  const g = rp.cloneNode(true);
  g.classList.add("rv-ghost");
  g.setAttribute("aria-hidden", "true");
  g.inert = true;
  body.append(g);
  g.scrollTop = rp.scrollTop;
  // 先按「还在复盘」那一刻的位置算一次样式，等 .chat 去掉 rv 时才有过渡
  void getComputedStyle(g).translate;
  setTimeout(() => g.remove(), 500);
}

function exitReview() {
  if (!review) return;
  dropReview();
  render();
}

/** 第 k 手（从 1 起）的 by / score / diff：记录里存的优先，没有就用补算的。 */
function reviewMoves(rv) {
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

const pointAt = (rv) => rv.points?.find((p) => p.turn === rv.at) ?? null;
const prevPoint = (rv) => [...(rv.points ?? [])].reverse().find((p) => p.turn < rv.at) ?? null;
const nextPoint = (rv) => (rv.points ?? []).find((p) => p.turn > rv.at) ?? null;

/** 「从这里接着下」从第几手以后接着下：停在你的那一手就换掉它，停在她的那一手就从你下一手开始。下完了的局面换不了。 */
function tryFrom(rv) {
  const k = rv.at;
  if (rv.game === "go") {
    // 换一手要在围棋这边下（看的是别的棋时先点上沿的「围」签）
    if (kind !== "go") return null;
    const from = k > 0 && rv.byAt[k - 1] === "you" ? k - 1 : k;
    return from >= rv.moves.length ? null : from;
  }
  // 揭棋不换一手（换一手是指点局，要分析）
  if (rv.game === "xiangqi" && rv.jieqi) return null;
  if (rv.game === "xiangqi") {
    // 换一手要在象棋这边下（看的是别的棋时先点上沿的「象」签）
    if (kind !== "xiangqi") return null;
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

function reviewTick() {
  const rv = review;
  if (!rv || rv.busy || paused) return;
  const k = reviewNeed(rv);
  if (k < 0) return;
  if (rv.game === "go") {
    // 同一个局面每次算出来一样（种子跟着手数）：和下棋时同一套分析
    rv.busy = runSliced(new GoAnalysis(goGameAt(rv, rv.moves, k), { seed: k + 1 }), (res) => {
      rv.busy = null;
      if (review !== rv) return;
      rv.an[k] = res;
      reviewData();
      reviewTick();
      render();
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
    rv.busy = engine.analyze({ startFen: rv.fen, moves }, (res, by) => {
      rv.busy = null;
      if (review !== rv) return;
      rv.an[k] = res;
      rv.by = by;
      reviewData();
      reviewTick();
      render();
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
  const local = (d) => runSliced(new Analysis(cellsOf(rv.moves, k), colorAt(k)), d);
  rv.busy = rapfi.analyze({ moves: rv.moves.slice(0, k), renju: !!rv.renju }, (res, by) => {
    rv.busy = null;
    if (review !== rv) return;
    rv.an[k] = res;
    rv.by = by;
    reviewData();
    reviewTick();
    render();
  }, local);
}

/** 算完了几个局面：补上能拼的几手分析；分都齐了定转折点；看看要不要叫她。 */
function reviewData() {
  const rv = review;
  if (!rv) return;
  const n = rv.moves.length;
  // 再想一手：等着走之前那个局面算完的那一手接着判
  for (const r of Object.values(rv.retry ?? {})) r.wait?.();
  if (rv.game === "xiangqi") return xqReviewData(rv);
  if (rv.game === "go") return goReviewData(rv);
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
function xqReviewData(rv) {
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
function goReviewData(rv) {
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
function kickLater(ms) {
  const rv = review;
  if (!rv) return;
  clearTimeout(rv.timer);
  rv.timer = setTimeout(kick, Math.max(0, ms));
}

/** 要不要叫她讲：正停在一个转折点（停够了）就讲那一个；不然总评还没说就说总评。一次只等一句。 */
function kick() {
  const rv = review;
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
  // 再想一手：还在想的那一手她先不讲（讲了就是给答案）
  if (pt && retryLive(rv)) return;
  // 转折点不默认叫她讲：
  // 停在她还没讲过的转折点上，「问她这一手」的输入框里预先填一句 ASK_DEFAULT（fillAsk），回车才问；讲过的（记录里存着的）照旧直接显示
  // 象棋：摆着杀法回放，她讲一句那个杀（存在第 n + 1 步那一格）
  const mt = rv.moves.length + 1;
  if (rv.game === "xiangqi" && rv.show === "mate" && rv.mate && !rv.said[mt]?.final) return askReview(mt, "mate", []);
  if (!rv.said[0]?.final) {
    const need = [...rv.points.map((p) => p.turn), rv.moves.length].filter((t) => t > 0);
    // 围棋的总评只用转折点的事实（规则查的），不等分析
    if (rv.game !== "go" && need.some((t) => !rv.plies[t])) return;
    const list = [...new Set(need)].map((t) => rv.plies[t]);
    askReview(0, "sum", list);
  }
}

/** 停在转折点上时「问她这一手」里预先填的那一句（回车就问；打字会换掉）。 */
const ASK_DEFAULT = "这一手怎么样？";

/**
 * 输入框里预先填的那一句：停在她还没讲过、你也还没问过的转折点上填 ASK_DEFAULT，离开了拿掉。
 * 只动自己填的（dataset.auto）：你打的字不碰。再想一手还在想、争一手的那一手不填（填了就是让她给答案、和争一手撞）。
 */
function fillAsk(rv) {
  const input = $("rv-ask");
  const pt = rv?.id ? pointAt(rv) : null;
  const want = pt && !rv.said[pt.turn] && !retryLive(rv) && !contestOf(rv, pt.turn) && !rv.asks.some((q) => q.turn === rv.at) ? ASK_DEFAULT : "";
  if (input.dataset.auto !== "1" && input.value) return;
  if (input.value !== want) input.value = want;
  input.dataset.auto = want ? "1" : "";
}

function askReview(turn, kind, list) {
  const rv = review;
  rv.pending = { turn };
  rv.said[turn] = { thinking: true, text: "" };
  rv.coolUntil = performance.now() + REVIEW_GAP_MS;
  if (rv.game === "go") {
    const turns = kind === "sum" ? (rv.points ?? []).map((p) => p.turn).slice(0, 8) : [turn];
    send({ type: "go-review-say", id: rv.id, turn, kind, raws: goRawsFor(rv, turns) });
  } else if (rv.game === "xiangqi") {
    const turns = kind === "sum" ? [...(rv.points ?? []).map((p) => p.turn), rv.moves.length] : kind === "mate" ? [] : [turn, turn + 1];
    send({ type: "xq-review-say", id: rv.id, turn, kind, raws: xqRawsFor(rv, turns) });
  } else send({ type: "review-say", id: rv.id, turn, kind, plies: list.filter(Boolean), points: (rv.points ?? []).map((p) => ({ turn: p.turn, kind: p.kind })) });
  render();
}

function setAt(k) {
  const rv = review;
  if (!rv) return;
  k = Math.max(0, Math.min(rv.moves.length, k));
  if (k === rv.at) return;
  rv.at = k;
  // 形势图开着就一手一手跟着看（go.md §3.4 形势图逐步）；摆出来的 pv、杀法收起
  rv.show = rv.show === "own" ? "own" : null;
  rv.lastAct = performance.now();
  bondReview(rv);
  // 离开了那一步：她还没开口的那句不要了（总评、你问的不撤）
  if (rv.pending && !rv.pending.ask && rv.pending.turn !== 0 && rv.pending.turn !== k && !rv.pending.started) send({ type: "review-stop" });
  rv.dwellUntil = performance.now() + REVIEW_DWELL_MS;
  kickLater(REVIEW_DWELL_MS + 20);
  $("rv-slow").hidden = true;
  render();
}

/** 真复盘过了（停过 ≥ 2 个转折点，或者开着、有操作 ≥ 60 秒）：告诉插件一次，插件判算不算。 */
function bondReview(rv) {
  if (rv.bondSent || !rv.id) return;
  const seconds = Math.floor((rv.lastAct - rv.openedAt) / 1000);
  if (rv.visited.size < 2 && seconds < 60) return;
  rv.bondSent = true;
  send({ type: "bond-review", id: rv.id, points: rv.visited.size, seconds });
}

/** 复盘里问她这一手。 */
function reviewAsk(text) {
  const rv = review;
  if (!rv || !rv.id || !text) return;
  rv.lastAct = performance.now();
  bondReview(rv);
  const pt = pointAt(rv);
  rv.asks.push({ turn: rv.at, q: text, text: "", thinking: true });
  rv.pending = { turn: rv.at, ask: text };
  rv.coolUntil = performance.now() + REVIEW_GAP_MS;
  if (rv.game === "go") send({ type: "go-review-ask", id: rv.id, turn: rv.at, text, kind: pt?.kind ?? null, raws: goRawsFor(rv, [rv.at]) });
  else if (rv.game === "xiangqi") send({ type: "xq-review-ask", id: rv.id, turn: rv.at, text, kind: pt?.kind ?? null, raws: xqRawsFor(rv, [rv.at]) });
  else send({ type: "review-ask", id: rv.id, turn: rv.at, text, kind: pt?.kind ?? null, plies: [rv.plies[rv.at]].filter(Boolean) });
  $("rv-slow").hidden = true;
  render();
}

/** 插件回的：她讲的一段段字、讲完了、叫不了模型（换成算法的一句）、太快了（等一下再叫）。 */
function onReviewHer(m) {
  if (m.contest) return onContestHer(m);
  const rv = review;
  if (!rv || m.id !== rv.id || typeof m.turn !== "number") return;
  const ask = typeof m.ask === "string" ? m.ask : null;
  const p = rv.pending;
  const mine = p && p.turn === m.turn && (p.ask ?? null) === ask && (!p.sid || !m.sid || p.sid === m.sid);
  if (mine && m.sid && !p.sid) p.sid = m.sid;
  if (mine && typeof m.delta === "string") p.started = true;
  let target;
  if (ask !== null) {
    target = rv.asks.findLast((x) => x.turn === m.turn && x.q === ask && !x.done);
    if (!target) return;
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
        const input = $("rv-ask");
        if (!input.value) input.value = ask;
        $("rv-slow").textContent = String(m.line ?? "慢一点");
        $("rv-slow").hidden = false;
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
  render();
}

// ── 再想一手（docs/board-games/gufeng-refs.md §9.1 第一步，照 lichess 的 Learn from your mistakes）─────────────
// 复盘停到你的大错那一手：先不摆「该走的」、她先不讲，棋盘退回你下之前，让你自己再找一次（点棋盘；象棋先点子再点落点）。
// 找对了（和最好的一手差不多，web/retry.js 的 RETRY.near，同复盘「该走的」那条线）她点个头、你那一手画好棋的圆相；
// 两次没找对摆正解。只出转折点里你的大错（错数和复盘标的对得上），象棋开局库里的着不出；五子棋、象棋（揭棋没有分析；围棋自带引擎靠不住，不出）。
// 往局、指点局的复盘也能用（不记成绩、不报插件）。和争一手：先再想；没想对、或者不想（点「看该下的」）以后右边照旧一枚「争一手」；
// 点了「争一手」就不再想了；想对了（你认了那一手是错的）那一行不出「争一手」，换成一方石青小印「想到了」。
// rv.retry：{ [第几手]: { state: "ask" | "judging" | "found" | "missed" | "gave", tries: [{ move, text, found, loss }], sel（象棋选着的子）, same, stop, wait } }。

/** 再想一手时鼠标在哪一格（[x, y]，只五子棋；不在想、在象棋、触屏时 null）。 */
let retryHover = null;
function setRetryHover(c) {
  const rt = review && review.game !== "xiangqi" ? retryLive(review) : null;
  const k = review?.at ?? 0;
  // 空着的格才挂（原来那一手划掉的那一格也算空）
  const next = rt && rt.state === "ask" && c && !review.moves.slice(0, k - 1).includes(c[1] * SIZE + c[0]) ? c : null;
  if ((next?.[0] ?? -1) === (retryHover?.[0] ?? -1) && (next?.[1] ?? -1) === (retryHover?.[1] ?? -1)) return;
  retryHover = next;
  renderBoard();
}

/** 棋盘上沿那一行「换一手 · 点棋盘落子」：还在想、没在判时才有。 */
function renderRetryHint() {
  const h = $("rvhint");
  const rt = review && !$("board").hidden ? retryLive(review) : null;
  h.hidden = !rt || rt.state !== "ask";
  if (h.hidden) return;
  h.textContent = review.game === "xiangqi" ? "换一步 · 先点子，再点落点" : "换一手 · 点棋盘落子";
}

/** 这个转折点出不出再想一手。 */
function retryOk(rv, p) {
  if (!rv.retry || rv.game === "go" || rv.jieqi) return false;
  const by = rv.game === "xiangqi" ? rv.byAt[p.turn - 1] : colorAt(p.turn - 1) === rv.you ? "you" : "her";
  const book = rv.game === "xiangqi" && rv.fen === XQ_START && xqBookDepth(rv.moves) >= p.turn;
  return retryable({ kind: p.kind, by, book });
}

/** 第 turn 手的再想一手（没有是 null；头一回问到那一手时建）。争过的那一手不再想。 */
function retryOf(rv, turn) {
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
function retryLive(rv) {
  const r = rv ? retryOf(rv, rv.at) : null;
  return r && (r.state === "ask" || r.state === "judging") ? r : null;
}

/** 想对了的那一手（停在它上面、没开「该下的」时盘上摆你这次下的）。 */
function retryFound(rv) {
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
function retryClick(rv, e) {
  const r = retryLive(rv);
  if (!r) return false;
  if (r.state === "judging") return true;
  const k = rv.at;
  if (rv.game === "xiangqi") {
    const s = xq.cellAt(...local(e));
    if (s === null || s === undefined) return true;
    retryPick(rv, k, s);
    return true;
  }
  const c = pointer(e);
  if (!c) return true;
  const cell = c[1] * SIZE + c[0];
  if (cellsOf(rv.moves, k - 1)[cell]) return true;
  retryTry(rv, k, cell);
  return true;
}

/** 象棋：点了第 s 格（自己的子是选 / 放下，选着子时点落点是走）。 */
function retryPick(rv, k, s) {
  const r = retryOf(rv, k);
  if (!r || r.state !== "ask") return;
  const legal = xqPos(rv.fen, rv.moves, k - 1).legalMoves();
  if (legal.some((m) => (m & 127) === s)) r.sel = r.sel === s ? null : s;
  else if (r.sel !== null) {
    const m = legal.find((x) => (x & 127) === r.sel && x >> 7 === s);
    if (m !== undefined) return retryTry(rv, k, m);
  }
  render();
}

/** 试一手：先拿复盘那份分析判；不在候选里的再算一遍走了以后那个局面（切片跑）。 */
function retryTry(rv, turn, move) {
  const r = retryOf(rv, turn);
  if (!r || r.state !== "ask") return;
  rv.lastAct = performance.now();
  const xqg = rv.game === "xiangqi";
  r.sel = null;
  r.same = move === rv.moves[turn - 1];
  if (r.same) return render();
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
    if (r.state === "missed" && review === rv && rv.at === turn) rv.show = "line";
    if (r.state !== "ask") kickLater(REVIEW_GAP_MS);
    if (review === rv) render();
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
    r.stop = xqg ? runSliced(new XqAnalysis(afterInput), done) : runSliced(new Analysis(afterInput, colorAt(turn)), done);
  };
  judge();
  render();
}

/** 还在想的那一手点了「看该下的」：不想了，摆正解（她接着讲那一手）。 */
function retryGiveUp(rv) {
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
function retrySlip(rv, p) {
  const r = p.kind === "bad" ? retryOf(rv, p.turn) : null;
  if (r && r.state === "ask" && r.tries.length === 0 && !contestOf(rv, p.turn)) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "contest retry";
    b.textContent = "再想";
    b.title = rv.game === "xiangqi" ? "停到这一步，自己再走一次" : "停到这一手，自己再下一次";
    b.addEventListener("click", () => {
      if (review === rv && rv.at !== p.turn) setAt(p.turn);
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
function retryEntries(rv) {
  const r = retryOf(rv, rv.at);
  if (!r || r.state === "gave") return [];
  const xqg = rv.game === "xiangqi";
  const orig = xqg ? rv.texts[rv.at - 1] : coordOf(rv.moves[rv.at - 1]);
  // 不再是灰色旁白，是她问的一句（书法那一行是「再想想这一手？」）；
  // 怎么答（点棋盘、先点子再点落点）写在棋盘上沿那一行（renderRetryHint），这里不重复：复盘那一格矮，三行会把书法那一行顶出去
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

// ── 争一手（docs/board-games/gufeng-refs.md §4 第一步）─────────────
// 复盘里你下的、被标成大错的那一手旁边一枚纸签「争一手」：点了她深算那一手。翻案了她认、那个转折点改标；没翻案她把罚你的那条线
// 在盘上摆一遍（「该走的」同一个画法）、说一句为什么。只在刚下完的这一局（src "live"）、五子棋和象棋（揭棋没有分析）；一局最多争 2 手。
// rv.contest：{ n（争了几手）, at: { [第几手]: { state: "thinking" | "overturned" | "upheld", line（罚你的那几手，从你这一手以后）, text, plain } } }。

const CONTEST_MAX = 2;

/** 这一局能不能争（打开复盘时定）。 */
function contestAllowed(rv) {
  return rv.src === "live" && !!rv.id && (rv.game === "xiangqi" ? !rv.jieqi : rv.game !== "go");
}

const contestOf = (rv, turn) => rv.contest?.at[turn] ?? null;

/** 这个转折点旁边出不出纸签：你的大错；争过的那几手一直在（显示结果），没争的在用完以前出。 */
function contestable(rv, p) {
  if (!rv.contest || p.kind !== "bad") return false;
  // 再想一手：想对了（你认了那一手是错的）、正在判的那一手不出争一手
  const r = retryOf(rv, p.turn);
  if (r && !contestOf(rv, p.turn) && (r.state === "judging" || r.state === "found")) return false;
  return !!contestOf(rv, p.turn) || rv.contest.n < CONTEST_MAX;
}

/** 转折点那一行的点和字：翻了案的那一手改标（空心朱圈、「不算错」）。 */
const contestKind = (rv, p, kind) => (contestOf(rv, p.turn)?.state === "overturned" ? "fair" : kind);
const contestLabel = (rv, p, text) => (contestOf(rv, p.turn)?.state === "overturned" ? `${text.split(" · ")[0]} · 不算错` : text);

/** 转折点那一行右边的纸签（没有就 null）。 */
function contestSlip(rv, p) {
  if (!contestable(rv, p)) return null;
  const c = contestOf(rv, p.turn);
  const b = document.createElement("button");
  b.type = "button";
  b.className = "contest";
  if (!c) {
    b.textContent = "争一手";
    b.title = "不服这一手：她再深算一遍";
    b.addEventListener("click", () => contestStart(rv, p.turn));
  } else if (c.state === "thinking") {
    b.classList.add("thinking");
    b.disabled = true;
    b.append(thinkingNode("她在想"));
  } else if (c.state === "overturned") {
    b.classList.add("won");
    b.disabled = true;
    b.textContent = "翻案";
    b.title = "深算以后这一手不算错";
  } else {
    const on = rv.show === "punish" && rv.at === p.turn;
    b.classList.add("held");
    b.textContent = on ? "收起" : "再摆一遍";
    b.setAttribute("aria-pressed", String(on));
    b.title = "她没看错：罚你的那条线";
    b.addEventListener("click", () => contestShow(rv, p.turn));
  }
  return b;
}

/** 点了「争一手」：停到那一手，她在想；深算在后台跑完了 contestSettle。 */
function contestStart(rv, turn) {
  if (review !== rv || !rv.contest || contestOf(rv, turn) || rv.contest.n >= CONTEST_MAX) return;
  const r = retryOf(rv, turn);
  if (r?.state === "judging" || r?.state === "found") return;
  if (r && r.state === "ask") (r.state = "gave"), (r.sel = null);
  rv.contest.n++;
  rv.contest.at[turn] = { state: "thinking", line: [], text: null, plain: null };
  rv.lastAct = performance.now();
  if (rv.at !== turn) setAt(turn);
  contestRun(rv, turn);
  render();
}

/**
 * 在后台深算第 turn 手（切片跑，页面不卡；web/contest.js）。五子棋：一份 GomokuContest。象棋：走之前、走了以后两个局面，
 * 装了 Pikafish 的走它（engine.analyze，出错退回自带的），拼成一步的分析（buildPly）取 loss 和她罚你的那几步（lineNext）。
 * 同一时间只算一手：上一手还在算时点的那一手排在后面。
 */
function contestRun(rv, turn) {
  const ct = rv.contest;
  if (ct.stop) return (ct.queue ??= []).push(turn);
  const done = (res) => {
    ct.stop = null;
    const v = contestVerdict({ game: rv.game === "xiangqi" ? "xiangqi" : "gomoku", loss: res.loss, before: res.before });
    contestSettle(rv, turn, { ...res, overturned: v.overturned, reason: v.reason });
    const next = ct.queue?.shift();
    if (next !== undefined && review === rv) contestRun(rv, next);
  };
  if (rv.game !== "xiangqi") {
    const builtin = () => (ct.stop = runSliced(new GomokuContest({ moves: rv.moves, turn }), (r) => done({ loss: r.loss, before: r.before, best: r.before, line: r.line }), { sliceMs: CONTEST.gomoku.sliceMs }));
    if (!rapfi.usable()) return void builtin();
    // 装了 Rapfi：下之前、下了以后两个局面各问一次（各 3 秒）；哪一个出错就整手用自带的深算（两把尺子不混）
    const ask = (k, cb) => {
      let local = false;
      const stop = rapfi.analyze(
        { moves: rv.moves.slice(0, k), renju: !!rv.renju },
        (raw) => cb(raw),
        // 插件回 null、迟迟不回：这一手整个换成自带的深算（ct.stop 换成它的）
        () => ((local = true), builtin(), null),
        { ms: CONTEST.gomoku.rapfiMs },
      );
      return local ? ct.stop : stop;
    };
    const five = (() => {
      const cells = cellsOf(rv.moves, turn);
      const c = rv.moves[turn - 1];
      return !!fiveThrough(cells, c % SIZE, Math.floor(c / SIZE), colorAt(turn - 1));
    })();
    ct.stop = ask(turn - 1, (before) => {
      const finish = (after) => {
        const r = rapfiContest({ moves: rv.moves, turn, before, after, linePlies: CONTEST.gomoku.linePlies });
        done({ loss: r.loss, before: r.before, best: r.before, line: r.line });
      };
      if (five) return finish(null);
      ct.stop = ask(turn, finish);
    });
    return;
  }
  const pos = xqPos(rv.fen, rv.moves, turn - 1);
  const move = rv.moves[turn - 1];
  const after = pos.copy();
  after.make(move);
  const over = !after.legalMoves().length;
  const one = (k, exact, cb) =>
    engine.analyze(
      { startFen: rv.fen, moves: rv.moves.slice(0, k) },
      (raw) => cb(raw),
      (d) => runSliced(xqContestAnalysis({ startFen: rv.fen, moves: rv.moves.slice(0, k), legalMoves: () => xqPos(rv.fen, rv.moves, k).legalMoves() }, { exact }), d, { sliceMs: CONTEST.xiangqi.sliceMs }),
      { ms: CONTEST.xiangqi.pikaMs },
    );
  ct.stop = one(turn - 1, move, (before) => {
    const finish = (afterRaw) => {
      const p = xqBuildPly({ pos, move, by: "you", turn, before, after: afterRaw, you: rv.you });
      // best：「该走的」的局势（分，你那一方看），亲手下到头和它比
      done({ loss: p.loss, before: p.before, best: xqCp(before), line: p.lineNext ?? [] });
    };
    if (over) return finish(null);
    ct.stop = one(turn, null, finish);
  });
}

/**
 * 深算完了：res { overturned, reason, loss, before, line, plain? }。没翻案的把罚你的线摆上；翻了案响一句（声音开着时，只这里有）。
 * 报给插件：她讲一句（叫不了模型时插件给兜底的那句），翻了案插件记旧事、加默契。plain 是截图、页面测试直接给的那句（不报插件）。
 */
function contestSettle(rv, turn, res) {
  const c = contestOf(rv, turn);
  if (!c || c.state !== "thinking") return;
  c.state = res.overturned ? "overturned" : "upheld";
  c.line = res.line ?? [];
  c.best = Number.isFinite(res.best) ? res.best : null;
  c.plain = res.plain ?? null;
  if (review !== rv) return;
  if (!res.overturned && rv.at === turn) rv.show = "punish";
  if (res.overturned) cue("concede", { at: 0 });
  if (!c.plain) {
    c.speaking = true;
    const shallow = reviewMoves(rv)[turn - 1]?.diff ?? null;
    send({ type: "contest", id: rv.id, game: rv.game === "xiangqi" ? "xiangqi" : "gomoku", turn, overturned: !!res.overturned, reason: res.reason ?? null, loss: res.loss ?? null, shallow, line: c.line });
  }
  render();
}

/** 插件回的她那一句（review-her 带 contest）：一段段的字、完了；没说成的用插件给的兜底那句。 */
function onContestHer(m) {
  // 亲手下比完了她讲的那一句（棋盘可能还停在亲手下那一盘，复盘在 branch.back 里留着）
  if (m.hand) return onHandHer(m);
  const rv = review;
  const c = rv && m.id === rv.id ? contestOf(rv, m.turn) : null;
  if (!c) return;
  if (typeof m.delta === "string" && m.delta) c.text = (c.text ?? "") + m.delta;
  if (m.done) {
    c.speaking = false;
    kickLater(REVIEW_GAP_MS);
    if (typeof m.text === "string" && m.text) c.text = m.text;
    else if (!c.text) c.plain = typeof m.plain === "string" && m.plain ? m.plain : c.state === "overturned" ? "……是我看浅了。" : "再算一遍也一样。";
  }
  render();
}

/** 没翻案的那一手：摆 / 收起罚你的那条线。 */
function contestShow(rv, turn) {
  if (review !== rv) return;
  if (rv.at !== turn) setAt(turn);
  rv.show = rv.show === "punish" ? null : "punish";
  rv.lastAct = performance.now();
  render();
}

/** 停在争过的那一手时，「这一手」底下加的几行：你不服、她在想 / 她认 / 她说为什么。 */
function contestEntries(rv) {
  const c = contestOf(rv, rv.at);
  if (!c) return [];
  const out = [{ kind: "you", text: "这一手我不服。" }];
  if (c.state === "thinking" || (c.speaking && !c.text)) out.push({ kind: "her", text: "", thinking: true });
  else out.push({ kind: "her", id: `c${rv.at}`, text: c.text ?? c.plain ?? "" });
  out.push(...handEntries(rv, rv.at, c));
  return out;
}

/** 盘上摆的罚你的那条线（没摆是 null）：从你那一手以后的着法。 */
function contestLine(rv) {
  if (rv.show !== "punish") return null;
  const c = contestOf(rv, rv.at);
  return c?.state === "upheld" && c.line.length ? c.line.slice(0, 6) : null;
}

// ── 争一手第二步：亲手下（docs/board-games/gufeng-refs.md §4）─────────────
// 没翻案的那一手，她说完为什么以后底下一句你的「那我下给你看」：点了另起一盘（和「从这里接着下」一样的换一手，web/*-play.js 的 hand），
// 从你那一手以后接着下，她用全力罚；两边加起来五子棋 8 手、象棋 10 步（contest.js 的 HAND）。下满了（或分出胜负）深算到头的局面，
// 和第一步深算记下的「该走的」比（handVerdict）：差得不多算你有理——和翻案一样改标、报插件记旧事、加默契；不算的什么都不扣。
// 一手只能亲手下一次（没下完回复盘也算下过）；一局最多争 2 手的额度和第一步共用（亲手下的就是争过的那一手，不另算）。
// c.hand（复盘里那一手的）：{ state: "playing" | "won" | "lost" | "left", plies（下了几手）, gap, reason, text, plain, speaking }。
// branch.hand（亲手下那一盘的）：{ turn, plies（最多几手）, best（该走的局势）, state: "playing" | "judging" | "won" | "lost", played, stop }。

/** 这一手能不能亲手下：没翻案、她说完了、还没下过；象棋要在象棋这边（看的是别的棋时先点上沿的「象」签）。 */
function handable(rv, turn) {
  const c = contestOf(rv, turn);
  if (!c || c.state !== "upheld" || c.speaking || c.hand) return false;
  return rv.game === "xiangqi" ? kind === "xiangqi" : rv.game !== "go";
}

const handUnit = (game) => (game === "xiangqi" ? "步" : "手");

/** 复盘「这一手」底下亲手下那几行：你的「那我下给你看」（一个按钮）；下过了是你下了几手、比的结果、她怎么说。 */
function handEntries(rv, turn, c) {
  const u = handUnit(rv.game);
  const n = HAND[rv.game === "xiangqi" ? "xiangqi" : "gomoku"].plies;
  if (handable(rv, turn))
    return [{ kind: "act", text: "那我下给你看", title: `照你这一${u}接着下，她用全力罚；两边加起来最多 ${n} ${u}，到头比局势`, onClick: () => handStart(rv, turn) }];
  const h = c.hand;
  if (!h) return [];
  const out = [{ kind: "you", text: h.state === "left" ? `亲手下了 ${h.plies} ${u}，没下完。` : `我亲手下了 ${h.plies} ${u}。` }];
  if (h.state === "won" || h.state === "lost") {
    out.push({ kind: "note", text: handLine(rv.game, h), ...(h.state === "won" ? { stamp: "有理" } : {}) });
    if (h.speaking && !h.text) out.push({ kind: "her", text: "", thinking: true });
    else if (h.text || h.plain) out.push({ kind: "her", id: `h${turn}`, text: h.text ?? h.plain });
  }
  return out;
}

/** 比完了那一行（算法的，contest.js 的 handWords）。 */
const handLine = (game, h) => handWords(game === "xiangqi" ? "xiangqi" : "gomoku", { ok: h.state === "won", gap: h.gap ?? null, reason: h.reason ?? null });

/** 点了「那我下给你看」：另起一盘从那一手以后接着下（她先）。原来的复盘留着，下完回去。 */
function handStart(rv, turn) {
  if (review !== rv || !handable(rv, turn)) return;
  const c = contestOf(rv, turn);
  const game = rv.game === "xiangqi" ? "xiangqi" : "gomoku";
  const plies = HAND[game].plies;
  c.hand = { state: "playing", plies: 0, gap: null, reason: null, text: null, plain: null };
  rv.at = turn;
  dropReview();
  const hand = { turn, plies, best: c.best ?? null, state: "playing", played: 0, stop: null };
  if (game === "gomoku") {
    gm.park();
    branch = { from: turn, back: rv, gomoku: true, viewing, feed, lastSep, hand };
    viewing = null;
    gmBranch = createGomoku(gmCtx);
    prefs.tab = "game";
    sub = "live";
    savePrefs();
    gmBranch.start("page", { branch: { from: turn, moves: rv.moves, you: rv.you, an: rv.an, plies: rv.plies, notes: rv.notes, inherit: gm.inherit(), hand: { plies } } });
  } else {
    branch = { from: turn, back: rv, xq: true, viewing, hand };
    viewing = null;
    xqBranch = createXiangqi(altCtx);
    const wrap = $("wrap");
    xqBranch.resize(Math.min(wrap.clientWidth, wrap.clientHeight));
    prefs.tab = "game";
    sub = "live";
    savePrefs();
    xqBranch.start("page", {
      branch: { fen: rv.fen, moves: rv.moves.slice(0, turn), her: rv.you === XQ_BLACK ? 0 : XQ_BLACK, handicap: rv.hc.handicap, giver: rv.hc.giver, raws: rv.an.slice(0, turn + 1), hand: { plies } },
    });
  }
  render();
  $("board").focus({ preventScroll: true });
}

/** 亲手下停了（web/*-play.js 的 onHandEnd）：深算到头的局面，和「该走的」比。 */
function handEnd_({ moves, winner }) {
  const b = branch;
  if (!b?.hand || b.hand.state !== "playing") return;
  const h = b.hand;
  h.state = "judging";
  h.played = moves.length - b.from;
  const c = contestOf(b.back, h.turn);
  if (c?.hand) c.hand.plies = h.played;
  const game = b.xq ? "xiangqi" : "gomoku";
  // 到头的局面轮到谁：着法数的奇偶和你那一手（第 turn 手，你下的）比
  const youToMove = (moves.length - h.turn) % 2 === 0 ? false : true;
  if (h.forced) return handSettle(b, h.forced);
  const settle = (raw) => {
    h.stop = null;
    const v = handVerdict({ game, best: h.best, end: winner ? null : handEnd(game, raw, youToMove), winner });
    handSettle(b, { ok: v.ok, gap: v.gap, reason: v.reason });
  };
  render();
  if (winner) return settle(null);
  if (game === "gomoku") {
    h.stop = runSliced(gomokuHandEval(moves), settle, { sliceMs: HAND.gomoku.sliceMs });
    return;
  }
  const rv = b.back;
  h.stop = engine.analyze(
    { startFen: rv.fen, moves },
    (raw) => settle(raw),
    (d) => runSliced(xqContestAnalysis({ startFen: rv.fen, moves, legalMoves: () => xqPos(rv.fen, moves, moves.length).legalMoves() }, { budgetMs: HAND.xiangqi.budgetMs }), d, { sliceMs: HAND.xiangqi.sliceMs }),
    { ms: HAND.xiangqi.pikaMs },
  );
}

/**
 * 比完了：res { ok, gap, reason, plain? }。算你有理的那一手在复盘里改标（和翻案一样）、响一声；报给插件（她讲一句；算你有理的记旧事、加默契）。
 * plain 是截图、页面测试直接给的那句（不报插件）。
 */
function handSettle(b, res) {
  const h = b.hand;
  if (!h || (h.state !== "judging" && h.state !== "playing")) return;
  h.state = res.ok ? "won" : "lost";
  const rv = b.back;
  const c = contestOf(rv, h.turn);
  if (c) {
    c.hand = { ...(c.hand ?? {}), state: h.state, plies: h.played ?? c.hand?.plies ?? 0, gap: res.gap ?? null, reason: res.reason ?? null, text: null, plain: res.plain ?? null };
    if (res.ok) {
      c.state = "overturned";
      c.via = "hand";
    }
  }
  if (res.ok) cue("concede", { at: 0 });
  if (c && !res.plain && rv.id) {
    c.hand.speaking = true;
    send({ type: "contest", id: rv.id, game: rv.game === "xiangqi" ? "xiangqi" : "gomoku", turn: h.turn, hand: true, overturned: !!res.ok, reason: res.reason ?? null, gap: res.gap ?? null, plies: c.hand.plies, loss: null, shallow: null, line: [] });
  }
  render();
}

/** 插件回的亲手下那一句（review-her 带 contest、hand）。 */
function onHandHer(m) {
  const rv = review ?? branch?.back;
  const c = rv && m.id === rv.id ? contestOf(rv, m.turn) : null;
  const h = c?.hand;
  if (!h) return;
  if (typeof m.delta === "string" && m.delta) h.text = (h.text ?? "") + m.delta;
  if (m.done) {
    h.speaking = false;
    if (typeof m.text === "string" && m.text) h.text = m.text;
    else if (!h.text) h.plain = typeof m.plain === "string" && m.plain ? m.plain : h.state === "won" ? "……行，这一手算你的。" : "下到这儿，还是我占着。";
  }
  render();
}

/** 亲手下停了以后上沿第一格。 */
function handStatus() {
  const h = branch?.hand;
  if (!h) return null;
  if (h.state === "judging" || h.state === "playing") return { text: "下满了 · 她在算局势……", win: false };
  return { text: h.state === "won" ? "算你有理" : "还是她占着", win: h.state === "won" };
}

/** 亲手下的上沿第二格：她用全力、还剩几手。 */
function handModeLine() {
  const p = alt().hand;
  if (!branch?.hand || !p) return "";
  const u = handUnit(branch.xq ? "xiangqi" : "gomoku");
  return p.done ? `亲手下 · 下了 ${p.played} ${u}` : `亲手下 · 她全力以赴 · 还剩 ${p.total - p.played} ${u}`;
}

/** 亲手下那一盘「本局」最底下的几行：在比、比完了的那一行、她说的。 */
function handFeed() {
  const h = branch?.hand;
  if (!h) return [];
  if (h.state === "judging") return [{ kind: "her", text: "", thinking: true }];
  const c = contestOf(branch.back, h.turn);
  if (!c?.hand || (h.state !== "won" && h.state !== "lost")) return [];
  const out = [{ kind: "note", text: handLine(branch.xq ? "xiangqi" : "gomoku", c.hand), ...(h.state === "won" ? { stamp: "有理" } : {}) }];
  if (c.hand.speaking && !c.hand.text) out.push({ kind: "her", text: "", thinking: true });
  else if (c.hand.text || c.hand.plain) out.push({ kind: "her", text: c.hand.text ?? c.hand.plain });
  return out;
}

// ── 从这里接着下（指导，不算成绩；下完能回到原来的复盘）─────────────

/** 五子棋换一手：另起一份五子棋从第 from 手以后接着下（指点，不算成绩）；原来那一局停着（park），复盘留着。 */
function tryFromHere() {
  const rv = review;
  if (!rv) return;
  const from = tryFrom(rv);
  if (from === null) return;
  if (rv.game === "xiangqi") return xqTryFrom(rv, from);
  if (rv.game === "go") return goTryFrom(rv, from);
  dropReview();
  gm.park();
  branch = { from, back: rv, gomoku: true, viewing, feed, lastSep };
  viewing = null;
  gmBranch = createGomoku(gmCtx);
  prefs.tab = "game";
  sub = "live";
  savePrefs();
  gmBranch.start("page", { branch: { from, moves: rv.moves, you: rv.you, an: rv.an, plies: rv.plies, notes: rv.notes, inherit: gm.inherit() } });
  $("board").focus({ preventScroll: true });
}

/** 象棋换一手：另起一份象棋从第 from 步以后接着下（指点，不算成绩）；原来那一局、复盘都留着。 */
function xqTryFrom(rv, from) {
  dropReview();
  branch = { from, back: rv, xq: true, viewing };
  viewing = null;
  xqBranch = createXiangqi(altCtx);
  const wrap = $("wrap");
  xqBranch.resize(Math.min(wrap.clientWidth, wrap.clientHeight));
  prefs.tab = "game";
  sub = "live";
  savePrefs();
  xqBranch.start("page", {
    branch: { fen: rv.fen, moves: rv.moves.slice(0, from), her: rv.you === XQ_BLACK ? 0 : XQ_BLACK, handicap: rv.hc.handicap, giver: rv.hc.giver, raws: rv.an.slice(0, from + 1) },
  });
  render();
  $("board").focus({ preventScroll: true });
}

/** 围棋换一手：另起一份围棋从第 from 手以后接着下（指点，不算成绩）；原来那一局、复盘都留着。 */
function goTryFrom(rv, from) {
  dropReview();
  branch = { from, back: rv, go: true, viewing };
  viewing = null;
  goBranch = createGo(altCtx);
  const wrap = $("wrap");
  goBranch.resize(Math.min(wrap.clientWidth, wrap.clientHeight));
  prefs.tab = "game";
  sub = "live";
  savePrefs();
  goBranch.start("page", {
    branch: { size: rv.size, handicap: rv.handicap, komi: rv.komi, moves: rv.moves.slice(0, from), her: rv.you === GO_BLACK ? GO_WHITE : GO_BLACK, raws: rv.an.slice(0, from + 1) },
  });
  render();
  $("board").focus({ preventScroll: true });
}

/**
 * 换一手以后「回到复盘」，棋盘回到复盘了，右边那张笺却还停在对话
 * （dropReview 把 panelView 换成了 talk），笺头「本局 · 复盘 ›」、棋盘却是复盘的局面。回来时笺也回到复盘那一页。
 */
function backToPanel() {
  chatOpen = true;
  panelView = "review";
  queueMicrotask(layout);
}
/** 回到原来的复盘（换一手下没下完都行）。tab：切回「复盘」页。 */
function backToReview(tab = true) {
  if (!branch) return;
  const b = branch;
  // 亲手下没下完 / 还在比就回来了：停，这一手算亲手下过了（没下完）
  if (b.hand) {
    b.hand.stop?.();
    b.hand.stop = null;
    const c = contestOf(b.back, b.hand.turn);
    if (c?.hand && (c.hand.state === "playing" || c.hand.state === "judging")) {
      c.hand.state = "left";
      c.hand.plies = alt().hand?.played ?? c.hand.plies;
    }
  }
  xqBranch?.stop();
  xqBranch = null;
  goBranch?.stop();
  goBranch = null;
  gmBranch?.stop();
  gmBranch = null;
  branch = null;
  viewing = b.viewing;
  // 五子棋：「本局」的记录摆回原来那一局的（围棋、象棋向来留着换一手的那几行）
  if (b.gomoku) {
    feed = b.feed;
    lastSep = b.lastSep;
  }
  send({ type: "view", live: false });
  review = b.back;
  for (const s of Object.values(review.said)) if (!s.final) s.thinking = false;
  review.pending = null;
  if (tab) {
    prefs.tab = "review";
    savePrefs();
    backToPanel();
    reviewTick();
    kickLater(0);
    render();
  }
}

// ── 画 ─────────────────────────────

function statusText() {
  // 新局笺在：这一盘是什么笺上写着，上沿只写「准备好了」
  if (sheetIdle() && !paused) return { text: "准备好了", win: false };
  if (!review && !viewing) {
    if (tip && tip.until > Date.now() && alt().started && !alt().over) return { text: tip.text, win: false };
    const st = alt().statusText();
    // 启蒙、残局、游历：挤的时候退到短的（kinds.js 的 sideShort）
    return st.short ? st : { ...st, short: sideShort(st.text) };
  }
  if (review) {
    // 象棋上沿多一个字（步）、按钮宽：写短一点
    if (review.game === "xiangqi") return { text: `复盘 · ${review.at} / ${review.moves.length} 步`, win: false };
    if (review.game === "go") return { text: `复盘 · ${review.at} / ${review.moves.length} 手`, win: false };
    return { text: `复盘 · 第 ${review.at} / ${review.moves.length} 手`, win: false };
  }
  // 「看那一手」：象棋的记录停在那一步
  if (viewing && seeAt !== null && gameOf(viewing) === "xiangqi") return { text: `记录 · 第 ${seeAt} / ${viewing.moves.length} 步`, win: false };
  return { text: `${whenText(viewing.meta.startedAt)} 的一局`, win: false };
}

function modeLine() {
  if (review) return card.dataset.layout === "narrow" ? "" : "左右键一步步走";
  if (branch?.hand) return handModeLine();
  if (branch) return "换一手 · 指点（不算成绩）";
  if (viewing) {
    const m = viewing.meta;
    const res = m.result === null ? "没下完" : m.result === "draw" ? "和棋" : m.result === "you" ? "你胜" : "她胜";
    const head = m.game === "go" ? `围棋 ${m.size} 路 · ` : m.game === "xiangqi" ? "象棋 · " : "";
    return `${head}${modeText(m.mode, m.level).replace(" ", " · ")} · ${res}（${viewing.moves.length} ${m.game === "xiangqi" ? "步" : "手"}）`;
  }
  // 上沿不写打头的「对弈 · 」：「认真 · 指点」「棋逢对手」「认真 · 9 路」；菜单「新局」后面的小字照旧写全
  return alt().modeLine().replace(/^对弈 · /, "");
}

// ── 菜单里的页放不下（那时是侧边栏）：能滚的那块底下渐隐，浮一个「往下还有」 ──
const SCROLLERS = ["#feed", ".recs", "#p-review", ".rv-moves", "#p-settings", "#p-ai", ".bond", "#primer-page"];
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
  const scrollers = [];
  for (const x of seen) {
    x.el.toggleAttribute("data-more-below", x.below);
    x.el.toggleAttribute("data-more-above", x.above);
    if (x.can) scrollers.push(x);
  }
  pg.toggleAttribute("data-more-below", pgBelow);
  // 复盘那张纸也是：放不下时整张在纸里滚，没到底时底边一层纸色渐隐 +「往下还有 ⌄」（不在侧边栏里，上面那一圈管不到）
  const rvp = $("p-review");
  const rvShown = rvp.parentNode === $("chat-body") && rvp.getClientRects().length > 0;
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
function fitStrip(s) {
  const st = $("status");
  st.title = "";
  if (card.dataset.layout === "narrow") return;
  const mb = $("modeline");
  const bar = $("bar");
  const over = (e) => e.getClientRects().length > 0 && e.scrollWidth > e.clientWidth + 1;
  const tight = () => over(st) || over(mb) || bar.scrollWidth > bar.clientWidth + 1;
  if (!tight()) return;
  if (s.short && s.short !== s.text) {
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
  if (review) mb.textContent = "";
}

/**
 * 她的提议放哪：现在窄窗口挂到第二行状态的右边（上沿放不下）；宽窗口也不占上沿了，
 * 挂到侧边栏她的话底下（#soffer，「她提议」后面）。按钮还是那几个，只是换个地方挂（点了照旧）。
 */
const OFFERS = ["grad", "shift", "hcoffer"];
function placeOffers(narrow) {
  // 「整窗一张棋桌」第一步：没有侧边栏了，宽窗口先挂在左上那一簇里（第二步挪到她那一句底下）
  // 宽窗口挂到她那一句底下（#herline），窄窗口照旧在第二行
  const to = narrow ? $("noffer") : $("herline-offer");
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
  const b = s.boss && !review && !viewing ? s.boss : null;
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

function render() {
  syncMenuPause();
  syncClock();
  syncJourneySky();
  // 菜单开着（含菜单里点进去的页）：「环境」和曲压低、压沉；换了棋种，曲跟着换组
  sound.duck(menuOpen || !!pageNow());
  music.sync();
  const s = statusText();
  $("status").textContent = s.text;
  renderBoss(s);
  // 窄窗口：上沿放不下「对弈 · 棋逢对手」，写在第二行状态后面；上沿那个按钮只写「玩法」
  const ml = modeLine();
  const narrowNow = card.dataset.layout === "narrow";
  // 她的提议（出师、换一档、让子）：先定出不出，再定放哪（窄窗口在第二行，下面那一行的字按剩下的宽排）
  $("grad").hidden = !graduated || prefs.mode !== "guide" || !!viewing || !!review;
  const so = shiftOffer && shiftOffer.game === kind && prefs.mode === "play" && prefs.level !== shiftOffer.level && !viewing && !review ? shiftOffer : null;
  $("shift").hidden = !so;
  if (so) {
    $("shift").textContent = `换成${LEVEL_NAME[so.level]}`;
    $("shift").title = `下一局起用「${LEVEL_NAME[so.level]}」`;
  }
  const ho = hcOffer && kind === hcOffer.game && !viewing && !review && !branch ? hcOffer : null;
  $("hcoffer").hidden = !ho;
  if (ho && ho.game === "go") {
    // 围棋（G4）：「她让 3 子」「你让 2 子」「分先」
    $("hcoffer").textContent = ho.handicap ? `${ho.giver === "her" ? "她" : "你"}让 ${ho.handicap} 子` : "分先";
    $("hcoffer").title = go.inProgress() ? "下一局起照这个让子" : "现在就照这个让子重新开一局";
  } else if (ho) {
    $("hcoffer").textContent = ho.handicap === "none" ? "不让了" : `${ho.giver === "her" ? "她" : "你"}${HANDICAP_NAMES[ho.handicap]}`;
    $("hcoffer").title = xq.inProgress() ? "下一局起照这个让子" : "现在就照这个让子重新开一局";
  }
  placeOffers(narrowNow);
  // 第一格多了「你执什么」；放不下时第二格的条件从后往前去掉，再不行第一格不写执什么（kinds.js 的 fitLine），不截半个词
  const ns = $("nstatus");
  if (narrowNow && ml && !sideMode() && !review && !viewing) {
    ns.textContent = fitLine(s, ml, (t) => ((ns.textContent = t), ns.scrollWidth <= ns.clientWidth + 1));
    ns.title = `${s.text} · ${ml}`;
  } else if (narrowNow && ml && sideMode()) {
    // 启蒙、残局、游历：上沿那一格放不下（只剩「第…」），第二格并进第二行，上沿不写
    ns.textContent = fitSide(s, ml, (t) => ((ns.textContent = t), ns.scrollWidth <= ns.clientWidth + 1));
    ns.title = `${s.text} · ${ml}`;
  } else {
    ns.textContent = narrowNow && s.short && ((ns.textContent = s.text), ns.scrollWidth > ns.clientWidth + 1) ? s.short : s.text;
    ns.title = "";
  }
  $("status").classList.toggle("win", s.win);
  const busy = viewing ? gm.thinking : alt().thinking;
  $("status").classList.toggle("thinking", busy && !paused);
  $("modeline").textContent = narrowNow && ml && sideMode() ? "" : narrowNow && ml && !viewing && !review && !branch ? "玩法" : ml;
  // 悬停写全（宽窗口里也可能截成「……」）
  $("modeline").title = ml ? (sideMode() ? ml : `${ml}（点了改下一局的玩法、难度）`) : "改下一局的玩法、难度";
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
  renderKeys();
  fitStrip(s);
  placeSlips();
  placeGoHint();
  trackMove();
  sendSnap();
  // 只是菜单开着停的：菜单盖着棋盘，收起就接着下，不出「暂停了」那一块
  $("paused").hidden = !paused || pauseWhy() === "menu";
  if (paused) {
    const why = pauseWhy();
    $("paused").dataset.why = why;
    $("paused-why").textContent = why === "you" ? "你按了暂停，棋先停着。" : "电脑全屏了或开着打游戏模式，棋先停着。";
  }
  markOverflow();
}

function renderBoard() {
  if (viewing && !review && gameOf(viewing) === "go") return go.drawRecord(viewing);
  if (viewing && !review && gameOf(viewing) === "xiangqi") return xq.drawRecord(viewing, seeAt);
  if (!viewing && !review) return alt().drawBoard();
  if (review?.game === "go") {
    const rv = review;
    const base = { size: rv.size, handicap: rv.handicap, komi: rv.komi, moves: rv.moves };
    const line = goLineAt(rv);
    if (rv.show === "line" && line) return go.drawReview({ ...base, at: rv.at - 1, line: line.slice(0, 6) });
    return go.drawReview({ ...base, at: rv.at, own: rv.show === "own" ? (rv.an[rv.at]?.own ?? null) : null, good: pointAt(rv)?.kind === "good" });
  }
  if (review?.game === "xiangqi") {
    const rv = review;
    // 揭棋：停在最后一步（这一局下完的样子）时扣着的子是翻开的，同下完那一刻、同看往局（以前下完翻开，
    // 一进复盘又扣回去，看着像闪一下）；往前翻照那时的样子扣着，「全部翻开」照旧
    const base = { fen: rv.fen, moves: rv.moves, you: rv.you, jieqi: rv.jieqi ?? null, reveal: !!rv.reveal || rv.at === rv.moves.length };
    const ply = rv.plies[rv.at];
    if (rv.show === "mate" && rv.mate) return xq.drawReview({ ...base, at: rv.mate.from, line: rv.moves.slice(rv.mate.from) });
    if (rv.show === "line" && ply?.line?.length) return xq.drawReview({ ...base, at: rv.at - 1, line: ply.line.slice(0, 6) });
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
    if (punish) return xq.drawReview({ ...base, at: rv.at, line: punish });
    return xq.drawReview({ ...base, at: rv.at, good: pointAt(rv)?.kind === "good" });
  }
  if (review) {
    const rv = review;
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
        hover: think ? retryHover : null,
        ghost: think ? colorAt(k - 1) : 0,
      });
    }
    const cells = cellsOf(rv.moves, k);
    const last = rv.moves[n - 1];
    const line = k === n && rv.five ? fiveThrough(cells, last % SIZE, Math.floor(last / SIZE), colorAt(n - 1)) : null;
    // 朱圈是正在看的那一手；你这手不好、开着「摆出该下的」时，该下的那一点摆一颗半透明的子、石青虚线圈（三种棋一个画法；只一手不带号）
    const best = rv.show === "line" ? gomokuBest(rv) : null;
    return view.draw({
      cells,
      moves: -1,
      line,
      dots: true,
      lineBy: rv.meta?.result === "her" ? "her" : "you",
      numbers: true,
      moveList: rv.moves.slice(0, k),
      ring: k ? rv.moves[k - 1] : null,
      goodMark: k && pointAt(rv)?.kind === "good" ? rv.moves[k - 1] : null,
      should: best ? [{ s: best.cell, n: 1, color: colorAt(k - 1) }] : (contestLine(rv)?.map((s, j) => ({ s, n: j + 1, color: colorAt(k + j) })) ?? []),
    });
  }
  if (viewing) {
    const cells = new Int8Array(SIZE * SIZE);
    const list = viewing.moves.map((m) => m.cell);
    list.forEach((c, k) => (cells[c] = colorAt(k)));
    const last = list.at(-1);
    const line =
      last !== undefined && viewing.meta.result && viewing.meta.result !== "draw"
        ? fiveThrough(cells, last % SIZE, Math.floor(last / SIZE), colorAt(list.length - 1))
        : null;
    return view.draw({ cells, moves: -1, line, dots: true, lineBy: viewing.meta.result === "her" ? "her" : "you", numbers: true, moveList: list });
  }
}

function setBtn(b, text, { on = true, disabled = false, primary = false } = {}) {
  b.hidden = !on;
  b.textContent = text;
  // fitStrip 挤的时候收成箭头写的名字，每次重摆先清掉
  b.removeAttribute("aria-label");
  b.title = "";
  b.disabled = disabled;
  b.classList.toggle("primary", primary);
}

/** 几种玩法各一句（侧边栏开场那一块）。 */
const MODE_SAY = {
  play: "认真下一盘，难度照你挑的",
  guide: "她看着你下，下坏了拦你一下，能要提示",
  puzzle: "给一个局面，几手内连五",
  primer: "从头教，一课几道小题",
  journey: "一趟六层小关，顶上她当关主",
  jieqi: "除了将帅都扣着，走一步翻一个",
};
const MODE_NAME = { play: "对弈", guide: "指点", puzzle: "残局", primer: "启蒙", journey: "游历", jieqi: "揭棋" };
const INTRO_SAY = { gomoku: "来一盘？想怎么下，在左边挑。", go: "下围棋？左边挑路数、让几子，挑好了就开始。", xiangqi: "来盘象棋？左边挑执红执黑，挑好了就开始。" };

/** 侧边栏开场：没开局、这一局还没话的时候。 */
/**
 * 键盘提示（棋盘下沿那一条 #keyrow；以前在侧边栏那一页最底下）：对弈、指点这里拼，
 * 启蒙、残局、游历问它们自己（keys()）。只写这一盘真能用的；没有就空着（那一条的位置留着，棋盘不跳）。
 */
function keyItems() {
  // 下完了（复盘着这一局也是）回车再来一局——以前写在棋盘下面那一条上
  const doneLive = review ? review.src === "live" : !viewing && !branch && alt().started && alt().over;
  if (doneLive && !primerOn() && !primerGame && $("act3").textContent === "再来一局") return review ? ["← → 一步步看", "回车 再来一局"] : ["回车 再来一局"];
  if (viewing || review) return null;
  if (primerOn()) return pp().keys?.() ?? null;
  const live = alt().started && !alt().over;
  if (!live) return null;
  // 指点局：「H 提示」三种棋都有（五子棋、象棋也接了），象棋还有「T 看被捉的子」
  const guide = prefs.mode === "guide";
  return kind === "xiangqi"
    ? ["方向键 + 回车 走子", "U / Ctrl+Z 悔棋", "Esc 放下", guide && "H 提示", guide && "T 看被捉的子"]
    : ["方向键 + 回车 下子", kind === "go" && "P 停一手", "U / Ctrl+Z 悔棋", guide && "H 提示"];
}
/**
 * 按键提示：棋盘下面那一行不要了（棋盘变大），改成鼠标在棋盘上停一会儿（KEYTIP_MS）浮出一行，
 * 挪开、按下、按键就收；全的写在设置「按键」里。只写这一盘真能用的（keyItems）；没有就不浮。
 */
const KEYTIP_MS = 1200;
let keyTipText = "";
let keyTipT = 0;
function renderKeys() {
  const items = keyItems()?.filter(Boolean) ?? [];
  keyTipText = items.join(" · ");
  const tip = $("keytip");
  if (!keyTipText) hideKeyTip();
  else if (!tip.hidden) tip.textContent = keyTipText;
}
/**
 * 游历一关下完、终局留着：大字和印播完以后，棋盘下沿里面一行「点「下一关」或棋盘往下走」，第三个纸签朱色一晕一晕（.beckon，
 * 动效「少」「关」只描一圈朱边不动）。宽窄窗口都在棋盘上，不靠悬停。键盘提示那一行这时不浮（同一个位置）。
 */
function renderGoHint() {
  const text = primerOn() && !viewing && !review ? (pp().goHint?.() ?? "") : "";
  const live = !!text && !$("board").hidden && !endFx?.live() && !$("seal").classList.contains("waiting");
  // 盘边那个按钮（下一关、看这一趟）照旧亮着招手；题签开着时棋盘下面不再另挂一条字
  const on = live && !wantDesk();
  const hint = $("gohint");
  $("act3").classList.toggle("beckon", live);
  if (!on) {
    hint.hidden = true;
    return;
  }
  if (hint.textContent !== text) hint.textContent = text;
  const was = hint.hidden;
  hint.hidden = false;
  if (was) hideKeyTip();
  placeGoHint();
}
/**
 * 那一行放在棋盘外面，不压子：纸签横着一排（窄窗口）放在纸签上面；竖着一列（宽窗口）放在棋盘下沿外面，放不下就贴着窗口底。
 * placeSlips 摆完纸签再摆一次（render 里纸签在它后面摆）。
 */
function placeGoHint() {
  const hint = $("gohint");
  if (hint.hidden) return;
  const wr = $("wrap").getBoundingClientRect();
  const sr = $("stage").getBoundingClientRect();
  if (!sr.width) return;
  const h = hint.offsetHeight;
  const sl = $("slips").getBoundingClientRect();
  const row = $("slips").dataset.dir !== "v" && sl.width > 0 && sl.top >= sr.bottom - 2;
  const top = row ? sl.top - h - 10 : Math.min(sr.bottom + 6, window.innerHeight - h - 6);
  hint.style.left = `${Math.round(sr.left - wr.left + sr.width / 2)}px`;
  hint.style.top = `${Math.round(top - wr.top)}px`;
}
function hideKeyTip() {
  clearTimeout(keyTipT);
  keyTipT = 0;
  $("keytip").hidden = true;
}
function armKeyTip() {
  clearTimeout(keyTipT);
  keyTipT = setTimeout(showKeyTip, KEYTIP_MS);
}
function showKeyTip() {
  keyTipT = 0;
  if (!keyTipText || $("board").hidden || sheetShown() || !$("gohint").hidden) return;
  const tip = $("keytip");
  tip.textContent = keyTipText;
  tip.hidden = false;
  placeKeyTip();
}
/** 浮在棋盘下沿里面、正中（b：棋盘在 #wrap 里的位置，不给就量）。 */
function placeKeyTip(b) {
  const tip = $("keytip");
  if (!b) {
    const wr = $("wrap").getBoundingClientRect();
    const sr = $("stage").getBoundingClientRect();
    b = { x: sr.left - wr.left, y: sr.top - wr.top, s: sr.width };
  }
  tip.style.left = `${Math.round(b.x + b.s / 2)}px`;
  tip.style.top = `${Math.round(b.y + b.s - tip.offsetHeight - Math.max(6, b.s * 0.02))}px`;
}

function renderIntro() {
  const show = sheetIdle() && sub === "live" && !feed.some((e) => e.kind !== "mv") && !primerAsking;
  $("intro").hidden = !show;
  if (!show) return;
  $("intro-say").textContent = INTRO_SAY[kind];
  const jOpen = kind === "xiangqi" ? !!xqj.data?.open : kind === "gomoku" ? !!gzj.data?.open : !!goj.data?.open;
  const dl = $("intro-modes");
  dl.replaceChildren();
  for (const m of sheetModes(kind, { journeyOpen: jOpen, jieqi: canUse("jieqi") })) {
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
  for (const b of [$("act1"), $("act2"), $("act3")]) {
    const t = b.textContent;
    b.classList.toggle("red", /^(新局|开始|再来一局)$/.test(t));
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
  if (review) {
    const xqr = review.game === "xiangqi";
    setBtn(a1, xqr ? "‹ 上一步" : "‹ 上一手", { disabled: review.at <= 0 });
    setBtn(a2, xqr ? "下一步 ›" : "下一手 ›", { disabled: review.at >= review.moves.length });
    if (review.src === "old") setBtn(a3, "回到这一局 ›");
    else setBtn(a3, "再来一局", { primary: true });
    return;
  }
  if (viewing) {
    setBtn(a1, "看复盘", { disabled: !viewing.moves.length });
    // 象棋：导出棋谱（中文记谱 + PGN）；围棋：SGF（G4）
    setBtn(a2, "导出棋谱", { on: gameOf(viewing) === "xiangqi" || gameOf(viewing) === "go", disabled: !viewing.moves.length });
    setBtn(a3, "回到这一局 ›");
    return;
  }
  alt().renderActs(a1, a2, a3, setBtn, false);
  // 围棋的「停一手」：下着时多一枚纸签
  const ps = alt().passSlip?.() ?? null;
  $("act4").hidden = !ps;
  $("act4").disabled = !!ps?.disabled;
  // 启蒙、残局：「下一课」「下一题」侧边栏有大按钮、棋盘边上有一行，上沿不再放第三个
  const st = primerOn() && !viewing && !review ? pp().nextStep?.() : null;
  if (st && !st.disabled) {
    const name = st.label.replace(/\s*→$/, "");
    for (const a of [a1, a2, a3]) if (a.textContent.replace(/\s*→$/, "") === name) setBtn(a, "", { on: false });
  }
}

// ── 印章、再来一盘、终局卡、「确定吗？」小笺 ───────────────────

/**
 * 一局完了右上角盖一方印：你胜（白文朱印）、她胜、和棋（墨框印）。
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
    // 宽窗口拉开「本局」那张笺（对话、复盘）时它盖住棋盘右沿：印（和跟着它的落款）挪到棋盘左边的桌面上
    //。左边放不下就照旧
    if (chatOpen && card.dataset.layout !== "narrow" && !$("chat").hidden) {
      const sr = $("stage").getBoundingClientRect();
      // 按笺最后停的位置算（它拉开时有滑入动画，中途量的不准）：笺贴着窗口右沿，宽是 placeSlips 给的 --chat-w
      const pw = parseFloat($("chat").style.getPropertyValue("--chat-w")) || 0;
      const paperL = $("wrap").getBoundingClientRect().right - pw - sr.left;
      const flip = -w - 10;
      if (left + w > paperL - 4 && sr.left + flip >= 4) {
        // 左上角是她的罐（棋盒）。先试让到它底下；落款那样会碰到左下的纸签，就试不让（只许蹭着罐沿 8 像素以内）；都不行就不挪（照旧在右边）
        const wr = $("wrap").getBoundingClientRect();
        const sealX = sr.left - wr.left + flip;
        const y0 = sr.top - wr.top + Math.max(2, top - step * 0.5);
        const her = propsLast.reduce((a, p) => (!a || p.y < a.y ? p : a), null);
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
          y = tries.find((t) => !slipsLeft || t + seal.offsetHeight <= sl.top - wr.top - 6);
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
  if (review) {
    const r = review.meta.result;
    if (review.at === review.moves.length) text = r === "you" ? "你胜" : r === "her" ? "她胜" : r === "draw" ? "和棋" : "";
  } else if (viewing) {
    const r = viewing.meta.result;
    text = r === "you" ? "你胜" : r === "her" ? "她胜" : r === "draw" ? "和棋" : "";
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
  const live = !review && !viewing && !branch && (jEnd ? true : !primerOn()) && !primerGame;
  if (!fresh || !text || !live || fresh.game !== kind) return;
  const scene = fresh.result === "you" ? "win" : fresh.result === "draw" ? "draw" : fresh.resigned ? "resign" : "lose";
  // 等这一次 render 画完棋盘（最后一手的落下已经起了），再起大字：它会等那一手落定
  seal.classList.add("waiting");
  // 上沿的结果等大字砸下那一刻再亮；字已经写进 #status，读屏照旧马上念
  holdStatus(true);
  queueMicrotask(() => {
    if (seal.dataset.text === text) {
      // 其实播了，可大字画在棋盘正中，
      // 那张纸盖住棋盘右半边，大字和墨被挡掉一大半。拉开着就先收起来；大字和印播完，autoReview 照旧再拉开、换到复盘
      if (chatOpen) {
        chatOpen = false;
        render();
      }
      // 象棋另在盘面上贴一层很淡的硝烟
      // 游历：一关过了大字写「过」，打通这一趟才是「胜」（jEnd.big）
      endFx = playEnd(feel, { scene, text: jEnd?.big, seal, onDone: renderAgain, onLand: () => holdStatus(false), haze: kind === "xiangqi" });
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
  for (const id of ["status", "nstatus"]) $(id).classList.toggle("hold", on);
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
  const done = over && !primerOn() && !primerGame && !(review && review.src !== "live") && !viewing && !branch && !xqBranch && !goBranch && !endFx?.live() && !$("seal").classList.contains("waiting");
  renderEndCard(done && endCard?.game === kind ? endCard : null);
  renderGoHint();
  if (done && autoReviewArm) {
    autoReviewArm = false;
    queueMicrotask(autoReview);
  }
}

/**
 * 一盘下完的收尾：
 * 甲 侧边栏「对局」页顶上一张题跋笺（书法一行 + 小字一行 + 复盘 · 收进棋谱本）；乙 棋盘上那枚印的正下方竖着一行落款。
 */
function renderEndCard(d) {
  const box = $("endcard");
  const col = $("colophon");
  box.hidden = !d || sub !== "live";
  col.hidden = !d || $("seal").hidden || colophonSqueezed;
  if (!d) {
    box.dataset.key = "";
    return;
  }
  const kept = albumAdded && albumAdded.recordId === recordId ? albumAdded : null;
  const key = [d.game, d.moves, d.result, recordId ?? "", kept?.id ?? "", kept?.error ?? ""].join("|");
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
      prefs.tab = "review";
      savePrefs();
      if (reviewable()) enterReview();
      else render();
    });
    links.append(rv);
    if (recordId) {
      links.append(document.createTextNode(" · "));
      if (kept?.id) links.append(document.createTextNode("收进棋谱本了"));
      else {
        const keep = document.createElement("button");
        keep.type = "button";
        keep.className = "link";
        keep.textContent = "收进棋谱本";
        keep.addEventListener("click", () => send({ type: "album-add", recordId }));
        links.append(keep);
        if (kept?.error) links.append(document.createTextNode(` ${kept.error}`));
      }
    }
    box.append(head, facts, links);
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
  const say = slip.querySelector(".slip-say");
  say.textContent = "确定吗？";
  if (kind === "xiangqi") return renderXqSlip(slip);
  if (kind === "go") return renderGoSlip(slip, say);
  $("slip-go").textContent = "就下这里";
  const at = !viewing ? gmNow().slip() : null;
  slip.hidden = !at;
  if (!at) return;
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
  const at = !viewing && !review ? xqNow().slip() : null;
  slip.hidden = !at;
  if (!at) return;
  $("slip-go").textContent = "就走这步";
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
  const at = !viewing && !review && !primerOn() ? goNow().slip() : null;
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

// ── 菜单里的页：renderSide、棋缘、棋谱本、「本局」那一页 ─────────

function renderSide() {
  // 启蒙里「启蒙」页替掉「复盘」那一格（docs/primer.md §9）
  const pr = primerOn();
  if (pr && prefs.tab === "review") prefs.tab = "primer";
  if (!pr && prefs.tab === "primer") prefs.tab = "game";
  // 调试页：设置里的调试开关打开才有。
  // 存着的是调试页、调试又没开（或者插件的 access 还没到）：这时看设置，存着的不改（开着时重开小窗还回到调试页）
  const tabNow = !Q2.access.debug && prefs.tab === "debug" ? "settings" : prefs.tab;
  paintBondTab();
  $("p-game").hidden = tabNow !== "game";
  $("p-review").hidden = tabNow !== "review";
  $("p-primer").hidden = tabNow !== "primer";
  $("p-bond").hidden = tabNow !== "bond";
  $("p-settings").hidden = tabNow !== "settings";
  $("p-ai").hidden = tabNow !== "ai";
  $("p-debug").hidden = tabNow !== "debug";
  // 她最新的一句：窄窗口棋盘下一行（启蒙里是那一课她说的，写死的提示也算）
  const her = pr ? pp().sayText() : latestHer();
  const node = $("oneline");
  node.textContent = "";
  if (her?.thinking && !her.text) node.append(thinkingNode());
  else if (her) {
    richText(node, her.text);
    node.classList.toggle("plain", !brushable(her.text));
  }
  writeIn(node, her?.text ?? "", false);
  renderGamePage();
  renderReview();
  if (prefs.tab === "primer" && pr) {
    // 长说明（游历的规矩、卡的说明）默认只露一行，点「展开」才全（web/fold.js）
    const page = $("primer-page");
    const focusKey = foldFocusKey(page);
    pp().renderPage(page);
    foldLong(page, { onToggle: markOverflow, focusKey });
  }
  // 窄窗口：题面放在棋盘上面一行（抽屉里是她的话和按钮）
  const pq = $("pq");
  const snap = pr ? pp().snapshot() : null;
  pq.hidden = !(pr && snap.mode !== "list" && (snap.phase === "try" || snap.phase === "puzzle" || snap.phase === "level") && snap.ask);
  pq.textContent = pq.hidden ? "" : snap.ask;
  renderBoardNext();
  renderRetryHint();
  if (prefs.tab === "bond") renderBondPage();
  renderSettings();
}

/**
 * 启蒙、残局做题、游历一关里的题签（#prdesk，docs/primer.md §9.2）：这一题的题面、她讲的、选项、下一步、小圆点（#p-primer 那一页；游历是这一关的规矩、干粮、卡）
 * 摆在桌上——宽窗口棋盘右边（替掉她那一句竖写），窄窗口棋盘下面（替掉题面那一行和她那一句）。
 * 课表、游历舆图和选卡（棋盘藏着）、菜单里点进去的页、新局笺、复盘、看以前的局时不出，#p-primer 回侧边栏（菜单「启蒙 / 残局」那一页照旧是它）。
 */
let deskOn = false;
/** 这一块有题签（启蒙、残局、游历一关，棋盘露着）——不管菜单开没开。 */
function deskKind() {
  const which = sideNow();
  return (which === "primer" || which === "puzzle" || which === "journey") && !$("board").hidden && !!pp().renderPage;
}
/** 题签现在摆不摆：有题签、菜单里没开着哪一页。 */
function wantDesk() {
  return deskKind() && !pageNow();
}
function renderDesk() {
  const on = wantDesk();
  // 菜单里点过别的页（设置、棋录……）再回到棋桌：那一页（prefs.tab）还停在别处，题签那一页没画。回到「启蒙」那一页再画一次
  if (on && prefs.tab !== "primer") {
    prefs.tab = "primer";
    renderSide();
  }
  const desk = $("prdesk");
  const pg = $("p-primer");
  if (on && pg.parentNode !== desk) desk.append(pg);
  if (!on && pg.parentNode !== $("side")) $("side").insertBefore(pg, $("side").querySelector(".page"));
  if (on) pg.hidden = false;
  desk.hidden = !on;
  card.classList.toggle("desk", on);
  if (on) {
    // 题面、她的话都在题签里：窄窗口棋盘上面那一行、下面那一句不再重复
    $("pq").hidden = true;
    $("pq").textContent = "";
  }
  if (on !== deskOn) {
    deskOn = on;
    queueMicrotask(layout);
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

/** 启蒙、残局的「下一步」在棋盘边上那一行（web/next-step.js）：做对了、看完演示、学完一课、多选题点了点以后才有。 */
function renderBoardNext() {
  const b = $("boardnext");
  // 题签开着：「下一步」那个朱签就在题签里（她的话下面），棋盘边上不再挂一条（回车照旧）
  // 有题签的地方（菜单开着、题签暂时收起也算）不挂那一条、也不给它留地方：不然开菜单时棋盘往下让，顶上空一条
  const desk = deskKind();
  const st = primerOn() && !viewing && !review && !sheetShown() && !desk ? pp().nextStep?.() : null;
  // 宽窗口：那一行挪到棋盘上面那一条（位置一直留着，免得出来、收起时棋盘跳）；窄窗口照旧在棋盘上
  const row = $("nextrow");
  // 游历没有「下一步」这一条（pp().nextStep 没有）：不给它留
  const wantRow = card.dataset.layout !== "narrow" && primerOn() && !viewing && !review && !$("board").hidden && !desk && !!pp().nextStep;
  const home = wantRow ? row : $("stage");
  if (b.parentElement !== home) home.append(b);
  if (row.hidden === wantRow) {
    row.hidden = !wantRow;
    queueMicrotask(layout);
  }
  b.hidden = !st || !!st.disabled || $("board").hidden;
  if (b.hidden) return;
  b.textContent = pillText(st);
  b.dataset.at = st.at === "top" || st.at === "river" ? st.at : "bottom";
  b.setAttribute("aria-label", st.label.replace(/\s*→$/, ""));
}

/** 「她和你」页：插件给的照画；点一条看那一局（侧边栏切到「对局 ▸ 以前的」）。 */
function renderBondPage() {
  if (albumAt) {
    renderAlbumPage($("bond"), albumPage && albumPage.id === albumAt ? albumPage : null, {
      exported: albumExported.has(albumAt) ? albumExported.get(albumAt) : undefined,
      inscribing: albumInscribing.has(albumAt),
      hidden: bondHidden(),
      onBack: () => {
        albumAt = null;
        // 棋缘藏着：从「棋录」进来的，回「棋录」
        if (bondHidden()) return openPage("old");
        renderBondPage();
        $("bond").querySelector("button")?.focus();
      },
      onView: (id) => send({ type: "album-open", id, how: "view" }),
      onReview: (id) => send({ type: "album-open", id, how: "review" }),
      onExport: (id) => {
        albumExported.set(id, null);
        send({ type: "album-export", id });
        renderBondPage();
      },
      onRemove: (id) => {
        send({ type: "album-remove", id });
        albumAt = null;
      },
      onInscribe: (id) => {
        albumInscribing.add(id);
        send({ type: "album-inscribe", id });
        renderBondPage();
      },
    });
    return;
  }
  // 手卷上刚走到、还没看过的那一段：这一页看得见时落款、盖印一次（动效「关」直接是盖好的样子）。
  // 看页开没开，不读 #side.inert：这里在 renderSide 里叫，renderMenu 还没把 inert 改成这一次的
  const fresh = bondFresh();
  const visible = sidePageShown();
  if (fresh !== null && visible && !bondCeremony) {
    prefs.bondSeen = fresh;
    savePrefs();
    if (!still()) bondCeremony = { stage: fresh, t0: performance.now() };
    paintBondTab();
  }
  const since = bondCeremony ? performance.now() - bondCeremony.t0 : 0;
  if (bondCeremony && since > CEREMONY_MS) bondCeremony = null;
  renderBond($("bond"), bondData, {
    fresh: bondCeremony?.stage ?? null,
    since,
    album,
    albumExported: albumExported.has("*") ? albumExported.get("*") : undefined,
    onAlbumPick: (id) => openAlbumPage(id),
    onAlbumExportAll: () => {
      albumExported.set("*", null);
      send({ type: "album-export", id: null });
      renderBondPage();
    },
    onRename: (key, name) => send({ type: "opening-rename", key, name }),
    onDropName: (key) => send({ type: "opening-forget", key }),
    onOpen: (id) => {
      sub = "old";
      prefs.tab = "game";
      savePrefs();
      send({ type: "records", offset: 0 });
      send({ type: "record", id });
      render();
    },
    onForget: (id) => send({ type: "bond-forget", id }),
  });
}

/** 手卷上走到了、还没看过的那一段（没有是 null）。 */
function bondFresh() {
  const st = bondData?.bond?.stage;
  if (!Number.isInteger(st) || typeof prefs.bondSeen !== "number") return null;
  return st > prefs.bondSeen ? st : null;
}

/** 棋缘藏起来了（没有模型；插件推来的 access 说的，页面不自己猜，docs/standalone.md §15）。 */
function bondHidden() {
  return !!Q2.access?.hidden;
}

/** 棋缘藏着时棋谱本挂在「棋录」下面（列表在往局下面，点一页照旧在那一页看）；不藏时这里空着。 */
function renderOldAlbum() {
  const box = $("olds-album");
  box.textContent = "";
  box.hidden = !bondHidden();
  if (box.hidden) return;
  renderAlbumList(box, album, {
    hidden: true,
    exported: albumExported.has("*") ? albumExported.get("*") : undefined,
    onPick: (id) => openAlbumPage(id),
    onExportAll: () => {
      albumExported.set("*", null);
      send({ type: "album-export", id: null });
      render();
    },
  });
}

/** 「棋缘」页签上的小朱点：手卷上有刚走到、还没看过的一段（不在这一页时）。 */
function paintBondTab() {
  const on = prefs.tab !== "bond" && bondFresh() !== null;
  // 菜单里「棋缘」那一项带小朱点
  const mb = document.querySelector('#menu [data-go="bond"]');
  mb.classList.toggle("fresh", on);
  if (on) mb.setAttribute("aria-label", "棋缘，有新的");
  else mb.removeAttribute("aria-label");
}

/** 棋谱本的一页：切到「棋缘」页、跟插件要那一页。 */
function openAlbumPage(id) {
  albumAt = id;
  if (!albumPage || albumPage.id !== id) albumPage = null;
  prefs.tab = "bond";
  showTabPage();
  savePrefs();
  send({ type: "album-page", id });
  render();
  $("bond").querySelector(".alb-back")?.focus();
}

/** 「以前的」那一局下面：收进棋谱本（已经在了写「在棋谱本里了 · 去看」；满了挑一页换掉）。 */
function renderAlbumKeep() {
  const box = $("album-keep");
  const rec = viewing;
  box.textContent = "";
  if (!rec || rec.meta?.result == null) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  if (album.list.some((p) => p.id === rec.id)) {
    box.append(document.createTextNode("这一局在棋谱本里了 · "));
    const see = document.createElement("button");
    see.className = "link";
    see.textContent = "去看";
    see.addEventListener("click", () => openAlbumPage(rec.id));
    box.append(see);
    return;
  }
  const mine = albumAdded && albumAdded.recordId === rec.id ? albumAdded : null;
  if (mine?.full) {
    const wrap = document.createElement("div");
    renderAlbumOffer(wrap, mine.full, {
      hidden: bondHidden(),
      onKeep: (recordId, replace) => send({ type: "album-add", recordId, ...(replace ? { replace } : {}) }),
      onDecline: () => {
        albumAdded = null;
        render();
      },
    });
    box.append(wrap);
    return;
  }
  const keep = document.createElement("button");
  keep.className = "link";
  keep.textContent = "收进棋谱本";
  keep.addEventListener("click", () => send({ type: "album-add", recordId: rec.id }));
  box.append(keep);
  if (mine?.error) box.append(document.createTextNode(` ${mine.error}`));
}

/** 设置里会变的说明：收成一行的那几段（fold.js）字写在里面那一层，不冲掉「展开」；写完再量要不要按钮。 */
function setNote(id, text) {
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
function renderNoModel() {
  const box = $("sheet-nomodel");
  const talk = noModel();
  const progs = !engine.programs && !rapfi.programs;
  box.hidden = !talk && !progs;
  if (box.hidden) return;
  const parts = [];
  if (talk) parts.push("没有接模型：她只说写好的台词，不能聊天");
  if (progs) parts.push("对手用自带的算法，接不了 Pikafish、Rapfi");
  $("sheet-nomodel-text").textContent = `${parts.join("；")}。`;
}

/** 她能不能用模型说话、去哪开（设置「今天」那一段；对局页叫不了时「她现在只说台词」的悬停也是这一句）。 */
function modelNote() {
  return !modelAvailable
    ? "没接上模型，她先用台词陪你。"
    : left && !left.ready
      ? "现在叫不了模型（「让她用模型说话」关着、聊天接口用不了，或者全屏），她先用台词陪你。「让她用模型说话」在「扩展 ▸ 小游戏」里开关。"
      : "「让她用模型说话」在「扩展 ▸ 小游戏」里开关。";
}

/** 对话页她的神色（moodOf）：宽窗口在那一行下面、中间一个大字；窄窗口挪进那一行右边（「今天还能说」让出来），不另占一行。 */
function renderMood() {
  const box = $("mood");
  const narrow = card.dataset.layout === "narrow";
  const row = $("p-game").querySelector(".sub2");
  const want = narrow ? row : row.parentNode;
  if (box.parentNode !== want || (!narrow && box.previousElementSibling !== row)) {
    if (narrow) row.insertBefore(box, $("left"));
    else row.after(box);
  }
  const m = sub === "live" && prefs.tab === "game" ? moodOf() : null;
  // 叫不了模型时那一格要说「她现在只说台词」：窄窗口里让给它
  const warn = !!$("left").title;
  box.hidden = !m || (narrow && warn);
  $("left").classList.toggle("yield", narrow && !box.hidden);
  if (box.hidden) return;
  if ($("mood-ch").textContent !== m.ch) {
    $("mood-ch").textContent = m.ch;
    box.classList.remove("turn");
    void box.offsetWidth;
    box.classList.add("turn");
  }
  $("mood-say").textContent = m.say;
}

function renderGamePage() {
  // 在右边「本局」那张笺里时这一页只当对话（棋录那一格是菜单里的；以前 sub 停在 old 时，笺里对话那一页是棋录列表，
  // 复盘压在上面时透出来「留最近 200 局」盖住笺头，切回对话时看到的是往局）
  const shown = chatOpen && !pageNow() && !sheetShown() ? "live" : sub;
  const subNow = prefs.tab === "review" ? "review" : shown;
  for (const b of document.querySelectorAll(".sub2 [data-sub]")) {
    b.classList.toggle("on", b.dataset.sub === subNow);
    b.setAttribute("aria-pressed", String(b.dataset.sub === subNow));
    // 启蒙、残局、游历里没有复盘（那一格是「启蒙」页）
    if (b.dataset.sub === "review") b.hidden = primerOn();
  }
  $("feed").hidden = shown !== "live";
  $("olds").hidden = shown !== "old";
  renderMood();
  $("askbox").hidden = shown !== "live";
  // 没有模型（后台 left 那条说 available: false，比如单独运行）：随便打字问她的输入框不出，「这步怎么样」「提示」这些按钮留着（docs/standalone.md §13）
  $("askform").hidden = noModel();
  const l = $("left");
  l.title = "";
  l.classList.remove("count");
  if (shown === "live" && leftKnown && (!modelAvailable || (left && !left.ready))) {
    // 叫不了模型：照样能问，她用台词回；说一声，悬停写为什么（和设置「今天」那一段同一句）
    l.textContent = "她现在只说台词";
    l.title = modelNote();
    l.classList.remove("low");
  } else if (shown === "old") {
    // 棋录：只说留多少局；「今天还能说」是对话页的
    l.textContent = "留最近 200 局";
    l.classList.remove("low");
  } else if (modelAvailable && left && left.dayMax > 0) {
    // 笺头右上一枚小印式的数：数字大、两边小字（字连起来还是「今日还能说 N 句」）
    const n = document.createElement("b");
    n.textContent = String(left.day);
    l.replaceChildren("今日还能说 ", n, " 句");
    l.classList.add("count");
    l.classList.toggle("low", !!left.low);
  } else l.textContent = shown === "old" ? `留最近 200 局` : "";
  const panel = $("gopanel");
  if (shown === "live") alt().renderPanel(panel);
  else panel.hidden = true;
  // 赌注那一行：这一局在下、没在看别的局
  const wbox = $("wager");
  // 棋缘藏着（没有模型）：没有赌注那一行
  if (shown === "live" && !viewing && !review && !primerOn() && !bondHidden())
    renderWager(wbox, Q2.wager, {
      onSet: (stake) => send({ type: "wager-set", stake }),
      onWelch: () => send({ type: "wager-welch" }),
      onSaid: () => send({ type: "wager-said" }),
      onSwap: () => send({ type: "wager-swap" }),
      onSkip: () => send({ type: "wager-skip" }),
      onGrip: () => send({ type: "wager-grip" }),
      onLine: (line) => send({ type: "wager-line", line }),
      onNick: (name) => send({ type: "wager-nick", name }),
      onInk: (text) => send({ type: "wager-ink", text }),
    });
  else wbox.hidden = true;
  // 棋谱本：一局完了她问收不收（这一局在看、没开下一局时）
  const obox = $("album-offer");
  const justKept = albumAdded?.fromOffer && albumAdded.id ? albumAdded : null;
  if (shown === "live" && !viewing && !review && !primerOn() && (album.offer || justKept))
    renderAlbumOffer(obox, album.offer, {
      hidden: bondHidden(),
      added: album.offer ? (albumAdded?.recordId === album.offer.recordId ? albumAdded : null) : justKept,
      onKeep: (recordId, replace) => {
        albumAdded = { recordId, fromOffer: true };
        send({ type: "album-add", recordId, ...(replace ? { replace } : {}) });
      },
      onDecline: () => send({ type: "album-decline" }),
      onSee: (id) => openAlbumPage(id),
    });
  else obox.hidden = true;
  // 第一次选象棋：她问「会下吗」，三个按钮（docs/primer.md §7.3）
  // 答案在新局笺上；笺不在的时候（很少：比如正看着以前的对局）才在侧边栏
  $("primer-ask").hidden = !(primerAsking && hasPrimer(kind) && shown === "live" && !sheetShown());
  $("primer-ask").setAttribute("aria-label", kind === "go" ? "你会下围棋吗？" : "你会下象棋吗？");
  const live = alt().started;
  if (shown === "live") {
    // 亲手下：比完了的那一行、她说的接在「本局」最底下
    renderFeed($("feed"), branch?.hand ? [...feed, ...handFeed()] : feed, { onSee: seeMove });
    const quick = $("quick");
    // 围棋的快捷问题（G2）：指点「提示 · 这步怎么样」，对弈「这步怎么样 · 我是不是要输了」（和五子棋、象棋一样两个）；停一手在上面那一块
    // 下着的那一盘（围棋在启蒙里时不出）：五子棋、象棋照玩法，围棋不是指点就当对弈
    const a = playNow();
    // 亲手下：不问她（她在罚你，问了等于让她指点）
    const list = a.started && !a.over && !branch?.hand && !(kind === "go" && primerOn()) ? (kind === "go" ? (a.mode === "guide" ? QUICK.guide : QUICK.play) : (QUICK[a.mode] ?? [])) : [];
    if (quick.dataset.list !== list.join("|")) {
      quick.dataset.list = list.join("|");
      quick.textContent = "";
      for (const q of list) {
        const b = document.createElement("button");
        b.className = "chip";
        b.type = "button";
        b.textContent = q;
        b.addEventListener("click", () => (q === "提示" ? playNow().hint() : ask(q, PRESET[q])));
        quick.append(b);
      }
    }
    $("ask").disabled = !live;
    $("ask").placeholder = live ? "和她说…" : "开一局再和她说";
  } else {
    renderRecords($("recs"), records.rows, {
      selected: viewing?.id,
      liveId: alt().started && !alt().over ? recordId : null,
      sealedIds: new Set(Object.values(sealed).flatMap((x) => (x?.recordId ? [x.recordId] : []))),
      now: Date.now(),
      onPick: (id) => send({ type: "record", id }),
      onNew: () => openPage("new"),
    });
    $("recs-more").hidden = records.rows.length >= records.total;
    renderOldAlbum();
    // 点开的那一局在右边那张笺的复盘页里看；这里只是列表（铺满）
    $("oldhead").hidden = true;
  }
}

/** 五子棋复盘：停在你不好的那一手时，该下的那一点（没有回 null）。 */
function gomokuBest(rv) {
  const ply = rv.plies[rv.at];
  return ply && ply.by === "you" && (ply.diff ?? 0) > 3 ? (ply.best.find((b) => b.cell !== ply.cell) ?? null) : null;
}

/**
 * 下着的这一局到现在的「势」：每一手下了以后的局势分（她每手搜过的，上面对你有利），
 * 和复盘同一条线、同一套转折点。没在下（没开局、下完了、复盘、看以前的、换一手、启蒙）回 null。
 * 回 { src: [{ by, score, diff }], unit: "手" | "步", label(point) }。
 */
function liveTrend() {
  if (review || viewing || branch || primerOn()) return null;
  const a = playOf(kind);
  const src = a.trend?.();
  if (!src) return null;
  const unit = kind === "xiangqi" ? "步" : "手";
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
function trendWord(s) {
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
function moodOf() {
  const t = liveTrend();
  if (!t || t.src.length < 2) return null;
  const herThinking = !!playOf(kind).thinking;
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

// ── 复盘页：五子棋、象棋、围棋的复盘和棋录 ──────────────

/** 记谱（象棋、围棋）展开着没有（默认收着一行）。 */
let rvMovesOpen = false;
/** 「这一手」那张小笺（她讲的、你问的、能做的事）：不在 DOM 里时（列表重画会把它摘下来）也拿得到。 */
const rvCard = $("rv-card");

/** 复盘页。小笺先放回列表下面（列表要重画），画完再挂到正看着的那个转折点底下。 */
function renderReview() {
  $("rv-points").after(rvCard);
  renderReviewBody();
  dockCard();
}

/** 正看着的那一手是转折点：小笺挂在那一行底下（那一行展开）；不是：留在列表下面。 */
function dockCard() {
  const li = review ? $("rv-points").querySelector("button.on")?.closest("li") : null;
  for (const x of $("rv-points").querySelectorAll("li.open")) x.classList.remove("open");
  if (!li) return;
  li.classList.add("open");
  li.append(rvCard);
}

function renderReviewBody() {
  // 看以前的局（从棋录挪来）：收进棋谱本、象棋导出
  renderAlbumKeep();
  renderExport();
  const page = $("p-review");
  const rv = review;
  const can = !rv && reviewable();
  page.classList.toggle("dim", !rv && !can);
  $("rv-start").hidden = !can;
  $("rv-try").hidden = !rv;
  $("rv-askform").hidden = !rv;
  fillAsk(rv);
  $("rv-show").hidden = true;
  // 记谱（象棋、围棋）：默认收着，点「记谱 ›」展开
  const hasMoves = rv?.game === "xiangqi" || rv?.game === "go";
  $("rv-moves-t").hidden = !hasMoves;
  $("rv-moves-t").textContent = rvMovesOpen ? "收起记谱" : `记谱 · ${rv?.moves.length ?? 0} ${rv?.game === "xiangqi" ? "步" : "手"} ›`;
  $("rv-moves-t").setAttribute("aria-expanded", String(rvMovesOpen));
  $("rv-moves").hidden = !hasMoves || !rvMovesOpen;
  $("rv-try").textContent = rv?.game === "xiangqi" ? "从这里接着走" : "从这里接着下";
  page.classList.toggle("xq", rv?.game === "xiangqi");
  page.classList.toggle("gor", rv?.game === "go");
  // 没有记录的局（她讲不了）：「这一手」那一块不留空，转折点下面直接是按钮
  page.toggleAttribute("data-quiet", !!rv && !rv.id);
  if (!rv) {
    const sum = $("rv-sum");
    sum.className = "sum";
    const other = viewing ? gameOf(viewing) : kind;
    const unit = other === "xiangqi" ? "步" : "手";
    for (const id of ["rv-chart", "rv-points", "rv-talk", "rv-moves"]) $(id).textContent = "";
    $("rv-slow").hidden = true;
    // 下着的时候：这一局的「势」——一笔水墨的线（复盘那条）、转折点几条；下完了这一页接着就是一步步复盘
    const lt = !can && !branch && !$("p-review").hidden ? liveTrend() : null;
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
    sum.textContent = can ? `这一局 ${can.moves} ${unit}下完了。` : branch ? "正在换一手。" : "一局完了就能复盘。";
    $("rv-note").textContent = can
      ? "棋盘标手数一步步看；转折点她逐个讲，任一步都能换一手接着下。"
      : branch
        ? "下完了点上沿「‹ 回到复盘」。"
        : "复盘里有局势折线、转折点，她逐个讲；往局在「棋录」里点那一局，再点「看复盘」。";
    return;
  }
  if (rv.game === "xiangqi") return renderXqReview(rv);
  if (rv.game === "go") return renderGoReview(rv);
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
  $("rv-try").disabled = tryFrom(rv) === null;
  const done = rv.an.filter(Boolean).length;
  // 复盘里补算用的是哪个引擎（Rapfi，docs/board-games/rapfi.md）：装了 Rapfi 写一句，和象棋那一句一样
  const by = rv.by === "rapfi" ? "复盘用的分析：Rapfi。" : rv.by === "builtin" && (rapfi.installed() || rapfi.state.kind === "error") ? "复盘用的分析：自带引擎。" : "";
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
function renderXqReview(rv) {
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
    // 盘上已经标了 1、2、3……（should-mark.js）：这里只说一句，记谱放悬停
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
  $("rv-try").disabled = tryFrom(rv) === null;
  $("rv-try").title = kind !== "xiangqi" ? "换一手要先点上沿的「象」签" : "";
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
  const revealBtn = $("rv-reveal");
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
  const by = rv.by === "pikafish" ? "复盘用的分析：Pikafish。" : rv.by === "builtin" && (engine.installed() || engine.state.kind === "error") ? "复盘用的分析：自带引擎。" : "";
  $("rv-note").textContent = rv.jieqi
    ? "揭棋的复盘只摆着法：扣着的子照那时的样子（最后一步都翻开），点「全部翻开」看下面是什么。没有分析和转折点（分析会看到暗子）。"
    : (!rv.points ? `她在看这一局…… ${done} / ${n + 1}` : rv.id ? "" : "这一局没有记录，她讲不了，只有算法的标注。") + by;
}

/** 围棋：摆得出「该下的那一路」吗（你这一手是大错、亏了；下之前那个局面算完了、pv 第一手不是你下的那手）。回 pv 或 null。 */
function goLineAt(rv) {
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
function toggleOwn() {
  const rv = review;
  if (!rv || rv.game !== "go") return;
  rv.show = rv.show === "own" ? null : "own";
  prefs.goOwn = rv.show === "own";
  savePrefs();
  rv.lastAct = performance.now();
  render();
}

/** 围棋的复盘页（docs/go.md §3.4）：总评、折线（9 路胜率；13、19 路只给方向）、转折点、这一手、pv 摆出来、形势图、手数（点一手跳过去）。 */
function renderGoReview(rv) {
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
  $("rv-try").disabled = tryFrom(rv) === null;
  $("rv-try").title = kind !== "go" ? "换一手要先点上沿的「围」签" : "";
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
  const ge = goExport && viewing && goExport.id === viewing.id ? goExport : null;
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
        : `存好了：${gw} ${ge.saved[0]}（SGF，Sabaki、KaTrain 能打开）。`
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
    b.textContent = ge.copied ? "复制好了" : "复制 SGF";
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
  const e = xqExport && viewing && xqExport.id === viewing.id ? xqExport : null;
  box.hidden = !e;
  if (!e) return;
  box.textContent = "";
  const line = document.createElement("p");
  line.className = "note";
  const xw = exportWhere(e.how, e.where);
  line.textContent = e.saved
    ? xw === null
      ? NOT_SAVED
      : `存好了：${xw} ${e.saved.join("、")}（PGN 能用别的象棋软件打开）。`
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
    b.textContent = e.copied === what ? "复制好了" : label;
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

/** 新局页上选着的玩法：这种棋没有的（五子棋的启蒙、围棋象棋的残局、还没开的游历、揭棋）按对弈。 */
function modeShown() {
  const g = prefs.game;
  const isGo = g === "go";
  const isXq = g === "xiangqi";
  const jOpen = isXq ? !!xqj.data?.open : isGo ? !!goj.data?.open : !!gzj.data?.open;
  const jqOpen = isXq && canUse("jieqi");
  return (!isXq && !isGo && prefs.mode === "primer") || ((isXq || isGo) && prefs.mode === "puzzle") || (prefs.mode === "journey" && !jOpen) || (prefs.mode === "jieqi" && !jqOpen) ? "play" : prefs.mode;
}

function renderSettings() {
  for (const b of document.querySelectorAll("[data-textsize]")) setRadio(b, b.dataset.textsize === textSize());
  for (const b of document.querySelectorAll("[data-fx]")) setRadio(b, b.dataset.fx === motion());
  for (const b of document.querySelectorAll("[data-sound]")) setRadio(b, b.dataset.sound === (prefs.sound === true ? "on" : "off"));
  $("volume-row").hidden = prefs.sound !== true;
  $("sfx-row").hidden = prefs.sound !== true;
  renderVolume();
  // 「环境」：声音关着时这一行不出现；没挑过就是开
  $("ambient-row").hidden = prefs.sound !== true;
  for (const b of document.querySelectorAll("[data-ambient]")) setRadio(b, b.dataset.ambient === (prefs.ambient !== false ? "on" : "off"));
  // 「曲」：声音关着时这一行不出现；没挑过就是关
  $("music-row").hidden = prefs.sound !== true;
  for (const b of document.querySelectorAll("[data-music]")) setRadio(b, b.dataset.music === (prefs.music === true ? "on" : "off"));
  for (const b of document.querySelectorAll("[data-lighting]")) setRadio(b, b.dataset.lighting === lightingOf());
  const isGo = prefs.game === "go";
  const isXq = prefs.game === "xiangqi";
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
    for (const b of document.querySelectorAll("[data-size]")) setRadio(b, Number(b.dataset.size) === prefs.goSize);
    const max = MAX_HANDICAP[prefs.goSize] ?? 4;
    for (const b of document.querySelectorAll("[data-hc]")) {
      b.hidden = Number(b.dataset.hc) > max;
      setRadio(b, Number(b.dataset.hc) === Math.min(max, prefs.goHandicap));
    }
    for (const b of document.querySelectorAll("[data-giver]")) {
      setRadio(b, b.dataset.giver === prefs.goGiver);
      b.disabled = prefs.goHandicap < 2;
    }
    for (const b of document.querySelectorAll("[data-place]")) setRadio(b, b.dataset.place === prefs.goPlace);
    const hc = Math.min(max, prefs.goHandicap);
    $("hc-note").textContent =
      hc >= 2
        ? `${prefs.goGiver === "you" ? "她执黑" : "你执黑"}，先在星位摆 ${hc} 子，白先下；贴 0.5 目，黑还白 ${hc} 目。${prefs.goSize === 19 && prefs.goGiver === "you" ? "19 路她自己算不太清，默认你让她 3 子。" : ""}`
        : `分先：贴 3¾ 子（7.5 目），一局轮流执黑。9 路最多让 4 子、13 路 5 子、19 路 9 子。`;
    $("engine-note").textContent = "用的是自带引擎：9 路像样，13 路是入门陪练，19 路只够陪新手；路数越大，她每手想得越久。";
  }
  // 最强（X4）：只有象棋的对弈、装了 Pikafish 时出现；选着它时「全力以赴」不亮
  const strongShown = isXq && prefs.mode === "play" && engine.installed();
  $("lv-strong").hidden = !strongShown;
  $("ai-lv-strong").hidden = !strongShown;
  const lvShown = strongShown && prefs.xqStrong ? "strong" : prefs.level;
  for (const b of document.querySelectorAll("[data-level]")) setRadio(b, b.dataset.level === lvShown);
  // 老玩家：她问过一句「要不要换个下法」，「跟着你」那一档点一下（减少动效时不亮，只有那个点；§4.6）
  const offer = prefs.adaptOffered && !prefs.adaptSeen && prefs.level !== "adaptive";
  $("lv-adaptive").classList.toggle("offer", offer);
  if (offer && sheetShown()) offerShown = true;
  // 围棋只有 9 路有「棋逢对手」（13、19 路没有梯子，按认真）
  const goNoAdapt = isGo && prefs.level === "adaptive" && prefs.goSize !== 9;
  const lv = goNoAdapt ? "normal" : prefs.level;
  const notYet = goNoAdapt ? "13、19 路还没有「棋逢对手」，按「认真」下。" : "";
  // 启蒙：象棋、围棋有（五子棋不做）；五子棋选着启蒙时按对弈
  // 启蒙：象棋、围棋有；残局：五子棋有（R1）。选着别的棋那一样时按对弈
  // 游历：五子棋、到了「熟识」才有（§11 第 6 条；插件推来的 open）
  // 游历：五子棋（R2）、象棋（R3）、围棋（R4），到了「熟识」才有
  const jOpen = isXq ? !!xqj.data?.open : isGo ? !!goj.data?.open : !!gzj.data?.open;
  // 揭棋：象棋，到了「老对手」、她提过才有（§3.5；插件推来的 bond-unlocks）
  const jqOpen = isXq && canUse("jieqi");
  const md = modeShown();
  for (const b of document.querySelectorAll("[data-mode]")) {
    setRadio(b, b.dataset.mode === (md === "guide" ? "play" : md));
    b.hidden = (b.dataset.mode === "primer" && !isXq && !isGo) || (b.dataset.mode === "puzzle" && (isXq || isGo)) || (b.dataset.mode === "journey" && !jOpen) || (b.dataset.mode === "jieqi" && !jqOpen);
  }
  // 揭棋的细则：士象自由；让子不用（揭棋不让子）
  $("jq-set").hidden = md !== "jieqi";
  $("lbl-xqhc").parentElement.hidden = md === "jieqi";
  $("xqhc-note").hidden = md === "jieqi";
  $("jq-free").setAttribute("aria-pressed", String(!!prefs.jqFree));
  $("jq-free").classList.toggle("on", !!prefs.jqFree);
  $("jq-note").textContent = prefs.jqFree
    ? "士象自由：翻开的士斜走一格、哪里都能去，翻开的象能过河（网上查到的几家多半这样）。暗着的士、象还是按位置走。下一局起用。"
    : "照象棋本来的规矩：翻开的士只在九宫里斜走（翻在九宫外的走不动），翻开的象不过河。下一局起用。";
  for (const b of document.querySelectorAll("[data-talk]")) setRadio(b, b.dataset.talk === talkLevel);
  const later = kind === "gomoku" && gm.inProgress();
  $("level-note").textContent = isGo
    ? prefs.mode === "guide" && lv === "adaptive"
      ? goAdaptPlan?.guide && prefs.goSize === 9
        ? "指点局里她拦你、给提示用分析；她自己下得比你强一点。"
        : "指点局里她用「手下留情」那档下。"
      : `${playing ? "下一局起用。" : ""}${notYet}`
    : isXq && md === "jieqi"
      ? `${playing ? "下一局起用。" : ""}${lv === "adaptive" ? "揭棋没有「棋逢对手」，按「认真」下。" : ""}`
      : isXq
      ? `${playing ? "下一局起用。" : ""}${notYet}`
      : prefs.mode === "guide" && prefs.level === "adaptive"
        ? adaptPlan?.guide
          ? "指点局里她拦你、给提示用最准的分析；她自己下得比你强一点。"
          : "指点局里她用「认真」那档的分析，在差不多好的几手里挑着下，不抢着赢。"
        : later && prefs.level !== gm.level ? "下一局起用。" : "";
  // 每一档是什么意思：挂在那一档的悬停上（笺上不每次都摆一句）
  for (const b of $("sheet").querySelectorAll("[data-level]")) {
    const l = b.dataset.level;
    b.title = b.hidden
      ? ""
      : isGo
        ? levelNote(l, prefs.goSize)
        : isXq && md === "jieqi"
          ? l === "adaptive"
            ? "揭棋没有「棋逢对手」，按「认真」下。"
            : `${{ easy: "每步约 0.3 秒、往前看两步，在差不多好的几步里随手挑。", hard: "每步约 3 秒。" }[l] ?? "每步约 1.5 秒。"}扣着的子她按还没露面的子的期望算，翻出什么看运气。`
          : isXq
            ? xqLevelNote(l)
            : l === "adaptive"
              ? ADAPT_TIP
              : "";
  }
  const goBusy = primerGame || (go.started && !go.over && go.inProgress() && !primerShown);
  $("mode-note").textContent = isGo
    ? prefs.mode === "journey" && jOpen
      ? `游历：一趟 6 层，死活题、9 路的局、守（救活一块）、茶歇、棋摊，顶上是她当关主；过一关三选一拿一张规则卡，带 3 份干粮，输一关吃一份、这一关重来，吃完这一趟到头。一趟 15–30 分钟，能停，下回接着走。${goBusy ? "这一局下完再换。" : ""}`
      : prefs.mode === "primer"
      ? `启蒙：她从数气教起，一共八课，一课几道小题，题摆在 9 路盘的一角；做不出来她一级一级帮你。第八课和她下一盘 9 路，她让你 4 子。${goBusy ? "这一局下完再换。" : ""}`
      : prefs.mode === "guide"
        ? `她在旁边指点${lv !== "adaptive" ? "，难度照你挑的" : goAdaptPlan?.guide && prefs.goSize === 9 ? "，她下得比你强一点" : "，她用「手下留情」那档下"}；你要下战术上的错（送吃、该逃没逃、逃征子、填眼）时先拦一句「确定吗？」，能要提示、问「这步怎么样」。指点局不算成绩。${goBusy ? "这一局下完再换。" : ""}`
        : ""
    : isXq
      ? md === "jieqi"
        ? `揭棋：将帅明着，别的子都扣着、在原来的位置上洗过；扣着的子按它站的位置走一步就翻开，以后按翻出来的走。被吃的暗子翻开给双方看。她也不知道扣着的是什么，只按还没露面的子算。不能悔棋，没有「棋逢对手」（按认真下）。${xq.started && !xq.over && xq.inProgress() && !primerShown ? "这一局下完再换。" : ""}`
        : prefs.mode === "journey" && jOpen
        ? `游历：一趟 6 层，杀题、局、守、茶歇、棋摊，顶上是她当关主；过一关三选一拿一张规则卡（有的只改你的走法），带 3 份干粮，输一关吃一份、这一关重来，吃完这一趟到头。一趟 15–30 分钟，能停，下回接着走。${xq.started && !xq.over && xq.inProgress() && !primerShown ? "这一局下完再换。" : ""}`
        : prefs.mode === "primer"
        ? `启蒙：她从棋盘教起，一共十课，一课几道小题；做不出来她一级一级帮你。会的课能考一道跳过，学过的能重学。${primerGame || (xq.started && !xq.over && xq.inProgress() && !primerShown) ? "这一局下完再换。" : ""}`
        : prefs.mode === "guide"
        ? `她在旁边指点${lv !== "adaptive" ? "，难度照你挑的" : xqAdaptPlan?.guide ? "，她下得比你强一点" : "，她用「手下留情」那档下"}；你要走坏棋时先拦一句「确定吗？」，能要提示、按 T 看威胁。指点局不算成绩。`
        : ""
      : later && prefs.mode !== gm.mode
      ? "下一局起用。"
      : prefs.mode === "guide"
        ? prefs.level !== "adaptive"
          ? "她在旁边指点，难度照你挑的；你要下坏棋时先拦一句「确定吗？」，能要提示。指点局不算成绩。"
          : adaptPlan?.guide
          ? "她下得比你强一点，不抢着赢；你要下坏棋时先拦一句「确定吗？」，能要提示。指点局不算成绩。"
          : "她在差不多好的几手里挑着下，不抢着赢；你要下坏棋时先拦一句「确定吗？」，能要提示。指点局不算成绩。"
        : prefs.mode === "puzzle"
          ? "残局：给一个局面，你在几手内连五，每一手都要冲四（有的题活三也行），她每一步挑最难缠的挡法。做错了她一级一级帮你：先说方向，再标第一手，再摆一遍。"
          : prefs.mode === "journey" && jOpen
          ? "游历：一趟 6 层，题、局、守、茶歇、棋摊，顶上是她当关主；过一关三选一拿一张规则卡，带 3 份干粮，输一关吃一份、这一关重来，吃完这一趟到头。一趟 15–30 分钟，能停，下回接着走。"
          : prefs.mode === "primer"
          ? "启蒙有象棋、围棋；五子棋按对弈下。"
          : "";
  const round = left && modelAvailable ? `这一局照现在的长度她大约还会自己说 ${left.round} 句。` : "";
  setNote("talk-note", `大错、快赢快输、终局她一定说；${TALK_RULE[talkLevel]}。${round}`);
  const day = $("day");
  const low = $("daylow");
  if (modelAvailable && left && left.dayMax > 0) {
    const used = left.dayMax - left.day;
    day.textContent = `今日还能说 ${left.day} 句（所有小游戏一共 ${left.dayMax} 句）`;
    $("daybar").style.width = `${Math.min(100, (used / left.dayMax) * 100)}%`;
    $("daybar").parentElement.hidden = false;
    low.hidden = !left.low;
    low.textContent =
      left.day > 0
        ? `快用完了：再 ${left.day} 句以后她用台词陪你，明天恢复。上限在「扩展 ▸ 小游戏」里改。`
        : "今天的用完了：她用台词陪你，明天恢复。上限在「扩展 ▸ 小游戏」里改。";
  } else {
    day.textContent = modelAvailable ? "今天还没和她说话。" : "她现在只说台词。";
    $("daybar").parentElement.hidden = true;
    low.hidden = true;
  }
  setNote("model-note", modelNote());
  // 「局后她提一句」是关了棋盘以后她在桌面上说的：没有模型（单独运行，没有桌面）时不出
  $("lbl-aftertalk").parentElement.hidden = noModel();
  // 棋缘藏着：旧记里不出「清掉棋缘」（后台照旧记着，接上模型还在）
  $("clear-bond-row").hidden = bondHidden();
  renderQ3Settings();
  // 「棋伴」底下两项（局后她提一句、她约你下棋）都不出时，标题也不出（单独运行时只剩一个空标题）
  $("set-h-companion").hidden = $("lbl-aftertalk").parentElement.hidden && $("invite-set").hidden;
  renderDebug();
  // 花样：她提过才出现；连珠禁手只给五子棋
  const vshow = { mirror: canUse("mirror"), blitz: canUse("blitz"), series: canUse("series"), renju: canUse("renju") && prefs.game === "gomoku" };
  $("variants").hidden = !Object.values(vshow).some(Boolean);
  for (const k of Object.keys(vshow)) {
    const b = $(`v-${k}`);
    b.hidden = !vshow[k];
    b.classList.toggle("on", !!prefs[k]);
    b.setAttribute("aria-pressed", String(!!prefs[k]));
  }
  for (const b of document.querySelectorAll("[data-aftertalk]")) setRadio(b, (b.dataset.aftertalk === "on") === (prefs.afterTalk !== false));
  $("stats").textContent = statsText();
}

/** 设置最底下「调试」开关、调试页的「把棋缘当作」（从设置挪来），上沿的「调试」印（插件推来的 access 说开没开；页面不自己算）。 */
function renderDebug() {
  const a = Q2.access;
  const on = !!a.debug;
  $("debug-mark").hidden = !on;
  // 单独运行、地址没带 ?debug：设置里没有调试开关（插件推来的 debuggable，docs/standalone.md §21）
  $("debug-set").hidden = a.debuggable === false;
  $("debug-on").checked = on;
  const as = a.as ?? null;
  for (const b of document.querySelectorAll("[data-debugas]")) setRadio(b, b.dataset.debugas === (as === null ? "real" : String(as)));
  $("debug-note").textContent = on ? `她照这时的棋缘说话（开局那句、语气）；换了以后下一局开局她说一次。实际是「${STAGE_NAMES[a.real] ?? ""}」。` : "";
  syncDebugPanel(on);
}
// 调试页（web/debug-panel.js）：调试开着才 import、挂上；关掉就拆（光回到实际、停计时器），关着时什么都不加载、不跑
/** @type {{ refresh(): void, destroy(): void, longs(): { at: number, ms: number }[] } | null} */
let debugPanel = null;
let debugLoading = false;
function syncDebugPanel(on) {
  if (!on) {
    debugPanel?.destroy();
    debugPanel = null;
    return;
  }
  if (debugPanel) return debugPanel.refresh();
  if (debugLoading) return;
  debugLoading = true;
  import("./debug-panel.js")
    .then(({ mountDebugPanel }) => {
      debugLoading = false;
      // 加载的这一会儿又关掉了
      if (!Q2.access.debug || debugPanel) return;
      debugPanel = mountDebugPanel($("debug-tools"), {
        stage: $("ktip").parentElement,
        lighting,
        feel,
        api: sceneApi,
        soundOn: () => prefs.sound === true,
        // 「播一遍」：先把现在的几盘原样收起来，接下来摆的那一盘（摆局面里 startGame 一次）不发对局消息给插件；播完摆回去
        rehearse: () => beginRehearsal(),
        // 定品：升品 / 降品交给插件（现在这种棋的；只在调试里，不改存档）
        pin: (dir) => send({ type: "debug-pin", dir, game: kind }),
        replayed: () => afterRehearsal(),
        // 曲：临时指定一组（不改设置；关掉调试时 destroy 回到跟着时辰）
        music: {
          force: (k) => music.force(k),
          forced: () => music.forced(),
          on: () => prefs.sound === true && prefs.music === true,
        },
        rites: {
          greet: () => {
            playGreet();
          },
          // 手卷上现在那一段再落款、盖印一次：切到棋缘页
          seal: () => {
            if (!Number.isInteger(bondData?.bond?.stage)) return;
            prefs.tab = "bond";
            bondCeremony = still() ? null : { stage: bondData.bond.stage, t0: performance.now() };
            render();
          },
        },
        onScene: () => {
          // 摆好了就收起菜单回到棋桌（看得见棋盘、那一行字和「她走」）
          if (menuOpen || menuPage) closeMenu();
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
    for (const b of document.querySelectorAll("[data-invite]")) setRadio(b, b.dataset.invite === (prefs.invite ?? "sometimes"));
    const how = { often: "一天最多两次、一周五次", sometimes: "一天最多一次、一周三次", never: "她不约你" }[prefs.invite ?? "sometimes"];
    const stop = inviteView.stopped ? "你拒了她三次，她不再约了；你自己开一局就恢复。" : "";
    setNote("invite-note", prefs.invite === "never"
        ? `${how}。`
        : `${how}；全屏、专注、免打扰、打游戏、不在电脑前、23 点以后都不约。${stop}现在只在你打开棋盘开局时她提一句；桌面上约你要等 Cirra 主程序支持。`);
  }
}

/** 象棋那几项：执红执黑、让子、谁让谁、坐标写法。 */
function renderXqSettings(playing) {
  for (const b of document.querySelectorAll("[data-xqhc]")) setRadio(b, b.dataset.xqhc === prefs.xqHandicap);
  for (const b of document.querySelectorAll("[data-xqgiver]")) {
    setRadio(b, b.dataset.xqgiver === prefs.xqGiver);
    b.disabled = prefs.xqHandicap === "none";
  }
  for (const b of document.querySelectorAll("[data-xqcoords]")) setRadio(b, b.dataset.xqcoords === prefs.xqCoords);
  const hc = prefs.xqHandicap;
  const who = prefs.xqGiver === "you" ? "你让她" : "她让你";
  const what = { knight: "一匹马", knights: "两匹马", rook: "一个车", rookKnight: "左车和右马" }[hc];
  $("xqhc-note").textContent =
    hc === "none"
      ? `不让子。${{ random: "谁执红先走开局时随机。", first: "你执红先走。", second: "你执黑，她先走。" }[sideOf(prefs, "xiangqi")]}`
      : hc === "first"
        ? `${who}先：${prefs.xqGiver === "you" ? "她" : "你"}执黑，但是先走。${playing ? "下一局起用。" : ""}`
        : `${who}${what}：开局拿掉让子那一方的（马、车是她自己左手边的）。让子局不按开局库走。${playing ? "下一局起用。" : ""}`;
  renderEngine();
  renderGmEngine();
}

/**
 * 「对手」那一页（docs/standalone.md §10、§14）：难度（同新局页那一个，按棋种记）、象棋引擎和每步分析（没有形势条）、她的话和今天。
 * 象棋的那几项只在象棋时出；起不了程序（后台 xq-engine 那条 programs: false，比如网页版）时 Pikafish 那一块换成一行说明。
 */
function renderAiPage(isXq) {
  const k = prefs.game;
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
  $("ai-ana-note").textContent = isXq
    ? "每步分析：用 Pikafish 时每一步算多久，越久越准。"
    : isGm
      ? "五子棋对局里的分析用自带的引擎；复盘、争一手装了 Rapfi 就用它，没有要设的。"
      : `${KIND_NAME[k] ?? ""}的分析用自带的引擎，没有要设的。`;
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
    idle: "填好了，开五子棋局时她先检查一遍 Rapfi。",
    checking: "在检查 Rapfi……",
    ok: `能用：${rapfiLabel(st)}。复盘、争一手都用它；对局里的分析和她落子还是自带引擎。`,
    error: st.kind === "error" ? `用不了：${st.note}。现在用自带引擎。` : "",
  }[st.kind] ?? "";
  $("gmeng-state").textContent = text;
  $("gmeng-state").classList.toggle("bad", st.kind === "error");
  for (const b of document.querySelectorAll("[data-gmeng]")) setRadio(b, (b.dataset.gmeng === "on") === (c.on !== false));
  const path = $("gmeng-path");
  if (document.activeElement !== path) path.value = c.path ?? "";
  $("gmeng-how").hidden = st.kind === "ok" || st.kind === "checking";
  $("gmeng-onoff").hidden = !c.path;
  const found = rapfi.found;
  $("gmeng-found").hidden = !found;
  $("gmeng-found").textContent = found ? (found.length ? `找到了：${found.join("；")}` : "常见位置里没找到，把程序的完整路径贴到上面。") : "";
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
    idle: "填好了，开象棋局时她先检查一遍 Pikafish。",
    checking: "在检查 Pikafish……",
    ok: `能用：${engineLabel(st)}。对局里的分析、复盘都用它；她落子还是自带引擎（「最强」那档除外）。`,
    error: st.kind === "error" ? `用不了：${st.note}。现在用自带引擎。` : "",
  }[st.kind] ?? "";
  $("xqeng-state").textContent = text;
  $("xqeng-state").classList.toggle("bad", st.kind === "error");
  for (const b of document.querySelectorAll("[data-xqeng]")) setRadio(b, (b.dataset.xqeng === "on") === (c.on !== false));
  for (const b of document.querySelectorAll("[data-xqengms]")) setRadio(b, Number(b.dataset.xqengms) === c.ms);
  const path = $("xqeng-path");
  const nnue = $("xqeng-nnue");
  if (document.activeElement !== path) path.value = c.path ?? "";
  if (document.activeElement !== nnue) nnue.value = c.evalFile ?? "";
  // 没装过、或者用不了：三步说明；能用了收起来
  $("xqeng-how").hidden = st.kind === "ok" || st.kind === "checking";
  $("xqeng-steps").hidden = !c.path || !engine.programs;
  // 还没填程序：开关先不出（没得开）
  $("xqeng-onoff").hidden = !c.path;
  const found = engine.found;
  $("xqeng-found").hidden = !found;
  $("xqeng-found").textContent = found ? (found.length ? `找到了：${found.join("；")}` : "常见位置里没找到，把程序的完整路径贴到上面。") : "";
  $("xqeng-note").textContent = "插件不带、也不帮你下载 Pikafish：它是开源程序（GPL v3），网络文件另有许可（不许商用），你自己装、自己用。它只在下象棋时起，关了棋盘就结束；不联网、不开端口。";
}

function setRadio(b, on) {
  b.classList.toggle("on", on);
  b.setAttribute("aria-checked", String(on));
}

function statsText() {
  if (!stats) return "";
  // 象棋「跟着你」单独一栏
  if (prefs.game === "xiangqi") {
    const g = stats.xiangqi;
    const lvXq = prefs.level;
    // 最强（X4）另记一栏
    const strong = prefs.xqStrong && engine.installed();
    const s = strong ? g?.strong : g?.levels?.[lvXq];
    const total = s ? s.you + s.her + s.draw : 0;
    const head = `象棋 · ${strong ? "最强" : LEVEL_NAME[lvXq]}`;
    if (!total) return `${head}：还没下过`;
    const streak = !strong && lvXq !== "easy" && g.streak >= 2 ? ` · ${g.streak} 连胜` : "";
    const fast = g.fastestMate ? ` · 最快 ${g.fastestMate} 步将死她` : "";
    return `${head}：你赢 ${s.you}、她赢 ${s.her}${s.draw ? `、和 ${s.draw}` : ""}，胜率 ${Math.round((s.you / total) * 100)}%${streak}${fast}`;
  }
  if (prefs.game === "go") {
    // 9 路「棋逢对手」单独一栏；13、19 路按认真那一栏
    const lvGo = prefs.level === "adaptive" && prefs.goSize !== 9 ? "normal" : prefs.level;
    const g = stats.go?.[prefs.goSize];
    const s = g?.levels?.[lvGo];
    const total = s ? s.you + s.her + s.draw : 0;
    const head = `围棋 ${prefs.goSize} 路 · ${LEVEL_NAME[lvGo]}`;
    if (!total) return `${head}：还没下过`;
    const streak = lvGo !== "easy" && g.streak >= 2 ? ` · ${g.streak} 连胜` : "";
    return `${head}：你赢 ${s.you}、她赢 ${s.her}${s.draw ? `、和 ${s.draw}` : ""}，胜率 ${Math.round((s.you / total) * 100)}%${streak}`;
  }
  if (prefs.mode === "guide") {
    const g = stats.guide ?? { you: 0, her: 0, draw: 0 };
    return g.you + g.her + g.draw ? `指点：你赢 ${g.you}、她赢 ${g.her}${g.draw ? `、和 ${g.draw}` : ""}（不算成绩）` : "指点：还没下过";
  }
  const s = stats.levels[prefs.level] ?? { you: 0, her: 0, draw: 0 };
  const total = s.you + s.her + s.draw;
  const rate = total ? `，胜率 ${Math.round((s.you / total) * 100)}%` : "";
  const streak = prefs.level !== "easy" && stats.streak >= 2 ? ` · ${stats.streak} 连胜` : "";
  return total
    ? `${LEVEL_NAME[prefs.level]}：你赢 ${s.you}、她赢 ${s.her}${s.draw ? `、和 ${s.draw}` : ""}${rate}${streak}`
    : `${LEVEL_NAME[prefs.level]}：还没下过`;
}

/** 这一局的按钮那一行：盘边至少多高（根字号的倍数：字 1.5rem 加上下留白，字离棋盘下沿要有一截；web/board-edge.js）、写在课表和舆图底下时占多高。
 * 和棋盘菜单页并排时（和她说话那一页）棋盘右边再让出的宽 PANEL_GAP。 */
const SLIP_EDGE_EM = 3;
/** 窄窗口（手机）盘边窄一点：多了棋盘网格就太小。 */
const SLIP_EDGE_EM_NARROW = 2.6;
const SLIP_ROW = 50;
const PANEL_GAP = 48;
/** 左上那一簇占多宽、多高（宽、中窗口）；窄窗口上面让多少（那一簇 + 第二行）；棋盘下面她那一句多高。 */
const CLUSTER_W = 190;
const CLUSTER_H = 46;
const CLUSTER_N = 84;
/** 窄窗口课表、舆图那几页底下让出的高：她那一句（最多两行）+ 纸签一行。 */
const NARROW_LIST_FOOT = 92;
/** 课表、游历舆图、选卡那一块开着（不是方的棋盘）。 */
const listShown = () => !$("primer-list").hidden;
const ONELINE_H = 36;
/** 窗口右沿那一条竖写的「对话记录」占多宽：棋盘、纸签、她那一句都让开它。
 * 大窗口里字过了 26px 宽的签（「本局」被裁），跟着字号宽：和 table.css 的 --tab 同一个式子 max(26px, 1.75rem)。 */
const rootEm = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 12;
const chatTab = () => Math.max(26, rootEm() * 1.75);
/** 「本局」那张笺（宽、中窗口）多宽：这么多个根字号（rem），最多窗口宽的这么多（以前是窗口宽的 0.34、最宽 380）。 */
const CHAT_EM = 27;
const CHAT_MAX_K = 0.4;
/** 窄窗口复盘：棋盘缩到窗口高的这么多以上，下面是复盘那张笺（以前笺从棋盘一半往下盖）。 */
const RV_NARROW_TOP = 0.52;
/** 题签（#prdesk）：宽窗口最窄多少个根字号、离棋盘多远；窄窗口棋盘最多占到窗口高的多少（下面是题签）。 */
const DESK_EM = 24;
const DESK_GAP = 16;
const DESK_NARROW_TOP = 0.6;
const deskMin = () => Math.max(230, Math.round(rootEm() * DESK_EM));
/** 上一次 layout 时是不是在复盘（换了才播棋盘缩放的过渡）。 */
let rvWas = false;
/** 上次 layout 给那一簇让的那一条（rt）和算它用的量：那一簇的字变长了（游历「过了 0 关 · 0 分钟 · 干粮 3 份」这类在 layout 之后才写上），重算一次 */
let layoutTop = null;
function layout() {
  const narrow = card.clientWidth < NARROW;
  card.dataset.layout = narrow ? "narrow" : "wide";
  // 拖窄、拖宽时提议跟着换地方（不等下一次 render）
  placeOffers(narrow);
  renderSide();
  const wrap = $("wrap");
  const stage = $("stage");
  // 光照层开着时盘往里收一点：四边露出一圈桌子，盘在桌上的投影看得见
  const inset = lighting.on() ? LIT_INSET : 1;
  // 这一局的纸签放在棋盘边的桌面上。宽窗口先看棋盘右边的桌面立不立得下一列竖签，
  // 立不下：窗口偏高就放到下面横着一排，偏宽就给右边让出一列；窄窗口放在棋盘下面。让出来的地方用 #stage 的外边距（棋盘照旧居中）
  const W = wrap.clientWidth;
  const H0 = wrap.clientHeight;
  // 「整窗一张棋桌」：#wrap 就是整个窗口。左上那一簇（枰、三枚签、状态）和棋盘的左上角撞上时上面让一条；
  // 棋盘下面让一行给她最新那一句（宽、中窗口）；窄窗口上面让出那一簇和第二行
  const nat0 = Math.min(W, H0) * inset;
  // 那一簇有多宽：量（状态、玩法、提议的字长短不一）；量不到用 CLUSTER_W
  const wl = wrap.getBoundingClientRect().left;
  const cw = Math.max(0, ...[...$("bar").children].filter((c) => c.getClientRects().length && !c.classList.contains("acts")).map((c) => c.getBoundingClientRect().right - wl));
  const rt = narrow ? CLUSTER_N : (W - nat0) / 2 < (cw || CLUSTER_W) + 8 && (H0 - nat0) / 2 < CLUSTER_H ? CLUSTER_H : 0;
  layoutTop = { rt, W, H0, nat0, narrow };
  const rb = narrow ? 0 : ONELINE_H;
  // 课表、游历舆图、选卡那一页（#primer-list，不是方的棋盘，字有多长它就多高）：上面总是让出那一簇，高不超过剩下的（多了自己滚）。
  // 以前它按内容撑高、在 #wrap 里竖着居中，顶到上沿那一行底下
  wrap.style.setProperty("--list-top", `${narrow ? CLUSTER_N : CLUSTER_H}px`);
  // 窄窗口底下让出她那一句和纸签那一行（宽、中窗口它们在旁边）
  wrap.style.setProperty("--list-h", `${Math.max(120, H0 - (narrow ? CLUSTER_N + NARROW_LIST_FOOT : CLUSTER_H + SLIP_ROW) - 8)}px`);
  const H = H0 - rt - rb;
  const nat = Math.min(W, H) * inset;
  // 按钮一律横着一行，写在棋盘下沿的盘边里（以前宽窗口竖着一列立在棋盘左边）
  const dir = "h";
  // 和她说话、复盘那一页（宽、中窗口）：棋盘往左让出右边那一条（要看着棋盘）
  const menuPanel = !narrow && typeof menuPage !== "undefined" && PANEL_PAGES.includes(menuPage) ? Math.round(Math.min(420, W * 0.4)) : 0;
  // 复盘在右边「本局」那张笺里：棋盘往左让出整张笺（宽同 placeSlips 里笺的宽），书签照旧挂在笺左边
  // 复盘时棋盘不动，复盘那张笺浮在右边
  // （placeSlips 里笺只占棋盘右边空出来的桌面）；以前棋盘往左让出整张笺。窄窗口棋盘缩到上面那一截，笺在下面
  const rvOpen = chatOpen && panelView === "review" && !!review && !menuPanel;
  // 窄窗口：「本局」那张笺开着（对话、复盘一样）就摆在棋盘下面，棋盘缩到上面那一截；以前只有复盘这样，对话从右边盖住整个棋盘
  const lowPaper = narrow ? chatOpen && !$("chat").hidden && !menuPanel : rvOpen;
  const panel = menuPanel;
  // 窄窗口拉开、收起笺时棋盘大小变了：记下原来的位置，换完播一下缩放（动效「少」「关」直接到位）
  const flip = narrow && lowPaper !== rvWas && motion() === "normal" ? $("board").getBoundingClientRect() : null;
  rvWas = lowPaper;
  card.style.setProperty("--panel-w", `${panel}px`);
  // 对话记录收在右沿（那一条竖写的字），棋盘那一块右边让出它（和她说话、复盘那一页时不出）
  const tab = menuPanel ? 0 : chatTab();
  let rx = panel + tab;
  let ry = 0;
  let side;
  if (!narrow && !panel) {
    // 棋盘不居中：左边那条桌面约占空出来的三分之一（她的棋罐），右边留给她那一句、你的棋罐、「本局」
    side = Math.floor(Math.min(W - tab - 8, H - ry) * inset);
    // 题签（启蒙、残局做题）：右边至少让出 deskMin() 宽，放不下棋盘就小一点
    const dm = deskOn ? deskMin() : 0;
    if (dm) side = Math.max(Math.min(side, 200), Math.min(side, W - tab - dm - DESK_GAP * 2 - 8));
    const free = Math.max(0, W - tab - side);
    let L = Math.min(free / 2, Math.max(8, Math.round(free * 0.34)));
    if (dm) L = Math.max(8, Math.min(L, free - dm - DESK_GAP * 2));
    rx = tab + Math.max(0, free - 2 * L);
    stage.style.marginRight = rx ? `${Math.round(rx)}px` : "";
  } else {
    stage.style.marginRight = rx ? `${rx + (panel ? PANEL_GAP : 0)}px` : "";
    side = Math.floor(Math.min(W - rx - (panel ? PANEL_GAP : 0), H - ry) * inset);
    // 窄窗口复盘：笺在下面，棋盘缩到上面那一截（不被笺盖住）
    if (narrow && lowPaper) side = Math.min(side, Math.floor(H0 * RV_NARROW_TOP - rt - 8));
    // 窄窗口做题：题签在棋盘下面，棋盘最多到窗口高的 DESK_NARROW_TOP
    else if (narrow && deskOn) side = Math.max(Math.min(side, 220), Math.min(side, Math.floor(H0 * DESK_NARROW_TOP - rt - 8)));
  }
  $("slips").dataset.dir = dir;
  setSlipEdge(rootEm() * (narrow ? SLIP_EDGE_EM_NARROW : SLIP_EDGE_EM));
  stage.style.marginTop = rt ? `${rt}px` : "";
  stage.style.marginBottom = (ry && !narrow) || rb ? `${(narrow ? 0 : ry) + rb}px` : "";
  view.resize(side);
  lighting.resize();
  feel.resize(side);
  warmEnd(side, feel.colors());
  go.resize(side);
  goBranch?.resize(side);
  xq.resize(side);
  xqBranch?.resize(side);
  xqp.resize(side);
  xqj.resize(side);
  goj.resize(side);
  gop.resize(side);
  render();
  if (flip && flip.width) {
    const now = $("board").getBoundingClientRect();
    if (now.width && Math.abs(now.width - flip.width) > 1) {
      const k = flip.width / now.width;
      const a = stage.animate(
        [{ transformOrigin: "50% 0", transform: `translate(${flip.left - now.left}px, ${flip.top - now.top}px) scale(${k})` }, { transformOrigin: "50% 0", transform: "none" }],
        { duration: 340, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)", id: "rv-flip" },
      );
      a.addEventListener("finish", () => placeSlips());
    }
  }
}

/**
 * 纸签、「下完了 · 再来一盘」、桌上的摆件放哪（每次 render 完量一次，便宜）：都按棋盘（#stage）在 #wrap 里的位置算。
 * 竖签：棋盘右边那条桌面的正中，底和棋盘底齐；横签：棋盘下面那条桌面的正中。「再来一盘」那一条贴在棋盘下沿外面。
 */
const darkTheme = () => document.documentElement.dataset.theme === "dark";
let propsDirty = false;
/** 窄窗口她那一句浮几秒。 */
const ONE_FADE = 6000;
let oneSeen = "";
let oneT = 0;
const slipsMotion = slipsAnim({ motion });
function placeSlips() {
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
  const b = st.getAnimations().some((a) => a.id === "rv-flip") && st.offsetParent === wrap ? { x: st.offsetLeft, y: st.offsetTop, s: st.offsetWidth } : { x: sr.left - wr.left, y: sr.top - wr.top, s: sr.width };
  const slips = $("slips");
  // 第一个看得见的按钮（换玩法的显隐在 renderKinds 里定，所以在这里量）
  const vis = [...slips.children].filter((b) => !b.hidden && b.getClientRects().length && b.textContent.trim());
  for (const b of slips.children) b.classList.toggle("first", b === vis[0]);
  const narrow = card.dataset.layout === "narrow";
  // 这一行按钮写在棋盘外框线和画布下沿之间那一条盘边里（web/board-edge.js：layout 让棋盘留够这一条，棋盘画的时候报它从哪儿起）
  const lineY = slipLine(b.s) ?? b.s - slipEdge();
  const band = Math.max(0, b.s - lineY);
  st.style.setProperty("--slip-edge", `${Math.round(band)}px`);
  // 左右在外框里；下完了竖在棋盘右沿上的印、落款（窄窗口）挡着时，在它左边
  const L = b.x + band;
  let R = b.x + b.s - band;
  slips.classList.remove("tight");
  let sh = slips.offsetHeight;
  const rowY = b.y + lineY + Math.max(0, (band - sh) / 2);
  // 宽窗口「本局」那张纸拉开时盖住棋盘右沿：这一行停在纸的左边
  const chEl = $("chat");
  if (!narrow && chatOpen && !chEl.hidden) {
    const cr = chEl.getBoundingClientRect();
    if (cr.width) R = Math.min(R, cr.left - wr.left - chatTab() - 6);
  }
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
  // 她最新那一句：棋盘下面（宽、中窗口让出来的那一行；窄窗口在纸签上面）。窄窗口：新的一句浮在那一抹墨上，ONE_FADE 毫秒后淡掉
  const one = $("oneline");
  if (narrow) {
    const t = one.textContent;
    if (t !== oneSeen) {
      oneSeen = t;
      one.classList.remove("faded");
      clearTimeout(oneT);
      if (t) oneT = setTimeout(() => one.classList.add("faded"), ONE_FADE);
    }
  }
  // 高只量一次、在改 top 之前（改了 top 再读 offsetHeight 要多排一次版）
  const oneH = one.offsetHeight;
  // 它不在 #wrap 里：按它自己的容器换算（窄窗口上沿那一段字折成几行时 #wrap 往下挪，以前那一句跟着压到棋盘里）
  const oneP = one.offsetParent?.getBoundingClientRect();
  const oneDy = oneP ? wr.top - oneP.top : 0;
  one.style.top = `${Math.round(oneDy + (narrow ? b.y + b.s + 6 : Math.min(H - oneH - 2, b.y + b.s + 4)))}px`;
  // 课表、游历舆图、选卡（#primer-list，不是方的）：没有盘边，按钮在这一块底下正中。
  // 窄窗口她那一句也按这一块真的底边摆（以前拿它的宽当棋盘边长，「棋盘下面」算到了舆图中间）；
  // layout 给 --list-h 时在底下让出了这几行（窄窗口 NARROW_LIST_FOOT、宽窗口 SLIP_ROW）
  if (listShown()) {
    slips.classList.remove("tight");
    sw = slips.offsetWidth;
    sh = slips.offsetHeight;
    const bottom = b.y + sr.height;
    sx = b.x + sr.width / 2 - sw / 2;
    sy = Math.min(H - sh - 4, bottom + 6);
    if (narrow) {
      one.style.top = `${Math.round(oneDy + bottom + 6)}px`;
      sx = W / 2 - sw / 2;
      sy = Math.min(H - sh - 4, bottom + 6 + (one.textContent ? oneH + 8 : 0));
    }
  }
  // 题签：宽窗口在棋盘右边（上沿和棋盘齐，下面让出你那只罐 / 盒）；窄窗口在纸签那一行下面到窗口底
  const desk = $("prdesk");
  if (!desk.hidden) {
    if (narrow) {
      const top = Math.round(Math.max(b.y + b.s + 6, sy + sh + 6));
      desk.style.left = "8px";
      desk.style.width = `${Math.max(160, W - 16 - chatTab())}px`;
      desk.style.top = `${top}px`;
      desk.style.maxHeight = `${Math.max(90, H - top - 8)}px`;
    } else {
      const x = b.x + b.s + DESK_GAP;
      const w = Math.max(160, Math.min(rootEm() * 34, W - x - chatTab() - DESK_GAP));
      const bottom = Math.max(b.y + 160, rightPropTop(kind, b.s, H) - 12);
      desk.style.left = `${Math.round(x)}px`;
      desk.style.width = `${Math.round(w)}px`;
      desk.style.top = `${Math.round(Math.max(8, b.y))}px`;
      desk.style.maxHeight = `${Math.round(bottom - Math.max(8, b.y))}px`;
    }
  }
  // 她那一句（宽、中窗口）：纸签外面那一条的正中，从棋盘上沿往下
  const hl = $("herline");
  const ch = $("chat");
  if (!hl.hidden) {
    const say = $("herline-say");
    const other = $("herline-mood").offsetHeight + $("herline-offer").offsetHeight + 40;
    // 窗口右下角是你那只罐 / 盒，这一句停在它上面
    const propsOn = !$("board").hidden && !sheetShown();
    const bottom = Math.min(b.y + b.s - 30, propsOn ? rightPropTop(kind, b.s, H) - 12 : H);
    const top0 = b.y + Math.min(24, b.s * 0.04);
    const avail = Math.max(60, bottom - top0 - other);
    fitHerline(say, avail, H >= 640 ? HERLINE_MIN : HERLINE_MIN_LOW);
    const sr2 = b.x + b.s;
    // 右沿让出那一条竖写的「对话记录」
    const room = W - sr2 - (ch.hidden ? 0 : chatTab());
    hl.style.left = `${Math.round(sr2 + Math.max(8, (room - hl.offsetWidth) / 2))}px`;
    hl.style.top = `${Math.round(top0)}px`;
    hl.style.maxHeight = `${Math.round(Math.max(80, bottom - top0))}px`;
  }
  // 对话记录（挪到右沿）：那一条竖写的字贴着窗口右沿、和棋盘竖着居中；展开的那张笺上下和棋盘齐（窄窗口往下到窗口底）
  if (!ch.hidden) {
    // 复盘和对话一样宽（复盘时只占棋盘右边空出来的桌面，1200 宽只有 257，
    // 转折点、这一手的按钮挤得截字）。棋盘照旧不动，笺盖住棋盘右沿一点，同对话
    // 以前宽只看窗口（窗口宽的 0.34，夹在 250–380），
    // 字号「大」、窗口拉大时字跟着大、纸不跟着宽。现在按字宽：CHAT_EM 个根字号，最多窗口宽的 CHAT_MAX_K
    const pw = Math.round(narrow ? Math.min(W - chatTab() - 12, 340) : Math.max(250, Math.min(rootEm() * CHAT_EM, W * CHAT_MAX_K)));
    // 窄窗口复盘时笺在棋盘下面（以前复盘那一页也是这样），上面看得见棋盘。
    // 以前接在棋盘下沿 8 像素，「下完了 · 回车 再来一局」那一条、纸签那一行
    // （上一手 · 下一手 · 再来一局）都压在笺头「‹ 对话 复盘」和讲解上：现在接在纸签那一行下面（那一条后来整个拿掉了，只留纸签「再来一局」）
    // 对话也一样（窄窗口笺开着就在下面）
    const rvN = narrow && chatOpen;
    const top = rvN ? Math.round(Math.max(b.y + b.s + 8, sy + sh + 6)) : Math.max(8, b.y);
    const ht = Math.max(rvN ? 160 : 220, narrow ? H - top - 8 : Math.min(H - top - 8, b.s));
    ch.style.top = `${Math.round(top)}px`;
    ch.style.height = `${Math.round(ht)}px`;
    ch.style.setProperty("--chat-w", `${pw}px`);
    const tabH = $("chat-toggle").offsetHeight;
    ch.style.setProperty("--tab-y", `${Math.round(Math.max(0, Math.min(ht - tabH, b.y + b.s / 2 - top - tabH / 2)))}px`);
  }
  slips.style.left = `${Math.round(Math.max(0, Math.min(sx, W - sw)))}px`;
  slips.style.top = `${Math.round(Math.max(0, Math.min(sy, H - sh)))}px`;
  // 书签换了一套（下完、进复盘……）：换下来的抽回去、新的一条条抽出来（web/slips-anim.js）
  slipsMotion.after(slips, wrap);
  const kr = $("keyrow");
  kr.style.top = `${Math.round(b.y + b.s + 4)}px`;
  // 按键提示那一行：浮着时跟着棋盘
  if (!$("keytip").hidden) placeKeyTip(b);
  // 桌上的摆件：棋盘看得见时才放（课表、游历地图那几页不放）；象棋盒里装着吃掉的子。
  // 窄窗口题签开着时也不放：题签的字直接写在棋盘下面的桌上，两角的罐 / 盒会压住字
  const on = !$("board").hidden && !sheetShown() && !(narrow && deskOn);
  const capsAll = on && kind === "xiangqi" ? (alt()?.caps?.() ?? []) : [];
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
  const you = kind === "xiangqi" ? 1 : (alt()?.youColor?.() ?? playNow().youColor?.() ?? 1);
  const list = on ? propsFor({ kind, narrow, W, H, board: b, slips: { x: sx, y: sy, w: sw, h: sh }, caps, you }) : [];
  propsLast = list;
  const full = held && on ? propsFor({ kind, narrow, W, H, board: b, slips: { x: sx, y: sy, w: sw, h: sh }, caps: capsAll, you }) : list;
  renderCapMarks(on ? full : [], capsAll, W);
  // 子从棋罐里来——告诉效果层两只罐在窗口里哪儿（五子棋、围棋；你执的那一色是你的罐）
  const bw = list.filter((p) => p.type === "bowl");
  const at = (p) => (p ? { x: wr.left + p.x, y: wr.top + p.y, r: p.r, color: p.color } : null);
  useBowls(bw.length ? { you: at(bw.find((p) => p.color === you)), her: at(bw.find((p) => p.color !== you)) } : null);
  // 象棋的两只棋盒：再来一局归位时，吃掉的子从这里出来
  const bx = list.filter((p) => p.type === "box");
  useBoxes(bx.length ? { you: at(bx.find((p) => p.who === "you")), her: at(bx.find((p) => p.who === "her")) } : null);
  const key = `${propsKey(list)}|${darkTheme() ? "d" : "l"}`;
  const changed = lighting.setProps(list, key, litPainter());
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
  const carved = lighting.on() && !moving.length && !listShown() && !$("board").hidden && !slips.hidden;
  slips.classList.toggle("carved", carved);
  const cv = carved ? carveOf(slips, b, wr) : [];
  return lighting.setCarve(cv, JSON.stringify(cv));
}
/** 等按钮换一套的动画播完再刻（只排一次）。 */
let carveWait = false;
/**
 * 这一行按钮刻进盘边的字（光照层 setCarve）：每个字一项，位置是字的中心（棋盘画布的 CSS 像素，按 DOM 里字真的摆在哪量），
 * tone：主按钮填朱 red、点不了的浅刻 off、别的 ink；深色后面加 -d（填淡粉）。悔棋的次数照它自己的字体、字号。
 */
function carveOf(slips, b, wr) {
  const out = [];
  const dk = darkTheme() ? "-d" : "";
  const range = document.createRange();
  for (const btn of slips.children) {
    if (!(btn instanceof HTMLElement) || btn.hidden || !btn.getClientRects().length) continue;
    const tone = (btn.disabled ? "off" : btn.matches(".primary, .red") ? "red" : "ink") + dk;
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
function renderCapMarks(list, capsAll, W) {
  const box = $("capmarks");
  box.classList.toggle("held", performance.now() < capHoldUntil);
  const marks = [];
  const go = kind === "go" ? goNow().caps?.() : null;
  for (const p of list) {
    if (p.type === "bowl" && go) {
      // 黑罐旁边写黑提了几颗（被提的白子飘进来），白罐同理；罐半露在窗口边上时数字挪进窗口里
      const n = go[p.color - 1] ?? 0;
      const x = Math.max(8, Math.min(W - 54, p.x + p.r * 0.55));
      marks.push(`<span class="capmark${n ? "" : " zero"}" style="left:${Math.round(x)}px;top:${Math.round(p.y + p.r * 0.62)}px"><small>提</small><span data-cap-slot="go-${p.color}">${n}</span></span>`);
    }
    // 两只盒子，刚吃的那一颗落进吃它的那一方的盒子（左你、右她）
    const q0 = capsAll.at(-1);
    if (p.type === "box" && q0 && (q0.by ?? "you") === (p.who ?? "you")) {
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

/** 光照层没开（2d、关）时，摆件画在 #props 上；开着时这张藏起来。 */
let props2dKey = "";
function paintProps(list, key, W, H) {
  const cv = $("props");
  const gl = lighting.on();
  cv.hidden = gl || !list.length;
  if (cv.hidden) {
    props2dKey = "";
    return;
  }
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  // 和光照层一样伸到整张桌面的左、右、下沿：窗口边上的罐子被窗口边切，不在 #wrap 的边上切出一道硬边
  const e = edgesOf($("wrap"));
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
const textSize = () => (prefs.textSize === "s" || prefs.textSize === "m" ? prefs.textSize : "l");
/**
 * 默认字号从「中」改成「大」：以前的偏好里几乎都存着 "m"（默认值也会一起存），分不出是挑过的还是默认的，
 * 所以迁移一次——没到 textV 2 的，「中」（和没写的）改成「大」，「小」照旧；记下 textV: 2，以后照你挑的。
 */
function migrateTextSize() {
  if (prefs.textV === 2) return false;
  if (prefs.textSize !== "s") prefs.textSize = "l";
  prefs.textV = 2;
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
  const { debug: _debug, ...rest } = prefs;
  send({ type: "prefs", prefs: rest });
}
/** 设置最底下「调试」：开关、把棋缘当作哪一段（null 照实际）。插件拿住棋缘、重推 access。 */
function saveDebug(debug) {
  prefs.debug = debug;
  send({ type: "prefs", prefs: { debug } });
  render();
}

// ── 输入 ─────────────────────────────

const board = $("board");
// 按键提示：鼠标在棋盘上停一会儿浮出；挪开、按下、按键就收（触屏不浮）
board.addEventListener("pointermove", (e) => {
  if (e.pointerType === "touch" || !$("keytip").hidden) return;
  armKeyTip();
});
for (const ev of ["pointerleave", "pointerdown"]) board.addEventListener(ev, hideKeyTip);
window.addEventListener("keydown", hideKeyTip, true);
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
  if (review) return void setRetryHover(e.pointerType === "touch" ? null : pointer(e));
  if (viewing) return;
  if (alt().move?.(...local(e))) renderBoard();
});
// 象棋能拖着走：按住自己的子拖到目标点
board.addEventListener("pointerdown", (e) => {
  if (kind !== "xiangqi" || viewing || review) return;
  if (alt().down(...local(e))) board.setPointerCapture?.(e.pointerId);
});
board.addEventListener("pointerup", (e) => {
  if (kind !== "xiangqi" || viewing || review) return;
  if (alt().up(...local(e))) render();
});
// 子一直拿在手上：光标在桌面上（棋盘、桌面空处，
// 不在按钮、纸签、笺、菜单上）时记下它在窗口里的位置；下不了的地方那颗子跟着光标走（board-view 的 float），能下的点照旧吸附。
// 离开窗口、轮到她、键盘光标在用时收起。
const TABLE_IDS = new Set(["wrap", "props", "stage", "lit", "board", "fx", "big", "fly", "card"]);
const onTable = (t) => !!t && (TABLE_IDS.has(t.id) || (t.classList?.contains("main") ?? false) || t === document.body || t === document.documentElement);
/** 光标在棋盘画布上的位置（CSS 像素，可以在画布外）；不在桌面上、菜单开着时 null。 */
function floatLocal() {
  if (!floatClient || menuOpen || menuPage || viewing || review) return null;
  const r = board.getBoundingClientRect();
  return [floatClient[0] - r.left, floatClient[1] - r.top];
}
const floatNow = () => {
  if (viewing || review) return;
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
  gzj.leave();
  gzp.leave();
  if (gmNow().leave(true)) renderBoard();
});
board.addEventListener("pointerleave", () => {
  setRetryHover(null);
  goNow().leave();
  xqNow().leave();
  gmNow().leave();
  gzj.leave();
  gzp.leave();
  renderBoard();
});
board.addEventListener("click", (e) => {
  if (endSkipAt >= 0 && e.timeStamp - endSkipAt < 1500) {
    endSkipAt = -1;
    return;
  }
  if (review) {
    // 再想一手：还在想的那一手，点棋盘是下
    if (retryClick(review, e)) return;
    // 复盘：点哪颗子跳到那一手
    const c = pointer(e);
    const k = c ? review.moves.slice(0, review.at).indexOf(c[1] * SIZE + c[0]) : -1;
    if (k >= 0) setAt(k + 1);
    return;
  }
  if (viewing) return;
  // 下完了点棋盘不再开新局（用棋盘上「再来一盘」那一条、上沿按钮或回车）；启蒙、残局、游历照旧
  if (alt().started && alt().over && !primerOn()) return;
  if (!alt().started || alt().over) return startGame();
  alt().click(...local(e));
  render();
});

const KEYS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
/** 复盘的键：左右一步、上下一个转折点、Home / End 开头结尾。 */
function reviewKey(e) {
  const rv = review;
  // 棋盘下面「下完了 · 回车 再来一局」那一条拿掉了（和纸签「再来一局」重复）；下完了自动进的是复盘，回车在这里接：
  // 复盘刚下完的这一局时回车 = 纸签「再来一局」（以前回车要先落在那一条上）。终局大字在播时回车只跳到最后（下面那一段）
  if ((e.key === "Enter" || e.key === " ") && rv.src === "live" && !endFx?.live() && $("act3").textContent === "再来一局") {
    e.preventDefault();
    $("act3").click();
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
board.addEventListener("keydown", (e) => {
  if (review && !(endFx?.live() && (e.key === "Enter" || e.key === " "))) return reviewKey(e);
  // 终局大字在播时回车、空格只用来跳到最后（和点棋盘一样，结果没看清就开了新局）
  if (endFx?.live() && (e.key === "Enter" || e.key === " ")) {
    e.preventDefault();
    feel.finish();
    return;
  }
  // 看以前的局：方向键、回车不动棋盘
  if (viewing) {
    if (KEYS[e.key] || e.key === "Enter" || e.key === " ") e.preventDefault();
    return;
  }
  if ((!alt().started || alt().over) && (e.key === "Enter" || e.key === " ")) {
    e.preventDefault();
    // 五子棋换一手下完了：回车不开新局（回复盘用纸签；围棋、象棋的换一手照旧开）
    if (branch?.gomoku) return;
    return startGame();
  }
  if (alt().key(e)) render();
});
// 启蒙的课表：上下挑一课、回车开始（课表露着的时候棋盘藏起来，键在这里接）
$("primer-list").addEventListener("keydown", (e) => {
  const jr = alt() === gzj || alt() === xqj || alt() === goj;
  if ((alt() !== xqp && alt() !== gop && !jr) || e.target !== $("primer-list") && !(jr && $("primer-list").contains(e.target))) return;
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
  // 对话记录展开着时 Esc 先收它
  if (e.key === "Escape" && chatOpen && !menuOpen && !pageNow()) {
    e.preventDefault();
    // 复盘着按 Esc：不复盘了（同以前复盘那一页的 Esc），笺收起；看着以前的局就回到这一局
    if (review) {
      if (viewing) closeRecord(true);
      else exitReview();
    }
    toggleChat(false);
    return;
  }
  // 菜单、点进去的页开着时 Esc 一层层退（新局笺也是一页）；别的键不碰棋盘（上下键、回车菜单自己接）
  if (e.key === "Escape" && (menuOpen || pageNow())) {
    if (menuBack()) e.preventDefault();
    return;
  }
  if (menuOpen && !PANEL_PAGES.includes(menuPage)) return;
  if (e.key === "Escape" && sheetPinned && sheetShown() && !sheetIdle()) {
    e.preventDefault();
    sheetPinned = false;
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
  // U 也是悔棋（和游历一样；Ctrl+Z 照旧）。游历、启蒙里的 U 它们自己接
  const typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName ?? "");
  // S（或键盘上的 Pause）暂停 / 接着下；P 是围棋的停一手，没用它
  if ((e.key === "s" || e.key === "S" || e.key === "Pause") && !e.ctrlKey && !e.metaKey && !e.altKey && !typing && (paused || canPause())) {
    e.preventDefault();
    togglePause();
    if (!paused) board.focus();
    return;
  }
  if ((e.key === "u" || e.key === "U") && !e.ctrlKey && !e.metaKey && !e.altKey && !typing && !primerOn() && !review && !viewing) {
    e.preventDefault();
    takeBack();
    render();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && document.activeElement?.id !== "ask") {
    e.preventDefault();
    takeBack();
  } else if (review && e.target === document.body && !e.ctrlKey && !e.metaKey && !e.altKey) {
    // 焦点不在哪个控件上时，左右键也能走
    reviewKey(e);
  } else if (e.key === "Escape") {
    if ((kind !== "go" || !primerOn()) && playNow().slip()) playNow().slipBack();
    else if (review && document.activeElement?.id !== "rv-ask") exitReview();
    else if (!e.defaultPrevented) openMenu();
  }
});

$("boardnext").addEventListener("click", () => {
  const st = primerOn() ? pp().nextStep?.() : null;
  if (!st || st.disabled) return;
  runStep(st, primerCtx);
  render();
});
$("act1").addEventListener("click", () => {
  if (review) return setAt(review.at - 1);
  if (viewing) return enterReview();
  return alt().act(1) === "review" ? enterReview() : undefined;
});
$("act2").addEventListener("click", () => {
  if (review) return setAt(review.at + 1);
  if (viewing) return gameOf(viewing) === "xiangqi" ? exportXq(viewing) : gameOf(viewing) === "go" ? exportGo(viewing) : undefined;
  // 认输先问一句（三种棋、游历一样）
  const go = () => alt().act(2);
  if ($("act2").textContent === "认负") return confirmAsk({ say: "认负这一局？", yes: "认负", no: "再想想", from: $("act2"), onYes: go });
  return go();
});
$("confirm-yes").addEventListener("click", () => {
  const fn = $("confirm")._yes;
  confirmClose(false);
  fn?.();
  render();
  if (document.activeElement === document.body) $("board").focus();
});
$("confirm-no").addEventListener("click", () => confirmClose());
$("confirm-alt").addEventListener("click", () => {
  const fn = $("confirm")._alt;
  confirmClose(false);
  fn?.();
  render();
  if (document.activeElement === document.body) $("board").focus();
});
$("act4").addEventListener("click", () => {
  alt().pass?.();
  render();
});
$("act3").addEventListener("click", () => {
  if ($("act3").dataset.act === "draw") return askDrawSlip();
  if (review?.src === "old") return closeRecord(true);
  if (branch) return backToReview();
  if (!viewing && alt().act(3) !== "new") return;
  newGame_();
});
$("rv-start").addEventListener("click", enterReview);
$("rv-moves-t").addEventListener("click", () => {
  rvMovesOpen = !rvMovesOpen;
  renderReview();
});
$("rv-try").addEventListener("click", tryFromHere);
// 象棋：摆出该走的（pv）、摆一遍杀法（再点收起）
$("rv-line").addEventListener("click", () => {
  if (!review) return;
  // 再想一手还在想：这一下是「看该下的」
  retryGiveUp(review);
  review.show = review.show === "line" ? null : "line";
  review.lastAct = performance.now();
  render();
});
$("rv-own").addEventListener("click", toggleOwn);
$("rv-reveal").addEventListener("click", () => {
  if (!review?.jieqi) return;
  review.reveal = !review.reveal;
  review.lastAct = performance.now();
  render();
});
$("rv-mate").addEventListener("click", () => {
  if (!review?.mate) return;
  review.show = review.show === "mate" ? null : "mate";
  review.lastAct = performance.now();
  if (review.show === "mate") kickLater(REVIEW_DWELL_MS);
  render();
});
// 她提议改让子：点了下一局起照这个（这一局还没走就马上换）
$("hcoffer").addEventListener("click", () => {
  if (!hcOffer) return;
  const o = hcOffer;
  hcOffer = null;
  if (o.game === "go") {
    // 围棋：这一路的让子（0 是分先）、谁让谁
    prefs.goHandicap = o.handicap;
    if (o.handicap) prefs.goGiver = o.giver;
    savePrefs();
    if (kind === "go" && !goBranch && go.started && !go.over && !go.inProgress()) startGame();
    else render();
    return;
  }
  prefs.xqHandicap = o.handicap;
  prefs.xqGiver = o.giver;
  savePrefs();
  if (kind === "xiangqi" && !xqBranch && xq.started && !xq.over && !xq.inProgress()) startGame();
  else render();
});
$("rv-askform").addEventListener("submit", (e) => {
  e.preventDefault();
  const input = $("rv-ask");
  const text = input.value.trim().slice(0, 200);
  if (!text || !review) return;
  input.value = "";
  input.dataset.auto = "";
  reviewAsk(text);
});
// 预先填的那一句（fillAsk）：一点进去整句选中，直接打字就换掉；打过字就算你的
$("rv-ask").addEventListener("focus", (e) => e.target.dataset.auto === "1" && e.target.select());
$("rv-ask").addEventListener("input", (e) => (e.target.dataset.auto = ""));
// 围棋的 slipGo、slipBack 不自己重画（五子棋、象棋的自己画）
$("slip-go").addEventListener("click", () => (playNow().slipGo(), kind === "go" && render()));
$("slip-back").addEventListener("click", () => (playNow().slipBack(), kind === "go" && render()));
$("grad").addEventListener("click", () => {
  prefs.mode = "play";
  graduated = false;
  savePrefs();
  render();
});
$("shift").addEventListener("click", () => {
  if (!shiftOffer) return;
  prefs = withLevel(prefs, shiftOffer.level);
  prefs.adaptSeen = true;
  shiftOffer = null;
  savePrefs();
  render();
});
$("slip-why").addEventListener("click", () => playNow().slipWhy());
$("nclose").addEventListener("click", () => cirra?.close());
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
    const showMax = (on) => {
      nmax.querySelector("use").setAttribute("href", on ? "#wi-restore" : "#wi-max");
      nmax.title = on ? "还原（回到原来的大小；双击上沿也行）" : "放大（铺满屏幕；双击上沿也行）";
      nmax.setAttribute("aria-label", on ? "还原窗口" : "放大窗口");
      nmax.dataset.on = on ? "1" : "";
    };
    nmax.hidden = false;
    showMax(typeof cirra.maximized === "function" && !!cirra.maximized());
    cirra.onMaximize?.((on) => showMax(!!on));
    nmax.addEventListener("click", () => cirra.maximize());
  }
}

// 对局里那一行：对话 · 复盘 · 棋录。复盘就是以前的「复盘」页（下着时看这一局的势，下完了一步步复盘）
for (const b of document.querySelectorAll(".sub2 [data-sub]"))
  b.addEventListener("click", () => {
    if (b.dataset.sub === "review") {
      prefs.tab = "review";
      savePrefs();
      if (reviewable()) return enterReview();
      return render();
    }
    prefs.tab = "game";
    savePrefs();
    sub = b.dataset.sub;
    if (sub === "old") send({ type: "records", offset: 0 });
    else closeRecord();
    render();
  });
$("more").addEventListener("click", () => send({ type: "records", offset: records.rows.length }));

$("askform").addEventListener("submit", (e) => {
  e.preventDefault();
  const input = $("ask");
  const text = input.value.trim().slice(0, 200);
  if (!text || !alt().started) return;
  input.value = "";
  ask(text, PRESET[text]);
});

for (const b of document.querySelectorAll("[data-level]"))
  b.addEventListener("click", () => {
    // 最强（X4，只有象棋、装了 Pikafish）：存成全力 + xqStrong；点别的档就不是最强了
    prefs.xqStrong = b.dataset.level === "strong";
    // 难度按棋种记（docs/board-games-ui.md §6 第 8 条）：level 和这种棋那一份一起改
    prefs = withLevel(prefs, b.dataset.level === "strong" ? "hard" : b.dataset.level);
    prefs.adaptSeen = true;
    // 五子棋还没下子的这一局直接换（gomoku-play.js 的 relevel；围棋、象棋下一局起用）
    if (kind === "gomoku") gmNow().relevel(prefs.level);
    savePrefs();
    render();
  });
// 玩法：点了只是选好，棋盘上什么都不变；按笺上的「开始」才开
// （以前启蒙、残局、游历点了就开，换出它们时棋盘马上空出来）。正下着的那一盘照旧下完再说。
for (const b of document.querySelectorAll("[data-mode]"))
  b.addEventListener("click", () => {
    // 指点是对弈里的开关——开着指点时再点「对弈」不关它
    if (!(b.dataset.mode === "play" && prefs.mode === "guide")) prefs.mode = b.dataset.mode;
    savePrefs();
    render();
  });
// 揭棋的细则：士象自由（下一局起用）
$("jq-free").addEventListener("click", () => {
  prefs.jqFree = !prefs.jqFree;
  savePrefs();
  render();
});
// 下什么、路数、让子、谁让谁、落子方式（围棋）：没在下的时候直接换上棋盘，正下着的下一局起用
function idleSwitch() {
  if (alt().inProgress(true) || viewing || review) return;
  if (alt().started && !alt().over) return;
  if (prefs.game !== kind) {
    applyKind(prefs.game);
    // 启蒙：换过来就是课表（开窗时回到上次的课表、那一趟）
    if (hasPrimer(prefs.game) && (prefs.mode === primerMode(prefs.game) || ((prefs.game === "xiangqi" || prefs.game === "go") && prefs.mode === "journey"))) startGame();
  }
}
// 棋签：点了换（正下着先问）；Tab 到签上以后左右键换（docs/board-games-ui.md §3.2 键盘）
for (const b of document.querySelectorAll("#kinds [data-k]")) {
  b.addEventListener("click", () => pickKind(b.dataset.k));
  b.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const list = [...document.querySelectorAll("#kinds [data-k]")];
    const k = (list.findIndex((x) => x.dataset.k === prefs.game) + (e.key === "ArrowRight" ? 1 : list.length - 1)) % list.length;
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
$("swap").addEventListener("click", toggleSheet);
$("sheet-x").addEventListener("click", () => {
  sheetPinned = false;
  render();
  if (sideMode()) sheetBack();
  else $("modeline").focus();
});
$("sheet-go").addEventListener("click", sheetGo);
// 「开始」旁边写着「回车」：用鼠标点过难度、执子、指点这些单选项以后，焦点停在那一项上，回车以前只是把它再点一次。
// 焦点在单选项上按回车也当「开始」（单选项本来就选上了，回车没有别的用处；花样那种开关不管）
$("sheet").addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
  const b = e.target.closest?.("button[aria-checked]");
  if (!b || b.closest("#sheet-ask")) return;
  const go = $("sheet-go");
  if (go.hidden || go.disabled || !go.offsetParent) return;
  e.preventDefault();
  go.click();
});
// 细则：只重排这张笺（不重画棋盘、侧边栏）；按钮钉在笺头右上角，展开收起都不挪地方
$("sheet-more").addEventListener("click", () => {
  // 因为刚解锁的花样自动展开着的那一次：点了就是收起（偏好没动过，不用存）；小点一起去掉
  if (sheetPeek && !prefs.sheetMore) {
    sheetPeek = false;
    freshDots.clear();
  } else {
    prefs.sheetMore = !prefs.sheetMore;
    if (!prefs.sheetMore) freshDots.clear();
    savePrefs();
  }
  renderSheet();
});
for (const b of document.querySelectorAll("[data-size]"))
  b.addEventListener("click", () => {
    const n = Number(b.dataset.size);
    if (!GO_SIZES.includes(n)) return;
    // 第一次选 19 路、没让子时：默认你让她 3 子（docs/go.md §9 第 6 条：19 路自带引擎太弱）
    if (n === 19 && prefs.goSize !== 19 && !prefs.goHandicap && !prefs.go19Set) {
      prefs.goHandicap = 3;
      prefs.goGiver = "you";
      prefs.go19Set = true;
    }
    prefs.goSize = n;
    prefs.goHandicap = Math.min(MAX_HANDICAP[n], prefs.goHandicap);
    savePrefs();
    render();
  });
for (const b of document.querySelectorAll("[data-hc]"))
  b.addEventListener("click", () => {
    prefs.goHandicap = Number(b.dataset.hc);
    if (prefs.goSize === 19) prefs.go19Set = true;
    savePrefs();
    render();
  });
for (const b of document.querySelectorAll("[data-giver]"))
  b.addEventListener("click", () => {
    prefs.goGiver = b.dataset.giver === "you" ? "you" : "her";
    if (prefs.goSize === 19) prefs.go19Set = true;
    savePrefs();
    render();
  });
// 字号（docs/board-games-ui.md「字号和窗口」）：小 · 中 · 大，三种棋一份；侧边栏宽、棋盘大小跟着变，重新排一次
for (const b of document.querySelectorAll("[data-textsize]"))
  b.addEventListener("click", () => {
    prefs.textSize = b.dataset.textsize;
    savePrefs();
    applyTextSize();
    layout();
  });
// 动效（web/motion.js）：正常 · 少 · 关；挑了就存，不再跟系统
for (const b of document.querySelectorAll("[data-fx]"))
  b.addEventListener("click", () => {
    prefs.motion = b.dataset.fx;
    savePrefs();
    setMotionPref(prefs.motion);
  });
onMotion(() => {
  feel.finish();
  render();
});
// 声音（web/sound.js）：开 · 关、音量 0–100（web/volume.js）；挑了就存。点「开」、松开音量滑块时出一声落子，听听多响。
// 静音就是声音关着；音量拖到 0 也算静音（声音层不出声）。打开声音、取消静音时音量是 0，回到默认那一格。
/** 音量（偏好里没有 / 不认得的当作默认；旧存档的小 · 中 · 大插件那边已经换成数）。 */
const volumeOf = () => cleanVolume(prefs.volume) ?? VOLUME_DEFAULT;
/** 现在听不听得见：声音开着而且音量不是 0。 */
const audible = () => prefs.sound === true && volumeOf() > 0;
/** 音效（落子、吃子这些声）开着吗；没挑过就是开。「环境」、曲不归它管。 */
function sfxOn() {
  return prefs.sfx !== false;
}
const applySound = () => {
  sound.setPrefs({ sound: prefs.sound === true, volume: volumeOf(), sfx: sfxOn() });
  ambient.setEnabled(prefs.ambient !== false);
  music.setEnabled(prefs.music === true);
};
const soundSample = () => cue(prefs.game === "xiangqi" ? "piece" : prefs.game === "go" ? "goStone" : "stone", { at: 0 });
/** 打开声音（设置「声音 ▸ 开」、音量板「静音 ▸ 关」）：音量是 0 的回到默认那一格。 */
function soundOn(on) {
  prefs.sound = on;
  if (on && volumeOf() === 0) prefs.volume = VOLUME_DEFAULT;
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
    prefs.sfx = b.dataset.sfx === "on";
    savePrefs();
    applySound();
    if (prefs.sfx && audible()) soundSample();
    render();
  });
// 音量滑块（设置里那一条、音量板里那一条）：拖的时候当场改响度（不存、不整页重画），松开（change）才存、出一声样音。
// 声音关着时在音量板里拖到 0 以上，就是取消静音
for (const r of document.querySelectorAll("input[data-vol]")) {
  r.addEventListener("input", () => {
    const v = cleanVolume(Number(r.value)) ?? VOLUME_DEFAULT;
    prefs.volume = v;
    if (v > 0 && prefs.sound !== true) prefs.sound = true;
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
  const muted = volumeIcon(prefs.sound === true, v) === "off";
  const icon = volumeIcon(prefs.sound === true, v, sfxOn() || prefs.ambient !== false || prefs.music === true);
  volBtn.querySelector("use").setAttribute("href", `#wi-vol-${icon}`);
  volBtn.dataset.icon = icon;
  const what = icon === "off" ? "静音" : `${v}`;
  volBtn.setAttribute("aria-label", `音量：${what}`);
  volBtn.title = icon === "off" ? "音量：静音（点开调）" : `音量：${v}`;
  for (const r of document.querySelectorAll("input[data-vol]")) {
    if (document.activeElement !== r || r.value !== String(v)) r.value = String(v);
    r.setAttribute("aria-valuetext", v === 0 ? "0，静音" : `${v}`);
    const out = r.parentElement.querySelector(".vol-num");
    if (out) out.textContent = String(v);
  }
  for (const b of document.querySelectorAll("[data-mute]")) setRadio(b, b.dataset.mute === (muted ? "on" : "off"));
  for (const b of document.querySelectorAll("[data-sfx]")) setRadio(b, b.dataset.sfx === (sfxOn() ? "on" : "off"));
  for (const b of volPanel.querySelectorAll("[data-sfx], [data-ambient], [data-music]")) b.disabled = muted;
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
    if (volOpen() && !volPanel.contains(e.target) && !volBtn.contains(e.target)) toggleVolPanel(false);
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
  const to = e.relatedTarget;
  if (to && !volPanel.contains(to) && to !== volBtn) toggleVolPanel(false);
});
// 窗外（web/ambient.js）：开（默认）· 关；挑了就存
for (const b of document.querySelectorAll("[data-ambient]"))
  b.addEventListener("click", () => {
    prefs.ambient = b.dataset.ambient === "on";
    savePrefs();
    applySound();
    render();
  });
// 曲（web/music.js）：开 · 关（默认）；挑了就存
for (const b of document.querySelectorAll("[data-music]"))
  b.addEventListener("click", () => {
    prefs.music = b.dataset.music === "on";
    savePrefs();
    applySound();
    render();
  });
// 光影（web/feel-lighting.js）：跟着时间和天气（默认）· 只跟主题 · 关；挑了就存
const lightingOf = () => (isLighting(prefs.lighting) ? prefs.lighting : "live");
for (const b of document.querySelectorAll("[data-lighting]"))
  b.addEventListener("click", () => {
    prefs.lighting = b.dataset.lighting;
    savePrefs();
    lighting.setSetting(lightingOf());
    render();
  });
for (const b of document.querySelectorAll("[data-place]"))
  b.addEventListener("click", () => {
    prefs.goPlace = b.dataset.place;
    savePrefs();
    render();
  });
// 象棋：执红执黑、让子、谁让谁、坐标写法（没在下的时候棋盘上直接换）
for (const [attr, key, ok] of [
  ["xqhc", "xqHandicap", XQ_HANDICAPS],
  ["xqgiver", "xqGiver", ["her", "you"]],
  ["xqcoords", "xqCoords", ["files", "letters"]],
])
  for (const b of document.querySelectorAll(`[data-${attr}]`))
    b.addEventListener("click", () => {
      const v = b.dataset[attr];
      if (!ok.includes(v)) return;
      prefs[key] = v;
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
    const v = e.target.value.trim().replace(/^"(.*)"$/, "$1");
    if (v !== (engine.config[key] ?? "")) engine.set({ [key]: v, ...(key === "path" && v ? { on: true } : {}) });
  });
$("xqeng-find").addEventListener("click", () => engine.find());
// 五子棋引擎（Rapfi）：同上
for (const b of document.querySelectorAll("[data-gmeng]")) b.addEventListener("click", () => rapfi.set({ on: b.dataset.gmeng === "on" }));
$("gmeng-path").addEventListener("change", (e) => {
  const v = e.target.value.trim().replace(/^"(.*)"$/, "$1");
  if (v !== (rapfi.config.path ?? "")) rapfi.set({ path: v, ...(v ? { on: true } : {}) });
});
$("gmeng-find").addEventListener("click", () => rapfi.find());
$("gmeng-more").addEventListener("click", () => {
  gmEngineOpen = true;
  renderGmEngine();
  $("gmeng-path").focus();
});
$("gmeng-check").addEventListener("click", () => {
  const v = $("gmeng-path").value.trim().replace(/^"(.*)"$/, "$1");
  if (v && v !== rapfi.config.path) rapfi.set({ path: v, on: true });
  else rapfi.check();
});
$("xqeng-more").addEventListener("click", () => {
  engineOpen = true;
  renderEngine();
  $("xqeng-path").focus();
});
$("xqeng-check").addEventListener("click", () => {
  const v = $("xqeng-path").value.trim().replace(/^"(.*)"$/, "$1");
  if (v && v !== engine.config.path) engine.set({ path: v, on: true });
  else engine.check();
});
for (const b of document.querySelectorAll("[data-talk]"))
  b.addEventListener("click", () => {
    talkLevel = b.dataset.talk;
    send({ type: "talk-level", level: talkLevel });
    render();
  });
// 花样（新局笺上一排，点亮的就是这盘带的）
for (const k of ["mirror", "blitz", "series", "renju"])
  $(`v-${k}`).addEventListener("click", () => {
    freshDots.delete(k);
    prefs[k] = !prefs[k];
    savePrefs();
    render();
  });
for (const b of document.querySelectorAll("[data-invite]"))
  b.addEventListener("click", () => {
    prefs.invite = b.dataset.invite;
    savePrefs();
    render();
  });
armed($("clear-album"), "清掉棋谱本", () => send({ type: "clear-album" }));
$("debug-on").addEventListener("change", (e) => saveDebug({ on: e.target.checked, as: e.target.checked ? (prefs.debug?.as ?? Q2.access.as ?? null) : null }));
for (const b of document.querySelectorAll("[data-debugas]"))
  b.addEventListener("click", () => saveDebug({ on: true, as: b.dataset.debugas === "real" ? null : Number(b.dataset.debugas) }));
$("debug-mark").addEventListener("click", () => {
  prefs.tab = "settings";
  showTabPage();
  savePrefs();
  layout();
  $("debug-set").scrollIntoView({ block: "nearest" });
});
for (const b of document.querySelectorAll("[data-aftertalk]"))
  b.addEventListener("click", () => {
    prefs.afterTalk = b.dataset.aftertalk === "on";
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
  const f = $("saves-file").files?.[0];
  $("saves-file").value = "";
  if (!f) return;
  if (f.size > 40 * 1024 * 1024) return savesNote("文件太大了，不像棋枰的存档。");
  savesNote("在查……");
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
  const g = hasPrimer(kind) ? kind : "xiangqi";
  send({ type: "primer-reset", game: g });
  if (primerOn()) pp().backToList();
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
  no.textContent = "算了";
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
  const was = paused;
  const wasFull = hostPaused || selfPaused;
  hostPaused = host;
  selfPaused = self;
  menuPaused = menu;
  const full = hostPaused || selfPaused;
  paused = full || menuPaused;
  if (paused && !was) pauseGame();
  if (full && !wasFull) pauseRest();
  if (!full && wasFull) resumeRest();
  if (!paused && was) resumeGame();
}
function setPaused(o) {
  applyPaused(o);
  render();
}
/** 菜单开着（菜单或点进去的页；「本局」那张纸、调试页不算：那两处是看着棋盘用的）就停棋，收起就接着下；render() 开头叫，变了才动。 */
function syncMenuPause() {
  const p = pageNow();
  const want = (menuOpen || (!!p && !PANEL_PAGES.includes(p))) && p !== "debug" && (menuPaused || canPause());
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
  if (review || viewing || sheetIdle()) return false;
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
  go.pause();
  xq.pause();
  gzj.pause();
  xqj.pause();
  goj.pause();
  gm.pause();
  gmBranch?.pause();
  xqBranch?.pause();
  goBranch?.pause();
  if (review) {
    review.busy?.();
    review.busy = null;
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
  if (!review && !viewing) alt().resume();
  reviewTick();
}

// ── 加载页（index.html 的 #boot）───────────────────────────────────
// 小窗一打开就盖着（只靠 CSS）；收到插件的第一份偏好、照它排好版（主题、字号、光影、动效都对了）再淡掉，免得先闪一下默认的样子。
// 没有 cirra（直接开网页看）时脚本跑完就淡。只用 CSS 过渡和 transitionend 收：页面测试的假时钟停着时定时器、rAF 不走，盖子也不会卡住（它本来就点得穿）。
let booting = true;
function bootDone() {
  if (!booting) return;
  booting = false;
  const el = $("boot");
  if (!el) return;
  if (still()) {
    el.hidden = true;
    return;
  }
  el.addEventListener("transitionend", () => (el.hidden = true), { once: true });
  el.classList.add("gone");
}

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
        const k = feed.findLastIndex((e) => e.kind === "you" && e.text === m.text);
        if (k >= 0) feed.splice(k, 1);
        const input = $("ask");
        if (!input.value && PRESET[m.text] === undefined && m.text !== "为什么？") input.value = m.text;
        $("slow").textContent = String(m.line ?? "慢一点");
        $("slow").hidden = false;
        render();
        return;
      }
      case "stats":
        stats = m.stats;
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
          if (kind === "xiangqi") xq.switchRung(m.rung);
        } else if (m.game === "go") {
          if (kind === "go") go.switchRung(m.rung);
        } else if (kind === "gomoku") gmNow().switchRung(m.rung);
        return;
      case "seals":
        // 封着的局（关了窗、Cirra 重开都还在；docs/board-games-ui.md U2）
        restoreSeals(m.seals);
        return;
      case "prefs":
        prefs = { ...prefs, ...m.prefs };
        setMotionPref(prefs.motion);
        applySound();
        lighting.setSetting(lightingOf());
        if (typeof m.talkLevel === "string") talkLevel = m.talkLevel;
        if (migrateTextSize()) savePrefs();
        applyTextSize();
        idleSwitch();
        layout();
        bootDone();
        return;
      case "sky":
        // 光影（src/sky.ts）：Cirra 那边的城市经纬度、天气种类（没设城市、没给天气权限时是 null）
        lighting.setSky({ place: m.place ?? null, kind: m.weather ?? null });
        return;
      case "left":
        left = m.left ?? null;
        modelAvailable = !!m.available;
        leftKnown = true;
        if (left?.level) talkLevel = left.level;
        render();
        return;
      case "record-id":
        recordId = m.id ?? null;
        // 开了新的一局：上一局「收好了」那一行收起来
        albumAdded = null;
        return;
      case "records":
        records = { rows: m.offset ? [...records.rows, ...m.rows] : m.rows, total: m.total };
        render();
        return;
      case "record":
        if (seeWant && m.record && m.record.id === seeWant.recordId) seeOpen(m.record);
        else openRecord(m.record);
        return;
      case "key-move":
        // 局后深算挑出了另一手：「看那一手」改跳那里（她不再说一遍）
        for (const e of feed) if (e.see && e.see.recordId === m.recordId) e.see = typeof m.turn === "number" ? { ...e.see, turn: m.turn } : undefined;
        render();
        return;
      case "open-record":
        // 对话记录里点了「看这局」：侧边栏切到「以前的」那一局
        sub = "old";
        prefs.tab = "game";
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
        // 五子棋「残局」：插件挑的那一道、做过几道
        gzp.setData(m.view);
        render();
        return;
      case "puzzle-progress":
        if (gzp.data) gzp.setData({ ...gzp.data, ...m.view, puzzle: gzp.data.puzzle });
        render();
        return;
      case "journey":
        // 游历：这一趟（整份）、局外的；没在游历里也收着（设置里「游历」那一格要知道开没开）。一种棋一份（m.game）
        if (m.game === "go") {
          goj.setData(m.view);
          if (m.view?.open && prefs.game === "go" && prefs.mode === "journey" && kind === "go" && !primerShown && !(go.started && !go.over && go.inProgress()) && !viewing && !review) return startGame();
          render();
          return;
        }
        if (m.game === "xiangqi") {
          xqj.setData(m.view);
          if (m.view?.open && prefs.game === "xiangqi" && prefs.mode === "journey" && kind === "xiangqi" && !primerShown && !(xq.started && !xq.over && xq.inProgress()) && !viewing && !review) return startGame();
          render();
          return;
        }
        gzj.setData(m.view);
        // 关了小窗再开（§4.7）：上次在游历里，直接回到那一趟（没在下五子棋的一局时）
        if (m.view?.open && prefs.game === "gomoku" && prefs.mode === "journey" && kind === "gomoku" && !primerShown && !(gm.started && !gm.over) && !viewing && !review) return startGame();
        render();
        return;
      case "journey-error":
        (m.game === "xiangqi" ? xqj : m.game === "go" ? goj : gzj).fail(typeof m.why === "string" ? m.why : "");
        return;
      case "primer":
        // 启蒙的进度（插件存的 primer.json）、要不要问「会下吗」
        if (m.game === "xiangqi" || m.game === "go") {
          (m.game === "go" ? gop : xqp).setData(m.view);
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
              : `存好了：${exportWhere(m.how, m.where)} ${m.name}（${m.files} 个文件）。`,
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
        album = { list: Array.isArray(m.list) ? m.list : [], counts: m.counts ?? {}, offer: m.offer ?? null };
        // 看着的那一页被拿掉了（或者清掉了棋谱本）：回到棋缘
        if (albumAt && !album.list.some((p) => p.id === albumAt)) albumAt = null;
        render();
        return;
      case "album-page":
        if (m.page) {
          albumPage = m.page;
          albumInscribing.delete(m.page.id);
        }
        if (prefs.tab === "bond") renderBondPage();
        return;
      case "album-inscribing":
        albumInscribing.add(m.id);
        if (prefs.tab === "bond") renderBondPage();
        return;
      case "album-added":
        albumAdded = { ...(albumAdded?.recordId === m.recordId ? albumAdded : {}), recordId: m.recordId, ...(m.id ? { id: m.id, error: null } : { error: m.error ?? null, ...(m.full ? { full: m.full } : {}) }) };
        render();
        return;
      case "album-exported":
        // 单独运行时是浏览器下载的、桌面版另存为的（docs/standalone.md §18、§19）：带着 how，提示那一行照它写
        albumExported.set(m.id ?? "*", Array.isArray(m.files) ? (m.how && m.how !== "folder" ? { files: m.files, how: m.how, where: m.where } : m.files) : false);
        if (prefs.tab === "bond") renderBondPage();
        // 棋缘藏着时棋谱本挂在「棋录」下面（§15）：那里也要重画，不然一直写「在存……」
        else if (bondHidden()) render();
        return;
      case "album-opened":
        if (!m.ok) return;
        if (m.how === "review") {
          prefs.tab = "game";
          savePrefs();
          seeMove({ recordId: m.id, turn: typeof m.turn === "number" ? m.turn : 0 });
          return;
        }
        sub = "old";
        prefs.tab = "game";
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
        bondData = m.bond && Array.isArray(m.items) ? { bond: m.bond, items: m.items, openings: Array.isArray(m.openings) ? m.openings : [], pins: Array.isArray(m.pins) ? m.pins : [] } : null;
        // 手卷：没记过看到哪一段的当作看过现在这一段，不补播
        if (bondData && typeof prefs.bondSeen !== "number" && Number.isInteger(bondData.bond.stage)) {
          prefs.bondSeen = bondData.bond.stage;
          savePrefs();
        }
        if (prefs.tab === "bond") renderBondPage();
        else paintBondTab();
        return;
      case "start":
        // 休息提醒的「玩一局」（主线 game.breakRound）：不开整局，开一道五子棋的题（docs/board-games/bond.md §3.7）；正下着的不打断
        if (m.by === "break") {
          const busy = alt().inProgress(true);
          if (!busy && !viewing && !review) {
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
        if ((m.game === "go" || m.game === "gomoku" || m.game === "xiangqi") && m.game !== kind && !viewing && !review) {
          sealCurrent();
          prefs = withKind(prefs, m.game);
          if (prefs.mode !== "play" && prefs.mode !== "guide") prefs.mode = "play";
          savePrefs();
          applyKind(m.game);
        }
        if (!playingNow() && (!alt().started || alt().over)) {
          // 第一次下象棋、围棋：先问「会下吗」（docs/primer.md §7.3）
          if (hasPrimer(kind) && primerNeed[kind]) {
            askPrimer();
            board.focus();
            return;
          }
          // 你打开小窗（by: "you"，右键「玩一局」、「扩展 ▸ 小游戏」）：对弈、指点不开局，新局笺等你按「开始」（Cirra 先手时也不直接开局）。
          // 残局、游历、启蒙照旧回到那一页。
          const opensMatch = prefs.mode === "play" || prefs.mode === "guide";
          // 封着的那盘正淡入（restoreSeals 的 fader 还没换上）：等它摆回去，不另开
          if (!(m.by === "you" && opensMatch) && !sealed[kind]) startGame(m.by);
        }
        render();
        board.focus();
        return;
    }
  });
  // 主线叫停（全屏、打游戏模式）：只记主线那一处；你自己按的暂停主线 resume 不解
  cirra.onPause(() => setPaused({ host: true }));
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
  document.querySelector(".stars").style.backgroundImage = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}
drawStars();
// 水墨（远山、晕染、留白）：程序画一次，颜色、浓淡跟主题（web/ink.js、theme.css 的 --ink-*）
document.querySelector(".atmo .ink").innerHTML = inkSvg();
document.querySelector("#stage .stage-ink").innerHTML = plateInkSvg();
document.documentElement.dataset.game = kind;
// 字号先按默认（大）挂上，偏好到了再照偏好
applyTextSize();

new ResizeObserver(layout).observe(card);
// 游历舆图顶上那块和上沿那一行不能压在一起：左上那一簇（状态、玩法、调试印）宽了窄了，看该不该改让不让那一条，要改就重排
const topObserver = new ResizeObserver(() => {
  const t = layoutTop;
  if (!t || t.narrow) return;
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
  feel.refresh();
  lighting.refresh();
  warmEnd($("fx").clientWidth, feel.colors());
  alt().refreshColors();
  render();
}
new MutationObserver(reTheme).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "style", "data-game"] });
// 木纹贴图（web/feel-wood.js）：后台读，读好以前照程序纹理画；读好了盘面、摆件的小图缓存作废，重画一次
loadWoods().then((ok) => {
  if (!ok) return;
  clearMaterial();
  props2dKey = "";
  reTheme();
});
// 设置里的说明收进项名旁的「?」：字不变，开页时包一次
hintNotes($("p-settings"), { onToggle: markOverflow });
// 「对手」页同一套：引擎的许可说明、分析说明、她的话、今天的额度收进项名旁的「?」；引擎的状态行、难度那一句照常摆着
hintNotes($("p-ai"), { onToggle: markOverflow, selector: ".note.fold-note, #gmeng-note, #xqeng-note, #ai-ana-note" });
layout();
send({ type: "ready" });
if (!cirra) bootDone();

// 给截图摆一个局面：按顺序下这些手（格子号），停在那里（她不接着下）。只在页面里，sidecar 碰不到。
window.__boardGamesSetup = (moves, opts = {}) => {
  riteQuiet++;
  try {
    return setupBoard(moves, opts);
  } finally {
    riteQuiet--;
  }
};
function setupBoard(moves, opts) {
  if (opts.game === "xiangqi") {
    prefs = {
      ...prefs,
      game: "xiangqi",
      // 摆局面（截图、测试）：side 照以前写 red / black，换成执子；没给的不随机，当你执红
      sides: { ...(prefs.sides ?? {}), xiangqi: opts.side === "black" ? "second" : "first" },
      xqHandicap: opts.handicap ?? "none",
      ...(opts.giver ? { xqGiver: opts.giver } : {}),
      ...(opts.mode ? { mode: opts.mode } : {}),
      ...(opts.level ? { level: opts.level } : {}),
    };
    startGame();
    xq.setup(moves, opts);
    return;
  }
  if (opts.game === "go") {
    prefs = { ...prefs, game: "go", ...(opts.size ? { goSize: opts.size } : {}), goHandicap: opts.handicap ?? 0, ...(opts.giver ? { goGiver: opts.giver } : {}), ...(opts.mode ? { mode: opts.mode } : {}) };
    // 摆局面不随机：分先时 go.setup 自己定谁执什么（opts.herColor），先当你执黑开这一盘
    prefs.sides = { ...(prefs.sides ?? {}), go: "first" };
    startGame();
    go.setup(moves, opts);
    return;
  }
  if (opts.mode) prefs.mode = opts.mode;
  // 调试页从象棋、围棋跳到五子棋的场景：也换到五子棋
  if (opts.game === "gomoku") prefs.game = "gomoku";
  // 摆完轮到你（截图、测试摆的局面不该停在「她在想」被跳过的样子）；摆完已经分出胜负的局用 opts.you 指定你执什么
  gm.nextFirst(opts.you ? opts.you === "black" : moves.length % 2 === 0);
  startGame();
  gm.setup(moves);
  render();
}
// 拿起和落下的截图、页面测试：格子在棋盘画布上的位置（CSS 像素，[x, y]）；她先别想；替她下一手（doubt：犹豫时先悬在哪一点）
// 子一直拿在手上的页面测试：挂着的悬停子在哪、是不是「下不了」的样子
window.__boardGamesHands = handsNow;
// 随机先手的页面测试：换成定的（fn 回 0–1；不给就回到 Math.random）
window.__boardGamesRng = (fn) => {
  rng = typeof fn === "function" ? fn : Math.random;
};
window.__boardGamesPointOf = (i) => playNow().pointOf(i);
window.__boardGamesHush = () => {
  gmNow().hush();
  goNow().hush();
  xqNow().hush();
};
// 五子棋的 her 自己重画（落子以后）；围棋、象棋这里画
window.__boardGamesHer = (cell, doubt = null, o = {}) => (playNow().her(cell, doubt, o), kind !== "gomoku" && render());
// 终局大字的截图、页面测试：照真的那样结束正在下的这一局。五子棋只有认输（{ youResigned: true }）；
// 象棋 { youResigned | herResigned | agreed }；围棋 { youResigned | herResigned }，什么都不给就照现在的盘面数子
window.__boardGamesEnd = (o = {}) => playNow().endForTest(o);
// 给截图摆「确定吗？」：你想下 cell（指导），等算完
// 页面测试：效果层正拿在手上画的格子（局面变了不能还拿着已经不在那儿的子）
window.__boardGamesLifted = () => playNow().lifted();
window.__boardGamesTry = (cell) => gmNow().try(cell);
// 象棋：你走 from → to（和点棋盘一样经过规则、指导的拦）
window.__boardGamesXqTry = (from, to) => {
  xqNow().click(...xqNow().pointOf(from));
  xqNow().click(...xqNow().pointOf(to));
  render();
};
// 页面测试、截图：象棋这一格上那颗子的木纹角度（材质；碎子用的是同一个值）
window.__boardGamesXqGrain = (s) => xqNow().grainAt(s);
window.__boardGamesWhy = () => gmNow().slipWhy();
// 页面测试：直接弹那张「确定吗」小笺（游历放弃这一关走的就是它，primerCtx.confirm）
window.__boardGamesConfirm = (o) => primerCtx.confirm({ onYes: () => {}, ...o });
// 围棋（截图、页面测试）：摆一盘（格子号，−1 停一手）、你想下哪一点（和点棋盘一样经过指点的拦）
window.__boardGamesGo = {
  setup: (moves, extra = {}) => {
    prefs = { ...prefs, game: "go", ...extra };
    primerShown = false;
    setKind("go");
    go.setup(moves);
    render();
  },
  try: (cell) => {
    go.click(...go.pointOf(cell));
    render();
  },
  snapshot: () => go.snapshot(),
};
// 启蒙（截图、页面测试）：开课表、开一课、点一格、走一步……；读现在的样子
window.__boardGamesPrimer = {
  open: (lesson, game = "xiangqi") => {
    prefs = { ...prefs, game, mode: "primer" };
    startGame();
    if (lesson !== undefined) pp().openLesson(lesson);
  },
  exam: (scope) => pp().openExam(scope),
  // 五子棋「残局」（截图用）：进一道题；break 是休息提醒开的
  puzzle: (by = "page") => {
    prefs = { ...prefs, game: "gomoku", mode: "puzzle" };
    setKind("gomoku");
    startGame(by);
  },
  // 五子棋、象棋「游历」（截图用）
  journey: (game = "gomoku") => {
    prefs = { ...prefs, game, mode: "journey" };
    setKind(game);
    startGame("page");
  },
  ask: (game = "xiangqi") => {
    prefs = { ...prefs, game };
    idleSwitch();
    setKind(game);
    askPrimer();
  },
  // 象棋那一套（老的截图脚本用的）
  ...xqp.test,
  // 现在这种棋的
  test: () => pp().test,
  snapshot: () => pp().snapshot(),
};

// 给截图、页面测试读现在的局面（只读的一份拷贝）
window.__boardGames = () => ({
  kind,
  // 封盘（U2）：哪几种棋封着、五子棋快棋的表还剩多少（毫秒，没开是 null）
  sealed: Object.keys(sealed).filter((k) => sealed[k]),
  clockLeft: gmNow().clockLeft,
  go: kind === "go" ? goNow().snapshot() : null,
  xiangqi: kind === "xiangqi" ? xq.snapshot() : null,
  // 五子棋那一盘（换一手时是换一手的那一盘）：cells、moves、over、winner、you、her、thinking、level、mode、analyzed、pending
  ...gmNow().snapshot(),
  feed: feed.length,
  slip: !$("slip").hidden,
  board: $("board").clientWidth,
  review: review && {
    game: review.game ?? "gomoku",
    show: review.show ?? null,
    src: review.src,
    at: review.at,
    n: review.moves.length,
    analyzed: review.an.filter(Boolean).length,
    points: review.points?.map((p) => `${p.turn}${p.kind}`) ?? null,
    pending: review.pending?.turn ?? null,
    // 象棋：正停着的那一步以后她最好的那几步（局后分析的 pv；争一手的静帧拿它当罚你的线）
    lineNext: review.game === "xiangqi" ? (review.plies[review.at]?.lineNext ?? null) : null,
    contest: review.contest && { n: review.contest.n, at: Object.fromEntries(Object.entries(review.contest.at).map(([t, c]) => [t, c.state])) },
    // 再想一手：各手到哪一步、试过的几手对没对；正停着的那一手该下的（五子棋格子号、象棋 ICCS 整数）
    retry: review.retry && Object.fromEntries(Object.entries(review.retry).map(([t, r]) => [t, { state: r.state, tries: r.tries.map((x) => ({ move: x.move, found: x.found, loss: x.loss })) }])),
    // 走之前那个局面分析的候选（象棋 ICCS / 五子棋格子号，好的在前）：截图挑「不对的一手」用
    cands: review.at > 0 ? (review.game === "xiangqi" ? review.an[review.at - 1]?.best?.map((e) => e.move) : review.an[review.at - 1]?.ranked?.map((e) => e.i)) ?? null : null,
    best: review.game === "xiangqi" ? (review.plies[review.at]?.line?.[0] ?? null) : review.game === "go" ? null : (gomokuBest(review)?.cell ?? null),
  },
  branch: branch && { from: branch.from, moves: gmNow().moves, over: gmNow().game.over },
  // 争一手亲手下：那一盘停没停、比完了没有；复盘里那一手的结果
  hand: branch?.hand ? { turn: branch.hand.turn, state: branch.hand.state, ...(alt().hand ?? {}) } : null,
  xqBranch: xqBranch && { from: branch?.from ?? null, ...xqBranch.snapshot() },
  // 象棋复盘：棋盘上摆的是哪个局面（第几步、FEN、最后一步的记谱；摆着 pv、杀法时是摆出来以后的样子）
  xqBoard: review?.game === "xiangqi" ? xqBoardOf(review) : null,
  goBranch: goBranch && { from: branch?.from ?? null, ...goBranch.snapshot() },
  // 围棋复盘：棋盘上摆的是哪个局面（第几手、最后一手、黑白各几子；摆着 pv 时摆出来的那几手；形势图开没开、算没算完）
  goBoard: review?.game === "go" ? goBoardOf(review) : null,
});
function goBoardOf(rv) {
  const line = rv.show === "line" ? goLineAt(rv) : null;
  const g = goGameAt(rv, rv.moves, line ? rv.at - 1 : rv.at);
  const cells = Array.from(g.cells);
  const shown = [];
  if (line) for (const c of line.slice(0, 6)) if (g.play(c)) shown.push(goCoord(c, rv.size));
  return {
    at: rv.at,
    last: rv.at ? `第 ${rv.at} 手 ${rv.moves[rv.at - 1] < 0 ? "停" : goCoord(rv.moves[rv.at - 1], rv.size)}` : null,
    black: cells.filter((c) => c === GO_BLACK).length,
    white: cells.filter((c) => c === GO_WHITE).length,
    shown,
    own: rv.show === "own" ? (rv.an[rv.at] ? "开着" : "开着，在算") : "关着",
  };
}
function xqBoardOf(rv) {
  const ply = rv.plies[rv.at];
  const line = rv.show === "mate" && rv.mate ? { at: rv.mate.from, moves: rv.moves.slice(rv.mate.from) } : rv.show === "line" && ply?.line?.length ? { at: rv.at - 1, moves: ply.line.slice(0, 6) } : null;
  const at = line ? line.at : rv.at;
  const pos = xqPos(rv.fen, rv.moves, at);
  const words = line ? lineText(pos, line.moves) : [];
  for (const m of line?.moves ?? []) pos.make(m);
  return { at: rv.at, last: rv.at ? `第 ${rv.at} 步 ${rv.texts[rv.at - 1]}` : null, fen: pos.fen(), shown: words };
}
// 共用场景库（web/debug-scenes.js）：摆一个场景（act 为真时接着走那一步、或结束这一局）；回那一行字、该谁走。
// 调试窗口、截图脚本、页面测试用。场景库只在叫到时才加载
let scenesMod = null;
const loadScenes = () => (scenesMod ??= import("./debug-scenes.js"));
/** @returns {import("./debug-scenes.js").SceneApi} */
const sceneApi = () => ({
  setup: (m, o) => window.__boardGamesSetup(m, o),
  hush: () => window.__boardGamesHush(),
  xqTry: (a, b) => window.__boardGamesXqTry(a, b),
  goTry: (c) => window.__boardGamesGo.try(c),
  tryCell: (c) => window.__boardGamesTry(c),
  her: (m, o) => window.__boardGamesHer(m, null, o),
  end: (o) => window.__boardGamesEnd(o),
});
window.__boardGamesScene = async (name, o = {}) => {
  const m = await loadScenes();
  const s = m.sceneOf(name);
  if (!s) throw new Error(`没有这个场景：${name}`);
  m.setScene(s, sceneApi());
  if (o.act) m.actScene(s, sceneApi());
  return { say: m.sayOf(s), next: s.next, game: s.game, move: s.move ?? null };
};
/** 走场景的那一步（摆好以后另走：截图脚本先截「前」再走）。 */
window.__boardGamesSceneAct = async (name) => {
  const m = await loadScenes();
  const s = m.sceneOf(name);
  if (!s) throw new Error(`没有这个场景：${name}`);
  m.actScene(s, sceneApi());
};
// 调试页：现在挂着的那一个（调试关着是 null）；页面测试看
window.__boardGamesDebugPanel = () => debugPanel;
// 给截图：复盘停到第 k 手
window.__boardGamesAt = (k) => setAt(k);
// 截图、页面测试：争一手的深算直接给结果（{ overturned, line, plain }）
// 截图、页面测试：亲手下马上停（res 给了就不深算，直接当比完了：{ ok, gap, reason, plain }）
window.__boardGamesHand = (res = null) => {
  if (!branch?.hand) return;
  branch.hand.forced = res;
  alt().handStop?.();
};
// 截图、页面测试：再想一手在第 turn 手试一手（五子棋格子号、象棋 ICCS 整数；先停到那一手）
// 页面测试：这一局的大错都不再想了（「再想」的签换成「争一手」；测争一手那一套时先跳过再想一手）
window.__boardGamesRetrySkip = () => {
  if (!review) return;
  for (const p of review.points ?? []) {
    const r = retryOf(review, p.turn);
    if (r && r.state === "ask") (r.state = "gave"), (r.sel = null);
  }
  render();
};
window.__boardGamesRetry = (turn, move) => {
  if (!review) return;
  if (review.at !== turn) setAt(turn);
  retryTry(review, turn, move);
};
// 截图、页面测试：象棋再想一手点第 s 格（选子）
window.__boardGamesRetryPick = (s) => review && retryPick(review, review.at, s);
window.__boardGamesContest = (turn, res) => {
  if (!review) return;
  // 后台还在算的那一手不要了（给了结果就当算完）
  review.contest?.stop?.();
  if (review.contest) review.contest.stop = null;
  contestSettle(review, turn, res);
};
// 测试、截图看效果层（web/feel.js）：播一下、跳到最后、rAF 转着没有
window.__boardGamesFeel = feel;
// 页面测试：象棋硝烟起过几次、上一次几片灰烬
window.__boardGamesHaze = hazeLog;
// 声音的页面测试：声音层（state() 看开没开、建没建 AudioContext、排了哪些声）
window.__boardGamesSound = sound;
