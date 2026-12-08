import { describe, expect, it } from "vitest";
import { createClock, fmt, isRed, limitOf, limitSpec, moved, newState, redAt, sealView, shown, spend, tierLabel, tierNote, timeSeals } from "../web/timing.js";

const SEC = 1000;
const spec = { perMs: 20 * SEC };

describe("档位表", () => {
  it("五子棋每手 20 / 30 / 60 秒；围棋按路数、象棋一张", () => {
    expect(limitSpec("gomoku", "fast")).toEqual({ perMs: 20_000 });
    expect(limitSpec("gomoku", "mid")).toEqual({ perMs: 30_000 });
    expect(limitSpec("gomoku", "slow")).toEqual({ perMs: 60_000 });
    expect(limitSpec("go", "fast", 9)?.perMs).toBe(20_000);
    expect(limitSpec("go", "fast", 19)?.perMs).toBe(30_000);
    expect(limitSpec("xiangqi", "fast")?.perMs).toBe(40_000);
    expect(limitSpec("gomoku", "off")).toBeNull();
    expect(tierLabel("gomoku", "fast")).toBe("短香 20 秒");
    expect(tierLabel("gomoku", "slow")).toBe("长香 60 秒");
    expect(tierLabel("gomoku", "off")).toBe("不限时");
    expect(tierNote("gomoku", "mid")).toBe("你每一手点一炷香，30 秒燃尽，香尽判负。她不限时。");
    expect(tierNote("gomoku", "off")).toBe("");
  });

  it("limitOf：记过的照记（以前存的档名读成同名的每手档）；老存档的 blitz（细则里的快棋）三种棋都当「快」", () => {
    expect(limitOf({ limit: { gomoku: "slow" }, blitz: true }, "gomoku")).toBe("slow");
    expect(limitOf({ limit: { gomoku: "mid" } }, "gomoku")).toBe("mid");
    expect(limitOf({ blitz: true }, "gomoku")).toBe("fast");
    expect(limitOf({ blitz: true }, "go")).toBe("fast");
    expect(limitOf({ blitz: true }, "xiangqi")).toBe("fast");
    expect(limitOf({ limit: { go: "off" }, blitz: true }, "go")).toBe("off");
    expect(limitOf({ limit: { gomoku: "bogus" } }, "gomoku")).toBe("off");
    expect(limitOf({}, "gomoku")).toBe("off");
  });

  it("围棋按路数分档，象棋一行：快档和以前的快棋一样长", () => {
    expect(limitSpec("go", "fast", 9)?.perMs).toBe(20_000);
    expect(limitSpec("go", "fast", 13)?.perMs).toBe(30_000);
    expect(limitSpec("go", "slow", 19)?.perMs).toBe(90_000);
    expect(limitSpec("xiangqi", "fast")?.perMs).toBe(40_000);
    expect(limitSpec("xiangqi", "off")).toBeNull();
    expect(tierLabel("go", "mid", 19)).toBe("中香 60 秒");
    expect(tierNote("xiangqi", "slow")).toBe("你每一手点一炷香，120 秒燃尽，香尽判负。她不限时。");
  });
});

describe("每手限时", () => {
  it("一手从整长度倒数", () => {
    const r = spend(newState(spec), 4 * SEC);
    expect(r.out).toBe(false);
    expect(shown(r.st)).toBe(16 * SEC);
  });

  it("倒数到 0 就超时", () => {
    const st = newState(spec);
    expect(spend(st, 19_999).out).toBe(false);
    expect(spend(st, 20 * SEC).out).toBe(true);
    expect(shown(spend(st, 500 * SEC).st)).toBe(0);
  });

  it("走了一手下一手给满；本来就满的不换对象", () => {
    const st = spend(newState(spec), 15 * SEC).st;
    expect(shown(moved(st))).toBe(20 * SEC);
    const full = newState(spec);
    expect(moved(full)).toBe(full);
  });
});

