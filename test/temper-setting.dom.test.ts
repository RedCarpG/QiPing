// 设置「棋伴」里的「性子」（docs/board-games/f4-design.md §2.8）：默认「随她」，换成「收着」存进偏好；新局页上不出。
// 神色小印：带着性子的那一局印她局里的情绪（印法照 data-temper 换）。
// 覆盖 web/main.js（renderSettings 的性子、renderHerline）、web/index.html、web/css/table.css。
// 要无头 Chromium（Playwright）：装了才跑，没装（比如 CI）整组跳过。时间一律用 Playwright 的假时钟（pauseClock）。
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { openPage } from "./helpers.js";
import { pauseClock, NO_LIGHT, serveWeb, pw, type Page, type Browser } from "./dom-setup.js";

type Msg = Record<string, unknown>;
declare const window: any;
declare const document: any;
declare const getComputedStyle: any;

const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "adaptive", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", primerSeen: { xiangqi: true, go: true } };
const WIDE = { width: 1200, height: 780 };

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("设置里的「性子」（页面）", () => {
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
    const page = await browser.newPage({ viewport: WIDE });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await pauseClock(page, new Date("2026-12-01T12:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await deliver(page, [{ type: "prefs", prefs: { ...PREFS, ...prefs }, talkLevel: "normal" }]);
    await page.clock.runFor(300);
    return page;
  }
  const look = (page: Page) =>
    page.evaluate(() => ({
      on: document.querySelector('[data-temper][aria-checked="true"]')?.dataset.temper ?? null,
      note: document.getElementById("temper-note").textContent,
      inSheet: !!document.querySelector("#sheet [data-temper]"),
    }));

  it("设置里默认随她、说明写她带点脾气；新局页上没有这一行", async () => {
    const page = await open();
    await openPage(page, "settings");
    await page.clock.runFor(300);
    const r = await look(page);
    expect(r).toMatchObject({ on: "her", inSheet: false });
    expect(r.note).toContain("脾气");
    expect(await page.isVisible('[data-temper="calm"]')).toBe(true);
    await page.close();
  });

  it("换成收着：存进偏好，说明跟着换", async () => {
    const page = await open();
    await openPage(page, "settings");
    await page.clock.runFor(300);
    await page.click('[data-temper="calm"]');
    await page.clock.runFor(200);
    expect((await look(page)).on).toBe("calm");
    expect((await look(page)).note).toContain("不带情绪");
    const saved = await page.evaluate(() => window.__sent.filter((m: any) => m.type === "prefs").map((m: any) => m.prefs.temper));
    expect(saved.at(-1)).toBe("calm");
    await page.close();
  });

  it("神色小印的四种印法：急白文、上头破边、沉墨色淡，得意照朱文", async () => {
    const page = await open();
    const look = await page.evaluate(() => {
      const el = document.getElementById("herline-mood");
      const out: Record<string, { bg: string; border: string; op: string }> = {};
      for (const m of ["得意", "急", "上头", "沉"]) {
        el.dataset.temper = m;
        const cs = getComputedStyle(el);
        out[m] = { bg: cs.backgroundColor, border: cs.borderTopStyle, op: cs.opacity };
      }
      return out;
    });
    expect(look.急.bg).not.toBe(look.得意.bg);
    expect(look.上头.border).toBe("dashed");
    expect(look.得意.border).toBe("solid");
    expect(Number(look.沉.op)).toBeLessThan(1);
    await page.close();
  });
});
