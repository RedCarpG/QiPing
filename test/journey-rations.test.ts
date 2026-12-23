// 游历的底子（docs/board-games/journey-cards-redesign.md §2，一趟 v2）：干粮、出发先挑一张、卡的「初 / 精」和茶歇三样、赌注、
// 一次性的小帮手挪出卡池、存档里 v1 的旧一趟照旧规矩走完。一条规矩一组。不用真时钟。
import { rmSync } from "node:fs";
import { tmpDir } from "./tmp-dir.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { CARDS, GO_START_POOL, HAND_MAX, START_POOL, START_POOLS, UNLOCKS_BY, XQ_START_POOL, canHone, cardById, cardsOf, offPool, pickOffer, stallOffer, wagerOffer } from "../web/journey/cards.js";
import { START_BAG } from "../web/journey/bag.js";
import { CENTER, MIRROR_FINE, MIRROR_MOVES, mirrorOf, rulesOf } from "../web/journey/rules.js";
import { EDGE_ALWAYS, KOMI_FINE, ZONE_FINE, edgeOf, goRulesOf, herBan, startOf, zoneOf } from "../web/journey/go-rules.js";
import { starPoints } from "../web/go-rules.js";
import { FIRST_DIST, LevelGame, fitsSmall } from "../web/journey/level.js";
import { nodeById } from "../web/journey/map.js";
import { RATIONS, SERIOUS, activeCards, choices, choose, fineCards, finishLevel, honable, isV2, levelRules, newRun, pick, retry, stall, tea, wagerFor, type LevelSpec, type Run } from "../web/journey/run.js";
import { BANK, JourneyStore, emptyJourney, handle, parseJourney, parseJourneyMsg, poolOf, runFacts, GO_KIT, XIANGQI_KIT } from "../src/journey.js";

const B = 1;
const W = 2;
const GAME: LevelSpec = { type: "game", you: B, limit: 20, setup: [], engine: { rung: "G4" } };
const ALL = cardsOf("gomoku").map((c) => c.id);
/** 开一趟、出发那一次都不要，直接上地图。 */
const mapRun = (o: Parameters<typeof newRun>[0]): Run => {
  const r = newRun(o);
  return r.phase === "pick" ? pick(r, null) : r;
};
/** 存档里的旧一趟（v1）。 */
const oldRun = (o: Parameters<typeof newRun>[0]): Run => {
  const { rations: _r, fine: _f, ...r } = mapRun(o);
  return { ...r, v: 1, retries: 1 };
};
const tmp = tmpDir("qiping-rations-");
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

