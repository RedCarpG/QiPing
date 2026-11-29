// 「能不能用某样东西」的入口（src/access.ts）和调试模式拿住棋缘（src/bond.ts 的 holdBond；docs/board-games/debug-mode.md「调试模式」）。
import { describe, expect, it } from "vitest";
import { FEATURES, STAGE_FEATURES, TALK_FEATURES, accessOf, accessView, cleanDebug } from "../src/access.js";
import { STAGES, UNLOCKS, addGame, addJourney, addPrimer, addReview, emptyBond, holdBond, isHeld, markTold, markUnlock, type BondGame } from "../src/bond.js";
import { bossesOf, journeyView, oddOf, unlocksFor } from "../src/journey.js";
import { emptyJourney, kitOf } from "../src/journey.js";
import { inviteCheck, openCheck, emptyInvite } from "../src/invite.js";

const bond = (stage: number, unlocked: string[] = []) => ({ ...emptyBond(), stage, told: stage, unlocked: unlocked.map((id) => ({ id, at: 1 })) });
const ALL_IDS = UNLOCKS.map((u) => u.id);

describe("can()：平时照存档", () => {
  it("她提过的才开；按段开的看到了哪一段", () => {
    for (let s = 0; s < STAGES.length; s++) {
      const a = accessOf(bond(s));
      expect(a.debug).toBe(false);
      expect(a.stage).toBe(s);
      expect(a.real).toBe(s);
      // 没提过：一样都没有
      for (const id of ALL_IDS) expect(a.can(id)).toBe(false);
      expect(a.can("journey")).toBe(s >= STAGE_FEATURES.journey);
      expect(a.can("invite")).toBe(s >= STAGE_FEATURES.invite);
      expect(a.reach(3)).toBe(s >= 3);
    }
    const a = accessOf(bond(2, ["mimic", "blitz"]));
    expect(a.can("mimic")).toBe(true);
    expect(a.can("blitz")).toBe(true);
    expect(a.can("mirror")).toBe(false);
  });

  it("调试开着：都能用；「当作」只改她照哪一段说话，real 还是存档里的", () => {
    for (let s = 0; s < STAGES.length; s++)
      for (const as of [null, 0, 1, 2, 3, 4]) {
        const a = accessOf(bond(s), { on: true, as });
        expect(a.debug).toBe(true);
        for (const f of FEATURES) expect(a.can(f)).toBe(true);
        expect(a.reach(4)).toBe(true);
        expect(a.real).toBe(s);
        expect(a.stage).toBe(as === null ? s : as);
      }
  });

  it("调试关着时「当作」不起作用；关掉恢复原样", () => {
    const d = bond(0);
    expect(accessOf(d, { on: false, as: 3 }).stage).toBe(0);
    expect(accessOf(d, { on: true, as: 3 }).can("mirror")).toBe(true);
    const off = accessOf(d, { on: false, as: null });
    expect(FEATURES.filter((f) => off.can(f))).toEqual([]);
  });

  it("推给页面的那一份；认不出的设置当关着", () => {
    const v = accessView(accessOf(bond(1, ["mimic"]), { on: true, as: 3 }), { on: true, as: 3 });
    expect(v).toMatchObject({ debug: true, as: 3, stage: 3, real: 1, stageName: "老对手" });
    expect(Object.keys(v.can).sort()).toEqual([...FEATURES].sort());
    expect(Object.values(v.can).every(Boolean)).toBe(true);
    expect(accessView(accessOf(bond(1, ["mimic"]))).can).toMatchObject({ mimic: true, mirror: false, journey: true, invite: false });
    expect(cleanDebug(null)).toEqual({ on: false, as: null });
    expect(cleanDebug({ on: "yes", as: "3" })).toEqual({ on: false, as: null });
    expect(cleanDebug({ on: true, as: 9 })).toEqual({ on: true, as: STAGES.length - 1 });
  });
});

