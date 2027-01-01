// 题跋笺、落款里不碰页面的那一半：
// 题跋笺、落款怎么拼字（web/end-card.js）；将军时大「将」的样子随时间怎么变（web/feel-end.js 的 checkMarkAt）。
// 页面上的行为在 end-card.dom.test.ts。
import { describe, expect, it } from "vitest";
import { cnDay, cnNum, colophon, endFacts, endHead, shichen } from "../web/end-card.js";
import { CHECK_MARK, checkMarkAt, checkMarkDur } from "../web/feel-end.js";
import { CHECK_DUR, CHECK_LESS, arriveAt } from "../web/feel-moments.js";

const gomoku = { game: "gomoku", herColor: "white", mode: "play", level: "normal" };
const xq = { game: "xiangqi", herColor: "black", mode: "play", level: "adaptive" };

describe("落款的字", () => {
  it("中文数字、日子、时辰", () => {
    expect([0, 9, 10, 15, 20, 41, 99, 100, 105, 112, 120].map(cnNum)).toEqual(["〇", "九", "十", "十五", "二十", "四十一", "九十九", "一百", "一百〇五", "一百一十二", "一百二十"]);
    expect([1, 10, 11, 20, 22, 30, 31].map(cnDay)).toEqual(["初一", "初十", "十一", "二十", "廿二", "三十", "卅一"]);
    expect([0, 1, 11, 12, 13, 19, 21, 23].map(shichen)).toEqual(["子", "丑", "午", "午", "未", "戌", "亥", "子"]);
  });
  it("落款：日子时辰 · 执什么几手胜负；你认输写认负，限时用完写香尽", () => {
    const at = new Date("2026-11-22T12:30:00");
    expect(colophon({ ...gomoku, result: "you", moves: 9 }, at)).toBe("十一月廿二午时 · 执黑九手胜");
    expect(colophon({ ...xq, result: "her", resigned: true, moves: 41 }, new Date("2026-01-05T20:10:00"))).toBe("一月初五戌时 · 执红四十一步认负");
    expect(colophon({ ...xq, result: "her", resigned: true, timeout: true, moves: 41 }, new Date("2026-01-05T20:10:00"))).toBe("一月初五戌时 · 执红四十一步香尽");
    expect(colophon({ game: "go", herColor: "black", result: "draw", moves: 120 }, at)).toBe("十一月廿二午时 · 执白一百二十手和");
  });
});

describe("题跋笺的字", () => {
  it("书法那一行：怎么完的", () => {
    expect(endHead({ ...gomoku, result: "you", moves: 9 })).toBe("第九手 · 连五");
    expect(endHead({ ...gomoku, result: "her", moves: 30 })).toBe("第三十手 · 她连五");
    expect(endHead({ ...gomoku, result: "her", resigned: true, moves: 12 })).toBe("认输 · 第十二手");
    expect(endHead({ ...gomoku, result: "her", timeout: true, resigned: true, moves: 12 })).toBe("香尽 · 第十二手");
    expect(endHead({ ...xq, result: "you", reason: "mate", moves: 33 })).toBe("第三十三步 · 将死");
    expect(endHead({ ...xq, result: "her", reason: "stalemate", moves: 50 })).toBe("第五十步 · 被困毙");
    expect(endHead({ ...xq, result: "you", herResigned: true, reason: "resign", moves: 5 })).toBe("她认输 · 第五步");
    expect(endHead({ ...xq, result: "draw", reason: "rule60", moves: 140 })).toBe("六十回合不吃子 · 和棋");
    // 100 以上写数字（落到宋体）
    expect(endHead({ ...gomoku, result: "her", resigned: true, moves: 112 })).toBe("认输 · 第 112 手");
    expect(endHead({ game: "go", result: "you", margin: 13, moves: 80 })).toBe("数子 · 胜 6½ 子");
    expect(endHead({ game: "go", result: "draw", margin: 0, moves: 80 })).toBe("数子 · 和棋");
    // 你求和、她接了（五子棋、围棋带 agreed，象棋照旧 reason）
    expect(endHead({ ...gomoku, result: "draw", agreed: true, moves: 14 })).toBe("求和 · 和棋");
    expect(endHead({ game: "go", result: "draw", agreed: true, margin: null, moves: 40 })).toBe("求和 · 和棋");
    expect(endHead({ ...xq, result: "draw", reason: "agreed", moves: 40 })).toBe("求和 · 和棋");
  });
  it("小字那一行：几分钟 · 玩法难度（手数不写，落款、题头里有；不写默契的数；不到半分钟不写分钟）", () => {
    expect(endFacts({ ...gomoku, moves: 9 }, 4 * 60_000)).toBe("4 分钟 · 对弈 · 认真下");
    expect(endFacts({ ...xq, moves: 41, mode: "guide" }, 20_000)).toBe("指点");
    expect(endFacts({ ...xq, moves: 41, jieqi: true }, null)).toBe("揭棋 · 棋逢对手");
  });
});

describe("将军时的大「将」（第 2 条）", () => {
  it("正常：力到之前不出；砸下来（1.25 倍 → 1）、停、淡掉；整段放得进将军那一下", () => {
    expect(checkMarkAt(-1)).toBeNull();
    const a = checkMarkAt(0)!;
    expect(a.scale).toBeCloseTo(1.25);
    expect(a.alpha).toBe(0);
    const p = checkMarkAt(CHECK_MARK.pop + 10)!;
    expect(p.scale).toBe(1);
    expect(p.alpha).toBeCloseTo(CHECK_MARK.alpha);
    expect(checkMarkAt(checkMarkDur() - 1)!.alpha).toBeLessThan(0.05);
    expect(checkMarkAt(checkMarkDur())).toBeNull();
    for (const kind of ["che", "ma", "pao", "bing"] as const) expect(arriveAt(kind) + checkMarkDur()).toBeLessThanOrEqual(CHECK_DUR);
  });
  it("少：不砸，淡入淡出，整段放得进「少」的那一下；关：不出", () => {
    expect(checkMarkAt(0, "less")!.scale).toBe(1);
    expect(checkMarkAt(200, "less")!.alpha).toBeCloseTo(CHECK_MARK.alpha);
    expect(checkMarkDur("less")).toBeLessThanOrEqual(CHECK_LESS);
    expect(checkMarkAt(100, "off")).toBeNull();
  });
});
