// 围棋 G4（docs/go.md §7）：复盘转折点挑选、pv 摆出来、列表那一行；导出 SGF 再读回来一样（让子、提子、劫、停一手）；
// 让子她提议；复盘讲解的字（只说档，不说目数）。
import { describe, expect, it } from "vitest";
import type { GoPly } from "../web/go-analysis.js";
import { exportName, parseSgf, sgfCell, sgfPoint, toSgf } from "../web/go-export.js";
import { goFacts, goGameAt, goLineGhosts, goPlyLine, goPointLabel, goTurningPoints } from "../web/go-review.js";
import { BLACK, Game, PASS, WHITE, cellOf, coordName, handicapPoints } from "../web/go-rules.js";
import { GO_HC_RUN, goHcOfferOf, goHcRunNext, type GoHcRun } from "../src/go-handicap.js";
import { factWords, goPointFits, goPointPlain, goPointText, goReviewAskText, goReviewState, goSummaryText, pvWords } from "../src/go-review.js";
import type { GoView } from "../src/go-talk-text.js";
import { G9_LOSSES, G9_MARGIN, G9_MOVES, G9_SCORES } from "./go-g4-game.js";

const C = (name: string, n = 9) => cellOf(name, n)!;

/** 9 路左上角做一个劫（黑 B9、A8、B7，白 C9、D8、C7、B8），黑第 9 手 C8 提白一子开劫。 */
const KO = [C("B9"), C("C9"), C("A8"), C("D8"), C("B7"), C("C7"), C("J1"), C("B8"), C("C8")];

describe("复盘：转折点", () => {
  const facts = goFacts({ size: 9, moves: G9_MOVES, you: BLACK });
  const pts = goTurningPoints({ size: 9, moves: G9_MOVES, you: BLACK, scores: G9_SCORES, losses: G9_LOSSES, facts });

  it("每一手的事实照规则摆：第 39 手送吃 5 子、第 40 手她提 5 子；最后双方停一手", () => {
    expect(facts.length).toBe(G9_MOVES.length);
    expect(facts[38]).toMatchObject({ turn: 39, by: "you", cell: C("J9"), captured: 0 });
    expect(facts[38].errors.map((e) => [e.kind, e.size])).toEqual([["selfAtari", 5]]);
    expect(facts[39]).toMatchObject({ turn: 40, by: "her", cell: C("G9"), captured: 5 });
    expect(facts.slice(-2).map((f) => f.cell)).toEqual([PASS, PASS]);
    // 你执黑：单数手是你的
    for (const f of facts) expect(f.by).toBe(f.turn % 2 ? "you" : "her");
  });

  it("战术错（送吃）是大错、她提一块是灰的；好棋（征子吃住）是你的；最多 8 个，按手数排", () => {
    expect(pts.length).toBeLessThanOrEqual(8);
    expect(pts.map((p) => p.turn)).toEqual([...pts.map((p) => p.turn)].sort((a, b) => a - b));
    expect(pts).toContainEqual(expect.objectContaining({ turn: 39, kind: "bad" }));
    expect(pts).toContainEqual(expect.objectContaining({ turn: 40, kind: "take" }));
    expect(pts.filter((p) => p.kind === "good").map((p) => p.turn)).toEqual([13, 21, 27]);
    for (const p of pts) if (p.kind === "bad" || p.kind === "good") expect(facts[p.turn - 1].by).toBe("you");
    // 送吃那一手分量最大（损失 85.6 + 战术错）
    expect(pts.find((p) => p.turn === 39)!.weight).toBeGreaterThan(pts.find((p) => p.turn === 40)!.weight);
  });

  it("9 路：没有战术错、损失 ≥ 20（大错线）也是大错；13、19 路的损失不看（胜率只当方向）", () => {
    const moves = G9_MOVES.slice(0, 12);
    const losses = moves.map((_, k) => (k === 4 ? 30 : k % 2 ? null : 0));
    const p9 = goTurningPoints({ size: 9, moves, you: BLACK, scores: moves.map(() => 0), losses });
    expect(p9).toContainEqual(expect.objectContaining({ turn: 5, kind: "bad" }));
    // 同样的着法摆在 13 路（格子号换算）：损失 30 不算
    const to13 = (c: number) => (c < 0 ? c : Math.floor(c / 9) * 13 + (c % 9));
    const p13 = goTurningPoints({ size: 13, moves: moves.map(to13), you: BLACK, scores: moves.map(() => 0), losses });
    expect(p13.filter((p) => p.kind === "bad")).toEqual([]);
  });

  it("开劫（这局第一次提劫）是灰的转折点；没算的分（null）不影响规则查得出的那些", () => {
    const f = goFacts({ size: 9, moves: KO, you: BLACK });
    expect(f[8]).toMatchObject({ turn: 9, captured: 1, ko: true });
    const p = goTurningPoints({ size: 9, moves: KO, you: BLACK, scores: KO.map(() => null), losses: KO.map(() => null) });
    expect(p).toEqual([{ turn: 9, kind: "ko", weight: 150 }]);
  });

  it("执白：你的手是双数手；她杀掉你的大龙是「大龙被杀」", () => {
    const s = goTurningPoints({ size: 9, moves: G9_MOVES, you: WHITE, scores: G9_SCORES.map((x) => -x), losses: G9_LOSSES.map(() => null) });
    for (const p of s) if (p.kind === "bad" || p.kind === "good") expect(p.turn % 2).toBe(0);
    // 第 39 手黑送吃变成「她」的错：不是转折点；第 40 手你（白）吃掉 5 子是好棋
    expect(s.find((p) => p.turn === 39)).toBeUndefined();
    expect(s).toContainEqual(expect.objectContaining({ turn: 40, kind: "good" }));
  });

  it("插件和页面挑的一样（同一个函数、同一份记录；facts 给不给都一样）", () => {
    expect(goTurningPoints({ size: 9, moves: G9_MOVES, you: BLACK, scores: G9_SCORES, losses: G9_LOSSES })).toEqual(pts);
  });
});

