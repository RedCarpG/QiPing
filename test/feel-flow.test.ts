// 局面变了碰到效果层拿着的子（web/feel-hand.js 的 settleTouched）：先把那几下跳到最后，不出现两颗一样的子。
import { afterEach, describe, expect, it } from "vitest";
import { settleTouched, useFeel } from "../web/feel-hand.js";

function setup() {
  const lifted = new Map<number, number>();
  const ended: string[] = [];
  let finished = 0;
  useFeel({ finish: () => (finished++, lifted.clear(), true) });
  const drop = (name: string, cells: number[]) => {
    for (const c of cells) lifted.set(c, (lifted.get(c) ?? 0) + 1);
    return {
      end() {
        ended.push(name);
        for (const c of cells) {
          const k = (lifted.get(c) ?? 0) - 1;
          if (k > 0) lifted.set(c, k);
          else lifted.delete(c);
        }
      },
    };
  };
  return { lifted, ended, drop, finished: () => finished };
}

describe("settleTouched", () => {
  afterEach(() => useFeel(null));

  it("拿着的格子里的子换了（将走开了）：board-view 的那几下跳到最后", () => {
    const s = setup();
    const drops = [s.drop("check", [4, 13])];
    const before = [0, 0, 0, 0, 5, 0, 0, 0, 0, 0, 0, 0, 0, 3];
    const after = [0, 0, 0, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3];
    expect(settleTouched({ lifted: s.lifted, drops, before, after })).toBe(true);
    expect(s.ended).toEqual(["check"]);
    expect(drops).toEqual([]);
    expect(s.lifted.size).toBe(0);
    expect(s.finished()).toBe(0);
  });

  it("没碰到拿着的格子（她下在别处）：不动", () => {
    const s = setup();
    const drops = [s.drop("drop", [4])];
    const before = [0, 0, 0, 0, 1, 0];
    const after = [0, 2, 0, 0, 1, 0];
    expect(settleTouched({ lifted: s.lifted, drops, before, after })).toBe(false);
    expect(s.ended).toEqual([]);
    expect(drops.length).toBe(1);
  });

  it("选着的子是挂着的：走它不算；它同时被别的一下拿着才算", () => {
    const s = setup();
    s.lifted.set(7, 1);
    const before = [0, 0, 0, 0, 0, 0, 0, 9];
    const after = [0, 0, 9, 0, 0, 0, 0, 0];
    expect(settleTouched({ lifted: s.lifted, drops: [], before, after, held: 7 })).toBe(false);
    const drops = [s.drop("push", [7])];
    expect(settleTouched({ lifted: s.lifted, drops, before, after, held: 7 })).toBe(true);
    expect(s.ended).toEqual(["push"]);
  });

  it("不是 board-view 自己的那几下还拿着：整个效果层 finish", () => {
    const s = setup();
    s.lifted.set(2, 1);
    expect(settleTouched({ lifted: s.lifted, drops: [], before: [0, 0, 1], after: [0, 0, 0] })).toBe(true);
    expect(s.finished()).toBe(1);
  });

  it("第一次画（还没有上一次）：不动", () => {
    const s = setup();
    s.lifted.set(2, 1);
    expect(settleTouched({ lifted: s.lifted, drops: [], before: [], after: [0, 0, 1] })).toBe(false);
  });
});
