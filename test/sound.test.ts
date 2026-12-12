// 声音（web/sound.js、web/sound-synth.js、web/feel-sound.js）：默认关时一个 AudioContext 都不建；开了以后第一次手势才建；
// 每个时刻按对的种类、对的时刻排；藏起来 / onPause / 关掉时不出声并停掉正在响的；跳到最后不补响（已经在响的不停）；动效关了照响（命中在当下）；
// 音量存进偏好。假的 AudioContext 记下建了哪些节点、排在什么时候；不用真时钟。
/* eslint-disable @typescript-eslint/no-explicit-any */
import { writeFileSync } from "node:fs";
import { tmpDir } from "./tmp-dir.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createSound, useSound } from "../web/sound.js";
import { KNEE, LEGACY_GAINS, LEGACY_VOLUME, LOUD_FROM, RANGE_DB, VOLUME_DEFAULT, cleanVolume, gainOf, volumeIcon, volumeOfGain } from "../web/volume.js";
import { AMBIENT_GAPS, BEDS, BED_TRIM, BIRDS, DRIP_ON, NIGHT_BIRDS, TRIM, VOICES, VOLUMES, birdBout, clinkPlan, leadOf, seeded, shardTimes } from "../web/sound-synth.js";
import { END_HIT, PIN_AFTER, pinSound, blockSound, dropSound, endSound, goCaptureSound, illegalSound, keySound, kindOf, moveSound, shardsOf } from "../web/feel-sound.js";
import { setMotionPref } from "../web/motion.js";
import { createFeel } from "../web/feel.js";
import { KEY, arriveAt } from "../web/feel-moments.js";
import { BISHOP, CANNON, KING, KNIGHT, PAWN, ROOK, piece } from "../web/xiangqi-rules.js";

/** 假的 AudioParam：记下排的值。 */
function param(v = 0) {
  const ev: [string, number, number][] = [];
  return {
    value: v,
    ev,
    setValueAtTime: (x: number, t: number) => void ev.push(["set", x, t]),
    linearRampToValueAtTime: (x: number, t: number) => void ev.push(["lin", x, t]),
    exponentialRampToValueAtTime: (x: number, t: number) => {
      if (!(x > 0)) throw new RangeError("exponential ramp to non-positive");
      ev.push(["exp", x, t]);
    },
    setTargetAtTime: (x: number, t: number) => void ev.push(["target", x, t]),
    cancelScheduledValues: (t: number) => void ev.push(["cancel", 0, t]),
  };
}
/** 假的 AudioContext：建了哪些节点、声源从什么时候起、bus 断开了没有。 */
class FakeCtx {
  static made = 0;
  currentTime = 0;
  sampleRate = 48000;
  state = "suspended";
  resumed = 0;
  nodes: any[] = [];
  starts: number[] = [];
  stops: number[] = [];
  destination = { connect() {} };
  constructor() {
    FakeCtx.made++;
  }
  resume() {
    this.resumed++;
    this.state = "running";
    return Promise.resolve();
  }
  private node(kind: string, extra: Record<string, unknown> = {}) {
    const n: any = {
      kind,
      outs: [] as any[],
      disconnected: false,
      connect: (to: any) => (n.outs.push(to), to),
      disconnect: () => {
        n.disconnected = true;
      },
      ...extra,
    };
    this.nodes.push(n);
    return n;
  }
  private source(kind: string, extra: Record<string, unknown> = {}) {
    return this.node(kind, { start: (t: number) => void this.starts.push(t), stop: (t: number) => void this.stops.push(t), ...extra });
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
    return this.node("biquad", { type: "lowpass", frequency: param(350), Q: param(1) });
  }
  createWaveShaper() {
    return this.node("shaper", { curve: null });
  }
  createConvolver() {
    return this.node("conv", { buffer: null });
  }
  createDynamicsCompressor() {
    return this.node("comp", { threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() });
  }
  createBuffer(ch: number, n: number) {
    const data = Array.from({ length: ch }, () => new Float32Array(n));
    return { getChannelData: (c: number) => data[c] };
  }
}
/** 假的 document：hidden、事件。 */
function fakeDoc() {
  const on = new Map<string, ((e?: unknown) => void)[]>();
  return {
    hidden: false,
    addEventListener: (k: string, f: (e?: unknown) => void) => on.set(k, [...(on.get(k) ?? []), f]),
    removeEventListener() {},
    fire(k: string) {
      for (const f of on.get(k) ?? []) f();
    },
  };
}
function setup() {
  FakeCtx.made = 0;
  let last: FakeCtx | null = null;
  const doc = fakeDoc();
  const timers: (() => void)[] = [];
  const s = createSound({
    make: () => (last = new FakeCtx()),
    doc,
    win: { addEventListener() {} },
    setTimeout: (f) => void timers.push(f),
  });
  return { s, doc, ctx: () => last as FakeCtx | null, flush: () => timers.splice(0).forEach((f) => f()) };
}
/** 这一声的 bus（接在总出口上的那条 gain）。 */
const buses = (c: FakeCtx) => c.nodes.filter((n) => n.kind === "gain" && n.outs.some((o: any) => o.kind === "gain" && o.outs.some((x: any) => x.kind === "comp")));

