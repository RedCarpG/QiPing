// 换棋种（web/board-loading.js createBoardSwap、css/board.css「换棋种」）在真页面上走一遍：
//   点下去：#wrap 照原样抄一份（.bs-ghost，还是旧棋种的右栏、盘、罐盒）盖着，0.3 秒淡到一半；真的 #wrap 藏着、已经照新棋种排了；左列的签不淡、点下去就换；
//   新盘摆好：真的从 0 浮上来、抄的那份从一半淡没（0.5 秒，交叉淡入），再拿掉；
//   兜底的线：点下去 1 秒以前看不见，快的切换在那以前就收了；慢的过了 1 秒才淡出来；
//   动效「少」同样时长、线不画；「关」直接同步换、不挂；换完闲着不多出 rAF。
// 摆新盘是同步的一段，真页面上的「慢」就是这段长；CSS 动画走合成线程、不看主线程，所以这里用停住的动画时间轴自己拨（freezeAnimations）。
// 要无头 Chromium（Playwright）：装了才跑，没装整组跳过。时间一律用 Playwright 的假时钟（pauseClock）。
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { freezeAnimations, pauseClock, NO_LIGHT, serveWeb, pw, type Page, type Browser } from "./dom-setup.js";
import { clickKind } from "./helpers.js";

type Msg = Record<string, unknown>;
declare const window: any;
declare const document: any;
declare const getComputedStyle: any;

