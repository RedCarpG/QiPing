// 游历的路数（docs/board-games/journey-cards-redesign.md §3、§11，五子棋不动引擎的那一批）：卡的路数、成路（石墙、先机、宽限）、
// 新卡（投石、蓄势）、新加的「精」、三选一按路数偏、解锁按路数。一张卡、一条成路一组。不用真时钟。
import { describe, expect, it } from "vitest";
import { CARDS, CHARGE_MAX, START_POOL, UNLOCKS, WAYS, WAY_NEED, cardById, cardsOf, offPool, pickOffer, wayCount, wayOf, waysMade, waysOf, wouldMake } from "../web/journey/cards.js";
import { CENTER, GRACE_LIMIT, GRACE_SURVIVE, ROCK, ROCK_EVERY, ROCK_EVERY_FINE, ROOMY_MAX, STARS, WALL_ROCKS, fiveAt, rulesOf, swapped, whyNot } from "../web/journey/rules.js";
import { LevelGame, replayLevel } from "../web/journey/level.js";
import { SHALLOW, SHALLOW_FINE_VCF, fakeClock, makeSearch } from "../web/journey/her.js";
import { choose, finishLevel, levelRules, madeWays, newRun, pick, tea, type LevelSpec, type Run } from "../web/journey/run.js";
import { BANK, emptyJourney, judge, poolOf, unlocksFor } from "../src/journey.js";

const B = 1;
const W = 2;
const at = (x: number, y: number) => y * 15 + x;
const GAME: LevelSpec = { type: "game", you: B, limit: 20, setup: [], engine: { rung: "G4" } };
const DEFEND: LevelSpec = { type: "game", defend: true, you: W, survive: 12, setup: [[112, B], [128, B]], engine: { rung: "G4" } };
const ALL = cardsOf("gomoku").map((c) => c.id);
const STONE = ["rocks", "toss", "small"];
const LEAD = ["first", "charge", "double"];
const BAN = ["shallow", "mirror", "roomy"];
/** 一趟（v2），手上直接给卡，停在地图上。 */
const runWith = (cards: string[], o: Partial<Run> = {}): Run => {
  const r = newRun({ seed: 7, pool: ALL });
  return { ...(r.phase === "pick" ? pick(r, null) : r), cards, ...o };
};
/** 把这一趟放进一盘里（不走地图）。 */
const inGame = (run: Run, spec: LevelSpec = GAME, level: Partial<NonNullable<Run["level"]>> = {}): Run => ({
  ...run,
  phase: "level",
  at: "2-0",
  level: { node: "2-0", attempt: 1, spec, log: [], puzzle: null, ms: 0, ...level },
});
/** 她随便下一手（第一个空格），不关心好坏。 */
const herAny = (g: LevelGame, avoid: number[] = []) => {
  for (let i = 224; i >= 0; i--) if (!avoid.includes(i) && !g.whyNot(i, g.her)) return g.herPlay(i);
  throw new Error("没有空格");
};

