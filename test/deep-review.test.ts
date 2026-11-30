// 局后深算（web/deep-review.js）：分片跑不超时（每片 ≤ 16 ms，照 xiangqi-engine.test.ts 的切片测法）、停了就不算完；
// 你下的那一手一定算准（和最好的同一次搜索比）；预算；水平分这边：只深算算数的手、深算的换掉浅的、指点局用了帮助的手不算。
import { describe, expect, it } from "vitest";
import { DEEP, DeepReview, moveBudget } from "../web/deep-review.js";
import { Search } from "../web/gomoku-ai.js";
import { SIZE, newGame, play } from "../web/gomoku-rules.js";
import { Search as XqSearch, clearTable } from "../web/xiangqi-engine.js";
import { Game, parseIccs } from "../web/xiangqi-rules.js";
import { runSliced } from "../web/think.js";
import { GOMOKU_CONFIG, XIANGQI_CONFIG, countedIndices, deepMoves, detectShift, features, freshState, observe, quality, type KindState, type YourMove } from "../src/level.js";
import { startXq, xqMove, xqYourMoves, xqYourTurns } from "../src/xiangqi.js";
import type { XqPly } from "../web/xiangqi-analysis.js";
import { rng } from "./helpers.js";

function fakeClock(step = 1) {
  let t = 0;
  return () => (t += step);
}

/** 一局五子棋（认真对认真，随机数固定）：n 手。 */
function gomokuGame(n: number): number[] {
  const g = newGame();
  const r = rng(5);
  while (!g.over && g.moves.length < n) {
    const m = new Search(g.cells, g.turn, "normal", { rng: r, now: fakeClock(1.4) }).run().move!;
    play(g, m % SIZE, Math.floor(m / SIZE));
  }
  return [...g.moves];
}

/** 一局象棋的前 n 步（让着你对让着你）。 */
function xiangqiGame(n: number): number[] {
  clearTable();
  const g = new Game();
  const r = rng(9);
  while (!g.over && g.moves.length < n) g.play(new XqSearch(g, "easy", { rng: r, now: fakeClock(1 / 15) }).run().move);
  return [...g.moves];
}

/** 假的钟（每问一次走 1 毫秒）。 */
function counter() {
  const c = { t: 0, now: () => (c.t += 1) };
  return c;
}

/** 分片跑完（假的钟），回每一片在钟上走了多少、几片。 */
async function sliced(review: DeepReview, clock: { t: number }, sliceMs = 12) {
  let max = 0;
  let n = 0;
  await new Promise<void>((resolve) => {
    const wrapped = {
      step(ms: number) {
        const a = clock.t;
        const done = review.step(ms);
        max = Math.max(max, clock.t - a);
        n++;
        return done;
      },
      get best() {
        return review.best;
      },
    };
    runSliced(wrapped, () => resolve(), { sliceMs });
  });
  return { max, n };
}

