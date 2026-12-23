// 围棋游历（R4，docs/board-games/journey-design.md §4、plan-done.md §9）：12 张卡各一组（开局摆法、她的禁点、数子、透视、试错、快手……）、一盘的事件和重放、
// 死活题的关、地图的时间、关主（记仇、旧账）、插件核对和局外（一种棋一份）、从旧事里找「仇」。都按模拟次数 / 节点数，不用钟。
import { describe, expect, it } from "vitest";
import { CARDS, GO_START_POOL, GO_UNLOCKS, cardById, cardsOf } from "../web/journey/cards.js";
import { GO_BOSSES, herCell, makeGoSearch } from "../web/journey/go-her.js";
import { GoLevelGame, GoPuzzleLevel, PASS_CODE, replayGo, replayGoPuzzle } from "../web/journey/go-level.js";
import { KOMI_BONUS, edgeOf, goRulesOf, herBan, startOf, zoneOf } from "../web/journey/go-rules.js";
import { GO_MINUTES, checkMap } from "../web/journey/map.js";
import { choose, levelSpec, newRun, pick, type GoGrudge, type LevelSpec, type Run } from "../web/journey/run.js";
import { mainLine, type GoPuzzle } from "../web/solvers/go.js";
import { BLACK, Game, WHITE, starPoints } from "../web/go-rules.js";
import { GO_BANK, GO_KIT, emptyJourney, handle, journeyView, judge, parseJourneyMsg, unlocksFor } from "../src/journey.js";
import { findGrudge, grudgeOf } from "../src/go-grudge.js";
import type { LedgerItem } from "../src/ledger.js";
import type { GameRecord } from "../src/records.js";

/** 开一趟、出发那一次都不要（底子：开一趟先三选一），直接上地图。 */
const mapRun = (o: Parameters<typeof newRun>[0]): Run => {
  const r = newRun(o);
  return r.phase === "pick" ? pick(r, null) : r;
};

const game = (o: Partial<LevelSpec> = {}): LevelSpec => ({ type: "game", you: BLACK, size: 9, komi: 7.5, hc: 0, margin: 0.5, engine: { rung: "Go3" }, ...o });
const rules = (cards: string[], o: Parameters<typeof goRulesOf>[1] = {}) => goRulesOf(cards, { seed: 9, node: "2-0", ...o });
/** 一盘：照格子号轮着下（你、她），最后两边停一手。 */
function playOut(g: GoLevelGame, cells: number[]) {
  for (const c of cells) (g.turn === g.you ? g.play(c) : g.herPlay(c));
  while (!g.over) (g.turn === g.you ? g.play(-1) : g.herPlay(-1));
  return g;
}
const easy = GO_BANK.find((p) => p.n === 2 && p.goal === "kill")!;

