// 开局的墨雾（web/feel-open.js）：「请」什么时候浓、什么时候化开；「少」那一版的纸色和字。真页面里的样子见 test/open-waits.dom.test.ts。
import { describe, expect, it } from "vitest";
import { OPEN_LESS_MS, OPEN_MS, QING_IN, QING_PEAK, lessAt, qingAt } from "../web/feel-open.js";

describe("开局墨雾的节奏", () => {
  it("「请」：雾透开以前看不见，最浓在中段，雾散完时没了；越来越大一点，后半化开", () => {
    expect(qingAt(0).alpha).toBe(0);
    expect(qingAt(QING_IN).alpha).toBe(0);
    expect(qingAt(QING_PEAK).alpha).toBeCloseTo(0.78, 5);
    expect(qingAt(1).alpha).toBe(0);
    for (const p of [0.1, 0.3, 0.6, 0.9]) expect(qingAt(p).alpha).toBeLessThanOrEqual(qingAt(QING_PEAK).alpha);
    expect(qingAt(0.9).scale).toBeGreaterThan(qingAt(0.1).scale);
    expect(qingAt(0.5).blur).toBe(0);
    expect(qingAt(0.9).blur).toBeGreaterThan(0);
  });
  it("「少」：纸色从实到无（七成时没了），字淡入淡出，比正常的短", () => {
    expect(lessAt(0).veil).toBe(1);
    expect(lessAt(0.7).veil).toBe(0);
    expect(lessAt(0).qing).toBe(0);
    expect(lessAt(0.35).qing).toBeCloseTo(0.6, 5);
    expect(lessAt(1).qing).toBe(0);
    expect(OPEN_LESS_MS).toBeLessThan(OPEN_MS);
    // 整段不拖：她的第一手要等它散完
    expect(OPEN_MS).toBeLessThanOrEqual(1600);
  });
});
