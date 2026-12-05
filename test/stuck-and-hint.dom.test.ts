// 两件事在真页面上走一遍：
// 一、「她在想」的三个点每条路都收得掉：她还在说时切走棋种（封盘）、开窗时摆回存下来的「本局」。
// 二、指点里她点给你的那一步不再问「确定吗？」。拦不拦的那把尺子在这里换成「步步都拦」，看得出放过的只有提示的那一步。
// 要无头 Chromium（Playwright）：装了才跑。时间一律用假时钟（pauseClock）。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, NO_LIGHT, serveWeb, pw, type Page, type Browser } from "./dom-setup.js";
import { clickKind } from "./helpers.js";

type Msg = Record<string, unknown>;
declare const window: any;
declare const document: any;

const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", goSize: 9, goHandicap: 0, goPlace: "one", sides: { gomoku: "first", go: "first", xiangqi: "first" } };

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("她在想收得掉、照提示走不再问（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    browser = (await launchBrowser(pw!.chromium)).browser;
  }, 60_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  /** 开一页；patch：[文件名, 原文, 换成]。 */
  async function open(prefs: Msg = {}, patch?: [string, string, string]) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 860 } });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await pauseClock(page, new Date("2026-11-28T21:00:01+08:00"));
    if (patch) {
      const [file, from, to] = patch;
      const src = readFileSync(join(__dirname, "..", "web", file), "utf8");
      expect(src).toContain(from);
      await (page as any).route(`**/${file}`, (route: any) => route.fulfill({ contentType: "text/javascript", body: src.replace(from, to) }));
    }
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await deliver(page, { type: "prefs", prefs: { ...PREFS, ...prefs }, talkLevel: "normal" });
    return page;
  }
  /** 照真的那样开一局（新局笺的「开始」）：分析跟着排上。 */
  async function start(page: Page, kind: "go" | "xiangqi") {
    await clickKind(page, "gomoku");
    await clickKind(page, kind);
    await page.evaluate(() => document.getElementById("sheet-go").click());
    await page.clock.runFor(2000);
  }
  const deliver = (page: Page, m: Msg) => page.evaluate((x: Msg) => window.__deliver(x), m);
  const dots = (page: Page) => page.evaluate(() => document.querySelectorAll("#feed .think").length);
  const feed = (page: Page) => page.evaluate(() => document.getElementById("feed").textContent as string);
  const C15 = "ABCDEFGHIJKLMNO";
  const at15 = (n: string) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
  const OPENING = ["H8", "H9", "I7", "G9"].map(at15);

  it.each([
    ["说完了", { text: "这一手稳。", via: "model" }, true],
    ["撤掉了", { text: null, dropped: true }, false],
  ])("她还在说时切到别的棋，%s：切回来没有三个点", async (_name, end, kept) => {
    const page = await open();
    await page.evaluate((m: number[]) => (window.__boardGamesSetup(m, { you: "black" }), window.__boardGamesHush()), OPENING);
    await deliver(page, { type: "her", id: "t1", kind: "asked", thinking: true, turn: 4 });
    expect(await dots(page)).toBe(1);
    await clickKind(page, "go");
    await page.clock.runFor(500);
    await deliver(page, { type: "her", id: "t1", kind: "asked", done: true, turn: 4, ...end });
    await clickKind(page, "gomoku");
    await page.clock.runFor(500);
    expect(await dots(page)).toBe(0);
    expect((await feed(page)).includes("这一手稳。")).toBe(kept);
    await page.close();
  }, 60_000);

  it("开窗摆回存下来的「本局」：存的那一刻还在想的不再带着三个点", async () => {
    const page = await open();
    const saved = [
      { kind: "you", text: "这步怎么样", via: "sidebar" },
      { kind: "her", id: "t1", text: "", thinking: true },
      { kind: "her", id: "t2", text: "开阵。", lead: "开阵。", thinking: true },
    ];
    await deliver(page, { type: "seals", seals: { gomoku: { v: 1, moves: OPENING, you: "black", mode: "play", level: "normal", feed: saved } } });
    await page.clock.runFor(500);
    expect(await feed(page)).toContain("开阵。");
    expect(await dots(page)).toBe(0);
    await page.close();
  }, 60_000);

  it("五子棋：提示点的那一手直接落；别的照样问", async () => {
    const page = await open({ mode: "guide" }, ["gomoku-play.js", "const CONFIRM_DIFF = 35;", "const CONFIRM_DIFF = -1;"]);
    await page.evaluate((m: number[]) => (window.__boardGamesSetup(m, { you: "black", mode: "guide" }), window.__boardGamesHush()), OPENING);
    await page.focus("#board");
    await page.keyboard.press("h");
    const hints = () => page.evaluate(() => window.__boardGames().hints as number[]);
    for (let k = 0; k < 300 && !(await hints())?.length; k++) await page.clock.runFor(20);
    const [first] = await hints();
    await page.evaluate((c: number) => window.__boardGamesTry(c), first);
    for (let k = 0; k < 300 && (await page.evaluate(() => window.__boardGames().moves)) === 4; k++) await page.clock.runFor(20);
    expect(await page.evaluate(() => window.__boardGames())).toMatchObject({ slip: false });
    expect(await page.evaluate(() => window.__boardGames().moves)).toBeGreaterThan(4);
    await page.close();
  }, 60_000);

  it("围棋：提示点的那一手直接落；别的照样问", async () => {
    const page = await open({ game: "go", mode: "guide" }, ["go-analysis.js", "export function shouldIntercept(t) {", "export function shouldIntercept(t) {\n  return true;"]);
    await start(page, "go");
    const go = () => page.evaluate(() => window.__boardGamesGo.snapshot());
    await page.focus("#board");
    await page.keyboard.press("h");
    for (let k = 0; k < 500 && !(await go()).hints.length; k++) await page.clock.runFor(20);
    const { hints, moves } = await go();
    const other = [0, 1, 2, 3].find((c) => !hints.includes(c))!;
    await page.evaluate((c: number) => window.__boardGamesGo.try(c), other);
    expect(await page.evaluate(() => window.__boardGames().slip)).toBe(true);
    await page.evaluate(() => (document.getElementById("slip-back") as any).click());
    await page.evaluate((c: number) => window.__boardGamesGo.try(c), hints[0]);
    expect(await page.evaluate(() => window.__boardGames().slip)).toBe(false);
    expect((await go()).moves).toBeGreaterThan(moves);
    await page.close();
  }, 60_000);

  it("象棋：提示点的那一步直接走", async () => {
    const page = await open({ game: "xiangqi", mode: "guide" }, ["xiangqi-analysis.js", "export function shouldIntercept(ply) {", "export function shouldIntercept(ply) {\n  return true;"]);
    await start(page, "xiangqi");
    const xq = () => page.evaluate(() => window.__boardGames().xiangqi);
    // 开局库里的那几步本来就不拦：提示点的如果在库里，这一条照样过
    await page.keyboard.press("h");
    for (let k = 0; k < 500 && !(await xq())?.hints.length; k++) await page.clock.runFor(20);
    const before = await xq();
    const move = before.hints[0] as number;
    await page.evaluate((m: number) => window.__boardGamesXqTry(m & 127, m >> 7), move);
    for (let k = 0; k < 300 && (await xq()).moves === before.moves; k++) await page.clock.runFor(20);
    expect(await page.evaluate(() => window.__boardGames().slip)).toBe(false);
    expect((await xq()).moves).not.toBe(before.moves);
    await page.close();
  }, 60_000);
});
