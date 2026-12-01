// 棋盘认「这次多出来的子」（web/board-view.js 的 newStones）：一次重画多了两手时，last 之外那一颗也要落下。
import { describe, expect, it } from "vitest";
import { newStones } from "../web/board-view.js";

describe("棋盘：这次多出来的子", () => {
  it("只算新上盘的 1、2；石头（3）、拿掉的、没变的都不算", () => {
    const before = [0, 1, 0, 2, 0, 0];
    const after = [1, 1, 2, 0, 3, 0];
    expect(newStones(before, after)).toEqual([0, 2]);
  });
  it("一颗没多就是空的", () => {
    expect(newStones([1, 2, 0], [1, 2, 0])).toEqual([]);
  });
});
