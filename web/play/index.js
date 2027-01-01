// @ts-check
// 对弈页的壳（docs/shared-layer-plan.md §3、S7）：一盘棋里各棋一样的那一套——每个局面的分析排队算、限时的钟、
// 难度和「棋逢对手」的梯子怎么挑、还能悔几次、上沿第二行的「对弈 · 难度 · 指点」、下沿三个按钮在下完 / 下着 / 换一手时
// 怎么摆、存下来再摆回来时共有的那几样。各棋的 *-play.js 只留自己的输入、画法和特例（围棋点目、象棋求和和揭棋、
// 五子棋禁手），从登记（web/games/<棋种>/index.js）拿 id 和引擎，叫 createPlay 拿这些。
// 不碰 DOM：按钮由页面给的 setBtn 摆，单测和契约测试能直接用。

import { findRung } from "../rungs.js";
import { createClock, variantsFor } from "../variants.js";

export const LEVEL_NAME = { easy: "陪你玩", normal: "认真下", hard: "不留手", adaptive: "棋逢对手" };
/** 一局能悔几次（null 不限）。「棋逢对手」照认真。 */
export const UNDOS = { easy: null, normal: 3, hard: 1, adaptive: 3 };
/** 她一手至少想这么久（太快了像没想）。 */
export const MIN_THINK_MS = 350;
/** 「棋逢对手」：她那边局势分 ≥ 这个时，把分析里保得住的几手（safe）交给她的搜索（docs/adaptive-level.md §4.4）。 */
export const SAFE_PCT = 90;
/** 试探局要换的一级：局面不平静最多顺延几手（§4.7）。 */
export const SWITCH_DELAY = 6;

/** 下完了的印（「胜」「负」「和棋」）。 */
export const sealOf = (result) => (!result ? "" : result.result === "you" ? "胜" : result.result === "her" ? "负" : "和棋");

/**
 * 等效果层上那一下播完再做：left() 回还剩几毫秒，还在播就排上 fn、回 true；没在播回 false（调用的接着做）。
 * who：谁在等（她走、分析）。同一个人再来等，换掉上一次；各等各的，分析来等不会顶掉她那一次（顶掉了她就再也不走了）。
 * @param {() => number} left
 */
export function createFxWait(left) {
  /** @type {Partial<Record<"her" | "analysis", ReturnType<typeof setTimeout>>>} */
  const timers = {};
  return (/** @type {"her" | "analysis"} */ who, /** @type {() => void} */ fn) => {
    const w = left();
    if (w <= 0) return false;
    clearTimeout(timers[who]);
    timers[who] = setTimeout(fn, w + 30);
    return true;
  };
}

/** 等着的分析（ctx.analysisHeld 说先别算时排上的）：resumeAnalysis 叫了再接着排。 */
const heldAn = new Set();
/** 先别算的那一下过去了（新局页开局时棋盘滑完）：排上的分析接着算。 */
export function resumeAnalysis() {
  const list = [...heldAn];
  heldAn.clear();
  for (const an of list) an.schedule();
}

/**
 * @param {import("../games/index.js").GameEntry} game 登记（用 id；梯子的记忆用 game.engine.newMemory）
 * @param {{ render(): void, busy(): boolean, tick?(): void, analysisHeld?(): boolean }} ctx
 * @param {import("./index.js").PlayHooks} hooks
 */
