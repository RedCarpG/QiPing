// 暂停：主线叫停（全屏、打游戏模式）时那块写清为什么、
// 「接着下」本地解除（主线再叫停就再停）；S 键、Esc 菜单「暂停」手动停，主线 resume 不解你手动的。
// 要无头 Chromium（Playwright）：装了才跑，没装（比如 CI）整组跳过。时间一律用 Playwright 的假时钟。
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, readWeb, NO_LIGHT, listenSafe } from "./dom-setup.js";

type Msg = Record<string, unknown>;
// page.evaluate 里的函数在页面里跑；这里的 tsconfig 不带 DOM 的类型，只给这两个名字
declare const window: unknown;
declare const document: { getElementById(id: string): { hasAttribute(a: string): boolean; className: string } | null; querySelector(s: string): { getAttribute(a: string): string | null } | null };
type Page = {
  goto(u: string): Promise<unknown>;
  evaluate<T, A = unknown>(fn: (a: A) => T, arg?: A): Promise<T>;
  waitForFunction(fn: () => unknown): Promise<unknown>;
  click(sel: string): Promise<void>;
  isVisible(sel: string): Promise<boolean>;
  textContent(sel: string): Promise<string | null>;
  getAttribute(sel: string, a: string): Promise<string | null>;
  focus(sel: string): Promise<void>;
  keyboard: { press(k: string): Promise<void> };
  clock: { install(o?: unknown): Promise<void>; pauseAt(t: Date): Promise<void>; runFor(ms: number): Promise<void> };
  emulateMedia(o: { reducedMotion: "reduce" | "no-preference" }): Promise<void>;
  setViewportSize(o: { width: number; height: number }): Promise<void>;
  addInitScript(fn: () => void): Promise<void>;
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
  window.cirra = { send: (m) => window.__sent.push(m), onMessage: (fn) => { window.__deliver = fn; }, drag() {}, close() {}, onPause: (fn) => { window.__hostPause = fn; }, onResume: (fn) => { window.__hostResume = fn; } };
`;
const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".json": "application/json" };
// 五子棋她先（执子 second）：开局轮到她，暂停着她不该落子
const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "adaptive", adaptOffered: false, adaptSeen: true, game: "gomoku", goSize: 9, goHandicap: 0, goGiver: "her", xqSide: "red", xqHandicap: "none", xqGiver: "her", sides: { gomoku: "second", go: "first", xiangqi: "first" } };

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("暂停（页面）", () => {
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
    browser = (await launchBrowser(pw!.chromium)).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  /** 开一盘五子棋（她先走），回来时她还没落子。 */
  async function open() {
    const page = await browser.newPage({ viewport: { width: 760, height: 520 } });
    await pauseClock(page, new Date("2026-11-17T12:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!(window as unknown as { __deliver?: unknown }).__deliver);
    await page.evaluate((p) => (window as never as { __deliver(m: Msg): void }).__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), PREFS);
    await page.click("#sheet-go");
    return page;
  }
  const st = (page: Page) =>
    page.evaluate(() => {
      const g = (window as never as { __boardGames(): { moves: number } }).__boardGames();
      const p = document.getElementById("paused") as never as { hidden: boolean; dataset: { why?: string } };
      return { moves: g.moves, shown: !p.hidden, why: p.dataset.why ?? null, text: (document.querySelector("#paused-why") as never as { textContent: string }).textContent, status: (document.querySelector("#status") as never as { textContent: string }).textContent };
    });
  const host = (page: Page, on: boolean) => page.evaluate((o) => (window as never as Record<string, () => void>)[o ? "__hostPause" : "__hostResume"](), on);
  /** 等她落子（最多 8 秒假时钟）。 */
  async function herMoved(page: Page) {
    for (let k = 0; k < 80 && (await st(page)).moves < 1; k++) await page.clock.runFor(100);
    return (await st(page)).moves;
  }

  it("主线叫停：那块写清为什么、她不落子；主线 resume 接着下；「接着下」本地解除，主线再叫停就再停", async () => {
    const page = await open();
    await host(page, true);
    let s = await st(page);
    expect(s).toMatchObject({ shown: true, why: "host", status: "暂停了" });
    expect(s.text).toContain("全屏");
    expect(await page.isVisible("#paused-go")).toBe(true);
    await page.clock.runFor(8000);
    expect((await st(page)).moves).toBe(0);
    // 主线 resume：接着下，她落子
    await host(page, false);
    expect((await st(page)).shown).toBe(false);
    expect(await herMoved(page)).toBe(1);
    // 再叫停，点「接着下」：本地解除（主线还没 resume）
    await host(page, true);
    expect((await st(page)).shown).toBe(true);
    await page.click("#paused-go");
    s = await st(page);
    expect(s.shown).toBe(false);
    expect(s.status).not.toBe("暂停了");
    // 主线再叫停：再停
    await host(page, true);
    expect((await st(page)).shown).toBe(true);
    await page.close();
  }, 40_000);

  it("「接着下」以后她接着想、落子", async () => {
    const page = await open();
    await host(page, true);
    await page.clock.runFor(5000);
    expect((await st(page)).moves).toBe(0);
    await page.click("#paused-go");
    expect(await herMoved(page)).toBe(1);
    await page.close();
  }, 40_000);

  it("手动暂停：S 停、S 接着下；主线 resume 不解你手动的；Esc 菜单里「暂停」「取消暂停」同一件事", async () => {
    const page = await open();
    await page.focus("#board");
    await page.keyboard.press("s");
    let s = await st(page);
    expect(s).toMatchObject({ shown: true, why: "you" });
    expect(s.text).toContain("你按了暂停");
    await page.clock.runFor(8000);
    expect((await st(page)).moves).toBe(0);
    // 主线叫停又 resume：你手动的还停着
    await host(page, true);
    await host(page, false);
    expect((await st(page))).toMatchObject({ shown: true, why: "you" });
    await page.keyboard.press("S");
    expect((await st(page)).shown).toBe(false);
    expect(await herMoved(page)).toBe(1);
    // Esc 菜单：「暂停」一行（只在下着时有）。先等她落子的动效播完（正在播时 Esc 只用来跳过）
    await page.clock.runFor(2000);
    await page.keyboard.press("Escape");
    expect(await page.isVisible('#menu [data-go="pause"]')).toBe(true);
    expect(await page.textContent("#menu-pause-name")).toBe("暂停");
    await page.click('#menu [data-go="pause"]');
    s = await st(page);
    expect(s).toMatchObject({ shown: true, why: "you" });
    expect(await page.isVisible("#menu")).toBe(false);
    await page.keyboard.press("Escape");
    expect(await page.textContent("#menu-pause-name")).toBe("取消暂停");
    await page.click('#menu [data-go="pause"]');
    expect((await st(page)).shown).toBe(false);
    await page.close();
  }, 40_000);

  it("没在下的时候（新局页）S 不停，菜单里没有「暂停」", async () => {
    const page = await browser.newPage({ viewport: { width: 760, height: 520 } });
    await pauseClock(page, new Date("2026-11-17T12:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!(window as unknown as { __deliver?: unknown }).__deliver);
    await page.evaluate((p) => (window as never as { __deliver(m: Msg): void }).__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), PREFS);
    await page.keyboard.press("s");
    expect((await st(page)).shown).toBe(false);
    expect(await page.isVisible('#menu [data-go="pause"]')).toBe(false);
    await page.close();
  }, 30_000);
});
