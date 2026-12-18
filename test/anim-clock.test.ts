// 自己会动的东西共用的走表法（web/anim-clock.js）：一帧最多走一小步，卡过一下不追。
import { describe, expect, it } from "vitest";
import { ANIM_STEP, animStep, createAnimClock } from "../web/anim-clock.js";

describe("animStep", () => {
  it("平常的一帧照走；卡住的那一帧最多走 ANIM_STEP；倒退、不是数走 0", () => {
    expect(animStep(16)).toBe(16);
    expect(animStep(ANIM_STEP)).toBe(ANIM_STEP);
    expect(animStep(400)).toBe(ANIM_STEP);
    expect(animStep(-5)).toBe(0);
    expect(animStep(Number.NaN)).toBe(0);
  });
  it("帧本来就长的循环（每秒 12 回）：一帧照走，定时器晚到一点也照走，卡住最多走一帧半", () => {
    const f = 1000 / 12;
    expect(animStep(f, f)).toBeCloseTo(f, 6);
    expect(animStep(f + 20, f)).toBeCloseTo(f + 20, 6);
    expect(animStep(2000, f)).toBeCloseTo(f * 1.5, 6);
  });
});

describe("createAnimClock", () => {
  it("第一次问从墙上的钟那一刻（或 start）起；同一帧问几次一样", () => {
    let w = 1000;
    const c = createAnimClock({ wall: () => w });
    expect(c.now()).toBe(1000);
    expect(c.now()).toBe(1000);
    const d = createAnimClock({ wall: () => w, start: 0 });
    expect(d.now()).toBe(0);
  });
  it("一帧一帧走跟着墙上的钟；卡了 500 毫秒只走 ANIM_STEP，之后接着一帧一帧走（不追回来）", () => {
    let w = 0;
    const c = createAnimClock({ wall: () => w, start: 0 });
    c.now();
    for (let i = 0; i < 10; i++) {
      w += 16;
      c.now();
    }
    expect(c.now()).toBe(160);
    w += 500;
    expect(c.now()).toBe(160 + ANIM_STEP);
    w += 16;
    expect(c.now()).toBe(160 + ANIM_STEP + 16);
  });
  it("墙上的钟不走（测试给定的日子）：一直停在那一刻", () => {
    const c = createAnimClock({ wall: () => 42 });
    expect(c.now()).toBe(42);
    expect(c.now()).toBe(42);
  });
  it("resync：停过一阵再接着走，这一下不走", () => {
    let w = 0;
    const c = createAnimClock({ wall: () => w, start: 0 });
    c.now();
    w += 10000;
    c.resync();
    w += 16;
    expect(c.now()).toBe(16);
  });
});
