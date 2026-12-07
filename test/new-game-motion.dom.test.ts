// 新局页开局那一下（docs/board-games/new-game-design.md §7、§11）：
//   猜先先揭晓（字换成「猜中了 / 猜错了」，停一下再开局；揭晓时再点一下直接开局），按揭晓的结果开；
//   五子棋你先下：点天元就是第一子落在天元；围棋、象棋点了只是开局；
//   这条路上不播开局的墨雾；动效「关」直接开局；回到新局页右栏淡入（data-enter）。
// 覆盖 web/menu/sheet.js（npStart、guess、npBegin、leaveGhost）、web/kinds.js（rollNext）、web/gomoku-play.js（placeAt）。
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

describe.skipIf(!pw)("新局页开局那一下：猜先揭晓、第一子落在天元（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    browser = (await launchBrowser(pw!.chromium, { lit: false })).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  }, 30_000);

  async function open(prefs: Msg = {}, rng: number | null = null) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 780 } });
    await pauseClock(page, new Date("2026-12-07T12:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver && !!window.__boardGamesRng);
    if (rng !== null) await page.evaluate((v: number) => window.__boardGamesRng(() => v), rng);
    await page.evaluate((p: Msg) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), { ...PREFS, ...prefs });
    await page.clock.runFor(300);
    return page;
  }
  const sent = (page: Page, type: string) => page.evaluate((t: string) => (window.__sent as Msg[]).filter((m) => m.type === t), type) as Promise<Msg[]>;
  const hint = (page: Page) => page.evaluate(() => [...document.querySelectorAll("#np-hint > *")].map((e: any) => e.textContent));
  const mist = (page: Page) => page.evaluate(() => !document.getElementById("open-rite").hidden);

  it("猜先（动效正常）：先揭晓「猜中了 · 你执黑先下」、停一下才开局；猜中了五子棋第一子落在天元；不播墨雾", async () => {
    const page = await open({ motion: "normal", sides: { gomoku: "random" } }, 0.1);
    await page.click("#sheet-go");
    expect(await hint(page)).toEqual(["猜中了", "你执黑先下"]);
    expect(await sent(page, "game-start")).toHaveLength(0);
    await page.clock.runFor(950);
    expect((await sent(page, "game-start")).at(-1)).toMatchObject({ game: "gomoku", herColor: "white" });
    expect((await sent(page, "move"))[0]).toMatchObject({ cell: 7 * 15 + 7 });
    expect(await mist(page)).toBe(false);
    expect(await page.isVisible("#sheet")).toBe(false);
    await page.close();
  }, 30_000);

  it("猜先：猜错了写「她执黑先下」；揭晓时再点一下直接开局，按揭晓的那样开（她执黑）", async () => {
    const page = await open({ motion: "normal", sides: { gomoku: "random" } }, 0.9);
    await page.click("#sheet-go");
    expect(await hint(page)).toEqual(["猜错了", "她执黑先下"]);
    await page.click("#sheet-go");
    expect((await sent(page, "game-start")).at(-1)).toMatchObject({ herColor: "black" });
    expect(await sent(page, "move")).toHaveLength(0);
    await page.close();
  }, 30_000);

  it("象棋猜先（动效「少」）：也先揭晓（「你执红先走」），停一下开局，不替你走", async () => {
    const page = await open({ motion: "less", game: "xiangqi", sides: { xiangqi: "random" } }, 0.1);
    await page.click("#sheet-go");
    expect(await hint(page)).toEqual(["猜中了", "你执红先走"]);
    expect(await sent(page, "game-start")).toHaveLength(0);
    await page.clock.runFor(600);
    expect((await sent(page, "game-start")).at(-1)).toMatchObject({ game: "xiangqi", herColor: "black" });
    await page.close();
  }, 30_000);

  it("动效「关」：执黑点天元当场开局、第一子在天元；围棋执黑只开局（底下写「点天元开局 · 你执黑先下」），第一子你自己挑", async () => {
    let page = await open({ motion: "off", sides: { gomoku: "first" } });
    await page.click("#sheet-go");
    expect((await sent(page, "game-start")).at(-1)).toMatchObject({ game: "gomoku", herColor: "white" });
    expect((await sent(page, "move"))[0]).toMatchObject({ cell: 7 * 15 + 7 });
    await page.close();
    page = await open({ motion: "off", game: "go", sides: { go: "first" } });
    expect(await hint(page)).toEqual(["点天元开局", "你执黑先下"]);
    await page.click("#sheet-go");
    expect((await sent(page, "game-start")).at(-1)).toMatchObject({ game: "go", herColor: "white" });
    expect(await sent(page, "go-move")).toHaveLength(0);
    await page.close();
  }, 30_000);

  it("动效「关」猜先：不揭晓，当场按掷的开局", async () => {
    const page = await open({ motion: "off", sides: { gomoku: "random" } }, 0.9);
    await page.click("#sheet-go");
    expect((await sent(page, "game-start")).at(-1)).toMatchObject({ herColor: "black" });
    await page.close();
  }, 30_000);

  it("回到新局页（开了局还没下子，点上沿）：右栏淡入（data-enter）；第一次打开时不淡入", async () => {
    const page = await open({ motion: "normal", sides: { gomoku: "second" } });
    expect(await page.evaluate(() => document.getElementById("sheet").hasAttribute("data-enter"))).toBe(false);
    await page.click("#sheet-go");
    await page.clock.runFor(100);
    await page.click("#modeline");
    expect(await page.getAttribute("#sheet", "data-np")).toBe("");
    expect(await page.evaluate(() => document.getElementById("sheet").hasAttribute("data-enter"))).toBe(true);
    await page.clock.runFor(800);
    expect(await page.evaluate(() => document.getElementById("sheet").hasAttribute("data-enter"))).toBe(false);
    await page.close();
  }, 30_000);
});
