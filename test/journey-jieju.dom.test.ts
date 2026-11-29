// 游历的「解局」（消耗卡）：题里点手牌上的「解局」（或左边的按钮、J），盘上标出正解接下来的几手
// （初 1 手、精 2 手、化整条；复盘「该下的」那种半透明子 + 号），报给插件 journey-use、插件从手上拿掉。web/journey-view.js 的 useReveal / revealMarks。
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

describe.skipIf(!pw)("游历：解局（页面）", () => {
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
  const BANKW = JSON.parse(createRequire(import.meta.url)("node:fs").readFileSync(join(__dirname, "..", "web", "puzzles", "gomoku-win.json"), "utf8"));
  // w001：你执白，3 手内连五
  const P = BANKW.find((x: any) => x.id === "w001");
  const NAMES = "ABCDEFGHIJKLMNO";
  const at = (n: string) => (15 - Number(n.slice(1))) * 15 + NAMES.indexOf(n[0]);
  const pt = async (page: any, i: number) => {
    const r = await (await page.$("#board")).boundingBox();
    const [x, y] = await page.evaluate((c: number) => window.__boardGamesPointOf(c), i);
    return [r.x + x, r.y + y] as [number, number];
  };
  const snap = (page: any) => page.evaluate(() => window.__boardGamesPrimer.snapshot());
  async function openPuzzle(more: Partial<Run>) {
    const d = onMap(more);
    const to = d.active!.map.layers[1][0].id;
    d.active = { ...d.active!, phase: "level", at: to, path: ["0-0", to], level: { node: to, attempt: 1, spec: { type: "puzzle", you: 2, candidates: [P] } as any, log: [], puzzle: P.id, ms: 0 } };
    const page: any = await openLevel(d);
    for (let k = 0; k < 200 && (await snap(page)).level?.state !== "ready"; k++) await page.clock.runFor(50);
    expect((await snap(page)).level.state).toBe("ready");
    return { page, d };
  }
  const marks = (page: any) => page.evaluate(() => window.__boardGamesPrimer.test().revealMarks());
  const sent = (page: any) => page.evaluate(() => window.__sent.filter((m: any) => m.type === "journey-use"));
  const useCards = (page: any) => page.evaluate(() => [...document.querySelectorAll(".jr-deck:not(.her) .jr-hcard.use")].map((b: any) => b.dataset.use));
  /** 照插件那样收下页面报的 journey-use，再推回去。 */
  const relay = async (page: any, d: J.JourneyData) => {
    for (const m of await sent(page)) J.handle(d, m, O);
    await deliver(page, [{ type: "journey", game: "gomoku", view: { ...J.journeyView(d, STAGE, J.GOMOKU_KIT), last: null } }]);
    await page.clock.runFor(100);
  };

  it("初：按 J 用，标下一手；报给插件、手上拿掉；照标的下对了就不再标", { timeout: 60_000 }, async () => {
    const { page, d } = await openPuzzle({ cards: ["jieju", "first"] });
    expect(await useCards(page)).toEqual(["jieju"]);
    await page.focus("#board");
    await page.keyboard.press("j");
    await page.clock.runFor(100);
    const m = await marks(page);
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ n: 1, color: 2 });
    expect(await sent(page)).toMatchObject([{ type: "journey-use", card: "jieju", at: 0 }]);
    expect((await snap(page)).say ?? "").toContain("解局");
    await relay(page, d);
    expect(d.active!.cards).toEqual(["first"]);
    expect(d.active!.level!.reveal).toEqual({ steps: 1, at: 0 });
    expect(await useCards(page)).toEqual([]);
    // 再按一次：没有卡了，不再报
    await page.focus("#board");
    await page.keyboard.press("j");
    expect(await sent(page)).toHaveLength(1);
    expect(await marks(page)).toHaveLength(1);
    await page.mouse.click(...(await pt(page, m[0].s)));
    await page.clock.runFor(300);
    expect((await snap(page)).oops).toBeNull();
    expect(await marks(page)).toEqual([]);
    await page.close();
  });

  it("精：点手牌上那张（鼠标移上去展开再点），标你两手和她中间那一应；下了第一手、她应了以后只标下一手", { timeout: 60_000 }, async () => {
    const { page, d } = await openPuzzle({ cards: ["jieju"], fine: ["jieju"] });
    const box = await page.evaluate(() => {
      const b = document.querySelector(".jr-hcard.use")!.getBoundingClientRect();
      return [b.left + b.width / 2, b.top + 6];
    });
    await page.mouse.move(box[0], box[1]);
    await page.mouse.click(box[0], box[1]);
    await page.clock.runFor(100);
    const m = await marks(page);
    expect(m.map((x: any) => [x.n, x.color])).toEqual([
      [1, 2],
      [2, 1],
      [3, 2],
    ]);
    await relay(page, d);
    expect(d.active!.level!.reveal).toEqual({ steps: 2, at: 0 });
    await page.mouse.click(...(await pt(page, m[0].s)));
    await page.clock.runFor(300);
    const after = await marks(page);
    expect(after).toHaveLength(1);
    expect(after[0].color).toBe(2);
    await page.close();
  });

  it("化：整条正解，照着下就连成五个；关了再开（插件推回来带着 reveal）还标着", { timeout: 60_000 }, async () => {
    const { page, d } = await openPuzzle({ cards: ["jieju"], fine: ["jieju", "jieju"] });
    await page.evaluate(() => window.__boardGamesPrimer.test().reveal());
    await page.clock.runFor(100);
    const m = await marks(page);
    expect(m.length).toBe(2 * P.n - 1);
    await relay(page, d);
    for (let k = 0; k < P.n; k++) {
      const now = await marks(page);
      await page.mouse.click(...(await pt(page, now[0].s)));
      await page.clock.runFor(300);
    }
    expect((await snap(page)).level.state).not.toBe("ready");
    expect(await page.evaluate(() => window.__sent.some((x: any) => x.type === "journey-finish" && x.result === "win"))).toBe(true);
    await page.close();
  });

  it("一盘里解局没有「用」，按 J 不起作用", { timeout: 60_000 }, async () => {
    const page: any = await openLevel(inGame({ cards: ["jieju"] }));
    await page.clock.runFor(300);
    expect(await useCards(page)).toEqual([]);
    await page.focus("#board");
    await page.keyboard.press("j");
    expect(await sent(page)).toEqual([]);
    await page.close();
  });
});
