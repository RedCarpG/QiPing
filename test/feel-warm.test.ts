// 落子不卡（web/feel.js 的 warm、web/feel-hand.js 的 rehearse / rehearseSoon）：闲着时照真样子画在一张离屏画布上、
// 一个设备像素贴到效果层，让显卡先编好管线。管的是：离屏画布不裁剪、贴的时候裁剪到一个整像素、60 毫秒后只擦那一个像素、不排 rAF、不动棋盘（不 lift）、
// 正在播 / 动效「关」不画、每种棋 × 画法 × 动效只一次、画的姿势里有拿起、拍下去、压实、落定、悬停（象棋：选着、走着、放下）。
// 不用真时钟：rAF、时间、空闲回调都是假的。
import { afterEach, describe, expect, it, vi } from "vitest";
import { WARM_CLEAR, createFeel, FX_BLEED } from "../web/feel.js";
import { setMotionPref } from "../web/motion.js";
import { forgetWarm, rehearse, rehearseSoon, useFeel, warmLayers } from "../web/feel-hand.js";
import { HEIGHT } from "../web/feel-light.js";

/** 假的 canvas：记下每个调用（名字、参数、那时的变换）。 */
function fakeCanvas() {
  const log: [string, unknown[]][] = [];
  const g = new Proxy({} as Record<string, unknown>, {
    get: (t, k) => (k in t ? t[k as string] : (...a: unknown[]) => void log.push([String(k), a])),
    set: (t, k, v) => ((t[k as string] = v), true),
  });
  return { width: 0, height: 0, style: {} as Record<string, string>, getContext: () => g, log };
}
function setup(motion = "normal", dpr = 1.5) {
  setMotionPref(motion as "normal");
  let asked = 0;
  let next: (() => void) | null = null;
  const fx = fakeCanvas();
  const made: ReturnType<typeof fakeCanvas>[] = [];
  let timed: (() => void) | null = null;
  const feel = createFeel({
    fx,
    motion: () => motion,
    raf: (f: () => void) => ((next = f), ++asked),
    caf: () => {
      next = null;
    },
    later: (f: () => void, ms: number) => {
      expect(ms).toBe(WARM_CLEAR);
      timed = f;
      return 1;
    },
    now: () => 0,
    dpr: () => dpr,
    canvas: () => {
      const c = fakeCanvas();
      made.push(c);
      return c;
    },
  });
  feel.resize(400);
  useFeel(feel);
  forgetWarm();
  const drawn: { x: number; y: number; v: number; o: Record<string, unknown> }[] = [];
  const lifted: number[] = [];
  const A = {
    point: (i: number) => ({ x: (i % 9) * 40 + 20, y: Math.floor(i / 9) * 40 + 20, step: 40 }),
    draw: (_g: unknown, x: number, y: number, v: number, o: Record<string, unknown>) => void drawn.push({ x, y, v, o }),
    lift: (cells: number[]) => void lifted.push(...cells),
    cells: () => new Array(81).fill(0),
    size: 9,
    drops: [],
  };
  /** 过了 WARM_CLEAR 毫秒（预热的定时器到了）。 */
  const frame = () => {
    const f = timed;
    timed = null;
    f?.();
  };
  return { fx, feel, A, drawn, lifted, asked: () => asked, frame, made };
}

afterEach(() => {
  useFeel(null);
  warmLayers(() => []);
  setMotionPref("normal");
  forgetWarm();
});

