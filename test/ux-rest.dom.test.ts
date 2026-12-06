// 剩下的 6 处在真页面上走一遍
// 刚解锁的花样自动展开细则一次、带小点；侧边栏长说明默认收起；窄窗口底下四个页名；上沿第一格带「你执什么」不截断；
// 键盘提示在棋盘下沿、和「下一步」并存。复盘画法的纯逻辑在 ux-rest.test.ts。
// 要无头 Chromium（Playwright）：装了才跑，没装（比如 CI）整组跳过。时间一律用 Playwright 的假时钟。
import type { Server } from "node:http";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, NO_LIGHT, serveWeb, pw, type Page, type Browser } from "./dom-setup.js";
import { openPage } from "./helpers.js";

type Msg = Record<string, unknown>;
// page.evaluate 里的函数在页面里跑；这里的 tsconfig 不带 DOM 的类型，页面里的东西都当 any
/* eslint-disable @typescript-eslint/no-explicit-any */
declare const window: any;
declare const document: any;

const web = join(__dirname, "..", "web");
// 执子定成你先（默认随机）：这里测的不是先后手，开局要和以前一样轮到你
const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "adaptive", adaptOffered: false, adaptSeen: true, game: "gomoku", goSize: 9, goHandicap: 0, talkLevel: "normal", seenNew: [] as string[], sides: { gomoku: "first", go: "first", xiangqi: "first" } };
const BANK = JSON.parse(readFileSync(join(web, "puzzles", "gomoku-win.json"), "utf8")) as Msg[];
const WIDE = { width: 1200, height: 780 };
const NARROW = { width: 380, height: 560 };
const CAN = (ids: string[], debug = false) => ({ type: "access", access: { debug, as: null, stage: 2, real: 2, stageName: "棋友", can: Object.fromEntries(ids.map((id) => [id, true])) } });
const C15 = "ABCDEFGHIJKLMNO";
const at = (n: string) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
const XQ = ["h2e2", "h9g7", "h0g2", "i9h9"].map((t) => (t.charCodeAt(0) - 97 + Number(t[1]) * 9) | ((t.charCodeAt(2) - 97 + Number(t[3]) * 9) << 7));

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("剩下的 6 处（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    // 本机默认走显卡（光照层开着、真的在算光），拿不到显卡退回 swiftshader（test/screens/launch.mjs）
    browser = (await launchBrowser(pw!.chromium)).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  /** 开一页（假时钟、停着），先推 msgs（access……）再给偏好。 */
  /** 键盘提示那一行的字（「下完了 · 再来一盘」也住在 #keyrow 里，藏着时 textContent 也读得到，所以只读提示那一块）。 */
  async function open(prefs: Msg = {}, { size = WIDE, msgs = [] as Msg[] } = {}) {
    const page = await browser.newPage({ viewport: size });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await pauseClock(page, new Date("2026-11-22T12:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await deliver(page, [...msgs, { type: "prefs", prefs: { ...PREFS, ...prefs }, talkLevel: "normal" }]);
    await page.evaluate(() => document.fonts.ready);
    return page;
  }
  const deliver = (page: Page, ms: Msg[]) => page.evaluate((list) => list.forEach((m: Msg) => window.__deliver(m)), ms);
  const lastPrefs = (page: Page) => page.evaluate(() => (window.__sent as Msg[]).filter((m) => m.type === "prefs").at(-1)?.prefs ?? null) as Promise<Msg | null>;
  const playGomoku = (page: Page) => page.evaluate((m) => window.__boardGamesSetup(m, { you: "black" }), ["H8", "H9", "I7", "G9"].map(at));
  const more = (page: Page) => page.getAttribute("#sheet-more", "aria-expanded");
  const dots = (page: Page) => page.evaluate(() => [...document.querySelectorAll("#sheet .chip.fresh")].map((b: any) => b.textContent));
  /** 这个元素的字有没有被截、有没有伸出上沿。 */
  const fits = (page: Page, sel: string) =>
    page.evaluate((s) => {
      const e = document.querySelector(s);
      const bar = e.closest(".main").getBoundingClientRect();
      const r = e.getBoundingClientRect();
      // 这一局的按钮在棋盘下沿的盘边里，不算上沿那几格；上沿那几格照旧一行
      return e.scrollWidth <= e.clientWidth + 1 && r.right <= bar.right + 1 && (r.height < 40 || !!e.closest("#slips"));
    }, sel);
  const rect = (page: Page, sel: string) =>
    page.evaluate((s) => {
      const r = document.querySelector(s).getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, height: r.height };
    }, sel);
  /** 开一道残局（第 2 档活三题），等页面再证完。 */
  async function puzzle(page: Page) {
    const p = BANK.find((x) => x.kind === "vct" && x.n === 3 && x.level === 2) ?? BANK[0];
    await page.evaluate(() => window.__boardGamesPrimer.puzzle("page"));
    await deliver(page, [{ type: "puzzle", view: { level: p.level, done: 1, own: 1, total: BANK.length, puzzle: p, brk: false } }]);
    for (let k = 0; k < 400; k++) {
      if (await page.evaluate(() => window.__boardGamesPrimer.snapshot().state === "ready")) return;
      await page.clock.runFor(50);
    }
    throw new Error("残局没摆好");
  }

  it("第 1 条：刚解锁的花样——新局笺的细则自动展开一次、那个按钮带小点；当场记成看过，偏好「细则展开着」不动", async () => {
    // 细则只在窄窗口的新局页上有（宽、中窗口花样是一行，见下一条）
    const page = await open({ seenNew: ["blitz"] }, { size: NARROW, msgs: [CAN(["blitz", "series"])] });
    expect(await page.isVisible("#sheet")).toBe(true);
    expect(await more(page)).toBe("true");
    expect(await page.textContent("#sheet-more")).toBe("收起细则");
    expect(await dots(page)).toEqual(["三局两胜"]);
    // 不只靠小点：读屏、悬停都说「新」
    expect(await page.getAttribute("#v-series", "aria-label")).toBe("三局两胜，新");
    expect(await page.getAttribute("#v-blitz", "aria-label")).toBeNull();
    // 花样各是什么写在悬停上（笺上不摆一段说明）；难度那一档的意思也在悬停上，对弈底下不再摆「照选的难度下……」
    expect(await page.getAttribute("#v-series", "title")).toMatch(/^新 · 三局两胜\n三局两胜：.*只在对弈里用，下一局起生效。$/);
    expect(await page.getAttribute("#v-blitz", "title")).toMatch(/^快棋：/);
    expect(await page.$("#variants-note")).toBeNull();
    expect(await page.getAttribute("#lv-adaptive", "title")).toMatch(/^棋逢对手：/);
    expect(await page.textContent("#level-note")).toBe("");
    expect(await page.textContent("#mode-note")).toBe("");
    expect(await page.getAttribute("#sheet-line", "title")).toMatch(/^照选的难度下/);
    const saved = await lastPrefs(page);
    expect(saved?.seenNew).toEqual(["blitz", "series"]);
    expect(saved?.sheetMore).toBeFalsy();
    // 点「收起细则」：收起、小点去掉；偏好还是「收着」
    await page.click("#sheet-more");
    expect(await more(page)).toBe("false");
    expect(await dots(page)).toEqual([]);
    expect((await lastPrefs(page))?.sheetMore).toBeFalsy();
    await page.close();
  }, 30_000);

  it("第 1 条：点了那个按钮小点就去掉；开一局再回新局笺不再自动展开", async () => {
    const page = await open({ seenNew: [] }, { size: NARROW, msgs: [CAN(["series"])] });
    expect(await dots(page)).toEqual(["三局两胜"]);
    await page.click("#v-series");
    expect(await dots(page)).toEqual([]);
    expect(await page.getAttribute("#v-series", "aria-pressed")).toBe("true");
    await page.click("#v-series");
    // 开一局（笺收起），再点上沿打开新局笺：细则收着
    await page.click("#sheet-go");
    expect(await page.isVisible("#sheet")).toBe(false);
    await page.click("#modeline");
    expect(await page.isVisible("#sheet")).toBe(true);
    expect(await more(page)).toBe("false");
    expect(await dots(page)).toEqual([]);
    await page.close();
  }, 30_000);

  it("第 1 条：关窗重开（偏好里记着看过）不再展开；下着的时候解锁的，下一次打开新局笺才展开", async () => {
    // 重开：插件把存着的 seenNew 发回来
    let page = await open({ seenNew: ["blitz", "series"] }, { size: NARROW, msgs: [CAN(["blitz", "series"])] });
    expect(await more(page)).toBe("false");
    expect(await dots(page)).toEqual([]);
    await page.close();
    // 下着棋时她提了镜子局：笺没开着，不动；点上沿打开笺 → 自动展开、带小点
    page = await open({ seenNew: [] }, { size: NARROW });
    await playGomoku(page);
    await deliver(page, [CAN(["mirror"])]);
    expect(await page.isVisible("#sheet")).toBe(false);
    expect((await lastPrefs(page))?.seenNew ?? []).toEqual([]);
    // 五子棋下着时点上沿是问认负、不开笺：这一局下完（认输）再点
    await page.evaluate(() => window.__boardGamesEnd({ youResigned: true }));
    await page.clock.runFor(1500);
    await page.click("#menubtn");
    await page.click('#menu [data-go="new"]');
    await page.clock.runFor(300);
    expect(await more(page)).toBe("true");
    expect(await dots(page)).toEqual(["镜子局"]);
    expect((await lastPrefs(page))?.seenNew).toEqual(["mirror"]);
    // 点「收起细则」：小点、自动展开都清掉（五子棋空盘的新局页没有可收起的笺，Esc、上沿都不起作用）
    await page.click("#sheet-more");
    expect(await more(page)).toBe("false");
    expect(await dots(page)).toEqual([]);
    await page.close();
  }, 30_000);

  it("第 1 条（宽、中窗口）：新局页花样是一行，刚解锁的花样小点挂在那一行的「换」上（读屏「换花样，有新的」）；点开小单子那一样也带点，点了就都去掉", async () => {
    const page = await open({ seenNew: [] }, { msgs: [CAN(["series"])] });
    const sw = "#variants .row-change";
    expect(await page.isVisible("#sheet-more")).toBe(false);
    expect(await page.isVisible("#variants")).toBe(true);
    expect(await page.textContent("#variants .row-val")).toBe("不开");
    expect(await page.evaluate((s) => document.querySelector(s).classList.contains("fresh"), sw)).toBe(true);
    expect(await page.getAttribute(sw, "aria-label")).toBe("换花样，有新的");
    await page.click(sw);
    expect(await dots(page)).toEqual(["三局两胜"]);
    await page.click("#v-series");
    expect(await dots(page)).toEqual([]);
    expect(await page.evaluate((s) => document.querySelector(s).classList.contains("fresh"), sw)).toBe(false);
    expect(await page.getAttribute(sw, "aria-label")).toBe("换花样");
    expect(await page.textContent("#variants .row-val")).toBe("三局两胜");
    expect((await lastPrefs(page))?.seenNew).toEqual(["series"]);
    await page.close();
  }, 30_000);

  it("第 1 条：调试模式开着（什么都能用）不算解锁——不展开、不带点、不记", async () => {
    const page = await open({ seenNew: [] }, { msgs: [CAN(["blitz", "series", "renju", "mirror"], true)] });
    expect(await more(page)).toBe("false");
    expect(await dots(page)).toEqual([]);
    expect((await lastPrefs(page))?.seenNew ?? []).toEqual([]);
    await page.close();
  }, 30_000);

  it("第 2 条：侧边栏长说明默认只露一行 +「展开」；键盘能点，aria-expanded 跟着变；整页重画以后还展开着", async () => {
    const page = await open();
    await puzzle(page);
    // 侧边栏那几页在 Esc 菜单里，残局的说明在「残局」那一页
    await openPage(page, "primer");
    const rule = "#primer-page p.pr-rule";
    expect(await page.getAttribute(rule, "data-fold")).toBe("closed");
    expect(await page.textContent(`${rule} .fold-btn`)).toBe("展开");
    expect(await page.getAttribute(`${rule} .fold-btn`, "aria-expanded")).toBe("false");
    const id = await page.getAttribute(`${rule} .fold-btn`, "aria-controls");
    expect(await page.textContent(`#${id}`)).toContain("每一手都要逼她");
    const h0 = (await rect(page, rule)).height;
    // 收着：一行，字被省略号截住（全文还在 DOM 里，读屏念得全）
    expect(await page.evaluate((s) => { const t = document.querySelector(s); return t.scrollWidth > t.clientWidth; }, `${rule} .fold-text`)).toBe(true);
    // 键盘：焦点到按钮、回车展开
    await page.focus(`${rule} .fold-btn`);
    await page.keyboard.press("Enter");
    expect(await page.getAttribute(rule, "data-fold")).toBe("open");
    expect(await page.getAttribute(`${rule} .fold-btn`, "aria-expanded")).toBe("true");
    expect(await page.textContent(`${rule} .fold-btn`)).toBe("收起");
    expect((await rect(page, rule)).height).toBeGreaterThan(h0 + 4);
    // 整页重画（她说了一句）：还展开着，焦点还在按钮上
    await deliver(page, [{ type: "her", id: "x1", kind: "moment", text: "慢慢想。", via: "line", done: true, turn: 0 }]);
    await page.evaluate(() => window.__boardGamesPrimer.test().tap("A1"));
    expect(await page.getAttribute(rule, "data-fold")).toBe("open");
    expect(await page.evaluate(() => document.activeElement?.className)).toBe("fold-btn");
    // 空格收起
    await page.keyboard.press("Space");
    expect(await page.getAttribute(rule, "data-fold")).toBe("closed");
    expect(await page.getAttribute(`${rule} .fold-btn`, "aria-expanded")).toBe("false");
    // 一行放得下的（「你执黑，3 手内连五。」不是长说明）没有按钮
    expect(await page.evaluate(() => document.querySelectorAll("#primer-page .pr-ask .fold-btn").length)).toBe(0);
    await page.close();
  }, 30_000);

  it("第 3 条：窄窗口底下四个页名——换成 Esc 菜单：点哪页就整屏那一页，左上「‹ 菜单」；Esc 回菜单、再 Esc 回棋桌", async () => {
    const page = await open({}, { size: NARROW });
    await playGomoku(page);
    const pg = () => page.evaluate(() => document.getElementById("card").dataset.page ?? null);
    // 点进去的是哪一页：#side 里没藏的那个 #p-…
    const tab = () => page.evaluate(() => document.querySelector("#side > .page:not([hidden])")?.id.slice(2));
    // 底下那一条（#traytabs，B3 删了）不要了：整个窗口是棋桌
    expect(await page.isVisible("#menu")).toBe(false);
    // Esc：菜单（焦点在第一项）；菜单里有 对局那三样、棋缘、设置
    await page.evaluate(() => document.getElementById("board").blur());
    await page.keyboard.press("Escape");
    expect(await page.isVisible("#menu")).toBe(true);
    // 菜单里拿掉了「收起小窗」（它其实是关窗，和右上 × 一样；最小化写进给主线的提案）
    expect(await page.evaluate(() => [...document.querySelectorAll("#menu [data-go]")].filter((b: any) => !b.hidden).map((b: any) => b.dataset.go))).toEqual(["back", "new", "old", "bond", "ai", "settings"]); // 多了「对手」；没有「暂停」（菜单开着棋就停着） // 「和她说话」并进了右边那张「这一局」；下着时没有「复盘本局」
    expect(await page.evaluate(() => document.activeElement?.dataset.go)).toBe("back");
    // 点「棋缘」：整屏那一页，菜单收起来，左上「‹ 菜单 棋缘」
    await page.click('#menu [data-go="bond"]');
    expect(await pg()).toBe("bond");
    expect(await tab()).toBe("bond");
    expect(await page.isVisible("#p-bond")).toBe(true);
    expect(await page.isVisible("#menu")).toBe(false);
    expect(await page.textContent("#menuback")).toContain("棋缘");
    // Esc 回菜单，再 Esc 回棋桌
    await page.keyboard.press("Escape");
    expect(await pg()).toBe(null);
    expect(await page.isVisible("#menu")).toBe(true);
    await page.keyboard.press("Escape");
    expect(await page.isVisible("#menu")).toBe(false);
    // 「‹ 菜单」也回菜单
    await openPage(page, "settings");
    expect(await tab()).toBe("settings");
    await page.click("#menuback");
    expect(await pg()).toBe(null);
    expect(await page.isVisible("#menu")).toBe(true);
    await page.close();
  }, 30_000);

  it("第 3 条：残局里第二个页名跟着叫「残局」；她说了话那一条多一行，页名还在", async () => {
    const page = await open({}, { size: NARROW });
    await puzzle(page);
    // 菜单里那一项跟着叫「残局」
    await page.evaluate(() => document.getElementById("menubtn").click());
    expect(await page.evaluate(() => [...document.querySelectorAll("#menu [data-go]")].filter((b: any) => !b.hidden).map((b: any) => b.querySelector("span").textContent))).toEqual(["续弈", "新局", "残局", "棋录", "棋缘", "对手", "设置"]); // 多了「对手」；没有「暂停」（菜单开着棋就停着） // 拿掉了「收起小窗」（是关窗，和 × 一样）、「和她说话」（并进了右边那张「本局」）；用词改了：接着下 → 续弈、复盘这一局 → 复盘本局；没下完时没有「复盘本局」
    await page.click('#menu [data-go="primer"]');
    expect(await page.evaluate(() => document.querySelector("#side > .page:not([hidden])")?.id.slice(2))).toBe("primer");
    await page.close();
  }, 30_000);

  it("第 4 条（只写轮到谁）：上沿第一格「轮到你」，1200 × 780 三种棋都不截断、不出框；第二格不写「对弈 · 」", async () => {
    let page = await open();
    await playGomoku(page);
    expect(await page.textContent("#status")).toBe("轮到你");
    expect(await page.textContent("#modeline")).toBe("棋逢对手");
    for (const s of ["#status", "#modeline", "#act3"]) expect(await fits(page, s), s).toBe(true);
    await page.close();
    page = await open({ game: "go" });
    await page.evaluate((m) => window.__boardGamesSetup(m, { game: "go", size: 9 }), [20, 24, 56, 60, 40]);
    expect(await page.textContent("#status")).toBe("轮到你");
    for (const s of ["#status", "#modeline", "#act3"]) expect(await fits(page, s), s).toBe(true);
    await page.close();
    page = await open({ game: "xiangqi" });
    await page.evaluate((m) => window.__boardGamesSetup(m, { game: "xiangqi" }), XQ);
    expect(await page.textContent("#status")).toBe("轮到你");
    expect(await page.textContent("#modeline")).toBe("棋逢对手");
    for (const s of ["#status", "#modeline", "#act3"]) expect(await fits(page, s), s).toBe(true);
    await page.close();
  }, 30_000);

  it("第 4 条：窄窗口第二行一行写完；放不下时第二格的条件从后往前去掉，不截半个词、不折行", async () => {
    let page = await open({}, { size: NARROW });
    await playGomoku(page);
    expect(await page.textContent("#nstatus")).toBe("轮到你 · 棋逢对手");
    expect(await fits(page, "#nstatus")).toBe(true);
    await page.close();
    // 开着限时、三局两胜：第一格只写「轮到你」，整句放得下（以前放不下、去掉最后一项）；剩多久看盘边的印，这里只写「限时」
    page = await open({ blitz: true, series: true }, { size: NARROW, msgs: [CAN(["blitz", "series"])] });
    await playGomoku(page);
    const t = (await page.textContent("#nstatus"))!;
    expect(t).toMatch(/^轮到你 · 棋逢对手 · 限时 · 三局两胜 0 : 0$/);
    expect(await fits(page, "#nstatus")).toBe(true);
    // 悬停写全
    expect(await page.getAttribute("#nstatus", "title")).toContain("三局两胜 0 : 0");
    // 只有你那一枚时间印，在盘上面；棋盘下面她说的那一行（两行长）压不着它
    await page.evaluate(() => window.__deliver({ type: "her", id: "t1", kind: "moment", text: "这一手你想好了没有？慢慢来，时间可不等人哦。", via: "line", done: true, turn: 4 }));
    expect(await page.evaluate(() => document.querySelectorAll("#tseals .tseal").length)).toBe(1);
    expect(await page.isVisible("#tseals .you")).toBe(true);
    const r = await page.evaluate(() => {
      const box = (s: string) => {
        const b = document.querySelector(s)!.getBoundingClientRect();
        return { top: b.top, bottom: b.bottom, left: b.left, right: b.right };
      };
      return { seal: box("#tseals .you"), board: box("#board"), line: box("#oneline") };
    });
    expect(r.seal.top).toBeGreaterThanOrEqual(0);
    expect(r.seal.bottom).toBeLessThanOrEqual(r.board.top);
    expect(r.line.bottom > r.seal.top && r.line.top < r.seal.bottom && r.line.right > r.seal.left && r.line.left < r.seal.right).toBe(false);
    await page.close();
  }, 30_000);

  it("第 4 条：宽窗口挤的时候（760 × 520）第一格退到不带执什么的，按钮不被挤出去", async () => {
    const page = await open({}, { size: { width: 760, height: 520 } });
    await playGomoku(page);
    // 上沿只剩签、状态、玩法（按钮是棋盘边的纸签），760 宽也放得下整句，不用退
    expect(await page.textContent("#status")).toBe("轮到你");
    expect(await fits(page, "#status")).toBe(true);
    expect(await fits(page, "#act3")).toBe(true);
    await page.close();
  }, 30_000);

  it("第 5 条：按键提示不再浮出——鼠标停在棋盘上什么都不出；全的在设置「按键」里", async () => {
    const page = await open();
    await playGomoku(page);
    const b = await rect(page, "#board");
    await page.mouse.move((b.left + b.right) / 2, (b.top + b.bottom) / 2);
    await page.mouse.move((b.left + b.right) / 2 + 3, (b.top + b.bottom) / 2 + 2);
    await page.clock.fastForward(1500);
    expect(await page.evaluate(() => !!document.getElementById("keytip"))).toBe(false);
    expect(await page.textContent("#keyrow")).not.toContain("方向键");
    expect(await page.evaluate(() => document.querySelectorAll("#side .note.keys").length)).toBe(0);
    await page.close();
  }, 30_000);

  // ── ── 

  it("新局页（五子棋）：点过单选项以后焦点停在那一项上，回车只按它自己，不开局；开局是天元那一颗", async () => {
    const page = await open();
    // 执子是直接摆开的单选（难度要先点「换」，点完焦点回「换」）；新局页没有菜单那一列，不用开菜单
    await page.click('#sheet [data-side="second"]');
    expect(await page.evaluate(() => document.activeElement?.getAttribute("aria-checked"))).not.toBeNull();
    await page.keyboard.press("Enter");
    await page.clock.runFor(500);
    expect((await page.evaluate(() => (window.__sent as Msg[]).filter((m) => m.type === "game-start"))).length).toBe(0);
    await page.click("#sheet-go");
    await page.clock.runFor(500);
    expect((await page.evaluate(() => (window.__sent as Msg[]).filter((m) => m.type === "game-start"))).length).toBe(1);
    await page.close();
  }, 30_000);

  it("指点局里 H 要提示：五子棋也接（以前只有围棋，设置「按键」早就写了）", async () => {
    const page = await open({ mode: "guide" });
    await playGomoku(page);
    await page.focus("#board");
    const before = await page.evaluate(() => (window.__sent as Msg[]).length);
    await page.keyboard.press("h");
    await page.clock.runFor(3000);
    const asked = await page.evaluate((n) => (window.__sent as Msg[]).slice(n).some((m) => m.type === "ask" && m.preset === "hint"), before);
    expect(asked).toBe(true);
    await page.close();
  }, 30_000);

  it("围棋下着时棋桌边多一枚「停一手」纸签，点了就停一手；五子棋没有", async () => {
    let page = await open({ game: "go" });
    await page.evaluate((m) => window.__boardGamesSetup(m, { game: "go", size: 9 }), [20, 24, 56, 60]);
    expect(await page.isVisible("#act4")).toBe(true);
    expect(await page.textContent("#act4")).toBe("停一手");
    expect(await page.getAttribute("#act4", "title")).toBe("停一手（P）");
    await page.click("#act4");
    await page.clock.runFor(300);
    expect(await page.textContent("#status")).toMatch(/她在想|停了一手|轮到你/);
    await page.close();
    page = await open();
    await playGomoku(page);
    expect(await page.isVisible("#act4")).toBe(false);
    await page.close();
  }, 30_000);
});