describe("围棋的卡（§4.4）", () => {
  it("12 张：悔一手 + 11 张围棋的；一开始 8 张（悔一手、透视、再来一次不在里面）；解锁照五子棋那几个条件，旧账要「老对手」", () => {
    const go = cardsOf("go").filter((c) => c.kind !== "general");
    expect(go.map((c) => c.name)).toEqual(["悔一手", "连下", "贴目", "占角", "禁区", "封边", "提子翻倍", "透视", "试错", "小盘", "再让一子", "快手"]);
    expect(GO_START_POOL).toEqual(["gTries", "gKomi", "gCorner", "gZone", "gEdge", "gCaps", "gSmall", "gFast"]);
    expect(GO_UNLOCKS.find((u) => u.card === "grudge")?.when).toBe("stage3");
    // 旧账只有围棋有
    expect(cardsOf("gomoku").some((c) => c.id === "grudge")).toBe(false);
    expect(cardsOf("xiangqi").some((c) => c.id === "grudge")).toBe(false);
    expect(CARDS.filter((c) => c.game === "go" && c.kind === "curse").map((c) => c.id)).toEqual(["gFast"]);
  });

  it("开关只在它起作用的那种关里开", () => {
    const all = cardsOf("go").map((c) => c.id);
    const g = goRulesOf(all, { type: "game" });
    const p = goRulesOf(all, { type: "puzzle" });
    expect([g.twice, g.komiBonus, g.zone, g.edge, g.caps, g.small, g.stone, g.corner]).toEqual([1, KOMI_BONUS, true, true, true, true, true, true]);
    expect([g.peek, g.tries]).toEqual([0, 0]);
    expect([p.peek, p.tries, p.twice, p.komiBonus]).toEqual([1, 1, 0, 0]);
    expect(p.fastMs).toBe(15_000);
    // 从摆好的局面接着下（记仇）：开局摆法的卡不起作用
    const s = goRulesOf(all, { type: "game", fresh: false });
    expect([s.small, s.stone, s.corner]).toEqual([false, false, false]);
  });

  it("占角：开局你在一个角的二二路多一颗子、还是你先下；再让一子：让先（她不贴目）；贴目：你执黑时她的贴目少 3 目", () => {
    const a = startOf(game(), rules(["gCorner"]));
    expect(a.black).toHaveLength(1);
    expect([10, 16, 64, 70]).toContain(a.black[0]);
    expect(a.turn).toBe(BLACK);
    const b = startOf(game(), rules(["gStone"]));
    expect(b.black).toHaveLength(0);
    expect(b.turn).toBe(BLACK);
    expect(b.komi).toBe(0.5);
    expect(startOf(game(), rules(["gKomi"])).komi).toBe(7.5 - KOMI_BONUS);
    expect(KOMI_BONUS).toBe(3);
    expect(startOf(game({ you: WHITE }), rules(["gKomi"], { you: WHITE })).komi).toBe(7.5 + KOMI_BONUS);
    expect(starPoints(9)).toHaveLength(5);
  });

  it("小盘：7 路；要赢的目数照比例减", () => {
    const g = new GoLevelGame(game({ margin: 5 }), rules(["gSmall"]));
    expect(g.n).toBe(7);
    expect(g.need).toBe(3);
    expect(new GoLevelGame(game({ margin: 5 }), rules([])).need).toBe(5);
  });

  it("禁区（前 6 手）、封边（前 20 手）：她这一手的候选里没有那几点", () => {
    const r = rules(["gZone", "gEdge"]);
    const zone = zoneOf(9, r.seed);
    expect(zone).toHaveLength(9);
    expect(herBan(r, 9, 0)).toEqual(expect.arrayContaining([...zone, ...edgeOf(9)]));
    expect(herBan(r, 9, 6)).toEqual(edgeOf(9));
    expect(herBan(r, 9, 20)).toEqual([]);
    const g = new GoLevelGame(game({ engine: { rung: "Go3" } }), r);
    g.play(40);
    let t = 1;
    const s = makeGoSearch(g, { rung: "Go3" }, r, { sims: 200, now: () => (t += 1) });
    while (!s.step(1e9));
    const c = herCell(g, s.best, r);
    expect(c).toBeGreaterThanOrEqual(0);
    expect(herBan(r, 9, 1)).not.toContain(c);
    expect(s.best!.top.every((x) => !zone.includes(x.cell) && !edgeOf(9).includes(x.cell))).toBe(true);
  });

  it("提子翻倍：数子时再加上各自提过几子", () => {
    // 黑 B8、白 B9、黑 C9、白 J1、黑 A9：提掉 B9 那一子
    const seq = [10, 1, 2, 80, 0];
    const plain = playOut(new GoLevelGame(game(), rules([])), seq);
    const dbl = playOut(new GoLevelGame(game(), rules(["gCaps"])), seq);
    const caps = dbl.game.captures;
    expect(caps).toEqual([1, 0]);
    expect(dbl.final!.caps).toBe(1);
    expect(dbl.final!.mine - plain.final!.mine).toBe(caps[0] - caps[1]);
  });

  it("连下：你下过 10 手以后才能用；这一手下完还是你；悔一手连着的两手一起退", () => {
    const g = new GoLevelGame(game(), rules(["gTwice", "undo"]));
    expect(g.useTwice()).toBe(false);
    // 你、她各下 10 手（左边几列你、右边几列她）
    for (let k = 0; k < 10; k++) {
      g.play((k % 3) * 9 + Math.floor(k / 3));
      g.herPlay(80 - ((k % 3) * 9 + Math.floor(k / 3)));
    }
    const before = g.game.moves.length;
    expect(g.useTwice()).toBe(true);
    expect(g.play(40).again).toBe(true);
    expect(g.turn).toBe(BLACK);
    g.play(41);
    expect(g.turn).toBe(WHITE);
    g.herPlay(50);
    expect(g.useTwice()).toBe(false);
    expect(g.undo()).toBe(true);
    expect(g.game.moves).toHaveLength(before);
    expect(g.twiceLeft).toBe(1);
    expect(g.undo()).toBe(false);
  });

  it("快手：一盘里超时算你停一手（事件里是停一手），死活题里算错一次", () => {
    const g = new GoLevelGame(game(), rules(["gFast"]));
    g.play(-1);
    expect(g.log).toEqual([["y", PASS_CODE]]);
    const lv = new GoPuzzleLevel(easy, rules(["gFast"], { type: "puzzle" }));
    expect(lv.timeout()).toMatchObject({ ok: false, key: "timeout", left: 1 });
    expect(lv.timeout()).toMatchObject({ failed: true });
    expect(lv.result).toBe("lose");
  });

  it("试错：死活题错三次才输；悔一手：错的那一次不算", () => {
    const lv = new GoPuzzleLevel(easy, rules(["gTries", "undo"], { type: "puzzle" }));
    expect(lv.tries).toBe(3);
    const wrong = new Set([easy.first]);
    const bad = easy.region.find((c) => !wrong.has(c))!;
    expect(lv.play(bad)).toMatchObject({ forgiven: true });
    lv.play(bad);
    lv.play(bad);
    expect(lv.over).toBe(false);
    lv.play(bad);
    expect(lv.result).toBe("lose");
  });

  it("透视：用一次记一个事件、不改局面；重放回来次数对得上", () => {
    const lv = new GoPuzzleLevel(easy, rules(["gPeek"], { type: "puzzle" }));
    const it = lv.peek(easy.first);
    let x = it.next();
    while (!x.done) x = it.next();
    expect(x.value).toMatchObject({ ok: true });
    expect(lv.peekLeft).toBe(0);
    expect(lv.run.played).toEqual([]);
    const back = replayGoPuzzle(easy, rules(["gPeek"], { type: "puzzle" }), lv.log);
    expect(back.peekLeft).toBe(0);
  });
});

