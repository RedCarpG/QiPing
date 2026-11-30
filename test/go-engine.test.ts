import { describe, expect, it } from "vitest";
import { DeadStones, Search, deadGroupOf, decide, makeRng, randomPlayer, simplePlayer } from "../web/go-engine.js";
import { PAT3, code } from "../web/go-patterns.js";
import { BLACK, Game, WHITE, coordName } from "../web/go-rules.js";
import { bensonAlive, ladderAttack, ladderCaptured } from "../web/go-tactics.js";
import { at, gameFrom } from "./go-helpers.js";

function search(g: Game, sims: number, seed = 1) {
  const s = new Search(g, { sims, rng: makeRng(seed) });
  while (!s.step(1000)) {}
  return s.best!;
}

describe("战术：征子", () => {
  // 白 E5 两口气（E4、F5）：黑从下面 E4 叫吃，白往 F5 长，一路征向右上；从 F5 叫吃，征向左下
  const LADDER = [".........", ".........", ".........", "....x....", "...xo....", ".....x...", ".........", ".........", "........."];
  const put = (rows: string[], name: string, ch: string) => {
    const g = gameFrom(rows);
    const c = at(g, name);
    const y = Math.floor(c / 9);
    const x = c % 9;
    return rows.map((r, k) => (k === y ? r.slice(0, x) + ch + r.slice(x + 1) : r));
  };
  const captured = (rows: string[]) => {
    const g = gameFrom(rows, { turn: WHITE });
    return ladderCaptured(g.board, g.board.head[g.board.pt(at(g, "E5"))]);
  };
  it("空棋盘上两头都征得到", () => {
    expect(captured(put(LADDER, "E4", "x"))).toBe(true);
    expect(captured(put(LADDER, "F5", "x"))).toBe(true);
  });
  it("右上有白子（引征）：往右上征不成，往左下照样征", () => {
    const rows = put(LADDER, "G7", "o");
    expect(captured(put(rows, "E4", "x"))).toBe(false);
    expect(captured(put(rows, "F5", "x"))).toBe(true);
  });
  it("两头都有引征：征不到", () => {
    const rows = put(put(LADDER, "G7", "o"), "C3", "o");
    const g = gameFrom(rows);
    expect(ladderAttack(g.board, g.board.pt(at(g, "E5")))).toBe(0);
    const h = gameFrom(LADDER);
    expect(ladderAttack(h.board, h.board.pt(at(h, "E5")))).not.toBe(0);
  });
});

describe("战术：Benson 无条件活", () => {
  it("角上两个真眼的黑棋活；一个眼的不活", () => {
    const two = gameFrom(["x.x.xo...", "xxxxxo...", "ooooo....", ".........", ".........", ".........", ".........", ".........", "........."]);
    const b = two.board;
    expect(bensonAlive(b, BLACK).has(b.head[b.pt(at(two, "A9"))])).toBe(true);
    const one = gameFrom(["x..xo....", "xxxxo....", "oooo.....", ".........", ".........", ".........", ".........", ".........", "........."]);
    const c = one.board;
    expect(bensonAlive(c, BLACK).size).toBe(0);
  });
});

describe("3×3 模式", () => {
  it("扳的形认得出来，空旷的地方不算", () => {
    // 黑 D5、白 E5，黑扳 E4？用 XO. / ... 的形：上一行 X O，下面空
    const g = gameFrom([".........", ".........", ".........", "...xo....", ".........", ".........", ".........", ".........", "........."]);
    const b = g.board;
    expect(PAT3[code(b, b.pt(at(g, "E5")))]).toBe(1);
    expect(PAT3[code(b, b.pt(at(g, "H2")))]).toBe(0);
  });
});

