// 窗外的鸟（web/feel-birds.js）：什么天来、一次来访怎么排、t 秒时在哪；时间都是给定的数（不用真钟）。
import { describe, expect, it } from "vitest";
import { BIRDS, birdsAt, birdsKey, birdsWeather, nextGap, planVisit } from "../web/feel-birds.js";
import { rng } from "../web/feel-drift.js";

const PERCHES = [
  { x: 300, y: 120 },
  { x: 360, y: 250 },
  { x: 250, y: 200 },
];
const BOUNDS = { left: -60, right: 640, top: -30, bottom: 480 };

describe("窗外的鸟：什么天来", () => {
  it("晴、阴的白天来；雨、雪、雷雨、夜里不来；刮大风只掠过", () => {
    expect(birdsWeather({ phase: 0, weather: "clear" })).toBe("perch");
    expect(birdsWeather({ phase: 0.25, weather: "cloudy" })).toBe("perch");
    for (const w of ["rain", "storm", "snow"]) expect(birdsWeather({ phase: 0, weather: w })).toBeNull();
    expect(birdsWeather({ phase: 0.5, weather: "clear" })).toBeNull();
    expect(birdsWeather({ phase: 1, weather: "clear" })).toBeNull();
    expect(birdsWeather(null)).toBeNull();
    expect(birdsWeather({ phase: 0, weather: "clear", wind: 12 })).toBe("pass");
    expect(birdsWeather({ phase: 0, weather: "rain", wind: 12 })).toBeNull();
    expect(birdsWeather({ phase: 0, weather: "clear", wind: 3 })).toBe("perch");
  });
  it("隔多久来一次：平均两分半，在 BIRDS.gap 里；第一次早一点", () => {
    const r = rng(7);
    const gaps = Array.from({ length: 400 }, () => nextGap(r));
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(BIRDS.gap[0] * 1000);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(BIRDS.gap[1] * 1000);
    const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length / 1000;
    expect(mean).toBeGreaterThan(120);
    expect(mean).toBeLessThan(180);
    expect(nextGap(() => 0.99, true)).toBeLessThanOrEqual(BIRDS.first[1] * 1000);
  });
});

describe("窗外的鸟：一次来访", () => {
  it("同一个种子同一样；一两只，最多两只；停的时间在范围里；落下的时刻就是飞到的时刻", () => {
    let pairs = 0;
    for (let s = 1; s <= 300; s++) {
      const v = planVisit(s, PERCHES, BOUNDS)!;
      expect(planVisit(s, PERCHES, BOUNDS)).toEqual(v);
      expect(v.birds.length).toBeGreaterThanOrEqual(1);
      expect(v.birds.length).toBeLessThanOrEqual(BIRDS.max);
      if (v.birds.length === 2) pairs++;
      expect(v.lands).toHaveLength(v.birds.length);
      for (const b of v.birds) {
        if (b.pass) throw new Error("不该掠过");
        expect(b.stay).toBeGreaterThanOrEqual(BIRDS.stay[0]);
        expect(b.stay).toBeLessThanOrEqual(BIRDS.stay[1]);
        expect(PERCHES).toContainEqual(b.perch);
      }
      expect(v.lands[0]).toBeCloseTo(BIRDS.flyIn);
    }
    expect(pairs / 300).toBeGreaterThan(BIRDS.pair * 0.5);
    expect(pairs / 300).toBeLessThan(BIRDS.pair * 1.6);
  });
  it("没地方落就不来；大风天掠过不要地方落", () => {
    expect(planVisit(1, [], BOUNDS)).toBeNull();
    const p = planVisit(1, [], BOUNDS, "pass")!;
    expect(p.birds).toHaveLength(1);
    expect(p.lands).toEqual([]);
  });
  it("t 秒时：先从画面右边外飞进来，停在枝上，最后飞出画面；之后一只不剩", () => {
    const v = planVisit(3, [PERCHES[0]], BOUNDS)!;
    const b = v.birds[0] as { perch: { x: number; y: number }; t0: number; stay: number };
    const start = birdsAt(v, 0.01);
    expect(start[0].kind).toBe("fly");
    expect(start[0].x).toBeGreaterThan(BOUNDS.right);
    // 窗影上下倒着：从高处落下来，影子从枝的画面下方靠过来；飞走往高处，影子往画面下方
    expect(start[0].y).toBeGreaterThan(PERCHES[0].y);
    const sit = birdsAt(v, b.t0 + BIRDS.flyIn + 0.5);
    expect(sit[0]).toMatchObject({ kind: "perch", x: PERCHES[0].x, y: PERCHES[0].y });
    const gone = birdsAt(v, b.t0 + BIRDS.flyIn + b.stay + BIRDS.flyOut - 0.01);
    expect(gone[0].kind).toBe("fly");
    expect(gone[0].x).toBeGreaterThan(BOUNDS.right);
    expect(gone[0].y).toBeGreaterThan(PERCHES[0].y);
    expect(birdsAt(v, v.dur + 0.1)).toEqual([]);
    expect(birdsAt(null, 1)).toEqual([]);
  });
  it("停着时会换样子（歪头、低头、转身），样子没变时 key 不变（不重画）", () => {
    let changed = 0;
    for (let s = 1; s <= 60; s++) {
      const v = planVisit(s, [PERCHES[1]], BOUNDS)!;
      const b = v.birds[0] as { t0: number; stay: number };
      const t1 = b.t0 + BIRDS.flyIn + 0.05;
      expect(birdsKey(birdsAt(v, t1))).toBe(birdsKey(birdsAt(v, t1 + 0.1)));
      if (birdsKey(birdsAt(v, t1)) !== birdsKey(birdsAt(v, t1 + b.stay - 0.5))) changed++;
    }
    expect(changed).toBeGreaterThan(30);
  });
  it("掠过：从右往左横过画面", () => {
    const v = planVisit(5, [], BOUNDS, "pass")!;
    const a = birdsAt(v, 0.05)[0];
    const z = birdsAt(v, v.dur - 0.05)[0];
    expect(a.x).toBeGreaterThan(BOUNDS.right);
    expect(z.x).toBeLessThan(BOUNDS.left);
  });
});
