// 游历里的题做错了：象棋、围棋以前错了盘面马上回到题面，
// 只在旁边写一句；现在盘上摆着你那一步和她的应手，停着等你点一下、回车或 Esc 才回题面（同五子棋，test/journey-puzzle-wrong.dom.test.ts）。
// web/xiangqi-journey-view.js、web/go-journey-view.js 的 showOops / dropOops。
// 要无头 Chromium（Playwright）：装了才跑，没装（比如 CI）整组跳过。时间用 Playwright 的假时钟。光影关着、减少动效。
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as J from "../src/journey.js";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, readWeb, NO_LIGHT, listenSafe } from "./dom-setup.js";

type Msg = Record<string, unknown>;
/* eslint-disable @typescript-eslint/no-explicit-any */
declare const window: any;
declare const document: any;
type Page = {
  goto(u: string): Promise<unknown>;
  on(ev: "pageerror", fn: (e: Error) => void): void;
  evaluate<T, A = unknown>(fn: (a: A) => T, arg?: A): Promise<T>;
  waitForFunction(fn: () => unknown, arg?: unknown, o?: unknown): Promise<unknown>;
  clock: { install(o?: unknown): Promise<void>; pauseAt(t: Date): Promise<void>; runFor(ms: number): Promise<void> };
  emulateMedia(o: { reducedMotion: "reduce" | "no-preference" }): Promise<void>;
  keyboard: { press(k: string): Promise<void> };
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
const STAGE = 2;
const O = { at: 0, stage: STAGE, seed: () => 11 };
const KIT = { gomoku: J.GOMOKU_KIT, xiangqi: J.XIANGQI_KIT, go: J.GO_KIT } as const;
type Game = keyof typeof KIT;

/** 一趟走到第 2 层的一道题（候选题自己给）。 */
function inPuzzle(game: Game, candidates: unknown[], puzzle: string | null = null, log: unknown[] = []) {
  const d = J.emptyJourney();
  d.stats = { ...d.stats, walked: 3, cleared: 1 };
  J.handle(d, { type: "journey-start", serious: 0, game }, O);
  J.handle(d, { type: "journey-pick", id: null, drop: null, game }, O);
  const to = d.active!.map.layers[1][0].id;
  d.active = { ...d.active!, phase: "level", at: to, path: ["0-0", to], level: { node: to, attempt: 1, spec: { type: "puzzle", elite: false, tier: 2, candidates } as any, log, puzzle, ms: 0 } };
  return d;
}
// 象棋：一道 2 步杀，n 改成 1——1 步杀不了，再证证不过（和「带卡证不过」走同一条路，会先报 journey-bad）
const XQ2 = J.XQ_BANK.mate.find((p) => p.n === 2)!;
// （id 照旧是题库里的另一道：插件照 id 找得到它，定过这道时走的是「定过的那道证不过了」那条路）
const XQ_DEAD = { ...J.XQ_BANK.mate.filter((p) => p.n === 2)[1], n: 1 };
// 五子棋：w001（3 手连五）证得过；w002 把 n 改成 1，证不过
const GM_OK = J.BANK.find((p) => p.id === "w001")!;
const GM_DEAD = { ...J.BANK.find((p) => p.id === "w002")!, n: 1 };

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("游历：象棋、围棋的题做错了，摆着过程等你点（页面）", () => {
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
  const view = (d: J.JourneyData, game: Game) => ({ type: "journey", game, view: { ...J.journeyView(d, STAGE, KIT[game]), last: null } });
  const snap = (page: Page) => page.evaluate(() => window.__boardGamesPrimer.snapshot());
  const sentAll = (page: Page) => page.evaluate(() => window.__sent.filter((m: any) => typeof m.type === "string" && m.type.startsWith("journey-")));
  const sent = (page: Page) => page.evaluate(() => window.__sent.filter((m: any) => typeof m.type === "string" && m.type.startsWith("journey-")).map((m: any) => m.type));
  const shown = (page: Page) => page.evaluate(() => ({ board: !document.getElementById("board").hidden, list: !document.getElementById("primer-list").hidden }));

  /** 照插件的顺序：先推「在一关里」的 view（页面开着别的页），再进游历（页面发 journey-open），插件再推一份。 */
  async function open(d: J.JourneyData, game: Game, errs: string[]) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 780 } });
    page.on("pageerror", (e) => errs.push(e.message));
    await page.emulateMedia({ reducedMotion: "reduce" });
    await pauseClock(page, new Date("2026-11-28T12:00:01"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    const prefs = { ...NO_LIGHT, collapsed: false, tab: "primer", mode: "journey", level: "adaptive", adaptOffered: true, adaptSeen: true, game, talkLevel: "normal", primerSeen: { xiangqi: true, go: true } };
    await deliver(page, [{ type: "prefs", prefs, talkLevel: "normal" }]);
    await deliver(page, [view(d, game)]);
    await page.evaluate((g) => window.__boardGamesPrimer.journey(g), game);
    await deliver(page, [view(d, game)]);
    return page;
  }
  const settle = async (page: Page, until: (s: any) => boolean) => {
    for (let k = 0; k < 200 && !until(await snap(page)); k++) await page.clock.runFor(50);
  };
  const lvl = async (page: Page) => (await snap(page)).level;

  /** 挨个试着法，找一步「合法但不对」的：走了以后摆出过程（oops）。走对了、下不了的换下一步（重开一页）。 */
  async function wrongIn(game: Game, d: J.JourneyData, tries: string[]) {
    for (const t of tries) {
      const errs: string[] = [];
      const page = await open(d, game, errs);
      await settle(page, (s) => s.level?.state === "ready");
      await page.evaluate((x) => window.__boardGamesPrimer.test().tap(x), t);
      await settle(page, (s) => s.level?.state === "ready" || s.level?.state?.startsWith("over"));
      const l = await lvl(page);
      if (l.oops) return { page, errs, move: t };
      await page.close();
    }
    return null;
  }

  async function check(game: Game, d: J.JourneyData, tries: string[]) {
    const hit = await wrongIn(game, d, tries);
    expect(hit, `${game}：几步里总有一步是错的`).not.toBeNull();
    const { page, errs } = hit!;
    // 减少动效：一下子摆到最后（你那一步 + 她的应手）
    let l = await lvl(page);
    expect(l.oops.step).toBe(l.oops.frames - 1);
    expect(l.moves).toEqual([]);
    // 不自己回去：过多久都摆着
    await page.clock.runFor(10_000);
    expect((await lvl(page)).oops).not.toBeNull();
    // 回车回题面
    await page.evaluate(() => document.getElementById("board").focus());
    await page.keyboard.press("Enter");
    await page.clock.runFor(50);
    l = await lvl(page);
    expect(l.oops).toBeNull();
    expect(l.state).toBe("ready");
    expect(errs).toEqual([]);
    await page.close();
  }

  it("象棋：错一步——盘上摆着你那一步和她的应手，不自己回去；回车回题面", { timeout: 240_000 }, async () => {
    // 2 步杀：随便几步开局的走法多半不对
    await check("xiangqi", inPuzzle("xiangqi", [XQ2]), ["a0a1", "i0i1", "a3a4", "c3c4", "g3g4", "e3e4", "h0g2", "b0c2"]);
  });

  it("围棋：错一手——盘上摆着你那一手和她的应手，不自己回去；回车回题面", { timeout: 240_000 }, async () => {
    const p = J.GO_BANK[0] as any;
    // 题里亮着的那一块（region）里的空点：走对的那一两点之外，多半是错的
    const stones = new Set([...(p.black ?? []), ...(p.white ?? [])]);
    const names = (p.region as number[]).filter((i) => !stones.has(i)).map((i) => "ABCDEFGHJ"[i % 9] + String(9 - Math.floor(i / 9)));
    await check("go", inPuzzle("go", [p]), names.slice(0, 8));
  });
});
