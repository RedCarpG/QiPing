// 拿起和落下在真页面里悬停、象棋选中只在挂着时转 rAF、收起后 0 帧；鼠标离开、窗口失焦收起；
// 落子播着时点下一手照样下得进去；「少」悬停不漂、「关」直接到；复盘、看以前的局不播落下；她的两档节奏（干脆 / 犹豫）。
// 要无头 Chromium（Playwright）：装了才跑，没装整组跳过。时间用 Playwright 的假时钟（install 后 pauseAt）。
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { REACH } from "../web/feel-hand.js";
import { pauseClock, NO_LIGHT, serveWeb, pw, type Browser, type Page, stageScale } from "./dom-setup.js";

// 只在 page.evaluate 里（浏览器那边）用到；tsconfig 不带 DOM 库
declare const window: any;
declare const document: any;
declare const PointerEvent: any;

const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal" };
const C15 = "ABCDEFGHIJKLMNO";
const at15 = (n: string) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
const GOMOKU = ["H8", "H9", "I7", "G9", "G7", "I9", "J6", "F9"].map(at15);
const XQ = ["h2e2", "h9g7", "h0g2", "i9h9"].map((t) => (t.charCodeAt(0) - 97 + Number(t[1]) * 9) | ((t.charCodeAt(2) - 97 + Number(t[3]) * 9) << 7));
const sq = (t: string) => t.charCodeAt(0) - 97 + Number(t[1]) * 9;

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("拿起和落下（页面）", () => {
  /**
   * 鼠标挪开、手上不拿子。以前挪到窗口左下角 (2, 770) 就行；「子一直拿在手上」起那里是桌面，子照样跟着光标（画在飞行层上），
   * 第一次拈子还会从罐里飞一趟。所以挪到左上「枰」那枚按钮上（按钮不算桌面，不拿子）；看不见它时照旧挪到左下角再照离开窗口收起。
   */
  const away = async (page: Page) => {
    const b = await (await page.$("#menubtn"))?.boundingBox();
    if (b && b.width > 0) return page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.move(2, 770);
    await page.evaluate(() => document.documentElement.dispatchEvent(new PointerEvent("pointerleave")));
    // 收起时那颗原地淡掉（0.16 秒），等它淡完
    await page.clock.runFor(200);
  };
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    // 本机默认走显卡（光照层开着、真的在算光），拿不到显卡退回 swiftshader（test/screens/launch.mjs）
    browser = (await launchBrowser(pw!.chromium)).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  async function open(prefs: Record<string, unknown> = {}) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 780 } });
    await pauseClock(page, new Date("2026-11-22T12:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await page.evaluate((p: unknown) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), { ...PREFS, ...prefs });
    await page.clock.runFor(50);
    return page;
  }
  /** 摆一盘五子棋（你执黑、轮到你），她和分析都先停着。 */
  async function gomoku(page: Page, moves = GOMOKU) {
    await page.evaluate((m: number[]) => (window.__boardGamesSetup(m, { you: "black" }), window.__boardGamesHush()), moves);
    await page.clock.runFor(1200);
    await page.evaluate(() => (window.__boardGamesHush(), window.__boardGamesFeel.finish()));
    await away(page);
    await page.clock.runFor(50);
  }
  const pt = async (page: Page, i: number) => {
    const r = await (await page.$("#board")).boundingBox();
    const [x, y] = await page.evaluate((c: number) => window.__boardGamesPointOf(c), i);
    const k = await stageScale(page);
    return [r.x + x * k, r.y + y * k] as [number, number];
  };
  const fx = (page: Page) =>
    page.evaluate(() => {
      const f = window.__boardGamesFeel;
      return { busy: f.busy() as boolean, spinning: f.spinning() as boolean, ticks: f.ticks() as number };
    });

  it("悬停：鼠标在空点上才挂（rAF 转着），离开棋盘、窗口失焦就收起、之后 0 帧", { timeout: 30_000 }, async () => {
    const page = await open();
    await gomoku(page);
    await page.mouse.move(...(await pt(page, at15("H7"))));
    await page.clock.runFor(300);
    expect((await fx(page)).spinning).toBe(true);
    await away(page);
    await page.clock.runFor(50);
    const a = await fx(page);
    expect(a.spinning).toBe(false);
    await page.clock.runFor(1000);
    expect((await fx(page)).ticks).toBe(a.ticks);
    // 键盘光标也挂
    await page.focus("#board");
    await page.keyboard.press("ArrowLeft");
    await page.clock.runFor(100);
    expect((await fx(page)).spinning).toBe(true);
    // 窗口失焦：收起（鼠标、键盘光标都算）
    await page.mouse.move(...(await pt(page, at15("H7"))));
    await page.clock.runFor(100);
    expect((await fx(page)).spinning).toBe(true);
    await page.evaluate(() => window.dispatchEvent(new window.Event("blur")));
    await page.clock.runFor(50);
    expect((await fx(page)).spinning).toBe(false);
    await page.close();
  });

  it("落子播着时点下一手照样下得进去（点了先跳到最后）", { timeout: 30_000 }, async () => {
    const page = await open();
    await gomoku(page);
    const n0 = await page.evaluate(() => window.__boardGames().moves);
    await page.mouse.click(...(await pt(page, at15("H7"))));
    await page.evaluate(() => window.__boardGamesHush());
    await page.clock.runFor(100);
    expect((await fx(page)).busy).toBe(true);
    // 她这一手（干脆）落着时，你接着点
    await page.evaluate((c: number) => window.__boardGamesHer(c, null), at15("K5"));
    await page.clock.runFor(60);
    expect((await fx(page)).busy).toBe(true);
    await page.mouse.click(...(await pt(page, at15("L4"))));
    await page.evaluate(() => window.__boardGamesHush());
    expect(await page.evaluate(() => window.__boardGames().moves)).toBe(n0 + 3);
    await page.clock.runFor(1000);
    expect(await fx(page)).toMatchObject({ busy: false, spinning: false });
    await page.close();
  });

  it("她的两档节奏：干脆的 0.9 秒内落定（先从罐里送过来，加 REACH），犹豫的先悬着、1.65 秒才落定", { timeout: 30_000 }, async () => {
    const page = await open();
    await gomoku(page, [...GOMOKU, at15("F8")]);
    await page.evaluate((c: number) => window.__boardGamesHer(c, null), at15("H7"));
    // 子从棋罐里来：她的子先从左上她的罐里拈起来、送到落点上方（REACH 毫秒），落定也晚这么久
    await page.clock.runFor(950 + REACH);
    expect((await fx(page)).busy).toBe(false);
    await page.close();
    const p2 = await open();
    await gomoku(p2, [...GOMOKU, at15("F8")]);
    await p2.evaluate(([c, d]: number[]) => window.__boardGamesHer(c, d), [at15("H7"), at15("I6")]);
    await p2.clock.runFor(950);
    expect((await fx(p2)).busy).toBe(true);
    // 犹豫的那一手也先从罐里送到第一个悬着的点上方（REACH）
    await p2.clock.runFor(800 + REACH);
    expect((await fx(p2)).busy).toBe(false);
    await p2.close();
  });

  it("「少」：悬停只悬着不漂（淡入完 rAF 就停），落子 0.3 秒内落定；「关」：直接到、不转 rAF", { timeout: 30_000 }, async () => {
    const page = await open({ motion: "less" });
    await gomoku(page);
    await page.mouse.move(...(await pt(page, at15("H7"))));
    await page.clock.runFor(400);
    expect((await fx(page)).spinning).toBe(false);
    await page.mouse.click(...(await pt(page, at15("H7"))));
    await page.evaluate(() => window.__boardGamesHush());
    await page.clock.runFor(300);
    expect((await fx(page)).busy).toBe(false);
    await page.close();

    const off = await open({ motion: "off" });
    await gomoku(off);
    const t0 = (await fx(off)).ticks;
    await off.mouse.move(...(await pt(off, at15("H7"))));
    await off.mouse.click(...(await pt(off, at15("H7"))));
    await off.evaluate(() => window.__boardGamesHush());
    expect(await fx(off)).toMatchObject({ busy: false, spinning: false });
    await off.clock.runFor(500);
    expect((await fx(off)).ticks).toBe(t0);
    await off.close();
  });

  // 一局下完后从其中一步选「换一手」：那一盘传 drop: false，照播
  it("复盘里「从这里接着下」的那一盘：开出来不重放前面那几手，之后新下的一手照样落下", { timeout: 40_000 }, async () => {
    const page = await open();
    await gomoku(page);
    await page.evaluate(() => window.__boardGamesEnd({ youResigned: true }));
    for (let k = 0; k < 160 && !(await page.evaluate(() => !!window.__boardGames().review)); k++) await page.clock.runFor(100);
    await page.clock.runFor(300);
    await page.evaluate(() => (window.__boardGamesAt(4), window.__boardGamesFeel.finish()));
    await page.clock.runFor(100);
    await page.click("#rv-try");
    await page.clock.runFor(50);
    expect(await page.evaluate(() => ({ branch: !!window.__boardGames().branch, moves: window.__boardGames().moves }))).toEqual({ branch: true, moves: 4 });
    // 摆好的那 4 手不播
    expect((await fx(page)).busy).toBe(false);
    await page.clock.runFor(300);
    await away(page);
    // 换一手是指点局：挑一手不会被拦「确定吗？」的（挡白的 G9 H9）
    await page.mouse.click(...(await pt(page, at15("I9"))));
    await page.evaluate(() => window.__boardGamesHush());
    await page.clock.runFor(100);
    expect(await page.evaluate(() => window.__boardGames().moves)).toBe(5);
    expect((await fx(page)).busy).toBe(true);
    await page.close();
  });

  it("复盘、看以前的局（moves -1）、换一手试试（drop: false）不播落下", { timeout: 30_000 }, async () => {
    const page = await open();
    // 字符串里 import：测试被 vitest 转过一遍，函数里写 import() 会被改成它自己的
    await page.evaluate('import("/board-view.js").then((m) => (window.__bv = m))');
    const r = await page.evaluate(() => {
      const { createBoardView } = window.__bv;
      const cv = document.createElement("canvas");
      document.body.append(cv);
      const v = createBoardView(cv, { size: 15, stars: [] });
      v.resize(300);
      const cells = new Array(225).fill(0);
      const out: boolean[] = [];
      v.draw({ cells: cells.slice(), moves: -1 });
      for (let k = 0; k < 3; k++) {
        cells[100 + k] = 1 + (k % 2);
        v.draw({ cells: cells.slice(), moves: -1, last: 100 + k, numbers: true });
        out.push(window.__boardGamesFeel.busy());
      }
      v.draw({ cells: cells.slice(), moves: 3, last: 102 });
      cells[110] = 2;
      v.draw({ cells: cells.slice(), moves: 4, last: 110, drop: false });
      out.push(window.__boardGamesFeel.busy());
      // 正在下的一局（moves 往上加）才播
      cells[111] = 1;
      v.draw({ cells: cells.slice(), moves: 5, last: 111, ghost: 1 });
      out.push(window.__boardGamesFeel.busy());
      v.stop();
      cv.remove();
      return out;
    });
    expect(r).toEqual([false, false, false, false, true]);
    await page.close();
  });

  it("象棋：选着时抬着呼吸（rAF 转着），取消选中落回去、之后 0 帧；走一步拿起划弧落下", { timeout: 30_000 }, async () => {
    const page = await open({ game: "xiangqi" });
    await page.evaluate((m: number[]) => (window.__boardGamesSetup(m, { game: "xiangqi" }), window.__boardGamesHush()), XQ);
    await page.clock.runFor(200);
    await page.evaluate(() => window.__boardGamesFeel.finish());
    await away(page);
    await page.clock.runFor(50);
    expect((await fx(page)).spinning).toBe(false);
    await page.mouse.click(...(await pt(page, sq("b2"))));
    await page.evaluate(() => window.__boardGamesHush());
    await page.clock.runFor(600);
    expect((await fx(page)).spinning).toBe(true);
    // 再点一下：放下
    await page.mouse.click(...(await pt(page, sq("b2"))));
    await page.clock.runFor(200);
    const a = await fx(page);
    expect(a).toMatchObject({ busy: false, spinning: false });
    await page.clock.runFor(1000);
    expect((await fx(page)).ticks).toBe(a.ticks);
    // 选了走：拿起 → 划弧 → 落下
    await page.mouse.click(...(await pt(page, sq("b2"))));
    await page.clock.runFor(300);
    await page.mouse.click(...(await pt(page, sq("b5"))));
    await page.evaluate(() => window.__boardGamesHush());
    await page.clock.runFor(100);
    expect((await fx(page)).busy).toBe(true);
    await page.clock.runFor(900);
    expect(await fx(page)).toMatchObject({ busy: false, spinning: false });
    expect(await page.evaluate(() => window.__boardGames().xiangqi?.moves?.length ?? null)).not.toBe(0);
    await page.close();
  });
  // ── 手感：子从棋罐里来、下完收子、她那一句逐字写出、菜单的开合 ──
  /** 飞行层上有没有画东西（抽着看 alpha）。 */
  const flyInk = (page: Page) =>
    page.evaluate(() => {
      const c = document.getElementById("fly") as any;
      if (!c.width || !c.height) return 0;
      const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 3; i < d.length; i += 4 * 53) if (d[i] > 8) n++;
      return n;
    });

  it("子从棋罐里来：她的子先从她的罐里飞到落点上方（飞行层上有子）再落下；「少」不飞", { timeout: 30_000 }, async () => {
    for (const motion of ["normal", "less"]) {
      const page = await open({ motion });
      await gomoku(page, [...GOMOKU, at15("F8")]);
      await page.evaluate((c: number) => window.__boardGamesHer(c, null), at15("H7"));
      await page.clock.runFor(100);
      const ink = await flyInk(page);
      if (motion === "normal") expect(ink, motion).toBeGreaterThan(0);
      else expect(ink, motion).toBe(0);
      await page.clock.runFor(1200 + REACH);
      expect(await fx(page)).toMatchObject({ busy: false });
      await page.close();
    }
  });

  it("你拈子：这一手第一次出悬停的子时从你的罐里飞到手上；同一手里出了棋盘再进来不再飞；下的那一手不再从罐里送", { timeout: 30_000 }, async () => {
    const page = await open({ motion: "normal" });
    await gomoku(page);
    await page.mouse.move(...(await pt(page, at15("H7"))));
    await page.clock.runFor(100);
    expect(await flyInk(page)).toBeGreaterThan(0);
    await page.clock.runFor(600);
    expect(await flyInk(page)).toBe(0);
    // 出了棋盘再进来：不再飞
    await away(page);
    await page.clock.runFor(100);
    await page.mouse.move(...(await pt(page, at15("H7"))));
    await page.clock.runFor(100);
    expect(await flyInk(page)).toBe(0);
    // 点下去：手上已经有子，直接落（飞行层上没有从罐里来的子）
    await page.clock.runFor(500);
    await page.mouse.click(...(await pt(page, at15("H7"))));
    await page.evaluate(() => window.__boardGamesHush());
    await page.clock.runFor(60);
    expect(await flyInk(page)).toBe(0);
    await page.close();
  });

  it("下完收子：下完了点「再来一局」，盘上的子一颗颗飞回罐里（飞行层上有子），不到一秒收完，不播开局的「请」；「关」不播", { timeout: 40_000 }, async () => {
    for (const motion of ["normal", "off"]) {
      const page = await open({ motion });
      await gomoku(page);
      await page.evaluate(() => window.__boardGamesEnd({ youResigned: true }));
      await page.clock.runFor(6000);
      await page.evaluate(() => window.__boardGamesFeel.finish());
      await page.clock.runFor(50);
      expect(await page.textContent("#act3")).toBe("再来一局");
      await page.evaluate(() => document.getElementById("act3").click());
      await page.clock.runFor(120);
      // 收子就是开场：不再盖一层墨雾浮「请」
      expect(await page.evaluate(() => !document.getElementById("open-rite").hidden), motion).toBe(false);
      if (motion === "normal") expect(await flyInk(page), motion).toBeGreaterThan(0);
      else expect(await flyInk(page), motion).toBe(0);
      expect(await page.evaluate(() => window.__boardGames().moves), motion).toBeLessThanOrEqual(1);
      await page.clock.runFor(900);
      await page.evaluate(() => window.__boardGamesHush());
      // 收完了：飞行层空了（她先手的那一颗也落定了）
      await page.clock.runFor(1500);
      expect(await flyInk(page), motion).toBe(0);
      await page.close();
    }
  });

  // 两档各开一页（象棋开局分析在假时钟里也要跑一阵，放在一条里慢机器上会超时）
  it.each(["normal", "off"])("象棋再来一局（动效 %s）：不收子、不播「请」，盘上的子滑回开局的位置、吃掉的从棋盒里出来（归位，一下 lead），一秒多归完；「关」不播", { timeout: 40_000 }, async (motion) => {
    // 炮二平五、马8进7、炮五进四（打掉中卒，黑卒进了你的盒）
    const moves = ["h2e2", "h9g7", "e2e6"].map((t) => (t.charCodeAt(0) - 97 + Number(t[1]) * 9) | ((t.charCodeAt(2) - 97 + Number(t[3]) * 9) << 7));
    {
      const page = await open({ game: "xiangqi", motion });
      await page.evaluate((m: number[]) => (window.__boardGamesSetup(m, { game: "xiangqi" }), window.__boardGamesHush()), moves);
      await page.clock.runFor(1200);
      await page.evaluate(() => window.__boardGamesEnd({ youResigned: true }));
      await page.clock.runFor(6000);
      await page.evaluate(() => window.__boardGamesFeel.finish());
      await page.clock.runFor(50);
      expect(await page.textContent("#act3")).toBe("再来一局");
      await page.evaluate(() => {
        const f = window.__boardGamesFeel;
        const plays: { dur: number; lead: boolean }[] = (window.__plays = []);
        const play = f.play.bind(f);
        f.play = (e: any) => (plays.push({ dur: e.dur, lead: !!e.lead }), play(e));
      });
      await page.evaluate(() => document.getElementById("act3").click());
      await page.clock.runFor(120);
      expect(await page.evaluate(() => !document.getElementById("open-rite").hidden), motion).toBe(false);
      const plays: { dur: number; lead: boolean }[] = await page.evaluate(() => window.__plays);
      if (motion === "normal") {
        expect(plays.some((p) => p.lead), motion).toBe(true);
        expect(await flyInk(page), motion).toBeGreaterThan(0);
        // 归位播着时不算开局分析（一片片在主线程上跑，会抢动画的帧），播完才算
        expect(await page.evaluate(() => window.__boardGames().xiangqi?.analyzed), motion).toBe(false);
      } else expect(plays.length, motion).toBe(0);
      await page.clock.runFor(1500);
      expect(await page.evaluate(() => window.__boardGames().xiangqi?.analyzed), `${motion}：播完算好了`).toBe(true);
      await page.evaluate(() => window.__boardGamesHush());
      expect(await flyInk(page), motion).toBe(0);
      await page.close();
    }
  });

  it("她那一句逐字写出：换了一句新的从上往下洇出来（一道遮罩的动画）；同一句不重播；「少」只淡入；「关」不播", { timeout: 30_000 }, async () => {
    const anims = (page: Page) => page.evaluate(() => {
      const el = document.getElementById("herline-say") as any;
      return { n: el.getAnimations().length, mask: el.classList.contains("writein-v") };
    });
    for (const motion of ["normal", "less", "off"]) {
      const page = await open({ motion });
      await gomoku(page);
      await page.evaluate(() => window.__deliver({ type: "her", id: "w1", kind: "moment", text: "这一手挂得早了点。", via: "model", done: true, turn: 8 }));
      const a = await anims(page);
      if (motion === "normal") expect(a, motion).toEqual({ n: 1, mask: true });
      else if (motion === "less") expect(a, motion).toEqual({ n: 1, mask: false });
      else expect(a, motion).toEqual({ n: 0, mask: false });
      // 别的事让页面重画（同一句）：不重播
      await page.evaluate(() => document.getElementById("herline-say").getAnimations().forEach((x: any) => x.effect?.getComputedTiming().endTime !== Infinity && x.finish()));
      await page.evaluate(() => window.__deliver({ type: "left", available: true, left: { round: 3, day: 50, dayMax: 100, low: false, ready: true, level: "normal" } }));
      expect((await anims(page)).n, motion).toBe(0);
      await page.close();
    }
  });

  it("菜单的开合：按 Esc 蒙层从左上洇开、各行一行行出来；「少」只淡入", { timeout: 30_000 }, async () => {
    for (const motion of ["normal", "less"]) {
      const page = await open({ motion });
      await gomoku(page);
      await page.evaluate(() => document.getElementById("board").blur());
      await page.keyboard.press("Escape");
      const st = await page.evaluate(() => ({
        veil: window.getComputedStyle(document.getElementById("veil")).animationName,
        row: window.getComputedStyle(document.querySelector("#menu .menu-items li:nth-child(3)")).animationDelay,
      }));
      if (motion === "normal") expect(st).toEqual({ veil: "veil-ink", row: "0.17s" });
      else expect(st).toEqual({ veil: "fade-in", row: "0s" });
      await page.close();
    }
  });
});
