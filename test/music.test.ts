// 背景音乐「曲」（web/music.js，docs/board-games/bgm.md）：放哪一组（纯函数）；洗牌不连着重复；默认关不建东西；
// 一首放完空一下再起下一首；换组时快放完就等它、还长就淡出再换；声音层不能出声时收掉、定时器撤；接在「底」上。
// 终局大字、升品那一声时曲让一让（hold，声音层 onSting 报的时段）；调试里指定一组（force）。
// 声音层的「底」（web/sound.js 的 duck）：打开菜单时压低、低通，回来时复原。假的 AudioContext、假的 <audio>、假的定时器。
/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { CUT, FADE, FORCE_FADE, GAP, HOLD, LEVEL, SWITCH_LEFT, TRACKS, createMusic, musicOf, nextTrack } from "../web/music.js";
import { DUCK, createSound } from "../web/sound.js";
import { NIGHT_FROM } from "../web/ambient.js";

function param(v = 0) {
  const ev: [string, number, number][] = [];
  return {
    value: v,
    ev,
    setValueAtTime: (x: number, t: number) => void ev.push(["set", x, t]),
    linearRampToValueAtTime: (x: number, t: number) => void ev.push(["lin", x, t]),
    exponentialRampToValueAtTime: (x: number, t: number) => void ev.push(["exp", x, t]),
    cancelScheduledValues: (t: number) => void ev.push(["cancel", 0, t]),
  };
}
class FakeCtx {
  currentTime = 10;
  state = "running";
  nodes: any[] = [];
  private node(kind: string, extra: Record<string, unknown> = {}) {
    const n: any = { kind, context: this, outs: [] as any[], disconnected: false, connect: (to: any) => (n.outs.push(to), to), disconnect: () => void (n.disconnected = true), ...extra };
    this.nodes.push(n);
    return n;
  }
  createGain() {
    return this.node("gain", { gain: param(1) });
  }
  createBiquadFilter() {
    return this.node("biquad", { type: "lowpass", frequency: param(350), Q: param(1) });
  }
  createDynamicsCompressor() {
    return this.node("comp", { threshold: param(0), knee: param(0), ratio: param(1), attack: param(0), release: param(0) });
  }
  createWaveShaper() {
    return this.node("shaper", { curve: null });
  }
  createMediaElementSource(el: any) {
    return this.node("media", { el });
  }
  get destination() {
    return this.node("dest");
  }
  resume() {
    return Promise.resolve();
  }
}
class FakeAudio {
  src = "";
  preload = "";
  crossOrigin = "";
  duration = 180;
  currentTime = 0;
  playing = false;
  fail = false;
  private on: Record<string, (() => void)[]> = {};
  addEventListener(k: string, f: () => void) {
    (this.on[k] ??= []).push(f);
  }
  emit(k: string) {
    for (const f of this.on[k] ?? []) f();
  }
  play() {
    this.playing = true;
    return this.fail ? Promise.reject(new Error("blocked")) : Promise.resolve();
  }
  pause() {
    this.playing = false;
  }
  removeAttribute(k: string) {
    if (k === "src") this.src = "";
  }
  load() {}
}

type Sky = { phase: number; weather: string } | null;
function setup(o: { sky?: Sky; game?: string; seq?: number[] } = {}) {
  const ctx = new FakeCtx();
  const input = ctx.createGain();
  const bed = ctx.createGain();
  const env = { ok: true, sky: o.sky === undefined ? ({ phase: 0, weather: "clear" } as Sky) : o.sky, game: o.game ?? "gomoku" };
  let changed = () => {};
  let sting = (_w: { from: number; to: number }) => {};
  const timers: { f: () => void; ms: number; live: boolean }[] = [];
  const els: FakeAudio[] = [];
  let i = 0;
  const seq = o.seq ?? [0.5];
  const m = createMusic({
    sound: { graph: () => (env.ok ? { ctx, input, bed } : null), onChange: (f) => void (changed = f), onSting: (f) => void (sting = f) },
    sky: () => env.sky,
    game: () => env.game,
    media: () => {
      const a = new FakeAudio();
      els.push(a);
      return a;
    },
    timer: (f, ms) => {
      const t = { f, ms, live: true };
      timers.push(t);
      return t;
    },
    clearTimer: (t: any) => void (t.live = false),
    random: () => seq[i++ % seq.length],
  });
  /** 跑掉所有到点的定时器（一轮）。 */
  const tick = () => {
    for (const t of timers.splice(0)) if (t.live) t.f();
  };
  return { m, ctx, bed, env, els, timers, tick, changed: () => changed(), sting: (w: { from: number; to: number }) => sting(w) };
}
type Setup = ReturnType<typeof setup>;
/** 曲自己的 bus：接在「底」上的那一个 gain。 */
const busOf = (s: Setup) => s.ctx.nodes.find((n) => n.kind === "gain" && n.outs.includes(s.bed));
/** 最近一首的淡入淡出：<audio> 接出来的那一个 gain。 */
const fadeOf = (s: Setup) => s.ctx.nodes.filter((n) => n.kind === "media").pop()?.outs[0];

