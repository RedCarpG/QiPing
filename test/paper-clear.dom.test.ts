// 宽、中窗口只开着「本局」那张纸时，棋盘往左让开：纸和挂在它外面的纸签不压棋盘最右那一路的子
// （web/main.js 的 paperShift，子最远到哪由三块棋盘画的时候报：web/board-edge.js 的 noteReach）。
// 只开「对话」、两张一起开时棋盘不挪（下完了先开对话再开本局，棋盘不能来回挪）。
// 两张一起开、一次只开一张（onePaper）的判断不跟着变：1200×780、1440×900 两张能一起开，900×640 一次一张。
// 左边「对话」（宽、中窗口是左下一列）从最左那一列（枰、棋签、玩法签）底下起，不压它们；收着那一行和棋盘下沿齐，拉开的那一列在它上面。
// 要无头 Chromium（Playwright）：装了才跑。时间一律用假时钟（pauseClock）。
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, NO_LIGHT, serveWeb, pw, type Page, type Browser, stageOffBrowser } from "./dom-setup.js";
import { G9_LOSSES, G9_MARGIN, G9_MOVES, G9_SCORES } from "./go-g4-game.js";

type Msg = Record<string, unknown>;
declare const window: any;
declare const document: any;

const BASE = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, talkLevel: "normal", afterTalk: true };
const LEFT = { type: "left", available: true, left: { round: 4, day: 71, dayMax: 100, low: false, ready: true, level: "normal" } };
// 围棋 9 路（同 test/review-line-step.dom.test.ts）：J 路上有子
const GREC = "20261117-214000-a9b9";
const GRECORD = {
  id: GREC,
  meta: { game: "go", size: 9, handicap: 0, komi: 7.5, mode: "play", level: "normal", you: "black", result: G9_MARGIN > 0 ? "you" : "her", margin: G9_MARGIN, dead: [], turns: G9_MOVES.length, startedAt: new Date(2026, 10, 17, 21, 40).getTime(), endedAt: new Date(2026, 10, 17, 22, 10).getTime() },
  moves: G9_MOVES.map((cell, k) => ({ cell, by: k % 2 ? "her" : "you", score: G9_SCORES[k], diff: k % 2 ? null : (G9_LOSSES[k] ?? null) })),
  talk: [],
};
const ROW = { id: GREC, game: "go", size: 9, you: "black", result: GRECORD.meta.result, turns: G9_MOVES.length };

let server: Server;
let browser: Browser;
let base = "";

/** 棋盘、两张纸（连挂在外面的纸签）在窗口里的左右；子最远到哪（盘上，左右对称）；一次只开一张没有。 */
type Geo = { bl: number; br: number; reach: number | null; ledger: { l: number } | null; chat: { r: number } | null; onePaper: boolean };

