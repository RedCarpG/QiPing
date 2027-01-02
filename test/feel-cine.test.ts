// 关键时刻的镜头（web/feel-cine.js）：时间线、三档、终局停一下不超时长、开局自己转的 rAF（假的 rAF 和钟）、跳到最后、藏起来就收。
import { describe, expect, it } from "vitest";
import { ANIM_STEP } from "../web/anim-clock.js";
import { CINE, CINE_END_DUR, CINE_OPEN_DUR, CINE_REHEARSE, cineAt, cineK, createCine, holdOf } from "../web/feel-cine.js";
import { END_DUR } from "../web/feel-end.js";

describe("时间线", () => {
  it("终局：大字起来以前、播完以后是平常的样子；进来那段压到最紧，收回去回到 0", () => {
    expect(cineK("end", -1)).toBe(0);
    expect(cineK("end", 0)).toBe(0);
    expect(cineK("end", CINE.end.in / 2)).toBeGreaterThan(0.5);
    expect(cineK("end", CINE.end.in + 1)).toBe(1);
    expect(cineK("end", CINE.end.in + CINE.end.stay - 1)).toBe(1);
    expect(cineK("end", CINE_END_DUR - 1)).toBeLessThan(0.01);
    expect(cineK("end", CINE_END_DUR)).toBe(0);
  });
  it("开局：一开始压着，停一下再退开，播完是 0", () => {
    expect(cineK("open", 0)).toBe(1);
    expect(cineK("open", CINE.open.stay - 1)).toBe(1);
    expect(cineK("open", CINE.open.stay + CINE.open.out / 2)).toBeCloseTo(0.5, 5);
    expect(cineK("open", CINE_OPEN_DUR)).toBe(0);
  });
  it("三档：正常压黑边、推近、淡下去；少只淡；关什么都没有", () => {
    const t = CINE.end.in + 10;
    expect(cineAt("end", t, "normal")).toEqual({ bars: CINE.bars, push: 1 + CINE.push, fade: 1 - CINE.fade });
    expect(cineAt("end", t, "less")).toEqual({ bars: 0, push: 1, fade: 1 - CINE.fade });
    expect(cineAt("end", t, "off")).toEqual({ bars: 0, push: 1, fade: 1 });
    // 推近 2–3%，黑边不到一成
    expect(CINE.push).toBeGreaterThanOrEqual(0.02);
    expect(CINE.push).toBeLessThanOrEqual(0.03);
    expect(CINE.bars).toBeLessThan(0.1);
  });
  it("停一下：只「正常」、只胜负；镜头在大字那一段里播完（不加长终局）", () => {
    expect(holdOf("win", "normal")).toBe(CINE.hold);
    expect(holdOf("lose", "normal")).toBe(CINE.hold);
    expect(holdOf("draw", "normal")).toBe(0);
    expect(holdOf("resign", "normal")).toBe(0);
    expect(holdOf("win", "less")).toBe(0);
    expect(holdOf("win", "off")).toBe(0);
    for (const s of ["win", "lose"] as const) expect(CINE.hold + CINE_END_DUR).toBeLessThanOrEqual(END_DUR[s]);
    for (const v of Object.values(END_DUR)) expect(v).toBeLessThanOrEqual(1800);
  });
});

/** 够 createCine 用的假元素。 */
function el(rect = { left: 0, top: 0, width: 100, height: 100 }, animate?: (k: unknown[]) => unknown) {
  const props = new Map<string, string>();
  const style: Record<string, unknown> = {
    setProperty: (k: string, v: string) => props.set(k, v),
    removeProperty: (k: string) => props.delete(k),
  };
  const kids: unknown[] = [];
  return {
    style,
    props,
    kids,
    dataset: {} as Record<string, string>,
    clientHeight: 800,
    getBoundingClientRect: () => rect,
    setAttribute() {},
    append: (k: unknown) => kids.push(k),
    querySelectorAll: () => [],
    animate,
  };
}
function setup(animate?: (k: unknown[]) => unknown) {
  let t = 0;
  let next: ((t: number) => void) | null = null;
  const listeners: Record<string, () => void> = {};
  const doc = {
    hidden: false,
    createElement: () => el(undefined, animate),
    addEventListener: (k: string, f: () => void) => (listeners[k] = f),
    removeEventListener: (k: string) => delete listeners[k],
  };
  const card = el();
  const wrap = el({ left: 0, top: 0, width: 1000, height: 800 }, animate);
  const board = el({ left: 200, top: 100, width: 600, height: 600 });
  const cine = createCine({
    card: card as never,
    wrap: wrap as never,
    board: board as never,
    now: () => t,
    raf: (f) => ((next = f), 1),
    caf: () => (next = null),
    doc: doc as never,
  });
  /** 往前走 ms：一帧一帧（16 毫秒）走，和真的 rAF 一样（开局那一段一帧最多走 ANIM_STEP，一下跳一大截不算数）。 */
  const step = (ms: number) => {
    for (let left = ms; left > 0; left -= 16) frame(Math.min(16, left));
  };
  /** 只走一帧（中间隔了 ms）。 */
  const frame = (ms: number) => {
    t += ms;
    const f = next;
    next = null;
    f?.(t);
  };
  const bars = card.kids as ReturnType<typeof el>[];
  return { cine, card, wrap, bars, step, frame, doc, listeners, spinning: () => !!next };
}

