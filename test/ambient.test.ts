// 「环境」环境声（web/ambient.js，docs/board-games/gufeng-refs.md §3）：什么天、什么时辰该有哪些声音（纯函数）；
// 换天时旧的底 4 秒淡出、新的淡入；声音层不能出声时（关、藏、暂停）全收掉、定时器都撤；稀疏的几声用定时器排；
// 雷跟着闪电晚一点到，光照层不闪时自己排；夜里整点一声更鼓；声像往窗那一边偏。假的 AudioContext、假的定时器，不用真时钟。
/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from "vitest";
import { FADE, CUT, GALE_SOUND, PAN, ambientOf, createAmbient, seasonOf, untilHour } from "../web/ambient.js";
import { AMBIENT_GAPS, AMBIENT_LEVEL, THUNDER_LAG } from "../web/sound-synth.js";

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
  sampleRate = 48000;
  nodes: any[] = [];
  stops: number[] = [];
  private node(kind: string, extra: Record<string, unknown> = {}) {
    const n: any = { kind, outs: [] as any[], disconnected: false, connect: (to: any) => (n.outs.push(to), to), disconnect: () => void (n.disconnected = true), ...extra };
    this.nodes.push(n);
    return n;
  }
  private source(kind: string, extra: Record<string, unknown> = {}) {
    return this.node(kind, { start() {}, stop: (t: number) => void this.stops.push(t), ...extra });
  }
  createGain() {
    return this.node("gain", { gain: param(1) });
  }
  createOscillator() {
    return this.source("osc", { type: "sine", frequency: param(440) });
  }
  createBufferSource() {
    return this.source("buf", { buffer: null, loop: false, playbackRate: param(1) });
  }
  createBiquadFilter() {
    return this.node("biquad", { type: "lowpass", frequency: param(350), Q: param(1), gain: param(0) });
  }
  createWaveShaper() {
    return this.node("shaper", { curve: null });
  }
  createConvolver() {
    return this.node("conv", { buffer: null });
  }
  createStereoPanner() {
    return this.node("pan", { pan: param(0) });
  }
  createBuffer(ch: number, n: number) {
    const data = Array.from({ length: ch }, () => new Float32Array(n));
    return { getChannelData: (c: number) => data[c] };
  }
}

type Sky = { phase: number; weather: string; kind?: string | null };
/** 一套假的：声音层（能不能出声可以拨）、天、钟、定时器。 */
function setup(o: { sky?: Sky; date?: Date; flashing?: boolean; journey?: boolean; music?: boolean; onCrackle?: () => void } = {}) {
  const ctx = new FakeCtx();
  const input = ctx.createGain();
  const bed = ctx.createGain();
  const env = { ok: true, sky: o.sky ?? ({ phase: 0, weather: "clear" } as Sky), date: o.date ?? new Date(2026, 6, 15, 10, 20, 0), flashing: !!o.flashing, journey: !!o.journey, music: o.music ?? true };
  let changed = () => {};
  const timers: { f: () => void; ms: number; live: boolean }[] = [];
  const a = createAmbient({
    sound: { graph: () => (env.ok ? { ctx, input, bed } : null), onChange: (f) => void (changed = f) },
    sky: () => env.sky,
    place: () => null,
    flashing: () => env.flashing,
    journey: () => env.journey,
    music: () => env.music,
    now: () => env.date,
    timer: (f, ms) => {
      const t = { f, ms, live: true };
      timers.push(t);
      return t;
    },
    clearTimer: (t: any) => void (t.live = false),
    random: () => 0.5,
    onCrackle: o.onCrackle,
  });
  /** 还排着的定时器里毫秒数是 ms 的那一个，叫一下。 */
  const fire = (ms: number) => {
    const t = timers.find((x) => x.live && Math.abs(x.ms - ms) < 1);
    if (!t) throw new Error(`no timer at ${ms} ms (have ${timers.filter((x) => x.live).map((x) => Math.round(x.ms))})`);
    t.live = false;
    t.f();
  };
  /** 接在总出口前面的声像节点们。 */
  const pans = () => ctx.nodes.filter((n) => n.kind === "pan");
  return { a, ctx, input, bed, env, timers, fire, pans, change: () => changed(), liveTimers: () => timers.filter((t) => t.live) };
}
/** 一条底淡入的那一条 gain（0 → 1）。 */
const fadeOf = (ctx: FakeCtx) => ctx.nodes.find((n) => n.kind === "gain" && n.gain.ev[0]?.[1] === 0 && n.gain.ev[1]?.[0] === "lin" && n.gain.ev[1][1] === 1);
const mid = (g: readonly [number, number] | number[]) => ((g[0] + g[1]) / 2) * 1000;
const summer = new Date(2026, 6, 15, 22, 20, 0);
const winter = new Date(2026, 0, 15, 22, 20, 0);

