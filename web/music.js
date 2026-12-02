// @ts-check
// 背景音乐「曲」（docs/board-games/bgm.md）：一个场景一组曲子，洗牌轮流放。整页一个，main.js 建。
// 曲子是 web/music/ 里的 Opus（bench/bgm-prepare.sh 处理过：去掉头尾静音、淡入淡出、统一响度）。
// 规矩：
//   - 默认关（偏好 music 不是 true 就关）。声音总开关关着、没手势过、窗口藏起来、宿主暂停：不响，定时器都撤（声音层 onChange 时再看）。
//   - 放哪一组：和「环境」、光同一个来源（o.sky() 的 phase，过了 NIGHT_FROM 算夜里）；象棋用象棋的两组，五子棋、围棋共用。
//   - 一组里洗牌，同一首不连着放两次；一首放完空 GAP 秒再起下一首（不交叉淡变）；从一首的开头 FADE_IN 秒淡入。
//   - 换组（天黑了、换了棋种）：正在放的这一首离结尾不到 SWITCH_LEFT 秒就放完再换，还长就 FADE 秒淡出、空一下再换。
//   - 每一首接在曲自己的一条 bus 上，bus 接声音层的「底」（graph().bed）：打开菜单时和「环境」一起压低、压沉（sound.duck）；
//     终局大字、升品那一声响的时候只压曲这条 bus（hold，声音层 onSting 报来的时段），「环境」不动。
//   - 调试页「播一遍 ▸ 曲」可以临时指定一组（force），马上换；不改设置，force(null) 回到跟着时辰。
//   - <audio> 接进 AudioContext（createMediaElementSource），不整首解码；只在要放的时候才设 src 去拿那一首。

import { NIGHT_FROM } from "./ambient.js";

/** 每一组的曲子（web/music/ 里的文件名，不带 .opus）。 */
export const TRACKS = Object.freeze({
  day: ["day-1", "day-2", "day-3", "day-4"],
  night: ["night-1", "night-2", "night-3", "night-4"],
  "xq-day": ["xq-day-1", "xq-day-2"],
  "xq-night": ["xq-night-1", "xq-night-2"],
});
/** 曲子整体多响（文件统一在 −23 LUFS，再压到比「环境」的底略低）。 */
export const LEVEL = 0.5;
/** 一首开头淡入多久（秒）。 */
export const FADE_IN = 3;
/** 换组时淡出多久（秒）。 */
export const FADE = 4;
/** 藏起来、暂停、关掉时多快收住（秒）。 */
export const CUT = 0.06;
/** 一首放完到下一首之间空多久（秒，随机取）。 */
export const GAP = Object.freeze([3, 8]);
/** 换组时这一首还剩不到这么多秒，就放完再换。 */
export const SWITCH_LEFT = 60;
/** 终局大字、升品那一声：曲压多少（dB）、提前多久开始压下去（秒）、响完以后多久回来（秒）、回来用多久（秒）。 */
export const HOLD = Object.freeze({ db: -6, down: 0.3, after: 1, back: 0.8 });
/** 调试里指定一组时，正在放的这一首多快淡出（秒；新的一组马上起）。 */
export const FORCE_FADE = 1;

/** @typedef {{ phase: number, weather?: string, kind?: string | null } | null} Sky */
/** @typedef {keyof typeof TRACKS} ListKey */

/**
 * 现在该放哪一组（纯函数）；还不知道天（sky 是 null）时回 null，不放。
 * @param {{ sky: Sky, game: string }} o
 * @returns {ListKey | null}
 */
export function musicOf({ sky, game }) {
  if (!sky) return null;
  const night = sky.phase >= NIGHT_FROM;
  if (game === "xiangqi") return night ? "xq-night" : "xq-day";
  return night ? "night" : "day";
}

/**
 * 洗牌取下一首：一组没放完不重复，放完重洗；新的一轮第一首不和上一首一样。
 * @param {readonly string[]} list @param {string[]} bag 还没放的（会被改） @param {string | null} last @param {() => number} rnd
 */
export function nextTrack(list, bag, last, rnd) {
  if (!bag.length) {
    bag.push(...list);
    for (let i = bag.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1)) % (i + 1);
      [bag[i], bag[j]] = [bag[j], bag[i]];
    }
    if (bag.length > 1 && bag[bag.length - 1] === last) [bag[0], bag[bag.length - 1]] = [bag[bag.length - 1], bag[0]];
  }
  return /** @type {string} */ (bag.pop());
}

