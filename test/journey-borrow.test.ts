// 游历第 4 步（docs/board-games/journey-cards-redesign.md §13）：借石（石头在你的连线里算你的子：判胜、她的估值都按「哪一方」认）、
// 投的石头那一手不借、关主「捉弄」挑落点时认得借石；难度的坡只管新规矩的一趟。一条规则一组。不用真时钟（她的搜索用假钟）。
import { describe, expect, it } from "vitest";
import { Board, LEND_ALL, SCORE, SHAPE, shapesAt } from "../web/gomoku-ai.js";
import { START_POOL, UNLOCKS, cardById, cardsOf, waysMade } from "../web/journey/cards.js";
import { boardOf, bossById, fakeClock, herRockCell, makeSearch } from "../web/journey/her.js";
import { LevelGame, replayLevel } from "../web/journey/level.js";
import { LEND, ROCK, ROCK_EVERY, baseCells, fiveAt, lendMap, rulesOf } from "../web/journey/rules.js";
import { GAME_RUNG, GAME_RUNG_V1, RAMP_FROM, levelSpec, newRun, pick, type LevelSpec, type Run } from "../web/journey/run.js";
import { emptyJourney, unlocksFor } from "../src/journey.js";

const B = 1;
const W = 2;
const at = (x: number, y: number) => y * 15 + x;
const GAME: LevelSpec = { type: "game", you: B, limit: 20, setup: [], engine: { rung: "G4" } };
const BOSS: LevelSpec = { type: "game", boss: "tease", you: B, limit: 30, setup: [], engine: { rung: "G7", trap: true }, herWay: "stone" };
const ALL = cardsOf("gomoku").map((c) => c.id);
const runWith = (cards: string[], o: Partial<Run> = {}): Run => {
  const r = newRun({ seed: 7, pool: ALL });
  return { ...(r.phase === "pick" ? pick(r, null) : r), cards, ...o };
};
/** 空盘上摆几颗子、几块石头。 */
const board = (mine: number[], rocks: number[] = [], hers: number[] = []) => {
  const c = new Int8Array(225);
  for (const i of mine) c[i] = B;
  for (const i of hers) c[i] = W;
  for (const i of rocks) c[i] = ROCK;
  return c;
};
const row = (y: number, ...xs: number[]) => xs.map((x) => at(x, y));

