// 菜单和设置里的动效（docs/board-games-feel.md §4、docs/DESIGN.md）：
//   菜单那一笔朱刷刷出来（遮罩 18% → 100%，0.24 秒）、目录小字晚 0.08 秒淡出；
//   换页（棋录、棋缘、对手、设置）各段淡入上浮，错开、最晚 0.34 秒播完，只在真换了页时播（#side[data-enter]），播完收掉；
//   设置分段按钮的深底从原来那格那边洇过来（data-from）、旧格淡掉，播完按钮自己的底是深色；
//   设置折叠（快捷键、清理）开合时高度和淡入一起动。
//   三档：正常如上；「少」只淡、不挪不长；「关」什么都不动。闲下来不再要帧。
// 覆盖 web/css/menu.css（mi-sweep、side-in）、web/menu/index.js（markEnter）、web/main.js（setRadio、inkFrom）、web/css/pages.css（.page.set .seg、.set-fold）。
// 要无头 Chromium（Playwright）：装了才跑，没装整组跳过。时间用 Playwright 的假时钟（pauseClock），CSS 动画用 freezeAnimations 停住自己拨。
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { freezeAnimations, pauseClock, NO_LIGHT, serveWeb, pw, type Page, type Browser } from "./dom-setup.js";

type Msg = Record<string, unknown>;
type Motion = "normal" | "less" | "off";
/* eslint-disable @typescript-eslint/no-explicit-any */
declare const window: any;
declare const document: any;
declare const getComputedStyle: any;