describe("musicOf", () => {
  it("白天、夜里按 NIGHT_FROM 分；象棋有自己的两组；还不知道天时不放", () => {
    expect(musicOf({ sky: { phase: 0 }, game: "gomoku" })).toBe("day");
    expect(musicOf({ sky: { phase: NIGHT_FROM }, game: "go" })).toBe("night");
    expect(musicOf({ sky: { phase: 0.2 }, game: "xiangqi" })).toBe("xq-day");
    expect(musicOf({ sky: { phase: 1 }, game: "xiangqi" })).toBe("xq-night");
    expect(musicOf({ sky: null, game: "go" })).toBe(null);
  });
});

describe("nextTrack", () => {
  it("一轮里每首放一次；新的一轮第一首不和上一首一样", () => {
    const list = TRACKS.day;
    const bag: string[] = [];
    let last: string | null = null;
    const rnds = [0.9, 0.1, 0.5, 0.3, 0.7, 0.2];
    let k = 0;
    const rnd = () => rnds[k++ % rnds.length];
    for (let round = 0; round < 5; round++) {
      const got: string[] = [];
      for (let j = 0; j < list.length; j++) {
        const n = nextTrack(list, bag, last, rnd);
        if (j === 0) expect(n).not.toBe(last);
        got.push(n);
        last = n;
      }
      expect([...got].sort()).toEqual([...list].sort());
    }
  });
  it("每一组的曲子在 web/music/ 里都有文件", () => {
    for (const list of Object.values(TRACKS)) for (const n of list) expect(existsSync(fileURLToPath(new URL(`../web/music/${n}.opus`, import.meta.url)))).toBe(true);
  });
});

describe("createMusic", () => {
  it("默认关：不建 <audio>，不排定时器", () => {
    const s = setup();
    s.m.sync();
    s.changed();
    expect(s.els.length).toBe(0);
    expect(s.timers.length).toBe(0);
    expect(s.m.state().enabled).toBe(false);
  });

  it("开了：起这一组的一首，接在「底」上，FADE_IN 淡到 LEVEL", () => {
    const s = setup();
    s.m.setEnabled(true);
    const st = s.m.state();
    expect(st.key).toBe("day");
    expect(TRACKS.day).toContain(st.track);
    expect(s.els[0].src).toBe(`music/${st.track}.opus`);
    expect(s.els[0].playing).toBe(true);
    const fade = fadeOf(s);
    expect(fade).toBeTruthy();
    expect(fade.gain.ev.some(([k, x]: [string, number]) => k === "lin" && x === LEVEL)).toBe(true);
    // 每一首 → 曲自己的 bus → 「底」
    expect(busOf(s).outs).toEqual([s.bed]);
    expect(fade.outs).toEqual([busOf(s)]);
  });

  it("一首放完：收掉，空 GAP 秒，再起同一组的另一首", () => {
    const s = setup();
    s.m.setEnabled(true);
    const first = s.m.state().track;
    s.els[0].emit("ended");
    expect(s.m.state().track).toBe(null);
    expect(s.m.state().waiting).toBe(true);
    const gap = s.timers.find((t) => t.live && t.ms >= GAP[0] * 1000 && t.ms <= GAP[1] * 1000);
    expect(gap).toBeTruthy();
    gap!.f();
    expect(s.m.state().started).toBe(2);
    expect(s.m.state().track).not.toBe(first);
  });

  it("换组：这一首还长就 FADE 秒淡出，过一会儿起新的一组", () => {
    const s = setup();
    s.m.setEnabled(true);
    s.els[0].currentTime = 30;
    s.env.sky = { phase: 1, weather: "clear" };
    s.m.sync();
    expect(s.m.state().track).toBe(null);
    const next = s.timers.find((t) => t.live && t.ms >= (FADE + GAP[0]) * 1000);
    expect(next).toBeTruthy();
    next!.f();
    expect(s.m.state().key).toBe("night");
  });

  it("换组：这一首快放完了（不到 SWITCH_LEFT 秒）就放完再换", () => {
    const s = setup({ game: "gomoku" });
    s.m.setEnabled(true);
    s.els[0].currentTime = 180 - SWITCH_LEFT + 5;
    s.env.game = "xiangqi";
    s.m.sync();
    expect(s.m.state().key).toBe("day");
    s.els[0].emit("ended");
    s.tick();
    expect(s.m.state().key).toBe("xq-day");
  });

  it("声音层不能出声了（藏起来、暂停、关掉）：CUT 秒收住，排着的下一首撤掉", () => {
    const s = setup();
    s.m.setEnabled(true);
    s.els[0].emit("ended");
    expect(s.m.state().waiting).toBe(true);
    s.env.ok = false;
    s.changed();
    expect(s.m.state().waiting).toBe(false);
    expect(s.m.state().track).toBe(null);
    expect(s.timers.filter((t) => t.live && t.ms >= GAP[0] * 1000).length).toBe(0);
  });

  it("关掉「曲」：正在放的收住", () => {
    const s = setup();
    s.m.setEnabled(true);
    const fade = fadeOf(s);
    s.m.setEnabled(false);
    expect(s.m.state().track).toBe(null);
    expect(fade.gain.ev.some(([k, x, t]: [string, number, number]) => k === "lin" && x === 0 && Math.abs(t - (10 + CUT)) < 1e-9)).toBe(true);
    s.tick();
    expect(s.els[0].playing).toBe(false);
  });

  it("拿不到文件（play 被拒）：这一首算了，空一下试下一首", async () => {
    const s = setup();
    const orig = FakeAudio.prototype.play;
    FakeAudio.prototype.play = function (this: FakeAudio) {
      this.playing = true;
      return Promise.reject(new Error("blocked"));
    };
    try {
      s.m.setEnabled(true);
      await Promise.resolve();
      await Promise.resolve();
      expect(s.m.state().track).toBe(null);
      expect(s.m.state().waiting).toBe(true);
    } finally {
      FakeAudio.prototype.play = orig;
    }
  });

  it("还不知道天：不放", () => {
    const s = setup({ sky: null });
    s.m.setEnabled(true);
    expect(s.els.length).toBe(0);
  });
});

