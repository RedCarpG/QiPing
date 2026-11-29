// 「跟着你」的梯子 L1（docs/adaptive-level.md §8、§10）：没有 persona 时和改之前一模一样；漏看「同一条线一直看不见」；
// 看得见的冲四一定挡、自己的连五一定走；赢定了只在保得住的几步里挑；梯子单调、相邻差 80–150、原来三档还是那三档。
import { describe, expect, it } from "vitest";
import { Board, SHAPE, Search, newMemory, shapesAt, threatLines, type Level, type Persona } from "../web/gomoku-ai.js";
import { BLACK, SIZE, WHITE, newGame, play } from "../web/gomoku-rules.js";
import { ADAPTIVE_SAFE, GOMOKU, GOMOKU_QUALITY, adaptiveSearch, rungSearch, type Rung } from "../web/rungs.js";
import { at, boardFrom, rng } from "./helpers.js";

/** 假的钟：每问一次走 1 毫秒（和 ai.test.ts 一样）。 */
function fakeClock() {
  let t = 0;
  return () => (t += 1);
}

/**
 * 改之前（旧版）的引擎自己下的四局：[黑的档, 白的档, 种子] → 每一手。
 * 种子用 test/helpers.ts 的 rng，全力每步 40 毫秒（假的钟）。这几串数是改之前跑出来存下的，改了引擎这里会红。
 */
const BEFORE: [Level, Level, number, number[]][] = [
  ["easy", "easy", 1, [112, 125, 93, 140, 110, 109, 61, 139, 97, 142, 141, 167, 153, 154, 124, 82, 168, 138, 137, 170, 186, 155, 185, 122, 106, 169, 184, 187, 171, 156, 200, 158, 157, 199, 152, 136, 216]],
  ["normal", "easy", 2, [112, 144, 96, 80, 82, 110, 97, 95, 127, 67, 142]],
  ["hard", "normal", 3, [112, 98, 111, 113, 128, 96, 127, 97, 95, 79, 129, 130, 125, 126, 143, 159, 114, 100, 99, 84, 110, 80, 109, 108, 157, 171, 141, 93, 173]],
  ["easy", "hard", 4, [112, 97, 98, 113, 70, 84, 129, 81, 49, 111, 83, 95, 126, 125, 140, 154, 139, 141, 143, 109, 157, 123, 67, 137]],
];

describe("没有 persona：和改之前一模一样", () => {
  for (const [a, b, seed, moves] of BEFORE) {
    it(`${a} 对 ${b}（种子 ${seed}）`, { timeout: 30_000 }, () => {
      const r = rng(seed);
      const g = newGame();
      while (!g.over && g.moves.length < 60) {
        const lv = g.moves.length % 2 ? b : a;
        const m = new Search(g.cells, g.turn, lv, { rng: r, budgetMs: lv === "hard" ? 40 : undefined, now: fakeClock() }).run().move;
        play(g, m % SIZE, Math.floor(m / SIZE));
      }
      expect(g.moves).toEqual(moves);
    });
  }

  it("梯子上原来的三档就是 level，没有 persona", () => {
    const byLevel: Record<string, Rung> = Object.fromEntries(GOMOKU.filter((r) => r.level).map((r) => [r.level!, r]));
    expect(Object.keys(byLevel).sort()).toEqual(["easy", "hard", "normal"]);
    for (const r of Object.values(byLevel)) {
      expect(r.persona).toBeUndefined();
      expect(rungSearch(r)).toEqual({ level: r.level, persona: null });
    }
  });
});

// 黑横着一个活三（E8–G8，下在 D8 或 H8 成活四），白另有几个子；白（她）该下
const OPEN3 = boardFrom(["", "", ".o.o...........", "", "", "", "", "....xxx........", "", "", "", "", "..........o...."]);
/** 白下完以后，黑在这一行还能不能成活四（挡没挡住）。 */
function blocked(cells: Int8Array, move: number) {
  const next = Int8Array.from(cells);
  next[move] = WHITE;
  return !new Board(next).candidates(BLACK).some((c) => shapesAt(next, c.i % SIZE, Math.floor(c.i / SIZE), BLACK)[0] === SHAPE.OPEN4);
}
const oneply = (miss: Persona["miss"]): Persona => ({ miss, defense: 0.45, defenseFour: 0.9, noise: 200 });

