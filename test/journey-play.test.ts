// 游历的编排（src/journey-play.ts，docs/board-games/speech-ui-code.md §5）：她什么时候用模型说、什么时候说台词，一趟打下来模型最多几句（没有 nextLeg 时
// 一趟当一局，硬上限 16 句）；默契照 §3.1「闯关」那一行加；关了再开她说「接着来」；主线有 nextLeg 时一关开头调一次。
import { accessOf } from "../src/access.js";
import { tmpDir } from "./tmp-dir.js";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { emptyBond, type BondData } from "../src/bond.js";
import { JourneyStore } from "../src/journey.js";
import { createJourneyHost } from "../src/journey-play.js";
import { LevelGame, PuzzleLevel } from "../web/journey/level.js";
import { activeCards, choices, levelRules, puzzleRules } from "../web/journey/run.js";
import { cellOf, mainLine } from "../web/solvers/gomoku.js";

const dir = tmpDir("journey-play-");
afterAll(() => rmSync(dir, { recursive: true, force: true }));
let n = 0;

function host(o: { stage?: number; nextLeg?: () => void; seed?: number } = {}) {
  const store = new JourneyStore(join(dir, `j${++n}.json`), { report: () => {}, now: () => 0 });
  const posts: any[] = [];
  const lines: string[] = [];
  const speaks: { kind: string; weight?: string; fallback?: unknown }[] = [];
  const rounds: string[] = [];
  const bond: BondData = emptyBond();
  let t = 1_700_000_000_000;
  const h = createJourneyHost({
    cirra: { log: { info() {}, warn() {}, error() {} }, games: (o.nextLeg ? { nextLeg: o.nextLeg } : {}) as never },
    store,
    post: (m) => posts.push(m),
    now: () => (t += 60_000),
    seed: () => o.seed ?? 5,
    access: () => accessOf({ stage: o.stage ?? 1, unlocked: [] }),
    bond: () => bond,
    saveBond: () => {},
    sendBond: () => {},
    line: (id) => (lines.push(id), id),
    speak: (req) => void speaks.push(req as never),
    round: (s) => void rounds.push(s),
    setContext: () => {},
    leave: () => {},
  });
  const last = () => posts.filter((p) => p.type === "journey").at(-1).view;
  return { h, store, posts, lines, speaks, rounds, bond, last };
}

/** 照规则「赢」一关的事件：题照主线做；一盘她下角上的闲着（插件只核规则和输赢）。 */
function winLog(run: any): { log: unknown[]; moves: number } {
  const spec = run.level.spec;
  if (spec.type === "puzzle") {
    for (const p of spec.candidates) {
      const rules = puzzleRules(run, p);
      const lv = new PuzzleLevel(p, rules);
      const line = mainLine({ ...p, n: lv.run.p.n }, lv.solver);
      if (!line) continue;
      for (let k = 0; k < line.length && !lv.over; k += 2) lv.move(line[k]);
      if (lv.result === "win") return { log: lv.log, moves: lv.yours.length, id: p.id } as never;
    }
    throw new Error("没有做得出的题");
  }
  const g = new LevelGame(spec, levelRules(run));
  const mine = ["F8", "G8", "H8", "I8", "J8", "K8", "L8"].map(cellOf).filter((i) => !g.whyNot(i));
  // 离得远、彼此隔一格的点（谁也连不成）
  const far = [1, 3, 13, 15].flatMap((row) => "ACEGIKMO".split("").map((c) => cellOf(`${c}${row}`)));
  let k = 0;
  let f = 0;
  while (!g.over) {
    if (g.turn === g.you) g.play(spec.survive ? far.filter((x) => !g.whyNot(x))[0] : mine[k++]);
    else g.herPlay(far.filter((x) => !g.whyNot(x, g.her)).at(-1)!);
    if (++f > 80) throw new Error("下不完");
  }
  if (g.result !== "win") throw new Error(`没赢：${g.why}`);
  return { log: g.log, moves: g.yourMoves };
}

