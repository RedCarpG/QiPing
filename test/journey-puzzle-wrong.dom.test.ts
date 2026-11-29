// 游历里的残局做错了：
// 先摆出过程再回题面——你那一颗落下、朱笔划掉，她应的那一颗落下（带朱圈），旁边一张小笺（为什么、还能错几次）；
// 停着等你点一下（或回车、Esc）才回题面；错第二次这一关没过，小笺一直留着、没有「看正解」。web/journey-view.js 的 showOops / renderOops。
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

describe.skipIf(!pw)("游历：残局做错了（页面）", () => {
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
  // w001：你执白，3 手内连五。J9 错（她挡 J7，剩下两手连不成），M7 错（能赢但要 4 手，她挡 N6）
  const P = BANKW.find((x: any) => x.id === "w001");
  const NAMES = "ABCDEFGHIJKLMNO";
  const at = (n: string) => (15 - Number(n.slice(1))) * 15 + NAMES.indexOf(n[0]);
  const pt = async (page: any, i: number) => {
    const r = await (await page.$("#board")).boundingBox();
    const [x, y] = await page.evaluate((c: number) => window.__boardGamesPointOf(c), i);
    return [r.x + x, r.y + y] as [number, number];
  };
  const snap = (page: any) => page.evaluate(() => window.__boardGamesPrimer.snapshot());
  const note = (page: any) =>
    page.evaluate(() => {
      const b = document.querySelector(".jr-oops");
      if (!b || b.hidden) return null;
      const r = b.getBoundingClientRect();
      return { text: b.textContent, buttons: b.querySelectorAll("button").length, spent: b.querySelectorAll(".jr-oops-lives i.spent").length, left: r.left, right: r.right, top: r.top, bottom: r.bottom };
    });
  async function openPuzzle(reduce = false) {
    const d = onMap({});
    const to = d.active!.map.layers[1][0].id;
    d.active = { ...d.active!, phase: "level", at: to, path: ["0-0", to], level: { node: to, attempt: 1, spec: { type: "puzzle", you: 2, candidates: [P] } as any, log: [], puzzle: P.id, ms: 0 } };
    const page: any = await openLevel(d);
    await page.emulateMedia({ reducedMotion: reduce ? "reduce" : "no-preference" });
    for (let k = 0; k < 200 && (await snap(page)).level?.state !== "ready"; k++) await page.clock.runFor(50);
    expect((await snap(page)).level.state).toBe("ready");
    return page;
  }

  it("错一次：先你那一颗、再划掉和她的应手、再出小笺（不盖住她那一点）；停着不自己回去，按回车回题面", { timeout: 60_000 }, async () => {
    const page = await openPuzzle();
    const start = (await snap(page)).level.cells;
    await page.mouse.click(...(await pt(page, at("J9"))));
    await page.clock.runFor(100);
    let s = await snap(page);
    expect(s.oops).toMatchObject({ mine: "J9", her: "J7", step: 0, failed: false });
    expect(await note(page)).toBeNull();
    await page.clock.runFor(450);
    expect((await snap(page)).oops.step).toBe(1);
    await page.clock.runFor(450);
    expect((await snap(page)).oops.step).toBe(2);
    const n = (await note(page))!;
    expect(n.text).toContain("她挡在 J7");
    expect(n.text).toContain("还能错 1 次");
    expect(n.text).toContain("点一下回到题面");
    expect(n.spent).toBe(1);
    const [hx, hy] = await pt(page, at("J7"));
    expect(hx > n.left && hx < n.right && hy > n.top && hy < n.bottom).toBe(false);
    // 不自己回去：过多久都摆着
    await page.clock.runFor(10_000);
    expect((await snap(page)).oops?.step).toBe(2);
    expect(await note(page)).not.toBeNull();
    await page.keyboard.press("Enter");
    await page.clock.runFor(50);
    s = await snap(page);
    expect(s.oops).toBeNull();
    expect(await note(page)).toBeNull();
    expect(s.level.cells).toEqual(start);
    expect(s.level.moves).toEqual([]);
    await page.close();
  });

  it("小笺摆着时点棋盘：只回题面，这一下不算落子", { timeout: 60_000 }, async () => {
    const page = await openPuzzle();
    await page.mouse.click(...(await pt(page, at("J9"))));
    await page.clock.runFor(1200);
    expect((await snap(page)).oops.step).toBe(2);
    await page.mouse.click(...(await pt(page, at("A1"))));
    await page.clock.runFor(100);
    const s = await snap(page);
    expect(s.oops).toBeNull();
    expect(s.level.moves).toEqual([]);
    await page.close();
  });

  it("错第二次：这一关没过，小笺一直留着、两枚印都裂了、没有「看正解」", { timeout: 60_000 }, async () => {
    const page = await openPuzzle();
    await page.mouse.click(...(await pt(page, at("J9"))));
    await page.clock.runFor(3500);
    // 第一次错的那一下停着：点一下回题面，再下第二手
    await page.mouse.click(...(await pt(page, at("A1"))));
    await page.clock.runFor(100);
    await page.mouse.click(...(await pt(page, at("M7"))));
    await page.clock.runFor(1200);
    expect((await snap(page)).oops).toMatchObject({ mine: "M7", her: "N6", failed: true, step: 2 });
    await page.clock.runFor(5000);
    const n = (await note(page))!;
    expect(n.text).toContain("这一关没过");
    expect(n.text).toContain("要 4 手");
    expect(n.spent).toBe(2);
    expect(n.buttons).toBe(0);
    await page.close();
  });

  it("减少动效：一下子摆好、小笺直接出来", { timeout: 60_000 }, async () => {
    const page = await openPuzzle(true);
    await page.mouse.click(...(await pt(page, at("J9"))));
    await page.clock.runFor(50);
    expect((await snap(page)).oops.step).toBe(2);
    expect(await note(page)).not.toBeNull();
    await page.close();
  });
});
