// 声音层（「声音」，样子见 docs/board-games-ui.md「声音」）：整页一个，main.js 开头 createSound() 再 useSound()。
// 声音本身怎么合成在 web/sound-synth.js；什么时刻出哪一声在 web/feel-sound.js（接在方向 E 各效果「命中」的那一刻上）。
// 规矩：
//   - 默认关（偏好 sound 不是 true 就关）；关着的时候一个 AudioContext 都不建。
//   - AudioContext 在第一次用户手势（pointerdown / keydown）以后才建、才 resume（WebView2 的自动播放限制）；没手势过不出声。
//   - 不看「动效」档位：动效关了照响（命中就在当下，来势不够时间就只响命中那一下）。
//   - skip()：跳到最后（点一下、Esc、改动效档位——效果层 finish() 时叫）：还没响的不再补响，已经在响的让它自然停。
//   - stop()：窗口藏起来（visibilitychange）、宿主 onPause（全屏、打游戏）、页面关掉（pagehide）、关了声音：正在响的也停掉。
//     pause(true) 以后一直不出声，直到 pause(false)。
//   - 每一声自己一条 bus（GainNode）接到总出口（音量 → 限幅，sound-synth.js 的 master）；停掉 = 这条 bus 10 毫秒淡到 0 再断开。
//   - 「窗外」环境声（web/ambient.js）借这里的 AudioContext 和总出口：graph() 在能出声时回 { ctx, input }，不能出声回 null；
//     onChange(f)：开关、音量、暂停、藏起来 / 回来、第一次手势以后叫 f（环境声自己看要不要起、要不要停）。

import { VOICES, VOLUMES, leadOf, master } from "./sound-synth.js";

/** @typedef {ReturnType<typeof createSound>} Sound */

/** @type {Sound | null} */
let current = null;
/** 整页的声音层（main.js 开头调一次）；传 null 就不出声。 */
export const useSound = (s) => {
  current = s;
};
export const soundNow = () => current;

/**
 * 出一声（没有声音层、没开、没手势过、藏着、暂停着就什么也不做）。kind：sound-synth.js 的 VOICES 里的名字；
 * o.at：离命中还有多少毫秒（命中 = 效果里拍到、碰到、砸下的那一刻）；其余照传给合成（far、by、piece、n、gain…）。回 true 表示排上了。
 * @param {string} kind @param {{ at?: number } & Record<string, unknown>} [o]
 */
export function cue(kind, o = {}) {
  return current ? current.cue(kind, o) : false;
}

const VOLUME_KEYS = /** @type {const} */ (["s", "m", "l"]);
/** @param {unknown} v */
export const isVolume = (v) => v === "s" || v === "m" || v === "l";

/**
 * @param {{ make?: () => any, doc?: any, win?: any, setTimeout?: (f: () => void, ms: number) => unknown }} [o]
 */
