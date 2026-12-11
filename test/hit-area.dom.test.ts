// 字小、框小的按钮看起来不变，点得到的范围扩到 32px（透明的 ::before / ::after）：
// 设置的「?」、新局页「指点」的「?」和开关、残局的「提示」、启蒙课表的签、复盘这一手的圆钮。
// 量法：从按钮中心沿竖线、横线一路问 elementFromPoint，连着点到它自己的那一段有多长；
// 再看同一块里别的按钮中心还点得到它们自己（扩出去的范围不盖住邻居）。
// 覆盖 web/css/pages.css「扩点击范围」那几条。
// 要无头 Chromium（Playwright）：装了才跑，没装（比如 CI）整组跳过。时间一律用 Playwright 的假时钟（pauseClock）。
import { readFileSync } from "node:fs";
import type { Server } from "node:http";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, NO_LIGHT, serveWeb, pw, type Page, type Browser } from "./dom-setup.js";

type Msg = Record<string, unknown>;
declare const window: any;
declare const document: any;
declare const getComputedStyle: any;

const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", sides: { gomoku: "first", go: "first", xiangqi: "first" }, primerSeen: { xiangqi: true, go: true } };
const BANK = JSON.parse(readFileSync(join(__dirname, "..", "web", "puzzles", "gomoku-win.json"), "utf8")) as Msg[];
const PUZ = BANK.find((p) => p.kind === "vct" && p.n === 3 && p.level === 2) ?? BANK[0];
const PRIMER = {
  type: "primer",
  game: "xiangqi",
  needAsk: false,
  view: { asked: "teach", lessons: { pan: { state: "done", own: 6, demo: 0 }, che: { state: "done", own: 5, demo: 1 }, ma: { state: "skipped" }, pao: { state: "learning" } }, current: { lesson: "pao", puzzle: 2 }, suggest: [], doneAt: null, examPassed: false },
};
const SIZES = [
  { width: 1200, height: 780 },
  { width: 844, height: 390 },
];

let server: Server;
let browser: Browser;
let base = "";

type Hit = { name: string; w: number; h: number; hw: number; hh: number; whole: boolean; stolen: string[] };

