// 游历（docs/board-games/journey-design.md §4、speech-ui-code.md §6、plan-done.md §9 R2）：五子棋玩法里的「游历」。照「残局」那一套挂进 main.js（alt() 是它），
// 棋盘那一块：地图、三选一、茶歇、棋摊、一关（题或者一盘）、这一趟完了；侧边栏「游历」页：这一趟（关主、带的卡、过了几关、用了多久）、
// 一关的条件、能用的卡、她的话、「放弃这一关」。一趟的状态在插件那边（src/journey.ts 存、核），这里画、下棋、把每一手报过去。
// 关了小窗再开：插件把整趟（含这一关下到哪的事件）推回来，这里照事件重放回到同一手（§4.7），她说一句「接着来」。
// 键盘：地图、三选一左右挑、回车定、Esc 都不要；一关里方向键 + 回车下子，U 悔一手、D 双子、F 预判、T 投石、J 解局（题里）。不做闲置动画。
// 换页、终局留着、计时上报、上沿、纸签和键盘的公共分发、暂停停下在共用壳 web/journey/view-shell.js。

import { el } from "./journey/ui.js";
import { createJourneyShell, herLands } from "./journey/view-shell.js";
import { createHand } from "./journey/hand.js";
import { GRADES, REVEAL_STEPS, WAYS } from "./journey/cards.js";
import { BOSSES, bossById, foresee, makeSearch, quickWin, trapMove } from "./journey/her.js";
import { JOURNEY_NODES, LevelGame, PUZZLE_TRIES, puzzleSolver, recheckGen, replayLevel, replayPuzzle, revealLine } from "./journey/level.js";
import { activeCards, gradeOf, isV2, levelRules } from "./journey/run.js";
import { ROCK } from "./journey/rules.js";
import { mainLine, nameOf } from "./solvers/gomoku.js";
import { SIZE } from "./gomoku-rules.js";
import { runSliced } from "./think.js";

const MIN_THINK_MS = 350;
/** 残局里你落下以后她至少隔这么久再落（她早算好了，只是等你那颗落定）。 */
const PUZZLE_REPLY_MS = 250;
const HURRY_AT = 10_000;

/**
 * @param {{ canvas: HTMLCanvasElement, listBox: HTMLElement, view: any, send(d: unknown): void, render(): void, reduced(): boolean, showPage?(): void }} ctx
 */
