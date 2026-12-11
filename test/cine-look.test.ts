// 画面的电影感（web/cine-look.js）的时辰分段、到下一段多久；会自己动的东西什么时候停（web/ambient-idle.js，假的钟、定时器、事件）。
import { describe, expect, it } from "vitest";
import { BANDS, bandOf, msToNextBand } from "../web/cine-look.js";
import { IDLE_MS, POKES, createIdle } from "../web/ambient-idle.js";

describe("时辰", () => {
  it("白天、傍晚、夜里三段：含头不含尾，和光影层白天（7–18 点）的头尾对得上", () => {
    expect(bandOf(6.99)).toBe("night");
    expect(bandOf(7)).toBe("day");
    expect(bandOf(10.5)).toBe("day");
    expect(bandOf(16)).toBe("dusk");
    expect(bandOf(17.99)).toBe("dusk");
    expect(bandOf(18)).toBe("night");
    expect(bandOf(23.5)).toBe("night");
    expect(bandOf(0)).toBe("night");
    expect(BANDS.day[0]).toBe(7);
    expect(BANDS.dusk[1]).toBe(18);
  });
  it("到下一段的毫秒：10:30 → 16:00，17:00 → 18:00，21:30 → 明早 7:00；最少等 1 秒", () => {
    expect(msToNextBand(new Date(2026, 11, 8, 10, 30))).toBe(5.5 * 3_600_000);
    expect(msToNextBand(new Date(2026, 11, 8, 17, 0))).toBe(3_600_000);
    expect(msToNextBand(new Date(2026, 11, 8, 21, 30))).toBe(9.5 * 3_600_000);
    expect(msToNextBand(new Date(2026, 11, 8, 6, 59, 59, 999))).toBe(1000);
  });
});

/** 假的 window、document、钟、定时器。 */
function setup() {
  let t = 0;
  const timers: { at: number; f: () => void; id: number }[] = [];
  let n = 0;
  const on: Record<string, Set<() => void>> = {};
  const target = () => ({
    addEventListener: (k: string, f: () => void) => (on[k] ??= new Set()).add(f),
    removeEventListener: (k: string, f: () => void) => on[k]?.delete(f),
  });
  const win = target();
  const doc = { ...target(), hidden: false, focus: true, hasFocus: () => doc.focus };
  const idle = createIdle({
    doc,
    win,
    now: () => t,
    timer: (f, ms) => (timers.push({ at: t + ms, f, id: ++n }), n),
    clear: (id) => {
      const i = timers.findIndex((x) => x.id === id);
      if (i >= 0) timers.splice(i, 1);
    },
  });
  const run = (ms: number) => {
    const end = t + ms;
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const x = timers[0];
      if (!x || x.at > end) break;
      timers.shift();
      t = x.at;
      x.f();
    }
    t = end;
  };
  const fire = (k: string) => on[k]?.forEach((f) => f());
  return { idle, run, fire, doc, timers, on };
}

describe("会自己动的东西什么时候停", () => {
  it("60 秒没操作就停；一动又接着，再从头等 60 秒", () => {
    const s = setup();
    const seen: boolean[] = [];
    s.idle.on((v) => seen.push(v));
    expect(s.idle.still()).toBe(false);
    s.run(IDLE_MS - 10);
    expect(s.idle.still()).toBe(false);
    s.run(20);
    expect(s.idle.still()).toBe(true);
    s.fire("pointermove");
    expect(s.idle.still()).toBe(false);
    s.run(IDLE_MS - 10);
    expect(s.idle.still()).toBe(false);
    s.run(20);
    expect(s.idle.still()).toBe(true);
    expect(seen).toEqual([true, false, true]);
  });
  it("一直有操作：只挂着一个定时器（不每动一下排一个）", () => {
    const s = setup();
    for (let i = 0; i < 50; i++) {
      s.fire("pointermove");
      s.run(1000);
    }
    expect(s.timers.length).toBe(1);
    expect(s.idle.still()).toBe(false);
  });
  it("页面藏起来、窗口失焦当下就停；回来、拿回焦点接着动", () => {
    const s = setup();
    s.doc.hidden = true;
    s.fire("visibilitychange");
    expect(s.idle.still()).toBe(true);
    s.doc.hidden = false;
    s.fire("visibilitychange");
    expect(s.idle.still()).toBe(false);
    s.doc.focus = false;
    s.fire("blur");
    expect(s.idle.still()).toBe(true);
    s.doc.focus = true;
    s.fire("focus");
    expect(s.idle.still()).toBe(false);
  });
  it("键盘、点、滚轮、触摸都算操作；dispose 以后不再挂事件和定时器", () => {
    expect([...POKES].sort()).toEqual(["keydown", "pointerdown", "pointermove", "touchstart", "wheel"]);
    const s = setup();
    s.run(IDLE_MS + 10);
    expect(s.idle.still()).toBe(true);
    s.fire("keydown");
    expect(s.idle.still()).toBe(false);
    s.idle.dispose();
    expect(s.timers.length).toBe(0);
    for (const k of POKES) expect(s.on[k]?.size ?? 0).toBe(0);
  });
});
