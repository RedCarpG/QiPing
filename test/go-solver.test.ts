// 围棋死活题的求解器（R4，web/solvers/go.js）：几个书上的形结论对（直三、弯三、丁四、刀把五、梅花五、板六……），
// 「净」不算劫、劫单独标、第一手唯一、深度、页面那一套（一手一手核、她最难缠的应、透视）。都按节点数，不用钟。
import { describe, expect, it } from "vitest";
import { GoLifeSolver, GoPuzzleRun, analyze, checkGoPuzzle, mainLine, type GoPuzzle } from "../web/solvers/go.js";
import { coordName } from "../web/go-rules.js";

const N = 9;
/** 图：X 黑、O 白、. 区域里的空点、- 区域外的空点（左上角是 A9）。you 先走（黑）。 */
function pic(rows: string[], goal: "kill" | "live"): Omit<GoPuzzle, "n" | "first"> {
  const black: number[] = [];
  const white: number[] = [];
  const region: number[] = [];
  rows.forEach((r, y) =>
    [...r].forEach((ch, x) => {
      const c = y * N + x;
      if (ch === "X") black.push(c);
      if (ch === "O") white.push(c);
      if (ch === ".") region.push(c);
    }),
  );
  return { size: N, black, white, region, you: 1, goal };
}
const names = (cells: number[]) => cells.map((c) => coordName(c, N));

describe("死活：书上的形", () => {
  it("直三：黑先杀点中间（B9），一手定；黑先活也是 B9", () => {
    const k = analyze(pic(["...OX", "OOOOX", "XXXXX"], "kill"))!;
    expect(names(k.ok)).toEqual(["B9"]);
    expect(k.depth).toBe(1);
    expect(k.ko).toEqual([]);
    const l = analyze(pic(["...XO", "XXXXO", "OOOOO"], "live"))!;
    expect(names(l.ok)).toEqual(["B9"]);
    expect(l.depth).toBe(1);
  });

  it("弯三（角上）：点角上那一点（A9，挨着另两点）；直四两头有两处，不是题（黑先杀不了）", () => {
    expect(names(analyze(pic(["..OX", ".OOX", "OOXX", "XXX-"], "kill"))!.ok)).toEqual(["A9"]);
    const four = analyze(pic(["....OX", "OOOOOX", "XXXXXX"], "kill"))!;
    expect(four.ok).toEqual([]);
  });

  it("丁四：点丁字的心（C9，挨着另三点）", () => {
    // 眼位 B9 C9 D9 C8
    const a = analyze(pic(["O...OX", "OO.OOX", "XOOOXX", "-XXX--"], "kill"))!;
    expect(names(a.ok)).toEqual(["C9"]);
  });

  it("刀把五（角上）：点 B9（挨着三个的那一点），黑先杀两手定；白先活也是 B9", () => {
    const k = analyze(pic(["...OX", "..OOX", "OOOX-", "XXXX-"], "kill"))!;
    expect(names(k.ok)).toEqual(["B9"]);
    expect(k.depth).toBe(2);
    const l = analyze(pic(["...XO", "..XXO", "XXXO-", "OOOO-"], "live"))!;
    expect(names(l.ok)).toEqual(["B9"]);
  });

  it("梅花五（边上）：点中间", () => {
    // 眼位 C9 D9 E9 D8 + D9 上面没有（边上）：十字去掉上面那一臂
    const a = analyze(pic(["XO...OX", "XOO.OOX", "XXOOOXX", "--XXX--"], "kill"))!;
    expect(names(a.ok)).toEqual(["D9"]);
  });

  it("板六（角上）：没有外气是死（黑先杀，B8），一口外气是劫，两口外气活", () => {
    const zero = analyze(pic(["...OX", "...OX", "OOOOX", "XXXX-"], "kill"))!;
    expect(names(zero.ok)).toEqual(["B8"]);
    expect(zero.ko.length).toBeGreaterThan(0);
    const one = analyze(pic(["...O.X", "...OXX", "OOOOX-", "XXXX--"], "kill"))!;
    expect(one.ok).toEqual([]);
    expect(names(one.ko)).toEqual(["B9"]);
    const two = analyze(pic(["...O.X", "...O.X", "OOOOXX", "XXXX--"], "kill"))!;
    expect(two.ok).toEqual([]);
    expect(two.ko).toEqual([]);
  });

  it("目标的气不在区域里：摆不出来（抛错）", () => {
    expect(() => new GoLifeSolver(pic(["...OX", "OOOO-", "XXXXX"], "kill"))).toThrow(/liberty outside region/);
  });
});

describe("页面那一套：一手一手核、她的应、透视", () => {
  const bulky = { ...pic(["...OX", "..OOX", "OOOX-", "XXXX-"], "kill"), n: 2, first: 1 } as GoPuzzle;

  it("主线：B9，她应，再一手定", () => {
    const line = mainLine(bulky)!;
    expect(names([line[0]])).toEqual(["B9"]);
    expect(line.length).toBe(3);
    const run = new GoPuzzleRun(bulky);
    expect(run.play(line[0])).toMatchObject({ ok: true, done: false, reply: line[1] });
    expect(run.left).toBe(1);
    expect(run.play(line[2])).toMatchObject({ ok: true, done: true });
  });

  it("下错：说为什么、标她破的那一手；区域外、有子的点不算错", () => {
    const run = new GoPuzzleRun(bulky);
    const wrong = run.play(0); // A9
    expect(wrong).toMatchObject({ ok: false, key: "wrong" });
    expect(typeof wrong.refute).toBe("number");
    expect(run.play(80)).toMatchObject({ ok: false, illegal: true });
    expect(run.play(3)).toMatchObject({ ok: false, illegal: true });
    expect(run.played).toEqual([]);
  });

  it("透视：你下 B9 她怎么应（不改局面）", () => {
    const run = new GoPuzzleRun(bulky);
    const g = run.peek(1);
    let x = g.next();
    while (!x.done) x = g.next();
    expect(x.value).toMatchObject({ ok: true });
    expect(run.played).toEqual([]);
  });

  it("复查函数：对的题过，改了第一手、深度就不过", () => {
    expect(checkGoPuzzle(bulky)).toEqual({ ok: true });
    expect(checkGoPuzzle({ ...bulky, first: 0 }).ok).toBe(false);
    expect(checkGoPuzzle({ ...bulky, n: 3 }).ok).toBe(false);
  });
});
