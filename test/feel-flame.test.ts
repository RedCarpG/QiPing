// 夜里的火光（web/feel-flame.js，docs/board-games-lighting.md §2.6）：冷季炭火、别的时候油灯（和柴火声同一条）；
// 亮度按时间跳（纯函数，不用真时钟），噼啪那一下亮一下再退；按亮度调光的颜色，暗下去偏红。
import { describe, expect, it } from "vitest";
import { FLAME, flameAt, flameIn, flameOf, flicker, flickerAll, seasonOf } from "../web/feel-flame.js";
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
  it("炭火上下不超过约 8%，油灯约 4%，油灯比炭火稳", () => {
    const b = range("brazier");
    const o = range("oil");
    expect(b.hi).toBeLessThanOrEqual(1 + FLAME.brazier.amp + 1e-9);
    expect(b.lo).toBeGreaterThanOrEqual(1 - FLAME.brazier.amp - 1e-9);
    expect(o.hi).toBeLessThanOrEqual(1 + FLAME.oil.amp + 1e-9);
    expect(o.lo).toBeGreaterThanOrEqual(1 - FLAME.oil.amp - 1e-9);
    expect(b.hi - b.lo).toBeGreaterThan(o.hi - o.lo);
    // 真的在动
    expect(o.hi - o.lo).toBeGreaterThan(0.02);
  });
  it("钟的秒数十几亿时照样在动（先折回一个周期）", () => {
    const big = range("brazier", [], 1.8e9, 10);
    expect(big.hi - big.lo).toBeGreaterThan(0.03);
  });
  it("一帧到下一帧变得不猛（每秒 12 回，不闪）", () => {
    for (const kind of ["brazier", "oil"]) {
      let worst = 0;
      for (let t = 0; t < 60; t += 1 / 12) worst = Math.max(worst, Math.abs(flameAt(kind, t + 1 / 12) - flameAt(kind, t)));
      expect(worst).toBeLessThan(0.05);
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
