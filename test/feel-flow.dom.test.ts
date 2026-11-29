// 动画和局面的先后在真页面里
//   - 将军那一下还在播时她的应手已经算完等将军播完才落到盘上（动效「关」不等）；
//   - 保险：动画没播完局面就变了（她的应手直接到），碰到效果层里拿着的子就先把那一下跳到最后，不出现两颗一样的子（「两个将」）；
//     光照层开着（?litsoft）、关着（2D 退路）都一样。
//   - 终局：点棋盘不再开新局；终局大字和印播完（「少」「关」、被跳过）以后才收尾（右边「本局」拉开、接着复盘），回车、纸签「再来一局」开新局；
//     大字在播时回车只跳过。收尾时棋盘下面还浮出一条「下完了 · 回车 再来一盘」，拿掉了。
// 要无头 Chromium（Playwright）：装了才跑，没装整组跳过。时间用 Playwright 的假时钟（install 后 pauseAt）。
/* eslint-disable @typescript-eslint/no-explicit-any */
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, readWeb, NO_LIGHT, listenSafe } from "./dom-setup.js";
import { CHECK_DUR, KEY } from "../web/feel-moments.js";
import { END_DUR, STILL_MS } from "../web/feel-end.js";

// 只在 page.evaluate 里（浏览器那边）用到；tsconfig 不带 DOM 库
declare const window: any;
declare const document: any;
type Page = any;
type Browser = { newPage(o: unknown): Promise<Page>; close(): Promise<void> };

let pw: { chromium: { launch(o?: unknown): Promise<Browser> } } | null = null;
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
// 执子定成你先（默认随机）：这里测的不是先后手，开局要和以前一样轮到你
const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", sides: { gomoku: "first", go: "first", xiangqi: "first" } };
const mv = (t: string) => (t.charCodeAt(0) - 97 + Number(t[1]) * 9) | ((t.charCodeAt(2) - 97 + Number(t[3]) * 9) << 7);
const sq = (t: string) => t.charCodeAt(0) - 97 + Number(t[1]) * 9;
// 黑方的士让开 f9（f9e8、e8d7），你的炮到 b4：再 b4e4 隔着 e6 的卒将军，她只能出将 e9f9
const BEFORE_CHECK = ["a0a1", "f9e8", "i0i1", "e8d7", "b2b4", "a6a5"].map(mv);
const KING = sq("e9");
const C15 = "ABCDEFGHIJKLMNO";
const at15 = (n: string) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
// 你执黑，H8–K8 四颗、轮到你：下 G8 连五
const FOUR = ["H8", "H9", "I8", "I9", "J8", "J9", "K8", "G7"].map(at15);

let server: Server;
let browser: Browser;
/** 光照层关着（2D 退路）的页用的浏览器。 */
let flat: Browser;
/** 光照层开着的页往地址里加的参数（launchBrowser 给）。 */
let litQuery = "";
let base = "";

