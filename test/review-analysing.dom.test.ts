// 复盘页底那一行：引擎还在逐手分析时写「分析中」加三个跳的点（不写几 / 几，不说成她在看），算完了就没有；
// 不要这一局了（开新的一局）复盘和分析一起停。拿 9 路那一盘（test/go-g4-game.ts）。
// 「分析中」那一下在假时钟下一闪就过（切片一下就跑完），样子看 test/screens/shoot-go-review.mjs（真时钟）。
// 覆盖 web/review/page.js 的 setNote、web/review/index.js 的 dropReview。要无头 Chromium（Playwright）：装了才跑。时间一律用假时钟（pauseClock）。
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, NO_LIGHT, serveWeb, pw, type Browser } from "./dom-setup.js";
import { G9_MARGIN, G9_MOVES, G9_SCORES } from "./go-g4-game.js";

type Msg = Record<string, unknown>;
declare const window: any;
declare const document: any;

const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "go", goSize: 9 };
const REC = {
  id: "20261117-214000-a9b9",
  meta: { game: "go", size: 9, handicap: 0, komi: 7.5, mode: "play", level: "normal", you: "black", result: "her", margin: G9_MARGIN, dead: [], turns: G9_MOVES.length },
  moves: G9_MOVES.map((cell, k) => ({ cell, by: k % 2 ? "her" : "you", score: G9_SCORES[k], diff: null })),
  talk: [],
};

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("复盘页底的分析进度（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    browser = (await launchBrowser(pw!.chromium)).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  it("算完了页底不再写「分析中」，也不写「她在看这一局」；开新的一局，复盘和分析都停", async () => {
    const page = await browser.newPage({ viewport: { width: 1200, height: 860 } });
    await pauseClock(page, new Date("2026-11-28T21:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await page.evaluate((p: Msg) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), PREFS);
    await page.evaluate((r: Msg) => window.__deliver({ type: "record", record: r }), REC);
    await page.clock.runFor(200);
    await page.click("#act1");
    for (let k = 0; k < 100 && (await page.evaluate(() => window.__boardGames().review.analyzed < window.__boardGames().review.n + 1)); k++) await page.clock.runFor(100);
    await page.clock.runFor(100);
    const note = () =>
      page.evaluate(() => {
        const n = document.getElementById("rv-note");
        return { busy: n.classList.contains("busy"), dots: n.querySelectorAll(".think i").length, text: n.textContent.trim() };
      });
    expect(await note()).toEqual({ busy: false, dots: 0, text: "" });
    expect(await page.evaluate(() => document.getElementById("p-review").textContent)).not.toContain("她在看这一局");
    // 开新的一局：这一局的复盘、分析都停
    await page.evaluate(() => window.__deliver({ type: "start", by: "page", game: "go" }));
    await page.clock.runFor(300);
    expect(await page.evaluate(() => window.__boardGames().review)).toBe(null);
    expect((await note()).busy).toBe(false);
    await page.close();
  }, 120_000);
});
