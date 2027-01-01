// 声音（web/sound.js、web/feel-sound.js）在真页面里默认关时一个 AudioContext 都不建；设置里点「开」才建、存进偏好、音量跟着存；
// 落子、她落子在拍到盘面时排；被跳到最后时还没响的不补响；动效「关」照响；窗口藏起来、onPause 不出声；复盘（moves -1）不出声；
// 象棋蹩马腿一下小的警告；认输的终局一声。要无头 Chromium（Playwright）：装了才跑，没装整组跳过。时间用 Playwright 的假时钟（install 后 pauseAt）。
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, NO_LIGHT, serveWeb, pw, type Browser, type Page, stageScale, stageOffBrowser } from "./dom-setup.js";
import { openPage, openSavedTab } from "./helpers.js";

// 只在 page.evaluate 里（浏览器那边）用到；tsconfig 不带 DOM 库
declare const window: any;
declare const document: any;
declare const Event: any;

/** AudioContext 建了几个（包一层真的）。 */
const COUNT = `
  window.__acMade = 0;
  const Real = window.AudioContext;
  window.AudioContext = class extends Real { constructor(...a) { super(...a); window.__acMade++; } };
`;
/** 不给 WebGL：光影开着也走 2d 退路（窗外的声音只看光影那一项设置，不用真的起光照层）。 */
const NO_GL = `
  const realCtx = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (t, ...a) { return /webgl/.test(t) ? null : realCtx.call(this, t, ...a); };
`;
const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal" };
const C15 = "ABCDEFGHIJKLMNO";
const at15 = (n: string) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
const GOMOKU = ["H8", "H9", "I7", "G9", "G7", "I9", "J6", "F9"].map(at15);
const sq = (t: string) => t.charCodeAt(0) - 97 + Number(t[1]) * 9;

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("声音（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    // 本机默认走显卡（光照层开着、真的在算光），拿不到显卡退回 swiftshader（test/screens/launch.mjs）
    // 这一组量的是按窗口尺寸排（窄窗、矮窗、几种宽度），固定画面开着时页面看到的窗口总在 1600 × 900 以上、走不到这几支：关掉固定画面测。
    browser = stageOffBrowser((await launchBrowser(pw!.chromium)).browser);
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  async function open(prefs: Record<string, unknown> = {}) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 780 } });
    await page.addInitScript(COUNT);
    await page.addInitScript(NO_GL);
    await pauseClock(page, new Date("2026-11-22T12:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await page.evaluate((p: unknown) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), { ...PREFS, ...prefs });
    await page.clock.runFor(50);
    // 偏好里那一页（设置、棋缘……）在菜单里，点进去
    await openSavedTab(page);
    return page;
  }
  async function gomoku(page: Page, moves = GOMOKU) {
    await page.evaluate((m: number[]) => (window.__boardGamesSetup(m, { you: "black" }), window.__boardGamesHush()), moves);
    await page.clock.runFor(1200);
    await page.evaluate(() => (window.__boardGamesHush(), window.__boardGamesFeel.finish()));
    await page.mouse.move(2, 770);
    await page.clock.runFor(50);
  }
  const pt = async (page: Page, i: number) => {
    const r = await (await page.$("#board")).boundingBox();
    const [x, y] = await page.evaluate((c: number) => window.__boardGamesPointOf(c), i);
    const k = await stageScale(page);
    return [r.x + x * k, r.y + y * k] as [number, number];
  };
  const st = (page: Page) => page.evaluate(() => window.__boardGamesSound.state());
  const made = (page: Page) => page.evaluate(() => window.__acMade as number);
  const kinds = async (page: Page) => (await st(page)).log.map((l: [string, number, boolean]) => l[0]);

  it("默认关：点棋盘、下棋，一个 AudioContext 都不建、一声都不排", { timeout: 30_000 }, async () => {
    const page = await open();
    await gomoku(page);
    await page.mouse.click(...(await pt(page, at15("H7"))));
    await page.clock.runFor(1000);
    expect(await made(page)).toBe(0);
    expect(await st(page)).toMatchObject({ on: false, ctx: false, cued: 0 });
    await page.close();
  });

  it("设置里点「开」：存进偏好、当场建 AudioContext、出一声样音；音量滑块出来，拖的时候改响度、松开才存和出样音；点「关」停", { timeout: 30_000 }, async () => {
    const page = await open({ tab: "settings" });
    expect(await page.evaluate(() => document.getElementById("volume-row").hidden)).toBe(true);
    await page.click('[data-sound="on"]');
    const sent = await page.evaluate(() => window.__sent.filter((m: any) => m.type === "prefs").at(-1).prefs);
    expect(sent.sound).toBe(true);
    expect(await made(page)).toBe(1);
    expect(await kinds(page)).toEqual(["stone"]);
    expect(await page.evaluate(() => document.getElementById("volume-row").hidden)).toBe(false);
    expect(await page.evaluate(() => document.getElementById("volume-range").value)).toBe("73");
    const saves = () => page.evaluate(() => window.__sent.filter((m: any) => m.type === "prefs").length);
    const before = await saves();
    // 拖（input）：当场改响度，不存、不出样音
    await page.evaluate(() => {
      const r = document.getElementById("volume-range");
      r.value = "90";
      r.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect((await st(page)).volume).toBe(90);
    expect(await saves()).toBe(before);
    expect(await kinds(page)).toEqual(["stone"]);
    // 松开（change）：存、出一声
    await page.evaluate(() => document.getElementById("volume-range").dispatchEvent(new Event("change", { bubbles: true })));
    expect(await page.evaluate(() => window.__sent.filter((m: any) => m.type === "prefs").at(-1).prefs.volume)).toBe(90);
    expect(await kinds(page)).toEqual(["stone", "stone"]);
    // 键盘：焦点在滑块上按左键，一格一格
    await page.focus("#volume-range");
    await page.keyboard.press("ArrowLeft");
    expect((await st(page)).volume).toBe(89);
    await page.click('[data-sound="off"]');
    expect(await st(page)).toMatchObject({ on: false });
    expect(await made(page)).toBe(1);
    await page.close();
  });

  it("右上的音量按钮：在关掉左边；点开音量板（焦点到滑块），取消静音、开曲（和设置那一排是同一个）；Esc 先收板、焦点回按钮，不开菜单", { timeout: 30_000 }, async () => {
    const page = await open();
    await gomoku(page);
    const btn = () =>
      page.evaluate(() => {
        const b = document.getElementById("vol-btn");
        return { icon: b.dataset.icon, label: b.getAttribute("aria-label"), expanded: b.getAttribute("aria-expanded"), controls: b.getAttribute("aria-controls") };
      });
    const panelOpen = () => page.evaluate(() => !document.getElementById("vol-panel").hidden);
    const geo = await page.evaluate(() => {
      const r = (id: string) => document.getElementById(id).getBoundingClientRect();
      return { vol: r("vol-btn"), close: r("nclose") };
    });
    expect(geo.vol.width).toBeGreaterThanOrEqual(32);
    expect(geo.vol.right).toBeLessThanOrEqual(geo.close.left + 1);
    expect(Math.abs(geo.vol.top - geo.close.top)).toBeLessThan(2);
    expect(await btn()).toEqual({ icon: "off", label: "音量：静音", expanded: "false", controls: "vol-panel" });
    await page.click("#vol-btn");
    expect(await panelOpen()).toBe(true);
    expect((await btn()).expanded).toBe("true");
    expect(await page.evaluate(() => document.activeElement.id)).toBe("vol-range");
    const radio = (sel: string) => page.evaluate((q: string) => document.querySelector(q).getAttribute("aria-checked"), sel);
    const disabled = (sel: string) => page.evaluate((q: string) => document.querySelector(q).disabled, sel);
    expect(await radio('#vol-panel [data-mute="on"]')).toBe("true");
    expect(await disabled('#vol-panel [data-music="on"]')).toBe(true);
    // 取消静音：声音开、建 AudioContext、出一声样音；图标是「轻」（默认音量）
    await page.click('#vol-panel [data-mute="off"]');
    const last = () => page.evaluate(() => window.__sent.filter((m: any) => m.type === "prefs").at(-1).prefs);
    expect((await last()).sound).toBe(true);
    expect(await made(page)).toBe(1);
    expect(await kinds(page)).toEqual(["stone"]);
    expect(await btn()).toMatchObject({ icon: "low", label: "音量：73" });
    expect(await disabled('#vol-panel [data-music="on"]')).toBe(false);
    // 曲：板里点「开」，存进偏好，设置里那一排跟着
    await page.click('#vol-panel [data-music="on"]');
    expect((await last()).music).toBe(true);
    expect(await radio('#music-row [data-music="on"]')).toBe("true");
    expect(await panelOpen()).toBe(true);
    // Esc：先收板、焦点回按钮，菜单那一层不动
    const menuNow = () => page.evaluate(() => ({ hidden: document.getElementById("menu").hidden, page: document.getElementById("card").dataset.page ?? "" }));
    const menu0 = await menuNow();
    await page.keyboard.press("Escape");
    expect(await panelOpen()).toBe(false);
    expect(await page.evaluate(() => document.activeElement.id)).toBe("vol-btn");
    expect(await menuNow()).toEqual(menu0);
    // 再按一次 Esc 才轮到菜单那一层
    await page.keyboard.press("Escape");
    expect(menu0.hidden).toBe(true);
    expect((await menuNow()).hidden).toBe(false);
    await page.close();
  });

  it("音量板：拖到 0 算静音（图标、静音那一排，声音层不出声，偏好里声音还开着）；取消静音回到默认那一格；静音时拖起来就开；点板外面收起", { timeout: 30_000 }, async () => {
    const page = await open({ sound: true, volume: 95 });
    const icon = () => page.evaluate(() => document.getElementById("vol-btn").dataset.icon);
    expect(await icon()).toBe("high");
    await page.click("#vol-btn");
    expect(await page.evaluate(() => document.getElementById("vol-range").value)).toBe("95");
    const drag = (v: number) =>
      page.evaluate((x: number) => {
        const r = document.getElementById("vol-range");
        r.value = String(x);
        r.dispatchEvent(new Event("input", { bubbles: true }));
        r.dispatchEvent(new Event("change", { bubbles: true }));
      }, v);
    await drag(0);
    expect(await icon()).toBe("off");
    expect(await page.evaluate(() => document.querySelector('#vol-panel [data-mute="on"]').getAttribute("aria-checked"))).toBe("true");
    expect(await st(page)).toMatchObject({ on: false, volume: 0 });
    const last = () => page.evaluate(() => window.__sent.filter((m: any) => m.type === "prefs").at(-1).prefs);
    expect(await last()).toMatchObject({ sound: true, volume: 0 });
    await page.click('#vol-panel [data-mute="off"]');
    expect(await last()).toMatchObject({ sound: true, volume: 73 });
    expect(await icon()).toBe("low");
    // 静音（声音关）时拖到 40：声音打开
    await page.click('#vol-panel [data-mute="on"]');
    expect((await last()).sound).toBe(false);
    await drag(40);
    expect(await last()).toMatchObject({ sound: true, volume: 40 });
    expect(await st(page)).toMatchObject({ on: true, volume: 40 });
    // 点板外面（棋盘那一块）收起
    await page.mouse.click(400, 400);
    expect(await page.evaluate(() => document.getElementById("vol-panel").hidden)).toBe(true);
    expect(await page.evaluate(() => document.getElementById("vol-btn").getAttribute("aria-expanded"))).toBe("false");
    await page.close();
  });

  it("音效：音量板、设置里同一个开关；关了下棋不出声、存进偏好，环境照开；音效、环境、曲全关时图标是静音，静音那一排不变", { timeout: 30_000 }, async () => {
    const page = await open({ sound: true, volume: 60, music: false, lighting: "live" });
    const icon = () => page.evaluate(() => document.getElementById("vol-btn").dataset.icon);
    const last = () => page.evaluate(() => window.__sent.filter((m: any) => m.type === "prefs").at(-1).prefs);
    await gomoku(page);
    await page.click("#vol-btn");
    await page.click('#vol-panel [data-sfx="off"]');
    expect((await last()).sfx).toBe(false);
    expect(await st(page)).toMatchObject({ on: true, fx: false });
    expect(await icon()).toBe("low");
    // 下一手：不排声
    const cued = (await st(page)).cued;
    await page.mouse.click(...(await pt(page, at15("H7"))));
    await page.clock.runFor(1000);
    expect((await st(page)).cued).toBe(cued);
    // 环境也关：什么也听不见，图标静音；「静音」那一排还是「关」
    await page.click('#vol-btn');
    await page.click('#vol-panel [data-ambient="off"]');
    expect(await icon()).toBe("off");
    expect(await page.evaluate(() => document.querySelector('#vol-panel [data-mute="off"]').getAttribute("aria-checked"))).toBe("true");
    // 设置里那一排跟着
    await openPage(page, "settings");
    await page.clock.runFor(50);
    expect(await page.evaluate(() => document.getElementById("sfx-row").hidden)).toBe(false);
    expect(await page.evaluate(() => document.querySelector('#sfx-row [data-sfx="off"]').getAttribute("aria-checked"))).toBe("true");
    await page.click('#sfx-row [data-sfx="on"]');
    expect(await st(page)).toMatchObject({ fx: true });
    expect(await icon()).toBe("low");
    await page.close();
  });

  it("旧存档的音量（小 · 中 · 大）直接到页面也认成对应的数；中窗口音量按钮照样在、板不出窗口", { timeout: 30_000 }, async () => {
    const page = await browser.newPage({ viewport: { width: 900, height: 640 } });
    await page.addInitScript(COUNT);
    await pauseClock(page, new Date("2026-11-22T12:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await page.evaluate((p: unknown) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), { ...PREFS, sound: true, volume: "m" });
    await page.clock.runFor(50);
    expect((await st(page)).volume).toBe(88);
    await page.click("#vol-btn");
    const box = await page.evaluate(() => {
      const r = document.getElementById("vol-panel").getBoundingClientRect();
      return { left: r.left, right: r.right, bottom: r.bottom };
    });
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(900);
    expect(box.bottom).toBeLessThanOrEqual(640);
    expect(await page.evaluate(() => document.getElementById("vol-range").value)).toBe("88");
    await page.close();
  });

  it("环境（环境声）：声音关着时那一行不出现；开了默认开，跟着调试页指定的天起对应的底；点「关」存进偏好、收掉；声音层暂停时也收掉", { timeout: 30_000 }, async () => {
    const page = await open({ tab: "settings", lighting: "live" });
    const amb = () => page.evaluate(() => window.__boardGamesAmbient.state());
    const row = () => page.evaluate(() => document.getElementById("ambient-row").hidden);
    expect(await row()).toBe(true);
    expect((await amb()).beds).toEqual([]);
    // 指定下雨：声音还关着，不响
    await page.evaluate(() => window.__boardGamesLighting.force({ phase: 0, weather: "rain" }));
    expect((await amb()).beds).toEqual([]);
    await page.click('[data-sound="on"]');
    expect(await row()).toBe(false);
    expect(await page.evaluate(() => document.querySelector('#ambient-row [data-ambient="on"]').getAttribute("aria-checked"))).toBe("true");
    expect(await amb()).toMatchObject({ enabled: true, beds: ["rain:rain"], sparse: ["drip"] });
    // 滴水是定时器排的（假时钟走 3 秒，雨那一档最长 2.2 秒一滴）
    await page.clock.runFor(3000);
    expect((await amb()).played).toContain("drip");
    // 换成雷雨的夜：交叉淡变，底换成雷雨那一档
    await page.evaluate(() => window.__boardGamesLighting.force({ phase: 1, weather: "storm" }));
    expect((await amb()).beds).toContain("rain:storm");
    expect((await amb()).beds).not.toContain("rain:rain");
    // 声音层暂停（宿主 onPause 走的就是它）：收掉；回来再起
    await page.evaluate(() => (window.__boardGamesSound.pause(true), 0));
    expect(await amb()).toMatchObject({ beds: [], sparse: [], hour: false, clock: false });
    await page.evaluate(() => (window.__boardGamesSound.pause(false), 0));
    expect((await amb()).beds).toContain("rain:storm");
    // 点「关」：存进偏好、收掉；音量那一行还在
    await page.click('#ambient-row [data-ambient="off"]');
    expect(await page.evaluate(() => window.__sent.filter((m: any) => m.type === "prefs").at(-1).prefs.ambient)).toBe(false);
    expect(await amb()).toMatchObject({ enabled: false, beds: [] });
    expect(await page.evaluate(() => document.getElementById("volume-row").hidden)).toBe(false);
    await page.click('#ambient-row [data-ambient="on"]');
    expect((await amb()).beds).toContain("rain:storm");
    // 声音整个关掉：那一行收起、不响
    await page.click('[data-sound="off"]');
    expect(await row()).toBe(true);
    expect((await amb()).beds).toEqual([]);
    expect(await made(page)).toBe(1);
    await page.close();
  });

  it("曲关着时环境只有雨声：设置里关掉曲，风声当场收、下雨照响；打开曲又有风声", { timeout: 30_000 }, async () => {
    const page = await open({ tab: "settings", sound: true, volume: 60, music: true, lighting: "live" });
    const beds = () => page.evaluate(() => window.__boardGamesAmbient.state().beds);
    const sky = (weather: string) => page.evaluate((w: string) => window.__boardGamesLighting.force({ phase: 1, weather: w }), weather);
    await sky("cloudy");
    // 第一次点击以后才能出声：点一下本来就开着的「开」
    await page.click('#music-row [data-music="on"]');
    expect(await beds()).toContain("wind");
    await page.click('#music-row [data-music="off"]');
    expect(await beds()).toEqual([]);
    await sky("rain");
    expect(await beds()).toEqual(["rain:rain"]);
    await sky("cloudy");
    await page.click('#music-row [data-music="on"]');
    expect(await beds()).toContain("wind");
    await page.close();
  });

  it("光影关着没有环境声（设置里环境照旧开着），落子照响；光影开、关之间换当场起、收", { timeout: 30_000 }, async () => {
    const page = await open({ sound: true, volume: 60, lighting: "off" });
    const amb = () => page.evaluate(() => window.__boardGamesAmbient.state());
    await page.evaluate(() => window.__boardGamesLighting.force({ phase: 0, weather: "rain" }));
    expect(await page.evaluate(() => document.querySelector('#ambient-row [data-ambient="on"]').getAttribute("aria-checked"))).toBe("true");
    expect(await amb()).toMatchObject({ enabled: false, beds: [], sparse: [] });
    await page.clock.runFor(3000);
    expect((await amb()).played).toEqual([]);
    // 落子这些音效照旧
    await gomoku(page);
    const cued = (await st(page)).cued;
    await page.mouse.click(...(await pt(page, at15("H7"))));
    await page.clock.runFor(1000);
    expect((await st(page)).cued).toBeGreaterThan(cued);
    // 光影开：当场起雨声；再关：当场收掉，偏好里环境还是开
    await openPage(page, "settings");
    await page.clock.runFor(50);
    await page.click('[data-lighting="live"]');
    expect(await amb()).toMatchObject({ enabled: true, beds: ["rain:rain"], sparse: ["drip"] });
    await page.click('[data-lighting="off"]');
    expect(await amb()).toMatchObject({ enabled: false, beds: [], sparse: [] });
    expect(await page.evaluate(() => window.__sent.filter((m: any) => m.type === "prefs").at(-1).prefs)).toMatchObject({ lighting: "off" });
    expect(await page.evaluate(() => window.__sent.filter((m: any) => m.type === "prefs").at(-1).prefs.ambient)).not.toBe(false);
    await page.close();
  });

  it("开着：你落子、她落子都在拍到盘面时排；她那一下还没响时按 Esc，不再补响", { timeout: 30_000 }, async () => {
    const page = await open({ sound: true });
    await gomoku(page);
    await page.mouse.click(...(await pt(page, at15("H7"))));
    await page.evaluate(() => window.__boardGamesHush());
    const s1 = await st(page);
    expect(s1.ctx).toBe(true);
    expect(s1.log.at(-1)[0]).toBe("stone");
    expect(s1.log.at(-1)[1]).toBeGreaterThan(200);
    await page.clock.runFor(1000);
    await page.evaluate((c: number) => window.__boardGamesHer(c, null), at15("K5"));
    await page.clock.runFor(30);
    expect((await st(page)).log.at(-1)[0]).toBe("stone");
    const d0 = (await st(page)).dropped;
    await page.keyboard.press("Escape");
    // 至少她那一声被跳过；AudioContext 的时钟走真时间（不跟假时钟），机器快时你那一声也还没响到，会一起跳过
    expect((await st(page)).dropped).toBeGreaterThanOrEqual(d0 + 1);
    await page.close();
  });

  it("动效「关」照响（命中在当下）；窗口藏起来、onPause 时不出声", { timeout: 30_000 }, async () => {
    const page = await open({ sound: true, motion: "off" });
    await gomoku(page);
    await page.mouse.click(...(await pt(page, at15("H7"))));
    await page.evaluate(() => window.__boardGamesHush());
    expect((await st(page)).log.at(-1)).toEqual(["stone", 0, false]);
    const n = (await st(page)).cued;
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.evaluate((c: number) => window.__boardGamesHer(c, null), at15("K5"));
    expect((await st(page)).cued).toBe(n);
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
      window.__pause();
    });
    expect((await st(page)).paused).toBe(true);
    expect(await page.evaluate(() => window.__boardGamesSound.cue("stone"))).toBe(false);
    expect((await st(page)).cued).toBe(n);
    await page.close();
  });

  it("复盘、看以前的局（moves -1）、换一手试试（drop: false）不出声；正在下的一局才出", { timeout: 30_000 }, async () => {
    const page = await open({ sound: true });
    await page.mouse.click(5, 5);
    // 字符串里 import：测试被 vitest 转过一遍，函数里写 import() 会被改成它自己的
    await page.evaluate('import("/board-view.js").then((m) => (window.__bv = m))');
    const r = await page.evaluate(() => {
      const { createBoardView } = window.__bv;
      const cv = document.createElement("canvas");
      document.body.append(cv);
      const v = createBoardView(cv, { size: 15, stars: [] });
      v.resize(300);
      const cells = new Array(225).fill(0);
      const out: number[] = [];
      const n = () => window.__boardGamesSound.state().cued;
      v.draw({ cells: cells.slice(), moves: -1 });
      for (let k = 0; k < 3; k++) {
        cells[100 + k] = 1 + (k % 2);
        v.draw({ cells: cells.slice(), moves: -1, last: 100 + k, numbers: true });
      }
      out.push(n());
      v.draw({ cells: cells.slice(), moves: 3, last: 102 });
      cells[110] = 2;
      v.draw({ cells: cells.slice(), moves: 4, last: 110, drop: false });
      out.push(n());
      cells[111] = 1;
      v.draw({ cells: cells.slice(), moves: 5, last: 111, ghost: 1 });
      out.push(n());
      v.stop();
      cv.remove();
      return out;
    });
    expect(r).toEqual([0, 0, 1]);
    await page.close();
  });

  it("象棋：蹩马腿一下小的警告；认输的终局一声木鱼", { timeout: 30_000 }, async () => {
    const page = await open({ sound: true, game: "xiangqi" });
    await page.evaluate((m: number[]) => (window.__boardGamesSetup(m, { game: "xiangqi" }), window.__boardGamesHush()), []);
    await page.clock.runFor(300);
    await page.mouse.click(5, 5);
    await page.evaluate(([a, b]: number[]) => window.__boardGamesXqTry(a, b), [sq("b0"), sq("d1")]);
    expect((await kinds(page)).at(-1)).toBe("stuck");
    await page.evaluate(() => window.__boardGamesEnd({ youResigned: true }));
    await page.clock.runFor(50);
    expect((await kinds(page)).at(-1)).toBe("resign");
    await page.close();
  });
});
