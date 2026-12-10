// 桌上的竹简、茶杯、茶壶（web/table-props.js、feel-props.js 的 extrasFor）和「字压在摆件上垫雾」（main.js 的 renderHazes、css/table.css 的 .prop-haze）：
// 罐 / 盒只按棋盘摆、不给字让路；中等窗口竹简放不下只放杯和壶；她那一句压到她的罐上时，字底下有一层糊开的雾。
// 要无头 Chromium（Playwright）：装了才跑，没装整组跳过。时间用假时钟（pauseClock）。
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, NO_LIGHT, serveWeb, pw, type Page, type Browser } from "./dom-setup.js";

type Msg = Record<string, unknown>;
declare const window: any;
declare const document: any;
declare const getComputedStyle: any;

const C15 = "ABCDEFGHIJKLMNO";
const at15 = (n: string) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
const GOMOKU = ["H8", "I9", "I7", "G9", "J6", "K5"].map(at15);
const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", sides: { gomoku: "first", go: "first", xiangqi: "first" }, primerSeen: { xiangqi: true, go: true }, primerAsked: { go: true, xiangqi: true } };
const LEFT = { type: "left", available: true, left: { round: 4, day: 90, dayMax: 100, low: false, ready: true, level: "normal" } };
const ACCESS = { type: "access", access: { debug: false, as: null, stage: 2, real: 2, stageName: "棋友", can: { blitz: true } } };
// 844×390 罐底下一列写不下、挪到罐上一列写得下的一句（再长一点两处都要分开写，就留在罐底下）
const SAY = { type: "her", id: "a", kind: "opening", text: "认真下哦，别赖我。", via: "line", done: true, turn: 0 };
/** 截图量出来的：她那只罐最高到左上「枰」下面这么多（feel-props.js 的 TOP_CLEAR）。 */
const TOP_CLEAR = 56;

let server: Server;
let browser: Browser;
let base = "";

type P = { type: string; x: number; y: number; color?: number; who?: string; x0: number; y0: number; x1: number; y1: number };