describe("复盘：pv 摆出来、列表那一行", () => {
  it("把 pv 从那个局面摆出来：落点标 1 2 3，被提掉的不标；停一手、走不通就停", () => {
    const g = goGameAt({ size: 9 }, KO, 8);
    // 黑 C8 提劫那一手：摆出来，然后白不能马上提回（劫），走不通停住
    const r = goLineGhosts(g, [C("C8"), C("B8"), C("E5")]);
    expect(r.moves).toEqual([C("C8")]);
    expect(r.labels).toEqual([{ s: C("C8"), n: 1 }]);
    expect(r.cells[C("B8")]).toBe(0);
    // 摆出来以后被提掉的子不再标号
    const g2 = goGameAt({ size: 9 }, KO, 7);
    const r2 = goLineGhosts(g2, [C("E5"), C("C8"), C("E6")]);
    expect(r2.labels.map((l) => coordName(l.s, 9))).toEqual(["E5", "C8", "E6"]);
    expect(goLineGhosts(g2, [PASS, C("E5")]).moves).toEqual([]);
    // 不改原来的局面
    expect(g2.moves.length).toBe(7);
  });

  it("转折点那一行：只说档和子数，不说目数", () => {
    const facts = goFacts({ size: 9, moves: G9_MOVES, you: BLACK });
    const label = (turn: number, kind: "bad" | "good" | "take") => {
      const f = facts[turn - 1];
      return goPointLabel({ turn, cell: f.cell, size: 9, by: f.by, kind, errors: f.errors, good: f.good, captured: f.captured });
    };
    expect(label(39, "bad")).toBe("第 39 手 J9 · 大错（送吃 5 子）");
    expect(label(40, "take")).toBe("第 40 手她 G9 · 提了你 5 子");
    expect(label(13, "good")).toBe("第 13 手 B5 · 好棋（征子吃住 1 子）");
    expect(goPlyLine({ turn: 41, cell: facts[40].cell, size: 9, by: "you", grade: "good", errors: [], captured: 0 })).toBe(`第 41 手 ${coordName(facts[40].cell, 9)} · 好`);
    expect(goPlyLine({ turn: 66, cell: PASS, size: 9, by: "her", grade: null, errors: [], captured: 0 })).toBe("第 66 手她 停一手");
    for (const t of [39, 40, 13]) expect(label(t, t === 39 ? "bad" : t === 40 ? "take" : "good")).not.toMatch(/\d\s*目/);
  });
});

