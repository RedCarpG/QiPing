// 手感基础（「E1」，web/feel.js、web/feel-physics.js、web/feel-light.js、web/motion.js）：
// 没效果时 rAF 0 次；隐藏 / 点一下 / Esc 跳到最后；物理同一个 t 两次一样；一颤只动棋盘层、≤ 3 像素；
// 「少」不震、「关」直接到；动效设置的存取、默认跟系统。不用真时钟：rAF、时间都是假的，一帧一帧手动推。
import { writeFileSync } from "node:fs";
import { tmpDir } from "./tmp-dir.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PHYS, TREMBLE_MAX, follow, simulate, springKick, springStep, tremble } from "../web/feel-physics.js";
import { LIGHT, clearOf, liftScale, shadowOf } from "../web/feel-light.js";
import { SLOW_FIRST, bindFinish, createFeel, type Effect } from "../web/feel.js";

/** 假的 canvas：2d 上下文什么都不画，只记清了几次。 */
function fakeCanvas() {
  const calls = { clear: 0 };
  const g = new Proxy({} as Record<string, unknown>, {
    get: (t, k) => (k === "clearRect" ? () => calls.clear++ : k in t ? t[k as string] : () => undefined),
    set: (t, k, v) => ((t[k as string] = v), true),
  });
  return { width: 0, height: 0, style: {} as Record<string, string>, getContext: () => g, calls };
}

/** 假的 rAF 和时钟：step(ms) 推时间、跑一帧。 */
function fakeLoop() {
  let t = 0;
  let next: (() => void) | null = null;
  let asked = 0;
  return {
    now: () => t,
    raf: (f: () => void) => {
      asked++;
      next = f;
      return asked;
    },
    caf: () => {
      next = null;
    },
    step(ms: number) {
      t += ms;
      const f = next;
      next = null;
      f?.();
    },
    /** 时间往前走、不跑帧（当场那一帧画得久）。 */
    wait(ms: number) {
      t += ms;
    },
    asked: () => asked,
    pending: () => next !== null,
  };
}

function setup(motion = "normal") {
  const loop = fakeLoop();
  const fx = fakeCanvas();
  const big = fakeCanvas();
  const board = { style: {} as Record<string, string> };
  const feel = createFeel({ fx, big, shake: [board, fx], motion: () => motion, raf: loop.raf, caf: loop.caf, now: loop.now, dpr: () => 1 });
  feel.resize(400);
  return { loop, fx, big, board, feel };
}

const px = (v: string | undefined) => (v ? v.split(" ").map((s) => Math.abs(parseFloat(s))) : [0, 0]);

