// 光影（「L2」）：城市、天气 → 页面（src/sky.ts）；时间和天气 → 哪种光（web/feel-lighting.js 的纯函数）。
import type { CirraHost, PluginPlace, PluginWeatherNow } from "cirra-plugins-kit/api";
import { describe, expect, it } from "vitest";
import { placeOf, readSky, watchSky } from "../src/sky.js";
import {
  CLOCK_EASE,
  DUSK_AMBER,
  FADE_MS,
  FLASH,
  LIGHTINGS,
  PHASE_STEPS,
  flashDelay,
  goboOptsOf,
  lightOf,
  lightsOf,
  phaseOf,
  skyOf,
  sunAltitude,
  timeOfPhase,
  untilChange,
  weatherOf,
  windowLight,
} from "../web/feel-lighting.js";

const at = (h: number, m = 0) => new Date(2026, 10, 22, h, m, 0, 0);
const HZ = { lat: 30.27, lon: 120.16 };

function host(o: { place?: PluginPlace | null; w?: PluginWeatherNow | null; noWeather?: boolean } = {}) {
  const fns: ((w: PluginWeatherNow | null) => void)[] = [];
  const boom = () => {
    throw new Error("没有 weather 权限");
  };
  const h = {
    place: () => (o.place === undefined ? { name: "杭州", latitude: HZ.lat, longitude: HZ.lon, timeZone: "Asia/Shanghai" } : o.place),
    weather: o.noWeather ? { now: boom, onChange: boom } : { now: () => o.w ?? null, onChange: (fn: (w: PluginWeatherNow | null) => void) => (fns.push(fn), () => void fns.splice(fns.indexOf(fn), 1)) },
  } satisfies Pick<CirraHost, "place" | "weather">;
  return { h, fns };
}

describe("src/sky.ts", () => {
  it("经纬度：合法的照报，不合法、没设的是 null", () => {
    expect(placeOf({ name: "x", latitude: 1, longitude: 2, timeZone: "UTC" })).toEqual({ lat: 1, lon: 2 });
    expect(placeOf(null)).toBeNull();
    expect(placeOf({ name: "x", latitude: Number.NaN, longitude: 2, timeZone: "UTC" })).toBeNull();
    expect(placeOf({ name: "x", latitude: 91, longitude: 2, timeZone: "UTC" })).toBeNull();
  });
  it("没给天气权限：天气 null，城市照报；也不挂 onChange", () => {
    const { h } = host({ noWeather: true });
    expect(readSky(h)).toEqual({ type: "sky", place: HZ, weather: null });
    const got: unknown[] = [];
    const stop = watchSky(h, (m) => got.push(m));
    expect(got).toHaveLength(1);
    stop();
  });
  it("watchSky：马上报一次，onChange 时再报，停了取消", () => {
    const { h, fns } = host({ w: { kind: "cloudy", code: 3, temp: 9, at: 0 } });
    const got: any[] = [];
    const stop = watchSky(h, (m) => got.push(m));
    expect(got[0].weather).toBe("cloudy");
    fns[0]({ kind: "snow", code: 71, temp: -2, at: 1 });
    expect(got[1].weather).toBe("snow");
    stop();
    expect(fns).toHaveLength(0);
  });
});

describe("光影：太阳高度、黄昏", () => {
  it("太阳高度：杭州夏至正午约 83°，半夜在地平线下；赤道春分正午接近 90°", () => {
    // 2026-06-21 12:00 北京时间 = 04:00 UTC
    expect(sunAltitude(new Date(Date.UTC(2026, 5, 21, 4, 0)), HZ.lat, HZ.lon)).toBeGreaterThan(80);
    expect(sunAltitude(new Date(Date.UTC(2026, 5, 21, 16, 0)), HZ.lat, HZ.lon)).toBeLessThan(-30);
    expect(sunAltitude(new Date(Date.UTC(2026, 2, 20, 12, 0)), 0, 0)).toBeGreaterThan(87);
  });
  it("有城市：太阳 > 6° 白天、< −6° 夜里，中间按比例（按 PHASE_STEPS 档）", () => {
    // 杭州 2026-11-22 日落约 17:00（北京时间 = 09:00 UTC）
    const t = (h: number, m: number) => new Date(Date.UTC(2026, 10, 22, h, m));
    expect(phaseOf(t(4, 0), HZ)).toBe(0);
    expect(phaseOf(t(13, 0), HZ)).toBe(1);
    const dusk = phaseOf(t(9, 0), HZ);
    expect(dusk).toBeGreaterThan(0);
    expect(dusk).toBeLessThan(1);
    expect(Math.round(dusk * PHASE_STEPS)).toBe(dusk * PHASE_STEPS);
    expect(timeOfPhase(dusk)).toBe("dusk");
    // 太阳越低越近夜里
    expect(phaseOf(t(9, 20), HZ)).toBeGreaterThanOrEqual(dusk);
  });
  it("没城市按钟：7、18 点前后各半小时过渡", () => {
    expect(CLOCK_EASE).toBe(30);
    expect(phaseOf(at(12))).toBe(0);
    expect(phaseOf(at(3))).toBe(1);
    expect(phaseOf(at(17, 29))).toBe(0);
    expect(phaseOf(at(18))).toBe(0.5);
    expect(phaseOf(at(18, 31))).toBe(1);
    expect(phaseOf(at(7))).toBe(0.5);
    expect(phaseOf(at(6, 29))).toBe(1);
    expect(phaseOf(at(7, 31))).toBe(0);
    expect(timeOfPhase(0)).toBe("day");
    expect(timeOfPhase(1)).toBe("night");
  });
  it("untilChange：白天等到黄昏换第一档；黄昏里几分钟就换一档", () => {
    const ms = untilChange(at(12));
    expect(phaseOf(new Date(at(12).getTime() + ms))).not.toBe(0);
    expect(phaseOf(new Date(at(12).getTime() + ms - 61_000))).toBe(0);
    expect(ms).toBeGreaterThan(5 * 3600_000);
    expect(untilChange(at(18))).toBeLessThanOrEqual(5 * 60_000 + 1000);
    expect(untilChange(new Date(Date.UTC(2026, 10, 22, 4)), HZ)).toBeGreaterThan(60_000);
  });
  it("极夜也有个上限：6 小时后再看", () => {
    expect(untilChange(new Date(Date.UTC(2026, 11, 21, 12)), { lat: 85, lon: 0 })).toBe(6 * 3600_000);
  });
});

