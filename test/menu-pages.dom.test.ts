// 菜单各页在真页面上走一遍：
//   各页之间切换只留当前这一页（背景里不留以前的「新局」）；
//   新局页只放这种玩法要的几样（指点 / 启蒙 / 游历不用选难度）；
//   竖写那一句有最小字号，放不下分开写（开头一列大字、后面两列淡小字、再截断「…」），点开对话；
//   蒙层、菜单、点进去的页空处挂 cirra.drag（假 cirra 照主线的规矩记哪一下拖了）。
// 覆盖 web/main.js（菜单 [data-mm]、renderSheet 的 sheetRows、renderSides、modeShown、fitHerline）、web/kinds.js（sheetRows）、
// web/style.css（#sheet-modes 宽窗口不出、.sheet[data-bare]、.herline-say.cut）；新局页的「指点」开关（renderCoach、sheetModes 没有 guide）、菜单图标（index.html 的 #mi-*）。
// 要无头 Chromium（Playwright）：装了才跑，没装（比如 CI）整组跳过。时间一律用 Playwright 的假时钟（pauseClock）。
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, NO_LIGHT, serveWeb, pw, type Page, type Browser, stageOffBrowser } from "./dom-setup.js";

type Msg = Record<string, unknown>;
declare const window: any;
declare const document: any;
declare const getComputedStyle: any;
declare const MouseEvent: any;
declare const Event: any;

