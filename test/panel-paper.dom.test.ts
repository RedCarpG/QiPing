// 两张纸（毛边宣纸、实纸）在真页面上走一遍：左边「对话」、右边「本局」（记谱，下完了是复盘）。
// 复盘的纸宽、复盘切回本局、窄窗口复盘时纸头不被遮住。
// 覆盖 web/main.js（placeSlips 的笺宽、窄窗口复盘时笺的上沿，showPanel、backToPanel / backToReview、renderGamePage 笺里只当对话）、
// web/style.css（那一节：纸、抽出来的那一下、动效「少」「关」；棋盘下面那一条「下完了 · 回车 再来一局」拿掉了，只留纸签）。
// 要无头 Chromium（Playwright）：装了才跑，没装（比如 CI）整组跳过。时间一律用 Playwright 的假时钟（pauseClock）。
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, NO_LIGHT, serveWeb, pw, type Page, type Browser } from "./dom-setup.js";

type Msg = Record<string, unknown>;
declare const window: any;
declare const document: any;
declare const getComputedStyle: any;

const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", sides: { gomoku: "first", go: "first", xiangqi: "first" } };
const C15 = "ABCDEFGHIJKLMNO";
const at15 = (n: string) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
const GOMOKU = ["H8", "H9", "I7", "G9", "G7", "I9", "J6", "F9"].map(at15);
const ROW = (id: string, game: string, result: string, turns: number) => ({ id, game, startedAt: Date.parse("2026-11-20T20:00:00") - turns * 3600e3, mode: "play", level: "normal", you: "black", result, turns, herSaid: 5, youAsked: 1, reviewed: false });
const RECORDS = { type: "records", offset: 0, total: 6, rows: ["a", "b", "c", "d", "e", "f"].map((id, k) => ROW(id, "gomoku", k % 2 ? "her" : "you", 20 + k)) };
const OLD = { id: "a", talk: [{ who: "her", text: "这一手不错。", turn: 3 }], meta: { mode: "play", level: "normal", result: "you", resigned: false, herColor: "white" }, moves: [...GOMOKU, at15("K6")].map((cell, t) => ({ cell, t })) };

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("「本局」是抽出来的纸、复盘和对话一样大、回对话回到这一局、笺头不被盖住（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    browser = (await launchBrowser(pw!.chromium)).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  const sent = (page: Page, type: string) => page.evaluate((t: string) => window.__sent.filter((m: Msg) => m.type === t), type);
  async function open(o: { w?: number; h?: number; motion?: "less" | "off"; dark?: boolean } = {}) {
    const page = await browser.newPage({ viewport: { width: o.w ?? 1200, height: o.h ?? 900 } });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await pauseClock(page, new Date("2026-11-17T12:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    if (o.dark) await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
    await page.evaluate((p: Msg) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), { ...PREFS, ...(o.motion ? { motion: o.motion } : {}) });
    await page.clock.runFor(50);
    return page;
  }
  async function playing(page: Page) {
    await page.evaluate((m: number[]) => (window.__boardGamesSetup(m, { you: "black" }), window.__boardGamesHush()), GOMOKU);
    await page.clock.runFor(1200);
    await page.evaluate(() => (window.__boardGamesHush(), window.__boardGamesFeel.finish()));
  }
  /** 笺的样子：开没开、看的哪一页、笺里对话那一页是对话还是棋录、在不在复盘 / 换一手、棋盘几手、笺多宽。 */
  const st = (page: Page) =>
    page.evaluate(() => {
      const g = window.__boardGames();
      const chat = document.getElementById("chat");
      const led = document.getElementById("ledger");
      return {
        open: chat.classList.contains("open"),
        led: led.classList.contains("open"),
        rv: led.classList.contains("rv"),
        head: document.getElementById("ledger-head").textContent.replace(/\s+/g, ""),
        feed: !document.getElementById("feed").hidden,
        olds: !document.getElementById("olds").hidden,
        left: document.getElementById("left").textContent,
        review: g.review?.src ?? null,
        branch: !!g.branch,
        moves: g.moves,
        w: Math.round(chat.getBoundingClientRect().width),
        lw: Math.round(led.getBoundingClientRect().width),
      };
    });
  /** 认输结束，等到笺里换到复盘。 */
  async function endUntilReview(page: Page) {
    await page.evaluate(() => window.__boardGamesEnd({ youResigned: true }));
    for (let k = 0; k < 160 && !(await st(page)).rv; k++) await page.clock.runFor(100);
    await page.clock.runFor(300);
  }
  /** el 正中、左右两头往里 3 像素那三点最上面的是不是它自己（被别的盖住就写盖住它的是谁）。 */
  const hits = (page: Page, sel: string) =>
    page.evaluate((s: string) => {
      const e = document.querySelector(s);
      if (!e || !e.getClientRects().length) return ["none"];
      const b = e.getBoundingClientRect();
      return [b.left + 3, b.left + b.width / 2, b.right - 3].map((x) => {
        const t = document.elementFromPoint(x, b.top + b.height / 2);
        return t && e.contains(t) ? "ok" : t?.id || String(t?.className || "none");
      });
    }, sel);

  // 复盘时笺只占棋盘右边空出来的桌面（1200 宽 257），转折点那几个按钮截字
  it("复盘那张（右边「本局」）和对话那张一样宽，转折点、手数导航、讲解的按钮不截字", async () => {
    for (const size of [
      { w: 1200, h: 900 },
      { w: 900, h: 640 },
      { w: 380, h: 600 },
    ]) {
      const page = await open({ ...size, motion: "less" });
      await playing(page);
      await page.click("#chat-toggle");
      await page.clock.runFor(300);
      const talk = (await st(page)).w;
      await page.keyboard.press("Escape");
      await page.clock.runFor(200);
      await endUntilReview(page);
      const s = await st(page);
      expect(s.rv, String(size.w)).toBe(true);
      // 窄窗口两张都是纸、一样宽；宽、中窗口「对话」是左下一列（test/talk-stack.dom.test.ts），不比
      if (size.w < 600) expect(s.lw, String(size.w)).toBe(talk);
      const clipped = await page.evaluate(() => {
        const r = document.getElementById("ledger").getBoundingClientRect();
        return [...document.querySelectorAll("#p-review button")]
          .filter((b: any) => b.getClientRects().length && getComputedStyle(b).visibility !== "hidden")
          .filter((b: any) => b.scrollWidth > b.clientWidth + 1 || b.getBoundingClientRect().right > r.right + 1)
          .map((b: any) => b.textContent.trim());
      });
      expect(clipped, String(size.w)).toEqual([]);
      await page.close();
    }
  }, 60_000);

  // 复现到的：复盘里「从这里接着下」→「回到复盘」，棋盘回到复盘，笺却停在对话
  it("换一手以后「回到复盘」：右边那张也回到复盘；再按 Esc 回到这一局（不是换一手那一盘）", async () => {
    const page = await open({ motion: "less" });
    await playing(page);
    await endUntilReview(page);
    await page.evaluate(() => window.__boardGamesAt(4));
    await page.clock.runFor(100);
    await page.click("#rv-try");
    await page.clock.runFor(300);
    expect(await st(page)).toMatchObject({ branch: true, moves: 4 });
    expect(await page.textContent("#act3")).toBe("‹ 回到复盘");
    await page.click("#act3");
    await page.clock.runFor(300);
    // 以前：rv false（笺头「本局 复盘 ›」，笺里是对话）、棋盘却是复盘的局面
    expect(await st(page)).toMatchObject({ led: true, rv: true, review: "live", branch: false, head: "本局" });
    await page.keyboard.press("Escape");
    await page.clock.runFor(300);
    expect(await st(page)).toMatchObject({ led: false, rv: false, review: null, branch: false, olds: false, moves: 8 });
    await page.close();
  }, 40_000);

  it("看往局的复盘：拉开左边「对话」是这一局的对话（不是棋录列表、不透出「留最近 200 局」）；「‹ 回到这一局」回来", async () => {
    const page = await open({ motion: "less" });
    await playing(page);
    await page.keyboard.press("Escape");
    await page.clock.runFor(100);
    await page.click('#menu [data-go="old"]');
    await page.evaluate((m: Msg) => window.__deliver(m), RECORDS);
    await page.clock.runFor(200);
    await page.click("#recs button");
    await page.evaluate((r: Msg) => window.__deliver({ type: "record", record: r }), OLD);
    await page.clock.runFor(300);
    let s = await st(page);
    expect(s).toMatchObject({ led: true, rv: true, review: "old" });
    await page.click("#chat-toggle");
    await page.clock.runFor(300);
    s = await st(page);
    // 以前：feed 藏着、olds（棋录列表）在，右上「留最近 200 局」透到纸头上
    expect(s).toMatchObject({ open: true, feed: true, olds: false });
    expect(s.left).not.toContain("200");
    // 右边那张收起再拉开：照旧是复盘，左边照旧是对话
    await page.click("#ledger-toggle");
    await page.clock.runFor(300);
    await page.click("#ledger-toggle");
    await page.clock.runFor(300);
    expect(await st(page)).toMatchObject({ rv: true, review: "old", feed: true, olds: false });
    await page.click('#ledger-head [data-view="game"]');
    await page.clock.runFor(300);
    s = await st(page);
    expect(s).toMatchObject({ rv: false, review: null, feed: true, olds: false, moves: 8 });
    expect((await sent(page, "view")).at(-1)).toMatchObject({ live: true });
    // 回到这一局以后再开菜单的棋录：那一页照旧是列表（Esc 先收右边记谱、再收左边对话、再开菜单）
    for (let k = 0; k < 3; k++) {
      await page.keyboard.press("Escape");
      await page.clock.runFor(100);
    }
    await page.click('#menu [data-go="old"]');
    await page.clock.runFor(200);
    expect(await st(page)).toMatchObject({ olds: true, feed: false });
    await page.close();
  }, 40_000);

  // 复现到的：窄窗口复盘时「下完了 · 回车 再来一局」那一条、纸签那一行（上一手 · 下一手 · 再来一局）压在笺头和讲解上
  it("宽、中、窄窗口，浅色、深色：复盘时「本局」纸头、记谱头上那一行没被盖住；窄窗口复盘时纸在纸签那一行下面", async () => {
    for (const size of [
      { w: 1200, h: 900 },
      { w: 900, h: 640 },
      { w: 380, h: 600 },
    ])
      for (const dark of [false, true]) {
        const tag = `${size.w} ${dark ? "dark" : "light"}`;
        const page = await open({ ...size, dark, motion: "less" });
        await playing(page);
        await endUntilReview(page);
        expect(await hits(page, "#ledger-head"), tag).toEqual(["ok", "ok", "ok"]);
        expect(await hits(page, "#rv-bar"), tag).toEqual(["ok", "ok", "ok"]);
        if (size.w < 600) {
          const g = await page.evaluate(() => {
            const r = (id: string) => document.getElementById(id).getBoundingClientRect();
            return { chat: r("ledger").top, slips: r("slips").bottom, strip: !!document.getElementById("again") };
          });
          expect(g.chat, tag).toBeGreaterThanOrEqual(g.slips);
          // 以前压在笺头上的「下完了 · 回车 再来一局」那一条整个拿掉了（和纸签「再来一局」重复）
          expect(g.strip, tag).toBe(false);
        }
        await page.close();
      }
  }, 120_000);

  // 不够宽的窗口（760 × 520）下完了左边「对话」、右边复盘一起开，两张 300 宽的纸盖掉大半个棋盘，「和她说」那一栏压着「‹ 上一步」
  it("不够宽的窗口两张纸一次只开一张，下完了棋盘下面那一行纸签都点得到；够宽（1200 × 820）照旧两张一起开", async () => {
    for (const size of [
      { w: 760, h: 520 },
      { w: 900, h: 640 },
      { w: 1200, h: 820 },
    ]) {
      const tag = `${size.w}`;
      const page = await open({ ...size });
      await playing(page);
      await endUntilReview(page);
      await page.clock.runFor(1500);
      await page.evaluate(() => document.getAnimations().forEach((a: any) => a.effect?.getComputedTiming().endTime !== Infinity && a.finish?.()));
      const s = await st(page);
      expect(s.rv, tag).toBe(true);
      for (const id of ["#act1", "#act2", "#act3"]) expect(await hits(page, id), `${tag} ${id}`).toEqual(["ok", "ok", "ok"]);
      // 1200：下完了两张都拉开着；小窗口只有复盘那张，再拉开左边时右边那张收起（后开的留着）
      if (size.w < 1200) {
        expect(s, tag).toMatchObject({ open: false, led: true });
        await page.click("#chat-toggle");
        await page.clock.runFor(300);
        expect(await st(page), tag).toMatchObject({ open: true, led: false });
      } else expect(s, tag).toMatchObject({ open: true, led: true });
      await page.close();
    }
  }, 90_000);

  // 只留纸签那个；复盘着（下完了自动进）回车照旧是再来一局
  it("下完了只有纸签一个「再来一局」；复盘这一局时在棋盘上回车开下一局，复盘往局时回车不开", async () => {
    const page = await open({ motion: "less" });
    await playing(page);
    const n = (await sent(page, "game-start")).length;
    await endUntilReview(page);
    const g = await page.evaluate(() => ({
      strip: !!document.getElementById("again"),
      // 看得见、写着「再来一局」的按钮（纸签那一个）
      agains: [...document.querySelectorAll("button")]
        .filter((b: any) => b.getClientRects().length && getComputedStyle(b).visibility !== "hidden" && /再来一局/.test(b.textContent))
        .map((b: any) => b.id),
      title: document.getElementById("act3").title,
    }));
    expect(g.strip).toBe(false);
    expect(g.agains).toEqual(["act3"]);
    expect(g.title).toBe("再来一局（回车）");
    await page.focus("#board");
    await page.keyboard.press("Enter");
    await page.clock.runFor(200);
    expect(await sent(page, "game-start")).toHaveLength(n + 1);
    expect(await st(page)).toMatchObject({ rv: false, review: null });
    await page.close();
    // 往局：纸签是「回到这一局 ›」，回车不开新局
    const p2 = await open({ motion: "less" });
    await playing(p2);
    await p2.keyboard.press("Escape");
    await p2.clock.runFor(100);
    await p2.click('#menu [data-go="old"]');
    await p2.evaluate((m: Msg) => window.__deliver(m), RECORDS);
    await p2.clock.runFor(200);
    await p2.click("#recs button");
    await p2.evaluate((r: Msg) => window.__deliver({ type: "record", record: r }), OLD);
    await p2.clock.runFor(300);
    const m = (await sent(p2, "game-start")).length;
    await p2.focus("#board");
    await p2.keyboard.press("Enter");
    await p2.clock.runFor(200);
    expect(await sent(p2, "game-start")).toHaveLength(m);
    expect(await st(p2)).toMatchObject({ review: "old" });
    await p2.close();
  }, 40_000);

  // 一张实的毛边宣纸，抽出来时从斜着到转正、影子落下；「少」只淡入淡出，「关」直接到位
  it("纸：实的、左沿毛边；正常动效收着时斜着（左边那张往另一边斜）、抽出来转正、影子落下；「少」「关」不斜", async () => {
    const look = (page: Page) =>
      page.evaluate(() => {
        const p = document.getElementById("chat-panel");
        const bg = getComputedStyle(p, "::before");
        return {
          rotate: getComputedStyle(p).rotate,
          shadow: getComputedStyle(document.getElementById("chat"), "::before").opacity,
          mask: String(bg.maskImage || (bg as any).webkitMaskImage),
          color: bg.backgroundColor,
        };
      });
    for (const motion of [undefined, "less", "off"] as const) {
      const page = await open({ motion });
      await playing(page);
      let l = await look(page);
      expect(l.rotate, String(motion)).toBe(motion ? "none" : "-1.6deg");
      expect(l.mask).toContain("svg");
      // 实纸：底色不透明度 0.97（以前 0.5，透着看底下的棋盘）
      const alpha = Number(/\/\s*([\d.]+)\)$/.exec(l.color)?.[1] ?? /,\s*([\d.]+)\)$/.exec(l.color)?.[1] ?? 1);
      expect(alpha, l.color).toBeGreaterThan(0.9);
      await page.click("#chat-toggle");
      await page.clock.runFor(100);
      // 过渡跟真时间走：等它走完
      await page.waitForFunction(() => document.getElementById("chat").getAnimations({ subtree: true }).length === 0);
      l = await look(page);
      expect(l.rotate, String(motion)).toBe("none");
      expect(l.shadow, String(motion)).toBe("1");
      await page.close();
    }
  }, 60_000);
  // 以前笺宽只看窗口（0.34 × 宽，夹在 250–380）、根字号到 14px 为止、纸签写死 26px：字号「大」比「中」挤；
  // 大屏幕上放大以后字不跟着大，笺还是 380。现在纸宽 27 个根字号（最多窗口宽的 0.4，也不超过棋盘旁边那一截，最窄 300），根字号到 17px，纸签 max(26px, 1.75rem)
  it("笺跟着字号宽：「大」比「中」宽；大屏幕放大以后字、笺、纸签跟着大，纸签里的「本局」不被裁", async () => {
    const measure = (page: Page) =>
      page.evaluate(() => {
        const t = document.getElementById("ledger-toggle").getBoundingClientRect();
        const s = document.querySelector("#ledger-toggle .chat-tab").getBoundingClientRect();
        return {
          em: parseFloat(getComputedStyle(document.documentElement).fontSize),
          w: Math.round(document.getElementById("ledger").getBoundingClientRect().width),
          // 看得见的纸签宽：盒子减去透明边（透明边只用来把点得到的范围凑到 32px）
          tab: t.width - parseFloat(getComputedStyle(document.getElementById("ledger-toggle")).borderLeftWidth) - parseFloat(getComputedStyle(document.getElementById("ledger-toggle")).borderRightWidth),
          hit: t.width,
          tabText: s.width,
        };
      });
    const at = async (w: number, h: number, textSize: "m" | "l") => {
      const page = await open({ w, h, motion: "off" });
      await page.evaluate((p: Msg) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), { ...PREFS, textSize, textV: 2, motion: "off" });
      await page.clock.runFor(50);
      await playing(page);
      // 「本局」那张纸（复盘）：下完了自己拉开
      await endUntilReview(page);
      const m = await measure(page);
      await page.close();
      return m;
    };
    // 棋盘两边空得够宽时纸按字号宽（棋盘居中，纸只在棋盘旁边那一截里）
    const mid = await at(1800, 780, "m");
    const big = await at(1800, 780, "l");
    expect(big.em).toBeGreaterThan(mid.em);
    expect(big.w).toBe(Math.round(big.em * 27));
    expect(big.w / big.em).toBeCloseTo(mid.w / mid.em, 1);
    // 大屏幕放大：以前根字号停在 14 × 1.12，笺停在 380
    const huge = await at(2200, 1040, "l");
    expect(huge.em).toBeGreaterThan(14 * 1.12 + 1);
    expect(huge.w).toBeGreaterThan(450);
    expect(huge.tab).toBeGreaterThanOrEqual(huge.tabText);
    // 中等窗口（1200 × 780）：棋盘旁边放不下按字号的宽，纸 300 宽、压住棋盘边上一两路；纸签还是 26
    const small = await at(1200, 780, "l");
    expect(small.w).toBe(300);
    expect(small.tab).toBe(26);
    // 点得到的范围不小于 32px
    expect(small.hit).toBeGreaterThanOrEqual(32);
  }, 60_000);

  // 展开「对话」时点求和 / 认负：确认的小笺要在画面中间、不被右上角遮住；认了以后照常走失败 / 获胜动画
  it("拉开「对话」时点认负：确认的小笺在画面正中、压在笺上面点得到；认了以后笺先收起让大字露出来，播完再拉开复盘", async () => {
    for (const w of [1200, 900]) {
      const page = await open({ w, h: 780 });
      await playing(page);
      await page.click("#chat-toggle");
      await page.clock.runFor(600);
      expect((await st(page)).open).toBe(true);
      await page.click("#act2");
      await page.clock.runFor(300);
      await page.evaluate(() => document.getAnimations().forEach((a: any) => a.finish?.()));
      expect(await hits(page, "#confirm-yes"), `${w}`).toEqual(["ok", "ok", "ok"]);
      // 在画面正中（左右、上下各差不到 2 像素）
      const c = await page.evaluate(() => {
        const r = document.getElementById("confirm").getBoundingClientRect();
        const m = document.getElementById("card").getBoundingClientRect();
        return { dx: r.left + r.width / 2 - (m.left + m.width / 2), dy: r.top + r.height / 2 - (m.top + m.height / 2) };
      });
      expect(Math.abs(c.dx), `${w}`).toBeLessThan(2);
      expect(Math.abs(c.dy), `${w}`).toBeLessThan(2);
      await page.click("#confirm-yes");
      await page.clock.runFor(100);
      expect((await sent(page, "game-end")).length).toBe(1);
      // 大字在播：笺收着
      expect(await page.evaluate(() => document.getElementById("seal").classList.contains("waiting"))).toBe(true);
      expect((await st(page)).open).toBe(false);
      // 播完照旧拉开、换到复盘（900 宽两张纸一次只开一张：左边对话让给复盘）
      for (let k = 0; k < 160 && !(await st(page)).rv; k++) await page.clock.runFor(100);
      expect((await st(page)).open, `${w}`).toBe(w >= 1200);
      expect((await st(page)).led).toBe(true);
      expect((await st(page)).rv).toBe(true);
      await page.close();
    }
  }, 90_000);
});
