// 指点局下着时退出指点（棋盘边的「退出指点」、拦下来那张小笺上的那个）：先问一句，退了这一盘接着下，
// 她照平常那一档、不再拦，偏好改回对弈，插件收到 guide-off；终局还按指点局记、带 guideOff。
// 拦不拦的那把尺子换成「步步都拦」，好看出退了以后不拦。要无头 Chromium（Playwright）：装了才跑。时间一律用假时钟（pauseClock）。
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

const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "guide", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", goSize: 9, goHandicap: 0, goPlace: "one", sides: { gomoku: "first", go: "first", xiangqi: "first" } };

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("退出指点（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    browser = (await launchBrowser(pw!.chromium)).browser;
  }, 60_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  /** 开一页；patch：[文件名, 原文, 换成]。 */
  async function open(prefs: Msg, patch: [string, string, string]) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 860 } });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await pauseClock(page, new Date("2026-11-28T21:00:01+08:00"));
    const [file, from, to] = patch;
    const src = readFileSync(join(__dirname, "..", "web", file), "utf8");
    expect(src).toContain(from);
    await (page as any).route(`**/${file}`, (route: any) => route.fulfill({ contentType: "text/javascript", body: src.replace(from, to) }));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await deliver(page, { type: "prefs", prefs: { ...PREFS, ...prefs }, talkLevel: "normal" });
    return page;
  }
  const deliver = (page: Page, m: Msg) => page.evaluate((x: Msg) => window.__deliver(x), m);
  const sent = (page: Page, type: string) => page.evaluate((t: string) => window.__sent.filter((m: Msg) => m.type === t), type);
  const shown = (page: Page, id: string) => page.evaluate((x: string) => !document.getElementById(x).hidden && document.getElementById(x).getClientRects().length > 0, id);
  const text = (page: Page, id: string) => page.evaluate((x: string) => document.getElementById(x).textContent as string, id);
  const click = (page: Page, id: string) => page.evaluate((x: string) => document.getElementById(x).click(), id);
  const C15 = "ABCDEFGHIJKLMNO";
  const at15 = (n: string) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
  const OPENING = ["H8", "H9", "I7", "G9"].map(at15);

  it("五子棋：拦下来的小笺上退出指点，先问一句；退了收回那一手、不再拦，悔棋按那一档算，偏好改回对弈", async () => {
    const page = await open({}, ["gomoku-play.js", "const CONFIRM_DIFF = 35;", "const CONFIRM_DIFF = -1;"]);
    await page.evaluate((m: number[]) => (window.__boardGamesSetup(m, { you: "black", mode: "guide" }), window.__boardGamesHush()), OPENING);
    await page.clock.runFor(300);
    expect(await shown(page, "act5")).toBe(true);
    expect(await text(page, "act2")).toBe("提示");
    await page.evaluate((c: number) => window.__boardGamesTry(c), at15("A1"));
    for (let k = 0; k < 300 && !(await page.evaluate(() => window.__boardGames().slip)); k++) await page.clock.runFor(20);
    expect(await shown(page, "slip-leave")).toBe(true);
    await click(page, "slip-leave");
    expect(await shown(page, "confirm")).toBe(true);
    expect(await text(page, "confirm-yes")).toBe("退出指点");
    // 「接着指点」：什么都不变
    await click(page, "confirm-no");
    expect(await page.evaluate(() => window.__boardGames().mode)).toBe("guide");
    await click(page, "slip-leave");
    await click(page, "confirm-yes");
    await page.clock.runFor(100);
    const g = await page.evaluate(() => window.__boardGames());
    expect(g).toMatchObject({ mode: "play", slip: false, moves: 4 });
    expect(await shown(page, "act5")).toBe(false);
    expect(await text(page, "act2")).toBe("认负");
    expect(await text(page, "act1")).toBe("悔棋（3）");
    expect(await sent(page, "guide-off")).toEqual([{ type: "guide-off", game: "gomoku" }]);
    expect((await sent(page, "prefs")).at(-1)).toMatchObject({ prefs: { mode: "play" } });
    // 不再拦：随便下一手直接落
    await page.evaluate((c: number) => window.__boardGamesTry(c), at15("A1"));
    await page.clock.runFor(100);
    expect(await page.evaluate(() => window.__boardGames())).toMatchObject({ slip: false, moves: 5 });
    // 终局还按指点局记，带 guideOff
    await page.evaluate(() => window.__boardGamesEnd({ youResigned: true }));
    await page.clock.runFor(300);
    expect((await sent(page, "game-end")).at(-1)).toMatchObject({ mode: "guide", guideOff: true });
    await page.close();
  }, 60_000);

  it("围棋：棋盘边的「退出指点」；退了她照平常那一档（认真），不再拦", async () => {
    const page = await open({ game: "go" }, ["go-analysis.js", "export function shouldIntercept(t) {", "export function shouldIntercept(t) {\n  return true;"]);
    await clickKind(page, "gomoku");
    await clickKind(page, "go");
    await page.evaluate(() => document.getElementById("sheet-go").click());
    await page.clock.runFor(2000);
    const go = () => page.evaluate(() => window.__boardGamesGo.snapshot());
    expect(await shown(page, "act5")).toBe(true);
    await click(page, "act5");
    await click(page, "confirm-yes");
    await page.clock.runFor(100);
    expect(await go()).toMatchObject({ mode: "play", level: "normal" });
    expect(await shown(page, "act5")).toBe(false);
    expect(await sent(page, "guide-off")).toEqual([{ type: "guide-off", game: "go" }]);
    const { moves } = await go();
    // 落了以后她马上想（假时钟下停不下来）：同一下里叫她先别想
    const after = await page.evaluate(() => {
      window.__boardGamesGo.try(0);
      window.__boardGamesHush();
      return { slip: !document.getElementById("slip").hidden, moves: window.__boardGamesGo.snapshot().moves };
    });
    expect(after.slip).toBe(false);
    expect(after.moves).toBeGreaterThan(moves);
    await page.close();
  }, 60_000);
});
