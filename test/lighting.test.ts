// 光照层（「L1」，web/feel-lighting.js）的纯函数和退路：按钟分白天夜里、到下一个分界的计时、光的参数、影子的方向；
// 没 WebGL、软件渲染（failIfMajorPerformanceCaveat 建不出来）时走「2d」，board-view 照老样子画；不排 rAF，钟只用一个 setTimeout。
/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterEach, describe, expect, it } from "vitest";
import { BIRD_BLUR, BIRD_ON_BOARD, BRANCH_BLUR, DAY, QUALITY, TREE_ON_BOARD, birdFadeOf, createLighting, encoder, haloOf, inkOn, isSoftware, lightOf, litFor, shadowFn, solid, timeOf, trunkRoot, untilChange, untilSwitch, useLighting, windowRightAt } from "../web/feel-lighting.js";
import { setSceneLight, shadowDirAt, shadowOf } from "../web/feel-light.js";

const at = (h: number, m = 0) => new Date(2026, 10, 22, h, m, 0);

/** 假的光照画布：记下 getContext 的参数；webgl 回什么由 gl 决定。 */
function fakeCanvas(gl: (opts: any) => any) {
  const calls: any[] = [];
  return {
    calls,
    style: {} as Record<string, string>,
    width: 0,
    height: 0,
    getContext(type: string, opts: any) {
      calls.push({ type, opts });
      return type === "webgl" ? gl(opts) : null;
    },
    addEventListener() {},
  };
}
const fakeStage = () => {
  const on = new Set<string>();
  return { on, classList: { toggle: (c: string, v: boolean) => (v ? on.add(c) : on.delete(c)) }, offsetLeft: 0, offsetTop: 0 };
};
const fakeBoard = () => ({ clientWidth: 400, clientHeight: 400, offsetLeft: 0, offsetTop: 0, style: {} });

afterEach(() => {
  useLighting(null);
  setSceneLight(null);
});

describe("光照层：按电脑的钟分白天和夜里", () => {
  it("7 点到 18 点是白天，别的是夜里", () => {
    expect(DAY).toEqual({ from: 7, to: 18 });
    expect(timeOf(at(6, 59))).toBe("night");
    expect(timeOf(at(7))).toBe("day");
    expect(timeOf(at(12))).toBe("day");
    expect(timeOf(at(17, 59))).toBe("day");
    expect(timeOf(at(18))).toBe("night");
    expect(timeOf(at(23, 30))).toBe("night");
  });
  it("等到下一个分界（多 1 秒），不轮询", () => {
    expect(untilSwitch(at(12))).toBe(6 * 3600_000 + 1000);
    expect(untilSwitch(at(21))).toBe(10 * 3600_000 + 1000);
    expect(untilSwitch(at(3))).toBe(4 * 3600_000 + 1000);
  });
});

describe("光照层：光的参数（照样片定稿，第 6 条不调）", () => {
  it("白天是窗光（平行光 + 窗影），夜里只有左边一处火（没有窗影、没有第二盏灯）", () => {
    const d = lightOf("day", false);
    expect(d.dir).toEqual([-0.62, -0.5, 0.62]);
    expect(d.gobo).toBe("tree");
    expect(d.light2).toBeUndefined();
    for (const dark of [false, true])
      for (const flame of ["brazier", "oil"] as const) {
        const n = lightOf("night", dark, { flame });
        expect(n.flame).toBe(flame);
        expect(n.gobo).toBeNull();
        expect(n.light2).toBeUndefined();
        // 在盘的左边外面，比盘面高
        expect(n.light![0]).toBeLessThan(40);
        expect(n.light![2]).toBeGreaterThan(0);
        // 火的颜色：红多、蓝少
        expect(n.col[0]).toBeGreaterThan(n.col[1]);
        expect(n.col[1]).toBeGreaterThan(n.col[2]);
      }
    // 炭火在左下、贴着桌面；油灯在左边偏上
    expect(lightOf("night", false, { flame: "brazier" }).light).toEqual([-30, 400, 60]);
    expect(lightOf("night", false, { flame: "oil" }).light).toEqual([-10, 150, 95]);
    // 深色主题：底光多一点、高光压下去（红木桌近火处不刺眼）
    const dk = lightOf("night", true, { flame: "brazier" });
    expect(dk.amb[0]).toBeGreaterThan(lightOf("night", false, { flame: "brazier" }).amb[0]);
    expect(dk.spec).toBeLessThan(0.5);
    // 没说哪种火：油灯
    expect(lightOf("night", false).flame).toBe("oil");
  });
  it("火的位置跟着盘换算（盘大一倍、挪到别处，火相对盘的位置不变）", () => {
    const n = lightOf("night", false, { k: 2, o: [100, 50], flame: "brazier" });
    expect(n.light).toEqual([100 + (-30 - 40) * 2, 50 + (400 - 70) * 2, 120]);
    expect(n.range).toBe(600);
  });
  it("同样的输入，结果一样（纯函数）", () => {
    expect(lightOf("night", true, { k: 1.3, o: [12, 34] })).toEqual(lightOf("night", true, { k: 1.3, o: [12, 34] }));
  });
});