describe("干粮（替掉「再来一次」）", () => {
  it("一趟带 3 份；输一关吃一份、这一关从头再来（题不换）；吃完第三份这一趟到头", () => {
    let run = mapRun({ seed: 11, pool: START_POOL });
    expect([run.v, run.rations, run.retries]).toEqual([3, RATIONS, 0]);
    expect(RATIONS).toBe(3);
    run = choose(run, "0-0", BANK);
    const cands = run.level!.spec.candidates!.map((p) => p.id);
    run = finishLevel(run, "lose");
    expect([run.phase, run.rations]).toEqual(["failed", 2]);
    run = retry(run);
    expect([run.phase, run.level!.attempt, run.rations]).toEqual(["level", 2, 2]);
    expect(run.level!.spec.candidates!.map((p) => p.id)).toEqual(cands);
    run = retry(finishLevel(run, "lose"));
    expect([run.level!.attempt, run.rations]).toEqual([3, 1]);
    run = finishLevel(run, "lose");
    expect([run.rations, run.phase, run.end?.why]).toEqual([0, "end", "fail"]);
    expect(() => retry(run)).toThrow();
  });

  it("「险途」2 档起只带 1 份：输一关就到头（和以前「没有再来一次」一样）", () => {
    expect(SERIOUS[2].text).toBe("只带 1 份干粮。");
    for (const serious of [2, 3, 5]) expect(mapRun({ seed: 1, serious, pool: START_POOL }).rations).toBe(1);
    const run = finishLevel(choose(mapRun({ seed: 1, serious: 2, pool: START_POOL }), "0-0", BANK), "lose");
    expect(run.end?.why).toBe("fail");
  });

  it("茶歇补一份，不超过 3 份；满着不能补", () => {
    const base: Run = { ...mapRun({ seed: 4, pool: START_POOL }), phase: "tea", offer: { kind: "tea" } };
    expect(() => tea(base, { ration: true })).toThrow(/满/);
    const fed = tea({ ...base, rations: 1 }, { ration: true });
    expect([fed.rations, fed.phase]).toEqual([2, "map"]);
    expect(tea({ ...base, rations: 2 }, { ration: true }).rations).toBe(3);
  });

  it("在「没过」那一页到此为止：这一趟算输了", () => {
    const d = emptyJourney();
    const o = { at: 0, stage: 1, seed: () => 11 };
    handle(d, { type: "journey-start", serious: 0 }, o);
    handle(d, { type: "journey-pick", id: null, drop: null }, o);
    handle(d, { type: "journey-choose", node: "0-0" }, o);
    const ev = handle(d, { type: "journey-finish", result: "lose", why: "", log: [], ms: 1000, board: null, moves: 0, trapped: false }, o);
    expect(ev[0]).toMatchObject({ kind: "failed", retries: 2 });
    expect(d.active!.phase).toBe("failed");
    expect(handle(d, { type: "journey-quit" }, o)[0]).toMatchObject({ kind: "end", entry: { why: "fail" } });
    expect(d.stats.walked).toBe(1);
  });
});

describe("出发先挑一张", () => {
  it("开一趟先三选一（种子定、没有诅咒），拿了才上地图；也可以都不要", () => {
    const run = newRun({ seed: 9, pool: ALL });
    expect(run.phase).toBe("pick");
    expect(run.offer).toMatchObject({ kind: "pick", start: true });
    const cards = run.offer!.kind === "pick" ? run.offer!.cards : [];
    expect(cards).toHaveLength(3);
    expect(cards.every((id) => cardById(id)!.kind !== "curse")).toBe(true);
    expect(choices(run)).toEqual([]);
    expect(newRun({ seed: 9, pool: ALL }).offer).toEqual(run.offer);
    expect(new Set(Array.from({ length: 30 }, (_, s) => (newRun({ seed: s, pool: ALL }).offer as { cards: string[] }).cards.join())).size).toBeGreaterThan(3);
    const took = pick(run, cards[1]);
    expect([took.phase, took.cards, choices(took)]).toEqual(["map", [cards[1]], ["0-0"]]);
    expect(pick(run, null).cards).toEqual([]);
    expect(() => pick(run, "small")).toThrow();
  });

  it("卡池是空的：直接上地图；只在奇遇起作用的卡要地图上有奇遇格才出", () => {
    expect(newRun({ seed: 1, pool: [] }).phase).toBe("map");
    const noOdd = newRun({ game: "xiangqi", seed: 3, odd: false, pool: ["xReveal", "xFree", "xThink"] });
    expect((noOdd.offer as { cards: string[] }).cards).toEqual(["xThink"]);
  });
});

