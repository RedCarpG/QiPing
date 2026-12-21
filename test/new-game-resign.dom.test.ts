// 认负另开、下完以后回到新局页（docs/board-games/new-game-design.md §11.3、§12）：
//   下着时点上沿「玩法 · 难度」→「认负，另开一局」：那一局照常认负收尾，回到新局页（不直接开下一盘），
//   标题底下一行「上一局认负 · 看看」，点「看看」要那一局的记录、进复盘；下一次开局这一行就没了；
//   认负那一下照常播终局大字和印，播完才洗盘回新局页；
//   只落了点天元开局的那一子（她应了一手、你还没再下）时另开一局不算认负，直接回新局页；
//   一局下完自动进了复盘，上沿「玩法 · 难度」照样点得动，点了收起复盘回新局页。
// 覆盖 web/menu/sheet.js（newOverPlaying、backToNewPage、liveDoneReview、toggleSheet、renderSheet 里的 np-resigned）、
// web/main.js（startGame_ 收掉那一行、上沿 plain）。
// 要无头 Chromium（Playwright）：装了才跑，没装整组跳过。时间一律用 Playwright 的假时钟（pauseClock）。
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, NO_LIGHT, serveWeb, pw, type Page, type Browser } from "./dom-setup.js";

type Msg = Record<string, unknown>;
declare const window: any;
declare const document: any;