describe("光照层：影子的方向跟着场景的光（web/feel-light.js）", () => {
  it("白天处处一样，往窗光的反方向（右下）", () => {
    const f = shadowFn(lightOf("day", false));
    expect(f(0, 0)).toEqual(f(300, 200));
    const [x, y] = f(0, 0)!;
    expect(x).toBeGreaterThan(0);
    expect(y).toBeGreaterThan(0);
  });
  it("夜里从火光往外放（油灯在左边偏上：右下的子影子往右下，火正下方的子影子往下）", () => {
    const cfg = lightOf("night", false);
    const f = shadowFn(cfg, [0, 0]);
    const [ax, ay] = f(400, 400)!;
    expect(ax).toBeGreaterThan(0);
    expect(ay).toBeGreaterThan(0);
    const [bx] = f(cfg.light![0], 300)!;
    expect(Math.abs(bx)).toBeLessThan(1e-9);
  });
  it("设了场景的光，抬起的子影子顺着它偏；长度和老的一样", () => {
    const old = shadowOf(10, 2);
    setSceneLight(() => [-1, 0]);
    const dir = shadowDirAt(5, 5)!;
    expect(dir).toEqual([-1, 0]);
    const s = shadowOf(10, 2, { dir });
    expect(s.dx).toBeLessThan(0);
    expect(s.dy).toBeCloseTo(0);
    expect(Math.hypot(s.dx, s.dy)).toBeCloseTo((0.08 + Math.hypot(0.5, 0.75) * 2) * 10);
    expect(s.R).toBe(old.R);
    expect(s.alpha).toBe(old.alpha);
    setSceneLight(null);
    expect(shadowDirAt(5, 5)).toBeNull();
    expect(shadowOf(10, 2)).toEqual(old);
  });
});