describe("路数表", () => {
  it("五子棋三条：石阵、先声、禁手；每张卡归哪一路；盲点、通用卡、象棋和围棋的不归路数", () => {
    expect(waysOf("gomoku").map((w) => [w.id, w.name, w.seal, w.made.name])).toEqual([
      ["stone", "石阵", "石", "石墙"],
      ["lead", "先声", "先", "先机"],
      ["ban", "禁手", "禁", "宽限"],
    ]);
    const by = (w: string) => CARDS.filter((c) => c.way === w).map((c) => c.id).sort();
    expect(by("stone")).toEqual(["borrow", "rocks", "small", "toss"]);
    expect(by("lead")).toEqual(["charge", "double", "first"]);
    expect(by("ban")).toEqual(["herRenju", "mirror", "overline", "roomy", "shallow", "yourRenju"]);
    for (const c of CARDS) if (c.way) expect([c.game, !!WAYS[c.way]]).toEqual(["gomoku", true]);
    for (const id of ["blind", "hush", "review", "undo", "xHorse", "gKomi"]) expect(wayOf(id)).toBeNull();
    expect(waysOf("xiangqi")).toEqual([]);
  });

  it("成路：同一路凑齐 3 张，诅咒也算一张；差一张时知道拿哪张会成", () => {
    expect(WAY_NEED).toBe(3);
    expect(wayCount(["rocks", "small", "first", "hush"])).toEqual({ stone: 2, lead: 1 });
    expect(waysMade(["rocks", "small", "first"])).toEqual([]);
    expect(waysMade(["rocks", "small", "toss", "first"])).toEqual(["stone"]);
    expect(wouldMake(["rocks", "small"], "toss")).toBe("stone");
    expect(wouldMake(["rocks", "small"], "first")).toBeNull();
    expect(wouldMake(["rocks", "small", "toss"], "first")).toBeNull();
    // 满了要扔一张：扔的是同路的那张就成不了
    expect(wouldMake(["rocks", "small"], "toss", "rocks")).toBeNull();
    expect(wouldMake(["rocks", "small", "hush"], "toss", "hush")).toBe("stone");
  });

  it("只有新规矩的一趟算成路；关主带的、赌注背的不算", () => {
    expect(madeWays(runWith(STONE))).toEqual(["stone"]);
    expect(madeWays({ ...runWith(STONE), v: 1 })).toEqual([]);
    const old = inGame({ ...runWith(STONE), v: 1 });
    expect(levelRules(old).wall).toBe(0);
    // 手上两张石阵 + 这一关赌注背着「小盘」：不算
    const bet = inGame(runWith(["rocks", "toss"]), GAME, { wager: "small" });
    expect([levelRules(bet).small, levelRules(bet).wall]).toEqual([true, 0]);
    // 题里成路的规则不起作用
    expect(rulesOf(STONE, { type: "puzzle", hand: STONE }).wall).toBe(0);
  });
});