describe("一盘的事件和重放", () => {
  it("两边停一手就数子；同一串事件重放出同样的输赢、目数（判死子种子固定）", () => {
    const spec = game({ margin: 2 });
    const r = rules(["gKomi"]);
    const g = playOut(new GoLevelGame(spec, r), [40, 41, 31, 49, 22, 23]);
    expect(g.over).toBe(true);
    const back = replayGo(spec, r, g.log);
    expect(back.ok).toBe(true);
    expect(back.game.final!.mine).toBe(g.final!.mine);
    expect(back.game.result).toBe(g.result);
    // 要赢 2 目以上：赢得少也算没过
    expect(g.result).toBe(g.final!.mine >= 2 ? "win" : "lose");
  });

  it("不合规则的事件重放不过", () => {
    const g = new GoLevelGame(game(), rules([]));
    g.play(40);
    expect(replayGo(game(), rules([]), [...g.log, ["y", 41]]).ok).toBe(false);
    expect(replayGo(game(), rules([]), [["h", 40]]).ok).toBe(false);
  });
});

describe("一趟（围棋）", () => {
  const grudge: GoGrudge = { rec: "20261101-120000-abcd", turn: 20, you: WHITE, komi: 7.5, start: { black: [20, 30, 40], white: [21, 31], turn: WHITE }, text: "第 20 手翻盘（11 月 1 日那盘，第 20 手）" };

  it("地图：每条路按围棋的时间表在 15–30 分钟内；关主只有较真、捉弄、急性子（没有「仇」不出记仇、不给旧账）", () => {
    for (let s = 1; s <= 40; s++) {
      const run = mapRun({ game: "go", seed: s, pool: [...GO_START_POOL, "grudge"], bosses: ["serious", "tease", "hasty", "grudge"] });
      expect(checkMap(run.map, GO_MINUTES).ok).toBe(true);
      expect(run.boss.id).not.toBe("grudge");
      expect(run.pool).not.toContain("grudge");
    }
  });

  it("记仇：有「仇」时可能是关主；关主那关从摆好的局面接着下、你拿她那一方", () => {
    let run: Run | null = null;
    for (let s = 1; s < 200 && !run; s++) {
      const r = mapRun({ game: "go", seed: s, bosses: ["serious", "grudge"], grudge });
      if (r.boss.id === "grudge") run = r;
    }
    expect(run).not.toBeNull();
    expect(run!.pool).not.toContain("grudge");
    const spec = levelSpec(run!, run!.map.layers[5][0]);
    expect(spec).toMatchObject({ type: "game", boss: "grudge", you: WHITE, start: grudge.start, margin: 0.5 });
    const g = new GoLevelGame(spec, rules(["gCorner", "gSmall"], { fresh: false, you: WHITE }));
    expect(g.n).toBe(9);
    expect(g.cells[20]).toBe(BLACK);
    expect(g.turn).toBe(WHITE);
  });

  it("旧账：拿了顶上的关主就换成记仇（险途多带的那条留着）", () => {
    let run = mapRun({ game: "go", seed: 3, serious: 1, pool: [...GO_START_POOL, "grudge"], bosses: ["serious"], grudge });
    expect(run.boss.id).toBe("serious");
    expect(run.pool).toContain("grudge");
    const extra = run.boss.extra;
    run = { ...run, phase: "pick", offer: { kind: "pick", cards: ["grudge"] } };
    run = pick(run, "grudge");
    expect(run.boss).toMatchObject({ id: "grudge", rules: extra ? [extra] : [] });
  });

  it("关：题从题库挑（这一档）；守只挑活题；局 9 路你执黑、层越高要赢得越多", () => {
    const run = mapRun({ game: "go", seed: 11, pool: GO_START_POOL });
    const at = (type: string) => run.map.layers.flat().find((n) => n.type === type);
    const start = levelSpec(run, run.map.layers[0][0], GO_BANK);
    expect(start.type).toBe("puzzle");
    expect(start.candidates!.every((p) => (p as unknown as GoPuzzle).level === 1)).toBe(true);
    const d = { id: "3-0", layer: 3, type: "defend" };
    expect(levelSpec(run, d, GO_BANK).candidates!.every((p) => (p as unknown as GoPuzzle).goal === "live")).toBe(true);
    const g1 = levelSpec(run, { id: "1-0", layer: 1, type: "game" }, GO_BANK);
    const g4 = levelSpec(run, { id: "4-0", layer: 4, type: "game" }, GO_BANK);
    expect(g1).toMatchObject({ type: "game", you: BLACK, size: 9 });
    expect(g4.margin!).toBeGreaterThan(g1.margin!);
    expect(at("boss")).toBeTruthy();
  });
});

