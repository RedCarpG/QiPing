// @ts-check
// 游历一关的共用壳（docs/optimization-plan.md B4）：五子棋、围棋、象棋三个游历页（web/journey-view.js、web/go-journey-view.js、
// web/xiangqi-journey-view.js）一样的那一半——插件推来的数据怎么换页、一关下完先留着终局点「接着走」再换（ahead）、
// 一关的计时和上报、题的候选再证、上沿两行、纸签按钮和键盘点击的公共分发、钟、暂停接着停下、她说的话、快照的公共字段。
// 各棋只传进来自己不同的那部分（钩子）：一关怎么摆、怎么下、怎么画、规则文字、卡、键。
// 地图、三选一、茶歇、棋摊、侧边栏的共用块在 ui.js（这里建好交给各棋用）；手牌在 hand.js。

import { brushable } from "../side.js";
import { createJourneyUi, el, END_NAME, livesText, runLineText } from "./ui.js";
import { heardOver, okSlip, slipNode } from "../slip.js";
import { TYPE_NAME, nodeById } from "./map.js";
import { activeCards, isV2, puzzleRules, runMs } from "./run.js";
import { sliceBudget } from "../think.js";
import { bossPinName } from "../pins.js";
import { BIG_TEXT } from "../feel-end.js";
import { motion } from "../motion.js";

const SLICE_MS = 10;
const OK_KEYS = new Set(["Escape", "Enter", " "]);
/** 换页的过渡多长（毫秒；CSS 的 jr-swap 同一个数）。 */
export const SWAP_MS = 420;
/** 动效「少」时换页只淡入（毫秒；CSS 的 jr-swap-fade 同一个数）。 */
export const SWAP_FADE_MS = 150;

/** 切片跑一个生成器（求解器）：done(值)；抛错（节点超了）done(undefined)。回停下的函数。 */
export function runGen(gen, done) {
  let stopped = false;
  const tick = () => {
    if (stopped) return;
    const more = sliceBudget(SLICE_MS);
    try {
      while (more()) {
        const x = gen.next();
        if (x.done) {
          stopped = true;
          return done(x.value);
        }
      }
    } catch {
      stopped = true;
      return done(undefined);
    }
    setTimeout(tick, 0);
  };
  setTimeout(tick, 0);
  return () => (stopped = true);
}

export { HER_WAIT_MAX, herLands } from "../her-lands.js";

/**
 * @param {{ canvas: HTMLCanvasElement, listBox: HTMLElement, send(d: unknown): void, render(): void, reduced(): boolean, showPage?(): void, paused?(): boolean, pauseShown?(): boolean, floatAt?: any }} ctx
 * @param {object} o 各棋的那一半：
 *   game、title、homeRules、bossNote、boss(id)：交给 ui.js；pin：关主印的棋种（bossPinName）；view：棋盘（resize、pointOf）；
 *   plainSend：发给插件的不带 game（五子棋，插件那边没写 game 的就是五子棋）；
 *   lv()：现在这一关（各棋自己存）；clear()：收掉这一关（各棋的那一半：停她想、清标记、lv = null）；
 *   loadLevel(r, key)：摆一关；levelAsk(full)：这一关要你做什么；busy()：她在想；halt()：停下她想；herTurn()：轮到她就下；
 *   whyMax：终局的「为什么」最多几个字；finishExtra(lv)：终局多报的字段；
 *   hurryAt、clockOn(lv)、ticks(lv)、timeout(lv)：钟；
 *   levelBits(r, lv)：上沿第二行；acts(r, a1, a2, a3, setBtn, off)：纸签按钮（画了回 true）；act(k)：按了第几个；
 *   oopsClick()、oopsOpen()、dropOops()：做错的那一下摆着；tap(x, y)：点棋盘；boardKey(e)：一关里的键（没管回 undefined）；
 *   letters：一关里的字母键 → 用哪张卡；beforeDraw(r)、draw(r, lv)：画；pageNote(box, r)、pageLevel(box, r, lv, boss)：侧边栏；
 *   snap(r, lv)：快照里各棋的字段；onStop()：停下时各棋收的。
 */
