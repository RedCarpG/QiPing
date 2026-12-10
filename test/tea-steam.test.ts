// 茶杯上的热气（web/tea-steam.js）：几缕的样子按 seed 定（同一局一样、换一局换样子），茶慢慢凉（热气先浓后淡、淡到一个底）。
import { describe, expect, it } from "vitest";
import { COOL, paintSteam, seedOf, steamStrength, steamWisps } from "../web/tea-steam.js";

describe("茶杯上的热气", () => {
  it("同一个 seed 几缕一样；换一局、换一只杯就不一样", () => {
    const a = seedOf("gomoku|20261208-201500-a1b2|her");
    expect(steamWisps(a)).toEqual(steamWisps(a));
    expect(steamWisps(seedOf("gomoku|20261208-201500-a1b2|you"))).not.toEqual(steamWisps(a));
    expect(steamWisps(seedOf("gomoku|20261208-210000-c3d4|her"))).not.toEqual(steamWisps(a));
    expect(steamWisps(a)).toHaveLength(3);
  });

  it("茶慢慢凉：开头几分钟最浓，往后淡下去，淡到底不再淡", () => {
    expect(steamStrength(0)).toBe(1);
    expect(steamStrength(COOL.hot)).toBe(1);
    const mid = steamStrength((COOL.hot + COOL.cold) / 2);
    expect(mid).toBeLessThan(1);
    expect(mid).toBeGreaterThan(COOL.floor);
    expect(steamStrength(COOL.cold)).toBe(COOL.floor);
    expect(steamStrength(COOL.cold * 4)).toBe(COOL.floor);
    let last = 1;
    for (let t = 0; t <= COOL.cold + 60_000; t += 30_000) {
      const s = steamStrength(t);
      expect(s).toBeLessThanOrEqual(last);
      last = s;
    }
  });

  it("画的时候只填几条带子（不描线、不画字），淡到 0 就不画", () => {
    const calls: string[] = [];
    const g = new Proxy({} as Record<string, unknown>, {
      get: (_t, k: string) => (k === "createLinearGradient" ? () => ({ addColorStop() {} }) : (...a: unknown[]) => (calls.push(k), a)),
      set: () => true,
    });
    const w = steamWisps(seedOf("x"));
    paintSteam(g, { r: 30 }, w, 1200, { dark: true });
    expect(calls.filter((c) => c === "fill").length).toBe(w.length);
    expect(calls).not.toContain("stroke");
    expect(calls).not.toContain("fillText");
    calls.length = 0;
    paintSteam(g, { r: 30 }, w, 1200, { strength: 0 });
    expect(calls).not.toContain("fill");
  });
});