const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "adaptive", adaptOffered: true, adaptSeen: true, game: "gomoku", goSize: 9, goHandicap: 0, talkLevel: "normal", primerSeen: { xiangqi: true, go: true } };

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("认负另开、下完以后回到新局页（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    browser = (await launchBrowser(pw!.chromium, { lit: false })).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  }, 30_000);

  async function open(prefs: Msg = {}, size = { width: 1200, height: 780 }, free = 0) {
    const page = await browser.newPage({ viewport: size });
    await pauseClock(page, new Date("2026-12-08T12:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await page.evaluate((p: Msg) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), { ...PREFS, ...prefs });
    // 开局几手以内另开不算认负：测「下着时认负另开」的调成 0（你下一手就算下着），测门槛本身的传 3
    await page.evaluate((n: number) => window.__boardGamesFreeMoves(n), free);
    await page.clock.runFor(300);
    return page;
  }
  const sent = (page: Page, type: string) => page.evaluate((t: string) => (window.__sent as Msg[]).filter((m) => m.type === t), type) as Promise<Msg[]>;
  const np = (page: Page) => page.evaluate(() => !document.getElementById("sheet").hidden && document.getElementById("sheet").hasAttribute("data-np"));
  const resignedLine = (page: Page) =>
    page.evaluate(() => {
      const box = document.getElementById("sheet-sealed");
      const row = box.querySelector(".np-resigned");
      return box.hidden || !row ? null : row.textContent;
    });
  const clickText = (page: Page, t: string) =>
    page.evaluate((t: string) => [...document.querySelectorAll("button")].find((b: any) => b.textContent.trim() === t && b.offsetParent).click(), t);

  /** 五子棋执黑点天元开局（第一子落在天元），记录 id 是 R1，等她应一手。 */
  async function openTengen(page: Page) {
    await page.click("#sheet-go");
    await page.evaluate(() => window.__deliver({ type: "record-id", id: "R1" }));
    await page.clock.runFor(3000);
  }
  /** 点天元开局、她应一手以后你自己再下一手（左上空处），等她再应。 */
  async function playOne(page: Page) {
    await openTengen(page);
    const box = (await page.locator("#board").boundingBox())!;
    await page.mouse.click(box.x + box.width * 0.2, box.y + box.height * 0.2);
    await page.clock.runFor(3000);
  }
  const confirmShown = (page: Page) => page.evaluate(() => !document.getElementById("confirm").hidden);

  it("五子棋下着点上沿「认负，另开一局」：认负收尾、回到新局页（不直接开下一盘），标题底下「上一局认负 · 看看」；看看 = 要那一局的记录进复盘；下一次开局就没了", async () => {
    const page = await open({ motion: "normal", sides: { gomoku: "first" } });
    await playOne(page);
    expect(await sent(page, "game-start")).toHaveLength(1);
    await page.click("#modeline");
    await clickText(page, "认负，另开一局");
    await page.clock.runFor(500);
    // 先播认负的终局：印「负」出来，还在棋盘上，没回新局页
    expect(await np(page)).toBe(false);
    expect(await page.evaluate(() => document.getElementById("seal").hidden)).toBe(false);
    await page.clock.runFor(2500);
    expect((await sent(page, "game-start")).length).toBe(1);
    expect(await np(page)).toBe(true);
    expect(await resignedLine(page)).toBe("上一局认负 · 看看");
    expect(await page.evaluate(() => document.activeElement.id)).toBe("sheet-go");
    await clickText(page, "看看");
    expect((await sent(page, "record")).at(-1)).toMatchObject({ id: "R1" });
    const rec = { id: "R1", talk: [], meta: { mode: "play", level: "adaptive", result: "her", resigned: true, herColor: "white" }, moves: [{ cell: 112, t: 0 }, { cell: 113, t: 1 }] };
    await page.evaluate((r: Msg) => window.__deliver({ type: "record", record: r }), rec);
    await page.clock.runFor(300);
    // 进了那一局的复盘：新局页先不出
    expect(await np(page)).toBe(false);
    expect(await page.getAttribute("#modeline", "class")).toContain("plain");
    await page.close();
  }, 30_000);

  it("开局以后那一行收掉；动效「关」也回新局页", async () => {
    const page = await open({ motion: "off", sides: { gomoku: "first" } });
    await playOne(page);
    await page.click("#modeline");
    await clickText(page, "认负，另开一局");
    await page.clock.runFor(1500);
    expect(await np(page)).toBe(true);
    expect(await resignedLine(page)).toBe("上一局认负 · 看看");
    await page.click("#sheet-go");
    await page.clock.runFor(3000);
    await page.click("#act2");
    await clickText(page, "认负");
    await page.clock.runFor(300);
    await page.click("#modeline");
    expect(await np(page)).toBe(true);
    expect(await resignedLine(page)).toBe(null);
    await page.close();
  }, 30_000);

  it("只落了点天元开局的那一子、她应了一手：另开一局不问认负，直接回新局页，没有「上一局认负」那一行", async () => {
    const page = await open({ motion: "off", sides: { gomoku: "first" } });
    await openTengen(page);
    await page.click("#modeline");
    await page.clock.runFor(300);
    expect(await confirmShown(page)).toBe(false);
    expect(await np(page)).toBe(true);
    expect(await resignedLine(page)).toBe(null);
    await page.close();
  }, 30_000);

  it("开局你下了 3 手以内（天元那一子不算）：另开一局不问认负、直接清盘，不进棋录", async () => {
    const page = await open({ motion: "off", sides: { gomoku: "first" } }, undefined, 3);
    await playOne(page);
    await page.click("#modeline");
    await page.clock.runFor(300);
    expect(await confirmShown(page)).toBe(false);
    expect(await np(page)).toBe(true);
    expect(await resignedLine(page)).toBe(null);
    expect(await sent(page, "game-end")).toHaveLength(0);
    await page.close();
  }, 30_000);

  it("一局下完自动进了复盘：上沿「玩法 · 难度」点得动，点了收起复盘回新局页", async () => {
    const page = await open({ motion: "off", sides: { gomoku: "first" } });
    await playOne(page);
    await page.click("#act2");
    await clickText(page, "认负");
    await page.clock.runFor(3000);
    // 在复盘这一局（「本局」那张纸拉开、复盘页）
    expect(await page.evaluate(() => document.getElementById("ledger").classList.contains("open"))).toBe(true);
    expect(await page.getAttribute("#modeline", "class")).not.toContain("plain");
    await page.click("#modeline");
    await page.clock.runFor(300);
    expect(await np(page)).toBe(true);
    expect(await page.evaluate(() => document.activeElement.id)).toBe("sheet-go");
    await page.close();
  }, 30_000);

  it("围棋也一样：认负另开回到新局页，有那一行", async () => {
    const page = await open({ motion: "off", game: "go", sides: { go: "first" } });
    await page.click("#sheet-go");
    await page.evaluate(() => window.__deliver({ type: "record-id", id: "G1" }));
    await page.clock.runFor(300);
    const box = (await page.locator("#board").boundingBox())!;
    await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.3);
    await page.clock.runFor(3000);
    await page.click("#modeline");
    await clickText(page, "认负，另开一局");
    await page.clock.runFor(1500);
    expect(await np(page)).toBe(true);
    expect(await resignedLine(page)).toBe("上一局认负 · 看看");
    expect((await sent(page, "game-start")).length).toBe(1);
    await page.close();
  }, 30_000);
});
