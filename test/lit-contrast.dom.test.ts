// 光影开着时桌上的字认得清（补 data-lit-table 那一套）：浅色主题夜里盘边的按钮不刻进盘边、照常写在按钮上、浅墨；
// 白天照旧刻；浅色白天最左那一列没选的那一档用足墨；天亮了自己刻回去。深色主题夜里照旧刻。
// 光影开着（拿不到显卡走 swiftshader，慢）：只在本机跑（test/dom-local.mjs）。时间用 Playwright 的假时钟（pauseClock）。
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, serveWeb, pw, type Browser, type Page } from "./dom-setup.js";

declare const window: any;
declare const document: any;
declare const getComputedStyle: any;

const PREFS = { collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", lighting: "live" };

let server: Server;
let browser: Browser;
let litQuery = "";
let base = "";

describe.skipIf(!pw)("光影开着时盘边的按钮、玩法签（页面，光影开）", () => {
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

  async function open(at: string, theme = "light") {
    const page = await browser.newPage({ viewport: { width: 1200, height: 780 } });
    await pauseClock(page, new Date(at));
    await page.goto(`${base}?${litQuery}`);
    await page.waitForFunction(() => !!window.__deliver);
    if (theme === "dark") await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
    await page.evaluate((p: unknown) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), PREFS);
    await page.evaluate(() => window.__boardGamesSetup([112, 113], { you: "black" }));
    await page.clock.runFor(1500);
    await new Promise((r) => setTimeout(r, 500));
    await page.clock.runFor(100);
    return page;
  }
  const state = (page: Page) =>
    page.evaluate(() => {
      // rgb(0–255) 或 color(srgb 0–1)（color-mix 算出来的是后一种）
      const lum = (c: string) => {
        const m = c.match(/[\d.]+/g)!.map(Number).map((v) => (c.startsWith("color(") ? v * 255 : v));
        const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
        return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]);
      };
      const btn = document.getElementById("act2");
      const mode = document.querySelector("#bar .modes button:not(.on)");
      return {
        mode: window.__boardGamesLighting.mode() as string,
        tone: (document.documentElement.dataset.litTable ?? "") as string,
        carved: document.getElementById("slips").classList.contains("carved") as boolean,
        btnLum: lum(getComputedStyle(btn).color),
        btnAlpha: Number((getComputedStyle(btn).color.match(/\/\s*([\d.]+)/) ?? [])[1] ?? 1),
        modeColor: mode ? (getComputedStyle(mode).color as string) : "",
        ink: getComputedStyle(document.getElementById("bar")).getPropertyValue("--table-text").trim() as string,
      };
    });

  it("浅色、夜里：按钮不刻，字写在按钮上、浅墨", { timeout: 90_000 }, async () => {
    const page = await open("2026-12-08T21:30:00");
    const s = await state(page);
    if (s.mode !== "gl") return void (await page.close());
    expect(s).toMatchObject({ tone: "night", carved: false });
    expect(s.btnAlpha).toBeGreaterThan(0.3);
    expect(s.btnLum).toBeGreaterThan(0.5);
    await page.close();
  });

  it("浅色、白天：按钮刻进盘边；没选的那一档玩法签用足墨", { timeout: 90_000 }, async () => {
    const page = await open("2026-12-08T10:30:00");
    const s = await state(page);
    if (s.mode !== "gl") return void (await page.close());
    expect(s).toMatchObject({ tone: "day", carved: true });
    // 足墨：和 --table-text 一样（不再是七八成的淡墨）
    const probe = await page.evaluate((c: string) => {
      const i = document.createElement("i");
      i.style.color = c;
      document.body.append(i);
      const v = getComputedStyle(i).color;
      i.remove();
      return v;
    }, s.ink);
    expect(s.modeColor).toBe(probe);
    await page.close();
  });

  it("深色主题夜里照旧刻", { timeout: 90_000 }, async () => {
    const page = await open("2026-12-08T21:30:00", "dark");
    const s = await state(page);
    if (s.mode !== "gl") return void (await page.close());
    expect(s).toMatchObject({ tone: "night", carved: true });
    await page.close();
  });

  it("天亮了（光变了）自己刻回去", { timeout: 90_000 }, async () => {
    const page = await open("2026-12-09T06:50:00");
    const s0 = await state(page);
    if (s0.mode !== "gl") return void (await page.close());
    expect(s0).toMatchObject({ tone: "night", carved: false });
    await page.clock.fastForward(60 * 60_000);
    await page.clock.runFor(500);
    await new Promise((r) => setTimeout(r, 500));
    await page.clock.runFor(100);
    expect(await state(page)).toMatchObject({ tone: "day", carved: true });
    await page.close();
  });
});
