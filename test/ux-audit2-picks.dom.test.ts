// 选定的几处在真页面上走一遍
// 第 4 条乙棋缘页头的手卷（五处落款、走过的盖印、旧事挂在那一段下面、窄窗口横着滚）、升阶后第一次看时落款盖印一次、页签小朱点；
// 第 4 条丙每天第一盘盘中浮「请」（换成每开一局整窗墨雾里的「请」；动效正常 · 少 · 关）；第 6 条甲盘面上的树影淡一半；第 12 条乙最新一句的书法头。
// 纯逻辑在 ux-audit2-picks.test.ts。要无头 Chromium（Playwright）：装了才跑，没装（比如 CI）整组跳过。时间一律用 Playwright 的假时钟。
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, readWeb, NO_LIGHT, listenSafe } from "./dom-setup.js";
import { openPage, openSavedTab } from "./helpers.js";

type Msg = Record<string, unknown>;
/* eslint-disable @typescript-eslint/no-explicit-any */
declare const window: any;
declare const document: any;
declare const getComputedStyle: any;
type Page = {
  keyboard: { press(k: string): Promise<void> };
  mouse: { click(x: number, y: number): Promise<void> };
  goto(u: string): Promise<unknown>;
  evaluate<T, A = unknown>(fn: ((a: A) => T) | string, arg?: A): Promise<T>;
  waitForFunction(fn: () => unknown, arg?: unknown, o?: unknown): Promise<unknown>;
  click(sel: string): Promise<void>;
  isVisible(sel: string): Promise<boolean>;
  clock: { install(o?: unknown): Promise<void>; pauseAt(t: Date): Promise<void>; runFor(ms: number): Promise<void> };
  emulateMedia(o: { reducedMotion: "reduce" | "no-preference" }): Promise<void>;
  close(): Promise<void>;
};
type Browser = { newPage(o: unknown): Promise<Page>; close(): Promise<void> };

let pw: { chromium: { launch(): Promise<Browser> } } | null = null;
try {
  pw = createRequire(import.meta.url)("playwright");
} catch {
  pw = null;
}

const web = join(__dirname, "..", "web");
const FAKE = `
  window.__sent = [];
  window.cirra = { send: (m) => window.__sent.push(m), onMessage: (fn) => { window.__deliver = fn; }, drag() {}, close() {}, onPause() {}, onResume() {} };
`;
const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".json": "application/json" };
// 执子定成你先（默认随机）：这里测的不是先后手，开局要和以前一样轮到你
const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: false, adaptSeen: true, game: "gomoku", goSize: 9, goHandicap: 0, talkLevel: "normal", seenNew: [] as string[], sides: { gomoku: "first", go: "first", xiangqi: "first" } };
const WIDE = { width: 1200, height: 780 };
const NARROW = { width: 380, height: 640 };
const NAMES = ["初识", "熟识", "棋友", "老对手", "知己"];
const BOND = {
  type: "bond",
  bond: {
    stage: 3,
    name: "老对手",
    line: "她开始记你赢她的那几盘了。",
    stages: NAMES.map((name, k) => ({ name, date: [null, "10-09", "10-21", "11-15", null][k] })),
    unlocked: [],
    ids: [],
    more: true,
  },
  items: [
    { id: "a", date: "11-15", text: "第 31 手翻盘，她到现在不服", kind: "chou", tag: "仇", game: "gomoku", rec: "r1", stage: 3 },
    { id: "b", date: "11-12", text: "你第一次在「全力以赴」赢她", kind: "en", tag: "恩", game: "xiangqi", rec: "r2", stage: 2 },
    { id: "c", date: "11-11", text: "你一局悔了 5 次棋", kind: "qu", tag: "趣", game: "gomoku", stage: 2 },
    { id: "d", date: "11-10", text: "她连赢了你 3 盘", kind: "qu", tag: "趣", game: "gomoku", stage: 2 },
  ],
  openings: [],
};

let server: Server;
let browser: Browser;
let base = "";
let query = "";