describe.skipIf(!pw)("动画和局面的先后（页面）", () => {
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
    // 光照层开着的页：本机默认走显卡，拿不到显卡退回 swiftshader + ?litsoft&litq=low（test/screens/launch.mjs）。
    // 光照层关着（2D 退路）的页：另起一个不带参数的浏览器（无头没有 WebGL，光照层走 2d；和 CI 一样，便宜）。
    const lit = await launchBrowser(pw!.chromium, { lit: true });
    browser = lit.browser;
    litQuery = lit.litQuery;
    flat = await pw!.chromium.launch();
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    await flat?.close();
    server?.close();
  });

  async function open({ prefs = {}, lit = false }: { prefs?: Record<string, unknown>; lit?: boolean } = {}) {
    // 光照层的页面测试一样：720 × 480、1 倍像素（本机跑用 --maxWorkers=1）
    const page = await (lit ? browser : flat).newPage({ viewport: { width: 720, height: 480 }, deviceScaleFactor: 1 });
    await pauseClock(page, new Date("2026-11-22T12:00:01+08:00"));
    await page.goto(`${base}${lit && litQuery ? `?${litQuery}` : ""}`);
    await page.waitForFunction(() => !!window.__deliver);
    await page.evaluate((p: unknown) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), { ...PREFS, ...(lit ? { lighting: "live" } : {}), ...prefs });
    await page.clock.runFor(50);
    return page;
  }
  const xq = (page: Page) =>
    page.evaluate(() => ({ fen: window.__boardGames().xiangqi.fen as string, moves: window.__boardGames().xiangqi.moves as number, lifted: window.__boardGamesLifted() as number[], lead: window.__boardGamesFeel.remaining("lead") as number }));
  /** 摆到将军的前一步、你走 b4e4 将军，停在将军刚起的那一刻。 */
  async function check(page: Page) {
    await page.evaluate((m: number[]) => (window.__boardGamesSetup(m, { game: "xiangqi" }), window.__boardGamesHush()), BEFORE_CHECK);
    await page.clock.runFor(1200);
    await page.evaluate(() => (window.__boardGamesHush(), window.__boardGamesFeel.finish()));
    await page.evaluate(([a, b]: number[]) => (window.__boardGamesXqTry(a, b), window.__boardGamesHush()), [sq("b4"), sq("e4")]);
    await page.clock.runFor(20);
    const s = await xq(page);
    expect(s.lead).toBeGreaterThan(CHECK_DUR - 60);
    // 将军时将被冲开：效果层拿着将
    expect(s.lifted).toContain(KING);
    return s.moves;
  }
  /** 将（e9 那颗）已经走了，效果层就不能还拿着 e9（拿着就是在原处再画一个将）。 */
  async function noGhost(page: Page, n0: number, label: string) {
    const s = await xq(page);
    if (s.moves > n0) expect(s.lifted, label).not.toContain(KING);
    return s;
  }

  for (const lit of [false, true]) {
    it(`她算得快：将军播完才出将，从头到尾没有两个将（光照层${lit ? "开着" : "关着"}）`, { timeout: 180_000 }, async () => {
      const page = await open({ lit });
      const n0 = await check(page);
      // 她 50 毫秒就算完了（think: 0 = 算的时间不算，只剩最少想的 350 毫秒）
      await page.evaluate((m: number) => window.__boardGamesHer(m, null, { think: 0, hush: true }), mv("e9f9"));
      let landed = -1;
      for (let t = 20; t <= CHECK_DUR + 1200; t += 100) {
        const s = await noGhost(page, n0, `t=${t}`);
        if (s.moves > n0 && landed < 0) landed = t;
        await page.clock.runFor(100);
      }
      // 落到盘上是在将军播完以后（不是 350 毫秒）
      expect(landed).toBeGreaterThanOrEqual(CHECK_DUR - 100);
      expect((await xq(page)).moves).toBe(n0 + 1);
      await page.close();
    });

    it(`保险：将军还在播时她的应手直接到了，先把将军跳到最后再走（光照层${lit ? "开着" : "关着"}）`, { timeout: 180_000 }, async () => {
      const page = await open({ lit });
      const n0 = await check(page);
      await page.clock.runFor(300);
      await page.evaluate((m: number) => (window.__boardGamesHer(m, null), window.__boardGamesHush()), mv("e9f9"));
      await page.clock.runFor(20);
      const s = await noGhost(page, n0, "她刚走");
      expect(s.moves).toBe(n0 + 1);
      // 将军那一下已经到最后了：现在只有她出将的那一下（不是 lead）
      expect(s.lead).toBe(0);
      for (let t = 0; t < 1400; t += 200) {
        await page.clock.runFor(200);
        await noGhost(page, n0, `+${t}`);
      }
      await page.close();
    });
  }

  it("动效「关」：她不等（没有在播的），落子照最少想的时间", { timeout: 120_000 }, async () => {
    const page = await open({ prefs: { motion: "off" } });
    await page.evaluate((m: number[]) => (window.__boardGamesSetup(m, { game: "xiangqi" }), window.__boardGamesHush()), BEFORE_CHECK);
    await page.clock.runFor(100);
    await page.evaluate(([a, b]: number[]) => (window.__boardGamesXqTry(a, b), window.__boardGamesHush()), [sq("b4"), sq("e4")]);
    const n0 = (await xq(page)).moves;
    await page.evaluate((m: number) => window.__boardGamesHer(m, null, { think: 0, hush: true }), mv("e9f9"));
    await page.clock.runFor(400);
    expect((await xq(page)).moves).toBe(n0 + 1);
    await page.close();
  });

  it("围棋：你落子还在把旁边的子震一下，她马上提了那颗：先把你那一下跳到最后，提子不出两颗", { timeout: 120_000 }, async () => {
    const page = await open();
    // 9 路：黑 A9（0）、白 B9（1）；你（黑）下 B8（10），A9 被震；她（白）下 A8（9）提掉 A9
    await page.evaluate(() => (window.__boardGamesSetup([0, 1], { game: "go", size: 9 }), window.__boardGamesHush()));
    await page.clock.runFor(1200);
    await page.evaluate(() => (window.__boardGamesHush(), window.__boardGamesFeel.finish()));
    await page.evaluate(() => (window.__boardGamesGo.try(10), window.__boardGamesHush()));
    await page.clock.runFor(100);
    expect(await page.evaluate(() => window.__boardGamesLifted())).toContain(0);
    await page.evaluate(() => (window.__boardGamesHer(9, null), window.__boardGamesHush()));
    await page.clock.runFor(20);
    const s = await page.evaluate(() => ({ cells: window.__boardGamesGo.snapshot().cells as number[], lifted: window.__boardGamesLifted() as number[] }));
    expect(s.cells[0]).toBe(0);
    expect(s.cells[9]).toBeGreaterThan(0);
    // 你那一下（还拿着 A9）已经到最后了：效果层上只有她落子、提子飘走的那几下
    expect(s.lifted).not.toContain(0);
    await page.close();
  });

  // —— 终局「再来一局」——
  // 以前量棋盘下面那一条 #again 什么时候浮出、
  // 在哪、点它开新局；那一条拿掉了，只留纸签「再来一局」（#act3）。「大字和印播完才出来」改成量收尾（done：右边「本局」拉开，
  // 下完了大字播完自动拉开、接着复盘）；点那一条改成点纸签；回车照旧
  const again = (page: Page) =>
    page.evaluate(() => {
      const g = window.__boardGames();
      const x = g.xiangqi ?? g.go;
      const a3 = document.getElementById("act3");
      return {
        // 收尾了：「本局」拉开（自动），或印下的落款出来（跳过大字时不自动拉开，落款照样出）
        done: document.getElementById("chat").classList.contains("open") || !document.getElementById("colophon").hidden,
        strip: !!document.getElementById("again"),
        slip: a3.hidden ? "" : (a3.textContent as string),
        title: a3.title as string,
        over: x ? (x.over as boolean) || x.phase === "over" : (g.over as boolean),
        moves: x ? (x.moves as number) : (g.moves as number),
      };
    });
  const pt = async (page: Page, i: number) => {
    const r = await (await page.$("#board")).boundingBox();
    const [x, y] = await page.evaluate((c: number) => window.__boardGamesPointOf(c), i);
    return [r.x + x, r.y + y] as [number, number];
  };
  /** 五子棋：摆好四颗，你下 G8 连五，停在落子那一刻。 */
  async function winGomoku(page: Page) {
    await page.evaluate((m: number[]) => (window.__boardGamesSetup(m, { you: "black" }), window.__boardGamesHush()), FOUR);
    await page.clock.runFor(1200);
    await page.evaluate(() => (window.__boardGamesHush(), window.__boardGamesFeel.finish()));
    await page.mouse.click(...(await pt(page, at15("G8"))));
    await page.evaluate(() => window.__boardGamesHush());
    await page.clock.runFor(20);
  }

  it("五子棋你赢：大字和印播完才收尾，只有纸签一个「再来一局」，点棋盘不开新局，回车开", { timeout: 180_000 }, async () => {
    const page = await open();
    await winGomoku(page);
    let s = await again(page);
    expect(s.over).toBe(true);
    // 棋盘下面那一条没有了，纸签第三个就是「再来一局」
    expect(s.strip).toBe(false);
    expect(s.slip).toBe("再来一局");
    // 关键一手 + 敲 1.75 秒，再大字 1.76 秒：播着的时候都还没收尾
    let now = 20;
    for (const t of [200, 1500, KEY.dur + END_DUR.win - 200]) {
      await page.clock.runFor(t - now);
      now = t;
      expect((await again(page)).done, `t≈${t}`).toBe(false);
    }
    await page.clock.runFor(KEY.dur + END_DUR.win + 300 - now);
    s = await again(page);
    expect(s.done).toBe(true);
    // 「回车」以前写在那一条上，现在写在纸签的悬停里
    expect(s.title).toBe("再来一局（回车）");
    // 点棋盘：不开新局
    await page.mouse.click(...(await pt(page, at15("C3"))));
    await page.clock.runFor(50);
    expect((await again(page)).over).toBe(true);
    // 回车：开新局
    await page.focus("#board");
    await page.keyboard.press("Enter");
    await page.evaluate(() => window.__boardGamesHush());
    await page.clock.runFor(50);
    const n = await again(page);
    expect(n.over).toBe(false);
    expect(n.slip).not.toBe("再来一局");
    await page.close();
  });

  it("大字在播时点棋盘、回车：只跳到最后（不开新局），马上收尾", { timeout: 180_000 }, async () => {
    for (const how of ["click", "enter"]) {
      const page = await open();
      await winGomoku(page);
      await page.clock.runFor(KEY.dur + 300);
      expect((await again(page)).done).toBe(false);
      if (how === "click") await page.mouse.click(...(await pt(page, at15("C3"))));
      else {
        await page.focus("#board");
        await page.keyboard.press("Enter");
      }
      await page.clock.runFor(30);
      const s = await again(page);
      expect(s.over, how).toBe(true);
      expect(s.done, how).toBe(true);
      await page.close();
    }
  });

  it("「关」：静着的字撤掉（1.2 秒）以后才收尾；「少」照少的时长", { timeout: 180_000 }, async () => {
    const off = await open({ prefs: { motion: "off" } });
    await winGomoku(off);
    await off.clock.runFor(STILL_MS - 200);
    expect((await again(off)).done).toBe(false);
    await off.clock.runFor(300);
    expect((await again(off)).done).toBe(true);
    await off.close();
    const less = await open({ prefs: { motion: "less" } });
    await winGomoku(less);
    await less.clock.runFor(1000);
    expect((await again(less)).done).toBe(false);
    await less.clock.runFor(KEY.lessDur + END_DUR.win + 500);
    expect((await again(less)).done).toBe(true);
    await less.close();
  });

  it("象棋她认输：纸签「再来一局」开新局；围棋她认输：点棋盘不开", { timeout: 180_000 }, async () => {
    const page = await open();
    await page.evaluate((m: number[]) => (window.__boardGamesSetup(m, { game: "xiangqi" }), window.__boardGamesHush()), ["h2e2", "h9g7"].map(mv));
    await page.clock.runFor(1200);
    await page.evaluate(() => (window.__boardGamesHush(), window.__boardGamesFeel.finish(), window.__boardGamesEnd({ herResigned: true })));
    await page.clock.runFor(100);
    expect((await again(page)).done).toBe(false);
    await page.clock.runFor(END_DUR.win + 600);
    let s = await again(page);
    expect(s.over).toBe(true);
    expect(s.done).toBe(true);
    expect(s.strip).toBe(false);
    expect(s.slip).toBe("再来一局");
    await page.mouse.click(...(await pt(page, sq("a0"))));
    await page.clock.runFor(30);
    expect((await again(page)).over).toBe(true);
    // 以前点的是棋盘下面那一条（#again），现在点纸签
    await page.click("#act3");
    await page.evaluate(() => window.__boardGamesHush());
    await page.clock.runFor(50);
    s = await again(page);
    expect(s.over).toBe(false);
    expect(s.slip).not.toBe("再来一局");

    await page.evaluate(() => (window.__boardGamesSetup([40, 41], { game: "go", size: 9 }), window.__boardGamesHush()));
    await page.clock.runFor(1200);
    await page.evaluate(() => (window.__boardGamesHush(), window.__boardGamesFeel.finish(), window.__boardGamesEnd({ herResigned: true })));
    await page.clock.runFor(END_DUR.win + 600);
    s = await again(page);
    expect(s.over).toBe(true);
    expect(s.slip).toBe("再来一局");
    await page.mouse.click(...(await pt(page, 0)));
    await page.clock.runFor(30);
    expect((await again(page)).over).toBe(true);
    await page.close();
  });
});
