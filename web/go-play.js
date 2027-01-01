// @ts-check
// 小窗里的围棋（docs/go.md，G1）：一局的流程——落子、停一手、悔棋、认输、她下（自带引擎切片跑）、双方停一手以后点目（她先判死子，
// 你点棋子改，不同意就「接着下」）、一局完了报给插件。main.js 管侧边栏、记录、和插件说话的那一套，下围棋时把棋盘、上沿、
// 侧边栏「对局」页顶上那一块交给这里（createGo 回的那几个函数）。规则 go-rules.js、引擎 go-engine.js、画法 go-board-view.js。

import { createGoBoardView } from "./go-board-view.js";
import { createAdvised } from "./advised.js";
import { herDoubts } from "./feel-moves.js";
import { goFocus, goGood } from "./feel-moments.js";
import { paintSlot } from "./feel-capture.js";
import { Analysis, WINRATE_TRUSTED, buildPly, shouldIntercept, startOf, tactics, toPct } from "./go-analysis.js";
import { goLineGhosts, goLineStep } from "./go-review.js";
import { DeadStones, LEVELS, Search, deadGroupOf, decide, newMemory, searchSpec } from "./go-engine.js";
import { GO, findRung, rungSearch } from "./rungs.js";
import { BLACK, Game, ILLEGAL_TEXT, MAX_HANDICAP, PASS, WHITE, coordName, marginText } from "./go-rules.js";
import { runSliced } from "./think.js";
import { openPause, sideOf, turnLine, youFirst } from "./kinds.js";
import { drawAnswer } from "./draw.js";
import { Q2, blitzMs, firstBy, mimicPick, noUndo, variantLine, variantsFor } from "./variants.js";
import { goFeatures } from "./mimic.js";
import { freshState, goSurface, paceOf, paceWait, restraintOf, temperOf, temperPick } from "./temper.js";
import GO_GAME from "./games/go/index.js";
import { LEVEL_NAME, MIN_THINK_MS, SAFE_PCT, SWITCH_DELAY, createPlay, sealOf } from "./play/index.js";

/** 指点局一局最多拦几次（go.md §3.2：9、13 路 5 次，19 路 8 次；和 src/go-guide.ts 的 GO_INTERCEPTS 一样）。 */
const INTERCEPTS = { 9: 5, 13: 5, 19: 8 };
/** 战术错说成字（「确定吗？」下面那一行；和 src/go-guide.ts 的一样）。 */
const ERROR_TEXT = {
  selfAtari: "这样下完自己只剩一口气，会被吃",
  ignoredAtari: "你有一块被叫吃，先逃出",
  ladder: "这块逃不掉（征子），越逃越大",
  fillEye: "这是你自己的眼，填了会少一只眼",
  selfFill: "这样自己紧了自己的气",
  dragon: "这一大块会死",
};

/** @typedef {import("./go-analysis.js").GoRaw} GoRaw */
export const GO_SIZES = [9, 13, 19];
/** 梯子上「手下留情」那一级（插件还没推来时的保底）。 */
// 梯子上一定有这一级
const EASY_RUNG = /** @type {{ id: string }} */ (GO.find((r) => r.level === "easy")).id;
/** 交叉点间距小于这个就自动换「两步落子」（§4.1）。 */
const TWO_STEP_PX = 16;
/** 她认输：9 路认真、全力两档，她这边胜率连续 5 手 < 5%（13、19 路自带引擎估得太粗，不认输）。 */
const RESIGN_WR = 0.05;
const RESIGN_RUN = 5;

/** 每档在自带引擎下是什么意思（设置页那一行）。 */
export function levelNote(level, size) {
  if (level === "adaptive") return "棋逢对手：她照你最近几盘的下法调自己的力气，一局里不变。";
  const spec = LEVELS[level][size];
  const what = spec.sims ? `每手约 ${spec.sims / 1000} 千次模拟，在最好的几手里挑一手` : `每手想 ${spec.ms / 1000} 秒左右${level === "hard" ? "，局面复杂时多想一会儿" : ""}`;
  return `自带引擎：${what}。`;
}

/**
 * @param {{ canvas: HTMLCanvasElement, send(d: unknown): void, render(): void, feedStart(text: string): void,
 *   say(text: string): void, prefs(): Record<string, any>, busy(): boolean } & Record<string, any>} ctx
 *   别的（paused、ask、rng、goAdaptPlan、focusSlip、waitSeat、backToReview……）main.js 按需给。
 *   busy：在看以前的局、复盘（这时她不下）。say：棋盘上沿下面那一行临时的提示（「这里没气，不能下」）。
 */