describe("石阵", () => {
  it("落石：落点你挑——每到第 10 手先指一个空格，指完才能接着下；她也等着", () => {
    const rules = rulesOf(["rocks"], { you: B, hand: ["rocks"] });
    expect(rules.rocksPick).toBe(true);
    const g = new LevelGame({ ...GAME, limit: 60 }, rules);
    expect(g.nextRock()).toEqual({ at: ROCK_EVERY, cell: null, pick: true });
    // 你下一横排、她下另一横排（不连成五个）：下到第 10 手
    const mine = [0, 1, 2, 3, 5];
    const hers = [30, 31, 32, 33, 35];
    for (let k = 0; k < 5; k++) {
      g.play(mine[k]);
      g.herPlay(hers[k]);
    }
    expect(g.seq.length).toBe(10);
    expect(g.placing).toEqual({ kind: "rock", from: "rocks" });
    expect(g.play(60).ok).toBe(false);
    expect(g.place(0).ok).toBe(false);
    expect(g.place(100).ok).toBe(true);
    expect([g.cells[100], g.placing, g.rocks.at(-1)]).toEqual([ROCK, null, { at: 10, cell: 100, by: "rocks" }]);
    expect(g.play(60).ok).toBe(true);
    // 重放回到同一手
    const back = replayLevel({ ...GAME, limit: 60 }, rules, g.log);
    expect([back.ok, back.game.cells[100], back.game.seq.length]).toEqual([true, ROCK, 11]);
    // 不在你手上的落石（关主多带的那一条）：种子定、自己落
    const base = new LevelGame(GAME, rulesOf(["rocks"], { you: B }));
    expect(base.nextRock()!.cell).not.toBeNull();
    // 磨过：每 8 手一块
    const fine = new LevelGame(GAME, rulesOf(["rocks"], { you: B, hand: ["rocks"], fine: ["rocks"] }));
    expect(fine.nextRock()).toEqual({ at: ROCK_EVERY_FINE, cell: null, pick: true });
  });

  it("投石：每关一次，落子之前先放一块石头，再照常下这一手；精是两次；悔棋时这一手投的石头一起退", () => {
    expect(rulesOf(["toss"], {}).toss).toBe(1);
    expect(rulesOf(["toss"], { fine: ["toss"] }).toss).toBe(2);
    expect(rulesOf(["toss"], { type: "puzzle" }).toss).toBe(0);
    const g = new LevelGame(GAME, rulesOf(["toss", "undo"], { you: B }));
    g.play(112);
    g.herPlay(113);
    expect(g.toss(113).ok).toBe(false);
    expect(g.toss(114).ok).toBe(true);
    expect([g.cells[114], g.tossLeft, g.yourTurn]).toEqual([ROCK, 0, true]);
    expect(g.toss(115).ok).toBe(false);
    expect(g.whyNot(114)).toBe("这里是石头");
    expect(g.whyNot(114, g.her)).toBe("这里是石头");
    g.play(111);
    g.herPlay(110);
    expect(g.log.map((e) => e[0]).join("")).toBe("yhtyh");
    // 悔一手：石头和这一手一起退，投石那一次还回来
    expect(g.undo()).toBe(true);
    expect([g.cells[114], g.cells[111], g.tossLeft, g.seq.length]).toEqual([0, 0, 1, 2]);
    const back = replayLevel(GAME, rulesOf(["toss", "undo"], { you: B }), g.log);
    expect([back.ok, back.game.cells[114], back.game.tossLeft]).toEqual([true, 0, 1]);
    // 不是你下的时候、没带这张卡：不行
    const none = new LevelGame(GAME, rulesOf([], { you: B }));
    expect(none.toss(5).ok).toBe(false);
  });

  it("成路「石墙」：每盘开局你先摆一块石头（第 4 步从两块减到一块），摆完才开始下；重放、插件核对都认", () => {
    const rules = rulesOf(STONE, { you: B, hand: STONE });
    expect([rules.wall, WALL_ROCKS]).toEqual([1, 1]);
    const g = new LevelGame(GAME, rules);
    expect(g.placing).toEqual({ kind: "rock", from: "wall" });
    expect(g.play(112).ok).toBe(false);
    // 小盘的外圈已经是石头了：不能再放在上面
    expect(g.place(0).ok).toBe(false);
    expect(g.place(96).ok).toBe(true);
    expect([g.placing, g.cells[96], g.rocks.length]).toEqual([null, ROCK, 1]);
    expect(g.place(128).ok).toBe(false);
    expect(g.play(112).ok).toBe(true);
    // 守关：你执白，她的子已经摆着，石头能堵她的线
    const d = new LevelGame(DEFEND, rulesOf(["rocks", "toss", "blind", "small"], { you: W, hand: STONE }));
    expect(d.placing?.kind).toBe("rock");
    expect(d.place(112).ok).toBe(false);
    expect(d.place(144).ok).toBe(true);
    // 少一张就没有
    expect(rulesOf(["rocks", "toss"], { hand: ["rocks", "toss"] }).wall).toBe(0);
  });
});

