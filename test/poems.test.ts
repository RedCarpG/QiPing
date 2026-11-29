// 她引诗（gufeng-refs.md §9.3）：web/poems.js 的表、挑句、去重、游历地名，src/poem.ts 开局那一句。都是纯函数，不用真时钟。
import { describe, expect, it } from "vitest";
import { HIGH_PLACES, POEMS, POEM_DAY_MAX, POEM_MOTIF, fitsScene, placeFact, placeNames, pickPoem, poemById, poemsFor, quoted, rememberPoem, sceneOf, seasonOfMonth, timeOfHour, timeOfPhase } from "../web/poems.js";
import { journeySkies } from "../web/journey/weather.js";
import { afterPoem, emptyPoemLog, poemOpening } from "../src/poem.js";
import { pickLine } from "../src/lines.js";

const KINDS = ["clear", "cloudy", "fog", "drizzle", "rain", "storm", "snow"];
/** 固定的一串随机数（循环用）。 */
const seq = (...xs: number[]) => {
  let i = 0;
  return () => xs[i++ % xs.length];
};
// 冬天夜里 21:00 本机时间；同一天下午 2 点
const NIGHT_NOV = new Date(2026, 10, 28, 21, 0).getTime();
const NOON_NOV = new Date(2026, 10, 28, 14, 0).getTime();

describe("诗句表", () => {
  it("id 不重复，字段都认得，句末不带标点，开局兜底那句放得下（台词最多 30 字）", () => {
    expect(new Set(POEMS.map((p) => p.id)).size).toBe(POEMS.length);
    for (const p of POEMS) {
      expect(p.text, p.id).not.toMatch(/[，。？！]$/);
      expect(p.poet && p.title, p.id).toBeTruthy();
      for (const k of p.sky ?? []) expect(KINDS, p.id).toContain(k);
      for (const t of p.time ?? []) expect(["day", "dusk", "night"], p.id).toContain(t);
      for (const m of p.motif ?? []) expect(Object.values(POEM_MOTIF), p.id).toContain(m);
      if (p.season) expect(["spring", "summer", "autumn", "winter"], p.id).toContain(p.season);
      if (p.place) expect(p.place.length, p.id).toBeLessThanOrEqual(3);
      const said = pickLine("poem", { poem: p.text }, () => 0.9)!.say;
      expect(said.length, p.id).toBeLessThanOrEqual(30);
      expect(said, p.id).toContain(p.text);
    }
  });
  it("每种天、每个时辰、每个母题都有十来句上下", () => {
    for (const k of KINDS) expect(POEMS.filter((p) => p.sky?.includes(k)).length, k).toBeGreaterThanOrEqual(5);
    for (const t of ["day", "dusk", "night"]) expect(POEMS.filter((p) => p.time?.includes(t as never)).length, t).toBeGreaterThanOrEqual(10);
    for (const m of Object.values(POEM_MOTIF)) expect(POEMS.filter((p) => p.motif?.includes(m)).length, m).toBeGreaterThanOrEqual(10);
  });
});

describe("时辰、季节", () => {
  it("钟点 → 时辰", () => {
    expect([4, 5, 12, 16, 17, 18, 19, 23, 0].map(timeOfHour)).toEqual(["night", "day", "day", "day", "dusk", "dusk", "night", "night", "night"]);
    expect([0, 0.25, 0.5, 0.75, 1].map(timeOfPhase)).toEqual(["day", "dusk", "dusk", "dusk", "night"]);
  });
  it("月份 → 季节，南半球倒过来", () => {
    expect([1, 3, 6, 9, 12].map((m) => seasonOfMonth(m))).toEqual(["winter", "spring", "summer", "autumn", "winter"]);
    expect(seasonOfMonth(1, -33)).toBe("summer");
  });
});