describe("自带引擎", () => {
  it("能提的一大块先提", () => {
    // 白六子只剩 E4 一口气（G3 有白子接应，不提它长出去就跑了）
    const g = gameFrom([".........", ".........", "..xxx....", ".xooox...", ".xooox...", "..xx.....", "......o..", ".........", "........."]);
    expect(coordName(search(g, 1500).cell, 9)).toBe("E4");
  });
  it("自己被叫吃的一大块要逃（或者反提）", () => {
    const g = gameFrom([".........", ".........", "..ooo....", ".oxxxo...", ".oxxxo...", "..oo.o...", "...o.....", ".........", "........."], { turn: BLACK });
    // 黑六子只剩 E4 一口气：E4 长出去只有一口……这块逃不掉；引擎不该往里送（不长 E4 送更多）
    const best = search(g, 1500);
    expect(coordName(best.cell, 9)).not.toBe("E4");
  });
  it("不填自己的真眼", () => {
    const g = gameFrom(["x.x.xo...", "xxxxxo...", "ooooo....", ".........", ".........", ".........", ".........", ".........", "........."], { turn: BLACK });
    const best = search(g, 1500);
    expect(["B9", "D9"]).not.toContain(coordName(best.cell, 9));
  });
  // 9 路必杀：黑先。上面四行是白的地、第五行黑的墙，右下角白一块：杀掉它黑赢 1.5 目，让它活了白赢——这块的死活定输赢。
  const TOP = [".........", ".........", ".........", "ooooooooo", "xxxxxxxxx"];
  it("必杀一：一线直三，点中间", { timeout: 30_000 }, () => {
    // 白 F2–J2、F1 围着 G1 H1 J1 三个空点（直三）；黑点 H1，白就做不出两只眼（G1、J1 都送吃）
    const g = gameFrom([...TOP, ".........", "....xxxxx", "....xoooo", "....xo..."], { turn: BLACK });
    expect(coordName(search(g, 4000).cell, 9)).toBe("H1");
  });
  it("必杀二：弯三，点拐角", { timeout: 30_000 }, () => {
    // 白围着 G1 H1 H2 三个空点（拐了个弯），要害是挨着另外两点的 H1
    const g = gameFrom([...TOP, "....xxxxx", "....xxooo", "....xoo.o", "....xo..o"], { turn: BLACK });
    expect(coordName(search(g, 4000).cell, 9)).toBe("H1");
  });
  it("必杀三：四子只剩一口气，提掉", () => {
    const g = gameFrom([".........", ".........", "...xxxx..", "..xoooox.", "..xx.xx..", ".........", ".........", ".........", "........."], { turn: BLACK });
    expect(coordName(search(g, 1500).cell, 9)).toBe("E5");
  });
  // 切片用假的钟（每问一次走 1 毫秒）查逻辑，在哪台机器上、别的测试同时跑都一样；真的每段多久（docs/features.md：12–14 ms）用 bench/slice-timing.mjs 量
  it("切片（假的钟，19 路）：每段算到切片长度就让，不超过切片长度 + 两次读钟；次数到了就停", () => {
    const g = new Game({ size: 19 });
    let t = 0;
    const now = () => (t += 1);
    const s = new Search(g, { sims: 600, rng: makeRng(3), now });
    let longest = 0;
    let slices = 0;
    for (;;) {
      const a = t;
      const done = s.step(12);
      longest = Math.max(longest, t - a);
      slices++;
      if (done) break;
    }
    // 一段：开头读一次，每次模拟后读一次、到 12 就让，结尾再读一次记耗时
    expect(longest).toBeLessThanOrEqual(12 + 2);
    expect(slices).toBeGreaterThan(1);
    expect(s.sims).toBe(600);
    expect(s.best!.cell).toBeGreaterThanOrEqual(0);
    expect(g.whyIllegal(s.best!.cell)).toBeNull();
  });
  it("切片（假的钟，9 路）：按时间算的到预算就停，最多多出一段", () => {
    const g = new Game({ size: 9 });
    let t = 0;
    const now = () => (t += 1);
    const s = new Search(g, { ms: 120, rng: makeRng(3), now });
    const t0 = t;
    while (!s.step(12)) {}
    expect(t - t0).toBeGreaterThanOrEqual(120);
    expect(t - t0).toBeLessThanOrEqual(120 + 12 + 2);
    expect(s.best!.cell).toBeGreaterThanOrEqual(0);
    expect(g.whyIllegal(s.best!.cell)).toBeNull();
  });
  it("赢随机下、赢「只看一步」的简单规则（9 路，每手 300 次）", () => {
    const rng = makeRng(11);
    for (const [foe, name] of [
      [randomPlayer, "随机"],
      [simplePlayer, "简单规则"],
    ] as const) {
      for (const engineColor of [BLACK, WHITE]) {
        const g = new Game({ size: 9 });
        while (!g.over && g.moves.length < 243) {
          const cell = g.turn === engineColor ? decide(g, search(g, 300, Math.floor(rng() * 1e9))) : foe(g, rng);
          if (!g.play(cell)) g.play(-1);
        }
        const d = new DeadStones(g, { rng, sims: 400 });
        while (!d.step(1000)) {}
        const s = g.score(d.best!.dead);
        expect(s.winner, `${name}，引擎执${engineColor === BLACK ? "黑" : "白"}`).toBe(engineColor);
      }
    }
  }, 60_000);
});

describe("死子、停一手", () => {
  // 9 路终局：左边黑（两片地），右边白（两片地）；黑地里一颗白子 B8（死的），白地里一颗黑子 H3（死的）
  const END = ["...xo....", ".o.xo....", "...xo....", "...xo....", "xxxxooooo", "...xo....", "...xo..x.", "...xo....", "...xo...."];
  it("模拟判出两颗死子", () => {
    const g = gameFrom(END);
    const d = new DeadStones(g, { rng: makeRng(2), sims: 600 });
    while (!d.step(1000)) {}
    expect(d.best!.dead.map((c) => coordName(c, 9)).sort()).toEqual(["B8", "H3"]);
  });
  it("点一颗子：整块（连着的同色子）一起切换", () => {
    const g = gameFrom([".........", ".oo......", ".o.......", ".........", ".........", ".........", ".........", ".........", "........."]);
    expect(deadGroupOf(g, at(g, "B8")).map((c) => coordName(c, 9)).sort()).toEqual(["B7", "B8", "C8"]);
  });
  it("你停了一手、她照现在数已经赢了：她也停", () => {
    const g = gameFrom(END, { turn: BLACK });
    g.play(-1); // 黑停
    // 轮到白：白地 4 列 + 贴目，黑 4 列 —— 白赢
    const best = search(g, 800);
    expect(decide(g, best)).toBe(-1);
  });
});