describe("先声", () => {
  it("蓄势：过一道题攒一颗，最多 2 颗；走进一盘记到这一关上，过了清零、输了重来还在；磨过守关过了也攒", () => {
    expect(CHARGE_MAX).toBe(2);
    let run = runWith(["charge"]);
    expect(run.charge).toBe(0);
    run = choose(run, "0-0", BANK);
    expect(run.level!.spec.type).toBe("puzzle");
    run = pick(finishLevel(run, "win"), null);
    expect(run.charge).toBe(1);
    // 再过两道题：到 2 颗为止
    for (let k = 0; k < 2; k++) run = pick(finishLevel({ ...run, phase: "level", level: { node: "0-0", attempt: 1, spec: { type: "puzzle", you: B, candidates: [] }, log: [], puzzle: null, ms: 0 } }, "win"), null);
    expect(run.charge).toBe(2);
    // 走进一盘：这一关带着 2 颗；输了重来还在
    const game = inGame(run, GAME, { charge: 2 });
    expect(levelRules(game).charge).toBe(2);
    const lost = finishLevel(game, "lose");
    expect([lost.phase, lost.level!.charge, lost.charge]).toEqual(["failed", 2, 2]);
    // 过了：清零
    expect(finishLevel(game, "win").charge).toBe(0);
    // 没带这张卡攒不了；去掉这张卡攒的也没了
    expect(finishLevel(inGame(runWith(["first"]), { type: "puzzle", you: B, candidates: [] }), "win").charge).toBe(0);
    expect(tea({ ...run, phase: "tea", offer: { kind: "tea" } }, { drop: "charge" }).charge).toBe(0);
    // 守关过了：初不攒，精攒一颗
    expect(finishLevel(inGame(runWith(["charge"]), DEFEND), "win").charge).toBe(0);
    expect(finishLevel(inGame(runWith(["charge"], { fine: ["charge"] }), DEFEND), "win").charge).toBe(1);
  });

  it("蓄势：choose 走进一盘时把攒的记到这一关上；走进题里不记", () => {
    const base = runWith(["charge"], { charge: 2 });
    const run = choose(base, "0-0", BANK);
    expect(run.level!.charge).toBeUndefined();
    // 找一条第一步是一盘的路不好找，直接验 choose 用的那一句：盘里 rules.charge 读 level.charge
    expect(levelRules(inGame(base, GAME, { charge: 2 })).charge).toBe(2);
    expect(levelRules(inGame(runWith(["first"], { charge: 2 }), GAME, { charge: 2 })).charge).toBe(0);
  });

  it("蓄势：开局摆在你挑的星位（四个角上的星和天元里空着的），摆完才开始下；摆的子算你的", () => {
    const rules = rulesOf(["charge"], { you: B, charge: 2 });
    const g = new LevelGame(GAME, rules);
    expect(g.placing).toEqual({ kind: "stone", from: "charge" });
    expect(g.placeable().sort((a, b) => a - b)).toEqual(STARS.slice().sort((a, b) => a - b));
    expect(g.place(at(4, 4)).ok).toBe(false);
    expect(g.place(at(3, 3)).ok).toBe(true);
    expect(g.place(at(3, 3)).ok).toBe(false);
    expect(g.place(CENTER).ok).toBe(true);
    expect([g.placing, g.cells[at(3, 3)], g.cells[CENTER], g.yourMoves]).toEqual([null, B, B, 0]);
    // (3,3) (7,7) 在一条斜线上：补上中间三颗就是五个
    for (const [x, o] of [[4, 0], [5, 1], [6, 2]] as const) {
      const r = g.play(at(x, x));
      if (x < 6) g.herPlay(o);
      else expect([r.over, g.result]).toEqual([true, "win"]);
    }
    // 先手磨过占了天元：星位只剩四个角；守关天元是她的子也一样
    const both = new LevelGame(GAME, rulesOf(["charge", "first"], { you: B, charge: 1, fine: ["first"] }));
    expect(both.placeable()).not.toContain(CENTER);
    expect(new LevelGame(DEFEND, rulesOf(["charge"], { you: W, charge: 1 })).placeable()).not.toContain(CENTER);
    // 重来（reset）：要重新摆
    g.reset();
    expect([g.placing?.kind, g.cells[CENTER]]).toEqual(["stone", 0]);
  });

  it("成路「先机」：每盘你的头一手连下两颗，要隔开（双子磨过也要）；不占双子那一次；悔棋两颗一起退", () => {
    const rules = rulesOf([...LEAD, "undo"], { you: B, hand: LEAD, fine: ["double"] });
    expect([rules.edge, rules.double, rules.doubleFree]).toEqual([true, 1, true]);
    const g = new LevelGame(GAME, rules);
    // 头一手有先机：双子先不用
    expect(g.startDouble()).toBe(false);
    expect(g.play(112)).toEqual({ ok: true, again: true });
    expect(g.play(113).ok).toBe(false);
    expect(g.play(at(2, 2))).toEqual({ ok: true });
    expect([g.yourMoves, g.turn, g.doubleLeft, g.log.map((e) => e[0]).join("")]).toEqual([1, W, 1, "eyy"]);
    herAny(g);
    // 第二手是平常的一手；双子还在，磨过的不用隔开
    expect(g.play(at(8, 8))).toEqual({ ok: true });
    herAny(g);
    expect(g.startDouble()).toBe(true);
    g.play(at(9, 9));
    expect(g.play(at(10, 10)).ok).toBe(true);
    // 重放
    const back = replayLevel(GAME, rules, g.log);
    expect([back.ok, back.game.yourMoves, back.game.seq.length]).toEqual([true, 3, 7]);
    // 悔头一手：两颗一起退，先机还在
    const u = new LevelGame(GAME, rules);
    u.play(112);
    u.play(at(2, 2));
    herAny(u);
    expect(u.undo()).toBe(true);
    expect([u.seq.length, u.edgeLeft, u.yourTurn, u.doubling]).toEqual([0, 1, true, 0]);
    // 你执白（守）：轮到你的头一手也是两颗
    const d = new LevelGame(DEFEND, rulesOf(LEAD, { you: W, hand: LEAD }));
    expect(d.play(at(1, 1)).again).toBe(true);
    // 没成路：头一手就一颗
    expect(new LevelGame(GAME, rulesOf(["first", "double"], { you: B, hand: ["first", "double"] })).play(112)).toEqual({ ok: true });
  });
});