describe("导出 SGF", () => {
  const meta = { game: "go", size: 9, handicap: 0, komi: 7.5, you: "black", result: "her" as const, margin: G9_MARGIN, mode: "play", level: "normal", startedAt: new Date(2026, 10, 17, 21, 40).getTime() };

  it("写出去再读回来一样：着法（含提子、最后双方停一手）、路数、贴目、规则、结果、谁执黑", () => {
    expect(toSgf({ ...meta, result: "her", resigned: true, timeout: true, margin: undefined }, G9_MOVES)).toMatch(/RE\[[BW]\+T\]/);
    const sgf = toSgf(meta, G9_MOVES);
    expect(sgf.startsWith("(;GM[1]FF[4]CA[UTF-8]AP[Cirra:board-games]SZ[9]RU[Chinese]KM[7.5]")).toBe(true);
    expect(sgf).toContain("PB[我]PW[Cirra]");
    expect(sgf).toContain("DT[2026-11-17]");
    expect(sgf).toContain("RE[W+18.5]");
    // 停一手写成空的 []
    expect(sgf.trimEnd().endsWith(";W[];B[])")).toBe(true);
    // 根节点（规则、对局信息）一行；着法一行不超过 80 个字符左右
    for (const line of sgf.split("\n").slice(1)) expect(line.length).toBeLessThanOrEqual(90);
    const r = parseSgf(sgf);
    expect(r).toMatchObject({ size: 9, komi: 7.5, handicap: 0, result: "W+18.5" });
    expect(r.moves).toEqual(G9_MOVES);
    expect(r.colors.slice(0, 4)).toEqual(["B", "W", "B", "W"]);
    // 规则重走一遍：提子数、终局一样
    const g = new Game({ size: 9 });
    for (const c of G9_MOVES) g.play(c);
    expect(r.game.captures).toEqual(g.captures);
    expect(r.game.over).toBe(true);
    expect(r.game.score([]).margin).toBe(G9_MARGIN);
  });

  it("让子局：HA、AB 摆在星位、白先、贴 0.5；劫和提子读得回来；认输写 +R", () => {
    // 让 2 子（她让你，你执黑），白先；左上角打劫（颜色对调：白提黑一子开劫），然后双方停一手
    const hcMeta = { size: 9, handicap: 2, komi: 0.5, you: "black", result: "her" as const, resigned: true, mode: "play", level: "hard", startedAt: Date.UTC(2026, 10, 17) };
    const moves = [...KO, PASS, PASS];
    const sgf = toSgf(hcMeta, moves);
    expect(sgf).toContain("HA[2]");
    expect(sgf).toContain(`AB${handicapPoints(9, 2).map((c) => `[${sgfPoint(c, 9)}]`).join("")}`);
    expect(sgf).toContain("KM[0.5]");
    expect(sgf).toContain("RE[W+R]");
    expect(sgf).toMatch(/;B\[bb\];W\[cb\];B\[\];W\[\]\)/);
    const r = parseSgf(sgf);
    expect(r).toMatchObject({ handicap: 2, komi: 0.5, result: "W+R" });
    expect(r.moves).toEqual(moves);
    expect(r.colors[0]).toBe("W");
    expect(r.game.captures).toEqual([0, 1]);
    // 第 9 手（白 C8）提了黑一子、开劫：读回来的局面里 B8 是空的、黑不能马上提回
    expect(r.game.cells[C("B8")]).toBe(0);
    const g = new Game({ size: 9, handicap: 2 });
    for (const c of KO) g.play(c);
    expect(g.whyIllegal(C("B8"))).toBe("ko");
  });

  it("她讲过的复盘挂在那一手上（C），转义 ] 和 \\；别的软件写的 SGF（分支、换行、小写属性名）也认", () => {
    const sgf = toSgf(meta, G9_MOVES.slice(0, 3), { 0: "总评 [a]", 2: "她这手 \\ 好" });
    const r = parseSgf(sgf);
    expect(r.comments).toEqual({ 0: "总评 [a]", 2: "她这手 \\ 好" });
    const other = "(;FF[3]GaMe[1]SZ[9]KM[6.5]\n;B[ee]\n(;W[cc];B[gg])\n(;W[gc]))";
    const o = parseSgf(other);
    expect(o.moves).toEqual([C("E5"), C("C7"), C("G3")]);
    expect(o.komi).toBe(6.5);
    // 19 路以内 tt 也是停一手；走不通、轮错了丢错
    expect(sgfCell("tt", 9)).toBe(PASS);
    expect(() => parseSgf("(;SZ[9];B[ee];B[cc])")).toThrow("第 2 手轮错了");
    expect(() => parseSgf("(;SZ[9];B[ee];W[ee])")).toThrow("第 2 手走不通");
    expect(exportName(meta)).toBe("go-9-20261117-2140");
  });
});

