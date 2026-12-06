// 剩下的 6 处里不碰页面的那一半。
// 刚解锁的花样（看没看过）、上沿第一格和窄窗口的退路、复盘「该走的」一个画法、键盘提示从哪来。页面上的行为在 ux-rest.dom.test.ts。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SHEET_VARIANTS, accessOf, cleanSeenNew, seedSeenNew } from "../src/access.js";
import { fitLine, turnLine } from "../web/kinds.js";
// @ts-expect-error 页面的 js，没有 .d.ts
import * as V from "../web/variants.js";

// Windows 检出是 CRLF：统一成 LF 再比
const web = (f: string) => readFileSync(join(__dirname, "..", "web", f), "utf8").replace(/\r\n/g, "\n");
const unlocked = (...ids: string[]) => ({ stage: 2, unlocked: ids.map((id) => ({ id, at: 1 })) });

describe("刚解锁的花样（第 1 条）", () => {
  it("插件：没有 seenNew 的存档，已经开了的花样算看过；只看细则里那四样，不看调试", () => {
    expect(seedSeenNew(unlocked())).toEqual([]);
    expect(seedSeenNew(unlocked("blitz", "mimic", "jieqi", "mirror"))).toEqual(["blitz", "mirror"]);
    // 调试模式什么都能用，但那不是解锁：种子照存档里真的
    expect(accessOf(unlocked(), { on: true, as: null }).can("series")).toBe(true);
    expect(seedSeenNew(unlocked())).not.toContain("series");
  });

  it("插件：seenNew 只留认得的、去重；不是数组就当没有", () => {
    expect(cleanSeenNew(["series", "x", "series", 3, "blitz"])).toEqual(["blitz", "series"]);
    expect(cleanSeenNew([])).toEqual([]);
    expect(cleanSeenNew("blitz")).toBeUndefined();
    expect(cleanSeenNew(undefined)).toBeUndefined();
  });

  it("页面和插件的花样表是同一份", () => {
    expect(V.SHEET_VARIANTS).toEqual([...SHEET_VARIANTS]);
  });

  it("页面：能用、没看过的才算新；连珠禁手只给五子棋；调试开着、偏好没到都不算", () => {
    const access = (can: Record<string, boolean>, debug = false) => V.onQ2({ type: "access", access: { debug, can } });
    try {
      access({ blitz: true, series: true, renju: true });
      expect(V.freshVariants({ seenNew: ["blitz"] }, "gomoku")).toEqual(["series", "renju"]);
      expect(V.freshVariants({ seenNew: ["blitz"] }, "go")).toEqual(["series"]);
      expect(V.freshVariants({ seenNew: ["blitz", "series", "renju"] }, "gomoku")).toEqual([]);
      // 偏好还没到（seenNew 不是数组）：不算，免得一开窗全带小点
      expect(V.freshVariants({}, "gomoku")).toEqual([]);
      access({ blitz: true, series: true, renju: true, mirror: true }, true);
      expect(V.freshVariants({ seenNew: [] }, "gomoku")).toEqual([]);
    } finally {
      access({}, false);
    }
  });

  it("页面：看过了记进去，不改原来的数组", () => {
    const prefs = { seenNew: ["blitz"] };
    expect(V.withSeen(prefs, ["mirror", "series"])).toEqual(["blitz", "series", "mirror"]);
    expect(prefs.seenNew).toEqual(["blitz"]);
    expect(V.withSeen({}, ["renju"])).toEqual(["renju"]);
  });
});

describe("上沿第一格：只写轮到谁（旧版是「第 N 手 · 你执什么 · 谁走」）", () => {
  // 顶部的标题文字要少：只留轮到谁
  it("三种棋一个格式：只写谁走，不写第几手、执什么", () => {
    expect(turnLine({ count: 9, side: "白", what: "轮到你" })).toEqual({ text: "轮到你", short: "轮到你" });
    expect(turnLine({ count: 5, unit: "步", side: "红", what: "被将军" }).text).toBe("被将军");
    expect(turnLine({ count: 0, side: "黑", what: "她在想……" })).toEqual({ text: "她在想……", short: "她在想……" });
  });

  it("窄窗口的退路：第二格的条件从后往前去掉，第一格不动", () => {
    const first = turnLine({ count: 8, side: "黑", what: "轮到你" });
    const second = "棋逢对手 · 快棋 19 秒 · 三局两胜 0 : 0";
    const upTo = (n: number) => (s: string) => s.length <= n;
    expect(fitLine(first, second, () => true)).toBe(`轮到你 · ${second}`);
    expect(fitLine(first, second, upTo(20))).toBe("轮到你 · 棋逢对手 · 快棋 19 秒");
    expect(fitLine(first, second, upTo(12))).toBe("轮到你 · 棋逢对手");
    expect(fitLine(first, second, () => false)).toBe("轮到你");
    expect(fitLine(first, "", () => true)).toBe("轮到你");
  });

  it("下着的时候象棋第二格不再写「你执红」（挪到第一格了）", () => {
    const src = web("xiangqi-play.js");
    // 新局可选「先后随机」：没开始时多一种写法，开始了照旧什么也不写
    expect(src).toContain('${started ? "" : s.random ? " · 先后随机" : ` · 你执${s.her === RED ? "黑" : "红"}`}');
    for (const f of ["gomoku-play.js", "go-play.js", "xiangqi-play.js"]) expect(web(f)).toContain("turnLine({");
  });
});

describe("复盘「该走的」三种棋一个画法（第 6 条）", () => {
  it("复盘把「该走的」交给棋盘（棋盘的画法在 marks.js，test/marks.test.ts 查）", () => {
    expect(web("go-play.js")).toContain("should: labels");
    expect(web("xiangqi-play.js")).toContain("should: ghosts");
    expect(web("main.js")).toMatch(/\? \[\{ s: best\.cell, n: 1, color: colorAt\(k - 1\), cur: true, total: 1 \}\]/);
  });
});

describe("按键提示：棋盘上不浮，全的写在设置「按键」里", () => {
  it("没有悬停浮出的那一行；启蒙、残局、游历不再各给 keys()；设置里写着启蒙的键和游历的卡", () => {
    for (const f of ["gomoku-puzzle.js", "go-primer.js", "xiangqi-primer.js", "primer/view-shell.js", "journey/view-shell.js"]) expect(web(f), f).not.toMatch(/\n {2}function keys\(\) \{/);
    for (const f of ["journey-view.js", "go-journey-view.js", "xiangqi-journey-view.js"]) expect(web(f), f).not.toMatch(/\n {4}keys: \(r, has\) =>/);
    expect(web("main.js")).not.toContain("keyTipText");
    const html = web("index.html");
    expect(html).not.toContain('id="keytip"');
    expect(html).toContain('id="keyrow"');
    expect(html).toContain("<dt>游历的卡</dt>");
    expect(html).toContain("<dt>W</dt>");
  });
});
