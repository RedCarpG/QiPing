// 围棋 G2（docs/go.md §3.1–§3.3、docs/board-games/coaching.md §3.9）：指点局拦哪几种战术错、不拦哪种；插件自己摆局面算的一手；
// 关键时刻（大错、大龙、快输快赢、好棋）；用了帮助的好棋是老师口气；给模型的只说档、不说目数；「她教你」要的事实。
import { describe, expect, it } from "vitest";
import { INTERCEPT_KINDS, shouldIntercept, tactics, type GoPly, type GoRaw } from "../web/go-analysis.js";
import { Game, cellOf } from "../web/go-rules.js";
import { cleanGoRaw, freshGoTalk, goAnalysisLines, goMomentText, goPlyOf, guideFactsOf, judgeGo, plyText, trendText } from "../src/go-guide.js";
import type { GoView } from "../src/go-talk-text.js";

/** 黑白交替下（null 是停一手）。 */
function gameFrom(black: string[], white: string[]): Game {
  const g = new Game({ size: 9 });
  for (let i = 0; i < Math.max(black.length, white.length); i++) {
    g.play(black[i] ? cellOf(black[i], 9)! : -1);
    g.play(white[i] ? cellOf(white[i], 9)! : -1);
  }
  return g;
}
const at = (n: string) => cellOf(n, 9)!;
const raw = (winrate: number, top: number[] = []): GoRaw => ({
  winrate,
  score: 0,
  sims: 3000,
  top: top.map((cell, k) => ({ cell, visits: 1000 - k * 100, winrate, score: 0 })),
  own: new Float32Array(0),
  over: false,
});
const ply = (o: Partial<GoPly>): GoPly => ({
  turn: 20,
  cell: 40,
  by: "you",
  before: 0,
  score: 0,
  loss: 1,
  rough: false,
  grade: "good",
  top: true,
  best: [],
  errors: [],
  good: [],
  captured: 0,
  decided: false,
  ...o,
});

describe("指点局拦你（go.md §3.2 自带引擎那一行）", () => {
  it("拦：送吃、该逃没逃、逃征子、填眼、自紧气、大龙；不拦：该提不提", () => {
    expect([...INTERCEPT_KINDS].sort()).toEqual(["dragon", "fillEye", "ignoredAtari", "ladder", "selfAtari", "selfFill"]);
    // 黑 C3–C5 被叫吃、逃不掉：往 D3 长是逃征子（4 子），拦
    const g = gameFrom(["C3", "C4", "C5", "G9", "H9", "J9", "J8"], ["B3", "B4", "B5", "C6", "D5", "D4", "C2"]);
    const t = tactics(g, at("D3"));
    expect(t.errors.map((e) => [e.kind, e.size])).toEqual([["ladder", 4]]);
    expect(shouldIntercept(t)).toBe(true);
    // 白 C3–C5 被叫吃、本来逃得掉（D3 接到 E3），黑不提、下在别处：该提不提，只记不拦
    const h = gameFrom(["B3", "B4", "B5", "C6", "D5", "D4", "C2", "G7"], ["C3", "C4", "C5", "E3", "G4", "G5", "F2"]);
    const u = tactics(h, at("G9"));
    expect(u.errors.map((e) => e.kind)).toEqual(["missedCapture"]);
    expect(shouldIntercept(u)).toBe(false);
  });
});

describe("插件自己摆局面算的一手", () => {
  const v: GoView = { size: 9, handicap: 0, komi: 7.5, level: "easy", you: "black", moves: [], caps: [0, 0], mode: "guide" };
  it("页面只报两个 raw（照外来的数据查）；战术是插件按着法重摆以后算的", () => {
    expect(
      cleanGoRaw(
        {
          winrate: 2,
          top: [
            { cell: 900, visits: 1, winrate: 0.5 },
            { cell: 3, visits: -5, winrate: 0.4 },
          ],
        },
        9,
      ),
    ).toMatchObject({ winrate: 1, top: [{ cell: 3, visits: 0 }] });
    expect(cleanGoRaw({ winrate: "x" }, 9)).toBeNull();
    const moves = ["C3", "B3", "C4", "B4", "C5", "B5", "G9", "C6", "H9", "D5", "J9", "D4", "J8", "C2", "D3"].map(at);
    const p = goPlyOf({ ...v, moves }, 15, raw(0.5, [at("E3")]), raw(0.7))!;
    expect(p.by).toBe("you");
    expect(p.errors.map((e) => e.kind)).toEqual(["ladder"]);
    expect(p.grade).toBe("blunder");
    // 局面摆不出来（不合法的着法）不算
    expect(goPlyOf({ ...v, moves: [at("C3"), at("C3")] }, 2, raw(0.5), raw(0.5))).toBeNull();
  });
});

