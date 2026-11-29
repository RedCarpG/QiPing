// 吃子、提子在真页面里象棋你吃她、她吃你都碎（lead，拉长到碎完），侧边栏那一格里新进来的那颗从淡到实浮现；
// 吃子同时将军是同一下；围棋提子飘进侧边栏（飞行层上有东西），数字一颗颗加、播完是提完的数；窄窗口、侧边栏收起时退回原地、数字照常加；
// 「少」不飘、「关」不播；悔棋直接放回（不倒放）；看以前的局（moves -1）、换一手试试（drop: false）不播。播完 rAF 归零。
// 要无头 Chromium（Playwright）：装了才跑，没装整组跳过。时间用 Playwright 的假时钟（install 后 pauseAt）。
/* eslint-disable @typescript-eslint/no-explicit-any */
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, readWeb, NO_LIGHT, listenSafe } from "./dom-setup.js";
import { FLOAT } from "../web/feel-capture.js";

// 只在 page.evaluate 里（浏览器那边）用到；tsconfig 不带 DOM 库
declare const window: any;
declare const document: any;
declare const PointerEvent: any;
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
const mv = (t: string) => (t.charCodeAt(0) - 97 + Number(t[1]) * 9) | ((t.charCodeAt(2) - 97 + Number(t[3]) * 9) << 7);
const sq = (t: string) => t.charCodeAt(0) - 97 + Number(t[1]) * 9;
const g9 = (x: number, y: number) => y * 9 + x;
// 车吃炮（她的炮过河压到 h3）
const ROOK_TAKES = "h2e2 h7h3 i0i1 a6a5 i1h1 a5a4";
// 白一排贴着上边、黑在下面围住：下 (k, 0) 提 k 颗
const goLine = (k: number) => {
  const m: number[] = [];
  for (let x = 0; x < k; x++) m.push(g9(x, 1), g9(x, 0));
  return m;
};

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("吃子、提子（页面）", () => {
  /**
   * 鼠标挪开、手上不拿子。以前挪到窗口左下角 (2, 770) 就行；「子一直拿在手上」起那里是桌面，子照样跟着光标（画在飞行层上），
   * 第一次拈子还会从罐里飞一趟。所以挪到左上「枰」那枚按钮上（按钮不算桌面，不拿子）；看不见它时照旧挪到左下角再照离开窗口收起。
   */
  const away = async (page: Page) => {
    const b = await (await page.$("#menubtn"))?.boundingBox();
    if (b && b.width > 0) return page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.move(2, 770);
    await page.evaluate(() => document.documentElement.dispatchEvent(new PointerEvent("pointerleave")));
    // 收起时那颗原地淡掉（0.16 秒），等它淡完
    await page.clock.runFor(200);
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

  async function open(prefs: Record<string, unknown> = {}, width = 1200) {
    const page = await browser.newPage({ viewport: { width, height: 780 } });
    await pauseClock(page, new Date("2026-11-22T12:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await page.evaluate((p: unknown) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), { ...PREFS, ...prefs });
    await page.clock.runFor(50);
    return page;
  }
  async function settle(page: Page) {
    await page.clock.runFor(1200);
    await page.evaluate(() => (window.__boardGamesHush(), window.__boardGamesFeel.finish()));
    await away(page);
    await page.clock.runFor(50);
  }
  const feelState = (page: Page) =>
    page.evaluate(() => {
      const f = window.__boardGamesFeel;
      return { busy: f.busy() as boolean, spinning: f.spinning() as boolean, remaining: f.remaining() as number, lead: f.remaining("lead") as number };
    });
  /** 飞行层上有没有画东西（抽着看 alpha）。 */
  const flyInk = (page: Page) =>
    page.evaluate(() => {
      const c = document.getElementById("fly");
      if (!c.width || !c.height) return 0;
      const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 3; i < d.length; i += 4 * 53) if (d[i] > 8) n++;
      return n;
    });
  const xqTry = (page: Page, mvText: string) =>
    page.evaluate(([a, b]: number[]) => (window.__boardGamesXqTry(a, b), window.__boardGamesHush()), [sq(mvText.slice(0, 2)), sq(mvText.slice(2))]);
  const xqSetup = (page: Page, line: string) =>
    page.evaluate((m: number[]) => (window.__boardGamesSetup(m, { game: "xiangqi" }), window.__boardGamesHush()), line ? line.split(" ").map(mv) : []);
  const newPc = (page: Page, side: string) =>
    page.evaluate((k: string) => {
      const e = document.querySelector(`[data-cap-slot="xq-${k}"] [data-cap-new]`);
      return e ? { text: e.textContent as string, opacity: e.style.opacity as string } : null;
    }, side);

  it("象棋你吃她：吃子和走子同一下（lead，拉长到碎完）；侧边栏「你吃的」里那颗从淡到实；播完 rAF 归零", { timeout: 30_000 }, async () => {
    const page = await open({ game: "xiangqi" });
    await xqSetup(page, ROOK_TAKES);
    await settle(page);
    // 吃的子落进的那一格在「和她说话」那一页（侧边栏挪进了菜单）。：落进桌上的棋盒，不用开哪一页——
    // 就照平常下棋（以前开着那一页时才播，是因为那一格在吃子开始以后才摆出来，效果层只在开始时找一次；现在每一帧找）
    await xqTry(page, "h1h3");
    const s0 = await feelState(page);
    expect(s0.busy).toBe(true);
    expect(s0.lead).toBeGreaterThan(1000);
    // 落下以前，那一格里新进来的那颗还看不见；碎开以后慢慢实
    await page.clock.runFor(300);
    const a = await newPc(page, "you");
    expect(a?.text).toBe("砲"); // 黑方的炮子面写「砲」
    expect(Number(a!.opacity)).toBeLessThan(0.05);
    await page.clock.runFor(500);
    const b = await newPc(page, "you");
    expect(Number(b!.opacity)).toBeGreaterThan(0.3);
    await page.clock.runFor(1200);
    const s1 = await feelState(page);
    expect(s1.busy).toBe(false);
    expect(s1.spinning).toBe(false);
    expect((await newPc(page, "you"))!.opacity).toBe("");
    await page.close();
  });

  it("象棋她吃你也播（「她吃的」那一格）；吃子同时将军是同一下（一个效果）", { timeout: 30_000 }, async () => {
    const page = await open({ game: "xiangqi" });
    // 摆完总是轮到你：你执黑先走一步，再替她（红）用炮打你的马
    await xqSetup(page, "c3c4");
    await settle(page);
    await xqTry(page, "a6a5");
    await settle(page);
    await page.evaluate((m: number) => (window.__boardGamesHer(m, null), window.__boardGamesHush()), mv("b2b9"));
    expect((await feelState(page)).busy).toBe(true);
    await page.clock.runFor(300);
    expect((await newPc(page, "her"))?.text).toBe("马");
    await page.clock.runFor(2000);
    expect((await feelState(page)).spinning).toBe(false);
    // 炮打中卒将军
    await xqSetup(page, "h2e2 d9e8");
    await settle(page);
    await xqTry(page, "e2e6");
    const n = await page.evaluate(() => window.__boardGamesFeel.remaining("lead"));
    expect(n).toBeGreaterThan(1400);
    expect(n).toBeLessThanOrEqual(1800);
    // 将军的硝烟尾巴 2.5 秒
    await page.clock.runFor(2600);
    expect((await feelState(page)).spinning).toBe(false);
    await page.close();
  });

  it("悔棋：被吃的子直接放回（不倒放），效果停掉", { timeout: 30_000 }, async () => {
    const page = await open({ game: "xiangqi" });
    await xqSetup(page, ROOK_TAKES);
    await settle(page);
    const fen0 = await page.evaluate(() => window.__boardGames().xiangqi.fen);
    await xqTry(page, "h1h3");
    await page.clock.runFor(700);
    expect((await feelState(page)).busy).toBe(true);
    await page.keyboard.press("u");
    // 悔棋后她和分析会接着算（象棋的分析在假时钟下会卡住）：先停掉
    await page.evaluate(() => window.__boardGamesHush());
    await page.clock.runFor(20);
    expect((await feelState(page)).busy).toBe(false);
    // 悔棋退回你这一步（和她上一步）：被吃的炮又在 h3 上（第 3 行 P1P1P1PcP），是直接放回的
    const fen1 = await page.evaluate(() => window.__boardGames().xiangqi.fen);
    expect(fen0.split(" ")[0].split("/")[6]).toBe("P1P1P1PcP");
    expect(fen1.split(" ")[0].split("/")[6]).toBe("P1P1P1PcP");
    await page.clock.runFor(100);
    expect((await feelState(page)).spinning).toBe(false);
    await page.close();
  });

  it("围棋提三子：飘进侧边栏（飞行层上有子），数字一颗颗加，播完是提完的数；整段 ≤ 落子 + 1.2 秒", { timeout: 30_000 }, async () => {
    const page = await open({ game: "go" });
    await page.evaluate((m: number[]) => (window.__boardGamesSetup(m, { game: "go", size: 9 }), window.__boardGamesHush()), goLine(3));
    await settle(page);
    // 吃的子落进的那一格在「和她说话」那一页（侧边栏挪进了菜单）。：飘进桌上棋罐旁边的「提 N」，照平常下棋，不用开哪一页
    const num = () => page.evaluate(() => document.querySelector('[data-cap-slot="go-1"]').textContent);
    expect(await num()).toBe("0");
    await page.evaluate((c: number) => (window.__boardGamesGo.try(c), window.__boardGamesHush()), g9(3, 0));
    let ink = 0;
    const seen = new Set<string>();
    let t = 0;
    while ((await feelState(page)).busy && t < 3000) {
      await page.clock.runFor(40);
      t += 40;
      ink = Math.max(ink, await flyInk(page));
      seen.add(await num());
    }
    expect(ink).toBeGreaterThan(0);
    expect([...seen]).toContain("1");
    expect(await num()).toBe("3");
    expect(t).toBeLessThanOrEqual(390 + FLOAT.max + 120);
    expect(await flyInk(page)).toBe(0);
    expect((await feelState(page)).spinning).toBe(false);
    await page.close();
  });

  it("窄窗口（抽屉收着）、侧边栏收起：被提的子飘进桌上棋罐旁边的「提 N」（那一格一直在桌上），播完数字是提完的", { timeout: 60_000 }, async () => {
    for (const [prefs, width] of [
      [{ game: "go" }, 560],
      [{ game: "go", collapsed: true }, 1200],
    ] as const) {
      const page = await open(prefs, width);
      await page.evaluate((m: number[]) => (window.__boardGamesSetup(m, { game: "go", size: 9 }), window.__boardGamesHush()), goLine(3));
      await settle(page);
      await page.evaluate((c: number) => (window.__boardGamesGo.try(c), window.__boardGamesHush()), g9(3, 0));
      let ink = 0;
      for (let k = 0; k < 30; k++) {
        await page.clock.runFor(40);
        ink = Math.max(ink, await flyInk(page));
      }
      // 以前侧边栏那一格看不见就退回原地；现在那一格是桌上棋罐旁边的「提 N」，一直看得见，照样飘
      expect(ink).toBeGreaterThan(0);
      expect(await page.evaluate(() => document.querySelector('[data-cap-slot="go-1"]').closest("#capmarks") !== null)).toBe(true);
      expect(await page.evaluate(() => window.__boardGames().go.cells.filter((c: number) => c === 2).length)).toBe(0);
      await page.clock.runFor(1200);
      const n = await page.evaluate(() => document.querySelector('[data-cap-slot="go-1"]')?.textContent ?? null);
      expect(n).toBe("3");
      await page.clock.runFor(1000);
      expect((await feelState(page)).spinning).toBe(false);
      await page.close();
    }
  });

  it("「少」：不飘（飞行层空着）、象棋不碎（只淡出）；「关」：不播", { timeout: 60_000 }, async () => {
    for (const motion of ["less", "off"]) {
      const page = await open({ game: "go", motion });
      await page.evaluate((m: number[]) => (window.__boardGamesSetup(m, { game: "go", size: 9 }), window.__boardGamesHush()), goLine(3));
      await settle(page);
      await page.evaluate((c: number) => (window.__boardGamesGo.try(c), window.__boardGamesHush()), g9(3, 0));
      expect((await feelState(page)).busy).toBe(motion === "less");
      let ink = 0;
      for (let k = 0; k < 20; k++) {
        await page.clock.runFor(40);
        ink = Math.max(ink, await flyInk(page));
      }
      expect(ink).toBe(0);
      await page.close();
      const xq = await open({ game: "xiangqi", motion });
      await xqSetup(xq, ROOK_TAKES);
      await settle(xq);
      await xqTry(xq, "h1h3");
      const s = await feelState(xq);
      expect(s.busy).toBe(motion === "less");
      // 「少」：走子 0.42 秒 + 那一格淡入，不到 1.2 秒（正常碎完要 1.5 秒以上）
      if (motion === "less") expect(s.remaining).toBeLessThan(1200);
      await xq.clock.runFor(1500);
      expect((await feelState(xq)).spinning).toBe(false);
      await xq.close();
    }
  });

  it("看以前的局（moves -1）、换一手试试（drop: false）不播", { timeout: 30_000 }, async () => {
    const page = await open({ game: "xiangqi" });
    await settle(page);
    // 用字符串交给浏览器（测试这边的转译会改写函数里的动态 import）
    const r = await page.evaluate(`(async () => {
      const sq = (t) => t.charCodeAt(0) - 97 + Number(t[1]) * 9;
      const { createXiangqiBoardView } = await import("/xiangqi-board-view.js");
      const { createGoBoardView } = await import("/go-board-view.js");
      const f = window.__boardGamesFeel;
      f.finish();
      const out = [];
      // 象棋：车吃炮那一步，复盘里（moves -1）、换一手试试（drop: false）
      const xv = createXiangqiBoardView(document.createElement("canvas"));
      xv.resize(400);
      const a = new Array(90).fill(0);
      a[sq("h1")] = 5;
      a[sq("h3")] = 8 | 6;
      const b = a.slice();
      b[sq("h3")] = 5;
      b[sq("h1")] = 0;
      const last = sq("h1") | (sq("h3") << 7);
      xv.draw({ cells: a, moves: -1, last: -1 });
      xv.draw({ cells: b, moves: -1, last });
      out.push(f.busy());
      xv.draw({ cells: a, moves: 6, last: -1 });
      xv.draw({ cells: b, moves: 7, last, drop: false });
      out.push(f.busy());
      // 对照：同一步正常下是播的
      xv.draw({ cells: a, moves: 6, last: -1 });
      xv.draw({ cells: b, moves: 7, last });
      out.push(f.busy());
      f.finish();
      // 围棋：提子那一手，换一手试试
      const gv = createGoBoardView(document.createElement("canvas"));
      gv.resize(400);
      const c = new Array(81).fill(0);
      gv.draw({ size: 9, cells: c, moves: 6, last: -1 });
      const d = c.slice();
      d[3] = 1;
      gv.draw({ size: 9, cells: d, moves: 7, last: 3, captured: [0, 1, 2], fadeColor: 2, drop: false });
      out.push(f.busy());
      return out;
    })()`);
    expect(r).toEqual([false, false, true, false]);
    await page.close();
  });
});
