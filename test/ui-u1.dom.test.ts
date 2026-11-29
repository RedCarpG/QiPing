// 棋签、新局笺、封盘（docs/board-games-ui.md 方案乙，U1、U2）在真页面上走一遍：换签、正下着切走封盘、切回来局面一样、
// 快棋停表、她在想时切走、关窗再开还在、下着时纸签「求和」要确认一次（替掉了「新局」）、Alt+1/2/3、新局笺「开始」发给插件的 game-start、
// 玩法点了只是选好（以前启蒙残局点了就开）、正下着点「新局」要先认输或求和、执子、难度按棋种记、细则收起展开、Esc 收起、换棋种的淡出淡入。
// 要无头 Chromium（Playwright）：装了才跑，没装（比如 CI）整组跳过。时间一律用 Playwright 的假时钟（page.clock），不用真时钟。
// 宽窗口新局页上不再有玩法那一行（Esc 菜单顶上那一行就是），挑玩法改点 #menu [data-mm]；新局页那一行小字打头写玩法（「对弈 · 五子棋 · …」）。
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, readWeb, NO_LIGHT, listenSafe } from "./dom-setup.js";
import { clickKind, openPage, openSavedTab } from "./helpers.js";

type Msg = Record<string, unknown>;
// page.evaluate 里的函数在页面里跑；这里的 tsconfig 不带 DOM 的类型，只给这两个名字
declare const window: unknown;
declare const document: { getElementById(id: string): { hasAttribute(a: string): boolean; className: string } | null; querySelector(s: string): { getAttribute(a: string): string | null } | null };
type Page = {
  goto(u: string): Promise<unknown>;
  evaluate<T, A = unknown>(fn: (a: A) => T, arg?: A): Promise<T>;
  waitForFunction(fn: () => unknown): Promise<unknown>;
  click(sel: string): Promise<void>;
  dblclick(sel: string): Promise<void>;
  isVisible(sel: string): Promise<boolean>;
  isDisabled(sel: string): Promise<boolean>;
  textContent(sel: string): Promise<string | null>;
  getAttribute(sel: string, a: string): Promise<string | null>;
  focus(sel: string): Promise<void>;
  keyboard: { press(k: string): Promise<void> };
  clock: { install(o?: unknown): Promise<void>; pauseAt(t: Date): Promise<void>; runFor(ms: number): Promise<void> };
  emulateMedia(o: { reducedMotion: "reduce" | "no-preference" }): Promise<void>;
  setViewportSize(o: { width: number; height: number }): Promise<void>;
  addInitScript(fn: () => void): Promise<void>;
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
  window.cirra = { send: (m) => window.__sent.push(m), onMessage: (fn) => { window.__deliver = fn; }, drag() {}, close() {}, onPause() {}, onResume() {} };
`;
const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".json": "application/json" };
// 执子定成你先（默认随机）：这里测的不是先后手，开局要和以前一样轮到你
const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "adaptive", adaptOffered: false, adaptSeen: true, game: "gomoku", goSize: 9, goHandicap: 0, goGiver: "her", xqSide: "red", xqHandicap: "none", xqGiver: "her", sides: { gomoku: "first", go: "first", xiangqi: "first" } };

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("棋签和新局笺（页面）", () => {
  beforeAll(async () => {
    server = createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://x");
      if (url.pathname === "/_/window.js") return void res.writeHead(200, { "content-type": "text/javascript" }).end(FAKE);
      const file = normalize(join(web, url.pathname === "/" ? "index.html" : url.pathname));
      if (!file.startsWith(web) || !existsSync(file)) return void res.writeHead(404).end();
      res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(readWeb(file));
    });
    await listenSafe(server);
    const addr = server.address();
    base = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}/`;
    // 本机默认走显卡（光照层开着、真的在算光），拿不到显卡退回 swiftshader（test/screens/launch.mjs）
    browser = (await launchBrowser(pw!.chromium)).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  /** 开一页（假时钟），给偏好；reduced：减少动效（换签不等淡出）。 */
  async function open(prefs: Msg = {}, { reduced = true, narrow = false, size = null as { width: number; height: number } | null } = {}) {
    const page = await browser.newPage({ viewport: size ?? (narrow ? { width: 380, height: 560 } : { width: 760, height: 520 }) });
    // 记下画布上用过的字（坐标的字号）
    await page.addInitScript(() => {
      const w = window as unknown as { __fonts: string[]; CanvasRenderingContext2D: { prototype: object } };
      w.__fonts = [];
      const d = Object.getOwnPropertyDescriptor(w.CanvasRenderingContext2D.prototype, "font")!;
      Object.defineProperty(w.CanvasRenderingContext2D.prototype, "font", {
        set(v: string) {
          w.__fonts.push(v);
          d.set!.call(this, v);
        },
        get() {
          return d.get!.call(this);
        },
      });
    });
    await page.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
    // 假时钟，而且停着：时间只在 runFor 里走（不然它跟着真时间往前走，机器忙的时候测快棋的表会差几百毫秒）
    await pauseClock(page, new Date("2026-11-17T12:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!(window as unknown as { __deliver?: unknown }).__deliver);
    await page.evaluate((p) => (window as never as { __deliver(m: Msg): void }).__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), { ...PREFS, ...prefs });
    // 偏好里那一页（设置、棋缘……）在菜单里，点进去
    await openSavedTab(page);
    return page;
  }
  const sent = (page: Page, type: string) => page.evaluate((t) => ((window as never as { __sent: Msg[] }).__sent ?? []).filter((m) => m.type === t), type);
  const state = (page: Page) => page.evaluate(() => (window as never as { __boardGames(): Msg }).__boardGames());
  const lastPrefs = async (page: Page) => ((await sent(page, "prefs")).at(-1)?.prefs ?? {}) as Msg;
  const C15 = "ABCDEFGHIJKLMNO";
  const at = (n: string) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
  const playGomoku = (page: Page) => page.evaluate((m) => (window as never as { __boardGamesSetup(m: number[], o: Msg): void }).__boardGamesSetup(m, { you: "black" }), ["H8", "H9", "I7", "G9"].map(at));

  it("开窗：没在下，五子棋的签墨底，新局笺盖在虚化的棋盘上，焦点能到「开始」", async () => {
    const page = await open();
    expect(await page.getAttribute("#k-gomoku", "aria-selected")).toBe("true");
    expect(await page.isVisible("#sheet")).toBe(true);
    expect(await page.evaluate(() => document.getElementById("wrap")!.hasAttribute("data-sheet"))).toBe(true);
    expect(await page.textContent("#sheet-line")).toBe("对弈 · 五子棋 · 15 路 · 你执黑先下");
    expect(await page.textContent("#status")).toBe("准备好了");
    await page.close();
  }, 20_000);

  it("换签：没在下直接换，笺跟着换，偏好里记下这种棋", async () => {
    const page = await open();
    await clickKind(page, "go");
    expect((await state(page)).kind).toBe("go");
    expect(await page.getAttribute("#k-go", "aria-selected")).toBe("true");
    // 分先后面带执子（这里的偏好定成你先；以前只写「分先」，一盘一换）
    expect(await page.textContent("#sheet-line")).toBe("对弈 · 围棋 · 9 路 · 分先 · 你执黑先下");
    expect(await page.isVisible('#menu [data-mm="primer"]')).toBe(true);
    expect(await page.isVisible('#menu [data-mm="puzzle"]')).toBe(false);
    expect((await lastPrefs(page)).game).toBe("go");
    await page.close();
  }, 20_000);

  it("正下着点别的签：不问，这一局封盘；切回来局面一样，接着下", async () => {
    const page = await open();
    await playGomoku(page);
    const before = await state(page);
    await clickKind(page, "xiangqi");
    expect((await state(page)).kind).toBe("xiangqi");
    expect(await page.isVisible("#sheet")).toBe(true);
    expect((await state(page)).sealed).toEqual(["gomoku"]);
    // 签上一个小圈；上沿下面一行「……封盘了」
    expect(await page.evaluate(() => document.querySelector("#k-gomoku")!.getAttribute("class"))).toContain("sealed");
    expect(await page.getAttribute("#k-gomoku", "aria-label")).toBe("五子棋，封盘");
    expect(await page.textContent("#ktip-say")).toBe("五子棋那一局封盘了（第 4 手）");
    const seal = (await sent(page, "seal")).at(-1)!;
    expect(seal).toMatchObject({ game: "gomoku", snap: { moves: before.cells ? expect.any(Array) : [] } });
    expect((seal.snap as Msg).moves).toHaveLength(4);
    expect(await sent(page, "game-end")).toHaveLength(0);
    // 不再 3 秒就淡掉；新局笺上有一行「还封着 · 回去」。笺开着时上沿下面那条不出（一屏不说两遍）
    await page.clock.runFor(10_000);
    expect(await page.isVisible("#ktip")).toBe(false);
    expect(await page.textContent("#sheet-sealed")).toBe("五子棋那一局还封着（第 4 手）· 回去");
    await page.evaluate(() => (document as unknown as { getElementById(i: string): { dispatchEvent(e: unknown): void } }).getElementById("board").dispatchEvent(new (window as unknown as { PointerEvent: new (t: string) => unknown }).PointerEvent("pointerdown")));
    expect(await page.isVisible("#ktip")).toBe(false);
    await clickKind(page, "gomoku");
    const after = await state(page);
    expect(after.kind).toBe("gomoku");
    expect(after.moves).toBe(4);
    expect(after.cells).toEqual(before.cells);
    expect(after.over).toBe(false);
    expect(after.sealed).toEqual([]);
    expect(await page.isVisible("#sheet")).toBe(false);
    expect((await sent(page, "unseal")).at(-1)).toMatchObject({ game: "gomoku" });
    expect(await sent(page, "game-end")).toHaveLength(0);
    await page.close();
  }, 20_000);

  it("三种棋各自独立：围棋下着切到五子棋开一局，再切回围棋，围棋那一局还是原样", async () => {
    const page = await open();
    await page.evaluate((m) => (window as never as { __boardGamesSetup(m: number[], o: Msg): void }).__boardGamesSetup(m, { game: "go", size: 9 }), [20, 24, 56, 60, 40]);
    const go = ((await state(page)).go ?? {}) as Msg;
    await clickKind(page, "gomoku");
    await page.click("#sheet-go");
    expect((await sent(page, "game-start")).at(-1)).toMatchObject({ game: "gomoku" });
    await clickKind(page, "go");
    const back = ((await state(page)).go ?? {}) as Msg;
    expect(back.moves).toBe(go.moves);
    expect(back.cells).toEqual(go.cells);
    // 五子棋那一局没下子：不算下着，没有封
    expect((await state(page)).sealed).toEqual([]);
    await page.close();
  }, 20_000);

  it("她在想的时候切走：不再想（结果不要）；切回来轮到她，接着想", async () => {
    const page = await open();
    await playGomoku(page);
    await page.evaluate(() => (window as never as { __boardGamesTry(c: number): void }).__boardGamesTry(7 * 15 + 2));
    expect((await state(page)).thinking).toBe(true);
    await clickKind(page, "go");
    await page.clock.runFor(5000);
    await clickKind(page, "gomoku");
    const s = await state(page);
    expect(s.moves).toBe(5);
    expect(s.thinking).toBe(true);
    await page.close();
  }, 20_000);

  it("快棋：切走时表停，切回来接着走（假时钟）", async () => {
    const page = await open({ blitz: true, level: "normal" });
    // 插件推的「能不能用」（src/access.ts；页面照它开花样，不再看「新得」的 id）
    await page.evaluate(() => (window as never as { __deliver(m: Msg): void }).__deliver({ type: "access", access: { debug: false, as: null, stage: 2, real: 2, stageName: "棋友", can: { blitz: true } } }));
    await page.click("#sheet-go");
    // 下一手（没下子的局不算下着，切走就不要了）；她接着下完，轮到你、表重新从 20 秒走
    await page.evaluate(() => (window as never as { __boardGamesTry(c: number): void }).__boardGamesTry(7 * 15 + 7));
    for (let k = 0; k < 40 && ((await state(page)).moves as number) < 2; k++) await page.clock.runFor(250);
    expect((await state(page)).moves).toBe(2);
    await page.clock.runFor(5000);
    const left = (await state(page)).clockLeft as number;
    expect(left).toBeGreaterThan(14_000);
    expect(left).toBeLessThanOrEqual(15_250);
    await clickKind(page, "xiangqi");
    // 停的那一刻把上一跳以后走掉的零头算进去（表 250 ms 跳一次），之后一分钟不动
    const held = (await state(page)).clockLeft as number;
    expect(held).toBeLessThanOrEqual(left);
    expect(held).toBeGreaterThan(left - 250);
    await page.clock.runFor(60_000);
    expect((await state(page)).clockLeft).toBe(held);
    await clickKind(page, "gomoku");
    await page.clock.runFor(1000);
    const again = (await state(page)).clockLeft as number;
    expect(again).toBeLessThan(held);
    expect(again).toBeGreaterThan(held - 1300);
    expect(await sent(page, "game-end")).toHaveLength(0);
    await page.close();
  }, 20_000);

  it("关了窗再开：插件给回封着的局，摆回去接着下（不报新的 game-start）", async () => {
    let page = await open();
    await playGomoku(page);
    const before = await state(page);
    const snap = (await sent(page, "snap")).at(-1)!;
    expect(snap).toMatchObject({ game: "gomoku" });
    await page.close();
    page = await open();
    await page.evaluate((s) => (window as never as { __deliver(m: Msg): void }).__deliver({ type: "seals", seals: { gomoku: { ...s, recordId: "20261117-120000-abcd" } } }), snap.snap as Msg);
    const after = await state(page);
    expect(after.kind).toBe("gomoku");
    expect(after.moves).toBe(4);
    expect(after.cells).toEqual(before.cells);
    expect(after.you).toBe(before.you);
    expect(await page.isVisible("#sheet")).toBe(false);
    expect(await sent(page, "game-start")).toHaveLength(0);
    expect((await sent(page, "unseal")).at(-1)).toMatchObject({ game: "gomoku" });
    // 开窗停在别的棋：那种棋签上一个小圈，切过去才接着
    await page.close();
    page = await open({ game: "go" });
    await page.evaluate((s) => (window as never as { __deliver(m: Msg): void }).__deliver({ type: "seals", seals: { gomoku: s } }), snap.snap as Msg);
    expect((await state(page)).kind).toBe("go");
    expect((await state(page)).sealed).toEqual(["gomoku"]);
    await clickKind(page, "gomoku");
    expect((await state(page)).moves).toBe(4);
    await page.close();
  }, 30_000);

  // 正下着的不能作废重开，要先认输或者求和（以前小笺是「这一盘作废，重新开一局？」「作废，开新局」）
  // 下着时纸签第三个是「求和」，不再是「新局」。
  // 以前这一条测的是点「新局」弹「这一盘还没下完认输，或者求和」——纸签上已经没有那一下了（新局在菜单里、下完了「再来一盘」），
  // 改成测「求和」：先问一句、双击和 Esc 都不动、她接了记和棋，下完了第三个变「再来一盘」直接开；认输走「认输」那一个。
  it("下着时纸签第三个是「求和」（替掉了新局）：先问一句，焦点在「接着下」；双击、Esc 都不动，按「求和」她照形势答；下完了「再来一盘」直接开", async () => {
    let page = await open();
    await playGomoku(page);
    const n = (await sent(page, "game-start")).length;
    expect(await page.textContent("#act3")).toBe("求和");
    // 手快双击：第二下落在小笺之外，不了结
    await page.click("#act3");
    expect(await page.isVisible("#confirm")).toBe(true);
    expect(await page.textContent("#confirm-say")).toBe("向她求和？她看这局的形势答。"); // 用词：盘 → 局
    expect(await page.textContent("#confirm-yes")).toBe("求和");
    expect(await page.isVisible("#confirm-alt")).toBe(false);
    expect(await page.textContent("#confirm-no")).toBe("接着下");
    expect(await page.evaluate(() => (document as unknown as { activeElement: { id: string } }).activeElement.id)).toBe("confirm-no");
    await page.click("#act3");
    expect(await sent(page, "draw")).toHaveLength(0);
    expect((await state(page)).moves).toBe(4);
    // Esc 收起，焦点回「求和」
    await page.keyboard.press("Escape");
    expect(await page.isVisible("#confirm")).toBe(false);
    expect(await page.evaluate(() => (document as unknown as { activeElement: { id: string } }).activeElement.id)).toBe("act3");
    // 回车在「接着下」上：也不了结
    await page.click("#act3");
    await page.keyboard.press("Enter");
    expect(await page.isVisible("#confirm")).toBe(false);
    expect(await sent(page, "draw")).toHaveLength(0);
    expect(await sent(page, "game-end")).toHaveLength(0);
    // 「求和」：时钟停着，局面还没算出来，她当均势——接了，记和棋（不开新局，下完了再开）
    await page.click("#act3");
    await page.click("#confirm-yes");
    expect(await sent(page, "draw")).toEqual([{ type: "draw", game: "gomoku", answer: "yes" }]);
    expect((await sent(page, "game-end")).at(-1)).toMatchObject({ game: "gomoku", result: "draw", agreed: true, resigned: false, moves: 4 });
    expect(await page.textContent("#status")).toBe("求和 · 和棋");
    expect(await sent(page, "game-start")).toHaveLength(n);
    // 下完了第三个是「再来一盘」，不问，直接开
    expect(await page.textContent("#act3")).toBe("再来一局"); // 用词：再来一盘 → 再来一局
    await page.click("#act3");
    expect(await page.isVisible("#confirm")).toBe(false);
    expect(await sent(page, "game-start")).toHaveLength(n + 1);
    expect((await state(page)).moves).toBe(0);
    await page.close();
    // 围棋、象棋一样（求和走各自的形势）；还没走子时灰着
    for (const game of ["go", "xiangqi"]) {
      page = await open({ game });
      if (game === "go") await page.evaluate(() => (window as never as { __boardGamesSetup(m: number[], o: Msg): void }).__boardGamesSetup([40, 41], { game: "go", size: 9 }));
      else await page.evaluate(() => (window as never as { __boardGamesSetup(m: number[], o: Msg): void }).__boardGamesSetup([(7 + 2 * 9) | ((4 + 2 * 9) << 7)], { game: "xiangqi" }));
      expect(await page.textContent("#act3"), game).toBe("求和");
      // 象棋「本局」里不再有求和按钮、子力那一行，求和只在纸签上
      if (game === "xiangqi")
        expect(await page.evaluate(() => { const g = (document as never as { getElementById(i: string): { textContent: string; querySelectorAll(q: string): { textContent: string }[] } }).getElementById("p-game"); return [[...g.querySelectorAll("button")].some((b) => b.textContent.trim() === "求和"), /子力|多一个|少一个/.test(g.textContent)]; })).toEqual([false, false]);
      await page.click("#act3");
      expect(await page.textContent("#confirm-say"), game).toBe("向她求和？她看这局的形势答。");
      await page.click("#confirm-yes");
      const end = (await sent(page, "game-end")).at(-1);
      expect(end, game).toMatchObject(game === "go" ? { game: "go", result: "draw", agreed: true } : { game: "xiangqi", result: "draw", reason: "agreed" });
      await page.close();
    }
  }, 40_000);

  it("下着时新局页的主按钮是「开新局」：刚下过的，先问「现在开新局算你认输」，认输了接着开新的；隔了 30 分钟以上的直接重开（那一盘作废，不算输）", async () => {
    let page = await open();
    await playGomoku(page);
    const n = (await sent(page, "game-start")).length;
    // 快照里带着最后一手的时间（关了窗再开时照它算隔了多久）
    expect(typeof ((await sent(page, "snap")).at(-1)!.snap as Msg).movedAt).toBe("number");
    await openPage(page, "new");
    // 用词：开新局 → 另开一局、认输 → 认负、这一盘 → 这一局
    expect(await page.textContent("#sheet-go")).toBe("另开一局");
    expect(await page.getAttribute("#sheet-go", "title")).toBe("这一局还没下完：现在另开一局算你认负");
    await page.click("#sheet-go");
    // 菜单收起，桌上问一句；「接着下」不动
    expect(await page.isVisible("#menu")).toBe(false);
    expect(await page.textContent("#confirm-say")).toBe("这一局还没下完，现在另开一局算你认负。");
    expect(await page.textContent("#confirm-yes")).toBe("认负，另开一局");
    expect(await page.evaluate(() => (document as unknown as { activeElement: { id: string } }).activeElement.id)).toBe("confirm-no");
    await page.click("#confirm-no");
    expect((await state(page)).moves).toBe(4);
    expect(await sent(page, "game-end")).toHaveLength(0);
    // 「认输，开新局」：照认输收尾，接着开新的
    await openPage(page, "new");
    await page.click("#sheet-go");
    await page.click("#confirm-yes");
    expect((await sent(page, "game-end")).at(-1)).toMatchObject({ game: "gomoku", result: "her", resigned: true });
    expect(await sent(page, "game-start")).toHaveLength(n + 1);
    expect((await state(page)).moves).toBe(0);
    await page.close();
    // 隔了很久：直接重开，不问、不算输
    page = await open();
    await playGomoku(page);
    const n2 = (await sent(page, "game-start")).length;
    await (page as unknown as { clock: { fastForward(ms: number): Promise<void> } }).clock.fastForward(31 * 60 * 1000);
    await openPage(page, "new");
    expect(await page.getAttribute("#sheet-go", "title")).toBe("这一局隔了很久，直接重开（不算输）");
    await page.click("#sheet-go");
    expect(await page.isVisible("#confirm")).toBe(false);
    expect(await sent(page, "game-end")).toHaveLength(0);
    expect(await sent(page, "game-start")).toHaveLength(n2 + 1);
    expect((await state(page)).moves).toBe(0);
    await page.close();
    // 关了窗再开的那一盘：照快照里最后一手的时间算（两小时前），直接重开
    page = await open();
    await playGomoku(page);
    const now = await page.evaluate(() => Date.now());
    const old = { ...((await sent(page, "snap")).at(-1)!.snap as Msg), movedAt: now - 2 * 3600_000 };
    await page.close();
    page = await open();
    await page.evaluate((s) => (window as never as { __deliver(m: Msg): void }).__deliver({ type: "seals", seals: { gomoku: s } }), old);
    expect((await state(page)).moves).toBe(4);
    await openPage(page, "new");
    expect(await page.textContent("#sheet-go")).toBe("另开一局");
    await page.click("#sheet-go");
    expect(await page.isVisible("#confirm")).toBe(false);
    expect(await sent(page, "game-start")).toHaveLength(1);
    await page.close();
  }, 40_000);

  it("执子：新局页一行「随机 · 执黑（先下）· 执白」默认随机，挑了记下（按棋种）；随机到她先手她先走一步", async () => {
    // 没挑过（老玩家、新装）：随机；象棋的字照象棋
    let page = await open({ sides: undefined });
    expect(await page.isVisible("#sheet-side")).toBe(true);
    expect(await page.getAttribute('#sheet [data-side="random"]', "aria-checked")).toBe("true");
    expect(await page.textContent("#sheet-line")).toBe("对弈 · 五子棋 · 15 路 · 先后随机");
    // 掷到她先（rng 定成 0.9）：她执黑，先下一手
    await page.evaluate(() => (window as never as { __boardGamesRng(f: () => number): void }).__boardGamesRng(() => 0.9));
    await page.click("#sheet-go");
    expect((await sent(page, "game-start")).at(-1)).toMatchObject({ game: "gomoku", herColor: "black" });
    await page.close();
    page = await open({ sides: undefined });
    await page.evaluate(() => (window as never as { __boardGamesRng(f: () => number): void }).__boardGamesRng(() => 0.1));
    await page.click("#sheet-go");
    expect((await sent(page, "game-start")).at(-1)).toMatchObject({ game: "gomoku", herColor: "white" });
    await page.close();
    // 挑「执白」：存进偏好（只改五子棋那一份），开局她执黑
    page = await open({ sides: undefined });
    await page.click('#sheet [data-side="second"]');
    expect((await lastPrefs(page)).sides).toEqual({ gomoku: "second" });
    expect(await page.textContent("#sheet-line")).toBe("对弈 · 五子棋 · 15 路 · 她执黑先下");
    await clickKind(page, "xiangqi");
    expect(await page.textContent('#sheet [data-side="first"]')).toBe("执红（先走）");
    expect(await page.getAttribute('#sheet [data-side="random"]', "aria-checked")).toBe("true");
    await page.close();
    // 围棋让子局：照让子，这一行点不了
    page = await open({ game: "go", goHandicap: 3, sides: undefined });
    expect(await page.isDisabled('#sheet [data-side="random"]')).toBe(true);
    expect(await page.textContent("#side-note")).toBe("让子局：受让的一方执黑先下。");
    await page.close();
    // 启蒙、残局没有这一行
    page = await open({ sides: undefined });
    await page.click('#menu [data-mm="puzzle"]');
    expect(await page.isVisible("#sheet-side")).toBe(false);
    await page.close();
  }, 40_000);

  it("认输：三种棋都先问「认输这一盘？」，双击不认输，「再想想」收起，「认输」才认输", async () => {
    // 五子棋
    let page = await open();
    await playGomoku(page);
    await page.dblclick("#act2");
    expect(await page.isVisible("#confirm")).toBe(true);
    // 用词：纸签「认输」→「认负」、这一盘 → 这一局
    expect(await page.textContent("#confirm-say")).toBe("认负这一局？");
    expect((await state(page)).over).toBeFalsy();
    await page.click("#confirm-no");
    expect(await page.isVisible("#confirm")).toBe(false);
    await page.click("#act2");
    await page.click("#confirm-yes");
    expect(await page.textContent("#status")).toBe("你认输了，她赢了");
    await page.close();
    // 围棋、象棋：开一盘、走一步，认输一样先问
    for (const game of ["go", "xiangqi"]) {
      page = await open({ game });
      if (game === "go") await page.evaluate(() => (window as never as { __boardGamesSetup(m: number[], o: Msg): void }).__boardGamesSetup([40, 41], { game: "go", size: 9 }));
      else await page.evaluate(() => (window as never as { __boardGamesSetup(m: number[], o: Msg): void }).__boardGamesSetup([(7 + 2 * 9) | ((4 + 2 * 9) << 7)], { game: "xiangqi" }));
      expect(await page.textContent("#act2"), game).toBe("认负");
      await page.dblclick("#act2");
      expect(await page.isVisible("#confirm"), game).toBe(true);
      const ended = (await sent(page, "game-end")).length;
      expect(ended, game).toBe(0);
      await page.click("#confirm-yes");
      expect((await sent(page, "game-end")).length, game).toBe(1);
      await page.close();
    }
  }, 40_000);

  it("签上左右键换（Tab 到签上以后）", async () => {
    const page = await open();
    // 开窗是菜单里「新局」那一页，菜单开着时左上的棋签藏起来（菜单里有大的）；左右键在菜单那三枚上换，同左上
    await page.focus('#menu [data-mk="gomoku"]');
    await page.keyboard.press("ArrowRight");
    expect((await state(page)).kind).toBe("go");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    expect((await state(page)).kind).toBe("xiangqi");
    await page.close();
  }, 20_000);

  it("新局笺「开始」：三种棋、对弈 · 指点，game-start 照笺上挑的（和棋盘上回车走的是同一个）", async () => {
    // 围棋 13 路让 2 子、指点
    let page = await open();
    await clickKind(page, "go");
    // 路数、让子收在细则里（U2）：先展开
    await page.click("#sheet-more");
    await page.click('#sheet [data-size="13"]');
    await page.click('#sheet [data-hc="2"]');
    await page.click('#sheet [data-coach="on"]');
    await page.click("#sheet-go");
    expect((await sent(page, "game-start")).at(-1)).toMatchObject({ game: "go", mode: "guide", size: 13, handicap: 2 });
    expect(await page.isVisible("#sheet")).toBe(false);
    await page.close();
    // 象棋：执黑、她让单马、手下留情
    page = await open();
    await clickKind(page, "xiangqi");
    await page.click("#sheet-more");
    // 执红执黑挪出细则，成了「执子」那一行（data-side）
    await page.click('#sheet [data-side="second"]');
    await page.click('#sheet [data-xqhc="knight"]');
    await page.click('#sheet [data-level="easy"]');
    await page.click("#sheet-go");
    expect((await sent(page, "game-start")).at(-1)).toMatchObject({ game: "xiangqi", mode: "play", level: "easy", handicap: "knight", giver: "her" });
    await page.close();
    // 五子棋：笺上的和上沿第三个按钮（「开始」）发的一样
    page = await open({ level: "normal" });
    await page.click("#sheet-go");
    const a = (await sent(page, "game-start")).at(-1)!;
    await page.close();
    // 没开局时上沿不放「开始」；棋盘上回车走的是同一个
    page = await open({ level: "normal" });
    expect(await page.isVisible("#act3")).toBe(false);
    await page.focus("#board");
    await page.keyboard.press("Enter");
    const b = (await sent(page, "game-start")).at(-1)!;
    expect(a).toEqual(b);
    expect(a).toMatchObject({ game: "gomoku", mode: "play", level: "normal", herColor: "white" });
    await page.close();
  }, 30_000);

  it("细则：默认收着（路数、让子、花样、长说明不露），点了展开、偏好里记着，再开窗还是展开的", async () => {
    let page = await open({ game: "go" });
    expect(await page.isVisible("#go-set")).toBe(false);
    expect(await page.isVisible("#mode-note")).toBe(false);
    expect(await page.getAttribute("#sheet-more", "aria-expanded")).toBe("false");
    await page.click("#sheet-more");
    expect(await page.isVisible("#go-set")).toBe(true);
    expect(await page.textContent("#sheet-more")).toBe("收起细则");
    expect((await lastPrefs(page)).sheetMore).toBe(true);
    await page.close();
    page = await open({ game: "xiangqi", sheetMore: true });
    expect(await page.isVisible("#xq-set")).toBe(true);
    await page.close();
  }, 20_000);

  // 以前启蒙、残局点了就开，现在点了只是选上，按「开始」才开
  it("启蒙、残局点了只是选上，按「开始」才开", async () => {
    let page = await open();
    await clickKind(page, "go");
    await page.click('#menu [data-mm="primer"]');
    expect(await page.isVisible("#sheet")).toBe(true);
    expect(await page.getAttribute('#sheet [data-mode="primer"]', "aria-checked")).toBe("true");
    expect(await page.textContent("#sheet-go")).toBe("开始");
    await page.click("#sheet-go");
    expect(await page.isVisible("#sheet")).toBe(false);
    // 页签换成菜单里那一项「启蒙」
    await page.evaluate(() => (document as never as { getElementById(i: string): { click(): void } }).getElementById("menubtn").click());
    expect(await page.isVisible('#menu [data-go="primer"]')).toBe(true);
    expect(await page.textContent("#menu-primer-name")).toBe("启蒙");
    await page.close();
    page = await open();
    await page.click('#menu [data-mm="puzzle"]');
    expect(await sent(page, "puzzle-want")).toHaveLength(0);
    expect(await page.isVisible("#sheet")).toBe(true);
    await page.click("#sheet-go");
    expect(await page.textContent("#menu-primer-name")).toBe("残局");
    expect(await page.isVisible("#sheet")).toBe(false);
    await page.close();
  }, 20_000);

  it("难度按棋种记：五子棋全力以赴、围棋手下留情，换来换去各是各的", async () => {
    const page = await open();
    await page.click('#sheet [data-level="hard"]');
    await clickKind(page, "go");
    expect(await page.evaluate(() => document.querySelector('#sheet [data-level].on')?.getAttribute("data-level"))).toBe("hard");
    await page.click('#sheet [data-level="easy"]');
    await clickKind(page, "gomoku");
    expect(await page.evaluate(() => document.querySelector('#sheet [data-level].on')?.getAttribute("data-level"))).toBe("hard");
    expect(await lastPrefs(page)).toMatchObject({ game: "gomoku", level: "hard", levels: { gomoku: "hard", go: "easy" } });
    await clickKind(page, "go");
    expect(await page.evaluate(() => document.querySelector('#sheet [data-level].on')?.getAttribute("data-level"))).toBe("easy");
    await page.close();
  }, 20_000);

  it("下着的时候点上沿「玩法 · 难度」：笺写「下一局起」，按钮是「开新局」，Esc 收起", async () => {
    const page = await open();
    await playGomoku(page);
    expect(await page.isVisible("#sheet")).toBe(false);
    await page.click("#modeline");
    expect(await page.isVisible("#sheet")).toBe(true);
    expect(await page.textContent("#sheet-line")).toContain("下一局起");
    // 下着时主按钮从「收起」变成「开新局」（点了怎么样见下面「开新局」那一条），收起照旧 Esc、×
    expect(await page.textContent("#sheet-go")).toBe("另开一局"); // 用词：开新局 → 另开一局
    await page.keyboard.press("Escape");
    expect(await page.isVisible("#sheet")).toBe(false);
    expect((await state(page)).moves).toBe(4);
    await page.close();
  }, 20_000);

  it("换棋种淡出淡入（假时钟）：先挂 k-out，160 ms 换上、k-in，再 220 ms 拿掉；减少动效时直接换", async () => {
    let page = await open({}, { reduced: false });
    const cls = () => page.evaluate(() => document.getElementById("wrap")!.className);
    await clickKind(page, "xiangqi");
    expect(await cls()).toBe("k-out");
    expect((await state(page)).kind).toBe("gomoku");
    // 签已经换了（看得出点到了），棋盘还没换
    expect(await page.getAttribute("#k-xiangqi", "aria-selected")).toBe("true");
    await page.clock.runFor(160);
    expect((await state(page)).kind).toBe("xiangqi");
    expect(await cls()).toBe("k-in");
    await page.clock.runFor(220);
    expect(await cls()).toBe("");
    await page.close();
    page = await open({}, { reduced: true });
    await clickKind(page, "go");
    expect((await state(page)).kind).toBe("go");
    expect(await page.evaluate(() => document.getElementById("wrap")!.className)).toBe("");
    await page.close();
  }, 20_000);

  it("窄窗口：签照样在上沿，换棋种不用拉抽屉", async () => {
    const page = await open({}, { narrow: true });
    expect(await page.isVisible("#k-xiangqi")).toBe(true);
    await clickKind(page, "xiangqi");
    expect((await state(page)).kind).toBe("xiangqi");
    expect(await page.isVisible("#sheet")).toBe(true);
    await page.close();
  }, 20_000);

  // ── 字号和窗口（docs/board-games-ui.md「字号和窗口」）──
  /** 几处关键文字的计算字号（px）；看不见的写 0。 */
  const sizes = (page: Page) =>
    page.evaluate(() => {
      const d = document as unknown as { querySelector(s: string): Element | null };
      type Element = { getClientRects(): { length: number } };
      const g = window as unknown as { getComputedStyle(e: Element): { fontSize: string } };
      const fs = (sel: string) => {
        const e = d.querySelector(sel);
        return e && e.getClientRects().length ? parseFloat(g.getComputedStyle(e).fontSize) : 0;
      };
      return { body: fs("body"), status: fs("#status"), modeline: fs("#modeline"), act: fs("#act1"), sheetH: fs("#sheet-h span"), sheetMode: fs("#menu [data-mm]"), her: fs(".e.her.latest p"), old: fs(".e.her:not(.latest) p"), mv: fs(".e.mv") };
    });
  /** 画布上坐标那一号字（五子棋 15 路：NUM_FONT，不加粗的那个）。 */
  const coordPx = (page: Page) =>
    page.evaluate(() => {
      const f = (window as unknown as { __fonts: string[] }).__fonts.filter((x) => /^\d+px "BG Serif"/.test(x)).at(-1) ?? "";
      return parseFloat(f);
    });
  const sayTwo = (page: Page) =>
    page.evaluate(() => {
      const w = window as never as { __deliver(m: Msg): void };
      w.__deliver({ type: "her", id: "a", kind: "moment", text: "开局还算稳，你这手挂得早了点。", via: "model", done: true, turn: 2 });
      w.__deliver({ type: "her", id: "b", kind: "moment", text: "这一手有点意思。", via: "model", done: true, turn: 4 });
    });
  // 的值（900 × 620，写死的像素）：正文 13、上沿 13 / 12、按钮 13、页签 14、笺标题 19、笺玩法 12.5、她最新一句（书法）17.5、旧话 13.5、第几手 11、坐标 11
  const OLD = { body: 13, status: 13, modeline: 12, act: 13, tab: 14, sheetH: 19, sheetMode: 12.5, her: 17.5, old: 13.5, mv: 11, coord: 11 };

  // 的默认（1080 × 720、字号「中」）正文 15.7
  const V0311 = { body: 15.7 };
  /** 以前的字号「中」：老的几条测的是「中」那一套（字号迁移过、挑的是中）。 */
  const MID = { textSize: "m", textV: 2 };

  it("默认 1440 × 900（plugin.json）：屏幕放不下由主线夹进工作区；字号默认「大」，正文比旧默认大两成以上", async () => {
    const plugin = JSON.parse(readFileSync(join(__dirname, "..", "plugin.json"), "utf8")) as { contributes: { windows: { width: number; height: number }[] } };
    const win = plugin.contributes.windows[0];
    expect([win.width, win.height]).toEqual([1440, 900]);
    // 主线接口 1.46 把小窗上限放到 2560 × 1600，
    // 开窗时照屏幕工作区夹、居中。
    // 以前上限 1200 × 900、开窗不按屏幕裁，所以取了 125% 放得下的 1200 × 780
    expect(win.width).toBeLessThanOrEqual(2560);
    expect(win.height).toBeLessThanOrEqual(1600);
    // 比例照 1200 × 780 那样偏宽（加高不加宽时棋盘变大、「本局」那张纸盖住更多棋盘）
    expect(win.width / win.height).toBeGreaterThanOrEqual(1.5);
    const page = await open({}, { size: { width: win.width, height: win.height } });
    expect(await page.getAttribute("html", "data-text")).toBe("l");
    await playGomoku(page);
    expect((await sizes(page)).body / V0311.body).toBeGreaterThanOrEqual(1.2);
    await page.close();
  }, 20_000);

  it("字号「中」时（1080 × 720）：几处关键文字都比 大，正文大 15–25%", async () => {
    const page = await open(MID, { size: { width: 1080, height: 720 } });
    const sheet = await sizes(page);
    expect(sheet.sheetH).toBeGreaterThan(OLD.sheetH);
    expect(sheet.sheetMode).toBeGreaterThan(OLD.sheetMode);
    await playGomoku(page);
    await sayTwo(page);
    const s = await sizes(page);
    expect(s.body / OLD.body).toBeGreaterThanOrEqual(1.15);
    expect(s.body / OLD.body).toBeLessThanOrEqual(1.25);
    // 她的话在「和她说话」那一页；页签换成菜单里的项（量菜单那一项的字）
    await openPage(page, "talk");
    const t = await sizes(page);
    for (const k of ["status", "modeline", "act", "her", "old", "mv"] as const) expect(t[k], k).toBeGreaterThan(OLD[k]);
    await openPage(page, "settings");
    expect(await page.evaluate(() => parseFloat((window as unknown as { getComputedStyle(e: unknown): { fontSize: string } }).getComputedStyle((document as unknown as { querySelector(q: string): unknown }).querySelector('#menu [data-go="settings"]')).fontSize))).toBeGreaterThan(OLD.tab);
    expect(await coordPx(page)).toBeGreaterThan(OLD.coord);
    await page.close();
  }, 20_000);

  it("拖窗口（字号「中」）：字跟着变（拖大变大、拖小变小），小到 那一套就不再小；侧边栏跟着宽", async () => {
    const page = await open(MID, { size: { width: 1080, height: 720 } });
    await playGomoku(page);
    await sayTwo(page);
    // 侧边栏那几页在菜单里——开「和她说话」量她的字、侧边栏（那一页）的宽
    await openPage(page, "talk");
    const mid = await sizes(page);
    // 「和她说话」那一页并进了右边那张「这一局」：量那张笺的宽
    const sideW = () => page.evaluate(() => (document as unknown as { getElementById(i: string): { offsetWidth: number } }).getElementById("chat-panel").offsetWidth);
    const midSide = await sideW();
    await page.setViewportSize({ width: 1200, height: 900 });
    const big = await sizes(page);
    expect(big.body).toBeGreaterThan(mid.body);
    expect(big.her).toBeGreaterThan(mid.her);
    // 「和她说话」那一页最宽 420（棋盘往左让），拖大时不再跟着宽（那张笺最宽 380）
    expect(await sideW()).toBeGreaterThanOrEqual(midSide - 8);
    // 只拖矮：高先不够，照高算
    await page.setViewportSize({ width: 1080, height: 640 });
    expect((await sizes(page)).body).toBeLessThan(mid.body);
    await page.setViewportSize({ width: 760, height: 520 });
    const small = await sizes(page);
    expect(small.body).toBe(OLD.body);
    expect(small.her).toBe(OLD.her);
    // 那一页按窗口宽给（菜单让出左边一列），760 宽时 250 多（那张笺最窄 250）
    expect(await sideW()).toBeGreaterThan(220);
    await page.close();
  }, 20_000);

  it("窄布局的切换点照旧：宽 600 是宽布局，599 是窄的（底下一条 + 抽屉）；窄的字是 那一套", async () => {
    // 两个宽度各开一页（拖窗口时是 ResizeObserver 报的，它跟着渲染帧走，假时钟停着时不报）
    const layout = (page: Page) => page.evaluate(() => (document as unknown as { getElementById(i: string): { dataset: { layout: string } } }).getElementById("card").dataset.layout);
    const wide = await open(MID, { size: { width: 600, height: 620 } });
    expect(await layout(wide)).toBe("wide");
    await wide.close();
    const narrow = await open(MID, { size: { width: 599, height: 620 } });
    expect(await layout(narrow)).toBe("narrow");
    expect((await sizes(narrow)).body).toBe(OLD.body);
    await narrow.close();
  }, 20_000);

  it("设置「字号」小 · 中 · 大：挂在 <html data-text>，记进偏好，再开窗照记的", async () => {
    const page = await open({ tab: "settings", ...MID }, { size: { width: 1080, height: 720 } });
    const mid = (await sizes(page)).body;
    expect(await page.getAttribute('[data-textsize="m"]', "aria-checked")).toBe("true");
    await page.click('[data-textsize="l"]');
    expect((await lastPrefs(page)).textSize).toBe("l");
    expect(await page.getAttribute("html", "data-text")).toBe("l");
    expect((await sizes(page)).body).toBeCloseTo(mid * 1.12, 1);
    await page.click('[data-textsize="s"]');
    expect((await sizes(page)).body).toBeCloseTo(mid * 0.9, 1);
    await page.click('[data-textsize="m"]');
    expect(await page.getAttribute("html", "data-text")).toBe(null);
    await page.close();
    const again = await open({ tab: "settings", textSize: "l", textV: 2 }, { size: { width: 1080, height: 720 } });
    expect(await again.getAttribute('[data-textsize="l"]', "aria-checked")).toBe("true");
    expect((await sizes(again)).body).toBeCloseTo(mid * 1.12, 1);
    await again.close();
  }, 20_000);

  // ── 修整（docs/board-games-ui.md「修整」）──────────────────────────────

  it("字号默认「大」，老偏好迁移一次：存着「中」（或没写）的改成大、记下 textV 2；「小」照旧；迁移过的照你挑的", async () => {
    const prefsOf = async (p: Msg) => {
      const page = await open(p);
      const r = { text: await page.getAttribute("html", "data-text"), sent: (await sent(page, "prefs")).map((m) => m.prefs as Msg) };
      await page.close();
      return r;
    };
    // 老玩家：偏好里存着 "m"（以前默认值也一起存）
    let r = await prefsOf({ textSize: "m" });
    expect(r.text).toBe("l");
    expect(r.sent.at(-1)).toMatchObject({ textSize: "l", textV: 2 });
    // 没写字号的
    r = await prefsOf({});
    expect(r.text).toBe("l");
    expect(r.sent.at(-1)).toMatchObject({ textSize: "l", textV: 2 });
    // 挑过「小」的不动
    r = await prefsOf({ textSize: "s" });
    expect(r.text).toBe("s");
    expect(r.sent.at(-1)).toMatchObject({ textSize: "s", textV: 2 });
    // 迁移过以后又挑了「中」：照旧是中，也不再发偏好
    r = await prefsOf({ textSize: "m", textV: 2 });
    expect(r.text).toBe(null);
    expect(r.sent).toEqual([]);
  }, 30_000);

  it("细则展开、收起：笺的上沿和「细则 / 收起细则」按钮一点不挪，笺不重播淡入（没有透明的一帧），棋盘的虚化不重来", async () => {
    const page = await open({ game: "go" }, { reduced: false, size: { width: 1200, height: 780 } });
    // 笺第一次出来的淡入先放完（假时钟停着，动画不自己走）
    const settle = () =>
      page.evaluate(() => {
        const d = document as unknown as { querySelectorAll(s: string): { getAnimations(): { finish(): void }[] }[] };
        for (const e of d.querySelectorAll("#sheet, #sheet *, #stage")) for (const a of e.getAnimations()) a.finish();
      });
    await settle();
    type Box = { x: number; y: number; w: number; h: number };
    const look = () =>
      page.evaluate(() => {
        type E = { getBoundingClientRect(): { left: number; top: number; width: number; height: number }; getAnimations(): { playState: string; animationName?: string; transitionProperty?: string }[] };
        const d = document as unknown as { getElementById(i: string): E };
        const g = window as unknown as { getComputedStyle(e: E): { opacity: string } };
        const box = (id: string) => {
          const r = d.getElementById(id).getBoundingClientRect();
          return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) };
        };
        const sheet = d.getElementById("sheet");
        return {
          sheet: box("sheet"),
          more: box("sheet-more"),
          opacity: g.getComputedStyle(sheet).opacity,
          sheetAnims: sheet.getAnimations().filter((a) => a.playState === "running").length,
          stageAnims: d.getElementById("stage").getAnimations().filter((a) => a.playState === "running").length,
        };
      });
    const a = await look();
    expect(await page.textContent("#sheet-more")).toBe("细则");
    await page.click("#sheet-more");
    // 点下去那一刻（下一帧之前）就量
    const b = await look();
    expect(await page.textContent("#sheet-more")).toBe("收起细则");
    expect(b.sheet.y).toBe(a.sheet.y);
    expect(b.more as Box).toEqual(a.more);
    expect(b.sheet.h).toBeGreaterThan(a.sheet.h);
    expect(b.opacity).toBe("1");
    expect(b.sheetAnims).toBe(0);
    expect(b.stageAnims).toBe(0);
    // 展开的那几块淡进来，最淡也不是全透明
    const from = await page.evaluate(() => {
      const d = document as unknown as { getElementById(i: string): { getAnimations(): { effect: { getKeyframes(): { opacity?: string }[] } }[] } };
      return d.getElementById("go-set").getAnimations().map((x) => Number(x.effect.getKeyframes()[0].opacity ?? 1));
    });
    expect(from.length).toBe(1);
    expect(from[0]).toBeGreaterThanOrEqual(0.3);
    await page.clock.runFor(300);
    await settle();
    expect((await look()).more).toEqual(a.more);
    await page.click("#sheet-more");
    const c = await look();
    expect(c.sheet.y).toBe(a.sheet.y);
    expect(c.more).toEqual(a.more);
    expect(c.sheet.h).toBe(a.sheet.h);
    expect(c.opacity).toBe("1");
    await page.close();
  }, 20_000);

  it("细则展开、字号大：默认窗口、窄窗口里笺都放得下（「开始」在窗口里，笺不出棋盘那一块），中间那块放不下时自己滚", async () => {
    for (const [game, size] of [
      ["go", { width: 1200, height: 780 }],
      ["xiangqi", { width: 1200, height: 780 }],
      ["gomoku", { width: 1200, height: 780 }],
      ["go", { width: 380, height: 560 }],
      ["xiangqi", { width: 760, height: 520 }],
    ] as const) {
      const page = await open({ game, sheetMore: true }, { size });
      const r = await page.evaluate(() => {
        type E = { getBoundingClientRect(): { top: number; bottom: number; left: number; right: number }; scrollHeight: number; clientHeight: number };
        const d = document as unknown as { getElementById(i: string): E };
        const g = window as unknown as { innerHeight: number; innerWidth: number };
        const go = d.getElementById("sheet-go").getBoundingClientRect();
        const sheet = d.getElementById("sheet").getBoundingClientRect();
        const wrap = d.getElementById("wrap").getBoundingClientRect();
        const body = d.getElementById("sheet-body");
        return { goIn: go.top >= 0 && go.bottom <= g.innerHeight && go.right <= g.innerWidth, sheetIn: sheet.top >= wrap.top - 1 && sheet.bottom <= wrap.bottom + 1, scrolls: body.scrollHeight > body.clientHeight + 1 };
      });
      expect(r.goIn, `${game} ${size.width}`).toBe(true);
      expect(r.sheetIn, `${game} ${size.width}`).toBe(true);
      // 默认窗口里展开也一屏放得下，不用滚
      if (size.width === 1200) expect(r.scrolls, game).toBe(false);
      await page.close();
    }
  }, 40_000);

  it("围棋的底和五子棋一样是宣纸：卡片、侧边栏的背景计算色相同（木色只给棋盘）；深色也一样", async () => {
    const bg = async (game: string, dark: boolean) => {
      const page = await open({ game });
      if (dark) await page.evaluate(() => ((document as unknown as { documentElement: { dataset: Record<string, string> } }).documentElement.dataset.theme = "dark"));
      if (game !== "gomoku") await clickKind(page, game).catch(() => {});
      const r = await page.evaluate(() => {
        type E = { getBoundingClientRect(): unknown };
        const d = document as unknown as { getElementById(i: string): E; querySelector(s: string): E };
        const g = window as unknown as { getComputedStyle(e: E, p?: string): { backgroundImage: string; backgroundColor: string } };
        const card = g.getComputedStyle(d.getElementById("card"));
        const side = g.getComputedStyle(d.getElementById("side"));
        const plate = g.getComputedStyle(d.getElementById("stage"), "::before");
        return { card: card.backgroundImage + card.backgroundColor, side: side.backgroundImage + side.backgroundColor, body: g.getComputedStyle(d.querySelector("body")).backgroundColor, plate: plate.backgroundColor + plate.backgroundImage };
      });
      await page.close();
      return r;
    };
    for (const dark of [false, true]) {
      const gomoku = await bg("gomoku", dark);
      const go = await bg("go", dark);
      const xq = await bg("xiangqi", dark);
      expect(go.card).toBe(gomoku.card);
      expect(go.side).toBe(gomoku.side);
      expect(go.body).toBe(gomoku.body);
      expect(xq.side).toBe(gomoku.side);
      // 棋盘底下那块还是木色（和五子棋的纸不一样）
      expect(go.plate).not.toBe(gomoku.plate);
    }
  }, 40_000);

  // 玩法点了只是选上——进启蒙、残局、游历要按「开始」；在里面挑「对弈」不马上离开，主按钮变「开始」，按了才开一局（以前挑了就回到空的新局笺）
  it("残局、启蒙、游历里上沿一直有「换玩法」，点一下打开新局笺（主按钮是「收起」），挑对弈主按钮变「开始」、按了开一局；再挑回去、按「开始」进度还在", async () => {
    const cases = [
      { game: "gomoku", mode: "puzzle", status: "残局 · 五子棋" },
      { game: "go", mode: "primer", status: "启蒙 · 围棋 · 课表" },
      { game: "xiangqi", mode: "primer", status: "启蒙 · 象棋 · 课表" },
      { game: "gomoku", mode: "journey", status: "游历 · 五子棋" },
      { game: "xiangqi", mode: "journey", status: "游历 · 象棋" },
      { game: "go", mode: "journey", status: "游历 · 围棋" },
    ];
    for (const c of cases) {
      const page = await open({ game: c.game }, { size: { width: 1200, height: 780 } });
      if (c.mode === "journey") await page.evaluate((g) => (window as never as { __deliver(m: Msg): void }).__deliver({ type: "journey", game: g, view: { open: true } }), c.game);
      await page.click(`#menu [data-mm="${c.mode}"]`);
      await page.click("#sheet-go");
      expect(await page.textContent("#status"), c.mode).toBe(c.status);
      expect(await page.isVisible("#sheet")).toBe(false);
      expect(await page.isVisible("#swap")).toBe(true);
      expect(await page.textContent("#swap")).toBe("换玩法");
      // 一步：点「换玩法」，新局笺出来，焦点在现在这个玩法上
      await page.click("#swap");
      expect(await page.isVisible("#sheet")).toBe(true);
      expect(await page.getAttribute("#swap", "aria-expanded")).toBe("true");
      expect(await page.textContent("#sheet-go")).toBe("收起");
      // 宽窗口是菜单顶上那一枚（data-mm），窄窗口是新局页上的（data-mode）
      expect(await page.evaluate(() => { const d = (document as unknown as { activeElement: { dataset: { mode?: string; mm?: string } } }).activeElement.dataset; return d.mode ?? d.mm; })).toBe(c.mode);
      // Esc 收起，焦点回「换玩法」，还在原来的地方
      await page.keyboard.press("Escape");
      expect(await page.isVisible("#sheet")).toBe(false);
      expect(await page.evaluate(() => (document as unknown as { activeElement: { id: string } }).activeElement.id)).toBe("swap");
      expect(await page.textContent("#status")).toBe(c.status);
      // 键盘：回车打开，挑「对弈」
      await page.keyboard.press("Enter");
      expect(await page.isVisible("#sheet")).toBe(true);
      await page.click('#menu [data-mm="play"]');
      expect(await page.textContent("#status")).toBe(c.status);
      expect(await page.textContent("#sheet-go")).toBe("开始");
      await page.click("#sheet-go");
      expect(await page.isVisible("#swap")).toBe(false);
      expect((await sent(page, "game-start")).at(-1), c.mode).toMatchObject({ game: c.game, mode: "play" });
      // 离开时没有放弃、没有结算
      const bad = (await page.evaluate(() => (window as never as { __sent: Msg[] }).__sent.map((m) => m.type as string))).filter((t) => t === "journey-quit" || t === "journey-finish");
      expect(bad).toEqual([]);
      // 回去：照它自己的存档接着（启蒙回到课表，游历再要一次这一趟）；还没下子，新局笺「开始」就回去
      await page.click("#modeline");
      await page.click(`#menu [data-mm="${c.mode}"]`);
      await page.click("#sheet-go");
      expect(await page.textContent("#status")).toBe(c.status);
      expect(await page.isVisible("#swap")).toBe(true);
      await page.close();
    }
  }, 60_000);

  it("窄窗口：残局里「换玩法」也在上沿，点了新局笺占满棋盘那一块", async () => {
    const page = await open({}, { narrow: true });
    await page.click('#sheet [data-mode="puzzle"]');
    await page.click("#sheet-go");
    expect(await page.isVisible("#swap")).toBe(true);
    await page.click("#swap");
    expect(await page.isVisible("#sheet")).toBe(true);
    expect(await page.isVisible("#sheet-go")).toBe(true);
    await page.close();
  }, 20_000);

  // ── 界面问题全修──────────────────────────────

  it("第一次下象棋、围棋：「会下吗」的答案在新局笺上，答之前没有「开始」；棋盘上回车、上沿都不跳过这一问", async () => {
    for (const game of ["xiangqi", "go"]) {
      const page = await open();
      await page.evaluate((g) => (window as never as { __deliver(m: Msg): void }).__deliver({ type: "primer", game: g, needAsk: true, view: { asked: null, lessons: {}, current: null, suggest: [], doneAt: null, examPassed: false } }), game);
      await clickKind(page, game);
      expect(await page.isVisible("#sheet-ask"), game).toBe(true);
      expect(await page.textContent("#sheet-ask-q")).toBe(game === "go" ? "你会下围棋吗？" : "你会下象棋吗？");
      expect(await page.isVisible("#sheet-go")).toBe(false);
      expect(await page.isVisible("#sheet-modes")).toBe(false);
      // 答之前笺上只有这一问（围棋的路数、让子、花样以前还露着）
      for (const id of ["#go-set", "#xq-set", "#variants"]) expect(await page.isVisible(id), `${game} ${id}`).toBe(false);
      // 侧边栏不再另摆一份三个按钮
      expect(await page.isVisible("#primer-ask")).toBe(false);
      // 焦点在第一个答案上
      expect(await page.evaluate(() => (document as unknown as { activeElement: { dataset: { ask?: string } } }).activeElement.dataset.ask)).toBe("play");
      // 棋盘上回车：不开局，焦点回到答案
      await page.focus("#board");
      await page.keyboard.press("Enter");
      expect(await sent(page, "game-start")).toHaveLength(0);
      expect(await page.isVisible("#sheet-ask")).toBe(true);
      // 答「不会，你教我」：去启蒙，记下答案
      await page.click('#sheet [data-ask="teach"]');
      expect((await sent(page, "primer-ask")).at(-1)).toMatchObject({ game, answer: "teach" });
      expect(await page.isVisible("#sheet-ask")).toBe(false);
      expect(await page.textContent("#status")).toContain("启蒙");
      // 进启蒙就停在「启蒙」页
      expect(await page.evaluate(() => (document as never as { getElementById(i: string): { hidden: boolean } }).getElementById("p-primer").hidden)).toBe(false);
      await page.close();
    }
  }, 40_000);

  it("第一次打开：上沿只有签和「准备好了」（没有灰着的悔棋、认输、第二个「开始」）；侧边栏她一句开场 + 几种玩法各一句", async () => {
    const page = await open();
    for (const id of ["#act1", "#act2", "#act3", "#modeline"]) expect(await page.isVisible(id), id).toBe(false);
    // 开窗是菜单里「新局」那一页（新局笺），她的开场在「和她说话」那一页
    expect(await page.isVisible("#menu")).toBe(true);
    expect(await page.isVisible("#sheet")).toBe(true);
    // 「和她说话」那一页并进了右边那张「这一局」，还没开局时没有「这一局」（那一条不出），开场那一块写着但看不见；
    // 新局页上的玩法自己带一句说明。字照旧写好（开了局、打开那张笺时是对话的地方）
    await openPage(page, "talk");
    expect(await page.evaluate(() => { const d = document as never as { getElementById(i: string): { hidden: boolean; dataset: Record<string, string> } }; return { intro: !d.getElementById("intro").hidden, chat: d.getElementById("chat").hidden, page: d.getElementById("card").dataset.page }; })).toEqual({ intro: true, chat: true, page: "new" });
    expect(await page.textContent("#intro-say")).toBe("来一盘？想怎么下，在左边挑。");
    expect(await page.textContent("#intro-modes")).toContain("对弈");
    expect(await page.textContent("#intro-modes")).toContain("残局");
    // 开了一局：上沿的按钮回来，开场那一块收起（先 Esc 收起那一页）
    await page.keyboard.press("Escape");
    await playGomoku(page);
    expect(await page.isVisible("#act2")).toBe(true);
    expect(await page.isVisible("#intro")).toBe(false);
    await page.close();
  }, 20_000);

  // 开局先用官话「开阵」「请」，再接她的开局话（官话先写出来，仍用动画显示她在思考）
  it("开局：小窗先写官话、后面三个点跳着；她那一句到了接在官话后面，书法只写官话", async () => {
    const page = await open({ collapsed: false, tab: "game" }, { size: { width: 1200, height: 780 } });
    await playGomoku(page);
    const latest = () =>
      page.evaluate(() => {
        const d = document as unknown as { querySelector(s: string): { textContent: string; className: string; querySelector(s: string): unknown } | null };
        const e = d.querySelector("#feed .e.her.latest");
        return e ? { text: e.textContent.replace(/\s+/g, ""), cls: e.className, dots: !!e.querySelector(".think.dots i"), head: (e.querySelector(".bh") as { textContent: string } | null)?.textContent ?? null } : null;
      });
    await page.evaluate(() => (window as never as { __deliver(m: Msg): void }).__deliver({ type: "her", id: "o1", kind: "opening", thinking: true, turn: 0, lead: "开阵。" }));
    expect(await latest()).toMatchObject({ text: "开阵。", dots: true });
    await page.evaluate(() => (window as never as { __deliver(m: Msg): void }).__deliver({ type: "her", id: "o1", kind: "opening", delta: "哼，", turn: 0 }));
    expect(await latest()).toMatchObject({ text: "开阵。哼，", dots: false });
    await page.evaluate(() => (window as never as { __deliver(m: Msg): void }).__deliver({ type: "her", id: "o1", kind: "opening", text: "哼，这盘我不会让你。", via: "model", done: true, turn: 0, lead: "开阵。" }));
    const done = await latest();
    expect(done).toMatchObject({ text: "开阵。哼，这盘我不会让你。", dots: false, head: "开阵。" });
    expect(done!.cls).toContain("brush-head");
    await page.close();
  }, 20_000);

  it("侧边栏放不下：能滚的那块底下渐隐、浮一个「往下还有」，点了往下翻；翻到底就没了", async () => {
    const page = await open({ tab: "settings" }, { size: { width: 1200, height: 520 } });
    const st = () =>
      page.evaluate(() => {
        const d = document as unknown as { getElementById(i: string): { hidden: boolean; hasAttribute(a: string): boolean; scrollTop: number; scrollHeight: number; clientHeight: number } };
        const el = d.getElementById("p-settings");
        // 滚到底「往下还有」不再收起（hidden），只淡掉（data-off）——收起会连带版面跳一下
        const btn = d.getElementById("side-more");
        return { more: !btn.hidden && !btn.hasAttribute("data-off"), fade: el.hasAttribute("data-more-below"), top: el.scrollTop, max: el.scrollHeight - el.clientHeight };
      });
    const a = await st();
    expect(a.max).toBeGreaterThan(0);
    expect(a.more).toBe(true);
    expect(a.fade).toBe(true);
    await page.click("#side-more");
    // 平滑滚动要动画帧：直接滚到底再看
    await page.evaluate(() => {
      const el = (document as unknown as { getElementById(i: string): { scrollTop: number; scrollHeight: number; dispatchEvent(e: unknown): void } }).getElementById("p-settings");
      el.scrollTop = el.scrollHeight;
      el.dispatchEvent(new (window as unknown as { Event: new (t: string) => unknown }).Event("scroll"));
    });
    const b = await st();
    expect(b.more).toBe(false);
    expect(b.fade).toBe(false);
    await page.close();
  }, 20_000);

  it("窄窗口：玩法难度写在第二行状态后面，上沿那一格只写「玩法」", async () => {
    const page = await open({}, { narrow: true });
    await playGomoku(page);
    expect(await page.textContent("#nstatus")).toBe("轮到你 · 棋逢对手"); // 上沿只写轮到谁、不写「对弈 · 」
    expect(await page.textContent("#modeline")).toBe("玩法");
    await page.close();
  }, 20_000);

  it("游历「放弃这一关」：弹同一张小笺，「接着走」不放弃，「放弃」才发 journey-quit", async () => {
    const page = await open({}, { size: { width: 1200, height: 780 } });
    await page.evaluate(() => {
      const w = window as never as { __deliver(m: Msg): void };
      w.__deliver({ type: "journey", game: "gomoku", view: { open: true } });
    });
    await page.click('#menu [data-mm="journey"]');
    await page.click("#sheet-go");
    // 没有这一趟的数据时（假宿主）只验小笺接得上：页面那一层给了 confirm
    const has = await page.evaluate(() => typeof (window as never as { __boardGamesConfirm?: unknown }).__boardGamesConfirm);
    expect(has).toBe("function");
    await page.evaluate(() => (window as never as { __boardGamesConfirm(o: Msg): void }).__boardGamesConfirm({ say: "放弃这一关？这一趟就结束了。", yes: "放弃", no: "接着走" }));
    expect(await page.textContent("#confirm-say")).toBe("放弃这一关？这一趟就结束了。");
    expect(await page.textContent("#confirm-no")).toBe("接着走");
    await page.keyboard.press("Escape");
    expect(await page.isVisible("#confirm")).toBe(false);
    await page.close();
  }, 20_000);
});
