// 复盘页底那一行：引擎还在逐手分析时写「分析中」加三个跳的点（不写几 / 几，不说成她在看），算完了就没有；
// 不要这一局了（开新的一局）复盘和分析一起停。只拿 9 路那一盘（test/go-g4-game.ts）开头两手：三个局面一下就算完，
// 机器慢也不超时。假时钟停着时分析的切片不跑，所以刚打开复盘一定还在算。
// 样子看 test/screens/shoot-go-review.mjs（真时钟）。
// 覆盖 web/review/page.js 的 setNote、web/review/index.js 的 dropReview。要无头 Chromium（Playwright）：装了才跑。时间一律用假时钟（pauseClock）。
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, NO_LIGHT, serveWeb, pw, type Browser } from "./dom-setup.js";
import { G9_MOVES, G9_SCORES } from "./go-g4-game.js";

type Msg = Record<string, unknown>;
declare const window: any;
declare const document: any;

// 执子钉成你执黑：随机到她先手时，开新局以后她的搜索会在停着的假时钟下跑（按时间收尾的搜不完），拖到超时
const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "go", goSize: 9, sides: { go: "first" } };
const MOVES = G9_MOVES.slice(0, 2);
const REC = {
  id: "20261117-214000-a9b9",
  meta: { game: "go", size: 9, handicap: 0, komi: 7.5, mode: "play", level: "normal", you: "black", result: "her", margin: -18.5, dead: [], turns: MOVES.length },
  moves: MOVES.map((cell, k) => ({ cell, by: k % 2 ? "her" : "you", score: G9_SCORES[k], diff: null })),
  talk: [],
};

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("复盘页底的分析进度（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    browser = (await launchBrowser(pw!.chromium)).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  // 开一页、交给它这一局的记录（直接进复盘）；时钟没走，分析还没动
  async function openReview() {
    const page = await browser.newPage({ viewport: { width: 1200, height: 860 } });
    await pauseClock(page, new Date("2026-11-28T21:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await page.evaluate((p: Msg) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), PREFS);
    await page.evaluate((r: Msg) => window.__deliver({ type: "record", record: r }), REC);
    return page;
  }
  const state = (page: Awaited<ReturnType<typeof openReview>>) =>
    page.evaluate(() => {
      const n = document.getElementById("rv-note");
      const rv = window.__boardGames().review;
      return {
        left: rv ? rv.n + 1 - rv.analyzed : null,
        note: { busy: n.classList.contains("busy"), dots: n.querySelectorAll(".think i").length, text: n.textContent.trim() },
      };
    });

  it("算着时页底空着（「分析中…」只写在这一手的标签上），算完了也没有，不写「她在看这一局」", async () => {
    const page = await openReview();
    const busy = await state(page);
    expect(busy.left).toBeGreaterThan(0);
    expect(busy.note).toEqual({ busy: true, dots: 0, text: "" });
    for (let k = 0; k < 100 && (await state(page)).left! > 0; k++) await page.clock.runFor(100);
    await page.clock.runFor(100);
    expect(await state(page)).toEqual({ left: 0, note: { busy: false, dots: 0, text: "" } });
    expect(await page.evaluate(() => document.getElementById("p-review").textContent)).not.toContain("她在看这一局");
    await page.close();
  }, 60_000);

  it("算着时开新的一局，复盘和分析都停", async () => {
    const page = await openReview();
    expect((await state(page)).note.busy).toBe(true);
    await page.evaluate(() => window.__deliver({ type: "start", by: "page", game: "go" }));
    await page.clock.runFor(300);
    expect(await page.evaluate(() => window.__boardGames().review)).toBe(null);
    expect((await state(page)).note.busy).toBe(false);
    await page.close();
  }, 60_000);
});
