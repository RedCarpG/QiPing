// 入场（web/entrance.js、index.html 的 #boot）在页面上：地址带 ?entrance 时（页面测试是自动化的浏览器，不带就不停）
// 偏好到了停着等你挑：底下只露棋盘和摆件（新局笺这些界面藏着），签能点、整页接住点击、焦点在上回那种的签上；回车进上回那种、点别的签换过去，挑了淡掉、偏好里记下今天；
// 聊天里叫的开局不等；加载中签是灰的、点得穿。不带 ?entrance 的照旧（boot.dom.test.ts）。
// 要无头 Chromium（Playwright）：装了才跑，没装（比如 CI）整组跳过。时间用 Playwright 的假时钟。光影关着。
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, NO_LIGHT, serveWeb, pw, type Browser } from "./dom-setup.js";

declare const window: any;
declare const document: any;
type Page = any;

const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "adaptive", adaptOffered: false, adaptSeen: true, game: "gomoku" };

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("入场（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    browser = (await launchBrowser(pw!.chromium, { lit: false })).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  async function open(reduce = true) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 780 } });
    await page.emulateMedia({ reducedMotion: reduce ? "reduce" : "no-preference" });
    await pauseClock(page, new Date("2026-12-18T21:00:01"));
    await page.goto(base + "?entrance");
    await page.waitForFunction(() => !!window.__deliver);
    return page;
  }
  const deliver = (page: Page, prefs: object = PREFS) => page.evaluate((p: unknown) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), prefs);
  const look = (page: Page) =>
    page.evaluate(() => {
      const el = document.getElementById("boot");
      const picks = [...el.querySelectorAll(".boot-pick")];
      return {
        hidden: el.hidden,
        wait: el.classList.contains("wait"),
        pe: window.getComputedStyle(el).pointerEvents,
        line: el.querySelector(".boot-line").textContent,
        disabled: picks.map((b: any) => b.disabled),
        last: picks.filter((b: any) => b.classList.contains("last")).map((b: any) => b.dataset.pick),
        focus: document.activeElement?.dataset?.pick ?? null,
        entering: document.documentElement.classList.contains("entering"),
        ui: window.getComputedStyle(document.getElementById("sheet")).opacity,
        board: window.getComputedStyle(document.getElementById("stage")).opacity,
      };
    });
  const savedDay = (page: Page) =>
    page.evaluate(() => window.__sent.filter((m: any) => m.type === "prefs" && m.prefs.entranceDay).map((m: any) => m.prefs.entranceDay).at(-1) ?? null);

  it("用鼠标挑：焦点自动到「开始」上，不画焦点框；用键盘挑的照画", { timeout: 30_000 }, async () => {
    for (const by of ["mouse", "keys"]) {
      const page = await open();
      await deliver(page);
      if (by === "mouse") await page.click('.boot-pick[data-pick="gomoku"]');
      else await page.keyboard.press("Enter");
      const at = await page.evaluate(() => [document.activeElement.id, document.activeElement.matches(":focus-visible")]);
      expect(at).toEqual(["sheet-go", by === "keys"]);
      await page.close();
    }
  });

  it("加载中：她那一句已经写上，签是灰的，点得穿", { timeout: 30_000 }, async () => {
    const page = await open();
    const b = await look(page);
    expect(b).toMatchObject({ hidden: false, wait: false, pe: "none", disabled: [true, true, true] });
    expect(b.line.length).toBeGreaterThan(0);
    await page.close();
  });

  it("偏好到了停着等你挑；回车进上回那种，淡掉、记下今天", { timeout: 30_000 }, async () => {
    const page = await open();
    await deliver(page, { ...PREFS, game: "go" });
    let b = await look(page);
    expect(b).toMatchObject({ hidden: false, wait: true, pe: "auto", disabled: [false, false, false], last: ["go"], focus: "go", entering: true, ui: "0", board: "1" });
    await page.keyboard.press("Enter");
    b = await look(page);
    expect(b).toMatchObject({ hidden: true, entering: false, ui: "1" });
    expect(await savedDay(page)).toBe("2026-12-18");
    expect(await page.evaluate(() => window.__boardGames().kind)).toBe("go");
    await page.close();
  });

  it("点了别的签：换到那种棋", { timeout: 30_000 }, async () => {
    const page = await open();
    await deliver(page);
    await page.click('#boot .boot-pick[data-pick="xiangqi"]');
    expect((await look(page)).hidden).toBe(true);
    await page.waitForFunction(() => window.__boardGames().kind === "xiangqi", null, { timeout: 10_000 });
    expect(await savedDay(page)).toBe("2026-12-18");
    await page.close();
  });

  it("指着一枚签停一会儿：左边换成那种棋，回车进的就是它", { timeout: 30_000 }, async () => {
    const page = await open();
    await deliver(page);
    await page.hover('#boot .boot-pick[data-pick="go"]');
    await page.clock.runFor(100);
    expect(await page.evaluate(() => window.__boardGames().kind)).toBe("gomoku");
    await page.clock.runFor(200);
    expect(await page.evaluate(() => window.__boardGames().kind)).toBe("go");
    expect(await look(page)).toMatchObject({ wait: true, entering: true, last: ["go"], focus: "go" });
    await page.keyboard.press("Enter");
    expect(await look(page)).toMatchObject({ hidden: true, entering: false });
    expect(await page.evaluate(() => window.__boardGames().kind)).toBe("go");
    await page.close();
  });

  it("动效照常：挑了先往右淡出去（.gone .out），淡完藏起来，棋桌这时才滑回原位", { timeout: 30_000 }, async () => {
    const page = await open(false);
    await deliver(page, { ...PREFS, motion: "normal" });
    await page.click('#boot .boot-pick[data-pick="gomoku"]');
    expect(await page.evaluate(() => [...document.getElementById("boot").classList].filter((c: string) => c === "gone" || c === "out"))).toEqual(["out", "gone"]);
    expect((await look(page)).entering).toBe(true);
    await page.waitForFunction(() => document.getElementById("boot").hidden, null, { timeout: 5_000 });
    expect((await look(page)).entering).toBe(false);
    await page.close();
  });

  it("聊天里叫的开局：不等，直接收走，不记今天", { timeout: 30_000 }, async () => {
    const page = await open();
    await deliver(page);
    expect((await look(page)).wait).toBe(true);
    await page.evaluate(() => window.__deliver({ type: "start", by: "chat" }));
    expect((await look(page)).hidden).toBe(true);
    expect(await savedDay(page)).toBe(null);
    await page.close();
  });
  it("季节的影子挂上；鼠标一动几层跟着挪，动效关着不挪", { timeout: 30_000 }, async () => {
    const page = await open(false);
    await deliver(page, { ...PREFS, motion: "normal" });
    const px = () => page.evaluate(() => Number(document.getElementById("boot").style.getPropertyValue("--px") || 0));
    expect(await page.evaluate(() => [document.getElementById("boot").dataset.season, document.getElementById("boot").dataset.orchid])).toEqual(["plum", "1"]);
    await page.mouse.move(1199, 390);
    await page.clock.runFor(3_000);
    expect(await px()).toBeCloseTo(1, 1);
    expect(await page.evaluate(() => window.getComputedStyle(document.querySelector("#boot .boot-side")).translate)).toMatch(/^-2\d(\.\d+)?px/);
    await page.close();
    const still = await open(true);
    await deliver(still);
    await still.mouse.move(1199, 390);
    await still.clock.runFor(3_000);
    expect(await still.evaluate(() => document.getElementById("boot").style.getPropertyValue("--px"))).toBe("");
    await still.close();
  });
});
