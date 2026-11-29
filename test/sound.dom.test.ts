// 声音（web/sound.js、web/feel-sound.js）在真页面里默认关时一个 AudioContext 都不建；设置里点「开」才建、存进偏好、音量跟着存；
// 落子、她落子在拍到盘面时排；被跳到最后时还没响的不补响；动效「关」照响；窗口藏起来、onPause 不出声；复盘（moves -1）不出声；
// 象棋蹩马腿一下小的警告；认输的终局一声。要无头 Chromium（Playwright）：装了才跑，没装整组跳过。时间用 Playwright 的假时钟（install 后 pauseAt）。
/* eslint-disable @typescript-eslint/no-explicit-any */
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, readWeb, NO_LIGHT, listenSafe } from "./dom-setup.js";
import { openPage, openSavedTab } from "./helpers.js";

// 只在 page.evaluate 里（浏览器那边）用到；tsconfig 不带 DOM 库
declare const window: any;
declare const document: any;
declare const Event: any;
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
/** AudioContext 建了几个（包一层真的）。 */
const COUNT = `
  window.__acMade = 0;
  const Real = window.AudioContext;
  window.AudioContext = class extends Real { constructor(...a) { super(...a); window.__acMade++; } };
`;
const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".json": "application/json" };
const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal" };
const C15 = "ABCDEFGHIJKLMNO";
const at15 = (n: string) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
const GOMOKU = ["H8", "H9", "I7", "G9", "G7", "I9", "J6", "F9"].map(at15);
const sq = (t: string) => t.charCodeAt(0) - 97 + Number(t[1]) * 9;

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("声音（页面）", () => {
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
    await page.addInitScript(COUNT);
    await pauseClock(page, new Date("2026-11-22T12:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await page.evaluate((p: unknown) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), { ...PREFS, ...prefs });
    await page.clock.runFor(50);
    // 偏好里那一页（设置、棋缘……）在菜单里，点进去
    await openSavedTab(page);
    return page;
  }
  async function gomoku(page: Page, moves = GOMOKU) {
    await page.evaluate((m: number[]) => (window.__boardGamesSetup(m, { you: "black" }), window.__boardGamesHush()), moves);
    await page.clock.runFor(1200);
    await page.evaluate(() => (window.__boardGamesHush(), window.__boardGamesFeel.finish()));
    await page.mouse.move(2, 770);
    await page.clock.runFor(50);
  }
  const pt = async (page: Page, i: number) => {
    const r = await (await page.$("#board")).boundingBox();
    const [x, y] = await page.evaluate((c: number) => window.__boardGamesPointOf(c), i);
    return [r.x + x, r.y + y] as [number, number];
  };
  const st = (page: Page) => page.evaluate(() => window.__boardGamesSound.state());
  const made = (page: Page) => page.evaluate(() => window.__acMade as number);
  const kinds = async (page: Page) => (await st(page)).log.map((l: [string, number, boolean]) => l[0]);

  it("默认关：点棋盘、下棋，一个 AudioContext 都不建、一声都不排", { timeout: 30_000 }, async () => {
    const page = await open();
    await gomoku(page);
    await page.mouse.click(...(await pt(page, at15("H7"))));
    await page.clock.runFor(1000);
    expect(await made(page)).toBe(0);
    expect(await st(page)).toMatchObject({ on: false, ctx: false, cued: 0 });
    await page.close();
  });

  it("设置里点「开」：存进偏好、当场建 AudioContext、出一声样音；音量出来，点「中」也存；点「关」停", { timeout: 30_000 }, async () => {
    const page = await open({ tab: "settings" });
    expect(await page.evaluate(() => document.getElementById("volume-row").hidden)).toBe(true);
    await page.click('[data-sound="on"]');
    const sent = await page.evaluate(() => window.__sent.filter((m: any) => m.type === "prefs").at(-1).prefs);
    expect(sent.sound).toBe(true);
    expect(await made(page)).toBe(1);
    expect(await kinds(page)).toEqual(["stone"]);
    expect(await page.evaluate(() => document.getElementById("volume-row").hidden)).toBe(false);
    expect(await page.evaluate(() => document.querySelector('[data-volume="s"]').getAttribute("aria-checked"))).toBe("true");
    await page.click('[data-volume="m"]');
    expect(await page.evaluate(() => window.__sent.filter((m: any) => m.type === "prefs").at(-1).prefs.volume)).toBe("m");
    expect((await st(page)).volume).toBe("m");
    await page.click('[data-sound="off"]');
    expect(await st(page)).toMatchObject({ on: false });
    expect(await made(page)).toBe(1);
    await page.close();
  });

  it("窗外（环境声）：声音关着时那一行不出现；开了默认开，跟着调试页指定的天起对应的底；点「关」存进偏好、收掉；声音层暂停时也收掉", { timeout: 30_000 }, async () => {
    const page = await open({ tab: "settings" });
    const amb = () => page.evaluate(() => window.__boardGamesAmbient.state());
    const row = () => page.evaluate(() => document.getElementById("ambient-row").hidden);
    expect(await row()).toBe(true);
    expect((await amb()).beds).toEqual([]);
    // 指定下雨：声音还关着，不响
    await page.evaluate(() => window.__boardGamesLighting.force({ phase: 0, weather: "rain" }));
    expect((await amb()).beds).toEqual([]);
    await page.click('[data-sound="on"]');
    expect(await row()).toBe(false);
    expect(await page.evaluate(() => document.querySelector('[data-ambient="on"]').getAttribute("aria-checked"))).toBe("true");
    expect(await amb()).toMatchObject({ enabled: true, beds: ["rain:rain"], sparse: ["drip"] });
    // 滴水是定时器排的（假时钟走 3 秒，雨那一档最长 2.2 秒一滴）
    await page.clock.runFor(3000);
    expect((await amb()).played).toContain("drip");
    // 换成雷雨的夜：交叉淡变，底换成雷雨那一档
    await page.evaluate(() => window.__boardGamesLighting.force({ phase: 1, weather: "storm" }));
    expect((await amb()).beds).toContain("rain:storm");
    expect((await amb()).beds).not.toContain("rain:rain");
    // 声音层暂停（宿主 onPause 走的就是它）：收掉；回来再起
    await page.evaluate(() => (window.__boardGamesSound.pause(true), 0));
    expect(await amb()).toMatchObject({ beds: [], sparse: [], hour: false, clock: false });
    await page.evaluate(() => (window.__boardGamesSound.pause(false), 0));
    expect((await amb()).beds).toContain("rain:storm");
    // 点「关」：存进偏好、收掉；音量那一行还在
    await page.click('[data-ambient="off"]');
    expect(await page.evaluate(() => window.__sent.filter((m: any) => m.type === "prefs").at(-1).prefs.ambient)).toBe(false);
    expect(await amb()).toMatchObject({ enabled: false, beds: [] });
    expect(await page.evaluate(() => document.getElementById("volume-row").hidden)).toBe(false);
    await page.click('[data-ambient="on"]');
    expect((await amb()).beds).toContain("rain:storm");
    // 声音整个关掉：那一行收起、不响
    await page.click('[data-sound="off"]');
    expect(await row()).toBe(true);
    expect((await amb()).beds).toEqual([]);
    expect(await made(page)).toBe(1);
    await page.close();
  });

  it("开着：你落子、她落子都在拍到盘面时排；她那一下还没响时按 Esc，不再补响", { timeout: 30_000 }, async () => {
    const page = await open({ sound: true });
    await gomoku(page);
    await page.mouse.click(...(await pt(page, at15("H7"))));
    await page.evaluate(() => window.__boardGamesHush());
    const s1 = await st(page);
    expect(s1.ctx).toBe(true);
    expect(s1.log.at(-1)[0]).toBe("stone");
    expect(s1.log.at(-1)[1]).toBeGreaterThan(200);
    await page.clock.runFor(1000);
    await page.evaluate((c: number) => window.__boardGamesHer(c, null), at15("K5"));
    await page.clock.runFor(30);
    expect((await st(page)).log.at(-1)[0]).toBe("stone");
    const d0 = (await st(page)).dropped;
    await page.keyboard.press("Escape");
    // 至少她那一声被跳过；AudioContext 的时钟走真时间（不跟假时钟），机器快时你那一声也还没响到，会一起跳过
    expect((await st(page)).dropped).toBeGreaterThanOrEqual(d0 + 1);
    await page.close();
  });

  it("动效「关」照响（命中在当下）；窗口藏起来、onPause 时不出声", { timeout: 30_000 }, async () => {
    const page = await open({ sound: true, motion: "off" });
    await gomoku(page);
    await page.mouse.click(...(await pt(page, at15("H7"))));
    await page.evaluate(() => window.__boardGamesHush());
    expect((await st(page)).log.at(-1)).toEqual(["stone", 0, false]);
    const n = (await st(page)).cued;
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.evaluate((c: number) => window.__boardGamesHer(c, null), at15("K5"));
    expect((await st(page)).cued).toBe(n);
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
      window.__pause();
    });
    expect((await st(page)).paused).toBe(true);
    expect(await page.evaluate(() => window.__boardGamesSound.cue("stone"))).toBe(false);
    expect((await st(page)).cued).toBe(n);
    await page.close();
  });

  it("复盘、看以前的局（moves -1）、换一手试试（drop: false）不出声；正在下的一局才出", { timeout: 30_000 }, async () => {
    const page = await open({ sound: true });
    await page.mouse.click(5, 5);
    // 字符串里 import：测试被 vitest 转过一遍，函数里写 import() 会被改成它自己的
    await page.evaluate('import("/board-view.js").then((m) => (window.__bv = m))');
    const r = await page.evaluate(() => {
      const { createBoardView } = window.__bv;
      const cv = document.createElement("canvas");
      document.body.append(cv);
      const v = createBoardView(cv, { size: 15, stars: [] });
      v.resize(300);
      const cells = new Array(225).fill(0);
      const out: number[] = [];
      const n = () => window.__boardGamesSound.state().cued;
      v.draw({ cells: cells.slice(), moves: -1 });
      for (let k = 0; k < 3; k++) {
        cells[100 + k] = 1 + (k % 2);
        v.draw({ cells: cells.slice(), moves: -1, last: 100 + k, numbers: true });
      }
      out.push(n());
      v.draw({ cells: cells.slice(), moves: 3, last: 102 });
      cells[110] = 2;
      v.draw({ cells: cells.slice(), moves: 4, last: 110, drop: false });
      out.push(n());
      cells[111] = 1;
      v.draw({ cells: cells.slice(), moves: 5, last: 111, ghost: 1 });
      out.push(n());
      v.stop();
      cv.remove();
      return out;
    });
    expect(r).toEqual([0, 0, 1]);
    await page.close();
  });

  it("象棋：蹩马腿一下小的警告；认输的终局一声木鱼", { timeout: 30_000 }, async () => {
    const page = await open({ sound: true, game: "xiangqi" });
    await page.evaluate((m: number[]) => (window.__boardGamesSetup(m, { game: "xiangqi" }), window.__boardGamesHush()), []);
    await page.clock.runFor(300);
    await page.mouse.click(5, 5);
    await page.evaluate(([a, b]: number[]) => window.__boardGamesXqTry(a, b), [sq("b0"), sq("d1")]);
    expect((await kinds(page)).at(-1)).toBe("stuck");
    await page.evaluate(() => window.__boardGamesEnd({ youResigned: true }));
    await page.clock.runFor(50);
    expect((await kinds(page)).at(-1)).toBe("resign");
    await page.close();
  });
});
