// 游历地图换成舆图（web/journey/sheet.js + ui.js 的 renderMap）在真页面上走一遍
// 没有方框和层号了，纸上是一张 SVG（远山、路），格子是小印；能去的格是按钮、读屏照旧念「几层 什么（能走）」；
// 方向键挑、回车定照旧；三种棋都画得出来；窄窗口放不下在里面滚、挑着的那格在视野里、格子互相不压。纯算的在 journey-sheet.test.ts。
// 要无头 Chromium（Playwright）：装了才跑，没装（比如 CI）整组跳过。时间用 Playwright 的假时钟。
import { journeySkies, markOf, skyLabel, skyOfRun } from "../web/journey/weather.js";
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as J from "../src/journey.js";
import { nodeById } from "../web/journey/map.js";
import { wagerFor } from "../web/journey/run.js";
import { placeNames } from "../web/poems.js";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, readWeb, NO_LIGHT, listenSafe } from "./dom-setup.js";

type Msg = Record<string, unknown>;
/* eslint-disable @typescript-eslint/no-explicit-any */
declare const window: any;
declare const document: any;
type Page = {
  click(sel: string): Promise<void>;
  goto(u: string): Promise<unknown>;
  evaluate<T, A = unknown>(fn: (a: A) => T, arg?: A): Promise<T>;
  waitForFunction(fn: () => unknown, arg?: unknown, o?: unknown): Promise<unknown>;
  focus(sel: string): Promise<void>;
  keyboard: { press(k: string): Promise<void> };
  clock: { install(o?: unknown): Promise<void>; pauseAt(t: Date): Promise<void>; runFor(ms: number): Promise<void> };
  emulateMedia(o: { reducedMotion: "reduce" | "no-preference" }): Promise<void>;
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
const WIDE = { width: 1200, height: 780 };
const NARROW = { width: 380, height: 620 };
const STAGE = 2;
const KIT = { gomoku: J.GOMOKU_KIT, xiangqi: J.XIANGQI_KIT, go: J.GO_KIT } as const;
type Game = keyof typeof KIT;

/** 这一趟摆到第 3 层：开局、第 2 层各走 next 里第一条，第 3 层那格现在在。 */
function runAt3(game: Game, seed = 11) {
  const d = J.emptyJourney();
  d.stats = { ...d.stats, walked: 2, cleared: 1 };
  (J.handle(d, { type: "journey-start", serious: 0, game }, { at: 0, stage: STAGE, seed: () => seed }), J.handle(d, { type: "journey-pick", id: null, drop: null, game }, { at: 0, stage: STAGE, seed: () => seed }));
  const run = d.active!;
  const path: string[] = [];
  let at = run.map.layers[0][0];
  path.push(at.id);
  for (let l = 1; l < 3; l++) {
    at = nodeById(run.map, at.next[0])!;
    path.push(at.id);
  }
  d.active = { ...run, at: at.id, path, phase: "map", offer: null, level: null, passed: path.map((id) => ({ node: id, type: nodeById(run.map, id)!.type, ms: 150_000, attempt: 1 })), playMs: path.length * 150_000 } as typeof run;
  return d;
}

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("游历地图：舆图（页面）", () => {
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
    browser = (await launchBrowser(pw!.chromium, { lit: false })).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  const deliver = (page: Page, ms: Msg[]) => page.evaluate((list) => list.forEach((m: Msg) => window.__deliver(m)), ms);
  // hush：拨钟前让她停下（不想、不分析）。象棋那边分析在假时钟下一段段切着算，拨 300 ms 要真算约 7 秒；
  // 只量版式的窄窗口那条用它，下面三种棋那条不用（它守着「时钟停着时切片照样让出来、页面不卡死」）
  async function openMap(game: Game, size = WIDE, seed = 11, { hush = false } = {}) {
    const d = runAt3(game, seed);
    const page = await browser.newPage({ viewport: size });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await pauseClock(page, new Date("2026-11-24T12:00:01"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    const prefs = { ...NO_LIGHT, collapsed: false, tab: "primer", mode: "journey", level: "adaptive", adaptOffered: true, adaptSeen: true, game, talkLevel: "normal", primerSeen: { xiangqi: true, go: true } };
    await deliver(page, [{ type: "prefs", prefs, talkLevel: "normal" }]);
    await deliver(page, [{ type: "journey", game, view: { ...J.journeyView(d, STAGE, KIT[game]), last: null } }]);
    await page.evaluate((g) => window.__boardGamesPrimer.journey(g), game);
    // 不等 document.fonts.ready：象棋那边时钟停着时它不回来；量的都是印的框（rem 定死的），和字形无关
    if (hush) await page.evaluate(() => window.__boardGamesHush());
    await page.clock.runFor(300);
    return { page, run: d.active! };
  }

  // 象棋 也在这里走：以前切片只按 performance.now() 判，假时钟停着时一直转、页面卡死（web/think.js 的 sliceBudget、xiangqi-engine.js 的 SLICE_STEPS）
  for (const game of ["gomoku", "xiangqi", "go"] as const)
    it(`${game}：没有方框和层号；纸上远山和路；格子是小印，能去的是按钮，读屏照旧`, async () => {
      const { page, run } = await openMap(game);
      const can = nodeById(run.map, run.at!)!.next;
      const skies = journeySkies(run.seed, game);
      const places = placeNames(run.seed, game, skies);
      const got = await page.evaluate(() => {
        const box = document.getElementById("primer-list");
        const map = box.querySelector(".jr-map");
        return {
          old: box.querySelectorAll(".jr-row, .jr-l, .jr-lines, .jr-to").length,
          svg: !!map.querySelector("svg.jr-sheet[aria-hidden='true']"),
          walked: map.querySelectorAll(".jr-road.walked path").length,
          open: map.querySelectorAll(".jr-road.open path").length,
          nodes: [...map.querySelectorAll(".jr-node")].map((n: any) => ({ id: n.dataset.id, btn: n.tagName === "BUTTON", label: n.getAttribute("aria-label"), seal: n.querySelector(".jr-seal")?.textContent, cap: n.querySelector(".jr-cap")?.textContent, title: n.title })),
          walker: map.querySelectorAll(".jr-walker[aria-hidden='true']").length,
          marks: [...map.querySelectorAll(".jr-sky[aria-hidden='true']")].map((m: any) => [Number(m.dataset.layer), m.dataset.mark, !!m.querySelector("svg")]),
          places: [...map.querySelectorAll(".jr-place")].map((m: any) => m.textContent),
          legend: !!box.querySelector(".jr-legend"),
          chips: [...box.querySelectorAll(".jr-chip")].map((c: any) => ({ k: c.querySelector("small")?.textContent, v: c.querySelector("b")?.textContent, tip: c.title })),
          mapLabel: map.getAttribute("aria-label"),
          fits: box.scrollHeight <= box.clientHeight + 1,
        };
      });
      expect(got.old).toBe(0);
      expect(got.svg).toBe(true);
      expect(got.walked).toBe(run.path.length - 1);
      expect(got.open).toBe(can.length);
      expect(got.nodes).toHaveLength(run.map.layers.flat().length);
      expect(got.nodes.filter((n) => n.btn).map((n) => n.id).sort()).toEqual([...can].sort());
      for (const n of got.nodes.filter((x) => x.btn)) {
        expect(n.label).toMatch(/^4 层「[^」]+」 .+（能走）/);
        expect(n.title).toContain("能去");
      }
      const here = got.nodes.find((n) => n.id === run.at)!;
      expect(here.label).toMatch(/^3 层「[^」]+」 .+（现在在这），(白天|黄昏|夜里) · .+，往上到 /);
      expect([...here.seal!]).toHaveLength(1);
      const boss = got.nodes.find((n) => n.id === run.map.layers[5][0].id)!;
      const bossName = KIT[game].bosses.find((b: { id: string }) => b.id === run.boss.id)?.name ?? "";
      expect(boss.seal).toBe(bossName);
      expect(boss.label).toBe(`6 层「${places[5].place}」 关主「${bossName}」，${skyLabel(skies[5])}`);
      expect(got.nodes.find((n) => n.id === "0-0")!.cap).toBe("开局");
      expect(got.walker).toBe(1);
      // 每层左边一个天气记号，和这一趟的种子算的一样
      expect(got.marks).toEqual(skies.map((x, l) => [l, markOf(x), true]));
      // 每层记号底下的地名（gufeng-refs.md §9.3），和这一趟的种子算的一样
      expect(got.places).toEqual(places.map((x) => x.place));
      // 图例不要了；顶上收成一排小签，第一枚是关主、鼠标移上去是那一句说明；
      // 「挑一格往上走（方向键挑、回车定）」那一行挪进读屏的 aria-label
      expect(got.legend).toBe(false);
      expect(got.chips[0]).toMatchObject({ k: "关主", v: `「${bossName}」` });
      expect(got.chips[0].tip.length).toBeGreaterThan(0);
      if (can.length) expect(got.mapLabel).toContain("方向键挑、回车定");
      // 点一下签：下面露一行细说明；再点收起
      await page.click(".jr-chip");
      expect(await page.evaluate(() => { const m = document.querySelector(".jr-chip-more"); return m.hidden ? null : m.textContent; })).toBe(got.chips[0].tip);
      await page.click(".jr-chip");
      expect(await page.evaluate(() => document.querySelector(".jr-chip-more").hidden)).toBe(true);
      // 上沿不写「过了几关 · 几分钟」，只写干粮
      expect(await page.evaluate(() => document.getElementById("modeline").textContent)).toMatch(/^(干粮 \d+ 份|还能再来 \d+ 次)$/);
      // 1200 × 780 整张图在棋盘那一块里放得下
      expect(got.fits).toBe(true);
      await page.close();
    }, 30_000);

  it("游历的天气：在地图上光照层拿到这一层的天，开菜单回到实际的、关了又回来", async () => {
    const { page, run } = await openMap("gomoku");
    const want = skyOfRun(run)!;
    const weather = (k: string) => (k === "fog" || k === "cloudy" ? "cloudy" : k === "drizzle" || k === "rain" ? "rain" : k);
    const js = () => page.evaluate(() => window.__boardGamesLighting.journeySky());
    expect(await js()).toEqual({ phase: want.phase, weather: weather(want.kind) });
    await page.keyboard.press("Escape");
    await page.clock.runFor(50);
    expect(await js()).toBeNull();
    await page.keyboard.press("Escape");
    await page.clock.runFor(50);
    expect(await js()).toEqual({ phase: want.phase, weather: weather(want.kind) });
    await page.close();
  }, 30_000);

  it("方向键挑、回车定：挑着的那格换过去，回车发 journey-choose", async () => {
    // 第 3 层那格往上能去两格以上才测得到换；换过去的那格不问赌注（问赌注的格回车先开赌注那一页，不直接发）：找一个这样的种子
    let seed = 1;
    while (seed < 500) {
      const r = runAt3("gomoku", seed).active!;
      const next = nodeById(r.map, r.at!)!.next;
      if (next.length >= 2 && !wagerFor(r, next[1])) break;
      seed++;
    }
    const picked = await openMap("gomoku", WIDE, seed);
    const { page, run } = picked;
    const can = nodeById(run.map, run.at!)!.next;
    expect(can.length).toBeGreaterThanOrEqual(2);
    await page.focus("#primer-list button.jr-node");
    const sel = () => page.evaluate(() => document.querySelector("#primer-list button.jr-node.sel")?.dataset.id ?? null);
    expect(await sel()).toBe(can[0]);
    await page.keyboard.press("ArrowRight");
    expect(await sel()).toBe(can[1]);
    // 挑着的那格印外一圈朱
    expect(await page.evaluate(() => window.getComputedStyle(document.querySelector("#primer-list button.jr-node.sel .jr-seal")).outlineStyle)).toBe("solid");
    await page.keyboard.press("Enter");
    const sent = await page.evaluate(() => window.__sent.filter((m: any) => m.type === "journey-choose"));
    expect(sent.at(-1)).toMatchObject({ type: "journey-choose", node: can[1] });
    await page.close();
  }, 60_000);

  it("窄窗口：格子都在纸里、互相不压；放不下在里面滚，挑着的那格在视野里", async () => {
    for (const game of ["gomoku", "xiangqi", "go"] as const) {
      const { page } = await openMap(game, NARROW, 11, { hush: true });
      const got = await page.evaluate(() => {
        const box = document.getElementById("primer-list");
        const map = box.querySelector(".jr-map").getBoundingClientRect();
        const rs = [...box.querySelectorAll(".jr-node")].map((n: any) => n.getBoundingClientRect());
        let hits = 0;
        for (let a = 0; a < rs.length; a++) for (let b = a + 1; b < rs.length; b++) if (rs[a].left < rs[b].right && rs[b].left < rs[a].right && rs[a].top < rs[b].bottom && rs[b].top < rs[a].bottom) hits++;
        const sel = box.querySelector("button.jr-node.sel").getBoundingClientRect();
        const bb = box.getBoundingClientRect();
        return {
          hits,
          out: rs.filter((r: any) => r.left < map.left - 1 || r.right > map.right + 1).length,
          selIn: sel.top >= bb.top - 1 && sel.bottom <= bb.bottom + 1,
        };
      });
      expect(got.hits).toBe(0);
      expect(got.out).toBe(0);
      expect(got.selIn).toBe(true);
      await page.close();
    }
  }, 60_000);
});