describe("接到页面上", () => {
  it("终局跟着给的 t 走：压着时黑边、推近（中心是棋盘正中）、淡下去；回到平常时全部清掉", () => {
    const { cine, card, wrap, bars } = setup();
    expect(bars).toHaveLength(2);
    cine.at("end", CINE.end.in + 50, "normal");
    expect(cine.live()).toBe(true);
    expect(bars[0].style.height).toBe(`${(800 * CINE.bars).toFixed(2)}px`);
    expect(wrap.style.scale).toBe((1 + CINE.push).toFixed(5));
    expect(wrap.style.transformOrigin).toBe("500.0px 400.0px");
    expect(card.props.get("--cine-fade")).toBe((1 - CINE.fade).toFixed(4));
    expect(card.dataset.cine).toBe("");
    cine.at("end", CINE_END_DUR + 1, "normal");
    expect(cine.live()).toBe(false);
    expect(bars[0].style.height).toBe("");
    expect(wrap.style.scale).toBe("");
    expect(card.props.has("--cine-fade")).toBe(false);
    expect("cine" in card.dataset).toBe(false);
  });
  it("「少」只淡、不压黑边不推近；「关」什么都不挂", () => {
    const { cine, card, wrap, bars } = setup();
    cine.at("end", CINE.end.in + 50, "less");
    expect(bars[0].style.height).toBe("");
    expect(wrap.style.scale).toBe("");
    expect(card.props.get("--cine-fade")).toBe((1 - CINE.fade).toFixed(4));
    cine.reset();
    cine.at("end", CINE.end.in + 50, "off");
    expect(cine.live()).toBe(false);
  });
  it("开局：自己转 rAF，播完停下（不再排帧）、叫 onDone；中途 finish 跳到最后", () => {
    const s = setup();
    let done = 0;
    s.cine.open("normal", () => done++);
    expect(s.cine.live()).toBe(true);
    s.step(CINE.open.stay + 10);
    expect(s.cine.live()).toBe(true);
    s.step(CINE.open.out);
    expect(s.cine.live()).toBe(false);
    expect(s.spinning()).toBe(false);
    expect(done).toBe(1);
    s.cine.open("normal", () => done++);
    s.cine.finish();
    expect(s.cine.live()).toBe(false);
    expect(s.spinning()).toBe(false);
    expect(done).toBe(2);
  });
  it("开局：主线程卡住的那一帧最多走 ANIM_STEP，卡完接着退，不跳过一截", () => {
    const s = setup();
    s.cine.open("normal");
    s.step(CINE.open.stay + 100);
    const before = Number(s.wrap.style.scale);
    expect(before).toBeGreaterThan(1);
    // 卡了 400 毫秒才来下一帧：只走 ANIM_STEP
    s.frame(400);
    const k = (Number(s.wrap.style.scale) - 1) / CINE.push;
    expect(k).toBeCloseTo(cineK("open", CINE.open.stay + 100 + ANIM_STEP), 2);
    expect(s.cine.live()).toBe(true);
    s.step(CINE_OPEN_DUR);
    expect(s.cine.live()).toBe(false);
  });
  it("开局：「关」、页面藏着时不播（直接 onDone）；播着时藏起来就收", () => {
    const s = setup();
    let done = 0;
    s.cine.open("off", () => done++);
    expect(s.cine.live()).toBe(false);
    expect(done).toBe(1);
    s.cine.open("normal", () => done++);
    s.doc.hidden = true;
    s.listeners.visibilitychange();
    expect(s.cine.live()).toBe(false);
    expect(s.spinning()).toBe(false);
    expect(done).toBe(2);
    s.cine.open("normal", () => done++);
    expect(s.cine.live()).toBe(false);
    expect(done).toBe(3);
  });
  it("预演：看不出来的一小段，画上几帧就全部收掉；没有 animate、动效「关」、镜头正压着时不放", () => {
    expect(setup().cine.rehearse("normal")).toBe(false);
    let live = 0;
    const animate = (k: unknown[]) => {
      expect(JSON.stringify(k)).not.toMatch(/scaleY\(1\)|opacity\(0\.[0-8]/);
      live++;
      return { cancel: () => live--, pause() {}, currentTime: 0 };
    };
    const s = setup(animate);
    const { cine } = s;
    expect(cine.rehearse("off")).toBe(false);
    // 放到一半人按下去：马上收干净，还要补
    const warm: boolean[] = [];
    expect(cine.rehearse("normal", () => warm.push(cine.warm()))).toBe(true);
    expect(live).toBe(3);
    expect(cine.live()).toBe(false);
    expect(cine.rehearse("normal")).toBe(false);
    s.step(16);
    s.listeners.pointerdown!();
    expect(live).toBe(0);
    expect(s.spinning()).toBe(false);
    expect(warm).toEqual([false]);
    // 补的那次放完：收干净，不用再放
    expect(cine.rehearse("normal", () => warm.push(cine.warm()))).toBe(true);
    s.step(CINE_REHEARSE.ms + 32);
    expect(live).toBe(0);
    expect(s.wrap.style.willChange).toBe("");
    expect(s.spinning()).toBe(false);
    expect(warm).toEqual([false, true]);
  });

  it("播过一次真的镜头就不用预演了；没有 animate 的也不用", () => {
    expect(setup().cine.warm()).toBe(true);
    const s = setup(() => ({ cancel() {}, pause() {}, currentTime: 0 }));
    expect(s.cine.warm()).toBe(false);
    s.cine.open("normal");
    s.step(CINE_OPEN_DUR + 100);
    expect(s.cine.live()).toBe(false);
    expect(s.cine.warm()).toBe(true);
  });
});
