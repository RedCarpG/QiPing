// 象棋走子的先后（页面）：你点子、点落点，动画头一帧（假时钟停着）子还在原处被拿起来，落点上没有这颗子——
// 棋盘不画它（效果层拿着落点那一格），效果层也只在原处画。普通一步、将军（炮）、揭棋将军都看。
// 当场那一帧画得久时动画不被吞掉开头，在 test/feel.test.ts（假时钟下页面里的时间不走，这里量不出来）。
// 要无头 Chromium（Playwright）：装了才跑，没装整组跳过。
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, NO_LIGHT, serveWeb, pw, type Browser, type Page, stageScale } from "./dom-setup.js";

declare const window: any;
declare const document: any;

const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "xiangqi", talkLevel: "normal" };
const sq = (t: string) => t.charCodeAt(0) - 97 + Number(t[1]) * 9;
const mv = (t: string) => sq(t.slice(0, 2)) | (sq(t.slice(2)) << 7);

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("象棋走子：头一帧落点上没有子（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    browser = (await launchBrowser(pw!.chromium)).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  async function open() {
    const page = await browser.newPage({ viewport: { width: 1200, height: 780 } });
    await pauseClock(page, new Date("2026-11-22T12:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await page.evaluate((p: unknown) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), PREFS);
    await page.evaluate(() => window.__deliver({ type: "access", access: { can: { jieqi: true } } }));
    await page.clock.runFor(50);
    return page;
  }
  /** 格子在页面上的位置（CSS 像素）。 */
  const pt = async (page: Page, i: number) => {
    const r = await (await page.$("#board")).boundingBox();
    const [x, y] = await page.evaluate((c: number) => window.__boardGamesPointOf(c), i);
    const k = await stageScale(page);
    return [r.x + x * k, r.y + y * k] as [number, number];
  };
  /** 效果层上这一格中心附近画了多少（抽 9×9 像素的平均不透明度，0–255）。 */
  const fxInk = (page: Page, i: number) =>
    page.evaluate((c: number) => {
      const [px, py] = window.__boardGamesPointOf(c);
      const fx = document.getElementById("fx");
      const br = document.getElementById("board").getBoundingClientRect();
      const fr = fx.getBoundingClientRect();
      const sx = fx.width / fr.width;
      const sy = fx.height / fr.height;
      const x = Math.round((br.left - fr.left + px) * sx);
      const y = Math.round((br.top - fr.top + py) * sy);
      const d = fx.getContext("2d").getImageData(x - 4, y - 4, 9, 9).data;
      let a = 0;
      for (let k = 3; k < d.length; k += 4) a += d[k];
      return a / 81;
    }, i);

  /**
   * 摆好局面（opts 给揭棋），用鼠标点子、等它拿起来，再点落点；回点完那一刻（假时钟没走）的样子。
   * stall：点完以后页面卡了这么久（毫秒）才到下一帧（假时钟一下跳过去，到点的定时器、rAF 只各跑一次）：起了效果以后棋盘重画、
   * 光照层合成算光、显卡交帧在用户机器上要这么久。
   */
  async function play(line: string, move: string, opts: Record<string, unknown> = {}, stall = 0) {
    const page = await open();
    await page.evaluate(([m, o]: [number[], Record<string, unknown>]) => (window.__boardGamesSetup(m, { game: "xiangqi", ...o }), window.__boardGamesHush()), [
      line ? line.split(" ").map(mv) : [],
      opts,
    ] as [number[], Record<string, unknown>]);
    await page.clock.runFor(1500);
    await page.evaluate(() => (window.__boardGamesHush(), window.__boardGamesFeel.finish()));
    const from = sq(move.slice(0, 2));
    const to = sq(move.slice(2));
    const [x0, y0] = await pt(page, from);
    const [x1, y1] = await pt(page, to);
    await page.mouse.click(x0, y0);
    await page.clock.runFor(400);
    await page.mouse.move(x1, y1);
    await page.mouse.click(x1, y1);
    await page.evaluate(() => window.__boardGamesHush());
    if (stall) await page.clock.fastForward(stall);
    const s = await page.evaluate(() => ({
      moves: window.__boardGames().xiangqi.moves as number,
      lifted: window.__boardGamesLifted() as number[],
      lead: window.__boardGamesFeel.remaining("lead") as number,
    }));
    return { page, from, to, ...s, inkTo: await fxInk(page, to), inkFrom: await fxInk(page, from) };
  }

  const cases: [string, string, string, Record<string, unknown>, boolean][] = [
    ["普通一步", "", "h2h4", {}, false],
    ["炮将军", "a0a1 a6a5 b2b4 i6i5", "b4e4", {}, true],
    // 种子 3：b2 的暗子翻出来是炮，再走到 e4 隔着中兵将军
    ["揭棋将军", "b2b4 a6a5", "b4e4", { mode: "jieqi", seed: 3 }, true],
  ];
  for (const [name, line, move, opts, check] of cases) {
    it(`${name}：头一帧子在原处拿着，落点上没有（棋盘不画、效果层也不画）`, { timeout: 30_000 }, async () => {
      const r = await play(line, move, opts);
      expect(r.moves).toBe(line ? line.split(" ").length + 1 : 1);
      // 将军这一步走的是将军的效果（整段要播完才轮到她，lead），不是平常的走子
      if (check) expect(r.lead).toBeGreaterThan(1000);
      else expect(r.lead).toBe(0);
      expect(r.lifted).toContain(r.to);
      expect(r.inkTo).toBeLessThan(8);
      expect(r.inkFrom).toBeGreaterThan(100);
      await r.page.close();
    });
  }

  it("炮将军：点完以后页面卡了 450 毫秒才到头一帧，露面时子还在原处拿着、落点上没有（开头不被吞掉）", { timeout: 30_000 }, async () => {
    const r = await play("a0a1 a6a5 b2b4 i6i5", "b4e4", {}, 450);
    // 将军那一下从露面那一帧算起（只当走了一帧），不是已经走了 450 毫秒
    expect(r.lead).toBeGreaterThan(1500 - 100);
    expect(r.lifted).toContain(r.to);
    expect(r.inkTo).toBeLessThan(8);
    expect(r.inkFrom).toBeGreaterThan(100);
    await r.page.close();
  });
});