describe("插件：核对、局外（围棋一份）", () => {
  it("一趟走到开局那道题：照主线下核得过，乱报一手核不过", () => {
    const d = emptyJourney();
    const o = { at: 0, stage: 1, seed: () => 5 };
    expect(handle(d, { type: "journey-start", serious: 0, game: "go" }, o)[0].kind).toBe("start");
    expect(d.active!.game).toBe("go");
    handle(d, { type: "journey-pick", id: null, drop: null, game: "go" }, o);
    handle(d, { type: "journey-choose", node: "0-0", game: "go" }, o);
    const run = d.active!;
    const p = run.level!.spec.candidates![0] as unknown as GoPuzzle;
    handle(d, { type: "journey-puzzle", id: p.id!, game: "go" }, o);
    const line = mainLine(p)!;
    const log: unknown[] = [];
    for (let k = 0; k < line.length; k += 2) log.push(["y", line[k]]);
    expect(judge(d.active!, "win", log, GO_KIT)).toEqual({ ok: true });
    expect(judge(d.active!, "win", [["y", line[0] === 0 ? 1 : 0]], GO_KIT).ok).toBe(false);
    const ev = handle(d, { type: "journey-finish", result: "win", why: "", log, ms: 1000, board: null, moves: 1, trapped: false, game: "go" }, o);
    expect(ev[0]).toMatchObject({ kind: "passed" });
    expect(d.active!.phase).toBe("pick");
  });

  it("页面来的：带 game: go 的认得，围棋的事件种类（t 连下、s 透视、停一手 100）", () => {
    const m = parseJourneyMsg({ type: "journey-progress", game: "go", log: [["t"], ["y", 40], ["y", PASS_CODE], ["s", 3]], ms: 10 });
    expect(m).toMatchObject({ game: "go", type: "journey-progress" });
    expect(parseJourneyMsg({ type: "journey-progress", game: "go", log: [["w"]], ms: 10 })).toBeNull();
    expect(parseJourneyMsg({ type: "journey-finish", game: "go", result: "win", log: [], ms: 0, board: new Array(49).fill(0), moves: 0 })).toMatchObject({ board: expect.any(Array) });
  });

  it("局外：旧账到了「老对手」才进卡池；页面那一份写着围棋", () => {
    const d = emptyJourney();
    expect(unlocksFor(d, 2, GO_KIT)).not.toContain("grudge");
    expect(unlocksFor(d, 3, GO_KIT)).toContain("grudge");
    const v = journeyView(d, 1, GO_KIT);
    expect(v.game).toBe("go");
    expect(v.open).toBe(true);
    expect(v.locked.find((x) => x.id === "grudge")?.how).toBe("到了「老对手」");
  });

  it("记仇只在「老对手」去找；找不到不出这个关主", () => {
    const d = emptyJourney();
    let asked = 0;
    handle(d, { type: "journey-start", serious: 0, game: "go" }, { at: 0, stage: 2, seed: () => 1, grudge: () => (asked++, null) });
    handle(d, { type: "journey-pick", id: null, drop: null, game: "go" }, { at: 0, stage: 2, seed: () => 1, grudge: () => (asked++, null) });
    expect(asked).toBe(0);
    d.active = null;
    handle(d, { type: "journey-start", serious: 0, game: "go" }, { at: 0, stage: 3, seed: () => 1, grudge: () => (asked++, null) });
    handle(d, { type: "journey-pick", id: null, drop: null, game: "go" }, { at: 0, stage: 3, seed: () => 1, grudge: () => (asked++, null) });
    expect(asked).toBe(1);
    expect(d.active!.boss.id).not.toBe("grudge");
    expect(GO_BOSSES.find((b) => b.id === "grudge")?.stage).toBe(3);
  });
});

