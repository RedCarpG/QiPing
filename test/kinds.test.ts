// 棋签和新局笺（docs/board-games-ui.md 方案乙，U1）里不碰页面的那一半（web/kinds.js）：Alt+1/2/3、点了签换不换、难度按棋种记、
// 笺上的玩法和那一行小字、换棋种时棋盘的淡出淡入（假时钟）。页面上走一遍在 ui-u1.dom.test.ts。
import { afterEach, describe, expect, it, vi } from "vitest";
import { tmpDir } from "./tmp-dir.js";
import { OPEN_PAUSE_MS, createFader, kindOfKey, levelOf, openPause, sheetLine, sheetModes, sheetRows, sideOf, switchPlan, withKind, withLevel, withSide, youFirst } from "../web/kinds.js";

describe("Alt+1/2/3", () => {
  it.each([
    ["Digit1", "1", "gomoku"],
    ["Digit2", "2", "go"],
    ["Digit3", "3", "xiangqi"],
  ] as const)("Alt+%s → %s", (code, key, kind) => {
    expect(kindOfKey({ altKey: true, code, key })).toBe(kind);
    // 键盘布局不给 code 时看 key
    expect(kindOfKey({ altKey: true, key })).toBe(kind);
  });
  it("带 Ctrl、Shift、⌘ 的不算（Ctrl + Alt 是 Cirra 主线的全局快捷键）；不按 Alt、别的数字也不算", () => {
    expect(kindOfKey({ altKey: true, ctrlKey: true, code: "Digit1", key: "1" })).toBeNull();
    expect(kindOfKey({ altKey: true, shiftKey: true, code: "Digit2", key: "@" })).toBeNull();
    expect(kindOfKey({ altKey: true, metaKey: true, code: "Digit3", key: "3" })).toBeNull();
    expect(kindOfKey({ code: "Digit1", key: "1" })).toBeNull();
    expect(kindOfKey({ altKey: true, code: "Digit4", key: "4" })).toBeNull();
    expect(kindOfKey(null)).toBeNull();
  });
});

describe("点了签", () => {
  it("同一种棋不动；别的直接换（正下着的封盘，不问）", () => {
    expect(switchPlan({ from: "go", to: "go" })).toBe("same");
    expect(switchPlan({ from: "gomoku", to: "go" })).toBe("switch");
    expect(switchPlan({ from: "gomoku", to: "xiangqi" })).toBe("switch");
    expect(switchPlan({ from: "gomoku", to: "chess" })).toBe("same");
  });
});

describe("难度按棋种记（§6 第 8 条）", () => {
  it("老玩家没有 levels：三种棋都照原来那一个", () => {
    const p = { game: "gomoku", level: "hard" };
    expect(levelOf(p, "go")).toBe("hard");
    expect(levelOf(p, "xiangqi")).toBe("hard");
  });
  it("五子棋全力以赴、围棋手下留情：换来换去各是各的", () => {
    let p: Record<string, unknown> = { game: "gomoku", level: "adaptive" };
    p = withLevel(p, "hard");
    p = withKind(p, "go");
    expect(p.level).toBe("hard"); // 围棋没记过：照原来的
    p = withLevel(p, "easy");
    p = withKind(p, "gomoku");
    expect(p).toMatchObject({ game: "gomoku", level: "hard", levels: { gomoku: "hard", go: "easy" } });
    p = withKind(p, "go");
    expect(p).toMatchObject({ game: "go", level: "easy" });
    p = withKind(p, "xiangqi");
    expect(p.level).toBe("easy");
  });
  it("换棋种时把现在这种棋的难度记下（以前没记过的也记）", () => {
    const p = withKind({ game: "xiangqi", level: "normal" }, "gomoku");
    expect(p.levels).toEqual({ xiangqi: "normal" });
  });
  it("不认识的难度不改", () => {
    const p = { game: "go", level: "easy" };
    expect(withLevel(p, "strong")).toBe(p);
  });
});