describe("一次性的小帮手挪出卡池", () => {
  it("悔一手、预判、预知、透视、再来一次：不在一开始的卡池里，开一趟时老卡池里有也滤掉；三选一、棋摊里不出现", () => {
    expect(CARDS.filter((c) => c.helper).map((c) => c.id)).toEqual(["undo", "foresee", "xWarn", "gPeek"]);
    // 已退役的「她话少」「复盘券」也一样
    for (const id of ["undo", "foresee", "xWarn", "gPeek", "retry", "hush", "review"]) {
      expect(offPool(id)).toBe(true);
      for (const pool of Object.values(START_POOLS)) expect(pool).not.toContain(id);
    }
    expect([START_POOL, XQ_START_POOL, GO_START_POOL].map((p) => p.length)).toEqual([8, 8, 8]);
    const run = newRun({ seed: 2, pool: ["undo", "foresee", "retry", "hush", "review", ...START_POOL] });
    expect(run.pool).toEqual(START_POOL);
    for (let s = 0; s < 40; s++) {
      const r = mapRun({ seed: s, pool: ["undo", "foresee", "retry", ...ALL] });
      const offer = pickOffer({ seed: s, node: "2-0", pool: r.pool, held: [] });
      const st = stallOffer({ seed: s, node: "2-1", pool: r.pool, held: [] });
      for (const id of [...offer, ...(st?.choices ?? [])]) expect(offPool(id)).toBe(false);
    }
    expect(poolOf(emptyJourney(), GO_KIT)).toEqual(GO_START_POOL);
    expect(poolOf(emptyJourney(), XIANGQI_KIT)).toEqual(XQ_START_POOL);
  });

  it("起手卡池里不是诅咒的比手上能带的多：拿满了三选一里也还有一张；解锁表里没有一开始就有的", () => {
    for (const [game, pool] of Object.entries(START_POOLS)) {
      const goods = pool.filter((id) => cardById(id)!.kind !== "curse");
      expect(goods.length).toBeGreaterThan(HAND_MAX);
      for (let s = 0; s < 40; s++) expect(pickOffer({ seed: s, node: "2-0", pool, held: goods.slice(0, HAND_MAX) }).length).toBeGreaterThan(0);
      expect(UNLOCKS_BY[game as keyof typeof UNLOCKS_BY].filter((u) => pool.includes(u.card))).toEqual([]);
    }
  });

  it("卡还留在表里：旧一趟手上的悔一手照样起作用", () => {
    expect(rulesOf(["undo", "foresee"], { you: B }).undo).toBe(1);
    expect(rulesOf(["undo", "foresee"], { you: B }).foresee).toBe(1);
  });
});

