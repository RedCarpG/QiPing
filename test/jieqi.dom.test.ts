// 揭棋（R5）在真页面上走一遍：玩法里的「揭棋」到了「老对手」才有、开一盘（插件拿到带真身份的开局）、走一个暗子翻开、她接着走、
// 封盘切走切回、关窗再开。
// 快棋停表、她在想时切走、关窗再开还在、在下着的局上点「新局」要确认一次、Alt+1/2/3、新局笺「开始」发给插件的 game-start、
// 启蒙残局点了就开、难度按棋种记、细则收起展开、Esc 收起、换棋种的淡出淡入。
// 要无头 Chromium（Playwright）：装了才跑，没装（比如 CI）整组跳过。时间一律用 Playwright 的假时钟（page.clock），不用真时钟。
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, readWeb, NO_LIGHT, listenSafe } from "./dom-setup.js";
import { clickKind } from "./helpers.js";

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
  window.cirra = { send: (m) => window.__sent.push(m), onMessage: (fn) => { window.__deliver = fn; }, drag() {}, close() {}, onPause() {}, onResume() {} };
`;
const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".json": "application/json" };
// 执子定成你先（默认随机）：这里测的不是先后手，开局要和以前一样轮到你
const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "adaptive", adaptOffered: false, adaptSeen: true, game: "gomoku", goSize: 9, goHandicap: 0, goGiver: "her", xqSide: "red", xqHandicap: "none", xqGiver: "her", sides: { gomoku: "first", go: "first", xiangqi: "first" } };

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("揭棋（页面）", () => {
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

  async function open(prefs: Msg = {}) {
    const page = await browser.newPage({ viewport: { width: 760, height: 520 } });
    await page.emulateMedia({ reducedMotion: "reduce" });
    // 假时钟、停着：时间只在 runFor 里走
    await pauseClock(page, new Date("2026-11-17T12:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!(window as unknown as { __deliver?: unknown }).__deliver);
    await page.evaluate((p) => (window as never as { __deliver(m: Msg): void }).__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), { ...PREFS, ...prefs });
    await page.evaluate(() => (window as never as { __deliver(m: Msg): void }).__deliver({ type: "access", access: { can: { jieqi: true } } }));
    return page;
  }
  const sent = (page: Page, type: string) => page.evaluate((t) => ((window as never as { __sent: Msg[] }).__sent ?? []).filter((m) => m.type === t), type);
  const state = (page: Page) => page.evaluate(() => (window as never as { __boardGames(): Msg }).__boardGames());
  const xq = async (page: Page) => (await state(page)).xiangqi as Msg & { fen: string; moves: number; texts: string[]; jieqiTruth: string; over: boolean; revealed: { on: boolean; plays: number } };
  const tryXq = (page: Page, from: number, to: number) => page.evaluate(([f, t]) => (window as never as { __boardGamesXqTry(a: number, b: number): void }).__boardGamesXqTry(f, t), [from, to]);
  /** 等她走完（假时钟一点点往前拨）。 */
  async function herMoved(page: Page, n: number) {
    for (let k = 0; k < 200 && (await xq(page)).moves < n; k++) await page.clock.runFor(100);
    expect((await xq(page)).moves).toBe(n);
  }

  it("没到「老对手」没有揭棋；她提过了，玩法里多「揭棋」，开一盘：除了将帅都扣着，插件拿到带真身份的开局", async () => {
    const page = await open({ game: "xiangqi", mode: "play" });
    // 宽窗口挑玩法在 Esc 菜单顶上那一行（新局页上不再重复）
    expect(await page.isVisible('#menu [data-mm="jieqi"]')).toBe(true);
    await page.evaluate(() => (window as never as { __deliver(m: Msg): void }).__deliver({ type: "access", access: { can: {} } }));
    expect(await page.isVisible('#menu [data-mm="jieqi"]')).toBe(false);
    await page.evaluate(() => (window as never as { __deliver(m: Msg): void }).__deliver({ type: "access", access: { can: { jieqi: true } } }));
    await page.click('#menu [data-mm="jieqi"]');
    expect(await page.textContent("#sheet-line")).toBe("揭棋 · 你执红先走");
    await page.click("#sheet-go");
    const start = (await sent(page, "game-start")).at(-1)!;
    expect(start).toMatchObject({ game: "xiangqi", mode: "play", handicap: "none" });
    const jq = start.jieqi as { fen: string; free: boolean; dark: boolean };
    expect(jq.fen).toMatch(/\*/);
    expect(jq).toMatchObject({ free: false, dark: false });
    expect((await xq(page)).fen).toBe("xxxxkxxxx/9/1x5x1/x1x1x1x1x/9/9/X1X1X1X1X/1X5X1/9/XXXXKXXXX w - - 0 1");
    expect(await page.textContent("#act1")).toBe("悔棋（0）");
    await page.close();
  }, 30_000);

  it("走一个暗子：按位置走（马位按马走），走完翻开，记谱带翻出来的；她接着走", async () => {
    const page = await open({ game: "xiangqi", mode: "jieqi", level: "easy" });
    await page.click("#sheet-go");
    // h0（马位）→ g2
    await tryXq(page, 7, 24);
    const s = await xq(page);
    expect(s.moves).toBeGreaterThanOrEqual(1);
    expect(s.texts[0]).toMatch(/^暗马二进三（[车马相仕炮兵]）$/);
    // g2 上是翻开的子（不是 X）
    const row2 = s.fen.split(" ")[0].split("/")[7].replace(/\d/g, (d) => ".".repeat(Number(d)));
    expect(row2[6]).toMatch(/[RNBACP]/);
    expect((await sent(page, "xq-move"))[0]).toMatchObject({ turn: 1, move: 7 | (24 << 7), by: "you" });
    await herMoved(page, 2);
    // 走不了的：马位的暗子蹩腿（b0 的马腿 b1 空着，能走；d0 士位只能到 e1）
    await tryXq(page, 3, 22);
    expect((await xq(page)).moves).toBe(2);
    await page.close();
  }, 30_000);

  it("封盘：揭棋下着切到五子棋，切回来局面（连真身份）一样；关窗再开照插件给的摆回去", async () => {
    let page = await open({ game: "xiangqi", mode: "jieqi", level: "easy" });
    await page.click("#sheet-go");
    await tryXq(page, 7, 24);
    await herMoved(page, 2);
    const before = await xq(page);
    await clickKind(page, "gomoku");
    expect((await state(page)).sealed).toEqual(["xiangqi"]);
    const seal = (await sent(page, "seal")).at(-1)!;
    expect(seal).toMatchObject({ game: "xiangqi", snap: { mode: "jieqi", jq: { free: false, dark: false } } });
    await page.clock.runFor(5000);
    await clickKind(page, "xiangqi");
    const after = await xq(page);
    expect(after.jieqiTruth).toBe(before.jieqiTruth);
    expect(after.texts).toEqual(before.texts);
    expect(after.jieqi).toEqual({ free: false, dark: false });
    await page.close();
    page = await open({ game: "xiangqi", mode: "jieqi" });
    await page.evaluate((s) => (window as never as { __deliver(m: Msg): void }).__deliver({ type: "seals", seals: { xiangqi: s } }), seal.snap as Msg);
    const back = await xq(page);
    expect(back.jieqiTruth).toBe(before.jieqiTruth);
    expect(back.moves).toBe(2);
    expect(back.fen).not.toMatch(/\*/);
    expect(await sent(page, "game-start")).toHaveLength(0);
    await page.close();
  }, 40_000);

  // 下完翻开，一进复盘（停在最后一步）又扣回去，看着像闪一下。
  // 现在下完翻开、留着：进复盘、停在最后一步一直是翻开的，翻开的效果只播一次；往前翻照那时的样子扣着
  it("下完了：扣着的子翻开、一直留着（进复盘也不扣回去），翻开只播一次；复盘往前一步照那时扣着", async () => {
    const page = await open({ game: "xiangqi", mode: "jieqi", level: "easy", motion: "normal" }); // 动效照产品默认（这个文件别的条是「关」）
    await page.click("#sheet-go");
    await tryXq(page, 7, 24);
    await herMoved(page, 2);
    expect((await xq(page)).revealed).toEqual({ on: false, plays: 0 });
    await page.evaluate(() => (window as never as { __boardGamesEnd(o: Msg): void }).__boardGamesEnd({ youResigned: true }));
    const seen: boolean[] = [];
    let reviewed = false;
    for (let k = 0; k < 80; k++) {
      await page.clock.runFor(100);
      const s = await state(page);
      seen.push(!!(s.xiangqi as { revealed: { on: boolean } }).revealed.on);
      if (s.review) reviewed = true;
    }
    expect(reviewed).toBe(true);
    // 从下完那一刻到进了复盘：一直是翻开的（以前进复盘那一下变回扣着）
    expect(seen.every(Boolean)).toBe(true);
    expect((await xq(page)).revealed.plays).toBe(1);
    // 停在最后一步：「全部翻开」没东西可翻
    expect(await page.evaluate(() => (document.querySelector("#rv-reveal") as never as { disabled: boolean }).disabled)).toBe(true);
    // 往前一步：照那时的样子扣着，不播翻开
    await page.click("#act1");
    await page.clock.runFor(100);
    expect((await xq(page)).revealed).toEqual({ on: false, plays: 1 });
    await page.close();
  }, 40_000);
});
