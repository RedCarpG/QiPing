// 游历（R2，docs/board-games/journey-design.md §4）：地图（每条路的时间、茶歇、精英）、每张卡的规则（一组一张）、互斥、三选一由种子定、
// 一趟的状态机、存了关掉再开回到同一手、带卡再证（死题换一道）、插件核对输赢。都按节点数（假钟），不用真实时钟。
import { rmSync } from "node:fs";
import { tmpDir } from "./tmp-dir.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { CARDS, EXCLUSIVE, START_POOL, cardById, cardsOf, clashes, conflicts, pickOffer, stallOffer } from "../web/journey/cards.js";
import { CENTER, ROCK, ROCK_EVERY, baseCells, fiveAt, mirrorOf, onRing, rockOrder, rulesOf, whyNot } from "../web/journey/rules.js";
import { FIXED, LAYERS, MINUTES, PATH_MAX, PATH_MIN, checkMap, makeMap, nodeById, pathMinutes, paths } from "../web/journey/map.js";
import { FIRST_DIST, LevelGame, MIRROR_MOVES, PuzzleLevel, fitsSmall, puzzleSolver, recheckGen, replayLevel, replayPuzzle } from "../web/journey/level.js";
import { BOSSES, fakeClock, foresee, makeSearch, quickWin, trapMove } from "../web/journey/her.js";
import { activeCards, choices, choose, finishLevel, levelRules, newRun, pick, retry, stall, tea, type LevelSpec, type Run } from "../web/journey/run.js";
import { cellOf, mainLine, nameOf } from "../web/solvers/gomoku.js";
import { BANK, JourneyStore, emptyJourney, handle, judge, journeyView, parseJourneyMsg, unlocksFor, type JourneyData } from "../src/journey.js";

/** 正在走的旧一趟（v1：再来一次、茶歇二选一）：存档里读出来的就是这个样子。 */
const oldRun = (o: Parameters<typeof newRun>[0]): Run => {
  const { rations: _r, fine: _f, ...r } = mapRun(o);
  return { ...r, v: 1, retries: (o.serious ?? 0) >= 2 ? 0 : 1 };
};
/** 开一趟、出发那一次都不要（底子：开一趟先三选一），直接上地图。 */
const mapRun = (o: Parameters<typeof newRun>[0]): Run => {
  const r = newRun(o);
  return r.phase === "pick" ? pick(r, null) : r;
};

const B = 1;
const W = 2;
const at = (name: string) => cellOf(name);
const R = (cards: string[], you = B, type = "game") => rulesOf(cards, { you, type, seed: 7, node: "2-0" });
const GAME: LevelSpec = { type: "game", you: B, limit: 20, setup: [], engine: { rung: "G4" } };
/** 摆一盘：moves 是 [你, 她, 你, 她 …]（名字）。 */
function playOut(g: LevelGame, moves: string[]) {
  for (const m of moves) {
    const r = g.turn === g.you ? g.play(at(m)) : g.herPlay(at(m));
    if (!r.ok) throw new Error(`${m}：${r.why}`);
  }
  return g;
}

describe("地图（§4.1）", () => {
  it("1000 个种子：6 层，每条路 15–30 分钟、至少一个茶歇或棋摊、不连着两个精英", { timeout: 30_000 }, () => {
    for (let s = 0; s < 1000; s++) {
      const m = makeMap(s, { odd: s % 2 === 0 });
      expect(m.layers.length).toBe(LAYERS);
      expect(m.layers[0].map((n) => n.type)).toEqual(["start"]);
      expect(m.layers[5].map((n) => n.type)).toEqual(["boss"]);
      for (const layer of m.layers.slice(1, 5)) expect(layer.length === 2 || layer.length === 3).toBe(true);
      const c = checkMap(m);
      expect(c.problems).toEqual([]);
      for (const p of paths(m)) {
        const t = pathMinutes(m, p);
        expect(t).toBeGreaterThanOrEqual(PATH_MIN);
        expect(t).toBeLessThanOrEqual(PATH_MAX);
      }
    }
  });

  it("同一个种子同一张图；奇遇没解锁时不出奇遇", () => {
    expect(makeMap(123)).toEqual(makeMap(123));
    for (let s = 0; s < 200; s++) expect(makeMap(s).layers.flat().some((n) => n.type === "odd")).toBe(false);
  });

  it("兜底那张固定的图也合格；时间表照 §4.1", () => {
    expect(checkMap(FIXED()).ok).toBe(true);
    expect(MINUTES.puzzle).toBe(2);
    expect(MINUTES.game).toBe(5);
  });
});

