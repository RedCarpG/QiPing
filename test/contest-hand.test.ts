// 争一手第二步「亲手下」（docs/board-games/gufeng-refs.md §4）：算你有理的判定（web/contest.js 的 handVerdict，纯函数）、
// 到头的局势折成你那一方看（handEnd、xqCp）、比完那一行的话（handWords，不报分数）、五子棋到头的深算（假的钟）、
// 插件那一半拼的字和旧事（src/contest.ts 的 handText、handEvent）。
import { describe, expect, it } from "vitest";
import { HAND, HAND_OK, gomokuHandEval, handEnd, handVerdict, handWords, xqCp } from "../web/contest.js";
import { SIZE } from "../web/gomoku-rules.js";
import { handEvent, handText, type HandFacts } from "../src/contest.js";

const C15 = "ABCDEFGHIJKLMNO";
const at15 = (n: string) => (15 - Number(n.slice(1))) * SIZE + C15.indexOf(n[0]);
const fakeClock = (step = 1.4) => {
  let t = 0;
  return () => (t += step);
};

describe("算不算你有理", () => {
  it("到头比该走的差在线以下算有理，到线不算", () => {
    expect(handVerdict({ game: "gomoku", best: 20, end: 20 - (HAND_OK.gomoku - 1) })).toEqual({ ok: true, gap: HAND_OK.gomoku - 1, reason: "close" });
    expect(handVerdict({ game: "gomoku", best: 20, end: 20 - HAND_OK.gomoku })).toEqual({ ok: false, gap: HAND_OK.gomoku, reason: "far" });
    expect(handVerdict({ game: "xiangqi", best: 0, end: -(HAND_OK.xiangqi - 1) }).ok).toBe(true);
    expect(handVerdict({ game: "xiangqi", best: 0, end: -HAND_OK.xiangqi }).ok).toBe(false);
  });
  it("下得比该走的还好：差 0，算有理", () => {
    expect(handVerdict({ game: "xiangqi", best: -50, end: 120 })).toEqual({ ok: true, gap: 0, reason: "close" });
  });
  it("分出胜负的照胜负：你赢有理、她赢没理（不看局势）", () => {
    expect(handVerdict({ game: "gomoku", best: 50, end: null, winner: "you" })).toEqual({ ok: true, gap: 0, reason: "won" });
    expect(handVerdict({ game: "xiangqi", best: -900, end: 0, winner: "her" })).toEqual({ ok: false, gap: null, reason: "lost" });
  });
  it("算不出（该走的没记下、到头没算完）不算有理", () => {
    expect(handVerdict({ game: "gomoku", best: null, end: 10 }).reason).toBe("unsure");
    expect(handVerdict({ game: "xiangqi", best: 0, end: Number.NaN }).ok).toBe(false);
  });
});

describe("到头的局势", () => {
  it("象棋：有杀折成 ±1000，别的夹住；轮到她时翻过来", () => {
    expect(xqCp({ mate: 3, score: 0, best: [] })).toBe(1000);
    expect(xqCp({ mate: -2, score: 0, best: [] })).toBe(-1000);
    expect(xqCp({ mate: 0, score: 5000, best: [{ score: 5000 }] })).toBe(1000);
    expect(xqCp({ mate: 0, score: 1, best: [{ score: -80 }] })).toBe(-80);
    expect(xqCp(null)).toBeNull();
    expect(handEnd("xiangqi", { mate: 0, best: [{ score: 150 }] }, false)).toBe(-150);
    expect(handEnd("xiangqi", { mate: 0, best: [{ score: 150 }] }, true)).toBe(150);
  });
  it("五子棋：她有活四、轮到她，到头深算你那一方是输定了（−100）", () => {
    // 你执黑；白 G10 H10 I10 J10 活四，轮到白
    const moves = ["H8", "G10", "H9", "H10", "L4", "I10", "C3", "J10", "A1"].map(at15);
    const raw = (() => {
      const a = gomokuHandEval(moves, { now: fakeClock(), config: { ...HAND.gomoku, depth: 5, budgetMs: 400 } });
      while (!a.step(1e9));
      return a.best;
    })();
    expect(handEnd("gomoku", raw, false)).toBe(-100);
  });
});

describe("比完那一行（不报分数）", () => {
  it("有理、胜负、算不清", () => {
    expect(handWords("gomoku", { ok: true, gap: 3, reason: "close" })).toBe("到头：和该走的差得不多，算你有理。");
    expect(handWords("gomoku", { ok: true, gap: 0, reason: "won" })).toBe("到头：你连上了，算你有理。");
    expect(handWords("xiangqi", { ok: false, gap: null, reason: "lost" })).toBe("到头：她将死了你。");
    expect(handWords("xiangqi", { ok: false, gap: null, reason: "unsure" })).toBe("到头：局势算不清，照原来的判。");
  });
  it("没理：象棋说亏了多少子，五子棋说落后多少；都不带数", () => {
    expect(handWords("xiangqi", { ok: false, gap: 800, reason: "far" })).toBe("到头：比该走的亏了差不多一个车。");
    expect(handWords("xiangqi", { ok: false, gap: 1000, reason: "far" })).toBe("到头：她已经有杀了。");
    expect(handWords("gomoku", { ok: false, gap: 30, reason: "far" })).toBe("到头：比该走的落后一截。");
    expect(handWords("gomoku", { ok: false, gap: 60, reason: "far" })).toBe("到头：比该走的差得远。");
    expect(handWords("gomoku", { ok: false, gap: 120, reason: "far" })).toBe("到头：她已经赢定了。");
    for (const g of [30, 200, 800]) expect(handWords("xiangqi", { ok: false, gap: g, reason: "far" })).not.toMatch(/\d/);
  });
});

describe("插件那一半", () => {
  const g = { moves: ["H8", "G10", "H9", "H10", "L4", "I10", "C3", "J10"].map(at15) };
  const base: HandFacts = { game: "gomoku", turn: 7, ok: true, reason: "close", gap: 4, plies: 8 };
  it("算你有理：事实里有下了几手、改标；不带分数", () => {
    const t = handText(base, g);
    expect(t.event).toContain("第 7 手（C3）");
    expect(t.event).toContain("接着下了 8 手");
    expect(t.event).toContain("算主人有理");
    expect(t.event).not.toMatch(/差 \d/);
  });
  it("没理：什么都不扣；她连上了的照实说", () => {
    const t = handText({ ...base, ok: false, reason: "lost", gap: null, plies: 3 }, g);
    expect(t.event).toContain("她连上了五");
    expect(t.event).toContain("什么都不扣");
  });
  it("旧事和翻案是同一种（「趣」、7 天一次）", () => {
    const e = handEvent({ game: "xiangqi", turn: 15 });
    expect(e).toMatchObject({ kind: "qu", key: "contest-won" });
    expect(e.text).toContain("第 15 步");
  });
});
