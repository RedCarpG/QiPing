// 夜里的天气光（游历的天气要的）：阴、雨、雷雨、雪的夜里在灯之外混一点冷的窗光；晴夜只有灯（照以前）。
import { describe, expect, it } from "vitest";
import { NIGHT_MIX, lightOf, lightsOf, nightWindow } from "../web/feel-lighting.js";

describe("夜里的天气光", () => {
  it("晴夜只有一组灯，和以前一样", () => {
    for (const dark of [false, true]) expect(lightsOf({ phase: 1, weather: "clear" }, dark)).toEqual({ a: lightOf("night", dark), b: null, mix: 0 });
    expect(nightWindow("clear", false)).toBeNull();
  });

  it("阴、雨、雷雨、雪、闪电的夜里：冷的窗光（带窗影）混在灯下面，除了雪夜和闪电那一下，灯占一半以上", () => {
    for (const w of ["cloudy", "rain", "storm", "snow", "flash"] as const) {
      const L = lightsOf({ phase: 1, weather: w }, false);
      expect(L.b).toEqual(lightOf("night", false));
      expect(L.a.weather).toBe(w);
      expect(L.a.gobo).toBe("tree");
      expect(L.a.col![2]).toBeGreaterThan(L.a.col![0]); // 偏冷
      expect(L.mix).toBe(NIGHT_MIX[w]);
      if (w !== "flash" && w !== "snow") expect(L.mix).toBeGreaterThan(0.5);
    }
    expect(lightsOf({ phase: 1, weather: "snow" }, false).a.goboOpts!.snow).toBe(true);
    expect(lightsOf({ phase: 1, weather: "rain" }, false).a.goboOpts!.rain).toBe(1);
  });

  it("雪夜最亮、雷雨夜最暗；夜里闪电比雷雨亮得多", () => {
    const lum = (w: string) => {
      const a = nightWindow(w, false)!;
      return (a.col[0] + a.col[1] + a.col[2]) * (1 - NIGHT_MIX[w]);
    };
    expect(lum("snow")).toBeGreaterThan(lum("rain"));
    expect(lum("rain")).toBeGreaterThan(lum("storm"));
    expect(lum("cloudy")).toBeGreaterThan(lum("storm"));
    expect(lum("flash")).toBeGreaterThan(lum("storm") * 4);
  });

  it("黄昏、白天不变", () => {
    expect(lightsOf({ phase: 0, weather: "snow" }, false).b).toBeNull();
    expect(lightsOf({ phase: 0.5, weather: "storm" }, false).b).toEqual(lightOf("night", false));
  });
});
