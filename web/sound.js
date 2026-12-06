// @ts-check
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
//   - 音效（偏好 sfx，默认开）：只管 cue() 出的那些声（落子、吃子、将军、终局、短句）；关了 cue 不出声，
//     「环境」和曲照常（graph() 不看它）。
//   - 音量 0–100（web/volume.js 的 gainOf 按分贝换成增益）；拖滑块时增益 30 毫秒跟过去，不会一格一格地咔哒。
//     音量 0 当作关着：和声音关了一样不出声、「环境」和曲停掉（AudioContext 建了的留着）。
//   - 「环境」环境声（web/ambient.js）借这里的 AudioContext 和总出口：graph() 在能出声时回 { ctx, input }，不能出声回 null；
//     onChange(f)：开关、音量、暂停、藏起来 / 回来、第一次手势以后叫 f（环境声自己看要不要起、要不要停）。
//   - 「底」（graph().bed）：「环境」和背景音乐「曲」（web/music.js）接在这里，不直接接总出口。duck(true)（打开菜单时）把底
//     DUCK.time 秒内压低 DUCK.db、接一个低通（DUCK.hz），听起来像隔了一层；duck(false) DUCK.back 秒回来。落子这些声不经过它。
//   - 短句（cue 时带 sting: true，终局大字、升品那一声）：排上以后告诉 onSting 的那几个它什么时候响、什么时候响完
//     （毫秒，从现在算），曲（web/music.js 的 hold）照这个让一让。

import { VOICES, leadOf, master } from "./sound-synth.js";
import { VOLUME_DEFAULT, cleanVolume, gainOf } from "./volume.js";

/** @typedef {ReturnType<typeof createSound>} Sound */

/** 打开菜单时「底」压多少、低通到多少、多快压下去、多快回来。 */
export const DUCK = Object.freeze({ db: -12, hz: 500, open: 20000, time: 0.4, back: 0.6 });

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
  /** 偏好里声音开着吗；on 是真能出声（开着而且音量不是 0）。 */
  let want = false;
  let on = false;
  /** 音效开着吗（只管 cue；「环境」、曲不看它）。 */
  let fx = true;
  let volume = VOLUME_DEFAULT;
  /** @type {any} */
  let ctx = null;
  /** @type {{ input: any, gain: any } | null} */
  let out = null;
  /** 「底」：压低用的 gain → 低通 → 总出口。 */
  /** @type {{ gain: any, lp: any } | null} */
  let bed = null;
  let ducked = false;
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
  /** @type {Set<(w: { from: number, to: number }) => void>} */
  const stingers = new Set();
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
    out = master(ctx, gainOf(volume));
    bed = makeBed(ctx, out.input);
    applyDuck(0);
    return ctx;
  }
  /** 「底」那一条：gain → 低通（没有 BiquadFilter 的环境直接接）→ 总出口。 */
  function makeBed(c, to) {
    const gain = c.createGain();
    gain.gain.value = 1;
    let lp = null;
    if (typeof c.createBiquadFilter === "function") {
      lp = c.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = DUCK.open;
      gain.connect(lp);
      lp.connect(to);
    } else gain.connect(to);
    return { gain, lp };
  }
  /** 把底挪到压着 / 没压着（secs 秒）。 */
  function applyDuck(secs) {
    if (!bed || !ctx) return;
    const t = ctx.currentTime;
    const g = ducked ? Math.pow(10, DUCK.db / 20) : 1;
    const f = ducked ? DUCK.hz : DUCK.open;
    try {
      bed.gain.gain.cancelScheduledValues(t);
      bed.gain.gain.setValueAtTime(bed.gain.gain.value, t);
      bed.gain.gain.linearRampToValueAtTime(g, t + secs);
      if (bed.lp) {
        bed.lp.frequency.cancelScheduledValues(t);
        bed.lp.frequency.setValueAtTime(bed.lp.frequency.value, t);
        bed.lp.frequency.exponentialRampToValueAtTime(f, t + Math.max(secs, 0.001));
      }
    } catch {
      /* 假的 ctx 可能没有这些 */
    }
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
    if (!v || !fx || quiet()) return false;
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
    // ensure() 过了，总出口一定建好了
    bus.connect(/** @type {NonNullable<typeof out>} */ (out).input);
    let end = t + 2;
    try {
      end = v(ctx, bus, t, { ...o, noLead }) ?? end;
    } catch {
      bus.disconnect();
      return false;
    }
    const at = noLead ? t : t - lead;
    live.push({ bus, at, end: end + 0.6 });
    if (o.sting) {
      const w = { from: Math.max(0, (at - now) * 1000), to: Math.max(0, (end - now) * 1000) };
      for (const f of stingers) {
        try {
          f(w);
        } catch {
          /* 听的那一边出错不能连累声音层 */
        }
      }
    }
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

  /** 偏好（sound 开关、volume 0–100，旧的 "s" / "m" / "l" 也认；sfx 音效开关，没传照旧）。能出声时（又有过手势）当场建 AudioContext；
   *  关了、音量 0 全停；只关音效时停掉正在响的那几声，「环境」、曲照常。 */
  function setPrefs({ sound = want, volume: vol = volume, sfx = fx } = {}) {
    want = sound === true;
    const fxWas = fx;
    fx = sfx !== false;
    if (fxWas && !fx) stop();
    const v = cleanVolume(vol);
    if (v !== null) volume = v;
    on = want && volume > 0;
    if (out && ctx) {
      try {
        out.gain.gain.cancelScheduledValues(ctx.currentTime);
        out.gain.gain.setTargetAtTime(gainOf(volume), ctx.currentTime, 0.03);
      } catch {
        out.gain.gain.setValueAtTime(gainOf(volume), ctx.currentTime);
      }
    }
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
    /** 现在能出声吗：能就回 { ctx, input（总出口的入口：音量 → 限幅）, bed（「底」：会被 duck 压低的那一条） }，不能（关着、没手势过、藏着、暂停着）回 null。 */
    graph() {
      if (quiet() || !ensure()) return null;
      wake();
      // ensure() 过了，总出口一定建好了
      const o = /** @type {NonNullable<typeof out>} */ (out);
      return { ctx, input: o.input, bed: bed?.gain ?? o.input };
    },
    /** 打开菜单（true）/ 回到棋盘（false）：「环境」和背景音乐一起压低、压沉 / 回来。一样的就不动。 */
    duck(on) {
      const v = !!on;
      if (v === ducked) return;
      ducked = v;
      applyDuck(v ? DUCK.time : DUCK.back);
    },
    /** 能不能出声可能变了的时候叫 f（开关、音量、暂停、藏起来 / 回来、第一次手势）。回一个取消的函数。 */
    onChange(f) {
      watchers.add(f);
      return () => watchers.delete(f);
    },
    /** 排上一声短句（cue 带 sting: true）时叫 f({ from, to })：从现在起多少毫秒开始响、多少毫秒响完。回一个取消的函数。 */
    onSting(f) {
      stingers.add(f);
      return () => stingers.delete(f);
    },
    /** 测试看：能不能出声、音量（0–100）、建没建 AudioContext、正在排着几声、一共排过几声。 */
    state: () => ({ on, fx, volume, ctx: !!ctx, live: live.length, cued, dropped, log: log.slice(), paused, gestured, ducked }),
    dispose() {
      stop();
      doc?.removeEventListener?.("pointerdown", gesture, true);
      doc?.removeEventListener?.("keydown", gesture, true);
      doc?.removeEventListener?.("visibilitychange", onVis);
      win?.removeEventListener?.("pagehide", onHide);
    },
  };
}

