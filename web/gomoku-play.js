// @ts-check
// 小窗里的五子棋（从 main.js 搬出来，docs/optimization-plan.md B2）：一局的流程——落子、她下（切片跑）、每个局面的分析报给插件、
// 指点（拦你的坏棋「确定吗？」小笺、提示、她的威胁点）、悔棋、认输、求和、限时的表、封盘和摆回来、换一手（复盘里接着下的那一盘另起一份）。
// 和围棋（go-play.js）、象棋（xiangqi-play.js）一个样子：createGomoku 回的那几个函数，main.js 的 alt() 是现在棋盘上那一个；
// 菜单里的页、记录、复盘、和插件说话还是 main.js。棋盘那张画布（board-view.js）和残局、游历、复盘共用，main.js 建好传进来（ctx.view）。
// 规则 gomoku-rules.js、她的算法 gomoku-ai.js、多算的分析 gomoku-analysis.js（都切成小段跑，think.js）。
// 「跟着你」（docs/adaptive-level.md §4）：她照插件推来的那一级下，赢定了把保得住的几个点交给她；试探局要换的一级在局面平静时换。

import { createAdvised } from "./advised.js";
import { herDoubts } from "./feel-moves.js";
import { gomokuFocus, gomokuGood } from "./feel-moments.js";
import { Q2, blitzMs, firstBy, mimicPick, noUndo, variantLine, variantsFor } from "./variants.js";
import { DELTA, gomokuFeatures } from "./mimic.js";
import { freshState, gomokuSurface, paceOf, paceWait, restraintOf, temperOf, temperPick } from "./temper.js";
import { FORBID_NAME, forbidden } from "./renju.js";
import { Search, WON, newMemory } from "./gomoku-ai.js";
import { Analysis, buildPly, guidePick, reviewMove, suggest, threats, toPct } from "./gomoku-analysis.js";
import { GOMOKU as GOMOKU_RUNGS, adaptiveSearch, findRung } from "./rungs.js";
import { BLACK, SIZE, WHITE, fiveThrough, legal, newGame, play, undo } from "./gomoku-rules.js";
import { runSliced } from "./think.js";
import { drawAnswer } from "./draw.js";
import { openPause, sideOf, turnLine, youFirst } from "./kinds.js";
import GOMOKU_GAME from "./games/gomoku/index.js";
import { LEVEL_NAME, MIN_THINK_MS, SAFE_PCT, SWITCH_DELAY, UNDOS, createPlay } from "./play/index.js";

/** 指导里拦一下的线、一局最多拦几次（和 src/moments.ts 的 THRESHOLDS 一样）。 */
const CONFIRM_DIFF = 35;
const INTERCEPTS = 5;
/** 拦下来那张小笺上写的原因：算法看的最好那一手是什么（没有可说的不写，只问「确定吗？」）。 */
const SLIP_WHY = {
  five: "这里能连五",
  "block-four": "她冲四了，不挡就输",
  "block-three": "她有活三，得先挡",
  open4: "错过了成活四",
  "four-three": "错过了四三",
  "double-three": "错过了双活三",
};
/** 拦下来那一手（pendingMove.ply）的原因；最好那一手没有可说的、下了她必胜时说「下了她就赢定了」。 */
function slipWhyText(ply) {
  const best = ply?.best?.find((s) => s.cell !== ply.cell);
  const why = best ? SLIP_WHY[best.label] : null;
  return why ?? (ply && ply.score <= -100 && ply.before > -100 ? "下了她就赢定了" : "");
}
const KEYS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
/** 记谱的列名（同棋盘上沿的字）。 */
const COLS = "ABCDEFGHIJKLMNO";
const NO_VARS = { mirror: false, blitz: false, series: false, renju: false };

/** 下了 k 手以后该谁。 */
export const colorAt = (k) => (k % 2 === 0 ? BLACK : WHITE);
/** 照着法摆到第 k 手的盘面。 */
export const cellsOf = (moves, k) => {
  const cells = new Int8Array(SIZE * SIZE);
  moves.slice(0, k).forEach((c, j) => (cells[c] = colorAt(j)));
  return cells;
};

/**
 * @param {{ render(): void, busy(): boolean } & Record<string, any>} ctx
 * ctx（main.js 给）：view 棋盘画布（共用）、canvas、send、render、say（上沿临时一行）、prefs、tick（限时的表走一下）、
 * busy（在看以前的局、复盘）、paused（暂停着）、onBoard（棋盘上现在是五子棋）、ask（问她，带这一手的分析）、
 * feedStart（「本局」记录从头一行）、focusSlip、rng、gomokuAdaptPlan（插件推来的下一局用哪一级）、floatAt（光标在画布上的位置）、backToReview。
 */
