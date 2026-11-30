// 右上的收起、放大（主线接口 1.41：cirra.minimize / maximize / maximized / onMaximize，cirra-deskpet docs/plugin-windows.md §7）：
// 这台 Cirra 有才出按钮；点了叫主线；放大着时换成「还原」，双击上沿放大（主线发 onMaximize）按钮也跟着换。宽、窄窗口都在 × 左边。
// 要无头 Chromium（Playwright）：装了才跑，没装（比如 CI）整组跳过。时间用 Playwright 的假时钟。光影关着。
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, readWeb, NO_LIGHT, listenSafe } from "./dom-setup.js";

/* eslint-disable @typescript-eslint/no-explicit-any */
declare const window: any;
declare const document: any;
type Page = any;
type Browser = { newPage(o: unknown): Promise<Page>; close(): Promise<void> };

let pw: { chromium: { launch(): Promise<Browser> } } | null = null;
try {
  pw = createRequire(import.meta.url)("playwright");
} catch {
  pw = null;
}

const web = join(__dirname, "..", "web");
const BASE = `send: (m) => window.__sent.push(m), onMessage: (fn) => { window.__deliver = fn; }, drag() {}, close() {}, onPause() {}, onResume() {}`;
/** 老的 Cirra：没有收起、放大。 */
const OLD = `window.__sent = []; window.cirra = { ${BASE} };`;
/** 主线 1.41：有收起、放大；叫了记下来，放大由测试用 __setMax 模拟主线回的 onMaximize。 */
const NEW = `
  window.__sent = []; window.__calls = []; window.__max = false; window.__maxFns = [];
  window.__setMax = (on) => { window.__max = on; for (const f of window.__maxFns) f(on); };
  window.cirra = { ${BASE},
    minimize() { window.__calls.push("minimize"); },
    maximize() { window.__calls.push("maximize"); },
    maximized: () => window.__max,
    onMaximize(fn) { window.__maxFns.push(fn); return () => {}; } };
`;
let fake = NEW;
const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".json": "application/json" };
const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "adaptive", adaptOffered: false, adaptSeen: true, game: "gomoku" };

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("右上的收起、放大（页面）", () => {
  beforeAll(async () => {
    server = createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://x");
      if (url.pathname === "/_/window.js") return void res.writeHead(200, { "content-type": "text/javascript" }).end(fake);
      const file = normalize(join(web, url.pathname === "/" ? "index.html" : url.pathname));
      if (!file.startsWith(web) || !existsSync(file)) return void res.writeHead(404).end();
      res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(readWeb(file));
    });
    await listenSafe(server);
    const addr = server.address();
    base = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}/`;
    browser = (await launchBrowser(pw!.chromium, { lit: false })).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  async function open(which: string, size = { width: 1200, height: 780 }) {
    fake = which;
    const page = await browser.newPage({ viewport: size });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await pauseClock(page, new Date("2026-11-28T12:00:01"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await page.evaluate((p: unknown) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), PREFS);
    await page.clock.runFor(300);
    return page;
  }
  const btns = (page: Page) =>
    page.evaluate(() => {
      const one = (id: string) => {
        const b = document.getElementById(id);
        const r = b.getBoundingClientRect();
        return { shown: !b.hidden && r.width > 0, icon: b.querySelector("use")?.getAttribute("href") ?? null, label: b.getAttribute("aria-label"), left: r.left, right: r.right, top: r.top, w: r.width };
      };
      // 左上那一簇里最靠右的（窄窗口是「玩法」），量音量按钮和它叠不叠
      const cluster = Math.max(...["menubtn", "kinds", "modeline"].map((id) => document.getElementById(id)).filter((e: any) => e.getClientRects().length).map((e: any) => e.getBoundingClientRect().right));
      return { vol: one("vol-btn"), min: one("nmin"), max: one("nmax"), close: one("nclose"), w: window.innerWidth, cluster };
    });

  it("老的 Cirra（没有 minimize / maximize）：不出这两个按钮，× 照旧", { timeout: 30_000 }, async () => {
    const page = await open(OLD);
    const b = await btns(page);
    expect(b.min.shown).toBe(false);
    expect(b.max.shown).toBe(false);
    expect(b.close.shown).toBe(true);
    await page.close();
  });

  it("有的：× 左边依次「音量」「收起」「放大」，点了叫主线；放大着换成「还原」，双击上沿放大、还原也跟着换", { timeout: 30_000 }, async () => {
    const page = await open(NEW);
    let b = await btns(page);
    expect(b.min.shown && b.max.shown).toBe(true);
    expect(b.vol.shown).toBe(true);
    expect(b.vol.right).toBeLessThanOrEqual(b.min.left + 1);
    expect(b.min.right).toBeLessThanOrEqual(b.max.left + 1);
    expect(b.max.right).toBeLessThanOrEqual(b.close.left + 1);
    expect(b.close.right).toBeLessThanOrEqual(b.w);
    expect(b.min.w).toBeGreaterThanOrEqual(32);
    expect(b.max).toMatchObject({ icon: "#wi-max", label: "放大窗口" });
    await page.click("#nmax");
    await page.click("#nmin");
    expect(await page.evaluate(() => window.__calls)).toEqual(["maximize", "minimize"]);
    // 主线说放大了（点按钮或双击上沿都是这一声）
    await page.evaluate(() => window.__setMax(true));
    b = await btns(page);
    expect(b.max).toMatchObject({ icon: "#wi-restore", label: "还原窗口" });
    await page.evaluate(() => window.__setMax(false));
    expect((await btns(page)).max).toMatchObject({ icon: "#wi-max", label: "放大窗口" });
    await page.close();
  });

  it("开的时候已经放大着（maximized() 是 true）：一开始就是「还原」；窄窗口也在 × 左边、不出窗口，音量按钮不压左上那一簇", { timeout: 30_000 }, async () => {
    const page = await open(NEW.replace("window.__max = false", "window.__max = true"), { width: 380, height: 620 });
    const b = await btns(page);
    expect(b.max).toMatchObject({ shown: true, icon: "#wi-restore" });
    expect(b.min.shown).toBe(true);
    expect(b.max.right).toBeLessThanOrEqual(b.close.left + 1);
    expect(b.min.left).toBeGreaterThanOrEqual(0);
    expect(b.close.right).toBeLessThanOrEqual(b.w);
    // 音量按钮在收起左边，不压左上那一簇
    expect(b.vol.right).toBeLessThanOrEqual(b.min.left + 1);
    expect(b.vol.left).toBeGreaterThanOrEqual(b.cluster);
    await page.close();
  });
});