describe("卡分「初 / 精」，茶歇里磨", () => {
  it("能磨的：底子的七张 + 路数那一步加的七张（长连也算、她受禁手、落石、投石、宽裕、蓄势、浅算）+ 第 4 步的借石 + 解局；别的不能磨", () => {
    expect(CARDS.filter((c) => canHone(c.id)).map((c) => c.id)).toEqual(["double", "overline", "herRenju", "rocks", "borrow", "toss", "mirror", "roomy", "first", "charge", "shallow", "jieju", "gKomi", "gCorner", "gZone", "gEdge"]);
    // 诅咒不能磨
    expect(CARDS.filter((c) => c.kind === "curse" && c.fine)).toEqual([]);
    for (const c of CARDS) if (c.fine) expect(c.fine.length).toBeGreaterThan(3);
  });

  it("茶歇三样：补干粮、磨一张（初 → 精）、去一张；磨过的不能再磨、去掉以后记号也没了；都用不上可以什么都不要", () => {
    const base: Run = { ...mapRun({ seed: 4, pool: ALL }), cards: ["first", "review", "mirror"], rations: 2, phase: "tea", offer: { kind: "tea" } };
    expect(honable(base)).toEqual(["first", "mirror"]);
    const honed = tea(base, { hone: "first" });
    expect([honed.fine, honed.cards, honed.rations, honed.phase]).toEqual([["first"], ["first", "review", "mirror"], 2, "map"]);
    expect(fineCards(honed)).toEqual(["first"]);
    expect(honable(honed)).toEqual(["mirror"]);
    const again: Run = { ...honed, phase: "tea", offer: { kind: "tea" } };
    expect(() => tea(again, { hone: "first" })).toThrow(/磨过/);
    expect(() => tea(again, { hone: "review" })).toThrow(/不能磨/);
    expect(() => tea(again, { hone: "double" })).toThrow(/手上没有/);
    const dropped = tea(again, { drop: "first" });
    expect([dropped.cards, dropped.fine]).toEqual([["review", "mirror"], []]);
    expect(() => tea(again, {})).toThrow(/挑一样/);
    expect(tea(again, { pass: true }).phase).toBe("map");
    // 三选一、棋摊里扔掉磨过的那张：记号也没了
    const full: Run = { ...honed, cards: ["first", "review", "mirror", "hush", "rocks"], phase: "pick", offer: { kind: "pick", cards: ["shallow"] } };
    expect(pick(full, "shallow", "first").fine).toEqual([]);
    const st: Run = { ...honed, cards: ["first", "review", "mirror", "hush"], phase: "stall", offer: { kind: "stall", curse: "blind", choices: ["shallow"] } };
    expect(stall(st, "shallow", "first").fine).toEqual([]);
  });

  it("茶歇讨一次悔棋：最多攒 1 次；没用掉时每一关都有一次悔棋，用了的那一关完了就没了；不占位置", () => {
    const base: Run = { ...mapRun({ seed: 11, pool: ALL }), cards: ["roomy"], phase: "tea", offer: { kind: "tea" } };
    let run = tea(base, { undo: true });
    expect([run.undos, run.cards, run.phase]).toEqual([1, ["roomy"], "map"]);
    expect(() => tea({ ...run, phase: "tea", offer: { kind: "tea" } }, { undo: true })).toThrow(/讨过/);
    expect(activeCards(run)).toEqual(["roomy", "undo"]);
    run = choose(run, "0-0", BANK);
    expect(levelRules({ ...run, level: { ...run.level!, spec: GAME } }).undo).toBe(1);
    // 这一关没用：还在
    const kept = finishLevel(run, "win");
    expect(kept.undos).toBe(1);
    // 用了：没了，下一关没有悔棋；这一趟记着用过悔一手
    const used = finishLevel(run, "lose", { usedUndo: true });
    expect([used.undos, used.usedUndo, activeCards(used)]).toEqual([0, true, ["roomy"]]);
    expect(levelRules({ ...retry(used), level: { ...run.level!, spec: GAME } }).undo).toBe(0);
    expect(runFacts(kept)).toContain("讨了一次悔棋还没用");
    // 旧一趟不认；消息和存档
    expect(() => tea({ ...oldRun({ seed: 4, pool: START_POOL }), phase: "tea", offer: { kind: "tea" } }, { undo: true })).toThrow(/挑一样/);
    expect(parseJourneyMsg({ type: "journey-tea", undo: true })).toMatchObject({ undo: true });
    expect(parseJourney({ v: 1, active: { ...kept, undos: 7 }, history: [], stats: {}, unlocked: [], told: [] }).active!.undos).toBe(1);
    const d = emptyJourney();
    d.active = base;
    handle(d, { type: "journey-tea", drop: null, undo: true }, { at: 0, stage: 1, seed: () => 1 });
    expect(d.active.undos).toBe(1);
  });

  it("先手：初离天元 5 格，精在天元（天元有子的守关照初的摆）", () => {
    const at = (rules: ReturnType<typeof rulesOf>, spec = GAME) => new LevelGame(spec, rules).setup.find(([, c]) => c === spec.you)![0];
    const base = at(rulesOf(["first"], { you: B, seed: 7, node: "2-0" }));
    expect(Math.max(Math.abs((base % 15) - 7), Math.abs(Math.floor(base / 15) - 7))).toBe(FIRST_DIST);
    expect(at(rulesOf(["first"], { you: B, seed: 7, node: "2-0", fine: ["first"] }))).toBe(CENTER);
    const defend: LevelSpec = { type: "game", defend: true, you: W, survive: 12, setup: [[112, B], [128, B]], engine: { rung: "G4" } };
    const d = at(rulesOf(["first"], { you: W, seed: 7, node: "2-0", fine: ["first"] }), defend);
    expect(d).not.toBe(CENTER);
    // 没带这张卡，fine 里有也不算
    expect(rulesOf([], { fine: ["first"] }).firstFine).toBe(false);
  });

  it("双子：初两颗不能在同一条线上隔 4 格以内，精不限", () => {
    const two = (fine: string[]) => {
      const g = new LevelGame(GAME, rulesOf(["double"], { you: B, fine }));
      g.startDouble();
      g.play(CENTER);
      return g.play(CENTER + 1);
    };
    expect(two([]).ok).toBe(false);
    expect(two(["double"]).ok).toBe(true);
  });

  it("镜像开局：初管她前 2 手，精管前 3 手", () => {
    expect([MIRROR_MOVES, MIRROR_FINE]).toEqual([2, 3]);
    const count = (fine: string[]) => {
      const g = new LevelGame(GAME, rulesOf(["mirror"], { you: B, fine }));
      let n = 0;
      for (const c of [3 * 15 + 3, 3 * 15 + 5, 3 * 15 + 7, 3 * 15 + 9]) {
        g.play(c);
        const want = g.mirrorWant();
        if (want !== null) {
          expect(want).toBe(mirrorOf(c));
          n++;
        }
        g.herPlay(want ?? 14 * 15 + n);
      }
      return n;
    };
    expect(count([])).toBe(2);
    expect(count(["mirror"])).toBe(3);
  });

  it("围棋：贴目 3 → 5 目、占角二二路 → 星位、禁区 6 → 10 手、封边 20 手 → 一直封", () => {
    const spec = { type: "game", you: B, size: 9, komi: 7.5, hc: 0 } as LevelSpec;
    const base = goRulesOf(["gKomi", "gCorner", "gZone", "gEdge"], { you: B, seed: 5, node: "2-0" });
    const fine = goRulesOf(["gKomi", "gCorner", "gZone", "gEdge"], { you: B, seed: 5, node: "2-0", fine: ["gKomi", "gCorner", "gZone", "gEdge"] });
    expect([base.komiBonus, fine.komiBonus, KOMI_FINE]).toEqual([3, 5, 5]);
    expect(startOf(spec, fine).komi).toBe(7.5 - 5);
    const corners = [10, 16, 64, 70];
    const stars = starPoints(9).slice(0, 4);
    const b0 = startOf(spec, base).black[0];
    const b1 = startOf(spec, fine).black[0];
    expect(corners).toContain(b0);
    expect(stars).toContain(b1);
    // 同一个角
    expect(stars.indexOf(b1)).toBe(corners.indexOf(b0));
    const zone = zoneOf(9, base.seed);
    expect(herBan(base, 9, 6)).not.toEqual(expect.arrayContaining(zone));
    expect(herBan(fine, 9, 9)).toEqual(expect.arrayContaining(zone));
    expect(herBan(fine, 9, ZONE_FINE)).not.toEqual(expect.arrayContaining([zone[4]]));
    expect(herBan(base, 9, 20)).toEqual([]);
    expect(herBan(fine, 9, 200)).toEqual(edgeOf(9));
    expect(fine.edgeMoves).toBe(EDGE_ALWAYS);
  });

  it("一关的规则读手上磨过的；关主带的那一张是「初」", () => {
    let run = mapRun({ seed: 6, pool: ALL });
    const game = run.map.layers.flat().find((n) => n.type === "game")!;
    run = { ...run, cards: ["first", "mirror"], fine: ["first"], phase: "level", level: { node: game.id, attempt: 1, spec: GAME, log: [], puzzle: null, ms: 0 } };
    const r = levelRules(run);
    expect([r.firstFine, r.mirrorMoves]).toEqual([true, MIRROR_MOVES]);
    // 磨过的记号对不上手上的卡（坏存档）：不算
    expect(levelRules({ ...run, cards: ["mirror"] }).firstFine).toBe(false);
  });
});