describe("窗外：什么天、什么时辰该有哪些声音", () => {
  it("暖季冷季：北半球 4–10 月暖，南半球反过来，南北纬 20° 以内一直暖，没设城市当北半球", () => {
    expect(seasonOf(new Date(2026, 6, 1))).toBe("warm");
    expect(seasonOf(new Date(2026, 0, 1))).toBe("cold");
    expect(seasonOf(new Date(2026, 0, 1), { lat: -33.9, lon: 151.2 })).toBe("warm");
    expect(seasonOf(new Date(2026, 6, 1), { lat: -33.9, lon: 151.2 })).toBe("cold");
    expect(seasonOf(new Date(2026, 0, 1), { lat: 1.3, lon: 103.8 })).toBe("warm");
  });

  it("表（gufeng-refs §3）：雨三档带滴水、雷雨带雷；晴的白天只有鸟；阴、雾是风；雪是雪；夜里暖季虫、冷季炭火", () => {
    const day = new Date(2026, 6, 15, 10, 0, 0);
    const of = (sky: Sky | null, date = day) => ambientOf({ sky, date });
    expect(of({ phase: 0, weather: "clear" })).toEqual({ beds: [], sparse: ["bird"], level: null, night: false });
    expect(of({ phase: 0, weather: "cloudy" })).toMatchObject({ beds: ["wind"], sparse: [] });
    expect(of({ phase: 0, weather: "snow" })).toMatchObject({ beds: ["snow"], sparse: [] });
    expect(of({ phase: 0, weather: "rain", kind: "drizzle" })).toMatchObject({ beds: ["rain:light"], sparse: ["drip"], level: "light" });
    expect(of({ phase: 0, weather: "rain", kind: "rain" })).toMatchObject({ beds: ["rain:rain"], sparse: ["drip"], level: "rain" });
    expect(of({ phase: 0, weather: "storm" })).toMatchObject({ beds: ["rain:storm"], sparse: ["drip", "thunder"], level: "storm" });
    // 夜里
    expect(of({ phase: 1, weather: "clear" }, summer)).toEqual({ beds: ["insects"], sparse: ["nightbird"], level: null, night: true });
    expect(of({ phase: 1, weather: "cloudy" }, summer)).toMatchObject({ beds: ["wind", "insects"] });
    expect(of({ phase: 1, weather: "rain" }, summer)).toMatchObject({ beds: ["rain:rain"], sparse: ["drip"] });
    expect(of({ phase: 1, weather: "clear" }, winter)).toMatchObject({ beds: ["fire"], sparse: ["crackle", "nightbird"] });
    // 下雨下雪的夜没有夜鸟
    expect(of({ phase: 1, weather: "storm" }, summer).sparse).toEqual(["drip", "thunder"]);
    expect(of({ phase: 1, weather: "snow" }, winter)).toMatchObject({ beds: ["snow", "fire"], sparse: ["crackle"] });
    // 黄昏过半才算夜里；没有天（不该有的情况）什么都不响
    expect(of({ phase: 0.25, weather: "clear" }, summer).night).toBe(false);
    expect(of({ phase: 0.5, weather: "clear" }, summer).night).toBe(true);
    expect(of(null)).toEqual({ beds: [], sparse: [], level: null, night: false });
  });

  it("离下一个整点多久", () => {
    expect(untilHour(new Date(2026, 6, 15, 10, 20, 0))).toBe(40 * 60_000);
  });
});