describe("漏看", () => {
  it("认得出活三、冲四的线", () => {
    const lines = threatLines(OPEN3, BLACK);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ kind: "three", dir: 0, stones: [at(4, 7), at(5, 7), at(6, 7)] });
    expect(lines[0].points).toEqual(expect.arrayContaining([at(3, 7), at(7, 7)]));
  });

  it("看不见的活三不挡，看得见的一定挡", () => {
    for (let seed = 0; seed < 10; seed++) {
      const hidden = new Search(OPEN3, WHITE, "normal", { rng: rng(seed), persona: oneply({ three: 1 }) }).run();
      expect(blocked(OPEN3, hidden.move), `种子 ${seed}`).toBe(false);
      const seen = new Search(OPEN3, WHITE, "normal", { rng: rng(seed), persona: oneply({ three: 0 }) }).run();
      expect(blocked(OPEN3, seen.move), `种子 ${seed}`).toBe(true);
    }
  });

  it("同一条线一直看不见（或一直看得见）：下一手不重抽", () => {
    let hid = 0;
    for (let seed = 0; seed < 24; seed++) {
      const memory = newMemory();
      const p = oneply({ three: 0.5 });
      const first = new Search(OPEN3, WHITE, "normal", { rng: rng(seed), persona: p, memory }).run();
      const size = memory.seen.size;
      for (let again = 1; again <= 3; again++) {
        const next = new Search(OPEN3, WHITE, "normal", { rng: rng(seed * 100 + again), persona: p, memory }).run();
        expect(blocked(OPEN3, next.move), `种子 ${seed}`).toBe(blocked(OPEN3, first.move));
      }
      expect(memory.seen.size).toBe(size);
      if (!blocked(OPEN3, first.move)) {
        hid++;
        expect(memory.misses).toEqual([{ kind: "three", dir: 0, stones: [at(4, 7), at(5, 7), at(6, 7)] }]);
      }
    }
    // 一半左右看不见
    expect(hid).toBeGreaterThan(4);
    expect(hid).toBeLessThan(20);
  });

  it("线变了（活三成了冲四）重新看：冲四看得见就挡", () => {
    const memory = newMemory();
    new Search(OPEN3, WHITE, "normal", { rng: rng(1), persona: oneply({ three: 1 }), memory }).run();
    expect(memory.misses).toHaveLength(1);
    // 黑走成 D8–G8，白在 C8 挡了一头：只剩 H8 一个连五点
    const four = boardFrom(["", "", ".o.o...........", "", "", "", "", "..oxxxx........", "", "", "", "", "..........o...."]);
    const r = new Search(four, WHITE, "normal", { rng: rng(2), persona: oneply({ three: 1, four: 0 }), memory }).run();
    expect(r.move).toBe(at(7, 7));
  });

  it("斜线的冲四可以看不见，横竖的看得见", () => {
    const diag = boardFrom(["", "", "", "", "....o..........", ".....x.........", "......x........", ".......x.......", "........x......", "", "", "..o.o.........."]);
    // 斜线 F10–I7 四个黑子，E11 被白挡了，J6 是连五点
    const hidden = new Search(diag, WHITE, "normal", { rng: rng(3), persona: oneply({ fourDiag: 1 }) }).run();
    expect(hidden.move).not.toBe(at(9, 9));
    const seen = new Search(diag, WHITE, "normal", { rng: rng(3), persona: oneply({ four: 1, fourDiag: 0 }) }).run();
    expect(seen.move).toBe(at(9, 9));
  });

  it("自己能连五就连五，再怎么漏看也一样", () => {
    const cells = boardFrom(["", "", "", "", "", ".....oooo......", "", "....xxx........"]);
    for (const r of GOMOKU) {
      const { level, persona } = rungSearch(r);
      const res = new Search(cells, WHITE, level, { rng: rng(5), now: fakeClock(), persona }).run();
      expect([at(4, 5), at(9, 5)], r.id).toContain(res.move);
    }
  });
});