describe("赌注", () => {
  const pool = ALL;
  it("进一关前能背的那张诅咒由种子 + 格子定；茶歇、棋摊、关主那关、旧一趟没有", () => {
    const run = mapRun({ seed: 11, pool });
    const w = wagerFor(run, "0-0");
    expect(cardById(w!)?.kind).toBe("curse");
    expect(wagerFor(mapRun({ seed: 11, pool }), "0-0")).toBe(w);
    expect(wagerFor(run, "1-0")).toBeNull(); // 现在走不到
    expect(wagerFor(oldRun({ seed: 11, pool }), "0-0")).toBeNull();
    const boss = run.map.layers[5][0];
    expect(wagerFor({ ...run, at: run.map.layers[4][0].id }, boss.id)).toBeNull();
    for (let s = 0; s < 60; s++) {
      const r = mapRun({ seed: s, pool });
      const tea = r.map.layers.flat().find((n) => n.type === "tea" || n.type === "stall");
      if (!tea) continue;
      const from = r.map.layers.flat().find((n) => n.next.includes(tea.id))!;
      expect(wagerFor({ ...r, at: from.id }, tea.id)).toBeNull();
    }
  });

  it("手上有的、和手上冲突的、在这种关里不起作用的诅咒不给", () => {
    expect(wagerOffer({ seed: 1, node: "2-0", pool: ["small", "first"], held: ["small"] })).toBeNull();
    expect(wagerOffer({ seed: 1, node: "2-0", pool: ["yourRenju"], held: ["herRenju"] })).toBeNull();
    expect(wagerOffer({ seed: 1, node: "2-0", pool: ["blind", "small"], held: [], fits: (id) => id === "small" })).toBe("small");
    // 象棋的两张诅咒只管一盘：题（开局那一格）没有赌注可下
    const xq = mapRun({ game: "xiangqi", seed: 3, pool: XQ_START_POOL });
    expect(wagerFor(xq, "0-0")).toBeNull();
    expect(() => choose(xq, "0-0", {}, { wager: true })).toThrow(/没有赌注/);
    // 围棋的「快手」题、局都管
    expect(wagerFor(mapRun({ game: "go", seed: 3, pool: GO_START_POOL }), "0-0")).toBe("gFast");
  });

  it("象棋的局、守、精英：页面上算赌注不带题库，用题库空着时的局面，不出错", () => {
    for (const seed of [3, 5, 8, 13]) {
      const xq = mapRun({ game: "xiangqi", seed, pool: XQ_START_POOL });
      let seen = 0;
      for (const layer of xq.map.layers.slice(0, -1))
        for (const from of layer)
          for (const id of from.next) {
            const n = nodeById(xq.map, id)!;
            if (!["game", "defend", "elite"].includes(n.type)) continue;
            seen++;
            expect(() => wagerFor({ ...xq, at: from.id }, id)).not.toThrow();
          }
      expect(seen).toBeGreaterThan(0);
    }
  });

  it("下了赌注：这一关多背那张诅咒（只管这一关），过了四选一、必有少见的，诅咒不留在手上", () => {
    let run = mapRun({ seed: 11, pool });
    const w = wagerFor(run, "0-0")!;
    const plain = choose(run, "0-0", BANK);
    expect(plain.level!.wager).toBeUndefined();
    run = choose(run, "0-0", BANK, { wager: true });
    expect(run.level!.wager).toBe(w);
    expect(activeCards(run)).toEqual([w]);
    expect(run.cards).toEqual([]);
    if (w === "small") for (const p of run.level!.spec.candidates!) expect(fitsSmall(p)).toBe(true);
    run = finishLevel(run, "win");
    expect(run.offer).toMatchObject({ kind: "pick", wager: true });
    const cards = (run.offer as { cards: string[] }).cards;
    expect(cards).toHaveLength(4);
    expect(cards.some((id) => cardById(id)!.rare)).toBe(true);
    expect(run.passed.at(-1)).toMatchObject({ node: "0-0", wager: w });
    expect((finishLevel(plain, "win").offer as { cards: string[] }).cards).toHaveLength(3);
    run = pick(run, cards[0]);
    expect(run.cards).toEqual([cards[0]]);
    expect(activeCards(run)).not.toContain(w);
  });

  it("下了赌注输了：照常吃一份干粮，重来时赌注还背着", () => {
    let run = choose(mapRun({ seed: 11, pool }), "0-0", BANK, { wager: true });
    const w = run.level!.wager;
    run = finishLevel(run, "lose");
    expect([run.phase, run.rations]).toEqual(["failed", 2]);
    run = retry(run);
    expect([run.level!.wager, run.level!.attempt]).toEqual([w, 2]);
  });

  it("奇遇本来就带的那条不拿来当赌注（连珠局不给「你受禁手」，盲下不给「盲点」）", () => {
    let seen = 0;
    for (let s = 0; s < 200 && seen < 6; s++) {
      const r = mapRun({ seed: s, pool: ["yourRenju", "blind"], odd: true });
      const odd = r.map.layers.flat().find((n) => n.type === "odd");
      if (!odd) continue;
      const from = r.map.layers.flat().find((n) => n.next.includes(odd.id))!;
      const at: Run = { ...r, at: from.id };
      const spec = choose(at, odd.id, BANK).level!.spec;
      const w = wagerFor(at, odd.id);
      expect(w).toBe(spec.odd === "renju" ? "blind" : "yourRenju");
      seen++;
    }
    expect(seen).toBeGreaterThan(0);
  });
});

