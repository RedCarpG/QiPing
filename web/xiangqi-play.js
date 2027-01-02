// @ts-check
// 小窗里的象棋（docs/xiangqi.md，X1、X2）：一局的流程——点选 / 拖着走子、走不了说为什么、悔棋、认输、求和（你求和她按局势答；
// 她一局最多提一次）、她下（自带引擎切片跑）、她认输、一局完了报给插件。main.js 管侧边栏、记录、和插件说话的那一套，
// 下象棋时把棋盘、上沿、侧边栏「对局」页顶上那一块（形势、被吃的子、记谱、求和）交给这里（createXiangqi 回的那几个函数）。
// 规则 xiangqi-rules.js、记谱 xiangqi-notation.js、引擎 xiangqi-engine.js、开局库 xiangqi-book.js、画法 xiangqi-board-view.js。
// X2：轮到你的时候（她不在想）把还没算的局面用分析（xiangqi-analysis.js）算一遍，每一步报给插件（只有数：raw），
// 她说什么插件那边判；指导：拦你的坏棋（确定吗？小笺）、提示（标 1、2）、威胁（键盘 T：被捉的子标朱色小角、叫杀标一道线）；
// 「让着你」和指导里她不走杀棋，除非你连着两步大错。
// 「跟着你」（docs/adaptive-level.md §4，L2 象棋）：她照插件推来的梯子上那一级下（web/rungs.js 的 XIANGQI），一局里不变；
// 轮到她时先等这个局面的分析（和 bench/ladder.mjs 一样：分析先算她要走的局面，置换表共用），赢定了把保得住的几步（safe）交给她；
// 试探局要换的一级在局面平静时换。指导里她落子用插件给的那一级（比你高 2 级），拦、提示、威胁照旧用分析。

import { createXiangqiBoardView } from "./xiangqi-board-view.js";
import { Analysis, buildPly, shouldIntercept, toPct } from "./xiangqi-analysis.js";
import { createAdvised } from "./advised.js";
import { herDoubts } from "./feel-moves.js";
import { feelNow } from "./feel-hand.js";
import { xiangqiFocus, xiangqiGood } from "./feel-moments.js";
import { paintSlot } from "./feel-capture.js";
import { illegalSound } from "./feel-sound.js";
import { bookMoves, openingName } from "./xiangqi-book.js";
import { Search, clearTable, newMemory } from "./xiangqi-engine.js";
import { XIANGQI as XIANGQI_RUNGS, adaptiveSearch, findRung } from "./rungs.js";
import { threatsOf } from "./xiangqi-tactics.js";
import { rounds, toChinese } from "./xiangqi-notation.js";
import { lineGhosts, lineStepAt } from "./xiangqi-review.js";
import { engineLabel } from "./xiangqi-pika.js";
import {
  ADVISOR,
  BISHOP,
  BLACK,
  CANNON,
  Game,
  HANDICAP_NAMES,
  HANDICAPS,
  KNIGHT,
  PAWN,
  RED,
  ROOK,
  START_FEN,
  colorOf,
  fromOf,
  handicapFen,
  moveOf,
  nameOf,
  faceOf,
  piece,
  toOf,
  typeOf,
} from "./xiangqi-rules.js";
import { runSliced } from "./think.js";
import { openPause, sideOf, turnLine, youFirst } from "./kinds.js";
import { drawAnswer } from "./draw.js";
import { HIDDEN, JQ_DEFAULT, JieqiSearch, dealFen, jieqiBalance, jieqiText, jieqiView, jieqiXr, newJieqi } from "./jieqi.js";
import { JIEQI_KEYS, jieqiOfRecord, jieqiRulesOf, sheetVariants, variantsOfJieqi, variantsOfPrefs } from "./games/xiangqi/variants.js";
import { Q2, blitzMs, firstBy, mimicPick, noUndo, variantLine, variantsFor } from "./variants.js";
import { xiangqiFeatures } from "./mimic.js";
import { freshState, paceOf, paceWait, restraintOf, temperOf, temperPick, xiangqiSurface } from "./temper.js";
import XQ_GAME from "./games/xiangqi/index.js";
import { LEVEL_NAME, MIN_THINK_MS, SAFE_PCT, SWITCH_DELAY, createFxWait, createPlay, sealOf } from "./play/index.js";

/** 她认输（§1.5）：认真、全力，她这边连续 3 步局势分 ≤ −90（约少一个车以上），或者搜到 7 步内被将死。 */
const RESIGN_PCT = -90;
const RESIGN_RUN = 3;
/** 她提和（§1.5）：要连续 10 步 |局势分| ≤ 8。你求和她怎么答在 web/draw.js。 */
const DRAW_FLAT = 8;
/** 指导里一局最多拦几次（和 src/xiangqi-moments.ts 一样）。 */
const INTERCEPTS = 5;
/** 拦下来那一步小笺上写的原因：走了她有杀、白送子；别的不写（只问「确定吗？」）。 */
function slipWhyText(ply) {
  if (!ply) return "";
  if (ply.why === "allowMate") return ply.mate < 0 ? `走了她有 ${-ply.mate} 步杀` : "走了她就有杀";
  return ply.net <= -300 ? "这步白送子" : "";
}
/** 最强（X4）：Pikafish 每步多久。 */
const STRONG_MS = 1000;
export const XQ_HANDICAPS = HANDICAPS;
export { HANDICAP_NAMES };

/** 每档在自带引擎下是什么意思（设置页那一行）。 */
export function xqLevelNote(level) {
  if (level === "adaptive") return "棋逢对手：她照你最近几盘的下法调自己的力气，一局里不变。";
  if (level === "strong") return "最强：她每步用你装的 Pikafish 想 1 秒，远强过职业棋手，你基本赢不了；开局她会问要不要让你一个车。成绩另记一栏，不算进「棋逢对手」。";
  if (level === "easy") return "每步约 0.3 秒，往前看三四步，在差不多好的几步里随手挑一步；开局照着谱随便走。";
  if (level === "hard") return "每步约 4 秒（刚被将军时多想一会儿），往前看九到十步；开局只走常见的几路。";
  return "每步约 1.5 秒，往前看七八步；开局照着谱走。";
}

const ORDER = /** @type {number[]} */ ([ROOK, KNIGHT, CANNON, ADVISOR, BISHOP, PAWN]);
const COUNT = ["", "一", "两", "三", "四", "五"];

/**
 * @param {{ canvas: HTMLCanvasElement, send(d: unknown): void, render(): void, feedStart(text: string): void,
 *   say(text: string): void, prefs(): Record<string, any>, busy(): boolean } & Record<string, any>} ctx
 *   别的（paused、ask、rng、engine、adaptPlan、focusSlip、waitSeat、backToReview……）main.js 按需给。
 */
