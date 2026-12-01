// 游历的天气（docs/board-games/gufeng-refs.md §5 第一步）：种子 → 每层的时辰和天气，纯函数。
import { describe, expect, it } from "vitest";
import { emptyJourney, handle, runFacts } from "../src/journey.js";
import { GALE_CHANCE, LAYER_PHASE, MOTIFS, clearLayers, journeySkies, markSvg, layerOfRun, markOf, skyFact, skyLabel, skyOfRun } from "../web/journey/weather.js";

const GAMES = ["gomoku", "go", "xiangqi"] as const;
type Sky = { phase: number; kind: string };

describe("游历的天气", () => {
  it("同一个种子、同一种棋回的一样；不同的种子会不一样", () => {
    for (const g of GAMES) {
      expect(journeySkies(12345, g)).toEqual(journeySkies(12345, g));
      const seen = new Set<string>();
      for (let s = 1; s <= 200; s++) seen.add(journeySkies(s, g).map((x: Sky) => x.kind).join(","));
      expect(seen.size).toBeGreaterThan(1);
    }
  });

  it("时辰：白天 · 白天 · 黄昏 1 · 黄昏 2 · 黄昏 3 · 夜里，关主层总在夜里", () => {
    for (const g of GAMES)
      for (let s = 1; s <= 50; s++) {
        const list: Sky[] = journeySkies(s, g);
        expect(list.map((x) => x.phase)).toEqual([...LAYER_PHASE]);
        expect(list.at(-1)!.phase).toBe(1);
      }
  });

  it("天气只出这个母题里有的；不一定一路变重，但不会比上一层轻两档以上", () => {
    for (const g of GAMES) {
      const ladder = MOTIFS[g].ladder;
      for (const sv of [0, 2, 5])
        for (let s = 1; s <= 300; s++) {
          const ranks = journeySkies(s, g, 6, sv).map((x: Sky) => ladder.indexOf(x.kind));
          expect(Math.min(...ranks)).toBeGreaterThanOrEqual(0);
          for (let k = 1; k < ranks.length; k++) expect(ranks[k]).toBeGreaterThanOrEqual(ranks[k - 1] - 1);
        }
    }
  });

  it("前几层晴天：没有险途前两层、1–2 档第一层；3 档起不保", () => {
    expect([0, 1, 2, 3, 5].map(clearLayers)).toEqual([2, 1, 1, 0, 0]);
    for (const g of GAMES)
      for (let s = 1; s <= 200; s++) {
        expect(journeySkies(s, g, 6, 0).slice(0, 2).map((x: Sky) => x.kind)).toEqual(["clear", "clear"]);
        expect(journeySkies(s, g, 6, 2)[0].kind).toBe("clear");
      }
    const notClear = Array.from({ length: 200 }, (_, s) => journeySkies(s + 1, "xiangqi", 6, 5)[0].kind).filter((k) => k !== "clear");
    expect(notClear.length).toBeGreaterThan(0);
  });

  it("险途越高天越重：整趟平均的档数一档比一档高", () => {
    for (const g of GAMES) {
      const ladder = MOTIFS[g].ladder;
      const avg = (sv: number) => {
        let sum = 0;
        for (let s = 1; s <= 400; s++) for (const x of journeySkies(s, g, 6, sv)) sum += ladder.indexOf(x.kind);
        return sum / 400;
      };
      const a = [0, 2, 5].map(avg);
      expect(a[1]).toBeGreaterThan(a[0]);
      expect(a[2]).toBeGreaterThan(a[1]);
    }
  });

  it("随机一点：同一档险途也有很多种走法", () => {
    for (const g of GAMES) {
      const seen = new Set(Array.from({ length: 500 }, (_, s) => journeySkies(s + 1, g, 6, 0).map((x: Sky) => x.kind).join(",")));
      expect(seen.size).toBeGreaterThan(15);
    }
  });

  it("关主层：五子棋雾、小雨或雨，围棋雪，象棋雨或雷雨（险途高时雷雨多）", () => {
    const boss = (g: string, sv = 0) => Array.from({ length: 300 }, (_, s) => journeySkies(s + 1, g, 6, sv).at(-1)!.kind);
    expect([...new Set(boss("gomoku"))].every((k) => ["fog", "drizzle", "rain"].includes(k))).toBe(true);
    expect([...new Set(boss("go"))]).toEqual(["snow"]);
    expect([...new Set(boss("xiangqi"))].sort()).toEqual(["rain", "storm"]);
    const storms = (sv: number) => boss("xiangqi", sv).filter((k) => k === "storm").length;
    expect(storms(5)).toBeGreaterThan(storms(0));
  });

  it("不认得的棋当五子棋的母题（各有各的抽法）；层数不是 6 时最后一层还是夜里", () => {
    expect(MOTIFS.gomoku.ladder).toContain(journeySkies(7, "nope")[0].kind);
    const four: Sky[] = journeySkies(7, "go", 4);
    expect(four).toHaveLength(4);
    expect(four.at(-1)!.phase).toBe(1);
  });

  it("这一趟现在的天：正在下的那一关 > 站着的那一格 > 还没出发（第 0 层）", () => {
    const map = { layers: Array.from({ length: 6 }, () => [{}]) };
    const run: { seed: number; game: string; map: { layers: unknown[] }; at: string | null; level: { node: string } | null } = { seed: 99, game: "xiangqi", map, at: null, level: null };
    const list = journeySkies(99, "xiangqi");
    expect(layerOfRun(run)).toBe(0);
    expect(skyOfRun(run)).toEqual(list[0]);
    run.at = "2-1";
    expect(skyOfRun(run)).toEqual(list[2]);
    run.level = { node: "5-0" };
    expect(layerOfRun(run)).toBe(5);
    expect(skyOfRun(run)).toEqual(list[5]);
    expect(skyOfRun(null)).toBeNull();
    // 险途几档跟着这一趟走
    expect(skyOfRun({ ...run, serious: 5, level: null, at: "3-0" })).toEqual(journeySkies(99, "xiangqi", 6, 5)[3]);
  });

  it("记号和说法", () => {
    expect(markOf({ phase: 0, kind: "clear" })).toBe("sun");
    expect(markOf({ phase: 0.5, kind: "cloudy" })).toBe("cloud");
    expect(markOf({ phase: 0.5, kind: "fog" })).toBe("fog");
    expect(markOf({ phase: 1, kind: "fog" })).toBe("moonfog");
    expect(markOf({ phase: 1, kind: "cloudy" })).toBe("moon");
    expect(markOf({ phase: 1, kind: "snow" })).toBe("snow");
    expect(markOf({ phase: 1, kind: "storm" })).toBe("storm");
    expect(markOf({ phase: 0.75, kind: "drizzle" })).toBe("rain");
    expect(skyLabel({ phase: 1, kind: "storm" })).toBe("夜里 · 雷雨");
    expect(skyLabel({ phase: 0.25, kind: "clear" })).toBe("黄昏 · 晴");
    expect(skyFact({ phase: 0.75, kind: "rain" })).toBe("这一程下着雨，天快黑了");
    expect(skyFact({ phase: 0, kind: "clear" })).toBe("这一程天晴着，还是白天");
    expect(skyFact({ phase: 1, kind: "snow" })).toBe("这一程下着雪，已经入夜");
  });

  it("给她的事实里写这一层的天（游历路上的），走到哪层说哪层", () => {
    const d = emptyJourney();
    const o = { at: 0, stage: 2, seed: () => 5 };
    handle(d, { type: "journey-start", serious: 0, game: "xiangqi" }, o);
    handle(d, { type: "journey-pick", id: null, drop: null, game: "xiangqi" }, o);
    const run = d.active!;
    const list = journeySkies(run.seed, "xiangqi", 6, run.serious);
    // 天那一句后面还跟一句这一层的地名（gufeng-refs.md §9.3，web/poems.js 的 placeFact）
    expect(runFacts(run).split(String.fromCharCode(10)).at(-2)).toBe(`${skyFact(list[0])}（游历路上的天，不是窗外的）`);
    expect(runFacts(run).split(String.fromCharCode(10)).at(-1)).toMatch(/^这一层叫「.+」/);
    const top = { ...run, at: run.map.layers[5][0].id };
    expect(runFacts(top)).toContain(skyFact(list[5]));
    expect(skyFact(list[5])).toMatch(/^这一程下着(雨|雷雨)，已经入夜$/);
  });
});

