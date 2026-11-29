// 选定的几处里不碰页面的那一半：
// 第 12 条乙最新一句的书法头（brushHead）、第 4 条乙手卷要的数（bondView 的 stages、旧事挂在哪一段 stageAt）、
// 偏好里新加的两项（bondSeen、openDay）。页面上的行为（手卷、落款盖印、「请」、树影）在 ux-audit2-picks.dom.test.ts。
import { describe, expect, it } from "vitest";
import { brushHead } from "../web/side.js";
import { STAGES, bondView, emptyBond, stageAt } from "../src/bond.js";
import { emptyLedger, ledgerView } from "../src/ledger.js";

describe("最新一句的书法头（第 12 条乙）", () => {
  it("长的：第一个逗号前（连逗号）写成书法，后面接正文", () => {
    expect(brushHead("还行，不过你右下那块漏了一个口子——我要是在 J10 补一手，你这边就难受了。")).toEqual({
      head: "还行，",
      rest: "不过你右下那块漏了一个口子——我要是在 J10 补一手，你这边就难受了。",
    });
    expect(brushHead("先手在我这儿，我往中间压一压，看你怎么应。")).toEqual({ head: "先手在我这儿，", rest: "我往中间压一压，看你怎么应。" });
    // 句号、问号、叹号也算一个短句的头
    expect(brushHead("好。我看看你这手到底想干什么。")).toEqual({ head: "好。", rest: "我看看你这手到底想干什么。" });
    expect(brushHead("哼！这回让你一手，下回可不让了。")?.head).toBe("哼！");
  });

  it("整句本来就短的：整句书法（rest 是空的）", () => {
    expect(brushHead("这一手有点意思。")).toEqual({ head: "这一手有点意思。", rest: "" });
    expect(brushHead("好棋")).toEqual({ head: "好棋", rest: "" });
  });

  it("切不出好的头：头太长、没有标点、头里带坐标数字的，整句正文（null）", () => {
    expect(brushHead("我觉得你这里应该先补一手再说别的事情")).toBeNull();
    expect(brushHead("我觉得你这一块下得太急了一点，先补一手就好了。")).toBeNull();
    expect(brushHead("J10 这手，你得补。")).toBeNull();
    expect(brushHead("第3手，你下得太急了。")).toBeNull();
    expect(brushHead("")).toBeNull();
    // 短但带坐标：不写书法
    expect(brushHead("下 H8")).toBeNull();
  });
});

describe("手卷要的数（第 4 条乙）", () => {
  const day = (m: number, d: number) => new Date(2026, m - 1, d, 20, 0).getTime();

  it("bondView 的 stages：五处落款，走过的带到的那天（初识、没记日子的是 null），没到的是 null", () => {
    const d = emptyBond();
    d.stage = 3;
    d.stages = [
      { stage: 1, at: day(10, 9) },
      { stage: 2, at: day(10, 21) },
      { stage: 3, at: day(11, 15) },
    ];
    const v = bondView(d);
    expect(v.stage).toBe(3);
    expect(v.stages.map((s) => s.name)).toEqual(STAGES.map((s) => s.name));
    expect(v.stages.map((s) => s.date)).toEqual([null, "10-09", "10-21", "11-15", null]);
    // 还是不写数
    expect(JSON.stringify(v)).not.toMatch(/total|points/);
  });

  it("stageAt：那个时候走到了哪一段；ledgerView 给了 stageOf 就带 stage", () => {
    const d = emptyBond();
    d.stages = [
      { stage: 1, at: day(10, 9) },
      { stage: 2, at: day(10, 21) },
    ];
    expect(stageAt(d, day(10, 1))).toBe(0);
    expect(stageAt(d, day(10, 9))).toBe(1);
    expect(stageAt(d, day(10, 30))).toBe(2);
    const L = emptyLedger();
    L.items.push({ id: "a", at: day(10, 12), game: "gomoku", kind: "chou", key: "comeback", text: "第 31 手翻盘，她到现在不服", told: 0 });
    expect(ledgerView(L, (at) => stageAt(d, at))[0]).toMatchObject({ date: "10-12", stage: 1, tag: "仇" });
    expect(ledgerView(L)[0]).not.toHaveProperty("stage");
  });
});