describe("光照层：退路（board-view 照老样子画）", () => {
  function make(gl: (opts: any) => any, more: Record<string, unknown> = {}) {
    const lit = fakeCanvas(gl);
    const stage = fakeStage();
    const board = fakeBoard();
    const timers: { f: () => void; ms: number }[] = [];
    const L = createLighting({
      lit: lit as any,
      board: board as any,
      stage: stage as any,
      wrap: { clientWidth: 480, clientHeight: 520 } as any,
      now: () => at(12),
      timer: (f: () => void, ms: number) => (timers.push({ f, ms }), timers.length),
      clearTimer: () => {},
      doc: null as any,
      ...more,
    } as any);
    useLighting(L);
    return { L, lit, stage, board, timers };
  }
  it("大风叠在天气上：调试指定、游历带 wind 时光里有风速（米/秒），不带时没有这一项", () => {
    const { L } = make(() => null);
    L.force({ phase: 0, weather: "rain", wind: true });
    expect(L.sky()).toEqual({ phase: 0, weather: "rain", wind: 12 });
    expect(L.sway().amp).toBeGreaterThan(7.5);
    L.force({ phase: 0, weather: "rain" });
    expect(L.sky()).toEqual({ phase: 0, weather: "rain" });
    L.force(null);
    L.journey({ phase: 0.5, kind: "snow", wind: true });
    expect(L.sky()).toMatchObject({ weather: "snow", wind: 12 });
    L.journey({ phase: 0.5, kind: "snow" });
    expect(L.sky()?.wind).toBeUndefined();
    L.destroy();
  });
  it("没有 WebGL：窗外的鸟不来，叫它来也不来", () => {
    const { L } = make(() => null);
    L.force({ phase: 0, weather: "clear" });
    expect(L.birdNow()).toBe(false);
    expect(L.birds()).toMatchObject({ visit: false, timer: false, visits: 0 });
    L.destroy();
  });
  it("没有 WebGL：树影不摇，也不排摇的计时器", () => {
    const { L, timers } = make(() => null);
    L.refresh();
    L.pause(false);
    expect(L.sway()).toMatchObject({ timer: false, shown: false, ticks: 0 });
    expect(L.benchSway()).toBeNull();
    expect(timers.filter((t) => t.ms === Math.round(1000 / 12))).toEqual([]);
    L.destroy();
  });
  it("没有 WebGL：走 2d，litFor 回 null，#stage 不挂 lit", () => {
    const { L, stage, board } = make(() => null);
    expect(L.mode()).toBe("2d");
    expect(L.on()).toBe(false);
    expect(litFor(board)).toBeNull();
    expect(stage.on.has("lit")).toBe(false);
    expect(L.begin("x")).toBeNull();
    L.destroy();
  });
  it("软件渲染：建 context 时带 failIfMajorPerformanceCaveat，建不出来就走 2d", () => {
    // 假的「只有软件渲染」：要求不接受性能差的就给不出来
    const { L, lit } = make((opts) => (opts?.failIfMajorPerformanceCaveat ? null : {}));
    expect(lit.calls[0].opts.failIfMajorPerformanceCaveat).toBe(true);
    expect(L.mode()).toBe("2d");
    L.destroy();
  });
  it("软件渲染认得出来：渲染器名字是 SwiftShader、llvmpipe、基本显示驱动的；真显卡不算；拿不到名字不算", () => {
    const gl = (name: string | null) => ({
      RENDERER: 1,
      getExtension: () => (name === null ? null : { UNMASKED_RENDERER_WEBGL: 2 }),
      getParameter: (k: number) => (k === 2 ? name : "WebKit WebGL"),
    });
    expect(isSoftware(gl("ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)"))).toBe(true);
    expect(isSoftware(gl("llvmpipe (LLVM 15.0.7, 256 bits)"))).toBe(true);
    expect(isSoftware(gl("ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0)"))).toBe(true);
    expect(isSoftware(gl("ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)"))).toBe(false);
    expect(isSoftware(gl("ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)"))).toBe(false);
    expect(isSoftware(gl(null))).toBe(false);
  });
  it("精度：默认是产品精度（fine）；只有给了 low（地址带 ?litq=low，测试、截图用）才降", () => {
    const fine = make(() => null);
    expect(fine.L.quality()).toBe("fine");
    fine.L.destroy();
    const low = make(() => null, { quality: "low" });
    expect(low.L.quality()).toBe("low");
    low.L.destroy();
    expect(QUALITY.fine).toMatchObject({ steps: 56, dirs: 12, res: 1, sprite: 2 });
    expect(QUALITY.low.steps).toBeLessThan(QUALITY.fine.steps);
    expect(QUALITY.low.dirs).toBeLessThan(QUALITY.fine.dirs);
    expect(QUALITY.low.res).toBe(0.5);
    // 步数少了每步走远一点：最远走到的地方差不多
    expect(QUALITY.low.steps * QUALITY.low.stepMul).toBeCloseTo(QUALITY.fine.steps * QUALITY.fine.stepMul);
  });
  it("getContext 抛错也走 2d", () => {
    const { L } = make(() => {
      throw new Error("no gl");
    });
    expect(L.mode()).toBe("2d");
    L.destroy();
  });
  it("退路时影子方向照样跟着钟定的光（白天往右下）", () => {
    const { L } = make(() => null);
    const d = shadowDirAt(10, 10)!;
    expect(d[0]).toBeGreaterThan(0);
    expect(d[1]).toBeGreaterThan(0);
    L.destroy();
    expect(shadowDirAt(10, 10)).toBeNull();
  });
  it("钟：只排一个 setTimeout 到光下一次变（黄昏一档一档换）；过了 18:30 是夜里、影子从灯往外", () => {
    let now = at(12);
    const { L, timers } = make(() => null, { now: () => now });
    expect(timers).toHaveLength(1);
    expect(timers[0].ms).toBe(untilChange(at(12)));
    expect(L.time()).toBe("day");
    now = at(18, 0);
    timers[0].f();
    expect(L.time()).toBe("dusk");
    expect(timers).toHaveLength(2);
    now = at(18, 31);
    timers[1].f();
    expect(L.time()).toBe("night");
    // 夜里影子从火光往外：火在左边，右下的点影子朝右下
    const d = shadowDirAt(300, 300)!;
    expect(d[0]).toBeGreaterThan(0);
    L.destroy();
  });
  it("光影设置：「关」不走光照层、影子回到老的右下；「只跟主题」不看钟、一直晴天白天", () => {
    const modes: string[] = [];
    const { L, timers } = make(() => null, { now: () => at(22), onMode: (m: string) => modes.push(m) });
    expect(L.time()).toBe("night");
    L.setSetting("off");
    expect(L.mode()).toBe("off");
    expect(modes).toEqual(["off"]);
    expect(shadowDirAt(10, 10)).toBeNull();
    expect(L.sky()).toBeNull();
    L.setSetting("theme");
    expect(L.mode()).toBe("2d");
    expect(L.sky()).toEqual({ phase: 0, weather: "clear" });
    const n = timers.length;
    L.setSetting("theme");
    expect(timers.length).toBe(n);
    L.setSetting("bogus");
    expect(L.setting()).toBe("live");
    expect(L.time()).toBe("night");
    L.destroy();
  });
  it("城市、天气：setSky 报来就换；天气没有（null）当晴", () => {
    const { L } = make(() => null, { now: () => at(12) });
    L.setSky({ place: { lat: 30.27, lon: 120.16 }, kind: "drizzle" });
    expect(L.sky()?.weather).toBe("rain");
    L.setSky({ kind: null });
    expect(L.sky()?.weather).toBe("clear");
    // 不合法的城市当没设（按钟）
    L.setSky({ place: { lat: 999, lon: 0 } });
    expect(L.time()).toBe("day");
    L.destroy();
  });
  it("给「环境」环境声的来源：liveSky 不看光影那一项设置、带天气种类，调试页指定了就照指定的；光可能变了时 onSky 叫一遍", () => {
    const { L } = make(() => null, { now: () => at(12) });
    let n = 0;
    const off = L.onSky(() => n++);
    expect(L.liveSky()).toEqual({ phase: 0, weather: "clear", kind: null });
    L.setSky({ kind: "drizzle", place: { lat: 31.2, lon: 121.5 } });
    expect(n).toBe(1);
    expect(L.liveSky()).toMatchObject({ weather: "rain", kind: "drizzle" });
    expect(L.place()).toEqual({ lat: 31.2, lon: 121.5 });
    // 光影「只跟主题」「关」：光不下雨了，外面照样下
    L.setSetting("theme");
    expect(L.sky()).toEqual({ phase: 0, weather: "clear" });
    expect(L.liveSky()).toMatchObject({ weather: "rain", kind: "drizzle" });
    L.setSetting("off");
    expect(L.sky()).toBeNull();
    expect(L.liveSky()).toMatchObject({ weather: "rain" });
    expect(n).toBe(3);
    L.setSetting("live");
    L.force({ phase: 1, weather: "storm" });
    expect(L.liveSky()).toEqual({ phase: 1, weather: "storm", kind: null });
    expect(n).toBe(5);
    // 没显卡：不会自己闪电（雷声由环境声自己排）
    expect(L.flashing()).toBe(false);
    off();
    L.force(null);
    expect(n).toBe(5);
    L.destroy();
  });
  it("游历这一层的天：盖过实际的、让着调试指定的；「只跟主题」「关」时不管它；null 回到实际的", () => {
    const { L } = make(() => null, { now: () => at(12) });
    L.setSky({ kind: "clear" });
    L.journey({ phase: 0.75, kind: "drizzle" });
    expect(L.sky()).toEqual({ phase: 0.75, weather: "rain" });
    expect(L.journeySky()).toEqual({ phase: 0.75, weather: "rain" });
    expect(L.time()).toBe("dusk");
    // 调试指定的在最上面
    L.force({ phase: 0, weather: "snow" });
    expect(L.sky()).toEqual({ phase: 0, weather: "snow" });
    L.force(null);
    expect(L.sky()).toEqual({ phase: 0.75, weather: "rain" });
    // 「环境」环境声也跟这一层的天（带原来的种类，分得出小雨）
    expect(L.liveSky()).toEqual({ phase: 0.75, weather: "rain", kind: "drizzle" });
    // 只跟主题：照旧晴天白天；关：没有光（窗外照旧）
    L.setSetting("theme");
    expect(L.sky()).toEqual({ phase: 0, weather: "clear" });
    L.setSetting("off");
    expect(L.sky()).toBeNull();
    expect(L.liveSky()).toMatchObject({ weather: "rain", kind: "drizzle" });
    L.setSetting("live");
    expect(L.sky()).toEqual({ phase: 0.75, weather: "rain" });
    // 同一个再给一次不算变；出了游历回到实际的（中午、晴）
    L.journey({ phase: 0.75, weather: "rain" });
    L.journey(null);
    expect(L.journeySky()).toBeNull();
    expect(L.sky()).toEqual({ phase: 0, weather: "clear" });
    L.destroy();
  });
  it("调试页临时指定的光：只在内存里，盖过钟和天气；null 照实际；光影「关」时不管它", () => {
    const { L } = make(() => null, { now: () => at(12) });
    L.setSky({ kind: "rain" });
    expect(L.forced()).toBeNull();
    L.force({ phase: 0.5, weather: "storm" });
    expect(L.sky()).toEqual({ phase: 0.5, weather: "storm" });
    expect(L.time()).toBe("dusk");
    expect(L.forced()).toEqual({ phase: 0.5, weather: "storm" });
    // Cirra 又报来天气、钟走了：还是指定的那个
    L.setSky({ kind: "snow" });
    L.checkTime();
    expect(L.sky()).toEqual({ phase: 0.5, weather: "storm" });
    // 不认得的天气当晴，phase 夹在 0–1
    L.force({ phase: 3, weather: "hail" });
    expect(L.sky()).toEqual({ phase: 1, weather: "clear" });
    // 「关」时不走光照层；回「跟着」又是指定的
    L.setSetting("off");
    expect(L.sky()).toBeNull();
    L.setSetting("live");
    expect(L.sky()).toEqual({ phase: 1, weather: "clear" });
    // 照实际：回到 Cirra 报的（雪、中午）
    L.force(null);
    expect(L.forced()).toBeNull();
    expect(L.sky()).toEqual({ phase: 0, weather: "snow" });
    expect(L.setting()).toBe("live");
    L.destroy();
  });
});

