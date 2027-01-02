// 先做的 5 处在真页面上走一遍
// 第 5 条新局笺开着时光照层静着；第 8 条上沿不截半个词；第 14 条叫不了模型时说一声；
// 第 21 条设置分组、长说明收成一行；第 26 条地图、课表盖住棋盘时效果层藏起来。纯逻辑在 ux-audit2.test.ts。
// 要无头 Chromium（Playwright）：装了才跑，没装（比如 CI）整组跳过。时间一律用 Playwright 的假时钟。
import type { Server } from "node:http";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, NO_LIGHT, serveWeb, pw, stageOff, type Page, type Browser } from "./dom-setup.js";
import { openPage, openSavedTab } from "./helpers.js";

type Msg = Record<string, unknown>;
// page.evaluate 里的函数在页面里跑；这里的 tsconfig 不带 DOM 的类型，页面里的东西都当 any
/* eslint-disable @typescript-eslint/no-explicit-any */
declare const window: any;
declare const document: any;

const web = join(__dirname, "..", "web");
const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "adaptive", adaptOffered: false, adaptSeen: true, game: "gomoku", goSize: 9, goHandicap: 0, talkLevel: "normal", seenNew: [] as string[] };
const BANK = JSON.parse(readFileSync(join(web, "puzzles", "gomoku-win.json"), "utf8")) as Msg[];
const WIDE = { width: 1200, height: 780 };
const CAN = (ids: string[], debug = false) => ({ type: "access", access: { debug, as: null, stage: 2, real: 2, stageName: "棋友", can: Object.fromEntries(ids.map((id) => [id, true])) } });
const C15 = "ABCDEFGHIJKLMNO";
const at = (n: string) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
const XQ = ["h2e2", "h9g7", "h0g2", "i9h9"].map((t) => (t.charCodeAt(0) - 97 + Number(t[1]) * 9) | ((t.charCodeAt(2) - 97 + Number(t[3]) * 9) << 7));

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("先做的 5 处（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    // 光照层要开着（第 5 条看它静没静）：本机走显卡，拿不到退回 swiftshader + 测试精度（test/screens/launch.mjs）
    const b = await launchBrowser(pw!.chromium, { lit: true });
    browser = b.browser;
    query = b.litQuery ? `?${b.litQuery}` : "?litq=low";
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });
  let query = "";

  async function open(prefs: Msg = {}, { size = WIDE, msgs = [] as Msg[], realSize = false } = {}) {
    const page = await browser.newPage({ viewport: size });
    // 测「窗口多大怎么排」的：关掉固定画面，按真实窗口排（固定画面里页面看到的窗口总是 1600 × 900 起）
    if (realSize) await stageOff(page);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await pauseClock(page, new Date("2026-11-22T12:00:01"));
    await page.goto(`${base}${query}`);
    await page.waitForFunction(() => !!window.__deliver);
    await deliver(page, [...msgs, { type: "prefs", prefs: { ...PREFS, ...prefs }, talkLevel: "normal" }]);
    await page.evaluate(() => document.fonts.ready);
    // 偏好里那一页（设置、棋缘……）在菜单里，点进去
    await openSavedTab(page);
    return page;
  }
  const deliver = (page: Page, ms: Msg[]) => page.evaluate((list) => list.forEach((m: Msg) => window.__deliver(m)), ms);
  const text = (page: Page, sel: string) => page.evaluate((s) => document.querySelector(s)?.textContent ?? null, sel);
  /** 项名（lbl）旁那个「?」：聚焦以后悬停的字（整句）、管哪一段、读屏念的名字。 */
  const hint = async (page: Page, lbl: string) => {
    await page.focus(`${lbl} + .set-hint`);
    return page.evaluate((s) => {
      const b = document.querySelector(`${s} + .set-hint`);
      return { title: b.title, controls: b.getAttribute("aria-controls"), label: b.getAttribute("aria-label") };
    }, lbl);
  };
  /** 这个元素的字有没有被截（scrollWidth 超出）。 */
  const clipped = (page: Page, sel: string) =>
    page.evaluate((s) => {
      const e = document.querySelector(s);
      // 只给读屏的（.sr-only，1px 宽：做题时上沿左边不写）不算截，和页面 fitStrip 的量法一样
      return !!e && e.getClientRects().length > 0 && !e.classList.contains("sr-only") && e.scrollWidth > e.clientWidth + 1;
    }, sel);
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

  it("第 5 条：盖在棋盘上的新局笺开着时光照层静着（不画窗影），收起笺就不静了；空盘的新局页不盖笺、不静", async () => {
    // 测的是光照层：开着（页面测试默认关，NO_LIGHT）
    const calm = (p: Page) => p.evaluate(() => window.__boardGamesLighting.calm());
    const page = await open({ lighting: "live" });
    // 五子棋还没开局是新局页（空盘、不虚化）：光照照常
    expect(await page.evaluate(() => document.getElementById("sheet").hasAttribute("data-np"))).toBe(true);
    expect(await calm(page)).toBe(false);
    await page.evaluate((m) => window.__boardGamesSetup(m, { you: "black" }), ["H8", "H9"].map(at));
    expect(await page.isVisible("#sheet")).toBe(false);
    expect(await calm(page)).toBe(false);
    await page.close();
    // 残局里从菜单点「新局」：笺盖在题上（虚化），光照层静着；Esc 收起就不静了
    const p2 = await open({ lighting: "live", mode: "puzzle", tab: "primer" });
    await puzzle(p2);
    expect(await calm(p2)).toBe(false);
    await p2.click("#menubtn");
    await p2.click('#menu [data-go="new"]');
    await p2.clock.runFor(100);
    expect(await p2.evaluate(() => ({ shown: !document.getElementById("sheet").hidden, np: document.getElementById("sheet").hasAttribute("data-np") }))).toEqual({ shown: true, np: false });
    expect(await calm(p2)).toBe(true);
    for (let k = 0; k < 4 && !(await p2.evaluate(() => document.getElementById("sheet").hidden)); k++) {
      await p2.keyboard.press("Escape");
      await p2.clock.runFor(100);
    }
    expect(await p2.evaluate(() => document.getElementById("sheet").hidden)).toBe(true);
    expect(await calm(p2)).toBe(false);
    await p2.close();
  }, 60_000);

  it("第 8 条：宽窗口残局、启蒙上沿不截半个词（挤时第一格先退到短的）", async () => {
    const page = await open({ mode: "puzzle", tab: "primer" });
    await puzzle(page);
    expect(await clipped(page, "#status")).toBe(false);
    expect(await clipped(page, "#modeline")).toBe(false);
    expect(await text(page, "#modeline")).toContain("第 2 档");
    await page.evaluate(() => window.__boardGamesPrimer.open(0, "xiangqi"));
    await page.clock.runFor(200);
    // 第一课开头是演示，往下才是第 1 题
    expect(await clipped(page, "#modeline")).toBe(false);
    await page.evaluate(() => window.__boardGamesPrimer.test().next());
    await page.clock.runFor(200);
    expect(await clipped(page, "#status")).toBe(false);
    expect(await clipped(page, "#modeline")).toBe(false);
    expect(await text(page, "#modeline")).toMatch(/^第 1 \/ \d+ 题/);
    await page.close();
  }, 60_000);

  it("第 14 条：接了模型但这会儿叫不了，对局页写「她现在只说台词」，悬停写为什么；根本没接的不写；叫得了照旧写还能说几句", async () => {
    const page = await open();
    // 插件还没报之前不说（免得一打开先闪一下）
    expect(await text(page, "#left")).not.toBe("她现在只说台词");
    await deliver(page, [{ type: "left", available: false, left: null }]);
    expect(await text(page, "#left")).toBe("");
    await deliver(page, [{ type: "left", available: true, left: { round: 2, day: 40, dayMax: 100, low: false, ready: false, level: "normal" } }]);
    expect(await text(page, "#left")).toBe("她现在只说台词");
    expect(await page.getAttribute("#left", "title")).toContain("现在叫不了模型");
    // 叫得了：剩得多时不写，剩得不多（10 句以内）才写「今日还能说 N 句」
    await deliver(page, [{ type: "left", available: true, left: { round: 2, day: 40, dayMax: 100, low: false, ready: true, level: "normal" } }]);
    expect(await text(page, "#left")).toBe("");
    await deliver(page, [{ type: "left", available: true, left: { round: 2, day: 8, dayMax: 100, low: false, ready: true, level: "normal" } }]);
    expect(await text(page, "#left")).toBe("今日还能说 8 句");
    await page.close();
  }, 30_000);

  it("没有模型（available: false，单独运行）：不出随便打字的输入框、设置里不出「局后她提一句」；有模型照旧（docs/standalone.md §13）", async () => {
    const page = await open();
    const hidden = (id: string) => page.evaluate((i: string) => document.getElementById(i).hidden, id);
    // 还没报之前照旧（Cirra 里不闪）
    expect(await hidden("askform")).toBe(false);
    await deliver(page, [{ type: "left", available: false, left: null }]);
    expect(await hidden("askform")).toBe(true);
    // 「这步怎么样」「提示」那一排还在
    expect(await hidden("askbox")).toBe(false);
    expect(await hidden("quick")).toBe(false);
    expect(await page.evaluate(() => document.getElementById("lbl-aftertalk").parentElement.hidden)).toBe(true);
    await deliver(page, [{ type: "left", available: true, left: { round: 2, day: 40, dayMax: 100, low: false, ready: false, level: "normal" } }]);
    expect(await hidden("askform")).toBe(false);
    expect(await page.evaluate(() => document.getElementById("lbl-aftertalk").parentElement.hidden)).toBe(false);
    await page.close();
  }, 30_000);

  it("第 21 条：设置分成 画面 · 声响 · 行棋 · 棋伴 · 按键 · 旧记（改名）；说明不常驻，项名旁「?」点开，会变的说明换字不丢按钮", async () => {
    const page = await open({ tab: "settings", game: "xiangqi" });
    const heads = await page.evaluate(() => [...document.querySelectorAll("#p-settings .set-h")].map((e: any) => e.textContent.trim()));
    // 按键提示不占棋盘下面那一行了，全的写在设置「按键」这一节（在「她」和「记录」之间）
    // 各节改名：看 → 画面、听 → 声响、棋名 → 行棋（下面第一行写哪种棋的规矩）、她 → 棋伴、记录 → 旧记
    expect(heads.slice(0, 6)).toEqual(["画面", "声响", "行棋", "棋伴", "按键", "旧记"]);
    expect(await text(page, "#game-note")).toMatch(/^象棋：/);
    // 说明默认藏着，每一段都有一个「?」管着
    const hints = await page.evaluate(() =>
      [...document.querySelectorAll("#p-settings .hint-note")].map((e: any) => ({
        hint: e.dataset.hint,
        shown: e.getClientRects().length > 0,
        btn: !!document.querySelector(`#p-settings .set-hint[aria-controls="${e.id}"]`),
      })),
    );
    expect(hints.length).toBeGreaterThanOrEqual(8);
    expect(hints.every((h: any) => h.hint === "closed" && !h.shown && h.btn)).toBe(true);
    // 点「字号」旁的「?」：那一段出来，读屏念「收起」；再点收回去
    const sel = '#p-settings .set-hint[aria-controls]';
    const first = await page.evaluate((s) => {
      const b = document.querySelector(s) as any;
      b.click();
      const note = document.getElementById(b.getAttribute("aria-controls")) as any;
      return { prev: b.previousElementSibling.id, open: note.dataset.hint, shown: note.getClientRects().length > 0, expanded: b.getAttribute("aria-expanded"), label: b.getAttribute("aria-label") };
    }, sel);
    expect(first).toEqual({ prev: "lbl-textsize", open: "open", shown: true, expanded: "true", label: "收起「字号」的说明" });
    // 节标题的字不带「?」（字由 CSS 画）
    expect(await text(page, "#set-game-h")).toBe("行棋");
    // 按键、清理默认折成一行
    expect(await page.evaluate(() => ["keys-fold", "clears-fold"].map((i) => (document.getElementById(i) as any).open))).toEqual([false, false]);
    expect(await page.isVisible("#clear-notes")).toBe(false);
    // 换棋种：棋名那一段的标题跟着
    await deliver(page, [{ type: "prefs", prefs: { ...PREFS, tab: "settings", game: "go" }, talkLevel: "normal" }]);
    // 标题一直是「行棋」，跟着换的是下面第一行的规矩（以前标题就是棋名）
    expect(await text(page, "#set-game-h")).toBe("行棋");
    expect(await text(page, "#game-note")).toMatch(/^围棋：/);
    await page.close();
    // 「她的话」在「对手」那一页：说明收在项名旁的「?」里（和设置页一样），换了那一段的字跟着变
    const ai = await open({ tab: "ai", game: "xiangqi" });
    await ai.click('[data-talk="quiet"]');
    const talk = await ai.evaluate(() => {
      const el = document.getElementById("talk-note");
      const hint = document.querySelector('.set-hint[aria-controls="talk-note"]');
      return { text: el.textContent ?? "", state: el.dataset.hint, btn: !!hint };
    });
    expect(talk.btn).toBe(true);
    expect(talk.state).toBe("closed");
    expect(talk.text).toContain("大错、快赢快输、终局她一定说");
    await ai.close();
  }, 30_000);

  it("第 26 条：棋盘换成课表（游历地图同一个做法）时效果层藏起来，回到棋盘再露出来", async () => {
    const page = await open({ game: "go" });
    await page.evaluate(() => window.__boardGamesPrimer.open(undefined, "go"));
    await page.clock.runFor(200);
    expect(await page.isVisible("#primer-list")).toBe(true);
    expect(await page.evaluate(() => window.getComputedStyle(document.getElementById("fx")).visibility)).toBe("hidden");
    await page.evaluate(() => window.__boardGamesPrimer.open(0, "go"));
    await page.clock.runFor(200);
    expect(await page.isVisible("#board")).toBe(true);
    expect(await page.evaluate(() => window.getComputedStyle(document.getElementById("fx")).visibility)).toBe("visible");
    await page.close();
  }, 30_000);

  // 不用挑方向的那几条 ——
  it("第 15、22、23 条：设置里写还剩几句；局后她提一句是开 / 关两格；象棋引擎没装时收成一行 +「怎么装 ›」", async () => {
    const page = await open({ tab: "settings", game: "xiangqi" });
    expect(await page.getAttribute("[data-aftertalk='on']", "aria-checked")).toBe("true");
    await page.click("[data-aftertalk='off']");
    const last = await page.evaluate(() => window.__sent.filter((m: any) => m.type === "prefs").at(-1));
    expect(last.prefs.afterTalk).toBe(false);
    expect(await page.getAttribute("[data-aftertalk='off']", "aria-checked")).toBe("true");
    await page.close();
    // 还剩几句、象棋引擎挪进「对手」那一页
    const ai = await open({ tab: "ai", game: "xiangqi" });
    await deliver(ai, [{ type: "left", available: true, left: { round: 2, day: 71, dayMax: 100, low: false, ready: true, level: "normal" } }]);
    expect(await text(ai, "#day")).toBe("今日还能说 71 句（所有小游戏一共 100 句）"); // 用词：今天 → 今日
    {
    const page = ai;
    expect(await page.isVisible("#xqeng-state")).toBe(true);
    expect(await page.isVisible("#xqeng-more")).toBe(true);
    for (const sel of ["#xqeng-path", "#xqeng-find", "#xqeng-how"]) expect(await page.isVisible(sel), sel).toBe(false);
    await page.click("#xqeng-more");
    expect(await page.isVisible("#xqeng-path")).toBe(true);
    expect(await page.isVisible("#xqeng-how")).toBe(true);
    expect(await page.isVisible("#xqeng-more")).toBe(false);
    await page.close();
    }
  }, 30_000);

  it("「对手」那一页（docs/standalone.md §14）：下棋 · 分析 · 说话三段；难度和新局页是同一个；象棋才有引擎（没有形势条）；起不了程序时不出 Pikafish；没有模型写只说台词", async () => {
    const page = await open({ tab: "ai", game: "xiangqi", level: "normal" });
    expect(await page.isVisible("#p-ai")).toBe(true);
    expect(await page.evaluate(() => [...document.querySelectorAll("#p-ai .set-h")].map((e: any) => e.textContent.trim()))).toEqual(["下棋", "分析", "说话"]);
    // 设置那一页不再有这些
    expect(await page.evaluate(() => ["lbl-talk", "xq-engine", "day"].filter((i) => document.getElementById(i).closest("#p-settings")))).toEqual([]);
    // 难度：点这里的「不留手」，新局页那一排跟着亮
    await page.click('#p-ai [data-level="hard"]');
    const sent = await page.evaluate(() => window.__sent.filter((m: any) => m.type === "prefs").at(-1));
    expect(sent.prefs.level).toBe("hard");
    expect(await page.evaluate(() => document.querySelector('#sheet-levels [data-level="hard"]').getAttribute("aria-checked"))).toBe("true");
    expect(await page.isVisible("#xq-engine")).toBe(true);
    // 「形势条」那一项拿掉了
    expect(await page.evaluate(() => !!document.getElementById("lbl-xqbar") || !!document.querySelector("[data-xqbar]"))).toBe(false);
    // 难度下面那一句说明收进项名旁的「?」：不摊成一段，悬停、读屏拿得到整句
    expect(await page.isVisible("#ai-level-note")).toBe(false);
    expect(await hint(page, "#lbl-ai-level")).toMatchObject({ controls: "ai-level-note", title: expect.stringContaining("按棋种记") });
    // 起不了程序（网页版）：Pikafish 那一块换成一行「象棋引擎 ? 自带」，为什么在「?」里
    await deliver(page, [{ type: "xq-engine", state: { kind: "none" }, config: { on: true, path: "", evalFile: "", ms: 1000 }, programs: false }]);
    expect(await page.isVisible("#xq-engine")).toBe(false);
    expect(await page.isVisible("#ai-noprog")).toBe(true);
    expect(await text(page, "#ai-noprog")).toContain("接不了 Pikafish");
    expect(await text(page, "#ai-noprog .eng-val")).toBe("自带");
    expect(await page.isVisible("#ai-noprog-note")).toBe(false);
    expect(await hint(page, "#ai-noprog > .lbl")).toMatchObject({ controls: "ai-noprog-note", title: expect.stringContaining("接不了 Pikafish") });
    // 没有模型
    await deliver(page, [{ type: "left", available: false, left: null }]);
    expect(await text(page, "#day")).toBe("没接模型，她只说备好的台词，下棋、复盘照常。");
    // 五子棋：没有象棋引擎那一块，有「五子棋引擎」（Rapfi，docs/board-games/rapfi.md）：没装时收起来，只留一行和「怎么装 ›」
    await deliver(page, [{ type: "prefs", prefs: { ...PREFS, tab: "ai", game: "gomoku" }, talkLevel: "normal" }]);
    expect(await page.isVisible("#ai-xq-engine")).toBe(false);
    expect(await page.isVisible("#xqeng-steps")).toBe(false);
    // 没有要设的：「分析」整组不出，不留空标题
    expect(await page.isVisible("#ai-ana-h")).toBe(false);
    expect(await page.isVisible("#gm-engine")).toBe(true);
    expect(await text(page, "#gmeng-state")).toContain("装了 Rapfi");
    expect(await page.isVisible("#gmeng-more")).toBe(true);
    expect(await page.isVisible("#gmeng-path")).toBe(false);
    await page.click("#gmeng-more");
    expect(await page.isVisible("#gmeng-path")).toBe(true);
    // 起不了程序：换成一行说明
    await deliver(page, [{ type: "gm-engine", state: { kind: "none" }, config: { on: true, path: "" }, programs: false }]);
    expect(await page.isVisible("#gm-engine")).toBe(false);
    expect(await text(page, "#ai-gm-noprog")).toContain("接不了 Rapfi");
    expect(await text(page, "#ai-gm-noprog .eng-val")).toBe("自带");
    expect(await page.isVisible("#ai-gm-noprog-note")).toBe(false);
    expect(await hint(page, "#ai-gm-noprog > .lbl")).toMatchObject({ controls: "ai-gm-noprog-note", title: expect.stringContaining("接不了 Rapfi") });
    // 点「?」摊开那一句，再点收起
    await page.click("#ai-gm-noprog > .set-hint");
    expect(await page.isVisible("#ai-gm-noprog-note")).toBe(true);
    await page.click("#ai-gm-noprog > .set-hint");
    expect(await page.isVisible("#ai-gm-noprog-note")).toBe(false);
    await page.close();
  }, 30_000);

  // 「再来一盘」那一条（#again，在棋盘下面那一行）拿掉了，
  // 等它浮出改成等收尾（右边「本局」拉开），量它的位置改成量它不在、纸签第三个是「再来一局」
  it("第 3、7 条：连五那一手上沿的结果先藏着、大字砸下才亮；印让过最右一列（棋盘下面不再有「再来一盘」那一条）", async () => {
    // 动效「正常」（系统「减少动态效果」是「关」：大字静着、上沿当场就亮）
    const page = await open({ motion: "normal" }, { size: WIDE });
    await page.evaluate(() => window.__boardGamesScene("gomoku-five", { act: true }));
    await page.clock.runFor(20);
    // 字已经写了（读屏马上念），只是看不见
    expect(await text(page, "#status")).toMatch(/^胜 · \d+ 手$/);
    expect(await page.evaluate(() => document.getElementById("status").classList.contains("hold"))).toBe(true);
    // 播完：赢了停在终局，对话、复盘都不自己拉开
    const held = () => page.evaluate(() => document.getElementById("status").classList.contains("hold"));
    for (let k = 0; k < 100 && (await held()); k++) await page.clock.runFor(200);
    expect(await held()).toBe(false);
    for (let k = 0; k < 30; k++) await page.clock.runFor(200);
    expect(await page.evaluate(() => ["chat", "ledger"].filter((id) => document.getElementById(id).classList.contains("open")))).toEqual([]);
    const g = await page.evaluate(() => {
      const seal = document.getElementById("seal");
      const board = document.getElementById("board").getBoundingClientRect();
      const [x0] = window.__boardGamesPointOf(0);
      const [x1] = window.__boardGamesPointOf(1);
      const [x14] = window.__boardGamesPointOf(14);
      return {
        left: seal.offsetLeft,
        col: x14,
        step: x1 - x0,
        strip: !!document.getElementById("again"),
        slip: document.getElementById("act3").textContent,
      };
    });
    expect(g.strip).toBe(false);
    expect(g.slip).toBe("再来一局");
    // 印照旧在棋盘右边、让过最右一列的子
    expect(g.left, JSON.stringify(g)).toBeGreaterThanOrEqual(g.col + g.step * 0.5);
    // 拉开右边「本局」那张笺（复盘）：它盖住棋盘右沿，印挪到棋盘左边的桌面上（不被笺挡住）
    await page.click("#ledger-toggle");
    await page.clock.runFor(800);
    expect(await page.evaluate(() => document.getElementById("ledger").classList.contains("open"))).toBe(true);
    const flipped = await page.evaluate(() => ({ left: document.getElementById("seal").offsetLeft, right: document.getElementById("seal").getBoundingClientRect().right, stage: document.getElementById("stage").getBoundingClientRect().left }));
    expect(flipped.left, JSON.stringify(flipped)).toBeLessThan(0);
    expect(flipped.right).toBeLessThanOrEqual(flipped.stage + 1);
    // 收起笺：回到右边，让过最右一列的子
    await page.click("#ledger-toggle");
    await page.clock.runFor(800);
    expect(await page.evaluate(() => document.getElementById("seal").offsetLeft)).toBeGreaterThanOrEqual(g.col + g.step * 0.5);
    await page.close();
  }, 60_000);

  it("整窗一张棋桌第二步：她最新那一句竖写在棋盘左边（神色小印、提议跟着），整句放得下、不压棋盘；对话在左下角横写一行，点了展开、Esc 收起", async () => {
    const page = await open({ level: "normal" });
    await page.evaluate((m) => (window.__boardGamesSetup(m, { you: "black" }), window.__boardGamesHush()), ["H8", "H9", "I7", "G9", "G7", "I9"].map(at));
    await deliver(page, [
      { type: "her", id: "a", kind: "moment", text: "开局还算稳。", via: "model", done: true, turn: 2 },
      { type: "her", id: "b", kind: "moment", text: "这一手有点意思。", via: "model", done: true, turn: 6 },
      { type: "shift-offer", game: "gomoku", level: "hard" },
    ]);
    await page.clock.runFor(100);
    const g = await page.evaluate(() => {
      const r = (id: string) => document.getElementById(id).getBoundingClientRect();
      const say = document.getElementById("herline-say");
      return {
        text: say.textContent,
        vertical: window.getComputedStyle(say).writingMode,
        right: r("herline").right <= r("board").left,
        inWin: r("herline").left >= 0,
        offer: document.getElementById("shift").parentElement.id,
        // 对话收在左下角横写的一行（和棋盘下沿齐、在棋盘左边），她那一句在它上面、不压它
        chatSide: Math.abs(r("chat-toggle").bottom - r("board").bottom) < 2 && r("chat-toggle").right <= r("board").left && r("herline").bottom <= r("chat-toggle").top + 1,
        tabVertical: window.getComputedStyle(document.querySelector("#chat-toggle .chat-tab")).writingMode,
        // 笺收着（里面是「这一局」那一页，收着时那一页回侧边栏，不在笺里）
        logHidden: document.getElementById("chat-panel").inert && document.getElementById("p-game").parentElement.id === "side",
      };
    });
    expect(g).toEqual({ text: "这一手有点意思。", vertical: "vertical-rl", right: true, inWin: true, offer: "herline-offer", chatSide: true, tabVertical: "horizontal-tb", logHidden: true });
    // 点开：笺里是「这一局」那一页（菜单「和她说话」并进来了）——整段对话（她两句）、和她说那一块都在；Esc 收起，焦点回那个按钮
    await page.click("#chat-toggle");
    const o = await page.evaluate(() => ({
      lines: [...document.querySelectorAll("#feed .her")].map((p: any) => p.textContent).filter((t: string) => /开局还算稳|有点意思/.test(t)).length,
      home: document.getElementById("p-game").parentElement.id,
      ask: !!document.getElementById("chat-panel").contains(document.getElementById("askbox")),
      sub: window.getComputedStyle(document.querySelector('#p-game .sub2 [data-sub="review"]')).display,
      focus: document.activeElement.id,
      exp: document.getElementById("chat-toggle").getAttribute("aria-expanded"),
    }));
    // 「对话 · 复盘 · 棋录」那一行的字在笺里不出（复盘、棋录在菜单里）
    expect(o).toEqual({ lines: 2, home: "chat-body", ask: true, sub: "none", focus: "ask", exp: "true" });
    // 展开的那张笺在窗口里、从右边来；她那一句（右边竖写）先让开
    const pnl = await page.evaluate(() => {
      const r = document.getElementById("chat-panel").getBoundingClientRect();
      return { inWin: r.left >= 0 && r.right <= window.innerWidth + 1, herline: window.getComputedStyle(document.getElementById("herline")).visibility };
    });
    expect(pnl).toEqual({ inWin: true, herline: "hidden" });
    await page.keyboard.press("Escape");
    const c = await page.evaluate(() => ({ hidden: document.getElementById("chat-panel").inert, focus: document.activeElement.id, home: document.getElementById("p-game").parentElement.id, menu: !document.getElementById("menu").hidden }));
    expect(c).toEqual({ hidden: true, focus: "chat-toggle", home: "side", menu: false });
    // 再点一下那一条：开；再点：收（「再点或按 Esc 收回」）
    await page.click("#chat-toggle");
    expect(await page.getAttribute("#chat-toggle", "aria-expanded")).toBe("true");
    await page.click("#chat-toggle");
    expect(await page.getAttribute("#chat-toggle", "aria-expanded")).toBe("false");
    expect(await page.evaluate(() => document.getElementById("chat-panel").inert)).toBe(true);
    await page.close();
  }, 30_000);

  it("整窗一张棋桌第三步：按钮只剩墨字（没有纸底；下着时第三个是「求和」，墨色）；象棋吃掉的子在桌上棋盒里、刚吃的那一颗有落点", async () => {
    const page = await open({ game: "xiangqi" });
    const caps = ["h2e2", "h7h3", "i0i1", "a6a5", "i1h1", "a5a4", "h1h3", "b7b0"].map((t) => (t.charCodeAt(0) - 97 + Number(t[1]) * 9) | ((t.charCodeAt(2) - 97 + Number(t[3]) * 9) << 7));
    await page.evaluate((m) => (window.__boardGamesSetup(m, { game: "xiangqi" }), window.__boardGamesHush()), caps);
    await page.clock.runFor(100);
    const g = await page.evaluate(() => {
      const cs = (id: string) => window.getComputedStyle(document.getElementById(id));
      const nw = document.querySelector("#capmarks [data-cap-new]");
      return { bg1: cs("act1").backgroundImage, bg3: cs("act3").backgroundImage, red: document.getElementById("act3").classList.contains("red"), newPiece: nw?.textContent ?? null };
    });
    expect(g.bg1).toBe("none");
    expect(g.bg3).toBe("none");
    // 下着时第三个从「新局」（朱色）换成了「求和」，求和是墨色；朱色留给开始、再来一盘
    expect(g.red).toBe(false);
    expect(await text(page, "#act3")).toBe("求和");
    expect(g.newPiece).toBe("马");
    await page.close();
  }, 30_000);
  // 菜单栏可以滚动但不要滚动条，只有下方的内容（从接着下开始）可以滚动；菜单开着时顶部的三棋切换隐藏（和菜单里的重复），整个菜单顶到顶部。
  it("菜单：顶到上沿；「棋枰」、换棋、玩法不动，只有下面那一列滚、没有滚动条、滚得动的那头渐隐；左上棋签藏起来；不出窗口、不压「枰」", async () => {
    const sizes = [
      { width: 1200, height: 900 },
      { width: 1200, height: 560 },
      { width: 760, height: 520 },
      { width: 760, height: 400 },
      // 很矮（窗口拖到最矮）：下面那一列要滚
      { width: 760, height: 330 },
    ];
    const page = await open({ textSize: "l", textV: 2 }, { realSize: true });
    await page.evaluate((m) => (window.__boardGamesSetup(m, { you: "black" }), window.__boardGamesHush()), ["H8", "H9", "I7", "G9"].map(at));
    await page.evaluate(() => document.getElementById("board")?.blur());
    await page.keyboard.press("Escape");
    expect(await page.isVisible("#menu")).toBe(true);
    expect(await page.evaluate(() => !!document.querySelector('#menu [data-go="close"]'))).toBe(false);
    // 左上三枚棋签藏起来（菜单里有大的），「枰」还在
    expect(await page.evaluate(() => ({ kinds: window.getComputedStyle(document.getElementById("kinds")).visibility, pin: window.getComputedStyle(document.getElementById("menubtn")).visibility }))).toEqual({ kinds: "hidden", pin: "visible" });
    let scrolled = 0;
    for (const sz of sizes) {
      await page.setViewportSize(sz);
      await page.clock.runFor(100);
      // 重排跟真的画面帧走（不跟假时钟）：等菜单按这个窗口大小量过
      await page.waitForFunction((k: string) => document.getElementById("menu").dataset.fitAt === k, `${sz.width}x${sz.height}`);
      const m = await page.evaluate(() => {
        const e = document.getElementById("menu");
        const list = e.querySelector(".menu-items");
        const r = e.getBoundingClientRect();
        const pin = document.getElementById("menubtn").getBoundingClientRect();
        const kids = [...e.children].filter((c: any) => c.getClientRects().length).map((c: any) => c.getBoundingClientRect());
        const ls = window.getComputedStyle(list);
        return {
          // 整个菜单不滚，只有下面那一列
          menuScroll: e.scrollHeight > e.clientHeight + 1,
          listScroll: ls.overflowY,
          bar: ls.scrollbarWidth,
          top: r.top <= 16,
          out: r.bottom > window.innerHeight + 1 || r.right > window.innerWidth + 1,
          overPin: kids.some((b: any) => b.left < pin.right && b.right > pin.left && b.top < pin.bottom && b.bottom > pin.top),
          more: list.scrollHeight > list.clientHeight + 1,
          fade: list.hasAttribute("data-more-below"),
        };
      });
      expect({ ...m, more: undefined, fade: undefined }, `${sz.width}x${sz.height}`).toEqual({ menuScroll: false, listScroll: "auto", bar: "none", top: true, out: false, overPin: false, more: undefined, fade: undefined });
      // 滚得动时底下渐隐（没有滚动条，靠这个看出来还有）
      expect(m.fade, `${sz.width}x${sz.height}`).toBe(m.more);
      if (m.more) scrolled++;
    }
    // 矮窗口确实要滚；滚到底：上头渐隐、底下不再渐隐，「棋枰」没跟着滚
    expect(scrolled).toBeGreaterThan(0);
    const end = await page.evaluate(() => {
      const list = document.querySelector("#menu .menu-items");
      const h0 = document.querySelector("#menu .menu-h").getBoundingClientRect().top;
      list.scrollTop = list.scrollHeight;
      list.dispatchEvent(new Event("scroll"));
      return { above: list.hasAttribute("data-more-above"), below: list.hasAttribute("data-more-below"), still: document.querySelector("#menu .menu-h").getBoundingClientRect().top === h0 };
    });
    expect(end).toEqual({ above: true, below: false, still: true });
    await page.close();
  }, 40_000);

  it("长页面滚到底：上沿渐隐（data-more-above），字不出上沿；滚回顶上就没了", async () => {
    const page = await open({ tab: "settings" }, { size: WIDE });
    const st = await page.evaluate(() => {
      const e = document.getElementById("p-settings");
      const before = e.hasAttribute("data-more-above");
      e.scrollTop = e.scrollHeight;
      e.dispatchEvent(new Event("scroll"));
      return { before, scrolled: e.scrollTop > 0 };
    });
    await page.clock.runFor(50);
    const after = await page.evaluate(() => {
      const e = document.getElementById("p-settings");
      return { above: e.hasAttribute("data-more-above"), mask: window.getComputedStyle(e).maskImage !== "none", below: e.getBoundingClientRect().top >= 0 };
    });
    expect(st).toEqual({ before: false, scrolled: true });
    expect(after).toEqual({ above: true, mask: true, below: true });
    await page.evaluate(() => {
      const e = document.getElementById("p-settings");
      e.scrollTop = 0;
      e.dispatchEvent(new Event("scroll"));
    });
    await page.clock.runFor(50);
    expect(await page.evaluate(() => document.getElementById("p-settings").hasAttribute("data-more-above"))).toBe(false);
    await page.close();
  }, 30_000);

  it("对话记录：宽窗口是左下一列，不从窗沿滑进来；收着那一行不压棋盘，拉开的那一列在窗口里", async () => {
    const trans = async (motion: string) => {
      const page = await open({ motion }, { size: WIDE });
      await page.evaluate((m) => (window.__boardGamesSetup(m, { you: "black" }), window.__boardGamesHush()), ["H8", "H9", "I7", "G9"].map(at));
      await deliver(page, [{ type: "her", id: "b", kind: "moment", text: "这一手有点意思。", via: "model", done: true, turn: 4 }]);
      await page.clock.runFor(100);
      const g = await page.evaluate(() => {
        const cs = window.getComputedStyle(document.getElementById("chat"));
        const t = document.getElementById("chat-toggle").getBoundingClientRect();
        const b = document.getElementById("board").getBoundingClientRect();
        return {
          stack: document.getElementById("chat").classList.contains("stack"),
          slide: cs.transitionProperty.includes("translate") && parseFloat(cs.transitionDuration) > 0,
          // 看得见的纸签不压棋盘（右边的透明边只用来把点得到的范围凑到 32px，不算）
          clearOfBoard: t.right - parseFloat(window.getComputedStyle(document.getElementById("chat-toggle")).borderRightWidth) <= b.left + 1,
        };
      });
      await page.click("#chat-toggle");
      await page.clock.runFor(600);
      // 拉开有 CSS 过渡（跟真的时间走，不跟假时钟）：等它整张在窗口里（进不来就超时）
      await page.waitForFunction(() => {
        const r = document.getElementById("chat-panel").getBoundingClientRect();
        return r.left >= -1 && r.right <= window.innerWidth + 1;
      });
      const p = await page.evaluate(() => {
        const r = document.getElementById("chat-panel").getBoundingClientRect();
        return r.left >= -1 && r.right <= window.innerWidth + 1;
      });
      await page.close();
      return { ...g, panelInWin: p };
    };
    // 左下一列（test/talk-stack.dom.test.ts 管它的位置），动效正常也不从窗沿滑进来，收着那一行不压棋盘、拉开的那一列在窗口里
    const w = await trans("normal");
    expect(w).toEqual({ stack: true, slide: false, clearOfBoard: true, panelInWin: true });
  }, 60_000);
});