describe("预热（web/feel.js warm）", () => {
  it("画在一张和效果层一样大的离屏画布上（不裁剪），再裁剪到一个整的设备像素里贴到效果层；60 毫秒后只擦那一个像素、放掉离屏画布；不排 rAF", () => {
    const { fx, feel, asked, frame, made } = setup("normal", 1.5);
    const inside = vi.fn();
    expect(feel.warm(101, 52, inside)).toBe(true);
    expect(made.length).toBe(1);
    const sc = made[0];
    expect(inside.mock.calls[0][0] === sc.getContext()).toBe(true);
    expect([sc.width, sc.height]).toEqual([fx.width, fx.height]);
    expect(sc.log.some(([n]) => n === "clip")).toBe(false);
    // 效果层四边多出 FX_BLEED：棋盘坐标挪进来再乘 dpr
    expect(sc.log.find(([n]) => n === "setTransform")![1]).toEqual([1.5, 0, 0, 1.5, FX_BLEED * 1.5, FX_BLEED * 1.5]);
    // 贴到效果层：先回到设备像素（单位变换），rect(⌊(101 + FX_BLEED) × 1.5⌋, ⌊(52 + FX_BLEED) × 1.5⌋, 1, 1) 裁剪，再贴
    const px = Math.floor((101 + FX_BLEED) * 1.5);
    const py = Math.floor((52 + FX_BLEED) * 1.5);
    expect(fx.log.find(([n]) => n === "rect")![1]).toEqual([px, py, 1, 1]);
    const names = fx.log.map(([n]) => n);
    expect(names.indexOf("clip")).toBeLessThan(names.indexOf("drawImage"));
    expect(fx.log.find(([n]) => n === "drawImage")![1][0]).toBe(sc);
    expect(fx.log.filter(([n]) => n === "clearRect").length).toBe(0);
    frame();
    // 擦的只是那一个像素（擦整张会把前面画的整个丢掉）
    expect(fx.log.filter(([n]) => n === "clearRect").map(([, a]) => a)).toEqual([[px, py, 1, 1]]);
    expect([sc.width, sc.height]).toEqual([0, 0]);
    expect(asked()).toBe(0);
    expect(feel.spinning()).toBe(false);
    expect(feel.ticks()).toBe(0);
    expect(feel.busy()).toBe(false);
  });
  it("擦之前效果起了：不擦（那一下每帧整张重画）", () => {
    const { fx, feel, frame } = setup();
    feel.warm(10, 10, () => {});
    feel.play({ dur: 500, frame() {} });
    const n = fx.log.filter(([nm, a]) => nm === "clearRect" && a[2] === 1).length;
    frame();
    expect(fx.log.filter(([nm, a]) => nm === "clearRect" && a[2] === 1).length).toBe(n);
  });
  it("正在播、动效「关」时不画", () => {
    const { feel } = setup();
    feel.play({ dur: 500, frame() {} });
    const inside = vi.fn();
    expect(feel.warm(10, 10, inside)).toBe(false);
    feel.finish();
    expect(feel.warm(10, 10, inside)).toBe(true);
    const off = setup("off");
    expect(off.feel.warm(10, 10, inside)).toBe(false);
    expect(inside).toHaveBeenCalledTimes(1);
  });
  it("有挂着的：擦完照旧重画挂着的", () => {
    const { feel, frame: step } = setup();
    const frame = vi.fn(() => true);
    feel.hold("k", { frame });
    const n = frame.mock.calls.length;
    feel.warm(10, 10, () => {});
    expect(frame.mock.calls.length).toBe(n);
    step();
    expect(frame.mock.calls.length).toBe(n + 1);
  });
});

