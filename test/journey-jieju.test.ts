// 「解局」（消耗卡，题里你自己点）和卡的第三级「化」：docs/board-games/journey-cards-redesign.md §14。
import { describe, expect, it } from "vitest";
import { CARDS, GRADES, REVEAL_STEPS, START_POOL, cardById, gradeText, maxGrade } from "../web/journey/cards.js";
import { PuzzleLevel, revealLine } from "../web/journey/level.js";
import { choices, choose, gradeOf, honable, newRun, pick, puzzleRules, retry, finishLevel, tea, useCard, type Run } from "../web/journey/run.js";
import { BANK, emptyJourney, handle, parseJourney, parseJourneyMsg, runFacts } from "../src/journey.js";

const ALL = [...START_POOL];
const mapRun = (seed: number): Run => {
  const r = newRun({ seed, pool: ALL });
  return r.phase === "pick" ? pick(r, null) : r;
};
/** 开一趟、走进第一层的一道题，手上带着 cards（磨过的 fine）。 */
function inPuzzle(cards: string[], fine: string[] = []): Run {
  for (let seed = 1; seed < 60; seed++) {
    const run = { ...mapRun(seed), cards, fine };
    for (const to of choices(run)) {
      const next = choose(run, to, BANK);
      if (next.level?.spec.type === "puzzle") return next;
    }
  }
  throw new Error("找不到题");
}
/** 一盘（局）里：题的那一关换成局的 spec（useCard 只看这一关是什么）。 */
function inGame(cards: string[]): Run {
  const run = inPuzzle(cards);
  return { ...run, level: { ...run.level!, spec: { type: "game", you: 1, limit: 20, setup: [], engine: { rung: "G4" } } as never } };
}
const atTea = (cards: string[], fine: string[] = []): Run => ({ ...mapRun(4), cards, fine, phase: "tea", offer: { kind: "tea" } });

describe("卡的第三级「化」", () => {
  it("只有写了 transcend 的卡能到「化」（现在只有解局）；只有 fine 的最多到精；不能磨的是 0", () => {
    expect(CARDS.filter((c) => c.transcend).map((c) => c.id)).toEqual(["jieju"]);
    expect([maxGrade("jieju"), maxGrade("first"), maxGrade("blind"), maxGrade("nope")]).toEqual([2, 1, 0, 0]);
    expect(GRADES).toEqual(["初", "精", "化"]);
    expect([gradeText("jieju", 0), gradeText("jieju", 1), gradeText("jieju", 2)]).toEqual([cardById("jieju")!.text, cardById("jieju")!.fine, cardById("jieju")!.transcend]);
    // 只有 fine 的卡要「化」那一句：还是精的那一句
    expect(gradeText("first", 2)).toBe(cardById("first")!.fine);
  });

  it("茶歇：解局能磨两次（初 → 精 → 化），run.fine 里记两次；先手磨一次就到顶；磨到顶的不再列", () => {
    const base = atTea(["jieju", "first", "blind"]);
    expect(honable(base)).toEqual(["jieju", "first"]);
    const once = tea(base, { hone: "jieju" });
    expect([once.fine, gradeOf(once, "jieju")]).toEqual([["jieju"], 1]);
    expect(honable(once)).toEqual(["jieju", "first"]);
    const twice = tea({ ...once, phase: "tea", offer: { kind: "tea" } }, { hone: "jieju" });
    expect([twice.fine, gradeOf(twice, "jieju")]).toEqual([["jieju", "jieju"], 2]);
    expect(honable(twice)).toEqual(["first"]);
    expect(() => tea({ ...twice, phase: "tea", offer: { kind: "tea" } }, { hone: "jieju" })).toThrow(/化/);
    const first = tea({ ...twice, phase: "tea", offer: { kind: "tea" } }, { hone: "first" });
    expect(() => tea({ ...first, phase: "tea", offer: { kind: "tea" } }, { hone: "first" })).toThrow(/磨过/);
    expect(honable(first)).toEqual([]);
    // 去掉那张：两次记号一起没了
    expect(tea({ ...twice, phase: "tea", offer: { kind: "tea" } }, { drop: "jieju" }).fine).toEqual([]);
  });

  it("gradeOf：不在手上回 0；旧存档每张最多一次照读（一次就是精）；记多了也不超过这张卡的顶", () => {
    const r = atTea(["first", "jieju"], ["first", "first", "jieju", "rocks"]);
    expect([gradeOf(r, "first"), gradeOf(r, "jieju"), gradeOf(r, "rocks"), gradeOf(r, "blind")]).toEqual([1, 1, 0, 0]);
  });

  it("存档：磨两次的那张读回来还是两次", () => {
    const run = { ...mapRun(3), cards: ["jieju", "first"], fine: ["jieju", "first", "jieju"] };
    const back = parseJourney({ v: 1, active: run, history: [], stats: {}, unlocked: [], told: [] }).active!;
    expect(back.fine).toEqual(["jieju", "first", "jieju"]);
    expect(gradeOf(back, "jieju")).toBe(2);
    expect(runFacts(back)).toContain("「解局（化）」「先手（精）」");
  });
});