export function createGomoku(ctx) {
  const view = ctx.view;
  const send = ctx.send;
  let game = newGame();
  /** @type {1 | 2} */
  let herColor = WHITE;
  /** 她下一手至少想这么久（她邀请开的那一盘她先，第一手前先停一停，web/kinds.js 的 openPause；用一次就回 0）。 */
  let firstWait = 0;
  /** 下一局谁执黑：照新局页的「执子」（sideOf），这里只给摆局面（__boardGamesSetup）定一次。null 是照执子。 */
  let youFirstNext = null;
  /** 这一盘是求和和的：上沿、印写「求和 · 和棋」。 */
  let agreedDraw = false;
  /** 棋缘 Q2（web/variants.js）：这一局开着哪几样、她照你的习惯挑了几手、限时的钟。 */
  let gameV = { ...NO_VARS };
  let mimicUsed = 0;
  // 性子（web/temper.js）：这一局的迟滞、换了几次
  let temperSt = freshState();
  // 这一局开局时性子开着没有（新局页「性子」那一行；下着时改了下一局起用）
  let temperGame = false;
  /** 这一局她带着性子下：开局时开着、对弈、棋逢对手，镜子局等不带的除外（docs/board-games/f4-design.md §2.5）。 */
  const temperLive = () => gameMode === "play" && !leftGuide && !hand && temperGame && gameLevel === "adaptive" && !gameV.mirror;
  /** 她现在的情绪（不带性子时一直是「平」）。 */
  const moodNow = () => (temperLive() ? temperSt.mood : "平");
  // 开局前照新局页的默认（main.js 那时的 prefs 还没到：棋逢对手、对弈）；start、thaw 才定
  let gameLevel = "adaptive";
  let gameMode = "play";
  /** 「跟着你」：这一局她用的那一级、漏看的记忆、等着换的那一级。 */
  let gameRung = null;
  let guideRung = null;
  /** 指点局中途退出了（leaveGuide）：之后照对弈下、不拦不提示；终局、复盘还按指点局记（前面用过帮助，不算成绩）。 */
  let leftGuide = false;
  let rungMemory = null;
  let rungSwitch = null;
  let undosLeft = UNDOS[gameLevel];
  let undosUsed = 0;
  let started = false;
  /** 封着收在一边（玩法签走开去了残局、游历）：盘面、手数都留着，unsealGame 时接着下。 */
  let shelved = false;
  let thinking = null; // 取消她在想的那个函数
  let hover = null;
  let cursor = null; // 用键盘时才有
  let resigned = false;
  /** 限时用完判的负（resigned 也是 true）。 */
  let timedOut = false;
  /** 这一局你一共想了多久、这次轮到你是什么时候（棋缘判「乱点」，docs/board-games/bond.md §3.1）。 */
  let thinkMs = 0;
  let turnAt = 0;
  /** 第几局（换了局，还在算的旧结果扔掉）。 */
  let gen = 0;
  /** herNotes[k]：她下第 k 手时搜索的结论。 */
  let herNotes = [];
  /** 你下的手的分差（第 k 手）：判断「连着两手大错」。 */
  let plies = [];
  /** 指导：还没落的那一颗 { cell, phase: "checking" | "ask", after, ply }。 */
  let pendingMove = null;
  let hints = [];
  const advised = createAdvised();
  let intercepts = 0;
  /**
   * 指导：这一手下之前你用了哪些帮助（docs/board-games/coaching.md §3.9；和象棋同一套名字）：hint 要了提示、why 被拦以后问了为什么、
   * confirm 被拦过（照样下了，不算用了帮助）、retracted 被拦以后收回了、followed 下的就是标出来的点、threats 下在她画着的威胁点上、
   * undo 悔棋以后重下。上一手落子以后到这一手落子之间用过的都算这一手的；下完报给插件（她别把照提示下的当惊喜）。
   */
  let help = new Set();
  /** 最近这一手谁下的、她犹豫时先悬在哪一点（棋盘的「空中落下」看它）。 */
  let lastDrop = null;
  /** 指点局里你刚下的这一手是好棋（落定时圆相圈住、字漂起来）：那一格，不是就 -1。 */
  let lastGood = -1;
  /** 右边记谱上次画的那一份（renderPanel 没变就不重建）。 @type {{ key: string, box: HTMLElement, node: HTMLElement } | null} */
  let panelShown = null;
  /** 复盘里「从这里接着下」的那一盘：从第几手接着下（指点，不算成绩、不进记录；上沿第三个按钮是「‹ 回到复盘」）。不是就 null。 */
  let branchFrom = null;
  /**
   * 争一手第二步「亲手下」（docs/board-games/gufeng-refs.md §4）：换一手的一种，从你不服的那一手以后接着下，她用全力罚，
   * 不拦、不给提示、不能悔棋；下满 total 手（两边加起来）或者分出胜负就停，交给 main.js 比局势（ctx.onHandEnd）。不是就 null。
   */
  let hand = null;

  const paused = () => !!ctx.paused();
  const youColor = () => (herColor === BLACK ? WHITE : BLACK);
  /** 这一局第一子是新局页点天元开局落下的（不算你下过，inProgress）。 */
  let openStone = false;
  let openAt = -1;
  const colorName = (c) => (c === BLACK ? "黑" : "白");
  const yourTurn = () => !ctx.busy() && started && !game.over && game.turn === youColor() && !thinking && !paused();
  const cellsAt = (k) => {
    const cells = new Int8Array(SIZE * SIZE);
    game.moves.slice(0, k).forEach((c, j) => (cells[c] = j % 2 === 0 ? BLACK : WHITE));
    return cells;
  };

  // 壳（web/play/）：每个局面的分析（an.raws[k]：下了 k 手以后那个局面，该下的那一方看；切片跑，不卡界面，算完了报给插件）、限时的钟
  /** @type {import("./play/index.js").Play<import("./gomoku-analysis.js").AnalysisResult>} */
  const shell = createPlay(GOMOKU_GAME, ctx, {
    gen: () => gen,
    moves: () => game.moves.length,
    // 五子棋最后一手也拿「下了以后」那个局面的分析报
    ended: () => false,
    // 她在想时也算（分析和她的搜索各算各的）
    blocked: () => !ctx.onBoard() || paused() || !started || ctx.busy(),
    next: (raws) => {
      for (let j = 0; j <= game.moves.length; j++) if (!raws[j]) return j;
      return -1;
    },
    analyze: (k, done) => runSliced(new Analysis(cellsAt(k), colorAt(k), gameV.renju ? { renju: true } : {}), done),
    dropStale: true,
    emit: (k, before, after) => {
      const p = plyOf(k, game.moves[k - 1], before, after);
      plies[k] = p;
      send({ type: "ply", ply: p });
    },
    // 限时的钟跟着局面走：轮到你走表、她走、暂停、看别的局时停
    clockOn: () => ctx.onBoard() && gameV.blitz && started && !game.over && game.turn === youColor() && !thinking,
    held: () => paused() || ctx.busy(),
    blitzMs: () => blitzMs("gomoku"),
    timeUp: () => timeUp(),
  });
  const an = shell.an;
  const clock = shell.clock;

  // ── 分析：每个局面算一次（切片跑，不卡界面），算完了报给插件 ─────────

  const scheduleAnalysis = () => an.schedule();
  const stopAnalysis = () => an.stop();
  const gotAnalysis = (k, res) => an.got(k, res);
  /** 等第 k 个局面算完（算完了马上叫）。 */
  const whenAnalyzed = (k, fn) => an.when(k, fn);

  /** 第 k 手（从 1 起）的分析（gomoku-analysis.js 的 buildPly）。cell、before、after 可以是还没落的那一手（指导的「为什么？」）。 */
  const plyOf = (k, cell, before, after, moves = game.moves) => buildPly({ moves, k, cell, before, after, you: youColor(), note: herNotes[k] });

  // ── 一局 ─────────────────────────────

  function resetAnalysis() {
    an.reset();
    gen++;
    herNotes = [];
    plies = [];
  }

  /**
   * 开一局（对弈、指点）。opts.branch：复盘里「从这里接着下」——{ moves（原来那一局的着法）, from, you, an, plies, notes, inherit }，
   * 摆好前 from 手接着下（指点，认真，不限悔棋）。
   */
  function start(by = "page", opts = {}) {
    openStone = false;
    stopThinking();
    resetAnalysis();
    if (opts.branch) return startBranch(opts.branch);
    const p = ctx.prefs();
    branchFrom = null;
    hand = null;
    game = newGame();
    // 执子：随机的这里掷；摆局面定过的照它（只用一次）
    herColor = (youFirstNext ?? youFirst(sideOf(p, "gomoku"), ctx.rng)) ? WHITE : BLACK;
    youFirstNext = null;
    firstWait = openPause(by);
    agreedDraw = false;
    gameLevel = p.level;
    gameMode = p.mode;
    leftGuide = false;
    // 赌注：上一盘输的人这一盘执后手（docs/board-games/bond.md §3.3）
    const fb = firstBy(gameMode, false);
    if (fb) herColor = fb === "you" ? WHITE : BLACK;
    gameV = variantsFor("gomoku", p, { mode: gameMode });
    mimicUsed = 0;
    temperSt = freshState();
    temperGame = Q2.temper.on;
    clock.stop();
    const adaptPlan = ctx.gomokuAdaptPlan?.() ?? null;
    // 「跟着你」：照插件推来的那一级下（还没推来时先用让着你）；指导里她落子用插件给的那一级（没有就照旧）
    gameRung = gameMode === "play" && gameLevel === "adaptive" ? (adaptPlan?.rung ?? "G2") : null;
    // 指点（是对弈里的开关，和难度各管各的）：挑了「棋逢对手」的照以前——她落子用比你高 2 级的那一级；挑了别的照那一档下
    guideRung = gameMode === "guide" && gameLevel === "adaptive" ? (adaptPlan?.guide ?? null) : null;
    rungMemory = newMemory();
    rungSwitch = null;
    undosLeft = gameMode === "guide" ? null : noUndo(gameMode, false) ? 0 : UNDOS[gameLevel];
    undosUsed = 0;
    started = true;
    shelved = false;
    resigned = false;
    cursor = null;
    pendingMove = null;
    hints = [];
    intercepts = 0;
    help = new Set();
    ctx.feedStart(`开局 · ${LEVEL_NAME[gameLevel]}${gameMode === "guide" ? " · 指点" : ""} · 你执${colorName(youColor())}`);
    thinkMs = 0;
    turnAt = Date.now();
    send({ type: "game-start", game: "gomoku", level: gameLevel, mode: gameMode, herColor: herColor === BLACK ? "black" : "white", by, ...(gameRung ? { rung: gameRung } : {}), ...(gameV.renju ? { renju: true } : {}) });
    scheduleAnalysis();
    if (game.turn === herColor) herMove();
    ctx.render();
  }

  function startBranch(b) {
    const from = b.from;
    branchFrom = from;
    game = newGame();
    for (const c of b.moves.slice(0, from)) play(game, c % SIZE, Math.floor(c / SIZE));
    herColor = b.you === BLACK ? WHITE : BLACK;
    hand = b.hand ? { total: b.hand.plies, done: false } : null;
    // 亲手下：她全力以赴（对弈那一档，不学你的棋风）；换一手照旧是指点、认真
    gameMode = hand ? "play" : "guide";
    gameLevel = hand ? "hard" : "normal";
    leftGuide = false;
    undosLeft = null;
    undosUsed = 0;
    started = true;
    shelved = false;
    resigned = false;
    cursor = null;
    pendingMove = null;
    hints = [];
    intercepts = 0;
    help = new Set();
    //换一手和原来那一局共用一份变量：花样（连珠禁手、限时……）、用时照原来那一局接着算，原样留着
    const inh = b.inherit ?? {};
    gameV = inh.vars ? { ...inh.vars } : { ...NO_VARS };
    // 亲手下不走钟（禁手照原来那一局）
    if (hand) gameV.blitz = false;
    thinkMs = inh.thinkMs ?? 0;
    turnAt = inh.turnAt ?? Date.now();
    mimicUsed = inh.mimicUsed ?? 0;
    // 摆好的那几手不再报给插件（不重新判断「值得说」）；算好的分析接着用
    for (let k = 0; k <= from; k++) if (b.an[k]) an.raws[k] = b.an[k];
    for (let k = 1; k <= from; k++) {
      an.emitted.add(k);
      if (b.plies[k]) plies[k] = b.plies[k];
    }
    herNotes = b.notes.slice(0, from + 1);
    ctx.feedStart(hand ? `亲手下 · 从第 ${from + 1} 手接着下，最多 ${hand.total} 手` : `从第 ${from + 1} 手接着下`, from);
    send({ type: "game-start", game: "gomoku", level: gameLevel, mode: "guide", herColor: herColor === BLACK ? "black" : "white", by: "page", from: b.moves.slice(0, from), ...(hand ? { hand: true } : {}) });
    scheduleAnalysis();
    if (game.turn === herColor) herMove();
    ctx.render();
  }

  /** 她这一手的节奏（docs/board-games-feel.md §10.6）：搜索用得久、或前两个候选差不多（分析里本来就有），就先悬在另一点上方再挪过来。 */
  function herDoubtCell(n, i, ms) {
    const r = (an.raws[n]?.ranked ?? []).filter((x) => x.i !== i && !game.cells[x.i]);
    const top = an.raws[n]?.ranked?.[0];
    const best = top ? toPct(top.score) : null;
    const second = r[0] ? toPct(r[0].score) : null;
    if (!herDoubts({ ms, best, second, fast: gameV.blitz, loose: paceOf(moodNow()).doubt })) return null;
    if (r[0]) return r[0].i;
    // 没有第二个候选：旁边一个空着的点
    const x = i % SIZE;
    const y = Math.floor(i / SIZE);
    for (const [dx, dy] of [[1, -1], [-1, -1], [1, 0], [-1, 0], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < SIZE && ny < SIZE && !game.cells[ny * SIZE + nx]) return ny * SIZE + nx;
    }
    return null;
  }

  /** 落一手（你的或她的）：报给插件，接着算分析。after：已经算好的「下了以后」（指导拦过的那一手）。 */
  /**
   * @param {number} i
   * @param {any} [after]
   * @param {any} [doubt]
   */
  function commit(i, after, doubt = null) {
    // 分析到了、她开始想、落完各要重画一次，攒成一次（整页重画一次就要十几到几十毫秒）
    if (ctx.held) return ctx.held(() => commitNow(i, after, doubt));
    commitNow(i, after, doubt);
  }
  /**
   * @param {number} i
   * @param {any} [after]
   * @param {any} [doubt]
   */
  function commitNow(i, after, doubt = null) {
    const by = game.turn === youColor() ? "you" : "her";
    lastDrop = { by, doubt: by === "her" ? doubt : null };
    const guided = by === "you" && gameMode === "guide";
    if (guided) {
      if (hints.includes(i)) help.add("followed");
      if (threatPoints().includes(i)) help.add("threats");
    }
    const used = guided ? [...help] : [];
    if (by === "you") help = new Set();
    play(game, i % SIZE, Math.floor(i / SIZE));
    if (by === "you") thinkMs += Math.max(0, Date.now() - turnAt);
    else turnAt = Date.now();
    hints = [];
    const k = game.moves.length;
    lastGood = guided && after && an.raws[k - 1] && gomokuGood(plyOf(k, i, an.raws[k - 1], after), used) ? i : -1;
    send({ type: "move", turn: k, cell: i, by, ...(used.length ? { help: used } : {}) });
    if (after && !game.over) gotAnalysis(k, after);
    // 亲手下：分出胜负、下满了就停（不报终局：不算成绩，结果 main.js 比完局势报给插件）
    if (hand && (game.over || k - branchFrom >= hand.total)) return endHand();
    if (game.over) return finish(false);
    scheduleAnalysis();
    if (by === "you") herMove();
    ctx.render();
  }

  /** 亲手下停了：不再下、不再算；盘面留着，main.js 接着深算比局势。 */
  function endHand() {
    stopThinking();
    stopAnalysis();
    pendingMove = null;
    hints = [];
    hand.done = true;
    game.over = true;
    ctx.render();
    ctx.onHandEnd?.({ moves: game.moves.slice(), winner: game.winner === herColor ? "her" : game.winner === youColor() ? "you" : null });
  }

  function place(x, y) {
    if (!yourTurn() || !legal(game, x, y)) return;
    const i = y * SIZE + x;
    // 连珠禁手：你执黑，三三、四四、长连下不了（不算输，说一声）
    if (gameV.renju && youColor() === BLACK) {
      const why = forbidden(game.cells, i);
      if (why) return ctx.say(`禁手（${FORBID_NAME[why]}）：这里不能下`);
    }
    if (gameMode !== "guide" || hand || intercepts >= INTERCEPTS || advised.has(game, i)) return commit(i);
    // 连五了就赢了，不用算、不拦
    if (fiveThrough(game.cells, x, y, youColor())) return commit(i);
    // 指导：先算这一手（棋子先画成半透明），差 ≥ 35 分就拦一下
    const n = game.moves.length;
    const g = gen;
    pendingMove = { cell: i, phase: "checking" };
    ctx.render();
    whenAnalyzed(n, (before) => {
      if (g !== gen || pendingMove?.cell !== i) return;
      const cells = cellsAt(n);
      cells[i] = youColor();
      runSliced(new Analysis(cells, herColor, gameV.renju ? { renju: true } : {}), (after) => {
        if (g !== gen || pendingMove?.cell !== i || game.moves.length !== n) return;
        const r = reviewMove(before, after, i);
        if (r.diff < CONFIRM_DIFF) {
          pendingMove = null;
          return commit(i, after);
        }
        intercepts++;
        help.add("confirm");
        pendingMove = { cell: i, phase: "ask", after, ply: plyOf(n + 1, i, before, after, [...game.moves, i]) };
        send({ type: "confirm", cell: i });
        ctx.render();
        ctx.focusSlip();
      });
    });
  }

  function slipGo() {
    if (!pendingMove || pendingMove.phase !== "ask") return;
    const { cell, after } = pendingMove;
    pendingMove = null;
    commit(cell, after);
    ctx.canvas.focus();
  }
  function slipBack() {
    if (pendingMove?.phase === "ask") help.add("retracted");
    pendingMove = null;
    hints = [];
    ctx.render();
    ctx.canvas.focus();
  }
  function slipWhy() {
    if (!pendingMove || pendingMove.phase !== "ask") return;
    const { cell } = pendingMove;
    hints = pendingMove.ply.best.filter((s) => s.cell !== cell).slice(0, 2).map((s) => s.cell);
    advised.add(game, hints);
    help.add("why");
    ctx.ask("为什么？", "why", pendingMove.ply);
    ctx.render();
  }

  function herMove() {
    if (!ctx.onBoard() || game.over || paused() || ctx.busy()) return;
    const t0 = performance.now();
    const g = gen;
    //Cirra 替你开的那一盘（聊天里叫的、邀约……，firstWait > 0）
    // 她先：等你在小窗里点一下或按个键（main.js 的 waitSeat），再停 firstWait 落第一手；开局的墨雾在播时也等它散完
    if (ctx.waitSeat?.(firstWait > 0, () => g === gen && herMove())) return;
    const minMs = Math.max(MIN_THINK_MS, firstWait);
    firstWait = 0;
    let cancelWait = null;
    let dropped = false;
    // 棋风学你（docs/board-games/bond.md §3.3）：对弈里照比例（镜子局每一手）等这个局面的分析，在差不多好的几手里挑像你的
    const landLike = (i, note) => {
      const temperOn = temperLive();
      if (gameMode !== "play" || leftGuide || hand || (!temperOn && !Q2.mimic.gomoku?.profile)) return land(i, note);
      const n = game.moves.length;
      // 五子棋招法紧：浅分析看着差不多的，换之前再用深一点的分析（根上带上这一步）核一次，还在 Δ 以内才换（bench/mimic-sim.mjs --verify 5）
      const verified = (move, onSwap) => {
        const cells = game.cells.slice();
        inner = runSliced(new Analysis(cells, herColor, { depth: 5, include: move, budgetMs: 600, ...(gameV.renju ? { renju: true } : {}) }), (deep) => {
          if (dropped || g !== gen || game.moves.length !== n) return;
          const sc = (c) => deep?.ranked?.find((x) => x.i === c);
          const a = sc(move);
          const b = sc(i) ?? deep?.ranked?.[0];
          const ok = a && b && toPct(b.score) - toPct(a.score) <= DELTA.gomoku;
          if (ok) onSwap();
          land(ok ? move : i, note);
        });
      };
      whenAnalyzed(n, (res) => {
        if (dropped || g !== gen || game.moves.length !== n) return;
        const nth = game.moves.filter((_, k) => colorAt(k) === herColor).length;
        const cands = (res?.ranked ?? []).map((r) => ({ move: r.i, score: toPct(r.score) }));
        // 性子：先性子，没换再看学你（同一手只换一次）
        if (temperOn) {
          const pcts = herPcts(n);
          const idx = Math.max(0, GOMOKU_RUNGS.findIndex((r) => r.id === gameRung));
          const t = temperOf({ game: "gomoku", nth, pcts, r: restraintOf("gomoku", idx, GOMOKU_RUNGS.length), temperament: Q2.temper.temperament, base: Q2.temper.base }, temperSt);
          temperSt = t.state;
          const tp = temperPick("gomoku", {
            mood: t.mood,
            s: t.s,
            state: temperSt,
            nth,
            cands,
            engine: i,
            featsOf: (c) => gomokuSurface(game.cells, herColor, c),
            decisive: (top) => Math.abs(top) >= 90,
          });
          if (tp.swapped) {
            return verified(tp.move, () => (temperSt = tp.state));
          }
        }
        const pick = mimicPick("gomoku", {
          mirror: gameV.mirror,
          cands,
          engine: i,
          featsOf: (c) => gomokuFeatures(game.cells, herColor, c, nth),
          decisive: (top) => Math.abs(top) >= 90,
        });
        if (!pick.mimic) return land(i, note);
        verified(pick.move, () => mimicUsed++);
      });
    };
    /** 她视角的分（百分尺度），第 n 手以前的几个局面，最后一个是现在；中间缺分析就从缺的后面算起。 */
    const herPcts = (n) => {
      const out = [];
      for (let k = Math.max(0, n - 5); k <= n; k++) {
        const r = an.raws[k];
        if (!r) {
          out.length = 0;
          continue;
        }
        out.push(toPct(r.score) * (colorAt(k) === herColor ? 1 : -1));
      }
      return out;
    };
    let inner = null;
    const land = (i, note) => {
      const ms = performance.now() - t0;
      // 等最短思考时间的这一会儿，先把落点上那张打过光的小图算上
      view.warmCell(i, herColor);
      // 性子：急、上头落得快，沉慢一点（web/temper.js 的 paceWait）
      const wait = Math.max(0, paceWait(moodNow(), minMs, MIN_THINK_MS, gameV.blitz) - ms);
      const timer = setTimeout(() => {
        thinking = null;
        if (g !== gen) return;
        herNotes[game.moves.length + 1] = note;
        commit(i, undefined, herDoubtCell(game.moves.length, i, ms));
      }, wait);
      cancelWait = () => clearTimeout(timer);
    };
    let cancelSearch;
    if (gameMode === "guide" && gameLevel === "adaptive") {
      // 指导：她用「认真」那档的分析，在差不多的几手里随便挑；你还没连着两手大错时不收杀棋
      const n = game.moves.length;
      let off = false;
      cancelSearch = () => (off = true);
      let inner = null;
      cancelSearch = () => {
        off = true;
        inner?.();
      };
      whenAnalyzed(n, (res) => {
        if (off || g !== gen) return;
        const yours = plies.filter((p) => p && p.by === "you");
        const allowWin = yours.length >= 2 && yours.slice(-2).every((p) => (p.diff ?? 0) >= CONFIRM_DIFF);
        const pick = () => land(guidePick(cellsAt(n), herColor, res, { allowWin, renju: gameV.renju }), "guide");
        // 指导（§11 第 7 条 A）：拦、提示、威胁照旧用分析；她自己落子用比你高 2 级的那一级（插件给的），还是不收杀棋
        const rung = guideRung && findRung("gomoku", guideRung);
        if (!rung || (!allowWin && (res?.ranked?.[0]?.score ?? 0) >= WON / 2)) return pick();
        const { level, persona } = adaptiveSearch(rung);
        inner = runSliced(new Search(game.cells, herColor, level, { persona, memory: persona ? rungMemory : undefined, renju: gameV.renju }), (best) =>
          !allowWin && (best.note === "win" || best.note === "five") ? pick() : land(best.move, "guide"),
        );
      });
    } else if (gameLevel === "adaptive") {
      // 跟着你：等这个局面的分析（本来就算），赢定了把保得住的几个点交给她（§4.4）；试探局要换的一级在这里换（§4.7）
      const n = game.moves.length;
      let off = false;
      let inner = null;
      cancelSearch = () => {
        off = true;
        inner?.();
      };
      whenAnalyzed(n, (res) => {
        if (off || g !== gen) return;
        applySwitch(n);
        // 梯子上一定有 G2
        const rung = /** @type {import("./rungs.js").Rung} */ (findRung("gomoku", gameRung) ?? findRung("gomoku", "G2"));
        const { level, persona, safeLevel } = adaptiveSearch(rung);
        const safe = res && toPct(res.score) >= SAFE_PCT ? res.ranked.filter((x) => toPct(x.score) >= SAFE_PCT).map((x) => x.i) : undefined;
        const search = new Search(game.cells, herColor, level, { persona, memory: persona ? rungMemory : undefined, safe, safeLevel, renju: gameV.renju });
        inner = runSliced(search, (best) => landLike(best.move, best.note));
      });
    } else {
      // 走到这里的只有三档手动的难度
      const search = new Search(game.cells, herColor, /** @type {import("./gomoku-ai.js").Level} */ (gameLevel), { renju: gameV.renju });
      cancelSearch = runSliced(search, (best) => landLike(best.move, best.note));
    }
    thinking = () => {
      dropped = true;
      inner?.();
      cancelSearch();
      cancelWait?.();
    };
    ctx.render();
  }

  /** 试探局：插件说要换一级，等到局面平静（你没有活三、冲四）再换；顺延超过 6 手就不换了（§4.7）。 */
  function applySwitch(n) {
    if (!rungSwitch) return;
    const you = youColor();
    const calm = !threats(cellsAt(n)).some((t) => t.color === you && (t.shape === "open3" || t.shape === "four" || t.shape === "open4"));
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

  function finish(gaveUp, timeout = false, agreed = false) {
    stopThinking();
    stopAnalysis();
    clock.stop();
    pendingMove = null;
    hints = [];
    resigned = gaveUp;
    timedOut = timeout;
    agreedDraw = agreed;
    const result = resigned ? "her" : agreed || game.winner === 0 ? "draw" : game.winner === herColor ? "her" : "you";
    const yourMoves = game.moves.filter((_, k) => colorAt(k) === youColor()).length;
    send({
      type: "game-end",
      game: "gomoku",
      level: gameLevel,
      mode: leftGuide ? "guide" : gameMode,
      ...(leftGuide ? { guideOff: true } : {}),
      result,
      resigned: gaveUp,
      moves: game.moves.length,
      yourMoves,
      undos: undosUsed,
      herColor: herColor === BLACK ? "black" : "white",
      thinkMs,
      ...(mimicUsed ? { mimic: mimicUsed } : {}),
      ...(timeout ? { timeout: true } : {}),
      ...(agreed ? { agreed: true } : {}),
    });
    if (gaveUp || agreed) game.over = true;
    ctx.render();
  }

  /** 限时：你这一手超时了（算认输）。 */
  function timeUp() {
    if (!started || game.over || game.turn !== youColor()) return;
    finish(true, true);
  }

  /** 限时的钟跟着局面走：轮到你走表、她走、暂停、看别的局时停（每次 render 对一遍）。 */
  const syncClock = shell.syncClock;

  function takeBack() {
    if (!started || game.over || paused() || ctx.viewing?.() || hand) return;
    if (undosLeft !== null && undosLeft <= 0) return;
    // 退到上一次轮到你的时候：她在想就只退你那一步，轮到你就退两步（她的和你的）
    const back = thinking ? 1 : 2;
    if (game.moves.length < back + (herColor === BLACK ? 1 : 0)) return;
    if (branchFrom !== null && game.moves.length - back < branchFrom) return;
    stopThinking();
    pendingMove = null;
    hints = [];
    for (let k = 0; k < back; k++) undo(game);
    const n = game.moves.length;
    an.cut(n, { keepWaiters: true });
    plies.length = Math.min(plies.length, n + 1);
    undosUsed++;
    if (undosLeft !== null) undosLeft--;
    // 指导：悔棋不清空这一手用过的帮助，重下的那一手记 undo（§12 第 6 条）
    if (gameMode === "guide") help.add("undo");
    turnAt = Date.now();
    send({ type: "undo", left: undosLeft, turn: n });
    scheduleAnalysis();
    ctx.render();
  }

  /** 认输（确认在上沿那张小笺里）。 */
  function resign() {
    if (!started || game.over || ctx.viewing?.()) return;
    finish(true);
  }

  /** 提示（指导）：棋盘上标 1–2 个点，侧边栏她讲为什么。 */
  function hint() {
    if (!yourTurn() || gameMode !== "guide" || hand) return;
    const n = game.moves.length;
    whenAnalyzed(n, (res) => {
      if (game.moves.length !== n) return;
      hints = suggest(cellsAt(n), res, youColor(), 2).map((s) => s.cell);
      advised.add(game, hints);
      help.add("hint");
      ctx.render();
      ctx.ask("提示", "hint");
    });
  }

  /** 下着的指点局（不是换一手、亲手下）能退出指点。 */
  const canLeaveGuide = () => started && !game.over && gameMode === "guide" && branchFrom === null && !hand;

  /**
   * 退出指点：这一盘接着下，她照平常那一档下（挑了「棋逢对手」的照插件推来的那一级），不再拦、不再给提示，
   * 悔棋照那一档的次数从现在算；下一局起也是对弈（main.js 把偏好改回 play）。
   */
  function leaveGuide() {
    if (!canLeaveGuide()) return false;
    leftGuide = true;
    gameMode = "play";
    guideRung = null;
    gameRung = gameLevel === "adaptive" ? (ctx.gomokuAdaptPlan?.()?.rung ?? "G2") : null;
    undosLeft = noUndo("play", false) ? 0 : UNDOS[gameLevel];
    pendingMove = null;
    hints = [];
    help = new Set();
    send({ type: "guide-off", game: "gomoku" });
    ctx.render();
    return true;
  }

  /** 求和：她那边的形势看最近一个算完的局面（下了 k 手，该下的那一方看的分），没算出来当均势。 */
  function askDraw() {
    if (!started || game.over || ctx.busy() || branchFrom !== null) return null;
    let her = null;
    for (let k = game.moves.length; k >= 0; k--) {
      const a = an.raws[k];
      if (!a) continue;
      const pct = toPct(a.score);
      her = colorAt(k) === herColor ? pct : -pct;
      break;
    }
    const answer = drawAnswer(her);
    send({ type: "draw", game: "gomoku", answer });
    if (answer === "yes") finish(false, false, true);
    else ctx.render();
    return answer;
  }

  // ── 画、上沿、按钮 ─────────────────────────────

  function statusText() {
    if (!started) {
      const p = ctx.prefs();
      const sd = sideOf(p, "gomoku");
      return { text: `${sd === "random" ? "先后随机" : sd === "first" ? "你执黑先下" : "你执白"} · ${LEVEL_NAME[p.level]}${p.mode === "guide" ? " · 指点" : ""}`, win: false };
    }
    if (paused() && ctx.pauseShown?.() !== false) return { text: "已暂停", win: false };
    if (hand?.done) return ctx.handStatus?.() ?? { text: "亲手下 · 已结束", win: false };
    if (game.over) {
      if (resigned) return { text: `${timedOut ? "香尽" : "认输"} · 负`, win: false };
      if (agreedDraw) return { text: "求和 · 和棋", win: false };
      if (game.winner === 0) return { text: "和棋", win: false };
      return game.winner === herColor ? { text: `负 · ${game.moves.length} 手`, win: false } : { text: `胜 · ${game.moves.length} 手`, win: true };
    }
    // 第一格「第 N 手 · 你执黑 · 谁走」（执什么从第二格挪到这里，三种棋一样）
    const side = colorName(youColor());
    // 「第 N 手」是正要下的这一手（和象棋的「第 N 步」一样；以前写的是盘上已有几手，白棋开局一子在盘上还写「第 1 手 · 轮到你」）
    const next = game.moves.length + 1;
    if (thinking) return { ...turnLine({ count: next, side, what: "她在想……" }), win: false };
    if (pendingMove?.phase === "checking") return { ...turnLine({ count: next, side, what: "她在看你这一手" }), win: false };
    if (game.turn === herColor && ctx.seatWaiting?.()) return { ...turnLine({ count: next, side, what: ctx.seatWaiting() }), win: false };
    return { ...turnLine({ count: next, side, what: "轮到你" }), win: false };
  }

  function modeLine() {
    const p = ctx.prefs();
    const mode = started ? gameMode : p.mode;
    const v = started ? gameV : variantsFor("gomoku", p, { mode });
    return `对弈 · ${LEVEL_NAME[started ? gameLevel : p.level]}${mode === "guide" ? " · 指点" : ""}` + (started && game.over ? "" : variantLine("gomoku", v, { mode }));
  }

  function canUndo() {
    return started && !game.over && !paused() && game.moves.length >= (thinking ? 1 : 2) + (herColor === BLACK ? 1 : 0) && (undosLeft === null || undosLeft > 0);
  }

  function renderActs(a1, a2, a3, setBtn) {
    if (hand) {
      // 亲手下：不悔棋、不提示，只能回复盘（没下完回去也算这一手下过了）
      setBtn(a1, "", { on: false });
      setBtn(a2, "", { on: false });
      setBtn(a3, "‹ 回到复盘", { primary: hand.done });
      return;
    }
    if (branchFrom !== null) {
      const can = !game.over && !paused() && game.moves.length - (thinking ? 1 : 2) >= branchFrom;
      setBtn(a1, "悔棋", { on: !game.over, disabled: !can });
      setBtn(a2, "提示", { on: !game.over, disabled: !yourTurn() || !!pendingMove });
      setBtn(a3, "‹ 回到复盘", { primary: game.over });
      return;
    }
    if (started && game.over) {
      setBtn(a1, "复盘");
      setBtn(a2, "", { on: false });
      setBtn(a3, "再来一局", { primary: true });
      return;
    }
    setBtn(a1, undosLeft === null ? "悔棋" : `悔棋（${undosLeft}）`, { disabled: !canUndo() });
    if (gameMode === "guide" && started && !game.over) setBtn(a2, "提示", { disabled: !yourTurn() || !!pendingMove, title: "标一两个推荐点，她讲为什么（H）" });
    else setBtn(a2, "认负", { disabled: !started || game.over });
    //下着时第三个是「求和」；还没走子时灰着（没什么可和的）
    if (started && !game.over) setBtn(a3, "求和", { disabled: !inProgress() });
    else setBtn(a3, !started ? "开始" : "再来一局", { primary: true });
  }

  /** 上沿三个按钮点了（main.js 先接复盘、看以前的局、求和）：回 "review" 去复盘、"new" 开新局。 */
  function act(k) {
    if (hand) {
      if (k === 3) ctx.backToReview?.();
      return null;
    }
    if (branchFrom !== null) {
      if (k === 3) ctx.backToReview?.();
      else if (k === 1) takeBack();
      else if (k === 2) (gameMode === "guide" && started && !game.over ? hint() : resign());
      return null;
    }
    if (k === 1) return started && game.over ? "review" : (takeBack(), null);
    if (k === 2) {
      if (gameMode === "guide" && started && !game.over) hint();
      else resign();
      return null;
    }
    return "new";
  }

  function seal() {
    if (!started || !game.over || branchFrom !== null) return "";
    return resigned ? "负" : game.winner === 0 ? "和棋" : game.winner === herColor ? "负" : "胜";
  }

  /** 被拦时亮哪几颗：她最凶的那条线上要紧的三颗、她能连的两点；算一次记在这一次拦上。 */
  function blockOf(pm) {
    pm.focus ??= { cell: pm.cell, ...gomokuFocus(game.cells, pm.cell, youColor(), herColor, pm.after?.ranked?.[0]?.i ?? null, threats) };
    return pm.focus;
  }

  /** 指导里一直画着的她的威胁点（活三成活四的点、冲四活四连五的点）；落在这些点上算「看了威胁」。 */
  function threatPoints() {
    return gameMode === "guide" && started && !game.over && an.raws[game.moves.length]
      ? threats(game.cells)
          .filter((t) => t.color === herColor && (t.shape === "open3" || t.shape === "four" || t.shape === "open4"))
          .flatMap((t) => (t.shape === "open3" ? t.open4 : t.five))
      : [];
  }

  /** 该拿着子时光标的位置，不然 null（轮到她、指导拦着的那颗、键盘光标在用）。 */
  const floatPt = (p) => (yourTurn() && !pendingMove && !cursor ? p : null);

  function drawBoard() {
    view.draw({
      cells: game.cells,
      moves: game.moves.length,
      last: game.moves.at(-1),
      line: game.line,
      dots: true,
      lineBy: game.winner === herColor ? "her" : "you",
      hover: yourTurn() && !pendingMove ? hover : null,
      free: floatPt(ctx.floatAt?.() ?? null),
      ghost: youColor(),
      cursor: yourTurn() ? cursor : null,
      pending: pendingMove ? { cell: pendingMove.cell, color: youColor() } : null,
      // 呼吸悬停挂在哪：指导里还没落的那颗、鼠标、键盘光标；换一手的那一盘也播
      hand: pendingMove ? pendingMove.cell : yourTurn() && !game.over && started ? (hover ? hover[1] * SIZE + hover[0] : cursor ? cursor[1] * SIZE + cursor[0] : null) : null,
      drop: lastDrop,
      good: lastGood,
      block: pendingMove?.phase === "ask" ? blockOf(pendingMove) : null,
      hints,
      threats: threatPoints(),
    });
  }

  // ── 输入 ─────────────────────────────

  function click(x, y) {
    const c = view.cellAt(x, y);
    if (!c) return;
    // 小笺开着时点别处：换成这一手再看一次
    if (pendingMove) pendingMove = null;
    place(c[0], c[1]);
  }

  function move(x, y) {
    const c = view.cellAt(x, y);
    if (String(c) === String(hover)) return false;
    hover = c;
    if (c) cursor = null; // 用鼠标了，键盘光标藏起来
    return true;
  }
  /** 光标离开棋盘（all：窗口失焦，键盘光标也收起）。回 true 是变了。 */
  function leave(all = false) {
    const had = all ? !!(hover || cursor) : true;
    hover = null;
    if (all) cursor = null;
    return had;
  }

  /** 棋盘上的键：方向键挪光标、回车下。回 true 是用掉了。 */
  function key(e) {
    if (KEYS[e.key]) {
      e.preventDefault();
      const last = game.moves.at(-1);
      const from = cursor ?? hover ?? (last !== undefined ? [last % SIZE, Math.floor(last / SIZE)] : [7, 7]);
      const [dx, dy] = KEYS[e.key];
      cursor = [Math.max(0, Math.min(SIZE - 1, from[0] + dx)), Math.max(0, Math.min(SIZE - 1, from[1] + dy))];
      hover = null;
      return true;
    }
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (cursor) {
        if (pendingMove) pendingMove = null;
        place(cursor[0], cursor[1]);
      } else cursor = [7, 7];
      return true;
    }
    // H：要提示（指点局；设置「按键」写了）
    if ((e.key === "h" || e.key === "H") && gameMode === "guide" && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      hint();
      return true;
    }
    return false;
  }

  /**
   * 正下着、你下过子了（换棋要先封盘、开新局要先了结）。any：她下过也算（休息提醒、设置里换棋看这个）。
   * 新局页点天元开局落下的那一子（placeAt，openStone）不算你下过：只有它的时候另开一局不算认负。
   */
  function inProgress(any = false) {
    if (!started || game.over) return false;
    if (any) return game.moves.length > 0;
    return ownMoves() > 0;
  }
  /** 你自己下了几手（点天元开局落下的那一子不算）：开局几手以内另开一局不算认负（menu/sheet.js 的 FREE_MOVES）。 */
  function ownMoves() {
    const yours = game.moves.filter((_, k) => colorAt(k) === youColor()).length;
    return yours - (openStone && game.moves[0] === openAt ? 1 : 0);
  }

  function resume() {
    if (started && !game.over && game.turn === herColor && !thinking && !ctx.busy()) herMove();
    scheduleAnalysis();
  }

  return {
    start,
    /** 新局页点天元（你执黑先下）：第一子落在这一点，同你点棋盘。 */
    placeAt(x, y) {
      openStone = game.moves.length === 0;
      openAt = y * SIZE + x;
      place(x, y);
    },
    get started() {
      return started;
    },
    get over() {
      return started && game.over;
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
    /** 这一局的盘面（只读：main.js 摆「确定吗？」小笺、点以前的局时看）。 */
    get game() {
      return game;
    },
    get mode() {
      return gameMode;
    },
    canLeaveGuide,
    leaveGuide,
    get level() {
      return gameLevel;
    },
    get branch() {
      return branchFrom !== null;
    },
    /** 截图、页面测试：亲手下马上停（和下满了一样）。 */
    handStop() {
      if (hand && !hand.done) endHand();
    },
    /** 亲手下：{ total（最多几手）, done（停了）, played（下了几手）}；不是就 null。 */
    get hand() {
      return hand && { total: hand.total, done: hand.done, played: game.moves.length - branchFrom, moves: game.moves.slice() };
    },
    get clockLeft() {
      return clock.left;
    },
    yourTurn,
    youColor,
    statusText,
    modeLine,
    renderActs,
    act,
    seal,
    drawBoard,
    /**
     * 右边「本局」那一块：规则一行（有没有连珠禁手）+ 记谱（一行一回合，黑、白两栏写坐标，最新的在下面）。
     * 象棋那一份是记谱 + 吃子，围棋是形势 + 提子；五子棋没有吃子，只记坐标。
     */
    renderPanel(box) {
      if (!started) {
        box.textContent = "";
        box.hidden = true;
        panelShown = null;
        return;
      }
      box.hidden = false;
      // 记谱没变、纸上还是上次画的那一份（围棋、象棋、残局共用这个框，画过别的就重画）：不动它。
      // 每次重画都拆了重建、再量一次高（滚到底），整页要重新排版，指点里一手要重画好几次
      const key = `${gameV.renju ? 1 : 0}|${game.moves.join(",")}`;
      if (panelShown && panelShown.key === key && panelShown.box === box && panelShown.node.parentNode === box) return;
      box.textContent = "";
      const el = (tag, cls, text) => {
        const e = document.createElement(tag);
        if (cls) e.className = cls;
        if (text !== undefined) e.textContent = text;
        return e;
      };
      box.append(el("div", "go-head", gameV.renju ? "五子棋 · 连珠禁手" : "五子棋 · 无禁手"));
      if (gameV.renju) box.append(el("div", "go-line muted", `黑不能下${FORBID_NAME["33"]}、${FORBID_NAME["44"]}、${FORBID_NAME.long}`));
      const list = el("ol", "xq-moves gm-moves");
      list.setAttribute("aria-label", "记谱");
      const head = el("li", "hd");
      head.setAttribute("aria-hidden", "true");
      head.append(el("span", "n", ""), el("span", "r", "黑"), el("span", "b", "白"));
      list.append(head);
      const at = (c) => `${COLS[c % SIZE]}${SIZE - Math.floor(c / SIZE)}`;
      for (let k = 0; k < game.moves.length; k += 2) {
        const li = el("li", "");
        li.append(el("span", "n", String(k / 2 + 1)), el("span", "r", at(game.moves[k])), el("span", "b", k + 1 < game.moves.length ? at(game.moves[k + 1]) : ""));
        list.append(li);
      }
      box.append(list);
      panelShown = { key, box, node: list };
      list.scrollTop = list.scrollHeight;
      requestAnimationFrame(() => (list.scrollTop = list.scrollHeight));
    },
    click,
    move,
    leave,
    key,
    /** 子一直拿在手上：main.js 给光标在画布上的位置（null：不在桌面上），下不了的地方子跟着它。 */
    float: (p) => view.float(floatPt(p)),
    takeBack,
    hint,
    resign,
    askDraw,
    slipGo,
    slipBack,
    slipWhy,
    /** 拦下来的那一手（main.js 摆「确定吗？」小笺）。 */
    slip: () => (pendingMove?.phase === "ask" ? { cell: pendingMove.cell, why: slipWhyText(pendingMove.ply) } : null),
    timeUp,
    syncClock,
    /** 不在棋盘上时（下别的棋、在残局游历里）：封着就停着（留着剩的），没有封着的就清掉。 */
    holdClock: (sealed) => (sealed ? clock.pause() : clock.stop()),
    inProgress,
    ownMoves,
    pause() {
      stopThinking();
      stopAnalysis();
    },
    resume,
    /** 她别想了（看以前的局、复盘、截图摆局面）。分析照算。 */
    hush: stopThinking,
    /** 开别的（新局、别的棋、残局）之前：她别想，分析从头来。 */
    stop() {
      stopThinking();
      resetAnalysis();
    },
    /** 残局、游历占着棋盘：五子棋这一局算没开（盘面留着）。keep：这一盘封着（玩法签走开的），unsealGame 时接着下。 */
    shelve(keep = false) {
      shelved = keep && started && !game.over;
      started = false;
    },
    /** 复盘里换一手的时候原来那一局停着（她不想、分析停、等着的扔掉、拦着的那颗收回）。 */
    park() {
      stopThinking();
      stopAnalysis();
      gen++;
      an.waiters = [];
      pendingMove = null;
      hints = [];
      cursor = null;
    },
    /** 换走了这种棋：停下、清掉上一局，回到「还没开局」。 */
    idle() {
      stopThinking();
      stopAnalysis();
      clock.stop();
      started = false;
      shelved = false;
      game = newGame();
    },
    /** 换棋（applyKind）：棋盘上的动画停下（画布共用），悬停、光标、拦着的那颗、提示收起。 */
    halt() {
      pendingMove = null;
      hints = [];
      cursor = null;
      hover = null;
      view.stop();
    },
    /** 封盘（docs/board-games-ui.md U2）：她不再想、分析停、限时的表停。unsealGame：切回来接着下。 */
    sealGame() {
      stopThinking();
      stopAnalysis();
      clock.pause();
    },
    unsealGame(stillPaused = false) {
      if (shelved) {
        shelved = false;
        started = true;
      }
      if (stillPaused) return;
      resume();
    },
    /** 存一份这一局的样子（关了窗、Cirra 重开以后摆回来）：只在一局下着的时候有。 */
    freeze() {
      if (!started || game.over || branchFrom !== null) return null;
      return {
        moves: game.moves.slice(),
        herColor: herColor === BLACK ? "black" : "white",
        level: gameLevel,
        mode: gameMode,
        vars: gameV,
        undosLeft,
        undosUsed,
        gameRung,
        guideRung,
        ...(leftGuide ? { leftGuide: true } : {}),
        mimicUsed,
        thinkMs,
        clockLeft: clock.left,
      };
    },
    /** 照 freeze() 摆回来（不报给插件）：封着的，切过来才接着下。 */
    thaw(s) {
      stopThinking();
      resetAnalysis();
      branchFrom = null;
      hand = null;
      game = newGame();
      for (const c of Array.isArray(s.moves) ? s.moves : []) if (!play(game, c % SIZE, Math.floor(c / SIZE))) break;
      herColor = s.herColor === "black" ? BLACK : WHITE;
      gameLevel = LEVEL_NAME[s.level] ? s.level : "normal";
      gameMode = s.mode === "guide" ? "guide" : "play";
      leftGuide = gameMode === "play" && s.leftGuide === true;
      gameV = s.vars && typeof s.vars === "object" ? { mirror: !!s.vars.mirror, blitz: !!s.vars.blitz, series: !!s.vars.series, renju: !!s.vars.renju } : { ...NO_VARS };
      undosLeft = s.undosLeft === null || typeof s.undosLeft === "number" ? s.undosLeft : UNDOS[gameLevel];
      undosUsed = Number(s.undosUsed) || 0;
      gameRung = typeof s.gameRung === "string" && findRung("gomoku", s.gameRung) ? s.gameRung : null;
      guideRung = typeof s.guideRung === "string" ? s.guideRung : null;
      mimicUsed = Number(s.mimicUsed) || 0;
      thinkMs = Number(s.thinkMs) || 0;
      turnAt = Date.now();
      rungMemory = newMemory();
      rungSwitch = null;
      started = true;
      shelved = false;
      resigned = false;
      pendingMove = null;
      hints = [];
      intercepts = 0;
      help = new Set();
      // 摆回来的几手早就报过插件了：不再报「这一手」的分析
      an.seen(game.moves.length);
      clock.stop();
      clock.hold(s.clockLeft);
    },
    /** 换一手要接着原来那一局的（startBranch 的 inherit）。 */
    inherit: () => ({ vars: gameV, thinkMs, turnAt, mimicUsed }),
    /** 复盘刚下完的这一局（main.js 的 enterReview）：着法、你执什么、结果、每手的分和分析。 */
    reviewSource() {
      const result = resigned ? "her" : game.winner === 0 ? "draw" : game.winner === herColor ? "her" : "you";
      return {
        moves: [...game.moves],
        you: youColor(),
        meta: { mode: leftGuide ? "guide" : gameMode, level: gameLevel, result, resigned },
        stored: game.moves.map((_, k) => ({ score: plies[k + 1]?.score ?? null, diff: plies[k + 1]?.diff ?? null })),
        an: an.raws.slice(),
        plies: plies.slice(),
        notes: herNotes.slice(),
      };
    },
    /** 下着的这一局到现在的「势」（每一手下了以后的局势分，上面对你有利）；没在下回 null。 */
    trend() {
      if (!started || game.over || !game.moves.length) return null;
      const you = youColor();
      return game.moves.map((cell, k) => ({ cell, by: colorAt(k) === you ? "you" : "her", score: plies[k + 1]?.score ?? null, diff: plies[k + 1]?.diff ?? null }));
    },
    /** 转折点那一行用这一手的分析（没有回 null，main.js 照分说）。 */
    plyAt: (turn) => plies[turn] ?? null,
    /** 插件说试探局要换一级（rung-switch）。 */
    switchRung(rung) {
      if (started && !game.over && gameLevel === "adaptive" && findRung("gomoku", rung)) rungSwitch = { rung, at: game.moves.length };
    },
    /** 设置里换了难度：还没下子的这一局直接换（换进、换出「跟着你」的下一局起用：开局时要定她用哪一级）。 */
    relevel(level) {
      if (started && !game.over && game.moves.length <= (herColor === BLACK ? 1 : 0) && !thinking && gameMode === "play" && level !== "adaptive" && gameLevel !== "adaptive") {
        gameLevel = level;
        undosLeft = UNDOS[gameLevel];
      }
    },
    /** 下完收子：现在盘上的子、让它们飞回各自的罐里。 */
    boardCells: () => view.cells(),
    /** 新局页天元上悬着的子：光照层按 at 那一点的光算好的样子（没开光照层回 null）。 */
    litStone: (color, at) => view.litStone(color, at),
    stoneSpec: (color, at) => view.stoneSpec(color, at),
    /** 同上，光照层没开、还没算过光时：盘上落着的子不打光的样子。 */
    restStone: (color) => view.restStone(color),
    sweep: (cells) => view.sweep(cells),
    /** 再来一局：新局盘上本来就有的子（让子）从罐里一颗颗摆上来（等收子播完）。 */
    lay: (cells) => view.lay(cells),
    refreshColors: () => view.refreshColors(),
    lifted: () => view.lifted(),
    pointOf: (c) => {
      const q = view.pointOf(c);
      return [q.x, q.y];
    },
    /** 截图、页面测试：摆局面前定下一局谁执黑（只用一次）。 */
    nextFirst(youBlack) {
      youFirstNext = youBlack;
    },
    /** 截图、页面测试：照顺序下这些手（格子号），停在那里（她不接着下）。 */
    setup(moves) {
      stopThinking();
      for (const i of moves) {
        play(game, i % SIZE, Math.floor(i / SIZE));
        send({ type: "move", turn: game.moves.length, cell: i, by: colorAt(game.moves.length - 1) === youColor() ? "you" : "her" });
      }
      scheduleAnalysis();
    },
    /** 截图、测试：替她下这一手（doubt：犹豫时先悬在哪一点）。 */
    her(cell, doubt = null) {
      stopThinking();
      if (game.turn === herColor && !game.over) commit(cell, undefined, doubt);
    },
    /** 截图、测试：你想下 cell（和点棋盘一样经过规则、指导的拦）。 */
    try: (cell) => place(cell % SIZE, Math.floor(cell / SIZE)),
    /** 截图、页面测试：照真的那样结束这一局（五子棋只有认输 { youResigned: true }）。 */
    endForTest(o = {}) {
      if (started && !game.over && o.youResigned) finish(true);
    },
    snapshot: () => ({
      cells: Array.from(game.cells),
      moves: game.moves.length,
      over: game.over,
      winner: game.winner,
      you: youColor(),
      her: herColor,
      thinking: !!thinking,
      level: gameLevel,
      mode: gameMode,
      analyzed: an.raws.length,
      pending: pendingMove?.phase ?? null,
      hints: [...hints],
    }),
  };
}