describe.skipIf(!pw)("只开「本局」时棋盘让开（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    // 这一组量的是按窗口尺寸排（窄窗、矮窗、几种宽度），固定画面开着时页面看到的窗口总在 1600 × 900 以上、走不到这几支：关掉固定画面测。
    browser = stageOffBrowser((await launchBrowser(pw!.chromium)).browser);
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  const geo = (page: Page): Promise<Geo> =>
    page.evaluate(() => {
      const b = document.getElementById("board").getBoundingClientRect();
      const paper = (id: string) => {
        const e = document.getElementById(id);
        if (e.hidden || !e.classList.contains("open")) return null;
        const p = e.getBoundingClientRect();
        const t = e.querySelector(".chat-toggle").getBoundingClientRect();
        return { l: Math.min(p.left, t.left), r: Math.max(p.right, t.right) };
      };
      return { bl: b.left, br: b.right, reach: window.__boardGames().reach, ledger: paper("ledger"), chat: paper("chat"), onePaper: document.getElementById("card")?.dataset.onePaper === "1" || !!document.querySelector("[data-one-paper='1']") };
    });
  /** 盘上最右那一路的子的右沿（窗口坐标；外边距取整，比较时留 1 像素）。 */
  const stones = (g: Geo) => ({ right: g.bl + (g.reach as number) });

  /** 从棋录打开那一局围棋的复盘（「本局」那张纸拉开），停在最后一手。 */
  async function openReview(width: number, height: number) {
    const page = await browser.newPage({ viewport: { width, height } });
    await pauseClock(page, new Date("2026-11-28T21:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await page.evaluate(([p, l]: Msg[]) => [{ type: "prefs", prefs: p, talkLevel: "normal" }, l].forEach((m) => window.__deliver(m)), [{ ...BASE, game: "go", goSize: 9 }, LEFT]);
    await page.evaluate(
      ([r, rc]: Msg[]) =>
        [{ type: "records", offset: 0, total: 1, rows: [{ ...r, startedAt: (rc.meta as any).startedAt, mode: "play", level: "normal", herSaid: 0, youAsked: 0, reviewed: true }] }, { type: "record", record: rc }].forEach((m) => window.__deliver(m)),
      [ROW, GRECORD] as Msg[],
    );
    await page.click("#act1");
    // 纸滑进来、棋盘挪过去（动效照产品默认）：走完
    await page.clock.runFor(1000);
    await page.evaluate(() => document.getAnimations().forEach((a: any) => a.effect?.getComputedTiming().endTime !== Infinity && a.finish()));
    await page.clock.runFor(50);
    return page;
  }

  it("1200×780 复盘：「本局」纸不压棋盘最右一路的子，棋盘让到左边也不压左边那一列；两张纸还能一起开", async () => {
    const page = await openReview(1200, 780);
    const g = await geo(page);
    expect((await page.evaluate(() => window.__boardGames().review))?.game).toBe("go");
    expect(g.ledger).not.toBeNull();
    expect(g.reach).toBeGreaterThan(0);
    expect(stones(g).right).toBeLessThanOrEqual(g.ledger!.l + 1);
    // 左边那一列（棋签、玩法签）和她的罐还在棋盘左边
    const rail = await page.evaluate(() => document.getElementById("kinds").getBoundingClientRect().right);
    expect(g.bl).toBeGreaterThan(rail + 40);
    expect(g.onePaper).toBe(false);
    await page.close();
  }, 60_000);

  it("1440×900（默认窗口）：一张、两张的判断照旧；纸本来就不压子，棋盘不挪", async () => {
    const page = await openReview(1440, 900);
    const g = await geo(page);
    expect(g.onePaper).toBe(false);
    expect(stones(g).right).toBeLessThanOrEqual(g.ledger!.l + 1);
    // 居中：左右两条纸签之间（左边让开最左那一列）的位置，和没开纸时一样
    await page.click("#ledger .chat-toggle");
    await page.clock.runFor(1000);
    await page.evaluate(() => document.getAnimations().forEach((a: any) => a.effect?.getComputedTiming().endTime !== Infinity && a.finish()));
    const closed = await geo(page);
    expect(closed.ledger).toBeNull();
    expect(Math.abs(closed.bl - g.bl)).toBeLessThan(1);
    await page.close();
  }, 60_000);

  it("1200×780：收起「本局」棋盘回到正中；只开「对话」、两张一起开都不挪（一边压进一点是定好的）", async () => {
    const page = await openReview(1200, 780);
    const open1 = await geo(page);
    await page.click("#ledger .chat-toggle");
    await page.clock.runFor(1000);
    await page.evaluate(() => document.getAnimations().forEach((a: any) => a.effect?.getComputedTiming().endTime !== Infinity && a.finish()));
    const none = await geo(page);
    expect(none.ledger).toBeNull();
    expect(none.bl).toBeGreaterThan(open1.bl + 10);
    await page.click("#chat .chat-toggle");
    await page.clock.runFor(1000);
    await page.evaluate(() => document.getAnimations().forEach((a: any) => a.effect?.getComputedTiming().endTime !== Infinity && a.finish()));
    const chat = await geo(page);
    expect(chat.chat).not.toBeNull();
    expect(chat.ledger).toBeNull();
    expect(Math.abs(chat.bl - none.bl)).toBeLessThan(1);
    await page.click("#ledger .chat-toggle");
    await page.clock.runFor(1000);
    await page.evaluate(() => document.getAnimations().forEach((a: any) => a.effect?.getComputedTiming().endTime !== Infinity && a.finish()));
    const both = await geo(page);
    expect(both.chat).not.toBeNull();
    expect(both.ledger).not.toBeNull();
    expect(both.onePaper).toBe(false);
    expect(Math.abs(both.bl - none.bl)).toBeLessThan(1);
    await page.close();
  }, 60_000);

  it("900×640：还是一次只开一张；「本局」开着时棋盘往左让（让到左边桌面的一半为止）", async () => {
    const page = await openReview(900, 640);
    const g = await geo(page);
    expect(g.onePaper).toBe(true);
    await page.click("#ledger .chat-toggle");
    await page.clock.runFor(1000);
    await page.evaluate(() => document.getAnimations().forEach((a: any) => a.effect?.getComputedTiming().endTime !== Infinity && a.finish()));
    const none = await geo(page);
    expect(g.bl).toBeLessThan(none.bl - 10);
    await page.close();
  }, 60_000);

  for (const [w, h] of [
    [1200, 780],
    [900, 640],
  ] as const) {
    it(`${w}×${h} 复盘时拉开「对话」：不压最左那一列（棋签、玩法签），收着那一行和棋盘下沿齐、那一列在它上面`, async () => {
      const page = await openReview(w, h);
      await page.click("#chat .chat-toggle");
      await page.clock.runFor(1000);
      await page.evaluate(() => document.getAnimations().forEach((a: any) => a.effect?.getComputedTiming().endTime !== Infinity && a.finish()));
      const r = await page.evaluate(() => {
        const box = (e: any) => e.getBoundingClientRect();
        const paper = box(document.getElementById("chat-panel"));
        const rail = ["menubtn", "kinds", "modes"].map((id) => box(document.getElementById(id))).filter((b: any) => b.width);
        return {
          open: document.getElementById("chat").classList.contains("open"),
          top: paper.top,
          bottom: paper.bottom,
          tog: box(document.getElementById("chat-toggle")),
          railBottom: Math.max(...rail.map((b: any) => b.bottom)),
          boardBottom: box(document.getElementById("board")).bottom,
        };
      });
      expect(r.open).toBe(true);
      expect(r.top).toBeGreaterThanOrEqual(r.railBottom);
      expect(Math.abs(r.tog.bottom - r.boardBottom)).toBeLessThan(2);
      expect(r.bottom).toBeLessThanOrEqual(r.tog.top);
      await page.close();
    }, 60_000);
  }
});