export function createGomokuJourney(ctx) {
  const view = ctx.view;
  /** 页面这边正在下的一关：{ key, kind: "puzzle" | "game", node, pz?, g?, p?, state: "check" | "ready" | "over", t0, base, clockLeft, ... }。 */
  let lv = null;
  let cursor = null;
  /** 鼠标在哪个交叉点（[x, y]）：拿着的子吸在这里。 */
  let hover = null;
  let stopThink = null;
  let marks = [];
  let ring = null;
  /**
   * 残局做错了那一下（错了只是一行字，不知道错在哪）：先把过程摆出来再回题面。
   * { cells（你那一手、她应的都在上面）, mine, her, line, why, used, total, forgiven, failed, at, step }；null 是没有。
   * step 是播到哪：0 你的子落下 → 1 朱笔划掉、她的子落下（有的话） → 2 出小笺。减少动效时直接到 2
   */
  let oops = null;
  let oopsT = 0;
  /** 你的子落定（落下约 0.4 秒）再划；她的子落定再出小笺；小笺出来以后停多久回题面（点一下直接回）。 */
  const OOPS_LAND = 420;
  /** 投石：按了按钮、等你点一个空格放石头。 */
  let tossing = false;
  /** 解局标的那几手（照现在的盘面算的，键是你这一次下过的几手 + 错了几次）：{ key, marks: [{ s, n, color }] }。 */
  let shown = null;
  /** 刚点了解局、插件还没回（回了以后读 run.level.reveal）。 */
  let pendingReveal = null;

  // 地图、三选一、茶歇、棋摊、侧边栏的共用块（web/journey/ui.js）和换页、上报这些（web/journey/view-shell.js）
  const sh = createJourneyShell(ctx, {
    game: "gomoku",
    title: "五子棋",
    homeRules: "游历里正好五个才算赢，长连不算（「长连也算」卡改回来）；平时不许悔棋。",
    bossNote: "关主是她：较真、捉弄……地图一开就看得到她是哪一种、带哪条规则。",
    boss: (id) => bossById(id),
    pin: "gomoku",
    view,
    // 发给插件的不带 game（插件那边没写 game 的就是五子棋）
    plainSend: true,
    lv: () => lv,
    clear: () => dropLevel(),
    loadLevel,
    levelAsk,
    busy: () => !!stopThink,
    halt,
    herTurn: () => herTurn(),
    hurryAt: HURRY_AT,
    clockOn: (l) => l.kind === "game" && l.spec.clockMs && l.g.yourTurn,
    ticks: (l) => l.kind === "game" && l.spec.clockMs,
    timeout: () => {
      lv.state = "over";
      sayIt("超时了。", "no");
      finish("lose", "超时");
    },
    levelBits,
    acts: renderActs,
    act,
    keys: (r, has) => ["方向键 + 回车 下子", lv.kind === "game" && has("undo") && "U 悔棋", lv.kind === "game" && has("double") && "D 双子", has("foresee") && "F 预判", lv.kind === "game" && has("toss") && "T 投石"],
    // 错了那一下摆着：点一下回题面（没过的那一下点了也不回）
    oopsClick: () => {
      if (!oops) return false;
      dropOops();
      ctx.render();
      return true;
    },
    oopsOpen: () => !!oops && !oops.failed,
    dropOops: () => dropOops(),
    tap: (x, y) => {
      // view.cellAt 回 [x, y]（或 null），choose 要格子的序号
      const c = view.cellAt(x, y);
      if (lv && (lv.state === "ready" || lv.state === "check")) choose(c ? c[1] * SIZE + c[0] : null);
    },
    boardKey,
    letters: { u: () => useUndo(), d: () => useDouble(), f: () => useForesee(), t: () => useToss(), j: () => useReveal() },
    beforeDraw: (r) => {
      if (!oops || lv?.kind !== "puzzle") renderOops();
      hand.render(handData(r));
    },
    draw,
    pageLevel,
    snap,
    onStop: () => hand.render(null),
  });
  const { sayIt, send, run, report, finish } = sh;
  // 卡签「手牌」：你的在下沿、关主的在上沿；卡起作用时探出来按印，成路时盘中按大印
  const hand = createHand({ game: "gomoku", reduced: () => ctx.reduced(), rerender: () => ctx.render(), use: (id) => id === "jieju" && useReveal() });

  function halt() {
    stopThink?.();
    stopThink = null;
    // 残局里她那一手还等着落（等你那颗落定）：停下时直接摆上
    lv?.pend?.land();
  }

  // ── 一关 ─────────────────────────────

  function dropLevel() {
    halt();
    lv = null;
    marks = [];
    ring = null;
    clearTimeout(oopsT);
    oops = null;
    tossing = false;
    shown = null;
    pendingReveal = null;
    hand.stop();
  }

  /** 摆一关：题先带卡再证（分片），一盘直接摆；有存的事件就照着重放（关了再开回到同一手）。 */
  function loadLevel(r, key) {
    sh.dropLevel();
    const spec = r.level.spec;
    lv = sh.newLevel(r, key, { clockLeft: spec.clockMs || 0 });
    if (spec.type === "puzzle") return checkPuzzle(r);
    const rules = levelRules(r);
    const back = replayLevel(spec, rules, r.level.log ?? []);
    lv.g = back.ok ? back.game : new LevelGame(spec, rules);
    // 这一关已经下过几手（关了再开、换到别的页再回来）：照事件摆回去，她说「接着来」
    sh.settle();
    lv.seen = seenOf(lv.g);
    if (!sh.resumed) openPress(r);
    // 开局有要你摆的（蓄势的子、石墙的石头）：先摆完，她等着
    if (!lv.g.over && lv.g.placing) askPlace();
    else if (!lv.g.over && lv.g.turn === lv.g.her) herTurn();
    ctx.render();
  }

  /** 题：候选按顺序在现在的规则下再证（§4.3），用第一道证得过的；存过的那道直接用。 */
  function checkPuzzle(r) {
    sh.checkPuzzle(r, {
      none: "这一档的题带着这些卡都证不出来……这一关算你过。",
      bad: "带卡证不过",
      // 证不过的下一道隔一拍再证
      retryLater: true,
      prove: (p, rules) => {
        const solver = puzzleSolver(p, rules, JOURNEY_NODES);
        return { gen: recheckGen(p, solver, rules), solver };
      },
      ready: (p, rules, solver, log) => {
        solver.nodeLimit = solver.nodes + 200_000;
        lv.p = p;
        lv.pz = replayPuzzle(p, rules, log, solver);
      },
    });
  }

  /** 这一关要你做什么（一句）。 */
  function levelAsk() {
    if (!lv) return "";
    const s = lv.spec;
    if (s.type === "puzzle") return lv.p ? `你执${lv.p.turn === "w" ? "白" : "黑"}，${lv.pz?.run.p.n ?? lv.p.n} 手内连五。` : "她在摆题……";
    const c = s.you === 1 ? "黑" : "白";
    // 成路「宽限」改了限手、要守的手数：照这一盘实际的数写
    const limit = lv.g?.limit ?? s.limit;
    const survive = lv.g?.survive ?? s.survive;
    if (s.boss) {
      const b = bossById(s.boss);
      // 关主带的路数：开局就说一句她带什么
      const way = s.herWay && WAYS[s.herWay] ? `她带${WAYS[s.herWay].name}：${(b?.hand ?? []).map((h) => h.note).join("，")}。` : "";
      return `关主「${b?.name}」：你执${c}，${limit} 手内连成五个。${way}`;
    }
    if (s.defend) return `她执黑先摆了两颗，你执白守住 ${survive} 手不输。`;
    if (s.odd === "renju") return `奇遇 · 连珠禁手局：你执黑受禁手，${limit} 手内连五。`;
    if (s.odd === "blind") return `奇遇 · 盲下：子下了 ${s.fade} 手以后看不见，${limit} 手内连五。`;
    return `你执${c}，${limit} 手内连成五个。`;
  }

  /** 等你摆的那一样（蓄势的子、石墙的石头、你挑的落石）：她说一句，能摆的星位标在盘上。 */
  function askPlace() {
    const p = lv?.g?.placing;
    if (!p) return;
    const left = lv.g.pend.filter((x) => x.from === p.from).length;
    const more = left > 1 ? `（还有 ${left} ${p.kind === "stone" ? "颗" : "块"}）` : "";
    marks = p.kind === "stone" ? lv.g.placeable(p) : [];
    tossing = false;
    if (p.from === "charge") sayIt(`蓄势：先把攒的子摆上，点一个星位${more}。`, "hint");
    else if (p.from === "wall") sayIt(`石墙：先摆石头，点一个空格${more}。`, "hint");
    else sayIt("落石：这一块落在哪你挑，点一个空格。", "hint");
  }

  // ── 一盘：她下 ─────────────────────────────

  function herTurn() {
    const g = lv?.g;
    if (!g || g.over || g.turn !== g.her || sh.paused || stopThink || g.placing) return;
    const key = lv.key;
    const t0 = performance.now();
    const rules = g.rules;
    const engine = lv.spec.engine ?? { rung: "G4" };
    const place = (m, trap = null) => {
      stopThink = herLands(t0, () => {
        stopThink = null;
        if (!lv || lv.key !== key || !g || g.over || g.turn !== g.her) return;
        const r = g.herPlay(m);
        if (!r.ok) {
          // 不该发生（她的候选都是合规则的）：随便下一个合规则的
          for (let i = 0; i < g.cells.length; i++) if (!g.whyNot(i, g.her)) return void (g.herPlay(i), after());
        }
        lv.trap = trap;
        lv.last = m;
        after();
        // 她这一手正好是第 10、20… 手，落石磨过：等你挑落点
        if (!g.over && g.placing) {
          askPlace();
          ctx.render();
        }
      }, MIN_THINK_MS);
    };
    const want = g.mirrorWant();
    if (want !== null) return place(want);
    if (engine.trap) {
      const t = trapMove(g.cells, g.her, rules, quickWin(undefined, 40));
      if (t) return place(t.move, t.trap);
    }
    const search = makeSearch(g.cells, g.her, engine, rules, {});
    stopThink = runSliced(search, (best) => {
      stopThink = null;
      if (!lv || lv.key !== key) return;
      place(best?.move ?? null);
    });
    ctx.render();
  }

  function after() {
    const g = lv.g;
    marks = [];
    lv.turnAt = performance.now();
    lv.clockLeft = lv.spec.clockMs || 0;
    lv.hurried = false;
    report();
    const line = watch();
    if (g.over) {
      lv.state = "over";
      sayIt(g.result === "win" ? `${g.why}。` : `${g.why}。`, g.result === "win" ? "ok" : "no");
      finish(g.result, g.why);
    } else if (line) sayIt(line, "plain");
    ctx.render();
    return line;
  }

  // ── 卡起作用：手牌按印、成路的大印、她说的那一句（写死的，不调模型） ─────────────────────────────

  /** 这一关到现在：落了几块石头、投石双子还剩几次、蓄势摆了几颗、先机用了没有。 */
  function seenOf(g) {
    return { rocks: g.rocks.length, toss: g.tossLeft, double: g.doubleLeft, placed: g.placed.length, edge: g.edgeLeft };
  }

  /** 关主登场正在播（关主那一关刚开）：成路的大印等它播完再按。 */
  const bossDelay = () => (lv?.spec.boss && !sh.resumed && !ctx.reduced() ? 1700 : 0);

  /** 这一关刚开（不是关了再开接着下的）：开局就起作用的卡按印，成路的石墙、宽限按大印。 */
  function openPress(r) {
    const g = lv.g;
    if (g.rules.first) hand.press("first");
    if (isV2(r) && g.rules.wall) hand.made("stone", r.cards, bossDelay());
    if (isV2(r) && g.rules.grace) hand.made("ban", r.cards, bossDelay());
    if (lv.spec.herWay === "lead") hand.press("先手", true);
    if (lv.spec.herWay === "stone" && g.rocks.some((x) => x.by === "herWall")) hand.press("石墙", true);
  }

  /** 和上一次数的比：哪张起作用了（手牌按印）。回她说的那一句（没有回 null）。 */
  function watch() {
    const g = lv?.g;
    if (!g || !lv.seen) return null;
    const was = lv.seen;
    const now = seenOf(g);
    lv.seen = now;
    let line = null;
    for (const rk of g.rocks.slice(was.rocks)) {
      if (rk.by === "her") {
        hand.press("落石", true);
        line = `第 ${rk.at} 手，这一块我挑：${nameOf(rk.cell)}。`;
      } else if (rk.by === "rocks") {
        hand.press("rocks");
        line = `第 ${rk.at} 手，落石——${nameOf(rk.cell)}。`;
      }
    }
    if (now.toss < was.toss) hand.press("toss");
    if (now.double < was.double) hand.press("double");
    if (now.placed > was.placed) hand.press("charge");
    if (now.edge < was.edge) hand.made("lead", run()?.cards ?? []);
    // 借石（第 4 步）：你连成的五个里借了石头
    if (g.over && g.result === "win" && g.rules.lend && g.line?.some((c) => g.cells[c] === ROCK)) hand.press("borrow");
    return line;
  }

  // ── 你下 ─────────────────────────────

  function choose(i) {
    if (i === null || i === undefined || !lv || lv.state !== "ready") return false;
    // 她那一手还没落：这一下不算
    if (lv.kind === "puzzle") return stopThink ? true : puzzleMove(i);
    const g = lv.g;
    if (stopThink) return false;
    // 等你摆的（开局的子、石头，你挑的落石）、投石：这一下点的是摆在哪
    if (g.placing || tossing) {
      const placing = !!g.placing;
      const r = placing ? g.place(i) : g.toss(i);
      if (!r.ok) {
        sayIt(`${r.why}。`, "plain");
        ctx.render();
        return true;
      }
      tossing = false;
      marks = [];
      lv.last = null;
      report();
      watch();
      if (g.placing) askPlace();
      else if (!placing) sayIt("石头放下了。接着下这一手。", "plain");
      else if (g.turn === g.her) herTurn();
      else sayIt(g.seq.length ? "放好了，接着下。" : `摆好了。${levelAsk()}`, "plain");
      ctx.render();
      return true;
    }
    if (!g.yourTurn) return false;
    const r = g.play(i);
    if (!r.ok) {
      sayIt(`${r.why}。`, "plain");
      ctx.render();
      return true;
    }
    if (lv.trap !== null && i === lv.trap) {
      lv.trapped = true;
      send({ type: "journey-moment", key: "trap" });
    }
    lv.trap = null;
    lv.last = i;
    ring = null;
    if (r.again) {
      watch();
      // 落石磨过、第一颗正好是第 10、20… 手：先挑落点再下第二颗
      if (g.placing) askPlace();
      else sayIt(g.log.at(-2)?.[0] === "e" ? "先机：头一手连下两颗，再下一颗（两颗要隔开）。" : "双子：再下一颗。", "plain");
      report();
      ctx.render();
      return true;
    }
    const line = after();
    if (!g.over) {
      if (g.placing) askPlace();
      else {
        if (!line) sayIt(g.survive ? `还要守 ${g.survive - g.yourMoves} 手。` : `还有 ${g.limit - g.yourMoves} 手。`, "plain");
        herTurn();
      }
      ctx.render();
    }
    return true;
  }

  /** 残局里她那一手马上摆上（截图的 solve 连下几手时）。 */
  function settlePend() {
    if (lv?.pend) halt();
  }

  function puzzleMove(i) {
    settlePend();
    const pz = lv.pz;
    const before = Int8Array.from(pz.run.cells);
    const r = pz.move(i);
    if (!r.ok && r.illegal) {
      sayIt(r.why, "plain");
      ctx.render();
      return true;
    }
    marks = [];
    if (r.ok) {
      lv.last = r.reply ?? i;
      ring = null;
      report();
      if (r.done) {
        lv.state = "over";
        sayIt("连成了。", "ok");
        finish("win", "连成五个了");
      } else {
        const text = r.reply !== undefined ? `她挡在 ${nameOf(r.reply)}。还有 ${pz.run.left} 手。` : `还有 ${pz.run.left} 手。`;
        // 你那颗先落下，落定了她的再落（一起摆上，棋盘只播最后那一颗）
        if (r.reply !== undefined && !ctx.reduced()) {
          const at = lv;
          lv.last = i;
          const q = {
            cell: r.reply,
            land: () => {
              if (at.pend !== q) return;
              at.pend = null;
              at.last = q.cell;
              sayIt(text, "plain");
            },
          };
          lv.pend = q;
          stopThink = herLands(performance.now(), () => {
            stopThink = null;
            q.land();
            ctx.render();
          }, PUZZLE_REPLY_MS);
        } else sayIt(text, "plain");
      }
      ctx.render();
      return true;
    }
    ring = null;
    lv.last = null;
    report();
    showOops(pz, before, i, r);
    if (r.failed) {
      lv.state = "over";
      sayIt(`${r.why}${/[。？！]$/.test(r.why) ? "" : "。"}错了两次，这一关没过。`, "no");
      finish("lose", "错了两次");
    } else if (r.forgiven) sayIt(`${r.why}${/[。？！]$/.test(r.why) ? "" : "。"}悔一手：这一次不算，回到题面。`, "hint");
    else sayIt(`${r.why}${/[。？！]$/.test(r.why) ? "" : "。"}还能错一次。`, "hint");
    ctx.render();
    return true;
  }

  /** 错了：盘上摆出你那一手（朱笔划掉）、她怎么应，旁边一张小笺说为什么；停一会儿（点一下）回题面，这一关没过就一直留着。 */
  function showOops(pz, before, i, r) {
    const you = pz.you;
    const herC = you === 1 ? 2 : 1;
    const cells = Int8Array.from(before);
    cells[i] = you;
    let her = null;
    let line = null;
    if (r.key === "ignored" && r.at !== undefined) {
      // 她有冲四你没挡：她连成五个
      her = r.at;
      cells[her] = herC;
      line = fiveLine(cells, her, herC);
    } else if (r.reply !== undefined) {
      her = r.reply;
      cells[her] = herC;
    }
    clearTimeout(oopsT);
    const quick = ctx.reduced();
    oops = { cells, mine: i, her, line, why: r.why, used: pz.errors, total: PUZZLE_TRIES, forgiven: !!r.forgiven, failed: !!r.failed, at: her ?? i, step: quick ? 2 : 0 };
    const o = oops;
    // 播到 2（小笺出来）以后停着，点一下、回车、Esc 才回题面（——
    // 以前停 1.8 秒自己回去）；没过的一直留着
    const settle = () => {};
    const next = () => {
      if (oops !== o) return;
      o.step++;
      ctx.render();
      if (o.step < 2) oopsT = setTimeout(next, OOPS_LAND);
      else settle();
    };
    if (quick) settle();
    else oopsT = setTimeout(next, OOPS_LAND);
  }
  function dropOops() {
    clearTimeout(oopsT);
    if (!oops || oops.failed) return;
    oops = null;
    ctx.render();
  }

  function useUndo() {
    if (!lv || lv.state !== "ready" || lv.kind !== "game" || stopThink) return;
    if (lv.g.undo()) {
      sayIt("悔一手：退回去了。这一关不能再悔。", "plain");
      lv.trap = null;
      report();
    }
    ctx.render();
  }

  function useDouble() {
    if (!lv || lv.state !== "ready" || lv.kind !== "game") return;
    if (lv.g.startDouble()) {
      sayIt("双子：这一手下两颗，两颗都落完才算连五。", "plain");
      report();
      watch();
    }
    ctx.render();
  }

  /** 投石：按了以后点一个空格放石头（再按一次是算了）；放完照常下这一手。 */
  function useToss() {
    if (!lv || lv.state !== "ready" || lv.kind !== "game" || stopThink) return;
    const g = lv.g;
    if (!g.yourTurn || g.placing || g.tossLeft <= 0 || g.doubling === 1) return;
    tossing = !tossing;
    sayIt(tossing ? "投石：点一个空格放石头，放完再下这一手。再按一次是算了。" : "不投了。", "plain");
    ctx.render();
  }

  // ── 解局：消耗卡，题里你自己点；盘上标正解接下来的几手（初 1、精 2、化整条） ─────────

  /**
   * 这一关的解局：插件记着的（关了再开也在），或者刚点、插件还没回的。
   * 插件记着的是它定的那道题上用的：页面刚换了一道（journey-puzzle 发了、插件还没回）时不算，换过以后插件也会清掉。
   */
  const revealOf = () => {
    const l = run()?.level;
    return (l && lv?.p && l.puzzle && l.puzzle !== lv.p.id ? null : l?.reveal) ?? pendingReveal;
  };

  /** 现在点得了解局：在题里、轮到你、手上有、这一关还没用过。 */
  function canReveal() {
    const r = run();
    if (!r || !lv || lv.kind !== "puzzle" || lv.state !== "ready" || !lv.pz || lv.pz.over || oops) return false;
    return r.cards.includes("jieju") && !revealOf();
  }

  const lineFrom = (pz, steps) => revealLine(pz, steps);

  /** 盘上该标的那几手（should 的格式）：用过解局、回到了用的那一手以后、还没标完的。 */
  function revealMarks() {
    const rv = revealOf();
    if (!rv || !lv || lv.kind !== "puzzle" || !lv.pz || lv.pz.over || oops) return [];
    const pz = lv.pz;
    const k = pz.run.yours.length;
    const left = rv.at + rv.steps - k;
    if (k < rv.at || left <= 0) return [];
    const key = `${pz.run.yours.join(",")}|${pz.errors}|${left}`;
    if (shown?.key !== key) shown = { key, marks: lineFrom(pz, left) ?? [] };
    return shown.marks;
  }

  /** 用解局：先算得出来再报给插件（算不清不扣卡）。 */
  function useReveal() {
    if (!canReveal()) return false;
    const r = run();
    const pz = lv.pz;
    const grade = gradeOf(r, "jieju");
    const steps = REVEAL_STEPS[grade] ?? 1;
    const line = lineFrom(pz, steps);
    if (!line?.length) {
      sayIt("解局：这一路太绕，我一下子算不清。这张先留着。", "plain");
      ctx.render();
      return true;
    }
    const at = pz.run.yours.length;
    pendingReveal = { steps, at };
    shown = { key: `${pz.run.yours.join(",")}|${pz.errors}|${steps}`, marks: line };
    send({ type: "journey-use", card: "jieju", at });
    hand.press("jieju");
    const mine = line.filter((m) => m.color === pz.you).length;
    sayIt(
      grade >= 2 ? `解局（${GRADES[grade]}）：整条正解标在盘上了，${mine} 手连五。` : grade === 1 && mine > 1 ? `解局（${GRADES[grade]}）：接下来两步标在盘上了，她怎么应也标着。` : `解局：下一步标在盘上了——${nameOf(line[0].s)}。`,
      "hint",
    );
    ctx.render();
    return true;
  }

  function useForesee() {
    if (!lv || lv.state !== "ready") return;
    const it = lv.kind === "puzzle" ? lv.pz : lv.g;
    if (!it.useForesee()) return;
    const cells = lv.kind === "puzzle" ? lv.pz.run.cells : lv.g.cells;
    const her = lv.kind === "puzzle" ? lv.pz.solver.def : lv.g.her;
    marks = foresee(cells, her, it.rules);
    sayIt(marks.length ? `预判：她多半下在 ${marks.map(nameOf).join("、")}。` : "预判：看不出来她要下哪。", "hint");
    report();
    ctx.render();
  }

  // ── 输入 ─────────────────────────────

  /** 一关里的方向键、回车（没管回 undefined，字母键在壳里）。 */
  function boardKey(e) {
    const k = e.key;
    const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (ARROWS[k]) {
      e.preventDefault();
      const from = cursor ?? 112;
      const [dx, dy] = ARROWS[k];
      const x = Math.max(0, Math.min(SIZE - 1, (from % SIZE) + dx));
      const y = Math.max(0, Math.min(SIZE - 1, Math.floor(from / SIZE) + dy));
      cursor = y * SIZE + x;
      return true;
    }
    if ((k === "Enter" || k === " ") && cursor !== null) {
      e.preventDefault();
      choose(cursor);
      return true;
    }
    return undefined;
  }

  // ── 上沿、按钮 ─────────────────────────────

  /** 上沿第二行（一关里）：还有几手、这手还剩几秒、下一块石头。 */
  function levelBits() {
    const bits = [];
    if (lv.kind === "puzzle" && lv.pz) bits.push(`还有 ${lv.pz.run.left} 手`);
    if (lv.kind === "game" && lv.g) {
      if (lv.spec.clockMs && lv.g.yourTurn && lv.state === "ready") bits.push(`这手还剩 ${Math.ceil(lv.clockLeft / 1000)} 秒`);
      bits.push(lv.g.survive ? `还要守 ${Math.max(0, lv.g.survive - lv.g.yourMoves)} 手` : `还有 ${Math.max(0, lv.g.limit - lv.g.yourMoves)} 手`);
      const nr = lv.g.nextRock();
      if (nr && nr.cell !== null) bits.push(`第 ${nr.at} 手后落石 ${nameOf(nr.cell)}`);
      else if (nr?.pick) bits.push(`第 ${nr.at} 手后落石，落点你挑`);
      else if (nr?.her) bits.push(`第 ${nr.at} 手后落石，落点她挑`);
    }
    return bits;
  }

  function renderActs(r, a1, a2, a3, setBtn, off) {
    if (r?.phase === "level" && lv && lv.state === "ready") {
      const g = lv.g;
      const has = (id) => activeCards(r).includes(id);
      if (lv.kind === "game" && has("undo")) setBtn(a1, `悔棋（${g.undoLeft}）`, { disabled: g.undoLeft <= 0 || !!stopThink || !g.seq.some(([, c]) => c === g.you) });
      else off(a1);
      if (lv.kind === "game" && has("double")) setBtn(a2, "双子", { disabled: g.doubleLeft <= 0 || !g.yourTurn || !!g.doubling });
      // 题里第二个按钮给「解局」（双子只在一盘里）
      else if (lv.kind === "puzzle" && r.cards.includes("jieju")) setBtn(a2, "解局", { disabled: !canReveal() });
      else off(a2);
      // 第三个按钮：旧一趟的「预判」；新的一趟里预判不在卡池了，这个位置给「投石」
      if (has("foresee")) setBtn(a3, "预判", { disabled: (lv.kind === "game" ? g : lv.pz).foreseeLeft <= 0 || (lv.kind === "game" && !g.yourTurn) });
      else if (lv.kind === "game" && has("toss")) setBtn(a3, tossing ? "不投了" : `投石（${g.tossLeft}）`, { disabled: g.tossLeft <= 0 || !g.yourTurn || !!g.placing || g.doubling === 1 || !!stopThink });
      else off(a3);
      return true;
    }
    return false;
  }

  function act(k) {
    if (k === 1) useUndo();
    if (k === 2) {
      if (lv?.kind === "puzzle") useReveal();
      else useDouble();
    }
    if (k === 3) {
      const r = run();
      if (r && activeCards(r).includes("foresee")) useForesee();
      else useToss();
    }
  }

  // ── 画：棋盘那一块 ─────────────────────────────

  /** 手牌那一份（不在一关里回 null）。 */
  function handData(r) {
    if (!r || r.phase !== "level" || !lv || lv.state === "check") return null;
    const g = lv.g;
    const status = (id) => {
      if (id === "double" && g) return `这关还剩 ${g.doubleLeft} 次`;
      if (id === "toss" && g) return `这关还剩 ${g.tossLeft} 次`;
      if (id === "charge") return g ? `这一盘摆 ${r.level?.charge ?? 0} 颗` : `攒了 ${r.charge ?? 0} 颗`;
      if (id === "jieju") return lv.kind === "puzzle" ? (canReveal() ? "点一下就用" : null) : "残局里才用得上";
      if (id === "rocks" && g) {
        const nr = g.nextRock();
        if (!nr) return null;
        if (nr.her) return "这一关落点她挑";
        return nr.cell !== null ? `第 ${nr.at} 手落 ${nameOf(nr.cell)}` : `第 ${nr.at} 手，你挑`;
      }
      return null;
    };
    const boss = lv.spec.boss ? bossById(lv.spec.boss) : null;
    const her = boss && lv.spec.herWay ? { way: lv.spec.herWay, hand: boss.hand ?? [], rules: r.boss?.rules ?? [] } : null;
    const b = document.getElementById("board")?.getBoundingClientRect();
    const c = document.getElementById("card")?.getBoundingClientRect();
    const center = b && b.width ? (b.left + b.right) / 2 - (c?.left ?? 0) : (c?.width ?? window.innerWidth) / 2;
    // 关主的卡从上沿（题签那一条）底下垂下来
    // 窄窗口上沿是两行（第二行的字跑出了那一条的框）：取两样里靠下的
    const bottoms = [...document.querySelectorAll("#bar, #bar *, #card .nline, #card .nline *")].map((n) => n.getBoundingClientRect()).filter((x) => x.height && x.bottom < window.innerHeight / 3);
    const top = bottoms.length ? Math.max(...bottoms.map((x) => x.bottom)) - (c?.top ?? 0) : 0;
    return { cards: r.cards, fine: r.fine ?? [], v2: isV2(r), status, usable: (id) => id === "jieju" && canReveal(), her, center, top };
  }

  /** 错了那一下的小笺：贴在出事的那一点旁边（她应的那一手，没有就是你那一手）。 */
  function renderOops() {
    const stage = ctx.canvas.parentElement;
    let box = stage?.querySelector(":scope > .jr-oops");
    const show = !!oops && oops.step >= 2 && lv?.kind === "puzzle" && !ctx.canvas.hidden;
    if (!show) {
      if (box) box.hidden = true;
      return;
    }
    if (!box) {
      box = document.createElement("div");
      box.className = "jr-oops";
      box.setAttribute("role", "status");
      // 点小笺本身也回题面（它盖在棋盘上，点到它和点棋盘一样）
      box.addEventListener("click", (e) => {
        e.stopPropagation();
        dropOops();
      });
      stage.append(box);
    }
    box.hidden = false;
    box.textContent = "";
    const head = el("div", "jr-oops-head");
    head.append(el("span", "jr-oops-seal", oops.failed ? "败" : "错"));
    const lives = el("span", "jr-oops-lives");
    lives.setAttribute("aria-label", oops.failed ? "机会用完了" : `还能错 ${oops.total - oops.used} 次`);
    for (let k = 0; k < oops.total; k++) lives.append(el("i", k < oops.used ? "spent" : ""));
    head.append(lives, el("span", "jr-oops-left", oops.failed ? "这一关没过" : oops.forgiven ? "悔一手：这次不算" : `还能错 ${oops.total - oops.used} 次`));
    box.append(head, el("p", "jr-oops-why", oops.why));
    // 没过就是没过
    if (!oops.failed) box.append(el("p", "jr-oops-tip", "点一下回到题面"));
    // 摆在出事那一点的上、下、左、右，挑盖住的子最少的那一边（一样多挑离那一点近的）；不出棋盘那一块
    const p = view.pointOf(oops.at);
    const cv = ctx.canvas.getBoundingClientRect();
    const sr = stage.getBoundingClientRect();
    const ox = cv.left - sr.left;
    const oy = cv.top - sr.top;
    const x = ox + p.x;
    const y = oy + p.y;
    const w = box.offsetWidth;
    const h = box.offsetHeight;
    const gap = p.step * 0.8;
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    // 候选：那一点四周，再加上整块棋盘上每隔半格的位置（盘上子多时找一块空地方）
    const spots = [
      [x + gap, y - h / 2],
      [x - gap - w, y - h / 2],
      [x - w / 2, y - gap - h],
      [x - w / 2, y + gap],
    ];
    for (let t = 0; t <= sr.height - h; t += p.step / 2) for (let l = 0; l <= sr.width - w; l += p.step / 2) spots.push([l, t]);
    for (const s of spots) {
      s[0] = clamp(s[0], 4, sr.width - w - 4);
      s[1] = clamp(s[1], 4, sr.height - h - 4);
    }
    const stones = [];
    oops.cells.forEach((c, i) => {
      if (c) {
        const q = view.pointOf(i);
        stones.push([ox + q.x, oy + q.y]);
      }
    });
    const cost = ([l, t]) => {
      const r = p.step * 0.45;
      const hit = stones.filter(([sx, sy]) => sx + r > l && sx - r < l + w && sy + r > t && sy - r < t + h).length;
      // 盖住出事那一点本身最糟
      const self = x > l - gap / 2 && x < l + w + gap / 2 && y > t - gap / 2 && y < t + h + gap / 2 ? 100 : 0;
      return hit * 10 + self + Math.hypot(l + w / 2 - x, t + h / 2 - y) / 100;
    };
    const best = spots.reduce((a, b) => (cost(b) < cost(a) ? b : a));
    box.style.left = `${best[0]}px`;
    box.style.top = `${best[1]}px`;
  }

  function draw(r) {
    if (r.phase === "tea") return drawCells(Int8Array.from(r.lastBoard.cells), { still: true });
    if (lv.kind === "puzzle") {
      const pz = lv.pz;
      const hidden = new Set();
      if (pz.rules.blind) {
        const ys = pz.run.yours;
        ys.forEach((c, k) => ys.length - k > 5 && hidden.add(c));
      }
      if (oops) {
        // 播到 0：只有你那一颗；1 起：划掉、她那一颗（带朱圈，连成五就描线）
        const cells = oops.step === 0 ? Int8Array.from(oops.cells).map((c, k) => (k === oops.her ? 0 : c)) : oops.cells;
        const late = oops.step >= 1;
        drawCells(cells, { last: late ? (oops.her ?? oops.mine) : oops.mine, ring: late && !oops.line ? oops.her : null, line: late ? oops.line : null, strike: late ? oops.mine : null, small: pz.rules.small, ghost: pz.you });
        return renderOops();
      }
      renderOops();
      const done = pz.result === "win";
      // 她那一手还没落（lv.pend）：先不画
      const shown = lv.pend ? Int8Array.from(pz.run.cells, (c, k) => (k === lv.pend.cell ? 0 : c)) : pz.run.cells;
      return drawCells(shown, { last: lv.last ?? undefined, ring: ring !== null && pz.run.cells[ring] ? ring : null, threats: ring !== null && !pz.run.cells[ring] ? [ring] : [], hidden, small: pz.rules.small, line: done ? fiveLine(pz.run.cells, pz.run.yours.at(-1), pz.you) : null, ghost: pz.you, should: revealMarks() });
    }
    const g = lv.g;
    return drawCells(g.cells, { last: lv.last ?? undefined, line: g.line, hidden: g.hidden(), small: g.rules.small, ghost: g.you });
  }

  /** 盘上有几颗子（不算石头）：给棋盘认「新下了一手」播落下（悔棋少了就收掉没播完的）。 */
  const stonesOn = (cells) => {
    let n = 0;
    for (const c of cells) if (c === 1 || c === 2) n++;
    return n;
  };
  /** 轮到你落子（不是摆开局的子、石头，不是投石）：这时鼠标上才拿着一颗子。 */
  function holding() {
    if (!lv || lv.state !== "ready" || sh.paused || stopThink) return false;
    if (lv.kind === "puzzle") return lv.pz.result !== "win" && !oops;
    const g = lv.g;
    return !!g && g.yourTurn && !g.over && !g.placing && !tossing;
  }

  function drawCells(cells, o) {
    // ——以前 moves: -1、不挂悬停，
    // 看不见会落在哪、落下不播。现在照对局（gomoku-play.js 的 drawBoard）：拿着的子吸在鼠标下的空点、落下播、她的从上方来
    const hold = !o.still && holding();
    view.draw({
      cells,
      moves: o.still ? -1 : stonesOn(cells),
      // 你执哪色：拿着的子用这个色；落下时认是谁下的（不是这色的就是她的，从上方来）
      ghost: o.ghost,
      hand: hold ? (hover ? hover[1] * SIZE + hover[0] : cursor) : null,
      free: hold && cursor === null ? (ctx.floatAt?.() ?? null) : null,
      last: o.last,
      line: o.line ?? null,
      ring: o.ring ?? null,
      hints: marks,
      threats: o.threats ?? [],
      cursor: lv && lv.state === "ready" && cursor !== null ? [cursor % SIZE, Math.floor(cursor / SIZE)] : null,
      hidden: o.hidden,
      strike: o.strike ?? null,
      small: !!o.small,
      should: o.should ?? [],
    });
  }

  function fiveLine(cells, i, color) {
    if (i === undefined) return null;
    const x = i % SIZE;
    const y = Math.floor(i / SIZE);
    for (const [dx, dy] of [
      [1, 0],
      [0, 1],
      [1, 1],
      [1, -1],
    ]) {
      const out = [i];
      for (const s of [1, -1]) {
        let cx = x + dx * s;
        let cy = y + dy * s;
        while (cx >= 0 && cy >= 0 && cx < SIZE && cy < SIZE && cells[cy * SIZE + cx] === color) {
          out.push(cy * SIZE + cx);
          cx += dx * s;
          cy += dy * s;
        }
      }
      if (out.length >= 5) return out.sort((a, b) => a - b);
    }
    return null;
  }

  // ── 侧边栏「游历」页（这一关的规则） ─────────────────────────────

  function pageLevel(box, r, l, boss) {
    if (lv.kind === "puzzle" && lv.p) box.append(el("p", "pr-rule", lv.p.kind === "vcf" ? "每一手都要冲四；她每一步挑最难缠的挡法。错两次这一关就输了。" : "每一手都要逼她：冲四或者做活三。错两次这一关就输了。"));
    if (lv.kind === "puzzle" && lv.p) box.append(el("p", "note", `题由求解器证过，带着现在的卡又证了一遍（第 ${lv.p.level} 档）。`));
    if (lv.spec.boss) box.append(el("p", "pr-rule", boss?.plain ?? ""));
  }

  /** 快照里五子棋自己的那几样。 */
  function snap() {
    return {
      level: lv ? { node: lv.node.id, type: lv.node.type, kind: lv.kind, state: lv.state, puzzle: lv.p?.id ?? null, moves: lv.g ? lv.g.seq.map(([i]) => nameOf(i)) : (lv.pz?.run.played.map(nameOf) ?? []), cells: lv.g ? Array.from(lv.g.cells) : lv.pz ? Array.from(lv.pz.run.cells) : null, turn: lv.g?.turn ?? null, rocks: lv.g?.rocks.map((x) => nameOf(x.cell)) ?? [] } : null,
      // 残局错了那一下（测试看）
      oops: oops ? { mine: nameOf(oops.mine), her: oops.her === null ? null : nameOf(oops.her), step: oops.step, failed: oops.failed, why: oops.why } : null,
      marks: marks.map(nameOf),
      hand: { hot: hand.hotIds(), herHot: hand.herHotIds(), open: hand.open },
    };
  }

  return sh.expose({
    /** 这一关你执哪一色（main.js 摆棋罐）；舆图上没有关时回 undefined */
    youColor: () => (lv?.kind === "puzzle" ? lv.pz?.you : lv?.g?.you),
    get moves() {
      return lv?.g ? lv.g.seq.length : 0;
    },
    click(x, y) {
      cursor = null;
      sh.click(x, y);
    },
    /** 鼠标在棋盘上挪：记下在哪个交叉点（回 true 要重画）。 */
    move(x, y) {
      const c = view.cellAt(x, y);
      if (String(c) === String(hover)) return false;
      hover = c;
      if (c) cursor = null;
      return true;
    },
    leave() {
      const had = hover !== null;
      hover = null;
      return had;
    },
    /** 子一直拿在手上（main.js 的 floatNow）：下不了的地方子跟着光标。 */
    float: (p) => view.float(holding() && cursor === null ? p : null),
    takeBack() {
      useUndo();
    },
    test: {
      ...sh.testBase,
      tap: (name) => {
        const m = /^([A-O])(\d{1,2})$/.exec(name);
        if (!m) return;
        choose((SIZE - Number(m[2])) * SIZE + (m[1].charCodeAt(0) - 65));
        ctx.render();
      },
      foresee: () => useForesee(),
      /** 用解局（测试、截图）；回 true 是点得了。 */
      reveal: () => useReveal(),
      /** 解局现在标的那几手（测试）。 */
      revealMarks: () => revealMarks(),
      /** 题照主线做对（截图用）。 */
      solve() {
        if (!lv?.pz || lv.state !== "ready") return;
        const line = mainLine({ ...lv.p, n: lv.pz.run.p.n }, lv.pz.solver) ?? [];
        for (let k = 0; k < line.length && lv.state === "ready"; k += 2) puzzleMove(line[k]);
        ctx.render();
      },
      /** 一盘里摆几手（名字，你和她轮着；截图用，她不自己下）。 */
      setup(names) {
        if (!lv?.g) return;
        halt();
        for (const nm of names) {
          const m = /^([A-O])(\d{1,2})$/.exec(nm);
          const i = (SIZE - Number(m[2])) * SIZE + (m[1].charCodeAt(0) - 65);
          if (lv.g.turn === lv.g.you) lv.g.play(i);
          else lv.g.herPlay(i);
          lv.last = i;
        }
        report();
        // 摆的这几手里起作用的卡照样按印、她照样说一句
        const line = watch();
        if (line) sayIt(line, "plain");
        ctx.render();
      },
      bossStyle: (id) => BOSSES.find((b) => b.id === id)?.style ?? "",
      /** 手牌展开 / 收起（截图、页面测试用）。 */
      handOpen: (v) => {
        hand.setOpen(v);
        ctx.render();
      },
    },
  });
}

export { ROCK };
