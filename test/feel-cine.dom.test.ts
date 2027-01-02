// 关键时刻的镜头（web/feel-cine.js）在真页面里：五子棋连五那一手先停一下再起大字，大字起来时压黑边、推近、四周淡下去，播完全部收回；
// 「少」只淡、不停；「关」和系统减少动态效果什么都没有；播着时按 Esc 跳到最后也收回；开局点「开始」那一下压着、退开。
// 要无头 Chromium（Playwright）：装了才跑，没装整组跳过。时间用 Playwright 的假时钟（pauseClock）。
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pauseClock, NO_LIGHT, serveWeb, pw, type Browser, type Page, stageScale } from "./dom-setup.js";
import { CINE, CINE_END_DUR, CINE_OPEN_DUR } from "../web/feel-cine.js";
import { END_DUR } from "../web/feel-end.js";
import { KEY } from "../web/feel-moments.js";

declare const window: any;
declare const document: any;

const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal" };
const C15 = "ABCDEFGHIJKLMNO";
const at15 = (n: string) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
// 你执黑，H8–K8 四颗、轮到你：下 G8 连五（同 feel-e4.dom.test.ts）
const FOUR = ["H8", "H9", "I8", "I9", "J8", "J9", "K8", "G7"].map(at15);

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("关键时刻的镜头（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    browser = await pw!.chromium.launch();
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  async function open(prefs: Record<string, unknown> = {}, reduced = false) {
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, reducedMotion: reduced ? "reduce" : "no-preference" });
    await pauseClock(page, new Date("2026-11-22T12:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await page.evaluate((p: unknown) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), { ...PREFS, ...prefs });
    await page.clock.runFor(50);
    return page;
  }
  async function win(page: Page) {
    await page.evaluate((m: number[]) => (window.__boardGamesSetup(m, { you: "black" }), window.__boardGamesHush()), FOUR);
    await page.clock.runFor(1200);
    await page.evaluate(() => (window.__boardGamesHush(), window.__boardGamesFeel.finish()));
    await page.mouse.move(2, 770);
    await page.clock.runFor(50);
    const r = await (await page.$("#board")).boundingBox();
    const [x, y] = await page.evaluate((c: number) => window.__boardGamesPointOf(c), at15("G8"));
    const k = await stageScale(page);
    await page.mouse.click(r.x + x * k, r.y + y * k);
    await page.evaluate(() => window.__boardGamesHush());
    // 关键一手 +「敲」播完那一刻（大字从这之后起）
    return (await page.evaluate(() => window.__boardGamesFeel.remaining("lead"))) as number;
  }
  const cam = (page: Page) =>
    page.evaluate(() => {
      const card = document.getElementById("card");
      const bars = [...document.querySelectorAll(".cine-bar")].map((b: any) => b.getBoundingClientRect().height);
      return {
        live: window.__boardGamesCine.live() as boolean,
        bars,
        // 推近、淡下去是挂在各样东西上的动画（web/feel-cine.js；顶栏淡的是它里面的各样，不是顶栏本身）：看算出来的样式，平常（没有、或停在 1）记成 ""
        scale: ((v: string) => (v === "none" || v === "1" ? "" : v))((globalThis as any).getComputedStyle(document.getElementById("wrap")).scale),
        fade: ((v: string) => (v === "none" ? "" : (/opacity\(([\d.]+)\)/.exec(v)?.[1] ?? v)))((globalThis as any).getComputedStyle(document.querySelector("#bar > *")).filter),
        cineAttr: card.hasAttribute("data-cine") as boolean,
        hidden: bars.length === 2 && document.querySelector(".cine-bar").getAttribute("aria-hidden") === "true",
      };
    });
  /** 大字层上有没有画东西。 */
  const bigInk = (page: Page) =>
    page.evaluate(() => {
      const c = document.getElementById("big");
      const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 3; i < d.length; i += 4 * 97) if (d[i] > 8) n++;
      return n;
    });
  const calm = { live: false, bars: [0, 0], scale: "", fade: "", cineAttr: false, hidden: true };

  it("正常：决胜那一手停一下再起大字；大字起来时压黑边、推近、四周淡下去；播完全部收回，终局总时长不变", { timeout: 30_000 }, async () => {
    const page = await open();
    expect(await cam(page)).toEqual(calm);
    const lead = await win(page);
    expect(lead).toBeGreaterThan(KEY.dur - 100);
    // 终局整段还是 lead + END_DUR.win（停的那一下算在大字里）
    const rem = (await page.evaluate(() => window.__boardGamesFeel.remaining())) as number;
    expect(rem).toBeLessThanOrEqual(lead + END_DUR.win + 30);
    // 停的那一下：大字还没起、镜头没动
    await page.clock.runFor(lead + CINE.hold / 2);
    expect(await bigInk(page)).toBe(0);
    expect((await cam(page)).live).toBe(false);
    // 压到最紧
    await page.clock.runFor(CINE.hold / 2 + CINE.end.in + 100);
    expect(await bigInk(page)).toBeGreaterThan(0);
    const c = await cam(page);
    expect(c.live).toBe(true);
    expect(c.bars[0]).toBeCloseTo(900 * CINE.bars, 0);
    expect(Number(c.scale)).toBeCloseTo(1 + CINE.push, 4);
    expect(Number(c.fade)).toBeCloseTo(1 - CINE.fade, 3);
    // 镜头在大字播完以前就收回
    await page.clock.runFor(CINE_END_DUR);
    expect(await cam(page)).toEqual(calm);
    await page.clock.runFor(END_DUR.win);
    expect(await cam(page)).toEqual(calm);
    expect(await page.evaluate(() => window.__boardGamesFeel.busy())).toBe(false);
    await page.close();
  });

  it("「少」：不停、不压黑边、不推近，只把四周淡下去再淡回来", { timeout: 30_000 }, async () => {
    const page = await open({ motion: "less" });
    const lead = await win(page);
    await page.clock.runFor(lead + 120);
    expect(await bigInk(page)).toBeGreaterThan(0);
    await page.clock.runFor(CINE.end.in);
    const c = await cam(page);
    expect(c.live).toBe(true);
    expect(c.bars).toEqual([0, 0]);
    expect(c.scale).toBe("");
    expect(Number(c.fade)).toBeLessThan(0.5);
    await page.clock.runFor(END_DUR.win);
    expect(await cam(page)).toEqual(calm);
    await page.close();
  });

  it("「关」、系统减少动态效果：终局、开局都什么都没有", { timeout: 40_000 }, async () => {
    for (const [prefs, reduced] of [[{ motion: "off" }, false], [{}, true]] as const) {
      const page = await open(prefs, reduced);
      const lead = await win(page);
      for (const t of [lead + 100, CINE.hold + CINE.end.in, 400, 1000]) {
        await page.clock.runFor(t);
        expect(await cam(page)).toEqual(calm);
      }
      await page.close();
    }
  });

  it("播着时按 Esc 跳到最后：镜头当下收回", { timeout: 30_000 }, async () => {
    const page = await open();
    const lead = await win(page);
    await page.clock.runFor(lead + CINE.hold + CINE.end.in + 50);
    expect((await cam(page)).live).toBe(true);
    await page.keyboard.press("Escape");
    await page.clock.runFor(20);
    expect(await cam(page)).toEqual(calm);
    await page.close();
  });

  it("开局：新局页点「开始」，黑边压着、棋盘推近，停一下退开；「少」只淡", { timeout: 30_000 }, async () => {
    for (const motion of ["normal", "less"]) {
      const page = await open({ motion });
      await page.click("#sheet-go");
      // 点下去先揭晓执子、停一下才开局（web/menu/sheet.js 的 npBegin）：等到开局那一刻
      for (let i = 0; i < 100 && !(await page.evaluate(() => window.__sent.some((m: any) => m.type === "game-start"))); i++) await page.clock.runFor(25);
      await page.clock.runFor(30);
      const c = await cam(page);
      expect(c.live).toBe(true);
      if (motion === "normal") {
        expect(c.bars[0]).toBeGreaterThan(40);
        expect(Number(c.scale)).toBeCloseTo(1 + CINE.push, 3);
      } else {
        expect(c.bars).toEqual([0, 0]);
        expect(c.scale).toBe("");
      }
      expect(Number(c.fade)).toBeLessThan(0.5);
      await page.clock.runFor(CINE_OPEN_DUR + 100);
      expect(await cam(page)).toEqual(calm);
      await page.close();
    }
  });

  it("闲时的预演放到一半点「开始」：按下去就收干净，开局照常压着、退开，最后什么都不留", async () => {
    const page = await open({ motion: "normal", sides: { gomoku: "first" } });
    // 正在放的预演：#wrap 上那一段停在 1 出头一点点
    const rehearsing = () => page.evaluate(() => document.getElementById("wrap").getAnimations().some((a: any) => a.id !== "cine" && a.effect.getKeyframes().some((k: any) => Number(k.scale) > 1)) as boolean);
    for (let i = 0; i < 400 && !(await rehearsing()); i++) {
      await page.clock.runFor(16);
      await new Promise((r) => setTimeout(r, 5));
    }
    expect(await rehearsing()).toBe(true);
    const r = await (await page.$("#sheet-go")).boundingBox();
    await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
    expect(await rehearsing()).toBe(true);
    await page.mouse.down();
    expect(await rehearsing()).toBe(false);
    expect((await cam(page)).live).toBe(false);
    await page.mouse.up();
    expect((await cam(page)).live).toBe(true);
    await page.clock.runFor(CINE_OPEN_DUR + 400);
    const c = await cam(page);
    expect(c.live).toBe(false);
    expect(c.scale).toBe("");
    expect(c.bars.every((h) => h === 0)).toBe(true);
    expect(await page.evaluate(() => document.getElementById("wrap").style.willChange as string)).toBe("");
    await page.close();
  }, 60_000);

  it("预演被按键打断：三秒后补一次，补完就不再放", async () => {
    const page = await open({ motion: "normal" });
    await page.evaluate(() => {
      window.__plays = 0;
      const wrap = document.getElementById("wrap");
      const animate = wrap.animate.bind(wrap);
      wrap.animate = (k: any, t: any) => (k[0]?.scale && window.__plays++, animate(k, t));
    });
    const plays = () => page.evaluate(() => window.__plays as number);
    const warm = () => page.evaluate(() => window.__boardGamesCine.warm() as boolean);
    for (let i = 0; i < 400 && !(await plays()); i++) await page.clock.runFor(16);
    expect(await plays()).toBe(1);
    await page.keyboard.press("F9");
    expect(await warm()).toBe(false);
    await page.clock.runFor(2500);
    expect(await plays()).toBe(1);
    await page.clock.runFor(3000);
    expect(await plays()).toBe(2);
    expect(await warm()).toBe(true);
    await page.keyboard.press("F9");
    await page.clock.runFor(10_000);
    expect(await plays()).toBe(2);
    await page.close();
  }, 60_000);
});
