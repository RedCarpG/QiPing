// 复盘的动画（下一版）：子上的手数淡入淡出（web/num-fade.js）、书签换一套时谁走谁来（web/slips-anim.js 的纯算部分）。
import { describe, expect, it } from "vitest";
import { NUM_FADE_MS, numFade } from "../web/num-fade.js";
import { slipsDiff, slipsKey } from "../web/slips-anim.js";

const m = (o: Record<number, string>) => new Map(Object.entries(o).map(([k, v]) => [Number(k), v] as [number, string]));

describe("手数淡入淡出", () => {
  it("新出来的从 0 淡到 1，淡完不再要帧", () => {
    const f = numFade();
    const a = f.step(0, m({ 5: "1", 6: "2" }), () => true, NUM_FADE_MS);
    expect(a.list.map((x) => x.alpha)).toEqual([0, 0]);
    expect(a.busy).toBe(true);
    const b = f.step(NUM_FADE_MS / 2, m({ 5: "1", 6: "2" }), () => true, NUM_FADE_MS);
    expect(b.list[0].alpha).toBeCloseTo(0.5, 5);
    const c = f.step(NUM_FADE_MS, m({ 5: "1", 6: "2" }), () => true, NUM_FADE_MS);
    expect(c.list.map((x) => x.alpha)).toEqual([1, 1]);
    expect(c.busy).toBe(false);
  });

  it("不标了（退出复盘）：子还在的淡掉，淡完拿掉；子没了的直接拿掉", () => {
    const f = numFade();
    f.step(0, m({ 5: "1", 6: "2" }), () => true, NUM_FADE_MS);
    f.step(NUM_FADE_MS, m({ 5: "1", 6: "2" }), () => true, NUM_FADE_MS);
    const out = f.step(1000, new Map(), (c) => c === 5, NUM_FADE_MS);
    expect(out.list).toEqual([{ cell: 5, text: "1", alpha: 1 }]);
    expect(out.busy).toBe(true);
    const mid = f.step(1000 + NUM_FADE_MS / 2, new Map(), (c) => c === 5, NUM_FADE_MS);
    expect(mid.list[0].alpha).toBeCloseTo(0.5, 5);
    const end = f.step(1000 + NUM_FADE_MS, new Map(), (c) => c === 5, NUM_FADE_MS);
    expect(end.list).toEqual([]);
  });

  it("淡到一半又要标：从当时的深浅接着淡回来，不闪", () => {
    const f = numFade();
    f.step(0, m({ 5: "1" }), () => true, NUM_FADE_MS);
    f.step(NUM_FADE_MS, m({ 5: "1" }), () => true, NUM_FADE_MS);
    f.step(1000, new Map(), () => true, NUM_FADE_MS);
    const back = f.step(1000 + NUM_FADE_MS / 2, m({ 5: "1" }), () => true, NUM_FADE_MS);
    expect(back.list[0].alpha).toBeCloseTo(0.5, 5);
  });

  it("动效关：直接是最后的样子", () => {
    const f = numFade();
    const a = f.step(0, m({ 5: "1" }), () => true, 0);
    expect(a).toEqual({ list: [{ cell: 5, text: "1", alpha: 1 }], busy: false });
    expect(f.step(1, new Map(), () => true, 0)).toEqual({ list: [], busy: false });
  });
});

describe("书签换一套", () => {
  it("下完 → 复盘：再来一局留着，复盘换成上一手、下一手", () => {
    expect(slipsDiff(["复盘", "再来一局"], ["上一手", "下一手", "再来一局"])).toEqual({ stay: ["再来一局"], add: ["上一手", "下一手"], drop: ["复盘"] });
  });
  it("一样的不算换；竖横算在样子里", () => {
    expect(slipsDiff(["悔棋", "认输"], ["悔棋", "认输"])).toEqual({ stay: ["悔棋", "认输"], add: [], drop: [] });
    expect(slipsKey("v", ["a"])).not.toBe(slipsKey("h", ["a"]));
  });
});
