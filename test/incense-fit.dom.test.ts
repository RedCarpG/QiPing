// 限时的香盒、写秒数的小印（web/incense.js、web/main.js 的 renderTimeSeals / placeTimeSeal）在各种窗口里都整个在窗口里：
// 宽、中、矮窗口照旧是香盒；窗口偏高（棋盘按宽撑满、右边桌面比印还窄）时小印挪到上沿那一行，不出窗口、不压棋盘、不压状态和窗口按钮。
// 要无头 Chromium（Playwright）：装了才跑，没装整组跳过。时间用假时钟（pauseClock）。
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, NO_LIGHT, serveWeb, pw, type Page, type Browser, stageOffBrowser } from "./dom-setup.js";

type Msg = Record<string, unknown>;
declare const window: any;
declare const document: any;
declare const getComputedStyle: any;

const C15 = "ABCDEFGHIJKLMNO";
const at15 = (n: string) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
const GOMOKU = ["H8", "I9", "I7", "G9"].map(at15);
const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", limit: { gomoku: "mid", go: "mid", xiangqi: "fast" }, sides: { gomoku: "first", go: "first", xiangqi: "first" } };
const LEFT = { type: "left", available: true, left: { round: 4, day: 90, dayMax: 100, low: false, ready: true, level: "normal" } };
const ACCESS = { type: "access", access: { debug: false, as: null, stage: 2, real: 2, stageName: "棋友", can: { blitz: true } } };

let server: Server;
let browser: Browser;
let base = "";

/** 香盒 / 小印画出来的那一整块（连盒外的刻度数字）、棋盘、状态、窗口按钮。 */
function measure() {
  const t = document.getElementById("tseals");
  if (!t || t.hidden) return null;
  let x0 = 1e9;
  let y0 = 1e9;
  let x1 = -1e9;
  let y1 = -1e9;
  const walk = (el: any) => {
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden") return;
    const r = el.getBoundingClientRect();
    if (el !== t && r.width > 0 && r.height > 0) {
      x0 = Math.min(x0, r.left);
      y0 = Math.min(y0, r.top);
      x1 = Math.max(x1, r.right);
      y1 = Math.max(y1, r.bottom);
    }
    for (const c of el.children) walk(c);
  };
  walk(t);
  const box = (el: any) => {
    const r = el.getBoundingClientRect();
    return { x0: r.left, y0: r.top, x1: r.right, y1: r.bottom };
  };
  return { mode: t.dataset.mode, at: t.dataset.at ?? null, me: { x0, y0, x1, y1 }, board: box(document.getElementById("board")), mid: box(document.getElementById("mid")), acts: box(document.querySelector("#bar .acts")), win: { w: window.innerWidth, h: window.innerHeight } };
}
type Box = { x0: number; y0: number; x1: number; y1: number };
const hit = (a: Box, b: Box) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;

describe.skipIf(!pw)("限时的香盒、小印不出窗口（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    // 这一组量的是按窗口尺寸排（窄窗、矮窗、几种宽度），固定画面开着时页面看到的窗口总在 1600 × 900 以上、走不到这几支：关掉固定画面测。
    browser = stageOffBrowser((await launchBrowser(pw!.chromium)).browser);
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  async function open(w: number, h: number, prefs: Msg = {}) {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    await pauseClock(page, new Date("2026-12-08T10:30:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await page.evaluate((ms: Msg[]) => ms.forEach((m) => window.__deliver(m)), [{ type: "prefs", prefs: { ...PREFS, ...prefs }, talkLevel: "normal" }, LEFT, ACCESS]);
    await page.evaluate((mv: number[]) => (window.__boardGamesSetup(mv, { you: "black" }), window.__boardGamesHush()), GOMOKU);
    await page.clock.runFor(2000);
    return page;
  }
  async function check(page: Page) {
    const m = (await page.evaluate(measure)) as ReturnType<typeof measure>;
    expect(m).not.toBeNull();
    const { me, win, board } = m!;
    expect(me.x0).toBeGreaterThanOrEqual(0);
    expect(me.y0).toBeGreaterThanOrEqual(0);
    expect(me.x1).toBeLessThanOrEqual(win.w);
    expect(me.y1).toBeLessThanOrEqual(win.h);
    // 棋盘画布上沿那一条空边（坐标字母上面）可以压进一点，盘面不压
    expect(hit(me, { ...board, y0: board.y0 + 6 })).toBe(false);
    return m!;
  }

  for (const [w, h] of [
    [1200, 780],
    [1024, 700],
    [900, 640],
    [900, 560],
    [844, 390],
  ])
    it(`${w}×${h}：香盒整个在窗口里、不压棋盘`, { timeout: 30_000 }, async () => {
      const page = await open(w, h);
      expect((await check(page)).mode).toBe("incense");
      await page.close();
    });

  for (const [w, h, ts] of [
    [900, 860, "l"],
    [1000, 960, "s"],
    [1000, 960, "l"],
    [740, 780, "l"],
  ] as [number, number, string][])
    it(`${w}×${h}（字号 ${ts}）窗口偏高：小印挪到上沿那一行，不出窗口、不压棋盘、状态和窗口按钮`, { timeout: 30_000 }, async () => {
      const page = await open(w, h, { textSize: ts });
      const m = await check(page);
      expect(m.mode).toBe("seal");
      expect(m.at).toBe("moved");
      expect(hit(m.me, m.mid)).toBe(false);
      expect(hit(m.me, m.acts)).toBe(false);
      // 放宽回来：回到棋盘右边、照 CSS 摆
      await page.setViewportSize({ width: 1200, height: 780 });
      await page.clock.runFor(1000);
      const back = await check(page);
      expect(back.at).toBeNull();
      await page.close();
    });
});
