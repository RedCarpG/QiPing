// 五子棋题（R1，docs/board-games/journey-design.md §4.3、plan-done.md §9）：求解器（web/solvers/gomoku.js）、题库（web/puzzles/gomoku-win.json）、
// 一道题的判法（PuzzleRun）、插件那边的进度和默契（src/puzzle.ts）。都按节点数，不用真实时钟。
import { describe, expect, it } from "vitest";
import { PuzzleRun, Solver, cellOf, mainLine, nameOf, replay, solverOf, verify, type PuzzleSpec } from "../web/solvers/gomoku.js";
import { PAGE_NODES } from "../web/gomoku-puzzle.js";
import { BANK, PUZZLE_BOND_PER_DAY, emptyPuzzles, parsePuzzleMsg, parsePuzzles, pickPuzzle, recordPuzzle, type WinPuzzle } from "../src/puzzle.js";

/** 四角各放一颗白子（只是让局面不空；彼此离得远，不成形）。 */
const FAR = "A1 A15 O1 O15";
const spec = (o: Partial<PuzzleSpec> & { b: string; w: string }): PuzzleSpec => ({ turn: "b", kind: "vcf", n: 3, ...o });
const names = (xs: number[] | null | undefined) => (xs ?? []).map(nameOf);

/**
 * 几个教科书上的基本杀法（连珠的术语：四三、四四、连续冲四、三三；RIF 的规则和术语表都这么叫）。
 * 摆法是照定义手摆的（公开题集 renju.se 的 RIF 习题在这个云端环境里连不上，见 CHANGELOG / 结束报告）。
 */
describe("求解器：基本杀法", () => {
  it("四三：K8 冲四（成五点 L8）同时竖着成活三，3 手（冲四题）；第一手唯一", () => {
    const p = spec({ b: "H8 I8 J8 K9 K10", w: `G8 ${FAR}` });
    const s = solverOf(p);
    expect(s.distance(9)).toBe(3);
    expect(names(s.winners(3))).toEqual(["K8"]);
    expect(verify({ ...p, first: "K8" }).ok).toBe(true);
    // 主线：K8 冲四，她挡 L8；K11 成活四，她挡一头，另一头连五
    expect(names(mainLine(p))).toEqual(["K8", "L8", "K11", "K12", "K7"]);
  });

  it("连续冲四：两条路都 3 手（K9 先、K8 先都行）——第一手不唯一，证题时要报出来", () => {
    const p = spec({ b: "H8 I8 J8 K10 K11 I7 H6", w: "G8 K12 G5 A1 B1 C1 O15" });
    const s = solverOf(p);
    expect(s.distance(9)).toBe(3);
    expect(names(s.winners(3)).sort()).toEqual(["K8", "K9"]);
    const v = verify(p);
    expect(v.ok).toBe(false);
    expect(v.problems.join()).toContain("能赢的第一手有 2 个");
  });

  it("四四：K8 一下两个冲四，2 手；连珠里黑的四四是禁手，赢不了", () => {
    const p = spec({ b: "H8 I8 J8 K9 K10 K11", w: `G8 K12 ${FAR}`, n: 2 });
    expect(solverOf(p).distance(9)).toBe(2);
    expect(solverOf({ ...p, renju: true }).distance(9)).toBe(null);
  });

  it("三三：只许冲四赢不了；活三也算时 J8 双活三，3 手；连珠里黑的三三是禁手", () => {
    const p = spec({ b: "H8 I8 J9 J10", w: FAR, kind: "vct" });
    expect(solverOf({ ...p, kind: "vcf" }).distance(9)).toBe(null);
    const s = solverOf(p);
    expect(s.distance(3)).toBe(3);
    expect(names(s.winners(3))).toEqual(["J8"]);
    expect(solverOf({ ...p, renju: true }).distance(3)).toBe(null);
  });

  it("连珠：白冲四，黑要挡的那一点是三三禁手，挡不了——白 2 手赢；不讲禁手时黑挡得住", () => {
    const p = spec({ b: "G9 H9 J10 J11 O4 I10", w: `K8 L7 M6 ${FAR}`, turn: "w", n: 2 });
    expect(solverOf({ ...p, renju: true }).distance(9)).toBe(2);
    expect(solverOf(p).distance(2)).toBe(null);
  });

  it("她有冲四时只能先挡；挡的那一手不逼她就不算", () => {
    // 白 L10–L13 冲四（L14 被黑堵住，成五点只有 L9）：黑有四三的机会也得先挡
    const q = spec({ b: "H8 I8 J8 K9 K10 L14", w: `G8 L10 L11 L12 L13 ${FAR}` });
    const t = solverOf(q);
    expect(t.fivePoints(2).map(nameOf)).toEqual(["L9"]);
    // 挡 L9 不成冲四也不成活三：冲四题里这一路不算赢
    expect(t.distance(5)).toBe(null);
  });

  it("节点超了上限回 undefined（unknown），不猜", () => {
    const hard = BANK.reduce((a, b) => ((b.nodes ?? 0) > (a.nodes ?? 0) ? b : a));
    const s = solverOf(hard, { nodeLimit: 10 });
    expect(s.distance(hard.n)).toBe(undefined);
    expect(verify(hard, { nodeLimit: 10 }).ok).toBe(null);
  });
});