export function createSound(o = {}) {
  const make =
    o.make ??
    (() => {
      const C = globalThis.AudioContext ?? /** @type {any} */ (globalThis).webkitAudioContext;
      return C ? new C() : null;
    });
  const doc = o.doc ?? (typeof document !== "undefined" ? document : null);
  const win = o.win ?? (typeof window !== "undefined" ? window : null);
  const later = o.setTimeout ?? ((f, ms) => setTimeout(f, ms));
  let on = false;
  /** @type {"s" | "m" | "l"} */
  let volume = "s";
  /** @type {any} */
  let ctx = null;
  /** @type {{ input: any, gain: any } | null} */
  let out = null;
  let gestured = false;
  let paused = false;
  /** 排上的每一声：bus、什么时候开始响（含来势）、什么时候响完（ctx 的秒）。 */
  /** @type {{ bus: any, at: number, end: number }[]} */
  let live = [];
  /** 一共排过几声、最近排的是哪些（测试看）：[种类, 离命中多少毫秒, 有没有来势]；跳过、停掉了几声。 */
  let cued = 0;
  /** @type {[string, number, boolean][]} */
  let log = [];
  let dropped = 0;
  /** @type {Set<() => void>} */
  const watchers = new Set();
  const changed = () => {
    for (const f of watchers) {
      try {
        f();
      } catch {
        /* 听的那一边出错不能连累声音层 */
      }
    }
  };

  function ensure() {
    if (ctx) return ctx;
    if (!on || !gestured) return null;
    try {
      ctx = make();
    } catch {
      ctx = null;
    }
    if (!ctx) return null;
    out = master(ctx, VOLUMES[volume]);
    return ctx;
  }
  function wake() {
    if (ctx && ctx.state === "suspended" && typeof ctx.resume === "function") {
      try {
        const p = ctx.resume();
        if (p && typeof p.catch === "function") p.catch(() => {});
      } catch {
        /* 没手势时 resume 会被拒：下一次手势再来 */
      }
    }
  }
  const quiet = () => !on || paused || !!doc?.hidden;

  /** 停掉一条 bus：10 毫秒淡到 0，再断开。 */
  function kill(c) {
    const now = ctx.currentTime;
    try {
      c.bus.gain.cancelScheduledValues(now);
      c.bus.gain.setValueAtTime(c.bus.gain.value, now);
      c.bus.gain.linearRampToValueAtTime(0, now + 0.01);
    } catch {
      /* 假的 ctx 可能没有这些 */
    }
    later(() => {
      try {
        c.bus.disconnect();
      } catch {
        /* 已经断开了 */
      }
    }, 40);
  }
  function prune() {
    const now = ctx.currentTime;
    live = live.filter((c) => {
      if (c.end > now) return true;
      try {
        c.bus.disconnect();
      } catch {
        /* 已经断开了 */
      }
      return false;
    });
  }

  /** @param {string} kind @param {{ at?: number } & Record<string, unknown>} [o] */
  function cue(kind, o = {}) {
    const v = /** @type {any} */ (VOICES)[kind];
    if (!v || quiet()) return false;
    if (!ensure()) return false;
    wake();
    prune();
    const now = ctx.currentTime;
    const delay = Math.max(0, Number(o.at) || 0) / 1000;
    const lead = leadOf(kind, /** @type {any} */ (o));
    const noLead = delay < lead;
    // 命中：现在 + 离命中还有多久（排进 ctx 的时间里，比 setTimeout 准）
    const t = now + delay + 0.005;
    const bus = ctx.createGain();
    bus.gain.value = 1;
    bus.connect(out.input);
    let end = t + 2;
    try {
      end = v(ctx, bus, t, { ...o, noLead }) ?? end;
    } catch {
      bus.disconnect();
      return false;
    }
    live.push({ bus, at: noLead ? t : t - lead, end: end + 0.6 });
    cued++;
    log.push([kind, Math.round(delay * 1000), !noLead && lead > 0]);
    if (log.length > 60) log = log.slice(-60);
    return true;
  }

  /** 跳到最后：还没开始响的不再补响（来势已经起了的、正在响的让它自然停）。 */
  function skip() {
    if (!ctx) return;
    const now = ctx.currentTime;
    const keep = [];
    for (const c of live) {
      if (c.at > now + 0.003) {
        kill(c);
        dropped++;
      } else keep.push(c);
    }
    live = keep;
  }

  /** 全停：正在响的也停掉。 */
  function stop() {
    if (!ctx) return;
    prune();
    for (const c of live) kill(c);
    dropped += live.length;
    live = [];
  }

  /** 偏好（sound 开关、volume 小中大）。开着时（又有过手势）当场建 AudioContext；关了全停。 */
  function setPrefs({ sound = on, volume: vol = volume } = {}) {
    on = sound === true;
    if (isVolume(vol)) volume = /** @type {"s" | "m" | "l"} */ (vol);
    if (out && ctx) out.gain.gain.setValueAtTime(VOLUMES[volume], ctx.currentTime);
    if (!on) {
      stop();
      changed();
      return;
    }
    if (gestured) {
      ensure();
      wake();
    }
    changed();
  }

  /** 宿主 onPause（true）/ onResume（false）。 */
  function pause(p) {
    paused = !!p;
    if (paused) stop();
    changed();
  }

  const gesture = () => {
    const first = !gestured || !ctx;
    gestured = true;
    if (!on) return;
    ensure();
    wake();
    if (first) changed();
  };
  const onVis = () => {
    if (doc?.hidden) stop();
    changed();
  };
  const onHide = () => {
    stop();
    changed();
  };
  doc?.addEventListener?.("pointerdown", gesture, true);
  doc?.addEventListener?.("keydown", gesture, true);
  doc?.addEventListener?.("visibilitychange", onVis);
  win?.addEventListener?.("pagehide", onHide);

  return {
    cue,
    skip,
    stop,
    pause,
    setPrefs,
    /** 现在能出声吗：能就回 { ctx, input（总出口的入口：音量 → 限幅） }，不能（关着、没手势过、藏着、暂停着）回 null。 */
    graph() {
      if (quiet() || !ensure()) return null;
      wake();
      return { ctx, input: out.input };
    },
    /** 能不能出声可能变了的时候叫 f（开关、音量、暂停、藏起来 / 回来、第一次手势）。回一个取消的函数。 */
    onChange(f) {
      watchers.add(f);
      return () => watchers.delete(f);
    },
    /** 测试看：开没开、哪一档、建没建 AudioContext、正在排着几声、一共排过几声。 */
    state: () => ({ on, volume, ctx: !!ctx, live: live.length, cued, dropped, log: log.slice(), paused, gestured }),
    dispose() {
      stop();
      doc?.removeEventListener?.("pointerdown", gesture, true);
      doc?.removeEventListener?.("keydown", gesture, true);
      doc?.removeEventListener?.("visibilitychange", onVis);
      win?.removeEventListener?.("pagehide", onHide);
    },
  };
}

export { VOLUME_KEYS };
