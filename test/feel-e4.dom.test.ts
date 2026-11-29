// 终局大字在真页面里大字层 aria-hidden、读屏念的字不变；等最后一手落定再起、总时长；
// 点一下 / Esc 跳到只剩印；「少」不颤；「关」静态的字 1.2 秒后撤掉；复盘、看以前的局不播；三种棋都起；印的样子（胜实底、负和墨框）。
// 要无头 Chromium（Playwright）：装了才跑，没装整组跳过。时间用 Playwright 的假时钟（install 后 pauseAt）。
/* eslint-disable @typescript-eslint/no-explicit-any */
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, readWeb, NO_LIGHT, listenSafe } from "./dom-setup.js";
import { END_DUR, STILL_MS } from "../web/feel-end.js";
import { KEY } from "../web/feel-moments.js";

// 只在 page.evaluate 里（浏览器那边）用到；tsconfig 不带 DOM 库
declare const window: any;
declare const document: any;
declare const getComputedStyle: any;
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
const XQ = ["h2e2", "h9g7", "h0g2", "i9h9"].map((t) => (t.charCodeAt(0) - 97 + Number(t[1]) * 9) | ((t.charCodeAt(2) - 97 + Number(t[3]) * 9) << 7));
// 五子棋赢的那一手先播关键一手 +「敲」（KEY.dur，「少」KEY.lessDur），播完才起大字
const FULL = KEY.dur + END_DUR.win;

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("终局大字（页面）", () => {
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
  async function four(page: Page) {
    await page.evaluate((m: number[]) => (window.__boardGamesSetup(m, { you: "black" }), window.__boardGamesHush()), FOUR);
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
  /** 下 G8 连五（你胜）。 */
  async function win(page: Page) {
    await page.mouse.click(...(await pt(page, at15("G8"))));
    await page.evaluate(() => window.__boardGamesHush());
  }
  const state = (page: Page) =>
    page.evaluate(() => {
      const f = window.__boardGamesFeel;
      const seal = document.getElementById("seal");
      const big = document.getElementById("big");
      return {
        busy: f.busy() as boolean,
        spinning: f.spinning() as boolean,
        remaining: f.remaining() as number,
        seal: seal.dataset.text as string,
        sealHidden: seal.hidden as boolean,
        sealClass: seal.className as string,
        sealOpacity: Number(getComputedStyle(seal).opacity),
        bigInline: big.style.opacity as string,
        status: document.getElementById("status").textContent as string,
        translate: document.getElementById("board").style.translate as string,
      };
    });
  /** 大字层上有没有画东西（读回一块像素）。 */
  const bigInk = (page: Page) =>
    page.evaluate(() => {
      const c = document.getElementById("big");
      const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 3; i < d.length; i += 4 * 97) if (d[i] > 8) n++;
      return n;
    });

  it("赢了：大字层 aria-hidden；等最后一手落定再起，总时长 ≤ 等待 + 1.8 秒；播完只剩印（白文朱印），rAF 停", { timeout: 30_000 }, async () => {
    const page = await open();
    await four(page);
    const attrs = await page.evaluate(() => {
      const b = document.getElementById("big");
      return { hidden: b.getAttribute("aria-hidden"), pe: getComputedStyle(b).pointerEvents };
    });
    expect(attrs).toEqual({ hidden: "true", pe: "none" });
    await win(page);
    await page.clock.runFor(30);
    let s = await state(page);
    expect(s.busy).toBe(true);
    expect(s.remaining).toBeLessThanOrEqual(FULL + 30);
    expect(s.remaining).toBeGreaterThan(FULL - 100);
    expect(s.seal).toBe("你胜");
    expect(s.sealOpacity).toBe(0);
    expect(s.status).toContain("你赢了");
    for (const v of Object.values(END_DUR)) expect(v).toBeLessThanOrEqual(1800);
    await page.clock.runFor(KEY.dur + 400);
    expect(await bigInk(page)).toBeGreaterThan(0);
    await page.clock.runFor(FULL);
    s = await state(page);
    expect(s).toMatchObject({ busy: false, spinning: false, seal: "你胜", sealClass: "solid", bigInline: "" });
    expect(s.sealOpacity).toBeGreaterThan(0.8);
    expect(await bigInk(page)).toBe(0);
    // 大字和印播完，右边的笺拉开、停一下换到复盘这一局，上沿换成复盘那一行（以前这里还是「你赢了」）；播的时候是结果（上面那一句）
    expect(s.status).toBe("复盘 · 第 9 / 9 手");
    await page.close();
  });

  it("播的时候点一下棋盘、按 Esc：跳到最后（只剩印）", { timeout: 30_000 }, async () => {
    for (const how of ["click", "esc"]) {
      const page = await open();
      await four(page);
      await win(page);
      await page.clock.runFor(KEY.dur + 500);
      expect((await state(page)).busy).toBe(true);
      if (how === "click") await page.mouse.click(...(await pt(page, at15("C3"))));
      else await page.keyboard.press("Escape");
      await page.clock.runFor(20);
      const s = await state(page);
      expect(s).toMatchObject({ busy: false, spinning: false, seal: "你胜", bigInline: "" });
      expect(s.sealOpacity).toBeGreaterThan(0.8);
      expect(await bigInk(page)).toBe(0);
      await page.close();
    }
  });

  it("「少」：大字照出、照化开，棋盘不颤", { timeout: 30_000 }, async () => {
    const page = await open({ motion: "less" });
    await four(page);
    await win(page);
    let moved = 0;
    let inked = 0;
    for (let t = 0; t < FULL; t += 40) {
      await page.clock.runFor(40);
      const s = await state(page);
      if (s.translate) moved++;
      if (t > KEY.lessDur + 300 && t < KEY.lessDur + 900 && (await bigInk(page)) > 0) inked++;
    }
    expect(moved).toBe(0);
    expect(inked).toBeGreaterThan(0);
    await page.clock.runFor(200);
    expect((await state(page)).busy).toBe(false);
    await page.close();
  });

  it("「关」：静态的字和印直接在，不转 rAF；1.2 秒后字撤掉，印留着；读屏念的字和正常时一样", { timeout: 30_000 }, async () => {
    const page = await open({ motion: "off" });
    await four(page);
    await win(page);
    await page.clock.runFor(20);
    let s = await state(page);
    expect(s.spinning).toBe(false);
    expect(s.busy).toBe(true);
    expect(s.sealOpacity).toBeGreaterThan(0.8);
    expect(await bigInk(page)).toBeGreaterThan(0);
    const status = s.status;
    await page.clock.runFor(STILL_MS - 100);
    expect(await bigInk(page)).toBeGreaterThan(0);
    await page.clock.runFor(200);
    s = await state(page);
    expect(s.busy).toBe(false);
    expect(await bigInk(page)).toBe(0);
    expect(s.seal).toBe("你胜");
    // 静着的字撤掉就是播完了，动效「关」直接进复盘这一局，上沿换成复盘那一行（以前和开始时一样）；读屏念的结果开始时已经念了
    expect(s.status).toBe("复盘 · 第 9 / 9 手");
    expect(status).toContain("你赢了");
    await page.close();
  });

  it("复盘、看以前的局：印直接在，不播大字", { timeout: 30_000 }, async () => {
    const page = await open();
    await four(page);
    await win(page);
    await page.clock.runFor(FULL + 100);
    expect((await state(page)).busy).toBe(false);
    // 复盘
    await page.click("#act1");
    await page.clock.runFor(100);
    let s = await state(page);
    expect(s.busy).toBe(false);
    expect(await bigInk(page)).toBe(0);
    await page.close();
    // 看以前的局：一张赢了的记录
    const p2 = await open();
    await p2.evaluate(
      (m: number[]) =>
        window.__deliver({
          type: "record",
          record: { id: "old-1", talk: [], meta: { mode: "play", level: "normal", result: "you", resigned: false, herColor: "white" }, moves: [...m, 7 * 15 + 6].map((cell, k) => ({ cell, t: k })) },
        }),
      FOUR,
    );
    await p2.clock.runFor(100);
    s = await state(p2);
    expect(s.seal).toBe("你胜");
    expect(s.busy).toBe(false);
    expect(await bigInk(p2)).toBe(0);
    await p2.close();
  });

  it("三种棋都起：象棋和棋是墨框印「和棋」，五子棋认输是「她胜」墨框印；她认输照「胜」", { timeout: 40_000 }, async () => {
    const page = await open();
    await page.evaluate((m: number[]) => (window.__boardGamesSetup(m, { game: "xiangqi" }), window.__boardGamesHush()), XQ);
    await page.clock.runFor(1200);
    await page.evaluate(() => (window.__boardGamesHush(), window.__boardGamesFeel.finish()));
    await page.evaluate(() => window.__boardGamesEnd({ agreed: true }));
    await page.clock.runFor(400);
    let s = await state(page);
    expect(s.busy).toBe(true);
    expect(await bigInk(page)).toBeGreaterThan(0);
    await page.clock.runFor(END_DUR.draw + 100);
    s = await state(page);
    expect(s).toMatchObject({ busy: false, seal: "和棋", sealClass: "line" });
    await page.close();

    const go = await open();
    // 摆好就让她停下（和上面象棋一样）：围棋的分析在假时钟下切着算，不停的话下面拨 1.2 秒要真算约 4 秒
    await go.evaluate(() => (window.__boardGamesSetup([20, 24, 56, 60, 40, 41, 49, 50], { game: "go", size: 9 }), window.__boardGamesHush()));
    await go.clock.runFor(1200);
    await go.evaluate(() => (window.__boardGamesHush(), window.__boardGamesFeel.finish()));
    await go.evaluate(() => window.__boardGamesEnd({ herResigned: true }));
    await go.clock.runFor(400);
    expect((await state(go)).busy).toBe(true);
    await go.clock.runFor(END_DUR.win + 100);
    expect(await state(go)).toMatchObject({ busy: false, seal: "你胜", sealClass: "solid" });
    await go.close();

    const gz = await open();
    await four(gz);
    await gz.evaluate(() => window.__boardGamesEnd({ youResigned: true }));
    await gz.clock.runFor(400);
    expect((await state(gz)).busy).toBe(true);
    await gz.clock.runFor(END_DUR.resign + 100);
    s = await state(gz);
    expect(s).toMatchObject({ busy: false, seal: "她胜", sealClass: "line" });
    expect(s.status).toContain("认输");
    await gz.close();
  });
});