describe("效果层（web/feel.js）", () => {
  it("没效果时 rAF 0 次", () => {
    const { loop, feel } = setup();
    loop.step(16);
    loop.step(1000);
    expect(loop.asked()).toBe(0);
    expect(feel.spinning()).toBe(false);
    expect(feel.ticks()).toBe(0);
    expect(feel.finish()).toBe(false);
  });

  it("有效果才转，播完就停（再过 1 秒还是那么多帧）", () => {
    const { loop, feel } = setup();
    const seen: number[] = [];
    const done = vi.fn();
    feel.play({ dur: 100, frame: (_c, t) => seen.push(t), done });
    expect(feel.spinning()).toBe(true);
    for (let i = 0; i < 10 && loop.pending(); i++) loop.step(16);
    expect(seen.at(-1)).toBe(100);
    expect(done).toHaveBeenCalledTimes(1);
    expect(feel.spinning()).toBe(false);
    const n = loop.asked();
    loop.step(1000);
    expect(loop.asked()).toBe(n);
  });

  it("几下一起播共用一个 rAF", () => {
    const { loop, feel } = setup();
    feel.play({ dur: 50, frame: () => {} });
    feel.play({ dur: 50, frame: () => {} });
    expect(loop.asked()).toBe(1);
  });

  it("当场那一帧画得久（现做一批小图）：刚起的这几下从画完算起，下一帧从头接着播，不跳过开头", () => {
    const { loop, feel } = setup();
    const seen: number[] = [];
    const dust: number[] = [];
    let first = true;
    // 同一段脚本里先起一下（木粉），再起一下当场那一帧画了 200 毫秒的（将军把二三十颗子拿到效果层上）
    feel.play({ dur: 600, tail: true, frame: (_c, t) => dust.push(t) });
    feel.play({
      dur: 600,
      lead: true,
      frame: (_c, t) => {
        seen.push(t);
        if (first) {
          first = false;
          loop.wait(200);
        }
      },
    });
    loop.step(16);
    expect(seen.slice(0, 2)).toEqual([0, 16]);
    expect(dust.at(-1)).toBe(16);
    expect(feel.remaining("lead")).toBe(600 - 16);
  });

  it("当场那一帧不慢（≤ SLOW_FIRST）：照常从起的那一刻算", () => {
    const { loop, feel } = setup();
    const seen: number[] = [];
    let first = true;
    feel.play({
      dur: 600,
      frame: (_c, t) => {
        seen.push(t);
        if (first) {
          first = false;
          loop.wait(SLOW_FIRST);
        }
      },
    });
    loop.step(16);
    expect(seen).toEqual([0, SLOW_FIRST + 16]);
  });

  it("anchor：起了以后同一段脚本里还有重活、头一个 rAF 来得晚时，从露面那一帧算起（只当走了一帧）；不标的照真时间", () => {
    const { loop, feel } = setup();
    const a: number[] = [];
    const b: number[] = [];
    feel.play({ dur: 1500, anchor: true, frame: (_c, t) => void a.push(t) });
    feel.play({ dur: 1500, frame: (_c, t) => void b.push(t) });
    // play 返回以后棋盘重画、光照层算光又卡了 300 毫秒，头一个 rAF 才来
    loop.wait(284);
    loop.step(16);
    expect(a).toEqual([0, 0, 16]);
    expect(b.at(-1)).toBe(300);
    loop.step(16);
    expect(a.at(-1)).toBe(32);
    expect(feel.remaining("lead")).toBe(0);
    // 来得不晚（≤ SLOW_FIRST + 一帧）：照常
    const { loop: l2, feel: f2 } = setup();
    const c: number[] = [];
    f2.play({ dur: 600, anchor: true, frame: (_c, t) => void c.push(t) });
    l2.wait(30);
    l2.step(16);
    expect(c).toEqual([0, 46]);
  });

  it("onStart：刚起的这一下露面（头一个 rAF、对过时）才做，lag 是那时已经走了多久；没有在播的、「关」当场做", () => {
    const { loop, feel } = setup();
    const lags: number[] = [];
    feel.play({ dur: 1500, anchor: true, frame: () => {} });
    feel.onStart((lag) => lags.push(lag));
    expect(lags).toEqual([]);
    loop.wait(284);
    loop.step(16);
    expect(lags).toEqual([16]);
    // 不标 anchor 的：lag 照真时间（排声音时从命中里减掉，和画面对得上）
    feel.play({ dur: 400, frame: () => {} });
    feel.onStart((lag) => lags.push(lag));
    loop.step(40);
    expect(lags).toEqual([16, 40]);
    // 起了还没露面就被跳过（点一下、Esc）：先做（声音照常排上，再由 onFinish 跳过）
    feel.play({ dur: 400, frame: () => {} });
    feel.onStart((lag) => lags.push(lag));
    feel.finish();
    expect(lags).toEqual([16, 40, 0]);
    const off = setup("off");
    off.feel.play({ dur: 400, frame: () => {} });
    off.feel.onStart((lag) => lags.push(lag));
    expect(lags.at(-1)).toBe(0);
    expect(off.loop.asked()).toBe(0);
  });

  it("finish()：跳到最后一帧、叫 done、停掉", () => {
    const { loop, feel } = setup();
    const seen: number[] = [];
    const done = vi.fn();
    feel.play({ dur: 400, frame: (_c, t) => seen.push(t), done });
    loop.step(16);
    expect(feel.finish()).toBe(true);
    expect(seen.at(-1)).toBe(400);
    expect(done).toHaveBeenCalledTimes(1);
    expect(feel.busy()).toBe(false);
    expect(loop.pending()).toBe(false);
  });

  it("「关」：直接到最后，不转 rAF", () => {
    const { loop, feel } = setup("off");
    const seen: number[] = [];
    const done = vi.fn();
    feel.play({ dur: 400, frame: (c, t) => (seen.push(t), expect(c.motion).toBe("off")), done });
    expect(seen).toEqual([400]);
    expect(done).toHaveBeenCalledTimes(1);
    expect(loop.asked()).toBe(0);
  });

  it("一颤只动棋盘层（棋盘、效果 canvas），≤ 3 像素；大字层不动；停了复原", () => {
    const { loop, feel, board, fx, big } = setup();
    let most = 0;
    const e: Effect = { dur: 300, frame: (c) => c.tremble(0, 10, 220) };
    feel.play(e);
    for (let i = 0; i < 30 && loop.pending(); i++) {
      loop.step(10);
      for (const v of [...px(board.style.translate), ...px(fx.style.translate)]) most = Math.max(most, v);
      expect(big.style.translate).toBeUndefined();
    }
    expect(most).toBeGreaterThan(0.5);
    expect(most).toBeLessThanOrEqual(3);
    expect(board.style.translate).toBe("");
    expect(fx.style.translate).toBe("");
  });

  it("「少」：不震（效果照播，c.motion 是 less）", () => {
    const { loop, feel, board } = setup("less");
    const motions: string[] = [];
    feel.play({ dur: 200, frame: (c) => (motions.push(c.motion), c.tremble(0, 3)) });
    for (let i = 0; i < 20 && loop.pending(); i++) {
      loop.step(10);
      expect(board.style.translate ?? "").toBe("");
    }
    expect(new Set(motions)).toEqual(new Set(["less"]));
  });

  it("大字层：化开只改 CSS，这一下完了清掉、样式复原", () => {
    const { loop, feel, big } = setup();
    feel.play({
      dur: 100,
      frame: (c, t) => {
        c.big!.g.fillRect(0, 0, 10, 10);
        c.big!.style({ opacity: 1 - t / 100, filter: `blur(${t / 50}px)` });
      },
    });
    loop.step(50);
    expect(big.style.opacity).toBe("0.5");
    expect(big.style.filter).toBe("blur(1px)");
    loop.step(60);
    expect(big.style.opacity).toBe("");
    expect(big.style.filter).toBe("");
    expect(big.calls.clear).toBeGreaterThan(0);
  });
  it("remaining()：正在播的还要多久（终局大字等最后一手落定用）", () => {
    const { loop, feel } = setup();
    expect(feel.remaining()).toBe(0);
    feel.play({ dur: 900, frame: () => {} });
    loop.step(300);
    expect(feel.remaining()).toBe(600);
    feel.finish();
    expect(feel.remaining()).toBe(0);
  });
  it("「关」时 still：画一次静态的样子、不转 rAF，停够了撤掉再 done；finish() 提前撤", () => {
    vi.useFakeTimers();
    try {
      for (const early of [false, true]) {
        const { loop, feel, big } = setup("off");
        let drawn = 0;
        let done = 0;
        const clears = big.calls.clear;
        feel.play({ dur: 1500, still: 1200, frame: () => {}, stillFrame: () => void drawn++, done: () => void done++ });
        expect(drawn).toBe(1);
        expect(feel.busy()).toBe(true);
        expect(feel.spinning()).toBe(false);
        expect(loop.asked()).toBe(0);
        if (early) expect(feel.finish()).toBe(true);
        else {
          vi.advanceTimersByTime(1100);
          expect(done).toBe(0);
          vi.advanceTimersByTime(200);
        }
        expect(done).toBe(1);
        expect(feel.busy()).toBe(false);
        expect(big.calls.clear).toBeGreaterThan(clears);
      }
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("什么时候跳到最后（bindFinish）", () => {
  function fakeDoc() {
    const on: Record<string, ((e: unknown) => void)[]> = {};
    return {
      hidden: false,
      addEventListener: (k: string, f: (e: unknown) => void) => (on[k] ??= []).push(f),
      removeEventListener: () => {},
      fire: (k: string, e: unknown = {}) => on[k]?.forEach((f) => f(e)),
    };
  }
  const el = (sel: string | null) => ({ closest: (s: string) => (sel && s.includes(sel) ? {} : null) });

  it("窗口藏起来、点棋盘、点按钮时跳；点别处不跳", () => {
    const doc = fakeDoc();
    const board = { contains: (t: unknown) => t === boardChild };
    const boardChild = el(null);
    const feel = { finish: vi.fn(() => true) };
    bindFinish(feel, { doc, board });
    doc.fire("visibilitychange");
    expect(feel.finish).toHaveBeenCalledTimes(0);
    doc.hidden = true;
    doc.fire("visibilitychange");
    expect(feel.finish).toHaveBeenCalledTimes(1);
    doc.fire("pointerdown", { target: el("button") });
    expect(feel.finish).toHaveBeenCalledTimes(2);
    doc.fire("pointerdown", { target: boardChild });
    expect(feel.finish).toHaveBeenCalledTimes(3);
    doc.fire("pointerdown", { target: el(null) });
    expect(feel.finish).toHaveBeenCalledTimes(3);
  });

  it("Esc：正在播时这一下只用来跳过；没在播时照常往下传", () => {
    const doc = fakeDoc();
    let playing = true;
    bindFinish({ finish: () => playing }, { doc });
    const e = { key: "Escape", preventDefault: vi.fn(), stopImmediatePropagation: vi.fn() };
    doc.fire("keydown", e);
    expect(e.stopImmediatePropagation).toHaveBeenCalledTimes(1);
    playing = false;
    doc.fire("keydown", e);
    expect(e.stopImmediatePropagation).toHaveBeenCalledTimes(1);
  });
});

describe("物理层（web/feel-physics.js）", () => {
  const shards = Array.from({ length: 6 }, (_, i) => ({ x: 100, y: 100, z: 20, vx: 80 * Math.cos(i), vy: 80 * Math.sin(i), vz: 300 + i * 20, va: 4 - i }));

  it("同一个 t 两次结果一样（从头重算，和先算过别的 t 无关）", () => {
    const a = simulate(shards, 437);
    simulate(shards, 900);
    const b = simulate(shards, 437);
    expect(b).toEqual(a);
    // 输入不被改
    expect(shards[0].z).toBe(20);
  });

  it("重力往下、碰地反弹、最后停在盘面上", () => {
    const s = simulate([{ x: 0, y: 0, z: 30, vx: 50, vy: 0, vz: 0 }], 3000)[0];
    expect(s.z).toBe(0);
    expect(s.rest).toBe(true);
    expect(s.x).toBeGreaterThan(0);
    // 第一次落地前一直往下加速
    const early = simulate([{ x: 0, y: 0, z: 1000, vx: 0, vy: 0, vz: 0 }], 100)[0];
    expect(early.vz).toBeLessThan(-PHYS.g * 0.09);
  });

  it("一颤：≤ 3 像素、只在那一小段时间里", () => {
    let most = 0;
    for (let t = 0; t <= 400; t += 2) {
      const [dx, dy] = tremble(t, 50, 99, 999);
      most = Math.max(most, Math.abs(dx), Math.abs(dy));
      if (t < 50 || t > 50 + TREMBLE_MAX.dur) expect([dx, dy]).toEqual([0, 0]);
    }
    expect(most).toBeLessThanOrEqual(3);
    expect(most).toBeGreaterThan(1);
  });

  it("弹簧：冲一下最大约 1、最后回 0；阶跃冲过头再回到 1；跟手也确定", () => {
    let peak = 0;
    for (let t = 0; t < 400; t++) peak = Math.max(peak, springKick(t));
    expect(peak).toBeGreaterThan(0.85);
    expect(peak).toBeLessThanOrEqual(1.05);
    expect(Math.abs(springKick(2000))).toBeLessThan(0.01);
    let over = 0;
    for (let t = 0; t < 600; t++) over = Math.max(over, springStep(t));
    expect(over).toBeGreaterThan(1.05);
    expect(springStep(3000)).toBeCloseTo(1, 3);
    const target = (t: number): [number, number] => (t < 100 ? [0, 0] : [20, -10]);
    expect(follow(target, 333)).toEqual(follow(target, 333));
  });
});

describe("光照和高度（web/feel-light.js）", () => {
  it("抬得越高：子越大，影子越往右下、越散", () => {
    expect(liftScale(0)).toBe(1);
    expect(liftScale(1)).toBeCloseTo(1 + LIGHT.grow);
    expect(liftScale(-1)).toBe(1);
    const s0 = shadowOf(10, 0);
    const s1 = shadowOf(10, 1);
    const s3 = shadowOf(10, 3);
    expect(s1.dx).toBeGreaterThan(s0.dx);
    expect(s1.dy).toBeGreaterThan(s0.dy);
    expect(s3.R).toBeGreaterThan(s1.R);
    // 刚离开盘面先浓，再往上越抬越淡
    expect(s1.alpha).toBeGreaterThan(s0.alpha);
    expect(s3.alpha).toBeLessThan(s1.alpha);
    // 接触影只在落着时有
    expect(s0.contact).toBe(1);
    expect(s1.contact).toBe(0);
  });
  it("影子色变成透明的那一头", () => {
    expect(clearOf("rgb(60 45 30 / 0.35)")).toBe("rgb(60 45 30 / 0)");
    expect(clearOf("rgba(0, 0, 0, 0.5)")).toBe("rgb(0 0 0 / 0)");
    expect(clearOf("#102030")).toBe("rgb(16 32 48 / 0)");
    expect(clearOf("var(--x)")).toBe("transparent");
  });
});

describe("动效设置（web/motion.js、src/index.ts 的偏好）", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });
  async function load(reduce: boolean) {
    vi.resetModules();
    const html = { dataset: {} as Record<string, string> };
    vi.stubGlobal("window", { matchMedia: () => ({ matches: reduce, addEventListener: () => {} }) });
    vi.stubGlobal("document", { documentElement: html });
    const m = await import("../web/motion.js");
    return { m, html };
  }

  it("没挑过跟系统：系统减少动态效果是「关」，没开是「正常」", async () => {
    let { m, html } = await load(true);
    expect(m.motion()).toBe("off");
    expect(m.still()).toBe(true);
    expect(html.dataset.motion).toBe("off");
    ({ m, html } = await load(false));
    expect(m.motion()).toBe("normal");
    expect(html.dataset.motion).toBe("normal");
  });

  it("挑过的照挑的，挂到 <html data-motion>、告诉订了的；不认得的当没挑过", async () => {
    const { m, html } = await load(true);
    const seen: string[] = [];
    m.onMotion((x) => seen.push(x));
    m.setMotionPref("less");
    expect(m.motion()).toBe("less");
    expect(m.still()).toBe(false);
    expect(html.dataset.motion).toBe("less");
    m.setMotionPref("normal");
    expect(m.full()).toBe(true);
    m.setMotionPref("fast");
    expect(m.motion()).toBe("off");
    expect(seen).toEqual(["less", "normal", "off"]);
  });

  it("插件存偏好：motion 认得的留下，别的丢掉、没有就不写（跟系统）", async () => {
    const { loadPrefs } = await import("../src/prefs.js");
    const dir = tmpDir("bg-motion-");
    const file = join(dir, "prefs.json");
    writeFileSync(file, JSON.stringify({ motion: "less" }));
    expect(loadPrefs(file).motion).toBe("less");
    writeFileSync(file, JSON.stringify({ motion: "wild" }));
    expect(loadPrefs(file).motion).toBeUndefined();
    writeFileSync(file, JSON.stringify({}));
    expect(loadPrefs(file)).not.toHaveProperty("motion");
  });
});