const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", textSize: "m", textV: 2, primerSeen: { xiangqi: true, go: true } };
/** 数页面要了几回帧（假时钟装好以后再包一层）。茶杯上的热气（web/tea-steam.js）本来就一直在冒，不算。 */
const COUNT_RAF = `
  window.__raf = 0;
  const raf0 = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (f) => {
    if (!String(new Error().stack).includes("tea-steam.js")) window.__raf++;
    return raf0(f);
  };
`;

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("菜单和设置的动效：笔刷、换页、分段按钮、折叠（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    browser = (await launchBrowser(pw!.chromium, { lit: false })).browser;
  }, 60_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  }, 60_000);

  async function open(motion: Motion, prefs: Msg = {}) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 780 } });
    await pauseClock(page, new Date("2026-12-07T12:00:01+08:00"));
    await page.addInitScript(COUNT_RAF);
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await page.evaluate((p: Msg) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), { ...PREFS, motion, ...prefs });
    await page.clock.runFor(300);
    return page;
  }
  /** 打开菜单，把开菜单那一下的动画都播完。 */
  async function menu(page: Page) {
    await page.click("#menubtn");
    await page.clock.runFor(100);
    await page.evaluate(() => document.getAnimations().forEach((a: any) => a.effect.getComputedTiming().endTime !== Infinity && a.finish()));
  }
  /** 点进菜单里的一页。 */
  async function go(page: Page, g: string) {
    await page.evaluate((x: string) => document.querySelector(`#menu [data-go="${x}"]`).click(), g);
    await page.clock.runFor(16);
  }
  /** 页面上这些名字的 CSS 动画（name 是 @keyframes 名，或过渡的属性名）。 */
  const anims = (page: Page, names: string[]) =>
    page.evaluate(
      (n: string[]) =>
        document
          .getAnimations()
          .filter((a: any) => n.includes(a.animationName ?? a.transitionProperty))
          .map((a: any) => {
            const t = a.effect.getComputedTiming();
            const el = a.effect.target;
            return { name: a.animationName ?? a.transitionProperty, pseudo: a.effect.pseudoElement ?? "", el: el.id || el.tagName, delay: t.delay, end: t.endTime, state: a.playState };
          }),
      names,
    ) as Promise<{ name: string; pseudo: string; el: string; delay: number; end: number; state: string }[]>;
  /** 把这些名字的动画拨到第 ms 毫秒（Infinity 是播完）。 */
  const seek = (page: Page, names: string[], ms: number) =>
    page.evaluate(
      ([n, t]: [string[], number]) => {
        for (const a of document.getAnimations() as any[]) {
          if (!n.includes(a.animationName ?? a.transitionProperty)) continue;
          if (t === Infinity) a.finish();
          else a.currentTime = t;
        }
      },
      [names, ms] as [string[], number],
    );
  const focused = (page: Page) => page.evaluate(() => document.activeElement?.dataset?.go ?? null);
  const pseudo = (page: Page, sel: string, prop: string) =>
    page.evaluate(([s, p]: string[]) => getComputedStyle(document.querySelector(s), "::before")[p], [sel, prop]) as Promise<string>;
  /**
   * 折叠的过渡在 ::details-content 上，getAnimations() 拿不到、拨不了：把动画时间轴放得飞快，再逼它出几帧（截图），
   * 看淡入是不是到底了。回 true 是播完了。
   */
  async function playOut(page: Page) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Animation.setPlaybackRate", { playbackRate: 1000 });
    for (let k = 0; k < 5; k++) {
      await (page as unknown as { screenshot(): Promise<Buffer> }).screenshot();
      if (await page.evaluate(() => getComputedStyle(document.getElementById("keys-fold"), "::details-content").opacity === "1")) return true;
    }
    return false;
  }
  /** 闲下来以后 1 秒里要了几回帧。 */
  async function idleFrames(page: Page) {
    await page.evaluate(() => document.getAnimations().forEach((a: any) => a.effect.getComputedTiming().endTime !== Infinity && a.finish()));
    await page.clock.runFor(1500);
    await page.evaluate(() => (window.__raf = 0));
    await page.clock.runFor(1000);
    return page.evaluate(() => window.__raf) as Promise<number>;
  }

  it("笔刷（正常）：键盘挑到下一行，遮罩从 18% 长到 100%（0.24 秒），目录小字晚 0.08 秒淡出；播完是铺满的样子；闲下来不要帧", async () => {
    const page = await open("normal");
    await menu(page);
    await freezeAnimations(page);
    // 打开菜单时焦点在「新局」：往下挑到「棋录」（有目录小字）
    expect(await focused(page)).toBe("new");
    await page.keyboard.press("ArrowDown");
    expect(await focused(page)).toBe("old");
    const row = '#menu [data-go="old"]';
    const sweep = (await anims(page, ["mi-sweep"])).filter((a) => a.pseudo === "::before");
    expect(sweep.length).toBeGreaterThanOrEqual(1);
    expect(Math.max(...sweep.map((a) => a.end))).toBe(240);
    await seek(page, ["mi-sweep"], 0);
    expect(await pseudo(page, row, "maskSize")).toBe("18% 100%");
    await seek(page, ["mi-sweep"], 120);
    const mid = parseFloat(await pseudo(page, row, "maskSize"));
    expect(mid).toBeGreaterThan(18);
    expect(mid).toBeLessThan(100);
    // 目录小字：过渡晚 0.08 秒起
    const toc = await anims(page, ["opacity"]);
    expect(toc.some((a) => a.el === "SMALL" && a.delay === 80)).toBe(true);
    await seek(page, ["mi-sweep", "opacity"], Infinity);
    expect(await pseudo(page, row, "maskSize")).toBe("100% 100%");
    expect(await page.evaluate((s: string) => getComputedStyle(document.querySelector(`${s} small.menu-toc`)).opacity, row)).toBe("1");
    expect(await idleFrames(page)).toBe(0);
    await page.close();
  }, 60_000);

  it("换页（正常）：点进设置，各段淡入上浮、错开，最晚 0.34 秒播完；播完收掉 data-enter，同一页重画不再播；换到棋缘再播", async () => {
    const page = await open("normal");
    await menu(page);
    await freezeAnimations(page);
    await go(page, "settings");
    expect(await page.evaluate(() => document.getElementById("side").hasAttribute("data-enter"))).toBe(true);
    const ins = await anims(page, ["side-in"]);
    expect(ins.length).toBeGreaterThanOrEqual(5);
    expect(new Set(ins.map((a) => a.delay))).toEqual(new Set([0, 30, 60, 90, 120]));
    expect(Math.max(...ins.map((a) => a.end))).toBeLessThanOrEqual(340);
    await seek(page, ["side-in"], 0);
    const first = "#p-settings > h3";
    expect(await page.evaluate((s: string) => [getComputedStyle(document.querySelector(s)).opacity, getComputedStyle(document.querySelector(s)).translate], first)).toEqual(["0", "0px 8px"]);
    await seek(page, ["side-in"], Infinity);
    expect(await page.evaluate((s: string) => [getComputedStyle(document.querySelector(s)).opacity, getComputedStyle(document.querySelector(s)).translate], first)).toEqual(["1", "none"]);
    await page.clock.runFor(450);
    expect(await page.evaluate(() => document.getElementById("side").hasAttribute("data-enter"))).toBe(false);
    // 同一页上点了一项（整页重画）：不再播
    await page.click('#p-settings [data-textsize="s"]');
    await page.clock.runFor(16);
    expect(await page.evaluate(() => document.getElementById("side").hasAttribute("data-enter"))).toBe(false);
    expect((await anims(page, ["side-in"])).filter((a) => a.state !== "finished")).toEqual([]);
    await go(page, "bond");
    expect(await page.evaluate(() => document.getElementById("side").hasAttribute("data-enter"))).toBe(true);
    expect((await anims(page, ["side-in"])).filter((a) => a.state !== "finished").length).toBeGreaterThan(0);
    expect(await idleFrames(page)).toBe(0);
    await page.close();
  }, 60_000);

  it("分段按钮（正常）：深底从原来那格那边洇过来（0.18 秒），旧格淡掉；播完新格的底是深色、旧格没有", async () => {
    const page = await open("normal");
    await menu(page);
    await go(page, "settings");
    await page.clock.runFor(450);
    await freezeAnimations(page);
    // 现在是「中」：点「小」从右边来，点「大」从左边来
    await page.click('#p-settings [data-textsize="s"]');
    await page.clock.runFor(16);
    expect(await page.getAttribute('#p-settings [data-textsize="s"]', "data-from")).toBe("r");
    const tr = await anims(page, ["scale", "opacity", "background-color"]);
    expect(tr.some((a) => a.name === "scale" && a.pseudo === "::before" && a.end === 180)).toBe(true);
    expect(tr.some((a) => a.name === "background-color" && a.delay === 180)).toBe(true);
    await seek(page, ["scale"], 90);
    const half = parseFloat(await pseudo(page, '#p-settings [data-textsize="s"]', "scale"));
    expect(half).toBeGreaterThan(0);
    expect(half).toBeLessThan(1);
    // 从右边来：变形的原点在右沿
    const w = await page.evaluate(() => document.querySelector('#p-settings [data-textsize="s"]').getBoundingClientRect().width);
    expect(parseFloat(await pseudo(page, '#p-settings [data-textsize="s"]', "transformOrigin"))).toBeCloseTo(w, 0);
    await seek(page, ["scale", "opacity", "background-color", "color"], Infinity);
    const accent = await page.evaluate(() => getComputedStyle(document.querySelector('#p-settings [data-textsize="s"]')).backgroundColor);
    expect(accent).not.toBe("rgba(0, 0, 0, 0)");
    expect(await pseudo(page, '#p-settings [data-textsize="m"]', "opacity")).toBe("0");
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('#p-settings [data-textsize="m"]')).backgroundColor)).toBe("rgba(0, 0, 0, 0)");
    await page.click('#p-settings [data-textsize="l"]');
    await page.clock.runFor(16);
    expect(await page.getAttribute('#p-settings [data-textsize="l"]', "data-from")).toBe("l");
    expect(await pseudo(page, '#p-settings [data-textsize="l"]', "transformOrigin")).toMatch(/^0px /);
    expect(await idleFrames(page)).toBe(0);
    await page.close();
  }, 60_000);

  it("折叠（正常）：点开「快捷键」，内容的高度从 0 长出来、淡入；播完是全开的高度（和动效关着直接开一样高）", async () => {
    const page = await open("normal");
    await menu(page);
    await go(page, "settings");
    await page.clock.runFor(450);
    const h = () => page.evaluate(() => document.getElementById("keys-fold").getBoundingClientRect().height) as Promise<number>;
    const shut = await h();
    await freezeAnimations(page);
    await page.click("#keys-fold > summary");
    await page.clock.runFor(16);
    expect(await page.evaluate(() => document.getElementById("keys-fold").open)).toBe(true);
    expect(await h()).toBeLessThan(shut + 20);
    expect(await page.evaluate(() => getComputedStyle(document.getElementById("keys-fold"), "::details-content").transitionProperty)).toContain("block-size");
    expect(await playOut(page)).toBe(true);
    const opened = await h();
    await page.evaluate(() => (document.documentElement.dataset.motion = "off"));
    expect(Math.abs((await h()) - opened)).toBeLessThan(1);
    expect(opened).toBeGreaterThan(shut + 100);
    await page.close();
  }, 60_000);

  it("动效「少」：笔刷只淡入（不长）、换页只淡入（不浮）、分段按钮只淡、折叠的高度直接到位", async () => {
    const page = await open("less");
    await menu(page);
    await freezeAnimations(page);
    await go(page, "settings");
    expect(await anims(page, ["side-in"])).toEqual([]);
    const fades = await anims(page, ["mi-fade"]);
    expect(fades.some((a) => a.el === "H3" && a.end === 150)).toBe(true);
    await seek(page, ["mi-fade"], 0);
    expect(await page.evaluate(() => getComputedStyle(document.querySelector("#p-settings > h3")).translate)).toBe("none");
    await seek(page, ["mi-fade"], Infinity);
    await page.keyboard.press("Escape");
    await page.clock.runFor(16);
    await page.keyboard.press("ArrowDown");
    expect(await focused(page)).toBe("old");
    expect(await anims(page, ["mi-sweep"])).toEqual([]);
    const brush = (await anims(page, ["mi-fade"])).filter((a) => a.pseudo === "::before" && a.state !== "finished");
    expect(brush.length).toBeGreaterThanOrEqual(1);
    expect(brush[0].end).toBe(120);
    expect(await pseudo(page, '#menu [data-go="old"]', "maskSize")).toBe("100% 100%");
    await seek(page, ["mi-fade"], Infinity);
    await go(page, "settings");
    await seek(page, ["mi-fade"], Infinity);
    await page.click('#p-settings [data-textsize="s"]');
    await page.clock.runFor(16);
    expect((await anims(page, ["scale"])).length).toBe(0);
    expect(await pseudo(page, '#p-settings [data-textsize="s"]', "scale")).toBe("1");
    expect((await anims(page, ["opacity"])).some((a) => a.pseudo === "::before" && a.end === 120)).toBe(true);
    await seek(page, ["opacity", "background-color", "color"], Infinity);
    await page.click("#keys-fold > summary");
    await page.clock.runFor(16);
    // 只淡：高度不过渡
    expect(await page.evaluate(() => getComputedStyle(document.getElementById("keys-fold"), "::details-content").transitionProperty)).not.toContain("block-size");
    expect(await playOut(page)).toBe(true);
    expect(await page.evaluate(() => document.getElementById("keys-fold").getBoundingClientRect().height)).toBeGreaterThan(200);
    expect(await idleFrames(page)).toBe(0);
    await page.close();
  }, 60_000);

  it("动效「关」：笔刷、换页、分段按钮、折叠都不动，直接是最后的样子；不挂 data-enter", async () => {
    const page = await open("off");
    await menu(page);
    await freezeAnimations(page);
    await go(page, "settings");
    expect(await page.evaluate(() => document.getElementById("side").hasAttribute("data-enter"))).toBe(false);
    await page.keyboard.press("Escape");
    await page.clock.runFor(16);
    await page.keyboard.press("ArrowDown");
    await go(page, "settings");
    await page.click('#p-settings [data-textsize="s"]');
    await page.click("#keys-fold > summary");
    await page.clock.runFor(16);
    expect(await anims(page, ["mi-sweep", "mi-fade", "side-in", "scale", "opacity", "background-color"])).toEqual([]);
    expect(await pseudo(page, '#p-settings [data-textsize="s"]', "opacity")).toBe("1");
    expect(await page.evaluate(() => document.getElementById("keys-fold").getBoundingClientRect().height)).toBeGreaterThan(200);
    expect(await idleFrames(page)).toBe(0);
    await page.close();
  }, 60_000);
});
