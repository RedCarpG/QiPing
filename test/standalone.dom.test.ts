// 单独运行（docs/standalone.md §5.1、§12、§16、§17）：打开 standalone-dist/ 下的网页版（npm run standalone 打的，这里先打一遍），
// 真的后台（standalone/backend.ts，存档在 IndexedDB）下一盘五子棋：开局、她说台词、下两手；重开页面，那一盘还在、存档在。
// 光影关：第一次开页面前往 localStorage 的「日记」里放一份 prefs.json（lighting: "off"），后台开页面时照它补上。
// 要无头 Chromium（Playwright）：装了才跑，没装（比如 CI）整组跳过。时间用 Playwright 的假时钟。
import { execFileSync } from "node:child_process";
import { tmpDir } from "./tmp-dir.js";
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { listenSafe, pauseClock, NO_LIGHT } from "./dom-setup.js";

/* eslint-disable @typescript-eslint/no-explicit-any */
declare const window: any;
declare const document: any;
declare const localStorage: any;
declare const sessionStorage: any;
declare const indexedDB: any;
declare const navigator: any;
declare const NodeFilter: any;
type Page = {
  goto(u: string): Promise<unknown>;
  reload(): Promise<unknown>;
  evaluate<T, A = unknown>(fn: (a: A) => T, arg?: A): Promise<T>;
  waitForFunction(fn: () => unknown, arg?: unknown, o?: unknown): Promise<unknown>;
  addInitScript<A>(fn: (a: A) => void, arg: A): Promise<void>;
  click(sel: string): Promise<void>;
  $(sel: string): Promise<{ boundingBox(): Promise<{ x: number; y: number }> }>;
  mouse: { click(x: number, y: number): Promise<void> };
  clock: { install(o?: unknown): Promise<void>; pauseAt(t: Date): Promise<void>; runFor(ms: number): Promise<void> };
  emulateMedia(o: { reducedMotion: "reduce" | "no-preference" }): Promise<void>;
  waitForEvent(e: string, o?: unknown): Promise<any>;
  close(o?: { runBeforeUnload?: boolean }): Promise<void>;
};
type Context = { newPage(): Promise<Page>; setOffline(b: boolean): Promise<void>; close(): Promise<void> };
type Browser = { newPage(o: unknown): Promise<Page>; newContext(o: unknown): Promise<Context>; close(): Promise<void> };

let pw: { chromium: { launch(): Promise<Browser> } } | null = null;
try {
  pw = createRequire(import.meta.url)("playwright");
} catch {
  pw = null;
}

