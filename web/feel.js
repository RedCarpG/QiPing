// @ts-check
// 手感的效果层（「E1 基础」，设计 docs/board-games-feel.md §4、§6 E1、§11；样子见 docs/board-games-ui.md「手感基础」）。
// 棋盘上面叠一张效果 canvas（#fx，和 #board 同一个坐标，四边多出 FX_BLEED），后面的 PR（拿起和落下、终局大字、关键时刻、吃子）都往这里加「一下」：
//   feel.play({ dur, frame(c, t), done?() })：t 是这一下开始以后过了多少毫秒（0 … dur）；frame 每一帧从头画（效果层每帧先清空）。
//   c.g、c.W、c.H：效果 canvas 的 2d 和大小（CSS 像素，和棋盘同一个坐标）；c.motion：「normal」「less」「off」（web/motion.js）；
//   c.tremble(at, amp, dur)：棋盘一颤（web/feel-physics.js 的 tremble，≤ 3 像素；只在「正常」时有，只动棋盘那一层）；
//   c.big：大字层（见下）。done() 在这一下播完（或被跳到最后）时叫一次：把最后的样子交回棋盘、DOM。
// 规矩（§4.3、§4.6）：
//   - 只在有效果时转一个 rAF，没效果时 0 次；同一时刻几下一起播，共用这一个 rAF。
//   - finish()：所有正在播的跳到最后一帧（frame(c, dur) 再 done()），停掉。窗口藏起来（visibilitychange）、宿主 onPause、
//     点一下棋盘或任何按钮（先跳到最后，再照常处理那一下）、按 Esc（正在播时这一下只用来跳过）都调它（bindFinish）。
//   - 动效「关」：play() 直接画最后一帧、叫 done()，不转 rAF；「少」：效果自己照 c.motion 不提、不弹、不浮，一颤这里就不给。
//   - 效果层、大字层都是 aria-hidden、pointer-events: none（style.css），不拿焦点；读屏念的字照旧在上沿、侧边栏。
// 大字层（#big，C 的终局大字在 E4 用）：#stage 里一张自己的 canvas，不跟着棋盘一颤；化开只改 CSS 的 opacity / filter / transform
// （走合成器，不在 canvas 上模糊）。c.big.g 画字，c.big.style({ opacity, filter, transform }) 化开；这一下完了自动清掉、样式复原。
// 颜色从主题变量读（feel.colors()，换主题、深浅色时 refresh()）。
// 挂着的效果（「E2」：象棋选着的子、准备落子的悬停）：feel.hold(key, { frame(c, t) → 静了没有 })，一直画到 release(key)。
//   t 从挂上那一刻算；同一个 key 再 hold 只换 frame、不重新计时（换点时被弹簧带过去要接着走）。frame 回 true 表示「这一帧和下一帧一样」，
//   所有挂着的都静了、又没有在播的「一下」时 rAF 停下（「少」时悬停只悬着不漂：画一次就停）；release 以后没别的就 0 帧。
//   挂着的画在「一下」底下；finish() 不管挂着的（它们是状态，不是动画）。play() 回一个 { end() }：只把这一下跳到最后。
// 「关」时静着停一会儿（「E4」终局大字）：play({ …, still: 毫秒, stillFrame(c) })——动效「关」时不播，stillFrame 画一次静态的样子
//   （大字层上），停 still 毫秒后撤掉（不淡出、不转 rAF），再 done()。finish()（点一下、Esc）也把它撤掉。remaining()：正在播的还要多久。
//「E5」关键时刻加了三样：
//   play({ lead: true })：这一下要整段播完才起终局大字（关键一手 +「敲」、将死那一下的将军）；remaining("lead") 只算这种。
//   c.plate({ filter, opacity })：棋盘那一层（#board 和盘面的淡墨，createFeel 的 plate）的 CSS——大错被拦的景深（模糊走合成器，不在 canvas 里糊）；
//     这一下完了（播完、跳过）自动复原。c.sink(dy)：棋盘层往下沉几像素（负的终局，≤ 3），和一颤叠在一起，「少」「关」时不给。
//「L4」：play({ tail: true })：尾巴（象棋将军的硝烟慢慢淡）——不算进 remaining()，终局大字、她落子都不等它。
//「E3」吃子：飞行层（#fly，盖住整个窗口的一张 canvas，createFeel 的 fly）——围棋被提的子飘进侧边栏要飞出棋盘。
//   c.fly：{ g, x0, y0 }（坐标是窗口的 CSS 像素；x0、y0 是棋盘画布左上角在窗口里的位置，棋盘上的点 + 它就是窗口里的点）；
//   用到才按窗口大小建、每帧先清空，没在用时是空的。不跟着棋盘一颤。没有飞行层时 c.fly 是 null（效果自己退回棋盘上）。

