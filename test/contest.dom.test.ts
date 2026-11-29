// 争一手（docs/board-games/gufeng-refs.md §4 第一步）在真页面上走一遍：刚下完的五子棋进复盘，你的大错那一行右边一枚纸签「争一手」，
// 点了「她在想」；深算的结果用 window.__boardGamesContest 直接给（深算本身在 test/contest.test.ts 用假的钟测），报给插件、她那一句回来；
// 翻案改标（空心朱圈、「不算错」）；一局最多 2 手；棋录里的旧局不出签。
// 覆盖 web/main.js「争一手」一节、web/css/pages.css 那一节。要无头 Chromium（Playwright）：装了才跑。时间一律用假时钟（pauseClock）。
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { listenSafe, pauseClock, readWeb, NO_LIGHT } from "./dom-setup.js";

type Msg = Record<string, unknown>;
declare const window: any;
declare const document: any;
type Page = {
  goto(u: string): Promise<unknown>;
  evaluate<T, A = unknown>(fn: (a: A) => T, arg?: A): Promise<T>;
  waitForFunction(fn: () => unknown): Promise<unknown>;
  click(sel: string): Promise<void>;
  clock: { install(o?: unknown): Promise<void>; pauseAt(t: Date): Promise<void>; runFor(ms: number): Promise<void> };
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
const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", sides: { gomoku: "first", go: "first", xiangqi: "first" } };
const C15 = "ABCDEFGHIJKLMNO";
const at15 = (n: string) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
// 你执黑：第 5 手 L4、第 7 手 C3 都是大错（没管她的二、三），第 8 手她活四
const GOMOKU = ["H8", "G10", "H9", "H10", "L4", "I10", "C3", "J10"].map(at15);
const REC = "20261128-210000-ab12";

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("争一手（页面）", () => {
  beforeAll(async () => {
    server = createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://x");
      if (url.pathname === "/_/window.js") return void res.writeHead(200, { "content-type": "text/javascript" }).end(FAKE);
      const file = normalize(join(web, url.pathname === "/" ? "index.html" : url.pathname));
      if (!file.startsWith(web) || !existsSync(file)) return void res.writeHead(404).end();
      res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(readWeb(file));
    });
    base = `http://127.0.0.1:${await listenSafe(server)}/`;
    browser = (await launchBrowser(pw!.chromium)).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  const sent = (page: Page, type: string) => page.evaluate((t: string) => window.__sent.filter((m: Msg) => m.type === t), type);
  /** 转折点那几行字、点的样子、纸签上的字（没有是 null）。 */
  const rows = (page: Page) =>
    page.evaluate(() =>
      [...document.querySelectorAll("#rv-points li")].map((li: any) => ({
        t: li.querySelector(".t").textContent,
        dot: li.querySelector(".dot").className.replace("dot ", ""),
        slip: li.querySelector("button.contest")?.textContent.trim() ?? null,
      })),
    );
  const talk = (page: Page) => page.evaluate(() => [...document.querySelectorAll("#rv-talk > *")].map((e: any) => e.textContent.trim()));

  /** 刚下完的一局（你认输）进复盘，等转折点出来。 */
  async function reviewLive(skipRetry = true) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 860 } });
    await pauseClock(page, new Date("2026-11-28T21:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await page.evaluate((p: Msg) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), PREFS);
    await page.evaluate((m: number[]) => (window.__boardGamesSetup(m, { you: "black" }), window.__boardGamesHush()), GOMOKU);
    await page.evaluate((id: string) => window.__deliver({ type: "record-id", id }), REC);
    await page.evaluate(() => window.__boardGamesEnd({ youResigned: true }));
    for (let k = 0; k < 200 && !(await page.evaluate(() => window.__boardGames().review?.points)); k++) await page.clock.runFor(100);
    // 没想过的大错那枚签先是「再想」：这里测争一手，先都不再想
    if (skipRetry) await page.evaluate(() => window.__boardGamesRetrySkip());
    return page;
  }

  it("你的大错那几行有纸签，她的、不是大错的没有；点了「她在想」，停到那一手；后台真算完了（没挡活三，不翻案）报插件", async () => {
    const page = await reviewLive(false);
    expect(await page.evaluate(() => window.__boardGames().review.points)).toEqual(["5bad", "7bad", "8near"]);
    // 没想过的大错先是「再想」；不想了才是「争一手」
    expect((await rows(page)).map((r) => r.slip)).toEqual(["再想", "再想", null]);
    await page.evaluate(() => window.__boardGamesRetrySkip());
    expect((await rows(page)).map((r) => r.slip)).toEqual(["争一手", "争一手", null]);
    await page.click('#rv-points li:nth-child(2) button.contest');
    // 深算切片跑（setTimeout 排的），假时钟不走就还在想
    expect((await rows(page))[1].slip).toBe("她在想");
    expect(await page.evaluate(() => window.__boardGames().review.at)).toBe(7);
    expect(await talk(page)).toContain("这一手我不服。");
    expect(await sent(page, "contest")).toEqual([]);
    // 让它算完（假时钟停着，搜索按层数算到底，一般十几秒真时间）
    for (let k = 0; k < 600 && !(await sent(page, "contest")).length; k++) await page.clock.runFor(20);
    const [m] = await sent(page, "contest");
    expect(m).toMatchObject({ id: REC, game: "gomoku", turn: 7, overturned: false, reason: "bad" });
    expect([at15("F10"), at15("J10")]).toContain((m.line as number[])[0]);
    expect((await rows(page))[1].slip).toBe("收起");
    await page.close();
  }, 120_000);

  it("没翻案：盘上摆罚你的那条线、报插件；她那一句回来；纸签「收起 / 再摆一遍」", async () => {
    const page = await reviewLive();
    await page.click('#rv-points li:nth-child(2) button.contest');
    const line = ["J10", "F10", "K10"].map(at15);
    await page.evaluate((l: number[]) => window.__boardGamesContest(7, { overturned: false, reason: "bad", loss: 70, before: -30, line: l }), line);
    await page.clock.runFor(50);
    expect(await sent(page, "contest")).toEqual([{ type: "contest", id: REC, game: "gomoku", turn: 7, overturned: false, reason: "bad", loss: 70, shallow: expect.any(Number), line }]);
    expect(await page.evaluate(() => window.__boardGames().review.show)).toBe("punish");
    expect((await rows(page))[1]).toMatchObject({ dot: "bad", slip: "收起" });
    // 她在想 → 一段段的字 → 完了
    await page.evaluate((id: string) => window.__deliver({ type: "review-her", id, turn: 7, contest: true, thinking: true }), REC);
    await page.evaluate((id: string) => window.__deliver({ type: "review-her", id, turn: 7, contest: true, done: true, text: "再算一遍也一样：你放过了我的活三。", via: "model" }), REC);
    await page.clock.runFor(50);
    expect(await talk(page)).toContain("再算一遍也一样：你放过了我的活三。");
    await page.click('#rv-points li:nth-child(2) button.contest');
    expect(await page.evaluate(() => window.__boardGames().review.show)).toBe(null);
    expect((await rows(page))[1].slip).toBe("再摆一遍");
    await page.close();
  }, 60_000);

  it("翻案：改标「不算错」、空心朱圈、纸签成「翻案」；叫不了模型时说插件给的那句", async () => {
    const page = await reviewLive();
    await page.click('#rv-points li:nth-child(1) button.contest');
    await page.evaluate(() => window.__boardGamesContest(5, { overturned: true, reason: "fine", loss: 4, before: 2, line: [] }));
    await page.evaluate((id: string) => window.__deliver({ type: "review-her", id, turn: 5, contest: true, done: true, text: null, reason: "day", plain: "……是我看浅了。这手算你的。" }), REC);
    await page.clock.runFor(50);
    const r = (await rows(page))[0];
    expect(r).toMatchObject({ dot: "fair", slip: "翻案" });
    expect(r.t).toMatch(/^第 5 手 L4 · 不算错$/);
    expect(await talk(page)).toContain("……是我看浅了。这手算你的。");
    expect(await page.evaluate(() => window.__boardGames().review.contest)).toEqual({ n: 1, at: { 5: "overturned" } });
    await page.close();
  }, 60_000);

  it("一局最多争 2 手：争了两手以后别的大错不再出签（这一局只有两手大错时，争过的那两枚还在）", async () => {
    const page = await reviewLive();
    await page.click('#rv-points li:nth-child(1) button.contest');
    await page.evaluate(() => window.__boardGamesContest(5, { overturned: false, reason: "bad", loss: 40, before: 0, line: [] }));
    await page.click('#rv-points li:nth-child(2) button.contest');
    expect(await page.evaluate(() => window.__boardGames().review.contest.n)).toBe(2);
    // 用完了：再点哪一枚都不加
    await page.evaluate(() => window.__boardGamesContest(7, { overturned: false, reason: "bad", loss: 70, before: -30, line: [] }));
    expect((await rows(page)).map((r) => r.slip)).toEqual(["再摆一遍", "收起", null]);
    await page.close();
  }, 60_000);

  it("棋录里的旧局：复盘照旧，没有纸签", async () => {
    const page = await browser.newPage({ viewport: { width: 1200, height: 860 } });
    await pauseClock(page, new Date("2026-11-28T21:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await page.evaluate((p: Msg) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), PREFS);
    const rec = {
      id: "old1",
      talk: [],
      meta: { mode: "play", level: "normal", you: "black", result: "her", resigned: true, turns: GOMOKU.length },
      moves: GOMOKU.map((cell, k) => ({ cell, by: k % 2 ? "her" : "you", score: [0, -2, -3, -10, -40, -42, -85, -95][k], diff: [0, 0, 1, 0, 32, 0, 60, 0][k] })),
    };
    await page.evaluate((r: Msg) => window.__deliver({ type: "record", record: r }), rec);
    await page.clock.runFor(200);
    await page.click("#act1");
    for (let k = 0; k < 100 && !(await page.evaluate(() => window.__boardGames().review?.points)); k++) await page.clock.runFor(100);
    const st = await page.evaluate(() => window.__boardGames().review);
    expect(st.src).toBe("old");
    expect(st.points.filter((p: string) => p.endsWith("bad")).length).toBeGreaterThan(0);
    expect(st.contest).toBe(null);
    // 旧局不能争；再想一手照旧有（那几行是「再想」签），别的没有签
    expect((await rows(page)).every((r) => r.slip === null || r.slip === "再想")).toBe(true);
    expect((await rows(page)).some((r) => r.slip === "争一手")).toBe(false);
    await page.close();
  }, 60_000);
});
