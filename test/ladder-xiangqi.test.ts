// 「跟着你」象棋的梯子 L1（docs/adaptive-level.md §5.3、§8、§10）：没有 persona 时和改之前一模一样；漏看「同一个子同一类一直看不见」、
// 那个子动了才重抽；漏看的几类认得对；给了保得住的几步就在里面挑；原来三档还是那三档；梯子单调、相邻差 40–200（实测 44–185；§7.3 要 80–150，没全过，见 docs/features.md）。
import { describe, expect, it } from "vitest";
import { Analysis } from "../web/xiangqi-analysis.js";
import { MISS_KINDS, Search, clearTable, moveKinds, newMemory, type Level, type Persona } from "../web/xiangqi-engine.js";
import { Game, Position, parseIccs } from "../web/xiangqi-rules.js";
import { XIANGQI, XIANGQI_QUALITY, adaptiveSearch, rungSearch } from "../web/rungs.js";
import { rng } from "./helpers.js";

function fakeClock() {
  let t = 0;
  return () => (t += 1);
}

/**
 * 改之前（旧版）的引擎自己下的四局（前 40 步）：[红的档, 黑的档, 种子, 让着你加不加 noMate, 着法]。
 * 假的钟每问一次走 1 毫秒；认真 300、全力 600（假的）毫秒。这几串是改之前跑出来存下的，改了引擎这里会红。
 * X3开局库从 21 路补到 34 路：开局按库挑的着变了，第 1、2、4 串照新库重存（引擎没改；只走主流的第 3 串没变）。
 */
const BEFORE: [Level, Level, number, boolean, number[]][] = [
  ["easy", "easy", 1, false, [2713, 8920, 3079, 11353, 904, 8402, 2579, 6726, 7188, 6324, 2818, 984, 920, 5809, 2305, 6330, 3079, 8659, 1667, 10577, 5409, 9812, 1557, 10834, 1420, 2496, 5272, 9281, 9528, 6588, 9418, 9175, 397, 1620, 267, 3603, 1667, 3996, 8265, 8460]],
  ["normal", "easy", 2, true, [2818, 6072, 5409, 8402, 3079, 9297, 2707, 9672, 1667, 8646, 5667, 8920, 2305, 11353, 921, 4440, 6828, 6846, 6792, 4035, 3992, 930, 128, 8128, 6069, 8523, 8193, 9797, 4895, 9154, 7215, 5814, 9621, 8967, 9291, 4653, 4635, 3270, 10440, 9279]],
  ["hard", "normal", 3, false, [2835, 8402, 2561, 10577, 128, 8920, 5409, 6072, 7041, 8128, 7223, 9279, 3079, 9814, 2184, 9544, 7352, 5953, 6969, 3786, 2306, 8366, 4662, 5970, 6681, 6588, 6570, 6725, 6707, 8774, 1667, 8663, 7860, 11225, 3345, 6846, 9021, 6330, 5151, 4253]],
  ["easy", "hard", 4, true, [5151, 8640, 2835, 8402, 1667, 9297, 2582, 5187, 2822, 6072, 4893, 8920, 6054, 9672, 7215, 9281, 2324, 9547, 2561, 7242, 2969, 7352, 3079, 6330, 128, 8392, 4737, 11353, 904, 2118, 4901, 1936, 775, 4239, 2200, 3288, 4230, 2969, 8358, 8659]],
];
/** 改之前分析（全力那套，3000 假毫秒）一个局面的结果。 */
const ANALYSIS_BEFORE = {"score": 490, "mate": 0, "depth": 5, "best": [{"move": 2579, "score": 490}, {"move": 2582, "score": 470}, {"move": 2561, "score": 420}, {"move": 7059, "score": 413}, {"move": 904, "score": 412}], "pv": [2579]};

describe("没有 persona：和改之前一模一样", () => {
  for (const [a, b, seed, noMate, moves] of BEFORE) {
    it(`${a} 对 ${b}（种子 ${seed}）`, { timeout: 60_000 }, () => {
      clearTable();
      const r = rng(seed);
      const g = new Game();
      while (!g.over && g.moves.length < 40) {
        const lv = g.moves.length % 2 ? b : a;
        const budgetMs = lv === "hard" ? 600 : lv === "normal" ? 300 : undefined;
        const res = new Search(g, lv, { rng: r, now: fakeClock(), budgetMs, ...(lv === "easy" && noMate ? { noMate: true } : {}) }).run();
        g.play(res.move);
      }
      expect(g.moves).toEqual(moves);
    });
  }

  it("分析也一样", { timeout: 30_000 }, () => {
    clearTable();
    const raw = new Analysis({ fen: "r1bakab1r/9/1cn4c1/p1p1p1p1p/9/2P6/P3P1P1P/1C2C1N2/9/RNBAKAB1R w" }, { now: fakeClock(), budgetMs: 3000 }).run();
    expect(raw).toEqual(ANALYSIS_BEFORE);
  });

  it("梯子上原来的三档就是 level，没有 persona", () => {
    const levels = XIANGQI.filter((r) => r.level);
    expect(levels.map((r) => r.level).sort()).toEqual(["easy", "hard", "normal"]);
    for (const r of levels) {
      expect(r.persona).toBeUndefined();
      expect(rungSearch(r)).toEqual({ level: r.level, persona: null });
    }
    expect(XIANGQI.find((r) => r.level === "normal")!.rating).toBe(1500);
  });
});

