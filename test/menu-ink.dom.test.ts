// 菜单每一行底下那一笔朱（web/menu/brush.js）：闲着时先画好，第一次开菜单拿现成的；窗口换了大小照新的大小再备一遍。
// 要无头 Chromium（Playwright）：装了才跑，没装整组跳过。
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { NO_LIGHT, serveWeb, pw, type Browser } from "./dom-setup.js";

declare const window: any;
declare const document: any;

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("菜单那一笔朱", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    browser = (await launchBrowser(pw!.chromium)).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  it("没开菜单就画好了；开的时候就是那几张，不用再画", { timeout: 60_000 }, async () => {
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await page.evaluate((p: unknown) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "normal", game: "gomoku" });
    const inks = () =>
      page.evaluate(() => {
        const rows = [...document.querySelectorAll("#menu .menu-items button")].filter((b: any) => b.dataset.inkWant);
        return { n: rows.length, done: rows.every((b: any) => b.dataset.ink === b.dataset.inkWant), keys: rows.map((b: any) => b.dataset.inkWant) };
      });
    const ready = () =>
      page.waitForFunction(() => {
        const rows = [...document.querySelectorAll("#menu .menu-items button")].filter((b: any) => b.dataset.inkWant);
        return rows.length > 3 && rows.every((b: any) => b.dataset.ink === b.dataset.inkWant);
      });
    await ready();
    expect(await page.evaluate(() => document.getElementById("menu").hidden)).toBe(true);
    const before = await inks();
    await page.click("#menubtn");
    // 刚开的这一刻：要的和备的一样
    const open = await inks();
    expect(open.done).toBe(true);
    expect(open.keys).toEqual(before.keys);
    await page.keyboard.press("Escape");

    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.waitForFunction((k: string) => document.querySelector('#menu [data-go="settings"]').dataset.inkWant !== k, before.keys.at(-1));
    await ready();
    await page.close();
  });
});
