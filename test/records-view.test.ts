// 棋录那一页的小字（web/side.js）：按天分组的小节头、棋种小字印。页面上的样子在 ux-audit2-13-29.dom.test.ts（第 13 条那一段）。
import { describe, expect, it } from "vitest";
import { dayText, kindSeal } from "../web/side.js";

describe("棋录按天分组、棋种小字印", () => {
  const now = new Date(2026, 10, 20, 9, 0).getTime();
  it("今天、昨天，再早写月-日（跨了午夜就算前一天）", () => {
    expect(dayText(new Date(2026, 10, 20, 0, 5).getTime(), now)).toBe("今天");
    expect(dayText(new Date(2026, 10, 19, 23, 59).getTime(), now)).toBe("昨天");
    expect(dayText(new Date(2026, 10, 18, 12, 0).getTime(), now)).toBe("11-18");
    expect(dayText(new Date(2026, 0, 3, 12, 0).getTime(), now)).toBe("01-03");
  });
  it("五 / 围 / 象，揭棋写「揭」", () => {
    expect(kindSeal({ game: "gomoku" })).toBe("五子棋");
    expect(kindSeal({ game: "go" })).toBe("围棋");
    expect(kindSeal({ game: "xiangqi" })).toBe("象棋");
    expect(kindSeal({ game: "xiangqi", jieqi: true })).toBe("揭棋");
  });
});
