// 残局里下对一手（她要应的那种）：你那颗先落下，她那颗等你的落定了再落——两下不在同一刻开始，你那一下不被吞掉。
// 五子棋残局（web/gomoku-puzzle.js）、游历里三种棋的题（journey-view.js、go-journey-view.js、xiangqi-journey-view.js），都走 web/her-lands.js。
// 量法：包一层效果层的 play（window.__boardGamesFeel），记下每一下（不算尾巴）什么时候开始、播多久。
// 要无头 Chromium（Playwright）：装了才跑，没装整组跳过。时间用 Playwright 的假时钟。光影关着，动效照产品默认（要看落下）。
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as J from "../src/journey.js";
import { BANK } from "../src/puzzle.js";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, NO_LIGHT, serveWeb, pw, type Page, type Browser } from "./dom-setup.js";

type Msg = Record<string, unknown>;
/* eslint-disable @typescript-eslint/no-explicit-any */
declare const window: any;

const STAGE = 2;
const O = { at: 0, stage: STAGE, seed: () => 11 };
const KIT = { gomoku: J.GOMOKU_KIT, xiangqi: J.XIANGQI_KIT, go: J.GO_KIT } as const;
type Game = keyof typeof KIT;

function inPuzzle(game: Game, candidates: unknown[]) {
  const d = J.emptyJourney();
  d.stats = { ...d.stats, walked: 3, cleared: 1 };
  J.handle(d, { type: "journey-start", serious: 0, game }, O);
  J.handle(d, { type: "journey-pick", id: null, drop: null, game }, O);
  const to = d.active!.map.layers[1][0].id;
  d.active = { ...d.active!, phase: "level", at: to, path: ["0-0", to], level: { node: to, attempt: 1, spec: { type: "puzzle", elite: false, tier: 2, candidates } as any, log: [], puzzle: null, ms: 0 } };
  return d;
}
// 都是要应的：五子棋 3 手连五，象棋 2 步杀，围棋两手做活
const GM = BANK.find((p) => p.id === "w001")!;
const XQ = J.XQ_BANK.mate.find((p) => p.n === 2)!;
const GO = (J.GO_BANK as any[]).find((p) => p.n >= 2)!;
const goName = (i: number) => "ABCDEFGHJ"[i % 9] + String(9 - Math.floor(i / 9));

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("残局：你那颗先落下，她的等你落定再落（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    browser = (await launchBrowser(pw!.chromium, { lit: false })).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  const deliver = (page: Page, ms: Msg[]) => page.evaluate((list) => list.forEach((m: Msg) => window.__deliver(m)), ms);
  const snap = (page: Page) => page.evaluate(() => window.__boardGamesPrimer.snapshot());

  async function openPage(game: Game, errs: string[]) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 780 } });
    page.on("pageerror", (e) => errs.push(e.message));
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await pauseClock(page, new Date("2026-12-01T12:00:01"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    const prefs = { ...NO_LIGHT, collapsed: false, tab: "primer", mode: "journey", level: "adaptive", adaptOffered: true, adaptSeen: true, game, talkLevel: "normal", primerSeen: { xiangqi: true, go: true } };
    await deliver(page, [{ type: "prefs", prefs, talkLevel: "normal" }]);
    return page;
  }

  /** 从现在起记下效果层的每一下（不算尾巴）：{ t, dur }。 */
  const record = (page: Page) =>
    page.evaluate(() => {
      const f = window.__boardGamesFeel;
      const plays: { t: number; dur: number; lead: boolean }[] = (window.__plays = []);
      const play = f.play.bind(f);
      f.play = (e: any) => {
        if (!e.tail) plays.push({ t: performance.now(), dur: e.dur, lead: !!e.lead });
        return play(e);
      };
    });

  /** 下了那一手以后：至少两下（你的、她的）；她那一下开始时你那一下已经播完（留 1 帧的余地）。 */
  async function expectStaged(page: Page) {
    await page.clock.runFor(4000);
    const plays: { t: number; dur: number }[] = await page.evaluate(() => window.__plays);
    expect(plays.length, "你那颗、她那颗各一下").toBeGreaterThanOrEqual(2);
    const [mine, hers] = plays;
    expect(hers.t - mine.t, "两下不在同一刻开始").toBeGreaterThan(0);
    expect(hers.t, "她那一下等你那一下播完").toBeGreaterThanOrEqual(mine.t + mine.dur - 20);
  }

  async function journey(game: Game, d: J.JourneyData, move: string) {
    const errs: string[] = [];
    const page = await openPage(game, errs);
    const view = { type: "journey", game, view: { ...J.journeyView(d, STAGE, KIT[game]), last: null } };
    await deliver(page, [view]);
    await page.evaluate((g) => window.__boardGamesPrimer.journey(g), game);
    await deliver(page, [view]);
    for (let k = 0; k < 200 && (await snap(page)).level?.state !== "ready"; k++) await page.clock.runFor(50);
    expect((await snap(page)).level?.state).toBe("ready");
    await page.clock.runFor(2000);
    await record(page);
    await page.evaluate((x) => window.__boardGamesPrimer.test().tap(x), move);
    await expectStaged(page);
    const l = (await snap(page)).level;
    expect(l.oops ?? null, "这一手是对的").toBeNull();
    expect(l.state).toBe("ready");
    expect(errs).toEqual([]);
    await page.close();
  }

  it("五子棋残局（玩法「残局」）；做完了连五那一手是「敲」", { timeout: 120_000 }, async () => {
    const errs: string[] = [];
    const page = await openPage("gomoku", errs);
    await page.evaluate(() => window.__boardGamesPrimer.puzzle("page"));
    await page.evaluate((p) => window.__deliver({ type: "puzzle", view: { level: p.level, done: 0, own: 0, total: 1, puzzle: p, brk: false } }), GM as any);
    for (let k = 0; k < 200 && (await snap(page)).state !== "ready"; k++) await page.clock.runFor(50);
    expect((await snap(page)).state).toBe("ready");
    await page.clock.runFor(2000);
    await record(page);
    await page.evaluate((x) => window.__boardGamesPrimer.test().tap(x), GM.first);
    await expectStaged(page);
    expect((await snap(page)).played.length).toBe(2);
    // 照主线下完：连成五的那一手是「关键一手 +「敲」」（效果层上 lead 的那一下），同对弈
    const line = GM.line.split(" ");
    for (let k = 2; k < line.length; k += 2) {
      await page.evaluate((x) => window.__boardGamesPrimer.test().tap(x), line[k]);
      await page.clock.runFor(4000);
    }
    expect((await snap(page)).state).toBe("done");
    const plays: { lead: boolean }[] = await page.evaluate(() => window.__plays);
    expect(plays.some((p) => p.lead), "连成五那一下敲").toBe(true);
    expect(errs).toEqual([]);
    await page.close();
  });

  it("游历：五子棋的题", { timeout: 120_000 }, () => journey("gomoku", inPuzzle("gomoku", [GM]), GM.first));
  it("游历：象棋的题", { timeout: 120_000 }, () => journey("xiangqi", inPuzzle("xiangqi", [XQ]), XQ.first));
  it("游历：围棋的题", { timeout: 120_000 }, () => journey("go", inPuzzle("go", [GO]), goName(GO.first)));
});