describe("从旧事里找「仇」（src/go-grudge.ts）", () => {
  // 一盘 9 路：几手正常的棋，你执黑，第 5 手（你下的）「翻盘」
  const moves = [40, 30, 22, 58, 50, 32, 24, 48];
  const rec = (o: Partial<GameRecord["meta"]> = {}): GameRecord => ({
    id: "20261101-120000-abcd",
    v: 1,
    meta: { game: "go", size: 9, komi: 7.5, mode: "play", level: "normal", you: "black", result: "you", turns: moves.length, startedAt: 0, ...o },
    moves: moves.map((cell, k) => ({ cell, by: k % 2 ? "her" : "you", score: 0, diff: null })),
    talk: [],
  });
  const item: LedgerItem = { id: "l1", at: Date.UTC(2026, 10, 1), game: "go", kind: "chou", key: "comeback", text: "第 5 手翻盘，她到现在不服", rec: "20261101-120000-abcd", told: 0 };

  it("摆到转折那一手之前、她拿你那一方：你执白，轮到黑", () => {
    const g = grudgeOf(item, rec(), { sims: 300 })!;
    expect(g).not.toBeNull();
    expect(g.turn).toBe(5);
    expect(g.you).toBe(WHITE);
    expect(g.start.turn).toBe(BLACK);
    const ref = new Game({ size: 9 });
    for (const c of moves.slice(0, 4)) ref.play(c);
    expect(g.start.black.sort()).toEqual([...ref.cells].flatMap((c, i) => (c === BLACK ? [i] : [])).sort());
    expect(g.text).toContain("第 5 手");
  });

  it("13 路、指点局、没有记录的不要；最近的不合格挑下一盘", () => {
    expect(grudgeOf(item, rec({ size: 13 }), { sims: 300 })).toBeNull();
    expect(grudgeOf(item, rec({ mode: "guide" }), { sims: 300 })).toBeNull();
    const older = { ...item, id: "l0", at: item.at - 1000, rec: "old" };
    const newer = { ...item, id: "l2", at: item.at + 1000, rec: "gone" };
    const found = findGrudge([older, newer, { ...item, game: "xiangqi" }], (id) => (id === "old" ? { ...rec(), id: "old" } : null), { sims: 300 });
    expect(found?.rec).toBe("old");
  });
});

it("卡都有名字和说明（界面用）", () => {
  for (const c of cardsOf("go")) {
    expect(cardById(c.id)).toBe(c);
    expect(c.text.length).toBeGreaterThan(4);
  }
});
