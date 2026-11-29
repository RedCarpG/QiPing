// 她解说的时机（src/talk-pace.ts）：只留最新的一句、过时的撤掉、下得快少说。时间都是给定的数（不用真时钟）。
import { describe, expect, it } from "vitest";
import { TALK_PACE, begin, dropStale, dropTalk, emptyPace, finish, noteYourMove, planMoment, playingFast, type TalkMark } from "../src/talk-pace.js";

const mark = (turn: number, o: Partial<TalkMark> = {}) => {
  const m = { turn, kind: "moment" as const, weight: "normal" as const, cancelled: 0, cancel() {}, ...o };
  m.cancel = () => void m.cancelled++;
  return m;
};

describe("只留最新的一句", () => {
  it("新的一句顶掉还没说完的旧的；说完了的清掉，不再撤", () => {
    const p = emptyPace();
    const a = mark(3);
    begin(p, a);
    const b = mark(5);
    begin(p, b);
    expect(a.cancelled).toBe(1);
    expect(p.pending).toBe(b);
    finish(p, a); // 旧的 done 晚到：不清掉新的
    expect(p.pending).toBe(b);
    finish(p, b);
    expect(p.pending).toBeNull();
    dropTalk(p);
    expect(b.cancelled).toBe(0);
  });
});

describe("过时的撤掉", () => {
  it("关键时刻：隔着她回的一手还算，再过一手就撤；开局能多等两手", () => {
    const p = emptyPace();
    const m = mark(9);
    begin(p, m);
    expect(dropStale(p, 10)).toBe(false);
    expect(dropStale(p, 11)).toBe(true);
    expect(m.cancelled).toBe(1);
    expect(p.pending).toBeNull();
    const o = mark(0, { kind: "opening" });
    begin(p, o);
    expect(dropStale(p, TALK_PACE.stale.opening - 1)).toBe(false);
    expect(dropStale(p, TALK_PACE.stale.opening)).toBe(true);
  });

  it("分析回来晚了（说的那一手已经过去两手）：不说", () => {
    expect(planMoment(emptyPace(), { weight: "must", turn: 9 }, 11)).toBe("skip");
    expect(planMoment(emptyPace(), { weight: "must", turn: 9 }, 10)).toBe("model");
  });
});

describe("下得快少说", () => {
  const at = (...gaps: number[]) => {
    const p = emptyPace();
    let t = 1_000_000;
    noteYourMove(p, t);
    for (const g of gaps) noteYourMove(p, (t += g));
    return p;
  };

  it("最近两次都不到 4 秒才算快；一次快的不算；不到 0.3 秒的是页面补局面，不算", () => {
    expect(playingFast(at(2000, 2500))).toBe(true);
    expect(playingFast(at(9000, 2500))).toBe(false);
    expect(playingFast(at(2500))).toBe(false);
    expect(playingFast(at(2000, 4000))).toBe(false);
    expect(playingFast(at(0, 0))).toBe(false);
    expect(playingFast(at(9000, 2000, 2000))).toBe(true);
    // 只记最近几手
    expect(at(1, 2, 3, 4, 5, 6).yours).toHaveLength(TALK_PACE.fast.run + 1);
  });

  it("快的时候：要紧的直接说台词，不要紧的不说", () => {
    const p = at(2000, 2000);
    expect(planMoment(p, { weight: "must", turn: 9 }, 9)).toBe("line");
    expect(planMoment(p, { weight: "normal", turn: 9 }, 9)).toBe("skip");
  });
});

describe("要紧的不让不要紧的顶掉", () => {
  it("must 还在路上：新来的 normal 不说；新来的 must 照叫（顶掉旧的）", () => {
    const p = emptyPace();
    begin(p, mark(9, { weight: "must" }));
    expect(planMoment(p, { weight: "normal", turn: 10 }, 10)).toBe("skip");
    expect(planMoment(p, { weight: "must", turn: 10 }, 10)).toBe("model");
    // 旧的 must 已经过时了：normal 照叫
    expect(planMoment(p, { weight: "normal", turn: 11 }, 11)).toBe("model");
  });
});