describe("游历的编排（§5）", () => {
  it("没到「熟识」不开；到了出发：开头一句模型（must），台词兜底", () => {
    const a = host({ stage: 0 });
    a.h.onMessage({ type: "journey-open" });
    expect(a.last().open).toBe(false);
    const b = host();
    b.h.onMessage({ type: "journey-start", serious: 0 });
    b.h.onMessage({ type: "journey-pick", id: null, drop: null });
    expect(b.speaks[0]).toMatchObject({ kind: "opening", weight: "must", fallback: { kind: "journey-start" } });
    expect(b.last().active.phase).toBe("map");
  });

  it("一趟打通：模型的句数 ≤ 16（开头、一盘结束、关主、结束），题只说台词；默契：每关 +1、关主 +2、打通 +3、第一次打通 +3", () => {
    const a = host({ seed: 12 });
    a.h.onMessage({ type: "journey-start", serious: 0 });
    a.h.onMessage({ type: "journey-pick", id: null, drop: null });
    for (let guard = 0; guard < 30; guard++) {
      const run = a.store.data.active;
      if (!run) break;
      if (run.phase === "map") a.h.onMessage({ type: "journey-choose", node: choices(run)[0] });
      else if (run.phase === "pick") a.h.onMessage({ type: "journey-pick", id: null, drop: null });
      else if (run.phase === "tea") a.h.onMessage({ type: "journey-tea", drop: null, pass: true });
      else if (run.phase === "stall") a.h.onMessage({ type: "journey-stall", id: null, drop: null });
      else if (run.phase === "level") {
        const w = winLog(run) as { log: unknown[]; moves: number; id?: string };
        if (w.id) a.h.onMessage({ type: "journey-puzzle", id: w.id });
        a.h.onMessage({ type: "journey-finish", result: "win", why: "", log: w.log, ms: 120_000, board: null, moves: w.moves, trapped: false });
      }
    }
    expect(a.store.data.active).toBeNull();
    expect(a.store.data.history.at(-1)?.why).toBe("clear");
    expect(a.speaks.length).toBeLessThanOrEqual(16);
    expect(a.speaks[0].kind).toBe("opening");
    expect(a.speaks.at(-1)!.kind).toBe("ending");
    expect(a.rounds.length).toBe(1);
    const levels = a.bond.flow.filter((e) => e.ev === "level").reduce((s, e) => s + e.pts, 0);
    const plays = a.store.data.history.at(-1)!.levels;
    expect(levels).toBe(plays + 1); // 关主那关算两关
    expect(a.bond.flow.some((e) => e.ev === "journey" && e.pts === 3)).toBe(true);
    expect(a.bond.firsts).toContain("journey:gomoku");
    // 题过了只说台词
    expect(a.lines).toContain("journey-pass");
    // 局外：打通解锁下一档「险途」
    expect(a.store.data.stats.seriousMax).toBe(1);
  });

  it("「她话少」：只有关主那关和开头结尾叫模型", () => {
    const a = host({ seed: 12 });
    a.h.onMessage({ type: "journey-start", serious: 0 });
    a.h.onMessage({ type: "journey-pick", id: null, drop: null });
    a.store.data.active = { ...a.store.data.active!, cards: ["hush"] };
    for (let guard = 0; guard < 30; guard++) {
      const run = a.store.data.active;
      if (!run) break;
      if (run.phase === "map") a.h.onMessage({ type: "journey-choose", node: choices(run)[0] });
      else if (run.phase === "pick") a.h.onMessage({ type: "journey-pick", id: null, drop: null });
      else if (run.phase === "tea") a.h.onMessage({ type: "journey-tea", drop: null, pass: true });
      else if (run.phase === "stall") a.h.onMessage({ type: "journey-stall", id: null, drop: null });
      else if (run.phase === "level") {
        const w = winLog(run) as { log: unknown[]; moves: number; id?: string };
        if (w.id) a.h.onMessage({ type: "journey-puzzle", id: w.id });
        a.h.onMessage({ type: "journey-finish", result: "win", why: "", log: w.log, ms: 60_000, board: null, moves: w.moves, trapped: false });
      }
    }
    expect(a.speaks.map((s) => s.kind)).toEqual(["opening", "moment", "ending"]);
  });

  it("关了再开（一关下到一半）：她说「接着来」；主线有 nextLeg 时一关开头调一次", () => {
    let legs = 0;
    const a = host({ nextLeg: () => legs++ });
    a.h.onMessage({ type: "journey-start", serious: 0 });
    a.h.onMessage({ type: "journey-pick", id: null, drop: null });
    a.h.onMessage({ type: "journey-choose", node: "0-0" });
    expect(legs).toBe(1);
    const run = a.store.data.active!;
    const p = run.level!.spec.candidates![0];
    a.h.onMessage({ type: "journey-puzzle", id: p.id });
    a.h.onMessage({ type: "journey-progress", log: [["x", 0], ["r"]], ms: 30_000 });
    // 关掉再开（新的 host 读同一个文件）
    const again = createJourneyHost({ cirra: { log: { info() {}, warn() {}, error() {} }, games: {} as never }, store: new JourneyStore(a.store["file"].path, { report: () => {}, now: () => 0 }), post: () => {}, now: () => 0, seed: () => 1, access: () => accessOf({ stage: 1, unlocked: [] }), bond: () => a.bond, saveBond() {}, sendBond() {}, line: (id) => (a.lines.push(`again:${id}`), id), speak: () => {}, round: () => {}, setContext: () => {}, leave: () => {} });
    again.onMessage({ type: "journey-open" });
    expect(a.lines).toContain("again:journey-resume");
    expect(activeCards(run)).toEqual([]);
  });

  it("捉弄的坑、急性子催、卡池多了一张：台词", () => {
    const a = host();
    a.h.onMessage({ type: "journey-start", serious: 0 });
    a.h.onMessage({ type: "journey-pick", id: null, drop: null });
    a.h.onMessage({ type: "journey-choose", node: "0-0" });
    a.h.onMessage({ type: "journey-moment", key: "trap" });
    a.h.onMessage({ type: "journey-moment", key: "hurry" });
    expect(a.lines).toEqual(expect.arrayContaining(["journey-trap", "journey-hurry"]));
    // 没过、到此为止：走完了一趟（放弃不算），卡池多一张「投石」（石阵的另一半）
    a.h.onMessage({ type: "journey-finish", result: "lose", why: "", log: [], ms: 1000, board: null, moves: 0, trapped: false });
    expect(a.lines).toContain("journey-fail");
    a.h.onMessage({ type: "journey-quit" });
    expect(a.store.data.unlocked).toContain("toss");
  });
});

