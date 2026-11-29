// 五子棋的规则：黑先、轮流、连五赢（长连也算）、下满和棋、悔棋。
import { describe, expect, it } from "vitest";
import { BLACK, SIZE, WHITE, coordName, legal, newGame, play, undo } from "../web/gomoku-rules.js";

describe("五子棋规则", () => {
  it("黑先、轮流下，下过的格子不能再下", () => {
    const g = newGame();
    expect(g.turn).toBe(BLACK);
    expect(play(g, 7, 7)).toBe(true);
    expect(g.turn).toBe(WHITE);
    expect(legal(g, 7, 7)).toBe(false);
    expect(play(g, 7, 7)).toBe(false);
    expect(play(g, 15, 0)).toBe(false);
  });

  it("横、竖、斜连五赢，赢的那一串记下来；赢了就不能再下", () => {
    for (const [dx, dy] of [
      [1, 0],
      [0, 1],
      [1, 1],
      [1, -1],
    ]) {
      const g = newGame();
      for (let k = 0; k < 5; k++) {
        play(g, 5 + dx * k, 7 + dy * k); // 黑
        if (k < 4) play(g, 0, k * 2); // 白随便下在角上
      }
      expect(g.winner).toBe(BLACK);
      expect(g.over).toBe(true);
      expect(g.line).toHaveLength(5);
      expect(play(g, 14, 14)).toBe(false);
    }
  });

  it("四个不算赢；长连（六个）也算赢（不做禁手）", () => {
    const g = newGame();
    for (const x of [0, 1, 2, 4, 5]) {
      play(g, x, 7);
      play(g, x, 0);
    }
    expect(g.over).toBe(false);
    play(g, 3, 7);
    expect(g.winner).toBe(BLACK);
    expect(g.line).toHaveLength(6);
  });

  it("悔棋退一步：格子空了、轮回去、输赢清掉", () => {
    const g = newGame();
    for (let k = 0; k < 4; k++) {
      play(g, k, 7);
      play(g, k, 0);
    }
    play(g, 4, 7);
    expect(g.over).toBe(true);
    undo(g);
    expect(g.over).toBe(false);
    expect(g.winner).toBe(0);
    expect(g.turn).toBe(BLACK);
    expect(legal(g, 4, 7)).toBe(true);
  });

  it("下满了算和棋", () => {
    const g = newGame();
    // 按 2×2 一块交替的花样铺满，谁都连不成五
    const color = (x: number, y: number) => ((Math.floor(x / 2) + y) % 2 === 0 ? BLACK : WHITE);
    const blacks: [number, number][] = [];
    const whites: [number, number][] = [];
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) (color(x, y) === BLACK ? blacks : whites).push([x, y]);
    // 黑多一个子：最后一手是黑
    expect(blacks.length - whites.length).toBe(1);
    while (blacks.length) {
      play(g, ...blacks.shift()!);
      if (whites.length) play(g, ...whites.shift()!);
    }
    expect(g.over).toBe(true);
    expect(g.winner).toBe(0);
  });

  it("坐标写法：左上角 A15，天元 H8", () => {
    expect(coordName(0)).toBe("A15");
    expect(coordName(7 * SIZE + 7)).toBe("H8");
  });
});
