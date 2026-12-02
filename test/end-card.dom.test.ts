// 题跋笺、落款在真页面上走一遍：一盘下完的题跋笺、落款（什么时候出、写什么、
// 两个链接、开新局收起）；象棋将军时棋盘正中的大「将」（力到那一下画在大字层上、播完清掉、动效关不出）。纯逻辑在 end-card.test.ts。
// 要无头 Chromium（Playwright）：装了才跑，没装（比如 CI）整组跳过。时间一律用 Playwright 的假时钟。
import type { Server } from "node:http";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, NO_LIGHT, serveWeb, pw, type Page, type Browser } from "./dom-setup.js";

type Msg = Record<string, unknown>;
// page.evaluate 里的函数在页面里跑；这里的 tsconfig 不带 DOM 的类型，页面里的东西都当 any
/* eslint-disable @typescript-eslint/no-explicit-any */
declare const window: any;
declare const document: any;

const web = join(__dirname, "..", "web");
const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "adaptive", adaptOffered: false, adaptSeen: true, game: "gomoku", goSize: 9, goHandicap: 0, talkLevel: "normal", seenNew: [] as string[] };
const BANK = JSON.parse(readFileSync(join(web, "puzzles", "gomoku-win.json"), "utf8")) as Msg[];
const WIDE = { width: 1200, height: 780 };
const NARROW = { width: 380, height: 560 };
const CAN = (ids: string[], debug = false) => ({ type: "access", access: { debug, as: null, stage: 2, real: 2, stageName: "棋友", can: Object.fromEntries(ids.map((id) => [id, true])) } });
const C15 = "ABCDEFGHIJKLMNO";
const at = (n: string) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
const XQ = ["h2e2", "h9g7", "h0g2", "i9h9"].map((t) => (t.charCodeAt(0) - 97 + Number(t[1]) * 9) | ((t.charCodeAt(2) - 97 + Number(t[3]) * 9) << 7));

