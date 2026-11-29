// 游历「放弃这一关 / 这一趟」：页面那一层给了 confirm 就先问一句（和认输、作废新局同一张小笺），点「放弃」才发 journey-quit；
// 没有页面那一层（单测里的老做法）还是点两次。
import { describe, expect, it } from "vitest";
// @ts-expect-error 页面的 js，没有 .d.ts（只在这里用 quit 这一个）
import { createJourneyUi } from "../web/journey/ui.js";

type Msg = Record<string, unknown>;

function setup(withConfirm: boolean, phase = "level") {
  const sent: Msg[] = [];
  const asked: Msg[] = [];
  let dropped = 0;
  const ctx = {
    send: (m: Msg) => sent.push(m),
    render: () => {},
    ...(withConfirm ? { confirm: (o: Msg) => asked.push(o) } : {}),
  };
  const ui = createJourneyUi({ ctx, game: "gomoku", data: () => ({ active: { phase, cards: [] } }), dropLevel: () => dropped++, boss: () => null, narrow: () => false } as never);
  return { ui, sent, asked, dropped: () => dropped };
}

describe("游历：放弃先问一句", () => {
  it("有页面那一层：先弹小笺（这一关 / 这一趟两种说法），点「放弃」才放弃", () => {
    const t = setup(true);
    t.ui.quit();
    expect(t.sent).toEqual([]);
    expect(t.asked).toHaveLength(1);
    expect(t.asked[0]).toMatchObject({ say: "放弃这一关？这一趟就结束了。", yes: "放弃", no: "接着走" });
    // 手快再点一下：还是只是问，不放弃
    t.ui.quit();
    expect(t.sent).toEqual([]);
    (t.asked[0].onYes as () => void)();
    expect(t.sent).toEqual([{ type: "journey-quit", game: "gomoku" }]);
    expect(t.dropped()).toBe(1);
    const m = setup(true, "map");
    m.ui.quit();
    expect(m.asked[0].say).toBe("放弃这一趟？");
  });
  it("没有页面那一层：照旧点两次", () => {
    const t = setup(false);
    t.ui.quit();
    expect(t.sent).toEqual([]);
    t.ui.quit();
    expect(t.sent).toEqual([{ type: "journey-quit", game: "gomoku" }]);
  });
});
