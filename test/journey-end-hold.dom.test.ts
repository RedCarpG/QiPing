// 游历一关下完：插件马上推来下一步（拿卡、这一关没过、这一趟完了），页面先不换——盘上留着这一关的终局、上沿写过了 / 没过，
// 第三个纸签（过了是「下一关」，没过还能重来是「接着走」，这一趟到头是「看这一趟」）或回车才换过去；盘上起终局大字，印写「过关」「未过」。web/journey-view.js 的 holds / goOn（象棋、围棋那两页同一套）。
// 要无头 Chromium（Playwright）：装了才跑，没装（比如 CI）整组跳过。时间用 Playwright 的假时钟。光影关着。
import type { Server } from "node:http";
import { createRequire } from "node:module";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as J from "../src/journey.js";
import { cardsOf } from "../web/journey/cards.js";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, NO_LIGHT, serveWeb, pw, type Page, type Browser } from "./dom-setup.js";

type Msg = Record<string, unknown>;
/* eslint-disable @typescript-eslint/no-explicit-any */
declare const window: any;
declare const document: any;

const STAGE = 2;
const O = { at: 0, stage: STAGE, seed: () => 11 };
const GOMOKU = cardsOf("gomoku");

const BANKW = JSON.parse(createRequire(import.meta.url)("node:fs").readFileSync(join(__dirname, "..", "web", "puzzles", "gomoku-win.json"), "utf8"));
// w001：你执白，3 手内连五。M7 错（要 4 手，她挡 N6）
const P = BANKW.find((x: any) => x.id === "w001");
const NAMES = "ABCDEFGHIJKLMNO";
const at = (n: string) => (15 - Number(n.slice(1))) * 15 + NAMES.indexOf(n[0]);