describe("让子她提议", () => {
  const cur = (o: Partial<{ size: number; level: string; handicap: number; giver: "her" | "you"; mode: string }> = {}) => ({ mode: "play", level: "normal", size: 9, handicap: 0, giver: "her" as const, ...o });
  const run = (o: Parameters<typeof cur>[0], who: "you" | "her", n = GO_HC_RUN) => {
    let r: GoHcRun | null = null;
    for (let k = 0; k < n; k++) r = goHcRunNext(r, { ...cur(o), result: who });
    return r;
  };

  it("她让你 3 子还连赢 3 局：她提议少让一个（3 → 2）；让 2 子连赢：分先", () => {
    expect(goHcOfferOf(run({ handicap: 3 }, "you"), cur({ handicap: 3 }))).toEqual({ handicap: 2, giver: "her", dir: "less", line: "go-hc-less", stones: 2 });
    expect(goHcOfferOf(run({ handicap: 2 }, "you"), cur({ handicap: 2 }))).toMatchObject({ handicap: 0, line: "go-hc-even" });
    // 两局不提
    expect(goHcOfferOf(run({ handicap: 3 }, "you", 2), cur({ handicap: 3 }))).toBeNull();
  });

  it("连输 3 局：分先 → 她让你 2 子；她让 2 → 3；9 路她已经让到 4 子不再提", () => {
    expect(goHcOfferOf(run({}, "her"), cur())).toEqual({ handicap: 2, giver: "her", dir: "more", line: "go-hc-more", stones: 2 });
    expect(goHcOfferOf(run({ handicap: 2 }, "her"), cur({ handicap: 2 }))).toMatchObject({ handicap: 3, giver: "her" });
    expect(goHcOfferOf(run({ handicap: 4 }, "her"), cur({ handicap: 4 }))).toBeNull();
    expect(goHcOfferOf(run({ size: 19, handicap: 4 }, "her"), cur({ size: 19, handicap: 4 }))).toMatchObject({ handicap: 5 });
  });

  it("分先还连赢 3 局：她想要你让她 2 子；你让她 2 子还连输：分先", () => {
    expect(goHcOfferOf(run({}, "you"), cur())).toEqual({ handicap: 2, giver: "you", dir: "less", line: "go-hc-you-more", stones: 2 });
    expect(goHcOfferOf(run({ handicap: 2, giver: "you" }, "her"), cur({ handicap: 2, giver: "you" }))).toMatchObject({ handicap: 0, line: "go-hc-even-you" });
    expect(goHcOfferOf(run({ handicap: 3, giver: "you" }, "her"), cur({ handicap: 3, giver: "you" }))).toMatchObject({ handicap: 2, giver: "you", line: "go-hc-you-less" });
  });

  it("和棋断开；换了路数、难度、让子不算一串；指点、「棋逢对手」、试探局、启蒙那一盘不算", () => {
    let r = run({}, "you", 2);
    r = goHcRunNext(r, { ...cur(), result: "draw" });
    expect(r).toBeNull();
    const a = run({}, "you", 2);
    expect(goHcRunNext(a, { ...cur({ size: 13 }), result: "you" })).toMatchObject({ n: 1 });
    expect(goHcRunNext(a, { ...cur({ level: "hard" }), result: "you" })).toMatchObject({ n: 1 });
    for (const extra of [{ mode: "guide" }, { adaptive: true }, { probe: true }, { primer: true }, { level: "adaptive" }])
      expect(goHcRunNext(a, { ...cur(), result: "you", ...extra })).toBe(a);
    // 「棋逢对手」那一局不提（她自己调力气）
    expect(goHcOfferOf(run({}, "you"), { ...cur(), adaptive: true })).toBeNull();
    // 这一局换了设置：对不上不提
    expect(goHcOfferOf(run({}, "you"), cur({ level: "hard" }))).toBeNull();
  });
});

