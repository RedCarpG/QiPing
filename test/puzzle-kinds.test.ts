// 象棋、围棋的「残局」：插件那边各一份进度、核一遍（src/puzzle.ts），做题的共用壳（web/puzzle/view-shell.js）。都按节点数，不用真实时钟。
/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BANKS, PUZZLE_BOND_PER_DAY, emptyPuzzles, parsePuzzleMsg, parsePuzzles, pickPuzzle, progressOf, puzzleView, recordPuzzle } from "../src/puzzle.js";
import { createPuzzleShell } from "../web/puzzle/view-shell.js";
import { MatePuzzleRun, mainLine } from "../web/solvers/xiangqi.js";
import { Position, parseIccs, toOf } from "../web/xiangqi-rules.js";

const DAY = Date.UTC(2026, 0, 10, 12);
const xqLine = (p: (typeof BANKS)["xiangqi"][number]) => mainLine(p)!.map((m) => parseIccs(m));
const mine = (line: number[]) => line.filter((_, k) => k % 2 === 0);
const done = (game: "xiangqi" | "go", id: string, moves: number[], level = 0) => ({ game, id, moves, errors: 0, level, skipped: false });

describe("插件：象棋、围棋各一份进度", () => {
  it("五档都有题；围棋没有主线的那几道不出", () => {
    for (const g of ["xiangqi", "go"] as const) expect(new Set(BANKS[g].map((p) => p.level)).size, g).toBe(5);
    expect(BANKS.go.every((p) => p.line!.length % 2 === 1)).toBe(true);
  });

  it("照主线走核得过，乱走的不认；连对两道那种棋升一档，别的棋不动", () => {
    const d = emptyPuzzles();
    const two = BANKS.xiangqi.filter((p) => p.level === 1).slice(0, 2);
    expect(recordPuzzle(d, done("xiangqi", two[0].id, [0]), DAY)).toEqual({ ok: false, why: "replay" });
    expect(recordPuzzle(d, done("xiangqi", BANKS.go[0].id, [0]), DAY)).toEqual({ ok: false, why: "unknown" });
    for (const p of two) expect(recordPuzzle(d, done("xiangqi", p.id, mine(xqLine(p))), DAY).ok).toBe(true);
    expect([d.xiangqi.level, d.go.level, d.level]).toEqual([2, 1, 1]);
    const g = BANKS.go.find((p) => p.n === 2)!;
    expect(recordPuzzle(d, done("go", g.id, mine(g.line!)), DAY)).toMatchObject({ ok: true, own: true, first: true });
    expect(puzzleView(d, "go")).toMatchObject({ game: "go", done: 1, own: 1, total: BANKS.go.length });
    expect(puzzleView(d)).toMatchObject({ game: "gomoku", done: 0 });
  });

  it("默契一天的上限三种棋合着算", () => {
    const d = emptyPuzzles();
    const ps = BANKS.go.filter((p) => p.n === 1).slice(0, PUZZLE_BOND_PER_DAY);
    for (const p of ps) expect(recordPuzzle(d, done("go", p.id, mine(p.line!)), DAY)).toMatchObject({ bond: true });
    const x = BANKS.xiangqi[0];
    expect(recordPuzzle(d, done("xiangqi", x.id, mine(xqLine(x))), DAY)).toMatchObject({ first: true, bond: false });
  });

  it("以前只有五子棋的文件照样读得出；哪一份坏了只空那一份", () => {
    const old = { level: 3, streak: 1, done: { g1: { at: 5, own: true, tries: 2 } }, skipped: ["g2"], bondDay: { day: "2026-01-09", n: 2 } };
    const d = parsePuzzles(old);
    expect(d).toMatchObject(old);
    expect(d.xiangqi).toEqual(progressOf(emptyPuzzles(), "xiangqi"));
    expect(parsePuzzles({ ...old, xiangqi: 3, go: { level: 4 } })).toMatchObject({ level: 3, xiangqi: { level: 1 }, go: { level: 4 } });
    const full = JSON.parse(JSON.stringify(d));
    expect(parsePuzzles(full)).toEqual(d);
  });

  it("挑题各挑各的；消息里不认得的棋、超出棋盘的着法不收", () => {
    expect(pickPuzzle(emptyPuzzles(), { game: "xiangqi" })?.fen).toBeTruthy();
    expect(pickPuzzle(emptyPuzzles(), { game: "go" })?.region).toBeTruthy();
    expect(parsePuzzleMsg({ type: "puzzle-want" })).toMatchObject({ game: "gomoku" });
    expect(parsePuzzleMsg({ type: "puzzle-want", game: "chess" })).toBeNull();
    const line = xqLine(BANKS.xiangqi[0]);
    expect(parsePuzzleMsg({ type: "puzzle-done", game: "xiangqi", id: "x001", moves: line })).toMatchObject({ game: "xiangqi", moves: line });
    expect(parsePuzzleMsg({ type: "puzzle-done", game: "go", id: "gl-001", moves: [81] })).toBeNull();
  });
});

