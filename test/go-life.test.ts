// 局部死活 go-life.js（G2a，docs/primer.md §3.0、第五课「眼」、第六课「活」）。
// 形都是围棋入门书上的基本死活形：直三、弯三点中间；直四、弯四活；方四死；丁四、刀把五、梅花五点要点；角上的曲四是劫（中国规则）。
// 来源：Sensei's Library「Killable eyeshapes」「Bent four in the corner」「False eye」词条；《围棋入门》（各家入门书都是这几个形）。
// 摆法：黑棋占左上角或上边，四周被白墙围住（白墙外面是空的，气很多），区域 = 黑棋围住的空点。
import { describe, expect, it } from "vitest";
import { BLACK, Game, WHITE, cellOf, coordName } from "../web/go-rules.js";
import { MAX_NODES, eyeStatus, solveLife } from "../web/go-life.js";

const EMPTY_ROW = ".........";
/** 字符画（只写上面几行，下面补空行）→ Game（setup），轮到 turn。 */
function from(top: string[], turn: number = BLACK): Game {
  const rows = [...top, ...Array(9 - top.length).fill(EMPTY_ROW)];
  const black: number[] = [];
  const white: number[] = [];
  rows.forEach((r, y) => [...r].forEach((ch, x) => (ch === "x" ? black : ch === "o" ? white : []).push(y * 9 + x)));
  return new Game({ size: 9, setup: { black, white, turn } });
}
/** 黑棋围住的空点（上面几行里、不挨着白子、在第一行白子的左边）。 */
function eyeSpace(top: string[]): string[] {
  const wall = top[0].indexOf("o");
  const out: string[] = [];
  top.forEach((r, y) =>
    [...r].forEach((ch, x) => {
      if (ch !== "." || x >= wall) return;
      const nb = [top[y - 1]?.[x], top[y + 1]?.[x], r[x - 1], r[x + 1]];
      if (nb.includes("o")) return;
      out.push(coordName(y * 9 + x, 9));
    }),
  );
  return out;
}
const names = (cells: number[]) => cells.map((c) => coordName(c, 9)).sort();

/** 基本形：名字、字符画、黑先的结论和要点、白先的结论和要点。 */
const SHAPES: { name: string; rows: string[]; black: [string, string[]]; white: [string, string[]] }[] = [
  { name: "直三", rows: ["x...xo...", "xxxxxo...", "oooooo..."], black: ["alive", ["C9"]], white: ["dead", ["C9"]] },
  { name: "弯三（角上）", rows: ["..xo.....", ".xxo.....", "xxxo.....", "oooo....."], black: ["alive", ["A9"]], white: ["dead", ["A9"]] },
  { name: "直四", rows: ["x....xo..", "xxxxxxo..", "ooooooo.."], black: ["alive", ["C9", "D9"]], white: ["alive", []] },
  { name: "方四", rows: ["..xo.....", "..xo.....", "xxxo.....", "oooo....."], black: ["dead", []], white: ["dead", []] },
  { name: "丁四", rows: ["x...xo...", "xx.xxo...", "xxxxxo...", "oooooo..."], black: ["alive", ["C9"]], white: ["dead", ["C9"]] },
  { name: "刀把五", rows: ["x...xo...", "xx..xo...", "xxxxxo...", "oooooo..."], black: ["alive", ["C9", "C8", "D9"]], white: ["dead", ["C9"]] },
  { name: "梅花五", rows: ["xx.xxo...", "x...xo...", "xx.xxo...", "oxxxoo...", "ooooo...."], black: ["alive", ["C8"]], white: ["dead", ["C8"]] },
];

