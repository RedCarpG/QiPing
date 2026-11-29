// 小窗里的一局围棋（web/go-play.js）：不起浏览器，假一个画布、窗口，只看流程和发给插件的。
import { beforeAll, describe, expect, it } from "vitest";

const noop = () => {};
beforeAll(() => {
  const g = globalThis as Record<string, unknown>;
  g.window = { devicePixelRatio: 1 };
  g.getComputedStyle = () => ({ getPropertyValue: () => "" });
  g.requestAnimationFrame = () => 1;
  g.cancelAnimationFrame = noop;
});

async function make(prefs: Record<string, unknown> = {}) {
  const { createGo } = await import("../web/go-play.js");
  const ctx2d = new Proxy({}, { get: (_t, k) => (k === "createRadialGradient" ? () => ({ addColorStop: noop }) : noop), set: () => true });
  const canvas = { getContext: () => ctx2d, style: {}, width: 0, height: 0 };
  const feed: string[] = [];
  const sent: Record<string, unknown>[] = [];
  const go = createGo({
    canvas,
    send: (d: Record<string, unknown>) => void sent.push(d),
    render: noop,
    feedStart: (t: string) => void feed.push(t),
    say: noop,
    prefs: () => ({ goSize: 9, goHandicap: 0, goGiver: "her", goPlace: "auto", level: "normal", ...prefs }),
    busy: () => false,
  } as never);
  return { go, feed, sent };
}

describe("摆局面（截图、测试用的 setup）", () => {
  it.each([0, 1, 4, 7])("摆了 %i 手：开局那一行写的执色和你实际执的一样，摆完轮到你", async (k) => {
    const { go, feed, sent } = await make();
    go.setup([10, 20, 30, 40, 50, 60, 70].slice(0, k));
    const snap = go.snapshot();
    const you = snap.you === 1 ? "黑" : "白";
    expect(feed.at(-1)).toContain(`你执${you}`);
    const start = sent.filter((m) => m.type === "game-start").at(-1)!;
    expect(start.herColor).toBe(snap.her === 1 ? "black" : "white");
    // 下一手是你的
    expect((snap.moves % 2 === 0 ? 1 : 2) === snap.you).toBe(true);
    go.stop();
  });
  it("让子局照「谁让谁」：你让她 3 子，她执黑", async () => {
    const { go, feed } = await make({ goSize: 19, goHandicap: 3, goGiver: "you" });
    go.setup([60, 61]);
    expect(go.snapshot().her).toBe(1);
    expect(feed.at(-1)).toContain("你执白");
    go.stop();
  });
});

describe("换签（docs/board-games-ui.md U1）：认输不再问、换走以后回到还没开局", () => {
  it("resignNow：一次就认输，报给插件；idle：回到还没开局、棋盘空了", async () => {
    const { go, sent } = await make();
    go.setup([10, 20, 30, 40]);
    expect(go.inProgress()).toBe(true);
    go.resignNow();
    const end = sent.filter((m) => m.type === "game-end").at(-1)!;
    expect(end).toMatchObject({ game: "go", result: "her", resigned: true });
    expect(go.over).toBe(true);
    go.idle();
    expect(go.started).toBe(false);
    expect(go.inProgress()).toBe(false);
    go.drawBoard();
    expect(go.snapshot().moves).toBe(0);
    // 没在下的时候认输什么也不发
    const n = sent.length;
    go.resignNow();
    expect(sent.length).toBe(n);
  });
});