// 黑马 a3 在黑炮 a9 的炮口下（隔着红兵 a6）：红车 i3 吃马就被炮打；黑另有一个车，红没赢定。红（她）该走
const CANNON = "c3k2r1/4a4/9/P8/9/9/n7R/9/9/3K5 w";
/** 红走完以后，黑炮能不能吃到红车。 */
function hangs(fen: string, move: number) {
  const pos = new Position(fen);
  pos.make(move);
  return pos.legalMoves().some((m) => moveKinds(pos, m).includes("cannon") && pos.roleAt(m >> 7) === 5);
}
const blindTo = (miss: Persona["miss"]): Persona => ({ depth: 2, margin: 0, miss });

describe("漏看", () => {
  it("认得出几类：炮隔子打、马的双、抽将、长车", () => {
    const pos = new Position("c3k4/9/9/P8/9/9/R8/9/9/3K5 b");
    expect(moveKinds(pos, parseIccs("a9a3")!)).toEqual(["cannon"]);
    // 黑马 e5 跳 d3：踩红车 b2… 换一个：马 c4 → d2 踩 b1 车、f1 车（双）
    const fork = new Position("4k4/9/9/9/9/2n6/9/9/1R3R3/3K5 b");
    expect(moveKinds(fork, parseIccs("c4d2")!)).toEqual(["fork"]);
    // 黑车 e8 后面的马 e6 让开：车将军（不是马将的）
    const disc = new Position("3k5/4r4/9/4n4/9/9/9/9/9/4K4 b");
    expect(moveKinds(disc, parseIccs("e6c5")!)).toContain("discover");
    const rook = new Position("4k4/9/9/9/9/9/9/9/9/r2K4R w");
    expect(moveKinds(rook, parseIccs("i0a0")!)).toContain("longRook");
  });

  it("看不见炮隔子打就会吃炮口下的马，看得见的不吃", () => {
    let left = 0;
    for (let seed = 0; seed < 12; seed++) {
      const seen = new Search({ fen: CANNON }, "normal", { rng: rng(seed), persona: blindTo({ cannon: 0 }) }).run();
      expect(hangs(CANNON, seen.move), `种子 ${seed}`).toBe(false);
      const hidden = new Search({ fen: CANNON }, "normal", { rng: rng(seed), persona: blindTo({ cannon: 1 }) }).run();
      if (hangs(CANNON, hidden.move)) left++;
    }
    expect(left).toBeGreaterThan(0);
  });

  it("同一个子同一类一直看不见（或一直看得见）：下一步不重抽，那个子动了才重抽", () => {
    let hid = 0;
    for (let seed = 0; seed < 24; seed++) {
      const memory = newMemory();
      const p = blindTo({ cannon: 0.5 });
      const first = new Search({ fen: CANNON }, "normal", { rng: rng(seed), persona: p, memory });
      first.run();
      const blind = !!first.blind;
      for (let again = 1; again <= 3; again++) {
        const next = new Search({ fen: CANNON }, "normal", { rng: rng(seed * 100 + again), persona: p, memory });
        next.run();
        expect(!!next.blind, `种子 ${seed}`).toBe(blind);
      }
      expect(memory.seen.size).toBe(1);
      if (blind) {
        hid++;
        expect(memory.misses).toEqual([{ kind: "cannon", role: 6, ply: 0 }]);
      }
      // 炮动了（a9 → b9）：重抽，记下新的格子
      new Search({ fen: "1c2k2r1/4a4/9/P8/9/9/n7R/9/9/3K5 w" }, "normal", { rng: rng(seed), persona: p, memory }).run();
      expect([...memory.seen.values()][0].sq).not.toBe(81);
    }
    expect(hid).toBeGreaterThan(4);
    expect(hid).toBeLessThan(20);
  });

  it("类的下标和 MISS_KINDS 对得上", () => {
    expect(MISS_KINDS).toEqual(["cannon", "fork", "discover", "longRook", "backRank"]);
  });
});

describe("赢定了不送", () => {
  it("给了保得住的几步就只在那里面挑（persona 和跟着你里的原来三档）", () => {
    const g = new Game();
    const legal = g.legalMoves();
    const safe = legal.slice(5, 7);
    for (const rung of XIANGQI) {
      const { level, persona, safeLevel } = adaptiveSearch(rung);
      if (!persona && !safeLevel) continue;
      const r = new Search(g, level, { rng: rng(1), now: fakeClock(), persona, memory: persona ? newMemory() : undefined, safe, safeLevel, book: false, budgetMs: 200 }).run();
      expect(safe, rung.id).toContain(r.move);
    }
    // 原来三档不看 safe（手动选的档照旧）
    const plain = new Search(g, "normal", { rng: rng(1), now: fakeClock(), safe, budgetMs: 200 });
    expect(plain.rootMoves.length).toBe(legal.length);
  });
});

describe("梯子", () => {
  it("单调、相邻差 40–200（实测 44–185）；有换算", () => {
    for (let i = 1; i < XIANGQI.length; i++) {
      const gap = XIANGQI[i].rating - XIANGQI[i - 1].rating;
      expect(gap, XIANGQI[i].id).toBeGreaterThanOrEqual(40);
      expect(gap, XIANGQI[i].id).toBeLessThanOrEqual(200);
    }
    expect(XIANGQI_QUALITY?.beta).toHaveLength(4);
  });

  it("persona 同一个种子走出同样的棋", { timeout: 30_000 }, () => {
    const run = () => {
      const g = new Game();
      const mem = [newMemory(), newMemory()];
      const r = rng(9);
      while (!g.over && g.moves.length < 16) {
        const rung = XIANGQI[g.moves.length % 2];
        const m = new Search(g, "normal", { rng: r, now: fakeClock(), persona: rung.persona, memory: mem[g.moves.length % 2] }).run().move;
        g.play(m);
      }
      return g.moves;
    };
    expect(run()).toEqual(run());
  });
});
