// 单独运行的假模型（standalone/fake-talk.ts，地址带 ?demo）：等一会儿一段段吐出带「〔拟〕」的一句；能撤；插件走「叫模型」那一路、开局终局只说一句。
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("node:fs", () => import("../standalone/shims/fs.js"));
vi.mock("node:path", () => import("../standalone/shims/path.js"));
vi.mock("node:os", () => import("../standalone/shims/os.js"));
vi.mock("node:child_process", () => import("../standalone/shims/child_process.js"));

import { activate } from "../src/index.js";
import { FAKE_MARK, fakeTalk, fakeText } from "../standalone/fake-talk.js";
import { createStandalone } from "../standalone/host.js";
import { vfs } from "../standalone/shims/fs.js";

/* eslint-disable @typescript-eslint/no-explicit-any */
beforeEach(() => vfs.load([]));

describe("fakeText", () => {
  it("带记号、照 maxChars 截；ending 按 event 分输赢", () => {
    expect(fakeText({ kind: "opening", event: "", maxChars: 60 }, () => 0)).toBe(`${FAKE_MARK}来，这盘我先不让你。`);
    expect(fakeText({ kind: "opening", event: "", maxChars: 5 }, () => 0)).toHaveLength(5);
    expect(fakeText({ kind: "ending", event: "一局完了：主人认输，她赢了，一共 9 手。" })).toContain("赢了。别灰心");
    expect(fakeText({ kind: "ending", event: "一局完了：主人连五赢了，一共 9 手。" })).toContain("这盘算你的");
    expect(fakeText({ kind: "ending", event: "一局完了：下满了，和棋。" })).toContain("和了");
  });
});

describe("fakeTalk", () => {
  it("等 delay 再一段段吐，回 said；cancel 回 cancelled、不再吐", async () => {
    vi.useFakeTimers();
    try {
      const t = fakeTalk({ delay: 1000, step: 10, rng: () => 0 });
      const parts: string[] = [];
      const h = t.talk({ kind: "moment", state: "", event: "", onText: (d) => void parts.push(d) });
      await vi.advanceTimersByTimeAsync(999);
      expect(parts).toEqual([]);
      await vi.advanceTimersByTimeAsync(1000);
      expect(await h.done).toEqual({ status: "said", text: `${FAKE_MARK}哦？这手有点意思。` });
      expect(parts.join("")).toBe(`${FAKE_MARK}哦？这手有点意思。`);
      expect(t.talkLeft()).toMatchObject({ ready: true, day: 99, dayMax: 100 });
      const h2 = t.talk({ kind: "moment", state: "", event: "", onText: (d) => void parts.push(d) });
      h2.cancel();
      expect(await h2.done).toEqual({ status: "cancelled" });
      const n = parts.length;
      await vi.advanceTimersByTimeAsync(5000);
      expect(parts).toHaveLength(n);
    } finally {
      vi.useRealTimers();
    }
  });

  it("接进单独运行的后台：开局叫模型、侧边栏先「在想」，只说一句（不先说台词）", async () => {
    const posts: any[] = [];
    const reacts: unknown[] = [];
    const sa = createStandalone({
      version: "0.0.0-test",
      toPage: (m) => void posts.push(m),
      mkdir: (p) => void vfs.mkdirSync(p, { recursive: true }),
      log: { info() {}, warn() {}, error() {} },
      defer: (fn) => fn(),
      talk: fakeTalk({ delay: 0, step: 0, rng: () => 0 }),
    });
    const react = sa.host.pet.react;
    (sa.host.pet as any).react = (r: any) => (reacts.push(r), react(r));
    activate(sa.host, { rng: () => 0, now: () => Date.UTC(2026, 10, 26, 12), spawn: null });
    sa.start();
    sa.fromPage({ type: "ready" });
    expect(posts.filter((p) => p.type === "left").at(-1)).toMatchObject({ available: true });
    sa.fromPage({ type: "game-start", game: "gomoku", level: "normal", mode: "play", herColor: "white", by: "page" });
    expect(posts.filter((p) => p.type === "her").map((p) => !!p.thinking)).toEqual([true]);
    // Windows 的计时器一拍约 15 毫秒：一句七八段，多等一会儿
    await vi.waitFor(() => expect(posts.some((p) => p.type === "her" && p.done)).toBe(true));
    const done = posts.filter((p) => p.type === "her" && p.done);
    expect(done).toHaveLength(1);
    expect(done[0]).toMatchObject({ kind: "opening", via: "model" });
    expect(done[0].text.startsWith(FAKE_MARK)).toBe(true);
    expect(reacts).toEqual([]);
  });
});
