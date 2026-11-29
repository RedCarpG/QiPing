// 子一直拿在手上在真页面上走一遍：
// 停在有子的点上、出了棋盘到桌面上，手里那颗子照样跟着光标（不吸附、换成「下不了」的样子）；回到能下的点吸附到交叉点；
// 光标到按钮上、离开窗口、轮到她时收起；键盘光标在用时不跟鼠标；动效「关」不跟、「少」照样跟。五子棋、围棋都走。
// 覆盖 web/feel-hand.js（hoverHold 的 free、BLOCK、收起淡掉）、web/board-view.js 和 web/go-board-view.js（float、handOf）、web/go-play.js（float、freeOk）、web/main.js（floatClient、floatNow）。
// 要无头 Chromium（Playwright）：装了才跑，没装（比如 CI）整组跳过。时间一律用 Playwright 的假时钟（pauseClock）。
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { listenSafe, pauseClock, readWeb, NO_LIGHT } from "./dom-setup.js";
import { openSavedTab } from "./helpers.js";

type Msg = Record<string, unknown>;
declare const window: unknown;
declare const document: { getElementById(id: string): { getContext(k: string): { getImageData(x: number, y: number, w: number, h: number): { data: ArrayLike<number> } }; width: number; getBoundingClientRect(): { left: number; top: number; width: number } } | null; documentElement: { dispatchEvent(e: unknown): boolean } };
declare const PointerEvent: new (t: string, o?: unknown) => unknown;
type Box = { x: number; y: number; width: number; height: number };
type Page = {
  goto(u: string): Promise<unknown>;
  evaluate<T, A = unknown>(fn: (a: A) => T, arg?: A): Promise<T>;
  waitForFunction(fn: () => unknown): Promise<unknown>;
  click(sel: string): Promise<void>;
  mouse: { move(x: number, y: number, o?: { steps?: number }): Promise<void>; click(x: number, y: number): Promise<void> };
  keyboard: { press(k: string): Promise<void> };
  focus(sel: string): Promise<void>;
  locator(sel: string): { boundingBox(): Promise<Box | null> };
  clock: { install(o?: unknown): Promise<void>; pauseAt(t: Date): Promise<void>; runFor(ms: number): Promise<void> };
  emulateMedia(o: { reducedMotion: "reduce" | "no-preference" }): Promise<void>;
  close(): Promise<void>;
};
type Browser = { newPage(o: unknown): Promise<Page>; close(): Promise<void> };
type Hand = { key: string; blocked: boolean; target: [number, number] };

let pw: { chromium: { launch(): Promise<Browser> } } | null = null;
try {
  pw = createRequire(import.meta.url)("playwright");
} catch {
  pw = null;
}