afterEach(() => {
  useSound(null);
  setMotionPref("normal");
});

describe("声音层（web/sound.js）", () => {
  it("默认关：点了、按了键、要出声，一个 AudioContext 都不建", () => {
    const { s, doc } = setup();
    doc.fire("pointerdown");
    doc.fire("keydown");
    expect(s.cue("stone")).toBe(false);
    s.setPrefs({ volume: "l" });
    expect(s.cue("drum")).toBe(false);
    expect(FakeCtx.made).toBe(0);
    expect(s.state()).toMatchObject({ on: false, ctx: false, cued: 0 });
  });

  it("开了也要等第一次手势才建、才 resume；之后每一声排进 ctx 的时间里", () => {
    const { s, doc, ctx } = setup();
    s.setPrefs({ sound: true });
    expect(s.cue("stone")).toBe(false);
    expect(FakeCtx.made).toBe(0);
    doc.fire("pointerdown");
    expect(FakeCtx.made).toBe(1);
    expect(ctx()!.resumed).toBe(1);
    ctx()!.currentTime = 2;
    expect(s.cue("stone", { at: 300 })).toBe(true);
    // 命中 = 现在 + 0.3 秒（加 5 毫秒的余量）
    expect(Math.min(...ctx()!.starts)).toBeCloseTo(2.305, 3);
    expect(s.cue("nope")).toBe(false);
    expect(FakeCtx.made).toBe(1);
  });

  it("每一种声音都合成得出来：有声源、包络不往 0 做指数（假 param 会抛）、不放外部文件", () => {
    const c = new FakeCtx();
    const out = c.createGain();
    for (const [k, v] of Object.entries(VOICES)) {
      const before = c.starts.length;
      for (const o of [{}, { far: true }, { by: "pao", n: 8, piece: "pao" }, { noLead: true, by: "jiang", piece: "che" }, { game: "go" as const }]) {
        const end = v(c, out, 1, o);
        expect(end, k).toBeGreaterThan(1);
      }
      expect(c.starts.length, k).toBeGreaterThan(before);
      expect(TRIM[k], k).toBeGreaterThan(0);
    }
    expect(c.nodes.some((n) => n.kind === "buf" && typeof n.buffer?.getChannelData === "function")).toBe(true);
  });

  it("窗外的底（雨三档、风、虫、雪）：声源都是循环的、不放外部文件，stop 把每个声源都停在那一刻；比落子轻得多", () => {
    for (const [k, bed] of Object.entries(BEDS)) {
      for (const level of k === "rain" ? (["light", "rain", "storm"] as const) : [undefined]) {
        const c = new FakeCtx();
        const h = bed(c, c.createGain(), 1, { rng: () => 0.5, level });
        const srcs = c.nodes.filter((n) => n.kind === "buf" || n.kind === "osc");
        expect(srcs.length, k).toBeGreaterThan(0);
        expect(c.starts.length, k).toBe(srcs.length);
        expect(c.starts.every((t) => t === 1), k).toBe(true);
        const bufs = c.nodes.filter((n) => n.kind === "buf");
        expect(bufs.every((n) => n.loop && typeof n.buffer?.getChannelData === "function"), k).toBe(true);
        h.stop(9);
        expect(c.stops, k).toEqual(srcs.map(() => 9));
      }
    }
    // 炭火那一段本身录得很轻（噼啪是稀疏的尖）、虫声在高处隔了墙轻得多，trim 大一点；渲出来音量「大」时都在 −46 dBFS 上下，比落子轻得多
    for (const [k, v] of Object.entries(BED_TRIM)) expect(v, k).toBeLessThan(k === "fire" || k === "insects" ? TRIM.stone / 2 : TRIM.stone / 3);
    // 稀疏的几声：间隔都是 [最短, 最长]；白天的鸟一阵一阵的，两阵之间静 1–4 分钟（
    expect(AMBIENT_GAPS.bird).toEqual([60, 240]);
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const bout = birdBout(seeded(seed));
      expect(bout.length).toBeGreaterThanOrEqual(2);
      expect(bout.length).toBeLessThanOrEqual(5);
      expect(bout[0].at).toBe(0);
      expect(bout.at(-1)!.at).toBeLessThan(32);
      expect(bout.every((b) => BIRDS.includes(b.kind))).toBe(true);
      expect(new Set(bout.map((b) => b.kind)).size).toBeLessThanOrEqual(3);
    }
    for (const g of [AMBIENT_GAPS.thunder, AMBIENT_GAPS.crackle, ...Object.values(AMBIENT_GAPS.drip)]) expect(g[1]).toBeGreaterThan(g[0]);
    for (const k of ["drip", "thunder", "bird", "crackle", "watch"]) expect(typeof VOICES[k], k).toBe("function");
    // 八种鸟、四种材质的雨点都合成得出来
    expect(BIRDS.length).toBe(8);
    expect(DRIP_ON).toEqual(["paper", "lattice", "tile", "stone", "water"]);
    expect(NIGHT_BIRDS).toEqual(["owl"]);
    const c = new FakeCtx();
    for (const kind of [...BIRDS, ...NIGHT_BIRDS]) expect(VOICES.bird(c, c.createGain(), 1, { kind, rng: () => 0.5 }), kind).toBeGreaterThan(1);
    for (const on of DRIP_ON) expect(VOICES.drip(c, c.createGain(), 1, { on, rng: () => 0.5 }), on).toBeGreaterThan(1);
  });

  it("给「环境」借用的出口：能出声时 graph() 回 ctx 和总出口，关着、藏着、暂停着回 null；这些变了时 onChange 叫一遍", () => {
    const { s, doc } = setup();
    let n = 0;
    s.onChange(() => n++);
    expect(s.graph()).toBeNull();
    s.setPrefs({ sound: true });
    expect(s.graph()).toBeNull();
    doc.fire("pointerdown");
    expect(n).toBe(2);
    const g = s.graph();
    expect(g?.input.kind).toBe("gain");
    s.pause(true);
    expect(s.graph()).toBeNull();
    s.pause(false);
    doc.hidden = true;
    doc.fire("visibilitychange");
    expect(s.graph()).toBeNull();
    doc.hidden = false;
    doc.fire("visibilitychange");
    expect(s.graph()).not.toBeNull();
    expect(n).toBe(6);
    s.setPrefs({ sound: false });
    expect(s.graph()).toBeNull();
    expect(n).toBe(7);
  });

  it("短句（cue 带 sting）：排上时告诉 onSting 从现在起多少毫秒开始响、多少毫秒响完（曲照这个让一让）；别的不报", () => {
    const { s, doc } = setup();
    s.setPrefs({ sound: true });
    doc.fire("pointerdown");
    const got: { from: number; to: number }[] = [];
    const off = s.onSting((w) => got.push(w));
    s.cue("stone", { at: 0 });
    expect(got).toEqual([]);
    s.cue("drum", { at: 250, sting: true });
    expect(got.length).toBe(1);
    expect(got[0].from).toBeGreaterThanOrEqual(0);
    expect(got[0].from).toBeLessThanOrEqual(260);
    expect(got[0].to).toBeGreaterThan(250);
    off();
    s.cue("pin", { at: 0, sting: true });
    expect(got.length).toBe(1);
  });

  it("来势：离命中的时间够才起（吃子、将军），不够就只响命中那一下", () => {
    const { s, doc } = setup();
    s.setPrefs({ sound: true });
    doc.fire("pointerdown");
    s.cue("crack", { at: 600, by: "pao", n: 8 });
    s.cue("crack", { at: 0, by: "pao", n: 8 });
    s.cue("check", { at: 620, piece: "che" });
    s.cue("check", { at: 100, piece: "pao" });
    expect(s.state().log).toEqual([
      ["crack", 600, true],
      ["crack", 0, false],
      ["check", 620, true],
      ["check", 100, false],
    ]);
    expect(leadOf("stone")).toBe(0);
    expect(leadOf("check", { piece: "pao" })).toBeGreaterThan(leadOf("check", { piece: "bing" }));
  });

  it("跳到最后（skip）：还没响的停掉不补响，已经在响的不动", () => {
    const { s, doc, ctx, flush } = setup();
    s.setPrefs({ sound: true });
    doc.fire("pointerdown");
    s.cue("stone", { at: 0 });
    s.cue("goStone", { at: 500 });
    const [now, later] = buses(ctx()!);
    ctx()!.currentTime = 0.01;
    s.skip();
    flush();
    expect(now.disconnected).toBe(false);
    expect(later.disconnected).toBe(true);
    expect(later.gain.ev.at(-1)).toEqual(["lin", 0, expect.closeTo(0.02, 3)]);
    expect(s.state()).toMatchObject({ live: 1, dropped: 1 });
  });

  it("窗口藏起来、onPause、关掉声音：正在响的也停，期间不出声；回来照响", () => {
    const { s, doc, ctx, flush } = setup();
    s.setPrefs({ sound: true });
    doc.fire("pointerdown");
    s.cue("drum");
    doc.hidden = true;
    doc.fire("visibilitychange");
    flush();
    expect(buses(ctx()!).every((b) => b.disconnected)).toBe(true);
    expect(s.cue("stone")).toBe(false);
    doc.hidden = false;
    expect(s.cue("stone")).toBe(true);
    s.pause(true);
    flush();
    expect(buses(ctx()!).every((b) => b.disconnected)).toBe(true);
    expect(s.cue("stone")).toBe(false);
    s.pause(false);
    expect(s.cue("piece")).toBe(true);
    s.setPrefs({ sound: false });
    flush();
    expect(buses(ctx()!).every((b) => b.disconnected)).toBe(true);
    expect(s.cue("piece")).toBe(false);
  });

  it("音量 0–100：默认是以前的「小」那么响；换了总出口的增益平滑跟过去；旧的 s / m / l 也认；0 和关着一样不出声", () => {
    const { s, doc, ctx } = setup();
    s.setPrefs({ sound: true });
    doc.fire("pointerdown");
    const vol = ctx()!.nodes.find((n) => n.kind === "gain" && n.outs.some((o: any) => o.kind === "comp"));
    expect(vol.gain.ev[0][1]).toBeCloseTo(gainOf(VOLUME_DEFAULT), 6);
    expect(s.state().volume).toBe(VOLUME_DEFAULT);
    s.setPrefs({ volume: 100 });
    expect(vol.gain.ev.at(-1).slice(0, 2)).toEqual(["target", 1]);
    s.setPrefs({ volume: "m" });
    expect(s.state().volume).toBe(LEGACY_VOLUME.m);
    s.setPrefs({ volume: "loud" });
    expect(s.state().volume).toBe(LEGACY_VOLUME.m);
    s.setPrefs({ volume: 0 });
    expect(s.state().on).toBe(false);
    expect(s.cue("stone")).toBe(false);
    expect(s.graph()).toBeNull();
    s.setPrefs({ volume: 40 });
    expect(s.state().on).toBe(true);
    expect(s.cue("stone")).toBe(true);
    s.setPrefs({ sound: false });
    s.setPrefs({ volume: 60 });
    expect(s.state().on).toBe(false);
  });

  it("效果层 finish() 先叫 onFinish（声音跳过还没响的）", () => {
    let n = 0;
    const g = new Proxy({}, { get: () => () => undefined });
    const fx = { width: 0, height: 0, style: {}, getContext: () => g };
    const feel = createFeel({ fx, motion: () => "normal", raf: () => 1, caf() {}, now: () => 0, dpr: () => 1, onFinish: () => n++ });
    feel.finish();
    expect(n).toBe(1);
  });

  it("音效关着：cue 不出声、正在响的停掉，「环境」借的出口照常；再打开照响", () => {
    const { s, doc } = setup();
    s.setPrefs({ sound: true });
    doc.fire("pointerdown");
    expect(s.cue("stone", { at: 300 })).toBe(true);
    expect(s.state().live).toBe(1);
    s.setPrefs({ sfx: false });
    expect(s.state()).toMatchObject({ on: true, fx: false, live: 0 });
    expect(s.cue("stone")).toBe(false);
    expect(s.graph()).not.toBeNull();
    // 只改音量、声音开关时不动音效那一项
    s.setPrefs({ volume: 50 });
    expect(s.state().fx).toBe(false);
    s.setPrefs({ sfx: true });
    expect(s.cue("stone")).toBe(true);
  });

  it("插件存偏好：sfx 只认 true / false，没有就不写", async () => {
    const { loadPrefs } = await import("../src/prefs.js");
    const dir = tmpDir("bg-sfx-");
    const file = join(dir, "prefs.json");
    writeFileSync(file, JSON.stringify({ sfx: false }));
    expect(loadPrefs(file).sfx).toBe(false);
    writeFileSync(file, JSON.stringify({ sfx: "no" }));
    expect(loadPrefs(file)).not.toHaveProperty("sfx");
  });

  it("插件存偏好：sound 只认 true / false，volume 是 0–100 的整数（超出的夹住），以前存的小 · 中 · 大换成对应的数；没有就不写", async () => {
    const { loadPrefs } = await import("../src/prefs.js");
    const dir = tmpDir("bg-sound-");
    const file = join(dir, "prefs.json");
    writeFileSync(file, JSON.stringify({ sound: true, volume: "m" }));
    expect(loadPrefs(file)).toMatchObject({ sound: true, volume: LEGACY_VOLUME.m });
    writeFileSync(file, JSON.stringify({ sound: true, volume: 42.4 }));
    expect(loadPrefs(file).volume).toBe(42);
    writeFileSync(file, JSON.stringify({ volume: 180 }));
    expect(loadPrefs(file).volume).toBe(100);
    writeFileSync(file, JSON.stringify({ volume: -3 }));
    expect(loadPrefs(file).volume).toBe(0);
    writeFileSync(file, JSON.stringify({ sound: "yes", volume: "max" }));
    expect(loadPrefs(file).sound).toBeUndefined();
    expect(loadPrefs(file).volume).toBeUndefined();
    writeFileSync(file, JSON.stringify({}));
    expect(loadPrefs(file)).not.toHaveProperty("sound");
    expect(loadPrefs(file)).not.toHaveProperty("volume");
  });
});

