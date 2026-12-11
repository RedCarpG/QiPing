// 画面的电影感（web/cine-look.js、css/cine-look.css）在真页面里：暗角、叶影两层在桌面、棋盘之上、字之下，读屏不念、点得穿；
// 按假时钟的时辰挂 data-band、跨过分界换；光影关着、动效「正常」时灯火明暗、白天叶影在动，「少」「关」、系统减少动态效果没有；
// 60 秒没操作、页面藏起来就停（web/ambient-idle.js），一动又接着。
// 要无头 Chromium（Playwright）：装了才跑，没装整组跳过。时间用 Playwright 的假时钟（pauseClock）。
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pauseClock, NO_LIGHT, serveWeb, pw, type Browser, type Page } from "./dom-setup.js";
import { IDLE_MS } from "../web/ambient-idle.js";

declare const window: any;
declare const document: any;
declare const getComputedStyle: any;

const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal" };

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("画面的电影感（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    browser = await pw!.chromium.launch();
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  async function open(at: string, prefs: Record<string, unknown> = {}, o: { reduced?: boolean; theme?: string } = {}) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 780 }, reducedMotion: o.reduced ? "reduce" : "no-preference" });
    await pauseClock(page, new Date(at));
    await page.goto(`${base}${o.theme ? `?theme=${o.theme}` : ""}`);
    await page.waitForFunction(() => !!window.__deliver);
    await page.evaluate((p: unknown) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), { ...PREFS, ...prefs });
    await page.evaluate(() => window.__boardGamesSetup([112, 113], { you: "black" }));
    await page.evaluate(() => window.__deliver({ type: "her", id: "l1", kind: "opening", text: "认真下哦。", via: "line", done: true, turn: 0 }));
    await page.clock.runFor(800);
    return page;
  }
  const state = (page: Page) =>
    page.evaluate(() => {
      const card = document.getElementById("card");
      const run = (k: string) => {
        const e = document.querySelector(`.look-${k}`);
        const a = e.getAnimations()[0];
        return a ? (a.playState as string) : "none";
      };
      return {
        band: card.dataset.band as string,
        lit: card.dataset.lit as string,
        still: card.hasAttribute("data-still") as boolean,
        vig: run("vig"),
        leaf: run("leaf"),
        leafShown: getComputedStyle(document.querySelector(".look-leaf")).display !== "none",
      };
    });

  it("两层在 #stage 后面、字底下：读屏不念、点得穿，她那一句、纸签、对话、上沿都压在上面；棋盘点得到", { timeout: 30_000 }, async () => {
    const page = await open("2026-12-08T10:30:00");
    const r = await page.evaluate(() => {
      const looks = [...document.querySelectorAll(".look")];
      const z = (id: string) => Number(getComputedStyle(document.getElementById(id)).zIndex) || 0;
      const board = document.getElementById("board").getBoundingClientRect();
      const hit = document.elementFromPoint(board.left + board.width / 2, board.top + board.height / 2);
      return {
        n: looks.length,
        parent: looks.every((e: any) => e.parentElement.id === "wrap"),
        afterStage: looks[0].previousElementSibling.id,
        hidden: looks.every((e: any) => e.getAttribute("aria-hidden") === "true"),
        pe: looks.every((e: any) => getComputedStyle(e).pointerEvents === "none"),
        lookZ: Math.max(...looks.map((e: any) => Number(getComputedStyle(e).zIndex))),
        textZ: Math.min(z("herline"), z("slips"), z("chat"), z("bar")),
        hit: hit?.id ?? hit?.className,
      };
    });
    expect(r).toMatchObject({ n: 2, parent: true, afterStage: "stage", hidden: true, pe: true, lookZ: 1 });
    expect(r.textZ).toBeGreaterThan(r.lookZ);
    expect(r.hit).toBe("board");
    await page.close();
  });

  it("时辰：10:30 白天、17:00 傍晚、21:30 夜里；跨过分界自己换（不轮询）；光影关着 data-lit 是 off", { timeout: 30_000 }, async () => {
    const day = await open("2026-12-08T15:59:00");
    expect(await state(day)).toMatchObject({ band: "day", lit: "off" });
    // 跳过去（不一帧帧跑中间的热气、定时器）：到分界那一刻排着的那一个照样叫
    await day.clock.fastForward(2 * 60_000);
    await day.clock.runFor(100);
    expect((await state(day)).band).toBe("dusk");
    await day.clock.fastForward(2 * 3_600_000);
    await day.clock.runFor(100);
    expect((await state(day)).band).toBe("night");
    await day.close();
    const night = await open("2026-12-08T21:30:00");
    expect((await state(night)).band).toBe("night");
    await night.close();
  });

  it("光影关、动效「正常」：灯火明暗在动，白天叶影在动；夜里没有叶影", { timeout: 30_000 }, async () => {
    const day = await open("2026-12-08T10:30:00");
    expect(await state(day)).toMatchObject({ still: false, vig: "running", leaf: "running", leafShown: true });
    await day.close();
    const night = await open("2026-12-08T21:30:00");
    expect(await state(night)).toMatchObject({ vig: "running", leafShown: false });
    await night.close();
  });

  it("「少」「关」、系统减少动态效果：暗角还在，什么都不动、没有叶影", { timeout: 40_000 }, async () => {
    for (const [prefs, reduced] of [[{ motion: "less" }, false], [{ motion: "off" }, false], [{}, true]] as const) {
      const page = await open("2026-12-08T10:30:00", prefs, { reduced });
      expect(await state(page)).toMatchObject({ vig: "none", leaf: "none", leafShown: false });
      expect(await page.evaluate(() => document.querySelectorAll(".look").length)).toBe(2);
      await page.close();
    }
  });

  it("60 秒没操作就停在那一帧；动一下鼠标接着动；页面藏起来也停", { timeout: 30_000 }, async () => {
    const page = await open("2026-12-08T10:30:00");
    await page.mouse.move(600, 400);
    await page.clock.runFor(IDLE_MS - 1000);
    expect(await state(page)).toMatchObject({ still: false, vig: "running" });
    await page.clock.runFor(2000);
    expect(await state(page)).toMatchObject({ still: true, vig: "paused", leaf: "paused" });
    await page.mouse.move(610, 410);
    expect(await state(page)).toMatchObject({ still: false, vig: "running" });
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(await state(page)).toMatchObject({ still: true, vig: "paused" });
    await page.close();
  });
});