const root = join(__dirname, "..");
const dist = join(root, "standalone-dist");
const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };
const C15 = "ABCDEFGHIJKLMNO";
const at = (n: string) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("单独运行的网页版（standalone-dist/，存档在 IndexedDB）", () => {
  beforeAll(async () => {
    execFileSync(process.execPath, [join(root, "standalone", "build.mjs")], { cwd: root, stdio: "pipe" });
    server = createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://x");
      const file = normalize(join(dist, url.pathname === "/" ? "index.html" : decodeURIComponent(url.pathname)));
      if (!file.startsWith(dist) || !existsSync(file) || !statSync(file).isFile()) return void res.writeHead(404).end();
      res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(readFileSync(file));
    });
    base = `http://127.0.0.1:${await listenSafe(server)}/`;
    browser = (await launchBrowser(pw!.chromium)).browser;
  }, 60_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  const state = (page: Page) => page.evaluate(() => window.__boardGames());
  /** 后台载好了、页面摆好了（假时钟往前拨着等）。 */
  async function ready(page: Page) {
    for (let k = 0; k < 100 && !(await page.evaluate(() => !!window.__qipingStandalone?.ready && !!window.__boardGames)); k++) await page.clock.runFor(100);
    await page.clock.runFor(500);
  }
  async function tap(page: Page, cell: number) {
    const r = await (await page.$("#board")).boundingBox();
    const [x, y] = await page.evaluate((c: number) => window.__boardGamesPointOf(c), cell);
    await page.mouse.click(r.x + x, r.y + y);
  }
  async function movesReach(page: Page, n: number) {
    for (let k = 0; k < 300 && (await state(page)).moves < n; k++) await page.clock.runFor(100);
    expect((await state(page)).moves).toBe(n);
  }
  /** IndexedDB 里存着的（路径 → 内容）。 */
  const idb = (page: Page) =>
    page.evaluate(
      () =>
        new Promise<Record<string, string>>((res, rej) => {
          const q = indexedDB.open("qiping-standalone", 1);
          q.onsuccess = () => {
            const s = q.result.transaction("files").objectStore("files");
            const ks = s.getAllKeys();
            const vs = s.getAll();
            vs.onsuccess = () => res(Object.fromEntries(ks.result.map((k: string, i: number) => [k, vs.result[i]])));
            vs.onerror = () => rej(vs.error);
          };
          q.onerror = () => rej(q.error);
        }),
    );

  /** 光影关：这个标签页第一次开时往日记里放一份 prefs.json（重开时不再放）。 */
  const seedPrefs = (page: Page) =>
    page.addInitScript((prefs: string) => {
      if (sessionStorage.getItem("seeded")) return;
      sessionStorage.setItem("seeded", "1");
      localStorage.setItem("qiping-standalone-journal", JSON.stringify([{ path: "/board-games/prefs.json", data: prefs }]));
    }, JSON.stringify(NO_LIGHT));
  /** 开局（执黑）、下两手。 */
  async function twoMoves(page: Page) {
    await page.click('#sheet-side [data-side="first"]');
    await page.click("#sheet-go");
    await page.clock.runFor(1500);
    await tap(page, at("H8"));
    await movesReach(page, 2);
    await tap(page, at("I7"));
    await movesReach(page, 4);
    await page.clock.runFor(1000);
  }

  it("界面上不出现「她」：开页面、下两手，字和悬停、读屏的属性里都是「对手」；新局笺上说一声网页版没有模型；设置里没有调试开关；右上有音量按钮", { timeout: 120_000 }, async () => {
    const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
    await page.emulateMedia({ reducedMotion: "reduce" });
    seedPrefs(page);
    await pauseClock(page, new Date("2026-11-26T12:00:00+08:00"));
    await page.goto(base);
    await ready(page);
    const leftover = () =>
      page.evaluate(() => {
        const out: string[] = [];
        const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let n = walk.nextNode(); n; n = walk.nextNode()) if (n.nodeValue?.includes("她")) out.push(n.nodeValue);
        for (const e of document.body.querySelectorAll("*"))
          for (const a of ["title", "aria-label", "aria-description", "placeholder", "alt"]) if (e.getAttribute(a)?.includes("她")) out.push(`${a}=${e.getAttribute(a)}`);
        return out;
      });
    expect(await leftover()).toEqual([]);
    const note = await page.evaluate(() => ({ hidden: document.getElementById("sheet-nomodel")!.hidden, text: document.getElementById("sheet-nomodel")!.textContent }));
    expect(note.hidden).toBe(false);
    expect(note.text).toContain("没有接模型");
    expect(note.text).toContain("对手只说写好的台词");
    await twoMoves(page);
    expect(await leftover()).toEqual([]);
    expect(await page.evaluate(() => document.getElementById("debug-set")!.hidden)).toBe(true);
    // 右上的音量按钮网页版也有，点得开音量板
    const vol = await page.evaluate(() => document.getElementById("vol-btn")!.getBoundingClientRect().width);
    expect(vol).toBeGreaterThanOrEqual(32);
    await page.click("#vol-btn");
    expect(await page.evaluate(() => document.getElementById("vol-panel")!.hidden)).toBe(false);
    await page.close();
  });

  it("开一盘五子棋：她说台词、你下她也下；重开页面那一盘还在，对局记录在 IndexedDB 里", { timeout: 120_000 }, async () => {
    const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
    await page.emulateMedia({ reducedMotion: "reduce" });
    // 只在这个标签页第一次打开时放（重开页面时 localStorage 里那条是关页面时后台自己记的，不能盖掉）
    await page.addInitScript((prefs: string) => {
      if (sessionStorage.getItem("seeded")) return;
      sessionStorage.setItem("seeded", "1");
      localStorage.setItem("qiping-standalone-journal", JSON.stringify([{ path: "/board-games/prefs.json", data: prefs }]));
    }, JSON.stringify(NO_LIGHT));
    await pauseClock(page, new Date("2026-11-26T12:00:00+08:00"));
    await page.goto(base);
    await ready(page);
    // 日记补进来的设置存进了 IndexedDB（光影关着），没有 ⚠
    await page.evaluate(() => window.__qipingStandalone.flush());
    expect(JSON.parse((await idb(page))["/board-games/prefs.json"])).toMatchObject(NO_LIGHT);
    expect(await page.evaluate(() => window.__qipingStandalone.problems())).toEqual({});
    // 第一次开：新局笺，五子棋
    expect((await state(page)).kind).toBe("gomoku");
    // 执子默认随机：选「执黑（先下）」，好让你先下
    await page.click('#sheet-side [data-side="first"]');
    await page.click("#sheet-go");
    await page.clock.runFor(1500);
    // 她开口了：写死的台词（没有模型）
    const said = await page.evaluate(() => document.getElementById("herline-say")?.textContent || document.getElementById("chat")?.textContent || "");
    expect(said.trim().length).toBeGreaterThan(0);
    const s0 = await state(page);
    expect(s0.you).toBe(1);
    await tap(page, at("H8"));
    await movesReach(page, 2);
    await tap(page, at("I7"));
    await movesReach(page, 4);
    const cells = (await state(page)).cells as number[];
    await page.clock.runFor(1000);

    // 重开页面：关页面时正下着的这一盘封起来，再开摆回去
    await page.reload();
    await ready(page);
    await page.clock.runFor(1000);
    const s1 = await state(page);
    expect(s1.kind).toBe("gomoku");
    expect(s1.moves).toBe(4);
    expect(s1.cells).toEqual(cells);
    expect(await page.evaluate(() => window.__qipingStandalone.problems())).toEqual({});
    // 存档在 IndexedDB 里（插件 id、文件名都和 Cirra 里一样）
    await page.evaluate(() => window.__qipingStandalone.flush());
    const keys = Object.keys(await idb(page));
    expect(keys).toEqual(expect.arrayContaining(["/board-games/prefs.json", "/board-games/records/index.json", "/board-games/seals.json"]));
    expect(keys.every((k) => k.startsWith("/board-games/"))).toBe(true);
    // 补过了的日记清掉了
    expect(await page.evaluate(() => localStorage.getItem("qiping-standalone-journal"))).toBeNull();
    await page.close();
  });

  // docs/standalone.md §16
  it("存档导出、导入：导出是浏览器下载一个 .json；导入点两次选文件，重开页面换上，原来的备份进 backups/", { timeout: 120_000 }, async () => {
    const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addInitScript((prefs: string) => {
      if (sessionStorage.getItem("seeded")) return;
      sessionStorage.setItem("seeded", "1");
      localStorage.setItem("qiping-standalone-journal", JSON.stringify([{ path: "/board-games/prefs.json", data: prefs }]));
    }, JSON.stringify({ ...NO_LIGHT, tab: "settings" }));
    await pauseClock(page, new Date("2026-11-26T12:00:00+08:00"));
    await page.goto(base);
    await ready(page);
    await page.evaluate(() => document.querySelector('#menu [data-go="settings"]').click());
    await page.clock.runFor(300);
    const dl = page.waitForEvent("download");
    await page.click("#saves-export");
    // 页面和后台之间的消息排在下一拍（假时钟停着）：拨一下
    await page.clock.runFor(500);
    const got = await dl;
    expect(got.suggestedFilename()).toBe("棋枰存档-2026-11-26.json");
    const pack = JSON.parse(readFileSync(await got.path(), "utf8"));
    expect(pack).toMatchObject({ kind: "qiping-saves", plugin: "board-games" });
    expect(JSON.parse(pack.files["prefs.json"])).toMatchObject({ tab: "settings" });
    expect(await page.evaluate(() => document.getElementById("saves-note").textContent)).toContain("浏览器下载的 棋枰存档-2026-11-26.json");
    // 改一处再导入：声音开着
    pack.files["prefs.json"] = JSON.stringify({ ...JSON.parse(pack.files["prefs.json"]), sound: true });
    const file = join(tmpDir("qiping-sa-"), "棋枰存档.json");
    writeFileSync(file, JSON.stringify(pack));
    await page.click("#saves-import");
    expect(await page.evaluate(() => document.getElementById("saves-import").textContent)).toBe("确定导入存档？");
    const chooser = page.waitForEvent("filechooser");
    await page.click("#saves-import");
    let reloaded = false;
    void page.waitForEvent("load", { timeout: 60_000 }).then(() => (reloaded = true));
    await (await chooser).setFiles(file);
    // 读文件、查包、存回去、重开：拨着假时钟等
    for (let k = 0; k < 300 && !reloaded; k++) await page.clock.runFor(100).catch(() => {});
    expect(reloaded).toBe(true);
    await ready(page);
    await page.clock.runFor(500);
    expect(await page.evaluate(() => document.getElementById("saves-note").textContent)).toContain("换上了导入的存档");
    await page.evaluate(() => window.__qipingStandalone.flush());
    const files = await idb(page);
    expect(JSON.parse(files["/board-games/prefs.json"])).toMatchObject({ sound: true });
    expect(JSON.parse(files[Object.keys(files).find((k) => /backups\/.*\/prefs\.json$/.test(k))!])).not.toMatchObject({ sound: true });
    expect(Object.keys(files).some((k) => /^\/board-games\/backups\/\d{8}-\d{6}\/prefs\.json$/.test(k))).toBe(true);
    expect(files["/board-games/import-pending.json"]).toBeUndefined();
    expect(await page.evaluate(() => window.__qipingStandalone.problems())).toEqual({});
    await page.close();
  });

  // docs/standalone.md §17
  it("PWA：有 manifest、离线缓存装上；断了网重开页面照样能下，那一盘还在", { timeout: 120_000 }, async () => {
    const ctx = await browser.newContext({ viewport: { width: 1000, height: 700 }, reducedMotion: "reduce" });
    const page = await ctx.newPage();
    await seedPrefs(page);
    await pauseClock(page, new Date("2026-11-26T12:00:00+08:00"));
    await page.goto(base);
    await ready(page);
    const m = await page.evaluate(() => fetch(document.querySelector('link[rel="manifest"]').href).then((r: any) => r.json()));
    expect(m).toMatchObject({ name: "棋枰", display: "standalone" });
    // 离线缓存装好、接管了这一页（clients.claim）
    let controlled = false;
    for (let k = 0; k < 100 && !controlled; k++) {
      controlled = await page.evaluate(() => navigator.serviceWorker.ready.then(() => !!navigator.serviceWorker.controller));
      if (!controlled) await page.clock.runFor(100);
    }
    expect(controlled).toBe(true);
    await twoMoves(page);
    const cells = (await state(page)).cells as number[];
    // 断网、重开：页面、后台、字体、题库都从缓存来
    await ctx.setOffline(true);
    await page.reload();
    await ready(page);
    await page.clock.runFor(1000);
    const s = await state(page);
    expect(s.moves).toBe(4);
    expect(s.cells).toEqual(cells);
    expect(await page.evaluate(() => window.__qipingStandalone.problems())).toEqual({});
    await ctx.close();
  });

  it("同一个浏览器开第二个标签页：盖一层纸等着、不载后台；第一页关了它自己接上，读得到第一页下的那一盘", { timeout: 120_000 }, async () => {
    const ctx = await browser.newContext({ viewport: { width: 1000, height: 700 }, reducedMotion: "reduce" });
    const p1 = await ctx.newPage();
    await seedPrefs(p1);
    await pauseClock(p1, new Date("2026-11-26T12:00:00+08:00"));
    await p1.goto(base);
    await ready(p1);
    await twoMoves(p1);
    const cells = (await state(p1)).cells as number[];

    const p2 = await ctx.newPage();
    await pauseClock(p2, new Date("2026-11-26T12:00:00+08:00"));
    await p2.goto(base);
    for (let k = 0; k < 20; k++) await p2.clock.runFor(100);
    expect(await p2.evaluate(() => document.getElementById("standalone-busy")?.textContent)).toContain("已经在另一个标签页里开着");
    expect(await p2.evaluate(() => !!window.__qipingStandalone.ready)).toBe(false);

    await p1.close();
    await ready(p2);
    await p2.clock.runFor(1000);
    expect(await p2.evaluate(() => document.getElementById("standalone-busy"))).toBeNull();
    const s = await state(p2);
    expect(s.kind).toBe("gomoku");
    expect(s.moves).toBe(4);
    expect(s.cells).toEqual(cells);
    await ctx.close();
  });
});
