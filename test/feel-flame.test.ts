// 夜里的火光（web/feel-flame.js，docs/board-games-lighting.md §2.6）：冷季炭火、别的时候油灯（和柴火声同一条）；
// 亮度按时间跳、光源微晃（纯函数，不用真时钟），噼啪那一下亮一下再退，油灯偶尔一阵风；按亮度调光的颜色，暗下去偏红。
import { describe, expect, it } from "vitest";
import { FLAME, flameAt, flameDrift, flameIn, flameOf, flicker, flickerAll, seasonOf } from "../web/feel-flame.js";
import { ambientOf } from "../web/ambient.js";
import { lightOf, lightsOf } from "../web/feel-lighting.js";

const range = (kind: string, flares: number[] = [], from = 0, secs = 120, step = 1 / 12) => {
  let lo = Infinity;
  let hi = -Infinity;
  for (let t = from; t < from + secs; t += step) {
    const m = flameAt(kind, t, flares);
    lo = Math.min(lo, m);
    hi = Math.max(hi, m);
  }
  return { lo, hi };
};

describe("火光：哪种火", () => {
  it("冷季炭火、暖季油灯；南半球反过来；和柴火声同时有", () => {
    const winter = new Date(2026, 0, 15, 22);
    const summer = new Date(2026, 6, 15, 22);
    expect(flameOf(winter)).toBe("brazier");
    expect(flameOf(summer)).toBe("oil");
    expect(flameOf(summer, { lat: -33.9, lon: 151.2 })).toBe("brazier");
    expect(flameOf(winter, { lat: 1.3, lon: 103.8 })).toBe("oil");
    for (const d of [winter, summer])
      for (const place of [null, { lat: -33.9, lon: 151.2 }]) {
        const fire = ambientOf({ sky: { phase: 1, weather: "clear" }, date: d, place }).beds.includes("fire");
        expect(fire).toBe(flameOf(d, place) === "brazier");
        expect(seasonOf(d, place) === "cold").toBe(fire);
      }
  });
  it("夜里那一份带 flame，黄昏它在 b；白天没有", () => {
    expect(flameIn(lightsOf({ phase: 1, weather: "clear" }, false, { flame: "brazier" }))).toBe("brazier");
    expect(flameIn(lightsOf({ phase: 0.5, weather: "clear" }, false, { flame: "oil" }))).toBe("oil");
    expect(flameIn(lightsOf({ phase: 1, weather: "rain" }, true, { flame: "brazier" }))).toBe("brazier");
    expect(flameIn(lightsOf({ phase: 0, weather: "clear" }, false))).toBeNull();
  });
});

describe("火光：跳", () => {
  it("同一刻同一个样子（纯函数）", () => {
    expect(flameAt("brazier", 12.34)).toBe(flameAt("brazier", 12.34));
    expect(flameAt("oil", 1e9 + 0.5)).toBe(flameAt("oil", 1e9 + 0.5));
  });
  it("炭火上下不超过 amp（约 26%），油灯约 14%、一阵风再暗一点；油灯比炭火稳；看得出在动", () => {
    const b = range("brazier");
    const o = range("oil", [], 0, 600);
    const gustLow = FLAME.oil.gust.dip * 1.3;
    expect(b.hi).toBeLessThanOrEqual(1 + FLAME.brazier.amp + 1e-9);
    expect(b.lo).toBeGreaterThanOrEqual(1 - FLAME.brazier.amp - 1e-9);
    expect(o.hi).toBeLessThanOrEqual(1 + FLAME.oil.amp + 1e-9);
    expect(o.lo).toBeGreaterThanOrEqual(1 - FLAME.oil.amp - gustLow - 1e-9);
    expect(b.hi - b.lo).toBeGreaterThan(range("oil").hi - range("oil").lo);
    // 起伏看得出：炭火一来回 0.3 以上，油灯 0.15 以上
    expect(b.hi - b.lo).toBeGreaterThan(0.3);
    expect(range("oil").hi - range("oil").lo).toBeGreaterThan(0.15);
  });
  it("钟的秒数十几亿时照样在动（先折回一个周期）", () => {
    const big = range("brazier", [], 1.8e9, 10);
    expect(big.hi - big.lo).toBeGreaterThan(0.03);
  });
  it("一帧到下一帧变得不猛（每秒 12 回：细抖看得出，但不是一闪一闪）", () => {
    for (const [kind, max] of [["brazier", 0.21], ["oil", 0.15]] as const) {
      let worst = 0;
      for (let t = 0; t < 120; t += 1 / 12) worst = Math.max(worst, Math.abs(flameAt(kind, t + 1 / 12) - flameAt(kind, t)));
      expect(worst).toBeLessThan(max);
    }
  });
  it("噼啪：那一刻起很快亮上去，零点几秒退回；之前、很久以后都不管", () => {
    const at = 30;
    const base = (t: number) => flameAt("brazier", t);
    const up = (t: number) => flameAt("brazier", t, [at]) - base(t);
    expect(up(at - 0.01)).toBe(0);
    expect(up(at + FLAME.brazier.flare.rise)).toBeCloseTo(FLAME.brazier.flare.gain, 6);
    expect(up(at + 0.3)).toBeLessThan(FLAME.brazier.flare.gain * 0.5);
    expect(up(at + 3)).toBe(0);
    // 两声挨着：取亮的那个，不叠成一大下
    expect(flameAt("brazier", at + 0.04, [at, at + 0.01]) - base(at + 0.04)).toBeLessThanOrEqual(FLAME.brazier.flare.gain + 1e-9);
    // 油灯没有噼啪
    expect(flameAt("oil", at + 0.04, [at])).toBe(flameAt("oil", at + 0.04));
  });
});