describe("局后深算：分片、停", () => {
  // 一片的长度是 DEEP.<棋>.sliceMs（五子棋 8、象棋 12；页面上一帧 16 ms 以内）。照 xiangqi-engine.test.ts 的测法用假的钟：
  // 每片在钟上不超过切片 + 几次读钟（开头读一次定终点、换下一手时再读一次）；真的每片多久（docs/features.md「局后深算」）不在单测里卡
  it("五子棋：一片 ≤ 切片 + 读钟，算完每一手都有结果", { timeout: 60_000 }, async () => {
    const moves = gomokuGame(24);
    const c = counter();
    const review = new DeepReview({ game: "gomoku", moves, turns: [11, 13, 15], budgetMs: 150, now: c.now });
    const t = await sliced(review, c, DEEP.gomoku.sliceMs);
    expect(t.n).toBeGreaterThan(3);
    expect(t.max).toBeLessThanOrEqual(DEEP.gomoku.sliceMs + 4);
    expect(review.results.map((r) => r.turn)).toEqual([11, 13, 15]);
    for (const r of review.results) expect(r.diff).not.toBeNull();
  });

  it("象棋：一片 ≤ 16 ms（同上）", { timeout: 60_000 }, async () => {
    const moves = xiangqiGame(30);
    const c = counter();
    const review = new DeepReview({ game: "xiangqi", moves, turns: [21, 23], budgetMs: 200, now: c.now });
    const t = await sliced(review, c, DEEP.xiangqi.sliceMs);
    expect(t.n).toBeGreaterThan(3);
    expect(t.max).toBeLessThanOrEqual(16);
    expect(review.results).toHaveLength(2);
  });

  it("停了（开新局、插件说停）就不再算、不回结果", async () => {
    const moves = gomokuGame(24);
    const c = counter();
    const review = new DeepReview({ game: "gomoku", moves, turns: [11, 13, 15, 17], budgetMs: 2000, now: c.now });
    let finished = false;
    let slices = 0;
    const stop = runSliced({ step: (ms: number) => (slices++, review.step(ms)), get best() { return review.best; } }, () => (finished = true));
    // 等第一片跑完再停
    while (slices < 1) await new Promise((r) => setTimeout(r, 5));
    stop();
    const at = slices;
    const k = review.results.length;
    await new Promise((r) => setTimeout(r, 50));
    expect(slices).toBe(at);
    expect(finished).toBe(false);
    expect(review.results.length).toBe(k);
  });

  it("预算：每手 moveMs，手多了均分总时长，不低于 minMs", () => {
    expect(moveBudget("gomoku", 20)).toBe(DEEP.gomoku.moveMs);
    expect(moveBudget("gomoku", 100)).toBe(Math.max(DEEP.gomoku.minMs, DEEP.gomoku.totalMs / 100));
    expect(moveBudget("xiangqi", 500)).toBe(DEEP.xiangqi.minMs);
    expect(new DeepReview({ game: "xiangqi", moves: [1, 2], turns: [] }).done).toBe(true);
  });
});

describe("局后深算：每一手", () => {
  it("五子棋：你下的就是深算最好的那手 → 差 0；不挡对方的活四 → 差很大；下之前是你那边看的局势分", () => {
    const moves = gomokuGame(20);
    const best = new DeepReview({ game: "gomoku", moves, turns: [12], now: fakeClock(1.4), budgetMs: 300 }).run()[0];
    expect(best.turn).toBe(12);
    expect(best.before).not.toBeNull();
    // 认真那档下的那手，深算看也不会差到大错
    expect(best.diff!).toBeLessThan(35);
    // 黑连成活三、白不挡、黑成活四：白第 6 手（下在远处）是大错
    const bad = [112, 0, 113, 14, 114, 210];
    const r = new DeepReview({ game: "gomoku", moves: bad, turns: [6], now: fakeClock(1.4) }).run()[0];
    expect(r.diff!).toBeGreaterThanOrEqual(35);
  }, 60_000);

  it("象棋：你走的那一步一定算准（差很多、不在最好的几步里也有分）；把车送给炮吃是大错", () => {
    // 红：炮二平五、马二进三；黑：马8进7。第 4 步黑车9进1（闲着），第 5 步红车一进一……第 7 步红车一平二：送到黑马嘴边？
    // 用一个干净的例子：第 3 步红车九进一（a0a1）以后，第 5 步红车一平六（a1d1）走到黑炮 b7 打得到的线上不一定是错——
    // 这里只看「不在最好的几步里也算得出分」：第 5 步让红走一步随手棋。
    const moves = ["h2e2", "h9g7", "h0g2", "i9h9", "a3a4"].map(parseIccs);
    const r = new DeepReview({ game: "xiangqi", moves, turns: [5], now: fakeClock(1 / 15), budgetMs: 600 }).run()[0];
    expect(r.diff).not.toBeNull();
    expect(r.before).not.toBeNull();
    // 送车：红车走到黑马能吃的地方
    const hang = ["h2e2", "h9g7", "i0i1", "a9a8", "i1h1", "b9c7", "h1h6"].map(parseIccs);
    const bad = new DeepReview({ game: "xiangqi", moves: hang, turns: [7], now: fakeClock(1 / 15), budgetMs: 600 }).run()[0];
    expect(bad.diff!).toBeGreaterThanOrEqual(250);
  }, 60_000);
});

