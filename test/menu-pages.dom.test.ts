// 菜单各页在真页面上走一遍：
//   各页之间切换只留当前这一页（背景里不留以前的「新局」）；
//   新局页只放这种玩法要的几样（指点 / 启蒙 / 游历不用选难度）；
//   竖写那一句有最小字号，放不下折两列、再截断「…」点开本局；
//   蒙层、菜单、点进去的页空处挂 cirra.drag（假 cirra 照主线的规矩记哪一下拖了）。
// 覆盖 web/main.js（菜单 [data-mm]、renderSheet 的 sheetRows、renderSides、modeShown、fitHerline）、web/kinds.js（sheetRows）、
// web/style.css（#sheet-modes 宽窗口不出、.sheet[data-bare]、.herline-say.cut）；新局页的「指点」开关（renderCoach、sheetModes 没有 guide）、菜单图标（index.html 的 #mi-*）。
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
declare const MouseEvent: any;
declare const Event: any;
type Page = {
  goto(u: string): Promise<unknown>;
  evaluate<T, A = unknown>(fn: (a: A) => T, arg?: A): Promise<T>;
  waitForFunction(fn: () => unknown): Promise<unknown>;
  click(sel: string): Promise<void>;
  textContent(sel: string): Promise<string | null>;
  keyboard: { press(k: string): Promise<void> };
  clock: { install(o?: unknown): Promise<void>; pauseAt(t: Date): Promise<void>; runFor(ms: number): Promise<void> };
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
  window.__drags = [];
  window.__dragged = [];
  // drag 照主线（cirra-deskpet 的 plugin-window/window.js）：按下时不在按钮、输入框、链接、data-no-drag 上就拖；这里记下挂在哪、哪一下拖了
  window.cirra = { send: (m) => window.__sent.push(m), onMessage: (fn) => { window.__deliver = fn; }, close() {}, onPause() {}, onResume() {},
    drag(el) {
      window.__drags.push(el.id || el.className);
      el.addEventListener("mousedown", (e) => {
        if (e.button !== 0 || (e.target.closest && e.target.closest("button, input, textarea, select, a, [contenteditable], [data-no-drag]"))) return;
        window.__dragged.push(e.target.id || e.target.className || e.target.tagName);
      });
    } };
`;
const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".json": "application/json" };
const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", sides: { gomoku: "first", go: "first", xiangqi: "first" } };
const C15 = "ABCDEFGHIJKLMNO";
const at15 = (n: string) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
const GOMOKU = ["H8", "H9", "I7", "G9", "G7", "I9"].map(at15);
const LONG = "你这一手挂得早了点，先手在我这儿，我往中间压一压，看你怎么应；要是你还守着右下那一块，我就从左边慢慢围过去。";

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("菜单各页只留一页、新局页只放要的、竖写长句（页面）", () => {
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

  async function open(prefs: Msg = {}, size = { width: 1200, height: 900 }) {
    const page = await browser.newPage({ viewport: size });
    await pauseClock(page, new Date("2026-11-17T12:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await page.evaluate((p: Msg) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), { ...PREFS, ...prefs });
    await page.clock.runFor(50);
    return page;
  }
  async function playing(page: Page) {
    await page.evaluate((m: number[]) => (window.__boardGamesSetup(m, { you: "black" }), window.__boardGamesHush()), GOMOKU);
    await page.clock.runFor(1200);
    await page.evaluate(() => (window.__boardGamesHush(), window.__boardGamesFeel.finish()));
  }
  /** 看得见（没 hidden、排进了版面）。 */
  const shown = (page: Page) =>
    page.evaluate(() => {
      const vis = (id: string) => {
        const e = document.getElementById(id);
        return !!e && !e.closest("[hidden]") && e.getClientRects().length > 0 && getComputedStyle(e).display !== "none";
      };
      return {
        page: document.getElementById("card").dataset.page ?? null,
        sheet: vis("sheet"),
        side: !document.getElementById("side").inert && vis("side"),
        modesRow: vis("lbl-mode"),
        modeNote: vis("mode-note"),
        level: vis("sheet-levels"),
        hand: vis("sheet-side"),
        coach: vis("sheet-coach"),
        coachOn: document.querySelector('#sheet [data-coach="on"]')?.getAttribute("aria-checked") === "true",
        goSet: vis("go-set"),
        xqSet: vis("xq-set"),
        more: vis("sheet-more"),
        line: document.getElementById("sheet-line").textContent,
        go: document.getElementById("sheet-go").textContent,
      };
    });

  it("菜单里点进棋录，再换玩法：换到新局这一页，棋录那一页收起，不叠着", async () => {
    const page = await open();
    await playing(page);
    await page.click("#menubtn");
    await page.clock.runFor(100);
    await page.click('#menu [data-go="old"]');
    await page.clock.runFor(100);
    let s = await shown(page);
    expect(s).toMatchObject({ page: "old", sheet: false, side: true });
    await page.click('#menu [data-mm="play"]');
    await page.clock.runFor(100);
    s = await shown(page);
    // 以前：card 还写着 old（棋录那一页在上），新局笺在它后面也开着
    expect(s).toMatchObject({ page: "new", sheet: true, side: false });
    // 只是选好，没开新的一局：下着的这一盘还在，主按钮是「另开一局」
    expect(s.go).toBe("另开一局");
    expect(await page.evaluate(() => ({ moves: window.__boardGames().moves, over: window.__boardGames().over }))).toEqual({ moves: GOMOKU.length, over: false });
    await page.close();
  }, 30_000);

  it("菜单里点进棋录，再换到一种还没开局的棋：还是棋录这一页，后面不出新局笺；退回菜单才是新局", async () => {
    const page = await open();
    await playing(page);
    await page.click("#menubtn");
    await page.clock.runFor(100);
    await page.click('#menu [data-go="old"]');
    await page.clock.runFor(100);
    await page.click('#menu [data-mk="go"]');
    await page.clock.runFor(800);
    let s = await shown(page);
    // 以前：围棋还没开局（sheetIdle），新局笺出来叠在棋录后面
    expect(s).toMatchObject({ page: "old", sheet: false, side: true });
    await page.keyboard.press("Escape");
    await page.clock.runFor(100);
    s = await shown(page);
    expect(s).toMatchObject({ page: "new", sheet: true });
    await page.close();
  }, 30_000);

  it("新局页（宽窗口）：不再有玩法那一行；对弈有难度、执子、指点开关；残局只有说明和「开始」", async () => {
    let page = await open({ mode: "play" });
    let s = await shown(page);
    expect(s).toMatchObject({ page: "new", sheet: true, modesRow: false, level: true, hand: true, coach: true, coachOn: false, more: true, go: "开始" });
    expect(s.line.startsWith("对弈 · 五子棋")).toBe(true);
    // 指点是对弈里的开关，难度那一行照旧在（各管各的）
    await page.click('#sheet [data-coach="on"]');
    await page.clock.runFor(100);
    s = await shown(page);
    expect(s).toMatchObject({ page: "new", level: true, hand: true, coach: true, coachOn: true, go: "开始" });
    expect(s.line.startsWith("对弈 · 指点 · 五子棋")).toBe(true);
    // 菜单顶上亮的还是「对弈」；再点「对弈」不关指点
    expect(await page.evaluate(() => document.querySelector("#menu [data-mm].on")?.dataset.mm)).toBe("play");
    await page.click('#menu [data-mm="play"]');
    await page.clock.runFor(100);
    expect((await shown(page)).coachOn).toBe(true);
    // 残局：没有要选的，说明直接露着，没有「细则」
    await page.click('#menu [data-mm="puzzle"]');
    await page.clock.runFor(100);
    s = await shown(page);
    expect(s).toMatchObject({ page: "new", level: false, hand: false, coach: false, more: false, modeNote: true, line: "残局 · 五子棋", go: "开始" });
    // 菜单里「新局」后面写下一局开的玩法（以前照抄上沿，还写「对弈 · 棋逢对手」）
    expect(await page.textContent("#menu-new-sub")).toBe("残局");
    // 选好了还没开（残局一开，新局笺就收起换成题）：按「开始」才开
    expect(s.sheet).toBe(true);
    await page.click("#sheet-go");
    await page.clock.runFor(300);
    expect((await shown(page)).sheet).toBe(false);
    await page.close();

    // 围棋指点（旧偏好里存着玩法「指点」= 开关开着）：路数、让子、难度都在
    page = await open({ game: "go", mode: "guide", sheetMore: true, primerAsked: { go: true, xiangqi: true } });
    s = await shown(page);
    expect(s).toMatchObject({ page: "new", level: true, hand: true, coach: true, coachOn: true, goSet: true });
    await page.close();
    // 象棋指点：让子、难度都在
    page = await open({ game: "xiangqi", mode: "guide", sheetMore: true, primerAsked: { go: true, xiangqi: true } });
    s = await shown(page);
    expect(s).toMatchObject({ page: "new", level: true, hand: true, coach: true, coachOn: true, xqSet: true });
    await page.close();
  }, 60_000);

  it("窄窗口：新局那一页整屏、看不到菜单，玩法那一行留着（没有「指点」，指点局亮「对弈」）", async () => {
    const page = await open({ mode: "guide" }, { width: 380, height: 600 });
    const s = await shown(page);
    expect(s).toMatchObject({ page: "new", sheet: true, modesRow: true, level: true, hand: true, coach: true, coachOn: true });
    expect(await page.evaluate(() => document.querySelector('#sheet [data-mode="guide"]').getClientRects().length)).toBe(0);
    expect(await page.evaluate(() => document.querySelector('#sheet [data-mode="play"]').getAttribute("aria-checked"))).toBe("true");
    await page.close();
  }, 30_000);

  it("指点并进对弈：菜单玩法里没有「指点」；开着开关开的一局照指点局开（mode guide），难度照选", async () => {
    const page = await open({ mode: "play", level: "hard" });
    for (const k of ["gomoku", "go", "xiangqi"]) {
      await page.click(`#menu [data-mk="${k}"]`);
      await page.clock.runFor(800);
      const modes = await page.evaluate(() => [...document.querySelectorAll("#menu [data-mm]")].map((b: any) => b.dataset.mm));
      expect(modes, k).not.toContain("guide");
      expect(modes[0], k).toBe("play");
    }
    await page.click('#menu [data-mk="gomoku"]');
    await page.clock.runFor(800);
    await page.click('#sheet [data-coach="on"]');
    await page.click('#sheet [data-level="hard"]');
    await page.click("#sheet-go");
    await page.clock.runFor(300);
    const start = await page.evaluate(() => window.__sent.filter((m: Msg) => m.type === "game-start").at(-1));
    expect(start).toMatchObject({ game: "gomoku", mode: "guide", level: "hard" });
    expect(await page.textContent("#modeline")).toContain("全力以赴 · 指点"); // 上沿不写打头的「对弈 · 」
    // 关掉开关：下一局是对弈
    await page.keyboard.press("Escape");
    await page.clock.runFor(100);
    await page.click('#menu [data-go="new"]');
    await page.clock.runFor(100);
    await page.click('#sheet [data-coach="off"]');
    await page.clock.runFor(100);
    const s = await shown(page);
    expect(s.coachOn).toBe(false);
    expect(s.line).toContain("对弈 · 五子棋");
    expect(s.line).not.toContain("指点");
    await page.close();
  }, 60_000);

  it("菜单每一行配一个图标：墨线的内联 SVG，读屏不念", async () => {
    const page = await open();
    await playing(page);
    await page.keyboard.press("Escape");
    await page.clock.runFor(100);
    const rows = await page.evaluate(() =>
      [...document.querySelectorAll("#menu .menu-items button")]
        .filter((b: any) => !b.hidden)
        .map((b: any) => {
          const svg = b.querySelector("svg.mi");
          const use = svg?.querySelector("use")?.getAttribute("href");
          const r = svg?.getBoundingClientRect();
          return { go: b.dataset.go, use, hidden: svg?.getAttribute("aria-hidden"), w: r?.width ?? 0, sym: !!(use && document.querySelector(use)) };
        }),
    );
    expect(rows.length).toBeGreaterThan(3);
    for (const r of rows) expect(r, r.go).toMatchObject({ hidden: "true", sym: true });
    for (const r of rows) expect(r.w, r.go).toBeGreaterThan(14);
    await page.close();
  }, 30_000);

  it("竖写她那一句：长句不缩到看不清——最小 24 像素、最多两列，再长截断「…」，点了拉开本局；读屏念整句", async () => {
    const page = await open();
    await playing(page);
    const say = (text: string) =>
      page.evaluate((t: string) => window.__deliver({ type: "her", id: `h${t.length}`, kind: "moment", text: t, via: "model", done: true, turn: 6 }), text);
    const look = () =>
      page.evaluate(() => {
        const s = document.getElementById("herline-say");
        const lh = parseFloat(getComputedStyle(s).lineHeight);
        const vis = s.querySelector("[aria-hidden]")?.textContent ?? s.textContent;
        return { fs: parseFloat(getComputedStyle(s).fontSize), cols: Math.round(s.scrollWidth / lh), cut: s.classList.contains("cut"), vis, all: s.textContent };
      });
    await say("这一手有点意思。");
    await page.clock.runFor(1500);
    let h = await look();
    expect(h).toMatchObject({ cols: 1, cut: false });
    expect(h.fs).toBeGreaterThan(30);
    await say(LONG);
    await page.clock.runFor(1500);
    h = await look();
    // 以前：一列写完，字缩到 13 像素
    expect(h.fs).toBeGreaterThanOrEqual(24);
    expect(h.cols).toBeLessThanOrEqual(2);
    expect(h.cut).toBe(true);
    expect(h.vis.endsWith("…")).toBe(true);
    // 读屏那一份是整句
    expect(h.all.includes(LONG)).toBe(true);
    await page.click("#herline-say");
    await page.clock.runFor(500);
    expect(await page.evaluate(() => document.getElementById("chat").classList.contains("open"))).toBe(true);
    await page.close();
  }, 30_000);

  // 蒙层、菜单那一列、点进去的页空处也挂 cirra.drag；按钮上照旧不拖
  it("菜单开着、点进棋录：蒙层、菜单空处、页上的字按下去拖窗口；按钮上不拖", async () => {
    const page = await open();
    await playing(page);
    const drags = await page.evaluate(() => window.__drags);
    for (const id of ["veil", "menu", "side"]) expect(drags, id).toContain(id);
    // 拖窗口那一下：在元素上按下（只发 mousedown，不点：点蒙层会收起菜单）
    const down = (sel: string) =>
      page.evaluate((s: string) => {
        window.__dragged.length = 0;
        document.querySelector(s).dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
        return window.__dragged.length > 0;
      }, sel);
    await page.click("#menubtn");
    await page.clock.runFor(100);
    expect(await down("#veil")).toBe(true);
    expect(await down("#menu .menu-h")).toBe(true);
    expect(await down("#menu .menu-lbl")).toBe(true);
    expect(await down('#menu [data-go="old"]')).toBe(false);
    expect(await down('#menu [data-mk="go"]')).toBe(false);
    // 每一项撑满整行以后，行与行之间的缝（列表本身）照旧能拖
    expect(await down("#menu .menu-items")).toBe(true);
    await page.click('#menu [data-go="old"]');
    await page.clock.runFor(100);
    await page.evaluate(() => window.__deliver({ type: "records", offset: 0, total: 1, rows: [{ id: "a", game: "gomoku", startedAt: Date.parse("2026-11-20T20:00:00"), mode: "play", level: "normal", you: "black", result: "you", turns: 20, herSaid: 5, youAsked: 1, reviewed: false }] }));
    await page.clock.runFor(100);
    // 页上「留最近 200 局」那一行字上能拖；那一局（按钮）上不拖
    const textSel = await page.evaluate(() => {
      const t = [...document.querySelectorAll("#p-game *")].find((e: any) => e.children.length === 0 && /留最近/.test(e.textContent) && e.getClientRects().length);
      t.id = t.id || "keep-note";
      return `#${t.id}`;
    });
    expect(await down(textSel)).toBe(true);
    expect(await down("#p-game .recs button")).toBe(false);
    // 设置页：开关（输入框、label 里的 input）上不拖，小标题上拖
    await page.click('#menu [data-go="settings"]');
    await page.clock.runFor(100);
    expect(await down("#p-settings .set-h")).toBe(true);
    expect(await down("#debug-on")).toBe(false);
    await page.close();
  }, 30_000);

  // 新局页按「开始」「另开一局」以后菜单、蒙层都收起，焦点在棋盘（启蒙的课表那一块是课表）。
  // 查的时候发现：一局下完（自动进复盘）点菜单「新局」什么都不出、菜单干开着——现在先不复盘、再开新局页
  const afterStart = (page: Page) =>
    page.evaluate(() => ({
      menu: !document.getElementById("menu").hidden,
      veil: !document.getElementById("veil").hidden,
      sheet: !document.getElementById("sheet").hidden,
      focus: document.activeElement?.id ?? "",
    }));
  it("按「开始」开局：菜单、蒙层收起，焦点在棋盘（开窗那一页、菜单里进的、残局、启蒙、动效「少」）", async () => {
    const cases: { name: string; prefs: Msg; prep?: (p: Page) => Promise<void>; focus: string }[] = [
      { name: "开窗时的新局页", prefs: {}, focus: "board" },
      { name: "菜单顶上挑残局", prefs: {}, prep: (p) => p.click('#menu [data-mm="puzzle"]'), focus: "board" },
      { name: "围棋启蒙", prefs: { game: "go", primerAsked: { go: true, xiangqi: true } }, prep: (p) => p.click('#menu [data-mm="primer"]'), focus: "primer-list" },
      { name: "动效「少」", prefs: { motion: "less" }, focus: "board" },
    ];
    for (const c of cases) {
      const page = await open(c.prefs);
      await c.prep?.(page);
      await page.clock.runFor(100);
      expect((await afterStart(page)).menu, c.name).toBe(true);
      await page.click("#sheet-go");
      await page.clock.runFor(300);
      expect(await afterStart(page), c.name).toEqual({ menu: false, veil: false, sheet: false, focus: c.focus });
      await page.close();
    }
  }, 60_000);

  it("下着时菜单「新局」→「另开一局」（认负）、下完了复盘着点菜单「新局」→「开始」：都收起菜单、焦点在棋盘", async () => {
    let page = await open();
    await playing(page);
    await page.click("#menubtn");
    await page.clock.runFor(100);
    await page.click('#menu [data-go="new"]');
    await page.clock.runFor(100);
    expect(await page.textContent("#sheet-go")).toBe("另开一局");
    await page.click("#sheet-go");
    await page.clock.runFor(100);
    // 问的那张小笺在桌上（菜单已经收了）
    await page.click("#confirm-yes");
    await page.clock.runFor(300);
    expect(await afterStart(page)).toEqual({ menu: false, veil: false, sheet: false, focus: "board" });
    await page.close();

    page = await open();
    await playing(page);
    await page.evaluate(() => window.__boardGamesEnd({ youResigned: true }));
    for (let k = 0; k < 120 && !(await page.evaluate(() => !!window.__boardGames().review)); k++) await page.clock.runFor(100);
    expect(await page.evaluate(() => !!window.__boardGames().review)).toBe(true);
    await page.click("#menubtn");
    await page.clock.runFor(100);
    await page.click('#menu [data-go="new"]');
    await page.clock.runFor(100);
    // 以前：复盘着 toggleSheet 不理，新局页不出
    expect((await afterStart(page)).sheet).toBe(true);
    expect(await page.evaluate(() => !!window.__boardGames().review)).toBe(false);
    await page.click("#sheet-go");
    await page.clock.runFor(300);
    expect(await afterStart(page)).toEqual({ menu: false, veil: false, sheet: false, focus: "board" });
    await page.close();
  }, 60_000);

  // 下面那一列每一项撑满整行、至少 32 像素高；
  // 顶上的玩法一个挨一个（字之间没有点不到的空）；宽、中窗口都看
  it("菜单每一项整行能点：撑满那一列、至少 32 像素高；玩法挨着排", async () => {
    for (const size of [{ width: 1200, height: 900 }, { width: 760, height: 520 }]) {
      const page = await open({}, size);
      await playing(page);
      await page.click("#menubtn");
      await page.clock.runFor(100);
      const m = await page.evaluate(() => {
        const col = document.querySelector("#menu .menu-items").getBoundingClientRect();
        const pad = parseFloat(getComputedStyle(document.querySelector("#menu .menu-items")).paddingLeft) || 0;
        const rows = [...document.querySelectorAll("#menu .menu-items button")].filter((b: any) => !b.hidden && b.getClientRects().length).map((b: any) => b.getBoundingClientRect());
        const modes = [...document.querySelectorAll("#menu .menu-modes button")].map((b: any) => b.getBoundingClientRect());
        return {
          inner: col.width - pad,
          rows: rows.map((r: any) => ({ w: r.width, h: r.height })),
          modeGaps: modes.slice(1).map((r: any, i: number) => Math.round(r.left - modes[i].right)),
          modeH: Math.min(...modes.map((r: any) => r.height)),
        };
      });
      expect(m.rows.length).toBeGreaterThanOrEqual(4);
      for (const r of m.rows) {
        // 以前按钮只有字那么宽（「棋缘」约 70 像素）
        expect(r.w, JSON.stringify(size)).toBeGreaterThanOrEqual(m.inner - 2);
        expect(r.h).toBeGreaterThanOrEqual(32);
      }
      for (const g of m.modeGaps) expect(g).toBeLessThanOrEqual(1);
      expect(m.modeH).toBeGreaterThanOrEqual(32);
      // 点「棋录」那一行最右边（字外面）也进得去
      const at = await page.evaluate(() => {
        const r = document.querySelector('#menu [data-go="old"]').getBoundingClientRect();
        return { x: r.right - 6, y: r.top + r.height / 2 };
      });
      await (page as any).mouse.click(at.x, at.y);
      await page.clock.runFor(100);
      expect(await page.evaluate(() => document.getElementById("card").dataset.page)).toBe("old");
      await page.close();
    }
  }, 40_000);

  // 以前滚动区底下给「往下还有」让出一条，
  // 滚到底这一条收回去，滚动区一下子高 30–40 像素。现在滚动区高度、滚动位置在滚到底前后都不变（差不超过 1 像素），「往下还有」只淡掉
  it("棋录、设置滚到底：滚动区不变高、滚动位置不跳；「往下还有」只淡掉", async () => {
    const ROWS = Array.from({ length: 30 }, (_, k) => ({ id: `r${k}`, game: "gomoku", startedAt: Date.parse("2026-11-20T20:00:00") - k * 3600e3, mode: "play", level: "normal", you: "black", result: k % 2 ? "her" : "you", turns: 20 + k, herSaid: 5, youAsked: 1, reviewed: false }));
    for (const size of [{ width: 1200, height: 900 }, { width: 760, height: 520 }, { width: 380, height: 600 }])
      for (const [go, sel] of [["old", "#p-game .recs"], ["settings", "#p-settings"]] as const) {
        const page = await open({}, size);
        await playing(page);
        await page.click("#menubtn");
        await page.clock.runFor(100);
        await page.click(`#menu [data-go="${go}"]`);
        if (go === "old") await page.evaluate((rows: unknown) => window.__deliver({ type: "records", offset: 0, total: 30, rows }), ROWS);
        await page.clock.runFor(200);
        const at = (to: "top" | "near" | "end") =>
          page.evaluate(
            ([s, t]: [string, string]) => {
              const e = [...document.querySelectorAll(s)].find((x: any) => x.getClientRects().length);
              const max = e.scrollHeight - e.clientHeight;
              e.scrollTop = t === "top" ? 0 : t === "near" ? max - 2 : max;
              e.dispatchEvent(new Event("scroll"));
              const b = document.getElementById("side-more");
              return { h: e.getBoundingClientRect().height, top: e.scrollTop, max: e.scrollHeight - e.clientHeight, more: !b.hidden && !b.hasAttribute("data-off") };
            },
            [sel, to] as [string, string],
          );
        const a = await at("top");
        const tag = `${go} ${size.width}`;
        expect(a.max, tag).toBeGreaterThan(0);
        expect(a.more, tag).toBe(true);
        const b = await at("near");
        await page.clock.runFor(50);
        const c = await at("end");
        // 以前：a.h 比 c.h 矮 30–40 像素（底下让出的那一条在滚到底时收回去）
        expect(Math.abs(c.h - a.h), tag).toBeLessThanOrEqual(1);
        expect(Math.abs(c.h - b.h), tag).toBeLessThanOrEqual(1);
        expect(Math.abs(c.max - b.max), tag).toBeLessThanOrEqual(1);
        expect(Math.abs(c.top - c.max), tag).toBeLessThanOrEqual(1);
        expect(c.more, tag).toBe(false);
        await page.close();
      }
  }, 90_000);
});
