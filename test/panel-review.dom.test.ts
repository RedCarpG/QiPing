// 复盘并进右边「本局」那张笺、棋录铺满在真页面上走一遍。
// 棋录里的记录铺满笺；复盘只在这一局下完之后出现，播完动画再切到复盘页；复盘是压在对话上面的另一张笺，笺头「‹ 对话」回去。
// 覆盖 web/main.js（panelView、renderChat、renderChatHead、showPanel、autoReview、openRecord、openReview / dropReview、layout 的 rvPanel）、
// web/style.css（那一节）、web/index.html（#chat-head、#album-keep / #xq-export 挪进复盘页）。
// 要无头 Chromium（Playwright）：装了才跑，没装（比如 CI）整组跳过。时间一律用 Playwright 的假时钟（pauseClock）。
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
declare const getComputedStyle: any;
type Page = {
  goto(u: string): Promise<unknown>;
  evaluate<T, A = unknown>(fn: (a: A) => T, arg?: A): Promise<T>;
  waitForFunction(fn: () => unknown): Promise<unknown>;
  click(sel: string): Promise<void>;
  isVisible(sel: string): Promise<boolean>;
  textContent(sel: string): Promise<string | null>;
  keyboard: { press(k: string): Promise<void> };
  clock: { install(o?: unknown): Promise<void>; pauseAt(t: Date): Promise<void>; runFor(ms: number): Promise<void> };
  emulateMedia(o: { reducedMotion: "reduce" | "no-preference" }): Promise<void>;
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
const GOMOKU = ["H8", "H9", "I7", "G9", "G7", "I9", "J6", "F9"].map(at15);
const ROW = (id: string, game: string, result: string, turns: number) => ({ id, game, startedAt: Date.parse("2026-11-20T20:00:00") - turns * 3600e3, mode: "play", level: "normal", you: "black", result, turns, herSaid: 5, youAsked: 1, reviewed: false });
const RECORDS = { type: "records", offset: 0, total: 6, rows: ["a", "b", "c", "d", "e", "f"].map((id, k) => ROW(id, "gomoku", k % 2 ? "her" : "you", 20 + k)) };
const OLD = { id: "a", talk: [{ who: "her", text: "这一手不错。", turn: 3 }], meta: { mode: "play", level: "normal", result: "you", resigned: false, herColor: "white" }, moves: [...GOMOKU, at15("K6")].map((cell, t) => ({ cell, t })) };

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("复盘在「本局」那张笺里、棋录铺满（页面）", () => {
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
  /** 笺现在的样子：开没开、看的是不是复盘、笺头有哪几个能点的、在不在复盘、棋盘往左让了多少。 */
  const panel = (page: Page) =>
    page.evaluate(() => {
      const chat = document.getElementById("chat");
      const head = document.getElementById("chat-head");
      return {
        open: chat.classList.contains("open"),
        rv: chat.classList.contains("rv"),
        // 笺头的字去掉空白（按钮和字之间没有空格）
        head: head.textContent.replace(/\s+/g, ""),
        go: [...head.querySelectorAll("button")].map((b: any) => b.dataset.view),
        headHidden: head.getAttribute("aria-hidden") === "true",
        reviewing: (window.__boardGames().review ?? null) !== null,
        panelW: parseFloat(getComputedStyle(document.getElementById("card")).getPropertyValue("--panel-w")) || 0,
        // 棋盘在哪、多大，笺（#chat）从哪到哪（复盘时棋盘不再往左让，笺浮在右边）
        board: (() => {
          const r = document.getElementById("board").getBoundingClientRect();
          return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
        })(),
        chat: (() => {
          const r = document.getElementById("chat").getBoundingClientRect();
          return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width) };
        })(),
        // 窄窗口进出复盘时棋盘缩放的那一下（layout 的 flip，id「rv-flip」）
        stageAnims: document.getElementById("stage").getAnimations().filter((a: any) => a.id === "rv-flip").length,
      };
    });
  async function open(o: { motion?: "less" | "off"; reduced?: boolean } = {}) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
    await page.emulateMedia({ reducedMotion: o.reduced ? "reduce" : "no-preference" });
    await pauseClock(page, new Date("2026-11-17T12:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await page.evaluate((p: Msg) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), { ...PREFS, ...(o.motion ? { motion: o.motion } : {}) });
    await page.clock.runFor(50);
    return page;
  }
  /** 摆一盘下着的（你执黑、轮到你），她停着。 */
  async function playing(page: Page) {
    await page.evaluate((m: number[]) => (window.__boardGamesSetup(m, { you: "black" }), window.__boardGamesHush()), GOMOKU);
    await page.clock.runFor(1200);
    await page.evaluate(() => (window.__boardGamesHush(), window.__boardGamesFeel.finish()));
  }
  /** 认输结束，一点点走到大字和印播完（笺拉开）。 */
  async function endUntilOpen(page: Page) {
    await page.evaluate(() => window.__boardGamesEnd({ youResigned: true }));
    for (let k = 0; k < 150 && !(await panel(page)).open; k++) await page.clock.runFor(100);
  }

  it("下着时笺里只有对话：笺头只写「本局」，没有复盘的入口；菜单里也没有「复盘本局」", async () => {
    const page = await open();
    await playing(page);
    await page.click("#chat-toggle");
    await page.clock.runFor(400);
    const p = await panel(page);
    expect(p).toMatchObject({ open: true, rv: false, head: "本局", go: [], headHidden: true, reviewing: false });
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await page.clock.runFor(300);
    expect(await page.evaluate(() => document.querySelector('#menu [data-go="review"]').hidden)).toBe(true);
    await page.close();
  }, 30_000);

  // 复盘时棋盘不动（以前 --panel-w 让出整张笺，棋盘往左挪），
  // 笺只占棋盘右边空出来的桌面（最窄 250）
  it("下完了：大字和印播完，笺拉开（对话），停一下再换到复盘；棋盘不动，笺浮在右边；「‹ 对话」回去、「复盘 ›」再来", async () => {
    const page = await open();
    await playing(page);
    await endUntilOpen(page);
    let p = await panel(page);
    // 先是对话那一页，笺头已经能去复盘
    expect(p).toMatchObject({ open: true, rv: false, reviewing: false });
    expect(p.go).toEqual(["review"]);
    const before = p.board;
    await page.clock.runFor(700);
    // 笺换宽是 CSS 过渡（跟真时间走）：等它走完再量
    await page.waitForFunction(() => document.getElementById("chat").getAnimations().length === 0);
    p = await panel(page);
    expect(p).toMatchObject({ open: true, rv: true, reviewing: true, head: "‹对话复盘" });
    expect(p.go).toEqual(["talk"]);
    // 以前：panelW > 200、棋盘往左挪
    expect(p.panelW).toBe(0);
    expect(p.board).toEqual(before);
    expect(p.chat.w).toBeGreaterThanOrEqual(250);
    // 以前笺只占棋盘右边空出来的桌面（chat.x ≥ 棋盘右沿，1200 宽 257，
    // 转折点那几个按钮截字）；现在和对话一样宽（窗口宽的 0.34，408 夹到 380），棋盘照旧不动，笺盖住棋盘右沿一点（同对话）。
    // 详细的在 test/panel-paper.dom.test.ts
    // 宽按字号，27 个根字号（最多窗口宽的 0.4），不再写死 380
    const em = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
    expect(p.chat.w).toBe(Math.round(em * 27));
    expect(p.chat.x + p.chat.w).toBe(1200);
    // 回对话：不复盘了；笺头右边挂「复盘 ›」
    await page.click('#chat-head [data-view="talk"]');
    await page.clock.runFor(100);
    p = await panel(page);
    expect(p).toMatchObject({ open: true, rv: false, reviewing: false, head: "本局复盘›" });
    expect(p.panelW).toBe(0);
    expect(p.board).toEqual(before);
    await page.click('#chat-head [data-view="review"]');
    await page.clock.runFor(100);
    expect(await panel(page)).toMatchObject({ rv: true, reviewing: true });
    await page.close();
  }, 40_000);

  it("动效「少」「关」：大字播完直接是复盘", async () => {
    for (const motion of ["less", "off"] as const) {
      const page = await open({ motion });
      await playing(page);
      await page.evaluate(() => window.__boardGamesEnd({ youResigned: true }));
      for (let k = 0; k < 150 && !(await panel(page)).rv; k++) await page.clock.runFor(100);
      expect(await panel(page), motion).toMatchObject({ open: true, rv: true, reviewing: true });
      await page.close();
    }
  }, 40_000);

  it("复盘着开下一局（纸签「再来一局」）：复盘收起，笺里回到只有对话", async () => {
    const page = await open({ motion: "less" });
    await playing(page);
    await page.evaluate(() => window.__boardGamesEnd({ youResigned: true }));
    for (let k = 0; k < 150 && !(await panel(page)).rv; k++) await page.clock.runFor(100);
    expect(await page.textContent("#act3")).toBe("再来一局");
    await page.click("#act3");
    await page.clock.runFor(200);
    const p = await panel(page);
    expect(p).toMatchObject({ rv: false, reviewing: false, head: "本局", go: [] });
    expect(p.panelW).toBe(0);
    await page.close();
  }, 30_000);

  it("大字还在播时点「再来一局」：跳过大字、开新局，不自动去复盘（不然棋盘一让、这一下点空）", async () => {
    const page = await open();
    await playing(page);
    const n = (await sent(page, "game-start")).length;
    await page.evaluate(() => window.__boardGamesEnd({ youResigned: true }));
    await page.clock.runFor(300);
    expect(await page.textContent("#act3")).toBe("再来一局");
    await page.click("#act3");
    await page.clock.runFor(1500);
    expect(await sent(page, "game-start")).toHaveLength(n + 1);
    expect(await panel(page)).toMatchObject({ rv: false, reviewing: false });
    await page.close();
  }, 30_000);

  it("复盘着按 Esc：不复盘了，笺收起", async () => {
    const page = await open({ motion: "less" });
    await playing(page);
    await page.evaluate(() => window.__boardGamesEnd({ youResigned: true }));
    for (let k = 0; k < 150 && !(await panel(page)).rv; k++) await page.clock.runFor(100);
    await page.keyboard.press("Escape");
    await page.clock.runFor(200);
    expect(await panel(page)).toMatchObject({ open: false, reviewing: false, panelW: 0 });
    await page.close();
  }, 30_000);

  it("棋录：列表铺满这一页、没有「对话 · 复盘 · 棋录」那三个字；点开一局直接进笺里的复盘页，「‹ 对话」回到这一局", async () => {
    const page = await open({ motion: "less" });
    await playing(page);
    await page.keyboard.press("Escape");
    await page.clock.runFor(100);
    await page.click('#menu [data-go="old"]');
    await page.evaluate((m: Msg) => window.__deliver(m), RECORDS);
    await page.clock.runFor(200);
    const fill = await page.evaluate(() => {
      const olds = document.getElementById("olds").getBoundingClientRect();
      const recs = document.getElementById("recs").getBoundingClientRect();
      const subs = [...document.querySelectorAll("#p-game .sub2 > button")].filter((b: any) => b.offsetParent && getComputedStyle(b).display !== "none").length;
      return { ratio: recs.height / olds.height, subs };
    });
    // 以前列表最多占这一块的 48%（下面留给那一局的对话）
    expect(fill.ratio).toBeGreaterThan(0.8);
    expect(fill.subs).toBe(0);
    await page.click("#recs button");
    expect((await sent(page, "record")).at(-1)).toMatchObject({ id: "a" });
    await page.evaluate((r: Msg) => window.__deliver({ type: "record", record: r }), OLD);
    await page.clock.runFor(300);
    let p = await panel(page);
    expect(p).toMatchObject({ open: true, rv: true, reviewing: true, head: "‹对话复盘" });
    expect(await page.evaluate(() => window.__boardGames().review?.src)).toBe("old");
    // 收进棋谱本那一行在复盘页里
    expect(await page.evaluate(() => document.getElementById("album-keep").closest("#p-review") !== null)).toBe(true);
    // 回对话：回到正下着的这一局（4 手、轮到你）
    await page.click('#chat-head [data-view="talk"]');
    await page.clock.runFor(200);
    p = await panel(page);
    expect(p).toMatchObject({ rv: false, reviewing: false });
    expect(await page.evaluate(() => window.__boardGames().moves)).toBe(8);
    expect((await sent(page, "view")).at(-1)).toMatchObject({ live: true });
    await page.close();
  }, 40_000);

  // 窄窗口复盘时棋盘缩到上面那一截，笺在下面不盖棋盘（以前笺从棋盘一半往下盖住下半盘）；缩的那一下有过渡，「少」直接到位
  it("窄窗口复盘：棋盘缩到上面、笺在棋盘下面不盖住它；正常动效有缩放过渡，「少」直接到位", async () => {
    for (const motion of [undefined, "less"] as const) {
      const page = await browser.newPage({ viewport: { width: 380, height: 600 } });
      await pauseClock(page, new Date("2026-11-17T12:00:01+08:00"));
      await page.goto(base);
      await page.waitForFunction(() => !!window.__deliver);
      await page.evaluate((p: Msg) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), { ...PREFS, ...(motion ? { motion } : {}) });
      await page.clock.runFor(50);
      await playing(page);
      const playingBoard = (await panel(page)).board;
      await page.evaluate(() => window.__boardGamesEnd({ youResigned: true }));
      let p = await panel(page);
      let sawAnim = false;
      for (let k = 0; k < 200 && !p.rv; k++) {
        await page.clock.runFor(50);
        p = await panel(page);
        if (p.stageAnims) sawAnim = true;
      }
      expect(p.rv, String(motion)).toBe(true);
      // 棋盘换大小在下一帧画好：再走几帧
      for (let k = 0; k < 8; k++) {
        await page.clock.runFor(50);
        p = await panel(page);
        if (p.stageAnims) sawAnim = true;
      }
      // 缩放过渡（WAAPI）走完再量棋盘
      await page.waitForFunction(() => !document.getElementById("stage").getAnimations().some((a: any) => a.id === "rv-flip"));
      p = await panel(page);
      expect(p.board.w).toBeLessThan(playingBoard.w);
      expect(p.chat.y).toBeGreaterThanOrEqual(p.board.y + p.board.h);
      expect(sawAnim, String(motion)).toBe(motion !== "less");
      await page.close();
    }
  }, 40_000);
});