describe("挑哪一句", () => {
  it("下雨的夜里先挑挂着雨、不挑夜里以外的句子", () => {
    const list = poemsFor({ sky: "rain", time: "night", season: "winter" });
    expect(list.length).toBeGreaterThan(0);
    for (const p of list) {
      expect(p.sky).toContain("rain");
      if (p.time) expect(p.time).toContain("night");
      if (p.season) expect(p.season).toBe("winter");
    }
    expect(list.map((p) => p.id)).toContain("qiaoqi");
  });
  it("不知道天（没给天气权限）的夜里：只挑写着夜里、不写天的句子", () => {
    const list = poemsFor({ sky: null, time: "night" });
    expect(list.length).toBeGreaterThan(0);
    for (const p of list) {
      expect(p.sky).toBeUndefined();
      expect(p.time).toContain("night");
    }
  });
  it("没有景（晴天、阴天、不知道天的白天）不引：白天无缘无故引一句很突兀", () => {
    expect(sceneOf("clear", "day")).toBeNull();
    expect(sceneOf("cloudy", "day")).toBeNull();
    expect(sceneOf(null, "day")).toBeNull();
    for (const sky of ["clear", "cloudy", null]) expect(poemsFor({ sky, time: "day", season: "spring" })).toEqual([]);
    expect(sceneOf("rain", "day")).toEqual({ sky: "rain", time: "day" });
    expect(sceneOf("clear", "dusk")).toEqual({ sky: null, time: "dusk" });
  });
  it("挑出来的都贴得上眼前：有景的天要写着那个天，靠时辰的要写着那个时辰，什么都不写的句子平时不用", () => {
    for (const sky of [...KINDS, null])
      for (const time of ["day", "dusk", "night"] as const)
        for (const p of poemsFor({ sky, time })) {
          expect(fitsScene(p, sky, time)).toBe(true);
          if (sky && ["fog", "drizzle", "rain", "storm", "snow"].includes(sky)) expect(p.sky, `${sky} ${p.id}`).toContain(sky);
          else expect(p.time, `${sky} ${time} ${p.id}`).toContain(time);
        }
    const everyday = POEMS.filter((p) => !p.sky && !p.time);
    for (const p of everyday) expect(p.motif, p.id).toBeTruthy();
  });
  it("季节对不上的不挑（冬天下雨的白天不说春天的天街小雨）", () => {
    expect(poemsFor({ sky: "drizzle", time: "day", season: "winter" }).map((p) => p.id)).not.toContain("tianjie");
    expect(poemsFor({ sky: "drizzle", time: "day", season: "spring" }).map((p) => p.id)).toContain("tianjie");
  });
  it("最近引过的不挑；都引过了回 null", () => {
    const list = poemsFor({ sky: "snow", time: "night" });
    const first = pickPoem(list, [], () => 0)!;
    expect(pickPoem(list, [first.id], () => 0)!.id).not.toBe(first.id);
    expect(pickPoem(list, list.map((p) => p.id), () => 0)).toBeNull();
  });
  it("记进最近的：去掉旧的同一句、最多 max 句", () => {
    expect(rememberPoem(["a", "b"], "a")).toEqual(["b", "a"]);
    expect(rememberPoem(["a", "b", "c"], "d", 3)).toEqual(["b", "c", "d"]);
  });
  it("她的话里引了半句就算引了，改了标点也算", () => {
    const p = poemById("qiaoqi")!;
    expect(quoted("闲敲棋子落灯花……你还下不下？", p)).toBe(true);
    expect(quoted("「有约不来过夜半」。", p)).toBe(true);
    expect(quoted("下雨了，慢慢下。", p)).toBe(false);
    expect(quoted(null, p)).toBe(false);
  });
});

describe("开局那一句（src/poem.ts）", () => {
  it("没抽中（偶尔）不给；晴天白天抽中了也不给", () => {
    expect(poemOpening({ at: NIGHT_NOV, sky: "rain", lat: 31, log: emptyPoemLog(), rng: () => 0.99 })).toBeNull();
    expect(poemOpening({ at: NOON_NOV, sky: "clear", lat: 31, log: emptyPoemLog(), rng: () => 0 })).toBeNull();
    expect(poemOpening({ at: NOON_NOV, sky: null, lat: 31, log: emptyPoemLog(), rng: () => 0 })).toBeNull();
    expect(poemOpening({ at: NOON_NOV, sky: "snow", lat: 31, log: emptyPoemLog(), rng: () => 0 })?.poem.sky).toContain("snow");
  });
  it("抽中了：事实里写这会儿的天和时辰、那句诗；兜底是台词 poem", () => {
    const p = poemOpening({ at: NIGHT_NOV, sky: "rain", lat: 31, log: emptyPoemLog(), rng: seq(0.1, 0) })!;
    expect(p.poem.sky).toContain("rain");
    expect(p.state).toContain("这会儿下着雨，夜里");
    expect(p.state).toContain(p.poem.text);
    expect(p.style).toContain("别讲解");
    expect(p.fallback).toEqual({ kind: "poem", values: { poem: p.poem.text } });
  });
  it("真引了才记进最近的：一阵子不重复", () => {
    const p = poemOpening({ at: NIGHT_NOV, sky: "rain", lat: 31, log: emptyPoemLog(), rng: seq(0.1, 0) })!;
    expect(afterPoem(emptyPoemLog(), p.poem, "随便说说", NIGHT_NOV)).toEqual(emptyPoemLog());
    const log = afterPoem(emptyPoemLog(), p.poem, `${p.poem.text}。`, NIGHT_NOV);
    expect(log).toEqual({ recent: [p.poem.id], day: "2026-11-28", n: 1 });
    const again = poemOpening({ at: NIGHT_NOV, sky: "rain", lat: 31, log, rng: seq(0.1, 0) });
    expect(again?.poem.id).not.toBe(p.poem.id);
  });
  it("一天最多引 POEM_DAY_MAX 回，第二天重新算", () => {
    let log = emptyPoemLog();
    for (let i = 0; i < POEM_DAY_MAX; i++) {
      const p = poemOpening({ at: NIGHT_NOV, sky: "rain", lat: 31, log, rng: seq(0.1, 0) })!;
      log = afterPoem(log, p.poem, p.poem.text, NIGHT_NOV);
    }
    expect(poemOpening({ at: NIGHT_NOV, sky: "rain", lat: 31, log, rng: seq(0.1, 0) })).toBeNull();
    expect(poemOpening({ at: NIGHT_NOV + 86_400_000, sky: "rain", lat: 31, log, rng: seq(0.1, 0) })).not.toBeNull();
  });
});