describe("存档：v1 的旧一趟照旧规矩走完，新开的是 v2", () => {
  const o = { at: 0, stage: 1, seed: () => 11 };
  it("读存档：v1、v2 的一趟都留着；别的版本丢掉（局外的还在）；v2 的干粮、磨过的不对就补成说得通的", () => {
    const v1 = oldRun({ seed: 11, pool: START_POOL });
    const keep = (active: unknown) => parseJourney({ v: 1, active, history: [], stats: { walked: 4 }, unlocked: [], told: [] });
    expect(keep(v1).active).toMatchObject({ v: 1, retries: 1 });
    expect(keep(v1).active!.rations).toBeUndefined();
    expect(keep(mapRun({ seed: 11, pool: START_POOL })).active).toMatchObject({ v: 3, rations: 3, fine: [], bag: START_BAG });
    const future = keep({ ...v1, v: 4 });
    expect([future.active, future.stats.walked]).toEqual([null, 4]);
    expect(keep({ ...mapRun({ seed: 1, pool: START_POOL }), rations: 99, cards: ["first"], fine: ["first", "mirror", 7] }).active).toMatchObject({ rations: 3, fine: ["first"] });
    expect(keep({ ...mapRun({ seed: 1, pool: START_POOL }), rations: "x", fine: null }).active).toMatchObject({ rations: 3, fine: [] });
    expect(keep({ ...mapRun({ seed: 1, pool: START_POOL }), rations: 0 }).active!.rations).toBe(1);
    expect(() => parseJourney({ v: 2 })).toThrow();
  });

  it("旧一趟存下、读回来接着走：输了用「再来一次」、再输结束；茶歇还是二选一；没有赌注", () => {
    const file = join(tmp, "journey-v1.json");
    const st = new JourneyStore(file, { report: () => {} });
    st.data.active = { ...oldRun({ seed: 11, pool: ["undo", "retry", ...START_POOL] }), cards: ["undo"] };
    st.save();
    const d = new JourneyStore(file, { report: () => {} }).data;
    expect(isV2(d.active)).toBe(false);
    // 下赌注的消息：旧一趟不认
    expect(handle(d, { type: "journey-choose", node: "0-0", wager: true }, o)[0]).toMatchObject({ kind: "error" });
    handle(d, { type: "journey-choose", node: "0-0" }, o);
    expect(activeCards(d.active!)).toEqual(["undo"]);
    const lose = { type: "journey-finish" as const, result: "lose" as const, why: "", log: [], ms: 1000, board: null, moves: 0, trapped: false };
    expect(handle(d, lose, o)[0]).toMatchObject({ kind: "failed", retries: 1 });
    handle(d, { type: "journey-retry" }, o);
    expect([d.active!.retries, d.active!.level!.attempt]).toEqual([0, 2]);
    const ev = handle(d, lose, o);
    expect(ev.map((e) => e.kind)).toEqual(["failed", "end"]);
    expect(d.active).toBeNull();
    // 茶歇
    d.active = { ...oldRun({ seed: 4, pool: START_POOL }), cards: ["undo"], phase: "tea", offer: { kind: "tea" } };
    expect(handle(d, { type: "journey-tea", drop: null, ration: true }, o)[0]).toMatchObject({ kind: "error" });
    handle(d, { type: "journey-tea", drop: null, retry: true }, o);
    expect([d.active!.retries, d.active!.phase]).toEqual([2, "map"]);
    // 再开的一趟是新的
    d.active = null;
    handle(d, { type: "journey-start", serious: 0 }, o);
    expect([d.active!.v, d.active!.phase, d.active!.rations]).toEqual([3, "pick", 3]);
  });

  it("新的一趟存下、读回来：干粮、磨过的、这一关的赌注都在", () => {
    const file = join(tmp, "journey-v2.json");
    const st = new JourneyStore(file, { report: () => {} });
    handle(st.data, { type: "journey-start", serious: 0 }, o);
    const first = (st.data.active!.offer as { cards: string[] }).cards[0];
    handle(st.data, { type: "journey-pick", id: first, drop: null }, o);
    st.data.active = { ...st.data.active!, cards: ["first"], fine: ["first"], rations: 2 };
    handle(st.data, { type: "journey-choose", node: "0-0", wager: true }, o);
    st.save();
    const back = new JourneyStore(file, { report: () => {} }).data.active!;
    expect(back).toEqual(st.data.active);
    expect([back.v, back.rations, back.fine, back.level!.wager]).toEqual([3, 2, ["first"], wagerFor({ ...back, phase: "map", at: null, level: null }, "0-0")]);
  });

  it("页面来的消息：选格带不带赌注、茶歇的三样", () => {
    expect(parseJourneyMsg({ type: "journey-choose", node: "1-0", wager: true })).toMatchObject({ wager: true });
    expect(parseJourneyMsg({ type: "journey-choose", node: "1-0", wager: "yes" })).toMatchObject({ wager: false });
    expect(parseJourneyMsg({ type: "journey-tea", hone: "first" })).toMatchObject({ hone: "first", drop: null, ration: false, pass: false });
    expect(parseJourneyMsg({ type: "journey-tea", hone: "nope", ration: true })).toMatchObject({ hone: null, ration: true });
    const d = emptyJourney();
    d.active = { ...mapRun({ seed: 4, pool: ALL }), cards: ["first"], rations: 1, phase: "tea", offer: { kind: "tea" } };
    const teaAgain = () => (d.active = { ...d.active!, phase: "tea", offer: { kind: "tea" } });
    handle(d, { type: "journey-tea", drop: null, ration: true }, o);
    expect(d.active.rations).toBe(2);
    teaAgain();
    handle(d, { type: "journey-tea", drop: null, hone: "first" }, o);
    expect(d.active.fine).toEqual(["first"]);
    teaAgain();
    expect(handle(d, { type: "journey-tea", drop: null }, o)[0]).toMatchObject({ kind: "error" });
    handle(d, { type: "journey-tea", drop: null, pass: true }, o);
    expect(d.active.phase).toBe("map");
  });

  it("给她的事实：干粮还剩几份、磨过的写「精」、这一关下了赌注；旧一趟还说「再来一次」", () => {
    let run: Run = { ...mapRun({ seed: 11, pool: ALL }), cards: ["first", "roomy"], fine: ["first"], rations: 2 };
    run = choose(run, "0-0", BANK, { wager: true });
    const text = runFacts(run);
    expect(text).toContain("干粮还剩 2 份");
    expect(text).toContain("「先手（精）」「宽裕」");
    expect(text).toContain(`下了赌注，多背一张诅咒「${cardById(run.level!.wager!)!.name}」`);
    expect(text).not.toContain("再来一次");
    expect(runFacts(oldRun({ seed: 11, pool: START_POOL }))).toContain("还有 1 次再来一次");
    expect(nodeById(run.map, "0-0")!.type).toBe("start");
  });
});
