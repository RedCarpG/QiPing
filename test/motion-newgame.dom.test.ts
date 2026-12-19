// 新局页和桌上换东西的界面动效（docs/board-games-feel.md §4、docs/board-games-ui.md「手感基础」）：
//   执子的朱线划到新选的那一档；「换」的小单子像纸条展开、收起时淡一下；换玩法和换棋种一样淡出、换、淡入，新局页不再叠自己的进场；
//   她的神色换了小印盖一下（同一个不重播）；天元的子呼吸两回就停；游历过了一格行人沿路走到新的一格、那一段墨描出来，「少」只淡。
// 都照动效三档：「少」只淡，「关」直接是最后的样子；闲着时没有循环的动画、不要帧。
// 覆盖 web/css/sheet.css、web/menu/row.js、web/main.js（goMode、stampMood）、web/motion.js（play、finishPlays）、web/journey/ui.js（walkTo）、
// web/journey/view-shell.js（swapTo）。要无头 Chromium（Playwright）：装了才跑，没装整组跳过。时间一律用 Playwright 的假时钟（pauseClock）；
// CSS 动画、WAAPI 不归假时钟管，看的是挂没挂上、finish() 以后停在哪。
import type { Server } from "node:http";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as J from "../src/journey.js";
import { nodeById } from "../web/journey/map.js";
import { launchBrowser } from "./screens/launch.mjs";
import { freezeAnimations, pauseClock, NO_LIGHT, serveWeb, pw, type Page, type Browser } from "./dom-setup.js";

type Msg = Record<string, unknown>;
/* eslint-disable @typescript-eslint/no-explicit-any */
declare const window: any;
declare const document: any;
declare const getComputedStyle: any;

const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", sides: { gomoku: "random" }, primerSeen: { xiangqi: true, go: true } };
const BANK = JSON.parse(readFileSync(new URL("../web/puzzles/gomoku-win.json", import.meta.url), "utf8"));
const PUZ = BANK.find((p: any) => p.kind === "vct" && p.n === 3 && p.level === 2);
const PUZZLE = { type: "puzzle", view: { level: 2, done: 12, own: 9, total: 405, puzzle: PUZ, brk: false } };
const C15 = "ABCDEFGHIJKLMNO";
const at15 = (n: string) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);

