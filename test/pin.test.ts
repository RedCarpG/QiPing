// 定品（src/pin.ts，docs/board-games/gufeng-refs.md §2）：保守值 μ − σ 过了门才升、试探局下完才定初品、最低守拙、
// 只升不降、三种棋各定各的、围棋合成一枚印、给模型的事实不带数、level.json 里读得回来、重看水平不清。不用真时钟。
import { readFileSync } from "node:fs";
import { tmpDir } from "./tmp-dir.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CONFIGS, LevelStore, emptyLevel, freshState, parseLevel, startProbe, type KindState, type LevelData } from "../src/level.js";
import { LINES, pickLine } from "../src/lines.js";
import { PINS, PIN_GATES, TOP, debugStep, gatesOf, nextPin, pinEvent, pinFact, pinOf, pinTalk, pinView, rankOf, settlePin } from "../src/pin.js";

const st = (over: Partial<KindState> = {}): KindState => ({ ...freshState(0), n: 20, sigma: 80, ...over });
const G = gatesOf("gomoku")!;

describe("九品和八道门", () => {
  it("九个名字照《棋经十三篇》从低到高，每品一句白话", () => {
    expect(PINS.map((p) => p.name)).toEqual(["守拙", "若愚", "斗力", "小巧", "用智", "通幽", "具体", "坐照", "入神"]);
    expect(TOP).toBe(8);
    for (const p of PINS) expect(p.words.length).toBeGreaterThan(3);
  });

  it("每种棋八道门：都在梯子上、分从低到高、最后一道是「全力以赴」那一级；13、19 路没有", () => {
    for (const kind of ["gomoku", "xiangqi", "go9"] as const) {
      const cfg = CONFIGS[kind]!;
      const gates = gatesOf(kind)!;
      expect(gates).toHaveLength(8);
      expect([...gates].sort((a, b) => a - b)).toEqual(gates);
      expect(new Set(gates).size).toBe(8);
      expect(PIN_GATES[kind]!.at(-1)).toBe(cfg.levels.hard);
    }
    expect(gatesOf("go13")).toBeNull();
    expect(gatesOf("go19")).toBeNull();
  });
});

describe("rankOf：照水平分是哪一品", () => {
  it("用保守值 μ − σ：正好过门才算，把握低时不升", () => {
    // G6（认真）= 1500 是第六道门 → 具体（6）
    expect(rankOf(st({ mu: 1580, sigma: 80 }), G)).toBe(6);
    expect(rankOf(st({ mu: 1579, sigma: 80 }), G)).toBe(5);
    // μ 一样、把握低：掉两品
    expect(rankOf(st({ mu: 1580, sigma: 200 }), G)).toBe(4);
  });

  it("最低守拙，最高入神", () => {
    expect(rankOf(st({ mu: 300, sigma: 200 }), G)).toBe(0);
    expect(rankOf(st({ mu: 3000, sigma: 50 }), G)).toBe(TOP);
    expect(PINS[rankOf(st({ mu: G[7] + 50, sigma: 50 }), G)!].name).toBe("入神");
  });

  it("试探局下完才定：没下过、还在试探都定不了；手动三档没有试探局，σ 到 200 就定", () => {
    expect(rankOf(undefined, G)).toBeNull();
    expect(rankOf(st({ n: 0 }), G)).toBeNull();
    expect(rankOf(startProbe(st({ sigma: 300 })), G)).toBeNull();
    // 试探局数完了（probe 清掉）：σ 还大也定，保守值低就是守拙
    expect(rankOf(st({ mu: 1200, sigma: 300, probe: null }), G)).toBe(0);
    // 只下手动档：probe 一直挂着，σ 降到 200 以下就定
    expect(rankOf({ ...st({ mu: 1500, sigma: 200 }), probe: { games: 0 } }, G)).toBe(4);
  });
});

