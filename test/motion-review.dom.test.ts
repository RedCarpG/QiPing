// 复盘一步步走在真页面上（三种棋）：往后一手新的那颗在效果层上落定、往回那颗淡掉，播完棋盘和直接跳过去画的一模一样；
// 连按时每一步把上一步直接到最后、不排队；一次跳几手直接换；「少」短、「关」不播；静着不排 rAF。
// 「本局」记谱里正看着的那一手的底色滑到新的一手（web/review/page.js 的 slideOn）。
// 要无头 Chromium（Playwright）：装了才跑，没装整组跳过。时间用 Playwright 的假时钟（pauseClock）。光影关着。
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, NO_LIGHT, serveWeb, pw, type Page, type Browser } from "./dom-setup.js";
import { G9_LOSSES, G9_MARGIN, G9_MOVES, G9_SCORES } from "./go-g4-game.js";

type Msg = Record<string, unknown>;
declare const window: any;
declare const document: any;
declare const getComputedStyle: any;

const BASE = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, talkLevel: "normal", afterTalk: true };
const LEFT = { type: "left", available: true, left: { round: 4, day: 71, dayMax: 100, low: false, ready: true, level: "normal" } };
const START = new Date(2026, 10, 17, 21, 40).getTime();

const C15 = "ABCDEFGHIJKLMNO";
const at15 = (n: string) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
const GM = ["H8", "H9", "I7", "G9", "G7", "I9", "J6", "F9", "K5", "E8"].map(at15);
const GREC = {
  id: "20261117-214000-aa01",
  meta: { game: "gomoku", mode: "play", level: "normal", you: "black", result: "her", resigned: true, herColor: "white", turns: GM.length, startedAt: START },
  moves: GM.map((cell, k) => ({ cell, t: k, by: k % 2 ? "her" : "you", score: 0, diff: 0 })),
  talk: [],
};
const iccs = (t: string) => (t.charCodeAt(0) - 97 + Number(t[1]) * 9) | ((t.charCodeAt(2) - 97 + Number(t[3]) * 9) << 7);
// 象棋：第 16 步车吃车（b3b0）
const XG = "h2e2 h9g7 h0g2 i9h9 i0h0 b9c7 c3c4 g6g5 h0h6 g7f5 g2e1 f5g7 b0c2 b7b3 a0b0 b3b0 h6h0 a9b9".split(" ").map(iccs);
const XREC = {
  id: "20261117-214000-aa02",
  meta: { game: "xiangqi", mode: "play", level: "normal", you: "red", result: "her", resigned: true, turns: XG.length, startedAt: START },
  moves: XG.map((cell, k) => ({ cell, by: k % 2 ? "her" : "you", score: 0, diff: 0 })),
  talk: [],
};
// 围棋 9 路：第 40 手她提 5 子
const WREC = {
  id: "20261117-214000-aa03",
  meta: { game: "go", size: 9, handicap: 0, komi: 7.5, mode: "play", level: "normal", you: "black", result: G9_MARGIN > 0 ? "you" : "her", margin: G9_MARGIN, dead: [], turns: G9_MOVES.length, startedAt: START },
  moves: G9_MOVES.map((cell, k) => ({ cell, by: k % 2 ? "her" : "you", score: G9_SCORES[k], diff: k % 2 ? null : (G9_LOSSES[k] ?? null) })),
  talk: [],
};
const RECS = { gomoku: GREC, xiangqi: XREC, go: WREC } as const;
type Game = keyof typeof RECS;
const sq = (t: string) => t.charCodeAt(0) - 97 + Number(t[1]) * 9;

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("复盘一步步走、记谱底色跟着滑（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    browser = (await launchBrowser(pw!.chromium, { lit: false })).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  /** 从棋录打开一局、进复盘、停到第 at 手（一次跳过去，不播），效果都收掉。 */
  async function open(game: Game, at: number, motion?: "less" | "off") {
    const page = await browser.newPage({ viewport: { width: 1200, height: 780 } });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await pauseClock(page, new Date("2026-11-28T21:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    const rec = RECS[game];
    const prefs = { ...BASE, game, ...(game === "go" ? { goSize: 9 } : {}), ...(game === "xiangqi" ? { xqSide: "red" } : {}), sides: { gomoku: "first", go: "first", xiangqi: "first" }, ...(motion ? { motion } : {}) };
    await page.evaluate(([p, l]: Msg[]) => [{ type: "prefs", prefs: p, talkLevel: "normal" }, l].forEach((m) => window.__deliver(m)), [prefs, LEFT]);
    const row = { id: rec.id, game, ...(game === "go" ? { size: 9 } : {}), you: (rec.meta as any).you, result: rec.meta.result, turns: rec.moves.length, startedAt: START, mode: "play", level: "normal", herSaid: 0, youAsked: 0, reviewed: true };
    await page.evaluate(([r, rc]: Msg[]) => [{ type: "records", offset: 0, total: 1, rows: [r] }, { type: "record", record: rc }].forEach((m) => window.__deliver(m)), [row, rec] as Msg[]);
    if (!(await page.evaluate(() => !!window.__boardGames().review))) await page.click("#act1");
    expect(await page.evaluate(() => !!window.__boardGames().review)).toBe(true);
    // 复盘的补算（每个局面切片跑）在假时钟下一口气跑完要很久，这里用不着：停掉、不再起
    await page.evaluate('import("/page-state.js").then(({ S }) => { S.review.busy?.(); S.review.busy = () => {}; })');
    await page.clock.runFor(100);
    await page.evaluate((k: number) => window.__boardGamesAt(k), at);
    await page.clock.runFor(800);
    await page.evaluate(() => (window.__boardGamesRetrySkip(), window.__boardGamesFeel.finish()));
    // 鼠标挪到左上那枚按钮上（不在桌面上，手上不拿子）
    const b = await (await page.$("#menubtn"))?.boundingBox();
    await page.mouse.move(b ? b.x + b.width / 2 : 2, b ? b.y + b.height / 2 : 2);
    await page.clock.runFor(600);
    return page;
  }
  const go = (page: Page, k: number) => page.evaluate((n: number) => window.__boardGamesAt(n), k);
  const fx = (page: Page) =>
    page.evaluate(() => {
      const f = window.__boardGamesFeel;
      return { busy: f.busy() as boolean, left: f.remaining() as number, lifted: [...window.__boardGamesLifted()].sort((a: number, b: number) => a - b) as number[] };
    });
  const board = (page: Page): Promise<string> => page.evaluate(() => document.getElementById("board").toDataURL());
  /** 效果层上还有没有画着的（不透明的像素数）。 */
  const fxInk = (page: Page): Promise<number> =>
    page.evaluate(() => {
      const c = document.getElementById("fx");
      const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i]) n++;
      return n;
    });

  it.each([
    ["gomoku", 2, [GM[2]]],
    ["go", 39, [G9_MOVES[39]]],
    ["xiangqi", 15, [sq("b0")]],
  ] as const)("%s：往后一手在效果层上播（不过 0.16 秒），播完和直接跳过去画的一模一样；往回一手也播；一次跳几手直接换", { timeout: 120_000 }, async (game, k, held) => {
    const page = await open(game, k);
    expect((await fx(page)).busy).toBe(false);
    await go(page, k + 1);
    let s = await fx(page);
    expect(s.busy).toBe(true);
    expect(s.left).toBeGreaterThan(0);
    expect(s.left).toBeLessThanOrEqual(160);
    expect(s.lifted).toEqual([...held]);
    await page.clock.runFor(200);
    s = await fx(page);
    expect([s.busy, s.lifted]).toEqual([false, []]);
    // 手数淡完
    await page.clock.runFor(500);
    expect(await fxInk(page)).toBe(0);
    const played = await board(page);
    // 跳两手再跳回来（一次几手：不播）
    await go(page, k + 3);
    expect((await fx(page)).busy).toBe(false);
    await go(page, k + 1);
    expect((await fx(page)).busy).toBe(false);
    await page.clock.runFor(700);
    expect(await board(page)).toBe(played);
    // 往回一手
    await go(page, k);
    s = await fx(page);
    expect(s.busy).toBe(true);
    expect(s.left).toBeLessThanOrEqual(160);
    await page.clock.runFor(200);
    expect((await fx(page)).busy).toBe(false);
    await page.close();
  });

  it("按住方向键连走：每一步把上一步直接到最后，效果层上只有这一步、不排队", { timeout: 120_000 }, async () => {
    const page = await open("gomoku", 1);
    await page.focus("#board");
    await page.keyboard.press("ArrowRight");
    await page.clock.runFor(40);
    expect((await fx(page)).lifted).toEqual([GM[1]]);
    await page.keyboard.press("ArrowRight");
    let s = await fx(page);
    expect(s.lifted).toEqual([GM[2]]);
    expect(s.left).toBe(160);
    await page.clock.runFor(20);
    await page.keyboard.press("ArrowRight");
    s = await fx(page);
    expect(s.lifted).toEqual([GM[3]]);
    expect(s.left).toBe(160);
    expect(await page.evaluate(() => window.__boardGames().review.at)).toBe(4);
    await page.clock.runFor(200);
    expect((await fx(page)).busy).toBe(false);
    await page.close();
  });

  it("「少」：只淡、0.1 秒；「关」：不播、直接是最后的样子", { timeout: 120_000 }, async () => {
    const less = await open("xiangqi", 15, "less");
    await go(less, 16);
    const s = await fx(less);
    expect(s.busy).toBe(true);
    expect(s.left).toBeLessThanOrEqual(100);
    await less.clock.runFor(120);
    expect((await fx(less)).busy).toBe(false);
    await less.close();
    const off = await open("gomoku", 2, "off");
    await go(off, 3);
    expect(await fx(off)).toEqual({ busy: false, left: 0, lifted: [] });
    expect(await fxInk(off)).toBe(0);
    await off.close();
  });

  it("走完一手静着：不排 rAF", { timeout: 120_000 }, async () => {
    const page = await open("go", 20);
    await go(page, 21);
    await page.clock.runFor(1000);
    await page.evaluate(() => {
      window.__rafN = 0;
      const raf = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = (fn: any) => (window.__rafN++, raf(fn));
    });
    // 杯子上的热气是常驻的小动画，不算
    const n = () => page.evaluate(() => (window.__rafN as number) - ((window as any).__boardGamesSteam?.().requests ?? 0));
    const n0 = await n();
    await page.clock.runFor(3000);
    expect(await n()).toBe(n0);
    await page.close();
  });

  /** 记谱：滑着的那一块、记谱上的类、亮着的那一手是第几个按钮。 */
  const rec = (page: Page) =>
    page.evaluate(() => {
      const ol = document.getElementById("rv-points");
      const bs = [...ol.querySelectorAll("button.mv")];
      return { ghost: ol.querySelectorAll(":scope > li.mv-hi").length, slide: ol.classList.contains("slide"), fade: ol.classList.contains("fade"), on: bs.findIndex((b: any) => b.classList.contains("on")) + 1 };
    });

  it("「本局」记谱：换一手底色从旧的那一手滑过去（0.15 秒），到了就撤掉那一块；「少」淡出来；「关」直接换", { timeout: 120_000 }, async () => {
    const page = await open("xiangqi", 15);
    // 整局记谱（不只看转折点）
    await page.evaluate(() => {
      const b = document.querySelector("#rv-only");
      if (b?.classList.contains("on")) b.click();
    });
    await page.clock.runFor(100);
    await go(page, 16);
    let r = await rec(page);
    expect([r.ghost, r.slide]).toEqual([1, true]);
    // 滑着的那一块从旧的那一手出发、往新的那一手去
    const g = await page.evaluate(() => {
      const ol = document.getElementById("rv-points");
      const el = ol.querySelector(":scope > li.mv-hi");
      return { tr: el.style.transform, transition: getComputedStyle(el).transitionDuration };
    });
    expect(g.tr).toMatch(/^translate\(/);
    expect(g.transition).toContain("0.15s");
    await page.clock.runFor(200);
    r = await rec(page);
    expect([r.ghost, r.slide]).toEqual([0, false]);
    expect(r.on).toBeGreaterThan(0);
    await page.close();

    const less = await open("xiangqi", 15, "less");
    await go(less, 16);
    r = await rec(less);
    expect([r.ghost, r.fade]).toEqual([0, true]);
    await less.clock.runFor(200);
    expect((await rec(less)).fade).toBe(false);
    await less.close();

    const off = await open("xiangqi", 15, "off");
    await go(off, 16);
    r = await rec(off);
    expect([r.ghost, r.slide, r.fade]).toEqual([0, false, false]);
    await off.close();
  });
});