export function createGo(ctx) {
  const view = createGoBoardView(ctx.canvas);
  let game = new Game({ size: 9 });
  /** @type {1 | 2} */
  let herColor = WHITE;
  let level = "normal";
  let started = false;
  let resigned = false;
  /** play 下棋；counting 她在判死子；score 点目（你可以点子改）；over 完了。 */
  let phase = "play";
  let thinking = null;
  let counting = null;
  let paused = false;
  let undosUsed = 0;
  let hover = null;
  let cursor = null;
  /** 两步落子点的第一下（格子号）。 */
  let pending = null;
  /** 点目：现在标成死的、她判的。 */
  let dead = new Set();
  let herDead = new Set();
  let disputed = false;
  let lowRun = 0;
  let result = null;
  let gen = 0;
  /** 光标在棋盘画布上的位置（子一直拿在手上；main.js 给，桌面上才有）。 */
  let freeAt = null;
  /** 下一局谁执黑（分先时轮流，第一局你先）。 */
  let youFirstNext = true;
  /** 她下一手至少想这么久（她邀请开的那一盘她先，第一手前先停一停；用一次就回 0）。 */
  let firstWait = 0;
  /** 刚提掉的子（画淡出）。 */
  let fade = null;
  /** play 对弈 · guide 指点（G2）；primer：启蒙第八课那一盘。 */
  let mode = "play";
  let primer = false;
  /** 复盘里「从这里接着下」的那一盘（G4）：指点，不算成绩、不进记录；上沿第三个按钮是「‹ 回到复盘」。 */
  let branch = false;
  /** 指点：标的推荐点、拦下的那一手、拦了几次、这一手之前用了哪些帮助（plies.ts 的 HELP_KINDS）。 */
  let hints = [];
  const advised = createAdvised();
  let slip = null; // { cell, errors }
  let intercepts = 0;
  let help = new Set();
  /** 「棋逢对手」（9 路）：这一局她用的那一级、漏看的记忆、等着换的那一级 { rung, at }；指点里她落子用的那一级。 */
  let gameRung = null;
  let guideRung = null;
  /** 指点局中途退出了（leaveGuide）：{ level 开局那一档, undos 那时悔过几次 }；之后照对弈下，终局、复盘还按指点局记。 */
  let leftGuide = null;
  // 指点局：新局页上挑的难度（「棋逢对手」的指点局 level 是 easy，上沿照挑的写）
  let shownLevel = null;
  let rungMemory = null;
  let rungSwitch = null;

  const youColor = () => (herColor === BLACK ? WHITE : BLACK);
  const size = () => game.size;
  const send = ctx.send;
  const yourTurn = () => started && phase === "play" && !game.over && game.turn === youColor() && !thinking && !paused && !ctx.busy();

  const herFirst = () => (game.handicap ? WHITE : BLACK) === herColor;
  /** 棋缘 Q2（web/variants.js）：这一局开着哪几样、她照你的习惯挑了几手、限时的钟、赌注不许悔棋。 */
  let vars = { mirror: false, blitz: false, series: false, renju: false };
  let mimicUsed = 0;
  // 性子（web/temper.js）：这一局的迟滞、换了几次
  let temperSt = freshState();
  // 这一局开局时性子开着没有（新局页「性子」那一行；下着时改了下一局起用）
  let temperGame = false;
  /** 这一局她带着性子下：开局时开着、对弈、棋逢对手，镜子局等不带的除外（docs/board-games/f4-design.md §2.5）。 */
  const temperLive = () => mode === "play" && !leftGuide && temperGame && level === "adaptive" && !vars.mirror;
  /** 她现在的情绪（不带性子时一直是「平」）。 */
  const moodNow = () => (temperLive() ? temperSt.mood : "平");
  let lockUndo = false;
  // 壳（web/play/）：每个局面的分析（an.raws[k] 是下了 k 手以后的局面，轮到你时算，她在想时不算，不抢她的时间）、限时的钟
  /** @type {import("./play/index.js").Play<GoRaw>} */
  const play = createPlay(GO_GAME, ctx, {
    gen: () => gen,
    moves: () => game.moves.length,
    ended: () => game.over,
    blocked: (waiting) => paused || !started || phase !== "play" || ctx.busy() || (!!thinking && !waiting),
    // 现在这个局面先算（形势块、提示要它），再补前面没算的（每一手的分析要两头）
    next: (raws) => {
      if (!raws[game.moves.length]) return game.moves.length;
      for (let j = game.moves.length - 1; j >= 0; j--) if (!raws[j]) return j;
      return -1;
    },
    analyze: (k, done) => runSliced(new Analysis(positionAt(k), { seed: k + 1 }), done),
    emit: (k, before, after) => send({ type: "go-ply", turn: k, before: slim(before), after: slim(after) }),
    // 限时：轮到你走表，别的时候停（点目时也停）
    clockOn: () => vars.blitz && started && phase === "play" && !game.over && game.turn === youColor() && !thinking,
    held: () => paused || ctx.busy(),
    blitzMs: () => blitzMs("go", game.size),
    timeUp: () => timeUp(),
  });
  const an = play.an;
  const clock = play.clock;
  // 19 路每 50 手多给 1 次（§1.6）
  const undosLeft = () => play.undosLeft({ mode, level, lockUndo, used: undosUsed - (leftGuide?.undos ?? 0), bonus: game.size === 19 ? Math.floor(game.moves.length / 50) : 0 });
  const twoStep = () => {
    const how = ctx.prefs().goPlace;
    return how === "two" || (how !== "one" && view.step() < TWO_STEP_PX);
  };

  // ── 一局 ─────────────────────────────

  /** opts.herColor：分先时指定她执哪一方（只给摆局面的 setup 用，真下棋时照轮流）；opts.primer：启蒙第八课那一盘（9 路指点、她让 4 子）。 */
  function start(by = "page", opts = {}) {
    // 开新局照全局重设：封盘（sealGame）、暂停时全部停下以后只接着下棋盘上那一个，这里会留着 paused，
    // 不重设的话新开的这一局就一直停着（她不下、表不走），得去菜单停一下再接着下才好
    paused = !!ctx.paused?.();
    stopThinking();
    stopCounting();
    resetAnalysis();
    gen++;
    firstWait = opts.branch ? 0 : openPause(by);
    const p = ctx.prefs();
    primer = !!opts.primer;
    const br = opts.branch ?? null;
    branch = !!br;
    mode = primer || branch || p.mode === "guide" ? "guide" : "play";
    leftGuide = null;
    const n = br ? br.size : primer ? 9 : GO_SIZES.includes(p.goSize) ? p.goSize : 9;
    const k = br ? br.handicap : primer ? 4 : Math.min(MAX_HANDICAP[n], Number(p.goHandicap) || 0);
    const handicap = k >= 2 ? k : 0;
    game = new Game({ size: n, handicap, ...(br && typeof br.komi === "number" ? { komi: br.komi } : {}) });
    hints = [];
    slip = null;
    intercepts = 0;
    help = new Set();
    if (primer) herColor = WHITE;
    else if (br) herColor = br.her;
    else if (handicap) herColor = p.goGiver === "you" ? BLACK : WHITE;
    else if (opts.herColor === BLACK || opts.herColor === WHITE) herColor = opts.herColor;
    else {
      // 分先：执子照新局页（随机的这里掷；以前一盘一换）
      herColor = youFirst(sideOf(p, "go"), ctx.rng ?? Math.random) ? WHITE : BLACK;
      // 赌注：上一盘输的人这一盘执后手（分先的对弈）
      const fb = mode === "play" ? firstBy(mode, false) : null;
      if (fb) herColor = fb === "you" ? WHITE : BLACK;
    }
    vars = primer || branch || opts.herColor !== undefined ? variantsFor("go", {}, {}) : variantsFor("go", p, { mode, handicap: !!handicap });
    lockUndo = !primer && !branch && noUndo(mode, !!handicap);
    mimicUsed = 0;
    temperSt = freshState();
    temperGame = Q2.temper.on;
    clock.stop();
    // 指点局她用「手下留情」那档下（go.md §3.2）；有水平分时比你高 2 级（插件推来的 guide，9 路）。
    const lv = play.levels(p, { mode, primer, branch });
    shownLevel = lv.shownLevel;
    level = lv.level;
    // 「棋逢对手」只有 9 路（13、19 路按认真）
    if (level === "adaptive" && n !== 9) level = "normal";
    const plan = primer || branch || n !== 9 ? null : (ctx.goAdaptPlan?.() ?? null);
    ({ gameRung, guideRung } = play.rungs({ level, mode, guideOwn: lv.guideOwn, plan, fallback: EASY_RUNG }));
    rungMemory = newMemory();
    rungSwitch = null;
    started = true;
    resigned = false;
    phase = "play";
    undosUsed = 0;
    hover = cursor = pending = null;
    dead = new Set();
    herDead = new Set();
    disputed = false;
    lowRun = 0;
    result = null;
    fade = null;
    const hc = handicap ? ` · ${herColor === BLACK ? "你让她" : "她让你"} ${handicap} 子` : "";
    if (br) {
      // 换一手：摆好前面那几手（不报给插件、不再判「值得说」），算好的分析接着用
      for (const c of br.moves) if (!game.play(c)) break;
      const m = game.moves.length;
      an.carry(br.raws, m);
      ctx.feedStart(`从第 ${m + 1} 手接着下`);
      send({
        type: "game-start",
        game: "go",
        level,
        mode,
        herColor: herColor === BLACK ? "black" : "white",
        by,
        size: n,
        handicap,
        komi: game.komi,
        from: game.moves.map((x) => x.cell),
      });
      if (game.turn === herColor) herMove();
      else schedule();
      ctx.render();
      return;
    }
    ctx.feedStart(`开局 · 围棋 ${n} 路 · ${primer ? "启蒙第八课 · " : ""}${primer ? "指点" : `${LEVEL_NAME[level]}${mode === "guide" ? " · 指点" : ""}`}${hc} · 你执${youColor() === BLACK ? "黑" : "白"}`);
    send({
      type: "game-start",
      game: "go",
      level,
      mode,
      herColor: herColor === BLACK ? "black" : "white",
      by,
      size: n,
      handicap,
      komi: game.komi,
      ...(gameRung ? { rung: gameRung } : {}),
      ...(primer ? { primer: true } : {}),
    });
    if (game.turn === herColor) herMove();
    else schedule();
    ctx.render();
  }

  /** 最近这一手谁下的、她犹豫时先悬在哪一点（棋盘的「空中落下」看它）。 */
  let lastDrop = null;
  /** 指点局里你刚下的这一手是好棋：那一格，不是就 -1。 */
  let lastGood = -1;
  /** 她犹豫不犹豫（docs/board-games-feel.md §10.6）：搜索用得久，或这个局面的分析里前两手差不多；犹豫时先悬在第二手（没有就旁边一点）上方。 */
  function herDoubtCell(cell, ms) {
    const raw = an.raws[game.moves.length];
    const top = (raw?.top ?? []).filter((t) => t.cell !== cell && t.cell >= 0 && !game.cells[t.cell]);
    const best = raw?.top?.[0] ? toPct(raw.top[0].winrate) : null;
    const second = top[0] ? toPct(top[0].winrate) : null;
    if (cell < 0 || !herDoubts({ ms, best, second, fast: vars.blitz, loose: paceOf(moodNow()).doubt })) return null;
    if (top[0]) return top[0].cell;
    const n = game.size;
    const x = cell % n;
    const y = Math.floor(cell / n);
    for (const [dx, dy] of [[1, -1], [-1, -1], [1, 0], [-1, 0], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < n && ny < n && !game.cells[ny * n + nx]) return ny * n + nx;
    }
    return null;
  }

  /** 落一手（你的或她的）：报给插件；双方连着停一手就点目。 */
  /**
   * @param {number} cell
   * @param {any} [doubt]
   */
  function commit(cell, doubt = null) {
    const by = game.turn === youColor() ? "you" : "her";
    lastDrop = { by, doubt: by === "her" ? doubt : null };
    const mover = game.turn;
    if (by === "you" && mode === "guide" && hints.includes(cell)) help.add("followed");
    const used = by === "you" && mode === "guide" ? [...help] : [];
    // 好棋：战术上的好（吃掉、救活 ≥ 4 子），和她夸你的那一条同一个标准；停一手、被拦后硬下的不算
    const t = by === "you" && mode === "guide" && cell >= 0 && !used.includes("confirm") ? tactics(game, cell) : null;
    lastGood = t && goGood({ by, turn: game.moves.length + 1, good: t.good }, game.size, used) ? cell : -1;
    if (!game.play(cell)) return false;
    if (by === "you") help = new Set();
    pending = null;
    slip = null;
    hints = [];
    // 刚下成了，一定有这一手
    const mv = /** @type {any} */ (game.moves.at(-1));
    fade = mv.captured.length ? { cells: mv.captured, color: 3 - mover } : null;
    send({
      type: "go-move",
      turn: game.moves.length,
      cell,
      by,
      captured: mv.captured.length,
      ko: mv.captured.length === 1 && game.koCell !== null,
      ...(used.length ? { help: used } : {}),
    });
    if (game.over) {
      // 最后一手也报（双方停一手：after 是 null）
      whenAnalyzed(game.moves.length - 1, () => emitPly(game.moves.length));
      enterScoring();
      return true;
    }
    if (by === "you") herMove();
    else schedule();
    ctx.render();
    return true;
  }

  // ── 分析（G2，go-analysis.js）：轮到你的时候算还没算的局面，报给插件（她说话、形势块、指点）──────

  function positionAt(k) {
    const g = startOf(game);
    for (const m of game.moves.slice(0, k)) g.play(m.cell);
    return g;
  }

  const schedule = () => an.schedule();
  const stopAnalysis = () => an.stop();
  const resetAnalysis = () => an.reset();
  const whenAnalyzed = (k, fn) => an.when(k, fn);
  const emitPly = (k) => an.emit(k);

  /** 报给插件的只有两个 raw（胜率、访问最多的几手）；插件自己摆局面、算战术。 */
  const slim = (r) => (r ? { winrate: r.winrate, over: !!r.over, top: r.top.slice(0, 5).map((t) => ({ cell: t.cell, visits: t.visits, winrate: t.winrate })) } : null);

  /** 形势（主人那边看，−100–100）：最近一个算完的局面。 */
  function trend() {
    // 只看最近两手以内算完的（再旧的不算现在的形势）
    for (let k = game.moves.length; k >= Math.max(0, game.moves.length - 2); k--) {
      const r = an.raws[k];
      if (!r || r.over) continue;
      const g = positionAt(k);
      const pct = toPct(r.winrate);
      return { k, score: g.turn === youColor() ? pct : -pct };
    }
    return null;
  }

  // ── 指点（go.md §3.2）：拦战术错、提示、这步怎么样 ─────────────────────────────

  /** 指点里你要下 cell：战术上的错（送吃、该逃没逃、逃征子、填眼、自紧气、大龙）先拦一句「确定吗？」；该提不提不拦。 */
  function guideTry(cell) {
    if (mode !== "guide" || intercepts >= (INTERCEPTS[game.size] ?? 5) || advised.has(game, cell)) return false;
    const t = tactics(game, cell);
    if (!shouldIntercept(t)) return false;
    intercepts++;
    help.add("confirm");
    slip = { cell, errors: t.errors.filter((e) => e.kind !== "missedCapture") };
    hints = [];
    pending = null;
    send({ type: "go-confirm", turn: game.moves.length + 1, cell });
    ctx.render();
    ctx.focusSlip?.();
    return true;
  }
  function slipGo() {
    if (!slip) return;
    const c = slip.cell;
    slip = null;
    commit(c);
  }
  function slipBack() {
    if (slip) help.add("retracted");
    slip = null;
    hints = [];
    ctx.render();
  }
  function slipWhy() {
    if (!slip) return;
    const c = slip.cell;
    const n = game.moves.length;
    help.add("why");
    whenAnalyzed(n, (raw) => {
      if (game.moves.length !== n) return;
      hints = topCells(raw).filter((x) => x !== c).slice(0, 2);
      advised.add(game, hints);
      ctx.render();
    });
    ctx.ask("为什么？", "why");
    ctx.render();
  }
  /** 推荐：访问最多的、和它差不多的（≥ 40%），最多两个。 */
  const topCells = (raw) => raw.top.filter((t, k) => t.cell >= 0 && (k === 0 || t.visits >= raw.top[0].visits * 0.4)).slice(0, 2).map((t) => t.cell);

  /** 下着的指点局（不是启蒙那一盘、换一手）能退出指点。 */
  const canLeaveGuide = () => started && phase === "play" && !game.over && mode === "guide" && !primer && !branch;

  /**
   * 退出指点：这一盘接着下，她照平常那一档下（play.leaveLevel），不再拦、不再给提示；拦着的那一手收回。
   * 悔棋照那一档的次数从现在算；下一局起也是对弈（main.js 把偏好改回 play）。
   */
  function leaveGuide() {
    if (!canLeaveGuide()) return false;
    leftGuide = { level, undos: undosUsed };
    mode = "play";
    const plan = game.size === 9 ? (ctx.goAdaptPlan?.() ?? null) : null;
    ({ level, gameRung } = play.leaveLevel(ctx.prefs(), { plan, fallback: EASY_RUNG, size: game.size }));
    guideRung = null;
    shownLevel = null;
    rungSwitch = null;
    slip = null;
    hints = [];
    help = new Set();
    send({ type: "guide-off", game: "go" });
    ctx.render();
    return true;
  }

  /** 提示：标 1–2 个推荐点（虚线圈 + 1、2），侧边栏她讲为什么。 */
  function hint() {
    if (!yourTurn() || mode !== "guide" || slip) return;
    const n = game.moves.length;
    whenAnalyzed(n, (raw) => {
      if (game.moves.length !== n) return;
      hints = topCells(raw);
      advised.add(game, hints);
      help.add("hint");
      ctx.render();
      ctx.ask("提示", "hint");
    });
  }

  function place(x, y) {
    if (!yourTurn() || slip) return;
    const cell = y * game.size + x;
    const why = game.whyIllegal(cell);
    if (why) {
      ctx.say(ILLEGAL_TEXT[why]);
      return;
    }
    if (twoStep() && pending !== cell) {
      pending = cell;
      ctx.say(`再点一下下在 ${coordName(cell, game.size)}`);
      ctx.render();
      return;
    }
    if (guideTry(cell)) return;
    commit(cell);
  }

  function pass() {
    if (!yourTurn() || slip) return;
    commit(PASS);
  }

  /** 局面平静（§4.7）：没有劫、盘上没有被叫吃的块。 */
  function calm() {
    if (game.koCell !== null) return false;
    const b = game.board;
    for (let i = 0; i < game.size * game.size; i++) {
      const q = b.pt(i);
      const c = b.c[q];
      if ((c === BLACK || c === WHITE) && b.liberties(b.head[q], 2) === 1) return false;
    }
    return true;
  }

  /** 试探局：插件说要换一级，轮到她、局面平静时换（顺延最多 6 手），换了告诉插件从第几手起。 */
  function applySwitch() {
    if (!rungSwitch) return;
    const n = game.moves.length;
    if (calm()) {
      gameRung = rungSwitch.rung;
      rungSwitch = null;
      send({ type: "rung-used", rung: gameRung, turn: n + 1 });
    } else if (n - rungSwitch.at > SWITCH_DELAY) rungSwitch = null;
  }

  function herMove() {
    if (!started || game.over || phase !== "play" || paused || ctx.busy()) return;
    const t0 = performance.now();
    const g = gen;
    //Cirra 替你开的那一盘（聊天里叫的、邀约……，firstWait > 0）
    // 她先：等你在小窗里点一下或按个键（main.js 的 waitSeat），再停 firstWait 落第一手；开局的墨雾在播时也等它散完
    if (ctx.waitSeat?.(firstWait > 0, () => g === gen && herMove())) return;
    const minMs = Math.max(MIN_THINK_MS, firstWait);
    firstWait = 0;
    let cancelWait = null;
    let cancelSearch = () => {};
    // 「棋逢对手」：先等这个局面的分析（和 bench/ladder.mjs 一样），赢定了把保得住的几点交给她；指点里有水平分时她用高 2 级的那一级
    const rung = level === "adaptive" ? findRung("go", gameRung) : mode === "guide" && guideRung ? findRung("go", guideRung) : null;
    const onBest = (best) => {
      const ms = performance.now() - t0;
      // 性子：急、上头落得快，沉慢一点（web/temper.js 的 paceWait；情绪是她上一手定下的）
      const wait = Math.max(0, paceWait(moodNow(), minMs, MIN_THINK_MS, vars.blitz) - ms);
      const timer = setTimeout(() => {
        thinking = null;
        if (g !== gen) return;
        // 她认输（§1.6）：9 路认真、全力，连续 5 手她这边胜率 < 5%
        if (game.size === 9 && level !== "easy") {
          lowRun = best.winrate < RESIGN_WR ? lowRun + 1 : 0;
          if (lowRun >= RESIGN_RUN) return finish({ herResigned: true });
        }
        likeYou(decide(game, best), (cell) => {
          if (g === gen) commit(cell, herDoubtCell(cell, ms));
        });
      }, wait);
      cancelWait = () => clearTimeout(timer);
    };
    if (rung && level === "adaptive") {
      applySwitch();
      const k = game.moves.length;
      let dead = false;
      cancelSearch = () => (dead = true);
      whenAnalyzed(k, (raw) => {
        if (dead || g !== gen || game.moves.length !== k) return;
        const r = findRung("go", gameRung) ?? rung;
        // 梯子的 persona 各棋种自己认（围棋的是 go-engine 的 Persona）
        const { level: lv, persona } = /** @type {{ level: any, persona: any }} */ (rungSearch(r));
        const safe = raw && !raw.over && toPct(raw.winrate) >= SAFE_PCT ? raw.top.filter((t) => toPct(t.winrate) >= SAFE_PCT).map((t) => t.cell) : undefined;
        cancelSearch = runSliced(new Search(game, { ...searchSpec(lv, persona, game.size), persona, memory: persona ? rungMemory : undefined, safe }), onBest);
      });
    } else if (rung) {
      const { level: lv, persona } = /** @type {{ level: any, persona: any }} */ (rungSearch(rung));
      cancelSearch = runSliced(new Search(game, { ...searchSpec(lv, persona, game.size), persona, memory: persona ? rungMemory : undefined }), onBest);
    } else {
      const spec = LEVELS[level][game.size];
      cancelSearch = runSliced(new Search(game, { ...spec, pick: level === "easy" ? "soft" : "best", extend: level === "hard" }), onBest);
    }
    thinking = () => {
      cancelSearch();
      cancelWait?.();
    };
    ctx.render();
  }

  function stopThinking() {
    if (thinking) thinking();
    thinking = null;
  }
  function stopCounting() {
    if (counting) counting();
    counting = null;
  }

  // ── 点目（§1.4）─────────────────────────────

  function enterScoring() {
    stopThinking();
    phase = "counting";
    pending = null;
    const g = gen;
    counting = runSliced(new DeadStones(game), (best) => {
      counting = null;
      if (g !== gen) return;
      herDead = new Set(best.dead);
      dead = new Set(best.dead);
      disputed = false;
      phase = "score";
      send({ type: "go-score", phase: "start", dead: best.dead.length });
      ctx.render();
    });
    ctx.render();
  }

  /** 点目时点了一颗子：那一块（和同一片里的同色子）死、活切换。 */
  function toggleDead(cell) {
    const grp = deadGroupOf(game, cell);
    if (!grp.length) return;
    const allDead = grp.every((c) => dead.has(c));
    for (const c of grp) allDead ? dead.delete(c) : dead.add(c);
    const same = dead.size === herDead.size && [...dead].every((c) => herDead.has(c));
    if (!same && !disputed) {
      disputed = true;
      send({ type: "go-score", phase: "dispute" });
    }
    if (same) disputed = false;
    ctx.render();
  }

  function herWay() {
    dead = new Set(herDead);
    disputed = false;
    ctx.render();
  }

  /** 不同意死活：回到下棋，谁也不扣，下到双方又停一手。 */
  function resume() {
    if (phase !== "score" && phase !== "counting") return;
    stopCounting();
    gen++;
    phase = "play";
    game.over = false;
    game.passes = 0;
    dead = new Set();
    disputed = false;
    send({ type: "go-score", phase: "resume" });
    if (game.turn === herColor) herMove();
    ctx.render();
  }

  function agree() {
    if (phase !== "score" || disputed) return;
    finish({});
  }

  function finish({ herResigned = false, youResigned = false, timeout = false, agreed = false }) {
    stopThinking();
    clock.stop();
    stopCounting();
    stopAnalysis();
    slip = null;
    hints = [];
    const s = game.score([...dead]);
    let res;
    if (youResigned) res = "her";
    else if (herResigned) res = "you";
    else if (agreed) res = "draw";
    else res = s.winner === 0 ? "draw" : s.winner === herColor ? "her" : "you";
    resigned = youResigned || herResigned;
    // 求和和了：不数子
    const counted = !resigned && !agreed;
    result = { result: res, margin: counted ? s.margin : null, herResigned, youResigned, agreed, timeout };
    phase = "over";
    game.over = true;
    send({
      type: "game-end",
      game: "go",
      level: leftGuide?.level ?? level,
      mode: leftGuide ? "guide" : mode,
      ...(leftGuide ? { guideOff: true } : {}),
      result: res,
      resigned: youResigned,
      herResigned,
      moves: game.moves.length,
      yourMoves: game.moves.filter((m) => m.color === youColor() && m.cell >= 0).length,
      undos: undosUsed,
      herColor: herColor === BLACK ? "black" : "white",
      size: game.size,
      handicap: game.handicap,
      margin: counted ? s.margin : null,
      dead: counted ? [...dead].sort((a, b) => a - b) : [],
      ...(agreed ? { agreed: true } : {}),
      ...(mimicUsed ? { mimic: mimicUsed } : {}),
      ...(timeout ? { timeout: true } : {}),
    });
    ctx.render();
  }

  /** 限时：你这一手超时（算认输）。 */
  function timeUp() {
    if (!started || phase !== "play" || game.over || game.turn !== youColor()) return;
    finish({ youResigned: true, timeout: true });
  }

  /** 限时的钟（main.js 每次 render 叫）：轮到你走表，别的时候停（点目时也停）。 */
  const syncClock = play.syncClock;

  /** 棋风学你（docs/board-games/bond.md §3.3）：对弈里照比例（镜子局每一手）等这个局面的分析，在差不多好的几点里挑像你的。 */
  function likeYou(engine, done) {
    if (mode !== "play" || leftGuide || primer || engine < 0) return done(engine);
    const k = game.moves.length;
    const g0 = gen;
    let dead_ = false;
    thinking = () => (dead_ = true);
    whenAnalyzed(k, (raw) => {
      if (dead_ || g0 !== gen || game.moves.length !== k || game.over) return;
      thinking = null;
      const top = raw && !raw.over ? raw.top : [];
      const most = Math.max(1, ...top.map((t) => t.visits));
      const cells = game.cells;
      const nth = game.moves.filter((m) => m.color === herColor && m.cell >= 0).length;
      // 访问太少的胜率不准：只看访问数到最多那一点十分之一的
      const cands = top.filter((t) => t.visits >= most / 10 && t.cell >= 0).map((t) => ({ move: t.cell, score: t.winrate }));
      // 性子：先性子，没换再看学你（同一手只换一次）
      if (temperLive() && raw && !raw.over) {
        const g0s = startOf(game);
        const moverAt = [];
        for (let j = 0; j <= k; j++) {
          moverAt.push(g0s.turn);
          if (j < k) g0s.play(game.moves[j].cell);
        }
        const pcts = [];
        for (let j = Math.max(0, k - 4); j <= k; j++) {
          const r = an.raws[j];
          if (!r || r.over) {
            pcts.length = 0;
            continue;
          }
          pcts.push(toPct(r.winrate) * (moverAt[j] === herColor ? 1 : -1));
        }
        const idx = Math.max(0, GO.findIndex((r) => r.id === gameRung));
        const t = temperOf({ game: "go", nth, pcts, r: restraintOf("go", idx, GO.length), temperament: Q2.temper.temperament, base: Q2.temper.base }, temperSt);
        temperSt = t.state;
        const tp = temperPick("go", {
          mood: t.mood,
          s: t.s,
          state: temperSt,
          nth,
          cands,
          engine,
          featsOf: (c) => goSurface(game.board, c, herColor),
          decisive: (best) => best >= 0.95 || best <= 0.05,
        });
        if (tp.swapped) {
          temperSt = tp.state;
          return done(tp.move);
        }
      }
      const pick = mimicPick("go", {
        mirror: vars.mirror,
        cands,
        engine,
        featsOf: (c) => goFeatures(cells, game.size, herColor, c, nth),
        decisive: (best) => best >= 0.95 || best <= 0.05,
      });
      if (pick.mimic) mimicUsed++;
      done(pick.move);
    });
  }

  /** 认输（确认在页面那一层：上沿「认输」先弹一张小笺）。 */
  function resign() {
    if (!started || phase === "over") return;
    finish({ youResigned: true });
  }

  /**
   * 你求和（新局那张小笺上）：她照这盘的形势答（web/draw.js：她那边明显占优不接，均势、劣势接）。
   * 接了记和棋（不数子）；不接报给插件、她说一句，接着下。回她怎么答（没法求和回 null）。
   */
  function askDraw() {
    if (!started || phase !== "play" || game.over) return null;
    const t = trend();
    const answer = drawAnswer(t ? -t.score : null);
    send({ type: "draw", game: "go", answer });
    if (answer === "yes") finish({ agreed: true });
    else ctx.render();
    return answer;
  }

  function takeBack() {
    if (!started || phase !== "play" || game.over || paused) return;
    const left = undosLeft();
    if (left !== null && left <= 0) return;
    const back = thinking ? 1 : 2;
    if (game.moves.length < back + (herFirst() ? 1 : 0)) return;
    stopThinking();
    pending = null;
    for (let k = 0; k < back; k++) game.undo();
    undosUsed++;
    fade = null;
    lowRun = 0;
    slip = null;
    hints = [];
    // 悔棋以后重下的那一手记 undo（board-games/coaching.md §3.9）；悔掉的那几个局面的分析不要了
    if (mode === "guide") help.add("undo");
    an.cut(game.moves.length);
    schedule();
    send({ type: "undo", left: undosLeft(), turn: game.moves.length });
    ctx.render();
  }

  const canUndo = () =>
    started && phase === "play" && !game.over && !paused && game.moves.length >= (thinking ? 1 : 2) + (herFirst() ? 1 : 0) && (undosLeft() === null || /** @type {number} */ (undosLeft()) > 0);

  // ── 画 ─────────────────────────────

  const scoreNow = () => game.score([...dead]);

  function resultText() {
    if (!result) return "";
    if (result.youResigned) return `${result.timeout ? "香尽" : "认输"} · 负`;
    if (result.herResigned) return "她认输 · 胜";
    if (result.agreed) return "求和 · 和棋";
    if (result.result === "draw") return "和棋";
    const m = marginText(result.margin);
    return result.result === "her" ? `负 ${m}` : `胜 ${m}`;
  }

  function statusText() {
    if (!started) return { text: `围棋 ${ctx.prefs().goSize ?? 9} 路 · 点天元开局`, win: false };
    if (paused && ctx.pauseShown?.() !== false) return { text: "已暂停", win: false };
    if (phase === "over") return { text: resultText(), win: result?.result === "you" };
    if (phase === "counting") return { text: "双方都停了一手 · 她在数子……", win: false };
    if (phase === "score") return { text: "点目 · 点棋子改死活", win: false };
    // 「第 N 手」是正要下的这一手（同五子棋、象棋）
    const k = game.moves.length + 1;
    const last = game.moves.at(-1);
    // 第一格「第 N 手 · 你执白 · 谁走」（三种棋一样）
    const side = youColor() === BLACK ? "黑" : "白";
    if (thinking) return { ...turnLine({ count: k, side, what: "她在想……" }), win: false };
    if (last && last.cell === PASS && last.color === herColor) return { text: `她停了一手 · 你也停就点目`, win: false };
    if (game.turn === herColor && ctx.seatWaiting?.()) return { ...turnLine({ count: k, side, what: ctx.seatWaiting() }), win: false };
    return { ...turnLine({ count: k, side, what: "轮到你" }), win: false };
  }

  function modeLine() {
    const p = ctx.prefs();
    const n = started ? game.size : p.goSize ?? 9;
    const lv = started ? level : p.level;
    const hc = started ? game.handicap : Math.min(MAX_HANDICAP[n], Number(p.goHandicap) || 0);
    const giver = started ? (herColor === BLACK ? "you" : "her") : p.goGiver;
    // 上沿写玩法（难度）、路数、让子就够（窄的时候不挤掉手数）
    const md = started ? mode : p.mode === "guide" ? "guide" : "play";
    const lvShown = lv === "adaptive" && n !== 9 ? "normal" : lv;
    // 「棋逢对手」照五子棋、象棋写「对弈 · 棋逢对手」（wording.md）；不写这盘是哪一级
    if (started && branch) return `接着下 · 指点（不算成绩） · ${game.size} 路`;
    // 一律「玩法 · 难度」打头（以前手动档只写「认真 · 9 路」）
    // 指点（是对弈里的开关）：「对弈 · 认真 · 指点」
    const lvGuide = started ? (shownLevel ?? lvShown) : lvShown;
    const what = started && primer ? "启蒙第八课 · 指点" : play.levelLine({ guide: md === "guide", level: lvShown, guideLevel: lvGuide });
    // 「棋逢对手」只有 9 路，不用再写路数（窄窗口里上沿放不下）
    const v = started ? vars : variantsFor("go", p, { mode: md, handicap: hc >= 2 });
    const extra = phase === "over" ? "" : variantLine("go", v, { mode: md, handicap: hc >= 2 });
    if (lvShown === "adaptive" && md !== "guide" && !(started && primer) && hc < 2) return what + extra;
    return `${what} · ${n} 路${hc >= 2 ? ` · ${giver === "you" ? "你让她" : "她让你"} ${hc} 子` : ""}${extra}`;
  }

  const counting_ = () => phase === "score" || phase === "counting";
  /** 下沿三个按钮：点目时「接着下 · 新局」是围棋自己的，别的照壳（web/play/）。 */
  function renderActs(a1, a2, a3, setBtn) {
    if (branch) {
      const live = phase === "play";
      return play.branchActs(a1, a2, a3, setBtn, {
        undoLabel: counting_() ? "接着下" : "悔棋",
        undo: { on: phase !== "over", disabled: live && !canUndo() },
        hint: { on: live, disabled: !yourTurn() || !!slip },
        over: phase === "over",
      });
    }
    // 点目：出结果的那一下放在棋盘下面最前头（侧栏收着也找得到）；她判断不一样时换成「按她的算」
    if (counting_()) {
      setBtn(a1, disputed ? "按她的算" : "定胜负", { disabled: phase !== "score", primary: true });
      setBtn(a2, "接着下");
      setBtn(a3, "新局");
      return;
    }
    // 启蒙第八课那一盘下完：回课表（插件那边已经记学过）
    play.renderActs(a1, a2, a3, setBtn, {
      started,
      over: phase === "over",
      primer,
      moves: game.moves.length,
      undosLeft: undosLeft(),
      canUndo: canUndo(),
      guide: mode === "guide",
      canHint: yourTurn() && !slip,
    });
  }

  function act(k) {
    const acts = { takeBack, hint, resign, backToReview: () => ctx.backToReview?.() };
    if (branch) {
      if (k !== 3 && counting_()) {
        if (k === 1) resume();
        return null;
      }
      return play.branchAct(k, phase === "over", acts);
    }
    if (started && phase === "over" && k === 1) return primer ? null : "review";
    if (counting_()) {
      if (k === 1 && phase === "score") disputed ? herWay() : agree();
      if (k === 2) resume();
      return k === 3 ? "new" : null;
    }
    if (started && phase === "over" && primer && k === 3) {
      ctx.backToPrimer?.();
      return null;
    }
    return play.act(k, { started, over: false, primer, guide: mode === "guide" }, acts);
  }

  const seal = () => (!started || phase !== "over" ? "" : sealOf(result));

  function drawBoard() {
    if (!started) {
      // 还没开局：照设置摆一个空棋盘（让子的话把子摆上）
      const p = ctx.prefs();
      const n = GO_SIZES.includes(p.goSize) ? p.goSize : 9;
      const k = Math.min(MAX_HANDICAP[n], Number(p.goHandicap) || 0);
      if (game.size !== n || game.handicap !== (k >= 2 ? k : 0)) game = new Game({ size: n, handicap: k });
    }
    const showScore = phase === "score" || (phase === "over" && result && !result.youResigned && !result.herResigned && !result.agreed);
    const s = showScore ? scoreNow() : null;
    const ghostOk = yourTurn() && !slip && hover && !game.whyIllegal(hover[1] * game.size + hover[0]);
    // 拦下来的那一手：子先停成半透明
    const cells = game.cells;
    if (slip) cells[slip.cell] = youColor();
    view.draw({
      size: game.size,
      cells,
      hints: slip ? hints.filter((c) => c !== slip.cell) : hints,
      ghosts: slip ? [slip.cell] : [],
      moves: game.moves.length,
      last: game.moves.at(-1)?.cell ?? -1,
      captured: fade?.cells ?? [],
      fadeColor: fade?.color,
      capCount: fade ? game.captures[2 - fade.color] : null,
      ko: yourTurn() ? game.koCell : null,
      hover: ghostOk && !twoStep() ? hover : null,
      free: freeOk() ? freeAt : null,
      ghost: youColor(),
      // 呼吸悬停挂在哪：两步落子的第一下、鼠标、键盘光标；换一手的那一盘也播
      hand: yourTurn() && !slip && phase === "play" ? (pending ?? (hover ? (ghostOk && !twoStep() ? hover[1] * game.size + hover[0] : null) : cursor ? cursor[1] * game.size + cursor[0] : null)) : null,
      drop: lastDrop,
      good: lastGood,
      // 大错被拦：贴着出事那块的她的子、那块的气
      block: slip ? (slip.focus ??= { cell: slip.cell, ...goFocus(cells, game.size, slip.cell, youColor(), slip.errors) }) : null,
      cursor: yourTurn() || phase === "score" ? cursor : null,
      pending: yourTurn() ? pending : null,
      owner: s ? s.owner : null,
      dead: phase === "score" || showScore ? [...dead] : null,
    });
  }

  /** 侧边栏「对局」页顶上那一块：下棋时提子、贴目；点目时数子的结果、死子，「定胜负 · 按她的算 · 接着下」。 */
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
    const [bc, wc] = game.captures;
    const komi = game.handicap ? `贴 ${game.komi} 目、黑还 ${game.bonus} 目` : `贴 3¾ 子（${game.komi} 目）`;
    if (phase === "play" || phase === "counting") {
      // 形势（go.md §4.2）：一条胜率（黑白两段，中间一道朱线是一半）、一行谁好、一行引擎；从你那边看。13、19 路只给方向
      const t = trend();
      const tb = el("div", "go-trend");
      tb.setAttribute("role", "img");
      const trusted = !!WINRATE_TRUSTED[game.size];
      if (t) {
        const black = youColor() === BLACK ? (t.score + 100) / 2 : (100 - t.score) / 2;
        const words = t.score >= 60 ? "你占优" : t.score >= 20 ? "你稍优" : t.score > -20 ? "均势" : t.score > -60 ? "她稍优" : "她占优";
        const bar = el("div", "go-bar");
        const b = el("i", "b");
        b.style.width = `${Math.max(2, Math.min(98, trusted ? black : 50 + Math.sign(black - 50) * Math.min(30, Math.abs(black - 50))))}%`;
        bar.append(b, el("i", "w"), el("i", "mid"));
        tb.append(el("div", "go-head", "形势"), bar, el("div", "go-line", trusted ? words : `${words}（只看方向）`));
        tb.setAttribute("aria-label", `形势：${words}`);
      } else {
        tb.append(el("div", "go-head", "形势"), el("div", "go-line muted", "她在看……"));
        tb.setAttribute("aria-label", "形势：还在算");
      }
      // 引擎是谁在设置里写着；这里只在估得粗时说一句（以前一直写「自带引擎 · 粗估」）
      if (!trusted) tb.append(el("div", "go-line muted", `${game.size} 路的形势估得粗，只看方向`));
      box.append(tb);
      // 提子的数：被提的子飘进吃子那一方的数里，落进去一颗加一（web/feel-capture.js，data-cap-slot）
      const num = (color, v) => {
        const e = el("span", "go-capn", String(v));
        e.dataset.capSlot = `go-${color}`;
        return e;
      };
      const capLine = el("div", "go-line");
      const nb = num(BLACK, bc);
      const nw = num(WHITE, wc);
      capLine.append("提子 · 黑 ", nb, " · 白 ", nw, `　${komi}`);
      box.append(capLine);
      paintSlot(nb);
      paintSlot(nw);
      if (phase === "play") {
        const row = el("div", "go-acts");
        const b = el("button", "chip", "停一手");
        b.type = "button";
        b.title = "停一手（P）";
        b.disabled = !yourTurn();
        b.addEventListener("click", pass);
        row.append(b, el("span", "go-tip", "双方连着停一手就点目"));
        box.append(row);
      } else box.append(el("div", "go-line muted", "她在判死子……"));
      return;
    }
    const s = scoreNow();
    const fmt = (v) => (Number.isInteger(v) ? String(v) : v.toFixed(1).replace(/\.0$/, ""));
    // 子数写成分数：44¼
    const zi = (v) => `${Math.floor(v) || ""}${["", "¼", "½", "¾"][Math.round((v - Math.floor(v)) * 4)] ?? ""}` || "0";
    const head = el("div", "go-head", phase === "over" ? "终局 · 数子" : "点目 · 数子");
    const tbl = el("div", "go-score");
    const extra = game.handicap ? `贴 ${game.komi}、还 ${game.bonus}` : `贴 ${game.komi}`;
    tbl.append(
      el("span", "", "黑（子 + 地）"),
      el("b", "num", fmt(s.black)),
      el("span", "", `白（子 + 地 + ${extra}）`),
      el("b", "num", fmt(s.white)),
    );
    if (s.dame) tbl.append(el("span", "muted", "单官（各算一半）"), el("b", "num muted", String(s.dame)));
    box.append(head, tbl);
    box.append(el("div", "go-line muted", `黑要过 ${zi(s.need)} 子才赢`));
    const who = s.winner === 0 ? "和棋" : `${s.winner === herColor ? "负" : "胜"} ${marginText(s.margin)}`;
    box.append(el("div", "go-result", phase === "over" ? resultText() || who : who));
    if (phase === "score") {
      box.append(el("div", "go-line muted", dead.size ? `判死的子 ${dead.size} 颗（打 ×）。点棋子改死活。` : "没有死子。点棋子能把一块标成死的。"));
      const row = el("div", "go-acts");
      const ok = el("button", "chip ink", "定胜负");
      ok.type = "button";
      ok.disabled = disputed;
      ok.addEventListener("click", agree);
      row.append(ok);
      if (disputed) {
        const mine = el("button", "chip", "按她的算");
        mine.type = "button";
        mine.addEventListener("click", herWay);
        row.append(mine);
      }
      const back = el("button", "chip", "接着下");
      back.type = "button";
      back.addEventListener("click", resume);
      row.append(back);
      box.append(row);
      if (disputed) box.append(el("div", "go-line", "她的判断不一样：按她的算，或者接着下清楚。"));
    }
  }

  // ── 输入 ─────────────────────────────

  function pointer(x, y) {
    return view.cellAt(x, y);
  }

  function click(x, y) {
    const c = pointer(x, y);
    if (!c) return;
    if (phase === "score") return toggleDead(c[1] * game.size + c[0]);
    cursor = null;
    place(c[0], c[1]);
  }

  function move(x, y) {
    const c = pointer(x, y);
    if (String(c) === String(hover)) return false;
    hover = c;
    if (c) cursor = null;
    return true;
  }
  function leave() {
    hover = null;
  }

  const KEYS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  /** 棋盘上的键：方向键挪光标、回车下（点目时切换死活）、P 停一手、Esc 收回两步落子的第一下。回 true 是用掉了。 */
  function key(e) {
    const n = game.size;
    if (KEYS[e.key]) {
      e.preventDefault();
      const last = game.moves.at(-1);
      const mid = (n - 1) / 2;
      const from = cursor ?? hover ?? (last && last.cell >= 0 ? [last.cell % n, Math.floor(last.cell / n)] : [mid, mid]);
      const [dx, dy] = KEYS[e.key];
      cursor = [Math.max(0, Math.min(n - 1, from[0] + dx)), Math.max(0, Math.min(n - 1, from[1] + dy))];
      hover = null;
      return true;
    }
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (!cursor) {
        cursor = [(n - 1) / 2, (n - 1) / 2];
        return true;
      }
      const cell = cursor[1] * n + cursor[0];
      if (phase === "score") toggleDead(cell);
      else if (yourTurn() && !slip) {
        // 键盘一律一步：光标已经是「第一下」了
        const why = game.whyIllegal(cell);
        if (why) ctx.say(ILLEGAL_TEXT[why]);
        else if (!guideTry(cell)) commit(cell);
      }
      return true;
    }
    if (e.key === "p" || e.key === "P") {
      if (e.ctrlKey || e.metaKey || e.altKey) return false;
      e.preventDefault();
      pass();
      return true;
    }
    if (e.key === "Escape" && slip) {
      slipBack();
      return true;
    }
    if (e.key === "Escape" && pending !== null) {
      pending = null;
      return true;
    }
    if ((e.key === "h" || e.key === "H") && mode === "guide" && !e.ctrlKey && !e.metaKey && !e.altKey) {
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
    if (counting) {
      stopCounting();
      phase = "counting";
    }
  }
  function resume_() {
    paused = false;
    if (!started) return;
    if (phase === "counting" && !counting) enterScoring();
    else if (phase === "play" && !game.over && game.turn === herColor && !thinking) herMove();
    else schedule();
  }

  /** 看以前的一局（对局记录）：从头摆一遍，画终局（点过目的画地和死子）。 */
  function drawRecord(rec) {
    const n = GO_SIZES.includes(rec.meta.size) ? rec.meta.size : 9;
    const g = new Game({ size: n, handicap: rec.meta.handicap ?? 0, ...(typeof rec.meta.komi === "number" ? { komi: rec.meta.komi } : {}) });
    const numbers = new Array(n * n).fill(0);
    rec.moves.forEach((m, k) => {
      if (g.play(m.cell) && m.cell >= 0) numbers[m.cell] = k + 1;
    });
    const deadList = Array.isArray(rec.meta.dead) ? rec.meta.dead : [];
    const scored = rec.meta.result && !rec.meta.resigned && !rec.meta.herResigned && typeof rec.meta.margin === "number";
    view.draw({
      size: n,
      cells: g.cells,
      moves: -1,
      last: rec.moves.at(-1)?.cell ?? -1,
      owner: scored ? g.score(deadList).owner : null,
      dead: scored ? deadList : null,
      numbers: n <= 13 ? numbers : null,
    });
  }

  /**
   * 复盘时画棋盘（G4）：从开局摆到第 at 手；line（pv）：从这个局面接着摆出来（半透明的子、石青虚线圈、右上角小号）；
   * own：形势图（每点归属，黑为正；那个局面的分析算完了才有）；numbers：子上标手数（9、13 路）。
   */
  /**
   * step：一手一手摆（复盘「该下的」）时摆到第几手，0 是一次摆完（半透明的旧画法）。
   * walk：复盘又走了一次（{ seq, dir }，web/review/index.js 的 setAt），棋盘照它播一手的落定 / 淡掉。
   * @param {{ size: number, handicap?: number, komi?: number, moves: number[], at: number, line?: number[] | null, step?: number, own?: any, numbers?: boolean, good?: boolean, walk?: { seq: number, dir: number } | null }} o
   */
  function drawReview({ size, handicap = 0, komi, moves, at, line = null, step = 0, own = null, numbers = false, good = false, walk = null }) {
    const g = new Game({ size, handicap, ...(typeof komi === "number" ? { komi } : {}) });
    const nums = numbers ? new Array(size * size).fill(0) : null;
    for (const c of moves.slice(0, at)) {
      if (!g.play(c)) break;
      if (nums && c >= 0) nums[c] = g.moves.length;
    }
    // 被提掉的子不标手数
    const cells = g.cells;
    if (nums) for (let i = 0; i < nums.length; i++) if (!cells[i]) nums[i] = 0;
    let ghostCells = null;
    let labels = [];
    if (line?.length && step > 0) {
      // 摆到第 step 手，盘面照规则算；号写在子中间（web/marks.js 的 drawLineStep）
      const r = goLineStep(g, line, step);
      ghostCells = r.cells;
      labels = r.labels.map((l) => ({ ...l, total: line.length }));
    } else if (line?.length) {
      const r = goLineGhosts(g, line);
      ghostCells = r.cells;
      labels = r.labels;
    }
    view.draw({
      size,
      cells: ghostCells ?? cells,
      moves: -1,
      last: line?.length ? -1 : (g.moves.at(-1)?.cell ?? -1),
      // 该下的：半透明的子 + 石青虚线圈 + 右上角小号，和五子棋、象棋一个画法（web/marks.js）
      should: labels,
      own,
      numbers: line?.length ? null : nums,
      // 复盘里这一手标着好棋：静态的圆相 + 字
      goodMark: good && !line?.length ? (g.moves.at(-1)?.cell ?? -1) : -1,
      walk: line?.length ? null : walk,
    });
  }

  /** 这一局（刚下完的）给复盘的数：路数、让子、贴目、着法、你执什么、结果、每个局面的分析、每一手的分（局势分、9 路的损失）。 */
  /**
   * 下着的这一局到现在每一手的局势分（侧边栏「复盘」下着时那一笔「势」）：同 reviewSource 的算法，
   * 回 [{ by, score, diff }]；按手数和最后一个分析缓存（每次画侧边栏都会问）。
   */
  let trendMemo = null;
  function trend() {
    if (!started || phase === "over" || !game.moves.length) return null;
    const n = game.moves.length;
    if (trendMemo && trendMemo.n === n && trendMemo.raw === an.raws[n]) return trendMemo.out;
    const you = youColor();
    const g = startOf(game);
    const out = [];
    for (let k = 0; k < n; k++) {
      const mover = g.turn;
      const cell = game.moves[k].cell;
      const before = an.raws[k];
      const after = an.raws[k + 1] ?? null;
      const by = mover === you ? "you" : "her";
      if (before && after) {
        const p = buildPly({ game: { size: game.size, turn: mover }, cell, by, turn: k + 1, before, after, you, tactic: { captured: 0, errors: [], good: [] } });
        out.push({ by, score: p.score, diff: p.by === "you" && !p.rough ? p.loss : null });
      } else out.push({ by, score: null, diff: null });
      g.play(cell);
    }
    trendMemo = { n, raw: an.raws[n], out };
    return out;
  }

  function reviewSource() {
    if (!started || phase !== "over") return null;
    const n = game.moves.length;
    const you = youColor();
    const g = startOf(game);
    const stored = [];
    for (let k = 0; k < n; k++) {
      const mover = g.turn;
      const cell = game.moves[k].cell;
      // 分只看两个 raw（和插件记进对局记录的一样：buildPly 的 score、9 路你那一手的 loss）；战术这里不用
      const before = an.raws[k];
      const after = k + 1 === n ? null : an.raws[k + 1];
      if (before && (after || k + 1 === n)) {
        const p = buildPly({ game: { size: game.size, turn: mover }, cell, by: mover === you ? "you" : "her", turn: k + 1, before, after: after ?? null, you, tactic: { captured: 0, errors: [], good: [] } });
        stored.push({ score: p.score, diff: p.by === "you" && !p.rough ? p.loss : null });
      } else stored.push({ score: null, diff: null });
      g.play(cell);
    }
    return {
      size: game.size,
      handicap: game.handicap,
      komi: game.komi,
      moves: game.moves.map((m) => m.cell),
      you,
      meta: {
        mode: leftGuide ? "guide" : mode,
        level: leftGuide?.level ?? level,
        result: result?.result ?? null,
        resigned: !!result?.youResigned,
        herResigned: !!result?.herResigned,
        margin: result?.margin ?? null,
      },
      raws: an.raws.slice(0, n + 1),
      stored,
    };
  }

  /** 给截图、测试摆一个局面：按顺序下这些手（格子号，−1 停一手），停在那里（她不接着下）。 */
  function setup(moves, opts = {}) {
    // 分先时摆完要轮到你（她不接着下）：开局之前就定好执色，开局那一行写的和后面一致；让子局照「谁让谁」
    const toMove = moves.length % 2 === 0 ? BLACK : WHITE;
    start("page", { herColor: toMove === BLACK ? WHITE : BLACK });
    stopThinking();
    gen++;
    for (const c of moves) {
      game.play(c);
      const mv = /** @type {any} */ (game.moves.at(-1));
      send({ type: "go-move", turn: game.moves.length, cell: c, by: mv.color === youColor() ? "you" : "her", captured: mv.captured.length, ko: false });
    }
    if (opts.score) {
      game.over = true;
      enterScoring();
    } else schedule();
    ctx.render();
  }

  /** 黑、白各提了几颗（桌上棋罐旁边那个数）。 */
  const caps = () => [...game.captures];
  /** 这时候能不能拿着子跟着光标（轮到你、没在两步落子 / 小笺 / 键盘光标里）。 */
  function freeOk() {
    return !!freeAt && yourTurn() && !slip && phase === "play" && (pending === null || pending === undefined) && !cursor && !twoStep();
  }

  return {
    caps,
    start,
    /** 子一直拿在手上：main.js 给光标在画布上的位置（null：不在桌面上），下不了的地方子跟着它。 */
    float(p) {
      freeAt = p;
      view.float(freeOk() ? p : null);
    },
    get started() {
      return started;
    },
    get over() {
      return started && phase === "over";
    },
    get thinking() {
      return !!thinking || !!counting;
    },
    /** 性子：这一局带不带（开局时定）、她现在的情绪；不带是 null（神色小印照旧）。 */
    get temper() {
      return started && temperLive() ? temperSt.mood : null;
    },
    get moves() {
      return game.moves.length;
    },
    yourTurn,
    statusText,
    modeLine,
    renderActs,
    act,
    /** 棋桌边的「停一手」纸签（main.js 的 act4）：下着时才有；不是你走时灰着。null 是不出。 */
    passSlip: () => (started && phase === "play" && !branch ? { disabled: !yourTurn() } : null),
    canLeaveGuide,
    leaveGuide,
    pass,
    seal,
    drawBoard,
    renderPanel,
    click,
    move,
    leave,
    key,
    takeBack,
    hint,
    /** 新局那张小笺：正下着要先了结——认输、求和。 */
    resign,
    askDraw,
    slipGo,
    slipBack,
    slipWhy,
    /** 拦下来的那一手（main.js 摆「确定吗？」小笺）。 */
    slip: () => (slip ? { cell: slip.cell, why: slip.errors.map((e) => ERROR_TEXT[e.kind] ?? "").filter(Boolean)[0] ?? "" } : null),
    /** 截图、测试：她先别想（摆好局面再让她下指定的一手）；her(cell, doubt) 替她下这一手。 */
    hush: () => (stopThinking(), stopAnalysis()),
    /** 截图、页面测试：照真的那样结束这一局（认输，或者照现在的盘面数子），走 finish()。 */
    endForTest: (o) => (started && phase === "play" && !game.over ? finish(o) : undefined),
    her: (m, doubt = null) => {
      stopThinking();
      if (game.turn === herColor) commit(m, doubt);
    },
    step: () => view.step(),
    /** 效果层正拿在手上画的格子（页面测试看）。 */
    lifted: () => view.lifted(),
    pointOf: (c) => {
      const q = view.pointOf(c);
      return [q.x, q.y];
    },
    get mode() {
      return mode;
    },
    pause,
    resume: resume_,
    stop() {
      stopThinking();
      stopCounting();
      stopAnalysis();
      gen++;
    },
    /** 换走了这种棋（棋签，docs/board-games-ui.md U1）：停下、清掉上一局，回到「还没开局」（棋盘照设置摆空的）。 */
    idle() {
      stopThinking();
      stopCounting();
      stopAnalysis();
      clock.stop();
      gen++;
      started = false;
      phase = "play";
      slip = null;
      pending = null;
      hints = [];
      fade = null;
      game = new Game({ size: game.size, handicap: game.handicap });
    },
    /** 认输，不再问一次（下着棋时作废这一局用）。 */
    resignNow() {
      if (started && phase !== "over") finish({ youResigned: true });
    },
    /**
     * 封盘（docs/board-games-ui.md U2）：切到别的棋时这一局原样留着——她不再想（引擎的结果丢掉）、分析停、限时的表停。
     * unsealGame：切回来接着下（轮到她就接着想，表接着走）。
     */
    sealGame() {
      paused = true;
      gen++;
      stopThinking();
      stopCounting();
      stopAnalysis();
      clock.pause();
      if (phase === "counting") phase = "play";
    },
    unsealGame(stillPaused = false) {
      if (stillPaused) return;
      resume_();
    },
    /** 存下来的样子（关了窗、Cirra 重开以后摆回来）：只在一局下着的时候有。 */
    freeze() {
      if (!started || phase === "over" || branch || game.over) return null;
      return {
        size: game.size,
        handicap: game.handicap,
        komi: game.komi,
        moves: game.moves.map((m) => m.cell),
        ...play.freezeCommon({ herColor, level, mode, primer, vars, lockUndo, gameRung, guideRung, undosUsed, intercepts, mimicUsed, lowRun, leftGuide }),
        youFirstNext,
      };
    },
    /** 照 freeze() 摆回来（不报给插件）：摆好了是封着的，unsealGame 才接着下。 */
    thaw(s) {
      stopThinking();
      stopCounting();
      resetAnalysis();
      gen++;
      game = new Game({ size: GO_SIZES.includes(s.size) ? s.size : 9, handicap: Number(s.handicap) || 0, ...(typeof s.komi === "number" ? { komi: s.komi } : {}) });
      for (const c of Array.isArray(s.moves) ? s.moves : []) if (!game.play(c)) break;
      herColor = s.herColor === BLACK ? BLACK : WHITE;
      mode = s.mode === "guide" ? "guide" : "play";
      branch = false;
      // 难度、梯子、花样、悔了几次、钟（web/play/ 的 thawCommon）
      ({ level, primer, vars, lockUndo, gameRung, guideRung, rungMemory, undosUsed, intercepts, mimicUsed, lowRun, leftGuide } = play.thawCommon(s, { fallback: EASY_RUNG }));
      rungSwitch = null;
      if (typeof s.youFirstNext === "boolean") youFirstNext = s.youFirstNext;
      started = true;
      resigned = false;
      phase = "play";
      hints = [];
      slip = null;
      help = new Set();
      hover = cursor = pending = null;
      dead = new Set();
      herDead = new Set();
      disputed = false;
      result = null;
      fade = null;
      // 摆回来的几手早就报过插件了：不再报「这一手」的分析
      an.seen(game.moves.length);
      paused = true;
    },
    resize: (px) => view.resize(px),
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
    /** 换到别的棋：棋盘上的动画停下（画布共用）。 */
    halt: () => view.stop(),
    refreshColors: () => view.refreshColors(),
    /** 预热这种棋的盘面、子的小图（换过来之前闲着时；画在看不见的 ctx 上）。 */
    warm: (ctx, side) => view.warm(ctx, side),
    drawRecord,
    drawReview,
    reviewSource,
    trend,
    get branch() {
      return branch;
    },
    syncClock,
    timeUp,
    setup,
    /** 正下着、还没下完（换棋要等下一局）。默认要你下过一手（停一手也算）：她先下的那一手不算，另开一局不算认负；any：她下过也算。 */
    inProgress: (any = false) => started && phase !== "over" && (any ? game.moves.length > 0 : game.moves.some((m) => m.color === youColor())),
    /** 你自己下了几手（停一手也算）：开局几手以内另开一局不算认负。 */
    ownMoves: () => game.moves.filter((m) => m.color === youColor()).length,
    /** 你执哪一色（桌上你那只罐放右下角）。 */
    youColor,
    /** 插件说试探局要换一级（rung-switch）。 */
    switchRung(rung) {
      if (started && phase === "play" && !game.over && level === "adaptive" && findRung("go", rung)) rungSwitch = { rung, at: game.moves.length };
    },
    snapshot: () => ({
      size: game.size,
      handicap: game.handicap,
      cells: Array.from(game.cells),
      moves: game.moves.length,
      over: game.over,
      phase,
      you: youColor(),
      her: herColor,
      thinking: !!thinking,
      counting: !!counting,
      level,
      rung: gameRung,
      guideRung,
      dead: [...dead],
      herDead: [...herDead],
      disputed,
      result,
      step: view.step(),
      twoStep: twoStep(),
      pending,
      captures: game.captures,
      mode,
      primer,
      hints: [...hints],
      slip: slip ? { cell: coordName(slip.cell, game.size), errors: slip.errors.map((e) => e.kind) } : null,
      intercepts,
      help: [...help],
      trend: trend(),
      analyzed: an.raws.filter(Boolean).length,
    }),
  };
}
