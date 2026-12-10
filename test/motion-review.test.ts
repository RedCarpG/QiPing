// 复盘一步步走（web/feel-hand.js 的 stepStones、stepPiece）和换一道时没有罐的子（sweepStones、layStones）：
// 往后一手新的那颗淡入、0.94 倍到 1，0.16 秒落定；往回那颗 0.12 秒淡掉；象棋子 0.14 秒滑过去，吃掉的淡掉 / 淡回来；
// 「少」只淡、0.1 秒；「关」不播。没有罐的那一色原地淡，收子、摆子各 0.2 秒。不用真时钟：rAF、时间都是假的。
import { afterEach, describe, expect, it } from "vitest";
import { createFeel } from "../web/feel.js";
import { setMotionPref } from "../web/motion.js";
import { STEP, layStones, stepPiece, stepStones, sweepStones, useBowls, useFeel } from "../web/feel-hand.js";

function fakeCanvas() {
  const g = new Proxy({} as Record<string, unknown>, {
    get: (t, k) => (k in t ? t[k as string] : () => undefined),
    set: (t, k, v) => ((t[k as string] = v), true),
  });
  return { width: 0, height: 0, style: {} as Record<string, string>, getContext: () => g, getBoundingClientRect: () => ({ left: -64, top: -64 }) };
}
function fakeLoop() {
  let t = 0;
  let next: (() => void) | null = null;
  return {
    now: () => t,
    raf: (f: () => void) => ((next = f), 1),
    caf: () => {
      next = null;
    },
    step(ms: number) {
      t += ms;
      const f = next;
      next = null;
      f?.();
    },
    pending: () => next !== null,
  };
}
/** 效果层（带飞行层）+ 一块假棋盘：记下每一帧画了什么、哪些格子拿着。 */
function setup(motion: "normal" | "less" | "off" = "normal") {
  setMotionPref(motion);
  const loop = fakeLoop();
  const feel = createFeel({ fx: fakeCanvas(), fly: fakeCanvas(), motion: () => motion, raf: loop.raf, caf: loop.caf, now: loop.now, dpr: () => 1 } as never);
  feel.resize(400);
  useFeel(feel);
  const lifted = new Map<number, number>();
  let drawn: { x: number; y: number; v: number; o: Record<string, unknown> }[] = [];
  const A = {
    point: (i: number) => ({ x: (i % 9) * 40 + 20, y: Math.floor(i / 9) * 40 + 20, step: 40 }),
    draw: (_g: unknown, x: number, y: number, v: number, o: Record<string, unknown>) => void drawn.push({ x, y, v, o }),
    lift(list: number[], on: boolean) {
      for (const i of list) {
        const k = (lifted.get(i) ?? 0) + (on ? 1 : -1);
        if (k > 0) lifted.set(i, k);
        else lifted.delete(i);
      }
    },
    cells: () => [],
    size: 9,
    drops: [] as { end(): void }[],
  };
  /** 走 ms 毫秒，回这一帧画的。 */
  const frame = (ms: number) => {
    drawn = [];
    loop.step(ms);
    return drawn;
  };
  return { loop, feel, A, lifted, frame };
}
const at = (i: number) => ({ x: (i % 9) * 40 + 20, y: Math.floor(i / 9) * 40 + 20 });

afterEach(() => {
  useFeel(null);
  useBowls(null);
  setMotionPref(null);
  delete (globalThis as { window?: unknown }).window;
});