describe("卡：一张一组（§4.4）", () => {
  it("游历的规矩：正好五个才算；「长连也算」时六个也赢", () => {
    const cells = baseCells(R([]));
    for (const n of ["C8", "D8", "E8", "F8", "G8", "H8"]) cells[at(n)] = B;
    expect(fiveAt(cells, at("H8"), B, R([]))).toBeNull();
    expect(fiveAt(cells, at("H8"), B, R(["overline"]))?.length).toBe(6);
    cells[at("C8")] = 0;
    expect(fiveAt(cells, at("H8"), B, R([]))?.length).toBe(5);
  });

  it("悔一手：一盘里退回你和她各一手，每关一次；不带卡不能悔", () => {
    const g = playOut(new LevelGame(GAME, R(["undo"])), ["H8", "I9", "H9"]);
    g.herPlay(at("H10"));
    expect(g.undo()).toBe(true);
    expect(g.cells[at("H9")]).toBe(0);
    expect(g.cells[at("H10")]).toBe(0);
    expect(g.yourMoves).toBe(1);
    expect(g.yourTurn).toBe(true);
    expect(g.undo()).toBe(false);
    expect(new LevelGame(GAME, R([])).undo()).toBe(false);
    // 重放（存档、核对）也退得回去
    const again = replayLevel(GAME, R(["undo"]), g.log);
    expect(again.ok).toBe(true);
    expect(Array.from(again.game.cells)).toEqual(Array.from(g.cells));
  });

  it("悔一手：题里错的第一次不算（不带卡错两次就输）", () => {
    const p = BANK.find((q) => q.kind === "vcf" && q.n === 3)!;
    const quiet = [0, 14, 210, 224].find((i) => !p.b.includes(nameOf(i)) && !p.w.includes(nameOf(i)))!;
    const withUndo = new PuzzleLevel(p, R(["undo"], p.turn === "w" ? W : B, "puzzle"));
    expect(withUndo.move(quiet).forgiven).toBe(true);
    expect(withUndo.move(quiet).failed).toBeUndefined();
    expect(withUndo.move(quiet).failed).toBe(true);
    const plain = new PuzzleLevel(p, R([], p.turn === "w" ? W : B, "puzzle"));
    plain.move(quiet);
    expect(plain.move(quiet).failed).toBe(true);
  });

  it("题里别的卡也挡错：先手挡头一手下错的那一次，双子、浅算各挡一次，都用完才轮到悔一手；重放得一样", () => {
    const p = BANK.find((q) => q.kind === "vcf" && q.n === 3)!;
    const quiet = [0, 14, 210, 224].find((i) => !p.b.includes(nameOf(i)) && !p.w.includes(nameOf(i)))!;
    const rules = R(["first", "double", "undo"], p.turn === "w" ? W : B, "puzzle");
    const lv = new PuzzleLevel(p, rules);
    expect([lv.move(quiet).by, lv.move(quiet).by, lv.move(quiet).by]).toEqual(["first", "spare", "undo"]);
    expect([lv.errors, lv.move(quiet).forgiven, lv.errors]).toEqual([0, undefined, 1]);
    const back = replayPuzzle(p, rules, lv.log);
    expect([back.errors, back.spareLeft, back.undoLeft, back.firstFree]).toEqual([1, 0, 0, false]);
  });

  it("双子：一手下两颗，两颗都落完才判；第二颗不能和第一颗在同一条线上隔 4 格以内；每关一次", () => {
    const g = playOut(new LevelGame(GAME, R(["double"])), ["H8", "A1", "I8", "A2", "J8", "A3", "K8", "A4"]);
    expect(g.startDouble()).toBe(true);
    expect(g.shutCells()).toEqual([]);
    expect(g.play(at("H12")).again).toBe(true);
    expect(g.over).toBe(false);
    // 第二颗下不了的空格报给棋盘盖一层：同一条线上隔 4 格以内的，有子的不算
    const shut = g.shutCells().map(nameOf);
    expect(shut).toEqual(expect.arrayContaining(["H11", "D12", "L12", "G13"]));
    expect(shut).not.toContain("G8");
    expect(shut).not.toContain("H8");
    expect(g.play(at("H11")).ok).toBe(false);
    expect(g.play(at("D12")).ok).toBe(false);
    const r = g.play(at("G8"));
    expect(r.result).toBe("win");
    expect(g.shutCells()).toEqual([]);
    expect(g.yourMoves).toBe(5);
    const h = new LevelGame(GAME, R(["double"]));
    h.startDouble();
    h.play(at("H8"));
    h.play(at("H9"));
    expect(h.startDouble()).toBe(false);
    expect(new LevelGame(GAME, R([])).startDouble()).toBe(false);
  });

  it("预判：她下一手最可能的两个点（你有冲四时第一个是挡的那一点）", () => {
    const cells = baseCells(R([]));
    for (const n of ["H8", "I8", "J8", "K8"]) cells[at(n)] = B;
    cells[at("G8")] = W;
    cells[at("A1")] = W;
    const pts = foresee(cells, W, R([]));
    expect(pts.length).toBe(2);
    expect(nameOf(pts[0])).toBe("L8");
  });

  it("预判用过记进事件：关了再开还是用过了", () => {
    const g = playOut(new LevelGame(GAME, R(["foresee"])), ["H8", "I9"]);
    expect(g.useForesee()).toBe(true);
    expect(g.useForesee()).toBe(false);
    expect(replayLevel(GAME, R(["foresee"]), g.log).game.foreseeLeft).toBe(0);
    expect(new LevelGame(GAME, R([])).useForesee()).toBe(false);
  });

  it("她受禁手：她执黑时三三不能下（规则和她的搜索都去掉）；不带卡能下", () => {
    const spec: LevelSpec = { type: "game", you: W, limit: 20, setup: [], engine: { rung: "G6" } };
    const cells = baseCells(R(["herRenju"], W));
    for (const n of ["F8", "G8", "H6", "H7"]) cells[at(n)] = B;
    expect(whyNot(cells, at("H8"), B, R(["herRenju"], W))).toMatch(/三三/);
    expect(whyNot(cells, at("H8"), B, R([], W))).toBeNull();
    // 她执白时这张卡什么都不管
    expect(R(["herRenju"], B).renju).toBe(false);
    const g = new LevelGame(spec, R(["herRenju"], W));
    expect(g.turn).toBe(B);
    expect(g.rules.renju).toBe(true);
  });

  it("你受禁手：你执黑时三三不能下，她（白）不受", () => {
    const rules = R(["yourRenju"], B);
    expect(rules.renju).toBe(true);
    const cells = baseCells(rules);
    for (const n of ["F8", "G8", "H6", "H7"]) cells[at(n)] = B;
    expect(whyNot(cells, at("H8"), B, rules)).toMatch(/三三/);
    expect(whyNot(cells, at("H8"), W, rules)).toBeNull();
    expect(R(["yourRenju"], W).renju).toBe(false);
  });

  it("落石：每 10 手落一块，落点开局就算得出来（种子定），谁都不能下", () => {
    const rules = R(["rocks"]);
    const order = rockOrder(rules);
    expect(rockOrder(R(["rocks"]))).toEqual(order);
    const g = new LevelGame(GAME, rules);
    const want = g.nextRock();
    expect(want?.at).toBe(ROCK_EVERY);
    const moves = ["A1", "O1", "A3", "O3", "A5", "O5", "A7", "O7", "A9", "O9"].filter((n) => at(n) !== want!.cell);
    playOut(g, moves.slice(0, 10));
    expect(g.rocks.length).toBe(1);
    expect(g.cells[g.rocks[0].cell]).toBe(ROCK);
    expect(g.whyNot(g.rocks[0].cell)).toMatch(/石头/);
    expect(new LevelGame(GAME, R([])).nextRock()).toBeNull();
  });

  it("镜像开局：她前 2 手必须是你前 2 手关于天元的对称点；第 3 手随她", () => {
    expect(MIRROR_MOVES).toBe(2);
    const g = new LevelGame(GAME, R(["mirror"]));
    g.play(at("G7"));
    expect(g.mirrorWant()).toBe(mirrorOf(at("G7")));
    expect(g.herPlay(at("A1")).ok).toBe(false);
    expect(g.herPlay(mirrorOf(at("G7"))).ok).toBe(true);
    playOut(g, ["F6", nameOf(mirrorOf(at("F6"))), "E5"]);
    expect(g.mirrorWant()).toBeNull();
    // 她的搜索不知道这条：页面先问 mirrorWant
    expect(nameOf(mirrorOf(at("H8")))).toBe("H8");
  });

  it("宽裕：限手的题多 2 手（她最顽强地挡，N + 2 手内连成就算）", () => {
    const p = BANK.find((q) => q.kind === "vcf" && q.n === 3)!;
    const rules = R(["roomy"], p.turn === "w" ? W : B, "puzzle");
    const lv = new PuzzleLevel(p, rules);
    expect(lv.run.left).toBe(5);
    expect(new PuzzleLevel(p, R([], p.turn === "w" ? W : B, "puzzle")).run.left).toBe(3);
  });

  it("先手：开局盘上多一颗你的子，离天元 5 格（种子定、旁边没子）；还是你先下", () => {
    const g = new LevelGame(GAME, R(["first"]));
    const mine = Array.from(g.cells).flatMap((v, i) => (v === B ? [i] : []));
    expect(mine.length).toBe(1);
    const x = mine[0] % 15;
    const y = Math.floor(mine[0] / 15);
    expect(Math.max(Math.abs(x - 7), Math.abs(y - 7))).toBe(FIRST_DIST);
    expect(g.yourTurn).toBe(true);
    expect(new LevelGame(GAME, R(["first"])).setup).toEqual(g.setup);
    // 守（你执白）：也是多一颗白子，你先应
    const d = new LevelGame({ ...GAME, you: W, survive: 12, setup: [[112, B], [128, B]] }, R(["first"], W));
    expect(Array.from(d.cells).filter((v) => v === W).length).toBe(1);
    expect(d.yourTurn).toBe(true);
    expect(new LevelGame(GAME, R([])).cells.some((v) => v === B)).toBe(false);
  });

  it("小盘：外面一圈是石头（13 路）；外圈有子的题不出；题在小盘上重新证", () => {
    const rules = R(["small"]);
    const cells = baseCells(rules);
    expect(cells[0]).toBe(ROCK);
    expect(cells[CENTER]).toBe(0);
    expect(Array.from(cells).filter((v) => v === ROCK).length).toBe(56);
    expect(whyNot(cells, at("A8"), B, rules)).toMatch(/石头/);
    const edge = BANK.find((q) => !fitsSmall(q));
    if (edge) {
      const pr = R(["small"], edge.turn === "w" ? W : B, "puzzle");
      const s = puzzleSolver(edge, pr);
      expect(s.run(recheckGen(edge, s, pr))).toBe(false);
    }
    expect(onRing(at("H1"))).toBe(true);
  });

  it("浅算：她的搜索只算 1 层（偶数层偏守，见 her.js 的 SHALLOW）", () => {
    const s = makeSearch(baseCells(R([])), W, { rung: "G8" }, R(["shallow"]), { now: fakeClock() });
    expect(s.maxDepth).toBe(1);
    expect(makeSearch(baseCells(R([])), W, { rung: "G8" }, R([]), { now: fakeClock() }).maxDepth).toBeGreaterThan(2);
  });

  it("盲点：你下过 10 手以前的子淡掉（她的、规则都不变）", () => {
    const g = playOut(new LevelGame(GAME, R(["blind"])), ["A1", "O1", "A3", "O3", "A5", "O5", "A7", "O7", "A9", "O9", "A11", "O11"]);
    const h = g.hidden();
    expect(h.has(at("A1"))).toBe(true);
    expect(h.has(at("O1"))).toBe(false);
    expect(h.has(at("A11"))).toBe(false);
    expect(g.cells[at("A1")]).toBe(B);
    expect(new LevelGame(GAME, R([])).hidden().size).toBe(0);
  });

  it("通用：再来一次（旧一趟）拿了就加一次、不占位置；旧账只有围棋有（R4），五子棋的三选一里不出现", () => {
    let run = oldRun({ seed: 5, pool: [...START_POOL, "grudge", "review"] });
    run = { ...run, phase: "pick", offer: { kind: "pick", cards: ["retry"] } };
    const after = pick(run, "retry");
    expect(after.retries).toBe(run.retries + 1);
    expect(after.cards).toEqual([]);
    // 五子棋的卡池里不会有旧账（cardsOf 不给、解锁表里没有）
    expect(cardsOf("gomoku").map((c) => c.id)).not.toContain("grudge");
    expect(cardById("hush")?.kind).toBe("general");
  });

  it("复盘券：带着才能请她讲上一关", () => {
    const d = emptyJourney();
    d.active = { ...mapRun({ seed: 1, pool: START_POOL }), lastBoard: { node: "0-0", type: "start", cells: [], result: "win", moves: 3 } };
    const o = { at: 0, stage: 1, seed: () => 1 };
    expect(handle(d, { type: "journey-review" }, o)[0].kind).toBe("error");
    d.active = { ...d.active, cards: ["review"] };
    expect(handle(d, { type: "journey-review" }, o)[0].kind).toBe("review");
  });

  it("每张卡都有名字、规则、引擎怎么判；五子棋 17 张（13 张 + 路数那一步的投石、蓄势 + 第 4 步的借石 + 解局）+ 通用 4 张", () => {
    expect(CARDS.filter((c) => c.kind !== "general" && c.game !== "xiangqi" && c.game !== "go" && !c.stone).length).toBe(17);
    expect(CARDS.filter((c) => c.kind === "general").length).toBe(4);
    expect(cardsOf("gomoku").filter((c) => c.kind === "general").length).toBe(3);
    for (const c of CARDS) expect(c.name && c.text && c.how).toBeTruthy();
  });
});

