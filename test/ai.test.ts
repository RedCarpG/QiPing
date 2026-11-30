// 她的算法：形认得对；能连五一定连、对方冲四一定挡、活三要挡（认真、全力）；连续冲四能找到；
// 一步不超过 300 毫秒、切成的每一小段不卡页面（假的钟）；对下：赢随机的、赢「只看一步」的简单规则。
import { describe, expect, it } from "vitest";
import { Board, SCORE, SHAPE, Search, bestMove, isStrongMove, makesFour, pointScore, shapesAt, type Level } from "../web/gomoku-ai.js";
import { BLACK, EMPTY, SIZE, WHITE, newGame, play, type Color, type Game } from "../web/gomoku-rules.js";
import { runSliced } from "../web/think.js";
import { at, boardFrom, rng } from "./helpers.js";

const LEVELS: Level[] = ["easy", "normal", "hard"];

/** 假的钟：每问一次走 1 毫秒（约 64 个局面问一次），在哪台机器上跑结果都一样。 */
function fakeClock() {
  let t = 0;
  return () => (t += 1);
}

describe("形", () => {
  it("横着的活三、冲四、活四、连五、跳活三", () => {
    const row = (s: string) => boardFrom(["", "", "", "", "", "", "", s]);
    // 下在第 6 列（x=5）
    expect(shapesAt(row("...xx.x........"), 5, 7, BLACK)[0]).toBe(SHAPE.OPEN4);
    expect(shapesAt(row("...xx.........."), 5, 7, BLACK)[0]).toBe(SHAPE.OPEN3);
    expect(shapesAt(row("..oxx.x........"), 5, 7, BLACK)[0]).toBe(SHAPE.FOUR);
    expect(shapesAt(row(".xxxx.........."), 5, 7, BLACK)[0]).toBe(SHAPE.FIVE);
    expect(shapesAt(row("...x..x........"), 5, 7, BLACK)[0]).toBe(SHAPE.OPEN3);
    expect(shapesAt(row("..ox.x........."), 4, 7, BLACK)[0]).toBe(SHAPE.THREE);
    // 贴着边的三个是死三
    expect(shapesAt(row("xx............."), 2, 7, BLACK)[0]).toBe(SHAPE.THREE);
  });

  it("好棋：成活四、冲四活三、双活三算；一个活三不算", () => {
    // 双活三：横着 D8–F8，竖着 F10–F8
    const cells = boardFrom(["", "", "", "", "", ".....x.........", ".....x.........", "...xxx........."]);
    expect(isStrongMove(cells, at(5, 7), BLACK)).toBe(true);
    const plain = boardFrom(["", "", "", "", "", "", "", "...xxx........."]);
    expect(isStrongMove(plain, at(5, 7), BLACK)).toBe(false);
  });
});

