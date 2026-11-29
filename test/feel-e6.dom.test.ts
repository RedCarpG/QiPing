// 材质（web/feel-material.js）在真页面里三种棋静着的时候不画材质、不排 rAF；象棋木纹跟着子走，
// 吃子时碎块用的是被吃那颗子上画的角度，悔棋退回去；抬起、悬着、碎块的子和落着的是同一张小图（不另画）；黑方车炮写「車」「砲」。
// 要无头 Chromium（Playwright）：装了才跑，没装整组跳过。时间用 Playwright 的假时钟（install 后 pauseAt）。
/* eslint-disable @typescript-eslint/no-explicit-any */
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, readWeb, listenSafe } from "./dom-setup.js";

// 只在 page.evaluate 里（浏览器那边）用到；tsconfig 不带 DOM 库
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
const FAKE = `
  window.__sent = [];
  window.cirra = { send: (m) => window.__sent.push(m), onMessage: (fn) => { window.__deliver = fn; }, drag() {}, close() {},
    onPause(fn) { window.__pause = fn; }, onResume() {} };
`;
const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".json": "application/json" };
const PREFS = { collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal" };
const mv = (t: string) => (t.charCodeAt(0) - 97 + Number(t[1]) * 9) | ((t.charCodeAt(2) - 97 + Number(t[3]) * 9) << 7);
const sq = (t: string) => t.charCodeAt(0) - 97 + Number(t[1]) * 9;
// 车吃炮（她的炮过河压到 h3；你的车在 h1）
const ROOK_TAKES = "h2e2 h7h3 i0i1 a6a5 i1h1 a5a4";

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("材质（页面）", () => {
  /**
   * 鼠标挪开、手上不拿子。以前挪到窗口左下角就行；「子一直拿在手上」起那里是桌面，子跟着光标、弹簧落定前还要跑十几帧 rAF，
   * 这里测「静着不排 rAF」，所以挪到左上「枰」那枚按钮上（按钮不算桌面，不拿子）。
   */
  const away = async (page: Page) => {
    const b = await (await page.$("#menubtn"))?.boundingBox();
    await page.mouse.move(b ? b.x + b.width / 2 : 2, b ? b.y + b.height / 2 : 2);
  };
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

  async function open(prefs: Record<string, unknown> = {}) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 780 } });
    await pauseClock(page, new Date("2026-11-22T12:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await page.evaluate((p: unknown) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), { ...PREFS, ...prefs });
    await page.evaluate(() => document.fonts.ready);
    await page.clock.runFor(50);
    // 数 rAF（棋盘、效果层、别的都算）
    await page.evaluate(() => {
      window.__rafN = 0;
      const raf = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = (fn: any) => (window.__rafN++, raf(fn));
    });
    return page;
  }
  async function settle(page: Page) {
    await page.clock.runFor(1500);
    await page.evaluate(() => (window.__boardGamesHush(), window.__boardGamesFeel.finish()));
    await away(page);
    await page.clock.runFor(200);
  }
  // import() 写成字符串：写在函数里会被 Vitest 改成它自己的加载
const renders = (page: Page): Promise<number> => page.evaluate('import("/feel-material.js").then((m) => m.materialStats().renders)');
  const rafN = (page: Page) => page.evaluate(() => window.__rafN as number);
  const grain = (page: Page, s: string) => page.evaluate((c: number) => window.__boardGamesXqGrain(c), sq(s));
  const xqSetup = (page: Page, line: string) =>
    page.evaluate((m: number[]) => (window.__boardGamesSetup(m, { game: "xiangqi" }), window.__boardGamesHush()), line ? line.split(" ").map(mv) : []);
  const xqTry = (page: Page, t: string) =>
    page.evaluate(([a, b]: number[]) => (window.__boardGamesXqTry(a, b), window.__boardGamesHush()), [sq(t.slice(0, 2)), sq(t.slice(2))]);

  it.each(["gomoku", "go", "xiangqi"])("%s：静着的时候不画材质、不排 rAF；同一局面重画也不再画小图", { timeout: 30_000 }, async (game) => {
    const page = await open({ game });
    if (game === "gomoku") await page.evaluate(() => (window.__boardGamesSetup([112, 113, 128, 96, 127]), window.__boardGamesHush()));
    if (game === "go") await page.evaluate(() => (window.__boardGamesSetup([40, 41, 30, 50], { game: "go", size: 9 }), window.__boardGamesHush()));
    if (game === "xiangqi") await xqSetup(page, ROOK_TAKES);
    await settle(page);
    const r0 = await renders(page);
    expect(r0).toBeGreaterThan(0);
    const f0 = await rafN(page);
    await page.clock.runFor(3000);
    expect(await rafN(page)).toBe(f0);
    // 窗口失焦、她说完话之类会让侧边栏重画、棋盘重画同一个局面：小图都是缓存的
    await page.evaluate(() => window.__boardGamesHush());
    await page.clock.runFor(500);
    expect(await renders(page)).toBe(r0);
    expect(await page.evaluate(() => window.__boardGamesFeel.spinning())).toBe(false);
    await page.close();
  });

  it("象棋：木纹跟着子走；吃子时碎块用的就是被吃那颗子上画的角度；悔棋退回去", { timeout: 30_000 }, async () => {
    const page = await open({ game: "xiangqi" });
    await xqSetup(page, ROOK_TAKES);
    await settle(page);
    const rook = await grain(page, "h1");
    const cannon = await grain(page, "h3");
    expect(typeof rook).toBe("number");
    expect(typeof cannon).toBe("number");
    expect(rook).not.toBe(cannon);
    const r0 = await renders(page);
    await xqTry(page, "h1h3");
    const cut = await page.evaluate('import("/feel-capture.js").then((m) => m.lastCapture)');
    expect(cut.grain).toBe(cannon);
    expect(await grain(page, "h3")).toBe(rook);
    expect(await grain(page, "h1")).toBe(null);
    // 走子、碎开那一整下：抬着的车、碎块剪的那颗炮都从落着时那张小图来，不另画材质
    await page.clock.runFor(2000);
    expect(await renders(page)).toBe(r0);
    expect(await page.evaluate(() => window.__boardGamesFeel.spinning())).toBe(false);
    await page.keyboard.press("u");
    await page.evaluate(() => window.__boardGamesHush());
    await page.clock.runFor(50);
    expect(await grain(page, "h3")).toBe(cannon);
    expect(await grain(page, "h1")).toBe(rook);
    await page.close();
  });

  it("象棋：选中抬起来的子、五子棋悬着的子，和落着的是同一张图（不另画）；黑方的车炮写「車」「砲」", { timeout: 30_000 }, async () => {
    const page = await open({ game: "xiangqi" });
    await xqSetup(page, ROOK_TAKES);
    await settle(page);
    const r0 = await renders(page);
    const box = await (await page.$("#board")).boundingBox();
    const [x, y] = await page.evaluate((c: number) => window.__boardGamesPointOf(c), sq("h1"));
    await page.mouse.click(box.x + x, box.y + y);
    await page.clock.runFor(300);
    // 选着的子挂在效果层上呼吸（在转 rAF），画的还是落着时那张图
    expect(await page.evaluate(() => window.__boardGamesFeel.spinning())).toBe(true);
    expect(await renders(page)).toBe(r0);
    // 侧边栏「你吃的」：吃了黑炮写「砲」
    await page.mouse.click(box.x + x, box.y + y);
    await xqTry(page, "h1h3");
    await page.clock.runFor(2000);
    const text = await page.evaluate(() => document.querySelector('[data-cap-slot="xq-you"] [data-cap-new]')?.textContent);
    expect(text).toBe("砲");
    await page.close();
    // 五子棋：鼠标悬在空点上，呼吸悬停那颗子（半透明、抬起）用的还是那张图
    const g = await open({ game: "gomoku" });
    await g.evaluate(() => (window.__boardGamesSetup([112, 113]), window.__boardGamesHush()));
    await settle(g);
    const q0 = await renders(g);
    const gb = await (await g.$("#board")).boundingBox();
    const [hx, hy] = await g.evaluate((c: number) => window.__boardGamesPointOf(c), 140);
    await g.mouse.move(gb.x + hx, gb.y + hy);
    await g.clock.runFor(300);
    expect(await g.evaluate(() => window.__boardGamesFeel.spinning())).toBe(true);
    expect(await renders(g)).toBe(q0);
    await g.close();
  });
});
