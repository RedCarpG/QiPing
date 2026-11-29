// 游历的路数（docs/board-games/journey-cards-redesign.md §3、§11，五子棋）在真页面上走一遍：三选一卡面上的路数印和「会成路」那一行、
// 侧边栏按路数排着手上的卡和凑到几张、一盘里开局摆蓄势的子和石墙的石头、投石（T）、先机头一手两颗、宽限的手数。
// 覆盖 web/journey/ui.js、web/journey-view.js、web/style.css 里路数那一块。规则本身在 journey-ways.test.ts。
// 要无头 Chromium（Playwright）：装了才跑，没装（比如 CI）整组跳过。时间用 Playwright 的假时钟。光影关着。
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as J from "../src/journey.js";
import { cardsOf } from "../web/journey/cards.js";
import { type LevelSpec, type Run } from "../web/journey/run.js";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, readWeb, NO_LIGHT, listenSafe } from "./dom-setup.js";

type Msg = Record<string, unknown>;
/* eslint-disable @typescript-eslint/no-explicit-any */
declare const window: any;
declare const document: any;
type Page = {
  goto(u: string): Promise<unknown>;
  evaluate<T, A = unknown>(fn: (a: A) => T, arg?: A): Promise<T>;
  waitForFunction(fn: () => unknown, arg?: unknown, o?: unknown): Promise<unknown>;
  focus(sel: string): Promise<void>;
  click(sel: string): Promise<void>;
  keyboard: { press(k: string): Promise<void> };
  clock: { install(o?: unknown): Promise<void>; pauseAt(t: Date): Promise<void>; runFor(ms: number): Promise<void> };
  emulateMedia(o: { reducedMotion: "reduce" | "no-preference" }): Promise<void>;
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
const WIDE = { width: 1200, height: 780 };
const NARROW = { width: 380, height: 620 };
const STAGE = 2;
const KIT = { gomoku: J.GOMOKU_KIT, xiangqi: J.XIANGQI_KIT, go: J.GO_KIT } as const;
type Game = keyof typeof KIT;

const O = { at: 0, stage: STAGE, seed: () => 11 };
const GOMOKU = cardsOf("gomoku");
const nameOf = (id: string) => GOMOKU.find((c) => c.id === id)!.name;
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

describe.skipIf(!pw)("游历的路数：路数印、侧边栏按路数排、会成路的那一行、盘上摆子和投石（页面）", () => {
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
    browser = (await launchBrowser(pw!.chromium, { lit: false })).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  const deliver = (page: Page, ms: Msg[]) => page.evaluate((list) => list.forEach((m: Msg) => window.__deliver(m)), ms);
  async function open(d: J.JourneyData, size = WIDE) {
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
  /** 页面上那一块、侧边栏现在的样子。 */
  const look = (page: Page) =>
    page.evaluate(() => {
      const box = document.getElementById("primer-list");
      const text = (root: any, sel: string) => [...root.querySelectorAll(sel)].map((e: any) => e.textContent);
      return {
        title: box.querySelector(".pr-title")?.textContent ?? "",
        cards: text(box, ".jr-card .jr-name") as string[],
        kinds: text(box, ".jr-card .jr-kind") as string[],
        seals: [...box.querySelectorAll(".jr-card > .jr-way")].map((e: any) => `${e.textContent}${e.classList.contains("on") ? "朱" : "墨"}`) as string[],
        labels: [...box.querySelectorAll("button.jr-card")].map((b: any) => b.getAttribute("aria-label")) as string[],
        combo: text(box, ".jr-combo") as string[],
        all: box.textContent as string,
        wide: box.scrollWidth > box.clientWidth + 1,
        heads: text(document, ".jr-wayhead") as string[],
        madeHeads: text(document, ".jr-wayhead.made") as string[],
        made: text(document, ".jr-made") as string[],
        hand: text(document, ".jr-hand li b") as string[],
        handAll: text(document, ".jr-hand li") as string[],
        acts: ["act1", "act2", "act3"].map((id) => {
          const b = document.getElementById(id);
          return b.hidden || b.disabled ? "" : b.textContent;
        }) as string[],
        say: (document.querySelector(".jr-say")?.textContent ?? "") as string,
      };
    });
  const sent = (page: Page) => page.evaluate(() => window.__sent.filter((m: Msg) => String(m.type).startsWith("journey-") && m.type !== "journey-open") as Msg[]);
  /** 点列表里写着这几个字的那个按钮。 */
  const clickText = (page: Page, t: string) =>
    page.evaluate((txt) => {
      const b = [...document.querySelectorAll("#primer-list button")].find((x: any) => x.textContent === txt) as any;
      b.click();
    }, t);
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
  const openLevel = async (d: J.JourneyData) => {
    const page = await open(d);
    await deliver(page, [{ type: "journey", game: "gomoku", view: { ...J.journeyView(d, STAGE, J.GOMOKU_KIT), last: null } }]);
    await page.clock.runFor(300);
    return page;
  };
  /** 一盘里最后报给插件的那串事件。 */
  const lastLog = async (page: Page) => ((await sent(page)).filter((m) => m.type === "journey-progress").at(-1)?.log ?? []) as unknown[];
  const press = async (page: Page, ...keys: string[]) => {
    await page.focus("#board");
    for (const k of keys) await page.keyboard.press(k);
    await page.clock.runFor(50);
  };

  it("三选一：卡面右上一枚路数印（手上有这一路的朱底、没有的墨框），类别那一行写路数；会成路的那张底下一行朱字", { timeout: 90_000 }, async () => {
    const d = onMap({ cards: ["rocks", "small", "first"], fine: ["rocks"], phase: "pick", offer: { kind: "pick", cards: ["toss", "charge", "herRenju"] } });
    let page = await open(d);
    let v = await look(page);
    expect(v.cards).toEqual(["投石初", "蓄势初", "她受禁手初"]);
    expect(v.seals).toEqual(["石朱", "先朱", "禁墨"]);
    expect(v.kinds).toEqual(["次数 · 石阵", "你的规则 · 先声 · 会长", "双方规则 · 少见 · 禁手"]);
    expect(v.labels[0]).toContain("石阵这一路");
    expect(v.combo).toEqual(["拿「投石」：石阵 2 → 3，成路「石墙」——每盘开局你先摆一块石头（哪个空格都行）。"]);
    expect(v.all).toContain("同一路凑齐 3 张成路。");
    expect(v.wide).toBe(false);
    // 印不压着类别那一行的字
    const overlap = await page.evaluate(() => {
      const card = document.querySelector("#primer-list .jr-card.way");
      const s = card.querySelector(".jr-way").getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(card.querySelector(".jr-kind"));
      const k = range.getBoundingClientRect();
      return k.right > s.left && k.bottom > s.top && k.top < s.bottom;
    });
    expect(overlap).toBe(false);
    // 侧边栏：按路数排，写凑到几张、差一张的写成路叫什么
    expect(v.heads).toEqual(["石石阵2 / 3　再一张成路「石墙」", "先先声1 / 3"]);
    expect(v.hand).toEqual(["落石 精", "小盘", "先手 初"]);
    await page.close();
    // 窄窗口：三张卡不横着溢出
    page = await open(d, NARROW);
    v = await look(page);
    expect([v.wide, v.seals.length, v.combo.length]).toEqual([false, 3, 1]);
    await page.close();
    // 出发那一次：手上没有卡，印都是墨框，没有成路的那一行
    page = await open(fresh());
    v = await look(page);
    expect(v.title).toBe("出发 · 先挑一张带上");
    expect(v.seals.every((s) => s.endsWith("墨"))).toBe(true);
    expect(v.combo).toEqual([]);
    expect(v.all).toContain("右上的印是路数");
    await page.close();
  });

  it("侧边栏：成了路的那一路朱印、写成路的规则；不归路数的排在后面；蓄势写攒着几颗", { timeout: 60_000 }, async () => {
    const page = await open(onMap({ cards: ["rocks", "toss", "small", "charge", "review"], charge: 1 }));
    const v = await look(page);
    expect(v.heads).toEqual(["石石阵成路「石墙」", "先先声1 / 3", "不归路数的"]);
    expect(v.madeHeads).toEqual(["石石阵成路「石墙」"]);
    expect(v.made).toEqual(["石墙：每盘开局你先摆一块石头（哪个空格都行）。"]);
    expect(v.hand).toEqual(["落石 初", "投石 初", "小盘", "蓄势 初", "复盘券"]);
    expect(v.handAll.find((t) => t.startsWith("蓄势"))).toContain("（攒着 1 颗，最多 2 颗）");
    const differ = await page.evaluate(() => window.getComputedStyle(document.querySelector(".jr-wayhead.made .jr-way")).backgroundColor !== window.getComputedStyle(document.querySelector(".jr-wayhead:not(.made) .jr-way")).backgroundColor);
    expect(differ).toBe(true);
    await page.close();
  });

  it("旧一趟（v1）：没有路数印、侧边栏不分路", { timeout: 60_000 }, async () => {
    const d = onMap({ cards: ["rocks", "small", "first"], phase: "pick", offer: { kind: "pick", cards: ["toss", "double"] } });
    const { rations: _r, fine: _f, ...r } = d.active!;
    d.active = { ...r, v: 1, retries: 1 };
    const page = await open(d);
    const v = await look(page);
    expect([v.seals, v.combo, v.heads]).toEqual([[], [], []]);
    expect(v.kinds).toEqual(["次数", "次数 · 少见"]);
    expect(v.hand).toEqual(["落石", "小盘", "先手"]);
    await page.close();
  });

  it("一盘里石墙开局先摆一块石头（第 4 步起一块）、蓄势的子摆在星位，摆完才下；投石按 T 再点空格；先机头一手两颗；宽限的手数", { timeout: 120_000 }, async () => {
    // 石阵成路 + 蓄势攒了 1 颗：先摆子（星位标着），再摆一块石头。带着小盘，外圈是石头
    let page = await openLevel(inGame({ cards: ["rocks", "toss", "small", "charge"] }, { charge: 1 }));
    await page.clock.runFor(300);
    let v = await look(page);
    expect(v.say).toBe("蓄势：先把攒的子摆上，点一个星位。");
    expect(v.acts[2]).toBe("");
    // 不是星位的格摆不上
    await press(page, "ArrowRight", "Enter");
    expect((await look(page)).say).toBe("蓄势的子摆在空着的星位上。");
    await press(page, "ArrowLeft", "Enter");
    v = await look(page);
    expect(v.say).toBe("石墙：先摆石头，点一个空格。");
    expect(await lastLog(page)).toEqual([["p", 112]]);
    // 石头不能放在子上
    await press(page, "Enter");
    expect((await look(page)).say).toBe("石头要放在空格上。");
    await press(page, "ArrowRight", "ArrowRight", "Enter");
    v = await look(page);
    expect(v.say).toBe("摆好了。你执黑，20 手内连成五个。");
    expect(await lastLog(page)).toEqual([["p", 112], ["p", 114]]);
    expect(v.acts[2]).toBe("投石（1）");
    // 投石：按 T，点一个空格放石头；这一手还是你的
    await press(page, "t");
    v = await look(page);
    expect([v.say, v.acts[2]]).toEqual(["投石：点一个空格放石头，放完再下这一手。再按一次是算了。", "不投了"]);
    await press(page, "ArrowDown", "Enter");
    v = await look(page);
    expect(v.say).toBe("石头放下了。接着下这一手。");
    expect(await lastLog(page)).toEqual([["p", 112], ["p", 114], ["t", 129]]);
    expect(v.acts[2]).toBe("");
    await press(page, "ArrowLeft", "Enter");
    expect((await lastLog(page)).at(-1)).toEqual(["y", 128]);
    await page.close();
    // 先声成路「先机」：头一手两颗，第二颗要隔开
    page = await openLevel(inGame({ cards: ["first", "charge", "double"] }));
    await page.clock.runFor(300);
    await press(page, "ArrowRight", "Enter");
    expect((await look(page)).say).toBe("先机：头一手连下两颗，再下一颗（两颗要隔开）。");
    await press(page, "ArrowRight", "Enter");
    expect((await look(page)).say).toBe("这一手的两颗不能在同一条线上隔 4 格以内。");
    await press(page, "ArrowDown", "ArrowDown", "ArrowDown", "ArrowRight", "Enter");
    expect(await lastLog(page)).toEqual([["e"], ["y", 113], ["y", 160]]);
    await page.close();
    // 禁手成路「宽限」：这一盘写 28 手
    page = await openLevel(inGame({ cards: ["shallow", "roomy", "overline"] }));
    await page.clock.runFor(300);
    expect((await look(page)).say).toBe("你执黑，28 手内连成五个。");
    await page.close();
  });
});
