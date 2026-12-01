// 窗外的树影摇（光照层 L3，web/feel-drift.js 的 swayOf / swayAt）：风多大按天气定（以后按风速），位置是解析式，时间都是给定的数（不用真钟）。
import { describe, expect, it } from "vitest";
import { GALE, GLASS_DOWN, RAIN_SLIDE, SWAY, rainSlides, slideAt, slidesOf, swayAt, swayMax, swayOf, windOf } from "../web/feel-drift.js";

describe("树影摇：风多大", () => {
  it("晴天很轻；阴天、下雪差不多；下雨大一些；雷雨最大、也最快", () => {
    const c = swayOf("clear");
    const r = swayOf("rain");
    const s = swayOf("storm");
    expect(c.amp).toBeGreaterThan(0);
    expect(c.amp).toBeLessThanOrEqual(4);
    expect(swayOf("cloudy").amp).toBeLessThan(r.amp);
    expect(swayOf("snow").amp).toBeLessThan(r.amp);
    expect(r.amp).toBeGreaterThan(c.amp * 2);
    expect(s.amp).toBeGreaterThan(r.amp);
    expect(s.speed).toBeGreaterThan(r.speed);
    expect(r.speed).toBeGreaterThan(c.speed);
  });
  it("闪电那一下当雷雨；不认得的天气当晴", () => {
    expect(swayOf("flash")).toEqual(swayOf("storm"));
    expect(swayOf("whatever")).toEqual(swayOf("clear"));
  });
  it("有风速时风和天气两样取大的：风越大摇得越大，过了上限不再涨；下雨又刮大风不比只下雨小", () => {
    const a = swayOf("clear", 0);
    const b = swayOf("clear", 7);
    const m = swayOf("clear", SWAY.wind.at);
    expect(a.amp).toBe(Math.max(SWAY.wind.calm, swayOf("clear").amp));
    expect(b.amp).toBeGreaterThan(a.amp);
    expect(m.amp).toBe(SWAY.wind.max);
    expect(swayOf("clear", 100)).toEqual(m);
    expect(swayOf("storm", 0)).toEqual(swayOf("storm"));
    for (const w of ["clear", "cloudy", "rain", "storm", "snow"]) {
      const g = swayOf(w, GALE);
      expect(g.amp, w).toBeGreaterThanOrEqual(swayOf(w).amp);
      expect(g.speed, w).toBeGreaterThanOrEqual(swayOf(w).speed);
    }
    // 大风：晴天也摇得差不多和雷雨一样大
    expect(swayOf("clear", GALE).amp).toBeGreaterThan(swayOf("rain").amp);
    expect(swayOf("clear", true)).toEqual(swayOf("clear", GALE));
  });
  it("认得的风：true 是大风，不小于 0 的数照用，别的不算", () => {
    expect(windOf(true)).toBe(GALE);
    expect(windOf(5)).toBe(5);
    expect(windOf(0)).toBe(0);
    for (const v of [null, undefined, false, -1, Number.NaN, "12"]) expect(windOf(v)).toBeNull();
    // 风速不是数（还没接上）时照天气
    expect(swayOf("rain", null)).toEqual(swayOf("rain"));
    expect(swayOf("rain", Number.NaN)).toEqual(swayOf("rain"));
  });
});

describe("树影摇：t 秒时摇到哪", () => {
  const ts = Array.from({ length: 400 }, (_, i) => i * 0.25);
  it("同一个 t 同一个样子", () => {
    const sw = swayOf("rain");
    expect(swayAt(sw, 12.5)).toEqual(swayAt(sw, 12.5));
  });
  it("有界：摇幅不超过 swayMax，横的比竖的小", () => {
    for (const w of ["clear", "rain", "storm"]) {
      const sw = swayOf(w);
      for (const t of ts) {
        const q = swayAt(sw, t);
        expect(q.y).toBeGreaterThan(0);
        expect(q.y).toBeLessThanOrEqual(swayMax(sw) + 1e-9);
        expect(q.x).toBeLessThan(q.y);
      }
    }
  });
  it("一阵一阵的：摇幅在 100 秒里有起有落", () => {
    const ys = ts.map((t) => swayAt(swayOf("clear"), t).y);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(swayOf("clear").amp * 0.5);
  });
  it("相位折回 0…2π（钟的秒数十几亿，着色器的 32 位浮点放不下）", () => {
    const q = swayAt(swayOf("storm"), 1_795_000_000.123);
    expect(q.ph).toHaveLength(3);
    for (const p of q.ph) {
      expect(p).toBeGreaterThanOrEqual(0);
      expect(p).toBeLessThan(Math.PI * 2);
    }
  });
  it("相位跟着时间走，雨天比晴天走得快；1 / fps 秒走的一步不大（一帧不跳），钟很大时也一样", () => {
    const arc = (a: number, b: number) => {
      const d = Math.abs(a - b) % (Math.PI * 2);
      return Math.min(d, Math.PI * 2 - d);
    };
    const T = 1_795_000_000;
    const step = (w: string) => arc(swayAt(swayOf(w), T + 1 / SWAY.fps).ph[0], swayAt(swayOf(w), T).ph[0]);
    expect(step("rain")).toBeGreaterThan(step("clear"));
    expect(step("clear")).toBeGreaterThan(0);
    expect(step("storm")).toBeLessThan(0.5);
    for (let i = 0; i < 3; i++) expect(arc(swayAt(swayOf("storm"), T + 1 / SWAY.fps).ph[i], swayAt(swayOf("storm"), T).ph[i])).toBeLessThan(0.65);
  });
});