describe("水平分这边（src/level.ts）", () => {
  const mv = (diff: number | null, o: Partial<YourMove> = {}): YourMove => ({ before: 0, diff, ...o });

  it("只深算算数的手：剔掉前几手、只有一步、开局库里的、早就定了的、没分析的（指点局用了帮助的是 null）", () => {
    const moves = [mv(0), mv(0), mv(0), mv(0), mv(5), mv(5, { only: true }), mv(5, { book: true }), mv(5, { before: 95 }), mv(null), mv(8)];
    expect(countedIndices(moves, GOMOKU_CONFIG)).toEqual([4, 9]);
  });

  it("深算的换掉浅的；没深算的手不算；深算看出早就定了的也不算", () => {
    const moves = Array.from({ length: 14 }, () => mv(0));
    const deep = countedIndices(moves, GOMOKU_CONFIG).map((index) => ({ index, before: index === 13 ? -100 : 0, diff: 40 }));
    const out = deepMoves(moves, deep);
    expect(out.slice(0, 4).every((m) => m.diff === null)).toBe(true);
    expect(out[4]).toEqual({ before: 0, diff: 40 });
    const f = features(out, GOMOKU_CONFIG)!;
    expect(f.n).toBe(9);
    expect(f.b).toBe(1);
  });

  it("observe 带 deep：用深算的换算（cfg.deep）、观测打 dp；不带的照旧", () => {
    const moves = Array.from({ length: 20 }, () => mv(10));
    const st = freshState(0, 1500);
    const cfg = { ...GOMOKU_CONFIG, deep: { quality: { beta: [1000, 0, 0, 0], sigmaQ30: 100, clamp: [0, 3000] as [number, number] }, qualityScale: 1 } };
    const a = observe(st, { at: 0, moves, s: null, segments: [{ rung: "G6", from: 1 }], turns: 40, deep: true }, cfg);
    const b = observe(st, { at: 0, moves, s: null, segments: [{ rung: "G6", from: 1 }], turns: 40 }, cfg);
    expect(a.recent[0].p).toBe(1000);
    expect(a.recent[0].dp).toBe(true);
    expect(b.recent[0].dp).toBeUndefined();
    expect(b.recent[0].p).toBe(Math.round(quality(features(moves, cfg)!, cfg)!.p));
  });

  it("突变只看深算过的局（needDeep）：没深算完、退回浅的那局跳过", () => {
    const sc = { ...GOMOKU_CONFIG.shift, needDeep: true };
    const cfg = { ...GOMOKU_CONFIG, shift: sc };
    const ob = (x: number, dp: boolean) => ({ at: 0, e: 1300, rung: "G4", mu0: 1300, sg0: 100, x, p: x, s: 1, ...(dp ? { dp: true as const } : {}) });
    const st: KindState = { ...freshState(0, 1300), mu: 1300, sigma: 100, n: 20, recent: [] };
    // 最后一局不是深算的：不判
    const shallowLast = { ...st, recent: [...Array.from({ length: 10 }, () => ob(1300, true)), ob(1900, true), ob(1900, false)] };
    expect(detectShift(shallowLast, cfg, 0)).toBeNull();
  });

  it("象棋指点局：用了帮助的那步损失是 null，不进要深算的那几步；每一步是第几步对得上", () => {
    const x = startXq({ herColor: "black", level: "easy", handicap: "none", giver: "her", mode: "guide" });
    const steps: [string, "you" | "her", string[]][] = [
      ["h2e2", "you", []],
      ["h7e7", "her", []],
      ["a3a4", "you", ["hint"]],
      ["a6a5", "her", []],
      ["b0c2", "you", []],
    ];
    steps.forEach(([t, by, help], k) => xqMove(x, k + 1, parseIccs(t), by, help));
    const ply = (loss: number) => ({ before: 5, loss }) as unknown as XqPly;
    x.plies = [ply(0), ply(0), ply(80), ply(0), ply(30)];
    const mine = xqYourMoves(x);
    expect(xqYourTurns(x)).toEqual([1, 3, 5]);
    const counted = countedIndices(mine, { ...XIANGQI_CONFIG, opening: 0 });
    // 第 1 步是开局库里的，第 3 步用了提示：只剩第 5 步
    expect(counted).toEqual([2]);
  });
});
