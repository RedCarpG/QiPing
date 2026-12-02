// 象棋硝烟（「L4」，web/feel-haze.js、feel-smoke.js 的 ground / streak、feel.js 的 tail、feel-lighting.js 的 sceneOf）：
// 包络和将军、吃子、终局的时机对得上；灰烬最多 32 片、位置是解析式（同一个 t 同一个样子）；「少」「关」降级；光影关、没走光照层时不起；
// 播完 0 帧、尾巴不挡终局大字和她落子。不用真时钟：rAF、时间都是假的；光照层是假的（只给 on / sky / dark）。
import { afterEach, describe, expect, it } from "vitest";
import { createFeel } from "../web/feel.js";
import { setMotionPref } from "../web/motion.js";
import { useFeel } from "../web/feel-hand.js";
import { useLighting } from "../web/feel-lighting.js";
import { checkMove } from "../web/feel-key.js";
import { xqCapture } from "../web/feel-capture.js";
import { readFileSync } from "node:fs";
import { ASH_MAX, HAZE, ashAt, drawEndHaze, ashFlakes, capHaze, checkHaze, endHaze, hazeLog, hazeOn, hazeTint } from "../web/feel-haze.js";
import { CHECK_DUR, CHECK_LESS, arriveAt, checkKind } from "../web/feel-moments.js";
import { BLACK, Game, toOf } from "../web/xiangqi-rules.js";