describe("预热拿起和落下（web/feel-hand.js rehearse）", () => {
  it("五子棋：两种颜色，拿起、拍下去（压扁、接触影加深）、落定、悬停都画了；都画在那一点上；不动棋盘", () => {
    const { A, drawn, lifted } = setup();
    expect(rehearse(A, { kind: "gomoku", cell: 40, pieces: [1, 2], look: "lit" })).toBe(true);
    expect(lifted).toEqual([]);
    expect(new Set(drawn.map((d) => d.v))).toEqual(new Set([1, 2]));
    expect(drawn.every((d) => d.x === 180 && d.y === 180)).toBe(true);
    const hs = drawn.map((d) => d.o.h as number);
    expect(Math.max(...hs)).toBeGreaterThanOrEqual(HEIGHT.hover);
    expect(hs.some((h) => h === 0)).toBe(true);
    expect(drawn.some((d) => (d.o.squash as number) < 1)).toBe(true);
    expect(drawn.some((d) => (d.o.press as number) > 0)).toBe(true);
    expect(drawn.some((d) => d.o.alpha === 0.5)).toBe(true);
  });
  it("象棋：选着（1.8 呼吸）、走着、落下压扁、放下都画了，cell 带上（木纹跟着那一格）", () => {
    const { A, drawn } = setup();
    expect(rehearse(A, { kind: "xiangqi", cell: 0, to: 80, pieces: [5, 13], look: "2d" })).toBe(true);
    const hs = drawn.map((d) => d.o.h as number);
    expect(Math.max(...hs)).toBeGreaterThanOrEqual(HEIGHT.select);
    expect(hs.some((h) => h > HEIGHT.carry && h < HEIGHT.select)).toBe(true);
    expect(drawn.some((d) => (d.o.squash as number) < 1)).toBe(true);
    expect(drawn.every((d) => d.o.cell === 0 && d.x === 20 && d.y === 20)).toBe(true);
  });
  it("分两帧：先去掉斜（flat，非多重采样那一版），再原样（tilt）；每个姿势还有一份半透明的；每种棋 × 画法 × 动效只一次", () => {
    const { feel, A, drawn } = setup();
    const spec = { kind: "gomoku" as const, cell: 40, pieces: [1, 2], look: "lit" };
    expect(rehearse(A, spec)).toBe(true);
    const flat = drawn.splice(0);
    expect(flat.every((d) => !d.o.tilt)).toBe(true);
    expect(flat.some((d) => d.o.alpha === 0.6)).toBe(true);
    expect(rehearse(A, spec)).toBe(true);
    expect(drawn.some((d) => Array.isArray(d.o.tilt))).toBe(true);
    expect(drawn.length).toBe(flat.length);
    drawn.length = 0;
    expect(rehearse(A, spec)).toBe(false);
    expect(drawn.length).toBe(0);
    // 正在播：不画、也不算预热过
    feel.play({ dur: 500, frame() {} });
    expect(rehearse(A, { ...spec, look: "2d" })).toBe(false);
    feel.finish();
    expect(rehearse(A, { ...spec, look: "2d" })).toBe(true);
  });
  it("象棋只有选着时斜：两帧都画；没有斜着的姿势时第二帧不画", () => {
    const { A, drawn } = setup("less");
    // 「少」：选着不呼吸、不斜，落子不斜
    expect(rehearse(A, { kind: "xiangqi", cell: 0, to: 80, pieces: [5], look: "2d" })).toBe(true);
    const n = drawn.length;
    expect(rehearse(A, { kind: "xiangqi", cell: 0, to: 80, pieces: [5], look: "2d" })).toBe(false);
    expect(drawn.length).toBe(n);
  });
  it("「关」、没有效果层：不画", () => {
    const off = setup("off");
    expect(rehearse(off.A, { kind: "gomoku", cell: 40, pieces: [1], look: "2d" })).toBe(false);
    useFeel(null);
    setMotionPref("normal");
    expect(rehearse(off.A, { kind: "gomoku", cell: 40, pieces: [1], look: "2d" })).toBe(false);
    expect(off.drawn).toEqual([]);
  });
  it("rehearseSoon：等空闲再画；正在播就下次空闲再试；画过就不再排", () => {
    const idle: (() => void)[] = [];
    vi.stubGlobal("requestIdleCallback", (f: () => void) => idle.push(f));
    try {
      const { feel, A, drawn } = setup();
      const spec = () => ({ kind: "gomoku" as const, cell: 40, pieces: [1, 2], look: "lit" });
      const animate = vi.fn();
      // 藏着的（没有框）不放
      const hidden = { animate: vi.fn(), getClientRects: () => [] };
      warmLayers(() => [{ animate, getClientRects: () => [{}] }, hidden, null]);
      rehearseSoon(A, spec);
      rehearseSoon(A, spec); // 排着的不再排
      expect(idle.length).toBe(1);
      expect(drawn.length).toBe(0);
      feel.play({ dur: 500, frame() {} });
      idle.shift()!();
      expect(drawn.length).toBe(0);
      expect(idle.length).toBe(1); // 下次再试
      feel.finish();
      idle.shift()!();
      const flat = drawn.length;
      expect(flat).toBeGreaterThan(0);
      // 隔一帧（这里没有 rAF：直接下一次空闲）画第二帧（原样）
      expect(idle.length).toBe(1);
      idle.shift()!();
      expect(drawn.length).toBe(2 * flat);
      // 下一次空闲预热烟（这里没有 document：烟用不着编，当它好了）
      expect(idle.length).toBe(1);
      const n = drawn.length;
      idle.shift()!();
      expect(drawn.length).toBe(n);
      // 再下一次：登记的图层放一段看不出来的不透明度动画，然后就停
      expect(idle.length).toBe(1);
      expect(animate).not.toHaveBeenCalled();
      idle.shift()!();
      expect(animate).toHaveBeenCalledTimes(1);
      expect(animate.mock.calls[0][0]).toEqual([{ opacity: 1 }, { opacity: 0.98 }, { opacity: 1 }]);
      expect(hidden.animate).not.toHaveBeenCalled();
      expect(idle.length).toBe(0);
      rehearseSoon(A, spec);
      expect(idle.length).toBe(0); // 画过了
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("效果层转着时的帧间隔（web/feel.js gaps，调试页「看数」）", () => {
  it("只记转着时超过 50 毫秒的间隔；停着时不记、不排 rAF", () => {
    let t = 0;
    let next: (() => void) | null = null;
    let asked = 0;
    const fx = fakeCanvas();
    const feel = createFeel({
      fx,
      motion: () => "normal",
      raf: (f: () => void) => ((next = f), ++asked),
      caf: () => {},
      now: () => t,
      dpr: () => 1,
    });
    feel.resize(400);
    const step = (ms: number) => {
      t += ms;
      const f = next;
      next = null;
      f?.();
    };
    feel.play({ dur: 400, frame() {} });
    step(16);
    step(16);
    step(240); // 显卡那边卡了一下
    step(16);
    expect(feel.gaps().map((g) => g.ms)).toEqual([240]);
    for (let i = 0; i < 20 && next; i++) step(16);
    expect(feel.spinning()).toBe(false);
    // 停了很久再起：不把停着的那段当成一帧
    t += 5000;
    const n = asked;
    feel.play({ dur: 100, frame() {} });
    step(16);
    expect(asked).toBeGreaterThan(n);
    expect(feel.gaps().map((g) => g.ms)).toEqual([240]);
  });
});