describe("只升不降", () => {
  it("nextPin：头一回、比原来高才回；一样、低了回 null；一次能跳几品", () => {
    expect(nextPin(null, st({ mu: 1000, sigma: 100 }), G)).toBe(0);
    expect(nextPin(2, st({ mu: 1580, sigma: 80 }), G)).toBe(6);
    expect(nextPin(6, st({ mu: 1580, sigma: 80 }), G)).toBeNull();
    expect(nextPin(6, st({ mu: 900, sigma: 80 }), G)).toBeNull();
    expect(nextPin(null, startProbe(st({ sigma: 300 })), G)).toBeNull();
  });

  it("settlePin：升了记进 data.pin、回这件事；水平分掉了品不掉", () => {
    const d: LevelData = { ...emptyLevel(), kinds: { gomoku: st({ mu: 1300, sigma: 90 }) } };
    expect(settlePin(d, "gomoku", 111)).toEqual({ game: "gomoku", rank: 3, from: null });
    expect(d.pin).toEqual({ gomoku: { rank: 3, at: 111 } });
    expect(settlePin(d, "gomoku", 222)).toBeNull();
    d.kinds.gomoku = st({ mu: 1480, sigma: 80 });
    expect(settlePin(d, "gomoku", 333)).toEqual({ game: "gomoku", rank: 5, from: 3 });
    d.kinds.gomoku = st({ mu: 900, sigma: 150 });
    expect(settlePin(d, "gomoku", 444)).toBeNull();
    expect(d.pin!.gomoku).toEqual({ rank: 5, at: 333 });
    expect(pinOf(d, "gomoku")).toBe(5);
  });

  it("三种棋各定各的；没有梯子的种不定", () => {
    const d: LevelData = { ...emptyLevel(), kinds: { gomoku: st({ mu: 1300, sigma: 90 }), xiangqi: st({ mu: 400, sigma: 90 }), go13: st({ mu: 1500, sigma: 50 }) } };
    settlePin(d, "gomoku", 1);
    expect(settlePin(d, "xiangqi", 2)).toEqual({ game: "xiangqi", rank: 0, from: null });
    expect(settlePin(d, "go13", 3)).toBeNull();
    expect(settlePin(d, "go9", 3)).toBeNull();
    expect(pinOf(d, "go")).toBeNull();
    expect(pinView(d)).toEqual([
      { game: "gomoku", name: "小巧", words: PINS[3].words },
      { game: "xiangqi", name: "守拙", words: PINS[0].words },
    ]);
  });

  it("围棋合成一枚印，取最高的：别的棋盘已经更高时，这一个照记、不算一件事", () => {
    const d: LevelData = { ...emptyLevel(), kinds: { go9: st({ mu: 700, sigma: 80 }) }, pin: { go19: { rank: 6, at: 1 } } };
    expect(settlePin(d, "go9", 9)).toBeNull();
    expect(d.pin!.go9!.rank).toBe(2);
    expect(pinOf(d, "go")).toBe(6);
    expect(pinView(d)).toEqual([{ game: "go", name: "具体", words: PINS[6].words }]);
    d.kinds.go9 = st({ mu: 3000, sigma: 50 });
    expect(settlePin(d, "go9", 10)).toEqual({ game: "go", rank: 8, from: 6 });
  });
});