describe("火光：光源微晃", () => {
  const span = (kind: "brazier" | "oil", i: number) => FLAME[kind].drift.reduce((a, r) => a + r[i], 0);
  it("同一刻同一个样子；有界（几层振幅加起来，油灯再加一阵风的歪）", () => {
    expect(flameDrift("brazier", 12.34)).toEqual(flameDrift("brazier", 12.34));
    for (const kind of ["brazier", "oil"] as const) {
      const lean = kind === "oil" ? FLAME.oil.gust.lean.map((v) => Math.abs(v) * 1.3) : [0, 0, 0];
      for (let t = 0; t < 600; t += 0.05) {
        const d = flameDrift(kind, t);
        for (let i = 0; i < 3; i++) expect(Math.abs(d[i])).toBeLessThanOrEqual(span(kind, i) + lean[i] + 1e-9);
      }
    }
  });
  it("真的在晃（炭火横着几个像素），一帧到下一帧不比正弦本身走得快、没有跳（钟的秒数十几亿也一样）", () => {
    // 几层正弦一帧最多走多远（三个方向的频率是 1、1.37、0.83 倍）：超过它就是折回周期时接错了
    const fast = [1, 1.37, 0.83].map((mul, i) => FLAME.brazier.drift.reduce((a, r) => a + (r[i] * 2 * Math.PI * r[3] * mul) / 12, 0));
    const limit = Math.hypot(...fast);
    for (const from of [0, 1.8e9]) {
      let lo = Infinity;
      let hi = -Infinity;
      let worst = 0;
      for (let t = from; t < from + 60; t += 1 / 12) {
        const a = flameDrift("brazier", t);
        const b = flameDrift("brazier", t + 1 / 12);
        lo = Math.min(lo, a[0]);
        hi = Math.max(hi, a[0]);
        worst = Math.max(worst, Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
      }
      expect(hi - lo).toBeGreaterThan(8);
      expect(worst).toBeLessThanOrEqual(limit);
    }
  });
  it("油灯偶尔一阵风：往一边歪、暗一下，一两秒回来；炭火没有", () => {
    const { every, dur, lean } = FLAME.oil.gust;
    let gusts = 0;
    let inGust = false;
    for (let t = 0; t < every * 40; t += 0.05) {
      const calm = FLAME.oil.drift.reduce((a, r) => a + r[0], 0);
      const g = flameDrift("oil", t)[0] > calm + lean[0] * 0.3;
      if (g && !inGust) gusts++;
      inGust = g;
    }
    // 每 every 秒一段、六成的段里有一阵：40 段里总有十几阵
    expect(gusts).toBeGreaterThan(10);
    expect(gusts).toBeLessThan(40);
    expect(dur).toBeLessThan(every);
    expect(FLAME.brazier.gust).toBeNull();
  });
  it("按晃到的地方挪光：只挪带火的那一份，不给就不挪", () => {
    const L = lightsOf({ phase: 1, weather: "rain" }, false, { flame: "oil" });
    const F = flickerAll(L, 1, [3, -2, 1]);
    expect(F.a).toBe(L.a);
    expect(F.b!.light).toEqual(L.b!.light!.map((v: number, i: number) => v + [3, -2, 1][i]));
    expect(flickerAll(L, 1)).toBe(L);
  });
});

describe("火光：按亮度调光", () => {
  it("颜色乘亮度，暗下去偏红；没有火的那一份不动；m = 1 原样回", () => {
    const n = lightOf("night", false, { flame: "brazier" });
    const lo = flicker(n, 0.92);
    expect(lo.col[0]).toBeCloseTo(n.col[0] * 0.92);
    expect(lo.col[2] / lo.col[0]).toBeLessThan(n.col[2] / n.col[0]);
    expect(lo.light).toEqual(n.light);
    expect(n.col).toEqual(lightOf("night", false, { flame: "brazier" }).col);
    const d = lightOf("day", false);
    expect(flicker(d, 0.9)).toBe(d);
    expect(flicker(n, 1)).toBe(n);
    const L = lightsOf({ phase: 1, weather: "rain" }, false, { flame: "oil" });
    const F = flickerAll(L, 1.04);
    expect(F.a).toBe(L.a);
    expect(F.b!.col[0]).toBeCloseTo(L.b!.col[0] * 1.04);
  });
});
