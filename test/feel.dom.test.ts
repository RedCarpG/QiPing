// 手感基础在真页面里效果层、大字层 aria-hidden 且点得穿；没效果时 rAF 0 帧；Esc、点棋盘、窗口藏起来、
// 宿主 onPause 跳到最后；一颤只动棋盘和效果层、≤ 3 像素；动效设置默认跟系统、点了存进偏好、偏好到了照偏好。
// 要无头 Chromium（Playwright）：装了才跑，没装整组跳过。时间一律用 Playwright 的假时钟（install 后 pauseAt），不用真时钟。
/* eslint-disable @typescript-eslint/no-explicit-any */
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, readWeb, NO_LIGHT, listenSafe } from "./dom-setup.js";
import { openPage, openSavedTab } from "./helpers.js";

declare const window: any;
declare const document: any;
// 只在 page.evaluate 里（浏览器那边）用到；tsconfig 不带 DOM 库，照别的页面测试在这里声明
declare const getComputedStyle: any;
declare const PointerEvent: any;
type Page = {
  goto(u: string): Promise<unknown>;
  evaluate<T, A = unknown>(fn: (a: A) => T, arg?: A): Promise<T>;
  waitForFunction(fn: () => unknown): Promise<unknown>;
  click(sel: string): Promise<void>;
  keyboard: { press(k: string): Promise<void> };
  clock: { install(o?: unknown): Promise<void>; pauseAt(t: Date): Promise<void>; runFor(ms: number): Promise<void> };
  emulateMedia(o: { reducedMotion: "reduce" | "no-preference" }): Promise<void>;
  close(): Promise<void>;
};
type Browser = { newPage(o: unknown): Promise<Page>; close(): Promise<void> };

let pw: { chromium: { launch(): Promise<Browser> } } | null = null;
try {
  pw = createRequire(import.meta.url)("playwright");
} catch {
  pw = null;
}

