// 游历的底子（docs/board-games/journey-cards-redesign.md §2）在真页面上走一遍：出发先挑一张（卡上「初」的小签、「磨过以后」）、
// 茶歇三样（补干粮、磨一张、去一张、什么都不要）、进关前的赌注（点一格先问一页，Esc 回地图）、下了赌注过关四选一、没过那一页写干粮；
// 存档里 v1 的旧一趟茶歇还是二选一、点一格直接进。状态机的规矩在 journey-rations.test.ts。
// 要无头 Chromium（Playwright）：装了才跑，没装（比如 CI）整组跳过。时间用 Playwright 的假时钟。光影关着。
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as J from "../src/journey.js";
import { cardsOf } from "../web/journey/cards.js";
import { finishLevel, wagerFor, type Run } from "../web/journey/run.js";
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

describe.skipIf(!pw)("游历的底子：出发先挑一张、茶歇三样、赌注、干粮（页面）", () => {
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
  /** 页面上那一块现在的样子。 */
  const look = (page: Page) =>
    page.evaluate(() => {
      const box = document.getElementById("primer-list");
      const text = (sel: string) => [...box.querySelectorAll(sel)].map((e: any) => e.textContent);
      return {
        title: box.querySelector(".pr-title")?.textContent ?? "",
        buttons: [...box.querySelectorAll("button:not([disabled])[data-k]")].map((b: any) => b.getAttribute("aria-label") ?? b.textContent) as string[],
        cards: text(".jr-card .jr-name") as string[],
        grades: text(".jr-grade") as string[],
        fineGrades: text(".jr-grade.fine") as string[],
        ups: text(".jr-up") as string[],
        cols: text(".jr-tea h4") as string[],
        food: [...box.querySelectorAll(".jr-food")].map((f: any) => `${f.querySelectorAll("i.on").length}/${f.querySelectorAll("i").length}`),
        all: box.textContent as string,
        wide: box.scrollWidth > box.clientWidth + 1,
        side: (document.querySelector(".jr-foodline")?.textContent ?? "") as string,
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

  it("出发先挑一张：三张卡，能磨的右上一枚「初」、卡底写「磨过以后」；点一张发 journey-pick", { timeout: 60_000 }, async () => {
    const d = fresh();
    const offer = (d.active!.offer as { cards: string[] }).cards;
    const page = await open(d);
    const v = await look(page);
    expect(v.title).toBe("出发 · 先挑一张带上");
    expect(v.cards).toHaveLength(3);
    const canHone = offer.filter((id) => GOMOKU.find((c) => c.id === id)?.fine).length;
    expect(v.grades).toEqual(Array(canHone).fill("初"));
    expect(v.ups).toHaveLength(canHone);
    expect(v.buttons.at(-1)).toBe("都不要");
    expect(v.wide).toBe(false);
    await clickSel(page, "#primer-list button.jr-card");
    expect(await sent(page)).toEqual([{ type: "journey-pick", id: offer[0], drop: null, game: "gomoku" }]);
    await page.close();
  });

  it("茶歇三栏：补一份干粮、磨一张（只列能磨的）、去一张，各发各的消息；「什么都不要」；磨过的卡是朱底的「精」", { timeout: 90_000 }, async () => {
    const tea = (more: Partial<Run>) => onMap({ cards: ["first", "double", "roomy", "blind"], rations: 2, phase: "tea", offer: { kind: "tea" }, ...more });
    let page = await open(tea({}));
    let v = await look(page);
    expect(v.title).toBe("茶歇");
    expect(v.cols).toEqual(["补一份干粮", "讨一次悔棋", "磨一张卡", "去一张卡"]);
    expect(v.food[0]).toBe("2/3");
    expect(v.all).toContain("「盲点」磨不了。");
    // 磨那一栏三张（先手、双子、宽裕——宽裕的「精」是路数那一步加的），去那一栏四张
    expect(v.cards).toEqual(["先手初", "双子初", "宽裕初", "先手初", "双子初", "宽裕初", "盲点"]);
    expect(v.ups).toHaveLength(3);
    expect(v.wide).toBe(false);
    expect(v.side).toContain("干粮");
    await clickText(page, "补一份");
    await clickSel(page, ".jr-tea section:nth-child(2) button.jr-card");
    await clickSel(page, ".jr-tea section:nth-child(3) button.jr-card:last-child");
    await clickText(page, "讨一次");
    await clickText(page, "什么都不要");
    expect((await sent(page)).map(({ type: _t, game: _g, ...m }) => m)).toEqual([{ ration: true }, { hone: "first" }, { drop: "blind" }, { undo: true }, { pass: true }]);
    await page.close();
    // 干粮满着、先手磨过了
    page = await open(tea({ cards: ["first", "hush"], fine: ["first"], rations: 3, undos: 1 }));
    v = await look(page);
    expect(v.buttons).not.toContain("补一份");
    expect(v.buttons).not.toContain("讨一次");
    expect(v.all).toContain("已经讨过一次，还没用。");
    expect(v.all).toContain("干粮是满的");
    expect(v.all).toContain("手上没有能磨的卡。");
    expect(v.fineGrades).toEqual(["精"]);
    await page.close();
    // 窄窗口：三栏竖着排，不横着溢出
    page = await open(tea({}), NARROW);
    expect((await look(page)).wide).toBe(false);
    const lefts = await page.evaluate(() => [...document.querySelectorAll(".jr-tea section")].map((x: any) => Math.round(x.getBoundingClientRect().left)));
    expect(new Set(lefts).size).toBe(1);
    await page.close();
  });

  it("赌注：点一格先问一页（默认停在「不赌，直接进」），Esc 回地图；「下赌注」发 wager: true；没有诅咒可背的格直接进", { timeout: 90_000 }, async () => {
    const d = onMap({ cards: ["first"], fine: ["first"], rations: 2 });
    const curse = wagerFor(d.active!, "0-0")!;
    const page = await open(d);
    await page.click("#primer-list button.jr-node.open");
    let v = await look(page);
    expect(v.title).toBe("第 1 层 · 开局 · 下不下赌注");
    expect(v.buttons).toEqual(["不赌，直接进", "下赌注", "回地图"]);
    expect(v.cards).toEqual([nameOf(curse)]);
    expect(v.all).toContain("四选一");
    expect(v.food).toContain("2/3");
    expect(await page.evaluate(() => document.querySelector("#primer-list button.sel")?.textContent)).toBe("不赌，直接进");
    expect(await sent(page)).toEqual([]);
    await page.focus("#primer-list button.sel");
    await page.keyboard.press("Escape");
    v = await look(page);
    expect(v.title).toBe("");
    expect(await page.evaluate(() => document.querySelectorAll("#primer-list .jr-node").length)).toBeGreaterThan(5);
    await page.click("#primer-list button.jr-node.open");
    await clickText(page, "下赌注");
    expect(await sent(page)).toEqual([{ type: "journey-choose", node: "0-0", wager: true, game: "gomoku" }]);
    await page.close();
    // 卡池里没有诅咒：点一格直接进
    const p2 = await open(onMap({ pool: ["first", "roomy"] }));
    await p2.click("#primer-list button.jr-node.open");
    expect(await sent(p2)).toEqual([{ type: "journey-choose", node: "0-0", wager: false, game: "gomoku" }]);
    await p2.close();
  });

  it("下了赌注：过了四选一、写一句；没过那一页写吃了一份干粮、赌注还背着，「重来这一关」", { timeout: 90_000 }, async () => {
    const at = () => {
      const d = onMap({ cards: ["first"], rations: 3 });
      J.handle(d, { type: "journey-choose", node: "0-0", wager: true }, O);
      return d;
    };
    const won = at();
    won.active = finishLevel(won.active!, "win");
    let page = await open(won);
    let v = await look(page);
    expect(v.cards).toHaveLength(4);
    expect(v.all).toContain("赌注赢了");
    expect(v.all).toContain("这四张这一趟已经定了");
    await page.close();
    const lost = at();
    const curse = nameOf(lost.active!.level!.wager!);
    lost.active = finishLevel(lost.active!, "lose");
    page = await open(lost);
    v = await look(page);
    expect(v.title).toBe("这一关没过");
    expect(v.all).toContain("吃了一份干粮");
    expect(v.all).toContain(`赌注「${curse}」还背着`);
    expect(v.food[0]).toBe("2/3");
    expect(v.buttons).toEqual(["重来这一关", "到此为止"]);
    await clickText(page, "重来这一关");
    expect((await sent(page)).map((m) => m.type)).toEqual(["journey-retry"]);
    await page.close();
  });

  it("存档里的旧一趟（v1）：茶歇还是二选一、没过写「再来一次」、点一格直接进（没有赌注）", { timeout: 90_000 }, async () => {
    const old = (more: Partial<Run>) => {
      const d = onMap({});
      const { rations: _r, fine: _f, ...r } = d.active!;
      d.active = { ...r, v: 1, retries: 1, cards: ["undo", "first"], ...more };
      return d;
    };
    let page = await open(old({ phase: "tea", offer: { kind: "tea" } }));
    let v = await look(page);
    expect(v.cols).toEqual([]);
    expect(v.buttons[0]).toBe("多一次「再来一次」");
    expect(v.grades).toEqual([]);
    expect(v.side).toBe("");
    await clickText(page, "多一次「再来一次」");
    expect(await sent(page)).toEqual([{ type: "journey-tea", retry: true, game: "gomoku" }]);
    await page.close();
    page = await open(old({}));
    await page.click("#primer-list button.jr-node.open");
    expect(await sent(page)).toEqual([{ type: "journey-choose", node: "0-0", wager: false, game: "gomoku" }]);
    await page.close();
    const failed = old({});
    J.handle(failed, { type: "journey-choose", node: "0-0" }, O);
    failed.active = finishLevel(failed.active!, "lose");
    page = await open(failed);
    v = await look(page);
    expect(v.buttons[0]).toBe("再来一次（还剩 1 次）");
    expect(v.food).toEqual([]);
    await page.close();
  });
});
