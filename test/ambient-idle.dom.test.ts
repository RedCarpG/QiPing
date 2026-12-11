// 会自己动的东西有人在跟前才动（web/ambient-idle.js）在真页面里：茶的热气 60 秒没操作就停在那一帧（不再排帧），动一下鼠标、按个键接着飘；
// 页面藏起来也停。光影层的浮尘、树影、火光同一件事在 lighting-idle.dom.test.ts（要光影开着，只在本机跑）。
// 要无头 Chromium（Playwright）：装了才跑，没装整组跳过。时间用 Playwright 的假时钟（pauseClock）。
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pauseClock, NO_LIGHT, serveWeb, pw, type Browser, type Page } from "./dom-setup.js";
import { IDLE_MS } from "../web/ambient-idle.js";

declare const window: any;
declare const document: any;
declare const PointerEvent: any;

const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal" };

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("没人在跟前就停：茶的热气（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    browser = await pw!.chromium.launch();
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  async function open() {
    const page = await browser.newPage({ viewport: { width: 1200, height: 780 } });
    await pauseClock(page, new Date("2026-12-08T10:30:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await page.evaluate((p: unknown) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), PREFS);
    await page.evaluate(() => window.__boardGamesSetup([112, 113], { you: "black" }));
    await page.clock.runFor(800);
    return page;
  }
  const steam = (page: Page) => page.evaluate(() => ({ ...window.__boardGamesSteam(), still: document.getElementById("card").hasAttribute("data-still") }));

  it("60 秒没操作：热气停在那一帧、不再排帧；动一下鼠标接着飘；按个键也算", { timeout: 40_000 }, async () => {
    const page = await open();
    await page.mouse.move(600, 400);
    // 长的一段跳过去（不一帧帧跑热气，每秒 24 帧跑一分钟要几十秒）；到点的定时器照样叫
    await page.clock.fastForward(IDLE_MS - 1000);
    await page.clock.runFor(100);
    const a = await steam(page);
    expect(a).toMatchObject({ running: true, still: false });
    expect(a.cups).toBeGreaterThan(0);
    await page.clock.runFor(2000);
    const b = await steam(page);
    expect(b).toMatchObject({ running: false, still: true });
    await page.clock.runFor(5000);
    const c = await steam(page);
    expect(c.requests).toBe(b.requests);
    expect(c.frames).toBe(b.frames);
    await page.mouse.move(620, 420);
    await page.clock.runFor(200);
    const d = await steam(page);
    expect(d).toMatchObject({ running: true, still: false });
    expect(d.frames).toBeGreaterThan(c.frames);
    // 停着时茶的钟不走：接着飘的那一刻和停的那一刻差不多
    expect(d.clock - c.clock).toBeLessThan(400);
    await page.clock.fastForward(IDLE_MS + 1000);
    await page.clock.runFor(100);
    expect((await steam(page)).running).toBe(false);
    await page.keyboard.press("Shift");
    await page.clock.runFor(100);
    expect((await steam(page)).running).toBe(true);
    await page.close();
  });

  it("鼠标停着不动（浏览器补发同一点的 pointermove）不算操作", { timeout: 40_000 }, async () => {
    const page = await open();
    await page.mouse.move(600, 400);
    await page.clock.fastForward(IDLE_MS / 2);
    await page.evaluate(() => {
      for (let i = 0; i < 5; i++) window.dispatchEvent(new PointerEvent("pointermove", { clientX: 600, clientY: 400 }));
    });
    await page.clock.fastForward(IDLE_MS / 2 + 1000);
    await page.clock.runFor(100);
    expect((await steam(page)).still).toBe(true);
    await page.close();
  });
});
