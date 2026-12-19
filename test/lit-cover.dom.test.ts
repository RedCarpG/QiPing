// 光照层的画布（#lit，放在 #stage 里）任何时候都盖满 #wrap：棋盘为「本局」往左让（main.js placeSlips 的 paperShift）时
// 画布跟着 #stage 挪，要按让完的位置重新量，不然窗口另一边露出一条没受光的桌面。
// 光影关着时没有这张画布，所以开着测：只在本机跑（test/dom-local.mjs），软件渲染时带 ?litsoft&litq=low（test/screens/launch.mjs）。
// 要无头 Chromium（Playwright）：装了才跑，没装整组跳过。时间用 Playwright 的假时钟（install 后 pauseAt）。
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, serveWeb, pw, stageOff, type Browser } from "./dom-setup.js";

declare const window: any;
declare const document: any;

const PREFS = { lighting: "live", collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal" };
const C15 = "ABCDEFGHIJKLMNO";
const at15 = (n: string) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
const GOMOKU = ["H8", "H9", "I7", "G9", "G7", "I9", "J6", "F9", "K5", "G10", "I10", "F11"].map(at15);

let server: Server;
let browser: Browser;
let base = "";
let litQuery = "";

describe.skipIf(!pw)("光照画布盖满窗口（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    ({ browser, litQuery } = await launchBrowser(pw!.chromium, { lit: true }));
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  it("下完进复盘、棋盘为「本局」往左让了：光照画布照让完的位置盖满 #wrap", { timeout: 60_000 }, async () => {
    const page = await browser.newPage({ viewport: { width: 900, height: 640 } });
    // 按真实窗口排（固定画面里 1600 × 900 的桌面够宽，「本局」那张纸不压子、棋盘不让，测不到让完的位置）
    await stageOff(page);
    await pauseClock(page, new Date("2026-11-22T12:00:01+08:00"));
    await page.goto(litQuery ? `${base}?${litQuery}` : base);
    await page.waitForFunction(() => !!window.__deliver);
    await page.evaluate((p: unknown) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), PREFS);
    await page.clock.runFor(50);
    await page.evaluate((m: number[]) => (window.__boardGamesSetup(m, { you: "black" }), window.__boardGamesHush()), GOMOKU);
    const x0 = await page.evaluate(() => document.getElementById("stage").getBoundingClientRect().left);
    await page.evaluate(() => window.__boardGamesEnd({ youResigned: true }));
    for (let k = 0; k < 120 && !(await page.evaluate(() => document.getElementById("ledger").classList.contains("rv"))); k++) await page.clock.runFor(100);
    await page.clock.runFor(2000);
    const got = await page.evaluate(() => {
      const box = (e: any) => {
        const r = e.getBoundingClientRect();
        return { l: r.left, t: r.top, r: r.right, b: r.bottom };
      };
      return { wrap: box(document.getElementById("wrap")), lit: box(document.getElementById("lit")), x: document.getElementById("stage").getBoundingClientRect().left };
    });
    // 这一步要真的让过（不然测不到）
    expect(got.x).toBeLessThan(x0 - 10);
    expect(got.lit.l).toBeLessThanOrEqual(got.wrap.l);
    expect(got.lit.t).toBeLessThanOrEqual(got.wrap.t);
    expect(got.lit.r).toBeGreaterThanOrEqual(got.wrap.r);
    expect(got.lit.b).toBeGreaterThanOrEqual(got.wrap.b);
    await page.close();
  });
});
