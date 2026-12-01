// 游历的底子（docs/board-games/journey-cards-redesign.md §2）在真页面上走一遍：出发先挑一张（卡上「初」的小签、「磨过以后」）、
// 茶歇四枚签（补干粮、讨悔棋、磨一张、去一张、什么都不要；磨、去点开才摆卡）、进关前的赌注（点一格先问一页，Esc 回地图）、下了赌注过关四选一、没过那一页写干粮；
// 存档里 v1 的旧一趟茶歇还是二选一、点一格直接进。状态机的规矩在 journey-rations.test.ts。
// 要无头 Chromium（Playwright）：装了才跑，没装（比如 CI）整组跳过。时间用 Playwright 的假时钟。光影关着。
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as J from "../src/journey.js";
import { cardsOf } from "../web/journey/cards.js";
import { finishLevel, wagerFor, type Run } from "../web/journey/run.js";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, NO_LIGHT, serveWeb, pw, type Page, type Browser } from "./dom-setup.js";

type Msg = Record<string, unknown>;
/* eslint-disable @typescript-eslint/no-explicit-any */
declare const window: any;
declare const document: any;

const WIDE = { width: 1200, height: 780 };
const NARROW = { width: 380, height: 620 };
const STAGE = 2;
const KIT = { gomoku: J.GOMOKU_KIT, xiangqi: J.XIANGQI_KIT, go: J.GO_KIT } as const;
type Game = keyof typeof KIT;

