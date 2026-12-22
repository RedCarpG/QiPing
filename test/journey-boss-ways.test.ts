// 关主带路数（docs/board-games/journey-cards-redesign.md §12，游历规则卡第 3 步）：捉弄带石阵（每 10 手落一块，落点她挑），
// 急性子带先声（开局她多一颗子），较真不带；只管新规矩的一趟。规则在 LevelGame 里、定的（不记事件），重放、插件核对一样。不用真时钟。
import { describe, expect, it } from "vitest";
import { cardsOf } from "../web/journey/cards.js";
import { ROCK, ROCK_EVERY, rulesOf } from "../web/journey/rules.js";
import { LevelGame, replayLevel, FIRST_DIST } from "../web/journey/level.js";
import { BOSSES, herRockCell } from "../web/journey/her.js";
import { levelSpec, newRun, pick, type LevelSpec, type Run } from "../web/journey/run.js";

const B = 1;
const W = 2;
const at = (x: number, y: number) => y * 15 + x;
const ALL = cardsOf("gomoku").map((c) => c.id);
const bossSpec = (herWay?: "stone" | "lead"): LevelSpec => ({ type: "game", boss: "tease", you: B, limit: 30, setup: [], engine: { rung: "G7" }, ...(herWay ? { herWay } : {}) });
const rules = (cards: string[] = []) => rulesOf(cards, { you: B, type: "game", seed: 9, node: "5-0" });
/** 你、她轮着下：你散着下在中间几处（不连），她下在上下两条边；石头占了的跳过去。 */
function playTo(g: LevelGame, n: number) {
  const mine = [at(7, 7), at(10, 3), at(3, 11), at(11, 11), at(4, 4), at(12, 7), at(2, 7), at(7, 12), at(5, 9), at(9, 5), at(12, 3), at(3, 3)];
  // 隔一格下，她连不成
  const hers = [0, 2, 4, 6, 8, 10, 12, 14].flatMap((x) => [at(x, 0), at(x, 14)]);
  const next = (list: number[]) => list.find((i) => g.cells[i] === 0)!;
  while (g.seq.length < n) {
    const r = g.turn === g.you ? g.play(next(mine)) : g.herPlay(next(hers));
    expect(r.ok).toBe(true);
  }
}

describe("关主带的路数", () => {
  it("捉弄带石阵、急性子带先声、较真不带；卡签上写的那一句", () => {
    const by = Object.fromEntries(BOSSES.map((b) => [b.id, [b.way ?? null, b.hand?.map((h) => h.name) ?? []]]));
    expect(by).toEqual({ serious: [null, []], tease: ["stone", ["石墙", "落石"]], hasty: ["lead", ["先手"]] });
  });

  it("新规矩的一趟：关主那一关的 spec 带 herWay；旧一趟（v1）不带", () => {
    const r0 = newRun({ seed: 3, pool: ALL, bosses: ["tease"] });
    const r: Run = r0.phase === "pick" ? pick(r0, null) : r0;
    const boss = r.map.layers.at(-1)![0];
    expect(r.boss.id).toBe("tease");
    expect(levelSpec(r, boss).herWay).toBe("stone");
    expect(levelSpec({ ...r, v: 1 } as Run, boss).herWay).toBeUndefined();
    // 不是关主那一关的不带
    expect(levelSpec(r, r.map.layers[1][0]).herWay).toBeUndefined();
  });
});