/**
 * 对照：守方一步都不剪（盘上每个空格都试）的笨办法，和求解器的结论一样（只在小的题上跑：3 手的活三题、≤ 5 手的冲四题各几道）。
 * 全题库的对照在本机跑过（结束报告里写了数）。
 */
function brute(s: Solver, n: number): boolean {
  const a = s.att;
  const d = s.def;
  if (n <= 0) return false;
  if (s.fivePoints(a).length) return true;
  const df = s.fivePoints(d);
  if (df.length >= 2) return false;
  let moves: number[];
  if (df.length === 1) {
    const p = df[0];
    s.put(p, a);
    const ok = s.fivePoints(a).length > 0 || (s.mode === "vct" && n - 1 >= 2 && hasDouble(s));
    s.take(p);
    if (!ok) return false;
    moves = [p];
  } else {
    if (n < 2) return false;
    moves = [];
    for (let m = 0; m < 225; m++) if (s.cells[m] === 0 && ["four", "three", "double"].includes(String(s.kindOf(m, n)))) moves.push(m);
  }
  for (const m of moves) {
    s.put(m, a);
    let ok = true;
    if (s.fivePoints(d).length) ok = false;
    else
      for (let c = 0; c < 225 && ok; c++) {
        if (s.cells[c] !== 0) continue;
        s.put(c, d);
        ok = brute(s, n - 1);
        s.take(c);
      }
    s.take(m);
    if (ok) return true;
  }
  return false;
}
const hasDouble = (s: Solver) => {
  for (let q = 0; q < 225; q++) if (s.cells[q] === 0 && s.kindOf(q, 9) === "double") return true;
  return false;
};