/**
 * @param {{
 *   sound: {
 *     graph: () => { ctx: any, input: any, bed?: any } | null, onChange: (f: () => void) => unknown,
 *     onSting?: (f: (w: { from: number, to: number }) => void) => unknown,
 *   },
 *   sky: () => Sky, game: () => string,
 *   media?: () => any, base?: string,
 *   timer?: (f: () => void, ms: number) => any, clearTimer?: (id: any) => void, random?: () => number,
 * }} o
 */
export function createMusic(o) {
  const timer = o.timer ?? ((f, ms) => setTimeout(f, ms));
  const clearTimer = o.clearTimer ?? ((id) => clearTimeout(id));
  const rnd = o.random ?? Math.random;
  const media = o.media ?? (() => new Audio());
  const base = o.base ?? "music/";
  let enabled = false;
  /** 正在放的那一首。 */
  /** @type {{ key: ListKey, name: string, el: any, node: any, fade: any } | null} */
  let cur = null;
  /** 首和首之间、淡出以后的那一个定时器（排着下一首）。 */
  let gapT = 0;
  /** @type {Record<string, string[]>} */
  const bags = {};
  /** @type {string | null} */
  let last = null;
  /** 测试看：一共起过几首、放过哪些（最近 40 首）。 */
  let started = 0;
  /** @type {string[]} */
  let played = [];
  /** 曲自己的那条 bus（接「底」）；AudioContext 换了就重建。 */
  let bus = null;
  /** 正压着的有几段（终局那一声、升品那一声可能叠在一起）；排着的压下 / 回来的定时器。 */
  let holds = 0;
  const holdTs = new Set();
  /** 调试里临时指定的那一组（null：跟着时辰和棋种）。 */
  /** @type {ListKey | null} */
  let forced = null;

  const off = (node) => {
    try {
      node?.disconnect();
    } catch {
      /* 已经断开了 */
    }
  };
  const left = (el) => {
    const d = Number(el?.duration);
    const t = Number(el?.currentTime) || 0;
    return Number.isFinite(d) && d > 0 ? d - t : Infinity;
  };

  const HELD = Math.pow(10, HOLD.db / 20);
  /** 曲的 bus：没有、或者声音层换了 AudioContext 就建一条接到「底」上。 */
  function busFor(g) {
    if (bus && bus.context === g.ctx) return bus;
    off(bus);
    bus = g.ctx.createGain();
    bus.gain.value = holds > 0 ? HELD : 1;
    bus.connect(g.bed ?? g.input);
    return bus;
  }
  /** 把 bus 挪到压着 / 没压着（secs 秒）。 */
  function applyHold(secs) {
    if (!bus) return;
    const v = holds > 0 ? HELD : 1;
    try {
      const t = bus.context.currentTime;
      bus.gain.cancelScheduledValues(t);
      bus.gain.setValueAtTime(bus.gain.value, t);
      bus.gain.linearRampToValueAtTime(v, t + secs);
    } catch {
      bus.gain.value = v;
    }
  }
  /** 排一个让一让的定时器（at 毫秒以后叫 f；0 就当场叫）。 */
  function holdAt(ms, f) {
    if (ms <= 0) return void f();
    const id = timer(() => {
      holdTs.delete(id);
      f();
    }, ms);
    holdTs.add(id);
  }
  /**
   * 一声短句从 from 毫秒以后响到 to 毫秒以后：提前 HOLD.down 秒把曲压下 HOLD.db，响完 HOLD.after 秒再回来。
   * 关着时不管（下次开的时候 bus 照没压着建）。
   */
  function hold(from, to) {
    if (!enabled) return;
    const a = Math.max(0, (Number(from) || 0) - HOLD.down * 1000);
    const b = Math.max(a, Number(to) || 0) + HOLD.after * 1000;
    holdAt(a, () => {
      holds++;
      applyHold(HOLD.down);
      holdAt(b - a, () => {
        holds = Math.max(0, holds - 1);
        if (!holds) applyHold(HOLD.back);
      });
    });
  }
  function clearHolds() {
    for (const id of holdTs) clearTimer(id);
    holdTs.clear();
    holds = 0;
    applyHold(CUT);
  }

  /** 收掉正在放的这一首：secs 秒淡到 0，再停、断开。 */
  function end(secs) {
    const c = cur;
    if (!c) return;
    cur = null;
    const ctx = c.fade.context;
    try {
      const t = ctx.currentTime;
      c.fade.gain.cancelScheduledValues(t);
      c.fade.gain.setValueAtTime(c.fade.gain.value, t);
      c.fade.gain.linearRampToValueAtTime(0, t + secs);
    } catch {
      /* 假的 ctx 可能没有这些 */
    }
    timer(() => {
      try {
        c.el.pause();
        c.el.removeAttribute?.("src");
        c.el.load?.();
      } catch {
        /* 已经停了 */
      }
      off(c.node);
      off(c.fade);
    }, secs * 1000 + 100);
  }

  function clearGap() {
    if (gapT) clearTimer(gapT);
    gapT = 0;
  }
  /** 空一下（GAP 秒）再起下一首。 */
  function later() {
    clearGap();
    const ms = (GAP[0] + rnd() * (GAP[1] - GAP[0])) * 1000;
    gapT = timer(() => {
      gapT = 0;
      sync();
    }, ms);
  }

  /** 起这一组的下一首。 */
  function start(g, key) {
    const list = TRACKS[key];
    const name = nextTrack(list, (bags[key] ??= []), last, rnd);
    last = name;
    let el;
    let node;
    const fade = g.ctx.createGain();
    try {
      el = media();
      el.preload = "auto";
      el.crossOrigin = "anonymous";
      el.src = `${base}${name}.opus`;
      node = g.ctx.createMediaElementSource(el);
    } catch {
      off(fade);
      later();
      return;
    }
    const t = g.ctx.currentTime;
    fade.gain.value = 0;
    fade.gain.setValueAtTime(0, t);
    fade.gain.linearRampToValueAtTime(LEVEL, t + FADE_IN);
    node.connect(fade);
    fade.connect(busFor(g));
    const me = { key, name, el, node, fade };
    cur = me;
    el.addEventListener?.("ended", () => {
      if (cur !== me) return;
      end(CUT);
      later();
    });
    el.addEventListener?.("error", () => {
      if (cur !== me) return;
      end(CUT);
      later();
    });
    try {
      const p = el.play();
      if (p && typeof p.catch === "function")
        p.catch(() => {
          // 拿不到文件、被浏览器拦了：这一首算了，空一下再试下一首
          if (cur !== me) return;
          end(CUT);
          later();
        });
    } catch {
      end(CUT);
      later();
      return;
    }
    started++;
    played.push(name);
    if (played.length > 40) played = played.slice(-40);
  }

  /** 对一遍：该不该响、该放哪一组，差的补上、多的收掉。 */
  function sync() {
    const g = enabled ? o.sound.graph() : null;
    if (!g) {
      clearGap();
      end(CUT);
      return;
    }
    const key = forced ?? musicOf({ sky: o.sky(), game: o.game() });
    if (!key) {
      clearGap();
      end(FADE);
      return;
    }
    if (cur) {
      if (cur.key === key) return;
      // 换组：快放完了就等它放完（ended 时会按新的组起下一首）
      if (left(cur.el) <= SWITCH_LEFT) return;
      end(FADE);
      clearGap();
      gapT = timer(() => {
        gapT = 0;
        sync();
      }, FADE * 1000 + (GAP[0] + rnd() * (GAP[1] - GAP[0])) * 1000);
      return;
    }
    if (gapT) return;
    start(g, key);
  }

  o.sound.onChange(sync);
  o.sound.onSting?.((w) => hold(w.from, w.to));

  return {
    sync,
    /** 设置「曲」开 / 关。 */
    setEnabled(v) {
      enabled = v === true;
      if (!enabled) clearHolds();
      sync();
    },
    hold,
    /**
     * 调试：临时指定放哪一组（null 回到跟着时辰和棋种）。不改设置。马上换：正在放的 FORCE_FADE 秒淡出，新的一首当场起；
     * 指定着同一组再点一下就换下一首。没指定着时 force(null) 什么也不做。
     * @param {ListKey | null} k
     */
    force(k) {
      const v = k && Object.prototype.hasOwnProperty.call(TRACKS, k) ? k : null;
      if (v === null && forced === null) return;
      forced = v;
      clearGap();
      end(FORCE_FADE);
      sync();
    },
    forced: () => forced,
    /** 测试看：开没开、正在放哪一组哪一首、排没排着下一首、一共起过几首、放过哪些、指定着哪一组、正让着没有。 */
    state: () => ({ enabled, key: cur?.key ?? null, track: cur?.name ?? null, waiting: !!gapT, started, played: played.slice(), forced, held: holds > 0 }),
    dispose() {
      enabled = false;
      forced = null;
      clearHolds();
      clearGap();
      end(CUT);
    },
  };
}
