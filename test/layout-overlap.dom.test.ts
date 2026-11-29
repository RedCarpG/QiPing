// 「本局」笺里不出纸、不压字。
// 游戏结束时「复盘」过一会再展开，展开、合上都有动画。
// 用 test/screens/overlap.mjs 的 scanLayout 量（全软件那一遍在 test/screens/shoot-overlap.mjs）。
// 覆盖 web/css/paper.css「笺里的字不出纸、不压字」、web/css/primer.css 窄窗口题面、web/main.js autoReview / slideReviewOut。
// 要无头 Chromium（Playwright）：装了才跑，没装整组跳过。时间用 Playwright 的假时钟（pauseClock）。
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { scanLayout } from "./screens/overlap.mjs";
import { listenSafe, pauseClock, readWeb, NO_LIGHT } from "./dom-setup.js";

type Msg = Record<string, unknown>;
declare const window: any;
declare const document: any;
type Page = {
  goto(u: string): Promise<unknown>;
  evaluate<T, A = unknown>(fn: ((a: A) => T) | string, arg?: A): Promise<T>;
  waitForFunction(fn: () => unknown): Promise<unknown>;
  clock: { install(o?: unknown): Promise<void>; pauseAt(t: Date): Promise<void>; runFor(ms: number): Promise<void> };
  emulateMedia(o: { reducedMotion: "reduce" | "no-preference" }): Promise<void>;
  close(): Promise<void>;
};
type Browser = { newPage(o: unknown): Promise<Page>; close(): Promise<void> };
type Found = { kind: string; a: string; b?: string };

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
const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "xiangqi", sides: { gomoku: "first", go: "first", xiangqi: "first" } };
const LEFT = { type: "left", available: true, left: { round: 4, day: 90, dayMax: 100, low: false, ready: true, level: "normal" } };
const STAKES = [
  { stake: "second", name: "执后手", what: "输的人下一盘执后手" },
  { stake: "undo", name: "不许悔棋", what: "输的人下一盘一手也不许悔" },
  { stake: "say", name: "欠一句", what: "赢的人挑一句，输的人下一盘开局得说" },
];
// 赌注那一块最高的样子：你赢了「欠一句」、挑她说哪句（「知己」六句）
const LINES = ["你这盘下得好", "我输了", "我下不过你", "下次让着我点", "和你下棋挺好的", "其实我在等你来下"];
const WAGER = { type: "wager", wager: { can: true, owe: null, cur: null, offer: null, refused: null, grip: false, note: null, open: true, stakes: STAKES, more: true, claim: { stake: "say", name: "欠一句", text: STAKES[2].what, lines: LINES, desc: null, max: 20 } } };
const her = (id: string, text: string) => ({ type: "her", id, kind: "opening", text, via: "model", done: true, turn: 0 });
const IGNORE = ["#fx", "#fly", ".lit-over", ".lit-drift", "#keytip", ".sr-only", "#side-more"];

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("「本局」笺里不出纸、不压字；复盘过一会儿再拉开、合上也滑（页面）", () => {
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

  async function open(w: number, h: number, motion?: "less") {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await pauseClock(page, new Date("2026-11-28T15:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await page.evaluate((ms: Msg[]) => ms.forEach((m) => window.__deliver(m)), [{ type: "prefs", prefs: { ...PREFS, ...(motion ? { motion } : {}) }, talkLevel: "normal" }, LEFT]);
    await page.clock.runFor(50);
    return page;
  }
  const settle = async (page: Page) => {
    await page.clock.runFor(400);
    await page.evaluate(() => document.getAnimations().forEach((a: any) => a.finish?.()));
  };
  const scan = (page: Page) => page.evaluate(scanLayout as unknown as (o: unknown) => Found[], { ignore: IGNORE });
  const chat = (page: Page) => page.evaluate(() => ({ open: document.getElementById("chat").classList.contains("open"), rv: document.getElementById("chat").classList.contains("rv") }));
  /** 象棋走两步认输，等到大字播完（题跋笺出来）。 */
  async function lose(page: Page) {
    await page.evaluate(() => (window.__boardGamesSetup([], { you: "black", game: "xiangqi" }), window.__boardGamesHush()));
    await page.clock.runFor(200);
    await page.evaluate(() => window.__boardGamesScene("xq-lose", { act: true }));
    for (let k = 0; k < 200 && (await page.evaluate(() => document.getElementById("endcard").hidden)); k++) await page.clock.runFor(50);
  }

  // 矮窗口里赌注那一块、「这步怎么样」「和她说」掉到纸外面的桌上
  it("矮窗口：笺里的东西不出纸（放不下时这一页在纸里滚、底边渐隐），「今日还能说」不被势条压着", async () => {
    for (const [w, h] of [
      [640, 440],
      [1200, 780],
      [380, 620],
    ]) {
      const page = await open(w, h);
      await page.evaluate(() => (window.__boardGamesSetup([], { you: "red", game: "xiangqi" }), window.__boardGamesHush()));
      await page.evaluate((ms: Msg[]) => ms.forEach((m) => window.__deliver(m)), [{ type: "record-id", id: "20261128-150000-a1b2" }, WAGER, her("l1", "认真下哦，输了可别赖我。")]);
      await page.evaluate(() => document.getElementById("chat-toggle").click());
      await settle(page);
      const bad = (await scan(page)).filter((f) => /chat|p-game|wager|askbox|left|gopanel/.test(`${f.a} ${f.b ?? ""}`));
      expect(bad, `${w}x${h}`).toEqual([]);
      // 放不下时这一页在纸里滚、标 data-more-below；放得下时不标。象棋那一块收掉了势条、子力、求和，640 × 440 不一定还放不下，按实际量
      const more = await page.evaluate(() => { const g = document.getElementById("p-game"); return [g.scrollHeight > g.clientHeight + 1, g.hasAttribute("data-more-below")]; });
      expect(more[1], `${w}x${h}`).toBe(more[0]);
      await page.close();
    }
  }, 120_000);

  // 下完了笺头右边「复盘 ›」压着「今日还能说 90 句」
  it("下完了回到对话：笺头「复盘 ›」和「今日还能说」不压在一起", async () => {
    for (const [w, h] of [
      [1200, 780],
      [900, 640],
      [380, 620],
    ]) {
      const page = await open(w, h, "less");
      await lose(page);
      await settle(page);
      expect((await chat(page)).rv).toBe(true);
      await page.evaluate(() => document.querySelector("#chat-head .ch-go.back").click());
      await settle(page);
      const bad = (await scan(page)).filter((f) => f.kind === "text" && /chat-head|#left/.test(`${f.a} ${f.b}`));
      expect(bad, `${w}x${h}`).toEqual([]);
      await page.close();
    }
  }, 120_000);

  it("大字播完先停一会儿（AUTO_REVIEW_WAIT）再拉开笺，再过一会儿换到复盘；动效「少」直接是复盘", async () => {
    const page = await open(1200, 780);
    await lose(page);
    await page.clock.runFor(600);
    expect(await chat(page)).toEqual({ open: false, rv: false });
    await page.clock.runFor(500);
    expect(await chat(page)).toEqual({ open: true, rv: false });
    await page.clock.runFor(700);
    expect(await chat(page)).toEqual({ open: true, rv: true });
    await page.close();
    const less = await open(1200, 780, "less");
    await lose(less);
    await less.clock.runFor(100);
    expect(await chat(less)).toEqual({ open: true, rv: true });
    await less.close();
  }, 60_000);

  it("合上复盘：照下的那一张（读屏、键盘都不进）带着字跟着滑出去，滑完拿掉；动效「少」不照", async () => {
    for (const motion of [undefined, "less"] as const) {
      const page = await open(1200, 780, motion);
      await lose(page);
      await page.clock.runFor(2000);
      await settle(page);
      expect((await chat(page)).rv).toBe(true);
      await page.evaluate(() => document.querySelector("#chat-head .ch-go.back").click());
      const g = await page.evaluate(() => {
        const e = document.querySelector("#chat-body > .rv-ghost");
        return e ? { inert: e.inert, hidden: e.getAttribute("aria-hidden"), text: e.textContent.replace(/\s+/g, "").length } : null;
      });
      if (motion === "less") expect(g).toBeNull();
      else {
        expect(g).toMatchObject({ inert: true, hidden: "true" });
        expect(g!.text).toBeGreaterThan(10);
        await page.clock.runFor(600);
        expect(await page.evaluate(() => document.querySelectorAll(".rv-ghost").length)).toBe(0);
      }
      expect((await chat(page)).rv).toBe(false);
      await page.close();
    }
  }, 60_000);
});