describe("她怎么说、记什么", () => {
  it("给模型的事实：品名、古书第几品、从下往上第几；不带分、不说「段位」「等级」", () => {
    const up = pinFact({ game: "go", rank: 5, from: 4 });
    expect(up).toBe("这盘以后她给主人的围棋定了「通幽」（围棋九品的第四品，从下往上第六；原来是「用智」）。");
    const first = pinFact({ game: "gomoku", rank: 0, from: null });
    expect(first).toContain("头一回给主人的五子棋定品：「守拙」");
    expect(first).toContain("第九品，从下往上第一");
    for (const t of [up, first]) expect(t).not.toMatch(/\d|水平分|段位|等级/);
  });

  it("口气里写明别报数、别说水平分；兜底台词是 pin-first / pin-up，填得出来", () => {
    const t = pinTalk({ game: "xiangqi", rank: 7, from: 3 });
    expect(t.style).toContain("别报数、别说水平分");
    expect(t.style).toContain("坐照");
    expect(t.fallback).toEqual({ kind: "pin-up", values: { name: "坐照", words: "不用苦算，一望便知。" } });
    expect(pinTalk({ game: "xiangqi", rank: 0, from: null }).fallback.kind).toBe("pin-first");
    for (const id of ["pin-first", "pin-up"]) {
      expect(LINES.find((l) => l.id === id)!.vars).toEqual(["name", "words"]);
      for (const p of PINS) {
        const said = pickLine(id, { name: p.name, words: p.words }, () => 0)!.say;
        expect(said).toContain(`「${p.name}」`);
        expect(said).toContain(p.words);
        expect(said).not.toMatch(/[{}\d]|段位|等级/);
      }
    }
  });

  it("旧事记一条「师」，每一品一个 key", () => {
    expect(pinEvent({ game: "go", rank: 5, from: 4 })).toEqual({ kind: "shi", key: "pin-5", text: "她给你定了「通幽」" });
  });
});

describe("调试页的升品 / 降品（debugStep）", () => {
  it("升：没定过先定守拙（头一回），定过升一品；到了入神再来一遍入神", () => {
    expect(debugStep("go", null, "up")).toEqual({ rank: 0, news: { game: "go", rank: 0, from: null } });
    expect(debugStep("go", 4, "up")).toEqual({ rank: 5, news: { game: "go", rank: 5, from: 4 } });
    expect(debugStep("go", TOP, "up")).toEqual({ rank: TOP, news: { game: "go", rank: TOP, from: TOP - 1 } });
  });

  it("降：退一品、不算一件事（不说不响）；没定过、已经守拙不动", () => {
    expect(debugStep("gomoku", 5, "down")).toEqual({ rank: 4, news: null });
    expect(debugStep("gomoku", 0, "down")).toBeNull();
    expect(debugStep("gomoku", null, "down")).toBeNull();
  });

  it("pinView：调试指定的盖过存下来的，没定过的棋也能有", () => {
    const d = { pin: { gomoku: { rank: 3, at: 1 } } };
    expect(pinView(d, { gomoku: 6, xiangqi: 0 }).map((p) => [p.game, p.name])).toEqual([
      ["gomoku", "具体"],
      ["xiangqi", "守拙"],
    ]);
    expect(pinView(d).map((p) => p.name)).toEqual(["小巧"]);
  });
});

describe("level.json 里的 pin", () => {
  it("读得回来；乱写的丢掉、越界的夹住；「让她重新看你的水平」不清", () => {
    expect(parseLevel({ v: 1, kinds: {}, seeded: [] })).toEqual({ v: 1, kinds: {}, seeded: [] });
    const d = parseLevel({ v: 1, kinds: {}, seeded: [], pin: { gomoku: { rank: 4, at: 5 }, xiangqi: { rank: 99 }, go9: { rank: "x" }, nope: { rank: 1 } } });
    expect(d.pin).toEqual({ gomoku: { rank: 4, at: 5 }, xiangqi: { rank: 8, at: 0 } });
    const file = join(tmpDir("pin-"), "level.json");
    const store = new LevelStore(file, { report: () => {} });
    store.data.kinds.gomoku = st({ mu: 1300, sigma: 90 });
    settlePin(store.data, "gomoku", 7);
    store.save();
    store.reset();
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ v: 1, kinds: {}, seeded: [], pin: { gomoku: { rank: 3, at: 7 } } });
    expect(new LevelStore(file, { report: () => {} }).data.pin).toEqual({ gomoku: { rank: 3, at: 7 } });
  });
});
