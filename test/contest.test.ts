// 争一手（docs/board-games/gufeng-refs.md §4 第一步）：翻案判定（web/contest.js 的 contestVerdict，纯函数）、五子棋的深算和罚你的那条线
// （假的钟，不用真时钟）、插件那一半拼的字和旧事（src/contest.ts）、默契 +1 算进每天的上限（src/bond.ts 的 addContest）。
import { describe, expect, it } from "vitest";
import { CONTEST, GomokuContest, OVERTURN, contestVerdict } from "../web/contest.js";
import { SIZE } from "../web/gomoku-rules.js";
import { parseIccs } from "../web/xiangqi-rules.js";
import { contestEvent, contestText, heldWhy, moveWords, punishWords, type ContestFacts } from "../src/contest.js";
import { LIMITS, POINTS, addContest, emptyBond } from "../src/bond.js";

const C15 = "ABCDEFGHIJKLMNO";
const at15 = (n: string) => (15 - Number(n.slice(1))) * SIZE + C15.indexOf(n[0]);
// 你执黑：第 7 手 C3 没去挡她的活三（G10 H10 I10）
const GOMOKU = ["H8", "G10", "H9", "H10", "L4", "I10", "C3", "J10"].map(at15);
// 深算用页面的层数、预算小一点（测试快；页面上 4 秒 11 层，这里照样能看出没挡活三）
const QUICK = { ...CONTEST.gomoku, depth: 7, budgetMs: 800 };
const fakeClock = (step = 1.4) => {
  let t = 0;
  return () => (t += step);
};

describe("翻案判定", () => {
  it("深算的损失在线以下翻案，到线不翻", () => {
    expect(contestVerdict({ game: "gomoku", loss: OVERTURN.gomoku - 1 })).toEqual({ overturned: true, reason: "fine" });
    expect(contestVerdict({ game: "gomoku", loss: OVERTURN.gomoku })).toEqual({ overturned: false, reason: "bad" });
    expect(contestVerdict({ game: "xiangqi", loss: OVERTURN.xiangqi - 1 }).overturned).toBe(true);
    expect(contestVerdict({ game: "xiangqi", loss: 400 }).overturned).toBe(false);
  });
  it("算不出不翻（她没把握，照原来的判）", () => {
    expect(contestVerdict({ game: "gomoku", loss: null })).toEqual({ overturned: false, reason: "unsure" });
    expect(contestVerdict({ game: "xiangqi", loss: Number.NaN }).overturned).toBe(false);
  });
  it("走之前就输定了：走哪都一样，翻案；本来有必胜放掉了：照损失判", () => {
    expect(contestVerdict({ game: "gomoku", loss: 80, before: -100 })).toEqual({ overturned: true, reason: "lost" });
    expect(contestVerdict({ game: "gomoku", loss: 80, before: 100 }).overturned).toBe(false);
    expect(contestVerdict({ game: "gomoku", loss: 80, before: 40 }).overturned).toBe(false);
  });
});

