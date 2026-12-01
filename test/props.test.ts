// 桌上的摆件放哪（web/feel-props.js）：棋罐、棋盒在棋盘旁边的桌面上，不压棋盘、不压纸签。
import { describe, expect, it } from "vitest";
import { propsFor, propsKey, type Prop } from "../web/feel-props.js";

const bowls = (l: Prop[]) => l.filter((p): p is Extract<Prop, { type: "bowl" }> => p.type === "bowl");

describe("桌上的摆件", () => {
  // 两边各一只棋罐：你那只（你执的那一色）在窗口右下角，她那只在左上角（左上那一簇下面）
  it("五子棋、围棋宽窗口：你那只罐在窗口右下角、她那只在左上角（让开左上那一簇）；都不伸进盘", () => {
    for (const kind of ["gomoku", "go"]) {
      const board = { x: 52, y: 20, s: 660 };
      const W = 900;
      const H = 700;
      for (const you of [1, 2] as const) {
        const l = bowls(propsFor({ kind, narrow: false, W, H, board, you }));
        const mine = l.find((p) => p.color === you)!;
        const hers = l.find((p) => p.color !== you)!;
        expect(hers.x + hers.r).toBeLessThanOrEqual(board.x);
        expect(hers.y - hers.r).toBeGreaterThanOrEqual(50);
        expect(mine.x - mine.r).toBeGreaterThanOrEqual(board.x + board.s);
        expect(mine.x - mine.r).toBeLessThan(W);
        expect(mine.y + mine.r).toBeLessThanOrEqual(H);
        expect(mine.y).toBeGreaterThan(H / 2);
      }
    }
  });

  it("两边桌面宽：整只都在画面里，挨着棋盘", () => {
    const board = { x: 230, y: 20, s: 660 };
    const W = 1120;
    const l = bowls(propsFor({ kind: "go", narrow: false, W, H: 700, board, you: 1 }));
    const b = l.find((p) => p.color === 2)!;
    const w = l.find((p) => p.color === 1)!;
    expect(b.x - b.r).toBeGreaterThanOrEqual(0);
    expect(board.x - (b.x + b.r)).toBeLessThanOrEqual(40);
    expect(w.x + w.r).toBeLessThanOrEqual(W);
    expect(w.x - w.r - (board.x + board.s)).toBeLessThanOrEqual(40);
  });

  it("窄窗口：两只罐在棋盘下面两角（你那只在右）；下面没地方就不放", () => {
    const board = { x: 12, y: 6, s: 330 };
    const l = bowls(propsFor({ kind: "gomoku", narrow: true, W: 353, H: 440, board, you: 1 }));
    expect(l).toHaveLength(2);
    expect(l[1].color).toBe(1);
    for (const p of l) expect(p.y).toBeGreaterThan(board.y + board.s);
    expect(l[0].x).toBeLessThan(board.x + board.s / 2);
    expect(l[1].x).toBeGreaterThan(board.x + board.s / 2);
    expect(propsFor({ kind: "gomoku", narrow: true, W: 353, H: 350, board })).toEqual([]);
  });

  // 两只棋盒：
  // 你那只装你吃的、在窗口右下角；她那只装她吃的、在左上角
  it("象棋：两只棋盒，你那只（装你吃的）在窗口右下角、她那只（装她吃的）在左上角；吃了子 key 就变（光照层重新合成）；窄窗口在棋盘下面两角", () => {
    const board = { x: 60, y: 20, s: 640 };
    const H = 700;
    const none = propsFor({ kind: "xiangqi", narrow: false, W: 900, H, board });
    expect(none.map((p) => p.type === "box" && p.who)).toEqual(["her", "you"]);
    expect(none[0].x).toBeLessThan(board.x);
    expect(none[0].y).toBeLessThan(H / 2);
    expect(none[1].x).toBeGreaterThan(board.x + board.s);
    expect(none[1].y).toBeGreaterThan(H / 2);
    const caps = [
      { face: "炮", red: false, dark: false, by: "you" as const },
      { face: "马", red: true, dark: false, by: "her" as const },
      { face: "卒", red: false, dark: false, by: "you" as const },
    ];
    const two = propsFor({ kind: "xiangqi", narrow: false, W: 900, H, board, caps });
    expect(two.map((p) => (p.type === "box" ? p.pieces.map((q) => q.face).join("") : ""))).toEqual(["马", "炮卒"]);
    expect(propsKey(two)).not.toBe(propsKey(none));
    const nb = { x: 12, y: 6, s: 330 };
    const n = propsFor({ kind: "xiangqi", narrow: true, W: 353, H: 440, board: nb, slips: { x: 120, y: 360, w: 110, h: 30 }, caps });
    expect(n).toHaveLength(2);
    expect(n.map((p) => p.type === "box" && p.who)).toEqual(["her", "you"]);
    expect(n[0].x).toBeLessThan(120);
    expect(n[1].x).toBeGreaterThan(230);
  });

  it("窄窗口象棋的两只盒子位置不跟着纸签走（下棋和复盘时纸签宽窄不一样，盒子不挪）", () => {
    const nb = { x: 12, y: 6, s: 330 };
    const at = (slips: { x: number; y: number; w: number; h: number }) => propsFor({ kind: "xiangqi", narrow: true, W: 353, H: 440, board: nb, slips }).map((p) => [p.x, p.y]);
    // 下棋：悔棋 · 认负 · 求和；复盘：上一手 · 下一手 · 再来一局（更宽）；开局就认输的复盘：只有再来一局（更窄）
    const play = at({ x: 75, y: 360, w: 200, h: 30 });
    expect(at({ x: 28, y: 360, w: 300, h: 30 })).toEqual(play);
    expect(at({ x: 130, y: 360, w: 100, h: 30 })).toEqual(play);
    // 各从窗口边露进来一截：左边那只的右沿在窗口里，右边那只的左沿在窗口里
    const n = propsFor({ kind: "xiangqi", narrow: true, W: 353, H: 440, board: nb });
    for (const p of n) if (p.type === "box") expect(p.x - p.w / 2 < 0 || p.x + p.w / 2 > 353).toBe(true);
  });

  it("棋盘没摆（课表、地图）不放", () => {
    expect(propsFor({ kind: "go", narrow: false, W: 766, H: 700, board: null })).toEqual([]);
  });
});
