// 争一手第二步「亲手下」（docs/board-games/gufeng-refs.md §4）在真页面上走一遍：五子棋复盘里没翻案的那一手，她说完以后底下「那我下给你看」，
// 点了另起一盘她全力罚；她连上了就停、报插件；算你有理（结果用 window.__boardGamesHand 直接给，判定在 test/contest-hand.test.ts）改标；
// 没下完回复盘也算下过。覆盖 web/main.js「亲手下」一节、web/gomoku-play.js 的 hand、web/side.js 的 act / stamp。
// 要无头 Chromium（Playwright）：装了才跑。时间一律用假时钟（pauseClock）。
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

describe.skipIf(!pw)("争一手 · 亲手下（页面）", () => {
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
  async function reviewLive() {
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
    await page.evaluate(() => window.__boardGamesRetrySkip());
    return page;
  }

  const modeline = (page: Page) => page.evaluate(() => document.getElementById("modeline").textContent);
  const feedText = (page: Page) => page.evaluate(() => [...document.querySelectorAll("#feed > *")].map((e: any) => e.textContent.trim()));
  const hand = (page: Page) => page.evaluate(() => window.__boardGames().hand);

  /** 争第 7 手（没挡活三）、没翻案，她那一句回来了：底下出「那我下给你看」。 */
  async function upheld() {
    const page = await reviewLive();
    await page.click("#rv-points li:nth-child(2) button.contest");
    await page.evaluate(() => window.__boardGamesContest(7, { overturned: false, reason: "bad", loss: 70, before: 10, best: 10, line: [] }));
    await page.evaluate((id: string) => window.__deliver({ type: "review-her", id, turn: 7, contest: true, done: true, text: "再算一遍也一样。", via: "model" }), REC);
    await page.clock.runFor(50);
    return page;
  }
  /** 等她走完（轮到你或者停了）。 */
  async function herMoved(page: Page, n: number) {
    for (let k = 0; k < 600; k++) {
      const h = await hand(page);
      if (h.done || h.played >= n) return h;
      await page.clock.runFor(50);
    }
    throw new Error("她没走");
  }

  it("没翻案、她说完了：底下「那我下给你看」；点了另起一盘，她全力、不拦不提示不悔棋；她连上了就停，报插件「没理」，回复盘记着下过", async () => {
    const page = await upheld();
    expect(await talk(page)).toContain("那我下给你看");
    await page.click("#rv-talk .e.act button");
    const gs = (await sent(page, "game-start")).at(-1);
    expect(gs).toMatchObject({ game: "gomoku", level: "hard", hand: true, from: GOMOKU.slice(0, 7) });
    expect(await hand(page)).toMatchObject({ turn: 7, state: "playing", total: 8, played: 0, done: false });
    expect(await modeline(page)).toBe("亲手下 · 她全力以赴 · 还剩 8 手");
    expect(await page.evaluate(() => ["act1", "act2"].map((id) => document.getElementById(id).hidden || !document.getElementById(id).textContent))).toEqual([true, true]);
    expect(await page.evaluate(() => document.getElementById("quick").children.length)).toBe(0);
    // 她先走：冲成活四
    const h1 = await herMoved(page, 1);
    const four = h1.moves[7];
    expect([at15("F10"), at15("J10")]).toContain(four);
    // 你堵一头，她连另一头
    await page.evaluate((c: number) => window.__boardGamesTry(c), four === at15("J10") ? at15("K10") : at15("E10"));
    const h3 = await herMoved(page, 3);
    expect(h3).toMatchObject({ done: true, played: 3 });
    await page.clock.runFor(50);
    const [m] = (await sent(page, "contest")).filter((x: Msg) => x.hand);
    expect(m).toMatchObject({ id: REC, game: "gomoku", turn: 7, hand: true, overturned: false, reason: "lost", plies: 3 });
    expect(await feedText(page)).toContain("到头：她连上了。");
    expect(await page.evaluate(() => document.getElementById("status").textContent)).toBe("还是她占着");
    await page.evaluate((id: string) => window.__deliver({ type: "review-her", id, turn: 7, contest: true, hand: true, done: true, text: "下到这儿，还是我占着。", via: "model" }), REC);
    await page.clock.runFor(50);
    expect(await feedText(page)).toContain("下到这儿，还是我占着。");
    // 回复盘：那一手还是大错，记着下过；不能再亲手下
    await page.click("#act3");
    // 翻回复盘那一页有个翻页（旧的那页复制一份翻走），等它翻完
    await page.clock.runFor(2000);
    expect((await rows(page))[1]).toMatchObject({ dot: "bad", slip: expect.stringMatching(/收起|再摆一遍/) });
    const t = await talk(page);
    expect(t).toEqual(expect.arrayContaining(["我亲手下了 3 手。", "到头：她连上了。", "下到这儿，还是我占着。"]));
    expect(t).not.toContain("那我下给你看");
    await page.close();
  }, 120_000);

  it("算你有理：和翻案一样改标「翻案」、空心朱圈；「本局」那一行带朱印「有理」；报插件", async () => {
    const page = await upheld();
    await page.click("#rv-talk .e.act button");
    await herMoved(page, 1);
    await page.evaluate(() => window.__boardGamesHand({ ok: true, gap: 4, reason: "close" }));
    await page.clock.runFor(50);
    const [m] = (await sent(page, "contest")).filter((x: Msg) => x.hand);
    expect(m).toMatchObject({ turn: 7, hand: true, overturned: true, reason: "close", gap: 4 });
    expect(await page.evaluate(() => document.querySelector("#feed .e.note.stamped .stamp")?.textContent)).toBe("有理");
    expect(await page.evaluate(() => document.getElementById("status").textContent)).toBe("算你有理");
    await page.click("#act3");
    // 翻回复盘那一页有个翻页（旧的那页复制一份翻走），等它翻完
    await page.clock.runFor(2000);
    expect((await rows(page))[1]).toMatchObject({ dot: "fair", slip: "翻案" });
    expect((await rows(page))[1].t).toMatch(/不算错$/);
    expect(await talk(page)).toContain("有理到头：和该走的差得不多，算你有理。");
    await page.close();
  }, 120_000);

  it("没下完就回复盘：算下过了（没下完），不报插件、不能再下", async () => {
    const page = await upheld();
    await page.click("#rv-talk .e.act button");
    await page.click("#act3");
    // 翻回复盘那一页有个翻页（旧的那页复制一份翻走），等它翻完
    await page.clock.runFor(2000);
    const t = await talk(page);
    expect(t).toContain("亲手下了 0 手，没下完。");
    expect(t).not.toContain("那我下给你看");
    expect((await sent(page, "contest")).filter((x: Msg) => x.hand)).toEqual([]);
    expect(await page.evaluate(() => window.__boardGames().review.contest.at)).toEqual({ 7: "upheld" });
    await page.close();
  }, 60_000);
});