describe("光照层：高度、材质的编码", () => {
  it("255 对应 hmax 像素，超了夹住", () => {
    const e = encoder(40);
    expect(e.hv(0)).toBe("rgb(0,0,0)");
    expect(e.hv(40)).toBe("rgb(255,255,255)");
    expect(e.hv(80)).toBe("rgb(255,255,255)");
    expect(e.hv(20)).toBe("rgb(128,128,128)");
    expect(e.mv(1, 0.5, 0)).toBe("rgb(255,128,0)");
  });
});

describe("光照层：坐标字的晕", () => {
  it("深字垫浅晕、浅字垫深晕", () => {
    expect(haloOf("rgb(35 28 22 / 0.62)")).toMatch(/^rgb\(250 /);
    expect(haloOf("rgb(236 226 206 / 0.5)")).toMatch(/^rgb\(18 /);
  });
  it("坐标字按底下实际的亮度挑墨：亮处深墨、暗处浅墨，晕用另一个", () => {
    expect(inkOn([200, 180, 140]).ink).toBe("rgb(35 28 22)");
    expect(inkOn([80, 62, 39]).ink).toBe("rgb(242 234 216)");
    expect(inkOn([80, 62, 39]).halo).toBe("rgb(35 28 22 / 0.32)");
  });
  it("坐标字在光照层上不透明", () => {
    expect(solid("rgb(35 28 22 / 0.62)")).toBe("rgb(35 28 22)");
    expect(solid("#2a221a")).toBe("rgb(42 34 26)");
  });
});

describe("光照层：窗外的树枝从画面外伸进来", () => {
  it("窗框是斜的：越往下右沿越靠右", () => {
    expect(windowRightAt(240)).toBeGreaterThan(windowRightAt(10));
    expect(windowRightAt(240)).toBeCloseTo(450 + 0.38 * (240 - 28.8), 6);
  });
  it("主干的根退到窗框右沿和画布右边以外，并且在枝的延长线上", () => {
    const a = 2.95;
    for (const right of [480, 700, 1400]) {
      const [sx, sy] = trunkRoot(500, 240, a, right);
      expect(sx).toBeGreaterThanOrEqual(Math.max(right, windowRightAt(sy)) + 40 - 1e-6);
      // 同一条线上：(sx - 500, sy - 240) 和 (-cos a, -sin a) 同向
      const t = (sx - 500) / -Math.cos(a);
      expect(sy).toBeCloseTo(240 - Math.sin(a) * t, 6);
    }
  });
  it("画布越宽，根退得越远", () => {
    expect(trunkRoot(500, 240, 2.95, 1400)[0]).toBeGreaterThan(trunkRoot(500, 240, 2.95, 480)[0]);
  });
});

describe("窗外的鸟：比树枝糊一点、盘面上不比树影淡", () => {
  it("鸟比枝糊，盘面上留的比树影多", () => {
    expect(BIRD_BLUR).toBeGreaterThan(BRANCH_BLUR);
    expect(BIRD_ON_BOARD).toBeGreaterThan(TREE_ON_BOARD);
    expect(BIRD_ON_BOARD).toBeLessThanOrEqual(1);
  });
  it("没有盘面那一块、或者不淡时，不算挖掉的那张", () => {
    expect(birdFadeOf(40, 30, null)).toBeNull();
    expect(birdFadeOf(40, 30, { x: 0, y: 0, w: 10, h: 10 }, 1)).toBeNull();
  });
});