describe("让一让：终局大字、升品那一声（hold）", () => {
  const HELD = Math.pow(10, HOLD.db / 20);
  /** bus 上最后一个 lin：[值, 到的时刻]。 */
  const lastLin = (s: Setup) => {
    const ev = busOf(s).gain.ev.filter(([k]: [string]) => k === "lin");
    return ev[ev.length - 1]?.slice(1) as [number, number] | undefined;
  };
  it("关着时不管，不排定时器", () => {
    const s = setup();
    s.sting({ from: 500, to: 1500 });
    expect(s.timers.length).toBe(0);
    expect(s.m.state().held).toBe(false);
  });
  it("声音层报来一段：提前 HOLD.down 秒压下 HOLD.db，响完 HOLD.after 秒再 HOLD.back 秒回到 1；只动曲的 bus，「底」不动", () => {
    const s = setup();
    s.m.setEnabled(true);
    const bedEv = s.bed.gain.ev.length;
    s.sting({ from: 1000, to: 2500 });
    const down = s.timers.find((t) => t.live && t.ms === 1000 - HOLD.down * 1000);
    expect(down).toBeTruthy();
    expect(s.m.state().held).toBe(false);
    down!.f();
    expect(s.m.state().held).toBe(true);
    expect(lastLin(s)).toEqual([HELD, 10 + HOLD.down]);
    const up = s.timers.find((t) => t.live && t.ms === 2500 + HOLD.after * 1000 - (1000 - HOLD.down * 1000));
    expect(up).toBeTruthy();
    up!.f();
    expect(s.m.state().held).toBe(false);
    expect(lastLin(s)).toEqual([1, 10 + HOLD.back]);
    expect(s.bed.gain.ev.length).toBe(bedEv);
  });
  it("马上就响（from 0）：当场压下，不等定时器", () => {
    const s = setup();
    s.m.setEnabled(true);
    s.sting({ from: 0, to: 600 });
    expect(s.m.state().held).toBe(true);
    expect(lastLin(s)?.[0]).toBeCloseTo(HELD);
  });
  it("两段叠在一起（终局那一声、接着升品那一声）：后一段响完才回来", () => {
    const s = setup();
    s.m.setEnabled(true);
    s.sting({ from: 0, to: 1000 });
    s.sting({ from: 0, to: 3000 });
    const ups = s.timers.filter((t) => t.live).sort((a, b) => a.ms - b.ms);
    expect(ups.map((t) => t.ms)).toEqual([1000 + HOLD.after * 1000, 3000 + HOLD.after * 1000]);
    ups[0].f();
    expect(s.m.state().held).toBe(true);
    ups[1].f();
    expect(s.m.state().held).toBe(false);
  });
  it("压着的时候起下一首：新的一首也在压着的 bus 上", () => {
    const s = setup();
    s.m.setEnabled(true);
    s.sting({ from: 0, to: 20_000 });
    s.els[0].emit("ended");
    s.timers.find((t) => t.live && t.ms >= GAP[0] * 1000 && t.ms <= GAP[1] * 1000)!.f();
    expect(s.m.state().started).toBe(2);
    expect(fadeOf(s).outs).toEqual([busOf(s)]);
    expect(s.m.state().held).toBe(true);
  });
  it("关掉「曲」：排着的压下 / 回来都撤掉，bus 回到 1", () => {
    const s = setup();
    s.m.setEnabled(true);
    s.sting({ from: 0, to: 2000 });
    s.sting({ from: 4000, to: 5000 });
    s.m.setEnabled(false);
    expect(s.m.state().held).toBe(false);
    expect(s.timers.filter((t) => t.live && t.ms >= 2000 && t.ms < GAP[0] * 1000).length).toBe(0);
    expect(lastLin(s)?.[0]).toBe(1);
  });
});