import { motion as currentMotion } from "./motion.js";
import { TREMBLE_MAX, tremble } from "./feel-physics.js";

/** 粒子（web/feel-dust.js）：效果层一帧最多几颗（c.spend 按这个发，几下一起播时先到先得）。 */
export const GRAINS_MAX = 48;

/** 预热贴上去的那一个像素多久以后擦（毫秒）：隔开至少一帧。 */
export const WARM_CLEAR = 60;

/** 当场那一帧画了超过这么久（毫秒，约两帧）算卡了：刚起的那几下从画完算起（见 play）；头一个 rAF 来得晚过这么久也一样（见 tick）。 */
export const SLOW_FIRST = 34;
/** 一帧（毫秒）：头一个 rAF 来得晚时，刚起的那几下只当已经走了这么一帧。 */
const FRAME_MS = 16;

/** 效果用到的主题变量（都在 web/theme.css 和三份 options 里）。 */
const VARS = {
  text: "--text",
  muted: "--muted",
  accent: "--accent",
  vermilion: "--vermilion",
  good: "--good",
  win: "--win",
  winUnder: "--win-under",
  inkHill: "--ink-hill",
  sheet: "--sheet-bg",
  shadow: "--stone-shadow",
  rim: "--lift-rim",
  paper: "--paused-bg",
  endWash: "--end-wash",
};

/**
 * @typedef {import("./feel.js").Effect & { now?: number, plates?: boolean }} Effect
 * @param {{ fx: HTMLCanvasElement, big?: HTMLCanvasElement | null, shake?: HTMLElement[], motion?: () => string,
 *   raf?: (f: FrameRequestCallback) => number, caf?: (id: number) => void, now?: () => number, dpr?: () => number, onFinish?: () => void }} o
 */
/**
 * 效果层往棋盘外多出这么一圈（CSS 像素）：边上那一路的子拿在手上、抬起、落下、碎开时伸出棋盘的那半边不被画布切掉。
 * 坐标照旧是棋盘的（0,0 是棋盘左上角），画布本身往左上挪 FX_BLEED。
 */
export const FX_BLEED = 64;