describe("音量的数和增益（web/volume.js）", () => {
  it("以前三档换成的数照原来的增益反推，换过来响度差不到 0.2 dB；默认是以前的「小」", () => {
    for (const k of ["s", "m", "l"] as const) {
      const db = 20 * Math.log10(gainOf(LEGACY_VOLUME[k]) / LEGACY_GAINS[k]);
      expect(Math.abs(db)).toBeLessThan(0.2);
    }
    expect(LEGACY_VOLUME).toEqual({ s: 73, m: 88, l: 100 });
    expect(VOLUME_DEFAULT).toBe(LEGACY_VOLUME.s);
    expect(VOLUMES).toEqual(LEGACY_GAINS);
  });

  it("按分贝排：KNEE 以上每一格一样多分贝；KNEE 以下直线到 0；一路只升不降，100 是 1", () => {
    expect(gainOf(0)).toBe(0);
    expect(gainOf(100)).toBeCloseTo(1, 9);
    const step = (v: number) => 20 * Math.log10(gainOf(v + 1) / gainOf(v));
    expect(step(20)).toBeCloseTo(RANGE_DB / 100, 6);
    expect(step(90)).toBeCloseTo(RANGE_DB / 100, 6);
    expect(gainOf(KNEE / 2)).toBeCloseTo(gainOf(KNEE) / 2, 9);
    for (let v = 0; v < 100; v++) expect(gainOf(v + 1)).toBeGreaterThan(gainOf(v));
    for (let v = 0; v <= 100; v++) expect(volumeOfGain(gainOf(v))).toBe(v);
    expect(gainOf(-5)).toBe(0);
    expect(gainOf(250)).toBeCloseTo(1, 9);
  });

  it("cleanVolume 认数（取整、夹到 0–100）和旧的 s / m / l，别的回 null；图标三档", () => {
    expect(cleanVolume(55.6)).toBe(56);
    expect(cleanVolume("l")).toBe(100);
    expect(cleanVolume("55")).toBeNull();
    expect(cleanVolume(Number.NaN)).toBeNull();
    expect(cleanVolume(undefined)).toBeNull();
    expect(volumeIcon(false, 80)).toBe("off");
    expect(volumeIcon(true, 0)).toBe("off");
    expect(volumeIcon(true, VOLUME_DEFAULT)).toBe("low");
    expect(volumeIcon(true, LOUD_FROM - 1)).toBe("low");
    expect(volumeIcon(true, LOUD_FROM)).toBe("high");
    expect(volumeIcon(true, LEGACY_VOLUME.m)).toBe("high");
    // 音效、环境、曲全关着：什么也听不见，也是静音
    expect(volumeIcon(true, 80, false)).toBe("off");
    expect(volumeIcon(true, 80, true)).toBe("low");
  });
});

