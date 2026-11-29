// 「残局」的键盘光标：传给 board-view 的必须是 [x, y]（不是格子号）。
import { describe, expect, it } from "vitest";
import { createGomokuPuzzle } from "../web/gomoku-puzzle.js";
import { BANK } from "../src/puzzle.js";

const key = (k: string) => ({ key: k, preventDefault() {}, ctrlKey: false, metaKey: false, altKey: false });

async function ready() {
  const draws: any[] = [];
  const ctx = {
    canvas: { hidden: false },
    listBox: { hidden: true },
    view: { draw: (s: any) => draws.push(s), resize() {}, cellAt: (x: number, y: number) => [x, y] },
    send() {},
    render() {},
    reduced: () => true,
  };
  const g: any = createGomokuPuzzle(ctx as any);
  g.setData({ puzzle: BANK[0], level: BANK[0].level, done: 0, own: 0, total: BANK.length });
  for (let i = 0; i < 400 && g.snapshot().state !== "ready"; i++) await new Promise((r) => setTimeout(r, 10));
  expect(g.snapshot().state).toBe("ready");
  return { g, draws };
}

describe("残局：方向键光标", () => {
  it("方向键移动后，board-view 收到 [x, y]", async () => {
    const { g, draws } = await ready();
    g.drawBoard();
    expect(draws.at(-1).cursor).toBeNull();
    g.key(key("ArrowRight")); // 从天元 (7,7) 出发
    g.drawBoard();
    expect(draws.at(-1).cursor).toEqual([8, 7]);
    g.key(key("ArrowDown"));
    g.key(key("ArrowDown"));
    g.drawBoard();
    expect(draws.at(-1).cursor).toEqual([8, 9]);
    g.key(key("ArrowLeft"));
    g.drawBoard();
    expect(draws.at(-1).cursor).toEqual([7, 9]);
    g.key(key("ArrowUp"));
    g.drawBoard();
    expect(draws.at(-1).cursor).toEqual([7, 8]);
  });
});

describe("残局：做错了先摆着（照游历）", () => {
  it("错了：盘上摆着你那一手（朱笔划掉），上沿第二格说怎么回去；点一下、回车才回题面，摆着时点的那一下不算落子", async () => {
    const { g, draws } = await ready();
    // 点哪就是哪一格（cellAt 直接回 [x, y]）
    g.drawBoard();
    const start = Array.from(draws.at(-1).cells as ArrayLike<number>);
    const corner = [0, 14, 210, 224].find((c) => !start[c])!;
    const at: [number, number] = [corner % 15, Math.floor(corner / 15)];
    g.click(at[0], at[1]);
    expect(g.snapshot().errors).toBe(1);
    expect(g.modeLine()).toMatch(/点一下回到题面$/);
    g.drawBoard();
    const shown = draws.at(-1);
    expect(shown.strike).toBe(corner);
    expect(shown.cells[corner]).toBe(g.youColor());
    // 摆着时点棋盘：只回题面，不算一手、不算错
    g.click(7, 7);
    expect(g.snapshot().errors).toBe(1);
    expect(g.snapshot().played).toEqual([]);
    g.drawBoard();
    expect(draws.at(-1).strike).toBeUndefined();
    expect(Array.from(draws.at(-1).cells as ArrayLike<number>)).toEqual(start);
    // 再错一次，这回按回车回去
    g.click(at[0], at[1]);
    expect(g.snapshot().errors).toBe(2);
    g.drawBoard();
    expect(draws.at(-1).strike).toBe(corner);
    g.key(key("Enter"));
    g.drawBoard();
    expect(draws.at(-1).strike).toBeUndefined();
  });
});
