// 左下「对话」那一格（#feed）滚到哪：拉开、一盘下完时一律看最新一句；新话进来时原来在底部才跟到底，往上翻着看旧话时不动。
// 覆盖 web/main.js（toggleChat、renderChat、feedToEnd）、web/side.js（renderFeed 的 stickBottom）。
// 要无头 Chromium（Playwright）：装了才跑。时间一律用假时钟（pauseClock）。
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, NO_LIGHT, serveWeb, pw, type Page, type Browser } from "./dom-setup.js";

declare const window: any;
declare const document: any;

const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", sides: { gomoku: "first", go: "first", xiangqi: "first" } };
const LEFT = { type: "left", available: true, left: { round: 4, day: 90, dayMax: 100, low: false, ready: true, level: "normal" } };
const C15 = "ABCDEFGHIJKLMNO";
const at15 = (n: string) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
const MOVES = ["H8", "H9", "I7", "G9", "G7", "I9", "J6", "F9"].map(at15);
const her = (id: string, text: string, turn = 8) => ({ type: "her", id, kind: "moment", text, via: "model", done: true, turn });
/** 一列放不下：十几句，长短不一。 */
const SAYS = Array.from({ length: 14 }, (_, k) => her(`s${k}`, k % 3 ? `第 ${k + 1} 句：这一手我想了想，还是先守一守，边上那块留着以后再说。` : `第 ${k + 1} 句，来。`));

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("「对话」打开、下完、来新话时滚到哪（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    browser = (await launchBrowser(pw!.chromium)).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  async function open(o: { w?: number; h?: number; motion?: "less" | "off" } = {}): Promise<Page> {
    const page = await browser.newPage({ viewport: { width: o.w ?? 1200, height: o.h ?? 780 } });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await pauseClock(page, new Date("2026-11-28T21:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    const prefs = { ...PREFS, ...(o.motion ? { motion: o.motion } : {}) };
    await page.evaluate(([p, l]: any[]) => [{ type: "prefs", prefs: p, talkLevel: "normal" }, l].forEach((m) => window.__deliver(m)), [prefs, LEFT]);
    await page.evaluate((m: number[]) => (window.__boardGamesSetup(m, { you: "black", game: "gomoku" }), window.__boardGamesHush()), MOVES);
    await page.clock.runFor(1200);
    await page.evaluate(() => (window.__boardGamesHush(), window.__boardGamesFeel.finish()));
    return page;
  }
  const say = async (page: Page, l: unknown[]) => {
    await page.evaluate((m: unknown[]) => m.forEach((x) => window.__deliver(x)), l);
    await page.clock.runFor(100);
  };
  /** 滚完：平滑滚动是浏览器照真时间走的（假时钟管不到），要真等一会儿、也要假时钟往前走帧，两样一起推，等到不在滚（feed 上没有 data-auto）、scrollTop 不再变。 */
  const settle = async (page: Page) => {
    await page.clock.runFor(700);
    await page.evaluate(() => document.getAnimations().forEach((a: any) => a.effect?.getComputedTiming().endTime !== Infinity && a.finish()));
    let last = -1;
    for (let k = 0; k < 60; k++) {
      const now = await page.evaluate(() => {
        const f = document.getElementById("feed");
        return f.dataset.auto ? -2 : f.scrollTop;
      });
      if (now >= 0 && now === last) break;
      last = now;
      await page.clock.runFor(50);
      await new Promise((r) => setTimeout(r, 50));
    }
  };
  /** 离底还有多少像素；能不能滚（一列放不下才有意义）；最后一行是谁。 */
  /** 「在最底」差多少以内：固定画面缩放以后 scrollTop 按窗口的真像素取整，到了底也可能差一两个 CSS 像素 */
  const BOTTOM = 3;
  const where = (page: Page) =>
    page.evaluate(() => {
      const f = document.getElementById("feed");
      return {
        gap: Math.round(f.scrollHeight - f.scrollTop - f.clientHeight),
        top: Math.round(f.scrollTop),
        over: f.scrollHeight - f.clientHeight,
        last: f.lastElementChild?.textContent ?? "",
        open: document.getElementById("chat").classList.contains("open"),
      };
    });
  const toggle = async (page: Page) => {
    await page.click("#chat-toggle");
    await settle(page);
  };
  const scrollUp = (page: Page) =>
    page.evaluate(() => {
      const f = document.getElementById("feed");
      f.scrollTop = 0;
      f.dispatchEvent(new Event("scroll"));
    });

  it("下完一盘再点开「对话」：停在最底，最后一行是她终局说的那句", async () => {
    // 900 宽一次只开一张纸：下完不自动拉开对话，自己点开
    for (const w of [1200, 900]) {
      const page = await open({ w });
      await say(page, SAYS.slice(0, 10));
      // 拉开过、往上翻过，收起
      await toggle(page);
      await scrollUp(page);
      await toggle(page);
      expect((await where(page)).open).toBe(false);
      await say(page, SAYS.slice(10));
      await page.evaluate(() => window.__boardGamesEnd({ youResigned: true }));
      await say(page, [her("end", "这盘就到这儿，你最后那几手急了。", 9)]);
      for (let k = 0; k < 160 && !(await page.evaluate(() => document.getElementById("ledger").classList.contains("rv"))); k++) await page.clock.runFor(100);
      await settle(page);
      if (!(await where(page)).open) await toggle(page);
      const s = await where(page);
      expect(s.open, `${w}`).toBe(true);
      expect(s.over, `${w}：一列放得下就测不出来`).toBeGreaterThan(40);
      expect(s.gap, `${w}`).toBeLessThan(BOTTOM);
      expect(s.last, `${w}`).toContain("急了");
      await page.close();
    }
  }, 90_000);

  it("收起以后她又说了几句，再打开：停在最底", async () => {
    const page = await open();
    await say(page, SAYS.slice(0, 8));
    await toggle(page);
    await scrollUp(page);
    await toggle(page);
    await say(page, SAYS.slice(8));
    await toggle(page);
    const s = await where(page);
    expect(s.over).toBeGreaterThan(40);
    expect(s.gap).toBeLessThan(BOTTOM);
    expect(s.last).toContain("第 14 句");
    await page.close();
  }, 30_000);

  it("往上翻着看旧话时来了新话：位置不动", async () => {
    const page = await open();
    await say(page, SAYS.slice(0, 12));
    await toggle(page);
    await page.evaluate(() => {
      const f = document.getElementById("feed");
      f.scrollTop = 30;
      f.dispatchEvent(new Event("scroll"));
    });
    await page.clock.runFor(50);
    const before = await where(page);
    expect(before.over).toBeGreaterThan(100);
    await say(page, SAYS.slice(12));
    await settle(page);
    const after = await where(page);
    expect(after.top).toBe(before.top);
    expect(after.gap).toBeGreaterThan(40);
    await page.close();
  }, 30_000);

  it("在最底时来了新话：跟到底；动效「关」也一样（直接跳过去）", async () => {
    for (const motion of [undefined, "off"] as const) {
      const page = await open({ motion });
      await say(page, SAYS.slice(0, 12));
      await toggle(page);
      expect((await where(page)).gap, `${motion}`).toBeLessThan(BOTTOM);
      await say(page, SAYS.slice(12));
      if (motion === "off") {
        // 不做平滑滚动：这一帧就到底
        await page.clock.runFor(50);
        expect((await where(page)).gap, "关：直接到底").toBeLessThan(BOTTOM);
      }
      await settle(page);
      const s = await where(page);
      expect(s.gap, `${motion}`).toBeLessThan(BOTTOM);
      expect(s.last, `${motion}`).toContain("第 14 句");
      await page.close();
    }
  }, 60_000);
});
