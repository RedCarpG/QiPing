// 菜单里的「战绩」页（web/score-view.js、web/css/pages.css「战绩页」）：三种棋各一段，棋种小印挂在标题左边外面，
// 连胜前一道竖线、连着胜了两局起朱色，走势里胜在线上面、负在线下面，最下面一行总计；没下过时是空状态。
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

const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", primerSeen: { xiangqi: true, go: true } };
const wdl = (you: number, her: number, draw = 0) => ({ you, her, draw });
const STATS = {
  levels: { easy: wdl(4, 1), normal: wdl(11, 7, 1) },
  guide: wdl(3, 2),
  streak: 3,
  bestStreak: 5,
  go: { 9: { levels: { normal: wdl(5, 8) }, streak: 1, bestStreak: 2 } },
  xiangqi: { levels: { normal: wdl(0, 0) }, streak: 0, bestStreak: 0 },
};
const T0 = Date.parse("2026-12-01T10:00:00+08:00");
const ROWS = ["you", "her", "draw", "you"].map((result, k) => ({ id: `r${k}`, game: "gomoku", startedAt: T0 - k * 3600e3, mode: "play", level: "normal", you: "black", result, turns: 20 + k, herSaid: 0, youAsked: 0, reviewed: false }));

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("战绩页（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    browser = (await launchBrowser(pw!.chromium, { lit: false })).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  }, 30_000);

  const deliver = (page: Page, ms: Msg[]) => page.evaluate((list: Msg[]) => list.forEach((m) => window.__deliver(m)), ms);
  async function open(more: Msg[]) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 780 } });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await pauseClock(page, new Date("2026-12-01T12:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await deliver(page, [{ type: "prefs", prefs: PREFS, talkLevel: "normal" }, ...more]);
    await page.clock.runFor(300);
    await openPage(page, "stats");
    await page.clock.runFor(300);
    // 进这一页时要一次棋录：这里当插件答回来
    await deliver(page, [{ type: "records", offset: 0, total: ROWS.length, rows: ROWS }]);
    await page.clock.runFor(300);
    return page;
  }

  it("三种棋各一段：数、连胜、走势、最下面的总计；进这一页时要一次棋录", async () => {
    const page = await open([{ type: "stats", stats: STATS }]);
    const r = await page.evaluate(() => {
      const box = document.getElementById("score");
      const kinds = [...box.querySelectorAll(".score-kind")];
      const cells = (sec: any) => [...sec.querySelectorAll(".score-cell")].map((c: any) => `${c.querySelector("dt").textContent}=${c.querySelector("dd").textContent}`);
      const gomoku = kinds[0];
      const seal = gomoku.querySelector(".score-seal").getBoundingClientRect();
      const name = gomoku.querySelector(".score-h > span:last-child").getBoundingClientRect();
      const rate = gomoku.querySelector(".score-cell.rate dt").getBoundingClientRect();
      const page = document.getElementById("p-stats").getBoundingClientRect();
      const menu = document.querySelector('#menu [data-go="stats"]').getBoundingClientRect();
      const marks = [...gomoku.querySelectorAll(".score-trend circle")].map((c: any) => `${c.getAttribute("class")}:${Math.sign(Number(c.getAttribute("cy")) - Number(gomoku.querySelector(".score-trend .base").getAttribute("y1")))}`);
      const streak = gomoku.querySelector(".score-cell.streak");
      const rule = getComputedStyle(gomoku.querySelector(".score-row"), "::before");
      return {
        shown: !document.getElementById("p-stats").hidden,
        names: kinds.map((k: any) => k.querySelector(".score-h").textContent),
        gomoku: cells(gomoku),
        go: cells(kinds[1]),
        xiangqi: kinds[2].textContent,
        hot: [streak.classList.contains("hot"), kinds[1].querySelector(".score-cell.streak").classList.contains("hot")],
        hotColor: getComputedStyle(streak.querySelector("dd")).color !== getComputedStyle(gomoku.querySelector(".score-cell.rate dd")).color,
        rule: rule.borderLeftStyle,
        marks,
        sealLeftOfName: seal.right <= name.left,
        nameAlignsWithNumbers: Math.abs(name.left - rate.left) < 1.5,
        sealInsidePage: seal.left >= page.left,
        sealClearOfMenu: seal.left >= menu.right,
        last: box.lastElementChild.className,
        total: box.querySelector(".score-total").textContent,
        asked: window.__sent.filter((m: any) => m.type === "records").length,
      };
    });
    expect(r.shown).toBe(true);
    expect(r.names).toEqual(["五五子棋", "围围棋", "象象棋"]);
    expect(r.gomoku).toEqual(["胜率=63%", "局数=24", "胜=15", "负=8", "和=1", "连胜=3最长 5", "近 4 局="]);
    expect(r.go.slice(0, 6)).toEqual(["胜率=38%", "局数=13", "胜=5", "负=8", "和=0", "连胜=1最长 2"]);
    expect(r.go[6]).toBe("走势=暂无记录");
    expect(r.xiangqi).toContain("还没下过");
    expect(r.hot).toEqual([true, false]);
    expect(r.hotColor).toBe(true);
    expect(r.rule).toBe("solid");
    // 旧的在左：胜在线上面（-1）、负在线下面（1）、和压在线上（0）
    expect(r.marks).toEqual(["w:-1", "d:0", "l:1", "w:-1"]);
    expect(r).toMatchObject({ sealLeftOfName: true, nameAlignsWithNumbers: true, sealInsidePage: true, sealClearOfMenu: true });
    expect(r.last).toBe("score-total");
    expect(r.total).toBe("共37局20胜16负1和");
    expect(r.asked).toBeGreaterThanOrEqual(1);
    await page.close();
  }, 60_000);

  it("一局都没下过：一句话和「开一局」，点了收起菜单回到新局页", async () => {
    const page = await open([{ type: "stats", stats: { levels: {}, guide: wdl(1, 0), streak: 0, bestStreak: 0 } }]);
    expect(await page.textContent("#score")).toBe("暂无战绩，下完一局后显示在这里。开一局");
    await page.click("#score .score-new");
    await page.clock.runFor(300);
    expect(await page.evaluate(() => document.getElementById("menu").hidden)).toBe(true);
    await page.close();
  }, 60_000);
});
