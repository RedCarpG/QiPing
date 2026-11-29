// 关键时刻和轻重（docs/minigames-ai.md §3.3）：按局面查表；同一手只挑优先级最高的一条；must 别连着来。
import { describe, expect, it } from "vitest";
import { THRESHOLDS, freshMoments, judge, mustDone } from "../src/moments.js";
import type { Ply } from "../src/plies.js";

const ply = (o: Partial<Ply>): Ply => ({ turn: 9, cell: 110, by: "you", before: 0, score: 0, diff: 0, best: [], next: [], label: "build", threats: [], threes: [], ...o });

describe("哪一种时刻", () => {
  it("你大错：差 ≥ 35，或者下了以后她找到必胜（之前没有）——must、台词 you-blunder", () => {
    expect(judge(ply({ diff: 136, before: 36, score: -100 }), [], freshMoments())).toEqual({ id: "you-blunder", weight: "must", line: "you-blunder" });
    expect(judge(ply({ diff: 34, before: -40, score: -74 }), [], freshMoments())).toBeNull();
    expect(judge(ply({ diff: 10, before: -90, score: -100 }), [], freshMoments())?.id).toBe("you-blunder");
  });

  it("她快输、快赢：只说第一次", () => {
    const s = freshMoments();
    expect(judge(ply({ by: "her", diff: null, turn: 10, score: 85 }), [], s)?.id).toBe("her-losing");
    expect(judge(ply({ by: "her", diff: null, turn: 14, score: 90 }), [], s)).toBeNull();
    const t = freshMoments();
    expect(judge(ply({ by: "her", diff: null, turn: 10, score: -20, note: "win" }), [], t)).toMatchObject({ id: "her-winning", weight: "must", line: "winning" });
    expect(judge(ply({ by: "her", diff: null, turn: 12, score: -100, note: "win" }), [], t)).toBeNull();
  });

  it("大错和她快赢在同一手：大错优先", () => {
    expect(judge(ply({ diff: 136, before: 36, score: -100 }), [], freshMoments())?.id).toBe("you-blunder");
  });

  it("好棋：差 ≤ 3 且涨了 ≥ 25 或者成了活四 / 四三 / 双活三——normal、台词 good；前 4 手不算", () => {
    expect(judge(ply({ diff: 2, before: 10, score: 40 }), [], freshMoments())).toEqual({ id: "you-good", weight: "normal", line: "good" });
    expect(judge(ply({ diff: 0, label: "four-three", before: 30, score: 35 }), [], freshMoments())?.id).toBe("you-good");
    expect(judge(ply({ diff: 5, before: 10, score: 40 }), [], freshMoments())).toBeNull();
    expect(judge(ply({ turn: THRESHOLDS.quietTurns, diff: 0, before: 0, score: 40 }), [], freshMoments())).toBeNull();
  });

  it("局势突变：一个来回变了 ≥ 30（她那一手看），没有台词", () => {
    const plies = [] as Ply[];
    plies[7] = ply({ turn: 8, by: "her", diff: null, score: 10 });
    expect(judge(ply({ turn: 10, by: "her", diff: null, score: -25 }), plies, freshMoments())).toEqual({ id: "swing", weight: "normal" });
    expect(judge(ply({ turn: 10, by: "her", diff: null, score: -15 }), plies, freshMoments())).toBeNull();
  });
});

describe("must 别连着来", () => {
  it("上一句 must 没说完、或者说完不到 2 手：新的 must 降成 normal", () => {
    const s = freshMoments();
    expect(judge(ply({ turn: 9, diff: 136, before: 36, score: -100 }), [], s)?.weight).toBe("must");
    // 第 10 手她快赢（上一句还在说）
    expect(judge(ply({ turn: 10, by: "her", diff: null, score: -100, note: "win" }), [], s)?.weight).toBe("normal");
    mustDone(s, 9);
    expect(judge(ply({ turn: 10, diff: 50, before: 0, score: -50 }), [], s)?.weight).toBe("normal");
    expect(judge(ply({ turn: 11, diff: 50, before: 0, score: -50 }), [], s)?.weight).toBe("must");
  });
});