describe("赢定了不送（§4.4）", () => {
  it("给了保得住的点就在那几个里挑（只看一步、看两步的都是）", () => {
    const cells = boardFrom(["", "", "", "", "", "", ".......o.......", "......x.x......", ".......o.......", ""]);
    const cands = new Board(cells).candidates(WHITE).map((c) => c.i);
    const safe = [cands[cands.length - 1], cands[3]];
    for (const id of ["G0", "G3", "G5", "G7"]) {
      const r = GOMOKU.find((x) => x.id === id)!;
      for (let seed = 0; seed < 4; seed++) {
        const res = new Search(cells, WHITE, "normal", { rng: rng(seed), now: fakeClock(), persona: r.persona, safe }).run();
        expect(safe, `${id} 种子 ${seed}`).toContain(res.move);
      }
    }
  });

  it("原来的三档不看 safe", () => {
    const cells = boardFrom(["", "", "", "", "", "", ".......o.......", "......x.x......", ".......o.......", ""]);
    const plain = new Search(cells, WHITE, "easy", { rng: rng(1) }).run().move;
    const withSafe = new Search(cells, WHITE, "easy", { rng: rng(1), safe: [0] }).run().move;
    expect(withSafe).toBe(plain);
  });
});

describe("梯子（web/rungs.js）", () => {
  it("分单调，相邻差 80–150，认真 = 1500", () => {
    expect(GOMOKU.find((r) => r.level === "normal")!.rating).toBe(1500);
    for (let i = 1; i < GOMOKU.length; i++) {
      const gap = GOMOKU[i].rating - GOMOKU[i - 1].rating;
      expect(gap, `${GOMOKU[i - 1].id} → ${GOMOKU[i].id}`).toBeGreaterThanOrEqual(80);
      expect(gap, `${GOMOKU[i - 1].id} → ${GOMOKU[i].id}`).toBeLessThanOrEqual(150);
    }
    expect(GOMOKU_QUALITY.beta).toHaveLength(4);
    expect(GOMOKU_QUALITY.sigmaQ30).toBeLessThanOrEqual(250);
  });

  it("同一级、同一个种子走出同样的棋（persona 也一样）", { timeout: 30_000 }, () => {
    for (const r of GOMOKU.filter((x) => x.persona)) {
      const game = () => {
        const g = newGame();
        const rand = rng(11);
        const memory = newMemory();
        while (!g.over && g.moves.length < 16) {
          const m = new Search(g.cells, g.turn, "normal", { rng: rand, now: fakeClock(), persona: r.persona, memory }).run().move;
          play(g, m % SIZE, Math.floor(m / SIZE));
        }
        return g.moves;
      };
      expect(game(), r.id).toEqual(game());
    }
  });
});

describe("「跟着你」里的让着你也看 safe（L2 的开关 ADAPTIVE_SAFE）", () => {
  it("G2 开着、G6 / G8 关着；persona 的几级一直看", () => {
    const byId = Object.fromEntries(GOMOKU.map((r) => [r.id, r]));
    expect(adaptiveSearch(byId.G2)).toEqual({ level: "easy", persona: null, safeLevel: true });
    expect(adaptiveSearch(byId.G6).safeLevel).toBe(false);
    expect(adaptiveSearch(byId.G8).safeLevel).toBe(false);
    expect(adaptiveSearch(byId.G4).safeLevel).toBe(false);
    expect(ADAPTIVE_SAFE.G2).toBe(true);
  });

  it("让着你给了 safe 又开了 safeLevel：只在那几步里挑；没开（手动选的让着你）照旧不看", () => {
    const cells = new Int8Array(SIZE * SIZE);
    cells[at(7, 7)] = BLACK;
    cells[at(8, 8)] = WHITE;
    const target = at(6, 9);
    for (let seed = 1; seed <= 5; seed++) {
      const on = new Search(cells, WHITE, "easy", { rng: rng(seed), safe: [target], safeLevel: true }).run().move;
      expect(on).toBe(target);
    }
    const off = [1, 2, 3, 4, 5].map((seed) => new Search(cells, WHITE, "easy", { rng: rng(seed), safe: [target] }).run().move);
    const plain = [1, 2, 3, 4, 5].map((seed) => new Search(cells, WHITE, "easy", { rng: rng(seed) }).run().move);
    expect(off).toEqual(plain);
  });
});