describe("互斥、三选一、棋摊", () => {
  it("冲突的两张不同时出现在三选一里，也不和手上的冲突", () => {
    const pool = CARDS.map((c) => c.id);
    for (let s = 0; s < 500; s++) {
      const held = s % 3 === 0 ? ["herRenju"] : s % 3 === 1 ? ["overline"] : [];
      const offer = pickOffer({ seed: s, node: `${1 + (s % 4)}-0`, pool, held, rare: s % 2 === 0, curse: 0.5 });
      for (const a of offer) {
        expect(clashes(a, held)).toBe(false);
        for (const b of offer) if (a !== b) expect(conflicts(a, b)).toBe(false);
      }
      const st = stallOffer({ seed: s, node: "3-1", pool, held });
      if (st) for (const c of st.choices) expect(clashes(c, [...held, st.curse])).toBe(false);
    }
    for (const [a, b] of EXCLUSIVE) expect(conflicts(b, a)).toBe(true);
  });

  it("三张由种子定：同一关重来、关了再开还是那三张；精英关必有一张少见的", () => {
    const pool = CARDS.map((c) => c.id);
    expect(pickOffer({ seed: 9, node: "2-1", pool, held: [] })).toEqual(pickOffer({ seed: 9, node: "2-1", pool, held: [] }));
    for (let s = 0; s < 200; s++) expect(pickOffer({ seed: s, node: "3-0", pool, held: [], rare: true }).some((id) => cardById(id)?.rare)).toBe(true);
  });

  it("带满 5 张要先扔一张；冲突的拿不了", () => {
    let run: Run = { ...mapRun({ seed: 3, pool: START_POOL }), cards: ["undo", "foresee", "roomy", "first", "small"], phase: "pick", offer: { kind: "pick", cards: ["blind"] } };
    expect(() => pick(run, "blind")).toThrow(/最多带 5 张/);
    expect(pick(run, "blind", "small").cards).toEqual(["undo", "foresee", "roomy", "first", "blind"]);
    run = { ...run, cards: ["herRenju"], offer: { kind: "pick", cards: ["yourRenju"] } };
    expect(() => pick(run, "yourRenju")).toThrow(/冲突/);
  });
});