describe("调试时拿住棋缘：不涨、不升段、不记「提过」", () => {
  const G: BondGame = { game: "gomoku", mode: "play", level: "normal", result: "you", resigned: false, turns: 41, yourMoves: 21, blunders: 0, goods: 2, undos: 0, scores: [], moves: [1, 2, 3, 4, 5], at: Date.UTC(2026, 10, 17, 12) };

  it("加默契的函数都不改它；放开以后照常", () => {
    const d = { ...emptyBond(), stage: 2, told: 2, total: 119, days: Array.from({ length: 10 }, (_, k) => `2026-11-0${k}`) };
    const before = JSON.stringify(d);
    holdBond(d, true);
    expect(isHeld(d)).toBe(true);
    const out = addGame(d, G);
    expect(out).toMatchObject({ counted: false, why: "debug", stageUp: null, gained: [] });
    expect(addPrimer(d, { at: G.at, game: "go", kind: "done" }).entry).toBeNull();
    expect(addJourney(d, { at: G.at, kind: "clear" }).entries).toEqual([]);
    expect(addReview(d, { recordId: "r1", points: 5, seconds: 90, at: G.at }).added).toBe(false);
    markTold(d, 3, G.at);
    markUnlock(d, "mirror", G.at);
    expect(JSON.stringify(d)).toBe(before);
    holdBond(d, false);
    const after = addGame(d, G);
    expect(after.counted).toBe(true);
    expect(d.total).toBeGreaterThan(119);
  });
});

describe("没有模型：棋缘藏起来（docs/standalone.md §11、§15）", () => {
  it("玩法一律能用，她提议、她说的那几样不开；照「初识」说话，real 照旧；调试开着照调试", () => {
    const d = bond(3, ["mimic", "wager"]);
    const a = accessOf(d, undefined, { noModel: true });
    expect(a).toMatchObject({ hidden: true, stage: 0, real: 3, debug: false });
    for (const f of FEATURES) expect(a.can(f), f).toBe(!TALK_FEATURES.includes(f));
    expect(["journey", "jieqi", "blitz", "series", "renju", "mirror", "mimic"].every((f) => a.can(f as never))).toBe(true);
    expect(["wager", "invite", "recall", "naming", "critique", "month"].some((f) => a.can(f as never))).toBe(false);
    expect(a.reach(4)).toBe(true);
    // 游历：入口、关主、奇遇都有；解锁卡只看真的那一段（不送）
    const kit = kitOf("xiangqi");
    const j = emptyJourney();
    expect(journeyView(j, accessOf(bond(0), undefined, { noModel: true }), kit).open).toBe(true);
    // 按棋缘开的关主都有（按「走完几趟」开的照旧要走）
    expect(bossesOf(j, kit, a)).toEqual(kit.bosses.filter((x) => !(x as { after?: number }).after).map((x) => x.id));
    expect(unlocksFor(j, accessOf(bond(0), undefined, { noModel: true }), kit)).toEqual(unlocksFor(j, 0, kit));
    // 推给页面的带 hidden
    expect(accessView(a)).toMatchObject({ hidden: true, stage: 0, real: 3 });
    // 调试开着：照调试（棋缘照出、都能用）
    expect(accessOf(d, { on: true, as: null }, { noModel: true })).toMatchObject({ hidden: false, stage: 3 });
    // 有模型（Cirra 里）照旧
    expect(accessOf(d)).toMatchObject({ hidden: false, stage: 3 });
    expect(accessOf(d).can("blitz")).toBe(false);
  });
});

describe("游历、邀约走同一个入口", () => {
  it("游历入口、关主、奇遇：调试开着都有；解锁卡只看真的那一段", () => {
    const kit = kitOf("xiangqi");
    const j = emptyJourney();
    const real = accessOf(bond(0));
    const dbg = accessOf(bond(0), { on: true, as: null });
    expect(journeyView(j, real, kit).open).toBe(false);
    expect(journeyView(j, dbg, kit).open).toBe(true);
    // 象棋的护短（棋友）、学你（老对手）
    expect(bossesOf(j, kit, real)).not.toContain("guard");
    expect(bossesOf(j, kit, dbg).length).toBe(kit.bosses.length);
    expect(bossesOf(j, kitOf("go"), dbg).length).toBe(kitOf("go").bosses.length);
    expect(oddOf(j, real, kitOf("gomoku"))).toBe(false);
    expect(oddOf(j, dbg, kitOf("gomoku"))).toBe(true);
    // 「到了棋友」「到了老对手」那几张卡：调试不送
    expect(unlocksFor(j, dbg, kit)).toEqual(unlocksFor(j, 0, kit));
    // 老调用（给一个数）照旧
    expect(journeyView(j, 1, kit).open).toBe(true);
  });

  it("邀约：照 can(\"invite\") 开", () => {
    const base = { now: Date.UTC(2026, 10, 17, 12), stage: 0, freq: "sometimes" as const, state: emptyInvite(), reasons: ["milestone" as const] };
    expect(openCheck(base)).toMatchObject({ ok: false, why: "stage" });
    expect(openCheck({ ...base, open: accessOf(bond(0), { on: true, as: null }).can("invite") }).ok).toBe(true);
    expect(inviteCheck({ ...base, open: false, status: null, starts: [] })).toMatchObject({ ok: false, why: "stage" });
  });
});
