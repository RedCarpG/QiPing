import { describe, expect, it } from "vitest";
import { heardOver, okSlip } from "../web/slip.js";

describe("小笺上她又说了一句（heardOver）", () => {
  it("过关的小笺留着，里面换成她这一句", () => {
    const say = { text: "连成五个了。", slip: okSlip("过", "这一关过了", "连成五个了。") };
    const got = heardOver(say, "嗯，往上走。");
    expect(got.slip).toMatchObject({ seal: "过", cls: "ok", left: "这一关过了", text: "嗯，往上走。" });
  });

  it("没过的小笺留着：为什么没过挪到印旁边，下面是她这一句", () => {
    const say = { text: "20 手没连成。", slip: { seal: "败", cls: "failed", left: "这一关没过", text: "20 手没连成。" } };
    const got = heardOver(say, "没过。重来。");
    expect(got.slip).toMatchObject({ seal: "败", cls: "failed", left: "20 手没连成", text: "没过。重来。" });
    // 原来那一份不动：每次重画都从它算
    expect(say.slip.left).toBe("这一关没过");
  });

  it("题做错到头的那张写的是错在哪，不让她的话盖掉", () => {
    const say = { text: "错了两次，这一关没过。", slip: { why: "不是冲四。", used: 2, total: 2, failed: true } };
    expect(heardOver(say, "没过。重来。")).toBe(say);
  });

  it("别的时候只是她的一句话", () => {
    expect(heardOver({ text: "还有 3 手。" }, "快些！")).toEqual({ text: "快些！", tone: "her" });
    expect(heardOver(null, "来。")).toEqual({ text: "来。", tone: "her" });
  });
});
