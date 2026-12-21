// 新局页开局那一下（docs/board-games/new-game-design.md §7、§11）：
//   猜先先揭晓（两颗绕天元转、停成一上一下，停在你这边的是黑子就是猜中；字换成「猜中了 / 猜错了」，停一下再开局；
//   揭晓时再点一下直接开局），按揭晓的结果开；
//   五子棋你先下：点天元就是第一子落在天元；围棋、象棋点了只是开局；
//   这条路上不播开局的墨雾；动效「关」直接开局；回到新局页右栏淡入（data-enter）；
//   两只罐换色时提起来、换过去、放下（#props-fly），开局时罐先提起来、棋盘滑到正中、罐落到新位置，她的第一手等这一下，象棋让子局让掉的子在受让那一方的盒里（盒边「她让的马」），
//   一局下完回新局页旧局面洗掉（.board-wash），开局时棋盘滑到正中（start-slide）。
// 覆盖 web/menu/sheet.js（npStart、guess、npBegin、leaveGhost）、web/kinds.js（rollNext）、web/gomoku-play.js（placeAt）、
// web/bowl-swap.js、web/board-wash.js、web/board-slide.js、web/xiangqi-play.js（gifts）。
// 要无头 Chromium（Playwright）：装了才跑，没装整组跳过。时间一律用 Playwright 的假时钟（pauseClock）。
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { freezeAnimations, pauseClock, NO_LIGHT, serveWeb, pw, type Page, type Browser } from "./dom-setup.js";

type Msg = Record<string, unknown>;
declare const window: any;
declare const document: any;

