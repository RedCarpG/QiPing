// 光照层会自己动的（浮尘、窗外树影、夜里火光）没人在跟前就停（web/ambient-idle.js → lighting.setStill）：60 秒没操作停、动一下接着。
// 光影开着（拿不到显卡走 swiftshader，慢）：只在本机跑（test/dom-local.mjs）。时间用 Playwright 的假时钟（pauseClock）。
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, serveWeb, pw, type Browser, type Page } from "./dom-setup.js";
import { IDLE_MS } from "../web/ambient-idle.js";

declare const window: any;

const PREFS = { collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", lighting: "live" };

let server: Server;
let browser: Browser;
let litQuery = "";
let base = "";

describe.skipIf(!pw)("没人在跟前就停：光照层（页面，光影开）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    const b = await launchBrowser(pw!.chromium, { lit: true });
    browser = b.browser;
    litQuery = b.litQuery;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  const loops = (page: Page) => page.evaluate(() => ({ mode: window.__boardGamesLighting.mode(), sway: window.__boardGamesLighting.sway().timer as boolean, drift: window.__boardGamesLighting.drift().timer as boolean }));

  for (const [when, at] of [["白天（树影、浮尘）", "2026-12-08T10:30:00"], ["夜里（火光）", "2026-12-08T21:30:00"]] as const) {
    it(`${when}：60 秒没操作停，动一下鼠标接着`, { timeout: 90_000 }, async () => {
      const page = await browser.newPage({ viewport: { width: 1200, height: 780 } });
      await pauseClock(page, new Date(at));
      await page.goto(`${base}?${litQuery}`);
      await page.waitForFunction(() => !!window.__deliver);
      await page.evaluate((p: unknown) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), PREFS);
      await page.evaluate(() => window.__boardGamesSetup([112, 113], { you: "black" }));
      await page.clock.runFor(1500);
      // 光照层第一次算光在空闲回调里（真时间），等它一下
      await new Promise((r) => setTimeout(r, 500));
      await page.mouse.move(30, 300);
      await page.clock.runFor(1000);
      const a = await loops(page);
      if (a.mode !== "gl") return void (await page.close());
      expect(a.sway || a.drift).toBe(true);
      await page.clock.fastForward(IDLE_MS);
      await page.clock.runFor(200);
      expect(await loops(page)).toMatchObject({ sway: false, drift: false });
      await page.mouse.move(40, 310);
      await page.clock.runFor(500);
      const c = await loops(page);
      expect(c.sway || c.drift).toBe(true);
      await page.close();
    });
  }
});