describe("窗上的雨滴往下滑", () => {
  const spots = [
    { x: 100, y: 100 },
    { x: 200, y: 160 },
    { x: 300, y: 80 },
  ];
  it("窗上的「往下」投在桌上朝窗那边（画面上往上、略偏左，顺着窗格竖条）", () => {
    expect(GLASS_DOWN[1]).toBeLessThan(0);
    expect(GLASS_DOWN[0]).toBeLessThan(0);
    expect(Math.hypot(GLASS_DOWN[0], GLASS_DOWN[1])).toBeCloseTo(1, 3);
    // 窗格竖条的斜度：transform(1, 0.12, 0.38, 1) 的 (0.38, 1)
    expect(GLASS_DOWN[0] / GLASS_DOWN[1]).toBeCloseTo(0.38, 2);
    expect(RAIN_SLIDE.down).toEqual(GLASS_DOWN);
  });
  it("几颗：雨 3、雷雨 5、别的天 0", () => {
    expect(slidesOf("rain")).toBe(RAIN_SLIDE.n.rain);
    expect(slidesOf("storm")).toBe(RAIN_SLIDE.n.storm);
    for (const w of ["clear", "cloudy", "snow"]) expect(slidesOf(w)).toBe(0);
  });
  it("同一个 t 同一个样子；没地方滑回 null", () => {
    const [s] = rainSlides(1);
    expect(slideAt(s, 1234.5, spots)).toEqual(slideAt(s, 1234.5, spots));
    expect(slideAt(s, 1, [])).toBeNull();
  });
  it("一个周期里：冒出来 → 停 → 往下滑（只往下、不往回）→ 慢慢干掉；滑的距离在范围里", () => {
    for (const s of rainSlides(4, 9)) {
      const k0 = slideAt(s, 0, spots)!.k;
      const ts: number[] = [];
      for (let T = 0; T < s.cycle * 3; T += 0.05) ts.push(T);
      let prev: ReturnType<typeof slideAt> = null;
      for (const T of ts) {
        const d = slideAt(s, T, spots)!;
        expect(d.a).toBeGreaterThanOrEqual(0);
        expect(d.a).toBeLessThanOrEqual(1);
        const dist = Math.hypot(d.x - d.x0, d.y - d.y0);
        expect(dist).toBeLessThanOrEqual(RAIN_SLIDE.dist[1] + 1e-9);
        // 窗上往下淌，影子朝窗那边走（窗影上下倒过来）：画面上 y 只减不增、略往左
        expect(d.y).toBeLessThanOrEqual(d.y0);
        expect(d.x).toBeLessThanOrEqual(d.x0);
        if (prev && prev.k === d.k) expect(d.y).toBeLessThanOrEqual(prev.y + 1e-9);
        prev = d;
      }
      // 换了周期换一颗（多半换地方）
      expect(slideAt(s, s.cycle * 2.5, spots)!.k).not.toBe(k0);
    }
  });
  it("周期开头淡入、结尾干掉（浓淡接近 0）", () => {
    const s = { seed: 5, cycle: 6, ph: 0 };
    expect(slideAt(s, 0.01, spots)!.a).toBeLessThan(0.1);
    expect(slideAt(s, 5.99, spots)!.a).toBeLessThan(0.1);
    expect(slideAt(s, 3, spots)!.a).toBe(1);
  });
});