describe.skipIf(!pw)("桌上的竹简、茶具；罐不给字让路，字压上来垫雾（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    browser = (await launchBrowser(pw!.chromium)).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  async function open(w: number, h: number, extra: Record<string, unknown> = {}) {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    await pauseClock(page, new Date("2026-12-08T15:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await page.evaluate((ms: Msg[]) => ms.forEach((m) => window.__deliver(m)), [{ type: "prefs", prefs: { ...PREFS, ...extra }, talkLevel: "normal" }, LEFT, ACCESS]);
    await page.evaluate((mv: number[]) => (window.__boardGamesSetup(mv, { you: "black" }), window.__boardGamesHush()), GOMOKU);
    await page.evaluate((ms: Msg[]) => ms.forEach((m) => window.__deliver(m)), [{ type: "record-id", id: "20261208-150000-a1b2" }, SAY]);
    await page.clock.runFor(1500);
    await page.evaluate(() => document.getAnimations().forEach((a: any) => a.effect?.getComputedTiming().endTime !== Infinity && a.finish?.()));
    await page.clock.runFor(100);
    return page;
  }
  /** 摆件（#wrap 里的坐标）和棋盘在 #wrap 里的位置。 */
  const state = (page: Page) =>
    page.evaluate(() => {
      const wr = document.getElementById("wrap").getBoundingClientRect();
      const b = document.getElementById("board").getBoundingClientRect();
      return { props: window.__boardGamesProps() as P[], board: { x: b.left - wr.left, y: b.top - wr.top, s: b.width } };
    });

  it("1200×780：右边一卷竹简，右上她的壶和杯，棋盘左下你的杯；900×640：竹简放不下；两种窗口她那只罐都在棋盘上沿（最高到「枰」下面），不往下挪", async () => {
    for (const [w, h] of [
      [1200, 780],
      [900, 640],
    ]) {
      const page = await open(w, h);
      const { props, board } = await state(page);
      const kinds = props.map((p) => p.type).sort();
      expect(kinds, `${w}`).toEqual(w === 1200 ? ["bamboo", "bowl", "bowl", "cup", "cup", "teapot"] : ["bowl", "bowl", "cup", "cup", "teapot"]);
      const her = props.find((p) => p.type === "bowl" && p.color === 2)!;
      expect(Math.abs(her.y0 - Math.max(board.y, TOP_CLEAR)), `${w}`).toBeLessThan(1);
      for (const p of props.filter((q) => q.type !== "bowl")) {
        if (p.who === "you") {
          // 你的杯在棋盘左边、她那只罐底下
          expect(p.x1, `${w} ${p.type}`).toBeLessThan(board.x);
          expect(p.y0, `${w} ${p.type}`).toBeGreaterThan(her.y1);
          expect(p.x0, `${w} ${p.type}`).toBeGreaterThanOrEqual(0);
        } else {
          expect(p.x0, `${w} ${p.type}`).toBeGreaterThan(board.x + board.s);
          expect(p.x1, `${w} ${p.type}`).toBeLessThanOrEqual(w);
        }
      }
      // 光照层关着时画在 #props 上
      expect(await page.evaluate(() => !document.getElementById("props").hidden)).toBe(true);
      await page.close();
    }
  }, 40_000);

  it("844×390：她那一句往上挪到罐上写（罐底下放不下整句），罐不动；压着的那一块字底下一层雾（糊开、在字底下、在罐上面）", async () => {
    const page = await open(844, 390);
    const { props, board } = await state(page);
    const her = props.find((p) => p.type === "bowl" && p.color === 2)!;
    expect(Math.abs(her.y0 - Math.max(board.y, TOP_CLEAR))).toBeLessThan(1);
    const o = await page.evaluate(() => {
      const wr = document.getElementById("wrap").getBoundingClientRect();
      const box = (e: any) => {
        const r = e.getBoundingClientRect();
        return { x0: r.left - wr.left, y0: r.top - wr.top, x1: r.right - wr.left, y1: r.bottom - wr.top };
      };
      const haze = document.querySelector('.prop-haze[data-for="herline"]');
      const hl = document.getElementById("herline");
      return {
        cut: document.getElementById("herline-say").classList.contains("cut"),
        herline: box(hl),
        haze: haze ? box(haze) : null,
        blur: haze ? getComputedStyle(haze).backdropFilter : "",
        hazeZ: Number(getComputedStyle(document.getElementById("prop-hazes")).zIndex),
        textZ: Number(getComputedStyle(hl).zIndex),
      };
    });
    expect(o.cut).toBe(false);
    // 她那一句和她的罐叠着
    expect(o.herline.x0 < her.x1 && her.x0 < o.herline.x1 && o.herline.y0 < her.y1 && her.y0 < o.herline.y1).toBe(true);
    expect(o.haze).not.toBeNull();
    expect(o.blur).toContain("blur");
    expect(o.hazeZ).toBeLessThan(o.textZ);
    // 雾盖住叠着的那一块（四边放大一点）
    expect(o.haze!.x0).toBeLessThanOrEqual(Math.max(o.herline.x0, her.x0));
    expect(o.haze!.y0).toBeLessThanOrEqual(Math.max(o.herline.y0, her.y0));
    expect(o.haze!.x1).toBeGreaterThanOrEqual(Math.min(o.herline.x1, her.x1));
    await page.close();
  }, 30_000);

  it("1200×780：字不压摆件就不垫雾", async () => {
    const page = await open(1200, 780);
    expect(await page.evaluate(() => document.querySelectorAll(".prop-haze").length)).toBe(0);
    await page.close();
  }, 30_000);

  /** 热气：几只杯、动没动、画了几帧；两张小画布上有没有画东西。 */
  const steam = (page: Page) =>
    page.evaluate(() => {
      const cvs = [...document.querySelectorAll("#steam .steam-cup")];
      const inked = cvs.map((c: any) => {
        const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
        let a = 0;
        for (let i = 3; i < d.length; i += 4) a += d[i];
        return a > 0;
      });
      return { ...window.__boardGamesSteam(), canvases: cvs.length, inked, z: Number(getComputedStyle(document.getElementById("steam")).zIndex), textZ: Number(getComputedStyle(document.getElementById("herline")).zIndex) };
    });

  it("热气：两只杯上各一张小画布，在字底下；一直在飘（约 20 帧一秒），窗口藏起来就停、回来接着飘", async () => {
    const page = await open(1200, 780);
    const a = await steam(page);
    expect(a.cups).toBe(2);
    expect(a.canvases).toBe(2);
    expect(a.running).toBe(true);
    expect(a.z).toBeLessThan(a.textZ);
    await page.clock.runFor(1000);
    const b = await steam(page);
    expect(b.inked).toEqual([true, true]);
    // 限着帧数：一秒十几到三十帧，不是每个 rAF 都画
    expect(b.frames - a.frames).toBeGreaterThanOrEqual(12);
    expect(b.frames - a.frames).toBeLessThanOrEqual(31);
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { value: true, configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    const c = await steam(page);
    expect(c.running).toBe(false);
    await page.clock.runFor(2000);
    expect((await steam(page)).frames).toBe(c.frames);
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { value: false, configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.clock.runFor(500);
    const d = await steam(page);
    expect(d.running).toBe(true);
    expect(d.frames).toBeGreaterThan(c.frames);
    await page.close();
  }, 30_000);

  it("动效「关」：热气只画一张静的（更淡），不排帧", async () => {
    const page = await open(1200, 780, { motion: "off" });
    const a = await steam(page);
    expect(a.cups).toBe(2);
    expect(a.running).toBe(false);
    expect(a.inked).toEqual([true, true]);
    await page.clock.runFor(3000);
    const b = await steam(page);
    expect(b.frames).toBe(a.frames);
    expect(b.strength).toBeLessThan(0.7);
    await page.close();
  }, 30_000);
});