describe("一趟（§4.1、§4.6）", () => {
  const pool = START_POOL;
  it("旧一趟（v1）：开局只能走第一层；过了一关三选一；输了用再来一次重来同一关；再输就结束", () => {
    let run = oldRun({ seed: 11, pool });
    expect(choices(run)).toEqual(["0-0"]);
    expect(() => choose(run, "1-0", BANK)).toThrow();
    run = choose(run, "0-0", BANK);
    expect(run.phase).toBe("level");
    expect(run.level!.spec.type).toBe("puzzle");
    run = finishLevel(run, "win", { board: Array(225).fill(0), moves: 3 });
    expect(run.phase).toBe("pick");
    run = pick(run, null);
    expect(choices(run)).toEqual(nodeById(run.map, "0-0")!.next);
    run = choose(run, choices(run)[0], BANK);
    if (run.phase === "level") {
      run = finishLevel(run, "lose");
      expect(run.phase).toBe("failed");
      run = retry(run);
      expect(run.level!.attempt).toBe(2);
      expect(run.retries).toBe(0);
      run = finishLevel(run, "lose");
      expect(run.end?.why).toBe("fail");
    }
  });

  it("「险途」2 档起只带 1 份干粮；1 档起关主多一条规则；5 档关主全力、她先下", () => {
    expect(mapRun({ seed: 1, serious: 2, pool }).rations).toBe(1);
    expect(mapRun({ seed: 1, serious: 1, pool }).rations).toBe(3);
    expect(mapRun({ seed: 1, serious: 0, pool }).boss.rules.length).toBeLessThan(mapRun({ seed: 1, serious: 1, pool }).boss.rules.length + 1);
    for (let s = 0; s < 50; s++) {
      const r0 = mapRun({ seed: s, serious: 0, pool, bosses: ["serious"] });
      const r1 = mapRun({ seed: s, serious: 1, pool, bosses: ["serious"] });
      expect(r1.boss.rules.length).toBe(r0.boss.rules.length + 1);
    }
    const r5 = mapRun({ seed: 2, serious: 5, pool });
    const boss = r5.map.layers[5][0];
    const spec = { ...r5, level: { node: boss.id, attempt: 1, spec: null as never, log: [], puzzle: null, ms: 0 } };
    const s5 = choose({ ...r5, at: r5.map.layers[4][0].id, phase: "map" }, boss.id, BANK).level!.spec;
    expect(s5.you).toBe(W);
    expect(s5.engine?.rung).toBe("G8");
    expect(spec).toBeTruthy();
  });

  it("关主：一开始较真、捉弄；急性子走完 1 趟才有；捉弄带盲点或者浅算", () => {
    expect(BOSSES.map((b) => b.id)).toEqual(["serious", "tease", "hasty"]);
    const d = emptyJourney();
    const ids = () => journeyView(d, 1).bosses;
    expect(ids()).toEqual(["serious", "tease"]);
    d.stats.walked = 1;
    expect(ids()).toContain("hasty");
    for (let s = 0; s < 40; s++) {
      const r = mapRun({ seed: s, pool, bosses: ["tease"] });
      expect(r.boss.rules.length).toBe(1);
      expect(["blind", "shallow"]).toContain(r.boss.rules[0]);
    }
  });

  it("旧一趟（v1）的茶歇：去掉一张或者多一次再来；棋摊：拿诅咒换一张你挑的", () => {
    let run: Run = { ...oldRun({ seed: 4, pool }), cards: ["undo"], phase: "tea", offer: { kind: "tea" } };
    expect(() => tea(run, { ration: true })).toThrow(/挑一样/);
    expect(() => tea(run, { hone: "undo" })).toThrow(/挑一样/);
    expect(tea(run, { drop: "undo" }).cards).toEqual([]);
    expect(tea(run, { retry: true }).retries).toBe(run.retries + 1);
    run = { ...run, phase: "stall", offer: { kind: "stall", curse: "blind", choices: ["first", "small"] } };
    const s = stall(run, "first");
    expect(s.cards).toEqual(["undo", "blind", "first"]);
    expect(stall(run, null).cards).toEqual(["undo"]);
  });

  it("关主那关：手上的卡 + 关主带的规则", () => {
    const run = mapRun({ seed: 8, pool, bosses: ["tease"] });
    const boss = run.map.layers[5][0];
    const r = choose({ ...run, cards: ["undo"], at: run.map.layers[4][0].id }, boss.id, BANK);
    expect(activeCards(r).sort()).toEqual(["undo", ...run.boss.rules].sort());
  });
});