describe("新局笺", () => {
  it("玩法：残局三种棋都有，启蒙只有围棋、象棋，游历开了才有；指点不单列（是对弈里的开关）", () => {
    expect(sheetModes("gomoku")).toEqual(["play", "puzzle"]);
    expect(sheetModes("gomoku", { journeyOpen: true })).toEqual(["play", "puzzle", "journey"]);
    expect(sheetModes("go")).toEqual(["play", "primer", "puzzle"]);
    expect(sheetModes("go", { journeyOpen: true })).toEqual(["play", "primer", "puzzle", "journey"]);
    expect(sheetModes("xiangqi")).toEqual(["play", "primer", "puzzle"]);
    expect(sheetModes("xiangqi", { journeyOpen: true })).toEqual(["play", "primer", "puzzle", "journey"]);
    expect(sheetModes("xiangqi", { journeyOpen: true, jieqi: true })).toEqual(["play", "primer", "puzzle", "journey", "jieqi"]);
    for (const k of ["gomoku", "go", "xiangqi"] as const) expect(sheetModes(k, { journeyOpen: true, jieqi: true })).not.toContain("guide");
  });
  it("标题后面那一行小字", () => {
    // 执子按新局页（prefs.sides），以前五子棋写的是轮流到谁（youFirst）；赌注定了谁先的照赌注（first）
    expect(sheetLine("gomoku", { sides: { gomoku: "first" } })).toBe("五子棋 · 15 路 · 你执黑先下");
    expect(sheetLine("gomoku", { sides: { gomoku: "second" } })).toBe("五子棋 · 15 路 · 她执黑先下");
    expect(sheetLine("gomoku", {})).toBe("五子棋 · 15 路 · 先后随机");
    expect(sheetLine("gomoku", { sides: { gomoku: "random" } }, { first: "her" })).toBe("五子棋 · 15 路 · 她执黑先下");
    expect(sheetLine("go", { goSize: 13, goHandicap: 2, goGiver: "her" })).toBe("围棋 · 13 路 · 她让你 2 子");
    // 分先后面带执子（以前只写「分先」，一盘一换）
    expect(sheetLine("go", { goSize: 9, goHandicap: 0 })).toBe("围棋 · 9 路 · 分先 · 先后随机");
    expect(sheetLine("go", { goSize: 9, goHandicap: 0, sides: { go: "first" } })).toBe("围棋 · 9 路 · 分先 · 你执黑先下");
    // 老玩家存着的 xqSide「执红」分不清是不是挑过的，当随机；挑过的写 sides
    expect(sheetLine("xiangqi", { xqSide: "red", xqHandicap: "none" })).toBe("象棋 · 先后随机");
    expect(sheetLine("xiangqi", { sides: { xiangqi: "first" }, xqHandicap: "none" })).toBe("象棋 · 你执红先走");
    expect(sheetLine("xiangqi", { xqSide: "black", xqHandicap: "knights", xqGiver: "you" })).toBe("象棋 · 你执黑 · 你让她双马");
    expect(sheetLine("xiangqi", { xqHandicap: "first", xqGiver: "her" })).toBe("象棋 · 她让你先");
  });
});

describe("执子（随机先手）", () => {
  it("没挑过的随机；象棋老玩家存着执黑的照旧执黑，执红的当随机", () => {
    expect(sideOf({}, "gomoku")).toBe("random");
    expect(sideOf({}, "go")).toBe("random");
    expect(sideOf({ xqSide: "red" }, "xiangqi")).toBe("random");
    expect(sideOf({ xqSide: "black" }, "xiangqi")).toBe("second");
    expect(sideOf({ xqSide: "black", sides: { xiangqi: "random" } }, "xiangqi")).toBe("random");
    expect(sideOf({ sides: { gomoku: "bogus" } }, "gomoku")).toBe("random");
  });
  it("记住上次挑的：按棋种记，别的棋不动；不认得的不改", () => {
    const p = withSide({ sides: { go: "second" } }, "gomoku", "first");
    expect(p.sides).toEqual({ go: "second", gomoku: "first" });
    expect(sideOf(p, "gomoku")).toBe("first");
    expect(sideOf(p, "go")).toBe("second");
    const q = { sides: {} };
    expect(withSide(q, "gomoku", "sideways")).toBe(q);
  });
  it("随机的掷一次（注入 rng）：小于一半你先，不然她先；挑定的不看 rng", () => {
    expect(youFirst("random", () => 0.1)).toBe(true);
    expect(youFirst("random", () => 0.5)).toBe(false);
    expect(youFirst("random", () => 0.9)).toBe(false);
    const never = () => {
      throw new Error("挑定的不该掷");
    };
    expect(youFirst("first", never)).toBe(true);
    expect(youFirst("second", never)).toBe(false);
    // 掷很多次两边都有
    let seed = 7;
    const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const n = Array.from({ length: 200 }, () => youFirst("random", rng)).filter(Boolean).length;
    expect(n).toBeGreaterThan(60);
    expect(n).toBeLessThan(140);
  });
  it("她邀请开的那一盘：她先手的第一手前多停一停；你按「开始」的不停", () => {
    expect(openPause("page")).toBe(0);
    expect(openPause("chat")).toBe(OPEN_PAUSE_MS);
    expect(openPause("invite")).toBe(OPEN_PAUSE_MS);
    // 比她最少想的那一下（350 毫秒）长得看得出来
    expect(OPEN_PAUSE_MS).toBeGreaterThanOrEqual(1000);
  });
});