describe("她什么时候说（go.md §3.1 自带引擎那一列）", () => {
  it("你的战术错是大错（must）；该提不提不算；前 4 手不算好棋；大龙最要紧", () => {
    const s = freshGoTalk();
    expect(judgeGo(ply({ errors: [{ kind: "selfAtari", size: 3, stones: [] }] }), 9, s, { guide: false, aided: false })).toMatchObject({
      id: "go-blunder",
      weight: "must",
    });
    expect(judgeGo(ply({ turn: 30, errors: [{ kind: "missedCapture", size: 3, stones: [] }] }), 9, freshGoTalk(), { guide: false, aided: false })).toBeNull();
    expect(judgeGo(ply({ turn: 3, good: [{ kind: "capture", size: 4, stones: [] }] }), 9, freshGoTalk(), { guide: false, aided: false })).toBeNull();
    expect(
      judgeGo(
        ply({
          errors: [
            { kind: "dragon", size: 8, stones: [] },
            { kind: "selfAtari", size: 3, stones: [] },
          ],
        }),
        9,
        freshGoTalk(),
        { guide: false, aided: false },
      )?.id,
    ).toBe("go-dragon");
  });
  it("快输快赢只在 9 路、一局各一次；13、19 路不说", () => {
    const s = freshGoTalk();
    expect(judgeGo(ply({ by: "her", score: 75 }), 9, s, { guide: false, aided: false })?.id).toBe("losing");
    expect(judgeGo(ply({ by: "her", turn: 30, score: 80 }), 9, s, { guide: false, aided: false })).toBeNull();
    expect(judgeGo(ply({ by: "her", score: -75 }), 13, freshGoTalk(), { guide: false, aided: false })).toBeNull();
  });
  it("指点局里用了帮助的好棋：老师口气（go-followed），不当惊喜；自己找到的才是「你好棋」", () => {
    const good = ply({ good: [{ kind: "save", size: 4, stones: [] }] });
    const v: GoView = { size: 9, handicap: 4, komi: 0.5, level: "easy", you: "black", moves: [], caps: [0, 0], mode: "guide" };
    const a = judgeGo(good, 9, freshGoTalk(), { guide: true, aided: true })!;
    expect(a).toMatchObject({ id: "go-followed", line: "go-followed" });
    const ta = goMomentText(a, good, v, { guide: true, aided: true });
    expect(ta.event).toContain("别当惊喜");
    expect(ta.style).toContain("老师的口气");
    const b = judgeGo(good, 9, freshGoTalk(), { guide: true, aided: false })!;
    expect(b.id).toBe("good");
    expect(goMomentText(b, good, v, { guide: true, aided: false }).style).toContain("开窍");
  });
  it("给模型的只说档和战术事实，不说目数", () => {
    const p = ply({ grade: "blunder", loss: 23.4, errors: [{ kind: "ladder", size: 4, stones: [] }], score: 12 });
    expect(plyText(p)).toBe("大错；逃征子（4 子）");
    const v: GoView = { size: 9, handicap: 0, komi: 7.5, level: "normal", you: "black", moves: [40], caps: [0, 0] };
    const lines = goAnalysisLines(v, p).join("\n");
    expect(lines).toContain("别说目数");
    expect(lines).not.toMatch(/\d+(\.\d)? ?目/);
    expect(lines).not.toContain("23");
    expect(trendText(25, 9)).toBe("主人稍好");
    expect(trendText(25, 19)).toBe("差不多");
  });
});

describe("指点局记「她教你」要的事实（board-games/coaching.md §3.9 围棋那一列）", () => {
  it("被拦下收回、改下的那手不是战术错 → 拦下改对；用了提示救活 / 吃掉 ≥ 4 子 → 照提示；没用帮助的好棋 → 第一次自己下出好棋", () => {
    const x = { fixed: 0, hint: false, ownGood: false };
    guideFactsOf(x, ply({}), ["confirm", "retracted"]);
    expect(x.fixed).toBe(1);
    guideFactsOf(x, ply({ errors: [{ kind: "selfAtari", size: 3, stones: [] }] }), ["confirm", "retracted"]);
    expect(x.fixed).toBe(1);
    guideFactsOf(x, ply({ good: [{ kind: "capture", size: 3, stones: [] }] }), ["hint", "followed"]);
    expect(x.hint).toBe(false);
    guideFactsOf(x, ply({ good: [{ kind: "save", size: 5, stones: [] }] }), ["hint", "followed"]);
    expect(x.hint).toBe(true);
    expect(x.ownGood).toBe(false);
    // 被拦了但坚持下（confirm）不算用了帮助
    guideFactsOf(x, ply({ good: [{ kind: "capture", size: 4, stones: [] }] }), ["confirm"]);
    expect(x.ownGood).toBe(true);
  });
});