describe("游历每层的地名", () => {
  it("「绝顶」「鹳雀楼」这种山顶、高楼的地名只在最上面两层（不能排到山脚）", () => {
    let seen = 0;
    for (const game of ["gomoku", "xiangqi", "go"])
      for (let seed = 1; seed <= 400; seed++) {
        const names = placeNames(seed, game, journeySkies(seed, game, 6, seed % 6));
        names.forEach((n, k) => {
          if (HIGH_PLACES.includes(n.place)) {
            seen++;
            expect(k, `${game} ${seed} ${n.place}`).toBeGreaterThanOrEqual(4);
          }
        });
      }
    expect(seen).toBeGreaterThan(0);
  });

  it("三种棋：每层都有、同一趟不重复、出自这个母题的句子，同一个种子回的一样", () => {
    for (const game of ["gomoku", "go", "xiangqi"]) {
      for (const seed of [1, 7, 12345, 0xdeadbeef]) {
        for (const serious of [0, 3, 5]) {
          const skies = journeySkies(seed, game, 6, serious);
          const names = placeNames(seed, game, skies);
          expect(names).toHaveLength(6);
          for (const n of names) {
            expect(n.place, `${game} ${seed}`).toBeTruthy();
            expect(poemById(n.poem)!.motif).toContain(POEM_MOTIF[game as "go"]);
            expect(poemById(n.poem)!.place).toBe(n.place);
          }
          expect(new Set(names.map((n) => n.place)).size).toBe(6);
          expect(placeNames(seed, game, skies)).toEqual(names);
        }
      }
    }
  });
  it("山路的雨夜挑雨夜的地名，不挑晴夜的「黄沙道」", () => {
    const skies = journeySkies(20261128, "gomoku", 6, 2);
    expect(skies[5]).toEqual({ phase: 1, kind: "rain" });
    const names = placeNames(20261128, "gomoku", skies);
    expect(poemById(names[5].poem)!.sky).toContain("rain");
    // 写了别的天的句子：只要还有对得上或不写天的就不挑
    // 围棋「雪」的句子都写着雪：起雾那层挑雪里的地名，不算对不上
    for (const game of ["gomoku", "xiangqi"])
      for (let seed = 1; seed < 300; seed++) {
        const sk = journeySkies(seed, game, 6, seed % 6);
        placeNames(seed, game, sk).forEach((n, l) => {
          const p = poemById(n.poem)!;
          // 湿天（雾、小雨、雨、雷雨）的层不挑写着晴、雪的句子
          if (["rain", "drizzle", "fog", "storm"].includes(sk[l].kind)) expect(!p.sky || p.sky.some((k) => ["rain", "drizzle", "fog", "storm"].includes(k)), `${game} ${seed} ${l} ${p.id}`).toBe(true);
        });
      }
  });
  it("天对得上的句子先挑：下雪的那层是雪里的地名", () => {
    const skies = [{ phase: 1, kind: "snow" }];
    const [n] = placeNames(3, "go", skies);
    expect(poemById(n.poem)!.sky).toContain("snow");
  });
  it("给她的事实：这一层叫什么、地名出自哪句", () => {
    const run = { seed: 42, game: "xiangqi", serious: 0, map: { layers: [[], [], [], [], [], []] }, at: null, level: null };
    const f = placeFact(run);
    const [first] = placeNames(42, "xiangqi", journeySkies(42, "xiangqi", 6, 0));
    expect(f).toContain(`这一层叫「${first.place}」`);
    // 第 1 层是晴天白天，地名「长河」那句写的是黄昏：只说地名，不递那句
    expect(first.place).toBe("长河");
    expect(f).toBe("这一层叫「长河」");
    // 走到第 3 层（黄昏）：那句贴得上就递
    const at3 = { ...run, at: "2-0" };
    const third = placeNames(42, "xiangqi", journeySkies(42, "xiangqi", 6, 0))[2];
    const f3 = placeFact(at3);
    expect(f3.startsWith(`这一层叫「${third.place}」`)).toBe(true);
    if (f3 !== `这一层叫「${third.place}」`) expect(f3).toContain(poemById(third.poem)!.text);
    expect(placeFact(null)).toBe("");
  });
});
