// 五子棋指点：点一下落一手，整页重画的次数压得住（每次重画都要整页排版，指点里一手以前要重画七八次）；
// 右边记谱着法没变时不拆不建（还是同一个节点），着法变了才重画。
// 要无头 Chromium（Playwright）：装了才跑。时间一律用假时钟（pauseClock）。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, NO_LIGHT, serveWeb, pw, type Page, type Browser, stageScale } from "./dom-setup.js";

type Msg = Record<string, unknown>;
declare const window: any;
declare const document: any;

const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "guide", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", sides: { gomoku: "first", go: "first", xiangqi: "first" } };
const C15 = "ABCDEFGHIJKLMNO";
const at15 = (n: string) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
const OPENING = ["H8", "H9", "I7", "G9"].map(at15);

// 数真的画了的 render()（攒着时叫的只记一笔，不算）
const RENDER_FROM = "function render() {\n  if (renderHeld) {\n    renderOwed = true;\n    return;\n  }";
const RENDER_TO = `${RENDER_FROM}\n  window.__renders = (window.__renders || 0) + 1;`;

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("五子棋指点：落一手少重画（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    browser = (await launchBrowser(pw!.chromium)).browser;
  }, 60_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  async function open() {
    const page = await browser.newPage({ viewport: { width: 1200, height: 780 } });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await pauseClock(page, new Date("2026-12-11T21:00:01+08:00"));
    const src = readFileSync(join(__dirname, "..", "web", "main.js"), "utf8");
    expect(src).toContain(RENDER_FROM);
    await (page as any).route("**/main.js", (route: any) => route.fulfill({ contentType: "text/javascript", body: src.replace(RENDER_FROM, RENDER_TO) }));
    // 拦不拦不是这一条要看的：尺子放到不拦（拦下以后的重画另算）
    const gp = readFileSync(join(__dirname, "..", "web", "gomoku-play.js"), "utf8");
    expect(gp).toContain("const CONFIRM_DIFF = 35;");
    await (page as any).route("**/gomoku-play.js", (route: any) => route.fulfill({ contentType: "text/javascript", body: gp.replace("const CONFIRM_DIFF = 35;", "const CONFIRM_DIFF = 999;") }));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await page.evaluate((m: Msg) => window.__deliver(m), { type: "prefs", prefs: PREFS, talkLevel: "normal" });
    await page.evaluate((m: number[]) => (window.__boardGamesSetup(m, { you: "black", mode: "guide" }), window.__boardGamesHush()), OPENING);
    // 这个局面的分析先算完（点下去以后只等「下了以后」那一次）
    await page.clock.runFor(3000);
    return page;
  }
  const snap = (page: Page) => page.evaluate(() => window.__boardGames());
  const renders = (page: Page) => page.evaluate(() => window.__renders as number);

  it("点一下到子落定最多重画两次（点下去、落定）；记谱没变是同一个节点，落了一手才换", async () => {
    const page = await open();
    expect((await snap(page)).moves).toBe(4);
    const list0 = await page.evaluate(() => {
      window.__list0 = document.querySelector("#gopanel ol");
      return !!window.__list0;
    });
    expect(list0).toBe(true);
    // 记谱没变：再画几次还是那个节点
    const r = await renders(page);
    await page.evaluate(() => (window.__boardGamesMood(null), window.__boardGamesMood(null)));
    expect((await renders(page)) - r).toBe(2);
    expect(await page.evaluate(() => document.querySelector("#gopanel ol") === window.__list0)).toBe(true);
    const cell = at15("F9");
    const [x, y] = await page.evaluate((c: number) => window.__boardGamesPointOf(c), cell);
    const box = (await page.locator("#board").boundingBox())!;
    const r0 = await renders(page);
    const k = await stageScale(page);
    await page.mouse.click(box.x + x * k, box.y + y * k);
    for (let k = 0; k < 300 && (await snap(page)).moves === 4 && !(await snap(page)).slip; k++) await page.clock.runFor(10);
    const s = await snap(page);
    expect(s.slip).toBe(false);
    expect(s.moves).toBe(5);
    expect((await renders(page)) - r0).toBeLessThanOrEqual(2);
    expect(await page.evaluate(() => document.querySelector("#gopanel ol") === window.__list0)).toBe(false);
    expect(await page.evaluate(() => document.querySelector("#gopanel ol").textContent as string)).toContain("F9");
    await page.close();
  }, 60_000);
});
