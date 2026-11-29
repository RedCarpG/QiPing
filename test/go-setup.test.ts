// Game 的 setup（G2a，docs/primer.md §5.1）：从摆好的局面开始。规则照常：提子、禁入（自杀）、劫、全局同形、悔棋退到摆好的局面。
import { describe, expect, it } from "vitest";
import { BLACK, Game, PASS, WHITE, cellOf, coordName } from "../web/go-rules.js";

/** 字符画 → setup（x 黑、o 白）。 */
function setupOf(rows: string[]) {
  const n = rows.length;
  const black: number[] = [];
  const white: number[] = [];
  rows.forEach((r, y) => [...r].forEach((ch, x) => (ch === "x" ? black : ch === "o" ? white : []).push(y * n + x)));
  return { black, white };
}
const at = (g: Game, name: string) => cellOf(name, g.size)!;

describe("摆局面", () => {
  it("坐标、格子号都认；轮到谁、贴目照给的", () => {
    const g = new Game({ size: 9, komi: 0.5, setup: { black: ["E5", 0], white: ["D4"], turn: WHITE } });
    expect(g.turn).toBe(WHITE);
    expect(g.komi).toBe(0.5);
    expect(g.cells[at(g, "E5")]).toBe(BLACK);
    expect(g.cells[0]).toBe(BLACK);
    expect(g.cells[at(g, "D4")]).toBe(WHITE);
    expect(g.moves).toEqual([]);
    expect(g.captures).toEqual([0, 0]);
    // 给了 setup 就不摆让子
    expect(new Game({ size: 9, handicap: 4, setup: { black: ["E5"] } }).handicap).toBe(0);
  });

  it("13、19 路照样能摆", () => {
    for (const [size, corner] of [
      [13, "N13"],
      [19, "T19"],
    ] as const) {
      const g = new Game({ size, setup: { black: ["A1", "K10"], white: [corner] } });
      expect(g.cells[at(g, "A1")]).toBe(BLACK);
      expect(g.cells[at(g, "K10")]).toBe(BLACK);
      expect(g.cells[at(g, corner)]).toBe(WHITE);
      expect(g.play(at(g, "B1"))).toBe(true);
    }
  });

  it("摆错了抛错：没气的块、同一点两种颜色、劫点上有子、位置不对", () => {
    // 角上黑子被两颗白子围死
    expect(() => new Game({ size: 9, setup: { black: ["A9"], white: ["B9", "A8"] } })).toThrow(/without liberties/);
    expect(() => new Game({ size: 9, setup: { black: ["E5"], white: ["E5"] } })).toThrow(/both colors/);
    expect(() => new Game({ size: 9, setup: { black: ["E5"], ko: "E5" } })).toThrow(/ko point/);
    expect(() => new Game({ size: 9, setup: { black: ["Z9"] } })).toThrow(/bad point/);
    expect(() => new Game({ size: 9, setup: { black: [81] } })).toThrow(/bad point/);
  });

  it("提子：摆好的白子被叫吃，黑一手提掉", () => {
    const g = new Game({ size: 9, setup: { black: ["D5", "E6", "E4"], white: ["E5"] } });
    expect(g.play(at(g, "F5"))).toBe(true);
    expect(g.moves[0].captured).toEqual([at(g, "E5")]);
    expect(g.cells[at(g, "E5")]).toBe(0);
    expect(g.captures).toEqual([1, 0]);
  });

  it("禁入：自杀点下不了，能提子的「自杀点」能下", () => {
    // 白围着的一个空点 A9（B9、A8 白）：黑不能下
    const g = new Game({ size: 9, setup: { white: ["B9", "A8"], black: ["E5"] } });
    expect(g.whyIllegal(at(g, "A9"))).toBe("suicide");
    // 白 B9、A8 各自只剩 A9 一口气：黑下 A9 提掉两颗，能下
    const h = new Game({ size: 9, setup: { white: ["B9", "A8"], black: ["C9", "B8", "A7"] } });
    expect(h.whyIllegal(at(h, "A9"))).toBeNull();
    h.play(at(h, "A9"));
    expect(h.moves[0].captured.sort((a, b) => a - b)).toEqual([at(h, "B9"), at(h, "A8")].sort((a, b) => a - b));
  });

  it("劫：摆好的局面带着劫，第一手不能马上提回；找一手劫材以后能提", () => {
    // 白刚在 D5 提了黑 E5（劫）：黑不能马上在 E5 提回
    const setup = { black: ["D6", "C5", "D4"], white: ["D5", "E6", "F5", "E4"], ko: "E5", turn: BLACK };
    const g = new Game({ size: 9, setup });
    expect(g.koCell).toBe(at(g, "E5"));
    expect(g.whyIllegal(at(g, "E5"))).toBe("ko");
    expect(g.play(at(g, "J1"))).toBe(true); // 劫材
    expect(g.play(at(g, "J9"))).toBe(true); // 白应
    expect(g.whyIllegal(at(g, "E5"))).toBeNull();
    g.play(at(g, "E5"));
    expect(g.moves.at(-1)!.captured).toEqual([at(g, "D5")]);
    // 白也不能马上提回（劫是 Board 自己算的）
    expect(g.whyIllegal(at(g, "D5"))).toBe("ko");
    // 不给 ko：黑可以直接提
    const h = new Game({ size: 9, setup: { ...setup, ko: null } });
    expect(h.whyIllegal(at(h, "E5"))).toBeNull();
  });

  it("全局同形从摆好的局面算起", () => {
    const g = new Game({ size: 9, setup: { black: ["D6", "C5", "D4"], white: ["D5", "E6", "F5", "E4"], turn: BLACK } });
    const start = g.board.key();
    expect(g.seen.has(start)).toBe(true);
    // 黑提 D5 → 白在 D5 提回会回到摆好的局面：简单劫先挡住
    g.play(at(g, "E5"));
    expect(g.whyIllegal(at(g, "D5"))).toBe("ko");
  });

  it("悔棋退到摆好的局面（包括劫和轮到谁）", () => {
    const g = new Game({ size: 9, setup: { black: ["D6", "C5", "D4"], white: ["D5", "E6", "F5", "E4"], ko: "E5", turn: BLACK } });
    const before = [...g.cells];
    g.play(at(g, "J1"));
    g.play(at(g, "J9"));
    g.play(at(g, "E5"));
    g.undo();
    g.undo();
    g.undo();
    expect(g.undo()).toBe(false);
    expect([...g.cells]).toEqual(before);
    expect(g.turn).toBe(BLACK);
    expect(g.whyIllegal(at(g, "E5"))).toBe("ko");
  });

  it("停一手、数子照常（摆好的终局）", () => {
    // 9 路：左边四列黑（C 列是黑的地）、右边五列白（H 列是白的地），没有死子
    const rows = Array.from({ length: 9 }, () => "xx.xooo.o");
    const g = new Game({ size: 9, setup: setupOf(rows) });
    expect(g.play(PASS)).toBe(true);
    expect(g.play(PASS)).toBe(true);
    expect(g.over).toBe(true);
    const s = g.score();
    expect(s.black).toBe(36);
    expect(s.white).toBe(45 + 7.5);
    expect(s.winner).toBe(WHITE);
    expect(coordName(g.setup!.black[0], 9)).toBe("A9");
  });

  it("没给 setup 的局和以前一样（G1 的行为不变）", () => {
    const a = new Game({ size: 9, handicap: 3 });
    expect(a.setup).toBeNull();
    expect(a.turn).toBe(WHITE);
    expect(a.cells.filter((c) => c === BLACK)).toHaveLength(3);
    const b = new Game({ size: 9 });
    expect(b.turn).toBe(BLACK);
    expect(b.koCell).toBeNull();
    expect([...b.cells].every((c) => c === 0)).toBe(true);
  });
});
