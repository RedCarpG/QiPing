// 游历的题关，定过的那道（level.puzzle）带着现在的卡证不过了（规则、求解器变了）：页面接着证别的候选、换一道，
// 插件自己证过那道真证不过才让换（下到一半的作废）；全都证不过时页面报「算你过」（log 是空的），插件把定过的那道也算进去再证一遍。
// 以前页面只证定过的那一道、证不过就报「算你过」，插件照那道重放「没杀成」，这一关卡住。
import { describe, expect, it } from "vitest";
import * as J from "../src/journey.js";
import { gradeOf, setPuzzle } from "../web/journey/run.js";

const STAGE = 2;
const O = { at: 0, stage: STAGE, seed: () => 11 };
const XQ2 = J.XQ_BANK.mate.find((p) => p.n === 2)!;
// 题库里另一道 2 步杀把 n 改成 1（id 照旧是题库里的）：1 步杀不了，再证证不过——像规则、求解器变了以后定过的那道
const DEAD = { ...J.XQ_BANK.mate.filter((p) => p.n === 2)[1], n: 1 };

/** 象棋一趟走到第 2 层的一道题：候选、定过的那道、下到哪了自己给。 */
function inPuzzle(candidates: unknown[], puzzle: string | null, log: unknown[] = []) {
  const d = J.emptyJourney();
  d.stats = { ...d.stats, walked: 3, cleared: 1 };
  J.handle(d, { type: "journey-start", serious: 0, game: "xiangqi" }, O);
  J.handle(d, { type: "journey-pick", id: null, drop: null, game: "xiangqi" }, O);
  const to = d.active!.map.layers[1][0].id;
  d.active = { ...d.active!, phase: "level", at: to, path: ["0-0", to], level: { node: to, attempt: 1, spec: { type: "puzzle", elite: false, tier: 2, candidates } as any, log, puzzle, ms: 0 } };
  return d;
}
const finish: J.JourneyMsg = { type: "journey-finish", result: "win", why: "没有证得过的题", log: [], ms: 0, board: null, moves: 0, trapped: false, game: "xiangqi" };
const kinds = (out: { kind: string }[]) => out.map((e) => e.kind);

describe("游历：定过的那道题证不过了", () => {
  it("全都证不过：报「算你过」，插件连定过的那道一起再证，这一关过", () => {
    const d = inPuzzle([DEAD], DEAD.id);
    expect(kinds(J.handle(d, finish, O))).toContain("passed");
  });

  it("定过的那道证不过、别的证得过：报「算你过」不认", () => {
    const d = inPuzzle([DEAD, XQ2], DEAD.id);
    const out = J.handle(d, finish, O);
    expect(kinds(out)).toContain("error");
    expect(d.active!.phase).toBe("level");
  });

  it("换一道：定过的那道下到一半、真证不过——让换，那道的进度作废", () => {
    const d = inPuzzle([DEAD, XQ2], DEAD.id, [["y", 10]]);
    expect(kinds(J.handle(d, { type: "journey-puzzle", id: XQ2.id, game: "xiangqi" }, O))).not.toContain("error");
    expect(d.active!.level).toMatchObject({ puzzle: XQ2.id, log: [] });
    expect(d.active!.usedPuzzles).toContain(XQ2.id);
  });

  it("换一道：定过的那道下到一半、还证得过——不让换", () => {
    const other = J.XQ_BANK.mate.filter((p) => p.n === 2)[1];
    const d = inPuzzle([XQ2, other], XQ2.id, [["y", 10]]);
    const out = J.handle(d, { type: "journey-puzzle", id: other.id, game: "xiangqi" }, O);
    expect(kinds(out)).toContain("error");
    expect(d.active!.level).toMatchObject({ puzzle: XQ2.id, log: [["y", 10]] });
  });

  it("换一道：在那道上用过的解局作废，卡还回手上、级照旧；没换题时不动", () => {
    const d = inPuzzle([DEAD, XQ2], DEAD.id, [["y", 10]]);
    const base = { ...d.active!, cards: ["first"], fine: [], level: { ...d.active!.level!, reveal: { steps: 99, at: 1 } } };
    const swapped = setPuzzle(base, XQ2.id, { replace: true });
    expect(swapped.level!.reveal).toBeUndefined();
    expect(swapped.cards).toEqual(["first", "jieju"]);
    expect(gradeOf(swapped, "jieju")).toBe(2);
    const same = setPuzzle(base, DEAD.id);
    expect(same.level!.reveal).toEqual({ steps: 99, at: 1 });
    expect(same.cards).toEqual(["first"]);
  });
});
