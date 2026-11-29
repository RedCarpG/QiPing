// 游历关主的名帖写品（docs/board-games/gufeng-refs.md §2 末尾）：关主那一级在梯子上过了几道定品的门，就是几品。
// 和定品共用一套门（web/pins.js 的 PIN_GATES）；纯函数，不看时钟。
import { describe, expect, it } from "vitest";
import { GO, GOMOKU, XIANGQI } from "../web/rungs.js";
import { PINS, PIN_GATES, bossPinName, pinOfRung } from "../web/pins.js";
import { BOSSES } from "../web/journey/her.js";
import { GO_BOSSES } from "../web/journey/go-her.js";
import { gatesOf, rankOf, PIN_GATES as SRC_GATES } from "../src/pin.js";

describe("关主的品", () => {
  it("门的那一级正好是那一品，门以下一级是低一品", () => {
    for (const [kind, ladder] of [["gomoku", GOMOKU], ["xiangqi", XIANGQI], ["go9", GO]] as const) {
      PIN_GATES[kind].forEach((id, k) => {
        expect(pinOfRung(kind, id)).toBe(k + 1);
        const i = ladder.findIndex((r) => r.id === id);
        expect(pinOfRung(kind, ladder[i - 1].id)).toBeLessThan(k + 1);
      });
      expect(pinOfRung(kind, ladder[0].id)).toBe(0);
    }
  });
  it("和定品是同一套门：用定品的 rankOf 按这一级的分算，结果一样", () => {
    for (const [kind, ladder] of [["gomoku", GOMOKU], ["xiangqi", XIANGQI], ["go9", GO]] as const) {
      expect(SRC_GATES[kind]).toBe(PIN_GATES[kind]);
      for (const r of ladder) {
        const st = { mu: r.rating, sigma: 0, n: 5, probe: null };
        expect(pinOfRung(kind, r.id)).toBe(rankOf(st, gatesOf(kind)!));
      }
    }
  });
  it("最高一级是入神；认不得的级回 null、名字回空串", () => {
    expect(pinOfRung("gomoku", "G8")).toBe(8);
    expect(pinOfRung("xiangqi", "X14")).toBe(8);
    expect(pinOfRung("go9", "Go13")).toBe(8);
    expect(pinOfRung("gomoku", "X1")).toBeNull();
    expect(bossPinName("gomoku", "nope")).toBe("");
    expect(bossPinName("gomoku", "G8")).toBe(PINS[8].name);
  });
  it("现在的关主：五子棋「较真」G8 入神、「捉弄」G7 坐照；围棋「较真」Go8 通幽", () => {
    const g = (id: string) => BOSSES.find((b) => b.id === id)!.engine.rung;
    expect(bossPinName("gomoku", g("serious"))).toBe("入神");
    expect(bossPinName("gomoku", g("tease"))).toBe("坐照");
    expect(bossPinName("go9", GO_BOSSES.find((b) => b.id === "serious")!.engine.rung)).toBe("通幽");
  });
});
