// 关键时刻在真页面里赢的那一手是关键一手、「敲」播完才起大字；四种将军（她将你也一样）都播将军那一下；
// 大错被拦时棋盘那一层糊开、约 1.1 秒回清、小笺留着，「少」只变淡；好棋只在指点局；「负」棋盘层下沉、「少」没有。
// 要无头 Chromium（Playwright）：装了才跑，没装整组跳过。时间用 Playwright 的假时钟（install 后 pauseAt）。
/* eslint-disable @typescript-eslint/no-explicit-any */
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { REACH } from "../web/feel-hand.js";
import { pauseClock, readWeb, NO_LIGHT, listenSafe } from "./dom-setup.js";
import { END_DUR, LOSE_SINK } from "../web/feel-end.js";
import { BLOCK, CHECK_DUR, KEY } from "../web/feel-moments.js";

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
const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal" };
const C15 = "ABCDEFGHIJKLMNO";
const at15 = (n: string) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
// 你执黑，H8–K8 四颗、轮到你：下 G8 连五
const FOUR = ["H8", "H9", "I8", "I9", "J8", "J9", "K8", "G7"].map(at15);
const mv = (t: string) => (t.charCodeAt(0) - 97 + Number(t[1]) * 9) | ((t.charCodeAt(2) - 97 + Number(t[3]) * 9) << 7);
const sq = (t: string) => t.charCodeAt(0) - 97 + Number(t[1]) * 9;

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("关键时刻（页面）", () => {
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
    await page.clock.runFor(50);
    return page;
  }
  const pt = async (page: Page, i: number) => {
    const r = await (await page.$("#board")).boundingBox();
    const [x, y] = await page.evaluate((c: number) => window.__boardGamesPointOf(c), i);
    return [r.x + x, r.y + y] as [number, number];
  };
  const feelState = (page: Page) =>
    page.evaluate(() => {
      const f = window.__boardGamesFeel;
      const b = document.getElementById("board");
      return {
        busy: f.busy() as boolean,
        spinning: f.spinning() as boolean,
        remaining: f.remaining() as number,
        lead: f.remaining("lead") as number,
        filter: b.style.filter as string,
        opacity: b.style.opacity as string,
        translate: b.style.translate as string,
      };
    });
  const bigInk = (page: Page) =>
    page.evaluate(() => {
      const c = document.getElementById("big");
      const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 3; i < d.length; i += 4 * 97) if (d[i] > 8) n++;
      return n;
    });
  async function settle(page: Page) {
    await page.clock.runFor(1200);
    await page.evaluate(() => (window.__boardGamesHush(), window.__boardGamesFeel.finish()));
    await page.mouse.move(2, 770);
    await page.clock.runFor(50);
  }

  it("连五：赢的那一手是关键一手（lead），「敲」播完才起大字；平常的一手不是", { timeout: 30_000 }, async () => {
    const page = await open();
    await page.evaluate((m: number[]) => (window.__boardGamesSetup(m, { you: "black" }), window.__boardGamesHush()), FOUR);
    await settle(page);
    // 平常的一手：只是落下（不是 lead）
    await page.mouse.click(...(await pt(page, at15("C3"))));
    await page.evaluate(() => window.__boardGamesHush());
    await page.clock.runFor(20);
    expect((await feelState(page)).lead).toBe(0);
    await page.evaluate((c: number) => window.__boardGamesHer(c, null), at15("B2"));
    await settle(page);
    await page.mouse.click(...(await pt(page, at15("G8"))));
    await page.evaluate(() => window.__boardGamesHush());
    await page.clock.runFor(20);
    const s = await feelState(page);
    expect(s.lead).toBeGreaterThan(KEY.dur - 60);
    expect(s.remaining).toBeGreaterThanOrEqual(s.lead + END_DUR.win - 40);
    await page.clock.runFor(KEY.dur - 150);
    expect(await bigInk(page)).toBe(0);
    await page.clock.runFor(500);
    expect(await bigInk(page)).toBeGreaterThan(0);
    await page.clock.runFor(END_DUR.win + 200);
    expect((await feelState(page)).spinning).toBe(false);
    await page.close();
  });

  it("将军你将她（车、马、炮、兵）、她将你都播将军那一下（lead、1.5 秒）；「关」不播", { timeout: 90_000 }, async () => {
    // 四种将军的局面从共用场景库拿（web/debug-scenes.js）：摆到下一步就将，你走那一步
    const LINES = ["xq-check-che", "xq-check-ma", "xq-check-pao", "xq-check-bing"];
    const page = await open();
    for (const line of LINES) {
      await page.evaluate((n: string) => window.__boardGamesScene(n), line);
      await settle(page);
      await page.evaluate((n: string) => window.__boardGamesSceneAct(n), line);
      await page.clock.runFor(20);
      expect((await feelState(page)).lead, line).toBeGreaterThan(CHECK_DUR - 60);
      await page.clock.runFor(CHECK_DUR + 100);
      // 光照层开着时还有硝烟的尾巴（2.5 秒，不算进 remaining：她落子、终局大字不等它）
      expect(await page.evaluate(() => window.__boardGamesFeel.remaining())).toBe(0);
      await page.clock.runFor(1000);
      expect((await feelState(page)).busy).toBe(false);
    }
    // 不将军的一步：平常的走子（不是 lead）
    await page.evaluate((m: number[]) => (window.__boardGamesSetup(m, { game: "xiangqi" }), window.__boardGamesHush()), ["e3e4", "e6e5", "e4e5", "a9a8"].map(mv));
    await settle(page);
    await page.evaluate(([a, b]: number[]) => (window.__boardGamesXqTry(a, b), window.__boardGamesHush()), [sq("a0"), sq("a1")]);
    await page.clock.runFor(20);
    expect((await feelState(page)).lead).toBe(0);
    await settle(page);
    // 她将你：黑炮 h7 平 e7（中间隔着你过河的兵）
    // 她走完别让分析接着跑（象棋的分析在假时钟下会卡住）：同一次 evaluate 里停掉
    await page.evaluate((m: number) => (window.__boardGamesHer(m, null), window.__boardGamesHush()), mv("h7e7"));
    await page.clock.runFor(20);
    expect((await feelState(page)).lead).toBeGreaterThan(CHECK_DUR - 60);
    await page.close();
    const off = await open({ motion: "off" });
    await off.evaluate((n: string) => window.__boardGamesScene(n), "xq-check-pao");
    await settle(off);
    await off.evaluate((n: string) => window.__boardGamesSceneAct(n), "xq-check-pao");
    await off.clock.runFor(20);
    expect((await feelState(off)).busy).toBe(false);
    await off.close();
  });

  it("大错被拦（五子棋指点）：棋盘那一层一下糊开，约 1.1 秒回清；小笺留着；「少」只变淡", { timeout: 60_000 }, async () => {
    for (const motion of ["normal", "less"]) {
      const page = await open({ mode: "guide", motion });
      // 局面从共用场景库拿：她 F7 F8 F9 活三，你下 H6（不挡）
      await page.evaluate((n: string) => window.__boardGamesScene(n), "gomoku-block");
      await settle(page);
      await page.evaluate((n: string) => window.__boardGamesSceneAct(n), "gomoku-block");
      for (let k = 0; k < 400 && (await page.evaluate(() => document.getElementById("slip").hidden)); k++) await page.clock.runFor(20);
      await page.evaluate(() => window.__boardGamesHush());
      await page.clock.runFor(BLOCK.in + 100);
      const s = await feelState(page);
      if (motion === "normal") expect(s.filter).toContain("blur(");
      else expect(s.filter).toBe("");
      expect(Number(s.opacity)).toBeLessThan(0.85);
      await page.clock.runFor(BLOCK.dur);
      const e = await feelState(page);
      expect(e.filter).toBe("");
      expect(e.opacity).toBe("");
      expect(await page.evaluate(() => document.getElementById("slip").hidden)).toBe(false);
      await page.close();
    }
  });

  it("好棋：指点局里成活四那一手落定后多播一下（圆相、字）；对弈里同一手不夸", { timeout: 60_000 }, async () => {
    const GOOD = ["H8", "G8", "H7", "G7", "H6", "G6"].map(at15);
    const lens: number[] = [];
    for (const mode of ["guide", "play"]) {
      const page = await open({ mode });
      await page.evaluate(([m, md]: [number[], string]) => window.__boardGamesSetup(m, { you: "black", mode: md }), [GOOD, mode]);
      await settle(page);
      await page.evaluate((c: number) => window.__boardGamesTry(c), at15("H5"));
      for (let k = 0; k < 400 && !(await page.evaluate(() => window.__boardGamesFeel.busy())); k++) await page.clock.runFor(20);
      await page.evaluate(() => window.__boardGamesHush());
      lens.push((await feelState(page)).remaining);
      await page.close();
    }
    expect(lens[0]).toBeGreaterThan(1500);
    // 子从棋罐里来：这一手不是鼠标下的（手上没有悬着的子），先从右下你的罐里送过来，整段长 REACH
    expect(lens[1]).toBeLessThanOrEqual(900 + REACH);
  });

  it("「负」：棋盘层往下沉一点再回来（≤ 1.5 像素）；「少」没有", { timeout: 60_000 }, async () => {
    // 你执白，她（黑）H8–K8 四颗、轮到她：下 G8 连五
    const HER4 = ["H8", "A1", "I8", "A2", "J8", "A3", "K8", "A5"].map(at15);
    for (const motion of ["normal", "less"]) {
      const page = await open({ motion });
      await page.evaluate((m: number[]) => (window.__boardGamesSetup(m, { you: "white" }), window.__boardGamesHush()), HER4);
      await settle(page);
      await page.evaluate((c: number) => window.__boardGamesHer(c, null), at15("G8"));
      let max = 0;
      for (let t = 0; t < 4000; t += 40) {
        await page.clock.runFor(40);
        const tr = (await feelState(page)).translate;
        // Chrome 把「0px 1.5px」里为 0 的 y 省掉：只有一个数就是只动了 x
        const y = tr ? Number((tr.split(" ")[1] ?? "0px").replace("px", "")) : 0;
        if (t > KEY.dur + 100) max = Math.max(max, y);
      }
      if (motion === "normal") {
        expect(max).toBeGreaterThan(1);
        expect(max).toBeLessThanOrEqual(LOSE_SINK.px + 0.01);
      } else expect(max).toBe(0);
      expect((await feelState(page)).translate).toBe("");
      await page.close();
    }
  });
});
