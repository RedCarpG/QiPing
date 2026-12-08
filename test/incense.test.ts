// 卧香（web/incense.js）：每档的刻度、香烧到哪、香盒放哪（和右下角的罐不碰）、读屏的字。
import { describe, expect, it } from "vitest";
import { burnY, incenseBed, incenseLabel, incenseSpot, incenseTicks } from "../web/incense.js";
import { propsFor, propsKey, rightPropTop } from "../web/feel-props.js";
import { limitSpec } from "../web/timing.js";

describe("刻度", () => {
  it("每档刻在还剩几秒：20 → 10；30 → 20 / 10；60 → 45 / 30 / 15；游历快手 15 → 10 / 5", () => {
    expect(incenseTicks(20)).toEqual([10]);
    expect(incenseTicks(30)).toEqual([20, 10]);
    expect(incenseTicks(60)).toEqual([45, 30, 15]);
    expect(incenseTicks(15)).toEqual([10, 5]);
  });

  it("围棋 13、19 路和象棋的档也有刻度，都在 0 和整长度之间、从多到少", () => {
    for (const [game, size] of [["go", 9], ["go", 13], ["xiangqi", 0], ["gomoku", 0]] as const) {
      for (const tier of ["fast", "mid", "slow"] as const) {
        const per = limitSpec(game, tier, size)!.perMs / 1000;
        const t = incenseTicks(per);
        expect(t.length, `${game} ${tier} ${per}`).toBeGreaterThan(0);
        expect(t.length).toBeLessThanOrEqual(3);
        for (const v of t) expect(v > 0 && v < per).toBe(true);
        expect([...t].sort((a, b) => b - a)).toEqual(t);
      }
    }
    // 表外的长度：三分之二、三分之一取到 5 秒
    expect(incenseTicks(45)).toEqual([30, 15]);
  });

  it("刻度的位置：香从上往下烧，还剩 t 秒的地方在 1 − t/每手 处", () => {
    const bed = incenseBed({ w: 44, h: 340 });
    const L = bed.bottom - bed.top;
    expect(burnY(bed, 30_000, 30_000)).toBe(bed.top);
    expect(burnY(bed, 0, 30_000)).toBe(bed.bottom);
    expect(burnY(bed, 10_000, 30_000)).toBeCloseTo(bed.top + (L * 2) / 3);
    expect(burnY(bed, 20_000, 30_000)).toBeCloseTo(bed.top + L / 3);
    // 超出两头的夹住
    expect(burnY(bed, 99_000, 30_000)).toBe(bed.top);
    expect(burnY(bed, -5, 30_000)).toBe(bed.bottom);
  });
});

describe("香盒放哪", () => {
  const board = { x: 330, y: 50, s: 640 };

  it("宽窗口：棋盘右边外、和棋盘中线齐，不压右下角的罐，比温度计粗", () => {
    const list = propsFor({ kind: "gomoku", narrow: false, W: 1200, H: 780, board, incense: true });
    const q = list.find((p) => p.type === "incense");
    expect(q).toBeTruthy();
    if (!q || q.type !== "incense") return;
    expect(q.x - q.w / 2).toBeGreaterThan(board.x + board.s);
    expect(q.y + q.h / 2).toBeLessThan(rightPropTop("gomoku", board.s, 780));
    expect(q.w).toBeGreaterThanOrEqual(36);
    expect(q.h / q.w).toBeLessThan(10);
    expect(propsKey(list)).toContain("i:");
  });

  it("不限时、窄窗口不放；右边放不下回 null", () => {
    expect(propsFor({ kind: "gomoku", narrow: false, W: 1200, H: 780, board }).some((p) => p.type === "incense")).toBe(false);
    expect(propsFor({ kind: "go", narrow: true, W: 380, H: 620, board: { x: 10, y: 60, s: 360 }, incense: true }).some((p) => p.type === "incense")).toBe(false);
    expect(incenseSpot({ W: 1000, H: 780, board })).toBeNull();
  });

  it("象棋也放（右下是棋盒）", () => {
    const list = propsFor({ kind: "xiangqi", narrow: false, W: 900, H: 640, board: { x: 230, y: 50, s: 500 }, incense: true });
    const q = list.find((p) => p.type === "incense");
    expect(q).toBeTruthy();
    if (q?.type === "incense") expect(q.y + q.h / 2).toBeLessThan(rightPropTop("xiangqi", 500, 640));
  });
});

describe("读屏", () => {
  it("轮到你念还剩几秒；轮到她念香还没点", () => {
    expect(incenseLabel({ left: 17_200, per: 30_000, on: true })).toBe("这一炷香还剩 18 秒");
    expect(incenseLabel({ left: 30_000, per: 30_000, on: false })).toBe("香还没点，每手 30 秒");
  });
});