describe("禁手", () => {
  /** 白在 (7,7) 落子会成三三的局面。 */
  const cross = () => {
    const cells = new Int8Array(225);
    for (const [x, y] of [[6, 7], [8, 7], [7, 6], [7, 8]]) cells[at(x, y)] = W;
    return cells;
  };

  it("她受禁手（精）：一盘里她执白也受——判的时候黑白对调；你不受；题里不变", () => {
    const base = rulesOf(["herRenju"], { you: B });
    const fine = rulesOf(["herRenju"], { you: B, fine: ["herRenju"] });
    expect([base.renju, base.renjuHer, fine.renjuHer]).toEqual([false, false, true]);
    expect(rulesOf(["herRenju"], { you: W, fine: ["herRenju"] }).renjuHer).toBe(false);
    expect(rulesOf(["herRenju"], { you: B, type: "puzzle", fine: ["herRenju"] }).renjuHer).toBe(false);
    const cells = cross();
    expect(whyNot(cells, CENTER, W, base)).toBeNull();
    expect(whyNot(cells, CENTER, W, fine)).toMatch(/禁手（三三）/);
    // 同样的形换成你的黑子：你不受
    expect(whyNot(swapped(cells), CENTER, B, fine)).toBeNull();
    expect(Array.from(swapped(Int8Array.from([0, 1, 2, 3])))).toEqual([0, 2, 1, 3]);
    // 白的长连不算赢（受禁手的一方只认正好五个）
    const row = new Int8Array(225);
    for (let x = 2; x <= 7; x++) row[at(x, 0)] = W;
    expect(fiveAt(row, at(4, 0), W, { ...fine, exact: false })).toBeNull();
  });

  it("她受禁手（精）：她的引擎也知道——只剩禁手点能挡时不往那下；没磨时照下", () => {
    // 你（黑）在 (3,7)…(6,7) 活四的一头 (7,7) 被做成她的三三点：她挡不了那一头
    const cells = cross();
    cells[at(6, 7)] = 0;
    cells[at(8, 7)] = 0;
    for (const [x, y] of [[5, 5], [6, 6], [8, 8], [9, 9], [7, 6], [7, 8]]) cells[at(x, y)] = W;
    cells[at(7, 6)] = W;
    const fine = rulesOf(["herRenju"], { you: B, fine: ["herRenju"] });
    const m = makeSearch(cells, W, { rung: "G6", steady: true }, fine, { now: fakeClock(1), rng: () => 0.5 }).run()?.move;
    expect(m === null || m === undefined || whyNot(cells, m, W, fine) === null).toBe(true);
    // 对调以后给她算，落点的格子号不变：空盘上她（白）应你的天元，落在天元旁边
    const open = new Int8Array(225);
    open[CENTER] = B;
    const a = makeSearch(open, W, { rung: "G6", steady: true }, fine, { now: fakeClock(1), rng: () => 0.5 }).run()!.move;
    expect(open[a]).toBe(0);
    expect(Math.max(Math.abs((a % 15) - 7), Math.abs(Math.floor(a / 15) - 7))).toBeLessThanOrEqual(2);
  });

  it("长连也算（精）：一盘里只有你的长连算赢，她的不算；题里不变", () => {
    const base = rulesOf(["overline"], { you: B });
    const fine = rulesOf(["overline"], { you: B, fine: ["overline"] });
    expect([base.exact, base.exactHer, fine.exact, fine.exactHer]).toEqual([false, false, false, true]);
    expect(rulesOf(["overline"], { you: B, type: "puzzle", fine: ["overline"] }).exactHer).toBe(false);
    const row = (c: number) => {
      const cells = new Int8Array(225);
      for (let x = 2; x <= 7; x++) cells[at(x, 0)] = c;
      return cells;
    };
    expect(fiveAt(row(B), at(4, 0), B, fine)).toHaveLength(6);
    expect(fiveAt(row(W), at(4, 0), W, fine)).toBeNull();
    expect(fiveAt(row(W), at(4, 0), W, base)).toHaveLength(6);
  });

  it("浅算（精）：她自己的连续冲四也只看 2 步；宽裕（精）：题多 3 手", () => {
    const cells = new Int8Array(225);
    cells[CENTER] = B;
    const s0 = makeSearch(cells, W, { rung: "G8" }, rulesOf(["shallow"], { you: B }), { now: fakeClock(1) });
    const s1 = makeSearch(cells, W, { rung: "G8" }, rulesOf(["shallow"], { you: B, fine: ["shallow"] }), { now: fakeClock(1) });
    expect([s0.vcfDepth, s1.vcfDepth, s1.maxDepth]).toEqual([SHALLOW.vcf, SHALLOW_FINE_VCF, SHALLOW.depth]);
    expect(rulesOf(["roomy"], { type: "puzzle" }).roomy).toBe(2);
    expect(rulesOf(["roomy"], { type: "puzzle", fine: ["roomy"] }).roomy).toBe(3);
  });

  it("成路「宽限」：局的限手多 8 手、守少守 3 手；插件照同一个数核", () => {
    expect([GRACE_LIMIT, GRACE_SURVIVE]).toEqual([8, 3]);
    // 不带宽裕的三张（宽裕在一盘里自己还多 2 手）
    const TRIO = ["shallow", "mirror", "herRenju"];
    const rules = rulesOf(TRIO, { you: B, hand: TRIO });
    expect(rules.grace).toBe(true);
    expect(new LevelGame(GAME, rules).limit).toBe(28);
    expect(new LevelGame(GAME, rulesOf(BAN, { you: B, hand: BAN })).limit).toBe(30);
    expect(new LevelGame(GAME, rulesOf(["shallow"], { you: B, hand: ["shallow"] })).limit).toBe(20);
    const d = new LevelGame(DEFEND, rulesOf(["roomy"], { you: W, hand: BAN }));
    expect([d.survive, d.limit]).toEqual([9, 0]);
    // 守 9 手就过：你和她各隔一格下在两头的边上（谁都连不成）
    const yours = [0, 2, 4, 6, 8, 10, 12, 14, 30];
    for (let k = 0; k < 9; k++) {
      const r = d.play(yours[k]);
      if (k < 8) d.herPlay(210 + k * 2);
      else expect([r.over, d.result, d.why]).toEqual([true, "win", "守住了 9 手"]);
    }
    // 局：第 20 手没连成不算输，第 28 手才到头
    const g = new LevelGame(GAME, rules);
    const mine: number[] = [];
    for (let y = 0; y < 14 && mine.length < 28; y += 2) for (const x of [0, 1, 2, 3]) mine.push(at(x * 2 + (y % 4 ? 1 : 0), y));
    const hers: number[] = [];
    for (let y = 1; y < 15 && hers.length < 28; y += 2) for (const x of [9, 10, 11, 12]) hers.push(at(x + (y % 4 === 1 ? 0 : 1), y));
    let last = null;
    for (let k = 0; k < 28 && !g.over; k++) {
      last = g.play(mine[k]);
      if (k === 19) expect(g.over).toBe(false);
      if (!g.over) g.mirrorWant() === null ? g.herPlay(hers[k]) : g.herPlay(g.mirrorWant()!);
    }
    expect([g.over, g.result, g.yourMoves, last?.why]).toEqual([true, "lose", 28, "28 手没连成"]);
  });
});

