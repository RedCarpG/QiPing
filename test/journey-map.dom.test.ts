// 游历地图换成舆图（web/journey/sheet.js + ui.js 的 renderMap）在真页面上走一遍
// 没有方框和层号了，纸上是一张 SVG（远山、路），格子是小印；能去的格是按钮、读屏照旧念「几层 什么（能走）」；
// 方向键挑、回车定照旧；三种棋都画得出来。纯算的在 journey-sheet.test.ts。
// 要无头 Chromium（Playwright）：装了才跑，没装（比如 CI）整组跳过。时间用 Playwright 的假时钟。
import { journeySkies, markOf, skyLabel, skyOfRun } from "../web/journey/weather.js";
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as J from "../src/journey.js";
import { nodeById } from "../web/journey/map.js";
import { wagerFor } from "../web/journey/run.js";
import { placeNames } from "../web/poems.js";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, NO_LIGHT, serveWeb, pw, type Page, type Browser } from "./dom-setup.js";

type Msg = Record<string, unknown>;
/* eslint-disable @typescript-eslint/no-explicit-any */
declare const window: any;
declare const document: any;

const WIDE = { width: 1200, height: 780 };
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
    ({ server, base } = await serveWeb());
    browser = (await launchBrowser(pw!.chromium, { lit: false })).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  const deliver = (page: Page, ms: Msg[]) => page.evaluate((list) => list.forEach((m: Msg) => window.__deliver(m)), ms);
  async function openMap(game: Game, size = WIDE, seed = 11) {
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
    await page.clock.runFor(300);
    return { page, run: d.active! };
  }

  it("卡池里没有还能拿的卡：不摆一页空的让人挑，写一句、按「接着走」（或回车）往上走", async () => {
    const { page, run } = await openMap("xiangqi");
    const d = J.emptyJourney();
    d.active = { ...run, phase: "pick", offer: { kind: "pick", cards: [] } };
    await deliver(page, [{ type: "journey", game: "xiangqi", view: { ...J.journeyView(d, STAGE, KIT.xiangqi), last: null } }]);
    await page.clock.runFor(200);
    const list = await page.evaluate(() => ({ text: document.getElementById("primer-list").innerText, buttons: [...document.querySelectorAll("#primer-list button")].map((b: any) => b.textContent) }));
    expect(list.text).toContain("没有还能拿的卡了");
    expect(list.buttons).toEqual(["接着走"]);
    await page.keyboard.press("Enter");
    expect(await page.evaluate(() => window.__sent.filter((m: any) => m.type === "journey-pick"))).toEqual([{ type: "journey-pick", game: "xiangqi", id: null, drop: null }]);
    await page.close();
  }, 30_000);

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
});