describe("解局", () => {
  it("一开始就在卡池里；题里、一盘里都能用、不归路数、看得见", () => {
    const c = cardById("jieju")!;
    expect(START_POOL).toContain("jieju");
    expect([c.game, c.kind, c.applies, c.way, c.use]).toEqual(["gomoku", "see", ["puzzle", "game"], undefined, true]);
    expect(REVEAL_STEPS.slice(0, 2)).toEqual([1, 2]);
    expect(REVEAL_STEPS[2]).toBeGreaterThan(20);
  });

  it("用：从手上拿掉，这一关记下标几步、从第几手起；初 1、精 2、化整条；一关只能用一次", () => {
    for (const [fine, steps] of [
      [[], 1],
      [["jieju"], 2],
      [["jieju", "jieju"], REVEAL_STEPS[2]],
    ] as const) {
      const run = inPuzzle(["jieju", "first"], [...fine, "first"]);
      const used = useCard(run, "jieju", { at: 0 });
      expect([used.cards, used.fine, used.level!.reveal]).toEqual([["first"], ["first"], { steps, at: 0 }]);
      expect(run.cards).toContain("jieju");
    }
    const run = inPuzzle(["jieju"]);
    expect(useCard(run, "jieju", { at: 2 }).level!.reveal).toEqual({ steps: 1, at: 2 });
    expect(() => useCard({ ...run, level: { ...run.level!, reveal: { steps: 1, at: 0 } } }, "jieju")).toThrow(/用过/);
    expect(() => useCard(run, "first")).toThrow(/不是用的/);
    expect(() => useCard(inPuzzle(["first"]), "jieju")).toThrow(/手上没有/);
    expect(() => useCard(run, "jieju", { at: -1 })).toThrow(/第几手/);
    expect(useCard(inGame(["jieju"]), "jieju", { at: 3 }).cards).not.toContain("jieju");
    expect(() => useCard({ ...run, phase: "map", level: null }, "jieju")).toThrow(/不在一关/);
  });

  it("输了重来：解局记的那一条还在（卡已经用掉了）", () => {
    const run = useCard(inPuzzle(["jieju"]), "jieju", { at: 0 });
    const again = retry(finishLevel(run, "lose"));
    expect([again.phase, again.level!.attempt, again.level!.reveal]).toEqual(["level", 2, { steps: 1, at: 0 }]);
  });

  it("插件：页面来的 journey-use 核过再记；不认的卡、不是整数的手数丢掉", () => {
    expect(parseJourneyMsg({ type: "journey-use", card: "jieju", at: 1 })).toMatchObject({ type: "journey-use", card: "jieju", at: 1 });
    expect(parseJourneyMsg({ type: "journey-use", card: "nope", at: 1 })).toBeNull();
    expect(parseJourneyMsg({ type: "journey-use", card: "jieju", at: 1.5 })).toBeNull();
    const d = emptyJourney();
    d.active = inPuzzle(["jieju", "first"], ["jieju"]);
    const o = { at: 0, stage: 1, seed: () => 11 };
    handle(d, { type: "journey-use", card: "jieju", at: 0 }, o);
    expect([d.active.cards, d.active.fine, d.active.level!.reveal]).toEqual([["first"], [], { steps: 2, at: 0 }]);
    expect(handle(d, { type: "journey-use", card: "jieju", at: 0 }, o)[0]).toMatchObject({ kind: "error" });
  });

  it("标的是正解：照标的那几手下，题做得出来；初只标你的下一手，精标你的两手和她中间那一应", () => {
    let tried = 0;
    for (const p of BANK.filter((x) => x.n >= 3).slice(0, 6)) {
      const run = inPuzzle(["jieju"]);
      const rules = puzzleRules(run, p);
      const lv = new PuzzleLevel(p, rules);
      const one = revealLine(lv, 1);
      if (!one) continue;
      tried++;
      expect(one).toHaveLength(1);
      expect(one[0]).toMatchObject({ n: 1, color: lv.you });
      const two = revealLine(lv, 2)!;
      expect(two.map((m) => m.color)).toEqual([lv.you, 3 - lv.you, lv.you]);
      expect(two.map((m) => m.n)).toEqual([1, 2, 3]);
      // 盘面算完原样放回
      expect(lv.run.yours).toEqual([]);
      // 整条：一手手照着下就连成五个
      const all = revealLine(lv, REVEAL_STEPS[2])!;
      for (const m of all.filter((x) => x.color === lv.you)) {
        if (lv.over) break;
        // 她应的和标的不一样时（一样快的两个应）照新盘面再算
        const now = revealLine(lv, 1)!;
        const r = lv.move(now[0].s);
        expect(r.ok).toBe(true);
        void m;
      }
      expect(lv.result).toBe("win");
      expect(lv.errors).toBe(0);
    }
    expect(tried).toBeGreaterThan(2);
  });
});