describe.skipIf(!pw)("小按钮看起来不变、点得到的范围到 32px，不盖住邻居（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    browser = (await launchBrowser(pw!.chromium)).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  const deliver = (page: Page, ms: Msg[]) => page.evaluate((list: Msg[]) => list.forEach((m) => window.__deliver(m)), ms);
  /** 动画都走完（一直转的那种 finish 会报错，跳过）。 */
  const settle = (page: Page) =>
    page.evaluate(() =>
      document.getAnimations().forEach((a: any) => {
        try {
          a.finish();
        } catch {
          // 无限循环的动画没有终点
        }
      }),
    );
  async function open(size: { width: number; height: number }, prefs: Msg = {}) {
    const page = await browser.newPage({ viewport: size });
    await pauseClock(page, new Date("2026-11-22T12:30:01"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await deliver(page, [{ type: "prefs", prefs: { ...PREFS, ...prefs }, talkLevel: "normal" }]);
    await page.evaluate(() => document.fonts.ready);
    await page.clock.runFor(600);
    await settle(page);
    return page;
  }

  /** sel 里每个看得见的按钮：自己的宽高、点得到的宽高，和它上下左右 40px 内别的按钮中心点到了谁（不是那个按钮自己的记下来）。 */
  const hits = (page: Page, sel: string): Promise<Hit[]> =>
    page.evaluate((s: string) => {
      const CLICK = "button,a[href],input,select,textarea,summary,[role=button],[role=switch],[role=radio]";
      const mine = (e: any, x: number, y: number) => {
        const h = document.elementFromPoint(x, y);
        return !!h && (h === e || e.contains(h));
      };
      const span = (e: any, cx: number, cy: number, dx: number, dy: number) => {
        let a = 0;
        let b = 0;
        while (a < 40 && mine(e, cx - dx * (a + 0.5), cy - dy * (a + 0.5))) a += 0.5;
        while (b < 40 && mine(e, cx + dx * (b + 0.5), cy + dy * (b + 0.5))) b += 0.5;
        return a + b + 0.5;
      };
      const all = [...document.querySelectorAll(CLICK)].filter((e: any) => e.getClientRects().length && getComputedStyle(e).visibility !== "hidden");
      return [...document.querySelectorAll(s)]
        .filter((e: any) => e.getClientRects().length)
        .map((e: any) => {
          const r = e.getBoundingClientRect();
          const cx = r.left + r.width / 2;
          const cy = r.top + r.height / 2;
          const stolen: string[] = [];
          for (const n of all as any[]) {
            if (n === e || n.contains(e) || e.contains(n)) continue;
            const q = n.getBoundingClientRect();
            if (q.bottom < r.top - 40 || q.top > r.bottom + 40 || q.right < r.left - 40 || q.left > r.right + 40) continue;
            const x = q.left + q.width / 2;
            const y = q.top + q.height / 2;
            if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) continue;
            const h = document.elementFromPoint(x, y);
            if (h && (h === e || e.contains(h))) stolen.push((n.textContent || n.getAttribute("aria-label") || n.tagName).trim().slice(0, 12));
          }
          return {
            name: (e.getAttribute("aria-label") || e.textContent || e.id).trim().slice(0, 16),
            w: r.width,
            h: r.height,
            hw: span(e, cx, cy, 1, 0),
            hh: span(e, cx, cy, 0, 1),
            // 整个露在外面（滚动区裁掉一截的不量）
            whole: mine(e, cx, r.top + 2) && mine(e, cx, r.bottom - 2),
            stolen,
          };
        });
    }, sel);

  /**
   * 看得见的比 32px 小（不然这条测不到东西）、点得到的到 32px（竖着；all 为真横着也要）、不盖住邻居。
   * small 为假：按钮本身就排到 32px 高（一行字的钮），不查「看得见的比 32px 小」。
   */
  function expect32(all0: Hit[], what: string, all = false, small = true) {
    const list = all0.filter((x) => x.whole);
    expect(list.length, what).toBeGreaterThan(0);
    for (const x of list) {
      if (small) expect(Math.min(x.w, x.h), `${what}「${x.name}」本来就够大`).toBeLessThan(32);
      expect(x.hh, `${what}「${x.name}」竖着点得到的`).toBeGreaterThanOrEqual(31.5);
      if (all) expect(x.hw, `${what}「${x.name}」横着点得到的`).toBeGreaterThanOrEqual(31.5);
      expect(x.stolen, `${what}「${x.name}」盖住了邻居`).toEqual([]);
    }
  }

  for (const size of SIZES) {
    it(`设置的「?」四边都到 32px（${size.width}×${size.height}）`, async () => {
      const page = await open(size);
      await page.click("#menubtn");
      await page.click('#menu [data-go="settings"]');
      await page.clock.runFor(600);
      await settle(page);
      expect32(await hits(page, "#p-settings .set-hint"), "设置", true);
      await page.close();
    }, 30_000);

    it(`新局页「指点」的「?」四边、开关上下到 32px（${size.width}×${size.height}）`, async () => {
      const page = await open(size);
      expect32(await hits(page, "#coach-help"), "指点的「?」", true);
      expect32(await hits(page, "#coach-sw"), "指点的开关");
      await page.close();
    }, 30_000);
  }

  it(`残局的「提示」上下到 32px（844×390）`, async () => {
    const page = await open({ width: 844, height: 390 }, { tab: "primer", mode: "puzzle", level: "adaptive" });
    await page.evaluate(() => window.__boardGamesPrimer.puzzle("page"));
    await deliver(page, [{ type: "puzzle", view: { level: PUZ.level, done: 12, own: 9, total: BANK.length, puzzle: PUZ, brk: false } }]);
    await page.clock.runFor(600);
    await settle(page);
    expect32(await hits(page, "#prdesk .pr-acts .chip"), "残局的签");
    await page.close();
  }, 30_000);

  it("启蒙课表里这一课的签上下到 32px（900×640）", async () => {
    const page = await open({ width: 900, height: 640 }, { tab: "primer", mode: "primer", game: "xiangqi" });
    await deliver(page, [PRIMER]);
    await page.evaluate(() => window.__boardGamesPrimer.open());
    await page.clock.runFor(600);
    await settle(page);
    expect32(await hits(page, "#primer-list .pr-acts .chip"), "课表的签");
    await page.close();
  }, 30_000);

  it("复盘这一手底下那一行字钮（摆出该走的、从这里接着走……）上下点得到 32px、不盖住邻居（900×640）", async () => {
    const page = await open({ width: 900, height: 640 }, { game: "xiangqi" });
    await page.evaluate(() => window.__boardGamesScene("xq-lose", { act: true }));
    for (let k = 0; k < 30 && !(await page.evaluate(() => (window.__boardGamesFeel?.finish?.(), document.getElementById("ledger").classList.contains("rv")))); k++) await page.clock.runFor(1000);
    await page.clock.runFor(600);
    await settle(page);
    expect32(await hits(page, ".rv-acts .ib:not([hidden])"), "复盘的字钮", false, false);
    await page.close();
  }, 60_000);
});