describe("题库（web/puzzles/gomoku-win.json）", () => {
  it("有几百道，五档都有题以外至少四档有题、两种都有", () => {
    expect(BANK.length).toBeGreaterThanOrEqual(300);
    const levels = new Set(BANK.map((p) => p.level));
    expect(levels.size).toBeGreaterThanOrEqual(4);
    expect(new Set(BANK.map((p) => p.kind))).toEqual(new Set(["vcf", "vct"]));
    expect(new Set(BANK.map((p) => p.id)).size).toBe(BANK.length);
  });

  it("每一道都复查通过：N 手内赢、N − 1 不行、第一手唯一而且是题里写的；页面里再证在节点上限以内", () => {
    const bad: string[] = [];
    for (const p of BANK) {
      const v = verify(p, { nodeLimit: PAGE_NODES });
      if (!v.ok) bad.push(`${p.id}：${v.problems.join("；")}`);
      else if (v.nodes > PAGE_NODES) bad.push(`${p.id}：${v.nodes} 个节点`);
    }
    expect(bad).toEqual([]);
  }, 120_000);

  it("主线照着走能在 N 手内连五，第一手是题里那一手", { timeout: 30_000 }, () => {
    for (const p of BANK.filter((_, k) => k % 7 === 0)) {
      const line = mainLine(p)!;
      expect(nameOf(line[0])).toBe(p.first);
      const mine = line.filter((_, k) => k % 2 === 0);
      expect(mine.length).toBeLessThanOrEqual(p.n);
      expect(replay(p, mine)).toBe(true);
    }
  });

  it("和守方不剪的笨办法对得上（几道小题）", () => {
    const sample = [...BANK.filter((p) => p.kind === "vct" && p.n === 3).slice(0, 3), ...BANK.filter((p) => p.kind === "vcf" && p.n >= 4 && p.n <= 5).slice(0, 3)];
    expect(sample.length).toBe(6);
    for (const p of sample) {
      const s = solverOf(p, { nodeLimit: 1e9 });
      expect([p.id, brute(s, p.n)]).toEqual([p.id, true]);
      expect([p.id, brute(s, p.n - 1)]).toEqual([p.id, false]);
    }
  }, 120_000);
});

describe("残局怎么判（PuzzleRun）", () => {
  const vcf = BANK.find((p) => p.kind === "vcf" && p.n >= 4)!;
  const vct = BANK.find((p) => p.kind === "vct" && p.n === 3)!;

  it("照主线下：她每步挡的和主线一样，最后连五", () => {
    const line = mainLine(vcf)!;
    const run = new PuzzleRun(vcf);
    for (let k = 0; k < line.length; k += 2) {
      const r = run.move(line[k]);
      expect(r.ok).toBe(true);
      if (k + 2 < line.length) expect(r.ok && r.reply).toBe(line[k + 1]);
      else expect(r.ok && r.done).toBe(true);
    }
  });

  it("不逼的闲着不认；冲四题里下活三说「要一直冲四」", () => {
    const run = new PuzzleRun(vcf);
    // 离子都远的一个空格
    const far = [0, 14, 210, 224, 7, 105].find((i) => run.cells[i] === 0)!;
    const r = run.move(far);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.key).toBe("quiet");
  });

  it("不对的那一路：她挑躲得开的应，你剩下的手数赢不了", () => {
    const s = solverOf(vct);
    const first = cellOf(vct.first);
    // 别的逼着（冲四、活三）都赢不了（第一手唯一）
    const others: number[] = [];
    for (let m = 0; m < 225; m++) {
      if (m === first || s.cells[m] !== 0) continue;
      const k = s.kindOf(m, vct.n);
      if (k === "four" || k === "three") others.push(m);
    }
    expect(others.length).toBeGreaterThan(0);
    for (const m of others.slice(0, 4)) {
      const run = new PuzzleRun(vct);
      const r = run.move(m);
      expect(r.ok).toBe(false);
      expect(["refuted", "slow"]).toContain(!r.ok && r.key);
      // 拿回去了：棋盘回到题面
      expect(run.played).toEqual([]);
    }
  });

  it("重放核对：主线的那几手对，多一手、少一手、乱下都不对", () => {
    const line = mainLine(vcf)!;
    const mine = line.filter((_, k) => k % 2 === 0);
    expect(replay(vcf, mine)).toBe(true);
    expect(replay(vcf, mine.slice(0, -1))).toBe(false);
    expect(replay(vcf, [...mine.slice(0, -1), 0])).toBe(false);
    expect(replay(vcf, "x")).toBe(false);
  });

  it("同一道题她的应每次一样（页面、插件同一步）", () => {
    const a = mainLine(vct);
    const b = mainLine(vct);
    expect(a).toEqual(b);
    expect(names(a)).toEqual(vct.line.split(" "));
  });
});

