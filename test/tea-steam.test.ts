// 茶杯上的热气（web/tea-steam.js）：几缕的样子按 seed 定（同一局一样、换一局换样子），茶慢慢凉（热气先浓后淡、淡到一个底）。没人在跟前（60 秒没操作）就停。
import { describe, expect, it } from "vitest";
import { COOL, createSteam, paintSteam, seedOf, steamStrength, steamWisps } from "../web/tea-steam.js";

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

describe("茶杯上的热气：没人在跟前就停（web/ambient-idle.js）", () => {
  /** 够 createSteam 用的假 DOM、假 rAF。 */
  function setup() {
    let t = 0;
    let next: (() => void) | null = null;
    let reqs = 0;
    const el = () => ({ className: "", dataset: {} as Record<string, string>, style: {} as Record<string, string>, width: 0, height: 0, getContext: () => null });
    const root = { replaceChildren() {}, append() {} };
    const doc = { hidden: false, createElement: el, addEventListener() {}, removeEventListener() {} };
    const steam = createSteam(root as never, {
      now: () => t,
      raf: (f) => ((next = () => f(t)), ++reqs),
      caf: () => (next = null),
      doc: doc as never,
    });
    const step = (ms: number) => {
      t += ms;
      const f = next;
      next = null;
      f?.();
    };
    return { steam, step, reqs: () => reqs, spinning: () => !!next };
  }
  it("setStill(true)：不再排帧、钟不走；setStill(false)：接着飘，钟从停的地方接着（不跳）", () => {
    const s = setup();
    s.steam.set([{ x: 50, y: 50, r: 20, who: "you" }], { game: "a" });
    expect(s.spinning()).toBe(true);
    for (let i = 0; i < 10; i++) s.step(50);
    const c0 = s.steam.info().clock;
    expect(c0).toBeGreaterThan(0);
    s.steam.setStill(true);
    expect(s.spinning()).toBe(false);
    expect(s.steam.info().running).toBe(false);
    const r0 = s.reqs();
    s.step(60_000);
    expect(s.reqs()).toBe(r0);
    s.steam.setStill(false);
    expect(s.steam.info().running).toBe(true);
    s.step(50);
    expect(s.steam.info().clock - c0).toBeLessThan(100);
  });
  it("hold（暂停）和 setStill 各管各的：一个解了另一个还停着", () => {
    const s = setup();
    s.steam.set([{ x: 50, y: 50, r: 20 }], { game: "a" });
    s.steam.hold(true);
    s.steam.setStill(true);
    s.steam.hold(false);
    expect(s.steam.info().running).toBe(false);
    s.steam.setStill(false);
    expect(s.steam.info().running).toBe(true);
  });
});