/** 一趟走到第 2 层的一道题里（五子棋的卡都解锁了，手上没卡）。 */
function inPuzzle() {
  const d = J.emptyJourney();
  d.stats = { ...d.stats, walked: 3, cleared: 1 };
  d.unlocked = GOMOKU.map((c) => c.id).filter((id) => id !== "grudge");
  J.handle(d, { type: "journey-start", serious: 0 }, O);
  J.handle(d, { type: "journey-pick", id: null, drop: null }, O);
  const to = d.active!.map.layers[1][0].id;
  d.active = { ...d.active!, cards: [], fine: [], phase: "level", at: to, path: ["0-0", to], level: { node: to, attempt: 1, spec: { type: "puzzle", you: 2, candidates: [P] } as any, log: [], puzzle: P.id, ms: 0 } };
  return d;
}

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("游历：一关下完先看终局，点「下一关」「接着走」再换页（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    browser = (await launchBrowser(pw!.chromium, { lit: false })).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  const deliver = (page: Page, ms: Msg[]) => page.evaluate((list) => list.forEach((m: Msg) => window.__deliver(m)), ms);
  const push = (page: Page, d: J.JourneyData) => deliver(page, [{ type: "journey", game: "gomoku", view: { ...J.journeyView(d, STAGE, J.GOMOKU_KIT), last: null } }]);
  const snap = (page: Page) => page.evaluate(() => window.__boardGamesPrimer.snapshot());
  const shown = (page: Page) => page.evaluate(() => ({ board: !document.getElementById("board").hidden, list: !document.getElementById("primer-list").hidden }));
  const finishes = (page: Page) => page.evaluate(() => window.__sent.filter((m: any) => m.type === "journey-finish"));
  const settle = async (page: Page, until: (s: any) => boolean) => {
    for (let k = 0; k < 200 && !until(await snap(page)); k++) await page.clock.runFor(50);
  };
  const pt = async (page: Page, i: number) => {
    const r = (await (await page.$("#board"))!.boundingBox())!;
    const [x, y] = await page.evaluate((c: number) => window.__boardGamesPointOf(c), i);
    return [r.x + x, r.y + y] as [number, number];
  };

  async function open(d: J.JourneyData) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 780 } });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await pauseClock(page, new Date("2026-11-24T12:00:01"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    const prefs = { ...NO_LIGHT, collapsed: false, tab: "primer", mode: "journey", level: "adaptive", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", primerSeen: { xiangqi: true, go: true } };
    await deliver(page, [{ type: "prefs", prefs, talkLevel: "normal" }]);
    await push(page, d);
    await page.evaluate(() => window.__boardGamesPrimer.journey("gomoku"));
    await page.clock.runFor(300);
    // 进「游历」时页面再要一份（journey-open），照插件那样再推一次，这一关才摆上
    await push(page, d);
    await settle(page, (s) => s.level?.state === "ready");
    return page;
  }

  /** 页面报的 journey-finish 交给插件那一半，再把它推回来的那一份送回页面。 */
  async function answer(page: Page, d: J.JourneyData) {
    const fin = await finishes(page);
    expect(fin).toHaveLength(1);
    expect(J.handle(d, fin[0], O).map((e) => e.kind)).not.toContain("error");
    await push(page, d);
    await page.clock.runFor(100);
  }

  it("做对了：插件回了「拿一张卡」，盘上还是这道题的终局、印是「过关」；点「下一关」才到三选一", { timeout: 60_000 }, async () => {
    const d = inPuzzle();
    const page = await open(d);
    await page.evaluate(() => window.__boardGamesPrimer.test().solve());
    await page.clock.runFor(100);
    await answer(page, d);
    expect(d.active!.phase).toBe("pick");
    const s = await snap(page);
    expect(s).toMatchObject({ phase: "level", held: "pick", level: { state: "over-sent" } });
    expect(await shown(page)).toEqual({ board: true, list: false });
    expect(await page.textContent("#status")).toContain("过了");
    expect(await page.textContent("#act3")).toBe("下一关");
    expect(await page.evaluate(() => document.getElementById("seal").dataset.text)).toBe("过关");
    // 放弃这一关不摆了（插件那边已经不在这一关）
    expect(await page.evaluate(() => !!document.querySelector(".jr-quit"))).toBe(false);
    // 插件这时又推一份（比如她说完话）：照旧留着，换成最新的那一份
    await push(page, d);
    await page.clock.runFor(100);
    expect((await snap(page)).held).toBe("pick");
    await page.click("#act3");
    await page.clock.runFor(100);
    expect(await snap(page)).toMatchObject({ phase: "pick", held: null, level: null });
    expect(await page.evaluate(() => document.getElementById("seal").dataset.text)).toBe("");
    expect(await shown(page)).toEqual({ board: false, list: true });
    await page.close();
  });

  it("错两次没过：插件回了「这一关没过」，没过的小笺留着；回车才到重来那一页", { timeout: 60_000 }, async () => {
    const d = inPuzzle();
    const page = await open(d);
    await page.mouse.click(...(await pt(page, at("M7"))));
    await page.clock.runFor(100);
    // 第一次错的那一下停着：点一下回题面，再错一次
    await page.mouse.click(...(await pt(page, at("A1"))));
    await page.clock.runFor(100);
    await page.mouse.click(...(await pt(page, at("M7"))));
    await page.clock.runFor(100);
    expect((await snap(page)).oops).toMatchObject({ failed: true });
    await answer(page, d);
    expect(d.active!.phase).toBe("failed");
    const s = await snap(page);
    expect(s).toMatchObject({ phase: "level", held: "failed", oops: { failed: true } });
    expect(await shown(page)).toEqual({ board: true, list: false });
    expect(await page.textContent("#status")).toContain("没过");
    expect(await page.textContent("#act3")).toBe("接着走");
    expect(await page.evaluate(() => document.getElementById("seal").dataset.text)).toBe("未过");
    // 终局大字播着时回车只跳过大字（和对局一样）；等它播完
    await page.clock.runFor(3000);
    // 别的键不换页
    await page.keyboard.press("ArrowLeft");
    await page.clock.runFor(100);
    expect((await snap(page)).held).toBe("failed");
    await page.keyboard.press("Enter");
    await page.clock.runFor(100);
    expect(await snap(page)).toMatchObject({ phase: "failed", held: null, level: null });
    expect(await shown(page)).toEqual({ board: false, list: true });
    await page.close();
  });
});
