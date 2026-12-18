// 矮窗口（手机横屏 844×390、667×375 这种）：照宽版式，棋盘差不多和窗口一样高——状态和玩法 · 难度挪到左上「枰」右边，
// 棋盘上下不让那一条、下面不留那一行（web/main.js 的 layout、placeMid）；字不压字、不出窗口。宽、中窗口不进这一档。
// 用 test/screens/overlap.mjs 的 scanLayout 量。要无头 Chromium（Playwright）：装了才跑，没装整组跳过。时间用假时钟（pauseClock）。
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { scanLayout } from "./screens/overlap.mjs";
import { pauseClock, NO_LIGHT, serveWeb, pw, type Page, type Browser, stageOffBrowser } from "./dom-setup.js";

type Msg = Record<string, unknown>;
declare const window: any;
declare const document: any;
type Found = { kind: string; a: string; b?: string };

const C15 = "ABCDEFGHIJKLMNO";
const at15 = (n: string) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
const GOMOKU = ["H8", "H9", "I7", "G9", "G7", "I9", "J6", "F9"].map(at15);
const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", sides: { gomoku: "first", go: "first", xiangqi: "first" }, primerSeen: { xiangqi: true, go: true }, primerAsked: { go: true, xiangqi: true } };
const LEFT = { type: "left", available: true, left: { round: 4, day: 90, dayMax: 100, low: false, ready: true, level: "normal" } };
const ACCESS = { type: "access", access: { debug: false, as: null, stage: 2, real: 2, stageName: "棋友", can: { blitz: true } } };
const her = (id: string, text: string, turn: number) => ({ type: "her", id, kind: "moment", text, via: "model", done: true, turn });
const SAYS = [her("c", "开局还算稳，你这手挂得早了点。", 2), her("b", "这一手有点意思。", 8)];
const IGNORE = ["#fx", "#fly", ".lit-over", ".lit-drift", "#keytip", ".sr-only", ".vh", "#side-more"];

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("矮窗口：棋盘差不多和窗口一样高，状态挪到左上，不压字（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    // 这一组量的是按窗口尺寸排（窄窗、矮窗、几种宽度），固定画面开着时页面看到的窗口总在 1600 × 900 以上、走不到这几支：关掉固定画面测。
    browser = stageOffBrowser((await launchBrowser(pw!.chromium)).browser);
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  async function open(w: number, h: number, game: string, prefs: Msg = {}) {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    await pauseClock(page, new Date("2026-12-08T15:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await page.evaluate((ms: Msg[]) => ms.forEach((m) => window.__deliver(m)), [{ type: "prefs", prefs: { ...PREFS, game, ...prefs }, talkLevel: "normal" }, LEFT, ACCESS]);
    await page.evaluate(([mv, g]: [number[], string]) => (window.__boardGamesSetup(mv, { you: "black", game: g }), window.__boardGamesHush()), [game === "gomoku" ? GOMOKU : [], game] as [number[], string]);
    await page.evaluate((ms: Msg[]) => ms.forEach((m) => window.__deliver(m)), [{ type: "record-id", id: "20261208-150000-a1b2" }, ...SAYS]);
    await page.clock.runFor(600);
    await page.evaluate(() => document.getAnimations().forEach((a: any) => a.effect?.getComputedTiming().endTime !== Infinity && a.finish?.()));
    await page.clock.runFor(100);
    return page;
  }
  const rect = (page: Page, sel: string) =>
    page.evaluate((s: string) => {
      const r = document.querySelector(s).getBoundingClientRect();
      return { x: r.left, y: r.top, w: r.width, h: r.height, right: r.right, bottom: r.bottom };
    }, sel);
  const bad = async (page: Page) => ((await page.evaluate(scanLayout as unknown as (o: unknown) => Found[], { ignore: IGNORE })) as Found[]).filter((f) => !["target", "small", "low"].includes(f.kind));

  it("844×390 五子棋限时：棋盘至少窗口高的 90%，状态在左上不压棋盘，香盒、两只罐都在，不压字", async () => {
    const page = await open(844, 390, "gomoku", { limit: { gomoku: "mid", go: "mid", xiangqi: "fast" } });
    expect(await page.evaluate(() => document.getElementById("card").dataset.shortWin)).toBe("1");
    const b = await rect(page, "#board");
    expect(b.h).toBeGreaterThanOrEqual(390 * 0.9);
    expect(b.y).toBeGreaterThanOrEqual(0);
    expect(b.bottom).toBeLessThanOrEqual(390);
    const mid = await rect(page, "#mid");
    expect(mid.right).toBeLessThanOrEqual(b.x);
    expect(await page.evaluate(() => document.getElementById("tseals").dataset.mode)).toBe("incense");
    // 这一局的按钮还在盘边里、点得着（至少 32 像素高），没出窗口
    const s = await rect(page, "#slips");
    expect(s.h).toBeGreaterThanOrEqual(32);
    expect(s.bottom).toBeLessThanOrEqual(390);
    expect(await bad(page)).toEqual([]);
    await page.close();
  }, 30_000);

  it("667×375 象棋：棋盘至少窗口高的 90%，不压字", async () => {
    const page = await open(667, 375, "xiangqi");
    const b = await rect(page, "#board");
    expect(b.h).toBeGreaterThanOrEqual(375 * 0.9);
    expect(await bad(page)).toEqual([]);
    await page.close();
  }, 30_000);

  it("844×390 对话开着：对话那张纸只铺在左边桌面上，不压住棋盘左边的坐标", async () => {
    const page = await open(844, 390, "gomoku");
    await page.evaluate(() => {
      if (document.getElementById("chat-panel")?.inert !== false) document.getElementById("chat-toggle").click();
    });
    await page.clock.runFor(800);
    const b = await rect(page, "#board");
    const c = await rect(page, "#chat-panel");
    expect(c.w).toBeGreaterThan(150);
    // 和宽窗口一样只压进棋盘画布的边一点（盘边留的那一圈），不到坐标和网格
    expect(c.right).toBeLessThanOrEqual(b.x + 16);
    expect(await bad(page)).toEqual([]);
    await page.close();
  }, 30_000);

  it("844×390 菜单点进棋缘：那一页的底停在右下角的罐上面（不让罐压住页里的按钮）", async () => {
    const page = await open(844, 390, "gomoku");
    await page.evaluate(() => {
      if (document.getElementById("menu").hidden) document.getElementById("menubtn").click();
      document.querySelector('#menu [data-go="bond"]').click();
    });
    await page.clock.runFor(800);
    const sb = await page.evaluate(() => parseFloat(document.getElementById("card").style.getPropertyValue("--side-bottom")));
    expect(sb).toBeGreaterThan(60);
    const side = await rect(page, "#side");
    expect(side.bottom).toBeLessThanOrEqual(390 - sb + 1);
    await page.close();
  }, 30_000);

  it("667×375 复盘：上沿那一格不写键盘提示（放不下、手机多半没有键盘）", async () => {
    const page = await open(667, 375, "xiangqi");
    await page.evaluate(() => window.__boardGamesScene("xq-lose", { act: true }));
    await page.waitForFunction(() => (window.__boardGamesFeel?.finish?.(), document.getElementById("ledger").classList.contains("rv")), undefined, { timeout: 12_000, polling: 100 }).catch(() => {});
    for (let k = 0; k < 40 && !(await page.evaluate(() => document.getElementById("ledger").classList.contains("rv"))); k++) await page.clock.runFor(300);
    expect(await page.evaluate(() => document.getElementById("ledger").classList.contains("rv"))).toBe(true);
    expect(await page.evaluate(() => document.getElementById("modeline").textContent.trim())).toBe("");
    expect(await bad(page)).toEqual([]);
    await page.close();
  }, 40_000);

  it("中窗口 900×640 不进矮窗口那一档（状态还在上沿正中）", async () => {
    const page = await open(900, 640, "gomoku");
    expect(await page.evaluate(() => document.getElementById("card").dataset.shortWin)).toBeUndefined();
    expect(await page.evaluate(() => document.getElementById("mid").classList.contains("off-top"))).toBe(false);
    expect(await page.evaluate(() => document.getElementById("card").style.getPropertyValue("--side-bottom"))).toBe("");
    await page.close();
  }, 30_000);
});
