// 加载页（index.html 的 #boot）：一打开就盖满小窗、点得穿；
// 插件的第一份偏好到了才收（动效关时马上藏，照常时先淡再藏）。
// 要无头 Chromium（Playwright）：装了才跑，没装（比如 CI）整组跳过。时间用 Playwright 的假时钟。光影关着。
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, NO_LIGHT, serveWeb, pw, type Browser } from "./dom-setup.js";

declare const window: any;
declare const document: any;
type Page = any;

const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "adaptive", adaptOffered: false, adaptSeen: true, game: "gomoku" };

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("加载页（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    browser = (await launchBrowser(pw!.chromium, { lit: false })).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  async function open(reduce: boolean) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 780 } });
    await page.emulateMedia({ reducedMotion: reduce ? "reduce" : "no-preference" });
    await pauseClock(page, new Date("2026-11-28T12:00:01"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    return page;
  }
  const boot = (page: Page) =>
    page.evaluate(() => {
      const el = document.getElementById("boot");
      const r = el.getBoundingClientRect();
      const s = window.getComputedStyle(el);
      const b = document.getElementById("board").getBoundingClientRect();
      const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      return { hidden: el.hidden, gone: el.classList.contains("gone"), w: r.width, h: r.height, vw: window.innerWidth, vh: window.innerHeight, pe: s.pointerEvents, hitBoot: !!hit?.closest("#boot") };
    });

  it("插件的偏好没到：盖满整个小窗，点得穿；偏好到了（动效关）马上藏起来", { timeout: 30_000 }, async () => {
    const page = await open(true);
    let b = await boot(page);
    expect(b).toMatchObject({ hidden: false, gone: false, w: b.vw, h: b.vh, pe: "none", hitBoot: false });
    // 页面已经说了 ready，可还没有偏好：盖子还在
    expect(await page.evaluate(() => window.__sent.some((m: { type: string }) => m.type === "ready"))).toBe(true);
    await page.evaluate((p: unknown) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), PREFS);
    b = await boot(page);
    expect(b.hidden).toBe(true);
    await page.close();
  });

  it("动效照常：偏好到了先淡（.gone），淡完藏起来；再来一份偏好不再动它", { timeout: 30_000 }, async () => {
    const page = await open(false);
    await page.evaluate((p: unknown) => window.__deliver({ type: "prefs", prefs: { ...(p as object), motion: "normal" }, talkLevel: "normal" }), PREFS);
    expect((await boot(page)).gone).toBe(true);
    await page.waitForFunction(() => document.getElementById("boot").hidden, null, { timeout: 5_000 });
    await page.evaluate((p: unknown) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), PREFS);
    expect((await boot(page)).hidden).toBe(true);
    await page.close();
  });
});
