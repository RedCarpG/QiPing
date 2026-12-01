// 剩下的 6 处里不碰页面的那一半。
// 刚解锁的花样（看没看过）、上沿第一格和窄窗口的退路、复盘「该走的」一个画法、键盘提示从哪来。页面上的行为在 ux-rest.dom.test.ts。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SHEET_VARIANTS, accessOf, cleanSeenNew, seedSeenNew } from "../src/access.js";
import { fitLine, turnLine } from "../web/kinds.js";
import { SHOULD_ALPHA, drawShould, shouldGeometry } from "../web/should-mark.js";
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
  /** 记下画了什么的假画布。 */
  function fake() {
    const ops: { op: string; args: unknown[]; fill?: unknown; stroke?: unknown; dash?: number[] }[] = [];
    let dash: number[] = [];
    const g = {
      fillStyle: "" as unknown,
      strokeStyle: "" as unknown,
      lineWidth: 0,
      font: "",
      textAlign: "",
      textBaseline: "",
      save: () => ops.push({ op: "save", args: [] }),
      restore: () => ops.push({ op: "restore", args: [] }),
      beginPath: () => {},
      setLineDash: (d: number[]) => (dash = d),
      arc: (...args: unknown[]) => ops.push({ op: "arc", args }),
      stroke: () => ops.push({ op: "stroke", args: [], stroke: g.strokeStyle, dash }),
      fill: () => ops.push({ op: "fill", args: [], fill: g.fillStyle }),
      fillText: (...args: unknown[]) => ops.push({ op: "text", args, fill: g.fillStyle }),
    };
    return { g, ops };
  }
  const base = { x: 100, y: 80, step: 40, hint: "#2f7d74", on: "#fff", font: "serif" };

  it("一串几手：石青虚线圈 + 右上角石青小圆写第几手", () => {
    const { g, ops } = fake();
    drawShould(g, { ...base, n: 3, count: 6 });
    const k = shouldGeometry(40);
    const ring = ops.find((o) => o.op === "stroke")!;
    expect(ring.stroke).toBe("#2f7d74");
    expect(ring.dash!.length).toBe(2);
    expect(ops.filter((o) => o.op === "arc")[0].args.slice(0, 3)).toEqual([100, 80, k.ring]);
    expect(ops.filter((o) => o.op === "arc")[1].args.slice(0, 3)).toEqual([100 + k.dx, 80 + k.dy, k.badge]);
    expect(ops.find((o) => o.op === "fill")!.fill).toBe("#2f7d74");
    const text = ops.find((o) => o.op === "text")!;
    expect(text.args[0]).toBe("3");
    expect(text.fill).toBe("#fff");
    expect(ops[0].op).toBe("save");
    expect(ops.at(-1)!.op).toBe("restore");
  });

  it("只有一手（五子棋该下的那一点）：只画圈，不写号", () => {
    const { g, ops } = fake();
    drawShould(g, { ...base, n: 1, count: 1 });
    expect(ops.filter((o) => o.op === "stroke")).toHaveLength(1);
    expect(ops.some((o) => o.op === "text" || o.op === "fill")).toBe(false);
  });

  it("小棋盘上小圆不小于 7.5 像素；子半透明", () => {
    expect(shouldGeometry(20).badge).toBe(7.5);
    expect(shouldGeometry(60).badge).toBeCloseTo(11.4);
    expect(SHOULD_ALPHA).toBeGreaterThan(0.4);
    expect(SHOULD_ALPHA).toBeLessThan(0.75);
  });

  it("三种棋的棋盘都用这一份画，复盘把「该走的」交给它", () => {
    for (const f of ["board-view.js", "go-board-view.js", "xiangqi-board-view.js"]) {
      const src = web(f);
      expect(src, f).toContain('import { SHOULD_ALPHA, drawShould } from "./should-mark.js"');
      expect(src, f).toMatch(/drawShould\(g, \{[^}]*hint: colors\.hint/);
      expect(src, f).toMatch(/alpha: (shouldAt\.has\(s\) \? )?SHOULD_ALPHA/);
    }
    expect(web("go-play.js")).toContain("should: labels");
    expect(web("xiangqi-play.js")).toContain("should: ghosts");
    expect(web("main.js")).toMatch(/should: best \? \[\{ s: best\.cell, n: 1, color: colorAt\(k - 1\) \}\]/);
  });
});

describe("键盘提示都交给 main.js（第 5 条；不占棋盘下面那一行，鼠标停在棋盘上浮出）", () => {
  it("启蒙、残局、游历各自给 keys()，自己那一页不再画；main.js 拼成悬停那一行", () => {
    // 三个游历页的 keys() 在共用壳 journey/view-shell.js 里，各棋只给自己那几张卡的键
    for (const f of ["gomoku-puzzle.js", "go-primer.js", "xiangqi-primer.js", "journey/view-shell.js"]) {
      const src = web(f);
      expect(src, f).toMatch(/\n {2}function keys\(\) \{/);
      expect(src, f).toMatch(/\n {6}keys,\n|\n {4}keys,\n/);
      expect(src, f).not.toContain("keyHint(");
    }
    for (const f of ["journey-view.js", "go-journey-view.js", "xiangqi-journey-view.js"]) {
      expect(web(f), f).toContain("createJourneyShell(");
      expect(web(f), f).toMatch(/\n {4}keys: \(r, has\) =>/);
      expect(web(f), f).not.toContain("keyHint(");
    }
    // 棋盘下面那一行不写提示了（棋盘变大），keyItems 拼成 #keytip 那一行，鼠标停一会儿浮出；
    // 「下完了」照旧住在 #keyrow 里（贴在棋盘下沿外面）
    expect(web("main.js")).toContain('keyTipText = items.join(" · ")');
    expect(web("index.html")).toContain('id="keytip"');
    expect(web("index.html")).toContain('id="keyrow"');
    expect(web("index.html")).not.toContain('id="keys"');
  });
});
