// @ts-check
// 截图脚本、页面测试、调试页用的 window.__boardGames…：摆局面、替她下、结束一局、读现在的样子、复盘停到哪一手、共用场景库。
// main.js 在页面准备好以后叫 installTestHooks() 挂上去（名字和行为照旧，测试靠它们）。从 main.js 拆出来的（S、H 见 web/page-state.js）。

import { H, S } from "./page-state.js";
import { handsNow } from "./feel-hand.js";
import { gomokuBest, pinMood } from "./menu/pages.js";
import { goLineAt, lineStep, shownLine } from "./review/page.js";
import { goGameAt } from "./go-review.js";
import { BLACK as GO_BLACK, WHITE as GO_WHITE, coordName as goCoord } from "./go-rules.js";
import { lineStepAt, lineText, positionAt as xqPos } from "./xiangqi-review.js";
import { setAt } from "./review/index.js";
import { retryOf, retryPick, retryTry } from "./review/retry.js";
import { contestSettle } from "./review/contest.js";
import { setFreeMoves } from "./menu/sheet.js";
import { hazeLog } from "./feel-haze.js";
import { boardReach } from "./board-edge.js";

/** id 写死在 index.html 里的元素，一定在。 @param {string} id */
const $ = (id) => /** @type {HTMLElement} */ (document.getElementById(id));
function setupBoard(moves, opts) {
  if (opts.game === "xiangqi") {
    S.prefs = {
      ...S.prefs,
      game: "xiangqi",
      // 摆局面（截图、测试）：side 照以前写 red / black，换成执子；没给的不随机，当你执红
      sides: { ...(S.prefs.sides ?? {}), xiangqi: opts.side === "black" ? "second" : "first" },
      xqHandicap: opts.handicap ?? "none",
      ...(opts.giver ? { xqGiver: opts.giver } : {}),
      ...(opts.mode ? { mode: opts.mode } : {}),
      ...(opts.level ? { level: opts.level } : {}),
    };
    H.startGame();
    H.xq.setup(moves, opts);
    return;
  }
  if (opts.game === "go") {
    S.prefs = { ...S.prefs, game: "go", ...(opts.size ? { goSize: opts.size } : {}), goHandicap: opts.handicap ?? 0, ...(opts.giver ? { goGiver: opts.giver } : {}), ...(opts.mode ? { mode: opts.mode } : {}) };
    // 摆局面不随机：分先时 go.setup 自己定谁执什么（opts.herColor），先当你执黑开这一盘
    S.prefs.sides = { ...(S.prefs.sides ?? {}), go: "first" };
    H.startGame();
    H.go.setup(moves, opts);
    return;
  }
  if (opts.mode) S.prefs.mode = opts.mode;
  // 调试页从象棋、围棋跳到五子棋的场景：也换到五子棋
  if (opts.game === "gomoku") S.prefs.game = "gomoku";
  // 摆完轮到你（截图、测试摆的局面不该停在「她在想」被跳过的样子）；摆完已经分出胜负的局用 opts.you 指定你执什么
  H.gm.nextFirst(opts.you ? opts.you === "black" : moves.length % 2 === 0);
  H.startGame();
  H.gm.setup(moves);
  H.render();
}
function goBoardOf(rv) {
  const line = rv.show === "line" ? goLineAt(rv) : null;
  const g = goGameAt(rv, rv.moves, line ? rv.at - 1 : rv.at);
  const cells = Array.from(g.cells);
  const shown = [];
  // 一手一手摆：只算摆到的那几手
  if (line) for (const c of (shownLine(rv) ?? []).slice(0, lineStep(rv))) if (g.play(c)) shown.push(goCoord(c, rv.size));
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
  const line = rv.show === "mate" && rv.mate ? { at: rv.mate.from, moves: rv.moves.slice(rv.mate.from) } : rv.show === "line" && ply?.line?.length ? { at: rv.at - 1, moves: (shownLine(rv) ?? []).slice(0, lineStep(rv)) } : null;
  const at = line ? line.at : rv.at;
  const pos = xqPos(rv.fen, rv.moves, at);
  const words = line ? lineText(pos, line.moves) : [];
  for (const m of line?.moves ?? []) pos.make(m);
  // 一步步摆「该走的」时盘上的号（同 xiangqi-play.js 的 drawReview）：[{ n, cur, gone }]
  const stepped = rv.show === "line" && line ? lineStepAt(xqPos(rv.fen, rv.moves, rv.at - 1), shownLine(rv) ?? [], lineStep(rv)).marks.map((m) => ({ n: m.n, cur: m.cur, gone: m.gone })) : [];
  return { at: rv.at, last: rv.at ? `第 ${rv.at} 步 ${rv.texts[rv.at - 1]}` : null, fen: pos.fen(), shown: words, marks: stepped };
}
// 共用场景库（web/debug-scenes.js）：摆一个场景（act 为真时接着走那一步、或结束这一局）；回那一行字、该谁走。
// 调试窗口、截图脚本、页面测试用。场景库只在叫到时才加载
let scenesMod = null;
const loadScenes = () => (scenesMod ??= import("./debug-scenes.js"));
/** @returns {import("./debug-scenes.js").SceneApi} */
export const sceneApi = () => ({
  setup: (m, o) => window.__boardGamesSetup(m, o),
  hush: () => window.__boardGamesHush(),
  xqTry: (a, b) => window.__boardGamesXqTry(a, b),
  goTry: (c) => window.__boardGamesGo.try(c),
  tryCell: (c) => window.__boardGamesTry(c),
  her: (m, o) => window.__boardGamesHer(m, null, o),
  end: (o) => window.__boardGamesEnd(o),
});