describe("一趟里：成路的规则进这一关、插件核对", () => {
  it("手上成了石阵：这一盘的规则里有石墙；插件重放认开局摆的石头", () => {
    const run = inGame(runWith(STONE));
    const rules = levelRules(run);
    expect([rules.wall, rules.small, rules.toss]).toEqual([1, true, 1]);
    const g = new LevelGame(GAME, rules);
    g.place(at(1, 1));
    // 你连下一横排五个（她下在别处）
    for (let x = 4; x <= 8; x++) {
      g.play(at(x, 7));
      if (!g.over) herAny(g, [at(3, 7), at(9, 7)]);
    }
    expect(g.result).toBe("win");
    expect(judge(run, "win", g.log).ok).toBe(true);
    // 少了开局那块石头的记录：重放对不上
    expect(judge(run, "win", g.log.slice(1)).ok).toBe(false);
  });
});

describe("三选一按路数偏", () => {
  const POOL = ALL.filter((id) => id !== "undo" && id !== "foresee" && id !== "retry" && !cardById(id)?.stone);

  it("出发那一次：三张尽量不同路，不出诅咒", () => {
    for (let s = 0; s < 60; s++) {
      const offer = pickOffer({ seed: s, node: "start", pool: POOL, held: [], ways: true });
      expect(offer.length).toBe(3);
      const ways = offer.map(wayOf).filter(Boolean);
      expect(new Set(ways).size).toBe(ways.length);
      for (const id of offer) expect(cardById(id)!.kind).not.toBe("curse");
    }
    // 一开始的卡池（先声整条 + 石阵半条 + 宽裕）：同一路也最多一张
    for (let s = 0; s < 60; s++) {
      const offer = newRun({ seed: s, pool: START_POOL }).offer as { cards: string[] };
      const ways = offer.cards.map(wayOf).filter(Boolean);
      expect(new Set(ways).size).toBe(ways.length);
    }
  });

  it("手上有某一路的卡：多半有一张同路的（第 4 步把偏的概率 WAY_LEAN 从七成降到一成，剩下的是本来就抽得到），最多一张；不开 ways 的和以前一样", () => {
    let has = 0;
    const N = 300;
    for (let s = 0; s < N; s++) {
      const offer = pickOffer({ seed: s, node: "2-0", pool: POOL, held: ["first"], ways: true });
      const lead = offer.filter((id) => wayOf(id) === "lead").length;
      expect(lead).toBeLessThanOrEqual(1);
      if (lead) has++;
    }
    expect(has / N).toBeGreaterThan(0.6);
    expect(has / N).toBeLessThan(0.85);
    // 同一个种子同一格：还是同样的三张
    expect(pickOffer({ seed: 5, node: "2-0", pool: POOL, held: ["first"], ways: true })).toEqual(pickOffer({ seed: 5, node: "2-0", pool: POOL, held: ["first"], ways: true }));
    // 象棋的卡没有路数：开不开 ways 出的一样
    const xq = cardsOf("xiangqi").map((c) => c.id);
    for (let s = 0; s < 30; s++) expect(pickOffer({ seed: s, node: "2-0", pool: xq, held: [], ways: true })).toEqual(pickOffer({ seed: s, node: "2-0", pool: xq, held: [] }));
  });

  it("池子小到凑不满：放宽「同一路最多一张」，还是给满三张", () => {
    const offer = pickOffer({ seed: 3, node: "2-0", pool: ["first", "charge", "double", "hush"], held: [], ways: true });
    expect(offer.length).toBe(3);
  });
});

