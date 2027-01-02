// 正下着、下完以后去别的页再回来：菜单里去残局封着这一盘（不问认负）、在残局里点开棋录的旧局、换一手回来收尾那张卡还在、
// 复盘倒退时棋盒跟着退、揭棋那一行难度写真用的档、盖板上的字不跟着换棋种变色。
// 要无头 Chromium（Playwright）：装了才跑，没装整组跳过。时间用 Playwright 的假时钟。光影关着。
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { NO_LIGHT, pauseClock, pw, serveWeb, type Browser, type Page } from "./dom-setup.js";

declare const window: any;
declare const document: any;
type Msg = Record<string, unknown>;

const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "normal", game: "xiangqi", adaptOffered: true, adaptSeen: true, talkLevel: "normal", primerSeen: { xiangqi: true, go: true } };
const mv = (t: string) => (t.charCodeAt(0) - 97 + Number(t[1]) * 9) | ((t.charCodeAt(2) - 97 + Number(t[3]) * 9) << 7);
// 你吃两个子、她吃一个
const XQ = ["h2h9", "i9h9", "b2b9", "a9b9", "a0a1", "b9b0", "a1a2", "b0c0"].map(mv);

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("下着、下完以后去别的页（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    browser = (await launchBrowser(pw!.chromium, { lit: false })).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  const deliver = (page: Page, ms: Msg[]) => page.evaluate((list) => list.forEach((m: Msg) => window.__deliver(m)), ms);
  const press = (page: Page, sel: string, text = "") =>
    page.evaluate(([s, t]) => {
      const b = [...document.querySelectorAll(s)].find((e: any) => e.getClientRects().length && e.textContent.includes(t));
      if (!b) throw new Error(`没有 ${s} ${t}`);
      b.click();
    }, [sel, text]);
  async function open(prefs: Msg = {}) {
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await pauseClock(page, new Date("2026-11-22T12:30:01"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await deliver(page, [{ type: "access", access: { can: { jieqi: true } } }, { type: "prefs", prefs: { ...PREFS, ...prefs }, talkLevel: "normal" }]);
    return page;
  }
  async function playing(page: Page) {
    await page.evaluate((m: number[]) => (window.__boardGamesSetup(m, { game: "xiangqi" }), window.__boardGamesHush()), XQ);
    await deliver(page, [{ type: "record-id", id: "20261122-123000-abcd" }]);
    await page.clock.runFor(1500);
  }
  const at = (page: Page) =>
    page.evaluate(() => ({ board: !document.querySelector("#board").hidden, status: document.querySelector("#status").textContent, asking: !!document.querySelector("#confirm")?.getClientRects().length, mode: window.__boardGamesPrimer.snapshot()?.mode ?? null, over: window.__boardGames().xiangqi.over }));

  it("下着时菜单里点「残局」：这一盘封着、直接过去，不问认负；在残局里点开这一局的记录，棋盘回来、进复盘", { timeout: 60_000 }, async () => {
    const page = await open();
    await playing(page);
    await page.click("#menubtn");
    await page.clock.runFor(600);
    await press(page, '[data-mm="puzzle"]');
    await page.clock.runFor(1500);
    expect(await at(page)).toMatchObject({ asking: false, over: false, mode: "puzzle" });
    const record = { id: "20261122-123000-old1", game: "xiangqi", talk: [], meta: { game: "xiangqi", mode: "play", level: "normal", you: "red", result: "her", resigned: true, turns: XQ.length }, moves: XQ.map((m, k) => ({ move: m, by: k % 2 ? "her" : "you" })) };
    await deliver(page, [{ type: "record", record }]);
    await page.clock.runFor(1500);
    const s = await at(page);
    expect(s.board).toBe(true);
    expect(s.status).toContain("复盘");
    await page.close();
  });

  it("下完、换一手再回来：收尾那张卡还在；刚下完的这一局在棋录里点得开", { timeout: 60_000 }, async () => {
    const page = await open();
    await playing(page);
    await press(page, "button", "认负");
    await page.clock.runFor(300);
    await press(page, "#confirm button", "认负");
    await page.clock.runFor(9000);
    const card = () => page.evaluate(() => !document.querySelector("#endcard").hidden);
    expect(await card()).toBe(true);
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await page.clock.runFor(600);
    await page.evaluate(() => document.querySelector("#rv-try").click());
    await page.clock.runFor(1500);
    expect(await page.textContent("#act3")).toBe("‹ 回到复盘");
    await page.click("#act3");
    await page.clock.runFor(1500);
    expect(await card()).toBe(true);
    await page.click('#modes [data-rail="puzzle"]');
    await page.clock.runFor(1500);
    expect((await at(page)).mode).toBe("puzzle");
    const record = { id: "20261122-123000-abcd", game: "xiangqi", talk: [], meta: { game: "xiangqi", mode: "play", level: "normal", you: "red", result: "her", resigned: true, turns: XQ.length }, moves: XQ.map((m, k) => ({ move: m, by: k % 2 ? "her" : "you" })) };
    await deliver(page, [{ type: "record", record }]);
    await page.clock.runFor(1500);
    expect((await at(page)).status).toContain("复盘");
    await page.close();
  });

  it("揭棋没有「棋逢对手」：难度那一行写「认真下」", { timeout: 60_000 }, async () => {
    const page = await open({ level: "adaptive" });
    await page.click('#modes [data-rail="jieqi"]');
    await page.clock.runFor(1500);
    expect(await page.textContent("#sheet-levels .row-val")).toContain("认真");
    await page.close();
  });

  it("深色下盖板上抄的那一份：底下换了棋种，盘中那行字的颜色不变", { timeout: 60_000 }, async () => {
    const page = await open({ game: "gomoku" });
    await page.clock.runFor(1000);
    // 整段按字符串送进页面：里面的 import() 不能让 vitest 改写
    const c = await page.evaluate<{ was: string; other: string; copy: string }>(`(async () => {
      const { copyOf } = await import("./board-stills.js");
      const html = document.documentElement;
      html.dataset.theme = "dark";
      const wrap = document.querySelector("#np-hint").closest("#wrap");
      const g = copyOf(wrap, true);
      wrap.after(g);
      const color = (el) => getComputedStyle(el.querySelector("#np-hint")).color;
      const was = color(wrap);
      html.dataset.game = "go";
      const out = { was, other: color(wrap), copy: color(g) };
      html.dataset.game = "gomoku";
      g.remove();
      return out;
    })()`);
    expect(c.other).not.toBe(c.was);
    expect(c.copy).toBe(c.was);
    await page.close();
  });
});
