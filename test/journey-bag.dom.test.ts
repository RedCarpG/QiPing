// 游历五子棋的棋袋在真页面上走一遍：盘左边摆着手上的三颗子、点一颗（或按 1、2、3）这一手就下它、下完从袋里补、「换一手」；
// 不是棋袋的一趟没有这一排。覆盖 web/journey/bag-tray.js、web/journey-view.js、web/css/journey.css 里棋袋那一块。规则本身在 journey-bag.test.ts。
// 要无头 Chromium（Playwright）：装了才跑，没装（比如 CI）整组跳过。时间用 Playwright 的假时钟。光影关着。
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as J from "../src/journey.js";
import { cardsOf } from "../web/journey/cards.js";
import { type LevelSpec, type Run } from "../web/journey/run.js";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, NO_LIGHT, serveWeb, pw, type Page, type Browser } from "./dom-setup.js";

type Msg = Record<string, unknown>;
/* eslint-disable @typescript-eslint/no-explicit-any */
declare const window: any;
declare const document: any;

const WIDE = { width: 1200, height: 780 };
const STAGE = 2;
const O = { at: 0, stage: STAGE, seed: () => 11 };

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("游历五子棋的棋袋（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    browser = (await launchBrowser(pw!.chromium, { lit: false })).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  const deliver = (page: Page, ms: Msg[]) => page.evaluate((list) => list.forEach((m: Msg) => window.__deliver(m)), ms);
  /** 一趟走到第 2 层的一盘里（spec 带不带袋子由调用的定）。 */
  function inGame(spec: LevelSpec, more: Partial<Run> = {}) {
    const d = J.emptyJourney();
    d.stats = { ...d.stats, walked: 3, cleared: 1 };
    d.unlocked = cardsOf("gomoku").map((c) => c.id).filter((id) => id !== "grudge");
    J.handle(d, { type: "journey-start", serious: 0 }, O);
    J.handle(d, { type: "journey-pick", id: null, drop: null }, O);
    const to = d.active!.map.layers[1][0].id;
    d.active = { ...d.active!, ...more, phase: "level", at: to, path: ["0-0", to], level: { node: to, attempt: 1, spec, log: [], puzzle: null, ms: 0 } };
    return d;
  }
  async function openLevel(d: J.JourneyData) {
    const page = await browser.newPage({ viewport: WIDE });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await pauseClock(page, new Date("2026-11-24T12:00:01"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    const prefs = { ...NO_LIGHT, collapsed: false, tab: "primer", mode: "journey", level: "adaptive", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", primerSeen: { xiangqi: true, go: true } };
    const view = { type: "journey", game: "gomoku", view: { ...J.journeyView(d, STAGE, J.GOMOKU_KIT), last: null } };
    await deliver(page, [{ type: "prefs", prefs, talkLevel: "normal" }, view]);
    await page.evaluate(() => window.__boardGamesPrimer.journey("gomoku"));
    await page.clock.runFor(300);
    // 页面进「游历」时会再要一份：照插件那样再推一次，这一关才摆上
    await deliver(page, [view]);
    await page.clock.runFor(3000);
    return page;
  }
  /** 棋袋那一排现在的样子（没有回 null）。 */
  const tray = (page: Page) =>
    page.evaluate(() => {
      const box = document.querySelector(".jr-bag");
      if (!box || box.hidden) return null;
      const r = box.getBoundingClientRect();
      const b = document.getElementById("board").getBoundingClientRect();
      const swap = box.querySelector(".jr-bag-swap");
      return {
        stones: [...box.querySelectorAll(".jr-bag-stone")].map((s: any) => ({ name: s.querySelector(".jr-bag-name").textContent, on: s.classList.contains("on"), pressed: s.getAttribute("aria-pressed"), label: s.getAttribute("aria-label"), off: s.disabled, h: s.getBoundingClientRect().height })),
        left: box.querySelector(".jr-bag-left").textContent,
        swap: swap.textContent,
        swapOff: swap.disabled,
        inWindow: r.left >= 0 && r.top >= 0 && r.bottom <= window.innerHeight,
        clearOfBoard: r.right <= b.left + 1,
      };
    });
  const BAG = [...Array(10).fill("twin"), ...Array(10).fill("break")];
  const GAME: LevelSpec = { type: "game", you: 1, limit: 20, setup: [], engine: { rung: "G2" }, bag: BAG };

  it("轮到你时默认挑素子，带本事的子要自己挑", { timeout: 60_000 }, async () => {
    for (const seed of [11, 12, 13]) {
      const d = inGame({ ...GAME, bag: [...Array(10).fill("twin"), ...Array(10).fill("plain")] });
      d.active!.seed = seed;
      const page = await openLevel(d);
      const v = (await tray(page))!;
      const plain = v.stones.filter((s) => s.name === "素子");
      if (plain.length) expect(v.stones.find((s) => s.on)!.name).toBe("素子");
      await page.close();
    }
  });

  it("手上三颗摆在盘左边（不压棋盘、不出窗口），上沿写还有几颗；按 2 挑第二颗；换一手少一次；下一手从袋里补一颗", { timeout: 120_000 }, async () => {
    const page = await openLevel(inGame(GAME));
    let v = (await tray(page))!;
    expect(v.stones.length).toBe(3);
    for (const s of v.stones) {
      expect(["对子", "破子"]).toContain(s.name);
      expect(s.label).toMatch(/^(对子|破子)：/);
      expect(s.off).toBe(false);
      expect(s.h).toBeGreaterThanOrEqual(32);
    }
    expect(v.stones.map((s) => s.on)).toEqual([true, false, false]);
    expect([v.left, v.swap, v.swapOff]).toEqual(["袋里还有 17 颗", "换一手（2）", false]);
    expect([v.inWindow, v.clearOfBoard]).toEqual([true, true]);
    expect(await page.evaluate(() => document.body.innerText)).toContain("还有 20 颗子");

    await page.focus("#board");
    await page.keyboard.press("2");
    await page.clock.runFor(100);
    v = (await tray(page))!;
    expect(v.stones.map((s) => s.pressed)).toEqual(["false", "true", "false"]);

    await page.evaluate(() => document.querySelector(".jr-bag-swap").click());
    await page.clock.runFor(100);
    v = (await tray(page))!;
    expect([v.swap, v.left, v.stones.length]).toEqual(["换一手（1）", "袋里还有 17 颗", 3]);
    expect(v.stones.map((s) => s.on)).toEqual([true, false, false]);

    // 下一手（方向键挪到天元右边、回车）：破子旁边没有她的子就只是一颗子；对子还要再跟一颗
    const first = v.stones[0].name;
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");
    await page.clock.runFor(200);
    if (first === "对子") {
      // 跟的那一颗不从手上出：这时手上的子点不了
      expect((await tray(page))!.stones.every((s) => s.off)).toBe(true);
      for (const k of ["ArrowDown", "ArrowDown", "ArrowRight", "Enter"]) await page.keyboard.press(k);
    }
    await page.clock.runFor(8000);
    v = (await tray(page))!;
    expect(v.left).toBe("袋里还有 16 颗");
    expect(v.stones.length).toBe(3);
    expect(await page.evaluate(() => document.body.innerText)).toContain("还有 19 颗子");
    await page.close();
  });

  it("焦点不在棋盘上时键照样管用：刚进一关、点过一颗子以后，1、2、3 和 X 都认", { timeout: 90_000 }, async () => {
    const page = await openLevel(inGame(GAME));
    const on = async () => (await tray(page))!.stones.findIndex((s) => s.on);
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
    await page.keyboard.press("3");
    await page.clock.runFor(100);
    expect(await on()).toBe(2);
    await page.click('.jr-bag-stone[data-k="0"]');
    await page.clock.runFor(100);
    expect(await on()).toBe(0);
    await page.keyboard.press("2");
    await page.clock.runFor(100);
    expect(await on()).toBe(1);
    await page.keyboard.press("x");
    await page.clock.runFor(100);
    expect((await tray(page))!.swap).toBe("换一手（1）");
    await page.close();
  });

  it("不是棋袋的一盘（旧的一趟）没有这一排，上沿还是数手", { timeout: 90_000 }, async () => {
    const page = await openLevel(inGame({ type: "game", you: 1, limit: 20, setup: [], engine: { rung: "G2" } }, { v: 2, bag: undefined }));
    expect(await tray(page)).toBeNull();
    expect(await page.evaluate(() => document.body.innerText)).toContain("还有 20 手");
    await page.close();
  });
});