describe("插件：挑题、记进度、默契（src/puzzle.ts）", () => {
  const at = new Date(2026, 10, 17, 10).getTime();

  it("按档挑没做过的；休息时不超过第 2 档；避开刚做的那一道", () => {
    const d = emptyPuzzles();
    d.level = 4;
    expect(pickPuzzle(d)!.level).toBe(4);
    expect(pickPuzzle(d, { brk: true })!.level).toBeLessThanOrEqual(2);
    const first = pickPuzzle(d)!;
    expect(pickPuzzle(d, { avoid: first.id })!.id).not.toBe(first.id);
  });

  it("做完核对：照主线下的才记；第一次做完给默契，一天最多 3 道；同一道第二次不给", () => {
    const d = emptyPuzzles();
    const list = BANK.filter((p) => p.level === 1).slice(0, PUZZLE_BOND_PER_DAY + 1);
    const movesOf = (p: WinPuzzle) => mainLine(p)!.filter((_, k) => k % 2 === 0);
    // 乱报的不认
    expect(recordPuzzle(d, { id: list[0].id, moves: [0], errors: 0, level: 0, skipped: false }, at)).toEqual({ ok: false, why: "replay" });
    const outs = list.map((p) => recordPuzzle(d, { id: p.id, moves: movesOf(p), errors: 0, level: 0, skipped: false }, at));
    expect(outs.map((o) => o.ok && !o.skipped && o.bond)).toEqual([true, true, true, false]);
    const again = recordPuzzle(d, { id: list[0].id, moves: movesOf(list[0]), errors: 0, level: 0, skipped: false }, at + 86_400_000);
    expect(again.ok && !again.skipped && again.bond).toBe(false);
    expect(Object.keys(d.done).length).toBe(list.length);
  });

  it("难度：自己做对两道升一档；看了演示、跳过降一档", () => {
    const d = emptyPuzzles();
    d.level = 2;
    const two = BANK.filter((p) => p.level === 2).slice(0, 3);
    const movesOf = (p: WinPuzzle) => mainLine(p)!.filter((_, k) => k % 2 === 0);
    recordPuzzle(d, { id: two[0].id, moves: movesOf(two[0]), errors: 2, level: 1, skipped: false }, at);
    const up = recordPuzzle(d, { id: two[1].id, moves: movesOf(two[1]), errors: 0, level: 0, skipped: false }, at);
    expect(up.ok && !up.skipped && up.levelUp).toBe(true);
    expect(d.level).toBe(3);
    recordPuzzle(d, { id: two[2].id, moves: movesOf(two[2]), errors: 3, level: 3, skipped: false }, at);
    expect(d.level).toBe(2);
    recordPuzzle(d, { id: BANK[0].id, moves: [], errors: 0, level: 3, skipped: true }, at);
    expect(d.level).toBe(1);
    expect(d.skipped).toContain(BANK[0].id);
  });

  it("坏文件、坏消息", () => {
    expect(parsePuzzles({ level: 9, done: { w001: { at: "x" } }, skipped: [1, "w002"] })).toMatchObject({ level: 1, done: {}, skipped: ["w002"] });
    expect(parsePuzzleMsg({ type: "puzzle-done", id: "w001", moves: [300] })).toBe(null);
    expect(parsePuzzleMsg({ type: "puzzle-done", id: "w001", moves: [1, 2], errors: 1, level: 2 })).toEqual({ type: "puzzle-done", game: "gomoku", id: "w001", moves: [1, 2], errors: 1, level: 2, skipped: false });
    expect(parsePuzzleMsg({ type: "puzzle-want", brk: true, avoid: "../x" })).toEqual({ type: "puzzle-want", game: "gomoku", brk: true, avoid: null });
  });
});
