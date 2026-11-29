// 启蒙（围棋、象棋）和五子棋残局的「下一步」主按钮（web/next-step.js，docs/primer.md §9.1）：什么时候出现、写什么、在她的话正下方、
// 回车 = 主按钮、多选题没点点时「好了」不能按、棋盘边上那一行能点、按完焦点回棋盘。
// 要无头 Chromium（Playwright）：装了才跑，没装整组跳过。时间一律用 Playwright 的假时钟（install 后 pauseAt），不用真时钟。
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, readWeb, NO_LIGHT, listenSafe } from "./dom-setup.js";
import { openPage } from "./helpers.js";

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
const PREFS = { ...NO_LIGHT, collapsed: false, tab: "primer", mode: "primer", level: "adaptive", adaptOffered: true, adaptSeen: true, game: "go", goSize: 9, talkLevel: "normal" };
const FRESH = (game: string) => ({ type: "primer", game, needAsk: false, view: { asked: "teach", lessons: {}, current: null, suggest: [], doneAt: null, examPassed: false } });
const BANK = JSON.parse(readFileSync(join(web, "puzzles", "gomoku-win.json"), "utf8")) as Msg[];

let server: Server;
let browser: Browser;
let base = "";

type Snap = { mode: string; phase: string | null; index: number | null; lesson: string | null; picked: string[]; records: { done: boolean; own: boolean; errors: number }[]; state?: string };

