// 「残局」的键盘光标：传给 board-view 的必须是 [x, y]（不是格子号）。
import { afterEach, describe, expect, it, vi } from "vitest";
import { createGomokuPuzzle } from "../web/gomoku-puzzle.js";
import { BANK } from "../src/puzzle.js";
import { cellOf } from "../web/solvers/gomoku.js";

const key = (k: string) => ({ key: k, preventDefault() {}, ctrlKey: false, metaKey: false, altKey: false });

async function ready(opts: { reduced?: boolean; view?: Record<string, unknown> } = {}) {
  const draws: any[] = [];
  const motion = { reduced: opts.reduced ?? true };
  const ctx = {
    canvas: { hidden: false },
    listBox: { hidden: true },
    view: { draw: (s: any) => draws.push(s), resize() {}, cellAt: (x: number, y: number) => [x, y], ...opts.view },
    send() {},
    render() {},
    reduced: () => motion.reduced,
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

describe("残局：你那颗先落下，她的隔一会儿再落", () => {
  afterEach(() => vi.useRealTimers());

  it("下对一手：先只多你那一颗（last 是你那一手），到点她那一颗再摆上；没摆上之前点棋盘不算", async () => {
    const { g, draws } = await ready({ reduced: false });
    vi.useFakeTimers();
    g.drawBoard();
    const n0 = draws.at(-1).moves;
    const first = cellOf(BANK[0].first);
    g.click(first % 15, Math.floor(first / 15));
    g.drawBoard();
    expect(draws.at(-1).moves).toBe(n0 + 1);
    expect(draws.at(-1).last).toBe(first);
    expect(draws.at(-1).hand).toBeNull();
    // 她还没应：点哪都不算一手
    g.click(0, 0);
    expect(g.snapshot().played.length).toBe(2);
    vi.advanceTimersByTime(1000);
    g.drawBoard();
    expect(draws.at(-1).moves).toBe(n0 + 2);
    expect(draws.at(-1).last).not.toBe(first);
    expect(draws.at(-1).cells[draws.at(-1).last]).not.toBe(g.youColor());
  });

  it("下错：先落你那颗、不划；到点朱笔划掉", async () => {
    const { g, draws } = await ready({ reduced: false });
    vi.useFakeTimers();
    g.drawBoard();
    const n0 = draws.at(-1).moves;
    const start = Array.from(draws.at(-1).cells as ArrayLike<number>);
    const corner = [0, 14, 210, 224].find((c) => !start[c])!;
    g.click(corner % 15, Math.floor(corner / 15));
    g.drawBoard();
    expect(draws.at(-1).moves).toBe(n0 + 1);
    expect(draws.at(-1).last).toBe(corner);
    expect(draws.at(-1).strike).toBeNull();
    vi.advanceTimersByTime(1000);
    g.drawBoard();
    expect(draws.at(-1).strike).toBe(corner);
  });
});

describe("残局：换一道时先收子、再摆子", () => {
  it("下一道：上一道的子交给棋盘收（sweep，盘已经空了），下一道画上以后交给棋盘摆（lay）一次；第一次进来不摆", async () => {
    const calls: { what: string; cells: number[] }[] = [];
    const view = {
      sweep: (c: ArrayLike<number>) => calls.push({ what: "sweep", cells: Array.from(c) }),
      lay: (c: ArrayLike<number>) => calls.push({ what: "lay", cells: Array.from(c) }),
    };
    const { g, draws } = await ready({ view });
    g.drawBoard();
    expect(calls).toEqual([]);
    const before = Array.from(draws.at(-1).cells as ArrayLike<number>);
    // 跳过这道（没做完就换，和「下一道」同一条路）
    g.act(2);
    expect(calls.map((c) => c.what)).toEqual(["sweep"]);
    expect(calls[0].cells).toEqual(before);
    g.drawBoard();
    expect(Array.from(draws.at(-1).cells as ArrayLike<number>).every((c) => c === 0)).toBe(true);
    // 插件给了下一道：画上以后摆一次，再画不再摆
    const nextP = BANK.find((p) => p.id !== BANK[0].id)!;
    g.setData({ puzzle: nextP, level: nextP.level, done: 0, own: 0, total: BANK.length });
    g.drawBoard();
    g.drawBoard();
    expect(calls.map((c) => c.what)).toEqual(["sweep", "lay"]);
    expect(calls[1].cells).toEqual(Array.from(draws.at(-1).cells as ArrayLike<number>));
  });
});
