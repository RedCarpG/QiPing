// 粒子（web/feel-dust.js、web/feel-drift.js；docs/board-games-feel.md §14）在真页面里
//   - 时刻（光影关，和光影无关）：三种棋落子、走子扬起一把，一帧不超过 48 颗；跳到最后（finish，暂停也走它）以后一颗不剩、rAF 停；
//     动效「少」、系统减少动态效果时不起；胜的墨尘、负的纸灰在大字层上，播完没有。
//   - 平时那一层（光影开）：三种棋都有会动的浮尘，用定时器（不排 rAF）每秒约 15 回；宿主暂停、窗口藏起来、动效「少」、光影关时停、撤掉画布，
//     回来再转；雨天窗光里不画水痕（窗上的水珠只有窗影里往下滑的那几颗）。
// 要无头 Chromium（Playwright）：装了才跑，没装整组跳过。时间用 Playwright 的假时钟（test/dom-setup.ts 的 pauseClock）。
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { NO_LIGHT, pauseClock, serveWeb, type Browser, type Page, pw } from "./dom-setup.js";
import { FLAME, flameAt } from "../web/feel-flame.js";

declare const window: any;
declare const document: any;
declare const Event: any;

const PREFS = { collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal" };
const GAMES = { gomoku: "gomoku-drop", go: "go-drop", xiangqi: "xq-move" } as const;

let server: Server;
let browser: Browser;
let litQuery = "";
let base = "";

describe.skipIf(!pw)("粒子（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    const b = await launchBrowser(pw!.chromium, { lit: true });
    browser = b.browser;
    litQuery = b.litQuery;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  async function open({ prefs = {}, lit = false, reduce = false, at = "2026-11-22T12:00:00" }: { prefs?: Record<string, unknown>; lit?: boolean; reduce?: boolean; at?: string } = {}) {
    const page = await browser.newPage({ viewport: { width: 720, height: 480 }, deviceScaleFactor: 1 });
    if (reduce) await page.emulateMedia({ reducedMotion: "reduce" });
    await pauseClock(page, new Date(at));
    await page.goto(`${base}?${lit ? litQuery : "litq=low"}`);
    await page.waitForFunction(() => !!window.__deliver);
    await page.evaluate((p: unknown) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), { ...PREFS, ...(lit ? {} : NO_LIGHT), ...prefs });
    await page.evaluate(() => document.fonts.ready);
    await page.clock.runFor(50);
    await page.evaluate(() => {
      window.__rafN = 0;
      const raf = window.requestAnimationFrame.bind(window);
      // 杯上的热气（web/tea-steam.js）有人在跟前时一直在冒、自己一圈：不算
      window.requestAnimationFrame = (fn: any) => (/tea-steam/.test(new Error().stack || "") || window.__rafN++, raf(fn));
    });
    return page;
  }
  // 页面里的 import() 写成字符串：写在函数里会被 vitest 改写成它自己的（页面里没有）
  const dust = (page: Page): Promise<{ bursts: number; lastDrawn: number; peak: number; at: null | [number, number, string] }> =>
    page.evaluate(`import("/feel-dust.js").then((m) => ({ ...m.dustLog }))`);
  const resetDust = (page: Page) => page.evaluate(`import("/feel-dust.js").then((m) => { m.dustLog.peak = 0; m.dustLog.lastDrawn = 0; })`);
  /** 摆场景、跳到最后、挪开鼠标（手上不拿子）。 */
  async function scene(page: Page, name: string) {
    await page.evaluate((n: string) => window.__boardGamesScene(n), name);
    await page.clock.runFor(300);
    await page.evaluate(() => (window.__boardGamesHush(), window.__boardGamesFeel.finish()));
    const b = await (await page.$("#menubtn"))?.boundingBox();
    await page.mouse.move(b ? b.x + b.width / 2 : 2, b ? b.y + b.height / 2 : 2);
    await page.clock.runFor(200);
  }

  it("落子、走子：三种棋各扬起一把，一帧不超过 48 颗；跳到最后一颗不剩、rAF 停", { timeout: 120_000 }, async () => {
    for (const [game, name] of Object.entries(GAMES)) {
      const page = await open({ prefs: { game } });
      await scene(page, name);
      const d0 = await dust(page);
      await resetDust(page);
      await page.evaluate((n: string) => window.__boardGamesSceneAct(n), name);
      // 一帧一帧推过拍下去那一刻
      for (let t = 0; t < 900; t += 30) await page.clock.runFor(30);
      const d1 = await dust(page);
      expect(d1.bursts, game).toBeGreaterThan(d0.bursts);
      expect(d1.peak, game).toBeGreaterThan(0);
      expect(d1.peak, game).toBeLessThanOrEqual(48);
      // 跳到最后：之后一帧也不画粒子，rAF 停
      await page.evaluate(() => (window.__boardGamesHush(), window.__boardGamesFeel.finish()));
      await resetDust(page);
      await page.clock.runFor(200);
      expect(await page.evaluate(() => window.__boardGamesFeel.spinning()), game).toBe(false);
      const r0 = await page.evaluate(() => window.__rafN);
      await page.clock.runFor(1000);
      expect(await page.evaluate(() => window.__rafN), game).toBe(r0);
      expect((await dust(page)).peak, game).toBe(0);
      await page.close();
    }
  });

  it("吃子、提子：象棋崩出木屑、围棋提起的子底下落木粉；宿主暂停（finish）当下收", { timeout: 120_000 }, async () => {
    for (const name of ["xq-capture", "go-capture"]) {
      const page = await open({ prefs: { game: name.startsWith("xq") ? "xiangqi" : "go" } });
      await scene(page, name);
      await resetDust(page);
      await page.evaluate((n: string) => window.__boardGamesSceneAct(n), name);
      for (let t = 0; t < 1200; t += 30) await page.clock.runFor(30);
      const d = await dust(page);
      expect(d.peak, name).toBeGreaterThan(0);
      expect(d.peak, name).toBeLessThanOrEqual(48);
      await page.close();
    }
    // 吃子正播着时宿主暂停：效果跳到最后，不再画
    const page = await open({ prefs: { game: "xiangqi" } });
    await scene(page, "xq-capture");
    await page.evaluate(() => window.__boardGamesSceneAct("xq-capture"));
    for (let t = 0; t < 700; t += 30) await page.clock.runFor(30);
    expect((await dust(page)).lastDrawn).toBeGreaterThan(0);
    await page.evaluate(() => window.__pause());
    await resetDust(page);
    await page.clock.runFor(300);
    expect(await page.evaluate(() => window.__boardGamesFeel.spinning())).toBe(false);
    expect((await dust(page)).peak).toBe(0);
    await page.close();
  });

  it("动效「少」、系统减少动态效果：落子、吃子、终局都不起粒子", { timeout: 120_000 }, async () => {
    for (const o of [{ prefs: { motion: "less" } }, { reduce: true }]) {
      for (const name of ["gomoku-drop", "go-capture", "xq-capture", "xq-win"]) {
        const game = name.startsWith("xq") ? "xiangqi" : name.startsWith("go-") ? "go" : "gomoku";
        const page = await open({ ...o, prefs: { ...(o.prefs ?? {}), game } });
        await scene(page, name);
        const b0 = (await dust(page)).bursts;
        await resetDust(page);
        await page.evaluate((n: string) => window.__boardGamesSceneAct(n), name);
        for (let t = 0; t < 1500; t += 50) await page.clock.runFor(50);
        const d = await dust(page);
        expect(d.bursts, `${name} ${JSON.stringify(o)}`).toBe(b0);
        expect(d.peak, `${name} ${JSON.stringify(o)}`).toBe(0);
        await page.close();
      }
    }
  });

  it("终局：胜的墨尘（大字层）、负的纸灰（效果层）都起，播完没有", { timeout: 120_000 }, async () => {
    for (const [name, game] of [
      ["xq-win", "xiangqi"],
      ["gomoku-lose", "gomoku"],
    ]) {
      const page = await open({ prefs: { game } });
      await scene(page, name);
      await resetDust(page);
      await page.evaluate((n: string) => window.__boardGamesSceneAct(n), name);
      let big = false;
      for (let t = 0; t < 2600; t += 40) {
        await page.clock.runFor(40);
        const d = await dust(page);
        if (d.lastDrawn > 0 && d.at?.[2] === (name === "xq-win" ? "big" : "fx")) big = true;
      }
      expect(big, name).toBe(true);
      expect((await dust(page)).peak, name).toBeLessThanOrEqual(48);
      await page.evaluate(() => (window.__boardGamesHush(), window.__boardGamesFeel.finish()));
      await resetDust(page);
      await page.clock.runFor(500);
      expect((await dust(page)).peak, name).toBe(0);
      await page.close();
    }
  });

  it("平时那一层（光影开）：三种棋都有会动的浮尘，用定时器不用 rAF；暂停、藏起来、动效「少」时停，回来再转", { timeout: 180_000 }, async () => {
    for (const [game, name] of Object.entries(GAMES)) {
      const page = await open({ lit: true, prefs: { game } });
      await scene(page, name);
      const drift = () => page.evaluate(() => window.__boardGamesLighting.drift());
      const d0 = await drift();
      expect(d0.on, game).toBe(true);
      expect(d0.timer, game).toBe(true);
      expect(d0.homes, game).toBeGreaterThan(0);
      expect(d0.homes, game).toBeLessThanOrEqual(36);
      const r0 = await page.evaluate(() => window.__rafN);
      await page.clock.runFor(2000);
      const d1 = await drift();
      // 每秒约 15 回（假时钟里定时器按时到），不排 rAF
      expect(d1.ticks - d0.ticks, game).toBeGreaterThanOrEqual(25);
      expect(d1.ticks - d0.ticks, game).toBeLessThanOrEqual(32);
      expect(await page.evaluate(() => window.__rafN), game).toBe(r0);
      if (game !== "gomoku") {
        await page.close();
        continue;
      }
      // 宿主暂停：停、画布撤掉；回来再转
      await page.evaluate(() => window.__pause());
      let d = await drift();
      expect([d.on, d.timer]).toEqual([false, false]);
      const t0 = d.ticks;
      await page.clock.runFor(1000);
      expect((await drift()).ticks).toBe(t0);
      await page.evaluate(() => window.__resume());
      await page.clock.runFor(200);
      d = await drift();
      expect([d.on, d.timer]).toEqual([true, true]);
      // 窗口藏起来：停；看得见了再转
      await page.evaluate(() => {
        Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await page.clock.runFor(200);
      d = await drift();
      expect([d.on, d.timer]).toEqual([false, false]);
      await page.evaluate(() => {
        Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await page.clock.runFor(200);
      expect((await drift()).timer).toBe(true);
      // 动效「少」：停（静的那一张浮尘照旧在）；回「正常」再转
      await page.evaluate(() => window.__deliver({ type: "prefs", prefs: { motion: "less" }, talkLevel: "normal" }));
      await page.clock.runFor(200);
      d = await drift();
      expect([d.on, d.timer]).toEqual([false, false]);
      expect((await page.evaluate(() => window.__boardGamesLighting.motes())).on).toBe(true);
      await page.evaluate(() => window.__deliver({ type: "prefs", prefs: { motion: "normal" }, talkLevel: "normal" }));
      await page.clock.runFor(200);
      expect((await drift()).timer).toBe(true);
      await page.close();
    }
  });

  it("平时那一层：雨天白天浮尘照旧、不画水痕；光影关时什么都没有", { timeout: 120_000 }, async () => {
    const page = await open({ lit: true, prefs: { game: "go" } });
    await scene(page, "go-drop");
    await page.evaluate(() => window.__boardGamesLighting.setSky({ kind: "rain" }));
    await page.clock.runFor(2600);
    const d = await page.evaluate(() => window.__boardGamesLighting.drift());
    expect(d.homes).toBeGreaterThan(0);
    expect("rain" in d).toBe(false);
    await page.close();
    const off = await open({ prefs: { game: "go" } });
    await scene(off, "go-drop");
    // 偏好送到之前页面按产品默认（光影开）起：光照层先起来的话会画上一回，所以从偏好送到以后算
    const o0 = await off.evaluate(() => window.__boardGamesLighting.drift());
    await off.clock.runFor(1000);
    const o = await off.evaluate(() => window.__boardGamesLighting.drift());
    expect([o.on, o.timer, o.ticks - o0.ticks]).toEqual([false, false, 0]);
    await off.close();
  });
  it("窗外的树影摇（光影开，L3）：白天有窗影时用定时器摇（每秒约 12 回，不排 rAF）；暂停、藏起来、动效「少」「关」、晴天夜里不摇，回来再摇", { timeout: 180_000 }, async () => {
    const page = await open({ lit: true, prefs: { game: "gomoku" } });
    await scene(page, "gomoku-drop");
    const sway = () => page.evaluate(() => window.__boardGamesLighting.sway());
    const s0 = await sway();
    expect([s0.timer, s0.shown, s0.cached]).toEqual([true, true, true]);
    const r0 = await page.evaluate(() => window.__rafN);
    await page.clock.runFor(2000);
    const s1 = await sway();
    expect(s1.ticks - s0.ticks).toBeGreaterThanOrEqual(20);
    expect(s1.ticks - s0.ticks).toBeLessThanOrEqual(26);
    expect(await page.evaluate(() => window.__rafN)).toBe(r0);
    // 宿主暂停：停，画回不摇的那一帧；回来再摇
    await page.evaluate(() => window.__pause());
    await page.clock.runFor(300);
    let s = await sway();
    expect([s.timer, s.shown]).toEqual([false, false]);
    const t0 = s.ticks;
    await page.clock.runFor(1000);
    expect((await sway()).ticks).toBe(t0);
    await page.evaluate(() => window.__resume());
    await page.clock.runFor(300);
    expect((await sway()).timer).toBe(true);
    // 窗口藏起来：停；看得见了再摇
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.clock.runFor(300);
    expect((await sway()).timer).toBe(false);
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.clock.runFor(300);
    expect((await sway()).timer).toBe(true);
    // 动效「少」「关」：停在不摇的样子上；回「正常」再摇
    for (const m of ["less", "off"]) {
      await page.evaluate((mm: string) => window.__deliver({ type: "prefs", prefs: { motion: mm }, talkLevel: "normal" }), m);
      await page.clock.runFor(300);
      s = await sway();
      expect([s.timer, s.shown], m).toEqual([false, false]);
    }
    await page.evaluate(() => window.__deliver({ type: "prefs", prefs: { motion: "normal" }, talkLevel: "normal" }));
    await page.clock.runFor(300);
    expect((await sway()).timer).toBe(true);
    // 雨天摇得比晴天大；晴天夜里没有窗影，树不摇（那一圈照转，是夜里的火光在跳，下一条）
    await page.evaluate(() => window.__boardGamesLighting.force({ phase: 0, weather: "rain" }));
    await page.clock.runFor(2600);
    expect((await sway()).amp).toBeGreaterThan(s0.amp);
    await page.evaluate(() => window.__boardGamesLighting.force({ phase: 1, weather: "clear" }));
    await page.clock.runFor(2600);
    expect((await page.evaluate(() => window.__boardGamesLighting.birds())).kind).toBeNull();
    expect((await page.evaluate(() => window.__boardGamesLighting.flame())).kind).toBe("brazier");
    await page.close();
  });
  it("夜里的火光（光影开，§2.6）：冷季炭火、暖季油灯；跟树影摇同一圈定时器跳（不排 rAF）；噼啪一声亮一下；暂停、动效「少」「关」、白天不跳", { timeout: 180_000 }, async () => {
    const page = await open({ lit: true, prefs: { game: "gomoku" }, at: "2026-11-22T21:00:00" });
    await scene(page, "gomoku-drop");
    const sway = () => page.evaluate(() => window.__boardGamesLighting.sway());
    const flame = () => page.evaluate(() => window.__boardGamesLighting.flame());
    const f0 = await flame();
    expect(f0.kind).toBe("brazier");
    const s0 = await sway();
    expect([s0.timer, s0.shown]).toEqual([true, true]);
    const r0 = await page.evaluate(() => window.__rafN);
    // 跳：每秒约 12 回，亮度在 1 上下变（不超过 amp），光源跟着晃，不排 rAF
    const ms: number[] = [];
    const xs: number[] = [];
    for (let i = 0; i < 8; i++) {
      await page.clock.runFor(250);
      const f = await flame();
      ms.push(f.m);
      xs.push(f.d![0]);
    }
    expect((await sway()).ticks - s0.ticks).toBeGreaterThanOrEqual(20);
    expect(await page.evaluate(() => window.__rafN)).toBe(r0);
    expect(Math.max(...ms) - Math.min(...ms)).toBeGreaterThan(0.05);
    for (const m of ms) expect(Math.abs(m - 1)).toBeLessThanOrEqual(FLAME.brazier.amp + 1e-6);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(1);
    // 「环境」的噼啪：火光亮一下
    expect(await page.evaluate(() => window.__boardGamesLighting.crackle())).toBe(true);
    await page.clock.runFor(100);
    const up = await flame();
    expect(up.flares).toBe(f0.flares + 1);
    // 和同一刻没有噼啪的亮度比（flameAt 是纯函数，t 是算那一帧时页面的钟）
    expect(up.m - flameAt("brazier", up.t!)).toBeGreaterThan(FLAME.brazier.flare.gain * 0.5);
    // 宿主暂停：停，画回不跳的那一帧；噼啪也不记
    await page.evaluate(() => window.__pause());
    await page.clock.runFor(300);
    let s = await sway();
    expect([s.timer, s.shown]).toEqual([false, false]);
    expect(await page.evaluate(() => window.__boardGamesLighting.crackle())).toBe(false);
    await page.evaluate(() => window.__resume());
    await page.clock.runFor(300);
    expect((await sway()).timer).toBe(true);
    // 动效「少」「关」：停在不跳的样子上
    for (const m of ["less", "off"]) {
      await page.evaluate((mm: string) => window.__deliver({ type: "prefs", prefs: { motion: mm }, talkLevel: "normal" }), m);
      await page.clock.runFor(300);
      s = await sway();
      expect([s.timer, s.shown], m).toEqual([false, false]);
    }
    await page.evaluate(() => window.__deliver({ type: "prefs", prefs: { motion: "normal" }, talkLevel: "normal" }));
    await page.clock.runFor(300);
    expect((await sway()).timer).toBe(true);
    // 白天：没有火光，噼啪不管
    await page.evaluate(() => window.__boardGamesLighting.force({ phase: 0, weather: "clear" }));
    await page.clock.runFor(2600);
    expect((await flame()).kind).toBeNull();
    expect(await page.evaluate(() => window.__boardGamesLighting.crackle())).toBe(false);
    await page.close();
    // 暖季：油灯，没有噼啪
    const warm = await open({ lit: true, prefs: { game: "gomoku" }, at: "2026-07-15T21:00:00" });
    await scene(warm, "gomoku-drop");
    expect((await warm.evaluate(() => window.__boardGamesLighting.flame())).kind).toBe("oil");
    expect(await warm.evaluate(() => window.__boardGamesLighting.crackle())).toBe(false);
    expect((await warm.evaluate(() => window.__boardGamesLighting.sway())).timer).toBe(true);
    await warm.close();
  });
  it("窗外的鸟（光影开）：晴天白天叫一只来，飞来、落下（叫一声）、飞走；动效「少」时不来", { timeout: 180_000 }, async () => {
    const page = await open({ lit: true, prefs: { game: "gomoku" } });
    await scene(page, "gomoku-drop");
    const birds = () => page.evaluate(() => window.__boardGamesLighting.birds());
    const b0 = await birds();
    expect(b0.kind).toBe("perch");
    expect(b0.perches).toBeGreaterThan(0);
    expect(b0.timer).toBe(true);
    expect(await page.evaluate(() => window.__boardGamesLighting.birdNow())).toBe(true);
    await page.clock.runFor(1500);
    let b = await birds();
    expect(b.visit).toBe(true);
    expect(b.lands).toBe(b0.lands + 1);
    expect(b.at.length).toBeGreaterThan(0);
    await page.clock.runFor(20_000);
    b = await birds();
    expect(b.visit).toBe(false);
    expect(b.timer).toBe(true);
    await page.evaluate(() => window.__deliver({ type: "prefs", prefs: { motion: "less" }, talkLevel: "normal" }));
    await page.clock.runFor(300);
    b = await birds();
    expect([b.visit, b.timer]).toEqual([false, false]);
    expect(await page.evaluate(() => window.__boardGamesLighting.birdNow())).toBe(false);
    await page.close();
  });
  it("窗上的雨滴往下滑（光影开）：雨天几颗在滑，只重拼一小块；晴天、动效「少」时没有", { timeout: 180_000 }, async () => {
    const page = await open({ lit: true, prefs: { game: "gomoku" } });
    await scene(page, "gomoku-drop");
    await page.evaluate(() => window.__boardGamesLighting.force({ phase: 0, weather: "rain" }));
    await page.clock.runFor(3000);
    const r = () => page.evaluate(() => window.__boardGamesLighting.rainSlide());
    const a = await r();
    expect(a.n).toBe(3);
    expect(a.spots).toBeGreaterThan(0);
    await page.clock.runFor(10_000);
    const b = await r();
    expect(b.repacks).toBeGreaterThan(a.repacks);
    // 平均一次重拼的像素远少于整张（只拼滑的那一小块）
    const g = await page.evaluate(() => window.__boardGamesLighting.geometry());
    expect((b.px - a.px) / (b.repacks - a.repacks)).toBeLessThan((g.W * g.H) / 16 / 3);
    await page.evaluate(() => window.__boardGamesLighting.force({ phase: 0, weather: "storm" }));
    await page.clock.runFor(3000);
    expect((await r()).n).toBe(5);
    await page.evaluate(() => window.__boardGamesLighting.force({ phase: 0, weather: "clear" }));
    await page.clock.runFor(3000);
    expect((await r()).live).toBe(false);
    await page.close();
  });
});
