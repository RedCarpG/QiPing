// 围棋死活题库（R4，docs/board-games/journey-design.md §4.3）：CI 抽查——「一定查」的（每档的第一道、最后一道）+ 按 id 定的 10%。
// 本地只查「一定查」的那几道，几秒就完；CI（GitHub Actions 自带 CI=true）或设了 QIPING_FULL=1 才加上按 id 定的 10%。
// 本地要跑抽查：$env:QIPING_FULL=1; node node_modules/vitest/vitest.mjs run test/go-puzzles.test.ts
// 全量在 bench/check-go-puzzles.mjs（手动跑；docs/features.md 里写着全量那一次的结果）。都按节点数，不用钟。
import { describe, expect, it } from "vitest";
import { GO_BANK } from "../src/journey.js";
import { checkGoPuzzle } from "../web/solvers/go.js";

const hash = (id: string) => {
  let h = 0x811c9dc5;
  for (let k = 0; k < id.length; k++) h = Math.imul(h ^ id.charCodeAt(k), 0x01000193) >>> 0;
  return h;
};
/** 抽查要不要加上那 10%：CI 里、或设了 QIPING_FULL。 */
const FULL = !!process.env.CI || !!process.env.QIPING_FULL;
function must(list: { id?: string; level?: number }[]): Set<string> {
  const out = new Set<string>();
  for (const lv of new Set(list.map((p) => p.level))) {
    const xs = list.filter((p) => p.level === lv);
    out.add(xs[0].id!);
    out.add(xs.at(-1)!.id!);
  }
  return out;
}

describe("围棋死活题库（web/puzzles/go-life.json）", () => {
  it("大小、档、杀活都有、id 不重、区域 ≤ 14、你执黑", () => {
    expect(JSON.stringify(GO_BANK).length).toBeLessThan(1_000_000);
    expect(GO_BANK.length).toBeGreaterThan(100);
    expect(new Set(GO_BANK.map((p) => p.id)).size).toBe(GO_BANK.length);
    expect(new Set(GO_BANK.map((p) => p.level)).size).toBe(5);
    expect(new Set(GO_BANK.map((p) => p.goal))).toEqual(new Set(["kill", "live"]));
    for (const p of GO_BANK) {
      expect(p.region.length).toBeLessThanOrEqual(14);
      expect(p.you).toBe(1);
      expect(p.n).toBeGreaterThanOrEqual(1);
    }
  });

  it("抽查：净杀 / 净活、第一手唯一、深度、劫、主线", { timeout: 600_000 }, () => {
    const m = must(GO_BANK);
    const xs = GO_BANK.filter((p) => m.has(p.id!) || (FULL && hash(`r4:${p.id}`) % 10 === 0));
    if (FULL) expect(xs.length).toBeGreaterThanOrEqual(GO_BANK.length / 12);
    for (const p of xs) expect(checkGoPuzzle(p), p.id).toEqual({ ok: true });
  });
});
