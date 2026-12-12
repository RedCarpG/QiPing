// 复盘里一步步摆那条线（docs/board-games/review-line-design.md 方案 A）在真页面上走一遍：象棋「摆出该走的」、围棋「摆出该下的」、
// 五子棋争一手罚你的那条线。打开只摆第 1 手；右键、左键（和盘下的 ‹ ›）前进、后退；点小笺里那一行记谱跳到那一手；
// 象棋第 1 步有号、一颗子再走时前一步的号还在；收起以后左右键回到走对局。
// 覆盖 web/review/page.js「一步步摆的线」一节、web/main.js 复盘的键和盘下那一行。摆到第 k 手的盘面在 test/review-line-step.test.ts。
// 要无头 Chromium（Playwright）：装了才跑。时间一律用假时钟（pauseClock）。
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, NO_LIGHT, serveWeb, pw, type Page, type Browser } from "./dom-setup.js";
import { G9_LOSSES, G9_MARGIN, G9_MOVES, G9_SCORES } from "./go-g4-game.js";

type Msg = Record<string, unknown>;
declare const window: any;
declare const document: any;

const BASE = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, talkLevel: "normal", afterTalk: true };
const LEFT = { type: "left", available: true, left: { round: 4, day: 71, dayMax: 100, low: false, ready: true, level: "normal" } };