describe("借石：判胜按「哪一方」认石头", () => {
  const plain = rulesOf([], { you: B });
  const one = rulesOf(["borrow"], { you: B });
  const all = rulesOf(["borrow"], { you: B, fine: ["borrow"] });

  it("卡：石阵的第四张，你的规则，借的规则只在一盘里（题里多 1 手）；初一条线借一块、精不限；走完第一趟解锁", () => {
    const c = cardById("borrow")!;
    expect([c.name, c.way, c.kind, c.applies, !!c.fine]).toEqual(["借石", "stone", "yours", ["puzzle", "game"], true]);
    expect([one.lend, all.lend, plain.lend, one.lendHer]).toEqual([LEND, LEND_ALL, 0, 0]);
    // 题里不起作用（求解器不认石头能借）
    expect(rulesOf(["borrow"], { you: B, type: "puzzle" }).lend).toBe(0);
    expect(UNLOCKS.find((u) => u.card === "borrow")?.when).toBe("walked1");
    expect(START_POOL).not.toContain("borrow");
    const d = emptyJourney();
    d.stats.walked = 1;
    expect(unlocksFor(d, 1)).toContain("borrow");
    // 石阵不靠诅咒也凑得齐：落石、投石、借石
    expect(waysMade(["rocks", "toss", "borrow"])).toEqual(["stone"]);
  });

  it("借一块：四颗子 + 一块石头连成五个就算赢；没带借石时石头还是挡住", () => {
    const cells = board(row(7, 3, 4, 5, 6), row(7, 7));
    expect(fiveAt(cells, at(6, 7), B, one)).toEqual(row(7, 3, 4, 5, 6, 7));
    expect(fiveAt(cells, at(6, 7), B, plain)).toBeNull();
    // 石头在中间也算
    const mid = board(row(7, 3, 4, 6, 7), row(7, 5));
    expect(fiveAt(mid, at(7, 7), B, one)).toEqual(row(7, 3, 4, 5, 6, 7));
  });

  it("一条线借两块：初不行，精可以", () => {
    const cells = board(row(7, 3, 4, 6), row(7, 5, 7));
    expect(fiveAt(cells, at(6, 7), B, one)).toBeNull();
    expect(fiveAt(cells, at(6, 7), B, all)).toEqual(row(7, 3, 4, 5, 6, 7));
  });

  it("正好五个：五格两头挨着你的子是长连（不算）；挨着的是石头不算长连（借不借由你）", () => {
    const over = board(row(7, 2, 3, 4, 5, 7), row(7, 6));
    expect(fiveAt(over, at(7, 7), B, one)).toBeNull();
    const rockEnd = board(row(7, 3, 4, 5, 6), row(7, 7, 8));
    expect(fiveAt(rockEnd, at(6, 7), B, all)).not.toBeNull();
    // 「长连也算」时照算
    expect(fiveAt(over, at(7, 7), B, rulesOf(["borrow", "overline"], { you: B }))).not.toBeNull();
  });

  it("她没有借石：她的四颗 + 石头不算她连成；你带着借石也一样（按哪一方认）", () => {
    const cells = board([], row(7, 7), row(7, 3, 4, 5, 6));
    expect(fiveAt(cells, at(6, 7), W, one)).toBeNull();
    // 你执白、她执黑也照「哪一方」：你（白）能借
    const white = rulesOf(["borrow"], { you: W });
    const mine = board([], row(7, 7));
    for (const i of row(7, 3, 4, 5, 6)) mine[i] = W;
    expect(fiveAt(mine, at(6, 7), W, white)).not.toBeNull();
    expect(fiveAt(mine, at(6, 7), B, white)).toBeNull();
  });

  it("小盘：外圈的石头带着借石能借（诅咒变成好处）", () => {
    const small = rulesOf(["borrow", "small"], { you: B });
    const cells = baseCells(small);
    for (const i of row(7, 1, 2, 3, 4)) cells[i] = B;
    expect(cells[at(0, 7)]).toBe(ROCK);
    expect(fiveAt(cells, at(4, 7), B, small)).toEqual(row(7, 0, 1, 2, 3, 4));
    expect(fiveAt(cells, at(4, 7), B, rulesOf(["small"], { you: B }))).toBeNull();
    // 外圈一条线上的石头精可以连借：角上两块 + 三颗
    const fine = rulesOf(["borrow", "small"], { you: B, fine: ["borrow"] });
    const c2 = baseCells(fine);
    for (const i of row(0, 2, 3, 4)) c2[i] = ROCK;
    expect(c2[at(1, 0)]).toBe(ROCK);
  });

  it("一盘里：你下成借石的五个就赢了", () => {
    const g = new LevelGame(GAME, rulesOf(["borrow"], { you: B }));
    for (const i of row(7, 7)) g.cells[i] = ROCK;
    const hers = [at(0, 0), at(14, 0), at(0, 14)];
    for (const [k, i] of row(7, 3, 4, 5, 6).entries()) {
      const r = g.play(i);
      if (r.over) {
        expect([k, g.result]).toEqual([3, "win"]);
        expect(g.line).toEqual(row(7, 3, 4, 5, 6, 7));
        return;
      }
      g.herPlay(hers[k]);
    }
    throw new Error("没连成");
  });
});

describe("借石：她的估值认得", () => {
  it("形表：三颗 + 一块石头，借石的一方看是冲四 / 连五点；不借的看是挡住", () => {
    const cells = board(row(7, 4, 5, 6), row(7, 7));
    // 在 (3, 7) 下：3,4,5,6 + 石头 7 = 五个
    expect(shapesAt(cells, 3, 7, B, 1)[0]).toBe(SHAPE.FIVE);
    // 不借：石头那头挡住，只是冲四（还得往 (2, 7) 那头连）
    expect(shapesAt(cells, 3, 7, B, 0)[0]).toBe(SHAPE.FOUR);
    // 一条线两块：借一块的看不成，不限的看成
    const two = board(row(7, 4, 6), row(7, 5, 7));
    expect(shapesAt(two, 3, 7, B, 1)[0]).toBeLessThan(SHAPE.FIVE);
    expect(shapesAt(two, 3, 7, B, LEND_ALL)[0]).toBe(SHAPE.FIVE);
  });

  it("她知道你能借：你三颗 + 石头、另一头她挡着时，她非挡 (3, 7) 不可；你没带借石时那一点不急", () => {
    const cells = board(row(7, 4, 5, 6), row(7, 7), [at(8, 7), at(10, 10)]);
    const withB = rulesOf(["borrow"], { you: B });
    const b = boardOf(cells, withB);
    expect(b.candidates(W).find((c) => c.i === at(3, 7))!.d).toBeGreaterThanOrEqual(SCORE.WIN);
    const s = makeSearch(cells, W, { rung: "G8" }, withB, { now: fakeClock(1), rng: () => 0.5 });
    expect(s.run()!.move).toBe(at(3, 7));
    const noB = new Board(cells).candidates(W).find((c) => c.i === at(3, 7))!;
    expect(noB.d).toBeLessThan(SCORE.LIVE4);
    expect(lendMap(withB)).toEqual({ [B]: 1, [W]: 0 });
    expect(lendMap(rulesOf([], { you: B }))).toBeNull();
  });

  it("她当黑、你当白也对：引擎的 lend 按颜色给", () => {
    const cells = new Int8Array(225);
    for (const i of row(7, 4, 5, 6)) cells[i] = W;
    cells[at(7, 7)] = ROCK;
    cells[at(8, 7)] = B;
    const r = rulesOf(["borrow"], { you: W });
    const s = makeSearch(cells, B, { rung: "G8" }, r, { now: fakeClock(1), rng: () => 0.5 });
    expect(s.run()!.move).toBe(at(3, 7));
  });
});