describe("该怎么下", () => {
  it("能连五就连五（三档都是）", { timeout: 30_000 }, () => {
    // 她执白，白有四个，黑也有活三
    const cells = boardFrom(["", "", "", "", "", ".....oooo......", "", "....xxx........", "", ""]);
    for (const level of LEVELS) {
      const r = bestMove(cells, WHITE, level, { rng: rng(1), now: fakeClock() });
      expect([at(4, 5), at(9, 5)]).toContain(r.move);
    }
  });

  it("对方冲四一定挡（三档都是）", { timeout: 30_000 }, () => {
    const cells = boardFrom(["", "", "", "", "", "", "", "...oxxxx.......", ".....o.........", "......o........"]);
    for (const level of LEVELS) {
      for (let seed = 0; seed < 5; seed++) {
        const r = bestMove(cells, WHITE, level, { rng: rng(seed), now: fakeClock() });
        expect(r.move).toBe(at(8, 7));
      }
    }
  });

  it("对方的活三：认真、全力一定挡（或者自己冲四）", { timeout: 30_000 }, () => {
    const cells = boardFrom(["", "", "", "", "", "", "......o........", "....xxx........", "......o........", "", ""]);
    for (const level of ["normal", "hard"] as Level[]) {
      for (let seed = 0; seed < 3; seed++) {
        const r = bestMove(cells, WHITE, level, { rng: rng(seed), budgetMs: 60, now: fakeClock() });
        const next = Int8Array.from(cells);
        next[r.move] = WHITE;
        // 挡完以后黑在这一行成不了活四
        const b = new Board(next);
        const live4 = b.candidates(BLACK).some((c) => shapesAt(next, c.i % SIZE, Math.floor(c.i / SIZE), BLACK).includes(SHAPE.OPEN4));
        expect(live4, `${level} 走了 ${r.move}`).toBe(false);
      }
    }
  });

  it("自己能成活四就不去挡对方的活三", () => {
    const cells = boardFrom(["", "", "", "", "", ".....ooo.......", "", "....xxx........", "", ""]);
    for (const level of ["normal", "hard"] as Level[]) {
      const r = bestMove(cells, WHITE, level, { rng: rng(2), now: fakeClock() });
      expect([at(4, 5), at(8, 5)]).toContain(r.move);
      expect(r.note).toBe("win");
    }
  });

  it("全力找得到连续冲四（VCF）赢", () => {
    // 白：J 列一个死三（K 列那个）、第 6 行一个死二、J 列三个，K6 冲四逼黑挡，J6 再成双四
    const cells = boardFrom([
      "",
      "..........x....",
      "..........o....",
      "..........o....",
      "..........o....",
      "......xoo......",
      ".........o.....",
      ".........o.....",
      ".........o.....",
      ".........x.....",
    ]);
    const r = bestMove(cells, WHITE, "hard", { rng: rng(3), now: fakeClock() });
    expect(r.note).toBe("win");
    // 第一步就是冲四（逼黑挡）；认真那档只看 6 步也找得到这么短的
    expect(makesFour(cells, r.move % SIZE, Math.floor(r.move / SIZE), WHITE)).toBe(true);
    expect(pointScore(cells, r.move % SIZE, Math.floor(r.move / SIZE), WHITE)).toBeLessThan(SCORE.LIVE4);
  });

  it("空棋盘下天元", () => {
    const r = bestMove(new Int8Array(SIZE * SIZE), BLACK, "hard");
    expect(r.move).toBe(at(7, 7));
  });
});

// ── 对下 ─────────────────────────────

type Player = (g: Game, r: () => number) => number;
const randomPlayer: Player = (g, r) => {
  const c = new Board(g.cells).candidates(g.turn);
  return c[Math.floor(r() * c.length)].i;
};
/** 简单规则：只看一步，自己的分加对方的分最大的那个点。 */
const greedyPlayer: Player = (g, r) => {
  let best = -1;
  let move = 0;
  for (const c of new Board(g.cells).candidates(g.turn)) {
    const v = c.a + c.d * 0.9 + r();
    if (v > best) {
      best = v;
      move = c.i;
    }
  }
  return move;
};
const aiPlayer =
  (level: Level, budgetMs?: number): Player =>
  (g, r) =>
    new Search(g.cells, g.turn, level, { rng: r, budgetMs, now: fakeClock() }).run().move;

function match(a: Player, b: Player, games: number, seed = 0) {
  let aWins = 0;
  for (let k = 0; k < games; k++) {
    const r = rng(seed + k * 101);
    const g = newGame();
    const aColor: Color = k % 2 === 0 ? BLACK : WHITE;
    while (!g.over) {
      const m = (g.turn === aColor ? a : b)(g, r);
      play(g, m % SIZE, Math.floor(m / SIZE));
    }
    if (g.winner === aColor) aWins++;
  }
  return aWins;
}

// 假的钟：结果每次一样，超时只防卡死。单跑「全力」那条约 14 秒，全量并行时慢到 4 倍多，曾超过 60 秒，所以放宽到 180 秒。
describe("对下（假的钟，结果固定）", () => {
  it("三档都赢随机下的", { timeout: 180_000 }, () => {
    for (const level of LEVELS) expect(match(aiPlayer(level, 30), randomPlayer, 2), level).toBe(2);
  });

  it("全力赢「只看一步」的简单规则", { timeout: 180_000 }, () => {
    expect(match(aiPlayer("hard", 80), greedyPlayer, 4)).toBeGreaterThanOrEqual(3);
  });

  it("认真也赢得了简单规则的多数", { timeout: 180_000 }, () => {
    expect(match(aiPlayer("normal"), greedyPlayer, 4)).toBeGreaterThanOrEqual(3);
  });
});

