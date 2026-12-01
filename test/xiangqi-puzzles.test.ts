// 象棋题库（R3，docs/board-games/journey-design.md §4.3）：CI 抽查——「一定查」的（每种每档的第一道、最后一道）+ 按 id 定的 10%。
// 本地只查「一定查」的那几道，几秒就完；CI（GitHub Actions 自带 CI=true）或设了 QIPING_FULL=1 才加上按 id 定的 10%。
// 本地要跑抽查：$env:QIPING_FULL=1; node node_modules/vitest/vitest.mjs run test/xiangqi-puzzles.test.ts
// 全量在 bench/check-xq-puzzles.mjs（手动跑；docs/features.md 里写着全量那一次的结果）。都按节点数和假的钟。
import { describe, expect, it } from "vitest";
import { XQ_BANK } from "../src/journey.js";
import { checkMate } from "../web/solvers/xiangqi.js";
import { checkHold } from "../web/solvers/xiangqi-hold.js";
import { checkPlay } from "../web/solvers/xiangqi-play.js";

/** id 的散列（FNV-1a）：同一道题每次都抽到或者都抽不到。 */
const hash = (id: string) => {
  let h = 0x811c9dc5;
  for (let k = 0; k < id.length; k++) h = Math.imul(h ^ id.charCodeAt(k), 0x01000193) >>> 0;
  return h;
};
/** 每一档的第一道、最后一道。 */
function must<T extends { id: string; level: number }>(list: T[]): Set<string> {
  const out = new Set<string>();
  for (const lv of new Set(list.map((p) => p.level))) {
    const xs = list.filter((p) => p.level === lv);
    out.add(xs[0].id);
    out.add(xs.at(-1)!.id);
  }
  return out;
}
/** 抽查要不要加上那 10%：CI 里、或设了 QIPING_FULL。 */
const FULL = !!process.env.CI || !!process.env.QIPING_FULL;
const sample = <T extends { id: string; level: number }>(list: T[]) => {
  const m = must(list);
  return list.filter((p) => m.has(p.id) || (FULL && hash(`r3:${p.id}`) % 10 === 0));
};

describe("象棋题库（web/puzzles/xiangqi-*.json）", () => {
  it("大小：每种几百题以内、一共 < 1 MB；每档都有；id 不重", () => {
    const size = JSON.stringify(XQ_BANK).length;
    expect(size).toBeLessThan(1_000_000);
    expect(XQ_BANK.mate.length).toBeGreaterThan(300);
    expect(XQ_BANK.hold.length).toBeGreaterThanOrEqual(100);
    expect(XQ_BANK.play.length).toBeGreaterThanOrEqual(100);
    for (const list of [XQ_BANK.mate, XQ_BANK.hold, XQ_BANK.play]) {
      expect(new Set(list.map((p) => p.id)).size).toBe(list.length);
      expect(new Set(list.map((p) => p.level)).size).toBe(5);
      for (const p of list) expect(p.fen).toMatch(/ w - - 0 1$/);
    }
  });

  it("杀题抽查：连将杀里证、放开到所有着再证", { timeout: 300_000 }, () => {
    const xs = sample(XQ_BANK.mate);
    if (FULL) expect(xs.length).toBeGreaterThanOrEqual(XQ_BANK.mate.length / 10);
    for (const p of xs) {
      const a = checkMate(p, { mode: "checks", nodeLimit: 3_000_000 });
      expect(a, p.id).toMatchObject({ ok: true });
      expect(checkMate(p, { mode: "full", nodeLimit: 3_000_000 }), p.id).toMatchObject({ ok: true });
    }
  });

  it("守题抽查：2 回合内没有强制杀、引擎守得住、lose 对得上", { timeout: 300_000 }, () => {
    for (const p of sample(XQ_BANK.hold)) expect(checkHold(p), p.id).toMatchObject({ ok: true });
  });

  it("局抽查：红占优、没有现成的杀、30 步内赢得下来", { timeout: 300_000 }, () => {
    for (const p of sample(XQ_BANK.play)) expect(checkPlay(p), p.id).toMatchObject({ ok: true });
  });
});
