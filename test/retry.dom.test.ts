// 再想一手（docs/board-games/gufeng-refs.md §9.1 第一步）在真页面上走一遍：五子棋进复盘，停到你的大错那一手先让你再想（她先不讲），
// 试错一手她说不是、找对了她点头、那一行「想到了」不再出「争一手」；两次没找对摆该下的；「不想了」、点「争一手」都结束再想；往局也有。
// 判定本身在 test/retry.test.ts。覆盖 web/main.js「再想一手」一节。要无头 Chromium（Playwright）：装了才跑。时间一律用假时钟（pauseClock）。
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, NO_LIGHT, serveWeb, pw, type Page, type Browser } from "./dom-setup.js";

type Msg = Record<string, unknown>;
declare const window: any;
declare const document: any;

const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", sides: { gomoku: "first", go: "first", xiangqi: "first" } };
const C15 = "ABCDEFGHIJKLMNO";
const at15 = (n: string) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
// 你执黑：第 5 手 L4、第 7 手 C3 都是大错（没管她的二、三），第 8 手她活四
const GOMOKU = ["H8", "G10", "H9", "H10", "L4", "I10", "C3", "J10"].map(at15);
const REC = "20261128-210000-ab12";

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("再想一手（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    browser = (await launchBrowser(pw!.chromium)).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  const sent = (page: Page, type: string) => page.evaluate((t: string) => window.__sent.filter((m: Msg) => m.type === t), type);
  /** 转折点那几行字、点的样子、纸签上的字（没有是 null）。 */
  const rows = (page: Page) =>
    page.evaluate(() =>
      // 记谱里带点的那几手（转折点）：字是悬停的那一句（转折点整句）
      [...document.querySelectorAll("#rv-points .cell.tp")].map((li: any) => ({
        t: li.querySelector("button.mv").title,
        dot: li.querySelector(".dot").className.replace("dot ", ""),
        slip: ((b: any) => (b ? b.textContent.trim() || b.getAttribute("aria-label") : null))(document.querySelector(`#rv-points .rv-slip > [data-turn="${li.dataset.turn}"]`)),
      })),
    );
  /** 左边对话里复盘问她的那一块（她讲过的在这里，不在小笺里）。 */
  const leftTalk = (page: Page) => page.evaluate(() => document.getElementById("rvtalk").textContent);
  const talk = (page: Page) => page.evaluate(() => [...document.querySelectorAll("#rv-talk > *")].map((e: any) => e.textContent.trim()));

  /** 刚下完的一局（你认输）进复盘，等转折点出来。 */
  async function reviewLive() {
    const page = await browser.newPage({ viewport: { width: 1200, height: 860 } });
    await pauseClock(page, new Date("2026-11-28T21:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await page.evaluate((p: Msg) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), PREFS);
    await page.evaluate((m: number[]) => (window.__boardGamesSetup(m, { you: "black" }), window.__boardGamesHush()), GOMOKU);
    await page.evaluate((id: string) => window.__deliver({ type: "record-id", id }), REC);
    await page.evaluate(() => window.__boardGamesEnd({ youResigned: true }));
    for (let k = 0; k < 200 && !(await page.evaluate(() => window.__boardGames().review?.points)); k++) await page.clock.runFor(100);
    return page;
  }

  const retry = (page: Page) => page.evaluate(() => window.__boardGames().review.retry);
  /** 在第 turn 手试一手，等判完（分析切片跑，假时钟走一点算一点）。 */
  async function tryAt(page: Page, turn: number, cell: number) {
    const n0 = ((await retry(page))?.[turn]?.tries.length ?? 0) as number;
    await page.evaluate(([t, c]: number[]) => window.__boardGamesRetry(t, c), [turn, cell]);
    for (let k = 0; k < 600; k++) {
      const r = (await retry(page))?.[turn];
      if (r && r.state !== "judging" && r.tries.length > n0) return r;
      await page.clock.runFor(20);
    }
    throw new Error("没判完");
  }
  /** 插件那边一次只讲一句：把正等着的那一句（多半是总评）答了，后面的才叫得出来。 */
  async function answerPending(page: Page) {
    const t = await page.evaluate(() => window.__boardGames().review.pending);
    if (t !== null) await page.evaluate(([id, t]: [string, number]) => window.__deliver({ type: "review-her", id, turn: t, done: true, text: "这一局你漏了两手。", via: "model" }), [REC, t] as [string, number]);
    await page.clock.runFor(50);
  }
  const saidAt = async (page: Page, turn: number) => (await sent(page, "review-say")).filter((m: Msg) => m.turn === turn);

  it("停到大错那一手：退回你下之前、她先不讲；试错一手她说不是；找对了点头、「想到了」；她不自己讲，输入框里填好「这一手怎么样？」，回车才问", async () => {
    const page = await reviewLive();
    expect(await page.evaluate(() => window.__boardGames().review.points)).toEqual(["5bad", "7bad", "8near"]);
    await page.evaluate(() => window.__boardGamesAt(7));
    await answerPending(page);
    await page.clock.runFor(3000);
    expect((await retry(page))[7].state).toBe("ask");
    // 她问的一句（不再是灰色旁白）；棋盘上不另挂「换一手 · 点棋盘落子」
    expect(await talk(page)).toContain("再想想这一手？原来下在 C3。");
    expect(await page.evaluate(() => !!document.getElementById("rvhint"))).toBe(false);
    expect(await page.evaluate(() => document.getElementById("rv-line").title.split("\n")[0])).toBe("看该下的");
    // 还没试过：那一行的签是「重下」（以前是「争一手」）；她先不讲这一手
    expect((await rows(page)).map((r) => r.slip)).toEqual(["重下", "重下", null]);
    expect(await saidAt(page, 7)).toEqual([]);
    const r1 = await tryAt(page, 7, at15("H7"));
    expect(r1).toMatchObject({ state: "ask", tries: [{ move: at15("H7"), found: false }] });
    expect(await talk(page)).toContain("不是这儿，再想想。");
    // 试过一手：签换成「争一手」
    expect((await rows(page))[1].slip).toBe("争一手");
    const r2 = await tryAt(page, 7, at15("F10"));
    expect(r2.state).toBe("found");
    expect(await talk(page)).toContain("嗯，就是这儿。");
    expect((await rows(page))[1].slip).toBe("已找到");
    expect(await page.evaluate(() => document.getElementById("rv-line").title.split("\n")[0])).toBe("摆出该下的");
    await answerPending(page);
    await page.clock.runFor(8000); // 她两句之间隔 REVIEW_GAP_MS（5.2 秒）
    // 转折点不默认叫她讲：点小笺上的「问她这一手 ›」，左边对话的输入框里预先填好一句、上面写问的是哪一手，回车才问
    expect(await saidAt(page, 7)).toEqual([]);
    await page.click("#rv-askbtn");
    await page.clock.runFor(300);
    expect(await page.evaluate(() => ({ v: (document.getElementById("ask") as unknown as { value: string }).value, hint: document.getElementById("askmove").hidden ? null : document.getElementById("askmove-t").textContent }))).toEqual({ v: "这一手怎么样？", hint: "问的是第 7 手 C3" });
    await page.focus("#ask");
    await page.keyboard.press("Enter");
    expect((await sent(page, "review-ask")).filter((m: Msg) => m.turn === 7 && m.text === "这一手怎么样？").length).toBe(1);
    expect(await saidAt(page, 7)).toEqual([]);
    // 她答在左边对话里（问的哪一手先一行），右边小笺里没有
    await page.evaluate((id: string) => window.__deliver({ type: "review-her", id, turn: 7, ask: "这一手怎么样？", done: true, text: "这手没管我的三，后面就挡不住了。", via: "model" }), REC);
    await page.clock.runFor(100);
    const left = await page.evaluate(() => ({ hidden: document.getElementById("rvtalk").hidden, text: document.getElementById("rvtalk").textContent }));
    expect(left.hidden).toBe(false);
    expect(left.text).toContain("第 7 手 C3");
    expect(left.text).toContain("这手没管我的三");
    expect((await talk(page)).join("")).not.toContain("这手没管我的三");
    // 她不自己讲这一局：一直没叫过总评
    expect(await saidAt(page, 0)).toEqual([]);
    await page.close();
  }, 120_000);

  it("停在开局点「问她」：请她讲这一局（叫一次总评），讲过了这个钮就不出", async () => {
    const page = await reviewLive();
    await answerPending(page);
    await page.clock.runFor(3000);
    expect(await saidAt(page, 0)).toEqual([]);
    await page.evaluate(() => window.__boardGamesAt(0));
    await page.clock.runFor(100);
    expect(await page.evaluate(() => document.getElementById("rv-askbtn").title)).toBe("问她这一局怎么样");
    await page.click("#rv-askbtn");
    expect((await saidAt(page, 0)).map((m: Msg) => m.kind)).toEqual(["sum"]);
    await page.evaluate((id: string) => window.__deliver({ type: "review-her", id, turn: 0, done: true, text: "前面都好，输在没挡那个三。", via: "model" }), REC);
    await page.clock.runFor(100);
    expect(await page.evaluate(() => document.getElementById("rv-askbtn").hidden)).toBe(true);
    await page.close();
  }, 120_000);

  it("两次没找对：摆该下的、她报在哪；「争一手」照旧", async () => {
    const page = await reviewLive();
    await page.evaluate(() => window.__boardGamesAt(7));
    await tryAt(page, 7, at15("H7"));
    const r = await tryAt(page, 7, at15("E4"));
    expect(r.state).toBe("missed");
    expect(await page.evaluate(() => window.__boardGames().review.show)).toBe("line");
    expect((await talk(page)).some((t: string) => /^也不是。该下在 [A-O]\d+，我摆给你看。$/.test(t))).toBe(true);
    expect((await rows(page))[1].slip).toBe("争一手");
    await page.close();
  }, 120_000);

  it("再下原来那一手不算一次；「不想了」摆该下的、不再想", async () => {
    const page = await reviewLive();
    await page.evaluate(() => window.__boardGamesAt(7));
    await page.evaluate((c: number) => window.__boardGamesRetry(7, c), at15("C3"));
    expect((await retry(page))[7]).toEqual({ state: "ask", tries: [] });
    expect(await talk(page)).toContain("这就是原来那一手。");
    await page.click("#rv-line");
    expect((await retry(page))[7].state).toBe("gave");
    expect(await page.evaluate(() => window.__boardGames().review.show)).toBe("line");
    expect(await talk(page)).not.toContain("再想想这一手？原来下在 C3。");
    await page.close();
  }, 60_000);

  it("还在想时点「争一手」：不再想了，照争一手走；没想过时那枚签是「重下」，点了停到那一手", async () => {
    const page = await reviewLive();
    await page.evaluate(() => (document.querySelector(`#rv-points .rv-slip > [data-turn="${(document.querySelectorAll("#rv-points .cell.tp")[1] as any).dataset.turn}"]`) as any).click());
    expect(await page.evaluate(() => window.__boardGames().review.at)).toBe(7);
    expect((await retry(page))[7].state).toBe("ask");
    // 试过一手才有「争一手」
    await tryAt(page, 7, at15("H7"));
    await page.evaluate(() => (document.querySelector(`#rv-points .rv-slip > [data-turn="${(document.querySelectorAll("#rv-points .cell.tp")[1] as any).dataset.turn}"]`) as any).click());
    expect((await retry(page))[7].state).toBe("gave");
    expect((await rows(page))[1].slip).toBe("她在想");
    await page.close();
  }, 60_000);

  it("棋录里的旧局：没有争一手，再想一手照旧有；讲过的那句先收着", async () => {
    const page = await browser.newPage({ viewport: { width: 1200, height: 860 } });
    await pauseClock(page, new Date("2026-11-28T21:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await page.evaluate((p: Msg) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), PREFS);
    const rec = {
      id: "old1",
      talk: [],
      meta: { mode: "play", level: "normal", you: "black", result: "her", resigned: true, turns: GOMOKU.length },
      moves: GOMOKU.map((cell, k) => ({ cell, by: k % 2 ? "her" : "you", score: [0, -2, -3, -10, -40, -42, -85, -95][k], diff: [0, 0, 1, 0, 32, 0, 60, 0][k] })),
      review: { summary: "这一局你漏了两手。", points: { 7: "第 7 手该挡我的活三。" } },
    };
    await page.evaluate((r: Msg) => window.__deliver({ type: "record", record: r }), rec);
    await page.clock.runFor(200);
    await page.click("#act1");
    for (let k = 0; k < 100 && !(await page.evaluate(() => window.__boardGames().review?.points)); k++) await page.clock.runFor(100);
    await page.evaluate(() => window.__boardGamesAt(7));
    expect(await page.evaluate(() => window.__boardGames().review.contest)).toBe(null);
    expect((await retry(page))[7].state).toBe("ask");
    expect(await leftTalk(page)).not.toContain("第 7 手该挡我的活三。");
    await page.click("#rv-line");
    expect(await leftTalk(page)).toContain("第 7 手该挡我的活三。");
    await page.close();
  }, 60_000);
});
