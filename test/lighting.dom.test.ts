// 光照层（web/feel-lighting.js）在真页面里（本机默认走显卡，拿不到显卡退回 swiftshader，test/screens/launch.mjs）
//   - 走光照层时（地址带 ?litsoft：无头 Chromium 是 swiftshader 软件渲染，带它才照算）：同一局面算两次结果一样（整张光照画布逐像素一样）；
//     静着 0 次 rAF、不再合成、不再算光；鼠标悬着、光标这些记号变了也不重算光；下一手只合成、算光几次，落定以后又静了；
//     动效「关」、prefers-reduced-motion 照旧（下子不排 rAF）；钟跨过 18 点换成夜里、重算一次光。
//   - 退路：没有 WebGL（getContext("webgl") 回 null）、软件渲染（不带 ?litsoft 的 swiftshader：开了 --enable-unsafe-swiftshader 时
//     failIfMajorPerformanceCaveat 照样建得出来，靠渲染器的名字认出来）
//     都走 2d：#stage 不挂 lit，棋盘照老样子全画在 #board 上。
// 要无头 Chromium（Playwright）：装了才跑，没装整组跳过。时间用 Playwright 的假时钟（install 后 pauseAt）。
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser, launchSoft } from "./screens/launch.mjs";
import { pauseClock, serveWeb, type Browser, type Page, pw, stageOff, stageScale } from "./dom-setup.js";

declare const window: any;
declare const document: any;
declare const HTMLCanvasElement: any;
declare const getComputedStyle: any;
declare const Image: any;