export function createFeel(o) {
  const fx = o.fx;
  const g = fx.getContext("2d");
  /** 整张效果层清空（连棋盘外那一圈）。 */
  const clearFx = () => {
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, fx.width, fx.height);
    g.restore();
  };
  const big = o.big ?? null;
  const bg = big ? big.getContext("2d") : null;
  const fly = o.fly ?? null;
  const flg = fly ? fly.getContext("2d") : null;
  let flyDirty = false;
  let FW = 0;
  let FH = 0;
  const shakeEls = o.shake ?? [];
  const plateEls = o.plate ?? shakeEls.slice(0, 1);
  let plated = false;
  const motionOf = o.motion ?? currentMotion;
  const raf = o.raf ?? ((f) => requestAnimationFrame(f));
  const caf = o.caf ?? ((id) => cancelAnimationFrame(id));
  const now = o.now ?? (() => performance.now());
  /** 定时器（预热擦像素用；测试给假的）。 */
  const later = o.later ?? ((f, ms) => setTimeout(f, ms));
  const dprOf = o.dpr ?? (() => (typeof window !== "undefined" && window.devicePixelRatio) || 1);
  let W = 0;
  let H = 0;
  /** @type {(Effect & { t0: number, m: string })[]} */
  let running = [];
  /** 挂着的：key → { frame, t0, settled } */
  const holds = new Map();
  let frame = 0;
  /** 跑过几帧（给测试看：没效果时一直是 0）。 */
  let ticks = 0;
  let colors = null;
  let bigDirty = false;
  let shook = false;
  /** 「关」时静着停的（E4）：{ e, timer } */
  const stills = new Set();

  function readColors() {
    const s = typeof getComputedStyle === "function" ? getComputedStyle(fx) : null;
    /** @type {Record<string, string>} */
    const c = {};
    for (const [k, v] of Object.entries(VARS)) c[k] = s?.getPropertyValue(v).trim() ?? "";
    return c;
  }

  const bigApi = bg && {
    get g() {
      bigDirty = true;
      return bg;
    },
    get W() {
      return W;
    },
    get H() {
      return H;
    },
    el: big,
    clear: () => bg.clearRect(0, 0, W, H),
    /** 化开：只改 CSS（opacity、filter、transform），不重画。 */
    style({ opacity = "", filter = "", transform = "" } = {}) {
      bigDirty = true;
      big.style.opacity = opacity === "" ? "" : String(opacity);
      big.style.filter = filter;
      big.style.transform = transform;
    },
  };

  /** 飞行层：用到才按窗口大小建（每帧先清空，见 drawAll）。 */
  function flyOf() {
    if (!fly || !flg || typeof window === "undefined") return null;
    const w = Math.max(1, Math.floor(window.innerWidth));
    const h = Math.max(1, Math.floor(window.innerHeight));
    const dpr = dprOf();
    if (w !== FW || h !== FH || fly.width !== Math.round(w * dpr)) {
      FW = w;
      FH = h;
      fly.width = Math.round(w * dpr);
      fly.height = Math.round(h * dpr);
      fly.style.width = `${w}px`;
      fly.style.height = `${h}px`;
      flg.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    flyDirty = true;
    const r = fx.getBoundingClientRect();
    return { g: flg, x0: r.left + FX_BLEED, y0: r.top + FX_BLEED, W: FW, H: FH };
  }
  function clearFly() {
    if (!flyDirty || !flg) return;
    flg.clearRect(0, 0, FW, FH);
    flyDirty = false;
  }

  /** 一下的上下文（每帧新给：一颤按这一下自己的时间算）。pool：这一帧还能画几颗粒子（同一帧的几下共用）。 */
  function ctxOf(e, acc, pool = { left: GRAINS_MAX }) {
    let fl;
    return {
      /** 要画 n 颗粒子：回这一帧还准画几颗（≤ n）。 */
      spend(n) {
        const k = Math.max(0, Math.min(n | 0, pool.left));
        pool.left -= k;
        return k;
      },
      get fly() {
        if (fl === undefined) fl = flyOf();
        return fl;
      },
      g,
      W,
      H,
      motion: e.m,
      colors: colors ?? (colors = readColors()),
      big: bigApi,
      tremble(at, amp, dur = 220) {
        if (e.m !== "normal") return;
        const [dx, dy] = tremble(e.now, at, amp, dur);
        acc[0] += dx;
        acc[1] += dy;
      },
      sink(dy) {
        if (e.m !== "normal") return;
        acc[1] += Math.max(-TREMBLE_MAX.amp, Math.min(TREMBLE_MAX.amp, dy));
      },
      plate({ filter = "", opacity = "" } = {}) {
        plated = true;
        e.plates = true;
        for (const el of plateEls) {
          el.style.filter = filter;
          el.style.opacity = opacity === "" ? "" : String(opacity);
        }
      },
    };
  }

  function clearPlate() {
    if (!plated) return;
    plated = false;
    for (const el of plateEls) {
      el.style.filter = "";
      el.style.opacity = "";
    }
  }

  function applyShake(acc) {
    const m = TREMBLE_MAX.amp;
    const dx = Math.max(-m, Math.min(m, acc[0]));
    const dy = Math.max(-m, Math.min(m, acc[1]));
    const v = dx || dy ? `${dx.toFixed(2)}px ${dy.toFixed(2)}px` : "";
    if (!v && !shook) return;
    shook = !!v;
    for (const el of shakeEls) el.style.translate = v;
  }

  /** 挂着的全画到 at（静了的记下来）。 */
  function drawHolds(at) {
    const m = motionOf();
    for (const hd of holds.values()) {
      // 挂着的也能画到飞行层（你拈子：悬停那颗子从罐里飞到手上，飞得出棋盘）
      let fl;
      const c = {
        g,
        W,
        H,
        motion: m,
        colors: colors ?? (colors = readColors()),
        big: bigApi,
        tremble() {},
        get fly() {
          if (fl === undefined) fl = flyOf();
          return fl;
        },
      };
      hd.settled = !!hd.frame(c, Math.max(0, at - hd.t0));
    }
  }
  const restless = () => [...holds.values()].some((hd) => !hd.settled);

  /** 这些一下全画到 t（或最后），返回播完了的。 */
  function drawAll(at, toEnd) {
    clearFx();
    clearFly();
    drawHolds(at);
    const acc = [0, 0];
    const over = [];
    const pool = { left: GRAINS_MAX };
    for (const e of running) {
      const t = toEnd ? e.dur : Math.min(e.dur, Math.max(0, at - e.t0));
      e.now = t;
      e.frame(ctxOf(e, acc, pool), t);
      if (t >= e.dur) over.push(e);
    }
    applyShake(toEnd ? [0, 0] : acc);
    return over;
  }

  function settle(over) {
    running = running.filter((e) => !over.includes(e));
    for (const e of over) e.done?.();
    if (over.some((e) => e.plates) && !running.some((e) => e.plates)) clearPlate();
    if (!running.length) {
      clearPlate();
      clearFly();
      clearFx();
      drawHolds(now());
      applyShake([0, 0]);
      if (bigDirty && bigApi) {
        bigApi.clear();
        bigApi.style();
        bigDirty = false;
      }
    }
  }

  function tick() {
    frame = 0;
    ticks++;
    const t = now();
    showStarts(t);
    // 转着时相邻两帧隔了多久：超过 50 毫秒的记下来，调试页「看数」用——显卡那边卡（现编管线）时页面主线程闲着，
    // 浏览器的长帧报告看不到，只有这里看得到。不另排 rAF：只在本来就转着时量
    if (lastTick && t - lastTick > 50) {
      gaps.push({ at: t, ms: t - lastTick });
      if (gaps.length > 20) gaps.shift();
    }
    lastTick = t;
    settle(drawAll(t, false));
    if (running.length || restless()) frame = raf(tick);
    else lastTick = 0;
  }
  /**
   * 刚起、还没在屏上露过面的几下（play 记下）；露面以后要做的事（onStart：[哪一下, 做什么]）。
   * 标了 anchor 的（象棋将军那一下）头一个 rAF 来的时候对一次时：起了以后同一段脚本里往往还有活（棋盘重画、光照层合成和算光、
   * 显卡交这一帧），到头一个看得见的帧已经过了很久时，从这一帧算起（只当走了一帧）——不然开头（拿起、走过去）整段被吞掉，
   * 子直接出现在落点上再播后面的。对完时再做 onStart 排的事（声音照对过的时间排，和画面对得上）。
   */
  const fresh = new Set();
  /** 已经在屏上露过面的。 */
  const shown = new WeakSet();
  /** 最近起的那一下（onStart 跟着它）。 */
  let newest = /** @type {any} */ (null);
  /** @type {[any, (lag: number) => void][]} */
  let starts = [];
  function showStarts(/** @type {number} */ t) {
    for (const e of running) shown.add(e);
    if (fresh.size) {
      for (const e of fresh) {
        const late = t - e.t0 - FRAME_MS;
        if (late > SLOW_FIRST) e.t0 += late;
      }
      fresh.clear();
    }
    if (!starts.length) return;
    const list = starts;
    starts = [];
    for (const [e, cb] of list) {
      try {
        cb(Math.max(0, t - e.t0));
      } catch (err) {
        console.error(err);
      }
    }
  }
  /** 上一帧的时刻（停着时 0）；转着时超过 50 毫秒的帧间隔（最多留 20 个）。 */
  let lastTick = 0;
  const gaps = [];
  const spin = () => {
    if (!frame) {
      lastTick = now();
      frame = raf(tick);
    }
  };

  /** 播一下。动效「关」时直接到最后（画最后一帧、done），不转 rAF。 @param {Effect} effect */
  function play(effect) {
    const m = motionOf();
    const e = { ...effect, t0: now(), m, now: 0 };
    const handle = {
      /** 只把这一下跳到最后（别的照播）。 */
      end() {
        if (!running.includes(e)) return;
        const t = e.dur;
        e.now = t;
        e.frame(ctxOf(e, [0, 0]), t);
        settle([e]);
        if (running.length) drawAll(now(), false);
      },
      live: () => running.includes(e),
    };
    if (m === "off" && effect.stillFrame && bigApi) {
      const s = { e, timer: 0 };
      handle.end = () => endStill(s);
      handle.live = () => stills.has(s);
      for (const old of [...stills]) endStill(old);
      bigApi.clear();
      bigApi.style();
      effect.stillFrame(ctxOf(e, [0, 0]));
      bigDirty = false;
      s.timer = setTimeout(() => endStill(s), effect.still ?? 1200);
      stills.add(s);
      return handle;
    }
    if (m === "off") {
      const keep = running;
      running = [e];
      settle(drawAll(0, true));
      running = keep;
      if (running.length) drawAll(now(), false);
      return handle;
    }
    running.push(e);
    if (e.anchor) fresh.add(e);
    newest = e;
    // 当场先画一帧：棋盘这一刻已经不画拿起来的子了，等到下一个 rAF 才画，中间会空一帧（连五那五颗、被带动的邻子一闪）
    const t1 = now();
    drawAll(t1, false);
    // 这一帧画得久（头一回要现做一批子的小图：将军把将和附近二三十颗子都拿到效果层上，光照层开着时每颗现算一遍光）：
    // 这段时间里画面是停着的，没人看见。刚起的这几下从画完算起，不然下一帧已经过了这么久，开头（拿起、走过去）整段被吞掉，
    // 子直接出现在落点上再播后面的。
    const spent = now() - t1;
    if (spent > SLOW_FIRST) for (const r of running) if (t1 - r.t0 < SLOW_FIRST) r.t0 += spent;
    spin();
    return handle;
  }

  /** 挂上一个一直在的效果（见文件头）。 @param {string} key @param {{ frame(c: any, t: number): boolean | void }} spec */
  function hold(key, spec) {
    const hd = holds.get(key);
    if (hd) hd.frame = spec.frame;
    else holds.set(key, { frame: spec.frame, t0: now(), settled: false });
    if (running.length) return void (frame || spin());
    clearFx();
    drawHolds(now());
    if (restless()) spin();
  }

  /** 取下挂着的（没有就什么也不做）。 */
  function release(key) {
    if (!holds.delete(key)) return;
    if (running.length) return;
    clearFx();
    drawHolds(now());
    if (!restless() && frame) {
      caf(frame);
      frame = 0;
    }
  }

  /** 「关」时静着停的撤掉（大字层清空），叫 done()。 */
  function endStill(s) {
    if (!stills.delete(s)) return;
    clearTimeout(s.timer);
    if (!running.length && bigApi) {
      bigApi.clear();
      bigApi.style();
    }
    s.e.done?.();
  }

  /** 正在播的全跳到最后一帧、停掉。有在播的回 true。 */
  function finish() {
    // 等着露面再排的（onStart）先排上，下面照常跳过（和起的时候就排上的一样）
    showStarts(now());
    // 声音：还没响的不再补响（web/sound.js 的 skip）
    o.onFinish?.();
    const had = stills.size > 0;
    for (const s of [...stills]) endStill(s);
    if (!running.length) return had;
    if (frame) caf(frame);
    frame = 0;
    settle(drawAll(0, true));
    if (restless()) spin();
    return true;
  }

  /**
   * 预热：显卡第一次碰到某种画法（渐变、贴图、合成方式……）要当场编着色器管线，一次一两百毫秒，整个画面停住——
   * 第一次拿起、落下一颗子时就是这一下。闲着时先照真的样子画一遍：画在一张和效果层一样大的离屏画布上（不裁剪：显卡的管线按画的是
   * 什么形状分，裁剪到一个像素里，圆就成了方块，编的是另一条），再裁剪到 (x, y) 那一个设备像素里贴到效果层上——贴的时候浏览器先把
   * 离屏那张交给显卡画，管线就照真的样子编好了。几样（flat / tilt，见 feel-hand.js 的 rehearse）各用一张离屏画布，各是各的渲染通道。
   * 60 毫秒以后（隔开至少一帧；用定时器，不排 rAF——静着 0 帧）再擦掉效果层上那一个像素（一个像素停几帧，看不出来）；
   * 擦的时候有挂着的照旧重画挂着的；正在播的那一下自己每帧整张重画，不用擦。正在播、动效「关」、还没有大小、建不出画布时不做，回 false。
   * @param {number} x @param {number} y 棋盘坐标（CSS 像素）
   * @param {(g: CanvasRenderingContext2D) => void} drawIt  在棋盘坐标里画（已经乘好 dpr）
   */
  function warm(x, y, drawIt) {
    if (running.length || stills.size || motionOf() === "off" || !W || !H) return false;
    const sc = makeCanvas();
    if (!sc) return false;
    const dpr = dprOf();
    sc.width = fx.width;
    sc.height = fx.height;
    const sg = sc.getContext("2d");
    sg.setTransform(dpr, 0, 0, dpr, FX_BLEED * dpr, FX_BLEED * dpr);
    drawIt(sg);
    const px = Math.min(fx.width - 1, Math.max(0, Math.floor((x + FX_BLEED) * dpr)));
    const py = Math.min(fx.height - 1, Math.max(0, Math.floor((y + FX_BLEED) * dpr)));
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.beginPath();
    g.rect(px, py, 1, 1);
    g.clip();
    g.drawImage(sc, 0, 0);
    g.restore();
    warmAt.push([px, py]);
    scratch.push(sc);
    if (!warmFrame) warmFrame = later(clearWarm, WARM_CLEAR) || 1;
    return true;
  }
  /** 预热用过的离屏画布（擦的时候放掉）。 */
  const scratch = [];
  const makeCanvas = o.canvas ?? (() => (typeof document !== "undefined" ? document.createElement("canvas") : null));
  /** 预热贴上去、还没擦的像素（设备像素）；擦它们的定时器。 */
  const warmAt = [];
  let warmFrame = 0;
  function clearWarm() {
    warmFrame = 0;
    const at = warmAt.splice(0);
    // 离屏画布已经交给显卡画过了：放掉
    for (const c of scratch.splice(0)) c.width = c.height = 0;
    // 正在播：那一下每帧先整张清空，用不着擦（擦一个像素反倒会擦掉它画的）
    if (!at.length || running.length) return;
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    for (const [x, y] of at) g.clearRect(x, y, 1, 1);
    g.restore();
    if (holds.size) {
      clearFx();
      drawHolds(now());
    }
  }

  /** 改了大小：大字层跟棋盘一样大，效果层四边再多 FX_BLEED（CSS 像素）。 */
  function resize(w, h = w) {
    W = Math.max(1, Math.floor(w));
    H = Math.max(1, Math.floor(h));
    const dpr = dprOf();
    for (const [cv, cg, pad] of [
      [fx, g, FX_BLEED],
      [big, bg, 0],
    ]) {
      if (!cv || !cg) continue;
      cv.width = Math.round((W + 2 * pad) * dpr);
      cv.height = Math.round((H + 2 * pad) * dpr);
      cv.style.width = `${W + 2 * pad}px`;
      cv.style.height = `${H + 2 * pad}px`;
      if (pad) cv.style.left = cv.style.top = `${-pad}px`;
      cg.setTransform(dpr, 0, 0, dpr, pad * dpr, pad * dpr);
    }
    if (running.length) drawAll(now(), false);
    else if (holds.size) {
      clearFx();
      drawHolds(now());
    }
  }

  return {
    play,
    finish,
    hold,
    release,
    /** 挂着的有没有这个。 */
    holding: (key) => holds.has(key),
    /** 挂着的这个挂了多久（毫秒；没挂着回 0）：换点时弹簧从这一刻接着走。 */
    holdT: (key) => {
      const hd = holds.get(key);
      return hd ? Math.max(0, now() - hd.t0) : 0;
    },
    resize,
    warm,
    /**
     * 刚起的这一下在屏上露面时（头一个 rAF，对过时以后）再做 cb(lag)：lag 是这一下那时已经走了多少毫秒（排声音时从命中的时刻里减掉）。
     * 没有刚起、还没露面的（动效「关」、没起效果）当场做，lag 是 0。
     * @param {(lag: number) => void} cb
     */
    onStart(cb) {
      const e = newest;
      if (!e || !running.includes(e)) return void cb(0);
      if (shown.has(e) || !frame) return void cb(Math.max(0, now() - e.t0));
      starts.push([e, cb]);
    },
    /** 有效果在播（「关」时静着停的也算）。 */
    busy: () => running.length > 0 || stills.size > 0,
    /** 正在播的还要多久播完（毫秒；没有回 0）：终局大字等最后一手落定用。 */
    remaining: (tag) => running.reduce((m, e) => ((tag === "lead" && !e.lead) || e.tail ? m : Math.max(m, e.dur - Math.max(0, now() - e.t0))), 0),
    /** rAF 转着没有（测试看：没效果时一直是 false）。 */
    spinning: () => frame !== 0,
    /** 一共跑过几帧。 */
    ticks: () => ticks,
    /** 转着时超过 50 毫秒的帧间隔（调试页「看数」）：{ at（now() 的时刻）, ms }，最多 20 个。 */
    gaps: () => gaps.slice(),
    colors: () => colors ?? (colors = readColors()),
    /** 换了主题、深浅色：下一帧重新读颜色。 */
    refresh: () => {
      colors = null;
    },
  };
}

