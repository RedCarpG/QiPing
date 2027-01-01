// 等效果层上那一下播完再做（web/play/index.js 的 createFxWait）：对手走和分析各等各的，互不顶掉
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFxWait } from "../web/play/index.js";

describe("等效果播完（createFxWait）", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("没在播：回 false，不排", () => {
    const fn = vi.fn();
    expect(createFxWait(() => 0)("her", fn)).toBe(false);
    vi.runAllTimers();
    expect(fn).not.toHaveBeenCalled();
  });

  it("对手等着走的时候分析也来等：两个都会叫到", () => {
    const wait = createFxWait(() => 500);
    const her = vi.fn();
    const analysis = vi.fn();
    expect(wait("her", her)).toBe(true);
    expect(wait("analysis", analysis)).toBe(true);
    vi.advanceTimersByTime(600);
    expect(her).toHaveBeenCalledTimes(1);
    expect(analysis).toHaveBeenCalledTimes(1);
  });

  it("同一个再来等：换掉上一次，只叫一次", () => {
    const wait = createFxWait(() => 500);
    const first = vi.fn();
    const second = vi.fn();
    wait("analysis", first);
    wait("analysis", second);
    vi.advanceTimersByTime(600);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});
