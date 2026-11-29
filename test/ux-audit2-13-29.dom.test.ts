// 侧边栏分页和关主登场（主页签只有「对局 · 棋缘 · 设置」，对局里一行「对话 · 复盘 · 棋录」；对话页她的神色；
// 复盘页下着时这一局的势）、第 29 条（游历关主那一关：上沿朱色书法、盘中竖写「关主」、名字的朱印落到盘角）在真页面上走一遍。
// 纯算的在 ux-audit2-13-29.test.ts。要无头 Chromium（Playwright）：装了才跑，没装（比如 CI）整组跳过。时间一律用 Playwright 的假时钟。
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, readWeb, NO_LIGHT, listenSafe } from "./dom-setup.js";
import { openPage } from "./helpers.js";
import * as J from "../src/journey.js";
import { nodeById } from "../web/journey/map.js";

type Msg = Record<string, unknown>;
/* eslint-disable @typescript-eslint/no-explicit-any */
declare const window: any;
declare const document: any;
type Page = {
  goto(u: string): Promise<unknown>;
  evaluate<T, A = unknown>(fn: ((a: A) => T) | string, arg?: A): Promise<T>;
  waitForFunction(fn: () => unknown, arg?: unknown, o?: unknown): Promise<unknown>;
  click(sel: string): Promise<void>;
  focus(sel: string): Promise<void>;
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
const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: false, adaptSeen: true, game: "gomoku", goSize: 9, goHandicap: 0, talkLevel: "normal", seenNew: [] as string[] };
const WIDE = { width: 1200, height: 780 };
const NARROW = { width: 380, height: 640 };
const COLS = "ABCDEFGHIJKLMNO";
const at = (s: string) => (15 - Number(s.slice(1))) * 15 + COLS.indexOf(s[0]);
const MOVES = ["H8", "H9", "I7", "G9", "G7", "I9", "J6", "F9"].map(at);
const ROW = (id: string, result: string, turns: number) => ({ id, game: "gomoku", startedAt: Date.parse("2026-11-20T20:00:00") - turns * 3600e3, mode: "play", level: "normal", you: "black", result, turns, herSaid: 5, youAsked: 1, reviewed: false });
const RECORDS = { type: "records", offset: 0, total: 2, rows: [ROW("r1", "you", 31), ROW("r2", "her", 22)] };

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("侧边栏分页、关主登场（页面）", () => {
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
  async function open(size = WIDE, prefs: Msg = {}) {
    const page = await browser.newPage({ viewport: size });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await pauseClock(page, new Date("2026-11-24T12:00:01"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await deliver(page, [{ type: "prefs", prefs: { ...PREFS, ...prefs }, talkLevel: "normal" }]);
    await page.clock.runFor(100);
    return page;
  }
  async function inGame(page: Page) {
    await page.evaluate((m) => (window.__boardGamesSetup(m, { you: "black" }), window.__boardGamesHush()), MOVES);
    // 她每手的分析切片跑：走一会儿让分出来
    await page.clock.runFor(3000);
  }
  const shown = (page: Page, sel: string) => page.evaluate((s) => !!document.querySelector(s) && document.querySelector(s).getClientRects().length > 0, sel);

  it("第 13 条：主页签只有「对局 · 棋缘 · 设置」，对局里一行「对话 · 复盘 · 棋录」——页签换成 Esc 菜单（对局那三样各一项），上下键在菜单里挪", async () => {
    const page = await open();
    const row = await page.evaluate(() => [...document.querySelectorAll("#p-game .sub2 [data-sub]")].map((b: any) => b.textContent));
    expect(row).toEqual(["对话", "复盘", "棋录"]);
    await inGame(page);
    await page.evaluate(() => document.getElementById("menubtn").click());
    const items = await page.evaluate(() => [...document.querySelectorAll("#menu [data-go]")].filter((b: any) => !b.hidden).map((b: any) => b.querySelector("span").textContent));
    // 菜单里拿掉了「收起小窗」（它其实是关窗，和右上 × 一样；最小化写进给主线的提案）
    // 「和她说话」那一页并进了右边那张「这一局」，菜单里没有了
    // 用词：接着下 → 续弈、复盘这一局 → 复盘本局
    // 下着时菜单里没有「复盘本局」（以前下着时点进去看这一局的势）
    // 正下着时多一行「暂停」（S）；「对手」一页（AI 的设置，docs/standalone.md §14）
    expect(items).toEqual(["续弈", "暂停", "新局", "棋录", "棋缘", "对手", "设置"]);
    expect(await page.evaluate(() => document.activeElement.dataset.go)).toBe("back");
    await page.keyboard.press("ArrowDown");
    expect(await page.evaluate(() => document.activeElement.dataset.go)).toBe("pause");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowUp");
    // 再往上是最上面那两排（玩法、换棋），上下键在整个菜单里挪
    expect(await page.evaluate(() => document.activeElement.dataset.mm ?? document.activeElement.dataset.mk)).toBeTruthy();
    await page.close();
  }, 30_000);

  it("第 13 条：对话页她的神色（下着才有）；复盘下着时是这一局的势；棋录是以前的；复盘时「对局」亮着", async () => {
    const page = await open();
    // 对话页在菜单「和她说话」里；在右边那张「这一局」里（还没开局时没有那一条）
    await openPage(page, "talk");
    expect(await shown(page, "#mood")).toBe(false);
    await inGame(page);
    await openPage(page, "talk");
    expect(await shown(page, "#mood")).toBe(true);
    expect("静思疑喜急").toContain(await page.evaluate(() => document.getElementById("mood-ch").textContent));
    expect((await page.evaluate(() => document.getElementById("mood-say").textContent)).length).toBeGreaterThan(3);
    // 下着时没有复盘——
    // 以前这里从菜单「复盘本局」进去看这一局的势（一笔水墨的线、转折点）；现在菜单里没有这一项，笺里也没有去复盘的地方
    await openPage(page, "review");
    await page.clock.runFor(100);
    const rv = await page.evaluate(() => ({
      item: (document.querySelector('#menu [data-go="review"]') as any).hidden,
      rv: document.getElementById("chat").classList.contains("rv"),
      head: document.querySelectorAll("#chat-head button").length,
    }));
    expect(rv).toEqual({ item: true, rv: false, head: 0 });
    // 棋录：以前的（从菜单进，那一页没有「对话 · 复盘 · 棋录」那三个字）
    await deliver(page, [RECORDS]);
    await openPage(page, "old");
    await page.clock.runFor(100);
    const log = await page.evaluate(() => ({
      olds: !document.getElementById("olds").hidden,
      feed: document.getElementById("feed").hidden,
      on: document.querySelector("#p-game .sub2 .on")?.textContent,
      rows: document.querySelectorAll("#recs li").length,
      left: document.getElementById("left").textContent,
    }));
    expect(log).toMatchObject({ olds: true, feed: true, on: "棋录", rows: 2, left: "留最近 200 局" });
    expect(await page.evaluate(() => window.__sent.some((m: Msg) => m.type === "records"))).toBe(true);
    // 回到对话（那三个字不在了，从右边那张笺回去）
    await openPage(page, "talk");
    await page.clock.runFor(100);
    expect(await shown(page, "#feed")).toBe(true);
    expect(await shown(page, "#mood")).toBe(true);
    await page.close();
  }, 40_000);

  it("第 13 条：窄窗口底下那一行没有「复盘」；神色挪进对局那一行右边，不另占一行（底下那一行换成菜单，和她说话那一页）", async () => {
    const page = await open(NARROW);
    await inGame(page);
    await openPage(page, "talk");
    await page.clock.runFor(300);
    const m = await page.evaluate(() => ({ inRow: document.getElementById("mood").parentElement.classList.contains("sub2"), shown: document.getElementById("mood").getClientRects().length > 0 }));
    expect(m).toEqual({ inRow: true, shown: true });
    await page.close();
  }, 30_000);

  // —— 第 29 条：五子棋游历第 6 层关主 ——
  async function bossLevel(page: Page) {
    const d = J.emptyJourney();
    d.stats = { ...d.stats, walked: 2, cleared: 1, seriousMax: 2 };
    const o = { at: 1_700_000_000_000, stage: 1, seed: () => 7 };
    (J.handle(d, { type: "journey-start", serious: 0 }, o), J.handle(d, { type: "journey-pick", id: null, drop: null }, o));
    const run = d.active!;
    const path: string[] = [];
    let at0 = run.map.layers[0][0];
    path.push(at0.id);
    for (let l = 1; l < 5; l++) {
      at0 = nodeById(run.map, at0.next[0])!;
      path.push(at0.id);
    }
    d.active = { ...run, at: at0.id, path, phase: "map", offer: null, level: null, cards: [], passed: path.map((id) => ({ node: id, type: nodeById(run.map, id)!.type, ms: 150_000, attempt: 1 })), playMs: path.length * 150_000 } as typeof run;
    const push = () => deliver(page, [{ type: "journey", view: { ...J.journeyView(d, 1), last: null } }]);
    const pump = async () => {
      for (let k = 0; k < 20; k++) {
        const sent: Msg[] = await page.evaluate(() => window.__sent.splice(0));
        const js = sent.filter((m) => typeof m.type === "string" && (m.type as string).startsWith("journey-"));
        if (!js.length) break;
        for (const m of js) {
          const msg = J.parseJourneyMsg(m);
          if (msg) J.handle(d, msg, o);
        }
        await push();
        await page.clock.runFor(60);
      }
    };
    await deliver(page, [{ type: "prefs", prefs: { ...PREFS, tab: "primer", mode: "journey", level: "adaptive" }, talkLevel: "normal" }]);
    await push();
    await page.evaluate(() => window.__boardGamesPrimer.journey());
    await pump();
    await page.evaluate((id) => window.__boardGamesPrimer.test().choose(id), run.map.layers[5][0].id);
    await pump();
    return J.GOMOKU_KIT.bosses.find((b: { id: string }) => b.id === run.boss.id)!.name as string;
  }

  it("第 29 条：关主那一关——上沿朱色书法「关主「…」」；摆好时竖写「关主」，名字的朱印先在大字左下、播完落到盘左上角；侧边栏关主字样朱色", async () => {
    const page = await browser.newPage({ viewport: WIDE });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await pauseClock(page, new Date("2026-11-24T12:00:01"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    const name = await bossLevel(page);
    let mid = false;
    for (let k = 0; k < 300 && !mid; k++) {
      mid = await page.evaluate(() => document.getElementById("bossseal").dataset.at === "mid");
      if (!mid) await page.clock.runFor(10);
    }
    expect(mid).toBe(true);
    await page.clock.runFor(600);
    const during = await page.evaluate(() => ({
      seal: !document.getElementById("bossseal").hidden && document.getElementById("bossseal").dataset.at,
      text: document.getElementById("bossseal").textContent,
      status: document.querySelector("#status .bossname")?.textContent,
      pin: document.querySelector("#status .bosspin")?.textContent,
    }));
    // 名帖上写这位关主的品（web/pins.js 的 bossPinName，从她那一级在梯子上的位置换）
    expect(during).toEqual({ seal: "mid", text: name, status: `关主「${name}」`, pin: expect.stringMatching(/^· (守拙|若愚|斗力|小巧|用智|通幽|具体|坐照|入神)$/) });
    await page.clock.runFor(1500);
    const after = await page.evaluate(() => ({
      at: document.getElementById("bossseal").dataset.at,
      hidden: document.getElementById("bossseal").hidden,
      side: [...document.querySelectorAll("#p-primer .jr-bossname")].map((e: any) => e.textContent),
    }));
    expect(after.at).toBe("corner");
    expect(after.hidden).toBe(false);
    expect(after.side.some((t: string) => t.includes(`关主「${name}」`))).toBe(true);
    await page.close();
  }, 40_000);
});