export function createPlay(game, ctx, hooks) {
  const kind = game.id;
  const h = hooks;

  // ── 分析：每个局面算一次（切片跑），前后两个局面都算完了那一手才报（emit）──────
  // raws[k]：下了 k 手以后那个局面的分析；waiters：等某个局面算完的；emitted：报过的手。
  const an = {
    /** @type {unknown[]} */
    raws: [],
    /** @type {{ k: number, fn: (raw: unknown) => void }[]} */
    waiters: [],
    /** @type {Set<number>} */
    emitted: new Set(),
    /** 正在算的 { k, cancel }，没有是 null。 @type {{ k: number, cancel: () => void } | null} */
    running: null,
    /** 挑下一个要算的局面接着算；哪一种棋不该算（暂停、她在想、看别的局……）由 blocked 说。 */
    schedule() {
      if (an.running || h.blocked(an.waiters.length > 0)) return;
      // 开局时棋盘正在滑：这时算完一个局面要重画整页，压在滑的那几帧上；等滑完（resumeAnalysis）再算
      if (ctx.analysisHeld?.()) {
        heldAn.add(an);
        return;
      }
      const k = h.next(an.raws);
      if (k < 0) return;
      const g = h.gen();
      an.running = {
        k,
        cancel: h.analyze(k, (raw) => {
          an.running = null;
          // 换了局、悔过棋：这个结果不要了，接着算别的（dropStale：五子棋这时不接着算）
          if (g === h.gen() && k <= h.moves()) an.got(k, raw);
          else if (h.dropStale) return;
          an.schedule();
        }),
      };
    },
    stop() {
      an.running?.cancel();
      an.running = null;
    },
    /** 换了局：全清。 */
    reset() {
      an.stop();
      an.raws = [];
      an.waiters = [];
      an.emitted.clear();
    },
    /** 悔棋退到 n 手：后面那几个局面的分析、报过的手不要了（keepWaiters：等着的留着，各自回来时自己看还算不算）。 */
    cut(n, { keepWaiters = false } = {}) {
      an.stop();
      an.raws.length = Math.min(an.raws.length, n + 1);
      for (const k of [...an.emitted]) if (k > n) an.emitted.delete(k);
      if (!keepWaiters) an.waiters = [];
    },
    /** 第 k 个局面算完了：报能报的手、叫等着它的。 */
    got(k, raw) {
      an.raws[k] = raw;
      if (k >= 1 && an.raws[k - 1]) an.emit(k);
      if (k + 1 <= h.moves() && an.raws[k + 1]) an.emit(k + 1);
      const ready = an.waiters.filter((w) => w.k === k);
      an.waiters = an.waiters.filter((w) => w.k !== k);
      for (const w of ready) w.fn(raw);
      ctx.render();
    },
    /** 等第 k 个局面算完（算完了马上叫）。 */
    when(k, fn) {
      if (an.raws[k]) return fn(an.raws[k]);
      an.waiters.push({ k, fn });
      an.schedule();
    },
    /** 第 k 手：前后两个局面都有了才报一次；最后一手下完一局就完了，「下了以后」是 null。 */
    emit(k) {
      const n = h.moves();
      if (an.emitted.has(k) || k > n || !an.raws[k - 1]) return;
      const after = k === n && h.ended() ? null : an.raws[k];
      if (after === undefined) return;
      an.emitted.add(k);
      h.emit(k, an.raws[k - 1], after);
    },
    /** 换一手：原来那一局算好的分析接着用，摆好的前 n 手不再报。 */
    carry(raws, n) {
      (raws ?? []).forEach((r, j) => j <= n && r && (an.raws[j] = r));
      an.seen(n);
    },
    /** 前 n 手早就报过了（摆回来的、换一手摆好的）。 */
    seen(n) {
      for (let j = 1; j <= n; j++) an.emitted.add(j);
    },
  };

  // ── 限时的钟：轮到你走表，暂停、看别的局时停住，别的时候停 ──────
  const limitOn = () => {
    const v = h.blitzMs();
    return typeof v === "object" ? v : null;
  };
  const clock = createClock({ onTick: () => ctx.tick?.(), onOut: () => h.timeUp?.(), kind, limit: limitOn });
  /** 限时的钟整局挂着（出印）：轮到她只停表，你走了一手、悔了棋下一手给满；blitzMs 回数字的（旧的每手快棋）一停就清。 */
  let runMoves = -1;
  // 摆回封着的局：剩的就是这一手的，别当成又走了一手给满
  const holdRaw = clock.hold;
  clock.hold = (ms) => {
    holdRaw(ms);
    runMoves = h.moves();
  };
  /** main.js 每次 render 叫一次，跟着局面对一遍。 */
  function syncClock() {
    if (!h.clockOn()) {
      if (!clock.persistent) return clock.stop();
      if (h.ended()) return clock.stop();
      clock.pause();
      if (h.moves() !== runMoves) {
        runMoves = h.moves();
        clock.moved();
      }
      return clock.turn(false);
    }
    clock.turn(true);
    if (h.held()) return clock.pause();
    if (clock.left === null) {
      runMoves = h.moves();
      clock.start(h.blitzMs());
    } else {
      if (clock.persistent && h.moves() !== runMoves) {
        runMoves = h.moves();
        clock.moved();
      }
      clock.resume();
    }
  }

  // ── 难度、梯子 ──────
  /**
   * 这一局照什么难度下。指点是对弈里的开关、和难度各管各的：挑了别的那一档照那一档；挑了「棋逢对手」的（启蒙、换一手也是）
   * 她用「手下留情」那档，有水平分时落子用插件给的、比你高 2 级的那一级（rungs 里定）。shownLevel：指点局上沿照挑的写。
   */
  function levels(prefs, { mode, primer = false, branch = false }) {
    const pick = prefs.level in LEVEL_NAME ? prefs.level : null;
    const ownGuide = mode === "guide" && !primer && !branch;
    const guideOwn = ownGuide && !!pick && pick !== "adaptive";
    return {
      guideOwn,
      shownLevel: ownGuide && pick ? pick : null,
      level: mode === "guide" && !guideOwn ? "easy" : (pick ?? "normal"),
    };
  }

  /** 「棋逢对手」：照插件推来的那一级下（还没推来照 fallback）；指点里她落子用插件给的那一级。plan 是 null 就都不用。 */
  function rungs({ level, mode, guideOwn, plan, fallback }) {
    return {
      gameRung: level === "adaptive" ? (plan?.rung && findRung(kind, plan.rung) ? plan.rung : fallback) : null,
      guideRung: mode === "guide" && !guideOwn && plan?.guide && findRung(kind, plan.guide) ? plan.guide : null,
    };
  }

  /**
   * 指点局中途退出（围棋、象棋的 leaveGuide）：她照平常那一档下——新局页挑的那一档；挑了「棋逢对手」的照插件推来的那一级。
   * size：围棋「棋逢对手」只有 9 路，别的路数按认真。
   */
  function leaveLevel(prefs, { plan, fallback, size = 9 }) {
    let level = prefs.level in LEVEL_NAME ? prefs.level : "normal";
    if (kind === "go" && level === "adaptive" && size !== 9) level = "normal";
    const { gameRung } = rungs({ level, mode: "play", guideOwn: false, plan, fallback });
    return { level, gameRung };
  }

  /** 摆回来的 leftGuide（退出指点时记的：开局那一档、那时悔过几次）；不像样的当没退出过。 */
  function thawLeft(s) {
    const l = s?.leftGuide;
    return l && typeof l === "object" && l.level in LEVEL_NAME ? { level: l.level, undos: Number(l.undos) || 0 } : null;
  }

  /** 还能悔几次（null 不限）：指点不限；不许悔棋的花样是 0；bonus：围棋 19 路每 50 手多给的。 */
  function undosLeft({ mode, level, lockUndo, used, bonus = 0 }) {
    const base = mode === "guide" ? null : lockUndo ? 0 : UNDOS[level];
    if (base === null || base === undefined) return null;
    return Math.max(0, base + bonus - used);
  }

  /** 上沿第二行打头那一段：「对弈 · 认真」「对弈 · 认真 · 指点」；name 给了就替掉难度的名字（象棋的「最强」）。 */
  function levelLine({ guide, level, guideLevel = level, name = null }) {
    return guide ? `对弈 · ${LEVEL_NAME[guideLevel] ?? "认真下"} · 指点` : `对弈 · ${name ?? LEVEL_NAME[level] ?? "认真下"}`;
  }

  // ── 下沿三个按钮 ──────
  /**
   * 一局里那三个按钮（不算换一手、亲手下、点目这些各棋自己的）。下完了：复盘 · 再来一局（启蒙那一盘回课表）；
   * 下着：悔棋（还剩几次）· 提示（指点）或认负 · 开始 / 求和（back：启蒙那一盘第三个就是「回课表」）。
   */
  function renderActs(a1, a2, a3, setBtn, s) {
    if (s.started && s.over) {
      // 启蒙那一盘不复盘
      setBtn(a1, "复盘", { on: !s.primer && s.moves > 0 });
      setBtn(a2, "", { on: false });
      setBtn(a3, s.primer ? "回课表" : "再来一局", { primary: true });
      return;
    }
    const left = s.undosLeft;
    setBtn(a1, left === null ? "悔棋" : `悔棋（${left}）`, { disabled: !s.canUndo });
    if (s.started && s.guide) setBtn(a2, "提示", { disabled: !s.canHint, title: "标一两个推荐点，她讲为什么（H）" });
    else setBtn(a2, "认负", { disabled: !s.started });
    // 下着时第三个是「求和」（main.js 的 askDrawSlip 接；还没走子灰着）
    setBtn(a3, s.back ? "回课表" : !s.started ? "开始" : "求和", { primary: !s.started, disabled: !s.back && s.started && !s.moves });
  }

  /** 换一手的那一盘：悔棋 · 提示 · ‹ 回到复盘（undo、hint 是各棋算好的 setBtn 选项）。 */
  function branchActs(a1, a2, a3, setBtn, { undoLabel = "悔棋", undo, hint, over }) {
    setBtn(a1, undoLabel, undo);
    setBtn(a2, "提示", hint);
    setBtn(a3, "‹ 回到复盘", { primary: over });
  }

  /** 点了第 k 个按钮（renderActs 摆的那一套）：回 "review"、"new" 交给 main.js，别的自己办了回 null。 */
  function act(k, s, { takeBack, hint, resign }) {
    if (s.over && k === 1) return s.primer ? null : "review";
    if (k === 1) takeBack();
    else if (k === 2) s.started && s.guide && !s.over ? hint() : resign();
    else return "new";
    return null;
  }

  /** 换一手的那一盘点了第 k 个按钮。 */
  function branchAct(k, over, { takeBack, hint, backToReview }) {
    if (k === 3) backToReview?.();
    else if (over) return null;
    else if (k === 1) takeBack();
    else if (k === 2) hint();
    return null;
  }

  // ── 存下来、摆回来（关了窗、Cirra 重开）共有的那几样 ──────
  function freezeCommon(s) {
    return {
      herColor: s.herColor,
      level: s.level,
      mode: s.mode,
      primer: s.primer,
      vars: s.vars,
      lockUndo: s.lockUndo,
      gameRung: s.gameRung,
      guideRung: s.guideRung,
      undosUsed: s.undosUsed,
      intercepts: s.intercepts,
      mimicUsed: s.mimicUsed,
      lowRun: s.lowRun,
      ...(s.leftGuide ? { leftGuide: s.leftGuide } : {}),
      clockLeft: clock.left,
    };
  }

  /** 照 freezeCommon 摆回来：认不得的值退回默认；梯子的记忆重开；钟停在存下时那一格。 */
  function thawCommon(s, { fallback }) {
    const level = s.level in LEVEL_NAME ? s.level : "normal";
    clock.hold(s.clockLeft);
    return {
      level,
      primer: !!s.primer,
      vars: s.vars && typeof s.vars === "object" ? { mirror: !!s.vars.mirror, blitz: !!s.vars.blitz, series: !!s.vars.series, renju: false } : variantsFor(kind, {}, {}),
      lockUndo: !!s.lockUndo,
      gameRung: typeof s.gameRung === "string" && findRung(kind, s.gameRung) ? s.gameRung : level === "adaptive" ? fallback : null,
      guideRung: typeof s.guideRung === "string" && findRung(kind, s.guideRung) ? s.guideRung : null,
      rungMemory: newMemory(),
      undosUsed: Number(s.undosUsed) || 0,
      intercepts: Number(s.intercepts) || 0,
      mimicUsed: Number(s.mimicUsed) || 0,
      lowRun: Number(s.lowRun) || 0,
      leftGuide: s.mode === "guide" ? null : thawLeft(s),
    };
  }

  const newMemory = () => /** @type {{ newMemory?: () => unknown }} */ (game.engine)?.newMemory?.() ?? null;

  return { kind, an, clock, syncClock, levels, rungs, leaveLevel, undosLeft, levelLine, renderActs, branchActs, act, branchAct, freezeCommon, thawCommon, newMemory };
}
