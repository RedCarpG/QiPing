// 象棋 X2 的分析：准的那几样（SEE、叫杀、抽将、捉双、空头炮、杀形、标签）按例图；局势分、损失和档、拦不拦按造好的 raw；
// 引擎：分析模式下根上留余地的候选都算准、「让着你」不走杀棋。
import { describe, expect, it } from "vitest";
import { Analysis, buildPly, grade, shouldIntercept, toPct, type Raw } from "../web/xiangqi-analysis.js";
import { MATE, Search, clearTable } from "../web/xiangqi-engine.js";
import { BLACK, Game, Position, RED, parseIccs } from "../web/xiangqi-rules.js";
import { bestCapture, describeMove, discoverGain, emptyCannon, mateInOne, mateShape, mateThreat, newChases, see, threatsOf } from "../web/xiangqi-tactics.js";
import { rng } from "./helpers.js";

const m = parseIccs;
const sq = (t: string) => t.charCodeAt(0) - 97 + Number(t[1]) * 9;
function fakeClock() {
  let t = 0;
  return () => (t += 1);
}

describe("准的那几样（xiangqi-tactics.js）", () => {
  it("SEE：车吃有根的马亏、吃没根的赚；炮隔一个子打", () => {
    // 红车 e1 吃黑马 e6（黑车 e9 保着）：900 换 400
    const pos = new Position("3kr4/9/9/4n4/9/9/9/9/4R4/5K3 w - - 0 1");
    expect(see(pos, m("e1e6"))).toBe(400 - 900);
    // 没根的马：净赚 400
    const free = new Position("3k5/9/9/4n4/9/9/9/9/4R4/4K4 w - - 0 1");
    expect(see(free, m("e1e6"))).toBe(400);
    expect(bestCapture(free)).toEqual({ gain: 400, move: m("e1e6") });
  });

  it("一步杀、叫杀：轮到的一方空走一步对方就能一步将死", () => {
    // 黑将 e9，红车 a8、红车 b7：红走车 b7-b9 就是杀（a8 车管住第 8 横线）
    const pos = new Position("4k4/R8/1R7/9/9/9/9/9/9/3K5 w - - 0 1");
    // 走了以后黑一步都走不了（将死、困毙都算输）
    const kill = mateInOne(pos);
    const after = pos.copy();
    after.make(kill);
    expect(after.legalMoves()).toEqual([]);
    // 轮到黑走：黑空走一步红就能杀 → 红在叫杀
    const black = new Position("4k4/R8/1R7/9/9/9/9/9/9/3K5 b - - 0 1");
    expect(mateThreat(black)).toBeGreaterThanOrEqual(0);
    // 没有叫杀的局面
    expect(mateThreat(new Game().pos)).toBe(-1);
  });

  it("抽将：马让开、车照将，黑怎么解都丢马", () => {
    const pos = new Position("4k4/7n1/9/9/4N4/9/9/9/4R4/3K5 w - - 0 1");
    expect(discoverGain(pos, m("e5g6"))).toEqual({ gain: 400, target: sq("h8") });
    // 不将军的一步不算抽将
    expect(discoverGain(pos, m("d0d1"))).toBeNull();
    expect(describeMove(pos, m("e5g6")).labels).toEqual(expect.arrayContaining(["check", "discover"]));
  });

  it("捉双：马一步踩两个车；空头炮：炮在对方将的纵线上、中间没子", () => {
    // 马 d2 跳到 e4：同时踩 c5、g5 两个没根的车
    const f3 = new Position("3k5/9/9/9/2r3r2/9/9/3N5/9/4K4 w - - 0 1");
    expect(newChases(f3, m("d2e4")).sort()).toEqual([sq("c5"), sq("g5")].sort());
    expect(describeMove(f3, m("d2e4")).labels).toContain("fork");
    const cannon = new Position("4k4/9/9/9/9/9/9/4C4/9/3K5 b - - 0 1");
    expect(emptyCannon(cannon, RED)).toBe(sq("e2"));
    expect(emptyCannon(cannon, BLACK)).toBe(-1);
    // 空头炮不是将军（炮要隔一个子才打得着），威胁里写成空头炮
    expect(threatsOf(cannon).find((t) => t.kind === "emptyCannon")).toMatchObject({ by: RED, at: [sq("e2"), sq("e9")] });
  });

  it("杀形：马后炮、重炮", () => {
    // 红马 e7 当炮架、炮平到中路：黑将 e9 怎么都跑不了
    const pos = new Position("4k4/9/4N4/9/C8/9/9/9/9/3K5 w - - 0 1");
    const d = describeMove(pos, m("a5e5"));
    expect(d.labels[0]).toBe("mate");
    expect(d.shape).toBe("knightCannon");
    const after = pos.copy();
    after.make(m("a5e5"));
    expect(mateShape(after)).toBe("knightCannon");
    // 两个炮叠着、将被自己的士塞住
    const two = new Position("3aka3/9/9/9/9/9/4C4/9/9/C2K5 w - - 0 1");
    const d2 = describeMove(two, m("a0e0"));
    expect(d2.labels[0]).toBe("mate");
    expect(d2.shape).toBe("doubleCannon");
  });

  it("标签：吃子、兑子、过河、出车、跳马、架中炮", () => {
    const g = new Game();
    expect(describeMove(g.pos, m("h2e2")).labels).toContain("center");
    expect(describeMove(g.pos, m("h0g2")).labels).toContain("knightOut");
    expect(describeMove(g.pos, m("a0a1")).labels).toContain("rookOut");
    const cross = new Position("4k4/9/9/9/9/4P4/9/9/9/4K4 w - - 0 1");
    expect(describeMove(cross, m("e4e5")).labels).toContain("cross");
    // 车换车
    const trade = new Position("4k4/9/9/4r4/9/9/9/9/4R4/3K5 w - - 0 1");
    expect(describeMove(trade, m("e1e6")).labels).toContain("capture");
  });
});