const PREFS = { collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal" };
const mv = (t: string) => (t.charCodeAt(0) - 97 + Number(t[1]) * 9) | ((t.charCodeAt(2) - 97 + Number(t[3]) * 9) << 7);

let server: Server;
let browser: Browser;
/** 测「软件渲染走退路」用的 swiftshader 浏览器（用到才起）。 */
let soft: Browser | null = null;
/** 光照层开着要往地址里加的（显卡时 ""，swiftshader 时 litsoft&litq=low）。 */
let litQuery = "";
let gpu = false;
let base = "";

describe.skipIf(!pw)("光照层（页面）", () => {
  /**
   * 鼠标挪开、手上不拿子。以前挪到窗口左下角就行；「子一直拿在手上」起那里是桌面，子跟着光标、弹簧落定前还要跑十几帧 rAF，
   * 这里测「静着不排 rAF」，所以挪到左上「枰」那枚按钮上（按钮不算桌面，不拿子）。
   */
  const away = async (page: Page) => {
    const b = await (await page.$("#menubtn"))?.boundingBox();
    await page.mouse.move(b ? b.x + b.width / 2 : 2, b ? b.y + b.height / 2 : 2);
  };
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    // 本机默认走显卡（光照层本来就走 gl、产品精度）；拿不到显卡退回 swiftshader + ?litsoft&litq=low（test/screens/launch.mjs）
    const b = await launchBrowser(pw!.chromium, { lit: true });
    browser = b.browser;
    litQuery = b.litQuery;
    gpu = b.gpu;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    await soft?.close();
    server?.close();
  });

  async function open({ prefs = {}, soft: soft_ = true, noGl = false, at = "2026-11-22T12:00:00", reduce = false, realSize = false, stills = false }: { prefs?: Record<string, unknown>; soft?: boolean; noGl?: boolean; at?: string; reduce?: boolean; realSize?: boolean; stills?: boolean } = {}) {
    // 能测到要测的东西的最小窗口（720 × 480 也是宽版式）、1 倍像素：软件渲染算一次光、合成都便宜。
    // 本机跑这一组用 --maxWorkers=1：每个 swiftshader 的浏览器约 1 GB
    // soft: false 是测退路：另起一个 swiftshader 的浏览器，地址不带 litsoft
    if (!soft_ && !soft) soft = await launchSoft(pw!.chromium);
    const page = await (soft_ ? browser : soft!).newPage({ viewport: { width: 720, height: 480 }, deviceScaleFactor: 1 });
    if (reduce) await page.emulateMedia({ reducedMotion: "reduce" });
    if (realSize) await stageOff(page);
    if (noGl)
      await page.addInitScript(() => {
        const get = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (this: any, type: string, ...rest: any[]) {
          return type === "webgl" || type === "webgl2" || type === "experimental-webgl" ? null : get.call(this, type, ...rest);
        } as any;
      });
    await pauseClock(page, new Date(new Date(at).getTime() + 1000));
    // 显卡：地址什么都不带（光照层走 gl、产品精度）。swiftshader：?litsoft&litq=low（测试精度；这一组断言的是算没算、
    // 算几次、两次一不一样，低精度照样测得到）。测退路（soft: false）：swiftshader、不带 litsoft
    await page.goto(`${base}?${soft_ ? litQuery : "litq=low"}${stills ? "&stills" : ""}`);
    await page.waitForFunction(() => !!window.__deliver);
    await page.evaluate((p: unknown) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), { ...PREFS, ...prefs });
    await page.evaluate(() => document.fonts.ready);
    // 木纹贴图（web/feel-wood.js）是后台读的，读好了会重画一次：等它读好（或读不到）再开始比
    for (let i = 0; i < 200; i++) {
      // 写成字符串：vitest 会改写测试文件里的 import()
      const st = await page.evaluate('import("./feel-wood.js").then((m) => m.woodStats().state)');
      if (st !== "loading" && st !== "idle") break;
      await new Promise((r) => setTimeout(r, 25));
    }
    await page.clock.runFor(50);
    await page.evaluate(() => {
      window.__rafN = 0;
      const raf = window.requestAnimationFrame.bind(window);
      // 记谱那张纸每次重画补一回滚到底（一次性的版面修正，不是动画）、杯上的热气（web/tea-steam.js，有人在跟前时一直在冒，自己一圈）：不算
      window.requestAnimationFrame = (fn: any) => (/renderPanel|tea-steam/.test(new Error().stack || "") || window.__rafN++, raf(fn));
    });
    return page;
  }
  /** 摆好的局面落定：不让假时钟一帧帧推动画（软件渲染下每帧都要合成整页），直接 finish() 跳到最后。 */
  async function settle(page: Page) {
    // 盘边那一行按钮换一套的淡入淡出（element.animate）走真时间、不归假时钟：播完会把字重刻进光照层、再合成一次，
    // 落在后面数次数的中间就多一次。先把有限长的都播完（无限循环的 finish() 会抛错，跳过）
    await page.evaluate(() => document.getAnimations().forEach((a: any) => a.effect?.getComputedTiming().endTime !== Infinity && a.finish()));
    await page.evaluate(() => (window.__boardGamesHush(), window.__boardGamesFeel.finish()));
    await page.clock.runFor(100);
    await page.evaluate(() => (window.__boardGamesHush(), window.__boardGamesFeel.finish()));
    // 摆的局面你执白、新局页上你执黑：两只罐提起来换位（web/bowl-swap.js，rAF 照假时钟走，finish() 管不到）。
    // 换完罐放回光照层要重算一次光、合成一次，再淡掉 #props-fly：等这一整下做完（#props-fly 藏起来）再开始数
    for (let i = 0; i < 40 && !(await page.evaluate(() => document.getElementById("props-fly").hidden)); i++) await page.clock.runFor(100);
    expect(await page.evaluate(() => document.getElementById("props-fly").hidden)).toBe(true);
    await away(page);
    await page.clock.runFor(100);
  }
  /** 动画跳到最后（只在要断言的时刻停）。 */
  const skip = async (page: Page) => {
    await page.evaluate(() => (window.__boardGamesHush(), window.__boardGamesFeel.finish()));
    await page.clock.runFor(100);
  };
  const stats = (page: Page) => page.evaluate(() => window.__boardGamesLighting.stats());
  const mode = (page: Page) => page.evaluate(() => ({ mode: window.__boardGamesLighting.mode(), lit: document.getElementById("stage").classList.contains("lit") }));
  /** 整张光照画布（逐像素比）。 */
  const snap = (page: Page) => page.evaluate(() => document.getElementById("lit").toDataURL("image/png"));
  /** 两张光照画布差多少（每个通道 0–255）：最大差、平均差、差 > 8 的像素占多少。 */
  const diff = (page: Page, a: string, b: string) =>
    page.evaluate(
      async ([x, y]: string[]) => {
        const load = async (u: string) => {
          const im = new Image();
          im.src = u;
          await im.decode();
          const c = document.createElement("canvas");
          c.width = im.width;
          c.height = im.height;
          const g = c.getContext("2d");
          g.drawImage(im, 0, 0);
          return g.getImageData(0, 0, c.width, c.height).data;
        };
        const [p, q] = await Promise.all([load(x), load(y)]);
        let max = 0;
        let sum = 0;
        let big = 0;
        for (let i = 0; i < p.length; i += 4) {
          let m = 0;
          for (let k = 0; k < 3; k++) {
            const d = Math.abs(p[i + k] - q[i + k]);
            sum += d;
            if (d > m) m = d;
          }
          if (m > max) max = m;
          if (m > 8) big++;
        }
        return { max, mean: sum / ((p.length / 4) * 3), big: big / (p.length / 4) };
      },
      [a, b],
    );
  const setup = (page: Page, game: string) =>
    page.evaluate(
      ([g, xq]: [string, number[]]) => {
        if (g === "gomoku") window.__boardGamesSetup([112, 113, 128, 96, 127]);
        if (g === "go") window.__boardGamesSetup([40, 41, 30, 50], { game: "go", size: 9 });
        if (g === "xiangqi") window.__boardGamesSetup(xq, { game: "xiangqi" });
        window.__boardGamesHush();
      },
      [game, "h2e2 h9g7 h0g2 i9h9".split(" ").map(mv)],
    );

  it.each(["gomoku", "go", "xiangqi"])("%s：走光照层；同一局面算两次，整张图逐像素一样；静着 0 次 rAF、不再算", { timeout: 120_000 }, async (game) => {
    // 动效「少」：窗外的树影不摇（动效「正常」时每秒摇 12 回，隔几秒的两张图本来就不一样），这里比的是同一个光算两次
    // 按真实窗口排（不缩放）：固定画面把 1600 × 900 缩到这个小窗口时，围棋那一局作废缓存重算后约 0.07% 的像素差 > 8
    // （从固定画面那次改动起才有，五子棋、象棋没有）；这一条比的是同一个光算两次，缩放的事不在这里测
    const page = await open({ prefs: { game, motion: "less" }, realSize: true });
    await setup(page, game);
    await settle(page);
    expect(await mode(page)).toEqual({ mode: "gl", lit: true });
    expect(await page.evaluate(() => window.__boardGamesLighting.quality())).toBe(gpu ? "fine" : "low");
    expect((await page.evaluate(() => window.__boardGamesLighting.sway())).timer).toBe(false);
    // 象棋画完盘面闲下来预热一次子的小图（一批、不排 rAF、不算光）：等它做完再数，之后什么都不再算
    await page.clock.runFor(1500);
    const a = await snap(page);
    const s0 = await stats(page);
    expect(s0.composes).toBeGreaterThan(0);
    // 静着：3 秒里不排 rAF、不合成、不算光
    const f0 = await page.evaluate(() => window.__rafN);
    await page.clock.runFor(3000);
    expect(await page.evaluate(() => window.__rafN)).toBe(f0);
    expect(await stats(page)).toEqual(s0);
    // 侧边栏重画、棋盘重画同一个局面：不重算
    await page.evaluate(() => window.__boardGamesHush());
    await page.clock.runFor(200);
    expect((await stats(page)).composes).toBe(s0.composes);
    // 强制作废缓存、重画同一个局面（根上的 style 变了：页面当换主题处理，光照层作废缓存、棋盘重画）：再算一次，结果逐像素一样
    await page.evaluate(() => document.documentElement.style.setProperty("--lit-test", "1"));
    await page.clock.runFor(50);
    expect((await stats(page)).composes).toBe(s0.composes + 1);
    const b = await snap(page);
    // swiftshader 逐像素一样；显卡的驱动算浮点有一点点抖（实测最大差 1–4、平均 0.00005），只许这么点：没有一个像素差 > 8
    if (!gpu) expect(b).toBe(a);
    else {
      const d = await diff(page, a, b);
      // 不卡单个像素的最大差：桌上多了两只棋罐以后，个别像素的抖跟着机器忙不忙变：
      // 闲时 18、满负载时 36，DEV 上没改代码也一样），可差 > 8 的一直只有 1–2 个像素（约 35 万个里）、平均差 0.0002。
      // 真算错了是大片变：差 > 8 的不超过万分之一、平均差 < 0.01
      expect(d.big).toBeLessThanOrEqual(0.0001);
      expect(d.mean).toBeLessThan(0.01);
    }
    await page.close();
  });

  it("记号变了（鼠标悬着、光标）不重算光；下一手只算几次，落定以后又静了", { timeout: 120_000 }, async () => {
    const page = await open();
    await setup(page, "gomoku");
    await settle(page);
    const s0 = await stats(page);
    const box = await (await page.$("#board")).boundingBox();
    const [hx, hy] = await page.evaluate((c: number) => window.__boardGamesPointOf(c), 140);
    const k = await stageScale(page);
    await page.mouse.move(box.x + hx * k, box.y + hy * k);
    await page.clock.runFor(300);
    await page.keyboard.press("ArrowLeft");
    await page.clock.runFor(100);
    expect((await stats(page)).composes).toBe(s0.composes);
    // 下一手：拿起、落下、放回棋盘，合成几次；落定以后不再动
    await page.mouse.click(box.x + hx * k, box.y + hy * k);
    await page.evaluate(() => window.__boardGamesHush());
    await page.clock.runFor(200);
    await skip(page);
    const s1 = await stats(page);
    expect(s1.composes).toBeGreaterThan(s0.composes);
    expect(s1.composes - s0.composes).toBeLessThanOrEqual(4);
    // 落下来的那颗、被震的邻子在效果层上用的是光照层按那一点的光算好的小图（不是 2D 的材质图）
    expect(s1.sprites).toBeGreaterThan(s0.sprites);
    await away(page);
    await page.clock.runFor(300);
    const s2 = await stats(page);
    const f0 = await page.evaluate(() => window.__rafN);
    await page.clock.runFor(3000);
    expect(await page.evaluate(() => window.__rafN)).toBe(f0);
    expect(await stats(page)).toEqual(s2);
    await page.close();
  });

  it.each([
    ["动效「关」", { prefs: { motion: "off" } }],
    ["prefers-reduced-motion", { reduce: true }],
  ])("%s：照旧，下子不排 rAF；光照层照算", { timeout: 120_000 }, async (_name, o: any) => {
    const page = await open(o);
    await setup(page, "gomoku");
    await settle(page);
    expect((await mode(page)).mode).toBe("gl");
    const s0 = await stats(page);
    const f0 = await page.evaluate(() => window.__rafN);
    const box = await (await page.$("#board")).boundingBox();
    const [x, y] = await page.evaluate((c: number) => window.__boardGamesPointOf(c), 140);
    const k = await stageScale(page);
    await page.mouse.click(box.x + x * k, box.y + y * k);
    await page.evaluate(() => window.__boardGamesHush());
    // 「关」不排 rAF，推多久都便宜；「少」会自己播完停下（这一条要看它自己停）
    await page.clock.runFor(1500);
    expect(await page.evaluate(() => window.__boardGamesFeel.spinning())).toBe(false);
    if (o.prefs?.motion === "off") expect(await page.evaluate(() => window.__rafN)).toBe(f0);
    expect((await stats(page)).composes).toBeGreaterThan(s0.composes);
    await page.close();
  });

  const lightApi = (page: Page) => page.evaluate(() => ({ time: window.__boardGamesLighting.time(), sky: window.__boardGamesLighting.sky(), mode: window.__boardGamesLighting.mode(), over: window.__boardGamesLighting.overlays() }));
  const sky = (page: Page, place: unknown, weather: unknown) => page.evaluate(([p, w]: unknown[]) => window.__deliver({ type: "sky", place: p, weather: w }), [place, weather]);

  it("钟走到黄昏、夜里每换一档只重算一次光（不重新合成），旧画面 2 秒淡掉，不排 rAF", { timeout: 120_000 }, async () => {
    // 动效「少」：这一条把假时钟往前拨 80 分钟，平时会漂的浮尘（每秒 15 回的定时器）要一回回跑完，会超时；
    // 「少」时那一层不转，换光、淡变照旧（淡变只在「关」时没有）
    const page = await open({ at: "2026-11-22T17:20:00", prefs: { motion: "less" } });
    await setup(page, "gomoku");
    await settle(page);
    expect((await lightApi(page)).time).toBe("day");
    const day = await snap(page);
    const s0 = await stats(page);
    const f0 = await page.evaluate(() => window.__rafN);
    // 开局收起新局笺时已经淡过一次（笺开着时不画窗影，收起淡回来），只数这以后的
    const fades0 = (await lightApi(page)).over.fades;
    // 17:35：黄昏第一档
    await page.clock.runFor(15 * 60_000);
    let l = await lightApi(page);
    expect(l.time).toBe("dusk");
    const s1 = await stats(page);
    expect(s1.renders).toBe(s0.renders + 1);
    expect(s1.composes).toBe(s0.composes);
    // 换档那一刻（17:33）淡了一次，2 秒后已经拿掉
    expect(l.over.fades).toBe(fades0 + 1);
    expect(l.over.fade).toBe(false);
    // 18:40：夜里；一路一档一档换过来，没有重新合成
    await page.clock.runFor(65 * 60_000);
    l = await lightApi(page);
    expect(l.time).toBe("night");
    // 换光不重新合成；只有一次：浅色桌面到了夜里，盘边那一行按钮的字不再刻进盘边（main.js 的 carveSlips、litNight），刻的字撤掉要合成一次
    expect((await stats(page)).composes).toBe(s0.composes + 1);
    expect(await page.evaluate(() => window.__rafN)).toBe(f0);
    expect(await snap(page)).not.toBe(day);
    await page.close();
  });

  it("黄昏的光：窗光和火光都算、混着，和白天、夜里都不一样", { timeout: 120_000 }, async () => {
    const page = await open({ at: "2026-11-22T18:00:00" });
    await setup(page, "gomoku");
    await settle(page);
    expect((await lightApi(page)).sky).toEqual({ phase: 0.5, weather: "clear" });
    const dusk = await snap(page);
    await page.evaluate(() => window.__boardGamesLighting.bench(1, "day"));
    const day = await snap(page);
    await page.evaluate(() => window.__boardGamesLighting.bench(1, "night"));
    const night = await snap(page);
    expect((await diff(page, dusk, day)).big).toBeGreaterThan(0.05);
    expect((await diff(page, dusk, night)).big).toBeGreaterThan(0.05);
    await page.close();
  });

  it("天气：雨来了交叉淡变、换窗光；天气没有（没给权限）当晴；有城市按太阳", { timeout: 120_000 }, async () => {
    const page = await open({ at: "2026-11-22T12:00:00" });
    await setup(page, "gomoku");
    await settle(page);
    const clear = await snap(page);
    const s0 = await stats(page);
    await sky(page, null, "drizzle");
    let l = await lightApi(page);
    expect(l.sky).toEqual({ phase: 0, weather: "rain" });
    expect(l.over.fade).toBe(true);
    expect((await stats(page)).renders).toBe(s0.renders + 1);
    expect((await stats(page)).composes).toBe(s0.composes);
    const rain = await snap(page);
    expect((await diff(page, clear, rain)).big).toBeGreaterThan(0.05);
    // 同样的天气再报一次：不重算
    await sky(page, null, "rain");
    expect((await stats(page)).renders).toBe(s0.renders + 1);
    await sky(page, null, null);
    expect((await lightApi(page)).sky).toEqual({ phase: 0, weather: "clear" });
    // 城市在那一刻是半夜的经度上（赤道，太阳在脚底下）：按太阳，是夜里。不管跑测试的机器在哪个时区
    const h = new Date("2026-11-22T12:00:00").getUTCHours();
    await sky(page, { lat: 0, lon: ((540 - h * 15) % 360) - 180 }, null);
    expect((await lightApi(page)).time).toBe("night");
    await page.close();
  });

  it("雷雨：偶尔一闪（20–60 秒）不排 rAF；动效「关」、暂停时不闪", { timeout: 120_000 }, async () => {
    const page = await open({ at: "2026-11-22T12:00:00" });
    await setup(page, "gomoku");
    await settle(page);
    await sky(page, null, "storm");
    await page.clock.runFor(2100);
    let l = await lightApi(page);
    expect(l.over.flashTimer).toBe(true);
    const f0 = await page.evaluate(() => window.__rafN);
    await page.clock.runFor(61_000);
    l = await lightApi(page);
    expect(l.over.flashes).toBeGreaterThanOrEqual(1);
    expect(await page.evaluate(() => window.__rafN)).toBe(f0);
    // 动效「关」：不闪
    await page.evaluate(() => window.__deliver({ type: "prefs", prefs: { motion: "off" }, talkLevel: "normal" }));
    const n = (await lightApi(page)).over.flashes;
    await page.clock.runFor(130_000);
    expect((await lightApi(page)).over.flashes).toBe(n);
    // 动效回来，宿主暂停：不排闪电
    await page.evaluate(() => window.__deliver({ type: "prefs", prefs: { motion: "normal" }, talkLevel: "normal" }));
    await page.evaluate(() => window.__pause());
    expect((await lightApi(page)).over.flashTimer).toBe(false);
    await page.close();
  });

  it("入场停着等你挑：不等第一遍光，签先能点、糊着的棋桌盖着；这时挑了，光算好才收走入场", { timeout: 60_000 }, async () => {
    const page = await browser.newPage({ viewport: { width: 720, height: 480 }, deviceScaleFactor: 1 });
    await pauseClock(page, new Date("2026-11-22T12:00:01"));
    await page.goto(`${base}?${litQuery}&entrance`);
    await page.waitForFunction(() => !!window.__deliver);
    const look = () => {
      const e = document.getElementById("boot");
      return { wait: e.classList.contains("wait"), veil: e.classList.contains("boot-swap"), gone: e.classList.contains("gone"), composes: window.__boardGamesLighting.stats().composes };
    };
    const first = await page.evaluate(
      ([p, fn]: [unknown, string]) => {
        window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" });
        const at = window.eval(`(${fn})()`);
        document.querySelector('.boot-pick[data-pick="gomoku"]').click();
        return [at, window.eval(`(${fn})()`)];
      },
      [PREFS, look.toString()] as [unknown, string],
    );
    expect(first[0]).toEqual({ wait: true, veil: true, gone: false, composes: 0 });
    expect(first[1]).toEqual({ wait: true, veil: true, gone: false, composes: 0 });
    await page.waitForFunction(() => document.getElementById("boot").classList.contains("gone"));
    expect((await page.evaluate(look)).composes).toBeGreaterThan(0);
    await page.close();
  });

  it("棋桌还糊着就挑别的棋：马上有点上了的样子，光只照新的那种算一遍，算好才收走", { timeout: 60_000 }, async () => {
    const page = await browser.newPage({ viewport: { width: 720, height: 480 }, deviceScaleFactor: 1 });
    await pauseClock(page, new Date("2026-11-22T12:00:01"));
    await page.goto(`${base}?${litQuery}&entrance`);
    await page.waitForFunction(() => !!window.__deliver);
    const first = await page.evaluate((p) => {
      window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" });
      document.querySelector('.boot-pick[data-pick="go"]').click();
      const e = document.getElementById("boot");
      return { picking: e.classList.contains("picking"), settling: e.classList.contains("settling"), last: document.querySelector(".boot-pick.last").dataset.pick, say: getComputedStyle(document.querySelector(".boot-say")).opacity, composes: window.__boardGamesLighting.stats().composes };
    }, PREFS);
    expect(first).toEqual({ picking: true, settling: true, last: "go", say: "1", composes: 0 });
    await page.waitForFunction(() => document.getElementById("boot").classList.contains("gone"));
    expect((await stats(page)).composes).toBe(1);
    expect(await page.evaluate(() => document.documentElement.dataset.game)).toBe("go");
    await page.close();
  });

  it("新局页上闲着时先画好开局以后的窗影：点「开始」、棋盘滑到正中，不再画窗影", { timeout: 60_000 }, async () => {
    const page = await open();
    await page.clock.runFor(4000);
    const before = (await stats(page)).gobos;
    const x0 = await page.evaluate(() => window.__boardGamesLighting.geometry().bx);
    expect(before).toBeGreaterThan(0);
    await page.evaluate(() => document.getElementById("sheet-go").click());
    for (let i = 0; i < 20; i++) await page.clock.runFor(200);
    expect(await page.evaluate(() => window.__boardGamesLighting.geometry().bx)).toBeGreaterThan(x0);
    expect((await stats(page)).gobos).toBe(before);
    await page.close();
  });

  it("换棋种：旧桌一直不透明，不透出底下浅色的纸；新桌在底下摆好了就是全的", { timeout: 60_000 }, async () => {
    const page = await open();
    await settle(page);
    // 摆新盘那一段不当场等显卡读回（读进缓冲的不算）：等的时候主线程停着
    await page.evaluate(() => {
      const proto = window.WebGL2RenderingContext.prototype;
      const raw = proto.readPixels;
      window.__syncReads = 0;
      proto.readPixels = function (...a: any[]) {
        if (a[6] && typeof a[6] === "object") window.__syncReads++;
        return raw.apply(this, a);
      };
    });
    await page.evaluate(() => document.querySelectorAll(".kinds button")[1].click());
    const op = (sel: string) => page.evaluate((s: string) => window.getComputedStyle(document.querySelector(s)).opacity, sel);
    await page.evaluate(() => document.querySelector(".bs-ghost").getAnimations().forEach((a: any) => (a.pause(), (a.currentTime = 900))));
    expect(await op(".bs-ghost")).toBe("1");
    for (let i = 0; i < 40 && !(await page.evaluate(() => document.getElementById("wrap").classList.contains("bs-in"))); i++) await page.clock.runFor(50);
    expect(await page.evaluate(() => document.getElementById("wrap").classList.contains("bs-in"))).toBe(true);
    expect(await op("#wrap")).toBe("1");
    expect(await page.evaluate(() => window.__syncReads)).toBe(0);
    await page.close();
  });

  it("换棋种：没人动的时候先备好另外两种棋的画面，不告诉插件、桌面还是原来那种；点下去淡入的时候一点光都不算，淡完才摆", { timeout: 120_000 }, async () => {
    const page = await open({ stills: true });
    await settle(page);
    const sent = await page.evaluate(() => window.__sent.length);
    const stills = () => page.evaluate(() => window.__boardGamesStills());
    // 盖着的一直都看得见一份上沿：抄本和真的不会同时没有
    let blank = 0;
    for (let i = 0; i < 300 && !((await stills()).ready.length === 2 && !(await stills()).covers); i++) {
      await page.clock.runFor(100);
      if (await page.evaluate(() => document.getElementById("bar").classList.contains("bs-bare") && !document.querySelector(".bs-cover#bar:not(.gone)"))) blank++;
    }
    expect(blank).toBe(0);
    expect(await stills()).toEqual({ ready: ["go", "xiangqi"], dry: false, covers: 0 });
    const now = () => page.evaluate(() => ({ game: document.documentElement.dataset.game, on: document.querySelector("#kinds .on").dataset.k, ghosts: document.querySelectorAll(".bs-ghost").length, wrap: document.getElementById("wrap").className, bar: document.getElementById("bar").classList.contains("bs-bare") }));
    expect(await now()).toEqual({ game: "gomoku", on: "gomoku", ghosts: 0, wrap: "", bar: false });
    expect(await page.evaluate((n: number) => window.__sent.slice(n).map((m: any) => m.type), sent)).toEqual([]);
    await page.evaluate(() => window.dispatchEvent(new window.PointerEvent("pointermove")));
    const s0 = await stats(page);
    await page.evaluate(() => document.querySelectorAll(".kinds button")[1].click());
    await page.clock.runFor(450);
    expect(await now()).toEqual({ game: "gomoku", on: "go", ghosts: 1, wrap: "bs-under", bar: false });
    const s1 = await stats(page);
    expect([s1.renders, s1.composes, s1.sprites]).toEqual([s0.renders, s0.composes, s0.sprites]);
    for (let i = 0; i < 30 && (await now()).ghosts; i++) await page.clock.runFor(100);
    expect(await now()).toEqual({ game: "go", on: "go", ghosts: 0, wrap: "", bar: false });
    // 离开的那种也存下了
    expect((await stills()).ready).toEqual(["gomoku", "xiangqi"]);
    await page.close();
  });

  it("预演到一半动了鼠标：马上摆回原来那种，盖着的抄本收干净", { timeout: 120_000 }, async () => {
    const page = await open({ stills: true });
    await settle(page);
    const kind = () => page.evaluate(() => document.documentElement.dataset.game);
    for (let i = 0; i < 300 && (await kind()) === "gomoku"; i++) await page.clock.runFor(20);
    expect(await kind()).not.toBe("gomoku");
    await page.evaluate(() => window.dispatchEvent(new window.PointerEvent("pointermove")));
    expect(await kind()).toBe("gomoku");
    await page.clock.runFor(1200);
    expect(await page.evaluate(() => [window.__boardGamesStills().covers, document.querySelectorAll(".bs-ghost").length, document.getElementById("bar").classList.contains("bs-bare")])).toEqual([0, 0, false]);
    await page.close();
  });

  it("光影「关」：不走光照层，棋盘照老样子画；「跟着时间天气」再开回来", { timeout: 120_000 }, async () => {
    const page = await open({ prefs: { lighting: "off" } });
    await setup(page, "gomoku");
    await settle(page);
    expect(await mode(page)).toEqual({ mode: "off", lit: false });
    await page.evaluate(() => window.__deliver({ type: "prefs", prefs: { lighting: "live" }, talkLevel: "normal" }));
    await settle(page);
    expect(await mode(page)).toEqual({ mode: "gl", lit: true });
    expect((await stats(page)).composes).toBeGreaterThan(0);
    await page.close();
  });

  it("退路：软件渲染（不带 ?litsoft）走 2d，棋盘照老样子画在 #board 上", { timeout: 60_000 }, async () => {
    const page = await open({ soft: false });
    await setup(page, "gomoku");
    await settle(page);
    expect(await mode(page)).toEqual({ mode: "2d", lit: false });
    expect(await page.evaluate(() => getComputedStyle(document.getElementById("lit")).display)).toBe("none");
    expect(await stats(page)).toEqual({ renders: 0, renderMs: 0, composes: 0, composeMs: 0, sprites: 0, spriteReads: 0, gobos: 0 });
    // 子画在 #board 上（中间那颗黑子的位置不透明）
    const alpha = await page.evaluate(() => {
      const c = document.getElementById("board");
      const [x, y] = window.__boardGamesPointOf(112);
      const d = window.devicePixelRatio || 1;
      return c.getContext("2d").getImageData(Math.round(x * d), Math.round(y * d), 1, 1).data[3];
    });
    expect(alpha).toBe(255);
    await page.close();
  });

  it("效果层的子用打过光的小图；象棋吃子（走着的车、碎块）也是；退路时不用", { timeout: 120_000 }, async () => {
    const page = await open({ prefs: { game: "xiangqi" } });
    await page.evaluate((m: number[]) => (window.__boardGamesSetup(m, { game: "xiangqi" }), window.__boardGamesHush()), "h2e2 h7h3 i0i1 a6a5 i1h1 a5a4".split(" ").map(mv));
    await settle(page);
    const s0 = await stats(page);
    const sq = (t: string) => t.charCodeAt(0) - 97 + Number(t[1]) * 9;
    await page.evaluate(([a, b]: number[]) => (window.__boardGamesXqTry(a, b), window.__boardGamesHush()), [sq("h1"), sq("h3")]);
    await page.clock.runFor(100);
    const s1 = await stats(page);
    expect(s1.sprites).toBeGreaterThan(s0.sprites);
    // 跳到最后、静下来：闲时把盘上的子预热一遍（新到那一格的车），以后不再画小图、不排 rAF
    await skip(page);
    await page.clock.runFor(1500);
    const s2 = await stats(page);
    const f0 = await page.evaluate(() => window.__rafN);
    await page.clock.runFor(3000);
    expect(await stats(page)).toEqual(s2);
    expect(await page.evaluate(() => window.__rafN)).toBe(f0);
    await page.close();
    // 退路：同一步走完，一张打过光的小图都不画
    const off = await open({ prefs: { game: "xiangqi" }, soft: false });
    await off.evaluate((m: number[]) => (window.__boardGamesSetup(m, { game: "xiangqi" }), window.__boardGamesHush()), "h2e2 h7h3 i0i1 a6a5 i1h1 a5a4".split(" ").map(mv));
    await settle(off);
    await off.evaluate(([a, b]: number[]) => (window.__boardGamesXqTry(a, b), window.__boardGamesHush()), [sq("h1"), sq("h3")]);
    await off.clock.runFor(300);
    await skip(off);
    expect((await stats(off)).sprites).toBe(0);
    await off.close();
  });

  it("小图成批算（只读回一次）和一颗一颗算一样", { timeout: 120_000 }, async () => {
    const page = await open({ prefs: { game: "xiangqi" } });
    await settle(page);
    const r = await page.evaluate(() => {
      const L = window.__boardGamesLighting;
      // 两颗不一样的子（底色、高度不同），摆在盘上两处
      const spec = (key: string, col: string, hh: number, at: number[]) => ({
        key,
        r: 14,
        at,
        albedo: (g: any, x: number, y: number, rr: number) => ((g.fillStyle = col), g.beginPath(), g.arc(x, y, rr, 0, Math.PI * 2), g.fill()),
        relief: (hg: any, _mg: any, e: any, top: number, x: number, y: number, rr: number) => ((hg.fillStyle = e.hv(top + hh)), hg.beginPath(), hg.arc(x, y, rr * 0.8, 0, Math.PI * 2), hg.fill()),
      });
      const px = (s: any) => Array.from(s.cv.getContext("2d").getImageData(0, 0, s.cv.width, s.cv.height).data as number[]);
      const r0 = L.stats().spriteReads;
      const [a1, b1] = L.litSprites([spec("t-a1", "#c33", 6, [60, 80]), spec("t-b1", "#eee", 3, [200, 150])]);
      const r1 = L.stats().spriteReads;
      const a2 = L.litSprite(spec("t-a2", "#c33", 6, [60, 80]));
      const b2 = L.litSprite(spec("t-b2", "#eee", 3, [200, 150]));
      const same = (p: number[], q: number[]) => p.length === q.length && p.every((v, i) => Math.abs(v - q[i]) <= 1);
      return { reads: r1 - r0, a: same(px(a1), px(a2)), b: same(px(b1), px(b2)), differ: !same(px(a1), px(b1)) };
    });
    expect(r).toEqual({ reads: 1, a: true, b: true, differ: true });
    await page.close();
  });

  it("将军那一下不当场现算小图：盘上的子闲时预热过，被冲开的、将按原格的光", { timeout: 120_000 }, async () => {
    const CHE = "d0e1 a6a5 e3e4 e6e5 e4e5 i6i5 e5d5 a5a4 b2b1 i5i4 a0a2 a9a8".split(" ").map(mv);
    const sq = (t: string) => t.charCodeAt(0) - 97 + Number(t[1]) * 9;
    const page = await open({ prefs: { game: "xiangqi" } });
    await page.evaluate((m: number[]) => (window.__boardGamesSetup(m, { game: "xiangqi" }), window.__boardGamesHush()), CHE);
    await settle(page);
    // 预热：画完盘面 0.5 秒后等空闲，一批算完、只读回一次
    await page.clock.runFor(1500);
    const s0 = await stats(page);
    expect(s0.spriteReads).toBeGreaterThan(0);
    await page.evaluate(([a, b]: number[]) => (window.__boardGamesXqTry(a, b), window.__boardGamesHush()), [sq("a2"), sq("e2")]);
    // 当场那一帧：将、被冲开的二三十颗都拿到效果层上了，一张小图都不用现算
    const lifted = (await page.evaluate(() => window.__boardGamesLifted())) as number[];
    expect(lifted.length).toBeGreaterThan(10);
    const s1 = await stats(page);
    expect(s1.sprites - s0.sprites).toBe(0);
    // 整下播完：只有走着的车一路现算几张（每挪 6 像素一张），被冲开的、将一颤都不算
    await page.clock.runFor(1600);
    const s2 = await stats(page);
    expect(s2.sprites - s1.sprites).toBeLessThan(lifted.length / 2);
    await page.close();
  });

  it("象棋硝烟：平时浮尘是静的一张（三种棋都有）；将军起烟（尾巴不挡她落子），2.5 秒后 0 帧；光影「关」时都没有", { timeout: 120_000 }, async () => {
    const CHE = "d0e1 a6a5 e3e4 e6e5 e4e5 i6i5 e5d5 a5a4 b2b1 i5i4 a0a2 a9a8".split(" ").map(mv);
    const sq = (t: string) => t.charCodeAt(0) - 97 + Number(t[1]) * 9;
    const page = await open({ prefs: { game: "xiangqi" } });
    await page.evaluate((m: number[]) => (window.__boardGamesSetup(m, { game: "xiangqi" }), window.__boardGamesHush()), CHE);
    await settle(page);
    const motes = () => page.evaluate(() => window.__boardGamesLighting.motes());
    const m0 = await motes();
    expect(m0.on).toBe(true);
    expect(m0.n).toBeGreaterThan(0);
    // 静的：不排 rAF
    const f0 = await page.evaluate(() => window.__rafN);
    await page.clock.runFor(3000);
    expect(await page.evaluate(() => window.__rafN)).toBe(f0);
    // 车将军烟和将军同一刻起；将军那一下 1.5 秒（她等的就是它），烟尾巴 2.5 秒
    const h0 = await page.evaluate(() => ({ ...window.__boardGamesHaze }));
    await page.evaluate(([a, b]: number[]) => (window.__boardGamesXqTry(a, b), window.__boardGamesHush()), [sq("a2"), sq("e2")]);
    const h1 = await page.evaluate(() => ({ ...window.__boardGamesHaze }));
    expect(h1.checks).toBe(h0.checks + 1);
    expect(h1.lastAsh).toBe(14);
    expect(h1.lastDim).toBe(true);
    expect(await page.evaluate(() => window.__boardGamesFeel.remaining("lead"))).toBeLessThanOrEqual(1500);
    await page.clock.runFor(1600);
    expect(await page.evaluate(() => [window.__boardGamesFeel.busy(), window.__boardGamesFeel.remaining()])).toEqual([true, 0]);
    expect((await page.evaluate(() => window.__boardGamesHaze.peakAsh)) as number).toBeLessThanOrEqual(32);
    await page.clock.runFor(1100);
    expect(await page.evaluate(() => window.__boardGamesFeel.busy())).toBe(false);
    const f1 = await page.evaluate(() => window.__rafN);
    await page.clock.runFor(2000);
    expect(await page.evaluate(() => window.__rafN)).toBe(f1);
    // 换成五子棋：五子棋也有浮尘（以前只象棋）
    await page.evaluate(() => window.__deliver({ type: "prefs", prefs: { game: "gomoku" }, talkLevel: "normal" }));
    await setup(page, "gomoku");
    await settle(page);
    expect(await page.evaluate(() => document.documentElement.dataset.game)).toBe("gomoku");
    expect((await motes()).on).toBe(true);
    await page.close();
    // 光影「关」：没有浮尘，将军也不起烟
    const off = await open({ prefs: { game: "xiangqi", lighting: "off" } });
    await off.evaluate((m: number[]) => (window.__boardGamesSetup(m, { game: "xiangqi" }), window.__boardGamesHush()), CHE);
    await settle(off);
    expect(await off.evaluate(() => window.__boardGamesLighting.motes())).toEqual({ on: false, n: 0 });
    const c0 = await off.evaluate(() => window.__boardGamesHaze.checks);
    await off.evaluate(([a, b]: number[]) => (window.__boardGamesXqTry(a, b), window.__boardGamesHush()), [sq("a2"), sq("e2")]);
    expect(await off.evaluate(() => window.__boardGamesHaze.checks)).toBe(c0);
    await skip(off);
    await off.close();
  });

  it("新局页天元上悬着的两颗子用光照层打过光的小图（data-img=lit）；没有 WebGL 时是盘上的子不打光的小图（rest）", { timeout: 120_000 }, async () => {
    const lit = (page: Page) =>
      page.evaluate(() => [...document.querySelectorAll("#sheet-go .np-stone")].map((e: any) => [e.getAttribute("data-img"), !!e.querySelector("canvas")?.width]));
    const page = await open({ prefs: { sides: { gomoku: "random" }, motion: "off" } });
    await page.clock.runFor(300);
    expect(await page.evaluate(() => document.getElementById("sheet").hasAttribute("data-np"))).toBe(true);
    expect(await lit(page)).toEqual([
      ["lit", true],
      ["lit", true],
    ]);
    await page.close();
    const flat = await open({ noGl: true, prefs: { sides: { gomoku: "random" }, motion: "off" } });
    await flat.clock.runFor(300);
    expect(await lit(flat)).toEqual([
      ["rest", true],
      ["rest", true],
    ]);
    await flat.close();
  });

  it("五子棋落子：紧挨着的子留在光照层里（不拿到效果层），落子过程中它们在光照画布上的颜色不变；光影关时照旧拿起来被带得一动", { timeout: 120_000 }, async () => {
    /** 光照画布上这几格正中 5×5 的平均颜色（RGB）。 */
    const colorsAt = (page: Page, cells: number[]) =>
      page.evaluate((cs: number[]) => {
        const lit = document.getElementById("lit");
        const lr = lit.getBoundingClientRect();
        const br = document.getElementById("board").getBoundingClientRect();
        const sx = lit.width / lr.width;
        const sy = lit.height / lr.height;
        const c = document.createElement("canvas");
        c.width = lit.width;
        c.height = lit.height;
        const g = c.getContext("2d");
        g.drawImage(lit, 0, 0);
        return cs.map((i) => {
          const [px, py] = window.__boardGamesPointOf(i);
          const x = Math.round((br.left - lr.left + px) * sx);
          const y = Math.round((br.top - lr.top + py) * sy);
          const d = g.getImageData(x - 2, y - 2, 5, 5).data;
          const m = [0, 0, 0];
          for (let k = 0; k < d.length; k += 4) for (let j = 0; j < 3; j++) m[j] += d[k + j] / 25;
          return m.map(Math.round);
        });
      }, cells);
    const NEAR = [96, 112, 127];
    const page = await open({ prefs: { game: "gomoku" } });
    await setup(page, "gomoku");
    await settle(page);
    await page.clock.runFor(1500);
    const a = await colorsAt(page, NEAR);
    // 摆的局面轮到你（执白）：下 G8（111），四周有 G9（96）、H8（112）、H7（127）
    await page.evaluate(() => (window.__boardGamesTry(111), window.__boardGamesHush()));
    for (const t of [16, 200, 200]) {
      await page.clock.runFor(t);
      // 效果层上只拿着落下来的那一颗
      expect(await page.evaluate(() => window.__boardGamesLifted())).toEqual([111]);
      // 那几颗还在光照画布上、颜色没变（拿走了会从子的颜色变成盘面，差上百；窗外树影在摇，只许差一点）
      const b = await colorsAt(page, NEAR);
      for (const [k, c] of b.entries()) for (const j of [0, 1, 2]) expect(Math.abs(c[j] - a[k][j]), `格 ${NEAR[k]}`).toBeLessThan(24);
    }
    await skip(page);
    await page.close();
    const off = await open({ prefs: { game: "gomoku", lighting: "off" } });
    await setup(off, "gomoku");
    await settle(off);
    await off.evaluate(() => (window.__boardGamesTry(111), window.__boardGamesHush()));
    await off.clock.runFor(16);
    expect((await off.evaluate(() => window.__boardGamesLifted())).sort((x: number, y: number) => x - y)).toEqual([96, 111, 112, 127]);
    await skip(off);
    await off.close();
  });

  it("退路：没有 WebGL 走 2d（带 ?litsoft 也一样）", { timeout: 60_000 }, async () => {
    const page = await open({ noGl: true });
    await setup(page, "gomoku");
    await settle(page);
    expect(await mode(page)).toEqual({ mode: "2d", lit: false });
    await page.close();
  });
});