describe("光影：天气 → 哪种光", () => {
  it("天气种类对应；没给、不认得的当晴", () => {
    expect(weatherOf("clear")).toBe("clear");
    expect(weatherOf("cloudy")).toBe("cloudy");
    expect(weatherOf("fog")).toBe("cloudy");
    expect(weatherOf("drizzle")).toBe("rain");
    expect(weatherOf("rain")).toBe("rain");
    expect(weatherOf("storm")).toBe("storm");
    expect(weatherOf("snow")).toBe("snow");
    expect(weatherOf(null)).toBe("clear");
    expect(weatherOf("hail")).toBe("clear");
  });
  it("设置：跟着时间天气 / 只跟主题（晴天白天）/ 关（null）", () => {
    expect(LIGHTINGS).toEqual(["live", "theme", "off"]);
    expect(skyOf({ date: at(22), kind: "rain" })).toEqual({ phase: 1, weather: "rain" });
    expect(skyOf({ date: at(22), kind: "rain", setting: "theme" })).toEqual({ phase: 0, weather: "clear" });
    expect(skyOf({ date: at(22), kind: "rain", setting: "off" })).toBeNull();
    // 没给天气权限：只按钟、当晴天
    expect(skyOf({ date: at(12), kind: null })).toEqual({ phase: 0, weather: "clear" });
  });
  it("晴天白天就是 L1 的白天；夜里一处火光（阴、雨、雷雨、雪的夜里火光下面再混一点冷的窗光，见 lighting-night-sky.test.ts）", () => {
    const { time: _t, ...day } = lightOf("day", false);
    const L = lightsOf({ phase: 0, weather: "clear" }, false);
    expect(L.b).toBeNull();
    expect(L.a).toMatchObject({ ...day, gobo: "tree" });
    const lamp = lightOf("night", true, { k: 1.2, o: [5, 6] });
    const n = lightsOf({ phase: 1, weather: "clear" }, true, { k: 1.2, o: [5, 6] });
    expect(n.a).toEqual(lamp);
    expect(n.b).toBeNull();
    for (const w of ["cloudy", "rain", "storm", "snow"] as const) expect(lightsOf({ phase: 1, weather: w }, true, { k: 1.2, o: [5, 6] }).b).toEqual(lamp);
  });
  it("阴、雨、雷雨一个比一个暗；雨、雷雨的窗影里有雨滴，雪窗格积雪；雷雨比雨暗", () => {
    const sum = (w: string) => windowLight(w, 0, false).col.reduce((a: number, b: number) => a + b, 0);
    expect(sum("clear")).toBeGreaterThan(sum("cloudy"));
    expect(sum("rain")).toBeGreaterThan(sum("storm"));
    expect(sum("snow")).toBeGreaterThan(sum("cloudy"));
    expect(goboOptsOf("rain").rain ?? 0).toBeGreaterThan(0);
    expect(goboOptsOf("storm").rain ?? 0).toBeGreaterThan(0);
    expect(goboOptsOf("snow").snow).toBe(true);
    expect(goboOptsOf("cloudy").soft ?? 0).toBeGreaterThan(goboOptsOf("clear").soft ?? 0);
    expect(goboOptsOf("clear").rain).toBeUndefined();
  });
  it("黄昏：窗光变暖（琥珀）、变低、变暗，和火光按 smoothstep 混", () => {
    const L = lightsOf({ phase: 0.5, weather: "clear" }, false);
    expect(L.b).toEqual(lightOf("night", false));
    expect(L.mix).toBeCloseTo(0.5);
    expect(lightsOf({ phase: 0.25, weather: "clear" }, false).mix).toBeCloseTo(0.15625);
    const d0 = windowLight("clear", 0, false);
    const d = L.a;
    expect(d.dir![2]).toBeLessThan(d0.dir![2]);
    // 红比蓝多得多（琥珀）
    expect(d.col[0] / d.col[2]).toBeGreaterThan(d0.col[0] / d0.col[2] * 2);
    expect(d.col[0] + d.col[1] + d.col[2]).toBeLessThan(d0.col[0] + d0.col[1] + d0.col[2]);
    expect(DUSK_AMBER).toEqual([2.7, 1.45, 0.55]);
    expect(windowLight("clear", 1, false).goboOpts.soft).toBe(2);
  });
  it("淡变 2 秒；闪电 20–60 秒一次、一次 0.8 秒", () => {
    expect(FADE_MS).toBe(2000);
    expect(FLASH).toEqual({ min: 20_000, max: 60_000, ms: 800 });
    expect(flashDelay(0)).toBe(20_000);
    expect(flashDelay(1)).toBe(60_000);
    expect(flashDelay(0.5)).toBe(40_000);
  });
});