describe("窗外：接线", () => {
  it("下雨：起一条雨的底（0 → 1 淡入 4 秒），声像偏左；滴水的定时器按那一档的间隔排，到了响一声再排下一次", () => {
    const { a, ctx, fire, pans } = setup({ sky: { phase: 0, weather: "rain", kind: "rain" } });
    a.sync();
    expect(a.state()).toMatchObject({ beds: ["rain:rain"], sparse: ["drip"], started: 1 });
    const fade = fadeOf(ctx);
    expect(fade.gain.ev).toEqual([
      ["set", 0, 10],
      ["lin", 1, 10 + FADE],
    ]);
    expect(pans()[0].pan.ev[0][1]).toBe(PAN.out);
    // 屋外的：先隔一道窗和墙（高通 60 → 低通 → 高架压低），再声像
    const wall = fade.outs[0];
    expect([wall.kind, wall.type]).toEqual(["biquad", "highpass"]);
    expect(wall.outs[0].type).toBe("lowpass");
    fire(mid(AMBIENT_GAPS.drip.rain));
    expect(a.state().played).toEqual(["drip"]);
    expect(a.state().sparse).toEqual(["drip"]);
    // 再对一遍不重起
    a.sync();
    expect(a.state().started).toBe(1);
  });

  it("换天：旧的底 4 秒淡到 0 再停，新的同时淡入；不要的稀疏声撤掉", () => {
    const { a, ctx, env, liveTimers } = setup({ sky: { phase: 0, weather: "rain", kind: "rain" } });
    a.sync();
    const old = fadeOf(ctx);
    env.sky = { phase: 0, weather: "cloudy" };
    ctx.currentTime = 30;
    a.sync();
    expect(a.state()).toMatchObject({ beds: ["wind"], sparse: [], started: 2 });
    expect(old.gain.ev.at(-1)).toEqual(["lin", 0, 30 + FADE]);
    expect(ctx.stops.length).toBeGreaterThan(0);
    expect(ctx.stops.every((t) => Math.abs(t - (30 + FADE + 0.05)) < 1e-9)).toBe(true);
    expect(liveTimers().some((t) => Math.abs(t.ms - mid(AMBIENT_GAPS.drip.rain)) < 1)).toBe(false);
  });

  it("声音层不能出声了（关、藏起来、暂停）：底很快收住，定时器全撤；回来再起", () => {
    const { a, ctx, env, change, liveTimers } = setup({ sky: { phase: 0, weather: "storm" } });
    a.sync();
    expect(a.state().beds).toEqual(["rain:storm"]);
    expect(liveTimers().length).toBeGreaterThan(0);
    env.ok = false;
    ctx.currentTime = 20;
    change();
    expect(a.state()).toMatchObject({ beds: [], sparse: [], hour: false, clock: false });
    // 只剩断开节点的那一个（不再叫醒别的）
    expect(liveTimers().every((t) => t.ms <= CUT * 1000 + 200)).toBe(true);
    expect(ctx.stops.every((t) => Math.abs(t - (20 + CUT + 0.05)) < 1e-9)).toBe(true);
    env.ok = true;
    change();
    expect(a.state()).toMatchObject({ beds: ["rain:storm"], sparse: ["drip", "thunder"], started: 2 });
  });

  it("设置「环境」关：什么都不起；开了才起", () => {
    const { a } = setup({ sky: { phase: 0, weather: "rain" } });
    a.setEnabled(false);
    expect(a.state()).toMatchObject({ enabled: false, beds: [], sparse: [] });
    a.setEnabled(true);
    expect(a.state()).toMatchObject({ enabled: true, beds: ["rain:rain"] });
  });

  it("雷：光照层在闪电时跟它（亮起后 THUNDER_LAG 秒到，自己的定时器到了不响）；不闪时自己按间隔排", () => {
    const s = setup({ sky: { phase: 0, weather: "storm" }, flashing: true });
    s.a.sync();
    s.fire(mid(AMBIENT_GAPS.thunder));
    expect(s.a.state().played).toEqual([]);
    s.a.thunder();
    s.a.thunder();
    s.fire(THUNDER_LAG * 1000);
    expect(s.a.state().played).toEqual(["thunder"]);
    // 远的声音偏得少
    expect(s.pans().at(-1).pan.ev[0][1]).toBe(PAN.far);
    const t = setup({ sky: { phase: 0, weather: "storm" }, flashing: false });
    t.a.sync();
    t.fire(mid(AMBIENT_GAPS.thunder));
    expect(t.a.state().played).toEqual(["thunder"]);
    // 不是雷雨时闪电的通知不管
    const u = setup({ sky: { phase: 0, weather: "rain" } });
    u.a.sync();
    u.a.thunder();
    expect(u.liveTimers().some((x) => Math.abs(x.ms - THUNDER_LAG * 1000) < 1)).toBe(false);
  });

  it("游历里（时辰是那一层的）整点不敲更鼓，别的照响", () => {
    const j = setup({ sky: { phase: 1, weather: "clear" }, date: summer, journey: true });
    j.a.sync();
    expect(j.a.state().beds).toEqual(["insects"]);
    j.fire(untilHour(summer) + 50);
    expect(j.a.state().played).toEqual([]);
  });

  it("小雨的点比雨的轻（gain 0.7）", () => {
    const l = setup({ sky: { phase: 0, weather: "rain", kind: "drizzle" } });
    l.a.sync();
    const before = l.ctx.nodes.length;
    l.fire(mid(AMBIENT_GAPS.drip.light) * 1);
    expect(l.a.state().played).toEqual(["drip"]);
    // drip 自己那条 bus 的响度里乘了 0.7：和同样随机数下雨那一档的比
    const r = setup({ sky: { phase: 0, weather: "rain", kind: "rain" } });
    r.a.sync();
    const rb = r.ctx.nodes.length;
    r.fire(mid(AMBIENT_GAPS.drip.rain));
    const busGain = (c: any, from: number) => c.nodes.slice(from).find((n: any) => n.kind === "gain" && n.gain.ev[0]?.[1] > 0 && n.gain.ev[0][1] < 1).gain.ev[0][1];
    expect(busGain(l.ctx, before) / busGain(r.ctx, rb)).toBeCloseTo(0.7, 5);
  });

  it("更鼓：夜里整点一声，白天不敲；敲完排下一个整点", () => {
    const night = setup({ sky: { phase: 1, weather: "clear" }, date: summer });
    night.a.sync();
    expect(night.a.state().beds).toEqual(["insects"]);
    night.fire(untilHour(summer) + 50);
    expect(night.a.state().played).toEqual(["watch"]);
    expect(night.a.state().hour).toBe(true);
    const day = setup({ sky: { phase: 0, weather: "clear" } });
    day.a.sync();
    day.fire(40 * 60_000 + 50);
    expect(day.a.state().played).toEqual([]);
  });

  it("晴的白天：只有鸟，一阵一阵的——一阵里几声隔几秒，叫完静 1–4 分钟再来；中途天变了剩下的不叫。冷季的夜：炭火的底略偏右，噼啪另排", () => {
    const d = setup({ sky: { phase: 0, weather: "clear" } });
    d.a.sync();
    expect(d.a.state()).toMatchObject({ beds: [], sparse: ["bird"] });
    expect(AMBIENT_GAPS.bird).toEqual([60, 240]);
    // 刚开始：四分之一的间隔就来第一阵（假随机 0.5：一阵 4 声，各隔 4.8 秒）
    d.fire(mid(AMBIENT_GAPS.bird) * 0.25);
    expect(d.a.state().played).toEqual([]);
    for (const ms of [0, 4800, 9600]) d.fire(ms);
    expect(d.a.state().played).toEqual(["bird", "bird", "bird"]);
    // 下一阵排在这一阵叫完再静一个间隔以后
    expect(d.liveTimers().some((t) => Math.abs(t.ms - (14400 + mid(AMBIENT_GAPS.bird))) < 1)).toBe(true);
    // 还剩一声没叫，天阴了：不叫了
    d.env.sky = { phase: 0, weather: "cloudy" };
    d.a.sync();
    d.fire(14400);
    expect(d.a.state().played).toEqual(["bird", "bird", "bird"]);
    // 夜里的鸟：一次一声，隔得久
    const w = setup({ sky: { phase: 1, weather: "clear" }, date: summer });
    w.a.sync();
    expect(w.a.state().sparse).toEqual(["nightbird"]);
    w.fire(mid(AMBIENT_GAPS.nightbird));
    expect(w.a.state().played).toEqual(["bird"]);
    const n = setup({ sky: { phase: 1, weather: "clear" }, date: winter });
    n.a.sync();
    expect(n.a.state()).toMatchObject({ beds: ["fire"], sparse: ["crackle", "nightbird"] });
    expect(n.pans()[0].pan.ev[0][1]).toBe(PAN.room);
    // 炭火在屋里：不隔墙，直接接声像
    expect(fadeOf(n.ctx).outs[0].kind).toBe("pan");
  });
  it("炭火在画面左边（和夜里的火光同一处）；噼啪一声，叫 onCrackle 让火光亮一下", () => {
    expect(PAN.room).toBeLessThan(0);
    expect(PAN.room).toBeGreaterThan(PAN.out);
    let n = 0;
    const d = setup({ sky: { phase: 1, weather: "clear" }, date: winter, onCrackle: () => void n++ });
    d.a.sync();
    d.fire(mid(AMBIENT_GAPS.crackle));
    expect(d.a.state().played).toEqual(["crackle"]);
    expect(n).toBe(1);
    // 别的声（夜鸟）不叫它
    d.fire(mid(AMBIENT_GAPS.nightbird));
    expect(n).toBe(1);
    // 光那一边出错不连累声音
    const e = setup({ sky: { phase: 1, weather: "clear" }, date: winter, onCrackle: () => { throw new Error("x"); } });
    e.a.sync();
    e.fire(mid(AMBIENT_GAPS.crackle));
    expect(e.a.state().played).toEqual(["crackle"]);
  });
});