describe("带卡再证（§4.3）", () => {
  it("游历的规矩（正好五个）下死了的题会被认出来、换掉；带「长连也算」又活了", () => {
    let dead = null;
    for (const p of BANK) {
      const rules = R([], p.turn === "w" ? W : B, "puzzle");
      const s = puzzleSolver(p, rules, 400_000);
      if (s.run(recheckGen(p, s, rules)) === false) {
        dead = p;
        break;
      }
    }
    expect(dead).not.toBeNull();
    const rules = R(["overline"], dead!.turn === "w" ? W : B, "puzzle");
    const s = puzzleSolver(dead!, rules, 400_000);
    expect(s.run(recheckGen(dead!, s, rules))).toBe(true);
  });

  it("所有卡开着（不冲突的那几组）：每道开局的题都要么证得过、要么换得到下一道", () => {
    const groups = [["overline", "small", "roomy", "undo", "blind"], ["herRenju", "small"], ["yourRenju", "roomy"]];
    for (const cards of groups) {
      let run = mapRun({ seed: 21, pool: CARDS.map((c) => c.id) });
      run = { ...choose(run, "0-0", BANK), cards };
      const cands = run.level!.spec.candidates!;
      let live = 0;
      for (const p of cands) {
        const rules = R(cards, p.turn === "w" ? W : B, "puzzle");
        const s = puzzleSolver(p, rules, 9000);
        if (s.run(recheckGen(p, s, rules))) live++;
      }
      expect(live).toBeGreaterThan(0);
    }
  });
});

