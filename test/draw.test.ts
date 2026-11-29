// 求和（web/draw.js）：她照局面答——她那边明显占优不接，均势、劣势接；还没算出来的当均势。
import { describe, expect, it } from "vitest";
import { DRAW_EDGE, drawAnswer } from "../web/draw.js";

describe("求和她怎么答", () => {
  it("她明显占优（≥ DRAW_EDGE）不接", () => {
    expect(drawAnswer(DRAW_EDGE)).toBe("no");
    expect(drawAnswer(60)).toBe("no");
    expect(drawAnswer(100)).toBe("no");
  });
  it("均势、她稍好一点、劣势都接", () => {
    expect(drawAnswer(0)).toBe("yes");
    expect(drawAnswer(DRAW_EDGE - 1)).toBe("yes");
    expect(drawAnswer(-40)).toBe("yes");
    expect(drawAnswer(-100)).toBe("yes");
  });
  it("还没算出局面（null、undefined、NaN）当均势，接", () => {
    expect(drawAnswer(null)).toBe("yes");
    expect(drawAnswer(undefined)).toBe("yes");
    expect(drawAnswer(Number.NaN)).toBe("yes");
  });
});