describe("五子棋的深算", () => {
  it("没挡活三：深算也是大错，罚你的线是她冲成活四再连五", () => {
    const r = new GomokuContest({ moves: GOMOKU, turn: 7, now: fakeClock(), config: QUICK }).run();
    expect(r.loss).not.toBeNull();
    expect(r.loss!).toBeGreaterThanOrEqual(25);
    expect(contestVerdict({ game: "gomoku", loss: r.loss, before: r.before }).overturned).toBe(false);
    // 她先走，活三的两头之一；最多 5 手，连五就停
    expect([at15("F10"), at15("J10")]).toContain(r.line[0]);
    expect(r.line.length).toBeGreaterThanOrEqual(3);
    expect(r.line.length).toBeLessThanOrEqual(CONTEST.gomoku.linePlies);
    const words = punishWords({ game: "gomoku", turn: 7, overturned: false, reason: "bad", loss: r.loss, shallow: 60, line: r.line }, { moves: GOMOKU });
    expect(words.five).toBe(true);
  }, 30_000);
  it("切片跑：要跑好几片、跑完的判法和一口气算的一样（假的钟按问的次数走，切法不同到点的层数差一点，分可能差 1）", () => {
    const c = new GomokuContest({ moves: GOMOKU, turn: 7, now: fakeClock(), config: QUICK });
    let slices = 0;
    while (!c.step(8)) slices++;
    expect(slices).toBeGreaterThan(1);
    const one = new GomokuContest({ moves: GOMOKU, turn: 7, now: fakeClock(), config: QUICK }).run();
    expect(Math.abs(c.result!.loss! - one.loss!)).toBeLessThanOrEqual(3);
    expect(contestVerdict({ game: "gomoku", loss: c.result!.loss }).overturned).toBe(contestVerdict({ game: "gomoku", loss: one.loss }).overturned);
    expect(c.result!.line[0]).toBe(one.line[0]);
  }, 30_000);
});

describe("拼给模型的字", () => {
  const g = { moves: GOMOKU };
  const held: ContestFacts = { game: "gomoku", turn: 7, overturned: false, reason: "bad", loss: 70, shallow: 64, line: ["J10", "F10", "K10"].map(at15) };
  it("没翻案：照主人的走法往下几手、她连五；叫不了模型时那句的「为什么」", () => {
    const t = contestText(held, g);
    expect(t.event).toContain("主人不服第 7 手（C3）");
    expect(t.event).toContain("照主人的走法往下 3 手：J10 F10 K10，她连五了");
    expect(heldWhy(held, g)).toBe("照你这手往下 3 手，我就连上了。");
  });
  it("翻了案：她看错了、改标；走之前输定了的另说", () => {
    const t = contestText({ ...held, overturned: true, reason: "fine", loss: 4 }, g);
    expect(t.event).toContain("她看错了，这一手其实不亏（只差 4）");
    expect(t.style).toContain("是我看浅了");
    expect(contestText({ ...held, overturned: true, reason: "lost" }, g).event).toContain("走哪都一样");
  });
  it("摆不下去的线截掉（占了的点、出界的）", () => {
    const w = punishWords({ ...held, line: [at15("J10"), at15("H8"), at15("K10")] }, g);
    expect(w.words).toEqual(["J10"]);
  });
  it("象棋：记谱、亏了多少按子力说", () => {
    const moves = "h2e2 h9g7 h0g2 i9h9 i0h0 b9c7 c3c4 g6g5 h0h6 g7f5 g2e1 f5g7 b0c2 b7b3 a0b0 b3b0".split(" ").map((t) => parseIccs(t)!);
    const f: ContestFacts = { game: "xiangqi", turn: 15, overturned: false, reason: "bad", loss: 800, shallow: 499, line: [moves[15]] };
    expect(moveWords(f, { moves })).toBe("车九平八");
    expect(contestText(f, { moves }).event).toContain("照主人的走法往下 1 步：炮2进3，亏了差不多一个车");
    expect(heldWhy(f, { moves })).toBe("照你这么走，往下 1 步亏了差不多一个车。");
  });
  it("旧事记一条「趣」", () => {
    expect(contestEvent({ game: "xiangqi", turn: 15 })).toMatchObject({ kind: "qu", key: "contest-won" });
    expect(contestEvent({ game: "xiangqi", turn: 15 }).text.length).toBeLessThanOrEqual(40);
  });
});

describe("默契", () => {
  it("翻案 +1，算进每天的上限", () => {
    const d = emptyBond();
    const at = new Date(2026, 10, 28, 21).getTime();
    expect(addContest(d, { at, game: "gomoku", recordId: "r1" }).entry?.pts).toBe(POINTS.contest);
    d.today.points = LIMITS.dayCap;
    expect(addContest(d, { at: at + 1000, game: "gomoku", recordId: "r1" }).entry).toBeNull();
  });
});