describe("存了关掉再开（§4.7）", () => {
  const dir = tmpDir("journey-");
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const hooks = { report: () => {}, now: () => 0 };
  const o = { at: 1000, stage: 1, seed: () => 77 };

  it("一盘下到一半存下，换一个 store 读回来，照事件重放回到同一手", () => {
    const path = join(dir, "a.json");
    const st = new JourneyStore(path, hooks);
    // 第二层有「局」的种子（固定挑一个）
    let seed = 0;
    while (!mapRun({ seed, pool: START_POOL }).map.layers[1].some((n) => n.type === "game")) seed++;
    handle(st.data, { type: "journey-start", serious: 0 }, { ...o, seed: () => seed });
    handle(st.data, { type: "journey-pick", id: null, drop: null }, { ...o, seed: () => seed });
    // 找一个下一盘的格走过去（开局是题：先过了它）
    let run = st.data.active!;
    run = finishLevel(choose(run, "0-0", BANK), "win");
    run = pick(run, null);
    const target = run.map.layers[1].find((n) => n.type === "game")!.id;
    run = { ...run, at: run.map.layers[0][0].id };
    run.map.layers[0][0].next = [target];
    st.data.active = run;
    handle(st.data, { type: "journey-choose", node: target }, o);
    run = st.data.active!;
    expect(run.level!.spec.type).toBe("game");
    {
      const g = new LevelGame(run.level!.spec, levelRules(run));
      const clock = fakeClock();
      for (let k = 0; k < 6 && !g.over; k++) {
        const color = g.turn;
        const m = makeSearch(g.cells, color, { rung: "G4" }, g.rules, { now: clock, rng: () => 0.3 }).run()!.move;
        if (color === g.you) g.play(m);
        else g.herPlay(m);
      }
      handle(st.data, { type: "journey-progress", log: g.log, ms: 42_000 }, o);
      expect(st.save()).toBe(true);
      const again = new JourneyStore(path, hooks);
      const r2 = again.data.active!;
      expect(r2.at).toBe(target);
      expect(r2.level!.ms).toBe(42_000);
      const back = replayLevel(r2.level!.spec, levelRules(r2), r2.level!.log);
      expect(back.ok).toBe(true);
      expect(Array.from(back.game.cells)).toEqual(Array.from(g.cells));
      expect(back.game.turn).toBe(g.turn);
    }
  });

  it("一道题做到一半存下，读回来还是那道、下到同一手", () => {
    const path = join(dir, "b.json");
    const st = new JourneyStore(path, hooks);
    handle(st.data, { type: "journey-start", serious: 0 }, o);
    handle(st.data, { type: "journey-pick", id: null, drop: null }, o);
    handle(st.data, { type: "journey-choose", node: "0-0" }, o);
    const run = st.data.active!;
    const p = run.level!.spec.candidates![0];
    handle(st.data, { type: "journey-puzzle", id: p.id }, o);
    const rules = R(activeCards(st.data.active!), p.turn === "w" ? W : B, "puzzle");
    const lv = new PuzzleLevel(p, rules);
    const line = mainLine({ ...p, n: p.n }, lv.solver) ?? [];
    if (line.length >= 3) lv.move(line[0]);
    handle(st.data, { type: "journey-progress", log: lv.log, ms: 5000 }, o);
    st.save();
    const again = new JourneyStore(path, hooks).data.active!;
    expect(again.level!.puzzle).toBe(p.id);
    const back = replayPuzzle(p, rules, again.level!.log);
    expect(Array.from(back.run.cells)).toEqual(Array.from(lv.run.cells));
    expect(back.run.left).toBe(lv.run.left);
  });

  it("坏的存档放一边、从头开始；看不懂的那一趟丢掉、局外的留着", () => {
    const path = join(dir, "c.json");
    const st = new JourneyStore(path, hooks);
    st.data.stats.walked = 3;
    st.data.active = { v: 9 } as unknown as Run;
    st.save();
    const again = new JourneyStore(path, hooks);
    expect(again.data.active).toBeNull();
    expect(again.data.stats.walked).toBe(3);
  });
});