const O = { at: 0, stage: STAGE, seed: () => 11 };
const GOMOKU = cardsOf("gomoku");
const nameOf = (id: string) => GOMOKU.find((c) => c.id === id)!.name;
/** 一趟（五子棋的卡都解锁了）：刚开（停在出发挑一张）。 */
function fresh() {
  const d = J.emptyJourney();
  d.stats = { ...d.stats, walked: 3, cleared: 1 };
  d.unlocked = GOMOKU.map((c) => c.id).filter((id) => id !== "grudge");
  J.handle(d, { type: "journey-start", serious: 0 }, O);
  return d;
}
/** 上了地图（出发那一次都不要），手上摆几张卡。 */
function onMap(more: Partial<Run> = {}) {
  const d = fresh();
  J.handle(d, { type: "journey-pick", id: null, drop: null }, O);
  d.active = { ...d.active!, ...more };
  return d;
}

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("游历的底子：出发先挑一张、茶歇三样、赌注、干粮（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    browser = (await launchBrowser(pw!.chromium, { lit: false })).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  const deliver = (page: Page, ms: Msg[]) => page.evaluate((list) => list.forEach((m: Msg) => window.__deliver(m)), ms);
  async function open(d: J.JourneyData, size = WIDE) {
    const page = await browser.newPage({ viewport: size });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await pauseClock(page, new Date("2026-11-24T12:00:01"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    const prefs = { ...NO_LIGHT, collapsed: false, tab: "primer", mode: "journey", level: "adaptive", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", primerSeen: { xiangqi: true, go: true } };
    await deliver(page, [{ type: "prefs", prefs, talkLevel: "normal" }]);
    await deliver(page, [{ type: "journey", game: "gomoku", view: { ...J.journeyView(d, STAGE, J.GOMOKU_KIT), last: null } }]);
    await page.evaluate(() => window.__boardGamesPrimer.journey("gomoku"));
    await page.clock.runFor(300);
    return page;
  }
  /** 页面上那一块现在的样子。 */
  const look = (page: Page) =>
    page.evaluate(() => {
      const box = document.getElementById("primer-list");
      const text = (sel: string) => [...box.querySelectorAll(sel)].map((e: any) => e.textContent);
      return {
        title: box.querySelector(".pr-title")?.textContent ?? "",
        buttons: [...box.querySelectorAll("button:not([disabled])[data-k]")].map((b: any) => b.getAttribute("aria-label") ?? b.textContent) as string[],
        cards: text(".jr-card .jr-name") as string[],
        grades: text(".jr-grade") as string[],
        fineGrades: text(".jr-grade.fine") as string[],
        ups: text(".jr-up") as string[],
        cols: text(".jr-tea h4") as string[],
        food: [...box.querySelectorAll(".jr-food")].map((f: any) => `${f.querySelectorAll("i.on").length}/${f.querySelectorAll("i").length}`),
        all: box.textContent as string,
        wide: box.scrollWidth > box.clientWidth + 1,
        side: (document.querySelector(".jr-foodline")?.textContent ?? "") as string,
      };
    });
  const sent = (page: Page) => page.evaluate(() => window.__sent.filter((m: Msg) => String(m.type).startsWith("journey-") && m.type !== "journey-open") as Msg[]);
  /** 点列表里写着这几个字的那个按钮。 */
  const clickText = (page: Page, t: string) =>
    page.evaluate((txt) => {
      const b = [...document.querySelectorAll("#primer-list button")].find((x: any) => x.textContent === txt) as any;
      b.click();
    }, t);
  const clickSel = (page: Page, sel: string) => page.evaluate((q) => (document.querySelector(q) as any).click(), sel);

  it("出发先挑一张：三张卡，能磨的右上一枚「初」、卡底写「磨过以后」；点一张发 journey-pick", { timeout: 60_000 }, async () => {
    const d = fresh();
    const offer = (d.active!.offer as { cards: string[] }).cards;
    const page = await open(d);
    const v = await look(page);
    expect(v.title).toBe("出发 · 先挑一张带上");
    expect(v.cards).toHaveLength(3);
    const canHone = offer.filter((id) => GOMOKU.find((c) => c.id === id)?.fine).length;
    expect(v.grades).toEqual(Array(canHone).fill("初"));
    expect(v.ups).toHaveLength(canHone);
    expect(v.buttons.at(-1)).toBe("都不要");
    expect(v.wide).toBe(false);
    // 底下只一行按键；规矩折起来（走过几趟了：关着）
    const foot = await page.evaluate(() => ({
      keys: document.querySelector("#primer-list .jr-pick-foot .jr-keys")?.textContent,
      fold: document.querySelector("#primer-list .jr-pick details.jr-fold summary")?.textContent,
      open: (document.querySelector("#primer-list .jr-pick details.jr-fold") as any)?.open,
    }));
    expect(foot).toEqual({ keys: "带着 0 / 5 张 · ←→ 挑 · 回车 拿 · Esc 都不要", fold: "挑卡的规矩", open: false });
    await clickSel(page, "#primer-list button.jr-card");
    expect(await sent(page)).toEqual([{ type: "journey-pick", id: offer[0], drop: null, game: "gomoku" }]);
    await page.close();
    // 头一趟：规矩打开着
    const first = fresh();
    first.stats = { ...first.stats, walked: 0, cleared: 0 };
    const p2 = await open(first);
    expect(await p2.evaluate(() => (document.querySelector("#primer-list .jr-pick details.jr-fold") as any).open)).toBe(true);
    await p2.close();
  });

  it("茶歇四枚签：补干粮、讨悔棋直接发；磨、去点开才摆卡（只列能磨的），各发各的消息；「回茶桌」收起；磨过的卡是朱底的「精」", { timeout: 90_000 }, async () => {
    const tea = (more: Partial<Run>) => onMap({ cards: ["first", "double", "roomy", "blind"], rations: 2, phase: "tea", offer: { kind: "tea" }, ...more });
    let page = await open(tea({}));
    let v = await look(page);
    expect(v.title).toBe("茶歇");
    expect(v.cols).toEqual(["补一份干粮", "讨一次悔棋", "磨一张卡", "去一张卡"]);
    expect(v.food[0]).toBe("2/3");
    // 签上不摆卡；墨滴里的茶室在底下
    expect(v.cards).toEqual([]);
    expect(v.buttons).toEqual(["补一份干粮：现在 2 份，最多 3 份", "讨一次悔棋：这一趟多一次悔棋，哪一关用都行", "磨一张卡：能磨 3 张 · 初 → 精", "去一张卡：手上 4 张 · 腾位置、甩诅咒", "什么都不要"]);
    const art = await page.evaluate(() => {
      const a = document.querySelector("#primer-list .jr-tea-art") as any;
      return { room: a?.dataset.room, mask: !!a?.querySelector("svg mask"), img: a?.querySelector("image")?.getAttribute("href") };
    });
    expect(art.mask).toBe(true);
    expect(art.img).toBe(art.room);
    expect(["img/tea-room-1.webp", "img/tea-room-2.webp"]).toContain(art.room);
    expect(v.wide).toBe(false);
    expect(v.side).toContain("干粮");
    await clickSel(page, "section[aria-label=补一份干粮] button");
    await clickSel(page, "section[aria-label=讨一次悔棋] button");
    // 磨：点开摆三张（先手、双子、宽裕），盲点磨不了
    await clickSel(page, "section[aria-label=磨一张卡] button");
    v = await look(page);
    expect(v.cards).toEqual(["先手初", "双子初", "宽裕初"]);
    expect(v.ups).toHaveLength(3);
    expect(v.all).toContain("「盲点」磨不了。");
    expect(v.buttons.at(-1)).toBe("回茶桌");
    await clickSel(page, ".jr-tea-pick button.jr-card");
    await clickText(page, "回茶桌");
    // 去：四张都摆出来
    await clickSel(page, "section[aria-label=去一张卡] button");
    v = await look(page);
    expect(v.cards).toEqual(["先手初", "双子初", "宽裕初", "盲点"]);
    await clickSel(page, ".jr-tea-pick button.jr-card:last-child");
    await clickText(page, "回茶桌");
    await clickText(page, "什么都不要");
    expect((await sent(page)).map(({ type: _t, game: _g, ...m }) => m)).toEqual([{ ration: true }, { undo: true }, { hone: "first" }, { drop: "blind" }, { pass: true }]);
    await page.close();
    // 干粮满着、讨过悔棋、先手磨过了：三枚签只给看，写为什么
    page = await open(tea({ cards: ["first", "hush"], fine: ["first"], rations: 3, undos: 1 }));
    v = await look(page);
    expect(v.buttons).toEqual(["去一张卡：手上 2 张 · 腾位置、甩诅咒", "什么都不要"]);
    expect(v.all).toContain("已经讨过一次，还没用。");
    expect(v.all).toContain("干粮是满的");
    expect(v.all).toContain("手上没有能磨的卡。");
    await clickSel(page, "section[aria-label=去一张卡] button");
    expect((await look(page)).fineGrades).toEqual(["精"]);
    await page.close();
    // 窄窗口：四枚签竖着排，不横着溢出
    page = await open(tea({}), NARROW);
    expect((await look(page)).wide).toBe(false);
    const lefts = await page.evaluate(() => [...document.querySelectorAll(".jr-tea section")].map((x: any) => Math.round(x.getBoundingClientRect().left)));
    expect(new Set(lefts).size).toBe(1);
    await page.close();
  });

  it("赌注：点一格先问一页（默认停在「不赌，直接进」），Esc 回地图；「下赌注」发 wager: true；没有诅咒可背的格直接进", { timeout: 90_000 }, async () => {
    const d = onMap({ cards: ["first"], fine: ["first"], rations: 2 });
    const curse = wagerFor(d.active!, "0-0")!;
    const page = await open(d);
    await page.click("#primer-list button.jr-node.open");
    let v = await look(page);
    expect(v.title).toBe("第 1 层 · 开局 · 下不下赌注");
    expect(v.buttons).toEqual(["不赌，直接进", "下赌注", "回地图"]);
    expect(v.cards).toEqual([nameOf(curse)]);
    expect(v.all).toContain("四选一");
    expect(v.food).toContain("2/3");
    // 诅咒卡摆中间、正常颜色（不像不能选），左右两枚签：过了 / 输了
    const wager = await page.evaluate(() => {
      const row = document.querySelector("#primer-list .jr-wager")!;
      const kids = [...row.children].map((e: any) => (e.classList.contains("jr-card") ? "card" : e.querySelector(".jr-slip-head")?.textContent));
      return { kids, opacity: window.getComputedStyle(row.querySelector(".jr-card")!).opacity, only: document.querySelector("#primer-list .jr-bet-only")?.textContent };
    });
    expect(wager).toEqual({ kids: ["过了", "card", "输了"], opacity: "1", only: "只管这一关，过了就放下" });
    expect(await page.evaluate(() => document.querySelector("#primer-list button.sel")?.textContent)).toBe("不赌，直接进");
    expect(await sent(page)).toEqual([]);
    await page.focus("#primer-list button.sel");
    await page.keyboard.press("Escape");
    v = await look(page);
    expect(v.title).toBe("");
    expect(await page.evaluate(() => document.querySelectorAll("#primer-list .jr-node").length)).toBeGreaterThan(5);
    await page.click("#primer-list button.jr-node.open");
    await clickText(page, "下赌注");
    expect(await sent(page)).toEqual([{ type: "journey-choose", node: "0-0", wager: true, game: "gomoku" }]);
    await page.close();
    // 卡池里没有诅咒：点一格直接进
    const p2 = await open(onMap({ pool: ["first", "roomy"] }));
    await p2.click("#primer-list button.jr-node.open");
    expect(await sent(p2)).toEqual([{ type: "journey-choose", node: "0-0", wager: false, game: "gomoku" }]);
    await p2.close();
  });

  it("下了赌注：过了四选一、写一句；没过那一页写吃了一份干粮、赌注还背着，「重来这一关」", { timeout: 90_000 }, async () => {
    const at = () => {
      const d = onMap({ cards: ["first"], rations: 3 });
      J.handle(d, { type: "journey-choose", node: "0-0", wager: true }, O);
      return d;
    };
    const won = at();
    won.active = finishLevel(won.active!, "win");
    let page = await open(won);
    let v = await look(page);
    expect(v.cards).toHaveLength(4);
    expect(v.all).toContain("赌注赢了");
    expect(v.all).toContain("这四张这一趟已经定了");
    await page.close();
    const lost = at();
    const curse = nameOf(lost.active!.level!.wager!);
    lost.active = finishLevel(lost.active!, "lose");
    page = await open(lost);
    v = await look(page);
    expect(v.title).toBe("这一关没过");
    expect(v.all).toContain("吃了一份干粮");
    expect(v.all).toContain(`赌注「${curse}」还背着`);
    expect(v.food[0]).toBe("2/3");
    expect(v.buttons).toEqual(["重来这一关", "到此为止"]);
    await clickText(page, "重来这一关");
    expect((await sent(page)).map((m) => m.type)).toEqual(["journey-retry"]);
    await page.close();
  });

  it("存档里的旧一趟（v1）：茶歇还是二选一、没过写「再来一次」、点一格直接进（没有赌注）", { timeout: 90_000 }, async () => {
    const old = (more: Partial<Run>) => {
      const d = onMap({});
      const { rations: _r, fine: _f, ...r } = d.active!;
      d.active = { ...r, v: 1, retries: 1, cards: ["undo", "first"], ...more };
      return d;
    };
    let page = await open(old({ phase: "tea", offer: { kind: "tea" } }));
    let v = await look(page);
    expect(v.cols).toEqual([]);
    expect(v.buttons[0]).toBe("多一次「再来一次」");
    expect(v.grades).toEqual([]);
    expect(v.side).toBe("");
    await clickText(page, "多一次「再来一次」");
    expect(await sent(page)).toEqual([{ type: "journey-tea", retry: true, game: "gomoku" }]);
    await page.close();
    page = await open(old({}));
    await page.click("#primer-list button.jr-node.open");
    expect(await sent(page)).toEqual([{ type: "journey-choose", node: "0-0", wager: false, game: "gomoku" }]);
    await page.close();
    const failed = old({});
    J.handle(failed, { type: "journey-choose", node: "0-0" }, O);
    failed.active = finishLevel(failed.active!, "lose");
    page = await open(failed);
    v = await look(page);
    expect(v.buttons[0]).toBe("再来一次（还剩 1 次）");
    expect(v.food).toEqual([]);
    await page.close();
  });
});
