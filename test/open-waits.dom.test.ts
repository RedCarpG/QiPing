// 开窗不开局在真页面上走一遍，三种棋都走：
// 插件发 start（by: "you"，你打开小窗）时对弈不开局、她不走子，新局笺等你按「开始」，按了她才走第一手；
// 聊天里叫的（by: "chat"）照旧直接开，但她先手时先停一停（OPEN_PAUSE_MS）再落第一手；封着的那盘照旧摆回去。
// 覆盖 web/main.js（start 消息、startGame、herMove）、web/go-play.js、web/xiangqi-play.js、web/kinds.js（openPause）。
// 要无头 Chromium（Playwright）：装了才跑，没装（比如 CI）整组跳过。时间一律用 Playwright 的假时钟，随机用 __boardGamesRng 定成她先。
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, NO_LIGHT, serveWeb, pw, type Page, type Browser } from "./dom-setup.js";
import { openSavedTab } from "./helpers.js";

type Msg = Record<string, unknown>;
declare const window: unknown;

// 执子随机（没挑过），难度「认真下」（不等插件推「跟着你」那一级）
const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: false, adaptSeen: true, game: "gomoku", goSize: 9, goHandicap: 0, goGiver: "her", xqSide: "red", xqHandicap: "none", xqGiver: "her" };
const KINDS = ["gomoku", "go", "xiangqi"] as const;
type Kind = (typeof KINDS)[number];
const MOVE: Record<Kind, string> = { gomoku: "move", go: "go-move", xiangqi: "xq-move" };
const HER_FIRST: Record<Kind, string> = { gomoku: "black", go: "black", xiangqi: "red" };
// 围棋她的搜索按模拟次数算，假时钟停着时一段切片算满步数上限，「认真下」那档一手要真时间几十秒：用「让着你」（测的是什么时候落，不是落哪）
const LEVEL: Record<Kind, string> = { gomoku: "normal", go: "easy", xiangqi: "normal" };

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("开窗不开局、她邀请的局先停一停（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    browser = (await launchBrowser(pw!.chromium)).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  const sent = (page: Page, type: string) => page.evaluate((t) => ((window as never as { __sent: Msg[] }).__sent ?? []).filter((m) => m.type === t), type);
  const deliver = (page: Page, m: Msg) => page.evaluate((x) => (window as never as { __deliver(m: Msg): void }).__deliver(x), m);
  const herMoves = async (page: Page, k: Kind) => (await sent(page, MOVE[k])).filter((m) => m.by === "her").length;
  /** 开一页（假时钟、减少动效），偏好里是这种棋，随机定成她先；照插件开窗时的顺序先给 prefs。 */
  async function open(k: Kind) {
    const page = await browser.newPage({ viewport: { width: 760, height: 520 } });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await pauseClock(page, new Date("2026-11-17T12:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!(window as unknown as { __deliver?: unknown }).__deliver);
    await page.evaluate(() => (window as never as { __boardGamesRng(f: () => number): void }).__boardGamesRng(() => 0.9));
    await deliver(page, { type: "prefs", prefs: { ...PREFS, game: k, level: LEVEL[k] }, talkLevel: "normal" });
    await openSavedTab(page);
    return page;
  }
  /** 一点一点走假时钟，直到她落了第一手（最多 limit 毫秒）；回走了多久。 */
  async function untilHerMove(page: Page, k: Kind, limit = 20_000) {
    let t = 0;
    while (t < limit && (await herMoves(page, k)) === 0) {
      await page.clock.runFor(100);
      t += 100;
    }
    return t;
  }

  for (const k of KINDS) {
    it(`${k}：你打开小窗（start by you），随机到她先也不开局、她不走；按「开始」她才走第一手`, async () => {
      const page = await open(k);
      await deliver(page, { type: "start", by: "you", game: k });
      await page.clock.runFor(5000);
      expect(await sent(page, "game-start")).toHaveLength(0);
      expect(await herMoves(page, k)).toBe(0);
      expect(await page.isVisible("#sheet")).toBe(true);
      await page.click("#sheet-go");
      expect((await sent(page, "game-start")).at(-1)).toMatchObject({ game: k, herColor: HER_FIRST[k], by: "page" });
      // 你按的「开始」：她照旧只等最少的想一下，不多停
      const t = await untilHerMove(page, k);
      expect(await herMoves(page, k)).toBe(1);
      expect(t).toBeLessThan(1500);
      await page.close();
    }, 40_000);

    // 以前只停 1.5 秒；现在等你在小窗里点一下、按个键
    it(`${k}：聊天里叫的（start by chat）照旧直接开；她先手时等你点一下或按个键，再停一停落第一手`, async () => {
      const page = await open(k);
      await deliver(page, { type: "start", by: "chat", game: k });
      expect((await sent(page, "game-start")).at(-1)).toMatchObject({ game: k, herColor: HER_FIRST[k], by: "chat" });
      // 你没动：过多久她都不落，上沿写着等你
      await page.clock.runFor(10_000);
      expect(await herMoves(page, k)).toBe(0);
      expect(await page.textContent("#status")).toContain("她先走 · 点一下就开始");
      // 按个键（不管哪个）：再停 OPEN_PAUSE_MS（1.5 秒）落第一手
      await page.keyboard.press("Shift");
      await page.clock.runFor(1200);
      expect(await herMoves(page, k)).toBe(0);
      await untilHerMove(page, k);
      expect(await herMoves(page, k)).toBe(1);
      await page.close();
    }, 40_000);
  }

  it("续弈：封着的那盘照旧摆回去，开窗的 start 不另开、不报 game-start（三种棋）", async () => {
    for (const k of KINDS) {
      // 先下出一盘封着的：你先下一手（随机定成你先），她回一手，拿最后报的 snap（没落子就关窗的不存）
      let page = await open(k);
      await page.evaluate(() => (window as never as { __boardGamesRng(f: () => number): void }).__boardGamesRng(() => 0.1));
      await page.click("#sheet-go");
      if (k === "gomoku") await page.evaluate(() => (window as never as { __boardGamesTry(c: number): void }).__boardGamesTry(7 * 15 + 7));
      else if (k === "go") await page.evaluate(() => (window as never as { __boardGamesGo: { try(c: number): void } }).__boardGamesGo.try(40));
      // 象棋：炮二平五（红炮 h2 → e2；格子号 = 列 + 行 × 9，红在 0 行那边，同 end-card.dom.test.ts 的 sq）
      else await page.evaluate(() => (window as never as { __boardGamesXqTry(f: number, t: number): void }).__boardGamesXqTry(7 + 2 * 9, 4 + 2 * 9));
      await untilHerMove(page, k);
      // 五子棋：点「开始」时天元那一子已经替你落了（不算你下过，没落子关窗不存）：自己再下一手，等她再回
      if (k === "gomoku") {
        await page.evaluate(() => (window as never as { __boardGamesTry(c: number): void }).__boardGamesTry(2 * 15 + 2));
        for (let t = 0; t < 20_000 && (await herMoves(page, k)) < 2; t += 100) await page.clock.runFor(100);
      }
      const snap = (await sent(page, "snap")).at(-1);
      expect(snap, `${k} 有 snap`).toMatchObject({ game: k });
      await page.close();
      // 关了再开：插件先给 seals，再转来开窗的 start
      page = await open(k);
      await deliver(page, { type: "seals", seals: { [k]: (snap as Msg).snap } });
      await deliver(page, { type: "start", by: "you", game: k });
      await page.clock.runFor(500);
      expect(await sent(page, "game-start"), k).toHaveLength(0);
      expect((await sent(page, "unseal")).at(-1)).toMatchObject({ game: k });
      expect(await page.isVisible("#sheet")).toBe(false);
      await page.close();
    }
  }, 90_000);
});
