// 复盘在右边「本局」那张纸里、棋录铺满在真页面上走一遍。
// 棋录里的记录铺满这一页；复盘只在这一局下完之后出现，播完动画先拉开左边「对话」，再拉开右边「本局」到复盘页；
// 复盘是压在记谱上面的另一张纸，纸头「‹ 本局」回去。
// 覆盖 web/main.js（renderChat、renderLedger、renderLedgerHead、showPanel、autoReview、openRecord、openReview / dropReview、layout）、
// web/css/paper.css（那一节）、web/index.html（#ledger-head、#album-keep / #xq-export 挪进复盘页）。
// 要无头 Chromium（Playwright）：装了才跑，没装（比如 CI）整组跳过。时间一律用 Playwright 的假时钟（pauseClock）。
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, NO_LIGHT, serveWeb, pw, type Page, type Browser } from "./dom-setup.js";

type Msg = Record<string, unknown>;
declare const window: any;
declare const document: any;
declare const getComputedStyle: any;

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
    ({ server, base } = await serveWeb());
    browser = (await launchBrowser(pw!.chromium)).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  const sent = (page: Page, type: string) => page.evaluate((t: string) => window.__sent.filter((m: Msg) => m.type === t), type);
  /** 右边「本局」现在的样子：开没开、看的是不是复盘、纸头有哪几个能点的、在不在复盘、棋盘往左让了多少；talk 左边「对话」开没开。 */
  const panel = (page: Page) =>
    page.evaluate(() => {
      const chat = document.getElementById("ledger");
      const head = document.getElementById("ledger-head");
      return {
        talk: document.getElementById("chat").classList.contains("open"),
        talkW: Math.round(document.getElementById("chat").getBoundingClientRect().width),
        hidden: chat.hidden,
        open: chat.classList.contains("open"),
        rv: chat.classList.contains("rv"),
        // 笺头的字去掉空白（按钮和字之间没有空格）
        head: head.textContent.replace(/\s+/g, ""),
        go: [...head.querySelectorAll("button")].map((b: any) => b.dataset.view),
        headHidden: head.getAttribute("aria-hidden") === "true",
        reviewing: (window.__boardGames().review ?? null) !== null,
        panelW: parseFloat(getComputedStyle(document.getElementById("card")).getPropertyValue("--panel-w")) || 0,
        // 棋盘在哪、多大，右边那张纸（#ledger）从哪到哪（复盘时棋盘不再往左让，笺浮在右边）
        board: (() => {
          const r = document.getElementById("board").getBoundingClientRect();
          return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
        })(),
        chat: (() => {
          const r = document.getElementById("ledger").getBoundingClientRect();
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
  /** 认输结束，一点点走到大字和印播完（左边「对话」拉开）。 */
  async function endUntilOpen(page: Page) {
    await page.evaluate(() => window.__boardGamesEnd({ youResigned: true }));
    for (let k = 0; k < 150 && !(await panel(page)).talk; k++) await page.clock.runFor(100);
  }

  it("五子棋下着时右边「本局」是规则和记谱（黑、白两栏坐标），没有复盘的入口；菜单里也没有「复盘本局」", async () => {
    const page = await open();
    await playing(page);
    await page.click("#ledger-toggle");
    await page.clock.runFor(400);
    const p = await panel(page);
    expect(p).toMatchObject({ hidden: false, open: true, rv: false, head: "本局", go: [], headHidden: true, reviewing: false });
    const rec = await page.evaluate(() => ({
      rule: document.querySelector("#gopanel .go-head")?.textContent,
      rows: [...document.querySelectorAll("#gopanel .gm-moves li:not(.hd)")].map((li: any) => li.textContent.replace(/\s+/g, " ").trim()),
    }));
    expect(rec).toEqual({ rule: "五子棋 · 无禁手", rows: ["1H8H9", "2I7G9", "3G7I9", "4J6F9"] });
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await page.clock.runFor(300);
    expect(await page.evaluate(() => document.querySelector('#menu [data-go="review"]').hidden)).toBe(true);
    await page.close();
  }, 30_000);

  // 复盘时棋盘不动（以前 --panel-w 让出整张笺，棋盘往左挪），
  // 笺只占棋盘右边空出来的桌面（最窄 250）
  it("下完了：大字和印播完，左边「对话」拉开，停一下右边「本局」就地换成复盘（纸头还是「本局」）；棋盘不动；Esc 收起、再拉开照旧是复盘", async () => {
    const page = await open();
    await playing(page);
    await endUntilOpen(page);
    let p = await panel(page);
    // 先是左边对话，右边纸签在
    expect(p).toMatchObject({ talk: true, hidden: false, open: false, rv: false, reviewing: false });
    expect(p.go).toEqual([]);
    const before = p.board;
    await page.clock.runFor(700);
    // 笺换宽是 CSS 过渡（跟真时间走）：等它走完再量
    await page.waitForFunction(() => document.getElementById("ledger").getAnimations().length === 0);
    p = await panel(page);
    expect(p).toMatchObject({ talk: true, open: true, rv: true, reviewing: true, head: "本局" });
    expect(p.go).toEqual([]);
    // 复盘不是压上来的第二张纸：下着时的记谱收起，复盘那一页就在这张纸里；局势折线在题跋笺下面（没有题跋笺时在最上面）
    const look = await page.evaluate(() => {
      const rp = document.getElementById("p-review");
      const kids = [...rp.children].filter((e: any) => getComputedStyle(e).display !== "none").map((e: any) => e.id || e.className);
      return { gp: getComputedStyle(document.getElementById("gopanel")).display, translate: getComputedStyle(rp).translate, first: kids.filter((k) => k !== "endcard")[0], afterCard: kids.indexOf("endcard") < kids.indexOf("rv-chart") };
    });
    expect(look).toEqual({ gp: "none", translate: "none", first: "rv-chart", afterCard: true });
    // 以前：panelW > 200、棋盘往左挪
    expect(p.panelW).toBe(0);
    expect(p.board).toEqual(before);
    expect(p.chat.w).toBeGreaterThanOrEqual(250);
    // 和左边对话那张一样宽，贴着窗口右沿；棋盘照旧不动，纸压住棋盘右沿一点。详细的在 test/panel-paper.dom.test.ts
    expect(p.chat.w).toBe(p.talkW);
    expect(p.chat.x + p.chat.w).toBe(1200);
    // Esc：不复盘了、纸收起；再拉开「本局」照旧是复盘
    await page.keyboard.press("Escape");
    await page.clock.runFor(100);
    p = await panel(page);
    expect(p).toMatchObject({ open: false, rv: false, reviewing: false, head: "本局" });
    expect(p.panelW).toBe(0);
    expect(p.board).toEqual(before);
    await page.click("#ledger-toggle");
    await page.clock.runFor(100);
    expect(await panel(page)).toMatchObject({ open: true, rv: true, reviewing: true });
    await page.close();
  }, 40_000);

  it("她的总评：一到就在左边对话里，复盘页头上不写；不复盘了（Esc）也留着，开下一局才没", async () => {
    const page = await open({ motion: "less" });
    await playing(page);
    await page.evaluate(() => window.__deliver({ type: "record-id", id: "R1" }));
    await page.evaluate(() => window.__boardGamesEnd({ youResigned: true }));
    for (let k = 0; k < 150 && !(await panel(page)).rv; k++) await page.clock.runFor(100);
    await page.evaluate(() => window.__deliver({ type: "review-her", id: "R1", turn: 0, done: true, text: "这盘输在第 6 手，白那一串连起来以后就挡不住了。", via: "model" }));
    await page.clock.runFor(200);
    const sum = () =>
      page.evaluate(() => ({
        talk: !document.getElementById("sumtalk").hidden ? document.getElementById("sumtalk-say").textContent : null,
        inTalk: document.getElementById("chat-body").contains(document.getElementById("sumtalk")) || document.getElementById("side").contains(document.getElementById("sumtalk")),
        rvSum: getComputedStyle(document.getElementById("rv-sum")).display,
      }));
    let s = await sum();
    expect(s.talk).toContain("第 6 手");
    expect(s.rvSum).toBe("none");
    await page.keyboard.press("Escape");
    await page.clock.runFor(200);
    expect((await panel(page)).reviewing).toBe(false);
    s = await sum();
    expect(s.talk).toContain("第 6 手");
    await page.click("#act3");
    await page.clock.runFor(300);
    expect((await sum()).talk).toBeNull();
    await page.close();
  }, 30_000);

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

  it("复盘着开下一局（纸签「再来一局」）：复盘收起，右边那张没东西了", async () => {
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

  it("复盘着按 Esc：不复盘了，右边那张收起", async () => {
    const page = await open({ motion: "less" });
    await playing(page);
    await page.evaluate(() => window.__boardGamesEnd({ youResigned: true }));
    for (let k = 0; k < 150 && !(await panel(page)).rv; k++) await page.clock.runFor(100);
    await page.keyboard.press("Escape");
    await page.clock.runFor(200);
    expect(await panel(page)).toMatchObject({ open: false, reviewing: false, panelW: 0 });
    await page.close();
  }, 30_000);

  it("棋录：列表铺满这一页、没有「对话 · 复盘 · 棋录」那三个字；点开一局直接进右边那张的复盘页（纸头「往局」），「‹ 回到这一局」回来", async () => {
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
    expect(p).toMatchObject({ open: true, rv: true, reviewing: true, head: "‹回到这一局往局" });
    expect(await page.evaluate(() => window.__boardGames().review?.src)).toBe("old");
    // 收进棋谱本那一行在复盘页里
    expect(await page.evaluate(() => document.getElementById("album-keep").closest("#p-review") !== null)).toBe(true);
    // 回本局：回到正下着的这一局（4 手、轮到你）
    await page.click('#ledger-head [data-view="game"]');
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

  it("窄窗口下完了：不先拉开左边「对话」，直接进复盘（两张纸不先后弹）；「对话」纸签的字变朱色，拉开看过就复原", async () => {
    const page = await browser.newPage({ viewport: { width: 375, height: 667 } });
    await pauseClock(page, new Date("2026-11-17T12:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await page.evaluate((p: Msg) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), PREFS);
    await page.clock.runFor(50);
    await playing(page);
    await page.evaluate(() => window.__boardGamesEnd({ youResigned: true }));
    const unseen = () => page.evaluate(() => document.getElementById("chat").classList.contains("unseen"));
    let p = await panel(page);
    let talked = false;
    for (let k = 0; k < 200 && !p.rv; k++) {
      await page.clock.runFor(50);
      p = await panel(page);
      if (p.talk) talked = true;
    }
    expect(p).toMatchObject({ rv: true, open: true, reviewing: true, talk: false });
    expect(talked).toBe(false);
    // 复盘停稳以后也不再拉开对话
    await page.clock.runFor(2000);
    expect(await panel(page)).toMatchObject({ talk: false, open: true, rv: true });
    expect(await unseen()).toBe(true);
    expect(await page.getAttribute("#chat-toggle", "aria-label")).toBe("对话（她有一句新的）");
    // 拉开对话：复盘那张收起（窄窗口一次只开一张），纸签复原
    await page.click("#chat-toggle");
    await page.clock.runFor(100);
    expect(await panel(page)).toMatchObject({ talk: true, open: false });
    expect(await unseen()).toBe(false);
    await page.close();
  }, 40_000);
});
