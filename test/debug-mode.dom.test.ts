// 调试模式在页面这一半（docs/board-games/debug-mode.md「调试模式」）：设置最底下「调试（Debug）」默认收起、默认关；
// 点了发给插件，插件推回 access（src/access.ts 算的，这里用同一个函数生成）和游历的 open；新局笺里出现游历和花样，上沿挂「调试」印；关掉回原样。
// 要无头 Chromium（Playwright）：装了才跑，没装整组跳过。时间一律用 Playwright 的假时钟（install 后 pauseAt），不用真时钟。
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, readWeb, NO_LIGHT, listenSafe } from "./dom-setup.js";
import { openPage, openSavedTab } from "./helpers.js";
import { accessOf, accessView, type DebugPrefs } from "../src/access.js";
import { emptyBond } from "../src/bond.js";
import { emptyJourney, journeyView, kitOf } from "../src/journey.js";

type Msg = Record<string, unknown>;
// page.evaluate 里的函数在页面里跑；这里的 tsconfig 不带 DOM 的类型，只给这两个名字
declare const window: unknown;
declare const document: { getElementById(id: string): { hasAttribute(a: string): boolean; className: string; focus(): void } | null; activeElement: { id: string } | null };
type Page = {
  goto(u: string): Promise<unknown>;
  evaluate<T, A = unknown>(fn: (a: A) => T, arg?: A): Promise<T>;
  waitForFunction(fn: () => unknown): Promise<unknown>;
  click(sel: string): Promise<void>;
  isVisible(sel: string): Promise<boolean>;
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
const PREFS = { ...NO_LIGHT, collapsed: false, tab: "settings", mode: "play", level: "adaptive", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", afterTalk: true, mirror: false, blitz: false, series: false, renju: false };
/** 存档里还是初识、什么都没提过。 */
const BOND = { ...emptyBond(), stage: 0 };
/** 插件会推的那几条（和 src/index.ts 的 sendAccess、journey.send 一样，用同一套函数算）。 */
function fromPlugin(debug: DebugPrefs): Msg[] {
  const a = accessOf(BOND, debug);
  return [
    { type: "access", access: accessView(a, debug) },
    ...(["gomoku", "xiangqi", "go"] as const).map((g) => ({ type: "journey", game: g, view: { ...journeyView(emptyJourney(), a, kitOf(g)), last: null } })),
  ];
}

let server: Server;
let browser: Browser;
/** 页面要过的文件（调试关着时不该要调试窗口、场景库）。 */
const asked: string[] = [];
let base = "";

// 每条要开新页、走几步：默认的 5 秒在机器忙时不够
describe.skipIf(!pw)("调试模式（页面）", { timeout: 30_000 }, () => {
  beforeAll(async () => {
    server = createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://x");
      asked.push(url.pathname);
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

  async function open({ clock = true } = {}) {
    const page = await browser.newPage({ viewport: { width: 1080, height: 720 } });
    await page.emulateMedia({ reducedMotion: "reduce" });
    if (clock) {
      await pauseClock(page, new Date("2026-11-17T12:00:01+08:00"));
    }
    await page.goto(base);
    await page.waitForFunction(() => !!(window as unknown as { __deliver?: unknown }).__deliver);
    await deliver(page, [{ type: "prefs", prefs: { ...PREFS, debug: { on: false, as: null } }, talkLevel: "normal" }, ...fromPlugin({ on: false, as: null })]);
    // 偏好里那一页（设置、棋缘……）在菜单里，点进去
    await openSavedTab(page);
    return page;
  }
  const deliver = (page: Page, ms: Msg[]) =>
    page.evaluate((list) => {
      const w = window as never as { __deliver(m: Msg): void };
      for (const m of list) w.__deliver(m);
    }, ms);
  const sent = (page: Page) => page.evaluate(() => (window as never as { __sent: Msg[] }).__sent);
  const checked = (page: Page) => page.evaluate(() => (document as never as { getElementById(id: string): { checked: boolean } }).getElementById("debug-on").checked);

  // 设置里那一节不再收起（以前 <details> 默认收着、开关看不见），
  // 只有一个开关「调试」；「把棋缘当作」在调试页
  it("默认关（设置里只有一个开关，一直看得见）；新局笺里没有游历、花样，上沿没有「调试」", async () => {
    const page = await open();
    expect(await page.isVisible("#debug-on")).toBe(true);
    expect(await checked(page)).toBe(false);
    expect(await page.isVisible("[data-debugas]")).toBe(false);
    expect(await page.isVisible("#debug-mark")).toBe(false);
    expect(await page.isVisible("#menu [data-mm=journey]")).toBe(false);
    expect(await page.isVisible("#variants")).toBe(false);
    await page.close();
  });

  it("打开：发给插件；插件推回来以后新局笺里出现游历和花样，上沿挂「调试」；「把棋缘当作」发「当作」；关掉回原样", async () => {
    const page = await open();
    await page.click("#debug-set .tog");
    expect((await sent(page)).at(-1)).toEqual({ type: "prefs", prefs: { debug: { on: true, as: null } } });
    await deliver(page, fromPlugin({ on: true, as: null }));
    // 菜单开着（这里是设置那一页）时上沿那枚「调试」不出，
    // 收起菜单回到棋桌才看得见（以前菜单开着也在，压着「棋枰」大字）
    expect(await page.isVisible("#debug-mark")).toBe(false);
    // 收起菜单回到棋桌还没开局时菜单（新局那一页）就是开窗的样子，先摆一盘再点左上「枰」
    await page.evaluate(() => (window as never as { __boardGamesSetup(m: number[], o: Msg): void }).__boardGamesSetup([112], { you: "black" }));
    await page.click("#menubtn");
    expect(await page.isVisible("#menu")).toBe(false);
    expect(await page.isVisible("#debug-mark")).toBe(true);
    expect(await page.textContent("#debug-mark")).toBe("调试");
    // 「把棋缘当作」在调试页（以前在设置那一节里，#debug-as-row）
    expect(await page.isVisible("[data-debugas]")).toBe(false);
    await openPage(page, "debug");
    expect(await page.isVisible("#debug-bond")).toBe(true);
    expect(await page.getAttribute("[data-debugas=real]", "aria-checked")).toBe("true");
    expect(await page.textContent("#debug-note")).toContain("实际是「初识」");
    // 新局笺（菜单里「新局」那一页）：游历、花样都出来了（玩法在菜单顶上那一行挑，新局页上不再重复）
    await openPage(page, "new");
    expect(await page.isVisible("#menu [data-mm=journey]")).toBe(true);
    // 花样在「细则」里（默认收着）
    await page.click("#sheet-more");
    expect(await page.isVisible("#variants")).toBe(true);
    for (const v of ["blitz", "series", "renju", "mirror"]) expect(await page.isVisible(`#v-${v}`)).toBe(true);
    // 当作老对手（在调试页）
    await openPage(page, "debug");
    await page.click("[data-debugas='3']");
    expect((await sent(page)).at(-1)).toEqual({ type: "prefs", prefs: { debug: { on: true, as: 3 } } });
    await deliver(page, fromPlugin({ on: true, as: 3 }));
    expect(await page.getAttribute("[data-debugas='3']", "aria-checked")).toBe("true");
    // 平时的「存设置」不带调试那一项（别拿旧值盖掉插件的）
    await openPage(page, "settings");
    await page.click("[data-aftertalk='off']");
    const last = (await sent(page)).at(-1) as { type: string; prefs: Record<string, unknown> };
    expect(last.type).toBe("prefs");
    expect(last.prefs).not.toHaveProperty("debug");
    // 关掉
    await page.click("#debug-set .tog");
    expect((await sent(page)).at(-1)).toEqual({ type: "prefs", prefs: { debug: { on: false, as: null } } });
    await deliver(page, fromPlugin({ on: false, as: null }));
    expect(await page.isVisible("#debug-mark")).toBe(false);
    await openPage(page, "new");
    expect(await page.isVisible("#menu [data-mm=journey]")).toBe(false);
    expect(await page.isVisible("#variants")).toBe(false);
    await page.close();
  });

  it("上沿的「调试」点了去设置最底下那一节", async () => {
    const page = await open();
    await deliver(page, [{ type: "prefs", prefs: { ...PREFS, tab: "game", debug: { on: true, as: null } }, talkLevel: "normal" }, ...fromPlugin({ on: true, as: null })]);
    // 菜单开着时那枚「调试」不出（open 点进了设置那一页）：摆一盘、点左上「枰」回到棋桌
    await page.evaluate(() => (window as never as { __boardGamesSetup(m: number[], o: Msg): void }).__boardGamesSetup([112], { you: "black" }));
    await page.click("#menubtn");
    await page.click("#debug-mark");
    expect(await page.isVisible("#p-settings")).toBe(true);
    expect(await page.isVisible("#debug-on")).toBe(true);
    expect(await checked(page)).toBe(true);
    await page.close();
  });

  // 调试页（web/debug-panel.js、web/debug-scenes.js）——
  type W = {
    __boardGames(): { kind: string; xiangqi: { moves: number; fen: string } | null; moves: number; go: { cells: number[] } | null };
    __boardGamesDebugPanel(): { longs(): { ms: number }[] } | null;
    __boardGamesLighting: { forced(): unknown };
    __boardGamesMusic: { forced(): string | null };
  };
  type Doc = { getElementById(id: string): { childElementCount: number; textContent: string } | null };
  const loaded = () => asked.map((p) => p.split("/").pop());
  const st = (page: Page) => page.evaluate(() => (window as never as W).__boardGames());
  const debugOn = async (page: Page) => {
    await deliver(page, [{ type: "prefs", prefs: { ...PREFS, debug: { on: true, as: null } }, talkLevel: "normal" }, ...fromPlugin({ on: true, as: null })]);
    await page.waitForFunction(() => !!(window as never as W).__boardGamesDebugPanel());
    // 调试那一页在菜单里
    await openPage(page, "debug");
  };

  it("调试页：关着时侧边栏没有这一页、场景库和调试页的文件都没加载；打开才有「调试」页和四块；光的临时指定不发 prefs；关掉拆干净、光回到实际、回到设置", async () => {
    asked.length = 0;
    const page = await open();
    expect(await page.isVisible('#menu [data-go="debug"]')).toBe(false); // 页签换成菜单里那一项
    expect(await page.evaluate(() => (document as never as Doc).getElementById("debug-tools")!.childElementCount)).toBe(0);
    expect(await page.evaluate(() => (window as never as W).__boardGamesDebugPanel())).toBeNull();
    const files = loaded();
    expect(files).not.toContain("debug-panel.js");
    expect(files).not.toContain("debug-scenes.js");
    // 设置里打开：「调试」那一组多一句、菜单多一页（这一条还测光的临时指定：光影开着，盖过 NO_LIGHT）
    await deliver(page, [{ type: "prefs", prefs: { ...PREFS, lighting: "live", debug: { on: true, as: null } }, talkLevel: "normal" }, ...fromPlugin({ on: true, as: null })]);
    await page.waitForFunction(() => !!(window as never as W).__boardGamesDebugPanel());
    expect(await page.isVisible('#menu [data-go="debug"]')).toBe(true);
    expect(await page.textContent('#menu [data-go="debug"] span')).toBe("调试");
    // 进调试页：设置里没有「去调试页」那一句了，入口只是菜单里那一项
    await openPage(page, "debug");
    expect(await page.isVisible("#p-debug")).toBe(true);
    expect(await page.isVisible("#p-settings")).toBe(false);
    expect(await page.getAttribute('#menu [data-go="debug"]', "aria-current")).toBe("page");
    for (const id of ["dbg-scenes", "dbg-light", "dbg-replay", "dbg-stats"]) expect(await page.isVisible(`#${id}`), id).toBe(true);
    expect(loaded()).toContain("debug-scenes.js");
    const before = (await sent(page)).length;
    await page.click("#dbg-light [data-phase='1']");
    await page.click("#dbg-light [data-weather='snow']");
    expect(await page.evaluate(() => (window as never as W).__boardGamesLighting.forced())).toEqual({ phase: 1, weather: "snow" });
    expect(await page.getAttribute("#dbg-light [data-weather='snow']", "aria-checked")).toBe("true");
    expect(await page.textContent("#dbg-light-note")).toContain("夜里 · 雪（临时指定");
    expect((await sent(page)).slice(before).filter((m) => m.type === "prefs")).toEqual([]);
    await page.click("#dbg-light [data-act='real']");
    expect(await page.evaluate(() => (window as never as W).__boardGamesLighting.forced())).toBeNull();
    await page.click("#dbg-light [data-phase='0.5']");
    // 曲：临时指定一组，关掉调试时回到跟着时辰
    await page.click("#dbg-replay [data-bgm='night']");
    expect(await page.evaluate(() => (window as never as W).__boardGamesMusic.forced())).toBe("night");
    expect(await page.textContent("#dbg-num-light")).toMatch(/^光照：算了 \d+ 次/);
    expect(await page.textContent("#dbg-num-raf")).toMatch(/^效果层：rAF (在转|停着)/);
    expect(await page.textContent("#dbg-num-frame")).toContain("最长一帧");
    await deliver(page, fromPlugin({ on: false, as: null }));
    expect(await page.evaluate(() => (window as never as W).__boardGamesDebugPanel())).toBeNull();
    // 停在调试页时关掉：页签没了，回到设置
    expect(await page.isVisible('#menu [data-go="debug"]')).toBe(false); // 页签换成菜单里那一项
    expect(await page.isVisible("#p-debug")).toBe(false);
    expect(await page.isVisible("#p-settings")).toBe(true);
    expect(await page.evaluate(() => (window as never as W).__boardGamesLighting.forced())).toBeNull();
    expect(await page.evaluate(() => (window as never as W).__boardGamesMusic.forced())).toBeNull();
    expect(await page.evaluate(() => (document as never as Doc).getElementById("debug-tools")!.childElementCount)).toBe(0);
    expect(await page.evaluate(() => !!(document as never as Doc).getElementById("dbg-say"))).toBe(false);
    await page.close();
  });

  it("跳到场景：摆好、她不动、留一行字；「她走」她将你；五子棋、围棋也摆得上", async () => {
    const page = await open();
    await debugOn(page);
    await page.click("#dbg-scenes [data-scene='xq-check-pao']");
    await page.clock.runFor(1500);
    let s = await st(page);
    expect(s.kind).toBe("xiangqi");
    expect(s.xiangqi!.moves).toBe(4);
    expect(await page.isVisible("#dbg-say")).toBe(true);
    expect(await page.textContent("#dbg-say span")).toBe("你走 炮八平五 看炮将军。");
    // 她将你：先替你走一步，轮到她；点「她走」
    await openPage(page, "debug"); // 摆好一个场景就回棋桌，再摆要回调试页
    await page.click("#dbg-scenes [data-scene='xq-her-check']");
    await page.clock.runFor(1500);
    expect((await st(page)).xiangqi!.moves).toBe(3);
    expect(await page.isVisible("#dbg-say button:text('她走')")).toBe(true);
    await page.click("#dbg-say button:text('她走')");
    await page.clock.runFor(1500);
    s = await st(page);
    expect(s.xiangqi!.moves).toBe(4);
    // 她的炮到了中路（第 5 行 e 列）
    expect(s.xiangqi!.fen.split(" ")[0].split("/")[4]).toBe("4c4");
    // 五子棋（从象棋跳过来）、围棋
    await openPage(page, "debug"); // 摆好一个场景就回棋桌，再摆要回调试页
    await page.click("#dbg-scenes [data-scene='gomoku-five']");
    await page.clock.runFor(1500);
    s = await st(page);
    expect(s.kind).toBe("gomoku");
    expect(s.moves).toBe(8);
    expect(await page.textContent("#dbg-say span")).toContain("K8");
    await openPage(page, "debug"); // 摆好一个场景就回棋桌，再摆要回调试页
    await page.click("#dbg-scenes [data-scene='go-capture']");
    await page.clock.runFor(1500);
    s = await st(page);
    expect(s.kind).toBe("go");
    expect(s.go!.cells.filter((c) => c !== 0).length).toBe(6);
    await page.close();
  });

  it("播一遍：摆好、过一会儿照真的走那一步（终局走真的结束）；声音关着时说一句；「曲」临时指定一组、不存设置", async () => {
    const page = await open();
    await debugOn(page);
    expect(await page.textContent("#dbg-replay-note")).toContain("声音关着");
    // 曲：五个按钮，默认「跟着时辰」亮着；指定一组不发 prefs；「跟着时辰」回去
    expect(await page.evaluate(() => (document as never as { querySelectorAll(s: string): { length: number } }).querySelectorAll("#dbg-replay [data-bgm]").length)).toBe(5);
    expect(await page.getAttribute("#dbg-replay [data-bgm='real']", "aria-pressed")).toBe("true");
    expect(await page.textContent("#dbg-music-note")).toContain("「曲」关着");
    const n0 = (await sent(page)).length;
    await page.click("#dbg-replay [data-bgm='xq-night']");
    expect(await page.evaluate(() => (window as never as W).__boardGamesMusic.forced())).toBe("xq-night");
    expect(await page.getAttribute("#dbg-replay [data-bgm='xq-night']", "aria-pressed")).toBe("true");
    expect(await page.getAttribute("#dbg-replay [data-bgm='real']", "aria-pressed")).toBe("false");
    await page.click("#dbg-replay [data-bgm='real']");
    expect(await page.evaluate(() => (window as never as W).__boardGamesMusic.forced())).toBeNull();
    expect((await sent(page)).slice(n0).filter((m) => m.type === "prefs")).toEqual([]);
    // 定品：升品、降品交给插件（现在这种棋的），不动棋盘
    expect(await page.textContent("#dbg-pin-note")).toContain("不改存档");
    await page.click("#dbg-replay [data-pin='up']");
    await page.click("#dbg-replay [data-pin='down']");
    expect((await sent(page)).filter((m) => m.type === "debug-pin")).toEqual([
      { type: "debug-pin", dir: "up", game: "gomoku" },
      { type: "debug-pin", dir: "down", game: "gomoku" },
    ]);
    await page.click("#dbg-replay [data-replay='xq-check-che']");
    await page.clock.runFor(1500);
    const s = await st(page);
    expect(s.kind).toBe("xiangqi");
    expect(s.xiangqi!.moves).toBe(13);
    await openPage(page, "debug"); // 摆好就回棋桌，再播要回调试页
    await page.click("#dbg-replay [data-replay='xq-win']");
    await page.clock.runFor(1500);
    // 终局照真的结束（页面上分出胜负），
    // 但播一遍那一盘不发 game-end 给插件（以前断言发了）——插件收不到就不评、不记对局、不报事迹、不动棋缘
    expect(await page.evaluate(() => (window as never as { __boardGames(): { xiangqi: { over: boolean } } }).__boardGames().xiangqi.over)).toBe(true);
    expect((await sent(page)).filter((m) => m.type === "game-end")).toEqual([]);
    await page.close();
  });

  // 播一遍只看动画——摆局面、走那一步、终局都不发对局消息（game-start、move、ply、confirm、game-end……），
  // 插件那边就不会叫她说话（talk）、Cirra 不会「在想」、不记对局、不报事迹；跳到场景、你自己再开一局照常发
  it("播一遍不让她说话、不记对局：五子棋连五、指点被拦、象棋将军、终局都不发对局消息；之后跳到场景照常发", async () => {
    const page = await open();
    await debugOn(page);
    const GAME = ["game-start", "move", "xq-move", "go-move", "ply", "xq-ply", "go-ply", "confirm", "xq-confirm", "go-confirm", "game-end", "snap", "ask", "draw", "xq-draw", "go-score"];
    for (const name of ["gomoku-five", "gomoku-block", "xq-check-che", "xq-win", "go-capture"]) {
      await openPage(page, "debug");
      const n0 = (await sent(page)).length;
      await page.click(`#dbg-replay [data-replay='${name}']`);
      await page.clock.runFor(3000);
      const types = (await sent(page)).slice(n0).map((m) => String(m.type));
      expect(types.filter((t) => GAME.includes(t)), name).toEqual([]);
    }
    // 对照：跳到场景（你要接着下的）照常发 game-start
    await openPage(page, "debug");
    const n1 = (await sent(page)).length;
    await page.click("#dbg-scenes [data-scene='gomoku-five']");
    await page.clock.runFor(500);
    expect((await sent(page)).slice(n1).map((m) => m.type)).toContain("game-start");
    await page.close();
  }, 60_000);

  // 下到一半时播一遍，播完原来那一局原样摆回去接着下；
  // 播的时候、摆回去时都不发会让她说话或记对局的消息（没有 game-end，插件就不写对局记录、不报事迹）
  // （docs/standalone.md §11、§15）：没有模型时棋缘藏起来——和调试走的是同一个 access，所以放在这里
  it("没有模型（access.hidden）：菜单不出「棋缘」，游历、花样一开始就有；棋谱本挂在「棋录」下，点一页看、回「棋录」", async () => {
    const page = await open();
    const a = accessOf({ ...emptyBond(), stage: 3 }, { on: false, as: null }, { noModel: true });
    await deliver(page, [
      { type: "access", access: accessView(a) },
      ...(["gomoku", "xiangqi", "go"] as const).map((g) => ({ type: "journey", game: g, view: { ...journeyView(emptyJourney(), a, kitOf(g)), last: null } })),
      { type: "album", list: [{ id: "p1", game: "gomoku", date: "11-20", result: "你赢了", why: "第一次赢" }], counts: { gomoku: 1 }, offer: null },
    ]);
    await openPage(page, "new");
    expect(await page.isVisible('#menu [data-go="bond"]')).toBe(false);
    expect(await page.isVisible("#menu [data-mm=journey]")).toBe(true);
    await page.click("#sheet-more");
    expect(await page.isVisible("#variants")).toBe(true);
    // 棋录：往局下面是棋谱本
    await openPage(page, "old");
    expect(await page.isVisible("#olds-album")).toBe(true);
    expect(await page.textContent("#olds-album")).toContain("棋谱本");
    await page.click("#olds-album .memo-t");
    expect((await sent(page)).some((m) => m.type === "album-page" && m.id === "p1")).toBe(true);
    await deliver(page, [{ type: "album-page", page: { id: "p1", head: "五子棋", date: "11-20", result: "你赢了", moves: 31, unit: "手", reasons: ["第一次赢"], stage: "老对手", inscription: { text: "一子定乾坤", by: "tpl", at: 0 }, record: { meta: {} } } }]);
    expect(await page.textContent("#bond .alb-back")).toBe("‹ 回到棋录");
    expect(await page.textContent("#bond")).not.toContain("让她写一句");
    expect(await page.textContent("#bond figcaption")).toBe("题记");
    expect(await page.textContent("#bond")).not.toContain("你们是");
    expect(await page.textContent("#menuback-name")).not.toBe("棋缘");
    await page.click("#bond .alb-back");
    expect(await page.isVisible("#olds-album")).toBe(true);
    // 导出整本（docs/standalone.md §18）：单独运行时插件交给浏览器下载，这一行照 how 写；在「棋录」这一页也要更新
    await page.click("#olds-album button.link");
    expect((await sent(page)).some((m) => m.type === "album-export" && m.id === null)).toBe(true);
    expect(await page.textContent("#olds-album")).toContain("在存……");
    await deliver(page, [{ type: "album-exported", id: null, files: ["album-20261127.md"], how: "download" }]);
    await page.clock.runFor(100);
    expect(await page.textContent("#olds-album")).toContain("存好了：浏览器下载的 album-20261127.md（Markdown）。");
    await page.close();
  });

  it("下到一半播一遍：播完原来那一局原样回来（局面、手数不变），不发对局消息、不写对局", async () => {
    const page = await open();
    await debugOn(page);
    // 五子棋下到第 4 手、轮到你（她不会在摆回去以后接着下）
    await page.evaluate(() => (window as never as { __boardGamesSetup(m: number[], o: Msg): void; __boardGamesHush(): void }).__boardGamesSetup([112, 97, 128, 96], { you: "black" }));
    await page.evaluate(() => (window as never as { __boardGamesHush(): void }).__boardGamesHush());
    await page.clock.runFor(300);
    const look = () =>
      page.evaluate(() => {
        const g = (window as never as { __boardGames(): { kind: string; moves: number; cells: number[]; over: boolean } }).__boardGames();
        return { kind: g.kind, moves: g.moves, cells: g.cells.join(""), over: g.over };
      });
    const before = await look();
    const FORBID = ["game-start", "move", "xq-move", "go-move", "ply", "xq-ply", "go-ply", "confirm", "xq-confirm", "go-confirm", "game-end", "ask", "draw", "xq-draw", "go-score", "undo"];
    for (const name of ["gomoku-five", "xq-win", "go-capture"]) {
      await openPage(page, "debug");
      const n0 = (await sent(page)).length;
      await page.click(`#dbg-replay [data-replay='${name}']`);
      await page.clock.runFor(1200);
      // 播的时候棋盘上是那个场景（象棋、围棋的场景换了棋种）
      expect(await look(), name).not.toEqual(before);
      for (let k = 0; k < 120; k++) {
        await page.clock.runFor(100);
        if (JSON.stringify(await look()) === JSON.stringify(before)) break;
      }
      expect(await look(), name).toEqual(before);
      const types = (await sent(page)).slice(n0).map((m) => String(m.type));
      expect(types.filter((t) => FORBID.includes(t)), name).toEqual([]);
    }
    // 摆回去以后照常下：你下一手，照常发给插件
    const n1 = (await sent(page)).length;
    await page.evaluate(() => (window as never as { __boardGamesTry(c: number): void }).__boardGamesTry(144));
    await page.clock.runFor(300);
    expect((await sent(page)).slice(n1).map((m) => m.type)).toContain("move");
    await page.close();
  }, 90_000);

  it("看数：卡住一帧，「最近 10 秒最长一帧」量得到（这一条用真时钟）", async () => {
    const page = await open({ clock: false });
    await debugOn(page);
    await page.evaluate(
      () =>
        new Promise<void>((r) =>
          (window as never as { requestAnimationFrame(f: () => void): void }).requestAnimationFrame(() => {
            const t = Date.now();
            while (Date.now() - t < 150);
            r();
          }),
        ),
    );
    await page.waitForFunction(() => ((window as never as W).__boardGamesDebugPanel()?.longs().length ?? 0) > 0);
    const top = Math.max(...(await page.evaluate(() => (window as never as W).__boardGamesDebugPanel()!.longs().map((l) => l.ms))));
    expect(top).toBeGreaterThanOrEqual(140);
    await page.waitForFunction(() => /最长一帧：\d+ ms/.test((document as never as Doc).getElementById("dbg-num-frame")!.textContent));
    await page.close();
  });
});