const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "adaptive", adaptOffered: true, adaptSeen: true, game: "gomoku", goSize: 9, goHandicap: 0, talkLevel: "normal", primerSeen: { xiangqi: true, go: true } };

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("新局页开局那一下：猜先揭晓、第一子落在天元（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    browser = (await launchBrowser(pw!.chromium, { lit: false })).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  }, 30_000);

  async function open(prefs: Msg = {}, rng: number | null = null) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 780 } });
    await pauseClock(page, new Date("2026-12-07T12:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver && !!window.__boardGamesRng);
    if (rng !== null) await page.evaluate((v: number) => window.__boardGamesRng(() => v), rng);
    await page.evaluate((p: Msg) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), { ...PREFS, ...prefs });
    // 测「下着时认负另开」：门槛调成 0，你下一手就算下着（开局几手内不算认负那一条另测，见 new-game-resign）
    await page.evaluate(() => (window as never as { __boardGamesFreeMoves(n: number): void }).__boardGamesFreeMoves(0));
    await page.clock.runFor(300);
    return page;
  }
  const sent = (page: Page, type: string) => page.evaluate((t: string) => (window.__sent as Msg[]).filter((m) => m.type === t), type) as Promise<Msg[]>;
  const hint = (page: Page) => page.evaluate(() => [...document.querySelectorAll("#np-hint > *")].map((e: any) => e.textContent));
  const mist = (page: Page) => page.evaluate(() => !document.getElementById("open-rite").hidden);

  it("猜先（动效正常）：两颗先转、停稳才写「猜中了 · 你执黑先下」，再停一下开局；猜中了五子棋第一子落在天元；不播墨雾", async () => {
    const page = await open({ motion: "normal", sides: { gomoku: "random" } }, 0.1);
    await page.click("#sheet-go");
    // 转着的时候字不变
    expect(await hint(page)).toEqual(["点天元猜先", "猜中你执黑先下，猜错她先"]);
    await page.clock.runFor(1000);
    expect(await hint(page)).toEqual(["猜中", "你执黑先下"]);
    expect(await sent(page, "game-start")).toHaveLength(0);
    await page.clock.runFor(500);
    expect((await sent(page, "game-start")).at(-1)).toMatchObject({ game: "gomoku", herColor: "white" });
    expect((await sent(page, "move"))[0]).toMatchObject({ cell: 7 * 15 + 7 });
    expect(await mist(page)).toBe(false);
    expect(await page.isVisible("#sheet")).toBe(false);
    await page.close();
  }, 30_000);

  // 转完停在哪：黑子（帅）那一段转的最后一帧的竖向位移（正是往下、你这边）
  const stopY = (page: Page) =>
    page.evaluate(() => {
      const [b, w] = [...document.querySelectorAll("#sheet-go .np-stone")] as any[];
      const last = (el: any) => {
        const k = el.getAnimations()[0].effect.getKeyframes().at(-1).transform as string;
        return Number(/translate\([-\d.]+px, ([-\d.]+)px\)/.exec(k)![1]);
      };
      return { b: last(b), w: last(w) };
    });

  for (const [game, won] of [["gomoku", true], ["gomoku", false], ["xiangqi", true], ["xiangqi", false]] as const)
    it(`猜先转完停的位置对应谁先：${game}${won ? "猜中，黑子（帅）停在你这边（下）" : "猜错，停在她那边（上）"}`, async () => {
      const page = await open({ motion: "normal", game, sides: { [game]: "random" } }, won ? 0.1 : 0.9);
      await page.click("#sheet-go");
      const y = await stopY(page);
      expect(won ? y.b > 0 : y.b < 0).toBe(true);
      expect(y.w).toBeCloseTo(-y.b, 0);
      await page.clock.runFor(1500);
      expect((await sent(page, "game-start")).at(-1)).toMatchObject({ herColor: game === "xiangqi" ? (won ? "black" : "red") : won ? "white" : "black" });
      await page.close();
    }, 30_000);

  const flying = (page: Page) => page.evaluate(() => !document.getElementById("props-fly").hidden);

  it("开局（执子没换）：棋盘从右栏旁边滑到正中，两只罐不收走、跟着一起滑；她的第一手等滑完；动效「关」直接到位", async () => {
    const left = (page: Page) => page.evaluate(() => Math.round(document.getElementById("board").getBoundingClientRect().left));
    const slides = (page: Page) => page.evaluate(() => document.getElementById("stage").getAnimations().filter((a: any) => a.id === "start-slide").length);
    const herMoves = (page: Page) => page.evaluate(() => (window.__boardGames() as { moves: number }).moves);
    const page = await open({ motion: "normal", sides: { gomoku: "second" } });
    // 滑的那一下由下面自己拨（seek）
    await freezeAnimations(page);
    const before = await left(page);
    await page.click("#sheet-go");
    await page.clock.runFor(200);
    // 开局的镜头（web/feel-cine.js）推近时 #wrap 整个放大、量出来的位置跟着变：这里只看滑，先让它收回
    await page.evaluate(() => window.__boardGamesCine.finish());
    // 罐画在 #props 上，和棋盘一起滑，不飞
    expect(await flying(page)).toBe(false);
    expect(await slides(page)).toBe(1);
    expect(await page.evaluate(() => document.getElementById("props").getAnimations().some((a: any) => a.id === "start-slide"))).toBe(true);
    // 杯上的热气（#steam）跟着一起滑
    expect(await page.evaluate(() => document.querySelectorAll("#steam .steam-cup").length)).toBeGreaterThan(0);
    expect(await page.evaluate(() => document.getElementById("steam").getAnimations().some((a: any) => a.id === "start-slide"))).toBe(true);
    expect(await left(page)).toBe(before);
    expect(await herMoves(page)).toBe(0);
    const seek = (page: Page, f: number) => page.evaluate((f: number) => {
      const a = document.getElementById("stage").getAnimations().find((a: any) => a.id === "start-slide") as any;
      const t = a.effect!.getComputedTiming();
      a.pause();
      if (f >= 1) a.finish(); else a.currentTime = (t.delay ?? 0) + (Number(t.duration) * f);
    }, f);
    await seek(page, 0.5);
    const mid = await left(page);
    await seek(page, 1);
    await page.clock.runFor(1000);
    const after = await left(page);
    expect(await slides(page)).toBe(0);
    // 往右挪回正中：滑的中途在两头之间
    expect(after).toBeGreaterThan(before + 20);
    expect(mid).toBeGreaterThan(before);
    expect(mid).toBeLessThan(after);
    expect(await flying(page)).toBe(false);
    await page.clock.runFor(3000);
    expect(await herMoves(page)).toBe(1);
    await page.close();
    const off = await open({ motion: "off", sides: { gomoku: "second" } });
    await off.click("#sheet-go");
    await off.clock.runFor(20);
    expect(await slides(off)).toBe(0);
    // 和滑完的位置一样（两条路排出来差零点几像素，取整时可能差 1）
    expect(Math.abs((await left(off)) - after)).toBeLessThanOrEqual(1);
    await off.close();
  }, 30_000);

  it("开局时棋盘在滑：她的分析先不算（滑的时候不报第一手的分析），滑完接着算；开局那一下只排一次版；右栏的影子跟着棋盘滑、不每帧量棋盘", async () => {
    const page = await open({ motion: "normal", sides: { gomoku: "first" } });
    await freezeAnimations(page);
    // 数开局那一下排了几次版：光照层（关着也在）每排一次 resize 一次
    await page.evaluate(() => {
      const L = window.__boardGamesLighting;
      const r = L.resize;
      window.__resizes = 0;
      L.resize = (...a: unknown[]) => (window.__resizes++, r(...a));
    });
    const plies = () => sent(page, "ply").then((m) => m.length);
    await page.click("#sheet-go");
    expect((await sent(page, "move"))[0]).toMatchObject({ cell: 7 * 15 + 7 });
    expect(await page.evaluate(() => window.__resizes)).toBe(1);
    expect(await page.evaluate(() => document.getElementById("stage").getAnimations().some((a: any) => a.id === "start-slide"))).toBe(true);
    // 淡出的影子：和纸签一样挂一段滑的动画，开头这一帧天元的影子还在棋盘正中（棋盘这时画在旧位置）
    const ghost = () => page.evaluate(() => {
      const g = document.querySelector(".np-ghost");
      const c = g.querySelector(".np-center").getBoundingClientRect();
      const b = document.getElementById("board").getBoundingClientRect();
      return { slide: g.getAnimations().some((a: any) => a.id === "start-slide"), dx: Math.round(c.left + c.width / 2 - (b.left + b.width / 2)) };
    });
    const g0 = await ghost();
    expect(g0.slide).toBe(true);
    expect(Math.abs(g0.dx)).toBeLessThanOrEqual(1);
    // 滑的那几帧里：分析不算（算完要重画整页）
    await page.clock.runFor(400);
    expect(await plies()).toBe(0);
    // 滑完（最后一帧画出来以后）接着算，第一手的分析报上去
    await page.evaluate(() => document.getElementById("stage").getAnimations().find((a: any) => a.id === "start-slide").finish());
    await page.clock.runFor(1500);
    expect(await plies()).toBeGreaterThan(0);
    await page.close();
  }, 60_000);

  it("猜先：猜错了写「她执黑先下」；揭晓时再点一下直接开局，按揭晓的那样开（她执黑）", async () => {
    const page = await open({ motion: "normal", sides: { gomoku: "random" } }, 0.9);
    await page.click("#sheet-go");
    await page.clock.runFor(1000);
    expect(await hint(page)).toEqual(["猜错", "她执黑先下"]);
    expect(await sent(page, "game-start")).toHaveLength(0);
    await page.click("#sheet-go");
    expect((await sent(page, "game-start")).at(-1)).toMatchObject({ herColor: "black" });
    expect(await sent(page, "move")).toHaveLength(0);
    await page.close();
  }, 30_000);

  it("象棋猜先（动效「少」）：也先揭晓（「你执红先走」），停一下开局，不替你走", async () => {
    const page = await open({ motion: "less", game: "xiangqi", sides: { xiangqi: "random" } }, 0.1);
    await page.click("#sheet-go");
    await page.clock.runFor(200);
    expect(await hint(page)).toEqual(["猜中", "你执红先走"]);
    expect(await sent(page, "game-start")).toHaveLength(0);
    await page.clock.runFor(850);
    expect((await sent(page, "game-start")).at(-1)).toMatchObject({ game: "xiangqi", herColor: "black" });
    await page.close();
  }, 30_000);

  it("动效「关」：执黑点天元当场开局、第一子在天元；围棋执黑只开局（底下写「点天元开局 · 你执黑先下」），第一子你自己挑", async () => {
    let page = await open({ motion: "off", sides: { gomoku: "first" } });
    await page.click("#sheet-go");
    expect((await sent(page, "game-start")).at(-1)).toMatchObject({ game: "gomoku", herColor: "white" });
    expect((await sent(page, "move"))[0]).toMatchObject({ cell: 7 * 15 + 7 });
    await page.close();
    page = await open({ motion: "off", game: "go", sides: { go: "first" } });
    // 底下不再写「你执黑先下」（右边「执子」亮着「执黑」）
    expect(await hint(page)).toEqual(["点天元开局", ""]);
    await page.click("#sheet-go");
    expect((await sent(page, "game-start")).at(-1)).toMatchObject({ game: "go", herColor: "white" });
    expect(await sent(page, "go-move")).toHaveLength(0);
    await page.close();
  }, 30_000);

  it("动效「关」猜先：不揭晓，当场按掷的开局", async () => {
    const page = await open({ motion: "off", sides: { gomoku: "random" } }, 0.9);
    await page.click("#sheet-go");
    expect((await sent(page, "game-start")).at(-1)).toMatchObject({ herColor: "black" });
    // 天元上的两颗没转（没挂动画）
    expect(await page.evaluate(() => [...document.querySelectorAll("#sheet-go .np-stone")].some((e: any) => e.getAnimations().length))).toBe(false);
    await page.close();
  }, 30_000);

  it("回到新局页（开了局还没下子，点上沿）：右栏淡入（data-enter）；第一次打开时不淡入", async () => {
    const page = await open({ motion: "normal", sides: { gomoku: "second" } });
    expect(await page.evaluate(() => document.getElementById("sheet").hasAttribute("data-enter"))).toBe(false);
    await page.click("#sheet-go");
    await page.clock.runFor(100);
    await page.click("#modeline");
    expect(await page.getAttribute("#sheet", "data-np")).toBe("");
    expect(await page.evaluate(() => document.getElementById("sheet").hasAttribute("data-enter"))).toBe(true);
    // 棋盘滑过去（0.6 秒）、天元的子等它停稳再淡入：一共不过 1.1 秒
    await page.clock.runFor(1200);
    expect(await page.evaluate(() => document.getElementById("sheet").hasAttribute("data-enter"))).toBe(false);
    await page.close();
  }, 30_000);

  it("新局页挑「执白」：两只罐换位（提起来、换过去、放下，画在 #props-fly 上），完了收掉；动效「关」直接换", async () => {
    let page = await open({ motion: "normal", sides: { gomoku: "random" } });
    expect(await flying(page)).toBe(false);
    await page.click('#sheet [data-side="second"]');
    expect(await flying(page)).toBe(true);
    // 提 0.22 秒、换 0.95 秒、放 0.28 秒，再淡掉这一张
    await page.clock.runFor(1300);
    expect(await flying(page)).toBe(true);
    await page.clock.runFor(500);
    expect(await flying(page)).toBe(false);
    await page.close();
    page = await open({ motion: "off", sides: { gomoku: "random" } });
    await page.click('#sheet [data-side="second"]');
    expect(await flying(page)).toBe(false);
    await page.close();
  }, 30_000);

  it("猜先开局：猜错了两只罐先收走、换着进来（你那只白的落在右下）；猜中了不收，跟着棋盘滑", async () => {
    const yours = (page: Page) => page.evaluate(() => (window.__boardGames() as { you: number }).you);
    for (const [rng, you, swap] of [[0.9, 2, true], [0.1, 1, false]] as const) {
      const page = await open({ motion: "normal", sides: { gomoku: "random" } }, rng);
      await page.click("#sheet-go");
      // 揭晓约 1.5 秒后开局
      await page.clock.runFor(1530);
      expect(await flying(page)).toBe(swap);
      await page.clock.runFor(2200);
      expect(await flying(page)).toBe(false);
      expect(await yours(page)).toBe(you);
      await page.close();
    }
  }, 30_000);

  it("象棋让子：新局页上让掉的子就在受让那一方的盒边写着（她让你双马在你那只、你让她车马在她那只），开了局还在", async () => {
    const gift = (page: Page) => page.evaluate(() => [...document.querySelectorAll(".capmark.gift")].map((e: any) => [e.dataset.gift, e.textContent]));
    let page = await open({ motion: "off", game: "xiangqi", sides: { xiangqi: "first" }, xqHandicap: "knights", xqGiver: "her" });
    expect(await gift(page)).toEqual([["you", "她让的双马"]]);
    await page.click("#sheet-go");
    await page.clock.runFor(300);
    expect(await gift(page)).toEqual([["you", "她让的双马"]]);
    await page.close();
    page = await open({ motion: "off", game: "xiangqi", sides: { xiangqi: "first" }, xqHandicap: "rookKnight", xqGiver: "you" });
    expect(await gift(page)).toEqual([["her", "你让的车马"]]);
    await page.close();
    // 不让、让先：没有
    page = await open({ motion: "off", game: "xiangqi", sides: { xiangqi: "first" }, xqHandicap: "first", xqGiver: "her" });
    expect(await gift(page)).toEqual([]);
    await page.close();
  }, 30_000);

  it("一局下完点上沿回新局页：旧局面照一张盖在棋盘上洗掉（.board-wash），过一会儿没了", async () => {
    const page = await open({ motion: "normal", sides: { gomoku: "first" } });
    await page.click("#sheet-go");
    await page.clock.runFor(3000);
    await page.click("#act2");
    await page.evaluate(() => [...document.querySelectorAll("button")].find((b: any) => b.textContent.trim() === "认负" && b.offsetParent).click());
    await page.clock.runFor(1500);
    await page.click("#modeline");
    expect(await page.getAttribute("#sheet", "data-np")).toBe("");
    expect(await page.evaluate(() => document.querySelectorAll(".board-wash").length)).toBe(1);
    // 棋盘给右栏让地方：从原来的位置滑过去（和开局滑回正中是同一下），天元的子等棋盘到了再出来
    expect(await page.getAttribute("#sheet", "data-enter")).toBe("slide");
    await page.clock.runFor(100);
    expect(await page.evaluate(() => document.getElementById("stage").getAnimations().filter((a: any) => a.id === "start-slide").length)).toBe(1);
    // 淡掉是 WAAPI（真时间），450 毫秒
    await page.waitForFunction(() => !document.querySelector(".board-wash"), null, { timeout: 3000 });
    await page.close();
  }, 30_000);

  it("认负另开（菜单「新局」→「认负，另开一局」）：同样洗掉旧局面、棋盘滑过去；动效「关」不洗不滑", async () => {
    for (const motion of ["normal", "off"]) {
      const page = await open({ motion, sides: { gomoku: "first" } });
      await page.click("#sheet-go");
      await page.clock.runFor(3000);
      // 点天元落的那一子不算下过：自己再下一手，才算下着
      const box = (await page.locator("#board").boundingBox())!;
      await page.mouse.click(box.x + box.width * 0.2, box.y + box.height * 0.2);
      await page.clock.runFor(3000);
      await page.click("#menubtn");
      await page.click('#menu [data-go="new"]');
      await page.evaluate(() => [...document.querySelectorAll("button")].find((b: any) => b.textContent.trim() === "认负，另开一局" && b.offsetParent).click());
      // 先播认负的终局，播完才洗盘回新局页
      expect(await page.getAttribute("#sheet", "data-np")).toBe(null);
      for (let k = 0; k < 60 && (await page.getAttribute("#sheet", "data-np")) === null; k++) await page.clock.runFor(100);
      expect(await page.getAttribute("#sheet", "data-np")).toBe("");
      const got = await page.evaluate(() => ({
        wash: document.querySelectorAll(".board-wash").length,
        slide: document.getElementById("stage").getAnimations().filter((a: any) => a.id === "start-slide").length,
      }));
      expect(got).toEqual(motion === "off" ? { wash: 0, slide: 0 } : { wash: 1, slide: 1 });
      await page.close();
    }
  }, 30_000);

  it("揭棋下着认负、回新局页：终局播完再滑；棋盘开始滑那一刻 #props 盖住窗口左沿（窗外那半只盒挪进来是整的）", async () => {
    const page = await open({ motion: "normal", game: "xiangqi", mode: "jieqi", level: "easy", sides: { xiangqi: "first" } });
    await page.evaluate(() => window.__deliver({ type: "access", access: { can: { jieqi: true } } }));
    await page.click("#sheet-go");
    await page.clock.runFor(2000);
    const moves = () => page.evaluate(() => (window.__boardGames() as { xiangqi: { moves: number } }).xiangqi.moves);
    // 你走边兵（a3 → a4），等她接一手
    await page.evaluate(() => window.__boardGamesXqTry(27, 36));
    for (let k = 0; k < 200 && (await moves()) < 2; k++) await page.clock.runFor(100);
    expect(await moves()).toBe(2);
    await page.clock.runFor(2000);
    await freezeAnimations(page);
    await page.click('#modes [data-rail="play"]');
    await page.evaluate(() => [...document.querySelectorAll("button")].find((b: any) => b.textContent.trim() === "认负，另开一局" && b.offsetParent).click());
    for (let k = 0; k < 80 && (await page.getAttribute("#sheet", "data-np")) === null; k++) await page.clock.runFor(100);
    expect(await page.getAttribute("#sheet", "data-np")).toBe("");
    const got = await page.evaluate(() => {
      const st = document.getElementById("stage").getAnimations().find((a: any) => a.id === "start-slide");
      const pr = document.getElementById("props").getAnimations().find((a: any) => a.id === "start-slide");
      // 停在滑的第一帧（棋盘还在原来的位置）
      for (const a of [st, pr]) {
        a?.pause();
        if (a) a.currentTime = 0;
      }
      const card = document.getElementById("card").getBoundingClientRect();
      const props = document.getElementById("props").getBoundingClientRect();
      return { slide: !!st && !!pr, gapL: Math.round(props.left - card.left), gapR: Math.round(card.right - props.right) };
    });
    expect(got.slide).toBe(true);
    // 以前 #props 照棋盘正中整块往右挪，左边露出一条：窗外那半只盒在那条边上被切出一道硬边
    expect(got.gapL).toBeLessThanOrEqual(0);
    expect(got.gapR).toBeLessThanOrEqual(0);
    await page.close();
  }, 40_000);

  it("右栏一行整行都点得开小单子（标签、值），小单子里点的不算这一行的点击；焦点停在「换」上", async () => {
    const page = await open({ motion: "off", sides: { gomoku: "random" } });
    const isOpen = () => page.evaluate(() => document.getElementById("sheet-levels").hasAttribute("data-open"));
    await page.click("#sheet-levels > .lbl");
    expect(await isOpen()).toBe(true);
    // 单子里挑一档：照旧挑了就收（不是行的点击再开一次）
    await page.click('#sheet-levels .seg [aria-checked="false"]');
    expect(await isOpen()).toBe(false);
    await page.click("#sheet-levels > .row-val");
    expect(await isOpen()).toBe(true);
    await page.click("#sheet-levels > .row-val");
    expect(await isOpen()).toBe(false);
    expect(await page.evaluate(() => document.activeElement?.classList.contains("row-change"))).toBe(true);
    await page.close();
  }, 30_000);

  it("已经在新局页上点菜单「新局」：菜单收起、展开着的小单子收起、焦点回天元", async () => {
    const page = await open({ motion: "off", sides: { gomoku: "random" } });
    await page.click("#sheet-levels .row-change");
    expect(await page.evaluate(() => document.getElementById("sheet-levels").hasAttribute("data-open"))).toBe(true);
    await page.click("#menubtn");
    expect(await page.isVisible("#menu")).toBe(true);
    await page.click('#menu [data-go="new"]');
    await page.clock.runFor(50);
    expect(await page.isVisible("#menu")).toBe(false);
    expect(await page.evaluate(() => document.getElementById("sheet-levels").hasAttribute("data-open"))).toBe(false);
    expect(await page.evaluate(() => document.activeElement?.id)).toBe("sheet-go");
    expect(await page.getAttribute("#sheet", "data-np")).toBe("");
    await page.close();
  }, 30_000);
});
