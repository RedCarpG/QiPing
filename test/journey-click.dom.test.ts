// 游历一关、残局里用鼠标点棋盘下子。
// 以前 click 把 view.cellAt 回的 [x, y] 直接交给 choose（要格子序号），一律回「出界了」——一直是这样，
// 别的页面测试都用键盘或测试钩子下，没走过鼠标这一路。要无头 Chromium（Playwright），没装整组跳过。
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
const NARROW = { width: 380, height: 620 };
const STAGE = 2;

const O = { at: 0, stage: STAGE, seed: () => 11 };
const GOMOKU = cardsOf("gomoku");
/** 一趟（五子棋的卡都解锁了）：刚开（停在出发挑一张）。 */
function fresh() {
  const d = J.emptyJourney();
  d.stats = { ...d.stats, walked: 3, cleared: 1 };
  d.unlocked = GOMOKU.map((c) => c.id).filter((id) => id !== "grudge");
  J.handle(d, { type: "journey-start", serious: 0 }, O);
  return d;
}
/** 上了地图（出发那一次都不要），手上摆几张卡。 */
function onMap(more: Partial<Run> = {}) {
  const d = fresh();
  J.handle(d, { type: "journey-pick", id: null, drop: null }, O);
  d.active = { ...d.active!, ...more };
  return d;
}

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("游历、残局：鼠标点棋盘下子（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    browser = (await launchBrowser(pw!.chromium, { lit: false })).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  const deliver = (page: Page, ms: Msg[]) => page.evaluate((list) => list.forEach((m: Msg) => window.__deliver(m)), ms);
  async function open(d: J.JourneyData, size: { width: number; height: number } = WIDE) {
    const page = await browser.newPage({ viewport: size });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await pauseClock(page, new Date("2026-11-24T12:00:01"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    const prefs = { ...NO_LIGHT, collapsed: false, tab: "primer", mode: "journey", level: "adaptive", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", primerSeen: { xiangqi: true, go: true } };
    await deliver(page, [{ type: "prefs", prefs, talkLevel: "normal" }]);
    await deliver(page, [{ type: "journey", game: "gomoku", view: { ...J.journeyView(d, STAGE, J.GOMOKU_KIT), last: null } }]);
    await page.evaluate(() => window.__boardGamesPrimer.journey("gomoku"));
    await page.clock.runFor(300);
    return page;
  }
  const clickSel = (page: Page, sel: string) => page.evaluate((q) => (document.querySelector(q) as any).click(), sel);

  const GAME: LevelSpec = { type: "game", you: 1, limit: 20, setup: [], engine: { rung: "G2" } };
  /** 一趟走到第 2 层的一盘里，手上摆几张卡。 */
  const inGame = (more: Partial<Run>, level: Record<string, unknown> = {}) => {
    const d = onMap(more);
    const to = d.active!.map.layers[1][0].id;
    d.active = { ...d.active!, phase: "level", at: to, path: ["0-0", to], level: { node: to, attempt: 1, spec: GAME, log: [], puzzle: null, ms: 0, ...level } };
    return d;
  };
  /** 打开页面进到这一关：页面进「游历」时会再要一份（journey-open），照插件那样再推一次，这一关才摆上。 */
  const openLevel = async (d: J.JourneyData, size: { width: number; height: number } = WIDE) => {
    const page = await open(d, size);
    await deliver(page, [{ type: "journey", game: "gomoku", view: { ...J.journeyView(d, STAGE, J.GOMOKU_KIT), last: null } }]);
    await page.clock.runFor(300);
    return page;
  };

  const HAND = ["rocks", "toss", "first", "charge", "double"];
  /** 手牌现在的样子。 */
  const deck = (page: Page) =>
    page.evaluate(() => {
      const one = (sel: string) => {
        const box = document.querySelector(sel);
        if (!box || box.hidden) return null;
        const cards = [...box.querySelectorAll(".jr-hcard")].map((b: any) => {
          const r = b.getBoundingClientRect();
          return { ch: b.querySelector(".jr-hch").textContent, hot: b.classList.contains("hot"), seal: !!b.querySelector(".jr-hpress"), top: Math.round(r.top), bottom: Math.round(r.bottom), left: r.left, right: r.right, label: b.getAttribute("aria-label") };
        });
        return { cards, made: [...box.querySelectorAll(".jr-hmade")].map((e: any) => e.textContent), open: box.classList.contains("open") };
      };
      const big = document.querySelector(".jr-madeseal");
      const her = document.querySelector(".jr-deck.her");
      return {
        mine: one(".jr-deck:not(.her)"),
        hers: one(".jr-deck.her"),
        herBox: her && !her.hidden ? her.getBoundingClientRect().top : null,
        big: big && !big.hidden ? big.textContent : null,
        h: window.innerHeight,
        w: window.innerWidth,
        bar: document.getElementById("bar").getBoundingClientRect().bottom,
      };
    });
  const snap = (page: Page) => page.evaluate(() => window.__boardGamesPrimer.snapshot());
  const setup = (page: Page, names: string[]) => page.evaluate((ms) => window.__boardGamesPrimer.test().setup(ms), names);
  // 你、她轮着下（先机：头两颗都是你的、隔开）；第 10 手落石
  const MOVES = ["H8", "L9", "G9", "I7", "G7", "J6", "K5", "I9", "G8", "J8"];
  const C15 = "ABCDEFGHJKLMNOP";
  const at15 = (n: string) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
  const pt = async (page: any, i: number) => {
    const r = await (await page.$("#board")).boundingBox();
    const [x, y] = await page.evaluate((c: number) => window.__boardGamesPointOf(c), i);
    return [r.x + x, r.y + y] as [number, number];
  };
  const moves = (page: any) => page.evaluate(() => window.__boardGamesPrimer.snapshot().level.moves as string[]);
  const said = (page: any) => page.evaluate(() => window.__boardGamesPrimer.snapshot().say ?? "");

  it("游历一盘：点空点下子、她应；点有子的地方说一声、不动；接着点空点照样能下", { timeout: 60_000 }, async () => {
    const page: any = await openLevel(inGame({}));
    await page.clock.runFor(3000);
    await page.mouse.click(...(await pt(page, at15("H8"))));
    await page.clock.runFor(8000);
    const one = await moves(page);
    expect(one[0]).toBe("H8");
    expect(one.length).toBe(2);
    await page.mouse.click(...(await pt(page, at15("H8"))));
    await page.clock.runFor(500);
    expect(await moves(page)).toEqual(one);
    expect(await said(page)).toContain("这里有子了");
    await page.mouse.click(...(await pt(page, at15("D4"))));
    await page.clock.runFor(8000);
    const two = await moves(page);
    expect(two.slice(0, 3)).toEqual([...one, "D4"]);
    expect(two.length).toBe(4);
    await page.close();
  });
  const fx = (page: any) =>
    page.evaluate(() => {
      const f = window.__boardGamesFeel;
      return { busy: f.busy() as boolean, spinning: f.spinning() as boolean };
    });
  it("游历一盘：鼠标在空点上拿着一颗子（挂着）、挪出棋盘收起；点下去落下播着；她那一手也播", { timeout: 60_000 }, async () => {
    const page: any = await openLevel(inGame({}));
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.clock.runFor(3000);
    await page.mouse.move(...(await pt(page, at15("D4"))));
    await page.clock.runFor(300);
    expect((await fx(page)).spinning).toBe(true);
    // 挪到不是桌面的地方（菜单按钮；对局的 feel-e2 也这样）：拿着的子收起（桌面空处子跟着光标，算挂着）
    const mb = await (await page.$("#menubtn"))?.boundingBox();
    if (mb && mb.width > 0) await page.mouse.move(mb.x + mb.width / 2, mb.y + mb.height / 2);
    else {
      await page.mouse.move(2, 770);
      await page.evaluate(() => document.documentElement.dispatchEvent(new window.PointerEvent("pointerleave")));
    }
    await page.clock.runFor(300);
    expect((await fx(page)).spinning).toBe(false);
    await page.mouse.click(...(await pt(page, at15("H8"))));
    await page.clock.runFor(60);
    expect((await fx(page)).busy).toBe(true);
    await page.clock.runFor(8000);
    expect((await moves(page)).length).toBe(2);
    await page.close();
  });
  it("舆图那一页（关主、她带什么那一块）不压着上沿那一行和最左边那一列；宽、中、窄窗口都一样", { timeout: 60_000 }, async () => {
    for (const size of [{ width: 1200, height: 780 }, { width: 900, height: 640 }, NARROW]) {
      const page: any = await open(onMap(), size);
      await page.clock.runFor(1500);
      const v = await page.evaluate(() => {
        const r = (e: any) => e.getBoundingClientRect();
        const list = r(document.getElementById("primer-list"));
        // 上沿那一行（菜单钮、状态；窄窗口还有棋签）和宽、中窗口最左边那一列（棋签、玩法签）：
        // 每一个要么在舆图上面，要么在舆图左边
        const kids = [...document.getElementById("bar").children].filter((c: any) => c.getClientRects().length && !c.classList.contains("acts"));
        const hit = kids.filter((c: any) => {
          const k = r(c);
          return k.bottom - 1 > list.top && k.right - 1 > list.left && k.left < list.right;
        });
        return { hit: hit.map((c: any) => c.id || c.className), listBottom: list.bottom, h: window.innerHeight };
      });
      expect(v.hit).toEqual([]);
      expect(v.listBottom).toBeLessThanOrEqual(v.h + 1);
      await page.close();
    }
  });
});