describe("调试：指定一组（force）", () => {
  it("指定以后马上换：正在放的 FORCE_FADE 秒淡出，新的一组当场起；不管时辰", () => {
    const s = setup();
    s.m.setEnabled(true);
    const old = fadeOf(s);
    s.m.force("xq-night");
    expect(s.m.state().forced).toBe("xq-night");
    expect(s.m.state().key).toBe("xq-night");
    expect(s.m.state().started).toBe(2);
    expect(old.gain.ev.some(([k, x, t]: [string, number, number]) => k === "lin" && x === 0 && Math.abs(t - (10 + FORCE_FADE)) < 1e-9)).toBe(true);
    // 天变了也不换
    s.env.sky = { phase: 1, weather: "clear" };
    s.m.sync();
    expect(s.m.state().key).toBe("xq-night");
  });
  it("指定着同一组再点一下：换下一首", () => {
    const s = setup();
    s.m.setEnabled(true);
    s.m.force("night");
    const a = s.m.state().track;
    s.m.force("night");
    expect(s.m.state().key).toBe("night");
    expect(s.m.state().track).not.toBe(a);
  });
  it("force(null) 回到跟着时辰，马上换回；没指定着时什么也不做", () => {
    const s = setup();
    s.m.setEnabled(true);
    s.m.force(null);
    expect(s.m.state().started).toBe(1);
    s.m.force("xq-day");
    s.m.force(null);
    expect(s.m.state().forced).toBe(null);
    expect(s.m.state().key).toBe("day");
    expect(s.m.state().started).toBe(3);
  });
  it("关着时只记下，不出声；打开就放指定的那一组", () => {
    const s = setup();
    s.m.force("night");
    expect(s.els.length).toBe(0);
    s.m.setEnabled(true);
    expect(s.m.state().key).toBe("night");
  });
  it("不认得的名字当 null", () => {
    const s = setup();
    s.m.setEnabled(true);
    s.m.force("constructor" as never);
    expect(s.m.state().forced).toBe(null);
  });
});

describe("声音层的「底」：duck", () => {
  function soundSetup() {
    const ctx = new FakeCtx();
    const doc: any = { hidden: false, listeners: {} as Record<string, () => void>, addEventListener(k: string, f: () => void) { this.listeners[k] = f; }, removeEventListener() {} };
    const s = createSound({ make: () => ctx, doc, win: { addEventListener() {}, removeEventListener() {} }, setTimeout: () => 0 });
    s.setPrefs({ sound: true });
    doc.listeners.pointerdown();
    return { s, ctx };
  }
  it("graph() 带 bed；duck(true) 压低 DUCK.db、低通到 DUCK.hz；duck(false) 回来", () => {
    const { s, ctx } = soundSetup();
    const g = s.graph();
    expect(g?.bed).toBeTruthy();
    const lp = ctx.nodes.find((n) => n.kind === "biquad" && g!.bed.outs.includes(n));
    expect(lp).toBeTruthy();
    s.duck(true);
    expect(s.state().ducked).toBe(true);
    const low = Math.pow(10, DUCK.db / 20);
    expect(g!.bed.gain.ev.some(([k, x]: [string, number]) => k === "lin" && Math.abs(x - low) < 1e-9)).toBe(true);
    expect(lp.frequency.ev.some(([k, x]: [string, number]) => k === "exp" && x === DUCK.hz)).toBe(true);
    s.duck(false);
    expect(g!.bed.gain.ev.some(([k, x]: [string, number]) => k === "lin" && x === 1)).toBe(true);
    expect(lp.frequency.ev.some(([k, x]: [string, number]) => k === "exp" && x === DUCK.open)).toBe(true);
  });
  it("一样的就不动", () => {
    const { s } = soundSetup();
    const g = s.graph()!;
    s.duck(false);
    const n = g.bed.gain.ev.length;
    s.duck(false);
    expect(g.bed.gain.ev.length).toBe(n);
  });
});
