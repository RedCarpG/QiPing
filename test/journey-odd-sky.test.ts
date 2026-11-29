// 天气管奇遇（docs/board-games/gufeng-refs.md §5 第二步）：奇遇格只放在合天气的层，起雾是盲下、下雨是连珠禁手局 / 揭棋。纯函数。
import { describe, expect, it } from "vitest";
import { FIXED, makeMap } from "../web/journey/map.js";
import { levelSpec, newRun } from "../web/journey/run.js";
import { ODD_SKIES, journeySkies, oddLayers, oddsOfSky } from "../web/journey/weather.js";

const sky = (kind: string, phase = 0.5) => ({ phase, kind });

describe("哪样天遇得上哪种奇遇（oddsOfSky）", () => {
  it("五子棋：起雾是盲下，小雨、雨、雷雨是连珠禁手局；晴、阴遇不上", () => {
    expect(oddsOfSky("gomoku", sky("fog"))).toEqual(["blind"]);
    for (const k of ["drizzle", "rain", "storm"]) expect(oddsOfSky("gomoku", sky(k))).toEqual(["renju"]);
    for (const k of ["clear", "cloudy", "snow"]) expect(oddsOfSky("gomoku", sky(k))).toEqual([]);
  });

  it("象棋：下雨（小雨、雨、雷雨一样）是揭棋；雾、晴、阴遇不上", () => {
    for (const k of ["drizzle", "rain", "storm"]) expect(oddsOfSky("xiangqi", sky(k))).toEqual(["jieqi"]);
    for (const k of ["clear", "cloudy", "fog"]) expect(oddsOfSky("xiangqi", sky(k))).toEqual([]);
  });

  it("围棋没有奇遇；没有天（null）也遇不上", () => {
    for (const k of ["clear", "fog", "rain", "snow"]) expect(oddsOfSky("go", sky(k))).toEqual([]);
    expect(oddsOfSky("gomoku", null)).toEqual([]);
  });

  it("只看天气、不看时辰", () => {
    for (const p of [0, 0.25, 0.5, 0.75, 1]) expect(oddsOfSky("gomoku", sky("fog", p))).toEqual(["blind"]);
  });

  it("oddLayers 一层一个", () => {
    const list = journeySkies(77, "xiangqi", 6, 3);
    expect(oddLayers(list, "xiangqi")).toEqual(list.map((s) => oddsOfSky("xiangqi", s).length > 0));
    for (const v of Object.values(ODD_SKIES)) expect(["fog", "rain"]).toContain(v.met);
  });
});

describe("地图和关", () => {
  it("奇遇格只在合天气的层；那一关的奇遇合那一层的天、写着 met", () => {
    let seen = 0;
    for (const game of ["gomoku", "xiangqi"] as const)
      for (let sv = 0; sv <= 5; sv++)
        for (let s = 1; s <= 120; s++) {
          const run = newRun({ game, seed: s * 7919 + sv, serious: sv, odd: true });
          const skies = journeySkies(run.seed, game, run.map.layers.length, sv);
          for (const n of run.map.layers.flat().filter((x) => x.type === "odd")) {
            seen++;
            const fit = oddsOfSky(game, skies[n.layer]);
            expect(fit.length).toBeGreaterThan(0);
            const spec = levelSpec(run, n, game === "xiangqi" ? ({} as never) : []);
            expect(fit).toContain(spec.odd);
            expect(spec.met).toBe(ODD_SKIES[spec.odd!].met);
          }
        }
    expect(seen).toBeGreaterThan(100);
  });

  it("同一个种子同一张地图（天气和地图都从种子来）", () => {
    for (const game of ["gomoku", "xiangqi"] as const) expect(newRun({ game, seed: 4242, serious: 2, odd: true }).map).toEqual(newRun({ game, seed: 4242, serious: 2, odd: true }).map);
  });

  it("没解锁奇遇、围棋：照旧没有奇遇格", () => {
    for (let s = 1; s <= 60; s++) {
      expect(newRun({ game: "gomoku", seed: s, odd: false }).map.layers.flat().some((n) => n.type === "odd")).toBe(false);
      expect(newRun({ game: "go", seed: s, odd: true }).map.layers.flat().some((n) => n.type === "odd")).toBe(false);
    }
  });

  it("天气一层都不合的一趟没有奇遇格", () => {
    const none = makeMap(5, { odd: true, oddAt: [false, false, false, false, false, false], oddWeight: 50 });
    expect(none.layers.flat().some((n) => n.type === "odd")).toBe(false);
  });

  it("旧一趟（地图是以前存的）不合天气的奇遇格：照以前对半挑，不写 met", () => {
    // 种子 1 的五子棋：开头两层晴天，把第 1 层的一格改成奇遇
    const run = newRun({ game: "gomoku", seed: 1, serious: 0, odd: true });
    expect(oddsOfSky("gomoku", journeySkies(1, "gomoku", 6, 0)[1])).toEqual([]);
    const map = FIXED();
    map.layers[1][0].type = "odd";
    const old = { ...run, map };
    const spec = levelSpec(old, map.layers[1][0], []);
    expect(["renju", "blind"]).toContain(spec.odd);
    expect(spec.met).toBeUndefined();
  });
});