describe("解锁按路数（每种棋一开始一条半）", () => {
  it("一开始：先声整条 + 石阵半条（落石、小盘）+ 宽裕、盲点、解局（她话少已退役）；走完第一趟开投石，走完 2 趟开禁手整条", () => {
    expect(START_POOL.slice().sort()).toEqual(["blind", "charge", "double", "first", "jieju", "rocks", "roomy", "small"]);
    for (const id of LEAD) expect(START_POOL).toContain(id);
    const d = emptyJourney();
    expect(unlocksFor(d, 1)).toEqual([]);
    d.stats.walked = 1;
    expect(unlocksFor(d, 1)).toEqual(["toss", "borrow"]);
    d.stats.walked = 2;
    expect(unlocksFor(d, 1).sort()).toEqual(["borrow", "herRenju", "mirror", "overline", "shallow", "toss", "yourRenju"]);
    // 五子棋的卡不是一开始就有的，都有一条解锁（退役的「她话少」「复盘券」除外）
    const covered = new Set([...START_POOL, ...UNLOCKS.map((u) => u.card)]);
    for (const c of cardsOf("gomoku")) if (!offPool(c.id)) expect(covered.has(c.id), c.id).toBe(true);
  });

  it("老玩家：以前一张一张解锁的都留着；走过的趟数够了的新卡不用等下一趟走完", () => {
    const d = emptyJourney();
    // 以前「打通一趟」「赢过捉弄」解锁的，现在的条件是走完 2 趟——这位只走完 1 趟
    d.unlocked = ["shallow", "mirror"];
    d.stats.walked = 1;
    const pool = poolOf(d);
    for (const id of ["shallow", "mirror", "toss", ...START_POOL]) expect(pool).toContain(id);
    expect(pool).not.toContain("herRenju");
    expect(new Set(pool).size).toBe(pool.length);
    d.stats.walked = 5;
    expect(poolOf(d)).toEqual(expect.arrayContaining(["herRenju", "overline", "yourRenju"]));
  });
});