describe("复盘讲解的字（插件）：只说档，不说目数", () => {
  const facts = goFacts({ size: 9, moves: G9_MOVES, you: BLACK });
  const v: GoView = { size: 9, handicap: 0, komi: 7.5, level: "normal", you: "black", moves: G9_MOVES, caps: [3, 11], mode: "play" };
  const ply = (turn: number, o: Partial<GoPly> = {}): GoPly => ({
    turn,
    cell: G9_MOVES[turn - 1],
    by: turn % 2 ? "you" : "her",
    before: 79,
    score: -91,
    loss: 85.6,
    rough: false,
    grade: "blunder",
    top: false,
    best: [C("H9"), C("J8")],
    errors: facts[turn - 1].errors,
    good: facts[turn - 1].good,
    captured: 0,
    decided: false,
    ...o,
  });
  // 「5.5 目」「18.5 目」「目差」这一类：讲解里不该出现
  const NO_MU = /\d[\d.]*\s*目|目差|胜率\s*\d/;

  it("大错那一段：事实、当时更好的、该下的那一路（坐标），口气照复盘；不带目数", () => {
    const t = goPointText("bad", facts[38], ply(39), v, [C("H9"), C("G9"), C("J8")]);
    expect(t.event).toContain("复盘，讲第 39 手。主人下在 J9：送吃（5 子）");
    expect(t.event).toContain("当时更好的：H9、J8");
    expect(t.event).toContain("该下的那一路（算法算的，棋盘上摆出来了，标 1 2 3）：H9 G9 J8");
    expect(t.event).toContain("形势（自带引擎粗估，只看方向）：主人好不少 → 她好不少");
    expect(t.event).toContain("下一手她下了 G9");
    expect(t.style).toContain("别说目数");
    for (const s of [t.event, t.style]) expect(s).not.toMatch(NO_MU);
    expect(goPointPlain("bad", facts[38], ply(39), v)).toBe("第 39 手 J9：送吃（5 子）；该下 H9。");
  });

  it("她提一块、好棋、总评、问这一手：都不带目数；种类和手对得上才讲", () => {
    const take = goPointText("take", facts[39], ply(40, { by: "her", grade: null, loss: null }), v);
    expect(take.event).toContain("她下在 G9：吃掉一块（5 子）");
    expect(goPointPlain("take", facts[39], null, v)).toBe("第 40 手她 G9：提了你 5 子。");
    expect(goPointFits("bad", facts[39])).toBe(false);
    expect(goPointFits("take", facts[39])).toBe(true);
    const meta = { mode: "play" as const, level: "normal", result: "her" as const };
    const sum = goSummaryText(meta, v, [
      { kind: "bad", fact: facts[38] },
      { kind: "take", fact: facts[39] },
    ]);
    expect(sum.event).toContain("对弈 · 9 路 · 一共 67 手 · 数子她胜");
    expect(sum.event).toContain("第 39 手 J9 大错（送吃（5 子））；第 40 手她 G9 提了一块");
    const ask = goReviewAskText(facts[38], ply(39), "bad", v, [C("H9"), C("G9")]);
    expect(ask.event).toContain("复盘里，主人在看第 39 手（这一手是转折点：大错）");
    expect(ask.event).toContain("该下的那一路：H9 G9");
    const state = goReviewState(v, meta, 39);
    expect(state).toContain("结果：数子她胜");
    for (const s of [take.event, take.style, sum.event, sum.style, sum.plain, ask.event, ask.style, ask.plain, state.split("\n").slice(1).join("\n")]) expect(s).not.toMatch(NO_MU);
  });

  it("该下的那一路：第一手就是下了的那手（下对了）不写；停一手跳过", () => {
    expect(pvWords({ cell: C("H9") }, [C("H9"), C("G9")], 9)).toBe("");
    expect(pvWords({ cell: C("J9") }, [PASS, C("H9")], 9)).toBe("H9");
    expect(factWords(facts[12])).toBe("征子吃住一块（1 子）");
  });
});