describe("变朱的界线", () => {
  it("10 秒和每手长度三分之一里小的那个", () => {
    const s20 = newState(spec);
    expect(redAt(s20)).toBeCloseTo(6666.7, 0);
    expect(isRed(spend(s20, 13 * SEC).st)).toBe(false); // 剩 7 秒
    expect(isRed(spend(s20, 14 * SEC).st)).toBe(true); // 剩 6 秒
    expect(redAt(newState({ perMs: 15 * SEC }))).toBe(5 * SEC);
    expect(redAt(newState({ perMs: 30 * SEC }))).toBe(10 * SEC);
    expect(redAt(newState({ perMs: 60 * SEC }))).toBe(10 * SEC);
  });

  it("fmt：向上取整到秒", () => {
    expect(fmt(60_000)).toBe("1:00");
    expect(fmt(18_001)).toBe("0:19");
    expect(fmt(0)).toBe("0:00");
    expect(fmt(-5)).toBe("0:00");
  });

  it("sealView：轮到你亮、剩得少了变朱；轮到她淡着、不变朱", () => {
    const low = spend(newState(spec), 15 * SEC).st;
    expect(sealView(low, true)).toEqual({ text: "0:05", red: true, on: true });
    expect(sealView(low, false)).toEqual({ text: "0:05", red: false, on: false });
    expect(sealView(newState(spec), true)).toEqual({ text: "0:20", red: false, on: true });
  });
});

describe("钟（假时钟）", () => {
  function make(extra: Record<string, unknown> = {}) {
    let t = 0;
    let cb: (() => void) | null = null;
    const out: string[] = [];
    const clock = createClock({
      now: () => t,
      timers: { setInterval: ((f: () => void) => ((cb = f), 1)) as never, clearInterval: (() => (cb = null)) as never },
      onOut: () => out.push("out"),
      kind: "gomoku",
      ...extra,
    });
    const run = (ms: number) => {
      t += ms;
      cb?.();
    };
    return { clock, run, out };
  }

  it("限时的钟整局挂着：暂停不清，走表从停的地方接着；走了一手给满；超时叫 onOut", () => {
    const { clock, run, out } = make();
    clock.start({ perMs: 5 * SEC });
    expect(clock.persistent).toBe(true);
    run(2 * SEC);
    clock.pause();
    run(60 * SEC);
    expect(clock.left).toBe(3 * SEC);
    clock.moved();
    expect(clock.left).toBe(5 * SEC);
    clock.resume();
    run(5 * SEC);
    expect(out).toEqual(["out"]);
    expect(clock.left).toBe(0);
  });

  it("快棋（数字）不出印，stop 清掉", () => {
    const { clock } = make();
    clock.start(20 * SEC);
    expect(clock.persistent).toBe(false);
    expect(timeSeals.view).toBeNull();
    clock.stop();
    expect(clock.left).toBeNull();
  });

  it("盘边的印跟着钟：开表有、轮到她淡、停表清掉", () => {
    const { clock, run } = make();
    clock.start(limitSpec("gomoku", "fast")!);
    expect(timeSeals.view?.you).toEqual({ text: "0:20", red: false, on: true });
    // 盘边的香照 left / per 烧
    expect(timeSeals.view?.per).toBe(20 * SEC);
    expect(timeSeals.view?.left).toBe(20 * SEC);
    clock.turn(false);
    expect(timeSeals.view?.you.on).toBe(false);
    run(250);
    clock.stop();
    expect(timeSeals.view).toBeNull();
  });

  it("hold：摆回封着的局，剩的毫秒是这一手的，下一手照档位给满", () => {
    const { clock } = make({ limit: () => limitSpec("gomoku", "mid") });
    clock.hold(9 * SEC);
    expect(clock.persistent).toBe(true);
    expect(clock.left).toBe(9 * SEC);
    expect(clock.running).toBe(false);
    clock.moved();
    expect(clock.left).toBe(30 * SEC);
  });
});