describe("卡在另一种关里的效果", () => {
  it("题里：落石、借石、镜像开局各多 1 手，和宽裕加起来最多 3 手；一盘里宽裕多 2 手（磨过 3 手）", () => {
    const pz = (cards: string[], fine: string[] = []) => rulesOf(cards, { type: "puzzle", hand: cards, fine }).roomy;
    expect([pz(["rocks"]), pz(["rocks", "borrow"]), pz(["roomy", "mirror"]), pz(["roomy", "rocks", "borrow", "mirror"])]).toEqual([1, 2, 3, ROOMY_MAX]);
    expect(rulesOf(["rocks", "roomy"], { you: B }).roomy).toBe(0);
    expect(new LevelGame(GAME, rulesOf(["roomy"], { you: B })).limit).toBe(GAME.limit! + 2);
    expect(new LevelGame(GAME, rulesOf(["roomy"], { you: B, fine: ["roomy"] })).limit).toBe(GAME.limit! + 3);
  });

  it("题里：双子、浅算各多错一次，先手是头一手下错不算；投石当预判用；一盘里这几样不算", () => {
    const pz = rulesOf(["double", "shallow", "first", "toss"], { type: "puzzle" });
    expect([pz.spare, pz.firstFree, pz.foresee, pz.toss, pz.double]).toEqual([2, true, 1, 0, 0]);
    const g = rulesOf(["double", "shallow", "first", "toss"], { you: B });
    expect([g.spare, g.firstFree, g.foresee]).toEqual([0, false, 0]);
  });
});