export function createJourneyShell(ctx, o) {
  /** 插件给的那一份（src/journey.ts 的 journeyView）。 */
  let data = null;
  /** 一关下完、插件已经回了下一步（拿卡、重来、这一趟完了）：先存着，盘上留着这一关的终局，点「接着走」（或回车）再换过去。 */
  let ahead = null;
  /**
   * 刚下完的这一关，等 main.js 起终局大字（takeEnd 取一次就清）：{ game, result: "you" | "her", big }。
   * big：大字写什么——过了一关「过」，关主那一关赢下（这一趟打通，run.js 的 finishLevel 同一条）「胜」，没过「负」。
   * 在页面这边就定下来，不等插件回话：大字起的时候插件多半还没回，等它再起会晚、先起再换字会闪。
   */
  let endNew = null;
  let say = null;
  let heard = null;
  let heardAt = 0;
  let paused = false;
  /** 这一关是关了再开、接着下的（她说「接着来」，关主不再登场）。 */
  let resumed = false;
  let stopCheck = null;
  let tickTimer = 0;

  const lv = o.lv;
  const run = () => data?.active ?? null;
  const sayIt = (text, tone = "plain") => (say = text ? { text, tone, at: Date.now() } : null);
  /**
   * 题做错了：题签里她那一句换成一张小笺（「错」字印、几枚表示机会的小印、还能错几次、为什么、怎么回题面）。
   * slip：{ why, used, total, forgiven, failed }；text 是整句（读屏念的、换成别的一句以前留着）。
   */
  const sayOops = (slip, text) => (say = { text, tone: slip.failed ? "no" : "hint", at: Date.now(), slip });
  const levelName = (node) => `第 ${node.layer + 1} 层 · ${TYPE_NAME[node.type]}`;
  const ui = createJourneyUi({
    ctx,
    game: o.game,
    title: o.title,
    homeRules: o.homeRules,
    bossNote: o.bossNote,
    data: () => data,
    boss: (id) => o.boss(id),
    levelName,
    dropLevel: () => dropLevel(),
  });
  const send = o.plainSend ? (m) => ctx.send(m) : ui.send;
  const levelKey = (r) => `${r.seed}:${r.level.node}:${r.level.attempt}`;

  // ── 插件来的 ─────────────────────────────

  function setData(v) {
    if (!v || typeof v !== "object") return;
    if (holds(v)) {
      ahead = v;
      ctx.render();
      return;
    }
    ahead = null;
    data = v;
    const r = run();
    ui.sync();
    if (!r) dropLevel();
    else if (r.phase === "level") {
      const key = levelKey(r);
      const l = lv();
      if (!l || l.key !== key) o.loadLevel(r, key);
    } else if (lv()) dropLevel();
    ctx.render();
  }

  /** 这一关刚下完、盘上有终局可看，插件推来的已经不在这一关了：先不换。 */
  function holds(v) {
    const l = lv();
    if (!l || l.state !== "over-sent" || !(l.g || l.pz)) return false;
    const r = v.active;
    return !(r?.phase === "level" && levelKey(r) === l.key);
  }

  /** 看完这一关的终局：换到插件推来的下一步。 */
  function goOn() {
    if (!ahead) return false;
    const v = ahead;
    ahead = null;
    dropLevel();
    setData(v);
    return true;
  }

  function start() {
    // 进「游历」照全局重设暂停（暂停时全部停下以后只接着下棋盘上那一个，这里会留着 paused，一关摆上来就停着）
    paused = !!ctx.paused?.();
    // 进「游历」：要插件推一份（正在走的一趟、局外的）
    send({ type: "journey-open" });
    ctx.showPage?.();
    ctx.render();
  }

  // ── 一关 ─────────────────────────────

  function dropLevel() {
    stopCheck?.();
    stopCheck = null;
    endNew = null;
    o.clear();
  }

  /** 新的一关（还没摆）：各棋再往里加自己的字段。存过事件（关了再开、换到别的页再回来）就是接着下的。 */
  function newLevel(r, key, extra) {
    const spec = r.level.spec;
    const node = nodeById(r.map, r.level.node);
    const l = { key, node, spec, kind: spec.type, state: "check", base: r.level.ms ?? 0, t0: 0, trap: null, trapped: false, hurried: false, turnAt: 0, ...extra };
    resumed = (r.level.log?.length ?? 0) > 0;
    sayIt(null);
    return l;
  }

  /** 一盘摆好了（lv.g 有了）：开钟，她说这一关要你做什么（接着下的说「接着来」）。 */
  function settle() {
    const l = lv();
    l.state = l.g.over ? "over" : "ready";
    begin();
    sayIt(resumed ? `接着来。${levelName(l.node)}。` : o.levelAsk(), "plain");
    settled(l.g);
  }

  /** 接着下的这一关摆上就已经完了（上回没来得及报）：现在报，不然停在这一关上走不了。 */
  function settled(g) {
    if (lv()?.state === "over") finish(g.result, g.why ?? "");
  }

  /**
   * 题：候选按顺序在现在的规则下再证（§4.3），用第一道证得过的；存过的那道直接用。
   * c：prove(p, rules) → { gen, solver }、bad（证不过时报的）、none（都证不过她说的）、
   * ready(p, rules, solver, log)（证过了：各棋摆上 lv.pz 这些）、retryLater（证不过的下一道隔一拍再证）。
   */
  function checkPuzzle(r, c) {
    const spec = r.level.spec;
    const l0 = lv();
    // 定过的那道先证；它带着现在的卡证不过了（规则、求解器变了）就接着证别的候选，换上的那道从头做（插件也证过才让换）
    const fixed = r.level.puzzle ? spec.candidates.filter((p) => p.id === r.level.puzzle) : [];
    const list = [...fixed, ...spec.candidates.filter((p) => p.id !== r.level.puzzle)];
    let k = 0;
    const next = () => {
      if (lv() !== l0) return;
      const p = list[k++];
      if (!p) {
        // 这一档的题都证不出来：报给插件（它自己再证一遍），这一关算过
        l0.state = "over-sent";
        sayIt(c.none, "plain");
        send({ type: "journey-finish", result: "win", why: "没有证得过的题", log: [], ms: 0, board: null, moves: 0, trapped: false });
        ctx.render();
        return;
      }
      const rules = puzzleRules(r, p);
      const { gen, solver } = c.prove(p, rules);
      stopCheck = runGen(gen, (ok) => {
        stopCheck = null;
        if (lv() !== l0) return;
        if (!ok) {
          send({ type: "journey-bad", id: p.id, why: ok === undefined ? "节点超了" : c.bad });
          return c.retryLater ? void setTimeout(next, 0) : next();
        }
        c.ready(p, rules, solver, r.level.puzzle === p.id ? r.level.log : []);
        l0.state = l0.pz.over ? "over" : "ready";
        if (r.level.puzzle !== p.id) {
          resumed = false;
          send({ type: "journey-puzzle", id: p.id });
        }
        begin();
        sayIt(resumed ? `接着来。${levelName(l0.node)}。` : o.levelAsk(), "plain");
        settled(l0.pz);
        ctx.render();
      });
    };
    next();
    ctx.showPage?.();
  }

  function begin() {
    const l = lv();
    l.t0 = paused ? 0 : performance.now();
    l.turnAt = performance.now();
  }

  /** 这一关用了多久（毫秒，暂停不算）。 */
  const levelMs = () => {
    const l = lv();
    return l ? l.base + (l.t0 ? performance.now() - l.t0 : 0) : 0;
  };

  function report() {
    // 还在再证（题还没摆上）时不报：不然存着的那几手会被一份空的盖掉
    const l = lv();
    if (!l || l.state === "check" || (l.kind === "puzzle" && !l.pz) || (l.kind === "game" && !l.g)) return;
    const log = l.kind === "puzzle" ? l.pz.log : l.g.log;
    send({ type: "journey-progress", log, ms: Math.round(levelMs()) });
  }

  function finish(result, why) {
    const l = lv();
    if (!l || l.state === "over-sent") return;
    l.result = result;
    l.big = result !== "win" ? BIG_TEXT.lose : cleared(l) ? BIG_TEXT.win : BIG_TEXT.pass;
    // 题签里她刚说的那一句（连成了、将死了、超时了……）换成小笺：过了是石绿的「过」，没过是「败」（题做错两次本来就是「败」的小笺，不动）
    if (say && !say.slip) say.slip = result === "win" ? okSlip("过", "这一关过了", say.text) : { seal: "败", cls: "failed", left: "这一关没过", text: say.text };
    endNew = { game: o.game, result: result === "win" ? "you" : "her", big: l.big };
    const board = Array.from(l.kind === "puzzle" ? l.pz.run.cells : l.g.cells);
    const log = l.kind === "puzzle" ? l.pz.log : l.g.log;
    const moves = l.kind === "puzzle" ? l.pz.run.yours.length : l.g.yourMoves;
    send({ type: "journey-finish", result, why: o.whyMax ? why.slice(0, o.whyMax) : why, log, ms: Math.round(levelMs()), board, moves, trapped: l.trapped, ...o.finishExtra?.(l) });
    l.state = "over-sent";
    l.t0 = 0;
    o.halt();
  }

  /** 这一关赢下就打通了这一趟：关主那一格（run.js 的 finishLevel：关主过了 endRun "clear"）。 */
  const cleared = (l) => l.result === "win" && l.node?.type === "boss";

  // ── 钟（暂停停表） ─────────────────────────────

  function syncClock() {
    const l = lv();
    if (!l || l.state !== "ready" || paused || !o.clockOn(l)) return;
    const now = performance.now();
    l.clockLeft = Math.max(0, l.clockLeft - (now - l.turnAt));
    l.turnAt = now;
    if (l.clockLeft <= o.hurryAt && !l.hurried) {
      l.hurried = true;
      send({ type: "journey-moment", key: "hurry" });
    }
    if (l.clockLeft <= 0) o.timeout(l);
  }

  function ensureTick() {
    const l = lv();
    const need = l && l.state === "ready" && !paused && o.ticks(l);
    if (need && !tickTimer) {
      tickTimer = setInterval(() => {
        syncClock();
        ctx.render();
      }, 500);
    } else if (!need && tickTimer) {
      clearInterval(tickTimer);
      tickTimer = 0;
    }
  }

  // ── 输入 ─────────────────────────────

  function click(x, y) {
    if (goOn()) return;
    // 错了那一下摆着：点一下回题面（这一下不算落子）
    if (o.oopsClick()) return;
    // 茶歇里看上一关：点棋盘回去
    if (ui.showLast && run()?.phase === "tea") {
      ui.showLast = false;
      ctx.render();
      return;
    }
    o.tap(x, y);
    ctx.render();
  }

  function key(e) {
    const k = e.key;
    const r = run();
    const l = lv();
    const onBoard = r?.phase === "level" && l;
    // 这一关的终局留着：回车、空格接着走
    if (ahead) {
      if (k !== "Enter" && k !== " ") return false;
      e.preventDefault();
      return goOn();
    }
    if (ui.showLast && OK_KEYS.has(k)) {
      e.preventDefault();
      ui.showLast = false;
      ctx.render();
      return true;
    }
    if (!onBoard && !ui.showLast) return ui.listKey(e);
    // 错了那一下摆着：回车、空格、Esc 回题面
    if (o.oopsOpen() && OK_KEYS.has(k)) {
      e.preventDefault();
      o.dropOops();
      return true;
    }
    if (!l || l.state !== "ready") return false;
    const hit = o.boardKey(e);
    if (hit !== undefined) return hit;
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    const use = k.length === 1 ? o.letters[k.toLowerCase()] : undefined;
    if (!use) return false;
    use();
    return true;
  }

  // ── 上沿、按钮 ─────────────────────────────

  function statusText() {
    const r = run();
    const l = lv();
    if (paused && ctx.pauseShown?.() !== false) return { text: "已暂停", win: false };
    if (!r) return { text: `游历 · ${o.title}`, win: false };
    if (r.phase === "end") return { text: `游历 · ${END_NAME[r.end?.why] ?? "结束"}`, win: r.end?.why === "clear" };
    if (ahead && l) return { text: `游历 · ${levelName(l.node)} · ${l.result === "win" ? "过了" : "没过"}`, win: l.result === "win" };
    if (r.phase === "level" && l) {
      // 关主那一关：main.js 上沿写朱色书法「关主「捉弄」」，摆好时盘中竖着起大字「关主」、按一枚名字的朱印
      // （fresh：这一关刚开，不是关了再开接着下的）
      const boss = l.spec.boss ? { name: o.boss(r.boss.id)?.name ?? "", pin: bossPinName(o.pin, l.spec.engine?.rung ?? ""), key: l.key, fresh: !resumed, ready: l.state === "ready" } : null;
      if (l.state === "check") return { text: `游历 · ${levelName(l.node)} · 摆题`, win: false, boss };
      // 一关里上沿左边不写（侧栏大标题就是这一关），读屏照旧念；右边「还有 1 步」照写。关主那一关照写（上沿是关主的名帖）
      return { boss, text: `游历 · ${levelName(l.node)}`, win: l.state.startsWith("over") && (l.g?.result === "win" || l.pz?.result === "win"), quiet: !boss };
    }
    if (r.phase === "failed") return { text: "游历 · 这一关没过", win: false };
    if (r.phase === "pick" && (r.offer?.start || r.offer?.cards?.length)) return { text: "游历 · 拿一张卡", win: false };
    if (r.phase === "tea") return { text: "游历 · 茶歇", win: false };
    if (r.phase === "stall") return { text: "游历 · 棋摊", win: false };
    return { text: `游历 · ${r.at ? levelName(nodeById(r.map, r.at)) : "开局"}`, win: false };
  }

  /** 这一趟到现在：过了几关、用了多久、还有几次再来。 */
  function runLine(r) {
    const ms = runMs(r) - (lv() && r.phase === "level" ? (r.level?.ms ?? 0) : 0) + (r.phase === "level" ? levelMs() : 0);
    return runLineText(r, ms);
  }

  /** 上沿第二行：一关里只写这一关的（各棋的 levelBits），别的时候只写干粮。 */
  function modeLine() {
    const r = run();
    if (!r) return "";
    // 终局留着：这一关的「还有几手」已经没用了，干粮照插件推来的那一份写
    if (ahead) return ahead.active ? livesText(ahead.active) : "";
    // 不在关里时上沿只写干粮（过了几关、走了几分钟留在「本局」那张纸里）
    const l = lv();
    if (r.phase !== "level" || !l || l.state === "check") return livesText(r);
    return o.levelBits(r, l).join(" · ");
  }

  /** 终局留着时那个纸签：过了去拿卡是「下一关」；这一趟到头了（打通、干粮吃完）是「看这一趟」；没过还能重来是「接着走」。 */
  function goOnLabel() {
    const phase = ahead?.active?.phase;
    if (!ahead?.active || phase === "end") return "看这一趟";
    return phase === "pick" ? "下一关" : "接着走";
  }

  function renderActs(a1, a2, a3, setBtn) {
    const off = (b) => setBtn(b, "", { on: false });
    if (ahead) {
      off(a1);
      off(a2);
      setBtn(a3, goOnLabel(), { primary: true });
      return;
    }
    if (o.acts(run(), a1, a2, a3, setBtn, off)) return;
    off(a1);
    off(a2);
    off(a3);
  }

  function act(k) {
    if (ahead) return (k === 3 && goOn(), null);
    o.act(k);
    ctx.render();
    return null;
  }

  // ── 换页的过渡 ─────────────────────────────
  // 首页、舆图、一关（棋盘）、三选一、没过、这一趟完了、棋摊之间换过去：整个棋盘那一块（#stage）从中间晕开（墨晕开、淡入，SWAP_MS），
  // 不挡操作（只是遮罩和透明度）。动效「少」只淡入 0.15 秒（jr-swap-fade），「关」直接换。自己有进场的不再叠：茶歇（三滴墨落下）、关主那一关（关主登场）；
  // 终局不换页（盘上留着，大字是 main.js 起的）。表在 docs/board-games/journey-design.md「换页的过渡」。

  /** 现在摆的是哪一页：棋盘那一关 / 茶歇里看上一关 / 列表的哪一步（摆题时照舆图）。 */
  let sceneKey = null;
  let swapT = 0;
  /** 最近一次换页用的过渡（快照、测试看）：{ from, to, how: "ink" | "none" }。 */
  let lastSwap = null;

  function sceneOf(r, l, boardOn) {
    if (boardOn) return r.phase === "tea" ? "last" : `level:${l.key}`;
    const ph = r?.phase ?? "home";
    return `list:${ph === "level" ? "map" : ph}`;
  }

  function swapTo(key, r, l) {
    const was = sceneKey;
    sceneKey = key;
    if (was === null || was === key) return;
    const own = key === "list:tea" || (key.startsWith("level:") && l?.spec.boss && !resumed);
    const m = motion();
    const how = own || m === "off" ? "none" : m === "less" ? "fade" : "ink";
    lastSwap = { from: was, to: key, how };
    const stage = ctx.canvas.parentElement;
    if (!stage) return;
    clearTimeout(swapT);
    stage.classList.remove("jr-swap", "jr-swap-fade");
    if (how === "none") return;
    void stage.offsetWidth;
    const cls = how === "ink" ? "jr-swap" : "jr-swap-fade";
    stage.classList.add(cls);
    swapT = setTimeout(() => stage.classList.remove(cls), (how === "ink" ? SWAP_MS : SWAP_FADE_MS) + 60);
  }

  // ── 画：棋盘那一块 ─────────────────────────────

  function drawBoard() {
    const r = run();
    o.beforeDraw?.(r);
    const l = lv();
    // 题没摆上（还在证，或者候选都证不过、这一关直接算过）就没有盘可画，照「她在摆题」那样摆着舆图
    const boardOn = r?.phase === "level" && l && l.state !== "check" && (l.kind === "puzzle" ? !!l.pz : !!l.g) ? true : r?.phase === "tea" && ui.showLast && !!r.lastBoard;
    ensureTick();
    swapTo(sceneOf(r, l, boardOn), r, l);
    if (boardOn) {
      ctx.listBox.hidden = true;
      ctx.canvas.hidden = false;
      return o.draw(r, l);
    }
    ctx.canvas.hidden = true;
    ctx.listBox.hidden = false;
    ctx.listBox.setAttribute("aria-label", "游历：方向键挑、回车定");
    ui.renderList(ctx.listBox);
  }

  // ── 侧边栏「游历」页 ─────────────────────────────

  function renderPage(box) {
    box.textContent = "";
    const r = run();
    if (ui.renderIdle(box, sayBox)) return;
    const boss = o.boss(r.boss.id);
    const l = lv();
    if (r.phase === "level" && l) {
      // 一关里题签放不下就要滚，所以要紧的往上排、能省的省：
      // 笺头是这一关（一行毛笔），下面一行小字写关主、过了几关、几分钟、干粮；然后题面、她那一句（做错了是小笺）、规矩（收成一行）、卡（收成一行）
      box.append(el("div", `e jr-levelname${l.spec.boss ? " jr-bossname" : ""}`, levelName(l.node)));
      // 窄了放不下就省掉后面的：干粮写在最前（新的一趟；旧一趟「还能再来几次」在 runLine 里）
      // 这一关下完、终局还留着时照插件回的那一份写（没过已经吃掉一份）
      const sub = el("p", "note jr-subline", isV2(r) ? `${livesText(ahead?.active ?? r)} · ` : "");
      // 关主那一关：关主的名字朱色（同上沿的名帖）。过了几关、几分钟走到一半用不上，放进这一行的悬停
      sub.append(el("span", l.spec.boss ? "jr-bossname" : "", `关主「${boss?.name ?? ""}」`));
      sub.title = runLine(r);
      box.append(sub);
      box.append(el("p", "pr-ask", o.levelAsk(true)));
      // 进这一关她说的就是题面的短说法（levelAsk()）：题面下面再写一遍是重复，不写
      if (sayText()?.text !== o.levelAsk()) sayBox(box);
      o.pageLevel(box, r, l, boss);
      ui.renderHand(box, r, { folded: true });
    } else {
      box.append(el("div", "e jr-bossname", `这一趟 · 关主「${boss?.name ?? ""}」`));
      // 过了几关、走了几分钟、干粮：以前不在关里时上沿写着这一行、这里不写；起上沿只写干粮，这里总是写
      box.append(el("p", "note", runLine(r)));
      o.pageNote?.(box, r);
      ui.renderHand(box, r);
      sayBox(box);
    }
    // 终局留着的时候插件那边已经不在这一关了：不摆「放弃这一关」
    if (!ahead) ui.renderFoot(box, r);
    // 没在下的时候：只写「险途」（≥ 1 档才写）；种子是调试用的，不给你看
    if (!(l && r.phase === "level") && r.serious >= 1) box.append(el("p", "note", `险途 ${r.serious} 档`));
  }

  // ── 她说的 ─────────────────────────────

  function sayBox(box) {
    const her = sayText();
    if (!her) return;
    // slip 两样：做错了记的机会（slipBox 画）；过关、没过直接是 slipNode 要的那一套（有 seal）
    if (her.slip) return box.append(her.slip.seal ? slipNode(her.slip) : slipBox(her));
    const p = el("p", `pr-say jr-say ${her.tone ?? ""}${lv()?.spec.boss && run()?.phase === "level" && her.tone !== "plain" && brushable(her.text) ? " jr-boss-say" : ""}`, her.text);
    p.setAttribute("aria-live", "polite");
    box.append(p);
  }

  /** 做错了的那张小笺（在题签里，她那一句的位置；web/slip.js）：摆着错的那一手时写「点一下棋盘回到题面」，回去了小笺留着、这一行不写。 */
  function slipBox(her) {
    const s = her.slip;
    return slipNode({
      seal: s.failed ? "败" : "错",
      cls: s.failed ? "failed" : "",
      marks: Array.from({ length: s.total }, (_, k) => (k < s.used ? "spent" : "")),
      left: s.failed ? "这一关没过" : s.forgiven ? "悔一手：这次不算" : `还能错 ${s.total - s.used} 次`,
      text: s.why,
      label: her.text,
      tip: !s.failed && o.oopsOpen?.() ? "点一下棋盘回到题面" : "",
    });
  }

  function sayText() {
    if (heard && heardAt > (say?.at ?? 0)) return heardOver(say, heard);
    return say;
  }

  function hear(text) {
    if (!text) return;
    heard = text;
    heardAt = Date.now();
  }

  // ── 给 main.js 的 ─────────────────────────────

  /** main.js 用的那一套（三种棋一样的）；extra 是各棋自己的（getter 照样留着），同名的盖过这里的。 */
  function expose(extra) {
    const api = {
      start,
      setData,
      fail: (why) => ui.fail(why),
      hear,
      sayText,
      renderPage,
      syncClock,
      get started() {
        return true;
      },
      get over() {
        return false;
      },
      get thinking() {
        return o.busy() || lv()?.state === "check";
      },
      get listMode() {
        return !(run()?.phase === "level" && lv());
      },
      get data() {
        return data;
      },
      statusText,
      modeLine,
      /** 这一关限你每手几秒（快手卡、限时的关主）：盘右边那一炷香照它烧（main.js 的 incenseNow）。没限时、没在下回 null。 */
      incense() {
        const l = lv();
        if (!l || l.state !== "ready" || !o.ticks(l)) return null;
        const per = l.clockMs || l.spec?.clockMs || 0;
        if (!(per > 0)) return null;
        const on = !!o.clockOn(l);
        return { left: on ? l.clockLeft : per, per, on };
      },
      renderActs,
      act,
      /** 终局留着时棋盘下沿那一行（main.js 的 renderGoHint，大字播完才出）：点哪儿往下走。 */
      goHint: () => (ahead ? `点「${goOnLabel()}」或棋盘往下走` : ""),
      // 终局的印：这一关下完（报过插件、盘上还摆着终局）写「过关」「未过」；关主那一关赢下、这一趟打通写「通关」
      seal: () => {
        const l = lv();
        if (!(l && l.state === "over-sent" && (l.g || l.pz) && l.result)) return "";
        return l.result !== "win" ? "未过" : cleared(l) ? "通关" : "过关";
      },
      /** 刚下完的这一关（main.js 起终局大字用，取一次就清）。 */
      takeEnd() {
        const e = endNew;
        endNew = null;
        return e;
      },
      drawBoard,
      renderPanel(box) {
        box.textContent = "";
        box.hidden = true;
      },
      click,
      down: () => false,
      move: () => false,
      up: () => false,
      leave() {},
      key,
      pause() {
        if (paused) return;
        paused = true;
        const l = lv();
        if (l?.t0) {
          l.base += performance.now() - l.t0;
          l.t0 = 0;
        }
        syncClock();
        o.halt();
        // 她在想、护短在算的那一步：接着时重来
        if (lv()?.state === "think" || lv()?.state === "guard") lv().state = "ready";
        if (lv()) report();
      },
      resume() {
        if (!paused) return;
        paused = false;
        const l = lv();
        if (l && (l.state === "ready" || l.state === "check")) {
          l.t0 = performance.now();
          l.turnAt = performance.now();
        }
        if (l?.g && !l.g.over && l.g.turn === l.g.her) o.herTurn();
      },
      stop() {
        if (lv()) report();
        dropLevel();
        if (ahead) {
          data = ahead;
          ahead = null;
        }
        o.onStop?.();
        sceneKey = null;
        clearTimeout(swapT);
        ctx.canvas.parentElement?.classList.remove("jr-swap", "jr-swap-fade");
        if (tickTimer) clearInterval(tickTimer);
        tickTimer = 0;
      },
      inProgress: () => false,
      backToList() {},
      resize: (px) => o.view.resize(px),
      refreshColors: () => o.view.refreshColors?.(),
      pointOf: (s) => o.view.pointOf(s),
      snapshot: () => {
        const r = run();
        const l = lv();
        return {
          mode: "journey",
          phase: r?.phase ?? "home",
          // 这一关的终局留着、插件推来的下一步还没换过去（点「接着走」才换）
          held: ahead ? (ahead.active?.phase ?? "home") : null,
          ask: l && r?.phase === "level" && l.state === "ready" ? o.levelAsk(true) : null,
          ...o.snap(r, l),
          say: sayText()?.text ?? null,
          cards: r?.cards ?? [],
          map: r ? r.map.layers.map((x) => x.map((n) => `${n.id}:${n.type}`)) : null,
          at: r?.at ?? null,
          offer: r?.offer ?? null,
          resumed,
          swap: lastSwap,
          // 这一关下完起的大字（过 / 胜 / 负），没下完是 null
          big: l?.big ?? null,
        };
      },
    };
    Object.defineProperties(api, Object.getOwnPropertyDescriptors(extra));
    return api;
  }

  /** 测试钩子里三种棋一样的几样（window.__boardGamesPrimer.test）。 */
  const testBase = {
    choose: (id) => ui.chooseNode(id),
    pick: (id) => ui.pickCard(id),
    serious: (n) => {
      ui.serious = n;
      ctx.render();
    },
    showLast: () => {
      ui.showLast = true;
      ctx.render();
    },
    armQuit: () => {
      ui.armQuit();
      ctx.render();
    },
  };

  return {
    ui,
    send,
    run,
    sayIt,
    sayOops,
    levelName,
    newLevel,
    settle,
    checkPuzzle,
    dropLevel,
    begin,
    levelMs,
    report,
    finish,
    runLine,
    syncClock,
    click,
    expose,
    testBase,
    get paused() {
      return paused;
    },
    get resumed() {
      return resumed;
    },
  };
}