const web = join(__dirname, "..", "web");
const FAKE = `
  window.__sent = [];
  window.cirra = { send: (m) => window.__sent.push(m), onMessage: (fn) => { window.__deliver = fn; }, drag() {}, close() {}, onPause() {}, onResume() {} };
`;
const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".json": "application/json" };
const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", goSize: 9, goHandicap: 0, goGiver: "her", sides: { gomoku: "first", go: "first", xiangqi: "first" } };
const C15 = "ABCDEFGHIJKLMNO";
const at15 = (n: string) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
// 你执黑、轮到你；I7 上有你的子，J8 空着
const GOMOKU = ["H8", "H9", "I7", "G9", "G7", "I9", "J6", "F9"].map(at15);
// 围棋 9 路：40 有子，32 空着；摆完轮到你
const GO9 = [20, 24, 56, 60, 40, 41, 49, 50];

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("子一直拿在手上（页面）", () => {
  beforeAll(async () => {
    server = createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://x");
      if (url.pathname === "/_/window.js") return void res.writeHead(200, { "content-type": "text/javascript" }).end(FAKE);
      const file = normalize(join(web, url.pathname === "/" ? "index.html" : url.pathname));
      if (!file.startsWith(web) || !existsSync(file)) return void res.writeHead(404).end();
      res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(readWeb(file));
    });
    base = `http://127.0.0.1:${await listenSafe(server)}/`;
    browser = (await launchBrowser(pw!.chromium)).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  const hands = (page: Page) => page.evaluate(() => (window as never as { __boardGamesHands(): Hand[] }).__boardGamesHands());
  /** 摆好局面（轮到你），回一个「第 i 格在窗口里的位置」和棋盘画布的框。motion：动效档位（默认正常）。 */
  async function open(game: "gomoku" | "go", motion?: "less" | "off") {
    const page = await browser.newPage({ viewport: { width: 900, height: 640 } });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await pauseClock(page, new Date("2026-11-17T12:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!(window as unknown as { __deliver?: unknown }).__deliver);
    await page.evaluate((p) => (window as never as { __deliver(m: Msg): void }).__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), { ...PREFS, game, ...(motion ? { motion } : {}) });
    await openSavedTab(page);
    if (game === "go") await page.evaluate((m) => (window as never as { __boardGamesSetup(m: number[], o: Msg): void }).__boardGamesSetup(m, { game: "go", size: 9 }), GO9);
    else await page.evaluate((m) => (window as never as { __boardGamesSetup(m: number[], o: Msg): void }).__boardGamesSetup(m, { you: "black" }), GOMOKU);
    await page.evaluate(() => (window as never as { __boardGamesHush(): void }).__boardGamesHush());
    await page.clock.runFor(1500);
    const box = (await page.locator("#board").boundingBox())!;
    const pt = async (i: number): Promise<[number, number]> => {
      const [x, y] = await page.evaluate((c) => (window as never as { __boardGamesPointOf(c: number): [number, number] }).__boardGamesPointOf(c), i);
      return [box.x + x, box.y + y];
    };
    const step = (await pt(1))[0] - (await pt(0))[0];
    return { page, box, pt, step };
  }
  /** 效果层 / 飞行层在窗口这一点（CSS 像素）上有没有画东西（alpha > 0）。 */
  const inkAt = (page: Page, id: "fx" | "fly", x: number, y: number) =>
    page.evaluate(
      ([id, x, y]) => {
        const c = document.getElementById(id as string)!;
        const r = c.getBoundingClientRect();
        const k = c.width / r.width;
        return c.getContext("2d").getImageData(Math.round(((x as number) - r.left) * k), Math.round(((y as number) - r.top) * k), 1, 1).data[3];
      },
      [id, x, y],
    );

  for (const game of ["gomoku", "go"] as const) {
    const LEGAL = game === "go" ? 32 : at15("J8");
    const TAKEN = game === "go" ? 40 : at15("I7");

    it(`${game}：停在有子的点上子还在、跟着光标、换成「下不了」的样子；回到能下的点吸附到交叉点`, async () => {
      const { page, box, pt, step } = await open(game);
      const legal = await pt(LEGAL);
      await page.mouse.move(...legal);
      await page.clock.runFor(800);
      let h = await hands(page);
      expect(h).toHaveLength(1);
      expect(h[0].blocked).toBe(false);
      expect(h[0].target[0]).toBeCloseTo(legal[0] - box.x, 0);
      // 有子的点，光标偏开中心 0.3 格子跟着光标（不吸附到那颗子的中心），样子换成「下不了」
      const t = await pt(TAKEN);
      const over: [number, number] = [t[0] + step * 0.3, t[1] + step * 0.22];
      await page.mouse.move(...over);
      await page.clock.runFor(600);
      h = await hands(page);
      expect(h).toHaveLength(1);
      expect(h[0].blocked).toBe(true);
      expect(h[0].target[0]).toBeCloseTo(over[0] - box.x, 0);
      expect(h[0].target[1]).toBeCloseTo(over[1] - box.y, 0);
      // 效果层上画着那颗子（棋盘那颗在底下另一张画布上）
      expect(await inkAt(page, "fx", over[0], over[1])).toBeGreaterThan(0);
      // 回到能下的点：吸附到交叉点上（光标偏开一点也吸到正中）
      await page.mouse.move(legal[0] + step * 0.2, legal[1] - step * 0.15);
      await page.clock.runFor(600);
      h = await hands(page);
      expect(h[0].blocked).toBe(false);
      expect(h[0].target[0]).toBeCloseTo(legal[0] - box.x, 0);
      expect(h[0].target[1]).toBeCloseTo(legal[1] - box.y, 0);
      await page.close();
    }, 40_000);

    it(`${game}：出了棋盘到桌面上，子跟着光标画在飞行层上；到按钮上、离开窗口收起（淡掉）`, async () => {
      const { page, box, pt } = await open(game);
      await page.mouse.move(...(await pt(LEGAL)));
      await page.clock.runFor(800);
      const off: [number, number] = [box.x + box.width + 30, box.y + box.height * 0.6];
      await page.mouse.move(...off, { steps: 3 });
      await page.clock.runFor(700);
      let h = await hands(page);
      expect(h).toHaveLength(1);
      expect(h[0].blocked).toBe(true);
      expect(h[0].target[0]).toBeGreaterThan(box.width);
      expect(await inkAt(page, "fly", ...off)).toBeGreaterThan(0);
      // 光标到「悔棋」那张纸签上：收起
      const slip = (await page.locator("#act1").boundingBox())!;
      await page.mouse.move(slip.x + slip.width / 2, slip.y + slip.height / 2);
      await page.clock.runFor(400);
      expect(await hands(page)).toHaveLength(0);
      expect(await inkAt(page, "fly", ...off)).toBe(0);
      // 回到桌面上又拿着；离开窗口：收起，淡掉以后飞行层上什么也没有
      await page.mouse.move(...off);
      await page.clock.runFor(600);
      expect((await hands(page))[0]?.blocked).toBe(true);
      await page.evaluate(() => document.documentElement.dispatchEvent(new PointerEvent("pointerleave")));
      expect(await hands(page)).toHaveLength(0);
      await page.clock.runFor(400);
      expect(await inkAt(page, "fly", ...off)).toBe(0);
      await page.close();
    }, 40_000);
  }

  it("五子棋：轮到她时不拿着；键盘光标在用时子停在键盘那一点，不跟鼠标到桌面上", async () => {
    const { page, box, pt } = await open("gomoku");
    // 你下一手：轮到她，光标在桌面上也不拿着
    await page.mouse.click(...(await pt(at15("J8"))));
    const off: [number, number] = [box.x + box.width + 30, box.y + box.height * 0.6];
    await page.mouse.move(...off);
    expect(await hands(page)).toHaveLength(0);
    await page.close();
    // 键盘光标：方向键挪到一点，鼠标在桌面上动，子还在键盘那一点（不是「下不了」的样子）
    const o = await open("gomoku");
    await o.page.focus("#board");
    // 从最后一手 F9 往下到 F8（空着）
    await o.page.keyboard.press("ArrowDown");
    await o.page.mouse.move(o.box.x + o.box.width + 30, o.box.y + 40);
    await o.page.clock.runFor(400);
    const h = await hands(o.page);
    expect(h).toHaveLength(1);
    expect(h[0].blocked).toBe(false);
    await o.page.close();
  }, 40_000);

  it("动效：「少」照样跟着（直接换样子，不弹）；「关」下不了的地方不画", async () => {
    let { page, pt, step } = await open("gomoku", "less");
    const t = await pt(at15("I7"));
    await page.mouse.move(...(await pt(at15("J8"))));
    await page.clock.runFor(300);
    await page.mouse.move(t[0] + step * 0.3, t[1] + step * 0.2);
    await page.clock.runFor(50);
    const h = await hands(page);
    expect(h).toHaveLength(1);
    expect(h[0].blocked).toBe(true);
    await page.close();
    ({ page, pt, step } = await open("gomoku", "off"));
    await page.mouse.move(...(await pt(at15("I7"))));
    await page.clock.runFor(300);
    expect(await hands(page)).toHaveLength(0);
    await page.close();
  }, 40_000);
});
