// 暂停：主线叫停（全屏、打游戏模式）时那块写清为什么、
// 「接着下」本地解除（主线再叫停就再停）；S 键手动停，主线 resume 不解你手动的；Esc 菜单开着棋就停着（不出那一块、声音照响），收起接着下。
// 要无头 Chromium（Playwright）：装了才跑，没装（比如 CI）整组跳过。时间一律用 Playwright 的假时钟。
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, NO_LIGHT, serveWeb, pw, type Page, type Browser } from "./dom-setup.js";

type Msg = Record<string, unknown>;
// page.evaluate 里的函数在页面里跑；这里的 tsconfig 不带 DOM 的类型，只给这两个名字
declare const window: unknown;
declare const document: { getElementById(id: string): { hasAttribute(a: string): boolean; className: string } | null; querySelector(s: string): { getAttribute(a: string): string | null } | null };

// 五子棋她先（执子 second）：开局轮到她，暂停着她不该落子
const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "adaptive", adaptOffered: false, adaptSeen: true, game: "gomoku", goSize: 9, goHandicap: 0, goGiver: "her", xqSide: "red", xqHandicap: "none", xqGiver: "her", sides: { gomoku: "second", go: "first", xiangqi: "first" } };

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("暂停（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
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

  it("手动暂停：S 停、S 接着下；主线 resume 不解你手动的", async () => {
    const page = await open();
    await page.focus("#board");
    await page.keyboard.press("s");
    const s = await st(page);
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
    await page.close();
  }, 40_000);

  it("Esc 菜单开着棋就停着：她不落子、不出「暂停了」那一块、上沿也不写、声音层不停；菜单里没有「暂停」；「续弈」收起就接着下", async () => {
    const page = await open();
    await page.keyboard.press("Escape");
    expect(await page.isVisible("#menu")).toBe(true);
    expect(await page.$('#menu [data-go="pause"]')).toBeNull();
    await page.clock.runFor(8000);
    const s = await st(page);
    expect(s).toMatchObject({ moves: 0, shown: false });
    expect(s.status).not.toBe("暂停了");
    expect(await page.evaluate(() => (window as never as { __boardGamesSound: { state(): { paused: boolean } } }).__boardGamesSound.state().paused)).toBe(false);
    // 点进菜单里的页（设置）也停着
    await page.click('#menu [data-go="settings"]');
    await page.clock.runFor(4000);
    expect((await st(page)).moves).toBe(0);
    // 收起：接着下
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    expect(await page.isVisible("#menu")).toBe(false);
    expect(await herMoved(page)).toBe(1);
    // 再开菜单，点「续弈」
    await page.clock.runFor(2000);
    await page.keyboard.press("Escape");
    await page.click('#menu [data-go="back"]');
    expect(await page.isVisible("#menu")).toBe(false);
    expect((await st(page)).shown).toBe(false);
    await page.close();
  }, 40_000);

  it("你按的暂停：开菜单再收起还停着，出「暂停了」那一块", async () => {
    const page = await open();
    await page.focus("#board");
    await page.keyboard.press("s");
    await page.keyboard.press("Escape");
    expect(await page.isVisible("#menu")).toBe(true);
    await page.keyboard.press("Escape");
    expect(await page.isVisible("#menu")).toBe(false);
    await page.clock.runFor(4000);
    expect(await st(page)).toMatchObject({ shown: true, why: "you", moves: 0 });
    await page.close();
  }, 40_000);

  it("没在下的时候（新局页）S 不停", async () => {
    const page = await browser.newPage({ viewport: { width: 760, height: 520 } });
    await pauseClock(page, new Date("2026-11-17T12:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!(window as unknown as { __deliver?: unknown }).__deliver);
    await page.evaluate((p) => (window as never as { __deliver(m: Msg): void }).__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), PREFS);
    await page.keyboard.press("s");
    expect((await st(page)).shown).toBe(false);
    await page.close();
  }, 30_000);
  it("暂停过再接着下以后，换到围棋、象棋开新局：照常开始、她照常落子（不停在「暂停了」）", async () => {
    // 五子棋下着时停一下再接着下：全部停下、只接着下棋盘上那一个，围棋、象棋那两局自己的 paused 还留着
    const page = await open();
    await host(page, true);
    await host(page, false);
    // 围棋、象棋都让她先（开局轮到她，暂停着她就不落子）
    await page.evaluate((p) => (window as never as { __deliver(m: Msg): void }).__deliver({ type: "prefs", prefs: { ...(p as object), sides: { gomoku: "second", go: "second", xiangqi: "second" } }, talkLevel: "normal" }), PREFS);
    for (const k of ["go", "xiangqi"] as const) {
      // 换棋（左上「围」「象」）：五子棋那一局封起来，这一种棋还没下，出新局笺
      await page.click(`#k-${k}`);
      await page.clock.runFor(300);
      await page.click("#sheet-go");
      let g = null as null | { moves: number };
      for (let n = 0; n < 100; n++) {
        await page.clock.runFor(100);
        g = await page.evaluate((kk) => (window as never as { __boardGames(): Record<string, { moves: number } | null> }).__boardGames()[kk], k);
        if (g && g.moves >= 1) break;
      }
      expect((await st(page)).status, k).not.toBe("暂停了");
      expect(g?.moves, k).toBeGreaterThanOrEqual(1);
    }
    await page.close();
  }, 60_000);
});