describe("投石 + 借石", () => {
  it("这一手刚投的石头这一手不借（不然投一块就把三连成五）；她下过一手以后照常能借", () => {
    const g = new LevelGame(GAME, rulesOf(["borrow", "toss"], { you: B }));
    for (const [k, i] of row(7, 3, 4, 5).entries()) {
      g.play(i);
      g.herPlay([at(0, 0), at(14, 0), at(0, 14)][k]);
    }
    // 投在 (6, 7)，同一手下 (7, 7)：3 4 5 石 7 是五个，可那块是这一手刚投的，不算
    expect(g.toss(at(6, 7)).ok).toBe(true);
    const r = g.play(at(7, 7));
    expect([r.over, g.over]).toEqual([undefined, false]);
    // 再来一盘对照：投石这一手下别处，她没挡，下一手再下 (7, 7) 就借得上
    const h = new LevelGame(GAME, rulesOf(["borrow", "toss"], { you: B }));
    for (const [k, i] of row(7, 3, 4, 5).entries()) {
      h.play(i);
      h.herPlay([at(0, 0), at(14, 0), at(0, 14)][k]);
    }
    h.toss(at(6, 7));
    h.play(at(10, 10));
    h.herPlay(at(14, 14));
    expect(h.play(at(7, 7)).over).toBe(true);
    expect(h.line).toEqual(row(7, 3, 4, 5, 6, 7));
    const back = replayLevel(GAME, h.rules, h.log);
    expect([back.ok, back.game.result]).toEqual([true, "win"]);
  });
});

describe("关主「捉弄」带石阵：挑落点认得借石", () => {
  it("你没带借石：落在你最想下的那一点；带着：丢在离你的子最远的空格（挡你等于送你一颗子）", () => {
    const cells = board(row(7, 4, 5, 6), [], [at(10, 10)]);
    const plain = rulesOf([], { you: B });
    const cell = herRockCell(cells, B, plain)!;
    expect([at(3, 7), at(7, 7)]).toContain(cell);
    const lend = herRockCell(cells, B, rulesOf(["borrow"], { you: B }))!;
    expect(lend).toBe(at(14, 0));
    expect(Math.max(Math.abs((lend % 15) - 4), Math.abs(Math.floor(lend / 15) - 7))).toBeGreaterThanOrEqual(7);
  });

  it("一盘里第 10 手：带着借石时她的石头落得远；重放一样", () => {
    const rules = rulesOf(["borrow"], { you: B, seed: 3, node: "5-0" });
    const g = new LevelGame(BOSS, rules);
    for (let k = 0; k < 5; k++) {
      expect(g.play(at(2 * k + 3, 6)).ok).toBe(true);
      expect(g.herPlay(at(2 * k + 3, 12)).ok).toBe(true);
    }
    expect(g.seq.length).toBe(ROCK_EVERY);
    const fell = g.rocks.at(-1)!;
    expect(fell.by).toBe("her");
    // 你的子在第 6 行：离得最远的是最下面一行
    expect(Math.floor(fell.cell / 15)).toBe(14);
    expect(replayLevel(BOSS, rules, g.log).game.rocks.at(-1)).toEqual(fell);
  });
});

describe("难度的坡（第 4 步）", () => {
  it("新规矩的一趟：第 4、5 层的局她强、她先下；较真她先下；旧一趟照旧", () => {
    const base = newRun({ seed: 5, pool: [], bosses: ["serious"] });
    const run = { ...base, cards: [], phase: "map" } as Run;
    const late = levelSpec(run, { id: "4-0", layer: 4, type: "game", next: [] } as never);
    expect([late.you, late.engine?.rung]).toEqual([W, `G${GAME_RUNG[4]}`]);
    const early = levelSpec(run, { id: "1-0", layer: 1, type: "game", next: [] } as never);
    expect(early.you).toBe(B);
    expect(RAMP_FROM).toBe(3);
    expect(bossById("serious")!.first).toBe(true);
    expect(levelSpec(run, { id: "5-0", layer: 5, type: "boss", next: [] } as never).you).toBe(W);
    const old = { ...run, v: 1 } as Run;
    expect(levelSpec(old, { id: "4-0", layer: 4, type: "game", next: [] } as never)).toMatchObject({ you: B, engine: { rung: `G${GAME_RUNG_V1[4]}` } });
    expect(levelSpec(old, { id: "5-0", layer: 5, type: "boss", next: [] } as never).you).toBe(B);
  });
});