describe("一步的分析（xiangqi-analysis.js）", () => {
  const start = () => new Game().pos;
  const raw = (score: number, best: [string, number][], mate = 0): Raw => ({ score, mate, depth: 7, best: best.map(([t, s]) => ({ move: m(t), score: s })) });

  it("局势分：100 × tanh(分 / 400)，杀是 ±100", () => {
    expect(toPct(0)).toBe(0);
    expect(toPct(400)).toBe(76);
    expect(toPct(900)).toBe(98);
    expect(toPct(-200)).toBe(-46);
    expect(toPct(10, 3)).toBe(100);
    expect(toPct(MATE - 5)).toBe(100);
    expect(toPct(5000)).toBe(99);
  });

  it("损失和档：根上的分差；不在候选里用走了以后那个局面的分", () => {
    expect(grade(59)).toBe("ok");
    expect(grade(60)).toBe("slack");
    expect(grade(250)).toBe("blunder");
    const before = raw(30, [
      ["h2e2", 30],
      ["b2e2", 20],
      ["h0g2", -40],
    ]);
    // 第 3 推荐：差 70 → 亏了
    const p = buildPly({ pos: start(), move: m("h0g2"), by: "you", turn: 1, before, after: raw(40, []), you: RED });
    expect(p).toMatchObject({ loss: 70, grade: "slack", before: 7, by: "you" });
    // 不在候选里：用走了以后的分（对方看 +300 → 走的一方 −300），差 330 → 大错，拦
    const q = buildPly({ pos: start(), move: m("a3a4"), by: "you", turn: 1, before, after: raw(300, []), you: RED });
    expect(q).toMatchObject({ loss: 330, grade: "blunder", why: "loss" });
    expect(q.score).toBe(-toPct(300));
    expect(shouldIntercept(q)).toBe(true);
    // 推荐：差 60 以内的前 3 个，带标签
    expect(q.best.map((b) => b.move)).toEqual([m("h2e2"), m("b2e2")]);
    expect(q.best[0].labels).toContain("center");
  });

  it("让她有了杀、错过自己的杀：都是大错；她走的一步也算分析，局势分从主人看", () => {
    const before = raw(10, [["h2e2", 10]]);
    const allow = buildPly({ pos: start(), move: m("h2e2"), by: "you", turn: 1, before, after: raw(MATE - 9, [["h7e7", MATE - 9]], 5), you: RED });
    expect(allow).toMatchObject({ grade: "blunder", why: "allowMate", mate: -5, score: -100 });
    expect(shouldIntercept(allow)).toBe(true);
    const missed = buildPly({ pos: start(), move: m("a3a4"), by: "you", turn: 1, before: raw(MATE - 5, [["h2e2", MATE - 5]], 3), after: raw(0, []), you: RED });
    expect(missed).toMatchObject({ grade: "blunder", why: "missedMate", mateBefore: 3 });
    // 她执红走的一步：局势分翻过来
    const hers = buildPly({ pos: start(), move: m("h2e2"), by: "her", turn: 1, before: raw(200, [["h2e2", 200]]), after: raw(-200, []), you: BLACK });
    expect(hers).toMatchObject({ before: -toPct(200), score: -toPct(200), loss: 0, grade: "ok" });
  });

  it("分析：根上留余地的候选都算准；搜到一步杀", () => {
    clearTable();
    const raw1 = new Analysis({ fen: "4k4/R8/1R7/9/9/9/9/9/9/3K5 w - - 0 1" }, { now: fakeClock(), budgetMs: 4000, maxDepth: 3 }).run();
    expect(raw1.mate).toBe(1);
    expect(toPct(raw1.score, raw1.mate)).toBe(100);
    clearTable();
    const r = new Analysis(new Game(), { now: fakeClock(), budgetMs: 1e9, maxDepth: 3 }).run();
    expect(r.best.length).toBeGreaterThanOrEqual(3);
    expect(r.best.every((e, k) => k === 0 || e.score <= r.best[k - 1].score)).toBe(true);
  });
});

describe("让着你不走杀棋（X2，补上 X1 缺的）", () => {
  it("有一步杀时：认真走杀；让着你（noMate）挑别的不太差的；允许了（你连着两步大错）才杀", () => {
    const fen = "4k4/R8/1R7/9/9/9/9/9/9/3K5 w - - 0 1";
    clearTable();
    const killer = new Search({ fen }, "normal", { now: fakeClock(), rng: rng(1), maxDepth: 3 }).run();
    expect(killer.mate).toBe(1);
    const kills = new Set(new Position(fen).legalMoves().filter((x) => {
      const p = new Position(fen);
      p.make(x);
      return p.legalMoves().length === 0;
    }));
    expect(kills.has(killer.move)).toBe(true);
    const picks = new Set<number>();
    for (let seed = 1; seed <= 6; seed++) {
      clearTable();
      const r = new Search({ fen }, "easy", { now: fakeClock(), rng: rng(seed), maxDepth: 3, noMate: true }).run();
      picks.add(r.move);
      const after = new Position(fen);
      after.make(r.move);
      expect(after.legalMoves().length).toBeGreaterThan(0);
    }
    expect([...picks].some((x) => kills.has(x))).toBe(false);
    clearTable();
    const mates = new Search({ fen }, "easy", { now: fakeClock(), rng: rng(3), maxDepth: 3 }).run();
    expect(Math.abs(mates.score)).toBeGreaterThan(MATE - 200);
  });
});
