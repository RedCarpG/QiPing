// 复盘的文字（docs/minigames-ai.md §3.6）：转折点那一行、叫不了模型时那一句、讲解和总评的 event，用 §3.1 那一局真算的分析。
import { describe, expect, it } from "vitest";
import { parsePly, type Ply } from "../src/plies.js";
import { pointFits, pointLabel, pointPlain, pointText, resultLine, reviewAskText, summaryText } from "../src/review.js";
import { buildPly } from "../web/gomoku-analysis.js";
import { tpShort } from "../web/side.js";
import { GAME, analyses } from "./helpers.js";

const RES = analyses(GAME);
const PLIES: Ply[] = GAME.map((cell, j) => parsePly(buildPly({ moves: GAME, k: j + 1, cell, before: RES[j], after: RES[j + 1], you: 1, note: j === 9 ? "win" : "search" }))!);
const view = { mode: "play" as const, level: "normal" as const, you: "black" as const, moves: GAME, plies: PLIES };
const meta = { mode: "play" as const, level: "normal" as const, you: "black" as const, result: "her" as const };

describe("转折点", () => {
  it("那一行、算法那一句：坐标、漏了什么、该下哪", () => {
    expect(pointLabel("bad", PLIES[8])).toBe("第 9 手 F8 · 没挡活三");
    expect(pointLabel("near", PLIES[9])).toBe("第 10 手她 J9 · 她快赢了");
    expect(pointPlain("bad", PLIES[8])).toBe("第 9 手：没挡活三，差 102 分；该下 J9（挡活三）。");
    expect(pointPlain("near", PLIES[9])).toBe("第 10 手：她下 J9 成活四，从这里起她快赢了（她必胜）。");
  });

  it("讲解：这一手、该下的、她下一手；bad / good 只能是你的手", () => {
    const t = pointText("bad", PLIES[8], view);
    expect(t.event).toContain("讲第 9 手");
    expect(t.event).toContain("该下 J9（挡活三）");
    expect(t.event).toContain("下一手她下 J9，成活四（她必胜）");
    expect(t.style).toContain("最多两个坐标");
    expect(pointText("near", PLIES[9], view).event).toContain("从这一手起她快赢了");
    expect(pointFits("bad", PLIES[9])).toBe(false);
    expect(pointFits("near", PLIES[9])).toBe(true);
  });

  it("总评：结果、转折点一串；没有转折点也有一句", () => {
    const s = summaryText(meta, 12, [
      { kind: "bad", ply: PLIES[8] },
      { kind: "near", ply: PLIES[9] },
    ]);
    expect(s.event).toContain("对弈（认真下） · 一共 12 手 · 她赢了");
    expect(s.event).toContain("第 9 手 F8 大错（没挡活三，差 102 分，该下 J9）；第 10 手她 J9 成活四（她快赢了）");
    expect(s.plain).toContain("有 2 个转折点");
    expect(summaryText({ ...meta, result: "draw" }, 225, []).plain).toBe("对弈（认真下） · 一共 225 手 · 下满了，和棋，没什么大起大落。");
    expect(resultLine({ ...meta, resigned: true }, 10)).toContain("主人认输，她赢了");
  });

  it("复盘里问这一手", () => {
    const a = reviewAskText(PLIES[8], "bad");
    expect(a.event).toContain("这一手是转折点：大错");
    expect(a.plain).toBe("第 9 手：F8，比最好的一手（J9）差 102 分 → 大错（没挡活三）。");
    expect(reviewAskText(undefined, null).plain).toBe("还没下子呢。");
  });
});

// 转折点那一行短写（web/side.js 的 tpShort）
describe("转折点那一行的短写法", () => {
  it("手数、着法、为什么；「大错」看点的颜色不写；象棋亏多少缩短；认不出来的回 null", () => {
    expect(tpShort("第 7 手 C3 · 没挡活三")).toEqual({ n: 7, what: "C3", why: "没挡活三" });
    expect(tpShort("第 5 手 L4 · 大错")).toEqual({ n: 5, what: "L4", why: "" });
    expect(tpShort("第 8 手她 J10 · 她快赢了")).toEqual({ n: 8, what: "她 J10", why: "她快赢了" });
    expect(tpShort("第 3 步 炮八平五 · 大错（亏了差不多一个马（炮））")).toEqual({ n: 3, what: "炮八平五", why: "约亏一马" });
    expect(tpShort("第 3 步 车九平八 · 大错（亏了差不多一个车）")?.why).toBe("约亏一车");
    expect(tpShort("第 5 步 炮二平一 · 大错（亏了一车还多）")?.why).toBe("亏一车多");
    expect(tpShort("第 12 手 D4 · 大错（被叫吃）")?.why).toBe("被叫吃");
    expect(tpShort("第 5 手 L4 · 不算错")?.why).toBe("不算错");
    expect(tpShort("开局")).toBeNull();
  });
});
