// 连珠禁手（web/renju.js）：正好五个不算禁手、长连、四四（两个方向、同一条线）、三三、假三三（挡住的、成活四那一点是禁手的）；
// 白棋不受限；她执黑开了 renju 不下禁手点、不开（或者 false）和原来一样。
import { describe, expect, it } from "vitest";
import { analyze, guidePick, suggest } from "../web/gomoku-analysis.js";
import { Search, bestMove } from "../web/gomoku-ai.js";
import { BLACK, WHITE, type Color } from "../web/gomoku-rules.js";
import { FORBID_NAME, forbidden, forbiddenPoints } from "../web/renju.js";
import { at, cellsAfter, GAME, rng } from "./helpers.js";

type Pt = [number, number];

/** 摆子：黑的一串、白的一串（[x, y]）。 */
function board(black: Pt[], white: Pt[] = []) {
  const cells = new Int8Array(225);
  for (const [x, y] of black) cells[at(x, y)] = BLACK;
  for (const [x, y] of white) cells[at(x, y)] = WHITE;
  return cells;
}

function fakeClock() {
  let t = 0;
  return () => (t += 1);
}

const P = at(7, 7);

describe("禁手", () => {
  it("名字", () => {
    expect(FORBID_NAME).toEqual({ long: "长连", "44": "四四", "33": "三三" });
  });

  it("三三：横、竖两个活三", () => {
    const cells = board([
      [5, 7],
      [6, 7],
      [7, 5],
      [7, 6],
    ]);
    expect(forbidden(cells, P)).toBe("33");
    // 跳三（x.x 再下中间那一点以外的）也算
    const split = board([
      [4, 7],
      [6, 7],
      [7, 5],
      [7, 6],
    ]);
    expect(forbidden(split, P)).toBe("33");
    expect(forbiddenPoints(cells)).toContain(P);
  });

  it("不改 cells；不是空格回 null", () => {
    const cells = board([
      [5, 7],
      [6, 7],
      [7, 5],
      [7, 6],
    ]);
    const before = Array.from(cells);
    forbidden(cells, P);
    forbiddenPoints(cells);
    expect(Array.from(cells)).toEqual(before);
    expect(forbidden(cells, at(5, 7))).toBeNull();
  });

  it("正好连成五个：同时是三三也不算禁手", () => {
    const threes: Pt[] = [
      [7, 5],
      [7, 6],
      [5, 5],
      [6, 6],
    ];
    expect(forbidden(board(threes), P)).toBe("33");
    const cells = board([...threes, [3, 7], [4, 7], [5, 7], [6, 7]]);
    expect(forbidden(cells, P)).toBeNull();
  });

  it("长连：六个以上是禁手；另一个方向正好五个就不算", () => {
    const row: Pt[] = [
      [2, 7],
      [3, 7],
      [4, 7],
      [5, 7],
      [6, 7],
      [8, 7],
    ];
    expect(forbidden(board(row), P)).toBe("long");
    const withFive = board([...row, [7, 3], [7, 4], [7, 5], [7, 6]]);
    expect(forbidden(withFive, P)).toBeNull();
  });

  it("四四：两个方向各一个四", () => {
    const cells = board(
      [
        [4, 7],
        [5, 7],
        [6, 7],
        [7, 4],
        [7, 5],
        [7, 6],
      ],
      [
        [3, 7],
        [7, 3],
      ],
    );
    expect(forbidden(cells, P)).toBe("44");
  });

  it("四四：同一条线上两个四（x.xxx.x、xx.xx.xx）", () => {
    // 第 3、5、6、9 列，下第 7 列
    const a = board([
      [3, 7],
      [5, 7],
      [6, 7],
      [9, 7],
    ]);
    expect(forbidden(a, P)).toBe("44");
    // xx.x[x].xx：第 2、3、5、8、9 列，下第 6 列
    const b = board([
      [2, 7],
      [3, 7],
      [5, 7],
      [8, 7],
      [9, 7],
    ]);
    expect(forbidden(b, at(6, 7))).toBe("44");
    // 活四（.xxxx.）只算一个四
    const open = board([
      [4, 7],
      [5, 7],
      [6, 7],
    ]);
    expect(forbidden(open, P)).toBeNull();
  });

  it("假三三：一个三被白子挡住、成不了活四，不是禁手", () => {
    const cells = board(
      [
        [5, 7],
        [6, 7],
        [7, 5],
        [7, 6],
      ],
      [[7, 4]],
    );
    expect(forbidden(cells, P)).toBeNull();
    // 贴着边也一样：竖着第 0、1 行，下第 2 行
    const edge = board([
      [7, 0],
      [7, 1],
      [5, 2],
      [6, 2],
    ]);
    expect(forbidden(edge, at(7, 2))).toBeNull();
  });

  it("假三三：成活四的那一点会长连，不算三", () => {
    // 横：第 2、5、6 列黑，下 P（第 7 列）→ x..xx[x]..
    const cells = board([
      [2, 7],
      [5, 7],
      [6, 7],
      [7, 5],
      [7, 6],
    ]);
    // 下第 4 列：左头第 3 列一下就六个，不是活四；下第 8 列：5–8 两头（第 4、9 列）都正好成五，是活四 → 横的是三
    expect(forbidden(cells, P)).toBe("33");
    // 第 9 列放白子：只剩下第 4 列，成的四左头会长连 → 横的不是三
    const blocked = board(
      [
        [2, 7],
        [5, 7],
        [6, 7],
        [7, 5],
        [7, 6],
      ],
      [[9, 7]],
    );
    expect(forbidden(blocked, P)).toBeNull();
  });

  it("三三往下查：成活四的那一点自己是禁手（四四），这个三不算", () => {
    // 横：第 5、6 列黑，第 9 列白 → 只有下第 4 列能成活四（4–7）
    const base: Pt[] = [
      [5, 7],
      [6, 7],
      [7, 5],
      [7, 6],
    ];
    expect(forbidden(board(base, [[9, 7]]), P)).toBe("33");
    // 第 4 列竖着再有 3 个黑子：下 (4, 7) 时横、竖两个四 → 四四，是禁手 → 横的三不算 → P 不是禁手
    const cells = board(
      [
        ...base,
        [4, 4],
        [4, 5],
        [4, 6],
      ],
      [[9, 7]],
    );
    expect(forbidden(cells, at(4, 7))).toBeNull(); // 没有 P 时 (4, 7) 只是一个四
    expect(forbidden(cells, P)).toBeNull();
  });

  it("白棋不受限：只看黑子", () => {
    const white = board(
      [],
      [
        [5, 7],
        [6, 7],
        [7, 5],
        [7, 6],
      ],
    );
    expect(forbidden(white, P)).toBeNull();
    expect(forbiddenPoints(white)).toEqual([]);
    // 她执白：开不开 renju 一样（双活三照下）
    const opts = () => ({ rng: rng(3), now: fakeClock() });
    const a = bestMove(white, WHITE, "normal", opts());
    const b = bestMove(white, WHITE, "normal", { ...opts(), renju: true });
    expect(b).toEqual(a);
  });

  it("远处空格很快跳过：空盘、一个子都没有禁手", () => {
    expect(forbiddenPoints(new Int8Array(225))).toEqual([]);
    expect(forbiddenPoints(board([[7, 7]]))).toEqual([]);
  });
});