describe("局部死活：基本形", () => {
  for (const s of SHAPES) {
    it(`${s.name}：黑先${s.black[0] === "alive" ? "活" : "死"}，白先${s.white[0] === "alive" ? "活" : "死"}`, () => {
      const region = eyeSpace(s.rows);
      for (const [turn, [status, vital]] of [
        [BLACK, s.black],
        [WHITE, s.white],
      ] as const) {
        const r = solveLife(from(s.rows, turn), { region, defender: BLACK });
        expect(r.status).toBe(status);
        // 要点：白先杀、黑先活的那几手（死形、活形「随便下都一样」的不查要点）
        if (vital.length) expect(names(r.best.filter((c) => c >= 0))).toEqual([...vital].sort());
        expect(r.nodes).toBeLessThan(MAX_NODES);
      }
    });
  }

  it("直四：白先哪一手都杀不了；黑自己下在边上（变直三）就死", () => {
    const rows = SHAPES[2].rows;
    const r = solveLife(from(rows, WHITE), { region: eyeSpace(rows), defender: BLACK });
    expect(r.moves.every((m) => m.status === "alive")).toBe(true);
    const b = solveLife(from(rows, BLACK), { region: eyeSpace(rows), defender: BLACK });
    const st = Object.fromEntries(b.moves.map((m) => [m.cell < 0 ? "停" : coordName(m.cell, 9), m.status]));
    expect(st).toMatchObject({ B9: "dead", E9: "dead", C9: "alive", D9: "alive", 停: "alive" });
  });

  it("角上的曲四：白先是劫（中国规则，劫材多的赢）；黑先补一手活", () => {
    const rows = ["...xo....", ".xxxo....", "xxxxo....", "ooooo...."];
    const region = ["A9", "B9", "C9", "A8"];
    const w = solveLife(from(rows, WHITE), { region, defender: BLACK });
    expect(w.status).toBe("ko");
    expect(names(w.best)).toEqual(["B9"]);
    const b = solveLife(from(rows, BLACK), { region, defender: BLACK });
    expect(b.status).toBe("alive");
    // 黑不管（脱先）：白能打劫
    expect(b.moves.find((m) => m.cell < 0)!.status).toBe("ko");
  });

  it("直三已经被白点了中间：黑先也死", () => {
    const g = from(["x.o.xo...", "xxxxxo...", "oooooo..."], BLACK);
    const r = solveLife(g, { region: ["B9", "C9", "D9"], defender: BLACK });
    expect(r.status).toBe("dead");
  });

  it("局面带着的劫：轮到的一方第一手不能马上提回", () => {
    // 白刚在 D5 提了劫：白 D5 只剩 E5 一口气，黑不能马上在 E5 提回，白接上就活；不带劫的话黑一手提掉
    const setup = { black: ["D6", "C5", "D4"], white: ["D5", "E6", "F5", "E4"], ko: "E5", turn: BLACK };
    const opts = { region: ["E5"], target: ["D5"], defender: WHITE, open: true };
    expect(solveLife(new Game({ size: 9, setup }), opts).status).toBe("alive");
    expect(solveLife(new Game({ size: 9, setup: { ...setup, ko: null } }), opts).status).toBe("dead");
    // 白先（不是被禁的那一方）：白接上
    expect(solveLife(new Game({ size: 9, setup }), { ...opts, toPlay: WHITE }).status).toBe("alive");
  });

  it("目标的气不全在区域里：抛错（外气要写进区域）", () => {
    expect(() => solveLife(from(["x...xo...", "xxxxx....", "ooooo...."]), { region: ["B9", "C9", "D9"], defender: BLACK })).toThrow(/outside region/);
  });

  it("节点上限：超了是 unknown，不瞎猜", () => {
    const rows = ["x......xo", "x......xo", "xxxxxxxxo", "ooooooooo"];
    const r = solveLife(from(rows, WHITE), { region: eyeSpace(rows), defender: BLACK, maxNodes: 50 });
    expect(r.status).toBe("unknown");
  });

  // 看节点数（确定的），不看真的毫秒（机器忙就抖）：现在最多的一题 478 个节点，本机约 6 毫秒；真的耗时 bench/go-analysis-bench.mjs life 量
  it("最慢的一题（启蒙那种：≤ 6 个空点）几十毫秒以内：不超过 2000 个节点", () => {
    let worst = 0;
    for (const s of SHAPES)
      for (const turn of [BLACK, WHITE]) {
        const r = solveLife(from(s.rows, turn), { region: eyeSpace(s.rows), defender: BLACK });
        worst = Math.max(worst, r.nodes);
      }
    expect(worst).toBeLessThanOrEqual(2000);
  });
});

describe("真眼、假眼", () => {
  const E = EMPTY_ROW;
  const g9 = (rows: string[]) => {
    const black: number[] = [];
    const white: number[] = [];
    rows.forEach((r, y) => [...r].forEach((ch, x) => (ch === "x" ? black : ch === "o" ? white : []).push(y * 9 + x)));
    return new Game({ size: 9, setup: { black, white } });
  };
  const cases: [string, string[], string, string][] = [
    ["角上，一块棋围着", [".x.......", "xx.......", E, E, E, E, E, E, E], "A9", "real"],
    ["边上，斜角都是黑的", ["x.x......", "xxx......", E, E, E, E, E, E, E], "B9", "real"],
    ["边上，斜角一颗白子（C8）：连不上，假眼", ["x.x......", ".xo......", E, E, E, E, E, E, E], "B9", "false"],
    ["边上，C9 被叫吃：白提得掉，假眼", ["x.xo.....", ".xo......", E, E, E, E, E, E, E], "B9", "false"],
    ["中间，斜角两颗白子：假眼", [E, E, E, "...ox....", "...x.x...", "....xo...", E, E, E], "E5", "false"],
    ["中间，斜角两个空点：白占一个黑占另一个，真眼", [E, E, E, "....xx...", "...x.x...", "...xx....", E, E, E], "E5", "real"],
    ["四周不全是黑子：不是眼", [E, E, E, "....x....", "...x.....", "....x....", E, E, E], "E5", "none"],
  ];
  for (const [name, rows, pt, want] of cases)
    it(name, () => {
      const g = g9(rows);
      expect(eyeStatus(g, cellOf(pt, 9)!, BLACK)).toBe(want);
    });

  it("Board.isEye（近似）在这几个形上和搜索一致（判题用搜索，不用它）", () => {
    const g = g9(cases[5][1]);
    expect(g.board.isEye(g.board.pt(cellOf("E5", 9)!), BLACK)).toBe(true);
    const h = g9(cases[4][1]);
    expect(h.board.isEye(h.board.pt(cellOf("E5", 9)!), BLACK)).toBe(false);
    // 边上斜角一颗白子：isEye 说「不是」（边上一个都不许），搜索也说假眼
    const k = g9(cases[2][1]);
    expect(k.board.isEye(k.board.pt(cellOf("B9", 9)!), BLACK)).toBe(false);
  });
});
