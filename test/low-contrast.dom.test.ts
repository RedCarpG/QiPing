// 淡字的对比度（DESIGN.md「已知要改的」）：游历走不到的格（印、小字）、盘边「悔棋（3）」的次数、菜单当前那一行笔刷上的字，
// 浅色、深色都要 ≥ 3:1，而且「走不到」还是比「能去」淡。量法同 test/screens/shoot-contrast-3.mjs：字色（连上层透明度一起乘）
// 叠在背后真画出来的像素上（把那段字藏起来截一张，取字框里像素的中位数）；菜单那一行另外逐个笔画像素量它正下方的背景
// （字的一截压到笔刷外的纸上、落在笔刷淡出处就量得出来）。
// 要无头 Chromium（Playwright）：装了才跑，没装整组跳过。时间用 Playwright 的假时钟。
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as J from "../src/journey.js";
import { nodeById } from "../web/journey/map.js";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, NO_LIGHT, serveWeb, pw, type Page, type Browser, stageOffBrowser } from "./dom-setup.js";

type Msg = Record<string, unknown>;
type Got = { text: string; ratio: number; fg: number[]; alpha: number; under: number };
/* eslint-disable @typescript-eslint/no-explicit-any */
declare const window: any;
declare const document: any;
declare const getComputedStyle: any;
declare const NodeFilter: any;
declare const OffscreenCanvas: any;
declare const createImageBitmap: any;

const WIDE = { width: 1200, height: 780 };
const C15 = "ABCDEFGHIJKLMNO";
const at15 = (n: string) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
const GOMOKU = ["H8", "H9", "I7", "G9", "G7", "I9", "J6", "F9"].map(at15);
const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", primerSeen: { xiangqi: true, go: true } };

/** 游历摆到第 2 层：开局那格走过、现在在，往上的格能去，别的走不到。 */
function runAt1() {
  const d = J.emptyJourney();
  d.stats = { ...d.stats, walked: 2, cleared: 1 };
  const ctx = { at: 0, stage: 2, seed: () => 11 };
  (J.handle(d, { type: "journey-start", serious: 0, game: "gomoku" }, ctx), J.handle(d, { type: "journey-pick", id: null, drop: null, game: "gomoku" }, ctx));
  const run = d.active!;
  const start = run.map.layers[0][0];
  const at = nodeById(run.map, start.next[0])!;
  const path = [start.id, at.id];
  d.active = { ...run, at: at.id, path, phase: "map", offer: null, level: null, passed: path.map((id) => ({ node: id, type: nodeById(run.map, id)!.type, ms: 150_000, attempt: 1 })), playMs: 300_000 } as typeof run;
  return d;
}

