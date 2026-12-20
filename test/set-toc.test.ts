// 设置页分组目录跟着滚的算法（web/fold.js 的 tocIndexAt）：量线从页顶挪到页底，滚到底时最后一组也轮得到。
import { describe, expect, it } from "vitest";
import { tocIndexAt } from "../web/fold.js";

describe("设置页分组目录：滚到哪一组", () => {
  const tops = [0, 300, 520, 700, 880, 960];
  it("在页顶是第一组；滚过一组的开头就换到它", () => {
    expect(tocIndexAt(tops, 0, 600, 1400)).toBe(0);
    expect(tocIndexAt(tops, 250, 600, 1400)).toBe(1);
  });
  it("滚到底：最后一组（它的开头到不了页顶也算）", () => {
    expect(tocIndexAt(tops, 800, 600, 1400)).toBe(5);
  });
  it("内容不用滚：第一组；没有组：-1", () => {
    expect(tocIndexAt(tops, 0, 1400, 1000)).toBe(0);
    expect(tocIndexAt([], 0, 600, 1400)).toBe(-1);
  });
  it("越往下滚，组的序号不往回走", () => {
    let last = -1;
    for (let top = 0; top <= 800; top += 20) {
      const at = tocIndexAt(tops, top, 600, 1400);
      expect(at).toBeGreaterThanOrEqual(last);
      last = at;
    }
  });
});
