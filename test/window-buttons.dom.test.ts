// 右上的收起、放大（主线接口 1.41：cirra.minimize / maximize / maximized / onMaximize，cirra-deskpet docs/plugin-windows.md §7）：
// 这台 Cirra 有才出按钮；点了叫主线；放大着时换成「还原」，双击上沿放大（主线发 onMaximize）按钮也跟着换。宽、中窗口都在 × 左边。
// 要无头 Chromium（Playwright）：装了才跑，没装（比如 CI）整组跳过。时间用 Playwright 的假时钟。光影关着。
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, NO_LIGHT, serveWeb, pw, type Browser, type Page } from "./dom-setup.js";

/* eslint-disable @typescript-eslint/no-explicit-any */
declare const window: any;
declare const document: any;

const BASE = `send: (m) => window.__sent.push(m), onMessage: (fn) => { window.__deliver = fn; }, drag() {}, close() {}, onPause() {}, onResume() {}`;
/** 老的 Cirra：没有收起、放大。 */
const OLD = `window.__sent = []; window.cirra = { ${BASE} };`;
/** 主线 1.41：有收起、放大；叫了记下来，放大由测试用 __setMax 模拟主线回的 onMaximize。 */
const NEW = `
  window.__sent = []; window.__calls = []; window.__max = false; window.__maxFns = [];
  window.__setMax = (on) => { window.__max = on; for (const f of window.__maxFns) f(on); };
  window.cirra = { ${BASE},
    minimize() { window.__calls.push("minimize"); },
    maximize() { window.__calls.push("maximize"); },
    maximized: () => window.__max,
    onMaximize(fn) { window.__maxFns.push(fn); return () => {}; } };
`;
let fake = NEW;
// 这几条测按钮本身，打开时放大关着；打开时放大的几条另给设置
const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "adaptive", adaptOffered: false, adaptSeen: true, game: "gomoku", openMax: false };

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("右上的收起、放大（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb(() => fake));
    browser = (await launchBrowser(pw!.chromium, { lit: false })).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  /** cached：本机记的「打开时放大」（localStorage 的 qiping-openmax，web/open-max.js 开窗头一刻读）；默认照 prefs 记好（老用户的样子），null 是没记过。 */
  async function open(which: string, size = { width: 1200, height: 780 }, prefs: Record<string, unknown> = PREFS, cached: string | null | undefined = undefined) {
    fake = which;
    const page = await browser.newPage({ viewport: size });
    const c = cached === undefined ? (prefs.openMax === false ? "0" : "1") : cached;
    if (c !== null) await page.addInitScript((v: string) => localStorage.setItem("qiping-openmax", v), c);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await pauseClock(page, new Date("2026-11-28T12:00:01"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await page.evaluate((p: unknown) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), prefs);
    await page.clock.runFor(300);
    return page;
  }
  const btns = (page: Page) =>
    page.evaluate(() => {
      const one = (id: string) => {
        const b = document.getElementById(id);
        const r = b.getBoundingClientRect();
        return { shown: !b.hidden && r.width > 0, icon: b.querySelector("use")?.getAttribute("href") ?? null, label: b.getAttribute("aria-label"), left: r.left, right: r.right, top: r.top, w: r.width };
      };
      // 左上那一簇里最靠右的，量音量按钮和它叠不叠
      const cluster = Math.max(...["menubtn", "kinds", "modeline"].map((id) => document.getElementById(id)).filter((e: any) => e.getClientRects().length).map((e: any) => e.getBoundingClientRect().right));
      return { vol: one("vol-btn"), min: one("nmin"), max: one("nmax"), close: one("nclose"), w: window.innerWidth, cluster };
    });

  it("老的 Cirra（没有 minimize / maximize）：不出这两个按钮，× 照旧", { timeout: 30_000 }, async () => {
    const page = await open(OLD);
    const b = await btns(page);
    expect(b.min.shown).toBe(false);
    expect(b.max.shown).toBe(false);
    expect(b.close.shown).toBe(true);
    await page.close();
  });

  it("有的：× 左边依次「音量」「收起」「放大」，点了叫主线；放大着换成「还原」，双击上沿放大、还原也跟着换", { timeout: 30_000 }, async () => {
    const page = await open(NEW);
    let b = await btns(page);
    expect(b.min.shown && b.max.shown).toBe(true);
    expect(b.vol.shown).toBe(true);
    expect(b.vol.right).toBeLessThanOrEqual(b.min.left + 1);
    expect(b.min.right).toBeLessThanOrEqual(b.max.left + 1);
    expect(b.max.right).toBeLessThanOrEqual(b.close.left + 1);
    expect(b.close.right).toBeLessThanOrEqual(b.w);
    expect(b.min.w).toBeGreaterThanOrEqual(32);
    expect(b.max).toMatchObject({ icon: "#wi-max", label: "放大窗口" });
    await page.click("#nmax");
    await page.click("#nmin");
    expect(await page.evaluate(() => window.__calls)).toEqual(["maximize", "minimize"]);
    // 主线说放大了（点按钮或双击上沿都是这一声）
    await page.evaluate(() => window.__setMax(true));
    b = await btns(page);
    expect(b.max).toMatchObject({ icon: "#wi-restore", label: "还原窗口" });
    await page.evaluate(() => window.__setMax(false));
    expect((await btns(page)).max).toMatchObject({ icon: "#wi-max", label: "放大窗口" });
    await page.close();
  });

  it("开的时候已经放大着（maximized() 是 true）：一开始就是「还原」；中窗口也在 × 左边、不出窗口，音量按钮不压左上那一簇", { timeout: 30_000 }, async () => {
    const page = await open(NEW.replace("window.__max = false", "window.__max = true"), { width: 900, height: 640 });
    const b = await btns(page);
    expect(b.max).toMatchObject({ shown: true, icon: "#wi-restore" });
    expect(b.min.shown).toBe(true);
    expect(b.max.right).toBeLessThanOrEqual(b.close.left + 1);
    expect(b.min.left).toBeGreaterThanOrEqual(0);
    expect(b.close.right).toBeLessThanOrEqual(b.w);
    // 音量按钮在收起左边，不压左上那一簇
    expect(b.vol.right).toBeLessThanOrEqual(b.min.left + 1);
    expect(b.vol.left).toBeGreaterThanOrEqual(b.cluster);
    await page.close();
  });

  /** 存设置的那几条 prefs 消息里 openMax 的值。 */
  const savedOpenMax = (page: Page) => page.evaluate(() => window.__sent.filter((m: any) => m.type === "prefs").map((m: any) => m.prefs.openMax));
  const openMaxRadio = (page: Page) =>
    page.evaluate(() => ({
      shown: !document.getElementById("openmax-row").hidden,
      on: [...document.querySelectorAll("[data-openmax]")].find((b: any) => b.getAttribute("aria-checked") === "true")?.dataset.openmax ?? null,
    }));

  it("打开时放大：没设过就开，开窗头一刻（不等设置）叫一次 maximize，读到设置后不再叫；设置里那一行是「开」", { timeout: 30_000 }, async () => {
    const { openMax: _, ...prefs } = PREFS;
    const page = await open(NEW, undefined, prefs, null);
    expect(await page.evaluate(() => window.__calls)).toEqual(["maximize"]);
    expect(await page.evaluate(() => localStorage.getItem("qiping-openmax"))).toBe("1");
    expect(await openMaxRadio(page)).toEqual({ shown: true, on: "on" });
    // 再来一次设置（比如别处改了设置）不再叫
    await page.evaluate((p: unknown) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), prefs);
    expect(await page.evaluate(() => window.__calls)).toEqual(["maximize"]);
    await page.close();
  });

  it("打开时放大：窗口变大以前什么都不画，变大那一帧放出来；一直没变大的 400 毫秒后也放出来", { timeout: 30_000 }, async () => {
    const { openMax: _, ...prefs } = PREFS;
    const shown = (page: Page) => page.evaluate(() => window.getComputedStyle(document.getElementById("boot")).visibility === "visible");
    const load = async () => {
      fake = NEW;
      const page = await browser.newPage({ viewport: { width: 1200, height: 780 } });
      await pauseClock(page, new Date("2026-11-28T12:00:01"));
      await page.goto(base);
      await page.waitForFunction(() => !!window.__deliver);
      return page;
    };
    let page = await load();
    expect(await shown(page)).toBe(false);
    expect(await page.evaluate(() => window.getComputedStyle(document.documentElement).backgroundImage)).toBe("none");
    expect(await page.evaluate(() => window.getComputedStyle(document.documentElement).colorScheme)).toBe("light");
    await page.setViewportSize({ width: 1600, height: 900 });
    await page.waitForFunction(() => !document.documentElement.dataset.openMax);
    expect(await shown(page)).toBe(true);
    await page.close();
    page = await load();
    await page.evaluate((p: unknown) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), prefs);
    expect(await shown(page)).toBe(false);
    await page.clock.runFor(450);
    expect(await page.evaluate(() => document.documentElement.dataset.openMax ?? null)).toBe(null);
    await page.close();
  });

  it("打开时放大关着、或开窗时已经放大着：不叫", { timeout: 30_000 }, async () => {
    let page = await open(NEW);
    expect(await page.evaluate(() => window.__calls)).toEqual([]);
    expect((await openMaxRadio(page)).on).toBe("off");
    await page.close();
    const { openMax: _, ...prefs } = PREFS;
    page = await open(NEW.replace("window.__max = false", "window.__max = true"), undefined, prefs);
    expect(await page.evaluate(() => window.__calls)).toEqual([]);
    await page.close();
  });

  it("本机记的是开、设置是关（记的过时了）：开窗头一刻放大，读到设置后还原，本机改记成关", { timeout: 30_000 }, async () => {
    const page = await open(NEW, undefined, PREFS, "1");
    expect(await page.evaluate(() => window.__calls)).toEqual(["maximize", "maximize"]);
    expect(await page.evaluate(() => localStorage.getItem("qiping-openmax"))).toBe("0");
    await page.close();
  });

  it("放大以后你还原了：记成关（下回小窗打开），设置跟着变；再放大又记成开", { timeout: 30_000 }, async () => {
    const { openMax: _, ...prefs } = PREFS;
    const page = await open(NEW, undefined, prefs);
    await page.evaluate(() => window.__setMax(true));
    expect(await savedOpenMax(page)).not.toContain(false);
    await page.evaluate(() => window.__setMax(false));
    expect((await savedOpenMax(page)).at(-1)).toBe(false);
    expect((await openMaxRadio(page)).on).toBe("off");
    await page.evaluate(() => window.__setMax(true));
    expect((await savedOpenMax(page)).at(-1)).toBe(true);
    expect((await openMaxRadio(page)).on).toBe("on");
    await page.close();
  });

  it("设置里点「关」存下来；老的 Cirra 不出这一行、不叫", { timeout: 30_000 }, async () => {
    const { openMax: _, ...prefs } = PREFS;
    let page = await open(NEW, undefined, prefs);
    await page.evaluate(() => (document.querySelector('[data-openmax="off"]') as any).click());
    expect((await savedOpenMax(page)).at(-1)).toBe(false);
    expect((await openMaxRadio(page)).on).toBe("off");
    await page.close();
    page = await open(OLD, undefined, prefs);
    expect((await openMaxRadio(page)).shown).toBe(false);
    expect(await page.evaluate(() => window.__calls)).toBe(undefined);
    await page.close();
  });
});
