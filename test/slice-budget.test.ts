// web/think.js 的 sliceBudget：切片按时间也按步数收，时间不走（假时钟停着）时一段也会让出来，不会一直转。
import { afterEach, describe, expect, it, vi } from "vitest";
import { sliceBudget } from "../web/think.js";

describe("sliceBudget", () => {
  afterEach(() => vi.restoreAllMocks());

  it("时间不走时算满步数就停", () => {
    vi.spyOn(performance, "now").mockReturnValue(1000);
    const more = sliceBudget(10, 50);
    let n = 0;
    while (more()) n++;
    expect(n).toBe(50);
  });

  it("时间到了就停（步数还没满）", () => {
    let t = 0;
    vi.spyOn(performance, "now").mockImplementation(() => (t += 1));
    const more = sliceBudget(10, 1_000_000);
    let n = 0;
    while (more()) n++;
    expect(n).toBeLessThan(12);
    expect(n).toBeGreaterThan(5);
  });
});