const web = join(__dirname, "..", "web");
const FAKE = `
  window.__sent = [];
  window.cirra = { send: (m) => window.__sent.push(m), onMessage: (fn) => { window.__deliver = fn; }, drag() {}, close() {},
    onPause(fn) { window.__pause = fn; }, onResume() {} };
`;
const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".json": "application/json" };
const PREFS = { ...NO_LIGHT, collapsed: false, tab: "settings", mode: "play", level: "adaptive", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal" };

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("手感基础（页面）", () => {
  beforeAll(async () => {
    server = createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://x");
      if (url.pathname === "/_/window.js") return void res.writeHead(200, { "content-type": "text/javascript" }).end(FAKE);
      const file = normalize(join(web, url.pathname === "/" ? "index.html" : url.pathname));
      if (!file.startsWith(web) || !existsSync(file)) return void res.writeHead(404).end();
      res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(readWeb(file));
    });
    await listenSafe(server);
    const addr = server.address();
    base = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}/`;
    // 本机默认走显卡（光照层开着、真的在算光），拿不到显卡退回 swiftshader（test/screens/launch.mjs）
    browser = (await launchBrowser(pw!.chromium)).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  async function open({ reduce = false, prefs = {} as Record<string, unknown> } = {}) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 780 } });
    await page.emulateMedia({ reducedMotion: reduce ? "reduce" : "no-preference" });
    await pauseClock(page, new Date("2026-11-22T12:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await page.evaluate((p) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), { ...PREFS, ...prefs });
    await page.clock.runFor(50);
    // 偏好里那一页（设置、棋缘……）在菜单里，点进去
    await openSavedTab(page);
    return page;
  }
  /** 播一下（dur 毫秒），完了 window.__done 记一笔；amp > 0 时一颤。 */
  const play = (page: Page, dur = 1000, amp = 0) =>
    page.evaluate(
      ([d, a]) => {
        window.__done = 0;
        window.__boardGamesFeel.play({ dur: d, frame: (c: any) => a && c.tremble(0, a, 220), done: () => window.__done++ });
      },
      [dur, amp] as const,
    );
  const state = (page: Page) =>
    page.evaluate(() => ({
      done: window.__done as number,
      busy: window.__boardGamesFeel.busy() as boolean,
      spinning: window.__boardGamesFeel.spinning() as boolean,
      ticks: window.__boardGamesFeel.ticks() as number,
    }));

  it("效果层、大字层：读屏不念、点得穿", { timeout: 30_000 }, async () => {
    const page = await open();
    const layers = await page.evaluate(() =>
      ["fx", "big"].map((id) => {
        const el = document.getElementById(id);
        return { hidden: el.getAttribute("aria-hidden"), pe: getComputedStyle(el).pointerEvents, pos: getComputedStyle(el).position, tab: el.tabIndex };
      }),
    );
    for (const l of layers) expect(l).toEqual({ hidden: "true", pe: "none", pos: "absolute", tab: -1 });
    // 效果层和棋盘一样大、一样位置
    const box = await page.evaluate(() => ["board", "fx"].map((id) => document.getElementById(id).getBoundingClientRect().toJSON()));
    expect(box[1]).toEqual(box[0]);
    await page.close();
  });

  it("没效果时 rAF 0 帧；播完就停", { timeout: 30_000 }, async () => {
    const page = await open();
    await page.clock.runFor(2000);
    expect(await state(page)).toMatchObject({ busy: false, spinning: false, ticks: 0 });
    await play(page, 300);
    await page.clock.runFor(100);
    expect((await state(page)).spinning).toBe(true);
    await page.clock.runFor(400);
    const after = await state(page);
    expect(after).toMatchObject({ done: 1, busy: false, spinning: false });
    await page.clock.runFor(1000);
    expect((await state(page)).ticks).toBe(after.ticks);
    await page.close();
  });

  it("Esc、点棋盘、窗口藏起来、宿主 onPause：跳到最后", { timeout: 30_000 }, async () => {
    const page = await open();
    await play(page);
    await page.clock.runFor(50);
    await page.keyboard.press("Escape");
    expect(await state(page)).toMatchObject({ done: 1, busy: false });

    await play(page);
    await page.clock.runFor(50);
    // 新局笺盖着棋盘（没开局），直接在棋盘上按下去
    await page.evaluate(() => document.getElementById("board").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })));
    expect(await state(page)).toMatchObject({ done: 1, busy: false });

    await play(page);
    await page.clock.runFor(50);
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(await state(page)).toMatchObject({ done: 1, busy: false });

    await page.evaluate(() => Object.defineProperty(document, "hidden", { configurable: true, get: () => false }));
    await play(page);
    await page.clock.runFor(50);
    await page.evaluate(() => window.__pause());
    expect(await state(page)).toMatchObject({ done: 1, busy: false });
    await page.close();
  });

  it("一颤只动棋盘和效果层、≤ 3 像素；「少」不震", { timeout: 30_000 }, async () => {
    const page = await open();
    await play(page, 400, 9);
    let most = 0;
    for (let k = 0; k < 20; k++) {
      await page.clock.runFor(10);
      const t = await page.evaluate(() => ["board", "fx", "big", "stage"].map((id) => document.getElementById(id).style.translate as string));
      for (const v of [t[0], t[1]]) for (const n of (v || "0px 0px").split(" ")) most = Math.max(most, Math.abs(parseFloat(n)));
      expect(t[2]).toBe("");
      expect(t[3]).toBe("");
    }
    expect(most).toBeGreaterThan(0.5);
    expect(most).toBeLessThanOrEqual(3);
    await page.clock.runFor(500);
    expect(await page.evaluate(() => document.getElementById("board").style.translate)).toBe("");

    await page.click('[data-fx="less"]');
    await play(page, 400, 9);
    for (let k = 0; k < 10; k++) {
      await page.clock.runFor(10);
      expect(await page.evaluate(() => document.getElementById("board").style.translate)).toBe("");
    }
    await page.close();
  });

  it("动效设置：默认跟系统；点了存进偏好；偏好到了照偏好", { timeout: 30_000 }, async () => {
    let page = await open({ reduce: true });
    expect(await page.evaluate(() => document.documentElement.dataset.motion)).toBe("off");
    expect(await page.evaluate(() => document.querySelector('[data-fx="off"]').getAttribute("aria-checked"))).toBe("true");
    // 「关」：播一下直接到最后，不转 rAF
    await play(page);
    expect(await state(page)).toMatchObject({ done: 1, spinning: false, ticks: 0 });
    await page.click('[data-fx="normal"]');
    expect(await page.evaluate(() => document.documentElement.dataset.motion)).toBe("normal");
    const sent = await page.evaluate(() => window.__sent.filter((m: any) => m.type === "prefs").at(-1));
    expect(sent.prefs.motion).toBe("normal");
    expect(await page.evaluate(() => document.querySelector('[data-fx="normal"]').getAttribute("aria-checked"))).toBe("true");
    await page.close();

    page = await open();
    expect(await page.evaluate(() => document.documentElement.dataset.motion)).toBe("normal");
    await page.close();
    page = await open({ prefs: { motion: "less" } });
    expect(await page.evaluate(() => document.documentElement.dataset.motion)).toBe("less");
    await page.close();
  });
});