describe.skipIf(!pw)("启蒙、残局的「下一步」主按钮（页面）", () => {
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

  /** 开一页（假时钟、停着），给偏好和这种棋的启蒙进度。 */
  async function open(game = "go", { narrow = false } = {}) {
    const page = await browser.newPage({ viewport: narrow ? { width: 380, height: 560 } : { width: 1080, height: 720 } });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await pauseClock(page, new Date("2026-11-17T12:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!(window as unknown as { __deliver?: unknown }).__deliver);
    await page.evaluate(
      ([p, d]) => {
        const w = window as never as { __deliver(m: Msg): void };
        w.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" });
        if (d) w.__deliver(d);
      },
      [{ ...PREFS, game, mode: game === "gomoku" ? "puzzle" : "primer" }, game === "gomoku" ? null : FRESH(game)] as const,
    );
    return page;
  }
  const P = (page: Page, fn: string, ...args: unknown[]) =>
    page.evaluate(([f, a]) => {
      const w = window as never as { __boardGamesPrimer: Record<string, (...x: unknown[]) => unknown> & { test(): Record<string, (...x: unknown[]) => unknown> } };
      return f === "open" ? w.__boardGamesPrimer.open(...(a as unknown[])) : w.__boardGamesPrimer.test()[f as string](...(a as unknown[]));
    }, [fn, args] as const);
  const snap = (page: Page) => page.evaluate(() => (window as never as { __boardGamesPrimer: { snapshot(): Snap } }).__boardGamesPrimer.snapshot());
  /** 侧边栏那个主按钮：{ text, disabled }；没有就 null。 */
  const mainBtn = (page: Page) =>
    page.evaluate(() => {
      const b = (document as never as { querySelector(s: string): { textContent: string; disabled: boolean } | null }).querySelector("#p-primer .nextstep .nx-go");
      return b ? { text: b.textContent, disabled: b.disabled } : null;
    });
  const pill = async (page: Page) => ((await page.isVisible("#boardnext")) ? await page.textContent("#boardnext") : null);
  const focusBoard = (page: Page) => page.evaluate(() => document.getElementById("board")!.focus());
  /** 跳到这一课第 n 题（前面的照正解做对、往下）。 */
  const jump = (page: Page, n: number) =>
    page.evaluate((k) => {
      const w = window as never as { __boardGamesPrimer: { snapshot(): Snap; test(): Record<string, () => void> } };
      while ((w.__boardGamesPrimer.snapshot().index ?? 0) < k) {
        const s = w.__boardGamesPrimer.snapshot();
        if (s.phase === "try" || s.phase === "puzzle") w.__boardGamesPrimer.test().solveForTest();
        w.__boardGamesPrimer.test().next();
      }
    }, n);

  it("围棋启蒙：做题时没有主按钮；多选题一个点都没点时「好了」是灰的、回车不交", async () => {
    const page = await open("go");
    await P(page, "open", 1, "go"); // 第二课 · 提，试试看是落子题
    expect(await mainBtn(page)).toBeNull();
    expect(await pill(page)).toBeNull();
    await P(page, "open", 0, "go"); // 第一课 · 气，试试看：点出四口气
    expect(await mainBtn(page)).toEqual({ text: "好了", disabled: true });
    expect(await pill(page)).toBeNull();
    await focusBoard(page);
    await page.keyboard.press("Enter");
    const s = await snap(page);
    expect(s.records[0]).toMatchObject({ done: false, errors: 0 });
    expect(await page.textContent("#p-primer .nx-note")).toBe("点了 0 个点");
    await page.close();
  }, 20_000);

  it("围棋启蒙：点了点「好了」亮、回车交；做对了说明正下方「下一题 →」，棋盘边上「做对了 · 回车 下一题」；回车往下", async () => {
    const page = await open("go");
    await P(page, "open", 0, "go");
    for (const c of ["E6", "D5"]) await P(page, "tap", c);
    expect(await mainBtn(page)).toEqual({ text: "好了", disabled: false });
    expect(await pill(page)).toBe("点了 2 个点 · 回车 好了");
    for (const c of ["F5", "E4"]) await P(page, "tap", c);
    await focusBoard(page);
    await page.keyboard.press("Enter");
    expect((await snap(page)).records[0]).toMatchObject({ done: true, own: true });
    expect(await mainBtn(page)).toEqual({ text: "下一题 →", disabled: false });
    expect(await pill(page)).toBe("做对了 · 回车 下一题");
    // 主按钮紧跟在她的话后面
    const order = await page.evaluate(() => {
      const box = (document as never as { querySelector(s: string): { children: ArrayLike<{ className: string }> } }).querySelector("#primer-page");
      return Array.from(box.children).map((e) => e.className);
    });
    const k = order.findIndex((c) => c.startsWith("pr-say"));
    expect(order[k + 1]).toBe("nextstep");
    // 回车：讲（「做题 →」），再回车：第二题
    await page.keyboard.press("Enter");
    expect((await snap(page)).phase).toBe("talk");
    expect(await mainBtn(page)).toEqual({ text: "做题 →", disabled: false });
    await page.keyboard.press("Enter");
    expect(await snap(page)).toMatchObject({ phase: "puzzle", index: 1 });
    await page.close();
  }, 20_000);

  it("围棋启蒙：收题做完是「学完这一课」，学完了是「下一课 →」，回车开下一课；点棋盘边上那一行也一样", async () => {
    const page = await open("go");
    await P(page, "open", 0, "go");
    await jump(page, 5);
    await P(page, "solveForTest");
    expect(await mainBtn(page)).toEqual({ text: "学完这一课", disabled: false });
    expect(await pill(page)).toBe("做对了 · 回车 学完这一课");
    await page.click("#boardnext");
    expect((await snap(page)).phase).toBe("done");
    expect(await mainBtn(page)).toEqual({ text: "下一课 →", disabled: false });
    expect(await pill(page)).toBe("学完了 · 回车 下一课");
    // 点完焦点回到棋盘，回车接着往下
    expect(await page.evaluate(() => document.activeElement?.id)).toBe("board");
    await page.keyboard.press("Enter");
    expect(await snap(page)).toMatchObject({ lesson: "ti", phase: "try", index: 0 });
    await page.close();
  }, 20_000);

  it("侧边栏的主按钮：点了往下，焦点回棋盘", async () => {
    const page = await open("go");
    await P(page, "open", 0, "go");
    await P(page, "solveForTest");
    // 启蒙那一页在菜单里
    await openPage(page, "primer");
    await page.click("#p-primer .nx-go");
    expect((await snap(page)).phase).toBe("talk");
    expect(await page.evaluate(() => document.activeElement?.id)).toBe("board");
    await page.close();
  }, 20_000);

  it("象棋启蒙：同一个组件——做对了「下一题 →」，回车往下", async () => {
    const page = await open("xiangqi");
    await P(page, "open", 1, "xiangqi"); // 第二课 · 车
    expect(await mainBtn(page)).toBeNull();
    await P(page, "solveForTest");
    expect(await mainBtn(page)).toEqual({ text: "下一题 →", disabled: false });
    expect(await pill(page)).toMatch(/^做(对|完)了 · 回车 下一题$/);
    await focusBoard(page);
    await page.keyboard.press("Enter");
    expect((await snap(page)).phase).toBe("talk");
    await page.close();
  }, 20_000);

  it("五子棋残局：做题时鼠标上拿着一颗子（挂着），点下去落下播着、手数多一颗", async () => {
    const page = await open("gomoku");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.evaluate(() => (window as never as { __boardGamesPrimer: { puzzle(b: string): void } }).__boardGamesPrimer.puzzle("page"));
    const p = BANK.find((x) => x.kind === "vct" && x.n === 3 && x.level === 2) ?? BANK[0];
    await page.evaluate((v) => (window as never as { __deliver(m: Msg): void }).__deliver(v), { type: "puzzle", view: { level: p.level, done: 1, own: 1, total: BANK.length, puzzle: p, brk: false } });
    for (let k = 0; k < 200 && (await snap(page)).state !== "ready"; k++) await page.clock.runFor(20);
    const C15 = "ABCDEFGHIJKLMNO"; // 题库的格名 A–O 不跳 I（solvers/gomoku.js 的 cellOf）
    const at15 = (n: string) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
    const pt = async (i: number) => {
      const r = (await (await (page as any).$("#board"))!.boundingBox())!;
      const [x, y] = await page.evaluate((c: number) => (window as never as { __boardGamesPointOf(c: number): [number, number] }).__boardGamesPointOf(c), i);
      return [r.x + x, r.y + y] as [number, number];
    };
    const fx = () => page.evaluate(() => { const f = (window as never as { __boardGamesFeel: { busy(): boolean; spinning(): boolean } }).__boardGamesFeel; return { busy: f.busy(), spinning: f.spinning() }; });
    await (page as any).mouse.move(...(await pt(at15("A1"))));
    await page.clock.runFor(300);
    expect((await fx()).spinning).toBe(true);
    await (page as any).mouse.click(...(await pt(at15(String(p.first)))));
    await page.clock.runFor(60);
    expect((await fx()).busy).toBe(true);
    await page.close();
  }, 20_000);

  it("五子棋残局：做完了「下一道 →」，回车要下一道", async () => {
    const page = await open("gomoku");
    await page.evaluate(() => (window as never as { __boardGamesPrimer: { puzzle(b: string): void } }).__boardGamesPrimer.puzzle("page"));
    const p = BANK.find((x) => x.kind === "vct" && x.n === 3 && x.level === 2) ?? BANK[0];
    await page.evaluate((v) => (window as never as { __deliver(m: Msg): void }).__deliver(v), { type: "puzzle", view: { level: p.level, done: 1, own: 1, total: BANK.length, puzzle: p, brk: false } });
    // 页面里再证一遍是分片跑的（setTimeout）：假时钟往前走到摆好
    for (let k = 0; k < 200 && (await snap(page)).state !== "ready"; k++) await page.clock.runFor(20);
    expect((await snap(page)).state).toBe("ready");
    expect(await mainBtn(page)).toBeNull();
    await P(page, "solveForTest");
    expect((await snap(page)).state).toBe("done");
    expect(await mainBtn(page)).toEqual({ text: "下一道 →", disabled: false });
    expect(await pill(page)).toBe("做对了 · 回车 下一道");
    await focusBoard(page);
    await page.keyboard.press("Enter");
    expect((await snap(page)).state).toBe("wait");
    await page.close();
  }, 30_000);

  it("窄窗口：侧边栏收在抽屉里，棋盘边上那一行就是入口", async () => {
    const page = await open("go", { narrow: true });
    await P(page, "open", 0, "go");
    await P(page, "solveForTest");
    expect(await pill(page)).toBe("做对了 · 回车 下一题");
    await page.click("#boardnext");
    expect((await snap(page)).phase).toBe("talk");
    await page.close();
  }, 20_000);
});
