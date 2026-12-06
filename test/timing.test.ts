import { describe, expect, it } from "vitest";
import { createClock, fmt, isRed, limitOf, limitSpec, moved, newState, redAt, sealView, shown, spend, tierLabel, timeSeals } from "../web/timing.js";

const SEC = 1000;
const spec = { mainMs: 10 * SEC, byoN: 3, byoMs: 20 * SEC };

describe("档位表", () => {
  it("五子棋三档、围棋按路数、象棋一张", () => {
    expect(limitSpec("gomoku", "mid")).toEqual({ mainMs: 600_000, byoN: 3, byoMs: 10_000 });
    expect(limitSpec("go", "fast", 9)?.mainMs).toBe(300_000);
    expect(limitSpec("go", "slow", 13)).toEqual({ mainMs: 2_700_000, byoN: 3, byoMs: 20_000 });
    expect(limitSpec("go", "mid", 19)?.byoMs).toBe(30_000);
    expect(limitSpec("xiangqi", "slow")?.mainMs).toBe(1_800_000);
    expect(limitSpec("gomoku", "off")).toBeNull();
    expect(tierLabel("gomoku", "fast")).toBe("快 3 分");
    expect(tierLabel("gomoku", "off")).toBe("不限时");
  });

  it("limitOf：记过的照记；老存档五子棋的 blitz 当「快」", () => {
    expect(limitOf({ limit: { gomoku: "slow" }, blitz: true }, "gomoku")).toBe("slow");
    expect(limitOf({ blitz: true }, "gomoku")).toBe("fast");
    expect(limitOf({ blitz: true }, "go")).toBe("off");
    expect(limitOf({ limit: { gomoku: "bogus" } }, "gomoku")).toBe("off");
    expect(limitOf({}, "gomoku")).toBe("off");
  });
});

describe("总时间 + 读秒", () => {
  it("总时间里只扣总时间", () => {
    const r = spend(newState(spec), 4 * SEC);
    expect(r.out).toBe(false);
    expect(shown(r.st)).toBe(6 * SEC);
    expect(r.st.byo).toBe(false);
  });

  it("总时间用完进读秒：多出来的算进第一手读秒、次数不减", () => {
    const r = spend(newState(spec), 13 * SEC);
    expect(r.st.byo).toBe(true);
    expect(r.st.byoLeft).toBe(3);
    expect(shown(r.st)).toBe(17 * SEC);
  });

  it("读秒里超了一个长度用掉一次，再给整长度", () => {
    let st = spend(newState(spec), 10 * SEC).st;
    const r = spend(st, 25 * SEC);
    expect(r.out).toBe(false);
    expect(r.st.byoLeft).toBe(2);
    expect(shown(r.st)).toBe(15 * SEC);
  });

  it("落子后读秒这一手重新给满，不动次数；总时间阶段不变", () => {
    const inMain = spend(newState(spec), 3 * SEC).st;
    expect(moved(inMain)).toBe(inMain);
    const byo = spend(newState(spec), 10 * SEC + 5 * SEC).st;
    expect(shown(byo)).toBe(15 * SEC);
    const m = moved(byo);
    expect(shown(m)).toBe(20 * SEC);
    expect(m.byoLeft).toBe(3);
  });

  it("三次用光再超就超时", () => {
    const st = spend(newState(spec), 10 * SEC).st;
    // 一个长度 + 三次再给的整长度 = 80 秒内都还活着
    expect(spend(st, 79 * SEC).out).toBe(false);
    expect(spend(st, 80 * SEC).out).toBe(true);
    expect(spend(st, 500 * SEC).out).toBe(true);
  });

  it("总时间 0 就直接在读秒里；没有读秒的钟总时间用完就超时", () => {
    expect(newState({ mainMs: 0, byoN: 1, byoMs: 20 * SEC }).byo).toBe(true);
    expect(spend(newState({ mainMs: 5 * SEC, byoN: 0, byoMs: 0 }), 5 * SEC).out).toBe(true);
  });
});

describe("变朱的界线", () => {
  it("总时间阶段剩 10 秒；读秒阶段是 10 秒和每手长度三分之一里小的", () => {
    const main = newState(spec);
    expect(redAt(main)).toBe(10 * SEC);
    expect(isRed(spend(main, 1 * SEC).st)).toBe(true); // 剩 9 秒
    expect(isRed(spend(newState({ ...spec, mainMs: 60 * SEC }), 40 * SEC).st)).toBe(false); // 剩 20 秒
    const byo20 = spend(main, 10 * SEC).st;
    expect(redAt(byo20)).toBeCloseTo(6666.7, 0);
    expect(isRed(spend(byo20, 13 * SEC).st)).toBe(false); // 剩 7 秒
    expect(isRed(spend(byo20, 14 * SEC).st)).toBe(true); // 剩 6 秒
    const byo15 = newState({ mainMs: 0, byoN: 1, byoMs: 15 * SEC });
    expect(redAt(byo15)).toBe(5 * SEC);
    const byo60 = newState({ mainMs: 0, byoN: 1, byoMs: 60 * SEC });
    expect(redAt(byo60)).toBe(10 * SEC);
  });

  it("fmt：向上取整到秒", () => {
    expect(fmt(12 * 60_000 + 40_000)).toBe("12:40");
    expect(fmt(18_001)).toBe("0:19");
    expect(fmt(0)).toBe("0:00");
    expect(fmt(-5)).toBe("0:00");
  });

  it("sealView：你的印有数、她的印停在总时间", () => {
    const v = sealView(newState(spec), spec, true);
    expect(v.you).toEqual({ text: "0:10", red: true, dots: 3, on: true });
    expect(v.her).toMatchObject({ text: "0:10", red: false, on: false });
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

  it("整局一个钟：暂停不清，走表从停的地方接着；超时叫 onOut", () => {
    const { clock, run, out } = make();
    clock.start({ mainMs: 5 * SEC, byoN: 0, byoMs: 0 });
    expect(clock.persistent).toBe(true);
    run(2 * SEC);
    clock.pause();
    run(60 * SEC);
    expect(clock.left).toBe(3 * SEC);
    clock.resume();
    run(3 * SEC);
    expect(out).toEqual(["out"]);
    expect(clock.left).toBe(0);
  });

  it("每手限时（数字）不是整局一个钟，stop 清掉", () => {
    const { clock } = make();
    clock.start(20 * SEC);
    expect(clock.persistent).toBe(false);
    clock.stop();
    expect(clock.left).toBeNull();
  });

  it("盘边的印跟着钟：开表有、轮到谁亮、停表清掉", () => {
    const { clock, run } = make();
    clock.start(limitSpec("gomoku", "fast")!);
    expect(timeSeals.view?.you.text).toBe("3:00");
    expect(timeSeals.view?.you.on).toBe(true);
    clock.turn(false);
    expect(timeSeals.view?.her.on).toBe(true);
    run(250);
    clock.stop();
    expect(timeSeals.view).toBeNull();
  });

  it("hold：摆回封着的局，剩的毫秒当总时间、读秒回满", () => {
    const { clock } = make({ limit: () => limitSpec("gomoku", "mid") });
    clock.hold(90 * SEC);
    expect(clock.persistent).toBe(true);
    expect(clock.left).toBe(90 * SEC);
    expect(clock.running).toBe(false);
  });
});
