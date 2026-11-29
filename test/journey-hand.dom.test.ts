// 游历一关里的卡签「手牌」（docs/board-games/journey-cards-redesign.md §12，第 3 步）在真页面上走一遍：你的卡在下沿只露一个字、
// 展开（点开）、卡起作用时那一张探出来按印、成路「先机」盘中按大印、关主带石阵（她的卡在上沿、落点她挑、她说一句）、窄窗口。
// 覆盖 web/journey/hand.js、web/journey-view.js、web/css/journey.css 里手牌那一块。规则本身在 journey-boss-ways.test.ts。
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

describe.skipIf(!pw)("游历的手牌卡签、按印、成路的大印、关主带的卡（页面）", () => {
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

  it("你的卡在下沿只露一个字，成了路的那一束在前、写成路的名字；点一下展开、再点收起；回到地图就没有了", { timeout: 90_000 }, async () => {
    const page = await openLevel(inGame({ cards: HAND }));
    await page.clock.runFor(3000);
    let v = await deck(page);
    expect(v.mine!.cards.map((c) => c.ch)).toEqual(["先", "蓄", "双", "落", "投"]);
    expect(v.mine!.made).toEqual(["先机"]);
    expect(v.hers).toBeNull();
    // 收着：每张只露一截，都在窗口里
    for (const c of v.mine!.cards) {
      expect(v.h - c.top).toBeGreaterThan(10);
      expect(v.h - c.top).toBeLessThan(40);
    }
    expect(v.mine!.cards[0].label).toContain("先手，先声，成路「先机」");
    expect(v.mine!.cards[3].label).toContain("落石，石阵");
    // 点一下展开：整张升上来；再点收起
    await clickSel(page, ".jr-deck .jr-hcard");
    await page.clock.runFor(400);
    v = await deck(page);
    expect(v.mine!.open).toBe(true);
    for (const c of v.mine!.cards) expect(v.h - c.top).toBeGreaterThan(80);
    await clickSel(page, ".jr-deck .jr-hcard");
    expect((await deck(page)).mine!.open).toBe(false);
    // 回到地图：手牌收掉
    const d = inGame({ cards: HAND });
    d.active = { ...d.active!, phase: "map", level: null };
    await deliver(page, [{ type: "journey", game: "gomoku", view: { ...J.journeyView(d, STAGE, J.GOMOKU_KIT), last: null } }]);
    await page.clock.runFor(300);
    expect((await deck(page)).mine).toBeNull();
    await page.close();
  });

  it("卡起作用：先手开局就按印；第 10 手落石，那一张探出来按「石」、她说落在哪；过一会儿收回去", { timeout: 90_000 }, async () => {
    const page = await openLevel(inGame({ cards: HAND }));
    let v = await deck(page);
    expect(v.mine!.cards.filter((c) => c.hot).map((c) => c.ch)).toEqual(["先"]);
    await page.clock.runFor(3000);
    await setup(page, MOVES.slice(0, -1));
    await page.clock.runFor(3000);
    expect((await snap(page)).hand.hot).toEqual([]);
    await setup(page, MOVES.slice(-1));
    await page.clock.runFor(100);
    const s = await snap(page);
    expect(s.hand.hot).toEqual(["rocks"]);
    expect(s.say).toBe(`第 10 手，落石——${s.level.rocks[0]}。`);
    v = await deck(page);
    const rock = v.mine!.cards.find((c) => c.ch === "落")!;
    expect([rock.hot, rock.seal]).toEqual([true, true]);
    // 探出来比收着的高
    expect(rock.top).toBeLessThan(v.mine!.cards.find((c) => c.ch === "投")!.top - 20);
    await page.clock.runFor(3000);
    expect((await snap(page)).hand.hot).toEqual([]);
    await page.close();
  });

  it("成路「先机」：头一手下第一颗，盘中按一枚大印「先机」，先声那一束一起探出来（不按小印）；过后化开", { timeout: 90_000 }, async () => {
    const page = await openLevel(inGame({ cards: HAND }));
    await page.clock.runFor(3000);
    await setup(page, ["H8"]);
    await page.clock.runFor(100);
    const v = await deck(page);
    expect(v.big).toBe("先机");
    expect(v.mine!.cards.filter((c) => c.hot).map((c) => [c.ch, c.seal])).toEqual([
      ["先", false],
      ["蓄", false],
      ["双", false],
    ]);
    await page.clock.runFor(3000);
    expect((await deck(page)).big).toBeNull();
    await page.close();
  });

  it("关主「捉弄」带石阵：她的卡在上沿底下（不压上沿的字）；开局说她带什么；第 10 手她挑落点、她那一张按印、她说一句", { timeout: 90_000 }, async () => {
    const d = onMap({ cards: HAND });
    d.active = { ...d.active!, boss: { ...d.active!.boss, id: "tease", rules: ["shallow"] } };
    const boss = d.active!.map.layers.at(-1)![0].id;
    const spec: LevelSpec = { type: "game", boss: "tease", you: 1, limit: 30, setup: [], engine: { rung: "G2" }, herWay: "stone" };
    d.active = { ...d.active!, phase: "level", at: boss, level: { node: boss, attempt: 1, spec, log: [], puzzle: null, ms: 0 } };
    const page = await openLevel(d);
    await page.clock.runFor(3000);
    let v = await deck(page);
    // 第 4 步起她那一路成了路：先是石墙（开局她摆一块），再是落石
    expect(v.hers!.cards.map((c) => c.ch)).toEqual(["石", "落", "浅"]);
    expect(v.hers!.cards[0].label).toBe("关主带的石阵：石墙，开局她先摆一块石头");
    expect(v.hers!.cards[1].label).toBe("关主带的石阵：落石，每 10 手落一块，落点她挑");
    expect(v.herBox!).toBeGreaterThanOrEqual(v.bar - 1);
    expect((await snap(page)).ask).toContain("她带石阵：开局她先摆一块石头，每 10 手落一块，落点她挑。");
    await setup(page, MOVES);
    await page.clock.runFor(100);
    const s = await snap(page);
    expect(s.hand.herHot).toEqual(["落石"]);
    // 你的落石这一关不落（她挑的那一块就是），所以你那张不按
    expect(s.hand.hot).not.toContain("rocks");
    // rocks[0] 是开局她摆的石墙，第 10 手那一块是 rocks[1]
    expect(s.say).toBe(`第 10 手，这一块我挑：${s.level.rocks[1]}。`);
    v = await deck(page);
    expect([v.hers!.cards[1].hot, v.hers!.cards[1].seal]).toEqual([true, true]);
    await page.close();
  });

  it("窄窗口：手牌整个在窗口里，点开整张露出来", { timeout: 90_000 }, async () => {
    const page = await openLevel(inGame({ cards: HAND }), NARROW);
    await page.evaluate(() => window.__boardGamesDrawer?.(false));
    await page.clock.runFor(3000);
    let v = await deck(page);
    expect(v.mine!.cards.length).toBe(5);
    for (const c of v.mine!.cards) expect([c.left >= 0, c.right <= v.w]).toEqual([true, true]);
    await clickSel(page, ".jr-deck .jr-hcard");
    await page.clock.runFor(400);
    v = await deck(page);
    for (const c of v.mine!.cards) expect(c.bottom).toBeLessThanOrEqual(v.h + 12);
    await page.close();
  });
});
