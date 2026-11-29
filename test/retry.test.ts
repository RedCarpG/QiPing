// 再想一手（docs/board-games/gufeng-refs.md §9.1 第一步）的判定：web/retry.js（纯函数）。出不出、找没找对、试几次；
// 再拿真的五子棋分析（假的钟，不用真时钟）走一遍：没挡活三那一手，挡上算找对、别处不算。
import { describe, expect, it } from "vitest";
import { RETRY, retryState, retryVerdict, retryable } from "../web/retry.js";
import { Analysis, suggest } from "../web/gomoku-analysis.js";
import { BLACK, SIZE, WHITE } from "../web/gomoku-rules.js";
import { NEAR } from "../web/xiangqi-analysis.js";

const C15 = "ABCDEFGHIJKLMNO";
const at15 = (n: string) => (15 - Number(n.slice(1))) * SIZE + C15.indexOf(n[0]);
// 你执黑：第 7 手 C3 没去挡她的活三（G10 H10 I10）
const GOMOKU = ["H8", "G10", "H9", "H10", "L4", "I10", "C3", "J10"].map(at15);
const fakeClock = (step = 1.4) => {
  let t = 0;
  return () => (t += step);
};
const cellsOf = (moves: number[], k: number) => {
  const c = new Int8Array(SIZE * SIZE);
  moves.slice(0, k).forEach((m, j) => (c[m] = j % 2 ? WHITE : BLACK));
  return c;
};

describe("出不出", () => {
  it("只出你的大错；她的、好棋、象棋开局库里的着不出", () => {
    expect(retryable({ kind: "bad" })).toBe(true);
    expect(retryable({ kind: "bad", by: "her" })).toBe(false);
    expect(retryable({ kind: "good" })).toBe(false);
    expect(retryable({ kind: "near" })).toBe(false);
    expect(retryable({ kind: "bad", book: true })).toBe(false);
  });
});

describe("找没找对（线和复盘「该下的」同一条）", () => {
  it("线是推荐点 / 推荐着那条：五子棋 10 点、象棋 NEAR", () => {
    expect(RETRY.near.gomoku).toBe(10);
    expect(RETRY.near.xiangqi).toBe(NEAR);
  });
  it("象棋：在候选里，和最好的差不到线算对、到线不算", () => {
    const before = { score: 120, mate: 0, best: [{ move: 1, score: 120 }, { move: 2, score: 120 - NEAR + 1 }, { move: 3, score: 120 - NEAR }] };
    expect(retryVerdict({ game: "xiangqi", before, move: 1 })).toEqual({ found: true, loss: 0 });
    expect(retryVerdict({ game: "xiangqi", before, move: 2 }).found).toBe(true);
    expect(retryVerdict({ game: "xiangqi", before, move: 3 })).toEqual({ found: false, loss: NEAR });
  });
  it("不在候选里：要先算走了以后那个局面（found null），给了就按它的分判", () => {
    const before = { score: 50, mate: 0, best: [{ move: 1, score: 50 }] };
    expect(retryVerdict({ game: "xiangqi", before, move: 9 })).toEqual({ found: null, loss: null });
    expect(retryVerdict({ game: "xiangqi", before, move: 9, after: { score: -20, mate: 0 } })).toEqual({ found: true, loss: 30 });
    expect(retryVerdict({ game: "xiangqi", before, move: 9, after: { score: 400, mate: 0 } })).toEqual({ found: false, loss: 450 });
  });
  it("象棋：本来有杀、这一手还有杀算对；放掉了照「赢定了」算", () => {
    const before = { score: 30000, mate: 3, best: [{ move: 1, score: 30000 }] };
    expect(retryVerdict({ game: "xiangqi", before, move: 5, after: { score: -30000, mate: -2 } }).found).toBe(true);
    expect(retryVerdict({ game: "xiangqi", before, move: 5, after: { score: 100, mate: 0 } }).found).toBe(false);
  });
  it("直接赢了（连五、将死）算对；再下原来那一手不算（也不算一次）", () => {
    expect(retryVerdict({ game: "gomoku", before: null, move: 4, win: true })).toEqual({ found: true, loss: 0 });
    expect(retryVerdict({ game: "gomoku", before: { score: 0, ranked: [] }, move: 4, original: 4 })).toMatchObject({ found: false, same: true });
  });
  it("没有走之前的分析：判不了（等它算完）", () => {
    expect(retryVerdict({ game: "gomoku", before: null, move: 4 }).found).toBe(null);
    expect(retryVerdict({ game: "xiangqi", before: null, move: 4 }).found).toBe(null);
  });
});

describe("试几次", () => {
  it("找对了就停；两次没找对摆正解；不到两次接着想", () => {
    expect(RETRY.tries).toBe(2);
    expect(retryState([])).toBe("ask");
    expect(retryState([{ found: false }])).toBe("ask");
    expect(retryState([{ found: false }, { found: true }])).toBe("found");
    expect(retryState([{ found: true }])).toBe("found");
    expect(retryState([{ found: false }, { found: false }])).toBe("missed");
  });
});

describe("五子棋：真的分析（假的钟）", () => {
  const k = 7;
  const before = new Analysis(cellsOf(GOMOKU, k - 1), BLACK, { now: fakeClock() }).run();
  const judge = (cell: number) => {
    const v = retryVerdict({ game: "gomoku", before, move: cell, original: GOMOKU[k - 1] });
    if (v.found !== null) return v;
    const after = cellsOf(GOMOKU, k - 1);
    after[cell] = BLACK;
    return retryVerdict({ game: "gomoku", before, move: cell, original: GOMOKU[k - 1], after: new Analysis(after, WHITE, { now: fakeClock() }).run() });
  };
  it("挡活三（F10 / J10）算对，和复盘摆的「该下的」一致", () => {
    const shown = suggest(cellsOf(GOMOKU, k - 1), before, BLACK, 3, 10).map((s) => s.cell);
    for (const n of ["F10", "J10"]) {
      expect(judge(at15(n)).found).toBe(true);
      expect(shown).toContain(at15(n));
    }
  });
  it("不挡（H7、E4）不算对，差到大错那一档", () => {
    for (const n of ["H7", "E4"]) {
      const v = judge(at15(n));
      expect(v.found).toBe(false);
      expect(v.loss).toBeGreaterThanOrEqual(25);
    }
  });
});