// 黑：横 4–6、竖 4–6，一头各有白子 → 下 (7, 7) 是两个冲四（不限禁手时赢定了，连珠里是四四）
const DOUBLE_FOUR = board(
  [
    [4, 7],
    [5, 7],
    [6, 7],
    [7, 4],
    [7, 5],
    [7, 6],
  ],
  [
    [3, 7],
    [7, 3],
    [0, 14],
    [14, 0],
  ],
);

describe("她的算法开 renju", () => {
  it("执黑：不限禁手时下四四点，开了 renju 不下", { timeout: 30_000 }, () => {
    expect(forbidden(DOUBLE_FOUR, P)).toBe("44");
    for (const level of ["easy", "normal", "hard"] as const) {
      const free = bestMove(DOUBLE_FOUR, BLACK, level, { rng: rng(1), now: fakeClock() });
      expect(free.move).toBe(P);
      for (let seed = 0; seed < 4; seed++) {
        const r = bestMove(DOUBLE_FOUR, BLACK, level, { rng: rng(seed), now: fakeClock(), renju: true });
        expect(r.move).not.toBe(P);
        expect(forbidden(DOUBLE_FOUR, r.move)).toBeNull();
      }
    }
  });

  it("执黑：白的连五点黑去挡是禁手 → 挡不住，算输", () => {
    // 白斜着 (3,3)–(6,6)，(2,2) 黑挡住一头 → 白只差 (7, 7)，黑下那儿是四四
    const cells = Int8Array.from(DOUBLE_FOUR);
    for (const [x, y] of [
      [3, 3],
      [4, 4],
      [5, 5],
      [6, 6],
    ])
      cells[at(x, y)] = WHITE;
    cells[at(2, 2)] = BLACK;
    const free = bestMove(cells, BLACK, "normal", { rng: rng(1), now: fakeClock() });
    expect(free.move).toBe(P);
    const r = bestMove(cells, BLACK, "normal", { rng: rng(1), now: fakeClock(), renju: true });
    expect(r.note).toBe("lose");
    expect(r.move).not.toBe(P);
  });

  it("执白：冲四逼黑去挡禁手点，连续冲四认得出是赢", () => {
    const cells = Int8Array.from(DOUBLE_FOUR);
    for (const [x, y] of [
      [3, 3],
      [4, 4],
      [5, 5],
    ])
      cells[at(x, y)] = WHITE;
    cells[at(2, 2)] = BLACK;
    // 不限禁手时黑挡 (7, 7) 反成四四赢棋，白没有必胜
    const free = bestMove(cells, WHITE, "normal", { rng: rng(1), now: fakeClock() });
    expect(free.note).not.toBe("win");
    // 连珠：(6, 4) 冲四逼黑挡 (4, 6)，再 (6, 6) 冲四，黑挡 (7, 7) 是四四（或者先直接冲 (6, 6)）
    const r = bestMove(cells, WHITE, "normal", { rng: rng(1), now: fakeClock(), renju: true });
    expect(r.note).toBe("win");
    expect([at(6, 4), at(6, 6)]).toContain(r.move);
  });

  it("renju: false 和不传一样（走法、分、节点数都一样）", { timeout: 30_000 }, () => {
    const positions: [Int8Array, Color][] = [
      [DOUBLE_FOUR, BLACK],
      [DOUBLE_FOUR, WHITE],
      ...[4, 6, 8, 9].map((k): [Int8Array, Color] => [cellsAfter(GAME, k), k % 2 ? WHITE : BLACK]),
    ];
    for (const [cells, color] of positions) {
      for (const level of ["easy", "normal"] as const) {
        const a = bestMove(cells, color, level, { rng: rng(7), now: fakeClock() });
        const b = bestMove(cells, color, level, { rng: rng(7), now: fakeClock(), renju: false });
        expect(b).toEqual(a);
      }
    }
  });

  it("分析、推荐点、指导：开了 renju 黑不出禁手点", () => {
    const free = analyze(DOUBLE_FOUR, BLACK, { budgetMs: 1e9 });
    expect(free.ranked[0].i).toBe(P);
    const res = analyze(DOUBLE_FOUR, BLACK, { budgetMs: 1e9, renju: true });
    expect(res.ranked.length).toBeGreaterThan(0);
    expect(res.ranked.some((r) => r.i === P)).toBe(false);
    // 不限禁手的分析结果拿来推荐、指导：renju 时也滤掉
    expect(suggest(DOUBLE_FOUR, free, BLACK, 3, 200).map((s) => s.cell)).toContain(P);
    expect(suggest(DOUBLE_FOUR, free, BLACK, 3, 200, { renju: true }).map((s) => s.cell)).not.toContain(P);
    for (let seed = 0; seed < 6; seed++) {
      const pick = guidePick(DOUBLE_FOUR, BLACK, free, { allowWin: true, rng: rng(seed), renju: true });
      expect(forbidden(DOUBLE_FOUR, pick)).toBeNull();
    }
    // Search 实例上的开关
    expect(new Search(DOUBLE_FOUR, BLACK, "normal", { renju: true }).run().move).not.toBe(P);
  });
});
