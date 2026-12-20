// 设置页左边的分组目录（web/fold.js 的 setToc、web/css/pages.css「设置页」）：当前组标着、是一枚墨底纸色字的签；点一项跳到那一组；
// 藏着的组目录上也藏；进这一页时焦点落在第一项设置上、不在目录上；一项够大；快捷键表的长说明在分句之间折行。
// 要无头 Chromium（Playwright）：装了才跑，没装（比如 CI）整组跳过。时间一律用 Playwright 的假时钟（pauseClock）。
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { openPage } from "./helpers.js";
import { pauseClock, NO_LIGHT, serveWeb, pw, type Page, type Browser } from "./dom-setup.js";

type Msg = Record<string, unknown>;
declare const window: any;
declare const document: any;
declare const getComputedStyle: any;

const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", primerSeen: { xiangqi: true, go: true } };

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("设置页的分组目录（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    browser = (await launchBrowser(pw!.chromium, { lit: false })).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  }, 30_000);

  async function open() {
    const page = await browser.newPage({ viewport: { width: 1200, height: 780 } });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await pauseClock(page, new Date("2026-12-01T12:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await page.evaluate((prefs: Msg) => window.__deliver({ type: "prefs", prefs, talkLevel: "normal" }), PREFS);
    await page.clock.runFor(300);
    await openPage(page, "settings");
    await page.clock.runFor(600);
    return page;
  }
  const toc = (page: Page) =>
    page.evaluate(() => {
      const box = document.getElementById("p-settings");
      const items = [...box.querySelectorAll(".set-toc li")];
      const cur = box.querySelector('.set-toc button[aria-current="true"]');
      return {
        shown: items.filter((li: any) => !li.hidden).map((li: any) => li.textContent.trim()),
        cur: cur?.textContent ?? null,
        tag: cur ? getComputedStyle(cur, "::before").opacity : null,
        tagIsInk: cur ? getComputedStyle(cur, "::before").backgroundColor !== getComputedStyle(cur).color : null,
        tagW: cur ? parseFloat(getComputedStyle(cur, "::before").width) : 0,
        tagH: cur ? parseFloat(getComputedStyle(cur, "::before").height) : 0,
        others: [...box.querySelectorAll('.set-toc button:not([aria-current="true"])')].filter((b: any) => !b.parentElement.hidden).map((b: any) => getComputedStyle(b, "::before").opacity),
        top: box.scrollTop,
      };
    });

  it("进设置：目录列出看得见的几组，第一组标着（墨签，别的没有）；焦点在第一项设置上，不在目录上", async () => {
    const page = await open();
    const r = await toc(page);
    expect(r.shown.slice(0, 2)).toEqual(["画面", "声响"]);
    expect(r.shown).toContain("旧记");
    expect(r.cur).toBe("画面");
    expect(r).toMatchObject({ tag: "1", tagIsInk: true });
    expect(new Set(r.others)).toEqual(new Set(["0"]));
    const at = await page.evaluate(() => {
      const box = document.getElementById("p-settings");
      const hidden = [...box.querySelectorAll(".set-toc button")].filter((b: any) => document.getElementById(b.dataset.to).hidden !== b.parentElement.hidden).length;
      const b = box.querySelector(".set-toc button").getBoundingClientRect();
      const head = box.querySelector("#set-h-view").getBoundingClientRect();
      const seg = box.querySelector(".seg button").getBoundingClientRect();
      const k = b.height / box.querySelector(".set-toc button").offsetHeight;
      return { inToc: !!document.activeElement.closest(".set-toc"), inPage: box.contains(document.activeElement), hidden, w: b.width, h: b.height, leftOfHead: b.right <= head.left, segW: seg.width / k, segH: seg.height / k };
    });
    expect(at).toMatchObject({ inToc: false, inPage: true, hidden: 0, leftOfHead: true });
    // 可点区域：1200 宽的窗口里至少 32px 高、整行宽
    expect(at.h).toBeGreaterThanOrEqual(32);
    expect(at.w).toBeGreaterThanOrEqual(60);
    // 墨签比一项矮、比右边选中的选项小：不和它们排成一排控件
    expect(r.tagH).toBeLessThan(at.segH);
    expect(r.tagW).toBeLessThan(at.segW);
    await page.close();
  }, 60_000);

  it("点目录上的一组：标到那一组、页面滚过去、那一组的标题亮一下再收；自己再滚回顶，标回第一组", async () => {
    const page = await open();
    await page.click('.set-toc [data-to="set-h-old"]');
    await page.clock.runFor(100);
    let r = await toc(page);
    expect(r.cur).toBe("旧记");
    expect(r.top).toBeGreaterThan(0);
    expect(await page.evaluate(() => document.getElementById("set-h-old").hasAttribute("data-hit"))).toBe(true);
    await page.clock.runFor(1200);
    expect(await page.evaluate(() => document.getElementById("set-h-old").hasAttribute("data-hit"))).toBe(false);
    await page.evaluate(() => {
      const box = document.getElementById("p-settings");
      box.dispatchEvent(new Event("wheel"));
      box.scrollTop = 0;
      box.dispatchEvent(new Event("scroll"));
    });
    await page.clock.runFor(100);
    r = await toc(page);
    expect(r).toMatchObject({ cur: "画面", top: 0 });
    await page.close();
  }, 60_000);

  it("快捷键表：长说明一个分句一段，折行落在分句之间", async () => {
    const page = await open();
    await page.evaluate(() => (document.getElementById("keys-fold").open = true));
    await page.clock.runFor(600);
    const split = await page.evaluate(() =>
      [...document.querySelectorAll(".keys-all dd span")].filter((s: any) => s.getClientRects().length > 1 || s.getBoundingClientRect().height > 1.9 * parseFloat(getComputedStyle(s).lineHeight)).map((s: any) => s.textContent),
    );
    expect(split).toEqual([]);
    expect(await page.textContent(".keys-all dd:nth-of-type(2)")).toBe("放下拿起的子；收起新局笺、确认；启蒙：回课表");
    await page.close();
  }, 60_000);
});
