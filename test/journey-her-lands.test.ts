// 游历里她什么时候落子（web/journey/view-shell.js 的 herLands，三种棋一样）：至少想 minMs；你那一步还在效果层上动就等它落定，
// 最多再等 HER_WAIT_MAX；动效「关」不等；取消了就不落。假时钟。
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HER_WAIT_MAX, herLands } from "../web/journey/view-shell.js";
import { useFeel } from "../web/feel-hand.js";
import { setMotionPref } from "../web/motion.js";

describe("游历：她算完了等你那一步落定再落", () => {
  let busyUntil = 0;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    busyUntil = 0;
    useFeel({ remaining: () => Math.max(0, busyUntil - performance.now()) } as never);
    setMotionPref("normal");
  });
  afterEach(() => {
    useFeel(null as never);
    setMotionPref(null);
    vi.useRealTimers();
  });

  it("效果层闲着：想够 minMs 就落", () => {
    const land = vi.fn();
    herLands(performance.now(), land, 350);
    vi.advanceTimersByTime(340);
    expect(land).not.toHaveBeenCalled();
    vi.advanceTimersByTime(20);
    expect(land).toHaveBeenCalledTimes(1);
  });

  it("你那一步还在动（0.9 秒）：等它播完再落，不是 0.35 秒就落", () => {
    busyUntil = performance.now() + 900;
    const land = vi.fn();
    herLands(performance.now(), land, 350);
    vi.advanceTimersByTime(800);
    expect(land).not.toHaveBeenCalled();
    vi.advanceTimersByTime(250);
    expect(land).toHaveBeenCalledTimes(1);
  });

  it("效果层一直在播：最多再等 HER_WAIT_MAX", () => {
    busyUntil = Infinity;
    const land = vi.fn();
    herLands(performance.now(), land, 350);
    vi.advanceTimersByTime(350 + HER_WAIT_MAX - 10);
    expect(land).not.toHaveBeenCalled();
    vi.advanceTimersByTime(150);
    expect(land).toHaveBeenCalledTimes(1);
  });

  it("动效「关」：不等效果层", () => {
    setMotionPref("off");
    busyUntil = performance.now() + 900;
    const land = vi.fn();
    herLands(performance.now(), land, 350);
    vi.advanceTimersByTime(360);
    expect(land).toHaveBeenCalledTimes(1);
  });

  it("取消了（换关、暂停）就不落", () => {
    const land = vi.fn();
    const stop = herLands(performance.now(), land, 350);
    stop();
    vi.advanceTimersByTime(2000);
    expect(land).not.toHaveBeenCalled();
  });
});

describe("游历终局的印和大字（web/feel-end.js）", () => {
  it("过关、通关和你胜一样是白文朱印；未过、她胜、和棋是墨框印；「过」在大字的字里", async () => {
    const { sealStyleOf, BIG_TEXT } = await import("../web/feel-end.js");
    expect(["你胜", "过关", "通关", "未过", "她胜", "和棋"].map(sealStyleOf)).toEqual(["solid", "solid", "solid", "line", "line", "line"]);
    expect(BIG_TEXT.pass).toBe("过");
    expect(BIG_TEXT.win).toBe("胜");
  });
});