export function createXiangqi(ctx) {
  const view = createXiangqiBoardView(ctx.canvas);
  let game = new Game();
  /** @type {0 | 1} */
  let herColor = BLACK;
  /** 她下一手至少想这么久（她邀请开的那一盘她先，第一手前先停一停，web/kinds.js 的 openPause；用一次就回 0）。 */
  let firstWait = 0;
  let level = "normal";
  let handicap = "none";
  let giver = "her";
  let started = false;
  let over = false;
  let thinking = null;
  let paused = false;
  let undosUsed = 0;
  let selected = null;
  let cursor = null;
  let drag = null;
  let suppressClick = false;
  let result = null;
  let gen = 0;
  /** 最强（X4）：她每步用 Pikafish 下（level 是 hard）。 */
  let strong = false;
  /** 每一步的记谱（走之前的局面算的）。 */
  let texts = [];
  /** 她每次搜完的分（她那边看）。 */
  let herScores = [];
  let lowRun = 0;
  let drawOffered = false;
  /** 她提和了，等你答：同意 · 接着下。 */
  let offer = false;
  /** 你求和她不同意的那一句（侧边栏那块里写一会儿）。 */
  let drawNote = null;
  let mode = "play";
  /** 揭棋（docs/board-games/journey-design.md §4.9，R5）：这一局的规则（士象自由、暗着吃）；不是揭棋是 null。 */
  let jq = null;
  /** 启蒙第十课那一盘（docs/primer.md §4.1）：指点局、她让双马、她用「手下留情」那档；下完上沿「回课表」。 */
  let primer = false;
  /** 复盘里「从这里接着下」的那一盘（X3）：指点，不算成绩、不进记录；上沿第三个按钮是「‹ 回到复盘」。 */
  let branch = false;
  /**
   * 争一手第二步「亲手下」（docs/board-games/gufeng-refs.md §4）：换一手的一种，从你不服的那一步以后接着走，她用全力（装了 Pikafish 用它）罚，
   * 不拦、不给提示、不能悔棋、她不认输不提和；走满 total 步（两边加起来）或者分出胜负就停，交给 main.js 比局势（ctx.onHandEnd）。不是就 null。
   */
  let hand = null;
  /** plies[k]：第 k 步（页面这边也拼一份，画指导、形势用）；每个局面的分析在壳里（an.raws[k]：下了 k 步以后那个局面，轮到的一方看）。 */
  let plies = [];
  /** 指导：要走的那一步还在算 / 被拦住了 { move, phase: "checking" | "ask", before, after, ply }。 */
  let pending = null;
  let hints = [];
  const advised = createAdvised();
  let showThreats = false;
  let intercepts = 0;
  /** 指导：这一步走之前你用了哪些帮助（hint 要了提示、why 问了为什么、threats 开着威胁、confirm 被拦过、
   * retracted 被拦以后收回了、followed 走的就是标出来的推荐）；走完报给插件（她别把照提示走的当惊喜，棋缘记师徒的事）。 */
  let help = new Set();
  /** 你这局一共想了多久、这次轮到你是什么时候（棋缘判「乱点」）。 */
  let thinkMs = 0;
  let turnAt = 0;
  /** 「跟着你」：这一局她用的那一级、漏看的记忆、等着换的那一级 { rung, at }；指导里她落子用的那一级。 */
  let gameRung = null;
  let guideRung = null;
  /** 指点局中途退出了（leaveGuide）：{ level 开局那一档, undos 那时悔过几次 }；之后照对弈下，终局、复盘还按指点局记。 */
  let leftGuide = null;
  // 指点局：新局页上挑的难度（「棋逢对手」的指点局 level 是 easy，上沿照挑的写）
  let shownLevel = null;
  let rungMemory = null;
  let rungSwitch = null;
  /** 棋缘 Q2（web/variants.js）：这一局开着哪几样、她照你的习惯挑了几手、限时的钟、赌注不许悔棋。 */
  let vars = { mirror: false, blitz: false, series: false, renju: false };
  let mimicUsed = 0;
  // 性子（web/temper.js）：这一局的迟滞、换了几次
  let temperSt = freshState();
  // 这一局开局时性子开着没有（新局页「性子」那一行；下着时改了下一局起用）
  let temperGame = false;
  /** 这一局她带着性子下：开局时开着、对弈、棋逢对手，镜子局等不带的除外（docs/board-games/f4-design.md §2.5）。 */
  const temperLive = () => mode === "play" && !leftGuide && temperGame && level === "adaptive" && !vars.mirror && !jq && gameRung !== XIANGQI_RUNGS.at(-1)?.id;
  /** 她现在的情绪（不带性子时一直是「平」）。 */
  const moodNow = () => (temperLive() ? temperSt.mood : "平");
  let lockUndo = false;

  const youColor = () => (herColor === RED ? BLACK : RED);
  const send = ctx.send;
  const yourTurn = () => started && !over && !game.over && game.turn === youColor() && !thinking && !paused && !ctx.busy();
  // 壳（web/play/）：每个局面的分析（轮到你的时候算还没算的，她在想时不算，不抢她的时间）、限时的钟
  /** @type {import("./play/index.js").Play<import("./xiangqi-analysis.js").Raw & { by?: string }>} */
  const play = createPlay(XQ_GAME, ctx, {
    gen: () => gen,
    moves: () => game.moves.length,
    ended: () => game.over,
    // 揭棋不做分析（自带的分析会看到暗子的真身份）；效果层上那一下还在播先等它；她在想时不算，除非她在等这个局面的分析（「跟着你」）
    blocked: (waiting) => !!jq || paused || !started || ctx.busy() || fxWait("analysis", schedule) || (!!thinking && !waiting),
    next: (raws) => {
      const last = game.over ? game.moves.length - 1 : game.moves.length;
      for (let j = 0; j <= last; j++) if (!raws[j]) return j;
      return -1;
    },
    analyze: (k, done) => analyzeAt(inputAt(k), done),
    // 第 k 步的分析：页面拼一份（画用），报给插件的只有两个 raw
    emit: (k, before, after) => {
      const pos = positionAt(k - 1);
      const m = game.moves[k - 1];
      plies[k] = buildPly({ pos, move: m, by: pos.side === youColor() ? "you" : "her", turn: k, before, after, you: youColor() });
      // 前后两个局面有一个是 Pikafish 算的：告诉插件（水平分只用自带引擎的尺子）
      const pf = before?.by === "pikafish" || after?.by === "pikafish";
      send({ type: "xq-ply", turn: k, before, after, ...(pf ? { engine: "pikafish" } : {}) });
    },
    // 限时：轮到你走表，别的时候停
    clockOn: () => vars.blitz && started && !over && !game.over && game.turn === youColor() && !thinking,
    held: () => paused || ctx.busy(),
    blitzMs: () => blitzMs("xiangqi"),
    timeUp: () => timeUp(),
  });
  const an = play.an;
  const clock = play.clock;
  // 揭棋不许悔棋：退回去就知道下面扣着的是什么了
  const undosLeft = () => (jq ? 0 : play.undosLeft({ mode, level, lockUndo, used: undosUsed - (leftGuide?.undos ?? 0) }));
  const side = (c) => (c === RED ? "red" : "black");
  const herFirst = () => new Game({ fen: game.startFen }).turn === herColor;

  // ── 一局 ─────────────────────────────

  /**
   * 这一盘照设置怎么摆。执子（web/kinds.js 的 sideOf）：随机的开局时才掷（rng），没开局摆着看时当你执红（random 标着，上沿写「先后随机」）。
   */
  function settings(rng = null) {
    const p = ctx.prefs();
    const kind = HANDICAPS.includes(p.xqHandicap) ? p.xqHandicap : "none";
    const who = p.xqGiver === "you" ? "you" : "her";
    const side = sideOf(p, "xiangqi");
    const random = side === "random" && kind !== "first";
    const mine = rng ? youFirst(side, rng) : side !== "second";
    let her;
    if (kind === "first") her = who === "her" ? RED : BLACK; // 让先：受让的一方执黑先走
    else her = mine ? BLACK : RED;
    const giverColor = kind === "none" ? null : who === "her" ? her : her === RED ? BLACK : RED;
    // 揭棋：不让子；还没开局时摆一份全扣着的（真身份开局时才洗）
    if (p.mode === "jieqi") return { kind: "none", who, her: mine ? BLACK : RED, random: side === "random", fen: dealFen(1), mode: "jieqi", jq: { ...JQ_DEFAULT, ...jieqiRulesOf(variantsOfPrefs(p, "jieqi")) } };
    return { kind, who, her, random, fen: kind === "none" ? START_FEN : handicapFen(kind, /** @type {0 | 1} */ (giverColor)), mode: p.mode === "guide" ? "guide" : "play" };
  }

  function start(by = "page", opts = {}) {
    // 开新局照全局重设（封盘、暂停以后这里会留着 paused，新开的一局就一直停着）
    paused = !!ctx.paused?.();
    stopThinking();
    gen++;
    firstWait = opts.branch ? 0 : openPause(by);
    primer = !!opts.primer;
    branch = !!opts.branch;
    hand = opts.branch?.hand ? { total: opts.branch.hand.plies, done: false, from: opts.branch.moves.length } : null;
    const s = primer
      ? { kind: "knights", who: "her", her: BLACK, fen: handicapFen("knights", BLACK), mode: "guide" }
      : branch
        ? { kind: opts.branch.handicap ?? "none", who: opts.branch.giver ?? "her", her: opts.branch.her, fen: opts.branch.fen, mode: hand ? "play" : "guide" }
        : settings(ctx.rng ?? Math.random);
    // 赌注：上一盘输的人这一盘执后手（不让子的对弈）
    const fb = primer || branch ? null : firstBy(s.mode, s.kind !== "none");
    if (fb) s.her = fb === "you" ? BLACK : RED;
    vars = primer || branch ? variantsFor("xiangqi", {}, {}) : variantsFor("xiangqi", ctx.prefs(), { mode: s.mode, handicap: s.kind !== "none" });
    lockUndo = !primer && !branch && noUndo(s.mode, s.kind !== "none");
    mimicUsed = 0;
    temperSt = freshState();
    temperGame = Q2.temper.on;
    clock.stop();
    handicap = s.kind;
    giver = s.who;
    herColor = s.her;
    jq = s.mode === "jieqi" ? s.jq : null;
    game = jq ? newJieqi({ seed: (opts.seed ?? Date.now() ^ Math.floor(Math.random() * 2 ** 31)) >>> 0, rules: jq }) : new Game({ fen: s.fen });
    clearTable();
    resetAnalysis();
    const p = ctx.prefs();
    mode = s.mode;
    leftGuide = null;
    // 指导：她用「让着你」那档下（不走杀棋），悔棋不限；有水平分时她落子用插件给的那一级（还是不走杀棋）
    const lv = play.levels(p, { mode, primer, branch });
    shownLevel = lv.shownLevel;
    level = lv.level;
    // 最强（X4）：只在对弈、装了 Pikafish 时；level 写 hard（悔棋次数、终局台词照全力），她落子问 Pikafish
    strong = mode === "play" && !primer && !branch && !!p.xqStrong && !!ctx.engine?.installed();
    if (strong) level = "hard";
    // 亲手下：全力以赴；装了 Pikafish 的用它（不看设置里开没开「最强」）
    if (hand) {
      level = "hard";
      strong = !!ctx.engine?.installed();
    }
    // 揭棋没有「棋逢对手」的梯子：照认真那档下（成绩也不进梯子）
    if (jq && level === "adaptive") level = "normal";
    // 「跟着你」：照插件推来的那一级下（还没推来时先用让着你那一级）
    const plan = primer || branch || jq ? null : (ctx.adaptPlan?.() ?? null);
    ({ gameRung, guideRung } = play.rungs({ level, mode, guideOwn: lv.guideOwn, plan, fallback: "X2" }));
    rungMemory = newMemory();
    rungSwitch = null;
    pending = null;
    hints = [];
    showThreats = false;
    intercepts = 0;
    help = new Set();
    thinkMs = 0;
    turnAt = Date.now();
    started = true;
    over = false;
    undosUsed = 0;
    selected = cursor = drag = null;
    result = null;
    texts = [];
    herScores = [];
    lowRun = 0;
    drawOffered = false;
    offer = false;
    drawNote = null;
    const hc = handicap !== "none" ? ` · ${giver === "her" ? "她" : "你"}${HANDICAP_NAMES[handicap]}` : "";
    if (branch) {
      // 换一手：摆好前面那几步（不报给插件、不再判「值得说」），算好的分析接着用
      const pre = opts.branch.moves;
      for (const m of pre) {
        texts.push(toChinese(game.pos.cells, m));
        if (!game.play(m)) break;
      }
      const n = game.moves.length;
      an.carry(opts.branch.raws, n);
      ctx.feedStart(hand ? `亲手下 · 从第 ${n + 1} 步接着走，最多 ${hand.total} 步` : `从第 ${n + 1} 步接着走`);
      send({ type: "game-start", game: "xiangqi", level, mode, herColor: side(herColor), by, handicap, giver, from: game.moves.slice(), ...(game.startFen !== START_FEN ? { fen: game.startFen } : {}), ...(hand ? { hand: true } : {}) });
    } else {
      ctx.feedStart(`开局 · ${jq ? "揭棋" : "象棋"} · ${primer ? "启蒙第十课 · " : ""}${primer ? "指点" : strong ? "最强（Pikafish）" : `${LEVEL_NAME[level]}${mode === "guide" ? " · 指点" : ""}`}${hc} · 你执${youColor() === RED ? "红" : "黑"}`);
      // 揭棋：插件要照着记、复盘，开局的 FEN（带真身份）一起给它；对弈的规矩照 play（不进梯子）
      send({
        type: "game-start",
        game: "xiangqi",
        level,
        mode: jq ? "play" : mode,
        herColor: side(herColor),
        by,
        handicap,
        giver,
        ...(gameRung ? { rung: gameRung } : {}),
        ...(primer ? { primer: true } : {}),
        ...(strong ? { strong: true } : {}),
        ...(jq ? { jieqi: { fen: game.startFen, ...Object.fromEntries(JIEQI_KEYS.map((k) => [k, jq[k] === true])) } } : {}),
      });
    }
    schedule();
    if (game.turn === herColor) herMove();
    ctx.render();
  }

  /** 走一步（你的或她的）：报给插件；完了就结束。 */
  /** 最近这一步谁走的、她犹豫没有（棋盘的「拿起和落下」看它）。 */
  let lastDrop = null;
  /** 指点局里你刚走的这一步是好棋：那一步，不是就 -1；guidePly 是指点时刚算完的这一步（commit 看它）。 */
  let lastGood = -1;
  let guidePly = null;
  /** 她犹豫不犹豫（docs/board-games-feel.md §10.6）：搜索用得久，或这个局面的分析里前两步差不多。犹豫时先拿起来悬一下再走。 */
  function herDoubt(ms) {
    const raw = an.raws[game.moves.length];
    const b = raw?.best ?? [];
    const best = b[0] ? toPct(b[0].score, raw?.mate ?? 0) : null;
    const second = b[1] ? toPct(b[1].score) : null;
    return herDoubts({ ms, best, second, fast: vars.blitz, loose: paceOf(moodNow()).doubt });
  }

  function commit(m, after, doubt = false) {
    const by = game.turn === youColor() ? "you" : "her";
    lastDrop = { by, doubt: by === "her" && doubt };
    const text = jq ? jieqiText(game.pos.cells, m) : toChinese(game.pos.cells, m);
    if (by === "you" && mode === "guide") {
      if (hints.includes(m)) help.add("followed");
      if (showThreats) help.add("threats");
    }
    const used = by === "you" && mode === "guide" ? [...help] : [];
    // 好棋：和她夸你的那一条同一个标准（开局前 5 回合、开局库里不算；用了帮助不算）
    const gp = guidePly?.move === m ? guidePly : null;
    guidePly = null;
    lastGood = by === "you" && gp && xiangqiGood(gp, { round: game.round }, used) ? m : -1;
    if (!game.play(m)) return false;
    if (by === "you") help = new Set();
    texts.push(text);
    selected = null;
    pending = null;
    hints = [];
    offer = by === "her" ? offer : false;
    if (by === "you") thinkMs += Math.max(0, Date.now() - turnAt);
    else turnAt = Date.now();
    send({ type: "xq-move", turn: game.moves.length, move: m, by, ...(used.length ? { help: used } : {}) });
    if (after && !game.over) gotRaw(game.moves.length, after);
    // 亲手下：分出胜负、走满了就停（不报终局：不算成绩，结果 main.js 比完局势报给插件）
    if (hand && (game.over || game.moves.length - hand.from >= hand.total)) {
      endHand();
      return true;
    }
    if (game.over) {
      // 最后一步也报（走完一局就完了：after 是 null）
      whenAnalyzed(game.moves.length - 1, () => emitPly(game.moves.length));
      finish({});
      return true;
    }
    if (by === "you") herMove();
    else schedule();
    ctx.render();
    return true;
  }

  /** 亲手下停了：不再走、不再算；盘面留着，main.js 接着深算比局势。 */
  function endHand() {
    stopThinking();
    clock.stop();
    pending = null;
    hints = [];
    selected = null;
    hand.done = true;
    over = true;
    ctx.render();
    const w = game.result?.winner ?? null;
    ctx.onHandEnd?.({ moves: game.moves.slice(), winner: w === null ? null : w === herColor ? "her" : "you" });
  }

  // ── 分析：轮到你的时候算还没算的局面（她在想时不算，不抢她的时间）──────

  function inputAt(k) {
    const moves = game.moves.slice(0, k);
    return {
      startFen: game.startFen,
      moves,
      legalMoves: () => {
        if (k === game.moves.length) return game.legalMoves();
        const g = new Game({ fen: game.startFen });
        for (const m of moves) g.play(m);
        return g.legalMoves();
      },
    };
  }

  /** 效果层上 lead 的那一下（「再来一局」的归位、将死……）还在播：回 true，播完再叫 fn。
   *  分析、她的搜索都是一片片在主线程上跑的，和动画一起跑会抢掉动画的帧。 */
  const fxWait = createFxWait(() => feelNow()?.remaining("lead") ?? 0);

  /** 算一个局面：装了 Pikafish 就问插件（X4），没装、出错、超时用自带的分析（切片跑）。local 是给自带分析的输入（默认就是 input）。 */
  function analyzeAt(input, done, local = input) {
    const builtin = (d) => runSliced(new Analysis(local), d);
    return ctx.engine ? ctx.engine.analyze(input, (raw) => done(raw), builtin) : builtin(done);
  }

  const schedule = () => an.schedule();
  const stopAnalysis = () => an.stop();
  const resetAnalysis = () => {
    an.reset();
    plies = [];
  };
  const gotRaw = (k, raw) => an.got(k, raw);
  const whenAnalyzed = (k, fn) => an.when(k, fn);
  const emitPly = (k) => an.emit(k);

  function positionAt(k) {
    const g = new Game({ fen: game.startFen });
    for (const m of game.moves.slice(0, k)) g.pos.make(m);
    return g.pos;
  }

  /** 她能不能走杀棋（让着你、指导）：你连着两步大错才行。 */
  function allowMate() {
    const yours = plies.filter((p) => p && p.by === "you");
    return yours.length >= 2 && yours.slice(-2).every((p) => p.grade === "blunder");
  }

  /** 从 from 走到 to；走不了就闪一下、说为什么。 */
  function tryMove(from, to) {
    if (!yourTurn()) return false;
    const why = game.whyNot(from, to);
    if (why) {
      ctx.say(why.text);
      view.flashAt(to);
      // 声音：将帅被拦两记闷鼓、蹩马腿 / 塞象眼一下小的「咯」
      illegalSound(why.key);
      send({ type: "xq-illegal", key: why.key });
      return false;
    }
    const m = moveOf(from, to);
    if (mode !== "guide" || hand || intercepts >= INTERCEPTS || advised.has(game, m) || (game.startFen === START_FEN && bookMoves(game.pos).some((e) => e.move === m))) return commit(m);
    // 指导：先算这一步（子先停成半透明），坏棋就拦一下
    const n = game.moves.length;
    const g = gen;
    pending = { move: m, phase: "checking" };
    selected = null;
    ctx.render();
    whenAnalyzed(n, (before) => {
      if (g !== gen || pending?.move !== m || game.moves.length !== n) return;
      const next = new Game({ fen: game.startFen });
      for (const x of game.moves) next.play(x);
      if (!next.play(m)) return;
      const done = (after) => {
        if (g !== gen || pending?.move !== m || game.moves.length !== n) return;
        const ply = buildPly({ pos: positionAt(n), move: m, by: "you", turn: n + 1, before, after, you: youColor() });
        if (!shouldIntercept(ply)) {
          guidePly = ply;
          return commit(m, after ?? undefined);
        }
        intercepts++;
        help.add("confirm");
        pending = { move: m, phase: "ask", before, after, ply };
        hints = [];
        send({ type: "xq-confirm", turn: n + 1, move: m, before, after });
        ctx.render();
        ctx.focusSlip?.();
      };
      if (next.over) return done(null);
      analyzeAt({ startFen: next.startFen, moves: next.moves.slice() }, done, next);
    });
    return true;
  }

  // 拦下来的小笺：就走这步 · 收回 · 为什么？
  function slipGo() {
    if (pending?.phase !== "ask") return;
    const { move, after } = pending;
    pending = null;
    commit(move, after ?? undefined);
  }
  function slipBack() {
    if (pending?.phase === "ask") help.add("retracted");
    pending = null;
    hints = [];
    ctx.render();
  }
  function slipWhy() {
    if (pending?.phase !== "ask") return;
    hints = pending.ply.best.filter((b) => b.move !== pending.move).slice(0, 2).map((b) => b.move);
    advised.add(game, hints);
    help.add("why");
    ctx.ask("为什么？", "why");
    ctx.render();
  }

  /** 提示（指导）：标 1–2 个推荐，侧边栏她讲为什么。 */
  function hint() {
    if (!yourTurn() || mode !== "guide" || pending || hand) return;
    const n = game.moves.length;
    whenAnalyzed(n, (raw) => {
      if (game.moves.length !== n) return;
      hints = raw.best.filter((e, k) => k === 0 || e.score >= raw.best[0].score - 60).slice(0, 2).map((e) => e.move);
      advised.add(game, hints);
      help.add("hint");
      ctx.render();
      ctx.ask("提示", "hint");
    });
  }

  /** 下着的指点局（不是启蒙那一盘、接着走、亲手下）能退出指点。 */
  const canLeaveGuide = () => started && !over && mode === "guide" && !primer && !branch && !hand;

  /**
   * 退出指点：这一盘接着下，她照平常那一档下（play.leaveLevel；不换成「最强」），不再拦、不再给提示、威胁标记收起；
   * 拦着的那一步收回。悔棋照那一档的次数从现在算；下一局起也是对弈（main.js 把偏好改回 play）。
   */
  function leaveGuide() {
    if (!canLeaveGuide()) return false;
    leftGuide = { level, undos: undosUsed };
    mode = "play";
    ({ level, gameRung } = play.leaveLevel(ctx.prefs(), { plan: ctx.adaptPlan?.() ?? null, fallback: "X2" }));
    guideRung = null;
    shownLevel = null;
    rungSwitch = null;
    pending = null;
    hints = [];
    showThreats = false;
    help = new Set();
    send({ type: "guide-off", game: "xiangqi" });
    ctx.render();
    return true;
  }

  function toggleThreats() {
    if (mode !== "guide" || !started || over) return;
    showThreats = !showThreats;
    if (showThreats) help.add("threats");
    ctx.render();
  }

  /** 棋风学你（docs/board-games/bond.md §3.3）：对弈里照比例（镜子局每一步）等这个局面的分析，在差不多好的几步里挑像你的。 */
  function likeYou(engine, done) {
    if (mode !== "play" || leftGuide || primer || strong || hand) return done(engine);
    const n = game.moves.length;
    const g0 = gen;
    let dead = false;
    // 等分析的这一会儿还算她在想（别的地方别再叫她走）
    thinking = () => (dead = true);
    whenAnalyzed(n, (raw) => {
      if (dead || g0 !== gen || game.moves.length !== n || over) return;
      thinking = null;
      const pos = game.pos;
      const cands = (raw?.best ?? []).map((e) => ({ move: e.move, score: e.score }));
      const startTurn = new Game({ fen: game.startFen }).turn;
      const moverAt = (k) => (k % 2 === 0 ? startTurn : startTurn ^ 1);
      let nth = 0;
      for (let k = 0; k < n; k++) if (moverAt(k) === herColor) nth++;
      // 性子：先性子，没换再看学你（同一手只换一次）。最强那一级不带
      if (temperLive()) {
        const pcts = [];
        for (let k = Math.max(0, n - 5); k <= n; k++) {
          const r = an.raws[k];
          if (!r || r.over) {
            pcts.length = 0;
            continue;
          }
          pcts.push(toPct(r.score, Math.abs(r.mate) <= 9 ? r.mate : 0) * (moverAt(k) === herColor ? 1 : -1));
        }
        const idx = Math.max(0, XIANGQI_RUNGS.findIndex((r) => r.id === gameRung));
        const t = temperOf({ game: "xiangqi", nth, pcts, r: restraintOf("xiangqi", idx, XIANGQI_RUNGS.length), temperament: Q2.temper.temperament, base: Q2.temper.base }, temperSt);
        temperSt = t.state;
        const tp = temperPick("xiangqi", {
          mood: t.mood,
          s: t.s,
          state: temperSt,
          nth,
          cands,
          engine,
          featsOf: (mv) => xiangqiSurface(pos, mv),
          decisive: (top) => Math.abs(toPct(top, raw?.mate ?? 0)) >= 90,
        });
        if (tp.swapped) {
          temperSt = tp.state;
          return done(tp.move);
        }
      }
      const pick = mimicPick("xiangqi", {
        mirror: vars.mirror,
        cands,
        engine,
        featsOf: (mv) => xiangqiFeatures(pos, mv, nth),
        decisive: (top) => Math.abs(toPct(top, raw?.mate ?? 0)) >= 90,
      });
      if (pick.mimic) mimicUsed++;
      done(pick.move);
    });
  }

  /**
   * 她算完了（算了 ms 毫秒）：什么时候落到盘上。最少想 MIN_THINK_MS；效果层还在播要整段播完的那一下（将军、吃子碎开，
   * feel.remaining("lead")）就等它播完再落（不然她出将时将军那一下还拿着将，盘上两个将）。动效「关」、被跳过了就不等。
   * 回一个函数，调了就不落了。
   */
  function herLands(ms, land, minMs = MIN_THINK_MS) {
    let timer = 0;
    const until = performance.now() + Math.max(0, minMs - ms);
    // 等效果层时每 120 毫秒看一次：被点一下跳过了就不再干等
    const check = () => {
      const w = Math.max(until - performance.now(), feelNow()?.remaining("lead") ?? 0);
      if (w > 0) timer = setTimeout(check, Math.min(w, 120));
      else land();
    };
    timer = setTimeout(check, Math.max(0, minMs - ms));
    return () => clearTimeout(timer);
  }

  function herMove() {
    if (!started || over || game.over || paused || ctx.busy()) return;
    const g = gen;
    if (fxWait("her", () => g === gen && herMove())) return;
    const t0 = performance.now();
    //Cirra 替你开的那一盘（聊天里叫的、邀约……，firstWait > 0）
    // 她先：等你在小窗里点一下或按个键（main.js 的 waitSeat），再停 firstWait 落第一手；开局的墨雾在播时也等它散完
    if (ctx.waitSeat?.(firstWait > 0, () => g === gen && herMove())) return;
    // 性子：急、上头落得快，沉慢一点（web/temper.js 的 paceWait；情绪是她上一手定下的）
    const minMs = paceWait(moodNow(), Math.max(MIN_THINK_MS, firstWait), MIN_THINK_MS, vars.blitz);
    firstWait = 0;
    let cancelWait = null;
    const onBest = (best) => {
      const ms = performance.now() - t0;
      // 等最短思考时间的这一会儿，先把这颗子沿路、落点上打过光的样子算上
      if (best.move >= 0) view.warmMove(fromOf(best.move), toOf(best.move));
      cancelWait = herLands(ms, () => {
        thinking = null;
        if (g !== gen) return;
        if (best.move < 0) return;
        if (best.note === "search") herScores.push(toPct(best.score, best.mate));
        // 揭棋：她看到自己 7 步内被杀才认输；不提和、不学你（翻出什么是运气，局势分一步一跳）
        if (jq) {
          if (level !== "easy" && best.mate < 0 && -best.mate <= 7) return finish({ herResigned: true });
          return commit(best.move, undefined, herDoubt(ms));
        }
        // 她认输：认真、全力两档（指导用的是让着你，不认输）
        if (level !== "easy" && best.note === "search" && !hand) {
          lowRun = herScores.at(-1) <= RESIGN_PCT ? lowRun + 1 : 0;
          const mated = best.mate < 0 && -best.mate <= 7;
          if (lowRun >= RESIGN_RUN || mated) return finish({ herResigned: true });
        }
        // 她提和（一局最多一次）：过了 30 回合、连续 10 步局面平，双方都没车或者 10 回合没吃子
        if (!drawOffered && !hand && level !== "easy" && game.round > 30 && herScores.length >= 10 && herScores.slice(-10).every((v) => Math.abs(v) <= DRAW_FLAT)) {
          const rooks = game.pos.material(RED)[ROOK] + game.pos.material(BLACK)[ROOK];
          if (!rooks || /** @type {number} */ (game.quiet.at(-1)) >= 20) {
            drawOffered = true;
            offer = true;
            send({ type: "xq-draw", phase: "offer" });
          }
        }
        likeYou(best.move, (mv) => {
          if (g === gen) commit(mv, undefined, herDoubt(ms));
        });
      }, minMs);
    };
    let cancelSearch = () => {};
    thinking = () => {
      cancelSearch();
      cancelWait?.();
    };
    const rung = level === "adaptive" ? findRung("xiangqi", gameRung) : mode === "guide" && guideRung ? findRung("xiangqi", guideRung) : null;
    if (jq) {
      // 揭棋：她只拿公开的局面算（暗子只知道站在哪、还没露面的有哪些，web/jieqi.js 的 jieqiView）
      cancelSearch = runSliced(new JieqiSearch(jieqiView(game, jq), level), onBest);
    } else if (level === "adaptive" && rung) {
      // 跟着你：等这个局面的分析（本来就要算，先算她的），赢定了把保得住的几步交给她（§4.4）；试探局要换的一级在这里换（§4.7）
      const n = game.moves.length;
      let off = false;
      let inner = null;
      cancelSearch = () => {
        off = true;
        inner?.();
      };
      whenAnalyzed(n, (raw) => {
        if (off || g !== gen || game.moves.length !== n) return;
        applySwitch(n);
        const r = findRung("xiangqi", gameRung) ?? rung;
        const { level: lv, persona, safeLevel } = adaptiveSearch(r);
        const safe = raw && toPct(raw.score, raw.mate) >= SAFE_PCT ? raw.best.filter((e) => toPct(e.score) >= SAFE_PCT).map((e) => e.move) : undefined;
        inner = runSliced(new Search(game, lv, { persona, memory: persona ? rungMemory : undefined, safe, safeLevel }), onBest);
      });
    } else if (rung) {
      // 指导（§11 第 7 条 A）：拦、提示、威胁照旧用分析；她落子用比你高 2 级的那一级，还是不走杀棋（你连着两步大错除外）
      const { level: lv, persona } = adaptiveSearch(rung);
      cancelSearch = runSliced(new Search(game, lv, { persona, memory: persona ? rungMemory : undefined, noMate: !allowMate() }), onBest);
    } else if (strong && ctx.engine) {
      // 最强（X4）：Pikafish 每步 1 秒；它推荐的被 §1.3 禁了就取下一个（插件按规则筛过，这里再对一遍）；出错、没回就用全力那档
      const legal = new Set(game.legalMoves());
      const local = (d) => runSliced(new Search(game, "hard", {}), d);
      cancelSearch = ctx.engine.analyze(
        { startFen: game.startFen, moves: game.moves.slice() },
        (raw, by) => {
          if (by !== "pikafish") return onBest(raw);
          const pick = raw.best.find((e) => legal.has(e.move));
          if (!pick) {
            cancelSearch = local(onBest);
            return;
          }
          onBest({ move: pick.move, score: pick.score, mate: pick.move === raw.best[0]?.move ? raw.mate : 0, note: "search" });
        },
        local,
        { purpose: "move", ms: STRONG_MS },
      );
    } else {
      // 让着你、指导：不走杀棋（你连着两步大错除外）
      // 走到这里的只有三档手动的难度
      cancelSearch = runSliced(new Search(game, /** @type {import("./xiangqi-engine.js").Level} */ (level), level === "easy" ? { noMate: !allowMate() } : {}), onBest);
    }
    ctx.render();
  }

  /** 试探局：插件说要换一级，等到局面平静（她没被将军、你刚才那步没吃子）再换；顺延超过 6 步就不换了（§4.7）。 */
  function applySwitch(n) {
    if (!rungSwitch) return;
    const calm = !game.pos.inCheck(herColor) && !game.captures.at(-1);
    if (calm) {
      gameRung = rungSwitch.rung;
      rungSwitch = null;
      send({ type: "rung-used", rung: gameRung, turn: n + 1 });
    } else if (n - rungSwitch.at > SWITCH_DELAY) rungSwitch = null;
  }

  function stopThinking() {
    if (thinking) thinking();
    thinking = null;
  }
  const yourMoves = () => game.moves.filter((_, k) => (k % 2 === 0) === (new Game({ fen: game.startFen }).turn === youColor())).length;

  function finish({ herResigned = false, youResigned = false, agreed = false, timeout = false }) {
    stopThinking();
    clock.stop();
    pending = null;
    hints = [];
    showThreats = false;
    if (youResigned) game.resign(youColor());
    else if (herResigned) game.resign(herColor);
    else if (agreed) game.agreeDraw();
    const r = game.result ?? { winner: null, reason: "agreed" };
    const res = r.winner === null ? "draw" : r.winner === herColor ? "her" : "you";
    result = { result: res, reason: r.reason, herResigned, youResigned, timeout };
    over = true;
    offer = false;
    selected = null;
    send({
      type: "game-end",
      game: "xiangqi",
      level: leftGuide?.level ?? level,
      mode: jq ? "play" : leftGuide ? "guide" : mode,
      ...(leftGuide ? { guideOff: true } : {}),
      ...(jq ? { jieqi: true } : {}),
      result: res,
      reason: r.reason,
      resigned: youResigned,
      herResigned,
      moves: game.moves.length,
      yourMoves: yourMoves(),
      undos: undosUsed,
      thinkMs,
      herColor: side(herColor),
      ...(strong ? { strong: true } : {}),
      handicap,
      giver,
      ...(mimicUsed ? { mimic: mimicUsed } : {}),
      ...(timeout ? { timeout: true } : {}),
    });
    ctx.render();
  }

  /** 限时：你这一步超时（算认输）。 */
  function timeUp() {
    if (!started || over || game.over || game.turn !== youColor()) return;
    finish({ youResigned: true, timeout: true });
  }

  /** 限时的钟（main.js 每次 render 叫）：轮到你走表，别的时候停。 */
  const syncClock = play.syncClock;

  /** 认输（确认在页面那一层：上沿「认输」先弹一张小笺）。 */
  function resign() {
    if (!started || over) return;
    finish({ youResigned: true });
  }

  /**
   * 你求和（照 web/draw.js：她那边 ≥ +25 不接，均势、劣势接；以前前 10 回合不和、均势要过 20 回合）。
   * any：新局那张小笺上点的，不用轮到你（她正想着也行：接了就停下）。回她怎么答（没法求和回 null）。
   */
  function askDraw({ any = false } = {}) {
    if (!started || over || game.over || (!any && !yourTurn())) return null;
    const answer = drawAnswer(herScores.at(-1) ?? null);
    send({ type: "xq-draw", phase: "ask", answer });
    if (answer === "yes") {
      stopThinking();
      finish({ agreed: true });
      return answer;
    }
    drawNote = { text: "她不同意：她还想赢呢。", until: Date.now() + 4000 };
    setTimeout(ctx.render, 4100);
    ctx.render();
    return answer;
  }

  function answerOffer(yes) {
    if (!offer) return;
    offer = false;
    send({ type: "xq-draw", phase: yes ? "accept" : "decline" });
    if (yes) return finish({ agreed: true });
    ctx.render();
  }

  function takeBack() {
    if (!started || over || paused || hand) return;
    const left = undosLeft();
    if (left !== null && left <= 0) return;
    const back = thinking ? 1 : 2;
    if (game.moves.length < back + (herFirst() ? 1 : 0)) return;
    stopThinking();
    gen++;
    selected = drag = null;
    game.undo(back);
    texts.length = game.moves.length;
    stopAnalysis();
    pending = null;
    hints = [];
    const n = game.moves.length;
    an.cut(n);
    plies.length = Math.min(plies.length, n + 1);
    // 指导：悔棋不清空这一步用过的帮助，重走的那一步记 undo（docs/board-games/decisions.md §12 第 6 条）
    if (mode === "guide") help.add("undo");
    turnAt = Date.now();
    herScores.length = Math.max(0, herScores.length - 1);
    undosUsed++;
    lowRun = 0;
    offer = false;
    send({ type: "undo", left: undosLeft(), turn: game.moves.length });
    schedule();
    ctx.render();
  }

  const canUndo = () =>
    started && !over && !paused && game.moves.length >= (thinking ? 1 : 2) + (herFirst() ? 1 : 0) && (undosLeft() === null || /** @type {number} */ (undosLeft()) > 0);

  // ── 画 ─────────────────────────────

  function resultText() {
    if (!result) return "";
    if (result.youResigned) return `${result.timeout ? "香尽" : "认输"} · 负`;
    if (result.herResigned) return "她认输 · 胜";
    const why = { mate: "将死", stalemate: "困毙", rule60: "60 回合没吃子", repetition: "三次重复", agreed: "双方同意", material: "双方都没有进攻的子" }[result.reason] ?? "";
    if (result.result === "draw") return `和棋 · ${why}`;
    return result.result === "her" ? `负 · ${why}` : `胜 · ${why}`;
  }

  function statusText() {
    if (!started) return { text: "象棋 · 点河界开局", win: false };
    if (paused && ctx.pauseShown?.() !== false) return { text: "已暂停", win: false };
    if (hand?.done) return ctx.handStatus?.() ?? { text: "亲手下 · 已结束", win: false };
    if (over) return { text: resultText(), win: result?.result === "you" };
    // 象棋一律数「步」（上沿以前写「第 3 回合」，封盘、复盘写「步」，混着）；这一步是第几步
    const ply = game.moves.length + 1;
    // 第一格「第 N 步 · 你执红 · 谁走」（执什么从第二格挪到这里，三种棋一样）
    const line = (what) => ({ ...turnLine({ count: ply, unit: "步", side: youColor() === RED ? "红" : "黑", what }), win: false });
    if (thinking) return line("她在想……");
    if (pending?.phase === "checking") return line("她在看这一步……");
    if (game.pos.inCheck(youColor())) return line("被将军");
    if (game.turn === herColor && ctx.seatWaiting?.()) return line(ctx.seatWaiting());
    return line("轮到你");
  }

  function modeLine() {
    const p = ctx.prefs();
    if (primer) return `启蒙第十课 · 指点 · 她让双马${started && !over && showThreats ? " · 威胁开着" : ""}`;
    if (branch) return `接着走 · 指点（不算成绩）${started && !over && showThreats ? " · 威胁开着" : ""}`;
    const s = started ? { kind: handicap, who: giver, her: herColor } : settings();
    const lv = started ? level : p.level;
    const md = started ? mode : p.mode === "guide" ? "guide" : p.mode === "jieqi" ? "jieqi" : "play";
    if (md === "jieqi") {
      // 开着的规则花样（士象自由、过河兵……）：下着时按这一局的，没开局按新局页上的
      const on = new Set(started ? variantsOfJieqi(jq) : variantsOfPrefs(p, "jieqi"));
      const names = sheetVariants("jieqi").filter((v) => on.has(v.id)).map((v) => ` · ${v.name}`).join("");
      return `揭棋 · ${LEVEL_NAME[lv === "adaptive" ? "normal" : lv] ?? "认真下"}${started ? "" : s.random ? " · 先后随机" : ` · 你执${s.her === RED ? "黑" : "红"}`}${names}`;
    }
    const hc = s.kind !== "none" ? ` · ${s.who === "her" ? "她" : "你"}${HANDICAP_NAMES[s.kind]}` : "";
    const v = started ? vars : variantsFor("xiangqi", p, { mode: md, handicap: s.kind !== "none" });
    const st = started ? strong : md === "play" && !!p.xqStrong && !!ctx.engine?.installed();
    // 上沿一律「玩法 · 难度」打头（以前象棋只写难度）；下着的时候执什么在第一格，没开局才写在这里
    // 指点（是对弈里的开关）：「对弈 · 认真 · 指点」
    const lvGuide = started ? (shownLevel ?? lv) : lv;
    return `${play.levelLine({ guide: md === "guide", level: lv, guideLevel: lvGuide, name: st ? "最强" : null })}${started ? "" : s.random ? " · 先后随机" : ` · 你执${s.her === RED ? "黑" : "红"}`}${hc}${engineTag(st)}${md === "guide" && started && !over && showThreats ? " · 威胁开着" : ""}${over ? "" : variantLine("xiangqi", v, { mode: md, handicap: s.kind !== "none" })}`;
  }

  /** 「最强」这局 Pikafish 用不了（出错退回全力那档）时上沿写一句（X4）；别的时候引擎写在侧边栏形势那一行。 */
  function engineTag(st) {
    const e = ctx.engine;
    if (!e || !st) return "";
    return e.usable() ? "" : " · Pikafish 用不了，先用不留手";
  }

  /** 这局的分析是谁算的（X4，侧边栏形势那一行）：最近一次用的那个；还没算过照现在能不能用。 */
  function engineName() {
    const e = ctx.engine;
    if (!e) return "自带引擎";
    const pf = e.last ? e.last === "pikafish" : e.usable();
    if (!pf) return "自带引擎";
    return e.state.kind === "ok" ? engineLabel(e.state) : "Pikafish";
  }

  function renderActs(a1, a2, a3, setBtn, armedNew) {
    if (hand) {
      // 亲手下：不悔棋、不提示，只能回复盘（没走完回去也算这一步走过了）
      setBtn(a1, "", { on: false });
      setBtn(a2, "", { on: false });
      setBtn(a3, "‹ 回到复盘", { primary: hand.done });
      return;
    }
    if (branch) {
      return play.branchActs(a1, a2, a3, setBtn, { undo: { on: !over, disabled: !canUndo() }, hint: { on: !over, disabled: !yourTurn() || !!pending }, over });
    }
    // 启蒙那一盘下着时第三个照旧「回课表」
    play.renderActs(a1, a2, a3, setBtn, {
      started,
      over,
      primer,
      back: primer,
      moves: game.moves.length,
      undosLeft: undosLeft(),
      canUndo: canUndo(),
      guide: mode === "guide",
      canHint: yourTurn() && !pending,
    });
  }

  function act(k) {
    if (primer && (over || k === 3)) {
      // 启蒙那一盘：完了回课表；没下完点「回课表」也回去（这一盘不算学完）
      if (k === 3) {
        if (!over) stopThinking();
        ctx.backToPrimer?.();
      }
      return null;
    }
    if (hand) {
      if (k === 3) ctx.backToReview?.();
      return null;
    }
    const acts = { takeBack, hint, resign, backToReview: () => ctx.backToReview?.() };
    if (branch) return play.branchAct(k, over, acts);
    return play.act(k, { started, over, primer: false, guide: mode === "guide" }, acts);
  }

  const seal = () => (!started || !over ? "" : sealOf(result));

  function checkSquare(g) {
    const side = g.pos.side;
    return g.pos.inCheck(side) ? g.pos.kings[side] : null;
  }

  function drawBoard() {
    if (!started) {
      const s = settings();
      if (game.startFen !== s.fen || game.moves.length) game = new Game({ fen: s.fen });
      herColor = s.her;
      jq = s.jq ?? null;
    }
    const targets = selected !== null && yourTurn() && !pending ? game.targets(selected) : [];
    const marks = started && !over && mode === "guide" && showThreats ? threatMarks() : null;
    view.draw({
      pending: pending ? { move: pending.move } : null,
      hints,
      threats: marks,
      cells: game.pos.cells,
      flip: youColor() === BLACK,
      coords: ctx.prefs().xqCoords === "letters" ? "letters" : "files",
      last: game.moves.at(-1) ?? -1,
      selected: yourTurn() ? selected : null,
      targets,
      // 将死的那一步也画将上的朱圈（将军的效果在它身上播）
      check: started && (!over || game.over) ? checkSquare(game) : null,
      // 将军时棋盘正中一个朱色的大「将」：这一盘在下（将死那一步不出，直接接终局大字）；换一手的那一盘也出
      checkMark: started && !game.over,
      cursor: yourTurn() ? cursor : null,
      drag: drag?.moved ? drag : null,
      moves: game.moves.length,
      // 换一手的那一盘也播走子（不播）
      drop: lastDrop,
      good: lastGood,
      // 大错被拦：她最好的那一着要动的子、要吃的子，落点洇一点
      block: pending?.phase === "ask" ? (pending.focus ??= { cell: pending.move >> 7, onPieces: true, ...xiangqiFocus(game.pos.cells, pending.after) }) : null,
      // 揭棋下完了：扣着的子都翻开看（虚线外圈）
      reveal: !!jq && started && over,
      // 还没开局是新局页：河界正中悬着帅将、河上写怎么开局
      quietRiver: !started,
    });
  }

  /** 威胁的标记（指导里按 T）：你被捉的子（朱色小角）、她叫杀的那一步指向你的将（一道淡朱线）。 */
  /** @returns {{ chased: number[], line: [number, number] | null } | null} */
  function threatMarks() {
    const pos = game.pos;
    if (pos.side !== youColor()) return null;
    const list = threatsOf(pos);
    const chased = list.filter((t) => t.kind === "chase" && t.by === herColor).map((t) => t.at[0]);
    const mt = list.find((t) => t.kind === "mateThreat" && t.by === herColor);
    const extra = list.filter((t) => (t.kind === "discover" || t.kind === "fork") && t.by === herColor).flatMap((t) => t.at.slice(2));
    return { chased: [...new Set([...chased, ...extra])], line: mt ? [mt.at[0], pos.kings[youColor()]] : null };
  }

  /** 形势（你这边看）：现在这个局面的分析；还没算完用上一步的。 */
  function situation() {
    // 揭棋：明子 + 暗子的期望子力（她的引擎的静态估值，不偷看）
    if (jq) {
      const v = jieqiBalance(jieqiView(game, jq));
      return { pct: toPct(youColor() === RED ? v : -v, 0), depth: 0, jq: true };
    }
    const n = game.moves.length;
    const raw = an.raws[n];
    if (raw && !raw.over) {
      const pct = toPct(raw.score, Math.abs(raw.mate) <= 9 ? raw.mate : 0) * (game.turn === youColor() ? 1 : -1);
      return { pct, depth: raw.depth };
    }
    for (let k = n; k >= 1; k--) if (plies[k]) return { pct: plies[k].score, depth: plies[k].depth, stale: true };
    return null;
  }

  const lean = (v) =>
    v >= 100 ? "你有杀" : v <= -100 ? "她有杀" : v >= 60 ? "你大优" : v >= 20 ? "你占优" : v >= 8 ? "你稍优" : v > -8 ? "均势" : v > -20 ? "她稍优" : v > -60 ? "她占优" : "她大优";

  /** 被吃的子：两方各吃了什么，加上子力差（「你多一车、少一马」）。 */
  function captured() {
    const mine = [];
    const hers = [];
    game.captures.forEach((p) => {
      if (!p) return;
      (colorOf(p) === herColor ? mine : hers).push(p);
    });
    // 揭棋「暗着吃」：被吃的暗子没翻，不知道是什么（一局完了才翻开）；子力差只算知道的
    const unknown = (p) => !!jq?.dark && !over && (p & HIDDEN) !== 0;
    const sort = (a, b) => ORDER.indexOf(typeOf(a)) - ORDER.indexOf(typeOf(b));
    mine.sort(sort);
    hers.sort(sort);
    const diff = [];
    for (const t of ORDER) {
      const d = mine.filter((p) => !unknown(p) && typeOf(p) === t).length - hers.filter((p) => !unknown(p) && typeOf(p) === t).length;
      const name = nameOf(piece(youColor(), t));
      if (d > 0) diff.push(`多${COUNT[d] ?? d}${name}`);
      else if (d < 0) diff.push(`少${COUNT[-d] ?? -d}${name}`);
    }
    const dk = [mine, hers].map((l) => l.filter(unknown).length);
    const tail = dk[0] || dk[1] ? `（暗着吃的不算：你吃了 ${dk[0]} 个、她吃了 ${dk[1]} 个暗子）` : "";
    return { mine, hers, unknown, diff: (diff.length ? `你${diff.join("、")}` : "子力一样") + tail };
  }

  /** 侧边栏「对局」页顶上那一块：开局名、被吃的子、离自然限着、她提和、求和；记谱两栏。 */
  function renderPanel(box) {
    box.textContent = "";
    if (!started) {
      box.hidden = true;
      return;
    }
    box.hidden = false;
    const el = (tag, cls, text) => {
      const e = document.createElement(tag);
      if (cls) e.className = cls;
      if (text !== undefined) e.textContent = text;
      return e;
    };
    //以前这里一条局势条、一行「你稍好 · 你多一个兵」、
    // 一行用的哪个引擎（设置「形势条」能关，默认开），占掉笺上半截，对话挤没了。现在不画，设置里那一项也拿掉；
    // 子力差照旧写在吃的子下面一行（以前关了形势条时就是这样）。形势照旧算（报给插件、复盘用，situation()）
    const c0 = captured();
    if (ctx.engine?.installed() || ctx.engine?.state.kind === "error") box.append(el("div", "go-line muted", `分析：${engineName()}`));
    const name = game.startFen === START_FEN ? openingName(game.moves) : null;
    if (name) box.append(el("div", "go-head", name));
    else if (game.startFen === START_FEN && game.moves.length && game.moves.length <= 24) box.append(el("div", "go-head", "已出谱"));
    const c = c0;
    // 刚吃的那一颗：效果层吃子时它在这一格里从淡到实浮现（web/feel-capture.js，data-cap-slot / data-cap-new）
    const fresh = game.captures.at(-1) || 0;
    const row = (label, list, side) => {
      const r = el("div", "xq-caps");
      r.append(el("span", "muted", label));
      const pcs = el("span", "xq-pcs");
      pcs.dataset.capSlot = `xq-${side}`;
      if (!list.length) pcs.append(el("span", "muted", "—"));
      let marked = !fresh;
      for (const p of list) {
        const e = c0.unknown(p) ? el("i", `xq-pc dark ${colorOf(p) === RED ? "red" : "black"}`, "暗") : el("i", colorOf(p) === RED ? "xq-pc red" : "xq-pc black", faceOf(p));
        if (!marked && p === fresh) {
          marked = true;
          e.dataset.capNew = "";
        }
        pcs.append(e);
      }
      r.append(pcs);
      paintSlot(pcs);
      return r;
    };
    // 谁都还没吃过子时这一块不出（两行横杠只占地方）；第一次吃子时出来
    if (c.mine.length || c.hers.length) box.append(row("你吃的", c.mine, "you"), row("她吃的", c.hers, "her"));
    //子力差那一行不写了（吃的子两行看得出），求和只留棋盘左边纸签那一个
    const left = game.roundsToRule60();
    if (!over && left <= 10) box.append(el("div", "go-line", `再 ${left} 回合不吃子就和了`));
    if (offer && !over) {
      const slip = el("div", "xq-offer");
      slip.append(el("span", "", "她说：和了吧？"));
      const yes = el("button", "chip ink", "同意");
      yes.type = "button";
      yes.addEventListener("click", () => answerOffer(true));
      const no = el("button", "chip", "接着下");
      no.type = "button";
      no.addEventListener("click", () => answerOffer(false));
      slip.append(yes, no);
      box.append(slip);
    }
    // 指点局的「威胁」开关；亲手下没有
    if (!over && !hand) {
      const acts = el("div", "go-acts");
      if (mode === "guide") {
        // 指导：威胁开关（键盘 T）
        const t = el("button", showThreats ? "chip on" : "chip", showThreats ? "威胁 ✓" : "威胁");
        t.type = "button";
        t.setAttribute("aria-pressed", String(showThreats));
        t.title = "标出你被捉的子、她叫杀的线（T）";
        t.addEventListener("click", toggleThreats);
        acts.append(t);
      }
      // 纸签上求和被拒，她那一句还写在这里
      if (drawNote && drawNote.until > Date.now()) acts.append(el("span", "go-tip", drawNote.text));
      if (acts.childElementCount)       box.append(acts);
    }
    // 记谱：两栏（红、黑）一行一回合，最新的在下面
    const blackFirst = new Game({ fen: game.startFen }).turn === BLACK;
    const list = el("ol", "xq-moves");
    list.setAttribute("aria-label", "记谱");
    const lines = rounds(texts, blackFirst);
    lines.forEach((ln, k) => {
      const li = el("li", "");
      const [, a = "", b = ""] = /^\d+\. (\S+)(?: (\S+))?$/.exec(ln) ?? [];
      li.append(el("span", "n", String(k + 1)), el("span", "r", a), el("span", "b", b));
      list.append(li);
    });
    if (lines.length) box.append(list);
    list.scrollTop = list.scrollHeight;
    requestAnimationFrame(() => (list.scrollTop = list.scrollHeight));
  }

  // ── 输入 ─────────────────────────────

  function own(s) {
    const p = game.pos.cells[s];
    return p && colorOf(p) === youColor();
  }

  /** 点了一格：没选子时选自己的子；选了子时点能走的点就走，点自己别的子换一个，点空的地方放下。 */
  function choose(s) {
    if (s === null || !yourTurn()) return false;
    if (selected === null) {
      if (!own(s)) return false;
      selected = s;
      if (!game.targets(s).length) {
        const checked = game.pos.inCheck(youColor());
        ctx.say(checked ? "先解将" : "这个子现在不能走");
      }
      return true;
    }
    if (s === selected) {
      selected = null;
      return true;
    }
    if (own(s)) {
      selected = s;
      return true;
    }
    const from = selected;
    if (!tryMove(from, s)) {
      // 走不了：子还拿在手里，点空地方才放下
      if (!game.pos.cells[s] && !game.targets(from).length) selected = null;
    }
    return true;
  }

  function click(x, y) {
    if (suppressClick) {
      suppressClick = false;
      return;
    }
    cursor = null;
    choose(view.cellAt(x, y));
  }

  function down(x, y) {
    const s = view.cellAt(x, y);
    if (s === null || !yourTurn() || !own(s)) return false;
    drag = { s, x, y, x0: x, y0: y, moved: false };
    return true;
  }

  function move(x, y) {
    if (drag) {
      drag.x = x;
      drag.y = y;
      if (!drag.moved && Math.hypot(x - drag.x0, y - drag.y0) > 6) {
        drag.moved = true;
        selected = drag.s;
      }
      return drag.moved;
    }
    return false;
  }

  function up(x, y) {
    if (!drag) return false;
    const d = drag;
    drag = null;
    if (!d.moved) return false;
    suppressClick = true;
    const to = view.cellAt(x, y);
    if (to !== null && to !== d.s) {
      selected = d.s;
      if (!tryMove(d.s, to)) selected = d.s;
    }
    ctx.render();
    return true;
  }

  function leave() {
    if (drag) {
      drag = null;
      ctx.render();
    }
  }

  /** 方向键挪光标（按屏幕上的方向，执黑时棋盘转过来也一样）、回车选子 / 走、Esc 放下。回 true 是用掉了。 */
  function key(e) {
    const flip = youColor() === BLACK;
    const KEYS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
    if (KEYS[e.key]) {
      e.preventDefault();
      const from = cursor ?? selected ?? game.pos.kings[youColor()];
      let [df, dr] = KEYS[e.key];
      if (flip) [df, dr] = [-df, -dr];
      const f = Math.max(0, Math.min(8, (from % 9) + df));
      const r = Math.max(0, Math.min(9, Math.floor(from / 9) + dr));
      cursor = r * 9 + f;
      return true;
    }
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (cursor === null) cursor = selected ?? game.pos.kings[youColor()];
      else choose(cursor);
      return true;
    }
    if (e.key === "Escape" && selected !== null) {
      selected = null;
      return true;
    }
    if ((e.key === "t" || e.key === "T") && !e.ctrlKey && !e.metaKey && mode === "guide") {
      toggleThreats();
      return true;
    }
    // H：要提示（指点局；同围棋，设置「按键」写了）
    if ((e.key === "h" || e.key === "H") && !e.ctrlKey && !e.metaKey && !e.altKey && mode === "guide") {
      e.preventDefault();
      hint();
      return true;
    }
    return false;
  }

  function pause() {
    paused = true;
    stopThinking();
    stopAnalysis();
  }
  function resume() {
    paused = false;
    if (started && !over && !game.over && game.turn === herColor && !thinking) herMove();
    else schedule();
  }

  /** 看以前的一局（对局记录）：从开局局面摆一遍，画最后的局面；at（「看那一手」）：只摆到第 at 步。 */
  function drawRecord(rec, at = null) {
    // 现在的记录 jieqi 是 true、规则在 variants 里，旧记录是 { free, dark }：都走 jieqiOfRecord
    const rj = jieqiOfRecord(rec.meta);
    const g = new Game({ fen: typeof rec.meta.fen === "string" ? rec.meta.fen : START_FEN, xr: rj ? jieqiXr(rj) : null });
    for (const m of at === null ? rec.moves : rec.moves.slice(0, at)) if (!g.play(m.cell)) break;
    view.draw({
      cells: g.pos.cells,
      flip: rec.meta.you === "black",
      coords: ctx.prefs().xqCoords === "letters" ? "letters" : "files",
      last: g.moves.at(-1) ?? -1,
      check: checkSquare(g),
      moves: -1,
      // 揭棋的记录：看最后的局面时扣着的都翻开；「看那一手」时照那时的样子
      reveal: !!rj && at === null,
    });
  }

  /**
   * 复盘时画棋盘（X3）：从开局摆到第 at 步；line（pv、杀法回放）：从这个局面接着摆出来，落点标 1 2 3……（半透明）；
   * ring：标一下的那一步（正在看的那一步落点外一圈）。
   */
  /**
   * step：一步步摆（复盘「该走的」、争一手罚你的那条）时摆到第几步，0 是一次摆完（杀法回放）。
   * @param {{ fen?: string, moves: number[], at: number, you?: number, line?: number[] | null, step?: number, jieqi?: any, reveal?: boolean, good?: boolean, selected?: number | null, targets?: number[], noLast?: boolean, crossed?: number, walk?: { seq: number, dir: number } | null }} o
   */
  function drawReview({ fen, moves, at, you, line = null, step = 0, jieqi = null, reveal = false, good = false, selected = null, targets = [], noLast = false, crossed = -1, walk = null }) {
    const g = new Game({ fen, xr: jieqi ? jieqiXr(jieqi) : null });
    for (const m of moves.slice(0, at)) if (!g.play(m)) break;
    /** @type {ArrayLike<number>} */
    let cells = g.pos.cells;
    /** @type {{ s: number, n: number, cur?: boolean, gone?: boolean, from?: number, total?: number }[]} */
    let ghosts = [];
    if (line?.length && step > 0) {
      // 摆到第 step 步：这一步画来处和箭头；一颗子走第二步时前一步的号留在它走开的那一点上
      const r = lineStepAt(g.pos, line, step);
      cells = r.cells;
      ghosts = r.marks.map((m) => ({ ...m, total: line.length, ...(m.cur ? { from: r.from } : {}) }));
    } else if (line?.length) {
      const r = lineGhosts(g.pos, line);
      cells = r.cells;
      ghosts = r.ghosts;
    }
    view.draw({
      cells,
      flip: you === BLACK,
      coords: ctx.prefs().xqCoords === "letters" ? "letters" : "files",
      // noLast：不标上一步（再想一手不用了：那一步是她的、是你要应的，标出来不算提示）
      last: line?.length || noLast ? -1 : (g.moves.at(-1) ?? -1),
      selected,
      targets,
      check: line?.length ? null : checkSquare(g),
      // 该走的：半透明的子 + 石青虚线圈 + 右上角小号，和五子棋、围棋一个画法（web/marks.js）
      should: ghosts,
      moves: -1,
      reveal: !!jieqi && reveal,
      // 复盘里这一步标着好棋：静态的圆相 + 字
      goodMark: good && !line?.length ? (g.moves.at(-1) ?? -1) >> 7 : -1,
      // 再想一手：你原来那一步（起点虚线圈、落点淡子划掉）
      crossed,
      // 复盘又走了一步（web/review/index.js 的 setAt）：只走一步时子滑过去 / 滑回来
      walk: line?.length ? null : walk,
    });
  }

  /** 这一局（刚下完的）给复盘的数：着法、开局 FEN、你执什么、结果、每个局面的分析、每一步的分（局势分、损失）。 */
  /** 下着的这一局到现在每一步的局势分（侧边栏「复盘」下着时那一笔「势」）：[{ by, score, diff }]，还没算到的是 null。 */
  function trend() {
    if (!started || over || !game.moves.length) return null;
    const you = youColor();
    // 谁走的：从现在轮到谁往回推（最后一步是另一方走的）
    const n = game.moves.length;
    const cur = game.pos.side;
    return game.moves.map((_, k) => ({ by: ((n - 1 - k) % 2 === 0 ? 1 - cur : cur) === you ? "you" : "her", score: plies[k + 1]?.score ?? null, diff: plies[k + 1]?.loss ?? null }));
  }

  function reviewSource() {
    if (!started || !over) return null;
    const n = game.moves.length;
    return {
      fen: game.startFen,
      moves: game.moves.slice(),
      you: youColor(),
      handicap,
      giver,
      jieqi: jq ? { free: !!jq.free, dark: !!jq.dark, legless: !!jq.legless, pawn: !!jq.pawn } : null,
      meta: { mode: leftGuide ? "guide" : mode, level: leftGuide?.level ?? level, result: result?.result ?? null, reason: result?.reason ?? null, resigned: !!result?.youResigned, herResigned: !!result?.herResigned },
      raws: an.raws.slice(0, n + 1),
      stored: Array.from({ length: n }, (_, k) => ({ score: plies[k + 1]?.score ?? null, diff: plies[k + 1]?.loss ?? null })),
    };
  }

  /** 给截图、测试摆一个局面：按顺序走这些着法（ICCS 整数），停在那里（她不接着下），轮到的一方是你。 */
  function setup(moves, opts = {}) {
    start("page", opts.seed !== undefined ? { seed: opts.seed } : {});
    stopThinking();
    resetAnalysis();
    gen++;
    const toMove = new Game({ fen: game.startFen });
    for (const m of moves) toMove.play(m);
    herColor = toMove.turn === RED ? BLACK : RED;
    for (const m of moves) {
      const by = game.turn === youColor() ? "you" : "her";
      texts.push(jq ? jieqiText(game.pos.cells, m) : toChinese(game.pos.cells, m));
      game.play(m);
      send({ type: "xq-move", turn: game.moves.length, move: m, by });
    }
    if (opts.select !== undefined) selected = opts.select;
    if (opts.cursor !== undefined) cursor = opts.cursor;
    turnAt = Date.now();
    schedule();
    ctx.render();
  }

  /**
   * 吃掉的子（桌上的棋盒里装着）：按吃的先后，两方的都在；揭棋暗着吃的不写字。
   * 让子局让掉的子排在最前（gift: true，name 是它的名字）：新局页上就放在受让那一方的盒里，开了局也一直在。
   * rv：复盘着的那一局，只算到它停着的那一步（棋录里点开的照着法重走一遍；揭棋的旧记录不知道翻出来是什么，不摆）。
   */
  function caps(rv = /** @type {any} */ (null)) {
    if (rv?.src === "old") {
      if (rv.jieqi) return [];
      const g = new Game({ fen: rv.fen });
      for (const m of rv.moves.slice(0, rv.at)) if (!g.play(m)) break;
      const her = rv.you === RED ? BLACK : RED;
      return [...gifts({ kind: rv.hc.handicap, who: rv.hc.giver, her, mode: "" }), ...g.captures.filter(Boolean).map((p) => ({ face: faceOf(p), red: colorOf(p) === RED, dark: false, by: colorOf(p) === her ? "you" : "her" }))];
    }
    const c = captured();
    return [...gifts(), ...game.captures.slice(0, rv ? rv.at : undefined).filter(Boolean).map((p) => ({ face: c.unknown(p) ? "" : faceOf(p), red: colorOf(p) === RED, dark: c.unknown(p), by: colorOf(p) === herColor ? "you" : "her" }))];
  }
  /** 让掉的子：没开局照新局页上挑的让子，开了局照这一局的。让先、不让、揭棋没有。 */
  function gifts(of = /** @type {{ kind: string, who: string, her: import("./xiangqi-rules.js").Color, mode: string } | null} */ (null)) {
    const s = of ?? (started ? { kind: handicap, who: giver, her: herColor, mode: jq ? "jieqi" : "" } : settings());
    if (s.mode === "jieqi") return [];
    const types = /** @type {Record<string, number[]>} */ ({ knight: [KNIGHT], knights: [KNIGHT, KNIGHT], rook: [ROOK], rookKnight: [ROOK, KNIGHT] })[s.kind] ?? [];
    const from = s.who === "her" ? s.her : s.her === RED ? BLACK : RED;
    return types.map((t) => {
      const p = piece(from, t);
      return { face: faceOf(p), name: nameOf(p), red: from === RED, dark: false, by: s.who === "her" ? "you" : "her", gift: true };
    });
  }

  return {
    caps,
    start,
    get started() {
      return started;
    },
    get over() {
      return started && over;
    },
    get thinking() {
      return !!thinking;
    },
    /** 性子：这一局带不带（开局时定）、她现在的情绪；不带是 null（神色小印照旧）。 */
    get temper() {
      return started && temperLive() ? temperSt.mood : null;
    },
    get moves() {
      return game.moves.length;
    },
    get round() {
      return game.round;
    },
    yourTurn,
    hint,
    /** 新局那张小笺：正下着要先了结——认输、求和。 */
    resign,
    askDraw,
    slipGo,
    slipBack,
    slipWhy,
    toggleThreats,
    canLeaveGuide,
    leaveGuide,
    get mode() {
      return mode;
    },
    get jieqi() {
      return jq;
    },
    /** 插件说试探局要换一级（rung-switch）。 */
    switchRung(rung) {
      if (started && !over && !game.over && level === "adaptive" && findRung("xiangqi", rung)) rungSwitch = { rung, at: game.moves.length };
    },
    /** 被拦住、等你答的那一步（小笺放在它旁边）：{ to } 或者 null。 */
    /** 拦下来那一步（main.js 摆「确定吗？」小笺）：落点、小笺上写的原因（走了被将死、白送子；别的不写）。 */
    slip: () => (pending?.phase === "ask" ? { to: pending.move >> 7, why: slipWhyText(pending.ply) } : null),
    /** 截图、测试：她先别想（摆好局面再让她下指定的一手）；her(cell, doubt) 替她下这一手。 */
    hush: () => (stopThinking(), stopAnalysis()),
    /** 截图、页面测试：照真的那样结束这一局（认输、和棋），走 finish()（game-end、印、终局大字都和真的一样）。 */
    endForTest: (o) => (started && !over && !game.over ? finish(o) : undefined),
    her: (m, doubt = null, o = {}) => {
      stopThinking();
      if (game.turn !== herColor) return;
      // think：照真的那样等（她算了 think 毫秒才算完，herLands 决定什么时候落到盘上）
      if (o.think === undefined) return void commit(m, undefined, !!doubt);
      const g = gen;
      const cancel = herLands(o.think, () => {
        thinking = null;
        if (g === gen && game.turn === herColor) commit(m, undefined, !!doubt);
        // 页面测试：落完别让分析接着跑（象棋的分析在假时钟下会卡住）
        if (o.hush) stopAnalysis();
      });
      thinking = cancel;
    },
    pointOf: (s) => view.pointOf(s),
    /** 效果层正拿在手上画的格子（页面测试看：不能有两颗一样的子）。 */
    lifted: () => view.lifted(),
    /** 这一格上那颗子的木纹角度（材质；页面测试、截图看）。 */
    grainAt: (s) => view.grainAt(s),
    step: () => view.step(),
    /** 分析都算完了（截图、测试等它）。 */
    analyzed: () => !an.running && an.emitted.size >= game.moves.length,
    statusText,
    modeLine,
    renderActs,
    act,
    seal,
    drawBoard,
    renderPanel,
    click,
    // 复盘「再想一手」：棋盘上点的是哪一格（同下棋时那张画布）
    cellAt: (x, y) => view.cellAt(x, y),
    down,
    move,
    up,
    leave,
    key,
    takeBack,
    pause,
    resume,
    stop() {
      stopThinking();
      gen++;
    },
    /** 换走了这种棋（棋签，docs/board-games-ui.md U1）：停下、清掉上一局，回到「还没开局」（棋盘照设置摆开局）。 */
    idle() {
      stopThinking();
      clock.stop();
      gen++;
      started = false;
      over = false;
      selected = null;
      pending = null;
      hints = [];
      drag = null;
      offer = false;
    },
    /** 认输，不再问一次（下着棋时作废这一局用）。 */
    resignNow() {
      if (started && !over) finish({ youResigned: true });
    },
    /**
     * 封盘（docs/board-games-ui.md U2）：切到别的棋时这一局原样留着——她不再想（Pikafish 那一问取消、结果丢掉）、分析停、限时的表停。
     * unsealGame：切回来接着下。
     */
    sealGame() {
      paused = true;
      gen++;
      stopThinking();
      stopAnalysis();
      clock.pause();
      drag = null;
    },
    unsealGame(stillPaused = false) {
      if (stillPaused) return;
      turnAt = Date.now();
      resume();
    },
    /** 存下来的样子（关了窗、Cirra 重开以后摆回来）：只在一局下着的时候有。 */
    freeze() {
      if (!started || over || branch || game.over) return null;
      return {
        fen: game.startFen,
        moves: game.moves.slice(),
        ...play.freezeCommon({ herColor, level, mode, primer, vars, lockUndo, gameRung, guideRung, undosUsed, intercepts, mimicUsed, lowRun, leftGuide }),
        jq,
        strong,
        handicap,
        giver,
        herScores: herScores.slice(-8),
        drawOffered,
        thinkMs,
      };
    },
    /** 照 freeze() 摆回来（不报给插件）：摆好了是封着的，unsealGame 才接着下。 */
    thaw(s) {
      stopThinking();
      gen++;
      jq = s.mode === "jieqi" && s.jq && typeof s.jq === "object" ? { ...JQ_DEFAULT, free: !!s.jq.free, dark: !!s.jq.dark, legless: !!s.jq.legless, pawn: !!s.jq.pawn } : null;
      game = new Game({ fen: typeof s.fen === "string" ? s.fen : START_FEN, xr: jq ? jieqiXr(jq) : null });
      clearTable();
      resetAnalysis();
      texts = [];
      for (const m of Array.isArray(s.moves) ? s.moves : []) {
        const text = jq ? jieqiText(game.pos.cells, m) : toChinese(game.pos.cells, m);
        if (!game.play(m)) break;
        texts.push(text);
      }
      herColor = s.herColor === RED ? RED : BLACK;
      // 难度、梯子、花样、悔了几次、钟（web/play/ 的 thawCommon）
      ({ level, primer, vars, lockUndo, gameRung, guideRung, rungMemory, undosUsed, intercepts, mimicUsed, lowRun, leftGuide } = play.thawCommon(s, { fallback: "X2" }));
      mode = s.mode === "guide" ? "guide" : jq ? "jieqi" : "play";
      strong = !!s.strong;
      handicap = typeof s.handicap === "string" ? s.handicap : "none";
      giver = s.giver === "you" ? "you" : "her";
      branch = false;
      hand = null;
      rungSwitch = null;
      herScores = Array.isArray(s.herScores) ? s.herScores.filter((x) => typeof x === "number") : [];
      drawOffered = !!s.drawOffered;
      thinkMs = Number(s.thinkMs) || 0;
      turnAt = Date.now();
      started = true;
      over = false;
      result = null;
      pending = null;
      hints = [];
      showThreats = false;
      help = new Set();
      selected = cursor = drag = null;
      offer = false;
      drawNote = null;
      an.seen(game.moves.length);
      paused = true;
    },
    resize: (px) => view.resize(px),
    /** 换到别的棋：棋盘上的动画停下（画布共用）。 */
    halt: () => view.stop(),
    refreshColors: () => view.refreshColors(),
    /** 预热这种棋的盘面、子的小图（换过来之前闲着时；画在看不见的 ctx 上）。 */
    warm: (ctx, side) => view.warm(ctx, side),
    /** 再来一局：现在盘上的局面；新局摆好以后从它归位（盘上的滑回去、吃掉的从棋盒里出来）。 */
    boardCells: () => view.cells(),
    /** 新局页河界正中悬着的帅、将：光照层按 at 那一点的光算好的样子（color 0 红 1 黑；没开光照层回 null）。 */
    litKing: (color, at) => view.litKing(color, at),
    /** 同上，光照层没开、还没算过光时：盘上落着的帅、将不打光的样子。 */
    restKing: (color) => view.restKing(color),
    home(before) {
      if (!view.home(before, youColor())) return false;
      // 新局一开就排上的开局分析、她的第一手已经起头了：先停下，归位播完再算（一片片在主线程上跑，会抢动画的帧）
      const was = !!thinking;
      stopAnalysis();
      schedule();
      if (was) {
        stopThinking();
        herMove();
      }
      return true;
    },
    drawRecord,
    drawReview,
    reviewSource,
    trend,
    get branch() {
      return branch;
    },
    /** 截图、页面测试：亲手下马上停（和下满了一样）。 */
    handStop() {
      if (hand && !hand.done) endHand();
    },
    /** 亲手下：{ total, done, played }；不是就 null。 */
    get hand() {
      return hand && { total: hand.total, done: hand.done, played: game.moves.length - hand.from, moves: game.moves.slice() };
    },
    setup,
    syncClock,
    timeUp,
    /** 正下着、你走过一步（她先走的那一步不算，另开一局不算认负）；any：她走过也算。 */
    inProgress: (any = false) => started && !over && (any ? game.moves.length > 0 : yourMoves() > 0),
    /** 你自己走了几步：开局几步以内另开一局不算认负。 */
    ownMoves: () => yourMoves(),
    snapshot: () => ({
      // 揭棋：快照（测试、截图读的）只给公开的局面，真身份另给（jieqiTruth）
      fen: jq ? game.pos.fen().replace(/\*([a-zA-Z])/g, (_, ch) => (ch === ch.toUpperCase() ? "X" : "x")) : game.pos.fen(),
      jieqi: jq ? { free: !!jq.free, dark: !!jq.dark, legless: !!jq.legless, pawn: !!jq.pawn } : null,
      jieqiTruth: jq ? game.pos.fen() : null,
      moves: game.moves.length,
      texts: [...texts],
      over,
      result,
      you: side(youColor()),
      her: side(herColor),
      thinking: !!thinking,
      level,
      handicap,
      giver,
      selected,
      targets: selected !== null ? game.targets(selected) : [],
      check: checkSquare(game),
      step: view.step(),
      // 揭棋：棋盘上扣着的子现在是不是翻开画的、翻开的效果播过几次（页面测试看）
      revealed: view.revealed(),
      offer,
      mode,
      analyzed: !an.running && !!an.raws[game.moves.length] && an.emitted.size >= game.moves.length,
      pending: pending ? { move: pending.move, phase: pending.phase } : null,
      hints: [...hints],
      showThreats,
      plies: plies.filter(Boolean).map((p) => ({ turn: p.turn, by: p.by, score: p.score, loss: p.loss, grade: p.grade, labels: p.labels })),
      situation: situation(),
    }),
  };
}

export { fromOf, toOf };