describe("游历的大风（叠在天气上）", () => {
  type Windy = { phase: number; kind: string; wind?: boolean };
  it("一样的种子一样；有的层刮、有的层不刮；开头保晴天的那几层不刮", () => {
    for (const g of GAMES) {
      let windy = 0;
      let all = 0;
      for (let s = 1; s <= 400; s++) {
        const list: Windy[] = journeySkies(s, g, 6, 0);
        expect(journeySkies(s, g, 6, 0)).toEqual(list);
        expect(list.slice(0, clearLayers(0)).some((x) => x.wind)).toBe(false);
        for (const x of list) {
          all++;
          if (x.wind) windy++;
          // 不刮的层不带 wind 这一项（和以前一样）
          if (!x.wind) expect("wind" in x).toBe(false);
        }
      }
      const rate = windy / all;
      expect(rate, g).toBeGreaterThan(GALE_CHANCE[g] * 0.5);
      expect(rate, g).toBeLessThan(GALE_CHANCE[g]);
    }
  });
  it("哪种天都能刮（晴、阴、雨、雪……），不只晴天", () => {
    const kinds = new Set<string>();
    for (const g of GAMES) for (let s = 1; s <= 400; s++) for (const x of journeySkies(s, g, 6, 3) as Windy[]) if (x.wind) kinds.add(x.kind);
    expect(kinds.has("clear")).toBe(true);
    expect([...kinds].some((k) => k !== "clear" && k !== "cloudy")).toBe(true);
  });
  it("记号、小字、给她的话", () => {
    expect(markOf({ phase: 0, kind: "clear", wind: true })).toBe("wind");
    expect(markOf({ phase: 0.5, kind: "cloudy", wind: true })).toBe("wind");
    expect(markOf({ phase: 0.5, kind: "rain", wind: true })).toBe("rain");
    expect(markSvg("wind")).not.toBe(markSvg("sun"));
    expect(skyLabel({ phase: 0.5, kind: "rain", wind: true })).toBe("黄昏 · 雨 · 大风");
    expect(skyLabel({ phase: 0, kind: "clear" })).toBe("白天 · 晴");
    expect(skyFact({ phase: 0.75, kind: "rain", wind: true })).toBe("这一程下着雨，刮着大风，天快黑了");
  });
});
