// 桌上的竹简、茶杯、茶壶（web/table-props.js、feel-props.js 的 extrasFor）和「字压在摆件上描一圈窄晕」（main.js 的 markOnProps、css/table.css 的 [data-on-prop]）：
// 罐 / 盒只按棋盘摆、不给字让路；中等窗口竹简放不下只放杯和壶；字压到摆件上时摆件不糊不变色，字贴着笔画描一圈晕。
// 要无头 Chromium（Playwright）：装了才跑，没装整组跳过。时间用假时钟（pauseClock）。
import { readFileSync } from "node:fs";
import type { Server } from "node:http";
import { join } from "node:path";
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
// 残局：一道三步杀（同 test/screens/layout-scenes.mjs）
const BANK = JSON.parse(readFileSync(join(__dirname, "..", "web", "puzzles", "gomoku-win.json"), "utf8"));
const PUZ = BANK.find((p: any) => p.kind === "vct" && p.n === 3 && p.level === 2) ?? BANK[0];
/** 截图量出来的：她那只罐最高到左上「枰」下面这么多（feel-props.js 的 TOP_CLEAR）。 */
const TOP_CLEAR = 56;

let server: Server;
let browser: Browser;
let base = "";

type P = { type: string; x: number; y: number; color?: number; who?: string; x0: number; y0: number; x1: number; y1: number };

describe.skipIf(!pw)("桌上的竹简、茶具；罐不给字让路，字压上来描晕（页面）", () => {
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

  it("844×390：她那一句往上挪到罐上写（罐底下放不下整句），罐不动；压在罐上的字标上 data-on-prop、贴着笔画描晕，没有糊开的一块", async () => {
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
      const hl = document.getElementById("herline");
      return {
        cut: document.getElementById("herline-say").classList.contains("cut"),
        herline: box(hl),
        marked: hl.hasAttribute("data-on-prop"),
        shadow: getComputedStyle(hl).textShadow,
        blurred: document.querySelectorAll("#prop-hazes, .prop-haze").length,
      };
    });
    expect(o.cut).toBe(false);
    // 她那一句和她的罐叠着
    expect(o.herline.x0 < her.x1 && her.x0 < o.herline.x1 && o.herline.y0 < her.y1 && her.y0 < o.herline.y1).toBe(true);
    expect(o.marked).toBe(true);
    expect(o.shadow).not.toBe("none");
    // 摆件上不再垫糊开的一层雾
    expect(o.blurred).toBe(0);
    await page.close();
  }, 30_000);

  /** 新局页（五子棋，不摆子）或残局：照 open 起页面，停在那一页。 */
  async function openPage(w: number, h: number, which: "newpage" | "puzzle") {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    await pauseClock(page, new Date("2026-12-08T15:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    const mode = which === "puzzle" ? { tab: "primer", mode: "puzzle", level: "adaptive" } : {};
    await page.evaluate((ms: Msg[]) => ms.forEach((m) => window.__deliver(m)), [{ type: "prefs", prefs: { ...PREFS, ...mode }, talkLevel: "normal" }, LEFT, ACCESS]);
    if (which === "puzzle") {
      await page.evaluate(() => window.__boardGamesPrimer.puzzle("page"));
      await page.evaluate((m: Msg) => window.__deliver(m), { type: "puzzle", view: { level: PUZ.level, done: 12, own: 9, total: BANK.length, puzzle: PUZ, brk: false } });
    }
    await page.clock.runFor(1500);
    await page.evaluate(() => document.getAnimations().forEach((a: any) => a.effect?.getComputedTiming().endTime !== Infinity && a.finish?.()));
    await page.clock.runFor(100);
    return page;
  }
  /** 竹简、茶具相对棋盘左上角的位置（取整），按种类排好。 */
  const rel = (o: { props: P[]; board: { x: number; y: number; s: number } }) =>
    o.props
      .filter((p) => p.type === "bamboo" || p.type === "teapot" || (p.type === "cup" && p.who === "her"))
      .map((p) => `${p.type}:${Math.round(p.x0 - o.board.x)},${Math.round(p.y0 - o.board.y)},${Math.round(p.x1 - p.x0)}`)
      .sort();

  it("新局页、残局：右边那一条的竹简、她的壶和杯照放，相对棋盘和下着时摆得一样（棋盘偏左、右边空出来的不算）", async () => {
    for (const [w, h] of [
      [1200, 780],
      [844, 390],
    ]) {
      const play = await open(w, h);
      const want = rel(await state(play));
      await play.close();
      expect(want.map((t) => t.split(":")[0]), `${w}`).toEqual(["bamboo", "cup", "teapot"]);
      for (const which of ["newpage", "puzzle"] as const) {
        const page = await openPage(w, h, which);
        const st = await state(page);
        expect(rel(st), `${w} ${which}`).toEqual(want);
        await page.close();
      }
    }
  }, 60_000);

  it("新局页右栏、残局题签的字压在壶、杯、竹简上：压着的那几样字标上 data-on-prop、用足墨、贴着笔画描 3px 以内的晕；没压着的不标；摆件不糊", async () => {
    for (const [which, sel] of [
      ["newpage", "#sheet .sheet-col"],
      ["puzzle", "#prdesk"],
    ] as const) {
      const page = await openPage(1200, 780, which);
      const { props } = await state(page);
      const o = await page.evaluate((sel: string) => {
        const wr = document.getElementById("wrap").getBoundingClientRect();
        const box = (r: any) => ({ x0: r.left - wr.left, y0: r.top - wr.top, x1: r.right - wr.left, y1: r.bottom - wr.top });
        const col = document.querySelector(sel);
        const marked = [...col.querySelectorAll("[data-on-prop]")];
        const text = (e: any) => {
          const rg = document.createRange();
          rg.selectNodeContents(e);
          return box(rg.getBoundingClientRect());
        };
        return {
          marked: marked.map((e) => ({ r: text(e), shadow: getComputedStyle(e).textShadow, color: getComputedStyle(e).color })),
          ink: getComputedStyle(document.documentElement).getPropertyValue("--text").trim(),
          blurred: document.querySelectorAll("#prop-hazes, .prop-haze").length,
        };
      }, sel);
      expect(o.marked.length, which).toBeGreaterThan(0);
      const right = props.filter((p) => p.type === "bamboo" || p.type === "teapot" || (p.type === "cup" && p.who === "her"));
      for (const m of o.marked) {
        // 标上的字压着一样右边的摆件
        expect(right.some((p) => p.x0 < m.r.x1 && m.r.x0 < p.x1 && p.y0 < m.r.y1 && m.r.y0 < p.y1), which).toBe(true);
        // 贴着笔画的窄晕：有，最宽 3px
        expect(m.shadow, which).not.toBe("none");
        const blurs = [...m.shadow.matchAll(/(\d+(?:\.\d+)?)px\s*(?:,|$)/g)].map((x) => Number(x[1]));
        expect(Math.max(...blurs), which).toBeLessThanOrEqual(3);
        // 不透明的墨
        expect(m.color, which).not.toMatch(/\/ 0\.|, 0\.\d+\)$/);
      }
      expect(o.blurred, which).toBe(0);
      await page.close();
    }
  }, 40_000);

  it("1200×780：字不压摆件就不标、不描晕", async () => {
    const page = await open(1200, 780);
    expect(await page.evaluate(() => document.querySelectorAll("[data-on-prop]").length)).toBe(0);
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