function fakeCanvas() {
  const grad = { addColorStop() {} };
  const g = new Proxy({} as Record<string, unknown>, {
    get: (t, k) =>
      k in t
        ? t[k as string]
        : k === "createRadialGradient" || k === "createLinearGradient"
          ? () => grad
          : k === "measureText"
            ? () => ({ width: 10, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
            : k === "getImageData"
              ? (_x: number, _y: number, w = 1, h = 1) => ({ data: new Uint8ClampedArray(Math.max(1, w * h) * 4) })
              : () => undefined,
    set: (t, k, v) => ((t[k as string] = v), true),
  });
  return { width: 0, height: 0, style: {} as Record<string, string>, getContext: () => g };
}
function fakeLoop() {
  let t = 0;
  let next: (() => void) | null = null;
  return {
    now: () => t,
    raf: (f: () => void) => ((next = f), 1),
    caf: () => void (next = null),
    step(ms: number) {
      t += ms;
      const f = next;
      next = null;
      f?.();
    },
    pending: () => next !== null,
  };
}
type Sky = { phase: number; weather: "clear" };
/** 假光照层：on（走光照层）、sky（光影关时 null）。 */
function lighting(sky: Sky | null = { phase: 0, weather: "clear" }, on = true) {
  useLighting({ on: () => on, sky: () => sky, dark: () => false, board: null });
}
function setup(motion: "normal" | "less" | "off" = "normal") {
  setMotionPref(motion);
  const loop = fakeLoop();
  const feel = createFeel({ fx: fakeCanvas(), big: fakeCanvas(), shake: [], plate: [], motion: () => motion, raf: loop.raf, caf: loop.caf, now: loop.now, dpr: () => 1 });
  feel.resize(400);
  useFeel(feel);
  const cells = new Array(90).fill(0);
  const A = {
    point: (i: number) => ({ x: (i % 9) * 40 + 20, y: Math.floor(i / 9) * 40 + 20, step: 40 }),
    draw: () => undefined,
    lift: () => undefined,
    cells: () => cells,
    size: 9,
    drops: [] as { end(): void }[],
  };
  return { loop, feel, A, cells };
}
const mv = (t: string) => (t.charCodeAt(0) - 97 + Number(t[1]) * 9) | ((t.charCodeAt(2) - 97 + Number(t[3]) * 9) << 7);
/** 车将军：开局走到车 a2e2 将（同 test/feel-e5.test.ts 的那一路）。 */
function cheCheck(s: ReturnType<typeof setup>) {
  const g = new Game({});
  for (const m of "d0e1 a6a5 e3e4 e6e5 e4e5 i6i5 e5d5 a5a4 b2b1 i5i4 a0a2 a9a8 a2e2".split(" ").map(mv)) expect(g.play(m)).toBeTruthy();
  g.pos.cells.forEach((v: number, i: number) => (s.cells[i] = v));
  const king = g.pos.kings[BLACK];
  const to = toOf(mv("a2e2"));
  const ck = checkKind(s.cells, king, to);
  return checkMove(s.A, { from: mv("a2e2") & 127, to, piece: s.cells[to], king, check: ck });
}

afterEach(() => {
  useLighting(null);
  setMotionPref("normal");
});

describe("包络（纯函数）", () => {
  it("将军：烟在力打到将身上那一刻起，约 0.3 秒最浓（「中」档 0.6），2.5 秒淡完", () => {
    for (const kind of ["che", "ma", "pao", "bing"] as const) {
      const arr = arriveAt(kind);
      expect(checkHaze(arr - 200, kind).smoke).toBe(0);
      expect(checkHaze(arr + 300, kind).smoke).toBeCloseTo(HAZE.smoke, 2);
      expect(checkHaze(HAZE.dur, kind).smoke).toBe(0);
      expect(checkHaze(HAZE.dur - 400, kind).smoke).toBeGreaterThan(0);
      // 半径从 r0 漫到 r1（兵小）
      expect(checkHaze(arr + HAZE.grow, kind).r).toBeCloseTo(kind === "bing" ? HAZE.r1Bing : HAZE.r1, 5);
    }
  });
  it("收光：最暗三成，1 秒内回来；只在力到以后", () => {
    const arr = arriveAt("che");
    let peak = 0;
    for (let t = 0; t <= HAZE.dur; t += 10) peak = Math.max(peak, checkHaze(t, "che").dim);
    expect(peak).toBeCloseTo(HAZE.dim, 5);
    expect(HAZE.dim).toBe(0.3);
    expect(checkHaze(arr - 1, "che").dim).toBe(0);
    expect(checkHaze(arr + 1000, "che").dim).toBe(0);
    expect(checkHaze(arr + HAZE.dimIn + 10, "che").dim).toBeCloseTo(HAZE.dim, 5);
  });
  it("一溜尘只有车、炮", () => {
    const at = (k: "che" | "ma" | "pao" | "bing") => checkHaze(arriveAt(k) + 50, k).dust;
    expect(at("che")).toBeGreaterThan(0.3);
    expect(at("pao")).toBeGreaterThan(0.3);
    expect(at("ma")).toBe(0);
    expect(at("bing")).toBe(0);
  });
  it("「少」：一半浓、不卷（着色器时间停住）、不收光、不扬尘，1.4 秒淡完", () => {
    const arr = arriveAt("che", "less");
    const a = checkHaze(arr + 300, "che", "less");
    expect(a.smoke).toBeCloseTo(HAZE.smoke * 0.5, 2);
    expect(a.dim).toBe(0);
    expect(a.dust).toBe(0);
    expect(a.tt).toBe(checkHaze(arr + 700, "che", "less").tt);
    expect(checkHaze(HAZE.lessDur, "che", "less").smoke).toBe(0);
  });
  it("吃子那团尘：压实那一刻起，1 秒内淡完；终局那层淡烟很淡", () => {
    expect(capHaze(-1).smoke).toBe(0);
    expect(capHaze(200).smoke).toBeGreaterThan(0.4);
    expect(capHaze(HAZE.capDur).smoke).toBe(0);
    expect(capHaze(HAZE.capDur - 1).smoke).toBeLessThan(0.01);
    expect(endHaze(0)).toBe(0);
    expect(endHaze(800)).toBeCloseTo(HAZE.end, 5);
    expect(HAZE.end).toBeLessThan(0.3);
  });
  it("颜色受光：白天窗光里偏灰白，夜里灯下边上暖", () => {
    const day = hazeTint({ phase: 0, weather: "clear" });
    const night = hazeTint({ phase: 1, weather: "clear" });
    expect(Math.max(...day.lit) - Math.min(...day.lit)).toBeLessThan(0.06);
    expect(night.lit[0] - night.lit[2]).toBeGreaterThan(0.3);
    expect(night.smoke[0]).toBeLessThan(day.smoke[0]);
    // 阴雨天受光那层偏冷
    expect(hazeTint({ phase: 0, weather: "rain" }).lit[0]).toBeLessThan(day.lit[0]);
  });
});

describe("灰烬：解析式、上限 32", () => {
  it("最多 ASH_MAX = 32 片；落子 14 片、吃子三分之一", () => {
    expect(ASH_MAX).toBe(32);
    expect(ashFlakes(100, 3)).toHaveLength(32);
    expect(ashFlakes(HAZE.ash, 3)).toHaveLength(14);
    expect(HAZE.capAsh).toBe(5);
    expect(ashFlakes(-2, 3)).toHaveLength(0);
  });
  it("同一个种子、同一个 t 结果一样；t 变了位置变；span 里都落完", () => {
    const o = { cx: 100, cy: 80, step: 40, rad: 2 };
    const a = ashFlakes(14, 7, 1800);
    const b = ashFlakes(14, 7, 1800);
    expect(a).toEqual(b);
    for (const t of [0, 200, 640, 1100]) expect(a.map((f) => ashAt(f, t, o))).toEqual(b.map((f) => ashAt(f, t, o)));
    const f = a.find((x) => x.delay < 300)!;
    const p1 = ashAt(f, 400, o)!;
    const p2 = ashAt(f, 700, o)!;
    expect(p1.x !== p2.x || p1.y !== p2.y).toBe(true);
    // 慢慢落：越往后离盘越低
    expect(p2.z).toBeLessThan(p1.z);
    for (const x of a) expect(ashAt(x, 1800 + 1, o)).toBeNull();
    expect(ashFlakes(14, 8)).not.toEqual(a);
  });
});

describe("起不起、和时刻对得上", () => {
  it("将军：和将军同一刻起一下尾巴（2.5 秒），终局大字、她落子只等将军那 1.5 秒；14 片灰烬、收光、车扬尘；播完 0 帧", () => {
    lighting();
    const s = setup();
    const before = hazeLog.checks;
    expect(cheCheck(s)).toBe(true);
    expect(hazeLog.checks).toBe(before + 1);
    expect(hazeLog.lastAsh).toBe(14);
    expect(hazeLog.lastDim).toBe(true);
    expect(hazeLog.lastDust).toBe(true);
    expect(s.feel.remaining()).toBe(CHECK_DUR);
    expect(s.feel.remaining("lead")).toBe(CHECK_DUR);
    for (let t = 0; t < 1600; t += 16) s.loop.step(16);
    expect(hazeLog.peakAsh).toBeGreaterThan(0);
    expect(hazeLog.peakAsh).toBeLessThanOrEqual(ASH_MAX);
    expect(s.feel.busy()).toBe(true);
    expect(s.feel.remaining()).toBe(0);
    for (let t = 0; t < 1000; t += 16) s.loop.step(16);
    expect(s.feel.busy()).toBe(false);
    expect(s.loop.pending()).toBe(false);
    expect(s.feel.spinning()).toBe(false);
  });
  it("隐藏、暂停（finish）跳到最后：一起停", () => {
    lighting();
    const s = setup();
    cheCheck(s);
    s.loop.step(700);
    expect(s.feel.finish()).toBe(true);
    expect(s.feel.busy()).toBe(false);
    expect(s.feel.spinning()).toBe(false);
  });
  it("「少」：只淡烟（没灰烬、不收光、不扬尘），1.4 秒；「关」都不出", () => {
    lighting();
    const l = setup("less");
    cheCheck(l);
    expect(hazeLog.lastAsh).toBe(0);
    expect(hazeLog.lastDim).toBe(false);
    expect(hazeLog.lastDust).toBe(false);
    expect(l.feel.remaining()).toBe(CHECK_LESS);
    const n = hazeLog.checks;
    const o = setup("off");
    expect(hazeOn("off")).toBe(false);
    cheCheck(o);
    expect(hazeLog.checks).toBe(n);
    expect(o.feel.busy()).toBe(false);
  });
  it("光影设置「关」、没走光照层（2d 退路）、没有光照层：不起", () => {
    for (const set of [() => lighting(null), () => lighting({ phase: 0, weather: "clear" }, false), () => useLighting(null)]) {
      set();
      const s = setup();
      const n = hazeLog.checks;
      expect(hazeOn()).toBe(false);
      cheCheck(s);
      expect(hazeLog.checks).toBe(n);
      expect(s.feel.remaining()).toBe(CHECK_DUR);
    }
  });
  it("吃子：碎的那一下里扬尘（同一下，不另起）；「少」不扬", () => {
    lighting();
    const s = setup();
    const n = hazeLog.caps;
    expect(xqCapture(s.A, { cell: 40, piece: 6 })).not.toBeNull();
    expect(hazeLog.caps).toBe(n + 1);
    expect(hazeLog.lastAsh).toBe(HAZE.capAsh);
    const l = setup("less");
    xqCapture(l.A, { cell: 40, piece: 6 });
    expect(hazeLog.caps).toBe(n + 1);
  });
  it("终局：那层淡烟画在大字层最底下；只象棋（main.js 传 haze）、动效正常、光影开着时画", () => {
    lighting();
    const big = fakeCanvas().getContext();
    const c = (motion: string) => ({ motion, W: 400, H: 440, big: { g: big } });
    expect(drawEndHaze(c("normal"), 100)).toBe(false);
    expect(drawEndHaze(c("normal"), 600)).toBe(true);
    expect(drawEndHaze(c("less"), 600)).toBe(false);
    expect(drawEndHaze({ ...c("normal"), big: null }, 600)).toBe(false);
    lighting(null);
    expect(drawEndHaze(c("normal"), 600)).toBe(false);
    // 五子棋、围棋不加：main.js 只在象棋时传 haze，playEnd 只在 haze 时画
    const main = readFileSync(new URL("../web/main.js", import.meta.url), "utf8");
    expect(main).toMatch(/playEnd\(feel, \{[^}]*haze: S\.kind === "xiangqi"/);
    const end = readFileSync(new URL("../web/feel-end.js", import.meta.url), "utf8");
    expect(end).toMatch(/if \(haze\) drawEndHaze\(c, t - lead\)/);
  });
  it("五子棋、围棋不起：硝烟只从象棋的将军、吃子、终局叫", () => {
    for (const f of ["feel-hand.js", "board-view.js", "go-board-view.js", "go-play.js", "feel-end.js"]) {
      const src = readFileSync(new URL(`../web/${f}`, import.meta.url), "utf8");
      expect(src.includes("xqCheckHaze") || src.includes("capHazePart")).toBe(false);
    }
  });
});