describe("插件核对、局外成长", () => {
  const o = { at: 0, stage: 1, seed: () => 99 };

  it("报赢要照事件重放得出赢；乱报的不认", () => {
    const d: JourneyData = emptyJourney();
    handle(d, { type: "journey-start", serious: 0 }, o);
    handle(d, { type: "journey-pick", id: null, drop: null }, o);
    handle(d, { type: "journey-choose", node: "0-0" }, o);
    const run = d.active!;
    const p = run.level!.spec.candidates![0];
    handle(d, { type: "journey-puzzle", id: p.id }, o);
    expect(judge(d.active!, "win", [["y", 0]]).ok).toBe(false);
    const ev = handle(d, { type: "journey-finish", result: "win", why: "", log: [["y", 0]], ms: 1, board: null, moves: 1, trapped: false }, o);
    expect(ev[0].kind).toBe("error");
    // 照主线下就认
    const rules = R(activeCards(d.active!), p.turn === "w" ? W : B, "puzzle");
    const lv = new PuzzleLevel(p, rules);
    const line = mainLine(p, lv.solver)!;
    for (let k = 0; k < line.length && !lv.over; k += 2) lv.move(line[k]);
    expect(lv.result).toBe("win");
    const ok = handle(d, { type: "journey-finish", result: "win", why: "", log: lv.log, ms: 60_000, board: null, moves: 3, trapped: false }, o);
    expect(ok.map((e) => e.kind)).toContain("passed");
    expect(d.active!.phase).toBe("pick");
  });

  it("这一档的题带着卡全证不过：插件自己再证一遍才算过（有证得过的就不认）", () => {
    const d = emptyJourney();
    handle(d, { type: "journey-start", serious: 0 }, o);
    handle(d, { type: "journey-pick", id: null, drop: null }, o);
    handle(d, { type: "journey-choose", node: "0-0" }, o);
    expect(judge(d.active!, "win", []).ok).toBe(false);
    const dead = BANK.find((p) => {
      const rules = R([], p.turn === "w" ? W : B, "puzzle");
      const s = puzzleSolver(p, rules, 400_000);
      return s.run(recheckGen(p, s, rules)) === false;
    })!;
    d.active = { ...d.active!, level: { ...d.active!.level!, spec: { ...d.active!.level!.spec, candidates: [dead as never] } } };
    expect(judge(d.active!, "win", []).ok).toBe(true);
  });

  it("一趟完了记进最近几趟；打通了解锁下一档「险途」和几张卡", () => {
    const d = emptyJourney();
    handle(d, { type: "journey-start", serious: 0 }, o);
    handle(d, { type: "journey-pick", id: null, drop: null }, o);
    d.active = { ...d.active!, phase: "level", at: "5-0", path: ["0-0", "1-0", "2-0", "3-0", "4-0", "5-0"], level: { node: "5-0", attempt: 1, spec: { type: "game", you: B }, log: [], puzzle: null, ms: 0 } };
    const ev = handle(d, { type: "journey-finish", result: "lose", why: "", log: [], ms: 1000, board: null, moves: 10, trapped: false }, o);
    // 还有一次再来
    expect(d.active!.phase).toBe("failed");
    const q = handle(d, { type: "journey-quit" }, o);
    expect(q[0].kind).toBe("end");
    expect(d.history.length).toBe(1);
    expect(d.stats.walked).toBe(1);
    // 五子棋按路数解锁：走完第一趟是石阵的另一半（投石），走完 2 趟是禁手整条
    expect(d.unlocked).toEqual(["toss", "borrow"]);
    expect(ev.length).toBeGreaterThan(0);
    d.stats.walked = 2;
    expect(unlocksFor(d, 2).sort()).toEqual(["herRenju", "mirror", "overline", "shallow", "yourRenju"].sort());
  });

  it("页面来的消息：看不懂的不收", () => {
    expect(parseJourneyMsg({ type: "journey-choose", node: "9-9" })).toBeNull();
    expect(parseJourneyMsg({ type: "journey-progress", log: [["z", 1]], ms: 1 })).toBeNull();
    expect(parseJourneyMsg({ type: "journey-progress", log: [["y", 300]], ms: 1 })).toBeNull();
    expect(parseJourneyMsg({ type: "journey-pick", id: "nope" })).toEqual({ type: "journey-pick", id: null, drop: null, game: "gomoku" });
    expect(parseJourneyMsg({ type: "journey-start", serious: 9 })).toEqual({ type: "journey-start", serious: 5, game: "gomoku" });
  });
});