describe("哪一刻出哪一声（web/feel-sound.js）", () => {
  /** 记下排了什么（不建 AudioContext）。 */
  function spy() {
    const log: [string, Record<string, any>][] = [];
    useSound({ cue: (k: string, o: Record<string, any> = {}) => (log.push([k, o]), true) });
    return log;
  }

  it("落子：五子棋「嗒」、围棋略沉；拍到盘面那一刻；她的远一点；动效关了照响（当下）", () => {
    const log = spy();
    dropSound({ kind: "gomoku", by: "you" });
    dropSound({ kind: "go", by: "her" });
    expect(log.map(([k]) => k)).toEqual(["stone", "goStone"]);
    expect(log[0][1].at).toBeGreaterThan(200);
    expect(log[1][1].far).toBe(true);
    setMotionPref("off");
    dropSound({ kind: "gomoku" });
    expect(log[2]).toEqual(["stone", { at: 0, far: false }]);
  });

  it("关键一手：拍下那一刻更重的一声 +「敲」五下；「关」只响一下、在当下", () => {
    const log = spy();
    keySound({ by: "you" });
    expect(log[0]).toEqual(["key", { at: KEY.impact, far: false, game: "gomoku" }]);
    expect(log.slice(1).map(([k, o]) => [k, o.at])).toEqual([0, 1, 2, 3, 4].map((i) => ["tap", KEY.knock + i * KEY.gap]));
    log.length = 0;
    setMotionPref("off");
    keySound({});
    expect(log).toEqual([["key", { at: 0, far: false, game: "gomoku" }]]);
  });

  it("象棋：走子「啪」；吃子换成来势 + 兵刃（按吃的那颗）+ 碎块细响；将军力到将身上那一刻", () => {
    const log = spy();
    const R = (t: number) => piece(0, t);
    const B = (t: number) => piece(1, t);
    moveSound({ piece: R(ROOK) });
    expect(log.map(([k]) => k)).toEqual(["piece"]);
    log.length = 0;
    moveSound({ piece: R(CANNON), eaten: B(KNIGHT), by: "you" });
    expect(log[0][0]).toBe("crack");
    expect(log[0][1]).toMatchObject({ by: "pao", n: 8 });
    const shards = log.filter(([k]) => k === "shard");
    expect(shards.length).toBeGreaterThan(0);
    expect(Math.min(...shards.map(([, o]) => o.at))).toBeGreaterThan(log[0][1].at);
    expect(log.some(([k]) => k === "piece")).toBe(false);
    log.length = 0;
    moveSound({ piece: R(ROOK), by: "her", check: { kind: "che", mover: true } });
    const ck = log.find(([k]) => k === "check")!;
    expect(ck[1]).toMatchObject({ at: arriveAt("che"), piece: "che", far: true });
    log.length = 0;
    // 效果露面时才排（lag：那时已经走了多久）：命中的时刻往前挪这么多
    moveSound({ piece: R(ROOK), by: "her", check: { kind: "che", mover: true }, lag: 16 });
    expect(log.find(([k]) => k === "check")![1].at).toBe(arriveAt("che") - 16);
    log.length = 0;
    setMotionPref("off");
    moveSound({ piece: R(PAWN), eaten: B(PAWN), check: { kind: "bing", mover: true } });
    expect(log.find(([k]) => k === "crack")![1]).toMatchObject({ at: 0, by: "bing", n: 4 });
    expect(log.find(([k]) => k === "check")![1].at).toBe(0);
    expect([kindOf(R(KING)), kindOf(B(BISHOP)), shardsOf(B(BISHOP)), shardsOf(R(KING))]).toEqual(["jiang", "xiang", 6, 8]);
  });

  it("围棋提子：每颗落进棋盒那一刻；多了不每颗响满，最多 8 声合成一串", () => {
    const log = spy();
    goCaptureSound(3, 390);
    expect(log.map(([k]) => k)).toEqual(["clink", "clink", "clink"]);
    expect(log[0][1].at).toBeGreaterThan(390);
    log.length = 0;
    goCaptureSound(20, 390);
    expect(log.length).toBe(8);
    expect(log.at(-1)![1].gain).toBeLessThan(log[0][1].gain);
    const ats = clinkPlan(20, (i) => i * 10).map((c) => c.at);
    expect(ats).toEqual([...ats].sort((a, b) => a - b));
    expect(shardTimes(8).length).toBeGreaterThan(shardTimes(4).length);
  });

  it("终局：胜鼓、负磬、和小磬、认输木鱼，在大字砸下那一刻；「关」当下；都是短句（sting）", () => {
    const log = spy();
    endSound("win", 400);
    endSound("lose");
    endSound("draw");
    endSound("resign");
    expect(log.map(([k, o]) => [k, o.at])).toEqual([
      ["drum", 400 + END_HIT.win],
      ["qing", END_HIT.lose],
      ["draw", END_HIT.draw],
      ["resign", END_HIT.resign],
    ]);
    setMotionPref("off");
    endSound("win", 400);
    expect(log.at(-1)).toEqual(["drum", { at: 0, sting: true }]);
    // 都是短句（sting）：响的时候曲让一让
    expect(log.every(([, o]) => o.sting === true)).toBe(true);
  });

  it("定品：升品的短句等终局那一声过去再起，动效「关」也等；是短句（sting）", () => {
    const log = spy();
    expect(PIN_AFTER).toBeGreaterThan(END_HIT.win + 1300);
    pinSound();
    setMotionPref("off");
    pinSound();
    expect(log).toEqual([
      ["pin", { at: PIN_AFTER, sting: true }],
      ["pin", { at: PIN_AFTER, sting: true }],
    ]);
    expect(VOICES.pin).toBeTypeOf("function");
  });

  it("被拦一下极轻的木击；象棋走不了：将帅被拦闷鼓、蹩马腿 / 塞象眼一下小的，别的不出声", () => {
    const log = spy();
    blockSound();
    for (const k of ["check", "facing", "inCheck", "knightLeg", "bishopEye", "rookLine", "own"]) illegalSound(k);
    expect(log.map(([k]) => k)).toEqual(["block", "guard", "guard", "guard", "stuck", "stuck"]);
  });
});