describe("复盘往后、往回一手（五子棋、围棋）", () => {
  it("往后：新的那颗拿到效果层上，淡入、0.94 倍到 1，不抬高；0.16 秒放回棋盘", () => {
    const { feel, A, lifted, frame } = setup();
    const h = stepStones(A, { come: [{ cell: 40, v: 1 }] });
    expect(h).not.toBeNull();
    expect([...lifted.keys()]).toEqual([40]);
    expect(feel.remaining()).toBe(STEP.in);
    const first = frame(16)[0];
    expect(first).toMatchObject({ ...at(40), v: 1 });
    expect(first.o.h).toBe(0);
    expect(first.o.alpha as number).toBeGreaterThan(0);
    expect(first.o.alpha as number).toBeLessThan(0.5);
    expect(first.o.scale as number).toBeGreaterThanOrEqual(STEP.scale);
    expect(first.o.scale as number).toBeLessThan(1);
    let last = first;
    for (let t = 16; t < STEP.in; t += 16) {
      const d = frame(16);
      if (d.length) last = d[0];
    }
    expect(last.o.alpha as number).toBeGreaterThan(0.95);
    frame(40);
    expect(feel.busy()).toBe(false);
    expect(lifted.size).toBe(0);
  });

  it("往回：那颗原地淡掉（0.12 秒），不拿棋盘上的子；被提的子回来的照往后那样落定", () => {
    const { feel, A, lifted, frame } = setup();
    stepStones(A, { gone: [{ cell: 10, v: 2 }], come: [{ cell: 11, v: 1 }] });
    expect([...lifted.keys()]).toEqual([11]);
    const d = frame(60);
    const gone = d.find((x) => x.x === at(10).x && x.y === at(10).y)!;
    expect(gone.o.alpha as number).toBeGreaterThan(0);
    expect(gone.o.alpha as number).toBeLessThan(0.3);
    const late = frame(STEP.out - 50);
    expect(late.some((x) => x.x === at(10).x && x.y === at(10).y)).toBe(false);
    frame(100);
    expect(feel.busy()).toBe(false);
    expect(lifted.size).toBe(0);
  });

  it("又走了一手：上一下 end() 直接到最后、放回棋盘，不排队", () => {
    const { feel, A, lifted, frame } = setup();
    const a = stepStones(A, { come: [{ cell: 1, v: 1 }] })!;
    frame(40);
    a.end();
    expect(lifted.has(1)).toBe(false);
    stepStones(A, { come: [{ cell: 2, v: 2 }] });
    expect([...lifted.keys()]).toEqual([2]);
    expect(feel.remaining()).toBe(STEP.in);
  });

  it("「少」：只淡、不缩，0.1 秒；「关」不播、不拿子", () => {
    const less = setup("less");
    stepStones(less.A, { come: [{ cell: 3, v: 1 }], gone: [{ cell: 4, v: 2 }] });
    expect(less.feel.remaining()).toBe(STEP.less);
    const d = less.frame(30);
    expect(d.every((x) => (x.o.scale ?? 1) === 1)).toBe(true);
    less.frame(80);
    expect(less.feel.busy()).toBe(false);
    useFeel(null);
    const off = setup("off");
    expect(stepStones(off.A, { come: [{ cell: 3, v: 1 }] })).toBeNull();
    expect(off.lifted.size).toBe(0);
    expect(off.feel.busy()).toBe(false);
  });
});