const FAKE = `
  window.__sent = [];
  window.__drags = [];
  window.__dragged = [];
  // drag 照主线（cirra-deskpet 的 plugin-window/window.js）：按下时不在按钮、输入框、链接、data-no-drag 上就拖；这里记下挂在哪、哪一下拖了
  window.cirra = { send: (m) => window.__sent.push(m), onMessage: (fn) => { window.__deliver = fn; }, close() {}, onPause() {}, onResume() {},
    drag(el) {
      window.__drags.push(el.id || el.className);
      el.addEventListener("mousedown", (e) => {
        if (e.button !== 0 || (e.target.closest && e.target.closest("button, input, textarea, select, a, [contenteditable], [data-no-drag]"))) return;
        window.__dragged.push(e.target.id || e.target.className || e.target.tagName);
      });
    } };
`;
const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", sides: { gomoku: "first", go: "first", xiangqi: "first" } };
const C15 = "ABCDEFGHIJKLMNO";
const at15 = (n: string) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
const GOMOKU = ["H8", "H9", "I7", "G9", "G7", "I9"].map(at15);
const LONG = "你这一手挂得早了点，先手在我这儿，我往中间压一压，看你怎么应；要是你还守着右下那一块，我就从左边慢慢围过去。";

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("菜单各页只留一页、新局页只放要的、竖写长句（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb(FAKE));
    // 这一组量的是按窗口尺寸排（窄窗、矮窗、几种宽度），固定画面开着时页面看到的窗口总在 1600 × 900 以上、走不到这几支：关掉固定画面测。
    browser = stageOffBrowser((await launchBrowser(pw!.chromium)).browser);
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  async function open(prefs: Msg = {}, size = { width: 1200, height: 900 }) {
    const page = await browser.newPage({ viewport: size });
    await pauseClock(page, new Date("2026-11-17T12:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await page.evaluate((p: Msg) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), { ...PREFS, ...prefs });
    // 测「下着时认负另开」：门槛调成 0，你下一手就算下着（开局几手内不算认负那一条另测，见 new-game-resign）
    await page.evaluate(() => (window as never as { __boardGamesFreeMoves(n: number): void }).__boardGamesFreeMoves(0));
    await page.clock.runFor(50);
    return page;
  }
  /** 五子棋空盘的新局页没有菜单那一列：要挑菜单里的东西先打开菜单、点「新局」。 */
  async function menuNew(page: Page) {
    await page.click("#menubtn");
    await page.clock.runFor(100);
    await page.click('#menu [data-go="new"]');
    await page.clock.runFor(100);
  }
  async function playing(page: Page) {
    await page.evaluate((m: number[]) => (window.__boardGamesSetup(m, { you: "black" }), window.__boardGamesHush()), GOMOKU);
    await page.clock.runFor(1200);
    await page.evaluate(() => (window.__boardGamesHush(), window.__boardGamesFeel.finish()));
  }
  /** 看得见（没 hidden、排进了版面）。 */
  const shown = (page: Page) =>
    page.evaluate(() => {
      const vis = (id: string) => {
        const e = document.getElementById(id);
        return !!e && !e.closest("[hidden]") && e.getClientRects().length > 0 && getComputedStyle(e).display !== "none";
      };
      return {
        page: document.getElementById("card").dataset.page ?? null,
        sheet: vis("sheet"),
        side: !document.getElementById("side").inert && vis("side"),
        modesRow: vis("lbl-mode"),
        modeNote: vis("mode-note"),
        level: vis("sheet-levels"),
        hand: vis("sheet-side"),
        coach: vis("sheet-coach"),
        coachOn: document.querySelector('#sheet [data-coach="on"]')?.getAttribute("aria-checked") === "true",
        goSet: vis("go-set"),
        goSize: vis("sheet-size"),
        goHc: vis("sheet-hc"),
        xqHc: vis("sheet-xqhc"),
        xqSet: vis("xq-set"),
        more: vis("sheet-more"),
        line: document.getElementById("sheet-line").textContent,
        go: document.getElementById("sheet-go").textContent,
      };
    });

  it("菜单里点进棋录：左列的玩法签不出（菜单里也没有玩法）；收起菜单点左列「残局」，下着的这一局封起来，不问认负", async () => {
    const page = await open();
    await playing(page);
    await page.click("#menubtn");
    await page.clock.runFor(100);
    await page.click('#menu [data-go="old"]');
    await page.clock.runFor(100);
    let s = await shown(page);
    expect(s).toMatchObject({ page: "old", sheet: false, side: true });
    expect(await page.isVisible("#modes")).toBe(false);
    expect(await page.isVisible('#menu [data-mm="play"]')).toBe(false);
    for (let k = 0; k < 3 && (await page.isVisible("#menu")); k++) {
      await page.keyboard.press("Escape");
      await page.clock.runFor(300);
    }
    await page.click('#modes [data-rail="puzzle"]');
    await page.clock.runFor(300);
    s = await shown(page);
    expect(s).toMatchObject({ page: null, sheet: false, side: false });
    expect(await page.isVisible("#confirm")).toBe(false);
    expect(await page.evaluate(() => window.__boardGames().sealed)).toEqual(["gomoku"]);
    await page.close();
  }, 30_000);

  it("菜单里点进棋录，再换到一种还没开局的棋：还是棋录这一页，后面不出新局笺；退回菜单才是新局", async () => {
    const page = await open();
    await playing(page);
    await page.click("#menubtn");
    await page.clock.runFor(100);
    await page.click('#menu [data-go="old"]');
    await page.clock.runFor(100);
    await page.click('#menu [data-mk="go"]');
    await page.clock.runFor(800);
    let s = await shown(page);
    // 以前：围棋还没开局（sheetIdle），新局笺出来叠在棋录后面
    expect(s).toMatchObject({ page: "old", sheet: false, side: true });
    await page.keyboard.press("Escape");
    await page.clock.runFor(100);
    s = await shown(page);
    // 围棋没开局：空盘的新局页（不是菜单里的「新局」那一页）
    expect(s).toMatchObject({ page: null, sheet: true });
    await page.close();
  }, 30_000);

  it("新局页（五子棋，宽窗口）：没有纸、没有菜单那一列；对弈有难度、执子、指点开关；残局选好以后只剩「天元」开", async () => {
    let page = await open({ mode: "play" });
    let s = await shown(page);
    // 玩法在最左边一列，新局页上没有玩法那一行、没有「细则」
    expect(s).toMatchObject({ page: null, sheet: true, modesRow: false, level: true, hand: true, coach: true, coachOn: false, more: false });
    // 标题底下的棋种名不显示（位置留着，data-gone）
    expect(s.line).toBe("五子棋 · 15 路");
    // 指点是对弈里的开关，难度那一行照旧在（各管各的）
    await page.click("#coach-sw");
    await page.clock.runFor(100);
    s = await shown(page);
    expect(s).toMatchObject({ page: null, level: true, hand: true, coach: true, coachOn: true });
    expect(await page.getAttribute("#coach-sw", "aria-checked")).toBe("true");
    // 左列亮的还是「对弈」；再点「对弈」不关指点
    expect(await page.evaluate(() => document.querySelector("#modes [aria-selected='true']")?.dataset.rail)).toBe("play");
    await page.click('#modes [data-rail="play"]');
    await page.clock.runFor(400);
    expect((await shown(page)).coachOn).toBe(true);
    // 残局：点了直接开题，新局页收起
    await page.click('#modes [data-rail="puzzle"]');
    await page.clock.runFor(300);
    s = await shown(page);
    expect(s).toMatchObject({ sheet: false });
    expect(await page.evaluate(() => document.querySelector("#modes [aria-selected='true']")?.dataset.rail)).toBe("puzzle");
    await page.close();

    // 围棋指点（旧偏好里存着玩法「指点」= 开关开着）：也是新局页，路数、让子、难度都在，没有「细则」
    page = await open({ game: "go", mode: "guide", primerAsked: { go: true, xiangqi: true } });
    s = await shown(page);
    expect(s).toMatchObject({ page: null, modesRow: false, level: true, hand: true, coach: true, coachOn: true, goSize: true, goHc: true, more: false });
    expect(s.line).toBe("围棋 · 9 路");
    await page.close();
    // 象棋指点：也是新局页，让子、难度都在
    page = await open({ game: "xiangqi", mode: "guide", primerAsked: { go: true, xiangqi: true } });
    s = await shown(page);
    expect(s).toMatchObject({ page: null, modesRow: false, level: true, hand: true, coach: true, coachOn: true, xqHc: true, more: false });
    expect(s.line).toBe("象棋");
    await page.close();
  }, 60_000);

  it("新局页（围棋）：让子摆在盘上，天元上的子和底下的字跟着谁让谁；开局照这一页上挑的", async () => {
    const center = (page: Page) =>
      page.evaluate(() => ({
        side: document.getElementById("sheet-go").dataset.side,
        hint: [...document.getElementById("np-hint").children].map((e) => e.textContent),
        hc: document.querySelector("#sheet-hc .row-val").textContent,
        sideRow: !(document.querySelector('#sheet-side [data-side="first"]') as unknown as { disabled: boolean }).disabled,
      }));
    const startOf = (page: Page) => page.evaluate(() => window.__sent.filter((m: Msg) => m.type === "game-start").at(-1));
    // 她让你 4 子：天元一圈朱环，请她先下；执子那一行用不着
    let page = await open({ game: "go", goHandicap: 4, goGiver: "her", primerAsked: { go: true, xiangqi: true } });
    let c = await center(page);
    expect(c).toMatchObject({ side: "ring", hint: ["她让你 4 子", "点天元，请她先下"], hc: "她让你 4 子", sideRow: false });
    // 换成你让她：天元上悬你的白子
    await page.click("#sheet-hc .row-change");
    await page.click('#sheet [data-giver="you"]');
    // 换谁让谁时小单子还开着（只换了一半）
    expect(await page.isVisible('#sheet [data-hc="3"]')).toBe(true);
    await page.click('#sheet [data-hc="3"]');
    await page.clock.runFor(100);
    c = await center(page);
    expect(c).toMatchObject({ side: "youw", hint: ["你让她 3 子", "点天元开局，你执白先下"], hc: "你让她 3 子" });
    await page.click("#sheet-go");
    await page.clock.runFor(100);
    expect(await startOf(page)).toMatchObject({ game: "go", handicap: 3, herColor: "black" });
    await page.close();
    // 不让：天元照执子（这里偏好是你先，一颗黑子），执子那一行能挑
    page = await open({ game: "go", goHandicap: 0, primerAsked: { go: true, xiangqi: true } });
    c = await center(page);
    expect(c).toMatchObject({ hc: "不让", sideRow: true });
    expect(c.side).not.toMatch(/ring|youw/);
    await page.close();
  }, 30_000);

  it("新局页（象棋、揭棋）：点河界开局；让子一行（谁让谁挑了不收），让先悬的是将；揭棋的规则开关是「花样」一行", async () => {
    const center = (page: Page) =>
      page.evaluate(() => ({
        side: document.getElementById("sheet-go").dataset.side,
        kind: document.getElementById("sheet-go").dataset.kind,
        hint: [...document.getElementById("np-hint").children].map((e) => e.textContent),
        hc: document.querySelector("#sheet-xqhc .row-val").textContent,
      }));
    const startOf = (page: Page) => page.evaluate(() => window.__sent.filter((m: Msg) => m.type === "game-start").at(-1));
    const xq = { game: "xiangqi", primerAsked: { go: true, xiangqi: true } };
    // 她让你单马：河界上照执子（猜先），大字写让的什么
    let page = await open({ ...xq, xqHandicap: "knight", xqGiver: "her", sides: { xiangqi: "random" } });
    expect(await center(page)).toMatchObject({ kind: "xiangqi", side: "random", hint: ["她让你单马", "点河界猜先"], hc: "她让你单马" });
    // 换成你让她先：挑谁让谁时单子不收；让先定了执子（那一行点不了），受让的她执黑先走，河界上一枚淡将
    await page.click("#sheet-xqhc .row-change");
    await page.click('#sheet [data-xqgiver="you"]');
    expect(await page.isVisible('#sheet [data-xqhc="first"]')).toBe(true);
    await page.click('#sheet [data-xqhc="first"]');
    await page.clock.runFor(100);
    expect(await center(page)).toMatchObject({ side: "bsecond", hint: ["你让她先", "点河界请她走"], hc: "你让她先" });
    expect(await page.isDisabled('#sheet [data-side="first"]')).toBe(true);
    await page.click("#sheet-go");
    await page.clock.runFor(100);
    expect(await startOf(page)).toMatchObject({ game: "xiangqi", handicap: "first", giver: "you" });
    await page.close();
    // 揭棋：没有让子、指点；「花样」一行里勾「士象自由」，开局带上
    page = await open({ ...xq, mode: "jieqi", sides: { xiangqi: "first" } });
    await page.evaluate(() => window.__deliver({ type: "access", access: { can: { jieqi: true } } }));
    await page.clock.runFor(50);
    const s = await shown(page);
    expect(s).toMatchObject({ page: null, level: true, hand: true, coach: false, xqHc: false });
    expect(s.line).toBe("揭棋");
    expect(await page.textContent("#lbl-jq")).toBe("花样");
    expect(await page.textContent("#jq-set .row-val")).toBe("不开");
    await page.click("#jq-set .row-change");
    await page.click("#jq-free");
    await page.clock.runFor(100);
    expect(await page.textContent("#jq-set .row-val")).toBe("士象自由");
    // 开了两样以上写几项，名字在悬停上
    await page.click("#jq-pawn");
    await page.clock.runFor(100);
    expect(await page.textContent("#jq-set .row-val")).toBe("启用 2 项");
    expect(await page.getAttribute("#jq-set .row-val", "title")).toBe("士象自由 · 过河兵");
    await page.keyboard.press("Escape");
    await page.click("#sheet-go");
    await page.clock.runFor(100);
    expect(await startOf(page)).toMatchObject({ game: "xiangqi", jieqi: { free: true, pawn: true, legless: false } });
    await page.close();
  }, 30_000);

  it("指点并进对弈：菜单玩法里没有「指点」；开着开关开的一局照指点局开（mode guide），难度照选", async () => {
    const page = await open({ mode: "play", level: "hard" });
    // 已经在新局页上：菜单「新局」只收起菜单，棋签、玩法在菜单里，开着菜单挑
    await page.click("#menubtn");
    await page.clock.runFor(100);
    for (const k of ["gomoku", "go", "xiangqi"]) {
      await page.click(`#menu [data-mk="${k}"]`);
      await page.clock.runFor(800);
      const modes = await page.evaluate(() => [...document.querySelectorAll("#menu [data-mm]")].map((b: any) => b.dataset.mm));
      expect(modes, k).not.toContain("guide");
      expect(modes[0], k).toBe("play");
    }
    await page.click('#menu [data-mk="gomoku"]');
    await page.clock.runFor(800);
    // 菜单开着蒙层盖着新局页：收了菜单再点开关、天元
    await page.keyboard.press("Escape");
    await page.clock.runFor(300);
    await page.click("#coach-sw");
    await page.click("#sheet-go");
    await page.clock.runFor(300);
    const start = await page.evaluate(() => window.__sent.filter((m: Msg) => m.type === "game-start").at(-1));
    expect(start).toMatchObject({ game: "gomoku", mode: "guide", level: "hard" });
    expect(await page.textContent("#modeline")).toContain("不留手 · 指点"); // 上沿不写打头的「对弈 · 」
    await page.close();
    // 关掉开关：下一局是对弈（开关开着的偏好重开一页，关了再点天元）
    const page2 = await open({ mode: "guide", level: "hard" });
    expect(await page2.getAttribute("#coach-sw", "aria-checked")).toBe("true");
    await page2.click("#coach-sw");
    await page2.click("#sheet-go");
    await page2.clock.runFor(300);
    const start2 = await page2.evaluate(() => window.__sent.filter((m: Msg) => m.type === "game-start").at(-1));
    expect(start2).toMatchObject({ game: "gomoku", mode: "play", level: "hard" });
    await page2.close();
  }, 60_000);

  it("菜单每一行配一个图标：墨线的内联 SVG，读屏不念", async () => {
    const page = await open();
    await playing(page);
    await page.keyboard.press("Escape");
    await page.clock.runFor(100);
    const rows = await page.evaluate(() =>
      [...document.querySelectorAll("#menu .menu-items button")]
        .filter((b: any) => !b.hidden)
        .map((b: any) => {
          const svg = b.querySelector("svg.mi");
          const use = svg?.querySelector("use")?.getAttribute("href");
          const r = svg?.getBoundingClientRect();
          return { go: b.dataset.go, use, hidden: svg?.getAttribute("aria-hidden"), w: r?.width ?? 0, sym: !!(use && document.querySelector(use)) };
        }),
    );
    expect(rows.length).toBeGreaterThan(3);
    for (const r of rows) expect(r, r.go).toMatchObject({ hidden: "true", sym: true });
    for (const r of rows) expect(r.w, r.go).toBeGreaterThan(14);
    await page.close();
  }, 30_000);

  it("菜单每项后面的小字：只写状态（新局后面的玩法），那一页的目录不写；底下按键那行在菜单里按过方向键才出", async () => {
    const page = await open();
    await playing(page);
    await page.keyboard.press("Escape");
    await page.clock.runFor(300);
    const look = () =>
      page.evaluate(() => ({
        smalls: Object.fromEntries([...document.querySelectorAll("#menu .menu-items button")].filter((b: any) => !b.hidden).map((b: any) => [b.dataset.go, b.querySelector("small")?.textContent.trim() ?? ""])),
        keys: getComputedStyle(document.querySelector("#menu .menu-keys")).visibility,
        toc: document.querySelectorAll("#menu .menu-toc").length,
        kinds: document.querySelector("#menu .menu-kinds").getAttribute("aria-label"),
      }));
    const before = await look();
    expect(before.smalls.new).toContain("认真下");
    for (const go of ["old", "ai", "settings"]) expect(before.smalls[go], go).toBe("");
    expect(before.toc).toBe(0);
    expect(before.kinds).toBe("换棋");
    expect(before.keys).toBe("hidden");
    await page.keyboard.press("ArrowDown");
    expect((await look()).keys).toBe("visible");
    await page.close();
  }, 30_000);

  it("竖写她那一句：不止一个分句就分开写——开头那一句（不写结尾的句读）一列大字，后面两列淡小字、放不下截断「…」；坐标立着；截断的悬停整句，点了、回车拉开对话；读屏念整句", async () => {
    const page = await open();
    await playing(page);
    const say = (text: string) =>
      page.evaluate((t: string) => window.__deliver({ type: "her", id: `h${t.length}`, kind: "moment", text: t, via: "model", done: true, turn: 6 }), text);
    const look = () =>
      page.evaluate(() => {
        const s = document.getElementById("herline-say");
        const hd = s.querySelector(".herline-head");
        const tl = s.querySelector(".herline-tail");
        const cols = (e: any) => (e ? Math.round(e.getBoundingClientRect().width / parseFloat(getComputedStyle(e).lineHeight)) : 0);
        const hr = document.getElementById("herline").getBoundingClientRect();
        return {
          fs: parseFloat(getComputedStyle(s).fontSize),
          cols: Math.round(s.scrollWidth / parseFloat(getComputedStyle(s).lineHeight)),
          cut: s.classList.contains("cut"),
          split: s.classList.contains("split"),
          head: hd?.textContent ?? null,
          headCols: cols(hd),
          headHidden: hd?.getAttribute("aria-hidden") ?? null,
          tail: tl?.textContent ?? null,
          tailCols: cols(tl),
          tailFs: tl ? parseFloat(getComputedStyle(tl).fontSize) : 0,
          tailHidden: tl?.getAttribute("aria-hidden") ?? null,
          upright: [...s.querySelectorAll(".herline-head .num, .herline-tail .num")].map((n: any) => [n.textContent, getComputedStyle(n).textCombineUpright]),
          title: s.title,
          tab: s.tabIndex,
          all: s.textContent,
          clear: hr.right <= document.getElementById("board").getBoundingClientRect().left,
        };
      });
    await say("这一手有点意思。");
    await page.clock.runFor(1500);
    let h = await look();
    expect(h).toMatchObject({ cols: 1, cut: false, split: false, head: null, title: "" });
    expect(h.fs).toBeGreaterThan(30);
    // 两个分句的短句（一列放得下）也分开写：开头「请」一列大字（不写「。」），后面淡小字；整句都看得见，不算截断
    const OPEN = "请。慢慢来，不着急。";
    await say(OPEN);
    await page.clock.runFor(1500);
    h = await look();
    expect(h).toMatchObject({ split: true, cut: false, head: "请", tail: "慢慢来，不着急。", headCols: 1, tailCols: 1, headHidden: "true", title: "", tab: -1, clear: true });
    expect(h.tailFs).toBeLessThan(h.fs * 0.7);
    // 大字 + 去掉的那个句读 + 小字 = 整句；悬停、读屏是整句原文
    expect(h.head + "。" + h.tail).toBe(OPEN);
    expect(h.all.endsWith(OPEN)).toBe(true);
    await say(LONG);
    await page.clock.runFor(1500);
    h = await look();
    expect(h).toMatchObject({ cut: true, split: true, head: "你这一手挂得早了点", headCols: 1, headHidden: "true", tailHidden: "true", title: LONG, tab: 0, clear: true });
    // 开头那一列是大字，后面的话小一截、最多两列，放不下截断
    expect(h.fs).toBeGreaterThanOrEqual(24);
    expect(h.tailFs).toBeLessThan(h.fs * 0.7);
    expect(h.tailCols).toBeGreaterThanOrEqual(1);
    expect(h.tailCols).toBeLessThanOrEqual(2);
    // 这一句后面的话两列放得下：整段都在，不截断（大字 + 去掉的那个句读 + 小字 = 整句）
    expect(h.head + "，" + h.tail).toBe(LONG);
    // 读屏那一份是整句
    expect(h.all.endsWith(LONG)).toBe(true);
    // 再排一次（按钮换一套的动画播完会再摆）：照样按整句分，不拿截过的那半句当整句。
    // 无限循环的动画（呼吸、窗外这些）finish() 会抛 InvalidStateError，跳过它们
    await page.evaluate(() =>
      document.getAnimations().forEach((a: any) => {
        if (a.effect?.getComputedTiming().endTime !== Infinity) a.finish();
      }),
    );
    await page.clock.runFor(500);
    const again = await look();
    expect(again).toMatchObject({ split: true, head: h.head, tail: h.tail });
    // 看得见的两段加读屏那一份整句（没有多放一份）
    expect(again.all).toBe(again.head! + again.tail! + LONG);
    await page.click("#herline-say");
    await page.clock.runFor(500);
    expect(await page.evaluate(() => document.getElementById("chat").classList.contains("open"))).toBe(true);
    await page.keyboard.press("Escape");
    await page.clock.runFor(500);
    // 带坐标的一句：坐标（字母加数字）在大字、小字里都立着（纵中横），挨着汉字的半角空格不写，截断也不把坐标截成两半
    const COORD = "J9 下去，这五颗就只剩一口气了，我 G9 一提就完。该先在 J7 补一手，稳稳的；不补也行，那就得在 H8 先打一下，再看她怎么应；" + LONG + LONG;
    await say(COORD);
    await page.clock.runFor(1500);
    h = await look();
    expect(h).toMatchObject({ split: true, head: "J9下去", title: COORD, tailCols: 2 });
    // 两列放不下：末尾截断补「…」，截下来的是开头那一段（去掉挨着汉字的空格）
    expect(h.tail!.endsWith("…")).toBe(true);
    expect(COORD.replace(/ /g, "").startsWith(h.head + "，" + h.tail!.slice(0, -1).replace(/[，、；：。]$/, ""))).toBe(true);
    expect(h.upright.length).toBeGreaterThanOrEqual(2);
    for (const [t, u] of h.upright) {
      expect(t).toMatch(/^[A-Z]?\d{1,2}$/);
      expect(u).toBe("all");
    }
    // 键盘：Tab 到那一句、回车拉开对话
    await page.focus("#herline-say");
    await page.keyboard.press("Enter");
    await page.clock.runFor(500);
    expect(await page.evaluate(() => document.getElementById("chat").classList.contains("open"))).toBe(true);
    await page.keyboard.press("Escape");
    await page.clock.runFor(500);
    // 分开写过以后换一句短的：写的是新的那句，不放回旧的
    await say("好。");
    await page.clock.runFor(1500);
    h = await look();
    expect(h).toMatchObject({ cut: false, split: false, all: "好。", title: "", tab: -1 });
    await page.close();
  }, 30_000);

  it("竖写她那一句整块在她的罐正下方：左右和罐居中（差不过 4px），不压罐、不压棋盘和最左那一列（1200×780、900×640）", async () => {
    for (const size of [
      { width: 1200, height: 780 },
      { width: 900, height: 640 },
    ]) {
      const page = await open({}, size);
      await playing(page);
      for (const text of ["请。慢慢来，不着急。", "这盘慢慢下。", LONG]) {
        await page.evaluate((t: string) => window.__deliver({ type: "her", id: `c${t.length}`, kind: "moment", text: t, via: "model", done: true, turn: 6 }), text);
        await page.clock.runFor(1500);
        await page.evaluate(() => document.getAnimations().forEach((a: any) => a.effect?.getComputedTiming().endTime !== Infinity && a.finish()));
        await page.clock.runFor(200);
        const g = await page.evaluate(() => {
          const wr = document.getElementById("wrap")!.getBoundingClientRect();
          const rel = (r: any) => ({ x0: r.left - wr.left, y0: r.top - wr.top, x1: r.right - wr.left, y1: r.bottom - wr.top });
          const bowl = (window.__boardGamesProps() as any[]).find((p) => p.type === "bowl" && p.color === 2);
          const rect = (id: string) => rel(document.getElementById(id)!.getBoundingClientRect());
          return { bowl, hl: rect("herline"), board: rect("board"), kinds: rect("kinds"), modes: rect("modes") };
        });
        const tag = `${size.width}×${size.height} ${text.slice(0, 6)}`;
        const { bowl, hl } = g;
        const hit = (a: any, b: any) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
        expect(hl.y0, `${tag} 在罐下面`).toBeGreaterThanOrEqual(bowl.y1);
        expect(hl.y0 - bowl.y1, `${tag} 离罐底只空一点`).toBeLessThan(24);
        expect(Math.abs((hl.x0 + hl.x1) / 2 - (bowl.x0 + bowl.x1) / 2), `${tag} 和罐居中`).toBeLessThanOrEqual(4);
        expect(hit(hl, bowl), `${tag} 不压罐`).toBe(false);
        expect(hl.x1, `${tag} 不压棋盘`).toBeLessThanOrEqual(g.board.x0);
        expect(hit(hl, g.kinds) || hit(hl, g.modes), `${tag} 不压最左那一列`).toBe(false);
      }
      await page.close();
    }
  }, 60_000);

  it("竖写她那一句的句读是竖排的：小字里的「。，」在字格右上（不在左下挤着下一个字）；大字不写结尾的句读", async () => {
    const page = await open();
    await playing(page);
    await page.evaluate(() => window.__deliver({ type: "her", id: "pu", kind: "moment", text: "请。慢慢来，不着急。", via: "model", done: true, turn: 6 }));
    await page.clock.runFor(1500);
    await page.evaluate(() => document.fonts.ready);
    // 逐字写出的遮罩播完
    await page.evaluate(() => document.getAnimations().forEach((a: any) => a.effect?.getComputedTiming().endTime !== Infinity && a.finish()));
    await page.clock.runFor(100);
    // 某一段里第 n 个某字的字格
    const cell = (sel: string, ch: string) =>
      page.evaluate(
        ([sel, ch]) => {
          const e = document.querySelector(sel)!;
          const w = document.createTreeWalker(e, 4 /* NodeFilter.SHOW_TEXT */);
          for (let t = w.nextNode(); t; t = w.nextNode()) {
            const i = (t.textContent ?? "").indexOf(ch);
            if (i < 0) continue;
            const r = document.createRange();
            r.setStart(t, i);
            r.setEnd(t, i + ch.length);
            const b = r.getBoundingClientRect();
            return { x: b.left, y: b.top, width: b.width, height: b.height };
          }
          return null;
        },
        [sel, ch],
      );
    // 字格里墨的重心（0–1，左上是 0）：截那一格，在页面里解码数深色的点
    const ink = async (sel: string, ch: string) => {
      const box = await cell(sel, ch);
      expect(box, `${sel} ${ch}`).not.toBeNull();
      const png = await (page as unknown as { screenshot(o: object): Promise<Buffer> }).screenshot({ clip: box });
      return page.evaluate(async (b64: string) => {
        const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        const bmp = await (window as any).createImageBitmap(new Blob([bin], { type: "image/png" }));
        const c = document.createElement("canvas");
        c.width = bmp.width;
        c.height = bmp.height;
        const g = c.getContext("2d")!;
        g.drawImage(bmp, 0, 0);
        const d = g.getImageData(0, 0, c.width, c.height).data;
        const lumAt = (i: number) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        // 比纸色深一截的算墨（小字是淡墨）
        let paper = 0;
        for (let i = 0; i < d.length; i += 4) paper = Math.max(paper, lumAt(i));
        let sx = 0;
        let sy = 0;
        let n = 0;
        for (let i = 0; i < d.length; i += 4) {
          if (lumAt(i) > paper - 60) continue;
          const p = i / 4;
          sx += p % c.width;
          sy += Math.floor(p / c.width);
          n++;
        }
        return { cx: sx / n / c.width, cy: sy / n / c.height, n };
      }, png.toString("base64"));
    };
    expect(await page.evaluate(() => document.querySelector(".herline-head")!.textContent)).toBe("请");
    for (const [sel, ch] of [
      [".herline-tail", "，"],
      [".herline-tail", "。"],
    ] as const) {
      const k = await ink(sel, ch);
      expect(k.n, `${sel} ${ch} 有墨`).toBeGreaterThan(3);
      expect(k.cx, `${sel} ${ch} 靠右`).toBeGreaterThan(0.5);
      expect(k.cy, `${sel} ${ch} 靠上`).toBeLessThan(0.5);
    }
    // 只有一个分句的整列大字：书法里的「。」也是竖排的（BG Punct V，宋体的竖排字形）
    await page.evaluate(() => window.__deliver({ type: "her", id: "pu1", kind: "moment", text: "这盘慢慢下。", via: "model", done: true, turn: 7 }));
    await page.clock.runFor(1500);
    await page.evaluate(() => document.getAnimations().forEach((a: any) => a.effect?.getComputedTiming().endTime !== Infinity && a.finish()));
    await page.clock.runFor(100);
    expect(await page.evaluate(() => document.getElementById("herline-say")!.classList.contains("split"))).toBe(false);
    const whole = await ink("#herline-say", "。");
    expect(whole.n, "整列 。 有墨").toBeGreaterThan(3);
    expect(whole.cx, "整列 。 靠右").toBeGreaterThan(0.5);
    expect(whole.cy, "整列 。 靠上").toBeLessThan(0.5);
    // 竖写那一句的句读用宋体的竖排字形，字还是书法
    const fam = await page.evaluate(() => getComputedStyle(document.getElementById("herline-say")!).fontFamily);
    expect(fam.startsWith('"BG Punct V"')).toBe(true);
    expect(fam).toContain("BG Brush");
    await page.close();
  }, 30_000);

  // 蒙层、菜单那一列、点进去的页空处也挂 cirra.drag；按钮上照旧不拖
  it("菜单开着、点进棋录：蒙层、菜单空处、页上的字按下去拖窗口；按钮上不拖", async () => {
    const page = await open();
    await playing(page);
    const drags = await page.evaluate(() => window.__drags);
    for (const id of ["veil", "menu", "side"]) expect(drags, id).toContain(id);
    // 拖窗口那一下：在元素上按下（只发 mousedown，不点：点蒙层会收起菜单）
    const down = (sel: string) =>
      page.evaluate((s: string) => {
        window.__dragged.length = 0;
        document.querySelector(s).dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
        return window.__dragged.length > 0;
      }, sel);
    await page.click("#menubtn");
    await page.clock.runFor(100);
    expect(await down("#veil")).toBe(true);
    expect(await down("#menu .menu-h")).toBe(true);
    expect(await down("#menu .menu-lbl")).toBe(true);
    expect(await down('#menu [data-go="old"]')).toBe(false);
    expect(await down('#menu [data-mk="go"]')).toBe(false);
    // 每一项撑满整行以后，行与行之间的缝（列表本身）照旧能拖
    expect(await down("#menu .menu-items")).toBe(true);
    await page.click('#menu [data-go="old"]');
    await page.clock.runFor(100);
    await page.evaluate(() => window.__deliver({ type: "records", offset: 0, total: 190, rows: [{ id: "a", game: "gomoku", startedAt: Date.parse("2026-11-20T20:00:00"), mode: "play", level: "normal", you: "black", result: "you", turns: 20, herSaid: 5, youAsked: 1, reviewed: false }] }));
    await page.clock.runFor(100);
    // 页上「留最近 200 局」那一行字上能拖（180 局起才写）；那一局（按钮）上不拖
    const textSel = await page.evaluate(() => {
      const t = [...document.querySelectorAll("#p-game *")].find((e: any) => e.children.length === 0 && /留最近/.test(e.textContent) && e.getClientRects().length);
      t.id = t.id || "keep-note";
      return `#${t.id}`;
    });
    expect(await down(textSel)).toBe(true);
    expect(await down("#p-game .recs button")).toBe(false);
    // 设置页：开关（输入框、label 里的 input）上不拖，小标题上拖
    await page.click('#menu [data-go="settings"]');
    await page.clock.runFor(100);
    expect(await down("#p-settings .set-h")).toBe(true);
    expect(await down("#debug-on")).toBe(false);
    await page.close();
  }, 30_000);

  // 新局页按「开始」「另开一局」以后菜单、蒙层都收起，焦点在棋盘（启蒙的课表那一块是课表）。
  // 查的时候发现：一局下完（自动进复盘）点菜单「新局」什么都不出、菜单干开着——现在先不复盘、再开新局页
  const afterStart = (page: Page) =>
    page.evaluate(() => ({
      menu: !document.getElementById("menu").hidden,
      veil: !document.getElementById("veil").hidden,
      sheet: !document.getElementById("sheet").hidden,
      focus: document.activeElement?.id ?? "",
    }));
  it("按「开始」开局：菜单、蒙层收起，焦点在棋盘（开窗那一页、菜单里进的、残局、启蒙、动效「少」）", async () => {
    // menu：开局前菜单开没开（已经在新局页上点菜单「新局」是收起菜单、回到这一页，菜单不留着）
    const cases: { name: string; prefs: Msg; prep?: (p: Page) => Promise<void>; focus: string; menu: boolean }[] = [
      { name: "开窗时的新局页", prefs: {}, focus: "board", menu: false },
      { name: "菜单里进的新局页", prefs: {}, prep: (p) => menuNew(p), focus: "board", menu: false },
      { name: "动效「少」", prefs: { motion: "less" }, focus: "board", menu: false },
    ];
    for (const c of cases) {
      const page = await open(c.prefs);
      await c.prep?.(page);
      await page.clock.runFor(100);
      expect((await afterStart(page)).menu, c.name).toBe(c.menu);
      // 菜单开着时蒙层盖着盘（天元也在下面）：先收菜单（Esc），玩法还是刚挑的那个，再点天元
      if (c.menu) {
        await page.keyboard.press("Escape");
        await page.clock.runFor(300);
      }
      await page.click("#sheet-go");
      await page.clock.runFor(300);
      expect(await afterStart(page), c.name).toEqual({ menu: false, veil: false, sheet: false, focus: c.focus });
      await page.close();
    }
    // 五子棋左列的玩法签点了直接进那一页（没有「开始」），焦点在棋盘
    for (const c of [{ name: "左列点残局", prefs: {}, rail: "puzzle", focus: "board" }]) {
      const page = await open(c.prefs);
      for (let k = 0; k < 3 && (await page.isVisible("#menu")); k++) {
        await page.keyboard.press("Escape");
        await page.clock.runFor(300);
      }
      await page.click(`#modes [data-rail="${c.rail}"]`);
      await page.clock.runFor(300);
      expect(await afterStart(page), c.name).toEqual({ menu: false, veil: false, sheet: false, focus: c.focus });
      await page.close();
    }
  }, 60_000);

  it("下着时菜单「新局」→ 问认负（认负，另开一局）回到新局页、下完了复盘着点菜单「新局」→「开始」：都收起菜单", async () => {
    let page = await open();
    await playing(page);
    await page.click("#menubtn");
    await page.clock.runFor(100);
    await page.click('#menu [data-go="new"]');
    await page.clock.runFor(100);
    // 不盖笺，直接问（菜单已经收了）；问的那张小笺在桌上。认负的终局大字和印播完回到新局页，焦点在天元
    await page.click("#confirm-yes");
    await page.clock.runFor(3000);
    expect(await afterStart(page)).toEqual({ menu: false, veil: false, sheet: true, focus: "sheet-go" });
    await page.close();

    page = await open();
    await playing(page);
    await page.evaluate(() => window.__boardGamesEnd({ youResigned: true }));
    for (let k = 0; k < 120 && !(await page.evaluate(() => !!window.__boardGames().review)); k++) await page.clock.runFor(100);
    expect(await page.evaluate(() => !!window.__boardGames().review)).toBe(true);
    await page.click("#menubtn");
    await page.clock.runFor(100);
    await page.click('#menu [data-go="new"]');
    await page.clock.runFor(100);
    // 以前：复盘着 toggleSheet 不理，新局页不出
    expect((await afterStart(page)).sheet).toBe(true);
    expect(await page.evaluate(() => !!window.__boardGames().review)).toBe(false);
    await page.click("#sheet-go");
    await page.clock.runFor(300);
    expect(await afterStart(page)).toEqual({ menu: false, veil: false, sheet: false, focus: "board" });
    await page.close();
  }, 60_000);

  // 下面那一列每一项撑满整行、至少 32 像素高；
  // 五子棋宽、中窗口的玩法在最左边一列，菜单顶上不列；宽、中窗口都看
  it("菜单每一项整行能点：撑满那一列、至少 32 像素高；五子棋宽、中窗口菜单顶上没有玩法", async () => {
    for (const size of [{ width: 1200, height: 900 }, { width: 760, height: 520 }]) {
      const page = await open({}, size);
      await playing(page);
      await page.click("#menubtn");
      await page.clock.runFor(100);
      const m = await page.evaluate(() => {
        const col = document.querySelector("#menu .menu-items").getBoundingClientRect();
        const cs = getComputedStyle(document.querySelector("#menu .menu-items"));
        const pad = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
        const rows = [...document.querySelectorAll("#menu .menu-items button")].filter((b: any) => !b.hidden && b.getClientRects().length).map((b: any) => b.getBoundingClientRect());
        const modes = [...document.querySelectorAll("#menu .menu-modes button")].filter((b: any) => b.getClientRects().length).map((b: any) => b.getBoundingClientRect());
        return {
          inner: col.width - pad,
          rows: rows.map((r: any) => ({ w: r.width, h: r.height })),
          modeN: modes.length,
        };
      });
      expect(m.rows.length).toBeGreaterThanOrEqual(4);
      for (const r of m.rows) {
        // 以前按钮只有字那么宽（「棋缘」约 70 像素）
        expect(r.w, JSON.stringify(size)).toBeGreaterThanOrEqual(m.inner - 2);
        expect(r.h).toBeGreaterThanOrEqual(32);
      }
      // 五子棋宽、中窗口的玩法在最左边一列的玩法签上，菜单顶上不列
      expect(m.modeN).toBe(0);
      // 点「棋录」那一行最右边（字外面）也进得去
      const at = await page.evaluate(() => {
        const r = document.querySelector('#menu [data-go="old"]').getBoundingClientRect();
        return { x: r.right - 6, y: r.top + r.height / 2 };
      });
      await (page as any).mouse.click(at.x, at.y);
      await page.clock.runFor(100);
      expect(await page.evaluate(() => document.getElementById("card").dataset.page)).toBe("old");
      await page.close();
    }
  }, 40_000);

  // 以前滚动区底下给「往下还有」让出一条，
  // 滚到底这一条收回去，滚动区一下子高 30–40 像素。现在滚动区高度、滚动位置在滚到底前后都不变（差不超过 1 像素），「往下还有」只淡掉
  it("棋录、设置滚到底：滚动区不变高、滚动位置不跳；「往下还有」只淡掉", async () => {
    const ROWS = Array.from({ length: 30 }, (_, k) => ({ id: `r${k}`, game: "gomoku", startedAt: Date.parse("2026-11-20T20:00:00") - k * 3600e3, mode: "play", level: "normal", you: "black", result: k % 2 ? "her" : "you", turns: 20 + k, herSaid: 5, youAsked: 1, reviewed: false }));
    for (const size of [{ width: 1200, height: 900 }, { width: 760, height: 520 }])
      for (const [go, sel] of [["old", "#p-game .recs"], ["settings", "#p-settings"]] as const) {
        const page = await open({}, size);
        await playing(page);
        await page.click("#menubtn");
        await page.clock.runFor(100);
        await page.click(`#menu [data-go="${go}"]`);
        if (go === "old") await page.evaluate((rows: unknown) => window.__deliver({ type: "records", offset: 0, total: 30, rows }), ROWS);
        await page.clock.runFor(200);
        // 换页时各段往上浮的那一下（menu.css 的 side-in）播完再量：浮的时候底下多出 8 像素可滚
        await page.evaluate(() => document.getAnimations().forEach((a: any) => a.effect.getComputedTiming().endTime !== Infinity && a.finish()));
        const at = (to: "top" | "near" | "end") =>
          page.evaluate(
            ([s, t]: [string, string]) => {
              const e = [...document.querySelectorAll(s)].find((x: any) => x.getClientRects().length);
              const max = e.scrollHeight - e.clientHeight;
              e.scrollTop = t === "top" ? 0 : t === "near" ? max - 2 : max;
              e.dispatchEvent(new Event("scroll"));
              const b = document.getElementById("side-more");
              return { h: e.getBoundingClientRect().height, top: e.scrollTop, max: e.scrollHeight - e.clientHeight, more: !b.hidden && !b.hasAttribute("data-off") };
            },
            [sel, to] as [string, string],
          );
        const a = await at("top");
        const tag = `${go} ${size.width}`;
        expect(a.max, tag).toBeGreaterThan(0);
        expect(a.more, tag).toBe(true);
        const b = await at("near");
        await page.clock.runFor(50);
        const c = await at("end");
        // 以前：a.h 比 c.h 矮 30–40 像素（底下让出的那一条在滚到底时收回去）
        expect(Math.abs(c.h - a.h), tag).toBeLessThanOrEqual(1);
        expect(Math.abs(c.h - b.h), tag).toBeLessThanOrEqual(1);
        expect(Math.abs(c.max - b.max), tag).toBeLessThanOrEqual(1);
        expect(Math.abs(c.top - c.max), tag).toBeLessThanOrEqual(1);
        expect(c.more, tag).toBe(false);
        await page.close();
      }
  }, 90_000);
});