describe("游历的编排：象棋（R3）", () => {
  function xqHost(stage = 3) {
    const store = new JourneyStore(join(dir, `x${++n}.json`), { report: () => {}, now: () => 0 });
    const posts: any[] = [];
    const lines: string[] = [];
    const speaks: { kind: string; event?: string; fallback?: { kind: string } }[] = [];
    const h = createJourneyHost({
      cirra: { log: { info() {}, warn() {}, error() {} }, games: {} as never },
      store,
      game: "xiangqi",
      post: (m) => posts.push(m),
      now: () => 1_700_000_000_000,
      seed: () => 9,
      access: () => accessOf({ stage, unlocked: [] }),
      bond: () => emptyBond(),
      saveBond: () => {},
      sendBond: () => {},
      line: (id) => (lines.push(id), id),
      speak: (req) => void speaks.push(req as never),
      round: () => {},
      setContext: () => {},
      leave: () => {},
    });
    return { h, store, posts, lines, speaks };
  }

  it("推给页面的带 game；出发那句说是象棋；护短、藏车翻出来说台词", () => {
    const x = xqHost();
    x.h.onMessage({ type: "journey-open", game: "xiangqi" });
    expect(x.posts.at(-1)).toMatchObject({ type: "journey", game: "xiangqi", view: { game: "xiangqi", open: true } });
    x.h.onMessage({ type: "journey-start", serious: 0, game: "xiangqi" });
    x.h.onMessage({ type: "journey-pick", id: null, drop: null, game: "xiangqi" });
    expect(x.store.data.active!.game).toBe("xiangqi");
    expect(x.speaks[0].event).toContain("象棋");
    x.h.onMessage({ type: "journey-choose", node: "0-0", game: "xiangqi" });
    x.h.onMessage({ type: "journey-moment", key: "guard", game: "xiangqi" });
    x.h.onMessage({ type: "journey-moment", key: "reveal", game: "xiangqi" });
    expect(x.lines).toEqual(expect.arrayContaining(["journey-guard", "journey-reveal"]));
    // 出错的那一句也带 game（页面按棋找是哪一页）
    x.h.onMessage({ type: "journey-choose", node: "5-0", game: "xiangqi" });
    expect(x.posts.find((p) => p.type === "journey-error")).toMatchObject({ game: "xiangqi" });
  });
});
