// 围棋点目：出结果的「定输赢」在棋盘下面最前头（侧栏收着也找得到），「接着下」「新局」跟在后面。
// 要无头 Chromium（Playwright）：装了才跑。时间一律用假时钟（pauseClock）。
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, NO_LIGHT, serveWeb, pw, type Page, type Browser } from "./dom-setup.js";

declare const window: any;
declare const document: any;

const PREFS = { ...NO_LIGHT, collapsed: true, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "go", goSize: 9, goHandicap: 0, sides: { go: "first" } };
// 9 路：黑占左边四路、白占右边四路，中间一路隔开；摆完直接点目
const g9 = (x: number, y: number) => y * 9 + x;
const MOVES: number[] = [];
for (let y = 0; y < 9; y++) MOVES.push(g9(3, y), g9(5, y));

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("围棋点目的下沿按钮（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    browser = (await launchBrowser(pw!.chromium)).browser;
  }, 60_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  async function scoring(): Promise<Page> {
    const page = await browser.newPage({ viewport: { width: 1200, height: 780 } });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await pauseClock(page, new Date("2026-12-18T21:00:00+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await page.evaluate((p: unknown) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), PREFS);
    await page.evaluate((m: number[]) => window.__boardGamesGo.setup(m, {}, { score: true }), MOVES);
    for (let k = 0; k < 100 && (await page.evaluate(() => window.__boardGamesGo.snapshot().phase)) !== "score"; k++) await page.clock.runFor(200);
    expect(await page.evaluate(() => window.__boardGamesGo.snapshot().phase)).toBe("score");
    return page;
  }
  const acts = (page: Page) =>
    page.evaluate(() => ["act1", "act2", "act3"].map((id) => { const b = document.getElementById(id); return b.hidden ? null : { text: b.textContent, disabled: b.disabled }; }));

  it("点目时下沿是「定输赢 · 接着下 · 新局」，点「定输赢」出结果", async () => {
    const page = await scoring();
    expect(await acts(page)).toEqual([
      { text: "定输赢", disabled: false },
      { text: "接着下", disabled: false },
      { text: "新局", disabled: false },
    ]);
    await page.click("#act1");
    await page.clock.runFor(500);
    const s = await page.evaluate(() => window.__boardGamesGo.snapshot());
    expect(s.phase).toBe("over");
    // 各占四路，白有贴目
    expect(s.result?.result).toBe("her");
    await page.close();
  }, 60_000);

  it("下沿的「接着下」回到下棋", async () => {
    const page = await scoring();
    await page.click("#act2");
    await page.clock.runFor(300);
    expect(await page.evaluate(() => window.__boardGamesGo.snapshot().phase)).toBe("play");
    await page.close();
  }, 60_000);
});
