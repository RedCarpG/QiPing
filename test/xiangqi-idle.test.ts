// 小窗里的一局象棋（web/xiangqi-play.js）换签时的两样（docs/board-games-ui.md U1）：认输不再问一次、换走以后回到还没开局。
// 和 go-play.test.ts 一样不起浏览器，假一个画布、窗口。
import { beforeAll, describe, expect, it } from "vitest";

const noop = () => {};
beforeAll(() => {
  const g = globalThis as Record<string, unknown>;
  g.window = { devicePixelRatio: 1 };
  g.getComputedStyle = () => ({ getPropertyValue: () => "" });
  g.requestAnimationFrame = () => 1;
  g.cancelAnimationFrame = noop;
});

describe("象棋：resignNow、idle", () => {
  it("一次就认输报给插件；idle 以后回到还没开局，棋盘摆回开局", async () => {
    const { createXiangqi } = await import("../web/xiangqi-play.js");
    const ctx2d = new Proxy({}, { get: (_t, k) => (k === "createRadialGradient" || k === "createLinearGradient" ? () => ({ addColorStop: noop }) : k === "measureText" ? () => ({ width: 10 }) : noop), set: () => true });
    const canvas = { getContext: () => ctx2d, style: {}, width: 0, height: 0 };
    const sent: Record<string, unknown>[] = [];
    const xq = createXiangqi({
      canvas,
      send: (d: Record<string, unknown>) => void sent.push(d),
      render: noop,
      feedStart: noop,
      say: noop,
      tick: noop,
      prefs: () => ({ xqSide: "red", xqHandicap: "none", xqGiver: "her", xqCoords: "files", level: "normal", mode: "play" }),
      busy: () => false,
      adaptPlan: () => null,
    } as never);
    const iccs = (t: string) => (t.charCodeAt(0) - 97 + Number(t[1]) * 9) | ((t.charCodeAt(2) - 97 + Number(t[3]) * 9) << 7);
    xq.setup(["h2e2", "h9g7"].map(iccs));
    expect(xq.inProgress()).toBe(true);
    xq.resignNow();
    expect(sent.filter((m) => m.type === "game-end").at(-1)).toMatchObject({ game: "xiangqi", result: "her", resigned: true });
    xq.idle();
    expect(xq.started).toBe(false);
    expect(xq.inProgress()).toBe(false);
    xq.drawBoard();
    expect(xq.snapshot().moves).toBe(0);
    const n = sent.length;
    xq.resignNow();
    expect(sent.length).toBe(n);
    xq.stop();
  });
});