/**
 * 什么时候跳到最后（§4.3、§4.6）：窗口藏起来；点一下棋盘或任何按钮（先跳到最后，再照常处理那一下）；按 Esc（正在播时这一下只用来跳过）。
 * 宿主的 onPause 由 main.js 接（它要先停别的）。返回解绑的函数。
 * @param {{ finish(): boolean }} feel
 * @param {{ doc?: Document, board?: Element | null }} [o]
 */
export function bindFinish(feel, { doc = document, board = null } = {}) {
  const onVis = () => {
    if (doc.hidden) feel.finish();
  };
  const onDown = (e) => {
    const t = /** @type {Element | null} */ (e.target);
    if (!t || typeof t.closest !== "function") return;
    if ((board && (t === board || board.contains(t))) || t.closest("button, [role=radio], [role=button]")) feel.finish();
  };
  const onKey = (e) => {
    if (e.key !== "Escape") return;
    if (feel.finish()) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  };
  doc.addEventListener("visibilitychange", onVis);
  doc.addEventListener("pointerdown", onDown, true);
  doc.addEventListener("keydown", onKey, true);
  return () => {
    doc.removeEventListener("visibilitychange", onVis);
    doc.removeEventListener("pointerdown", onDown, true);
    doc.removeEventListener("keydown", onKey, true);
  };
}
