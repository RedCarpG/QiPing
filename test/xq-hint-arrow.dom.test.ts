// 象棋的提示（页面）：指点里点「提示」，棋盘上从起点到落点画出石青的虚线箭头。
// 要无头 Chromium（Playwright）：装了才跑，没装整组跳过。
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { NO_LIGHT, serveWeb, pw, type Browser } from "./dom-setup.js";

declare const window: any;
declare const document: any;

const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "guide", level: "normal", adaptOffered: true, adaptSeen: true, game: "xiangqi", talkLevel: "normal" };

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("象棋提示的箭头（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    browser = (await launchBrowser(pw!.chromium)).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  it("点「提示」：起点到落点的连线上有石青", { timeout: 60_000 }, async () => {
    const page = await browser.newPage({ viewport: { width: 1200, height: 780 } });
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await page.evaluate((p: unknown) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), PREFS);
    await page.evaluate(() => (window.__boardGamesSetup([], { game: "xiangqi", side: "red" }), window.__boardGamesHush()));
    await page.click('button:has-text("提示")');
    await page.waitForFunction(() => window.__boardGames().xiangqi.hints.length > 0, undefined, { timeout: 30_000 });
    // 沿第一步的连线逐点看棋盘画布：偏绿青（g 明显高于 r）的采样点数
    const inked = await page.evaluate(() => {
      const m = window.__boardGames().xiangqi.hints[0];
      const a = window.__boardGamesPointOf(m & 127);
      const b = window.__boardGamesPointOf(m >> 7);
      const board = document.getElementById("board");
      const k = board.width / board.clientWidth;
      const g = board.getContext("2d");
      let n = 0;
      for (let i = 0; i <= 200; i++) {
        const t = i / 200;
        const d = g.getImageData(Math.round((a[0] + (b[0] - a[0]) * t) * k), Math.round((a[1] + (b[1] - a[1]) * t) * k), 1, 1).data;
        if (d[1] - d[0] > 30 && d[3] > 150) n++;
      }
      return n;
    });
    // 只有两头的圈时只扫得到几个点，虚线箭头在的话多得多
    expect(inked).toBeGreaterThan(30);
    await page.close();
  });
});