/** 把测试钩子挂到 window 上（main.js 在页面准备好以后叫一次）。 */
export function installTestHooks() {
  // 给截图摆一个局面：按顺序下这些手（格子号），停在那里（她不接着下）。只在页面里，sidecar 碰不到。
  window.__boardGamesSetup = (moves, opts = {}) => {
    S.riteQuiet++;
    try {
      return setupBoard(moves, opts);
    } finally {
      S.riteQuiet--;
    }
  };
  // 拿起和落下的截图、页面测试：格子在棋盘画布上的位置（CSS 像素，[x, y]）；她先别想；替她下一手（doubt：犹豫时先悬在哪一点）
  // 子一直拿在手上的页面测试：挂着的悬停子在哪、是不是「下不了」的样子
  window.__boardGamesHands = handsNow;
  // 神色印盖一下的页面测试、录动画：神色定成 ch（null 照局面算），重画
  window.__boardGamesMood = (ch) => {
    pinMood(ch ? { ch, say: ch } : null);
    H.render();
  };
  // 随机先手的页面测试：换成定的（fn 回 0–1；不给就回到 Math.random）
  window.__boardGamesRng = (fn) => {
    S.rng = typeof fn === "function" ? fn : Math.random;
  };
  window.__boardGamesPointOf = (i) => H.playNow().pointOf(i);
  window.__boardGamesHush = () => {
    H.gmNow().hush();
    H.goNow().hush();
    H.xqNow().hush();
  };
  // 五子棋的 her 自己重画（落子以后）；围棋、象棋这里画
  window.__boardGamesHer = (cell, doubt = null, o = {}) => (H.playNow().her(cell, doubt, o), S.kind !== "gomoku" && H.render());
  // 终局大字的截图、页面测试：照真的那样结束正在下的这一局。五子棋只有认输（{ youResigned: true }）；
  // 象棋 { youResigned | herResigned | agreed }；围棋 { youResigned | herResigned }，什么都不给就照现在的盘面数子
  window.__boardGamesEnd = (o = {}) => H.playNow().endForTest(o);
  // 给截图摆「确定吗？」：你想下 cell（指导），等算完
  // 页面测试：效果层正拿在手上画的格子（局面变了不能还拿着已经不在那儿的子）
  window.__boardGamesLifted = () => H.playNow().lifted();
  window.__boardGamesTry = (cell) => H.gmNow().try(cell);
  // 页面测试：开局几手以内另开一局不算认负的门槛（测「下着时认负另开」的调成 0，下一手就算下着）
  window.__boardGamesFreeMoves = (n) => setFreeMoves(n);
  // 象棋：你走 from → to（和点棋盘一样经过规则、指导的拦）
  window.__boardGamesXqTry = (from, to) => {
    H.xqNow().click(...H.xqNow().pointOf(from));
    H.xqNow().click(...H.xqNow().pointOf(to));
    H.render();
  };
  // 页面测试、截图：象棋这一格上那颗子的木纹角度（材质；碎子用的是同一个值）
  window.__boardGamesXqGrain = (s) => H.xqNow().grainAt(s);
  window.__boardGamesWhy = () => H.gmNow().slipWhy();
  // 页面测试：直接弹那张「确定吗」小笺（游历放弃这一关走的就是它，primerCtx.confirm）
  window.__boardGamesConfirm = (o) => H.primerCtx.confirm({ onYes: () => {}, ...o });
  // 围棋（截图、页面测试）：摆一盘（格子号，−1 停一手）、你想下哪一点（和点棋盘一样经过指点的拦）
  window.__boardGamesGo = {
    // opts.score：摆完直接进点目
    setup: (moves, extra = {}, opts = {}) => {
      S.prefs = { ...S.prefs, game: "go", ...extra };
      S.primerShown = false;
      H.setKind("go");
      H.go.setup(moves, opts);
      H.render();
    },
    try: (cell) => {
      H.go.click(...H.go.pointOf(cell));
      H.render();
    },
    snapshot: () => H.go.snapshot(),
  };
  // 启蒙（截图、页面测试）：开课表、开一课、点一格、走一步……；读现在的样子
  window.__boardGamesPrimer = {
    open: (lesson, game = "xiangqi") => {
      S.prefs = { ...S.prefs, game, mode: "primer" };
      H.startGame();
      if (lesson !== undefined) H.pp().openLesson(lesson);
    },
    exam: (scope) => H.pp().openExam(scope),
    // 「残局」（截图用）：进一道题；break 是休息提醒开的（只有五子棋）
    puzzle: (by = "page", game = "gomoku") => {
      S.prefs = { ...S.prefs, game, mode: "puzzle" };
      H.setKind(game);
      H.startGame(by);
    },
    // 五子棋、象棋「游历」（截图用）
    journey: (game = "gomoku") => {
      S.prefs = { ...S.prefs, game, mode: "journey" };
      H.setKind(game);
      H.startGame("page");
    },
    ask: (game = "xiangqi") => {
      S.prefs = { ...S.prefs, game };
      H.idleSwitch();
      H.setKind(game);
      H.askPrimer();
    },
    // 象棋那一套（老的截图脚本用的）
    ...H.xqp.test,
    // 现在这种棋的
    test: () => H.pp().test,
    snapshot: () => H.pp().snapshot(),
  };
  // 给截图、页面测试读现在的局面（只读的一份拷贝）
  window.__boardGames = () => ({
    kind: S.kind,
    // 封盘（U2）：哪几种棋封着、五子棋快棋的表还剩多少（毫秒，没开是 null）
    sealed: Object.keys(H.sealed).filter((k) => H.sealed[k]),
    clockLeft: H.gmNow().clockLeft,
    go: S.kind === "go" ? H.goNow().snapshot() : null,
    xiangqi: S.kind === "xiangqi" ? H.xq.snapshot() : null,
    // 五子棋那一盘（换一手时是换一手的那一盘）：cells、moves、over、winner、you、her、thinking、level、mode、analyzed、pending
    ...H.gmNow().snapshot(),
    feed: S.feed.length,
    slip: !$("slip").hidden,
    board: $("board").clientWidth,
    // 盘上边那一路的子往右最远到哪（画布坐标，左右对称）：测纸压不压子
    reach: boardReach($("board").clientWidth),
    review: S.review && {
      game: S.review.game ?? "gomoku",
      show: S.review.show ?? null,
      src: S.review.src,
      at: S.review.at,
      n: S.review.moves.length,
      analyzed: S.review.an.filter(Boolean).length,
      points: S.review.points?.map((p) => `${p.turn}${p.kind}`) ?? null,
      pending: S.review.pending?.turn ?? null,
      // 象棋：正停着的那一步以后她最好的那几步（局后分析的 pv；争一手的静帧拿它当罚你的线）
      lineNext: S.review.game === "xiangqi" ? (S.review.plies[S.review.at]?.lineNext ?? null) : null,
      contest: S.review.contest && { n: S.review.contest.n, at: Object.fromEntries(Object.entries(S.review.contest.at).map(([t, c]) => [t, c.state])) },
      // 再想一手：各手到哪一步、试过的几手对没对；正停着的那一手该下的（五子棋格子号、象棋 ICCS 整数）
      retry: S.review.retry && Object.fromEntries(Object.entries(S.review.retry).map(([t, r]) => [t, { state: r.state, tries: r.tries.map((x) => ({ move: x.move, found: x.found, loss: x.loss })) }])),
      // 走之前那个局面分析的候选（象棋 ICCS / 五子棋格子号，好的在前）：截图挑「不对的一手」用
      cands: S.review.at > 0 ? (S.review.game === "xiangqi" ? S.review.an[S.review.at - 1]?.best?.map((e) => e.move) : S.review.an[S.review.at - 1]?.ranked?.map((e) => e.i)) ?? null : null,
      // 一步步摆的那条线：摆到第几手、一共几手（没摆是 0 / 0）
      step: lineStep(S.review),
      steps: shownLine(S.review)?.length ?? 0,
      best: S.review.game === "xiangqi" ? (S.review.plies[S.review.at]?.line?.[0] ?? null) : S.review.game === "go" ? null : (gomokuBest(S.review)?.cell ?? null),
    },
    branch: S.branch && { from: S.branch.from, moves: H.gmNow().moves, over: H.gmNow().game.over },
    // 争一手亲手下：那一盘停没停、比完了没有；复盘里那一手的结果
    hand: S.branch?.hand ? { turn: S.branch.hand.turn, state: S.branch.hand.state, ...(H.alt().hand ?? {}) } : null,
    xqBranch: S.xqBranch && { from: S.branch?.from ?? null, ...S.xqBranch.snapshot() },
    // 象棋复盘：棋盘上摆的是哪个局面（第几步、FEN、最后一步的记谱；摆着 pv、杀法时是摆出来以后的样子）
    xqBoard: S.review?.game === "xiangqi" ? xqBoardOf(S.review) : null,
    goBranch: S.goBranch && { from: S.branch?.from ?? null, ...S.goBranch.snapshot() },
    // 围棋复盘：棋盘上摆的是哪个局面（第几手、最后一手、黑白各几子；摆着 pv 时摆出来的那几手；形势图开没开、算没算完）
    goBoard: S.review?.game === "go" ? goBoardOf(S.review) : null,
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
  window.__boardGamesDebugPanel = () => S.debugPanel;
  // 给截图：复盘停到第 k 手
  window.__boardGamesAt = (k) => setAt(k);
  // 截图、页面测试：争一手的深算直接给结果（{ overturned, line, plain }）
  // 截图、页面测试：亲手下马上停（res 给了就不深算，直接当比完了：{ ok, gap, reason, plain }）
  window.__boardGamesHand = (res = null) => {
    if (!S.branch?.hand) return;
    S.branch.hand.forced = res;
    H.alt().handStop?.();
  };
  // 截图、页面测试：再想一手在第 turn 手试一手（五子棋格子号、象棋 ICCS 整数；先停到那一手）
  // 页面测试：这一局的大错都不再想了（「再想」的签换成「争一手」；测争一手那一套时先跳过再想一手）
  window.__boardGamesRetrySkip = () => {
    if (!S.review) return;
    for (const p of S.review.points ?? []) {
      const r = retryOf(S.review, p.turn);
      if (r && r.state === "ask") (r.state = "gave"), (r.sel = null);
    }
    H.render();
  };
  window.__boardGamesRetry = (turn, move) => {
    if (!S.review) return;
    if (S.review.at !== turn) setAt(turn);
    retryTry(S.review, turn, move);
  };
  // 截图、页面测试：象棋再想一手点第 s 格（选子）
  window.__boardGamesRetryPick = (s) => S.review && retryPick(S.review, S.review.at, s);
  // 截图、页面测试：象棋正停着的那一步「该走的」直接给（ICCS 整数；复盘分析算出来的深浅随机器快慢变）
  window.__boardGamesLine = (line) => {
    const rv = S.review;
    if (rv?.game !== "xiangqi" || !rv.plies[rv.at]) return false;
    rv.plies[rv.at] = { ...rv.plies[rv.at], line };
    H.render();
    return true;
  };
  window.__boardGamesContest = (turn, res) => {
    if (!S.review) return;
    // 后台还在算的那一手不要了（给了结果就当算完）
    S.review.contest?.stop?.();
    if (S.review.contest) S.review.contest.stop = null;
    contestSettle(S.review, turn, res);
  };
  // 测试、截图看效果层（web/feel.js）：播一下、跳到最后、rAF 转着没有
  window.__boardGamesFeel = H.feel;
  // 画面的电影感（web/cine-look.js）、会自己动的东西停没停（web/ambient-idle.js）
  window.__boardGamesLook = H.look;
  window.__boardGamesIdle = H.idle;
  // 关键时刻的镜头（web/feel-cine.js）：压着没有（live）
  window.__boardGamesCine = H.cine;
  // 页面测试：象棋硝烟起过几次、上一次几片灰烬
  window.__boardGamesHaze = hazeLog;
  // 声音的页面测试：声音层（state() 看开没开、建没建 AudioContext、排了哪些声）
  window.__boardGamesSound = H.sound;
}