const lum = ([r, g, b]: number[]) => {
  const f = (v: number) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const ratio = (a: number[], b: number[]) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

/** sel 选到的每段字：字色叠在背后像素（字藏起来截一张，字框里的中位数）上的对比度。 */
async function measure(page: Page, sel: string): Promise<Got[]> {
  const items: { text: string; fg: number[]; box: number[] }[] = await page.evaluate((s: string) => {
    const parse = (c: string) => {
      const m = /color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.]+))?\)/.exec(c);
      if (m) return [Number(m[1]) * 255, Number(m[2]) * 255, Number(m[3]) * 255, m[4] === undefined ? 1 : Number(m[4])];
      const n = (c.match(/[\d.]+/g) ?? []).map(Number);
      return [n[0], n[1], n[2], n[3] ?? 1];
    };
    return [...document.querySelectorAll(s)].map((e: any) => {
      const fg = parse(getComputedStyle(e).color);
      for (let n = e; n && n.nodeType === 1; n = n.parentElement) fg[3] *= Number(getComputedStyle(n).opacity);
      const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
      const r = document.createRange();
      let [l, t, rr, b] = [1e9, 1e9, -1e9, -1e9];
      for (let x = walk.nextNode(); x; x = walk.nextNode()) {
        if (!x.textContent.trim()) continue;
        r.selectNodeContents(x);
        for (const q of r.getClientRects()) [l, t, rr, b] = [Math.min(l, q.left), Math.min(t, q.top), Math.max(rr, q.right), Math.max(b, q.bottom)];
      }
      return { text: e.textContent.trim(), fg, box: [l, t, rr, b] };
    });
  }, sel);
  const shot = () => (page as unknown as { screenshot(): Promise<Buffer> }).screenshot();
  const shown = (await shot()).toString("base64");
  const css = `:is(${sel}), :is(${sel}) *`;
  await page.evaluate((c: string) => {
    const st = document.createElement("style");
    st.id = "cx-hide";
    st.textContent = `${c} { color: transparent !important; text-shadow: none !important; transition: none !important; }`;
    document.head.append(st);
  }, css);
  const png = (await shot()).toString("base64");
  await page.evaluate(() => document.getElementById("cx-hide").remove());
  const got: { bg: number[]; under: number }[] = await page.evaluate(
    async ([hidden, shown, boxes, fgs]: [string, string, number[][], number[][]]) => {
      const load = async (b64: string) => {
        const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
        const c = new OffscreenCanvas(bmp.width, bmp.height).getContext("2d");
        c.drawImage(bmp, 0, 0);
        return { c, W: bmp.width, H: bmp.height };
      };
      const hid = await load(hidden), sho = await load(shown);
      const lumOf = (p: number[]) => p.map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((a, v, j) => a + v * [0.2126, 0.7152, 0.0722][j], 0);
      const rat = (a: number[], b: number[]) => {
        const [u, v] = [lumOf(a), lumOf(b)].sort((p, q) => q - p);
        return (u + 0.05) / (v + 0.05);
      };
      return boxes.map(([l, t, r, b], i) => {
        const x = Math.max(0, Math.round(l)), y = Math.max(0, Math.round(t));
        const w = Math.max(1, Math.round(r - l)), h = Math.max(1, Math.round(b - t));
        const d = hid.c.getImageData(x, y, w, h).data;
        const ch: number[][] = [[], [], []];
        for (let k = 0; k < d.length; k += 4) for (let j = 0; j < 3; j++) ch[j].push(d[k + j]);
        const bg = ch.map((v) => v.sort((p, q) => p - q)[v.length >> 1]);
        // 笔画底下：字在的那张和藏起来那张差得多的像素算笔画，每一处拿字色叠在它正下方的背景上量，取最差的那 5%
        const f = sho.c.getImageData(x, y, w, h).data;
        const [fr, fg, fb, fa] = fgs[i];
        const under: number[] = [];
        for (let k = 0; k < d.length; k += 4) {
          if (Math.abs(f[k] - d[k]) + Math.abs(f[k + 1] - d[k + 1]) + Math.abs(f[k + 2] - d[k + 2]) < 30) continue;
          const px = [d[k], d[k + 1], d[k + 2]];
          under.push(rat([fr, fg, fb].map((v, j) => fa * v + (1 - fa) * px[j]), px));
        }
        under.sort((p, q) => p - q);
        return { bg, under: under.length ? under[Math.floor(under.length * 0.05)] : 0 };
      });
    },
    [png, shown, items.map((x) => x.box), items.map((x) => x.fg)],
  );
  return items.map((x, k) => {
    const a = x.fg[3], { bg, under } = got[k];
    const fg = [0, 1, 2].map((j) => a * x.fg[j] + (1 - a) * bg[j]);
    return { text: x.text, fg, alpha: a, ratio: ratio(fg, bg), under };
  });
}

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("淡字的对比度（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    // 这一组量的是按窗口尺寸排（窄窗、矮窗、几种宽度），固定画面开着时页面看到的窗口总在 1600 × 900 以上、走不到这几支：关掉固定画面测。
    browser = stageOffBrowser((await launchBrowser(pw!.chromium, { lit: false })).browser);
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  const deliver = (page: Page, ms: Msg[]) => page.evaluate((list) => list.forEach((m: Msg) => window.__deliver(m)), ms);
  async function open(dark: boolean) {
    const page = await browser.newPage({ viewport: WIDE });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await pauseClock(page, new Date("2026-11-24T12:00:01"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    if (dark) await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
    return page;
  }

  for (const dark of [false, true])
    it(`游历走不到的格（${dark ? "深" : "浅"}色）：印和小字 ≥ 3:1，小字的墨比能去的淡，印是墨不是朱`, async () => {
      const page = await open(dark);
      const d = runAt1();
      await deliver(page, [{ type: "prefs", prefs: { ...PREFS, tab: "primer", mode: "journey", level: "adaptive" }, talkLevel: "normal" }]);
      await deliver(page, [{ type: "journey", game: "gomoku", view: { ...J.journeyView(d, 2, J.GOMOKU_KIT), last: null } }]);
      await page.evaluate(() => window.__boardGamesPrimer.journey("gomoku"));
      await page.clock.runFor(300);
      // 方向键挑着的那格小字描成朱，这里比的是平常的样子
      await page.evaluate(() => document.querySelectorAll(".jr-node.sel").forEach((e: any) => e.classList.remove("sel")));
      const far = await measure(page, "span.jr-node:not(.boss):not(.done) .jr-seal, span.jr-node:not(.boss):not(.done) .jr-cap");
      const farCap = await measure(page, "span.jr-node:not(.boss):not(.done) .jr-cap");
      const openCap = await measure(page, "button.jr-node.open .jr-cap");
      const openSeal = await measure(page, "button.jr-node.open .jr-seal");
      // 印下面和印同字的格名（题、局、守）不写，两个字的只头一趟写：这里量印和还在的格名
      expect(far.length).toBeGreaterThan(4);
      for (const x of far) expect(x.ratio, x.text).toBeGreaterThanOrEqual(3);
      // 背后的山深浅不一，层级按墨的浓淡比（同一种墨，走不到的透明度低）
      if (farCap.length && openCap.length) expect(Math.max(...farCap.map((x) => x.alpha))).toBeLessThan(Math.min(...openCap.map((x) => x.alpha)));
      // 能去的印是朱字（红明显多过绿），走不到的是墨（灰，红绿差不多）
      for (const x of openSeal) expect(x.fg[0] - x.fg[1]).toBeGreaterThan(60);
      for (const x of far) expect(Math.abs(x.fg[0] - x.fg[1])).toBeLessThan(20);
      await page.close();
    }, 20_000);

  for (const dark of [false, true])
    it(`盘边「悔棋（3）」的次数（${dark ? "深" : "浅"}色）≥ 3:1，字比「悔棋」小`, async () => {
      const page = await open(dark);
      await deliver(page, [{ type: "prefs", prefs: { ...PREFS, sides: { gomoku: "first", go: "first", xiangqi: "first" } }, talkLevel: "normal" }]);
      await page.evaluate((m: number[]) => (window.__boardGamesSetup(m, { you: "black", game: "gomoku" }), window.__boardGamesHush()), GOMOKU);
      await page.clock.runFor(1200);
      await page.evaluate(() => (window.__boardGamesHush(), window.__boardGamesFeel?.finish?.()));
      const [cnt] = await measure(page, "#slips .cnt");
      expect(cnt.text).toMatch(/3/);
      expect(cnt.ratio).toBeGreaterThanOrEqual(3);
      const px = await page.evaluate(() => [document.querySelector("#slips .cnt"), document.querySelector("#slips .cnt").parentElement].map((e: any) => parseFloat(getComputedStyle(e).fontSize)));
      expect(px[0]).toBeLessThan(px[1]);
      await page.close();
    }, 20_000);

  // 菜单那一行（「设置」页开着时；键盘打开菜单时焦点在「新局」）：白字铺在朱笔刷上，字的上半截、小字的末尾不能落到纸上
  const ROW = '#menu .menu-items button:is([aria-current="page"], :focus-visible) > :is(span, small:not(:empty))';
  for (const dark of [false, true])
    it(`菜单当前那一行笔刷上的字和小字（${dark ? "深" : "浅"}色，宽、中、矮窗口）≥ 3:1`, async () => {
      for (const size of [WIDE, { width: 900, height: 640 }, { width: 844, height: 390 }])
        for (const go of ["settings", null]) {
          const page = await browser.newPage({ viewport: size });
          await page.emulateMedia({ reducedMotion: "reduce" });
          await pauseClock(page, new Date("2026-11-24T12:00:01"));
          await page.goto(base);
          await page.waitForFunction(() => !!window.__deliver);
          if (dark) await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
          await deliver(page, [{ type: "prefs", prefs: PREFS, talkLevel: "normal" }]);
          await page.clock.runFor(100);
          // 照键盘的样子打开（不经鼠标）：焦点落在当前那一项上，铺着笔刷
          await page.evaluate(() => document.getElementById("menubtn").click());
          await page.clock.runFor(300);
          if (go) await page.evaluate((g: string) => document.querySelector(`#menu [data-go="${g}"]`).click(), go);
          await page.clock.runFor(800);
          await page.evaluate(() => document.getAnimations().forEach((a: any) => a.effect?.getComputedTiming().endTime !== Infinity && a.finish()));
          const row = await measure(page, ROW);
          const where = `${size.width}x${size.height} ${go ?? "new"}`;
          // 「新局」后面有小字（玩法），「设置」后面没有（目录不写）
          expect(row.length, where).toBeGreaterThanOrEqual(go ? 1 : 2);
          for (const x of row) {
            expect(x.ratio, `${where} ${x.text}`).toBeGreaterThanOrEqual(3);
            expect(x.under, `${where} ${x.text}（笔画底下最差的 5%）`).toBeGreaterThanOrEqual(3);
          }
          await page.close();
        }
    }, 60_000);
});