describe.skipIf(!pw)("选定的几处（页面）", () => {
  beforeAll(async () => {
    server = createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://x");
      if (url.pathname === "/_/window.js") return void res.writeHead(200, { "content-type": "text/javascript" }).end(FAKE);
      const file = normalize(join(web, url.pathname === "/" ? "index.html" : url.pathname));
      if (!file.startsWith(web) || !existsSync(file)) return void res.writeHead(404).end();
      res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(readWeb(file));
    });
    await listenSafe(server);
    const addr = server.address();
    base = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}/`;
    // 第 6 条看光照层交没交盘面：本机走显卡，拿不到退回 swiftshader + 测试精度（test/screens/launch.mjs）
    const b = await launchBrowser(pw!.chromium, { lit: true });
    browser = b.browser;
    query = b.litQuery ? `?${b.litQuery}` : "?litq=low";
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  async function open(prefs: Msg = {}, { size = WIDE } = {}) {
    const page = await browser.newPage({ viewport: size });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await pauseClock(page, new Date("2026-11-24T12:00:01"));
    await page.goto(`${base}${query}`);
    await page.waitForFunction(() => !!window.__deliver);
    await deliver(page, [{ type: "prefs", prefs: { ...PREFS, ...prefs }, talkLevel: "normal" }]);
    await page.evaluate(() => document.fonts.ready);
    // 偏好里那一页（设置、棋缘……）在菜单里，点进去
    await openSavedTab(page);
    return page;
  }
  const deliver = (page: Page, ms: Msg[]) => page.evaluate((list) => list.forEach((m: Msg) => window.__deliver(m)), ms);
  const lastPrefs = (page: Page) => page.evaluate(() => window.__sent.filter((m: any) => m.type === "prefs").at(-1)?.prefs ?? null);

  it("第 12 条：最新一句长的头一个短句书法、单独一行；短的整句书法；切不出的整句正文；旧话照旧宋体", async () => {
    const page = await open();
    await page.evaluate(() => window.__boardGamesSetup([], { you: "black" }));
    const say = async (answer: string) => {
      await deliver(page, [{ type: "chat", question: "这步怎么样", answer, turn: 1 }]);
      return page.evaluate(() => {
        const d = document.querySelector("#p-game .e.her.latest");
        const ff = (e: any) => (e ? getComputedStyle(e).fontFamily : "");
        return {
          cls: [...d.classList].filter((c: string) => c === "brush" || c === "brush-head"),
          head: d.querySelector(".bh")?.textContent ?? null,
          rest: d.querySelector(".br")?.textContent ?? null,
          headFont: ff(d.querySelector(".bh")),
          restFont: ff(d.querySelector(".br")),
          pFont: ff(d.querySelector("p")),
          headBlock: d.querySelector(".bh") ? getComputedStyle(d.querySelector(".bh")).display : null,
          text: d.querySelector("p").textContent,
        };
      });
    };
    const long = await say("还行，不过你右下那块漏了一个口子——我要是在 J10 补一手，你这边就难受了。");
    expect(long.cls).toEqual(["brush-head"]);
    expect(long.head).toBe("还行，");
    expect(long.rest).toBe("不过你右下那块漏了一个口子——我要是在 J10 补一手，你这边就难受了。");
    expect(long.headFont).toContain("BG Brush");
    expect(long.restFont).toContain("BG Serif");
    expect(long.headBlock).toBe("block");
    // 整句念起来还是那一句
    expect(long.text).toBe("还行，不过你右下那块漏了一个口子——我要是在 J10 补一手，你这边就难受了。");
    const short = await say("这一手有点意思。");
    expect(short.cls).toEqual(["brush"]);
    expect(short.pFont).toContain("BG Brush");
    const plain = await say("我觉得你这里应该先补一手再说别的事情");
    expect(plain.cls).toEqual([]);
    expect(plain.pFont).toContain("BG Serif");
    // 上一句（不再是最新的）回到宋体
    const old = await page.evaluate(() => [...document.querySelectorAll("#p-game .e.her:not(.latest)")].map((d: any) => [...d.classList].join(" ")));
    expect(old.every((c: string) => !c.includes("brush"))).toBe(true);
    await page.close();
  }, 30_000);

  it("第 4 条乙：棋缘页头是一段手卷——五处落款、走过的盖印带日子、现在那一段、旧事挂在那时的阶段下面（每段最多两件）", async () => {
    const page = await open({ tab: "bond", bondSeen: 3 });
    await deliver(page, [BOND]);
    const r = await page.evaluate(() => {
      const lis = [...document.querySelectorAll("#bond .scroll-row > .st")];
      return {
        rods: document.querySelectorAll("#bond .scroll .rod").length,
        names: lis.map((li: any) => li.querySelector(".st-name").textContent),
        cls: lis.map((li: any) => ["done", "now", "ahead"].find((c) => li.classList.contains(c))),
        seals: lis.map((li: any) => !!li.querySelector(".st-seal")),
        dates: lis.map((li: any) => li.querySelector(".st-date")?.textContent ?? null),
        hangs: lis.map((li: any) => [...li.querySelectorAll(".hang")].map((h: any) => h.textContent)),
        label: document.querySelector("#bond .scroll-paper").getAttribute("aria-label"),
        now: lis[3].getAttribute("aria-label"),
        line: document.querySelector("#bond .bond-line").textContent,
        fresh: lis.some((li: any) => li.classList.contains("fresh")),
        wide: (() => {
          const p = document.querySelector("#bond .scroll-paper");
          return p.scrollWidth <= p.clientWidth + 1;
        })(),
      };
    });
    expect(r.rods).toBe(2);
    expect(r.names).toEqual(["初识", "熟识", "棋友", "老对手", "知己"]);
    expect(r.cls).toEqual(["done", "done", "done", "now", "ahead"]);
    expect(r.seals).toEqual([true, true, true, true, false]);
    expect(r.dates).toEqual([null, "10-09", "10-21", "11-15", null]);
    expect(r.hangs).toEqual([[], [], ["11-12恩", "11-11趣"], ["11-15仇"], []]);
    expect(r.label).toBe("棋缘的手卷：走到「老对手」");
    expect(r.now).toBe("老对手，11-15 到的，现在");
    expect(r.line).toBe("她开始记你赢她的那几盘了。");
    expect(r.fresh).toBe(false);
    expect(r.wide).toBe(true);
    // 挂着的旧事点了看那一局
    await page.click('#bond .st.now .hang');
    const sent = await page.evaluate(() => window.__sent.filter((m: any) => m.type === "record").at(-1));
    expect(sent).toMatchObject({ type: "record", id: "r1" });
    await page.close();
  }, 30_000);

  it("定品的小印：定过品的棋各一枚，印上是品名、下面是哪种棋；点开是她那句白话，再点收起；不写数、不写「段位」「等级」；没定过就没有这一排", async () => {
    const page = await open({ tab: "bond", bondSeen: 3 });
    await deliver(page, [BOND]);
    expect(await page.evaluate(() => document.querySelector("#bond .pins"))).toBeNull();
    const pins = [
      { game: "gomoku", name: "通幽", words: "看得懂局面，能随机应变。" },
      { game: "xiangqi", name: "守拙", words: "不跟人斗巧，守住自己的棋。" },
    ];
    await deliver(page, [{ ...BOND, pins }]);
    const look = () =>
      page.evaluate(() => {
        const bs = [...document.querySelectorAll("#bond .pin")];
        const say = document.querySelector("#bond .pin-say");
        return {
          group: document.querySelector("#bond .pin-row").getAttribute("aria-label"),
          seals: bs.map((b: any) => b.querySelector(".pin-seal").textContent),
          games: bs.map((b: any) => b.querySelector(".pin-game").textContent),
          titles: bs.map((b: any) => b.title),
          labels: bs.map((b: any) => b.getAttribute("aria-label")),
          open: bs.map((b: any) => b.getAttribute("aria-expanded")),
          say: say.hidden ? null : say.textContent,
          sealBg: getComputedStyle(bs[0].querySelector(".pin-seal")).backgroundColor,
          sealFont: getComputedStyle(bs[0].querySelector(".pin-seal")).fontFamily,
          vertical: getComputedStyle(bs[0].querySelector(".pin-seal")).writingMode,
          // 印在她那一句下面、旧事上面
          below: bs[0].getBoundingClientRect().top >= document.querySelector("#bond .bond-line").getBoundingClientRect().bottom,
          text: document.querySelector("#bond .pins").textContent,
        };
      });
    const r = await look();
    expect(r.group).toBe("她给你定的品");
    expect(r.seals).toEqual(["通幽", "守拙"]);
    expect(r.games).toEqual(["五子棋", "象棋"]);
    expect(r.titles).toEqual(["看得懂局面，能随机应变。", "不跟人斗巧，守住自己的棋。"]);
    expect(r.labels[0]).toBe("五子棋，她给你定的品：通幽");
    expect(r.open).toEqual(["false", "false"]);
    expect(r.say).toBeNull();
    expect(r.vertical).toBe("vertical-rl");
    expect(r.sealFont).toContain("BG Brush");
    expect(r.sealBg).not.toBe("rgba(0, 0, 0, 0)");
    expect(r.below).toBe(true);
    expect(r.text).not.toMatch(/\d|段位|等级/);
    await page.click("#bond .pin:nth-child(2)");
    const o = await look();
    expect(o.open).toEqual(["false", "true"]);
    expect(o.say).toBe("象棋「守拙」：不跟人斗巧，守住自己的棋。");
    // 棋缘页重画（插件又推了一次）还开着
    await deliver(page, [{ ...BOND, pins }]);
    expect((await look()).say).toBe("象棋「守拙」：不跟人斗巧，守住自己的棋。");
    await page.click("#bond .pin:nth-child(2)");
    expect((await look()).say).toBeNull();
    await page.close();
  }, 30_000);

  it("第 4 条乙：窄窗口抽屉里放得下就整卷摆开；放不下五段时纸在两轴之间横着滚，打开时滚到现在那一段，整页不被撑宽", async () => {
    const page = await open({ tab: "game", bondSeen: 3 }, { size: NARROW });
    await deliver(page, [BOND]);
    await openPage(page, "bond"); // 底下那一行页名换成菜单
    await page.clock.runFor(100);
    const look = () =>
      page.evaluate(() => {
        const p = document.querySelector("#bond .scroll-paper");
        const now = document.querySelector("#bond .st.now").getBoundingClientRect();
        const pr = p.getBoundingClientRect();
        const pg = document.querySelector("#p-bond");
        return { over: p.scrollWidth > p.clientWidth + 1, left: p.scrollLeft, tab: p.tabIndex, nowIn: now.left >= pr.left - 1 && now.right <= pr.right + 1, page: pg.scrollWidth <= pg.clientWidth + 1 };
      });
    const fit = await look();
    expect(fit.nowIn).toBe(true);
    expect(fit.page).toBe(true);
    if (!fit.over) expect(fit.tab).toBe(-1);
    // 放不下五段（侧边栏再窄一截，比如大字号的 355 宽）：手卷自己横着滚，滚到「老对手」
    await page.evaluate(() => (document.getElementById("bond").style.width = "230px"));
    await deliver(page, [BOND]);
    await page.clock.runFor(100);
    const r = await look();
    expect(r.over).toBe(true);
    expect(r.left).toBeGreaterThan(0);
    expect(r.tab).toBe(0);
    expect(r.nowIn).toBe(true);
    expect(r.page).toBe(true);
    await page.close();
  }, 30_000);

  it("第 4 条乙：升阶后第一次看棋缘页——那一段落款、盖印一次（记下看过），菜单那一项先有小朱点；没记过的不补播；动效关直接盖好", async () => {
    // 不在棋缘页：菜单「棋缘」那一项一个小朱点（前在侧边栏页签上），读屏写在标签里
    const page = await open({ tab: "game", bondSeen: 2, motion: "normal" });
    await deliver(page, [BOND]);
    await page.evaluate(() => document.getElementById("menubtn").click());
    expect(await page.evaluate(() => document.querySelector('#menu [data-go="bond"]').classList.contains("fresh"))).toBe(true);
    expect(await page.evaluate(() => document.querySelector('#menu [data-go="bond"]').getAttribute("aria-label"))).toBe("棋缘，有新的");
    await page.click('#menu [data-go="bond"]');
    const r = await page.evaluate(() => {
      const li = document.querySelector("#bond .st.fresh");
      const names = [...li.getAnimations({ subtree: true })].map((a: any) => a.animationName);
      return { name: li?.querySelector(".st-name").textContent, names, dot: document.querySelector('#menu [data-go="bond"]').classList.contains("fresh") };
    });
    expect(r.name).toBe("老对手");
    expect(r.names).toEqual(expect.arrayContaining(["st-write", "st-stamp", "st-bleed"]));
    expect(r.dot).toBe(false);
    expect(await lastPrefs(page)).toMatchObject({ bondSeen: 3 });
    // 重画（插件又推一遍）时接着播，不从头来：落款那一下的 delay 是负的
    await page.clock.runFor(500);
    await deliver(page, [BOND]);
    const delay = await page.evaluate(() => getComputedStyle(document.querySelector("#bond .st.fresh .st-name")).animationDelay);
    expect(Number.parseFloat(delay)).toBeLessThan(0);
    // 播完了再画：不再有 fresh
    await page.clock.runFor(2500);
    await deliver(page, [BOND]);
    expect(await page.evaluate(() => !!document.querySelector("#bond .st.fresh"))).toBe(false);
    await page.close();

    // 没记过看到哪一段（老玩家）：当作看过现在这一段，不补播，也不挂小点
    const p2 = await open({ tab: "bond", motion: "normal" });
    await deliver(p2, [BOND]);
    expect(await p2.evaluate(() => !!document.querySelector("#bond .st.fresh"))).toBe(false);
    expect(await lastPrefs(p2)).toMatchObject({ bondSeen: 3 });
    await p2.close();

    // 动效「关」：记下看过，直接是写好、盖好的样子（没有动画）
    const p3 = await open({ tab: "bond", bondSeen: 1, motion: "off" });
    await deliver(p3, [BOND]);
    const off = await p3.evaluate(() => ({ fresh: !!document.querySelector("#bond .st.fresh"), seal: !!document.querySelector("#bond .st.now .st-seal"), anims: document.getAnimations().filter((a: any) => /^st-/.test(a.animationName ?? "")).length }));
    expect(off).toEqual({ fresh: false, seal: true, anims: 0 });
    expect(await lastPrefs(p3)).toMatchObject({ bondSeen: 3 });
    await p3.close();
  }, 40_000);

  // 以前每天第一盘盘中浮一枚「请」（#greet）；现在每开一局整窗墨雾里浮「请」（#open-rite，web/feel-open.js），盘中那一枚不再出
  it("第 4 条丙：每开一局整窗墨雾、中间浮「请」，第二局照样有；1.5 秒散完收起；点一下就收；少只淡、关不出；盘中那枚「请」不再出", async () => {
    const rite = (page: Page) => page.evaluate(() => { const r = document.getElementById("open-rite"); return { shown: !r.hidden, mode: r.dataset.rite || null, text: r.textContent.trim(), greet: !document.getElementById("greet").hidden }; });
    const page = await open({ motion: "normal" });
    await page.click("#sheet-go");
    let r = await rite(page);
    // 有显卡是墨雾（mist），软件渲染退成「少」那一版（less）
    expect(r.shown).toBe(true);
    expect(["mist", "less"]).toContain(r.mode);
    expect(r.text).toBe("请");
    expect(r.greet).toBe(false);
    await page.clock.runFor(1700);
    expect((await rite(page)).shown).toBe(false);
    // 第二局：照样有（认负了再开）
    await page.click("#act2");
    await page.click("#confirm-yes");
    await page.clock.runFor(100);
    await page.evaluate(() => window.__boardGamesFeel?.finish?.());
    await page.keyboard.press("Enter");
    r = await rite(page);
    if (!r.shown) {
      // 下完了回车没开（复盘之类挡着）：走纸签「再来一局」
      await page.click("#act3");
      r = await rite(page);
    }
    expect(r.shown).toBe(true);
    // 点一下就收
    await page.mouse.click(5, 5);
    expect((await rite(page)).shown).toBe(false);
    await page.close();

    // 少：一层纸色淡出（没有雾），0.6 秒
    const p3 = await open({ motion: "less" });
    await p3.click("#sheet-go");
    expect(await rite(p3)).toMatchObject({ shown: true, mode: "less", greet: false });
    await p3.clock.runFor(700);
    expect((await rite(p3)).shown).toBe(false);
    await p3.close();

    // 关：不出
    const p4 = await open({ motion: "off" });
    await p4.click("#sheet-go");
    expect(await rite(p4)).toMatchObject({ shown: false, greet: false });
    await p4.close();
  }, 60_000);

  it("第 6 条甲：棋盘把盘面那一块交给光照层；树影只在那一块留一半，桌面、盘边照旧", async () => {
    const page = await open({ lighting: "live" });
    await page.evaluate(() => window.__boardGamesSetup([112, 113], { you: "black" }));
    await page.clock.runFor(100);
    const s = await page.evaluate(() => ({ surf: window.__boardGamesLighting.surface(), g: window.__boardGamesLighting.geometry() }));
    expect(s.surf).not.toBeNull();
    // 在棋盘里面、比整块盘小（盘边、坐标带不算）
    expect(s.surf.x).toBeGreaterThan(0);
    expect(s.surf.y).toBeGreaterThan(0);
    expect(s.surf.x + s.surf.w).toBeLessThan(s.g.bw);
    expect(s.surf.w).toBeGreaterThan(s.g.bw * 0.8);
    // 画法：同一张窗影，树全画 / 盘面上留一半 / 一点不画，盘面那一块里「一半」正好是一半，外面一样
    // 页面里自己 import（写成字符串：vitest 会改写测试文件里的 import()）
    await page.evaluate("import('./feel-lighting.js').then((m) => { window.__fl = m; })");
    const r = await page.evaluate(() => {
      const { paintGoboTree } = window.__fl;
      const W = 240;
      const H = 260;
      const rect = { x: 60, y: 60, w: 120, h: 140 };
      const shot = (calm: any) => {
        const c = document.createElement("canvas");
        c.width = W;
        c.height = H;
        const g = c.getContext("2d");
        paintGoboTree(g, W, H, 0.5, 0, 0, { calm });
        return g.getImageData(0, 0, W, H).data;
      };
      const full = shot(null);
      const half = shot({ ...rect, feather: 1 });
      const none = shot({ x: -10, y: -10, w: W + 20, h: H + 20, keep: 0, feather: 1 });
      let inTree = 0;
      let inHalf = 0;
      let outDiff = 0;
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          const i = (y * W + x) * 4;
          const inside = x >= rect.x + 4 && x < rect.x + rect.w - 4 && y >= rect.y + 4 && y < rect.y + rect.h - 4;
          const outside = x < rect.x - 4 || x >= rect.x + rect.w + 4 || y < rect.y - 4 || y >= rect.y + rect.h + 4;
          if (inside) {
            inTree += none[i] - full[i];
            inHalf += none[i] - half[i];
          }
          if (outside) outDiff = Math.max(outDiff, Math.abs(full[i] - half[i]));
        }
      return { inTree, ratio: inHalf / inTree, outDiff };
    });
    expect(r.inTree).toBeGreaterThan(1000);
    expect(r.ratio).toBeGreaterThan(0.4);
    expect(r.ratio).toBeLessThan(0.6);
    // 外面只差树另画一层再贴回来的取整（预乘透明度），看不出
    expect(r.outDiff).toBeLessThanOrEqual(6);
    await page.close();
  }, 40_000);
});