const STAGE = 2;
/** 游历走到第 n 层（每层走 next 的第一条），停在舆图上。 */
function journeyAt(n: number) {
  const d = J.emptyJourney();
  d.stats = { ...d.stats, walked: 2, cleared: 1 };
  const O = { at: 0, stage: STAGE, seed: () => 11 };
  J.handle(d, { type: "journey-start", serious: 0, game: "gomoku" }, O);
  J.handle(d, { type: "journey-pick", id: null, drop: null, game: "gomoku" }, O);
  const run = d.active!;
  const path: string[] = [];
  let at = run.map.layers[0][0];
  path.push(at.id);
  for (let l = 1; l < n; l++) {
    at = nodeById(run.map, at.next[0])!;
    path.push(at.id);
  }
  d.active = { ...run, at: at.id, path, phase: "map", offer: null, level: null, passed: path.map((id) => ({ node: id, type: nodeById(run.map, id)!.type, ms: 150_000, attempt: 1 })), playMs: path.length * 150_000 } as typeof run;
  return { type: "journey", game: "gomoku", view: { ...J.journeyView(d, STAGE, J.GOMOKU_KIT), last: null } };
}

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("新局页和桌上换东西的动效（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    browser = (await launchBrowser(pw!.chromium, { lit: false })).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  }, 30_000);

  const deliver = (page: Page, ms: Msg[]) => page.evaluate((list: Msg[]) => list.forEach((m) => window.__deliver(m)), ms);
  async function open(prefs: Msg = {}) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 780 } });
    await pauseClock(page, new Date("2026-12-08T12:00:01+08:00"));
    // 数页面要了几帧（闲着时应该一帧都不要）
    await page.addInitScript(() => {
      // 杯上的热气（tea-steam.js）自己有一圈，不算在这里
      (window as any).__frames = 0;
      const raf = window.requestAnimationFrame.bind(window);
      (window as any).requestAnimationFrame = (cb: any) => {
        if (!/tea-steam/.test(new Error().stack ?? "")) (window as any).__frames++;
        return raf(cb);
      };
    });
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await deliver(page, [{ type: "prefs", prefs: { ...PREFS, ...prefs }, talkLevel: "normal" }]);
    await page.clock.runFor(300);
    return page;
  }
  /** el 上挂着的动画（CSS 动画、过渡、WAAPI）：名字或 id、属性。 */
  const anims = (page: Page, sel: string) =>
    page.evaluate((s: string) => {
      const el = document.querySelector(s);
      return el ? el.getAnimations().map((a: any) => a.animationName ?? a.transitionProperty ?? a.id) : null;
    }, sel);
  /** 整页的动画都跳到最后（无限循环的会抛错：回它们的名字）。 */
  const finishAll = (page: Page) =>
    page.evaluate(() => {
      const loops: string[] = [];
      for (const a of document.getAnimations()) {
        // 加载页正在淡掉（.boot.gone，淡完 hidden）：那几个点不算新局页的
        if (a.effect?.target?.closest?.(".boot.gone")) continue;
        // 暗角的灯火明暗、叶影是允许的环境循环（DESIGN.md「有节制的循环」），没人操作时由 ambient-idle 停住
        if (a.effect?.target?.closest?.(".look")) continue;
        if (a.effect?.getComputedTiming().endTime === Infinity) loops.push(a.animationName ?? a.id ?? "?");
        else a.finish();
      }
      return loops;
    });

  it("执子的朱线：旧的收、新的从左划过去，停在整条；「少」只淡、「关」直接换", async () => {
    const page = await open({ motion: "normal" });
    // CSS 过渡照真时间走：停住时间轴再看挂没挂上
    await freezeAnimations(page);
    const line = () =>
      page.evaluate(() => [...document.querySelectorAll("#sheet-side .seg button")].map((b: any) => [b.dataset.side, getComputedStyle(b).backgroundSize]));
    await page.click('#sheet-side [data-side="first"]');
    expect(await anims(page, '#sheet-side [data-side="first"]')).toContain("background-size");
    expect(await anims(page, '#sheet-side [data-side="random"]')).toContain("background-size");
    await finishAll(page);
    expect(await line()).toEqual([
      ["random", "0% 2px"],
      ["first", "100% 2px"],
      ["second", "0% 2px"],
    ]);
    await page.close();

    const less = await open({ motion: "less" });
    // 偏好送到时从「照常」换成「少」，没选的几档 --np-u 正在从朱淡到透明（真时间走）：先放完再停时间轴，
    // 不然停在半路（还是朱色），点 second 那一档时 --np-u 前后一样、不起过渡
    await finishAll(less);
    await freezeAnimations(less);
    await less.click('#sheet-side [data-side="second"]');
    const lessAnims = await anims(less, '#sheet-side [data-side="second"]');
    expect(lessAnims).toContain("--np-u");
    expect(lessAnims).not.toContain("background-size");
    await finishAll(less);
    const u = await less.evaluate(() => [...document.querySelectorAll("#sheet-side .seg button")].map((b: any) => [getComputedStyle(b).backgroundSize, getComputedStyle(b).getPropertyValue("--np-u") !== "rgba(0, 0, 0, 0)"]));
    expect(u).toEqual([
      ["100% 2px", false],
      ["100% 2px", false],
      ["100% 2px", true],
    ]);
    await less.close();

    const off = await open({ motion: "off" });
    await off.click('#sheet-side [data-side="first"]');
    expect(await anims(off, '#sheet-side [data-side="first"]')).toEqual([]);
    expect(await off.evaluate(() => getComputedStyle(document.querySelector('#sheet-side [data-side="first"]')).backgroundSize)).toBe("100% 2px");
    await off.close();
  }, 90_000);

  it("「换」的小单子：从上往下展开、一档档淡入，播完不裁；收起留一下淡掉（点不到），「关」直接收", async () => {
    const page = await open({ motion: "normal" });
    await freezeAnimations(page);
    await page.click("#sheet-levels .row-change");
    expect(await anims(page, "#sheet-levels > .seg")).toEqual(["np-pop-down"]);
    expect(await anims(page, "#sheet-levels > .seg > button:nth-child(3)")).toEqual(["np-pop-item"]);
    // 单子一直不透明（只裁不淡）：底下的几行透不过来
    expect(await page.evaluate(() => getComputedStyle(document.querySelector("#sheet-levels > .seg")).opacity)).toBe("1");
    await finishAll(page);
    expect(await page.evaluate(() => getComputedStyle(document.querySelector("#sheet-levels > .seg")).clipPath)).toBe("none");
    await page.keyboard.press("Escape");
    const shut = await page.evaluate(() => {
      const row = document.getElementById("sheet-levels");
      const pop = row.querySelector(":scope > .seg");
      return { open: row.hasAttribute("data-open"), shut: row.hasAttribute("data-shut"), shown: getComputedStyle(pop).display !== "none", pe: getComputedStyle(pop).pointerEvents, anim: pop.getAnimations().map((a: any) => a.animationName) };
    });
    expect(shut).toEqual({ open: false, shut: true, shown: true, pe: "none", anim: ["np-pop-shut"] });
    await page.clock.runFor(150);
    expect(await page.evaluate(() => [document.getElementById("sheet-levels").hasAttribute("data-shut"), getComputedStyle(document.querySelector("#sheet-levels > .seg")).display])).toEqual([false, "none"]);
    await page.close();

    const less = await open({ motion: "less" });
    // 偏好送到时从「照常」换成「少」，没选的几档 --np-u 正在从朱淡到透明（真时间走）：先放完再停时间轴，
    // 不然停在半路（还是朱色），点 second 那一档时 --np-u 前后一样、不起过渡
    await finishAll(less);
    await freezeAnimations(less);
    await less.click("#sheet-levels .row-change");
    expect(await anims(less, "#sheet-levels > .seg")).toEqual(["np-pop-item"]);
    expect(await anims(less, "#sheet-levels > .seg > button:nth-child(3)")).toEqual([]);
    await less.close();

    const off = await open({ motion: "off" });
    await off.click("#sheet-levels .row-change");
    expect(await anims(off, "#sheet-levels > .seg")).toEqual([]);
    await off.keyboard.press("Escape");
    expect(await off.evaluate(() => [document.getElementById("sheet-levels").hasAttribute("data-shut"), getComputedStyle(document.querySelector("#sheet-levels > .seg")).display])).toEqual([false, "none"]);
    await off.close();
  }, 90_000);

  it("新局页闲着：天元的子呼吸两回就停，没有循环的动画，不要帧", async () => {
    const page = await open({ motion: "normal" });
    const st = await page.evaluate(() => [...document.querySelectorAll("#sheet .np-stone")].map((s: any) => getComputedStyle(s).animationIterationCount));
    expect(st).toEqual(["2", "2"]);
    expect(await finishAll(page)).toEqual([]);
    expect(await page.evaluate(() => document.getAnimations().filter((a: any) => !a.effect?.target?.closest?.(".boot.gone") && !a.effect?.target?.closest?.(".look")).length)).toBe(0);
    await page.clock.runFor(500);
    const before = await page.evaluate(() => window.__frames);
    await page.clock.runFor(3000);
    expect(await page.evaluate(() => window.__frames)).toBe(before);
    await page.close();
  }, 60_000);

  it("光影关着：天元上悬着的子（五子棋、围棋的黑白子，象棋的帅、将）也是棋盘画的小图，和盘上的子同一套画法", async () => {
    for (const game of ["gomoku", "go", "xiangqi"]) {
      const page = await open({ game, sides: { [game]: "random" }, motion: "off" });
      const st = await page.evaluate(() =>
        [...document.querySelectorAll("#sheet-go .np-stone")].map((e: any) => [e.getAttribute("data-img"), /^url\("data:image\/png/.test(e.style.getPropertyValue("--np-img")), getComputedStyle(e).backgroundImage.startsWith("url(")]),
      );
      expect(st, game).toEqual([
        ["rest", true, true],
        ["rest", true, true],
      ]);
      await page.close();
    }
  }, 60_000);

  it("换玩法：和换棋种一样淡出、换、淡入，玩法签先亮；回到新局页不再叠右栏自己的进场；「关」直接换", async () => {
    const page = await open({ motion: "normal" });
    await page.click('#modes [data-rail="puzzle"]');
    const out = await page.evaluate(() => ({ out: document.getElementById("wrap").classList.contains("k-out"), on: document.querySelector('#modes [data-rail="puzzle"]').classList.contains("on"), sheet: !document.getElementById("sheet").hidden }));
    expect(out).toEqual({ out: true, on: true, sheet: true });
    await page.clock.runFor(170);
    await deliver(page, [PUZZLE]);
    expect(await page.evaluate(() => [document.getElementById("wrap").classList.contains("k-in"), document.getElementById("sheet").hidden])).toEqual([true, true]);
    await page.clock.runFor(300);
    expect(await page.evaluate(() => document.getElementById("wrap").className)).toBe("");
    await page.click('#modes [data-rail="play"]');
    await page.clock.runFor(170);
    const back = await page.evaluate(() => ({ np: document.getElementById("sheet").hasAttribute("data-np"), enter: document.getElementById("sheet").hasAttribute("data-enter"), slides: document.getElementById("stage").getAnimations().filter((a: any) => a.id === "start-slide").length }));
    expect(back).toEqual({ np: true, enter: false, slides: 0 });
    await page.close();

    const off = await open({ motion: "off" });
    await off.click('#modes [data-rail="puzzle"]');
    expect(await off.evaluate(() => [document.getElementById("wrap").classList.contains("k-out"), document.getElementById("sheet").hidden])).toEqual([false, true]);
    await off.close();
  }, 90_000);

  it("她的神色换了小印盖一下；同一个神色重画不重播，「思」来回不盖；「少」只淡，「关」不动；窗口藏起来跳到最后", async () => {
    const page = await open({ motion: "normal" });
    await page.evaluate((m: number[]) => (window.__boardGamesSetup(m, { you: "black", game: "gomoku" }), window.__boardGamesHush()), ["H8", "H9", "I7", "G9"].map(at15));
    await deliver(page, [{ type: "her", id: "a", kind: "moment", text: "这一手有点意思。", via: "model", done: true, turn: 4 }]);
    const stamp = () => page.evaluate(() => document.getElementById("herline-mood").getAnimations().filter((a: any) => a.id === "mood-stamp").length);
    await page.evaluate(() => window.__boardGamesMood("疑"));
    expect(await page.evaluate(() => document.getElementById("herline-mood").textContent)).toBe("疑");
    expect(await stamp()).toBe(1);
    const kf = await page.evaluate(() => document.getElementById("herline-mood").getAnimations()[0].effect.getKeyframes().map((k: any) => k.scale));
    expect(kf).toEqual(["1.12", "1.08", "0.97", "1"]);
    await finishAll(page);
    expect(await stamp()).toBe(0);
    // 同一个神色再画、她想一下（思）再回来：都不盖
    for (const ch of ["疑", "思", "疑"]) {
      await page.evaluate((c: string) => window.__boardGamesMood(c), ch);
      expect(await stamp(), ch).toBe(0);
    }
    // 窗口藏起来：正在盖的跳到最后
    await page.evaluate(() => window.__boardGamesMood("喜"));
    expect(await stamp()).toBe(1);
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(await stamp()).toBe(0);
    await page.close();

    for (const [m, want] of [
      ["less", [[null, "0"], [null, "1"]]],
      ["off", null],
    ] as const) {
      const p = await open({ motion: m });
      await p.evaluate((mv: number[]) => (window.__boardGamesSetup(mv, { you: "black", game: "gomoku" }), window.__boardGamesHush()), ["H8", "H9"].map(at15));
      await deliver(p, [{ type: "her", id: "a", kind: "moment", text: "嗯。", via: "model", done: true, turn: 2 }]);
      await p.evaluate(() => window.__boardGamesMood("急"));
      const got = await p.evaluate(() => {
        const a = document.getElementById("herline-mood").getAnimations().find((x: any) => x.id === "mood-stamp");
        return a ? a.effect.getKeyframes().map((k: any) => [k.scale ?? null, k.opacity]) : null;
      });
      expect(got, m).toEqual(want);
      await p.close();
    }
  }, 90_000);

  describe("游历", () => {
    async function journey(motion: string) {
      const page = await open({ motion, tab: "primer", mode: "journey" });
      await deliver(page, [journeyAt(3)]);
      await page.evaluate(() => window.__boardGamesPrimer.journey("gomoku"));
      await page.clock.runFor(300);
      return page;
    }
    const walk = (page: Page) =>
      page.evaluate(() => ({
        walker: document.querySelector(".jr-walker").getAnimations().map((a: any) => [a.id, a.effect.getKeyframes().length, a.effect.getComputedTiming().duration]),
        ink: [...document.querySelectorAll(".jr-road.walked path[mask]")].length,
      }));

    it("过了一格回舆图：行人沿路走到新的一格（0.6 秒），那一段墨描出来；播完停在新的一格；重画不重播", async () => {
      const page = await journey("normal");
      expect(await walk(page)).toEqual({ walker: [], ink: 0 });
      const end = await page.evaluate(() => ({ left: document.querySelector(".jr-walker").style.left }));
      await deliver(page, [journeyAt(4)]);
      const w = await walk(page);
      expect(w.walker).toHaveLength(1);
      expect(w.walker[0][0]).toBe("jr-walk");
      expect(w.walker[0][2]).toBe(600);
      expect(w.ink).toBe(1);
      const to = await page.evaluate(() => document.querySelector(".jr-walker").style.left);
      expect(to).not.toBe(end.left);
      await finishAll(page);
      // 播完的事件（finish）跟着动画时间轴发，不归假时钟：等它收掉遮罩
      await page.waitForFunction(() => !document.querySelector(".jr-road.walked path[mask]"));
      expect(await walk(page)).toEqual({ walker: [], ink: 0 });
      expect(await page.evaluate(() => [document.querySelector(".jr-walker").style.left, document.querySelector("#jm-walk")])).toEqual([to, null]);
      // 同一份再推一次（重画）：不重播
      await deliver(page, [journeyAt(4)]);
      expect(await walk(page)).toEqual({ walker: [], ink: 0 });
      expect(await finishAll(page)).toEqual([]);
      await page.close();
    }, 90_000);

    it("「少」：行人在新的一格淡出来，那一段墨不描；「关」：直接站着", async () => {
      const less = await journey("less");
      await deliver(less, [journeyAt(4)]);
      expect((await walk(less)).walker).toEqual([["jr-walk", 2, 200]]);
      expect((await walk(less)).ink).toBe(0);
      await less.close();

      const off = await journey("off");
      await deliver(off, [journeyAt(4)]);
      expect(await walk(off)).toEqual({ walker: [], ink: 0 });
      await off.close();
    }, 90_000);
  });
});
