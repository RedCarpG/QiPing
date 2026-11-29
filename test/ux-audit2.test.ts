// 先做的 5 处里不碰页面的那一半：
// 上沿第一格的短说法（sideShort）、窄窗口启蒙 / 残局 / 游历第二行的退路（fitSide）、新局笺开着时不画窗影（noGobo）。
// 页面上的行为在 ux-audit2.dom.test.ts。
import { describe, expect, it } from "vitest";
import { fitSide, sideShort } from "../web/kinds.js";
import { lightsOf, noGobo } from "../web/feel-lighting.js";

describe("上沿挤的时候（第 8 条）", () => {
  it("sideShort：启蒙、残局去掉棋名 / 执什么，游历去掉打头的「游历」；别的不管", () => {
    expect(sideShort("启蒙 · 象棋 · 第一课 · 盘")).toBe("启蒙 · 第一课 · 盘");
    expect(sideShort("启蒙 · 围棋 · 课表")).toBe("启蒙 · 课表");
    expect(sideShort("残局 · 你执黑 · 3 手内连五")).toBe("残局 · 3 手内连五");
    expect(sideShort("游历 · 第 2 层 · 局")).toBe("第 2 层 · 局");
    // 只有两段的不动（「残局 · 做完了」）；对弈的第一格有自己的 short（turnLine）
    expect(sideShort("残局 · 做完了")).toBeUndefined();
    expect(sideShort("第 8 手 · 你执黑 · 轮到你")).toBeUndefined();
  });

  it("fitSide：先保住第二格（第几题、还剩几手），第一格换短的；再不行第二格从后往前去掉；不截半个词", () => {
    const first = { text: "残局 · 你执黑 · 3 手内连五", short: "残局 · 3 手内连五" };
    const second = "第 2 档 · 还有 3 手";
    const upTo = (n: number) => (s: string) => s.length <= n;
    expect(fitSide(first, second, () => true)).toBe("残局 · 你执黑 · 3 手内连五 · 第 2 档 · 还有 3 手");
    expect(fitSide(first, second, upTo(30))).toBe("残局 · 3 手内连五 · 第 2 档 · 还有 3 手");
    expect(fitSide(first, second, upTo(22))).toBe("残局 · 3 手内连五 · 第 2 档");
    expect(fitSide(first, second, upTo(3))).toBe("残局 · 3 手内连五");
    // 没有短说法、没有第二格
    expect(fitSide({ text: "游历 · 茶歇" }, "", () => true)).toBe("游历 · 茶歇");
  });
});

describe("新局笺开着时不画窗影（第 5 条甲）", () => {
  it("noGobo：白天的窗光去掉窗影，别的不变；夜里的灯本来就没有", () => {
    const L = lightsOf({ phase: 0, weather: "rain" }, false);
    expect(L.a.gobo).toBe("tree");
    const q = noGobo(L.a);
    expect(q.gobo).toBeNull();
    expect(q.col).toEqual(L.a.col);
    expect(q.dir).toEqual(L.a.dir);
    const night = lightsOf({ phase: 1, weather: "clear" }, true).a;
    expect(noGobo(night)).toBe(night);
    expect(noGobo(null)).toBeNull();
  });
});