describe("关主状态（§4.5）", () => {
  it("每种状态一组引擎参数：较真不放水、急性子快而且爱进攻、捉弄找陷阱着", () => {
    const serious = BOSSES.find((b) => b.id === "serious")!;
    const hasty = BOSSES.find((b) => b.id === "hasty")!;
    const s = makeSearch(baseCells(R([])), W, serious.engine, R([]), { now: fakeClock() });
    expect(s.jitterAmp).toBe(0);
    const h = makeSearch(baseCells(R([])), W, hasty.engine, R([]), { now: fakeClock() });
    expect(h.budget).toBeLessThanOrEqual(500);
    expect(h.prio({ i: 0, a: 100, d: 0, f: false })).toBeGreaterThan(h.prio({ i: 0, a: 0, d: 100, f: false }));
    expect(hasty.clockMs).toBe(20_000);
  });

  it("捉弄：你最顺手的那一应会让她连续冲四赢时，她就下那个陷阱着", { timeout: 30_000 }, () => {
    // 自对弈里截下来的一个局面（种子 3 第 17 手）：她下 E7，你最顺手的应是 D7，下完她连续冲四赢
    const cells = baseCells(R([]));
    for (const n of "H8 I9 G8 H10 I5 D10 D9 F10 F5".split(" ")) cells[at(n)] = B;
    for (const n of "G9 G7 F8 H6 E9 F9 F7 F6".split(" ")) cells[at(n)] = W;
    const t = trapMove(cells, W, R([]), quickWin(fakeClock(), 40));
    expect(t && [nameOf(t.move), nameOf(t.trap)]).toEqual(["E7", "D7"]);
    // 开局空空的：没有陷阱，照搜索的
    const empty = baseCells(R([]));
    empty[CENTER] = B;
    expect(trapMove(empty, W, R([]), quickWin(fakeClock(), 40))).toBeNull();
  });
});
