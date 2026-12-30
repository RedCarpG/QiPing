// 开局耗时记录（web/open-probe.js）：帧间隔怎么数、一局怎么写成一行。
import { describe, expect, it } from "vitest";
import { bootLine, frameStats, loafText, probeLine } from "../web/open-probe.js";

describe("开局耗时记录", () => {
  it("帧间隔：超过 34ms 算掉帧，记最长一帧和第 95 百分位", () => {
    const gaps = [...Array(19).fill(16), 120];
    expect(frameStats(gaps)).toEqual({ frames: 20, drops: 1, worst: 120, p95: 120 });
    expect(frameStats([])).toEqual({ frames: 0, drops: 0, worst: 0, p95: 0 });
  });
  it("一局一行：没滑的写「-」", () => {
    const line = probeLine({ at: "21:05:03", kind: "gomoku", lit: "开", quality: "high", motion: "normal", w: 1600, h: 900, dpr: 1.5, sync: 82.4, toSlide: null, slide: null, frames: 200, drops: 3, worst: 140.2, p95: 18, long: 2, longMs: 230, longMax: 180, composes: 5, composeMs: 90, renders: 40, renderMs: 120, sprites: 6 });
    expect(line).toContain("gomoku 光影开/high 动效normal 1600x900@1.5");
    expect(line).toContain("到滑起来-ms");
    expect(line).toContain("掉3 最长140ms");
    expect(line).toContain("光照合成5次90ms");
  });
  it("卡帧：时长、排版绘制、最费时的三段脚本", () => {
    const t = loafText({ startTime: 100, duration: 300, styleAndLayoutStart: 360, scripts: [
      { sourceFunctionName: "a", sourceURL: "http://x/web/main", sourceCharPosition: 12, duration: 50 },
      { sourceFunctionName: "", invoker: "FrameRequestCallback", sourceURL: "http://x/web/lighting", sourceCharPosition: 7, duration: 200 },
    ] });
    expect(t).toBe("300ms（排版绘制40ms） 脚本 FrameRequestCallback@lighting:7 200ms，a@main:12 50ms");
    expect(probeLine({ composes: 2, composeMs: -5, renders: 1, renderMs: 0, sprites: 0 })).toContain("光照合成2次?ms");
    expect(probeLine({ composes: 0, composeMs: 0, renders: 0, renderMs: 0, sprites: 0, worstFrames: [{ ms: 300, text: "A" }, { ms: 120, text: "B" }] })).toContain("最卡几帧 A；B");
  });
  it("开窗那一行：摆好、收走、长任务、窗口大小变了几次", () => {
    const line = bootLine({ from: "Cirra", ready: 812.4, gone: null, long: 3, longMs: 420, longMax: 250, sizes: [{ t: 30, w: 1440, h: 900, dpr: 1.25 }, { t: 410.6, w: 1600, h: 953, dpr: 1.2 }], worstFrames: [{ ms: 250, text: "X" }] });
    expect(line).toBe("开窗 Cirra | 摆好812ms 入场收走- | 长任务3 共420ms 最长250ms | 窗口大小变了1次：30ms 1440x900@1.25，411ms 1600x953@1.2 | 最卡几帧 X");
    expect(bootLine({ long: 0, longMs: 0, longMax: 0 })).toContain("窗口大小没记到");
  });
});