describe("做题的共用壳", () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance", "Date"] }));
  afterEach(() => void vi.useRealTimers());

  const two = BANKS.xiangqi.find((p) => p.n === 2)!;
  const line = xqLine(two);

  function open() {
    const sent: any[] = [];
    const drawn: any[] = [];
    const box = { hidden: false } as any;
    const sh = createPuzzleShell(
      { canvas: box, listBox: box, send: (m: any) => sent.push(m), render: () => sh?.drawBoard(), prefs: () => ({}), reduced: () => false },
      {
        game: "xiangqi",
        name: "象棋",
        unit: "步",
        side: "你执红",
        view: { flashAt() {} },
        run: (p: any) => new MatePuzzleRun(p),
        ask: (p: any) => `${p.n} 步`,
        rule: () => "",
        goal: () => "",
        hint: () => "先动车。",
        pointSay: "走这里。",
        point: (p: any) => [toOf(parseIccs(p.first))],
        line: () => line,
        after(run: any, moves: number[]) {
          const pos = new Position(run.pos.fen());
          for (const m of moves) pos.make(m);
          return Int8Array.from(pos.cells);
        },
        name1: () => "她应了。",
        cellOf: toOf,
        done: () => "将死了。",
        why: (_p: any, _r: any, _m: any, r: any) => r.why,
        input: (m: number) => m,
        clear() {},
        escape: () => false,
        cellAt: () => null,
        boardSide: () => "river",
        draw: (st: any) => drawn.push(st),
      },
    );
    sh.start();
    sh.setData({ game: "xiangqi", puzzle: two, done: 0, total: 2 });
    return { sh, sent, drawn };
  }

  it("走一步：先摆你那一步，她的隔一会儿再落；走完报给插件", async () => {
    const { sh, sent, drawn } = open();
    expect(sent[0]).toEqual({ type: "puzzle-want", game: "xiangqi" });
    sh.test.tap(line[0]);
    expect(drawn.at(-1)).toMatchObject({ moves: 1, last: line[0], live: false });
    await vi.advanceTimersByTimeAsync(2000);
    expect(drawn.at(-1)).toMatchObject({ moves: 2, last: line[1], live: true });
    sh.test.tap(line[2]);
    await vi.advanceTimersByTimeAsync(2000);
    expect(sh.snapshot()).toMatchObject({ state: "done", errors: 0 });
    expect(sent.at(-1)).toEqual({ type: "puzzle-done", game: "xiangqi", id: two.id, moves: [line[0], line[2]], errors: 0, level: 0, skipped: false });
    expect(recordPuzzle(emptyPuzzles(), sent.at(-1), DAY).ok).toBe(true);
  });

  it("走错：先摆着错的那一下，点一下回题面；第二次标第一步，第三次摆一遍", async () => {
    const { sh, sent } = open();
    const bad = (): number => sh.test && new MatePuzzleRun(two).solver.legal(0).find((m: number) => new MatePuzzleRun(two).play(m).key === "quiet")!;
    for (const want of [{ level: 1, marks: 0 }, { level: 2, marks: 1 }]) {
      sh.test.tap(bad());
      await vi.advanceTimersByTimeAsync(1000);
      const s = sh.snapshot();
      expect(s.level).toBe(want.level);
      expect(s.marks.length).toBe(want.marks);
      expect(s.oops).not.toBeNull();
      expect(s.played).toEqual([]);
      sh.test.tap(0);
      expect(sh.snapshot().oops).toBeNull();
      expect(sh.snapshot().errors).toBe(want.level);
    }
    sh.test.tap(bad());
    await vi.advanceTimersByTimeAsync(10_000);
    expect(sh.snapshot().demo).toMatchObject({ done: true, k: line.length });
    expect(sent.some((m) => m.type === "puzzle-stuck")).toBe(true);
    // 看过演示再做对：不算自己做出来
    sh.test.tap(0);
    sh.test.solve();
    expect(sent.at(-1)).toMatchObject({ type: "puzzle-done", level: 3 });
  });

  it("她还在应的时候换走：那一步落定、题留着，回来接着做", () => {
    const { sh } = open();
    sh.test.tap(line[0]);
    sh.stop();
    expect(sh.held()).toBe(true);
    expect(sh.snapshot().state).toBe("ready");
    sh.test.skip();
    expect(sh.held()).toBe(false);
  });
});