describe("换棋种时棋盘淡出淡入（假时钟）", () => {
  afterEach(() => void vi.useRealTimers());
  const el = () => {
    const set = new Set<string>();
    return { set, classList: { add: (c: string) => void set.add(c), remove: (c: string) => void set.delete(c) } };
  };
  it("先挂 k-out，160 ms 以后换上、改挂 k-in，再 220 ms 都拿掉", () => {
    vi.useFakeTimers();
    const e = el();
    const swap = vi.fn();
    const f = createFader({ el: e, reduced: () => false, timers: { setTimeout, clearTimeout } });
    f.run(swap);
    expect([...e.set]).toEqual(["k-out"]);
    expect(swap).not.toHaveBeenCalled();
    expect(f.busy).toBe(true);
    vi.advanceTimersByTime(159);
    expect(swap).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(swap).toHaveBeenCalledTimes(1);
    expect([...e.set]).toEqual(["k-in"]);
    expect(f.busy).toBe(false);
    vi.advanceTimersByTime(219);
    expect([...e.set]).toEqual(["k-in"]);
    vi.advanceTimersByTime(1);
    expect(e.set.size).toBe(0);
  });
  it("淡出时又换了一次：只换最后那一次，不重新淡出", () => {
    vi.useFakeTimers();
    const e = el();
    const a = vi.fn();
    const b = vi.fn();
    const f = createFader({ el: e, timers: { setTimeout, clearTimeout } });
    f.run(a);
    vi.advanceTimersByTime(100);
    f.run(b);
    vi.advanceTimersByTime(60);
    expect(a).not.toHaveBeenCalled();
    expect(b).toHaveBeenCalledTimes(1);
  });
  it("减少动效：直接换，不挂类名、不等", () => {
    vi.useFakeTimers();
    const e = el();
    const swap = vi.fn();
    const f = createFader({ el: e, reduced: () => true, timers: { setTimeout, clearTimeout } });
    f.run(swap);
    expect(swap).toHaveBeenCalledTimes(1);
    expect(e.set.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("插件存偏好：难度按棋种的那一份（levels）", () => {
  it("认得的留下，不认得的棋种、难度丢掉；没有 levels 的老文件照旧", async () => {
    const { writeFileSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { loadPrefs } = await import("../src/prefs.js");
    const dir = tmpDir("bg-prefs-");
    const file = join(dir, "prefs.json");
    writeFileSync(file, JSON.stringify({ game: "go", level: "easy", levels: { gomoku: "hard", go: "easy", chess: "hard", xiangqi: "strongest" } }));
    expect(loadPrefs(file)).toMatchObject({ game: "go", level: "easy", levels: { gomoku: "hard", go: "easy" } });
    expect(loadPrefs(file).levels).not.toHaveProperty("chess");
    expect(loadPrefs(file).levels).not.toHaveProperty("xiangqi");
    writeFileSync(file, JSON.stringify({ level: "normal", levels: [1, 2] }));
    expect(loadPrefs(file).levels).toBeUndefined();
  });
});

describe("新局页上这种玩法要哪几样（逐样定）", () => {
  it("对弈：难度、执子、指点开关；围棋多路数 · 让子，象棋多让子；花样都出", () => {
    expect(sheetRows("gomoku", "play")).toEqual({ level: true, side: true, coach: true, goSet: false, xqHc: false, jq: false, variants: "all" });
    expect(sheetRows("go", "play")).toMatchObject({ level: true, side: true, goSet: true, xqHc: false });
    expect(sheetRows("xiangqi", "play")).toMatchObject({ level: true, side: true, goSet: false, xqHc: true });
  });
  it("指点（是对弈里开着的开关）：难度照选、和指点各管各的，执子、路数 · 让子照用；花样只有五子棋的连珠禁手", () => {
    expect(sheetRows("gomoku", "guide")).toEqual({ level: true, side: true, coach: true, goSet: false, xqHc: false, jq: false, variants: "renju" });
    expect(sheetRows("go", "guide")).toMatchObject({ level: true, side: true, coach: true, goSet: true, variants: null });
    expect(sheetRows("xiangqi", "guide")).toMatchObject({ level: true, side: true, coach: true, xqHc: true, variants: null });
  });
  it("揭棋：难度、执子、士象自由；不让子、没有花样", () => {
    expect(sheetRows("xiangqi", "jieqi")).toEqual({ level: true, side: true, coach: false, goSet: false, xqHc: false, jq: true, variants: null });
  });
  it.each([
    ["gomoku", "puzzle"],
    ["gomoku", "journey"],
    ["go", "primer"],
    ["go", "journey"],
    ["xiangqi", "primer"],
    ["xiangqi", "journey"],
  ] as const)("%s 的 %s：什么都不选", (k, m) => {
    expect(sheetRows(k, m)).toEqual({ level: false, side: false, coach: false, goSet: false, xqHc: false, jq: false, variants: null });
  });
});