describe("窗外：刮大风", () => {
  const noon = new Date(2026, 6, 1, 12);
  it("叠在哪种天上都有风声；鸟不出来；不刮时照旧", () => {
    for (const weather of ["clear", "cloudy", "rain", "storm", "snow"]) {
      const a = ambientOf({ sky: { phase: 0, weather, wind: GALE_SOUND + 4 }, date: noon });
      expect(a.beds.filter((b) => b === "wind"), weather).toHaveLength(1);
      expect(a.sparse).not.toContain("bird");
    }
    expect(ambientOf({ sky: { phase: 0, weather: "clear" }, date: noon }).beds).not.toContain("wind");
    expect(ambientOf({ sky: { phase: 0, weather: "clear", wind: 2 }, date: noon }).sparse).toContain("bird");
    // 雨照样有雨声
    expect(ambientOf({ sky: { phase: 0, weather: "rain", wind: GALE_SOUND }, date: noon }).beds).toContain("rain:rain");
  });
});

describe("环境：曲关着时只留雨", () => {
  const noon = new Date(2026, 6, 1, 12);
  it("鸟、虫、炭火、风、雪、夜鸟都没有；雨三档的底、滴水、雷照旧，冷季雨夜只剩雨", () => {
    const of = (sky: Sky & { wind?: number }, date = noon) => {
      const { beds, sparse } = ambientOf({ sky, date, music: false });
      return [...beds, ...sparse];
    };
    for (const weather of ["clear", "cloudy", "snow"]) for (const phase of [0, 1]) for (const date of [summer, winter]) expect(of({ phase, weather, wind: GALE_SOUND }, date)).toEqual([]);
    expect(of({ phase: 0, weather: "rain", kind: "drizzle" })).toEqual(["rain:light", "drip"]);
    expect(of({ phase: 1, weather: "rain" }, winter)).toEqual(["rain:rain", "drip"]);
    expect(of({ phase: 1, weather: "storm" }, winter)).toEqual(["rain:storm", "drip", "thunder"]);
  });

  it("曲关掉：炭火马上收（不是换天的慢淡出），雨不断；曲再开，炭火回来", () => {
    const s = setup({ sky: { phase: 1, weather: "rain" }, date: winter });
    s.a.sync();
    expect(s.a.state()).toMatchObject({ beds: ["rain:rain", "fire"], sparse: ["drip", "crackle"], started: 2 });
    s.env.music = false;
    s.a.sync();
    expect(s.a.state()).toMatchObject({ beds: ["rain:rain"], sparse: ["drip"], started: 2 });
    expect(s.liveTimers().some((t) => Math.abs(t.ms - (CUT * 1000 + 200)) < 1)).toBe(true);
    expect(s.liveTimers().some((t) => Math.abs(t.ms - (FADE * 1000 + 200)) < 1)).toBe(false);
    s.env.music = true;
    s.a.sync();
    expect(s.a.state()).toMatchObject({ beds: ["rain:rain", "fire"], sparse: ["drip", "crackle"], started: 3 });
  });

  it("曲关着：落在树上的鸟不叫，夜里整点不敲更鼓", () => {
    const d = setup({ music: false });
    d.a.sync();
    d.a.chirp();
    expect(d.a.state().played).toEqual([]);
    const n = setup({ sky: { phase: 1, weather: "clear" }, date: summer, music: false });
    n.a.sync();
    n.fire(untilHour(summer) + 50);
    expect(n.a.state().played).toEqual([]);
  });
});

describe("环境：整体响度", () => {
  it("底和稀疏的几声都经过同一级 AMBIENT_LEVEL，接在声音层的「底」上（打开菜单一起压低），不直接接总出口", () => {
    const s = setup({ sky: { phase: 1, weather: "rain" }, date: winter });
    s.a.sync();
    s.fire(mid(AMBIENT_GAPS.drip.rain));
    const levels = new Set(s.pans().map((p) => p.outs[0]));
    expect(s.pans().length).toBe(3);
    expect(levels.size).toBe(1);
    const [level] = [...levels];
    expect(level.gain.value).toBe(AMBIENT_LEVEL);
    expect(level.outs).toEqual([s.bed]);
    expect(s.ctx.nodes.some((n) => n.outs.includes(s.input))).toBe(false);
  });
});
