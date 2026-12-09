// 左边「对话」那张纸里的「和她说…」：点进去能打字，回车发出去（五子棋、围棋、象棋，宽窗口和 900 宽）。
// 纸签点开（钉住）和悬停拉开再点进输入框两种都走；插件报了有模型（left 那条 available: true）。
// 覆盖 web/main.js（toggleChat、悬停拉开、#askform 的 submit、keydown 快捷键不吞字）、web/menu/pages.js（renderGamePage 的 #askbox / #askform / #ask）。
// 要无头 Chromium（Playwright）：装了才跑，没装（比如 CI）整组跳过。时间一律用 Playwright 的假时钟（pauseClock）。
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, NO_LIGHT, serveWeb, pw, type Page, type Browser } from "./dom-setup.js";

type Msg = Record<string, unknown>;
declare const window: any;
declare const document: any;

const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, textSize: "l", sides: { gomoku: "first", go: "first", xiangqi: "first" } };
const LEFT = { type: "left", left: { round: 3, day: 40, dayMax: 100, low: false, ready: true }, available: true };

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("「对话」里的输入框能打字、回车发出去（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    browser = (await launchBrowser(pw!.chromium)).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  async function open(game: string, size: { width: number; height: number }) {
    const page = await browser.newPage({ viewport: size });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await pauseClock(page, new Date("2026-12-03T12:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await page.evaluate((ms: Msg[]) => ms.forEach((m) => window.__deliver(m)), [{ type: "prefs", prefs: { ...PREFS, game }, talkLevel: "normal" }, LEFT]);
    await page.clock.runFor(50);
    await page.evaluate(() => (window.__boardGamesSetup([], { you: "black" }), window.__boardGamesHush()));
    await page.clock.runFor(1200);
    await page.evaluate(() => (window.__boardGamesHush(), window.__boardGamesFeel.finish()));
    return page;
  }
  const asks = (page: Page) => page.evaluate(() => window.__sent.filter((m: Msg) => m.type === "ask").map((m: Msg) => m.text));

  async function typeAndSend(page: Page, text: string) {
    await page.click("#ask");
    expect(await page.evaluate(() => document.activeElement?.id)).toBe("ask");
    await page.keyboard.type(text);
    expect(await page.inputValue("#ask")).toBe(text);
    await page.keyboard.press("Enter");
    await page.clock.runFor(50);
    expect(await asks(page)).toContain(text);
    expect(await page.inputValue("#ask")).toBe("");
  }

  for (const size of [
    { width: 1600, height: 900 },
    { width: 900, height: 640 },
  ])
    for (const game of ["gomoku", "go", "xiangqi"])
      it(`${size.width} 宽 · ${game}：点纸签拉开、悬停拉开，都能点进输入框打字、回车发出去`, async () => {
        const page = await open(game, size);
        try {
          // 点纸签：拉开并钉住，焦点直接进输入框
          await page.click("#chat-toggle");
          await page.clock.runFor(600);
          expect(await page.isVisible("#ask")).toBe(true);
          await typeAndSend(page, "su yi shou");
          // 收起，再悬停拉开（1000 宽以下没有悬停拉开，只点）
          await page.keyboard.press("Escape");
          await page.clock.runFor(600);
          if (size.width >= 1000) {
            await page.hover("#chat-toggle");
            await page.clock.runFor(400);
          } else await page.click("#chat-toggle");
          await page.clock.runFor(600);
          await typeAndSend(page, "zai lai");
        } finally {
          await page.close();
        }
      }, 30_000);
});
