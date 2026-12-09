// 宽、中窗口的最左边一列（棋签、玩法签）和新局页右栏一行一样：
//   残局、游历里点左列「对弈」直接回五子棋的新局页（没有旧的新局笺、没有「开始」）；
//   正下着的一局点「残局」封盘，再点「对弈」接着下，不问认负；
//   右栏收着、「换」开着小单子都不滚，小单子贴在那一行下面、和行一样宽，Esc 收起、焦点回「换」。
// 覆盖 web/main.js（renderModes、goMode、railBox、layout 的左列让位）、web/menu/row.js、web/menu/sheet.js（paintRowVals）、web/css/sheet.css、web/css/table.css。
// 要无头 Chromium（Playwright）：装了才跑，没装（比如 CI）整组跳过。时间一律用 Playwright 的假时钟（pauseClock）。
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, NO_LIGHT, serveWeb, pw, type Page, type Browser } from "./dom-setup.js";

type Msg = Record<string, unknown>;
declare const window: any;
declare const document: any;
declare const getComputedStyle: any;

const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "adaptive", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", primerSeen: { xiangqi: true, go: true }, series: true };
// 限时、花样都开了：右栏行最多的时候；游历开了（插件推的 journey 带 open）
const ACCESS = { type: "access", access: { debug: false, as: null, stage: 3, real: 3, stageName: "老对手", can: { blitz: true, series: true, mirror: true, renju: true, wager: true } } };
const WIDE = { width: 1200, height: 780 };
const MID = { width: 900, height: 640 };
const C15 = "ABCDEFGHIJKLMNO";
const at15 = (n: string) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
const GOMOKU = ["H8", "H9", "I7", "G9"].map(at15);

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("最左边一列的玩法签、新局页一行一样的小单子（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    browser = (await launchBrowser(pw!.chromium, { lit: false })).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  }, 30_000);

  const deliver = (page: Page, ms: Msg[]) => page.evaluate((list: Msg[]) => list.forEach((m) => window.__deliver(m)), ms);
  async function open(size = WIDE, prefs: Msg = {}) {
    const page = await browser.newPage({ viewport: size });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await pauseClock(page, new Date("2026-12-01T12:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await deliver(page, [{ type: "prefs", prefs: { ...PREFS, ...prefs }, talkLevel: "normal" }, ACCESS, { type: "journey", game: "gomoku", view: { open: true } }]);
    await page.clock.runFor(300);
    return page;
  }
  const rail = (page: Page, m: string) => page.click(`#modes [data-rail="${m}"]`);
  const state = (page: Page) =>
    page.evaluate(() => {
      const sheet = document.getElementById("sheet");
      const on = document.querySelector("#modes [aria-selected='true']");
      return {
        np: sheet.hasAttribute("data-np") && !sheet.closest("[hidden]") && sheet.getClientRects().length > 0,
        go: !!document.getElementById("sheet-go")?.getClientRects().length && document.getElementById("sheet-go").textContent.trim(),
        on: on?.dataset.rail ?? null,
        page: document.getElementById("card").dataset.primer ?? null,
      };
    });
  /** 右栏那一列和它外面能滚的盒子（overflow auto / scroll）有没有放不下、要滚的；整页滚不滚。 */
  const scrolls = (page: Page) =>
    page.evaluate(() => {
      const col = document.querySelector(".sheet-col");
      let box = false;
      for (let e = col; e && e !== document.body; e = e.parentElement) {
        const o = getComputedStyle(e).overflowY;
        if ((o === "auto" || o === "scroll") && e.scrollHeight > e.clientHeight + 1) box = true;
      }
      return { col: box, doc: document.scrollingElement.scrollHeight > window.innerHeight + 1 };
    });

  it("玩法签平常只写一个字，鼠标停上去在原处展开全名、不挤开别的签", async () => {
    const page = await open();
    const look = () =>
      page.evaluate(() => {
        const b = document.querySelector('#modes [data-rail="puzzle"]') as any;
        const full = b.querySelector(".full") as any;
        return { full: full.getClientRects().length ? full.textContent : null, w: Math.round((document.getElementById("modes") as any).getBoundingClientRect().width) };
      });
    const before = await look();
    expect(before.full).toBe(null);
    await page.hover('#modes [data-rail="puzzle"]');
    const after = await look();
    expect(after.full).toBe("残局");
    expect(after.w).toBe(before.w);
    await page.close();
  });

  it("左列有「对弈 残局 游历」，竖着排在棋签下面，不碰棋盘", async () => {
    const page = await open();
    const r = await page.evaluate(() => {
      const box = (el: any) => el.getBoundingClientRect();
      const tabs = [...document.querySelectorAll("#modes [data-rail]")];
      const kinds = box(document.getElementById("kinds"));
      return {
        names: tabs.map((b: any) => b.getAttribute("aria-label")),
        chars: tabs.map((b: any) => b.querySelector(".one").textContent),
        xs: tabs.map((b: any) => Math.round(box(b).left)),
        below: box(tabs[0]).top >= kinds.bottom,
        clear: Math.max(...tabs.map((b: any) => box(b).right)) <= box(document.getElementById("board")).left,
      };
    });
    expect(r.names).toEqual(["对弈", "残局", "游历"]);
    // 平常只写一个字
    expect(r.chars).toEqual(["弈", "残", "游"]);
    expect(new Set(r.xs).size).toBe(1);
    expect(r.below).toBe(true);
    expect(r.clear).toBe(true);
    expect((await state(page)).on).toBe("play");
    // 宽窗口不再有「换玩法」
    expect(await page.isVisible("#swap")).toBe(false);
    await page.close();
  }, 30_000);

  it("残局里点左列「对弈」：直接回新局页，没有「开始」也没有旧的新局笺", async () => {
    const page = await open();
    await rail(page, "puzzle");
    await page.clock.runFor(400);
    expect((await state(page)).on).toBe("puzzle");
    expect((await state(page)).np).toBe(false);
    await rail(page, "play");
    await page.clock.runFor(400);
    const s = await state(page);
    expect(s.on).toBe("play");
    expect(s.np).toBe(true);
    await page.close();
  }, 30_000);

  it("游历里点左列「对弈」：直接回新局页", async () => {
    const page = await open(WIDE, { tab: "primer", mode: "journey" });
    await page.evaluate(() => window.__boardGamesPrimer.journey("gomoku"));
    await page.clock.runFor(400);
    expect((await state(page)).on).toBe("journey");
    await rail(page, "play");
    await page.clock.runFor(400);
    const s = await state(page);
    expect(s.on).toBe("play");
    expect(s.np).toBe(true);
    await page.close();
  }, 30_000);

  it("正下着点「残局」：这一局封起来（对弈签上有封），再点「对弈」接着下，不问认负", async () => {
    const page = await open();
    await page.evaluate((m: number[]) => (window.__boardGamesSetup(m, { you: "black" }), window.__boardGamesHush()), GOMOKU);
    await page.clock.runFor(1200);
    await rail(page, "puzzle");
    await page.clock.runFor(400);
    expect(await page.evaluate(() => document.querySelector('#modes [data-rail="play"]').classList.contains("sealed"))).toBe(true);
    expect(await page.evaluate(() => window.__boardGames().sealed)).toEqual(["gomoku"]);
    await rail(page, "play");
    await page.clock.runFor(400);
    const r = await page.evaluate(() => ({
      np: document.getElementById("sheet").hasAttribute("data-np") && document.getElementById("sheet").getClientRects().length > 0,
      sealed: document.querySelector('#modes [data-rail="play"]').classList.contains("sealed"),
      state: window.__boardGames(),
    }));
    expect(r.np).toBe(false);
    expect(r.sealed).toBe(false);
    expect(r.state.sealed).toEqual([]);
    expect(r.state.moves).toBe(4);
    expect(r.state.over).toBeFalsy();
    await page.close();
  }, 30_000);

  for (const [name, size] of [["宽窗口", WIDE], ["中窗口", MID]] as const) {
    it(`${name}：右栏收着、小单子开着都不滚；小单子贴在行下面、和行一样宽；Esc 收起、焦点回「换」`, async () => {
      const page = await open(size);
      expect((await state(page)).np).toBe(true);
      expect(await scrolls(page)).toEqual({ col: false, doc: false });
      for (const row of ["sheet-levels", "sheet-limit", "variants"]) {
        await page.click(`#${row} .row-change`);
        await page.clock.runFor(100);
        const m = await page.evaluate((id: string) => {
          const el = document.getElementById(id);
          const pop = el.querySelector(".seg, .chips");
          const a = el.getBoundingClientRect();
          const b = pop.getBoundingClientRect();
          const bg = getComputedStyle(pop).backgroundColor;
          return { open: el.hasAttribute("data-open"), rw: Math.round(a.width), pw: Math.round(b.width), left: Math.round(b.left - a.left), attached: Math.abs(b.top - a.bottom) <= 2 || Math.abs(b.bottom - a.top) <= 2, opaque: !/rgba\(.*, 0?\.\d+\)$/.test(bg) && bg !== "transparent", inWindow: b.top >= 0 && b.bottom <= window.innerHeight, expanded: el.querySelector(".row-change").getAttribute("aria-expanded") };
        }, row);
        expect(m.open).toBe(true);
        expect(m.expanded).toBe("true");
        expect(m.pw).toBe(m.rw);
        expect(m.left).toBe(0);
        expect(m.attached).toBe(true);
        expect(m.opaque).toBe(true);
        expect(m.inWindow).toBe(true);
        expect(await scrolls(page)).toEqual({ col: false, doc: false });
        await page.keyboard.press("Escape");
        await page.clock.runFor(100);
        expect(await page.evaluate((id: string) => document.getElementById(id).hasAttribute("data-open"), row)).toBe(false);
        expect(await page.evaluate((id: string) => document.activeElement === document.querySelector(`#${id} .row-change`), row)).toBe(true);
      }
      await page.close();
    }, 30_000);
  }

  it("小单子：点外面收起；挑一个就收起、那一行的字跟着变；键盘上下挑", async () => {
    const page = await open();
    await page.click("#sheet-levels .row-change");
    await page.clock.runFor(100);
    await page.mouse.click(5, 700);
    await page.clock.runFor(100);
    expect(await page.evaluate(() => document.getElementById("sheet-levels").hasAttribute("data-open"))).toBe(false);
    await page.click("#sheet-levels .row-change");
    await page.clock.runFor(100);
    const before = await page.textContent("#sheet-levels .row-val");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await page.clock.runFor(100);
    expect(await page.evaluate(() => document.getElementById("sheet-levels").hasAttribute("data-open"))).toBe(false);
    expect(await page.textContent("#sheet-levels .row-val")).not.toBe(before);
    await page.close();
  }, 30_000);

  it("「换」是图标按钮，读屏念「换难度」「换限时」「换花样」；新局页没有「细则」", async () => {
    const page = await open();
    const r = await page.evaluate(() => ({
      labels: ["sheet-levels", "sheet-limit", "variants"].map((id) => document.querySelector(`#${id} .row-change`).getAttribute("aria-label")),
      icons: ["sheet-levels", "sheet-limit", "variants"].map((id) => !!document.querySelector(`#${id} .row-change svg use[href="#wi-swap"]`)),
      more: document.getElementById("sheet-more")?.getClientRects().length ?? 0,
    }));
    expect(r.labels).toEqual(["换难度", "换限时", "换花样"]);
    expect(r.icons).toEqual([true, true, true]);
    expect(r.more).toBe(0);
    await page.close();
  }, 30_000);
});