// 象棋：一局你执红的（同 test/screens/shoot-xq-review.mjs），第 15 步车九平八是大错
const iccs = (t: string) => (t.charCodeAt(0) - 97 + Number(t[1]) * 9) | ((t.charCodeAt(2) - 97 + Number(t[3]) * 9) << 7);
const XG = "h2e2 h9g7 h0g2 i9h9 i0h0 b9c7 c3c4 g6g5 h0h6 g7f5 g2e1 f5g7 b0c2 b7b3 a0b0 b3b0 h6h0 a9b9 g3g4 g5g4 h0h6 g7f5 b2b6 f5h6 e1g2 b9b6 e2e6 c7e6 c2a1 b6b1 e3e4 b1a1 g2e1 a1d1 e1g2 d1d0 e0e1 e6d4 e4e5 d4f3 e1f1 h7f7 e5f5 f3d2".split(" ").map(iccs);
const XS = [1, 1, 1, 3, 2, 25, 2, 13, 4, 14, -14, 3, 1, 11, -81, -81, -98, -98, -98, -98, -98, -99, -99, -99, -99, -99, -99, -99, -99, -99, -99, -99, -99, -99, -99, -99, -99, -99, -100, -100, -100, -100, -100, -100];
const XL = [6, 0, 0, 8, 6, 92, 95, 45, 38, 40, 113, 67, 3, 0, 499, 0, 438, 0, 74, 0, 0, 0, 840, 0, 512, 0, 174, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
const XREC = "20261117-214000-c3d4";
// 第 15 步该走的：车二平三 炮2退4 车三退一 炮8进4 车九进一 车1进1
const XLINE = "h6g6 b3b7 g6g5 h7h3 a0a1 a9a8".split(" ").map(iccs);
const XRECORD = {
  id: XREC,
  meta: { game: "xiangqi", mode: "play", level: "normal", you: "red", result: "her", reason: "mate", turns: XG.length, startedAt: new Date(2026, 10, 17, 21, 40).getTime(), endedAt: new Date(2026, 10, 17, 21, 58).getTime() },
  moves: XG.map((cell, k) => ({ cell, by: k % 2 ? "her" : "you", score: XS[k], diff: XL[k] })),
  talk: [],
};
// 围棋 9 路（同 test/screens/shoot-go-review.mjs），第 39 手是大错
const GREC = "20261117-214000-a9b9";
const GRECORD = {
  id: GREC,
  meta: { game: "go", size: 9, handicap: 0, komi: 7.5, mode: "play", level: "normal", you: "black", result: G9_MARGIN > 0 ? "you" : "her", margin: G9_MARGIN, dead: [], turns: G9_MOVES.length, startedAt: new Date(2026, 10, 17, 21, 40).getTime(), endedAt: new Date(2026, 10, 17, 22, 10).getTime() },
  moves: G9_MOVES.map((cell, k) => ({ cell, by: k % 2 ? "her" : "you", score: G9_SCORES[k], diff: k % 2 ? null : (G9_LOSSES[k] ?? null) })),
  talk: [],
};
// 五子棋（同 test/contest.dom.test.ts）：你执黑，第 7 手 C3 是大错
const C15 = "ABCDEFGHIJKLMNO";
const at15 = (n: string) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
const GOMOKU = ["H8", "G10", "H9", "H10", "L4", "I10", "C3", "J10"].map(at15);
const MREC = "20261128-210000-ab12";

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("复盘：一步步摆那条线（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    browser = (await launchBrowser(pw!.chromium)).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  const rv = (page: Page) => page.evaluate(() => window.__boardGames().review);
  /** 盘下那一行：‹、中间的数、›（数藏着是 null）。 */
  const slips = (page: Page) =>
    page.evaluate(() => {
      const s = document.getElementById("act-step");
      return [document.getElementById("act1").textContent, s.hidden ? null : s.textContent, document.getElementById("act2").textContent];
    });
  /** 小笺里那一行记谱：每一手的字、亮着的是哪一手、后面「第几 / 几」。 */
  const row = (page: Page) =>
    page.evaluate(() => {
      const r = document.querySelector("#rv-talk .rv-steps");
      if (!r) return null;
      const bs = [...r.querySelectorAll("button.step")];
      return { n: bs.length, on: bs.findIndex((b: any) => b.classList.contains("on")) + 1, at: r.querySelector(".at").textContent };
    });
  const key = async (page: Page, k: string) => {
    await page.focus("#board");
    await page.keyboard.press(k);
    await page.clock.runFor(30);
  };

  /** 从棋录打开一局（象棋、围棋），停到第 at 手，等「摆出该下的」出来（复盘的分析切片跑，假时钟走一点算一点）。 */
  async function openRecord(game: "xiangqi" | "go", at: number) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 780 } });
    await pauseClock(page, new Date("2026-11-28T21:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    const rec = game === "go" ? GRECORD : XRECORD;
    const prefs = game === "go" ? { ...BASE, game: "go", goSize: 9 } : { ...BASE, game: "xiangqi", xqSide: "red", sides: { xiangqi: "first" } };
    const rowOf = game === "go" ? { id: GREC, game: "go", size: 9, you: "black", result: GRECORD.meta.result, turns: G9_MOVES.length } : { id: XREC, game: "xiangqi", you: "red", result: "her", turns: XG.length };
    await page.evaluate(([p, l]: Msg[]) => [{ type: "prefs", prefs: p, talkLevel: "normal" }, l].forEach((m) => window.__deliver(m)), [prefs, LEFT]);
    await page.evaluate(
      ([r, rc]: Msg[]) =>
        [{ type: "records", offset: 0, total: 1, rows: [{ ...r, startedAt: (rc.meta as any).startedAt, mode: "play", level: "normal", herSaid: 0, youAsked: 0, reviewed: true }] }, { type: "record", record: rc }].forEach((m) => window.__deliver(m)),
      [rowOf, rec] as Msg[],
    );
    await page.click("#act1");
    await page.evaluate((k: number) => window.__boardGamesAt(k), at);
    for (let k = 0; k < 900 && (await page.evaluate(() => document.getElementById("rv-line").hidden)); k++) await page.clock.runFor(50);
    expect(await page.evaluate(() => document.getElementById("rv-line").hidden)).toBe(false);
    return page;
  }

  it("象棋：打开只摆第 1 步（有号）；右键、左键走这条线；点记谱跳过去；收起以后左右键走对局", async () => {
    const page = await openRecord("xiangqi", 15);
    // 复盘分析算出来的那条线多长随算得多深变：把该走的直接给成一条 6 步的（车走两步：车二平三 … 车三退一）
    expect(await page.evaluate((l: number[]) => window.__boardGamesLine(l), XLINE)).toBe(true);
    await page.click("#rv-line");
    await page.clock.runFor(30);
    let r = await rv(page);
    expect(r.show).toBe("line");
    expect(r.step).toBe(1);
    const n = r.steps as number;
    expect(n).toBe(6);
    expect((await page.evaluate(() => window.__boardGames().xqBoard)).marks).toEqual([{ n: 1, cur: true, gone: false }]);
    expect(await slips(page)).toEqual(["‹", `1 / ${n}`, "›"]);
    expect(await row(page)).toEqual({ n, on: 1, at: `第 1 / ${n} 步` });
    await key(page, "ArrowRight");
    await key(page, "ArrowRight");
    r = await rv(page);
    expect([r.at, r.step]).toEqual([15, 3]);
    // 摆到第 3 步：第 1 步的号还在（子走开了也留在那一点上）
    const marks = (await page.evaluate(() => window.__boardGames().xqBoard)).marks;
    expect(marks).toEqual([
      { n: 1, cur: false, gone: true },
      { n: 2, cur: false, gone: false },
      { n: 3, cur: true, gone: false },
    ]);
    expect(await slips(page)).toEqual(["‹", `3 / ${n}`, "›"]);
    await key(page, "ArrowLeft");
    expect((await rv(page)).step).toBe(2);
    // 盘下的 ‹ › 也走这条线
    await page.click("#act2");
    expect((await rv(page)).step).toBe(3);
    // 点小笺里的第 1 手
    await page.evaluate(() => document.querySelector("#rv-talk .rv-steps button.step").click());
    expect((await rv(page)).step).toBe(1);
    expect((await row(page))?.on).toBe(1);
    // 摆到头不走对局
    await key(page, "ArrowLeft");
    expect([(await rv(page)).at, (await rv(page)).step]).toEqual([15, 1]);
    // 收起：左右键回到走对局，盘下回到「‹ 上一步 下一步 ›」
    await page.click("#rv-line");
    await page.clock.runFor(30);
    expect(await slips(page)).toEqual(["‹ 上一步", null, "下一步 ›"]);
    await key(page, "ArrowRight");
    r = await rv(page);
    expect([r.at, r.show]).toEqual([16, null]);
    // 再打开：又从第 1 步摆
    await key(page, "ArrowLeft");
    await page.click("#rv-line");
    expect((await rv(page)).step).toBe(1);
    await page.close();
  }, 180_000);

  it("围棋：打开只摆第 1 手；右键、左键前进后退；收起以后左右键走对局", async () => {
    const page = await openRecord("go", 39);
    await page.click("#rv-line");
    await page.clock.runFor(30);
    let r = await rv(page);
    expect(r.step).toBe(1);
    const n = r.steps as number;
    expect(n).toBeGreaterThan(1);
    expect((await page.evaluate(() => window.__boardGames().goBoard)).shown.length).toBe(1);
    expect(await slips(page)).toEqual(["‹", `1 / ${n}`, "›"]);
    await key(page, "ArrowRight");
    expect((await rv(page)).step).toBe(2);
    expect((await page.evaluate(() => window.__boardGames().goBoard)).shown.length).toBe(2);
    expect(await row(page)).toEqual({ n, on: 2, at: `第 2 / ${n} 手` });
    await key(page, "ArrowLeft");
    expect((await rv(page)).step).toBe(1);
    await page.click("#rv-line");
    await page.clock.runFor(30);
    await key(page, "ArrowRight");
    r = await rv(page);
    expect([r.at, r.show]).toEqual([40, null]);
    await page.close();
  }, 180_000);

  it("五子棋：争一手罚你的那条线一手一手摆；收起以后左右键走对局", async () => {
    const page = await browser.newPage({ viewport: { width: 1200, height: 780 } });
    await pauseClock(page, new Date("2026-11-28T21:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await page.evaluate((p: Msg) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), { ...BASE, game: "gomoku", sides: { gomoku: "first", go: "first", xiangqi: "first" } });
    await page.evaluate((m: number[]) => (window.__boardGamesSetup(m, { you: "black" }), window.__boardGamesHush()), GOMOKU);
    await page.evaluate((id: string) => window.__deliver({ type: "record-id", id }), MREC);
    await page.evaluate(() => window.__boardGamesEnd({ youResigned: true }));
    for (let k = 0; k < 200 && !(await page.evaluate(() => window.__boardGames().review?.points)); k++) await page.clock.runFor(100);
    await page.evaluate(() => window.__boardGamesRetrySkip());
    await page.evaluate(() => (document.querySelector(`#rv-points .rv-slip > [data-turn="${(document.querySelectorAll("#rv-points .cell.tp")[1] as any).dataset.turn}"]`) as any).click());
    await page.evaluate((l: number[]) => window.__boardGamesContest(7, { overturned: false, reason: "bad", loss: 70, before: -30, line: l }), ["J10", "F10", "K10"].map(at15));
    await page.clock.runFor(50);
    let r = await rv(page);
    expect([r.show, r.step, r.steps]).toEqual(["punish", 1, 3]);
    expect(await slips(page)).toEqual(["‹", "1 / 3", "›"]);
    expect((await row(page))?.at).toBe("第 1 / 3 手");
    await key(page, "ArrowRight");
    await key(page, "ArrowRight");
    await key(page, "ArrowRight");
    expect((await rv(page)).step).toBe(3);
    await key(page, "ArrowLeft");
    expect((await rv(page)).step).toBe(2);
    // 纸签「收起」
    await page.evaluate(() => (document.querySelector(`#rv-points .rv-slip > [data-turn="${(document.querySelectorAll("#rv-points .cell.tp")[1] as any).dataset.turn}"]`) as any).click());
    await page.clock.runFor(30);
    await key(page, "ArrowRight");
    r = await rv(page);
    expect([r.at, r.show, r.steps]).toEqual([8, null, 0]);
    await page.close();
  }, 120_000);
});