const mv = (t: string) => (t.charCodeAt(0) - 97 + Number(t[1]) * 9) | ((t.charCodeAt(2) - 97 + Number(t[3]) * 9) << 7);
const sq = (t: string) => t.charCodeAt(0) - 97 + Number(t[1]) * 9;
// 车将军（shoot-e5 的 che）：走到「下一步车就将」，最后一步 a2e2
const CHE = "d0e1 a6a5 e3e4 e6e5 e4e5 i6i5 e5d5 a5a4 b2b1 i5i4 a0a2 a9a8".split(" ").map(mv);
const FIVE = ["H8", "A1", "H9", "A3", "H10", "A5", "H11", "A7"].map(at);

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("一盘下完的收尾、将军的大「将」（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    browser = (await launchBrowser(pw!.chromium)).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  async function open(prefs: Msg = {}) {
    const page = await browser.newPage({ viewport: WIDE });
    await pauseClock(page, new Date("2026-11-22T12:30:01"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await deliver(page, [{ type: "prefs", prefs: { ...PREFS, level: "normal", adaptOffered: true, ...prefs }, talkLevel: "normal" }]);
    await page.evaluate(() => document.fonts.ready);
    return page;
  }
  const deliver = (page: Page, ms: Msg[]) => page.evaluate((list) => list.forEach((m: Msg) => window.__deliver(m)), ms);
  const text = (page: Page, sel: string) => page.evaluate((s) => document.querySelector(s)?.textContent ?? null, sel);
  const shown = (page: Page, sel: string) => page.evaluate((s) => !document.querySelector(s).hidden, sel);
  /** 大字层上画了多少（不透明的像素数，抽样）。 */
  const inked = (page: Page) =>
    page.evaluate(() => {
      const c = document.getElementById("big");
      const g = c.getContext("2d");
      const d = g.getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let k = 3; k < d.length; k += 64) if (d[k] > 40) n++;
      return n;
    });

  it("第 1 条：五子棋连五——大字和印播完以后才出题跋笺、落款；开新局收起", async () => {
    const page = await open();
    await page.evaluate((m) => (window.__boardGamesSetup(m, { you: "black" }), window.__boardGamesHush()), FIVE);
    await deliver(page, [{ type: "record-id", id: "20261122-123000-abcd" }]);
    await page.clock.runFor(600);
    await page.evaluate((c) => (window.__boardGamesTry(c), window.__boardGamesHush()), at("H12"));
    await page.clock.runFor(300);
    // 大字还在播：先不出
    expect(await shown(page, "#endcard")).toBe(false);
    expect(await shown(page, "#colophon")).toBe(false);
    await page.clock.runFor(8000);
    expect(await shown(page, "#endcard")).toBe(true);
    expect(await text(page, "#endcard .endcard-head")).toBe("第 9 手 · 连五");
    expect(await text(page, "#endcard .endcard-facts")).toBe("9 手 · 对弈 · 认真");
    // 「本局」那张笺开着（下完自动拉开复盘）时它盖住棋盘右沿：印挪到棋盘左边、不被盖住；
    // 落款放得下才跟着，放不下这会儿先不出。收起笺，印回到右边、落款出来
    if ((await page.getAttribute("#chat-toggle", "aria-expanded")) === "true") {
      const left = await page.evaluate(() => document.getElementById("seal").getBoundingClientRect().right <= document.getElementById("stage").getBoundingClientRect().left);
      expect(left).toBe(true);
      await page.click("#chat-toggle");
      await page.clock.runFor(1000);
    }
    expect(await shown(page, "#colophon")).toBe(true);
    expect(await text(page, "#colophon")).toBe("十一月廿二午时 · 执黑九手胜");
    // 落款在印的下面
    const pos = await page.evaluate(() => {
      const s = document.getElementById("seal").getBoundingClientRect();
      const c = document.getElementById("colophon").getBoundingClientRect();
      return { below: c.top >= s.bottom - 4, centered: Math.abs(c.left + c.width / 2 - (s.left + s.width / 2)) < 8 };
    });
    expect(pos).toEqual({ below: true, centered: true });
    // 题跋笺在右边「本局」复盘那一页的头上（下完了自动拉开复盘），不在左边对话里
    if ((await page.getAttribute("#ledger-toggle", "aria-expanded")) !== "true") await page.click("#ledger-toggle");
    await page.clock.runFor(300);
    expect(await page.evaluate(() => document.getElementById("endcard").closest("#ledger-body") !== null && !document.getElementById("chat-body").contains(document.getElementById("endcard")))).toBe(true);
    // 复盘着：不再挂「复盘」，只有收进棋谱本。点了发 album-add，插件回了以后写「收进棋谱本了」
    expect(await text(page, "#endcard .endcard-links")).toBe("收进棋谱本");
    await page.click("#endcard .endcard-links button");
    expect(await page.evaluate(() => (window.__sent as Msg[]).filter((m) => m.type === "album-add").at(-1))).toEqual({ type: "album-add", recordId: "20261122-123000-abcd" });
    await deliver(page, [{ type: "album-added", recordId: "20261122-123000-abcd", id: "p1" }]);
    expect(await text(page, "#endcard .endcard-links")).toBe("收进棋谱本了");
    // 开新局：收起
    await page.evaluate((m) => window.__boardGamesSetup(m, { you: "black" }), ["H8"].map(at));
    expect(await shown(page, "#endcard")).toBe(false);
    expect(await shown(page, "#colophon")).toBe(false);
    await page.close();
  }, 60_000);

  it("第 2 条：象棋你车将她——力到将上那一下大字层上一个大「将」，播完清掉；动效关不出", async () => {
    for (const motion of ["normal", "off"]) {
      const page = await open({ game: "xiangqi", motion });
      await page.evaluate((m) => (window.__boardGamesSetup(m, { game: "xiangqi" }), window.__boardGamesHush()), CHE);
      await page.clock.runFor(1200);
      await page.evaluate(() => (window.__boardGamesHush(), window.__boardGamesFeel.finish()));
      await page.clock.runFor(200);
      expect(await inked(page)).toBe(0);
      await page.evaluate(([a, b]) => (window.__boardGamesXqTry(a, b), window.__boardGamesHush()), [sq("a2"), sq("e2")]);
      await page.clock.runFor(720);
      if (motion === "normal") expect(await inked(page)).toBeGreaterThan(20);
      else expect(await inked(page)).toBe(0);
      await page.clock.runFor(1500);
      expect(await inked(page)).toBe(0);
      await page.close();
    }
  }, 60_000);
});
