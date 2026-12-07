// 宽、中窗口的「对话」是左下角一列（css/talk.css；web/main.js 的 talkBox、renderChat、ageFeed、clearTalk）：
// 收着是和棋盘下沿齐的一行「︿ 对话」，后面是收着时她新说了几句；拉开从那一行往上长，上沿在左列和她的罐底下，
// 宽窗口只铺左边桌面（多压进棋盘 14px），中窗口至少 340 宽；旧话一层比一层淡，指上去整列清楚、移开 2 秒淡回去。窄窗口照旧是纸。
// 要无头 Chromium（Playwright）：装了才跑。时间一律用假时钟（pauseClock）。
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, NO_LIGHT, serveWeb, pw, type Page, type Browser } from "./dom-setup.js";

declare const window: any;
declare const document: any;
declare const getComputedStyle: any;

const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal" };
const LEFT = { type: "left", available: true, left: { round: 4, day: 90, dayMax: 100, low: false, ready: true, level: "normal" } };
const C15 = "ABCDEFGHIJKLMNO";
const at15 = (n: string) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
const MOVES = ["H8", "H9", "I7", "G9"].map(at15);
const her = (id: string, text: string) => ({ type: "her", id, kind: "moment", text, via: "model", done: true, turn: 4 });
const SAYS = [her("a", "来，这盘你先。"), her("b", "开局还算稳。"), her("c", "我往中间压一压。"), her("d", "这一手有点意思。")];

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("「对话」在左下一列（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    browser = (await launchBrowser(pw!.chromium)).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  async function open(width: number, height: number): Promise<Page> {
    const page = await browser.newPage({ viewport: { width, height } });
    await pauseClock(page, new Date("2026-11-28T21:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await page.evaluate(([p, l]: any[]) => [{ type: "prefs", prefs: p, talkLevel: "normal" }, l].forEach((m) => window.__deliver(m)), [PREFS, LEFT]);
    await page.evaluate((m: number[]) => (window.__boardGamesSetup(m, { you: "black", game: "gomoku" }), window.__boardGamesHush()), MOVES);
    await page.evaluate((l: any[]) => l.forEach((m) => window.__deliver(m)), SAYS);
    await page.clock.runFor(500);
    return page;
  }
  const settle = async (page: Page) => {
    await page.clock.runFor(600);
    await page.evaluate(() => document.getAnimations().forEach((a: any) => a.finish()));
  };
  const geo = (page: Page) =>
    page.evaluate(() => {
      const box = (id: string) => document.getElementById(id).getBoundingClientRect();
      const rail = ["menubtn", "kinds", "modes"].map(box).filter((b: any) => b.width);
      const rows = [...document.getElementById("feed").children].map((e: any) => Number(getComputedStyle(e).opacity));
      return {
        chat: document.getElementById("chat").className as string,
        tog: box("chat-toggle"),
        panel: box("chat-panel"),
        board: box("board"),
        railBottom: Math.max(...rail.map((b: any) => b.bottom)),
        rows,
        fresh: document.getElementById("chat-new").textContent as string,
        herline: getComputedStyle(document.getElementById("herline")).visibility === "visible" && !document.getElementById("herline").hidden,
      };
    });

  it("1200×780：收着是左下一行（和棋盘下沿齐、在棋盘左边）；拉开往上长，不压左列、只多压进棋盘 14px", async () => {
    const page = await open(1200, 780);
    const c = await geo(page);
    expect(c.chat).toContain("stack");
    expect(c.chat).not.toContain("open");
    expect(c.tog.width).toBeGreaterThan(c.tog.height);
    expect(c.tog.height).toBeGreaterThanOrEqual(32);
    expect(Math.abs(c.tog.bottom - c.board.bottom)).toBeLessThan(2);
    expect(c.tog.right).toBeLessThan(c.board.left);
    await page.click("#chat-toggle");
    await settle(page);
    const o = await geo(page);
    expect(o.chat).toContain("open");
    expect(o.panel.top).toBeGreaterThanOrEqual(o.railBottom);
    expect(o.panel.bottom).toBeLessThanOrEqual(o.tog.top);
    expect(o.panel.right).toBeLessThanOrEqual(o.board.left + 15);
    // 竖写的那一句让开（最新一句就在这一列最底下）
    expect(o.herline).toBe(false);
    await page.close();
  }, 60_000);

  it("旧话一层比一层淡；指上去整列清楚，移开 2 秒后淡回去", async () => {
    const page = await open(1200, 780);
    await page.click("#chat-toggle");
    await settle(page);
    const o = await geo(page);
    const n = o.rows.length;
    expect(n).toBeGreaterThanOrEqual(4);
    expect(o.rows[n - 1]).toBe(1);
    for (let k = 1; k < n; k++) expect(o.rows[k]).toBeGreaterThanOrEqual(o.rows[k - 1]);
    expect(o.rows[0], JSON.stringify([o.chat, o.rows])).toBeLessThan(0.7);
    await page.hover("#chat-panel");
    await settle(page);
    const h = await geo(page);
    expect(h.chat).toContain("clear");
    expect(h.rows.every((x: number) => x === 1)).toBe(true);
    // 指着棋盘（焦点在输入框里不算）
    await page.mouse.move(700, 300);
    await page.clock.runFor(1500);
    expect((await geo(page)).chat).toContain("clear");
    await page.clock.runFor(700);
    await settle(page);
    const back = await geo(page);
    expect(back.chat).not.toContain("clear");
    expect(back.rows[0]).toBeLessThan(0.7);
    await page.close();
  }, 60_000);

  it("收着时她新说的几句记个数，拉开看过就清掉", async () => {
    const page = await open(1200, 780);
    // 开局以来她说的四句都是收着时说的
    expect((await geo(page)).fresh).toBe("4");
    await page.click("#chat-toggle");
    await settle(page);
    await page.click("#chat-toggle");
    await settle(page);
    await page.evaluate((l: any[]) => l.forEach((m) => window.__deliver(m)), [her("e", "想好了再下。"), her("f", "我等你。")]);
    await page.clock.runFor(300);
    const c = await geo(page);
    expect(c.fresh).toBe("2");
    expect(await page.getAttribute("#chat-toggle", "aria-label")).toContain("2 句");
    await page.click("#chat-toggle");
    await settle(page);
    await page.click("#chat-toggle");
    await settle(page);
    expect((await geo(page)).fresh).toBe("");
    await page.close();
  }, 60_000);

  it("900×640：左边桌面窄，拉开至少 340 宽（压到棋盘上），下沿照旧在收着那一行上面", async () => {
    const page = await open(900, 640);
    await page.click("#chat-toggle");
    await settle(page);
    const o = await geo(page);
    expect(o.chat).toContain("stack");
    expect(o.panel.width + 10).toBeGreaterThanOrEqual(340);
    expect(o.panel.top).toBeGreaterThanOrEqual(o.railBottom);
    expect(o.panel.bottom).toBeLessThanOrEqual(o.tog.top);
    await page.close();
  }, 60_000);

  it("窄窗口照旧是纸（不是左下一列）", async () => {
    const page = await open(420, 820);
    expect((await geo(page)).chat).not.toContain("stack");
    await page.close();
  }, 60_000);
});