describe("复盘往后、往回一步（象棋）", () => {
  it("往后吃子：子贴着盘面从起点滑到落点（0.14 秒），落点上被吃的那颗淡掉；只拿落点", () => {
    const { feel, A, lifted, frame } = setup();
    stepPiece(A, { from: 0, to: 4, piece: 9, cap: 5 });
    expect([...lifted.keys()]).toEqual([4]);
    expect(feel.remaining()).toBe(STEP.slide);
    const d = frame(30);
    const cap = d.find((x) => x.v === 5)!;
    const mover = d.find((x) => x.v === 9)!;
    expect(cap).toMatchObject(at(4));
    expect(cap.o.alpha as number).toBeLessThan(1);
    expect(mover.o.h).toBe(0);
    expect(mover.x).toBeGreaterThan(at(0).x);
    expect(mover.x).toBeLessThan(at(4).x);
    expect(mover.y).toBe(at(0).y);
    frame(STEP.slide);
    expect(feel.busy()).toBe(false);
    expect(lifted.size).toBe(0);
  });

  it("往回：子从落点滑回起点，被吃的那颗在落点淡回来；拿着起点和落点", () => {
    const { A, lifted, frame } = setup();
    stepPiece(A, { from: 0, to: 4, piece: 9, cap: 5, back: true });
    expect([...lifted.keys()].sort()).toEqual([0, 4]);
    const d = frame(STEP.slide - 10);
    const cap = d.find((x) => x.v === 5)!;
    const mover = d.find((x) => x.v === 9)!;
    expect(cap.o.alpha as number).toBeGreaterThan(0.9);
    expect(mover.x).toBeLessThan(at(1).x);
  });

  it("「少」：不滑，起点淡掉、终点淡出来（0.1 秒）；「关」不播", () => {
    const less = setup("less");
    stepPiece(less.A, { from: 0, to: 4, piece: 9 });
    expect(less.feel.remaining()).toBe(STEP.less);
    const d = less.frame(50);
    expect(d.map((x) => x.x).sort((a, b) => a - b)).toEqual([at(0).x, at(4).x]);
    useFeel(null);
    const off = setup("off");
    expect(stepPiece(off.A, { from: 0, to: 4, piece: 9 })).toBeNull();
    expect(off.lifted.size).toBe(0);
  });
});

describe("换一道：没有罐的子原地淡（摆件放不下罐）", () => {
  const win = () => ((globalThis as { window?: unknown }).window = { innerWidth: 800, innerHeight: 600, devicePixelRatio: 1 });

  it("一只罐都没有：收子 0.2 秒淡掉，摆子等收完再 0.2 秒淡出来，合计不过 0.4 秒", () => {
    win();
    const { feel, A, lifted, frame } = setup();
    useBowls(null);
    const old = new Array(81).fill(0);
    old[10] = 1;
    old[20] = 2;
    expect(sweepStones(A, { cells: old })).toBe(true);
    const fresh = new Array(81).fill(0);
    fresh[30] = 2;
    expect(layStones(A, { cells: fresh })).toBe(true);
    expect([...lifted.keys()]).toEqual([30]);
    expect(feel.remaining()).toBeLessThanOrEqual(400);
    const mid = frame(100);
    expect(mid.filter((x) => x.v === 1 || x.v === 2).length).toBeGreaterThan(0);
    for (let t = 100; t < 400; t += 50) frame(50);
    frame(50);
    expect(feel.busy()).toBe(false);
    expect(lifted.size).toBe(0);
  });

  it("有你的罐、没她的罐：她的子收的时候原地淡掉，不是一下没了；摆的时候原地淡出来", () => {
    win();
    const { A, lifted, frame } = setup();
    useBowls({ you: { x: 700, y: 500, r: 40, color: 1 } as never, her: null });
    const old = new Array(81).fill(0);
    old[10] = 1;
    old[20] = 2;
    sweepStones(A, { cells: old });
    // 她的子（白）：前几帧还在原处、越来越淡
    const a = frame(40).find((x) => x.v === 2)!;
    const b = frame(80).find((x) => x.v === 2)!;
    expect(a).toBeTruthy();
    expect(b).toBeTruthy();
    expect(b.o.alpha as number).toBeLessThan(a.o.alpha as number);
    for (let t = 0; t < 1200; t += 50) frame(50);
    const fresh = new Array(81).fill(0);
    fresh[30] = 2;
    layStones(A, { cells: fresh });
    expect(lifted.has(30)).toBe(true);
    const c = frame(80).find((x) => x.v === 2)!;
    expect(c.o.alpha as number).toBeGreaterThan(0);
    expect(c.o.alpha as number).toBeLessThan(1);
    for (let t = 0; t < 1500; t += 50) frame(50);
    expect(lifted.size).toBe(0);
  });
});