const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", primerSeen: { xiangqi: true, go: true }, sides: { gomoku: "first", go: "first", xiangqi: "first" } };

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("换棋种：抄一份淡到一半、交叉淡入、兜底的线（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    browser = (await launchBrowser(pw!.chromium, { lit: false })).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  async function open(motion: "normal" | "less" | "off") {
    const page = await browser.newPage({ viewport: { width: 1200, height: 780 } });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await pauseClock(page, new Date("2026-12-10T12:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await page.evaluate((p: Msg) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), { ...PREFS, motion });
    await freezeAnimations(page);
    return page;
  }
  const op = (page: Page, sel: string) => page.evaluate((q: string) => Number(getComputedStyle(document.querySelector(q)).opacity), sel);
  /** 这些元素自己身上的动画拨到 ms（从挂上那一刻算）。 */
  const seek = (page: Page, sel: string, ms: number, subtree = false) =>
    page.evaluate(([q, t, sub]: [string, number, boolean]) => {
      for (const e of document.querySelectorAll(q)) for (const a of e.getAnimations({ subtree: sub })) a.currentTime = t;
    }, [sel, ms, subtree] as [string, number, boolean]);
  const state = (page: Page) =>
    page.evaluate(() => ({
      kind: window.__boardGames().kind,
      out: document.getElementById("wrap").classList.contains("bs-out"),
      in: document.getElementById("wrap").classList.contains("bs-in"),
      busy: document.getElementById("wrap").getAttribute("aria-busy"),
      ghost: document.querySelectorAll(".bs-ghost").length,
      hint: document.querySelectorAll(".bs-hint").length,
    }));
  const line = (page: Page, sel: string) => page.evaluate((q: string) => document.querySelector(q)?.textContent ?? "", sel);

  it("点下去：抄一份旧的盖着、0.3 秒淡到一半（右栏、罐盒还是旧的），真的藏着；左列的签马上换；不等淡完就换上、从淡到哪算哪 0.5 秒交叉淡入，再拿掉抄的那份", async () => {
    const page = await open("normal");
    const oldLine = await line(page, "#sheet-line");
    await clickKind(page, "xiangqi");
    expect(await state(page)).toEqual({ kind: "gomoku", out: true, in: false, busy: "true", ghost: 1, hint: 1 });
    expect(await page.getAttribute("#k-xiangqi", "aria-selected")).toBe("true");
    // 看得见的是抄的那份：右栏还是五子棋那一行
    expect(await line(page, ".bs-ghost #sheet-line")).toBe(oldLine);
    expect(await op(page, "#wrap")).toBe(0);
    await seek(page, ".bs-ghost", 0);
    expect(await op(page, ".bs-ghost")).toBe(1);
    await seek(page, ".bs-ghost", 300);
    expect(await op(page, ".bs-ghost")).toBeCloseTo(0.5, 2);
    // 抄的那份里不重播进场动画
    expect(await page.evaluate(() => document.querySelector(".bs-ghost").getAnimations({ subtree: true }).length)).toBe(1);
    expect(await op(page, "#kinds")).toBe(1);
    await page.clock.runFor(49);
    expect((await state(page)).kind).toBe("gomoku");
    await page.clock.runFor(1);
    expect(await state(page)).toEqual({ kind: "xiangqi", out: false, in: true, busy: null, ghost: 1, hint: 0 });
    // 交叉淡入的头一刻：新的 0、旧的一半（看上去和换之前一样，不跳）；淡完新的 1、旧的 0
    await seek(page, "#wrap", 0);
    const gone = (ms: number) =>
      page.evaluate((t: number) => document.querySelector(".bs-ghost").getAnimations().forEach((a: any) => (a.currentTime = a.animationName === "bs-gone" ? t : 300)), ms);
    await gone(0);
    expect(await op(page, "#wrap")).toBe(0);
    expect(await op(page, ".bs-ghost")).toBeCloseTo(0.5, 2);
    await seek(page, "#wrap", 500);
    await gone(500);
    expect(await op(page, "#wrap")).toBe(1);
    expect(await op(page, ".bs-ghost")).toBe(0);
    await page.clock.runFor(500);
    expect(await state(page)).toEqual({ kind: "xiangqi", out: false, in: false, busy: null, ghost: 0, hint: 0 });
    await page.close();
  }, 20_000);

  it("兜底的线：点下去 1 秒以前看不见（快的切换在那以前就收了），过了 1 秒淡出来、一根根画完；摆好就收", async () => {
    const page = await open("normal");
    await clickKind(page, "go");
    await seek(page, ".bs-hint", 950, true);
    expect(await op(page, ".bs-hint")).toBe(0);
    await seek(page, ".bs-hint", 1400, true);
    expect(await op(page, ".bs-hint")).toBe(1);
    await seek(page, ".bs-hint", 2400, true);
    const t = await page.evaluate(() => [...document.querySelectorAll(".bs-hint > i")].map((e) => getComputedStyle(e).transform));
    expect(t.length).toBe(18);
    expect(t.every((x: string) => x === "none" || x === "matrix(1, 0, 0, 1, 0, 0)")).toBe(true);
    await page.clock.runFor(300);
    expect((await state(page)).hint).toBe(0);
    await page.close();
  }, 20_000);

  it("换完闲着：换盘前后闲着时 rAF 一样多（不多留一个循环；桌上热气那一个本来就有），页面上不剩抄的那份和线", async () => {
    const page = await open("normal");
    await page.clock.runFor(2000);
    await page.evaluate(() => {
      window.__raf = 0;
      const raf = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = (f: unknown) => (window.__raf++, raf(f));
    });
    const count = async () => {
      await page.evaluate(() => (window.__raf = 0));
      await page.clock.runFor(3000);
      return page.evaluate(() => window.__raf);
    };
    const before = await count();
    await clickKind(page, "go");
    await page.clock.runFor(300 + 500 + 2000);
    const after = await count();
    // 热气那个循环按帧数算，3 秒的窗口两头可能差一帧；多留一个循环会多出 3 秒那么多帧
    expect(after).toBeLessThanOrEqual(before + 2);
    expect(await state(page)).toMatchObject({ out: false, in: false, ghost: 0, hint: 0 });
    await page.close();
  }, 30_000);

  it("动效「少」：同样抄一份淡到一半、交叉淡入；兜底的线不画（只淡出来）", async () => {
    const page = await open("less");
    await clickKind(page, "xiangqi");
    expect(await state(page)).toMatchObject({ out: true, ghost: 1 });
    const lines = await page.evaluate(() => [...document.querySelectorAll(".bs-hint > i")].reduce((n, e) => n + e.getAnimations().length, 0));
    expect(lines).toBe(0);
    await page.clock.runFor(300);
    expect(await state(page)).toMatchObject({ kind: "xiangqi", in: true, ghost: 1 });
    await page.close();
  }, 20_000);

  it("动效「关」：直接同步换，不抄、不淡、不挂线", async () => {
    const page = await open("off");
    await clickKind(page, "xiangqi");
    expect(await state(page)).toEqual({ kind: "xiangqi", out: false, in: false, busy: null, ghost: 0, hint: 0 });
    await page.close();
  }, 20_000);
});