describe("石阵（捉弄）：每 10 手落一块，落点她挑", () => {
  it("第 10、20 手落下；落点提前一手定在 herRockCell 挑的那一点（你最想下的）、亮出来", () => {
    const g = new LevelGame(bossSpec("stone"), rules());
    expect(g.nextRock()).toEqual({ at: ROCK_EVERY, cell: null, her: true });
    playTo(g, ROCK_EVERY - 1);
    const want = herRockCell(g.cells, B, g.rules);
    expect(g.nextRock()).toEqual({ at: ROCK_EVERY, cell: want, her: true });
    expect(g.cells[want!]).toBe(0);
    // 第 4 步起开局她先摆一块石墙（成路），落石是第二块
    expect(g.rocks[0]).toMatchObject({ at: 0, by: "herWall" });
    // 这一手下在别处：石头照亮出来的那一格落
    playTo(g, ROCK_EVERY);
    expect(g.rocks[1]).toEqual({ at: ROCK_EVERY, cell: want, by: "her" });
    expect(g.cells[want!]).toBe(ROCK);
    expect(g.herNext).toBeNull();
    playTo(g, 2 * ROCK_EVERY);
    expect(g.rocks.map((r) => r.by)).toEqual(["herWall", "her", "her"]);
  });

  it("亮出来的那一格先被占住，这一块就不落", () => {
    const g = new LevelGame(bossSpec("stone"), rules());
    playTo(g, ROCK_EVERY - 1);
    const want = g.herNext!;
    const r = g.turn === g.you ? g.play(want) : g.herPlay(want);
    expect(r.ok).toBe(true);
    expect(g.seq.length).toBe(ROCK_EVERY);
    expect(g.rocks.map((k) => k.by)).toEqual(["herWall"]);
    expect([g.cells[want], g.herNext]).toEqual([g.seq.at(-1)![1], null]);
  });

  it("她挑的点是你要连成的那一点：你活四了，石头堵在你那一头", () => {
    const cells = new Int8Array(225);
    // 你：横着四颗 (5..8, 7)，一头被她堵住，只剩 (9, 7) 能连五
    for (let x = 5; x <= 8; x++) cells[at(x, 7)] = B;
    cells[at(4, 7)] = W;
    expect(herRockCell(cells, B, rules())).toBe(at(9, 7));
  });

  it("你手上的落石这一关也听她的（不照种子落、也不让你挑）；重放、核对得一样", () => {
    for (const cards of [[], ["rocks"]]) {
      const rs = rules(cards);
      const g = new LevelGame(bossSpec("stone"), rs);
      playTo(g, ROCK_EVERY);
      expect(g.placing).toBeNull();
      expect(g.rocks.map((r) => r.by)).toEqual(["herWall", "her"]);
      const back = replayLevel(bossSpec("stone"), rs, g.log);
      expect(back.ok).toBe(true);
      expect(Array.from(back.game.cells)).toEqual(Array.from(g.cells));
    }
    // 落石磨过（你挑）：关主那一关也不让你挑
    const fine = rulesOf(["rocks"], { you: B, type: "game", seed: 9, node: "5-0", fine: ["rocks"] });
    const g = new LevelGame(bossSpec("stone"), fine);
    playTo(g, ROCK_EVERY);
    expect([g.placing, g.rocks[1]?.by]).toEqual([null, "her"]);
  });

  it("不带路数的关主那一关、旧 spec：照旧，没有她的落石", () => {
    const g = new LevelGame(bossSpec(), rules());
    playTo(g, ROCK_EVERY);
    expect([g.nextRock(), g.rocks]).toEqual([null, []]);
  });
});

describe("先声（急性子）：开局她多一颗子", () => {
  it("离天元 5 格、是她的颜色；你带先手时两颗不在一处", () => {
    const g = new LevelGame(bossSpec("lead"), rules(["first"]));
    const hers = g.setup.filter(([, c]) => c === W);
    const mine = g.setup.filter(([, c]) => c === B);
    expect([hers.length, mine.length]).toEqual([1, 1]);
    const [i] = hers[0];
    const x = i % 15;
    const y = (i - x) / 15;
    expect(Math.max(Math.abs(x - 7), Math.abs(y - 7))).toBe(FIRST_DIST);
    expect(i).not.toBe(mine[0][0]);
    // 重放一样（开局摆法，不是事件）
    expect(Array.from(replayLevel(bossSpec("lead"), rules(["first"]), []).game.cells)).toEqual(Array.from(g.cells));
  });
});