describe("时间", () => {
  /** 下到中盘的一个局面（两个全力自己下 24 手；假的钟，局面每次都一样）。 */
  function midgame() {
    const g = newGame();
    const r = rng(9);
    while (g.moves.length < 24 && !g.over) {
      const m = new Search(g.cells, g.turn, "hard", { rng: r, budgetMs: 20, now: fakeClock() }).run().move;
      play(g, m % SIZE, Math.floor(m / SIZE));
    }
    return g;
  }

  // 用假的钟（每问一次走 1 毫秒）查「到预算就停、每段到切片长度就让」的逻辑，在哪台机器上、别的测试同时跑都一样；
  // 真的耗时（本机全力一步 30 毫秒左右、最长的一段 16 毫秒，docs/features.md）用 bench/slice-timing.mjs 量，不进测试。
  it("全力一步不超过 300 毫秒（假的钟）：到预算就停，每段不超过切片长度 + 一次推进", { timeout: 30_000 }, () => {
    const g = midgame();
    expect(g.over).toBe(false);
    let t = 0;
    const now = () => (t += 1);
    const s = new Search(g.cells, g.turn, "hard", { now });
    expect(s.budget).toBeLessThanOrEqual(300);
    const started = t;
    let longest = 0;
    let slices = 0;
    for (;;) {
      const a = t;
      const done = s.step(12);
      longest = Math.max(longest, t - a);
      slices++;
      if (done) break;
    }
    // 每段：开头读一次钟定这一段的终点，读到终点就让（钟一次走 1，正好落在终点上）
    expect(longest).toBeLessThanOrEqual(12 + 1);
    expect(slices).toBeGreaterThan(1);
    // 到预算就停：最后一次查钟正好落在截止时刻，再读一次记耗时
    expect(t - started).toBeLessThanOrEqual(s.budget + 1);
    expect(s.best!.ms).toBeLessThanOrEqual(300);
    expect(g.cells[s.best!.move]).toBe(EMPTY);
  });

  // 页面忙（快棋里连着点）时，第一段还没开始算就过了时限：以前 timeUp 读空的 fallback 抛错，runSliced 停掉，她一直「想」
  it("第一段就过了时限：不抛错，照样交一步空点（假的钟）", { timeout: 30_000 }, () => {
    const g = midgame();
    for (const level of ["normal", "hard"] as Level[]) {
      let t = 0;
      // 建搜索时读一次 0；之后每次都已经过了预算
      const now = () => (t++ === 0 ? 0 : 1e6 + t);
      const s = new Search(g.cells, g.turn, level, { rng: rng(1), now });
      expect(s.deadline).toBeLessThan(1e6);
      let got: { move: number } | null = null;
      const queue: (() => void)[] = [];
      runSliced(s, (b) => (got = b as { move: number }), { schedule: (fn) => void queue.push(fn) });
      for (let i = 0; queue.length && i < 10_000; i++) queue.shift()!();
      expect(got).not.toBeNull();
      expect(g.cells[got!.move]).toBe(EMPTY);
    }
    // 直接叫 timeUp（还没排候选）：挑第一个候选
    const s = new Search(g.cells, g.turn, "hard", { now: fakeClock() });
    s.timeUp();
    expect(s.done).toBe(true);
    expect(g.cells[s.best!.move]).toBe(EMPTY);
  });

  it("runSliced：一段一段跑完了交结果；取消了就不交", { timeout: 30_000 }, () => {
    const g = midgame();
    const queue: (() => void)[] = [];
    const schedule = (fn: () => void) => void queue.push(fn);
    let got: unknown = null;
    runSliced(new Search(g.cells, g.turn, "normal"), (b) => (got = b), { schedule });
    let slices = 0;
    while (queue.length) {
      queue.shift()!();
      slices++;
    }
    expect(got).not.toBeNull();
    expect(slices).toBeGreaterThan(0);

    let late: unknown = null;
    const cancel = runSliced(new Search(g.cells, g.turn, "hard"), (b) => (late = b), { schedule });
    cancel();
    while (queue.length) queue.shift()!();
    expect(late).toBeNull();
  });
});
