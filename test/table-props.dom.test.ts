// 桌上的竹简、茶杯、茶壶（web/table-props.js、feel-props.js 的 extrasFor）和「字压在摆件上描一圈窄晕」（main.js 的 markOnProps、css/table.css 的 [data-on-prop]）、桌上一整块字后面那一层（renderBacking）：
// 罐 / 盒只按棋盘摆、不给字让路；中等窗口竹简放不下只放杯和壶；字压到摆件上时摆件不糊不变色，字贴着笔画描一圈晕。
// 要无头 Chromium（Playwright）：装了才跑，没装整组跳过。时间用假时钟（pauseClock）。
import { readFileSync } from "node:fs";
import type { Server } from "node:http";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, NO_LIGHT, serveWeb, pw, type Page, type Browser } from "./dom-setup.js";

type Msg = Record<string, unknown>;
declare const window: any;
declare const document: any;
declare const getComputedStyle: any;

const C15 = "ABCDEFGHIJKLMNO";
const at15 = (n: string) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
const GOMOKU = ["H8", "I9", "I7", "G9", "J6", "K5"].map(at15);
const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", sides: { gomoku: "first", go: "first", xiangqi: "first" }, primerSeen: { xiangqi: true, go: true }, primerAsked: { go: true, xiangqi: true } };
const LEFT = { type: "left", available: true, left: { round: 4, day: 90, dayMax: 100, low: false, ready: true, level: "normal" } };
const ACCESS = { type: "access", access: { debug: false, as: null, stage: 2, real: 2, stageName: "棋友", can: { blitz: true } } };
// 844×390 罐底下一列写不下、挪到罐上一列写得下的一句（再长一点两处都要分开写，就留在罐底下）
const SAY = { type: "her", id: "a", kind: "opening", text: "认真下哦，别赖我。", via: "line", done: true, turn: 0 };
// 残局：一道三步杀（同 test/screens/layout-scenes.mjs）
const BANK = JSON.parse(readFileSync(join(__dirname, "..", "web", "puzzles", "gomoku-win.json"), "utf8"));
const PUZ = BANK.find((p: any) => p.kind === "vct" && p.n === 3 && p.level === 2) ?? BANK[0];
/** 截图量出来的：她那只罐最高到左上「枰」下面这么多（feel-props.js 的 TOP_CLEAR）。 */
const TOP_CLEAR = 56;

let server: Server;
let browser: Browser;
let base = "";

type P = { type: string; x: number; y: number; color?: number; who?: string; x0: number; y0: number; x1: number; y1: number };

describe.skipIf(!pw)("桌上的竹简、茶具；罐不给字让路，字压上来描晕（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    browser = (await launchBrowser(pw!.chromium)).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  async function open(w: number, h: number, extra: Record<string, unknown> = {}) {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    await pauseClock(page, new Date("2026-12-08T15:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    await page.evaluate((ms: Msg[]) => ms.forEach((m) => window.__deliver(m)), [{ type: "prefs", prefs: { ...PREFS, ...extra }, talkLevel: "normal" }, LEFT, ACCESS]);
    await page.evaluate((mv: number[]) => (window.__boardGamesSetup(mv, { you: "black" }), window.__boardGamesHush()), GOMOKU);
    await page.evaluate((ms: Msg[]) => ms.forEach((m) => window.__deliver(m)), [{ type: "record-id", id: "20261208-150000-a1b2" }, SAY]);
    await page.clock.runFor(1500);
    await page.evaluate(() => document.getAnimations().forEach((a: any) => a.effect?.getComputedTiming().endTime !== Infinity && a.finish?.()));
    await page.clock.runFor(100);
    return page;
  }
  /** 摆件（#wrap 里的坐标）和棋盘在 #wrap 里的位置。 */
  const state = (page: Page) =>
    page.evaluate(() => {
      const wr = document.getElementById("wrap").getBoundingClientRect();
      const b = document.getElementById("board").getBoundingClientRect();
      return { props: window.__boardGamesProps() as P[], board: { x: b.left - wr.left, y: b.top - wr.top, s: b.width } };
    });

  it("1200×780：右边一卷竹简，右上她的壶和杯，棋盘左下你的杯；900×640：竹简放不下；两种窗口她那只罐都在棋盘上沿（最高到「枰」下面），不往下挪", async () => {
    for (const [w, h] of [
      [1200, 780],
      [900, 640],
    ]) {
      const page = await open(w, h);
      const { props, board } = await state(page);
      const kinds = props.map((p) => p.type).sort();
      expect(kinds, `${w}`).toEqual(w === 1200 ? ["bamboo", "bowl", "bowl", "cup", "cup", "teapot"] : ["bowl", "bowl", "cup", "cup", "teapot"]);
      const her = props.find((p) => p.type === "bowl" && p.color === 2)!;
      expect(Math.abs(her.y0 - Math.max(board.y, TOP_CLEAR)), `${w}`).toBeLessThan(1);
      for (const p of props.filter((q) => q.type !== "bowl")) {
        if (p.who === "you") {
          // 你的杯在棋盘左边、她那只罐底下
          expect(p.x1, `${w} ${p.type}`).toBeLessThan(board.x);
          expect(p.y0, `${w} ${p.type}`).toBeGreaterThan(her.y1);
          expect(p.x0, `${w} ${p.type}`).toBeGreaterThanOrEqual(0);
        } else {
          expect(p.x0, `${w} ${p.type}`).toBeGreaterThan(board.x + board.s);
          // 她的壶右边放不下时可以出窗口一点（茶具不缩小）
          expect(p.x1, `${w} ${p.type}`).toBeLessThanOrEqual(w + (p.type === "teapot" ? 30 : 0));
        }
      }
      // 光照层关着时画在 #props 上
      expect(await page.evaluate(() => !document.getElementById("props").hidden)).toBe(true);
      await page.close();
    }
  }, 40_000);

  it("复盘「本局」开着：她的壶、杯和竹简让开那一栏字（放不下就不放），不压棋盘、不出窗口；两只罐不动（跟着棋盘）", async () => {
    for (const [w, h] of [
      [1200, 780],
      [900, 640],
    ]) {
      const page = await open(w, h);
      const s0 = await state(page);
      // 罐跟着棋盘（只开「本局」时棋盘往左让，罐一起走）：按相对棋盘的位置比
      const rel = (ps: P[], b: { x: number; y: number }) => ps.filter((p) => p.type === "bowl").map((p): [number, number, number] => [p.color ?? 0, Math.round(p.x0 - b.x), Math.round(p.y0 - b.y)]);
      const before = rel(s0.props, s0.board);
      await page.evaluate(() => window.__boardGamesEnd({ youResigned: true }));
      for (let k = 0; k < 160 && !(await page.evaluate(() => document.getElementById("ledger").classList.contains("rv"))); k++) await page.clock.runFor(100);
      await page.clock.runFor(400);
      const { props, board } = await state(page);
      const col = await page.evaluate(() => {
        const wr = document.getElementById("wrap").getBoundingClientRect();
        const r = document.getElementById("ledger-panel").getBoundingClientRect();
        return { x0: r.left - wr.left, y0: r.top - wr.top, x1: r.right - wr.left, y1: r.bottom - wr.top };
      });
      expect(col.x1 - col.x0, `${w}`).toBeGreaterThan(200);
      for (const p of props.filter((q) => q.type !== "bowl" && q.who !== "you")) {
        const meet = p.x0 < col.x1 && col.x0 < p.x1 && p.y0 < col.y1 && col.y0 < p.y1;
        expect(meet, `${w} ${p.type} ${JSON.stringify([p.x0, p.y0, p.x1, p.y1])}`).toBe(false);
        expect(p.x0, `${w} ${p.type}`).toBeGreaterThan(board.x + board.s);
        expect(p.x1, `${w} ${p.type}`).toBeLessThanOrEqual(w);
      }
      // 不为字往上挪、不躲开；左右跟棋盘差几像素（贴窗口边的那只按窗口收）
      const now = rel(props, board);
      expect(now.map((r) => r[0]), `${w}`).toEqual(before.map((r) => r[0]));
      now.forEach((r, i) => {
        expect(r[2], `${w} y`).toBe(before[i]![2]);
        expect(Math.abs(r[1] - before[i]![1]), `${w} x`).toBeLessThanOrEqual(8);
      });
      await page.close();
    }
  }, 60_000);

  it("844×390：她那一句在罐底下、和罐居中（整句写不下就截断，不挪上去压罐），罐不动；字照旧描晕，没有糊开的一块", async () => {
    const page = await open(844, 390);
    const { props, board } = await state(page);
    const her = props.find((p) => p.type === "bowl" && p.color === 2)!;
    expect(Math.abs(her.y0 - Math.max(board.y, TOP_CLEAR))).toBeLessThan(1);
    const o = await page.evaluate(() => {
      const wr = document.getElementById("wrap").getBoundingClientRect();
      const box = (e: any) => {
        const r = e.getBoundingClientRect();
        return { x0: r.left - wr.left, y0: r.top - wr.top, x1: r.right - wr.left, y1: r.bottom - wr.top };
      };
      const hl = document.getElementById("herline");
      return {
        cut: document.getElementById("herline-say").classList.contains("cut"),
        herline: box(hl),
        marked: hl.hasAttribute("data-on-prop"),
        shadow: getComputedStyle(hl).textShadow,
        blurred: document.querySelectorAll("#prop-hazes, .prop-haze").length,
      };
    });
    // 她那一句在罐底下，不和罐叠着；左右和罐居中
    expect(o.herline.y0).toBeGreaterThanOrEqual(her.y1);
    expect(o.herline.x0 < her.x1 && her.x0 < o.herline.x1 && o.herline.y0 < her.y1 && her.y0 < o.herline.y1).toBe(false);
    expect(Math.abs((o.herline.x0 + o.herline.x1) / 2 - (her.x0 + her.x1) / 2)).toBeLessThanOrEqual(4);
    expect(o.marked).toBe(false);
    expect(o.shadow).not.toBe("none");
    // 摆件上不再垫糊开的一层雾
    expect(o.blurred).toBe(0);
    await page.close();
  }, 30_000);

  /** 新局页（五子棋，不摆子）或残局：照 open 起页面，停在那一页。 */
  async function openPage(w: number, h: number, which: "newpage" | "puzzle") {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    await pauseClock(page, new Date("2026-12-08T15:00:01+08:00"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    const mode = which === "puzzle" ? { tab: "primer", mode: "puzzle", level: "adaptive" } : {};
    await page.evaluate((ms: Msg[]) => ms.forEach((m) => window.__deliver(m)), [{ type: "prefs", prefs: { ...PREFS, ...mode }, talkLevel: "normal" }, LEFT, ACCESS]);
    if (which === "puzzle") {
      await page.evaluate(() => window.__boardGamesPrimer.puzzle("page"));
      await page.evaluate((m: Msg) => window.__deliver(m), { type: "puzzle", view: { level: PUZ.level, done: 12, own: 9, total: BANK.length, puzzle: PUZ, brk: false } });
    }
    await page.clock.runFor(1500);
    await page.evaluate(() => document.getAnimations().forEach((a: any) => a.effect?.getComputedTiming().endTime !== Infinity && a.finish?.()));
    await page.clock.runFor(100);
    return page;
  }
  /** 竹简、茶具相对棋盘左上角的位置（取整），按种类排好。 */
  const rel = (o: { props: P[]; board: { x: number; y: number; s: number } }) =>
    o.props
      .filter((p) => p.type === "bamboo" || p.type === "teapot" || (p.type === "cup" && p.who === "her"))
      .map((p) => `${p.type}:${Math.round(p.x0 - o.board.x)},${Math.round(p.y0 - o.board.y)},${Math.round(p.x1 - p.x0)}`)
      .sort();

  it("新局页、残局：右边那一条的竹简照放，相对棋盘和下着时摆得一样（棋盘偏左、右边空出来的不算）；她的壶和杯右上角让不开字时也照下着时摆", async () => {
    for (const [w, h] of [
      [1200, 780],
      [844, 390],
    ]) {
      const play = await open(w, h);
      const want = rel(await state(play));
      await play.close();
      expect(want.map((t) => t.split(":")[0]), `${w}`).toEqual(["bamboo", "cup", "teapot"]);
      for (const which of ["newpage", "puzzle"] as const) {
        const page = await openPage(w, h, which);
        const st = await state(page);
        const got = rel(st);
        expect(got.filter((t) => t.startsWith("bamboo")), `${w} ${which}`).toEqual(want.filter((t) => t.startsWith("bamboo")));
        // 五子棋新局页右边让得开：壶和杯挪到右栏字的右边，不压字；题签让不开，照下着时摆
        if (which === "newpage") {
          expect(got, `${w} ${which}`).not.toEqual(want);
          expect((await teaOnText(page)).hits, `${w} ${which}`).toEqual([]);
        } else expect(got, `${w} ${which}`).toEqual(want);
        await page.close();
      }
    }
  }, 60_000);

  it("新局页右栏、残局题签的字压在壶、杯、竹简上：压着的那几样字标上 data-on-prop、用足墨、贴着笔画描晕（最里面几层 3px 以内，题签外面一圈柔和阴影；垫了纸签的那一行不描）；没压着的不标；摆件不糊", async () => {
    for (const [which, sel] of [
      ["newpage", "#sheet .sheet-col"],
      ["puzzle", "#prdesk"],
    ] as const) {
      const page = await openPage(1200, 780, which);
      const { props } = await state(page);
      const o = await page.evaluate((sel: string) => {
        const wr = document.getElementById("wrap").getBoundingClientRect();
        const box = (r: any) => ({ x0: r.left - wr.left, y0: r.top - wr.top, x1: r.right - wr.left, y1: r.bottom - wr.top });
        const col = document.querySelector(sel);
        const marked = [...col.querySelectorAll("[data-on-prop]")];
        const text = (e: any) => {
          const rg = document.createRange();
          rg.selectNodeContents(e);
          return box(rg.getBoundingClientRect());
        };
        return {
          marked: marked.filter((e) => e.id !== "sheet-line").map((e) => ({ r: text(e), shadow: getComputedStyle(e).textShadow, color: getComputedStyle(e).color })),
          ink: getComputedStyle(document.documentElement).getPropertyValue("--text").trim(),
          blurred: document.querySelectorAll("#prop-hazes, .prop-haze").length,
        };
      }, sel);
      expect(o.marked.length, which).toBeGreaterThan(0);
      const right = props.filter((p) => p.type === "bamboo" || p.type === "teapot" || (p.type === "cup" && p.who === "her"));
      for (const m of o.marked) {
        // 标上的字压着一样右边的摆件
        expect(right.some((p) => p.x0 < m.r.x1 && m.r.x0 < p.x1 && p.y0 < m.r.y1 && m.r.y0 < p.y1), which).toBe(true);
        // 贴着笔画的窄晕：至少四层在 3px 以内（外面再跟一圈软晕：新局页 --lift 最宽 8px，题签那圈柔和阴影最宽 12px）
        expect(m.shadow, which).not.toBe("none");
        const blurs = [...m.shadow.matchAll(/(\d+(?:\.\d+)?)px\s*(?:,|$)/g)].map((x) => Number(x[1]));
        expect(blurs.filter((b) => b <= 3).length, which).toBeGreaterThanOrEqual(4);
        expect(Math.max(...blurs), which).toBeLessThanOrEqual(which === "puzzle" ? 12 : 8);
        // 不透明的墨
        expect(m.color, which).not.toMatch(/\/ 0\.|, 0\.\d+\)$/);
      }
      expect(o.blurred, which).toBe(0);
      await page.close();
    }
  }, 40_000);

  it("残局题签：「这一题」大一档（和题面一样大）、用足墨；题签上的大字、「这一题」、题面、「做过几道」贴着笔画描一圈多层的柔和阴影，不垫块；后面几行的位置和「这一题」没放大时一样", async () => {
    for (const [w, h] of [
      [1200, 780],
      [900, 640],
    ]) {
      const page = await openPage(w, h, "puzzle");
      const read = () =>
        page.evaluate(() => {
          const pg = document.querySelector("#prdesk .pr-page");
          const lbl = pg.querySelector(":scope > .lbl");
          const cs = getComputedStyle(lbl);
          const tops = [...pg.children].filter((e: any) => e !== lbl && e.offsetHeight > 0 && e.getBoundingClientRect().top > lbl.getBoundingClientRect().top).map((e: any) => e.getBoundingClientRect().top);
          const shadows = [...pg.querySelectorAll(":scope > :is(.e, .lbl, .pr-ask, .note)")].map((e: any) => getComputedStyle(e).textShadow);
          const root = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
          return { fs: Number.parseFloat(cs.fontSize) / root, color: cs.color, ink: getComputedStyle(pg).getPropertyValue("--text").trim(), bg: cs.backgroundColor, tops, shadows };
        });
      const o = await read();
      expect(o.fs, `${w}`).toBeCloseTo(1.3, 2);
      // 足墨：不透明
      expect(o.color, `${w}`).not.toMatch(/\/ 0\.|, 0\.\d+\)$/);
      expect(o.shadows.length, `${w}`).toBeGreaterThanOrEqual(4);
      for (const sh of o.shadows) {
        const blurs = [...sh.matchAll(/(\d+(?:\.\d+)?)px\s*(?:,|$)/g)].map((x) => Number(x[1]));
        expect(blurs.length, `${w}`).toBeGreaterThanOrEqual(5);
        expect(blurs.filter((b) => b <= 2).length, `${w}`).toBeGreaterThanOrEqual(3);
        expect(Math.max(...blurs), `${w}`).toBeGreaterThanOrEqual(8);
      }
      // 「这一题」换回原来那一档、原来的下边距：后面几行的位置不变
      await (page as any).addStyleTag({ content: ".card #prdesk .pr-page > .lbl { font-size: var(--fs-115) !important; margin-bottom: 0.7rem !important; }" });
      const was = await read();
      expect(was.fs, `${w}`).toBeCloseTo(1.15, 2);
      expect(o.tops.length, `${w}`).toBeGreaterThan(2);
      o.tops.forEach((t: number, i: number) => expect(Math.abs(t - was.tops[i]), `${w} ${i}`).toBeLessThanOrEqual(0.5));
      await page.close();
    }
  }, 40_000);

  /** 字后面那几层：哪一块、开没开、在 #wrap 里的外框、压纹用的 backdrop-filter、遮罩。 */
  const backings = (page: Page) =>
    page.evaluate(() =>
      [...document.querySelectorAll("#text-backing > .backing")].map((e: any) => {
        const cs = getComputedStyle(e);
        return { k: e.dataset.for, on: e.hasAttribute("data-on"), x: e.offsetLeft, y: e.offsetTop, w: e.offsetWidth, h: e.offsetHeight, bf: cs.backdropFilter, mask: cs.maskImage, bg: cs.backgroundColor };
      }),
    );

  it("字后面：新局页右栏、题签、她那一句、左上那一簇后面各一层，比字的外框四边各大 56px、遮罩四边淡出；只压明暗、彩度补回来，不糊、不提白；下着时右栏那一层不开", async () => {
    for (const which of ["newpage", "puzzle"] as const) {
      const page = await openPage(1200, 780, which);
      const bk = await backings(page);
      const key = which === "newpage" ? "col" : "desk";
      const sel = which === "newpage" ? "#sheet .sheet-col" : "#prdesk";
      const it = bk.find((b) => b.k === key);
      expect(it?.on, which).toBe(true);
      const r = await page.evaluate((sel: string) => {
        const wr = document.getElementById("wrap").getBoundingClientRect();
        const c = document.querySelector(sel).getBoundingClientRect();
        return { x: c.left - wr.left, y: c.top - wr.top, w: c.width, h: c.height };
      }, sel);
      expect(Math.abs(it!.x - (r.x - 56)), which).toBeLessThanOrEqual(1);
      expect(Math.abs(it!.w - (r.w + 112)), which).toBeLessThanOrEqual(2);
      expect(it!.bf, which).toMatch(/contrast\(/);
      // 明暗差收成 c 倍时彩度跟着少，saturate 要大于 1 才补得回来
      const sat = Number(it!.bf.match(/saturate\(([\d.]+)\)/)?.[1] ?? 0);
      expect(sat, which).toBeGreaterThan(1);
      expect(it!.bf, which).not.toMatch(/blur/);
      expect(it!.mask, which).toMatch(/linear-gradient/);
      // 底色至多往桌面的平均色拉一点点（浅色不拉），不是一块纸色
      const a = Number(it!.bg.match(/[\d.]+(?=\)$)/)?.[0] ?? 1);
      expect(a, which).toBeLessThanOrEqual(0.15);
      expect(bk.find((b) => b.k === "bar")?.on, which).toBe(true);
      await page.close();
    }
    // 下着：她那一句后面一层；新局页右栏那一层摘掉了（或者没有）
    const play = await open(1200, 780);
    const bk = await backings(play);
    expect(bk.find((b) => b.k === "her")?.on).toBe(true);
    expect(bk.find((b) => b.k === "col")?.on ?? false).toBe(false);
    await play.close();
  }, 60_000);

  it("字后面那一层跟着字开收：新局页开局以后右栏那一层摘掉、淡出（0.35 秒）；动效「关」没有过渡", async () => {
    const page = await openPage(1200, 780, "newpage");
    const col = async () => (await backings(page)).find((b) => b.k === "col");
    expect((await col())?.on).toBe(true);
    const fade = await page.evaluate(() => getComputedStyle(document.querySelector('#text-backing > [data-for="col"]')).transitionDuration);
    expect(fade).toBe("0.35s");
    await page.evaluate(() => document.getElementById("sheet-go").click());
    await page.clock.runFor(2500);
    await page.evaluate(() => document.getAnimations().forEach((a: any) => a.effect?.getComputedTiming().endTime !== Infinity && a.finish?.()));
    await page.clock.runFor(200);
    expect((await col())?.on ?? false).toBe(false);
    await page.close();
    const off = await open(1200, 780, { motion: "off" });
    const d = await off.evaluate(() => {
      const e = document.querySelector('#text-backing > [data-for="her"]');
      return e ? Number.parseFloat(getComputedStyle(e).transitionDuration) : -1;
    });
    expect(d).toBe(0);
    await off.close();
  }, 60_000);

  it("新局页「五子棋 · 15 路」那一行垫一张小纸签：纸色底、细边、圆角、轻投影，只包住这一行，字的位置不挪", async () => {
    const page = await openPage(1200, 780, "newpage");
    const o = await page.evaluate(() => {
      const e = document.getElementById("sheet-line");
      const cs = getComputedStyle(e);
      const rg = document.createRange();
      rg.selectNodeContents(e);
      const t = rg.getBoundingClientRect();
      const r = e.getBoundingClientRect();
      const h = document.querySelector("#sheet-h > span").getBoundingClientRect();
      const colW = document.querySelector("#sheet .sheet-col").getBoundingClientRect().width;
      return { text: e.textContent, bg: cs.backgroundColor, border: cs.borderTopWidth, radius: Number.parseFloat(cs.borderTopLeftRadius), shadow: cs.boxShadow, r: { l: r.left, w: r.width, h: r.height }, t: { l: t.left, w: t.width, h: t.height }, titleL: h.left, colW };
    });
    expect(o.text).toContain("15 路");
    expect(o.bg).not.toMatch(/rgba\(0, 0, 0, 0\)|transparent/);
    expect(o.border).toBe("1px");
    expect(o.radius).toBeGreaterThan(0);
    expect(o.shadow).not.toBe("none");
    // 只包住这一行：比字宽一点点，远小于整栏
    expect(o.r.w - o.t.w).toBeLessThan(24);
    expect(o.r.h - o.t.h).toBeLessThan(12);
    expect(o.r.w).toBeLessThan(o.colW * 0.6);
    // 字和标题左边对齐（纸签往左让出去）
    expect(Math.abs(o.t.l - o.titleL)).toBeLessThanOrEqual(2);
    await page.close();
  }, 30_000);

  /** 她的壶、杯压着哪些字（看得见的、自己带字的元素）。 */
  const teaOnText = (page: Page) =>
    page.evaluate(() => {
      const wr = document.getElementById("wrap").getBoundingClientRect();
      const tea = window.__boardGamesProps().filter((p: any) => p.who === "her" && (p.type === "cup" || p.type === "teapot"));
      const hits: string[] = [];
      for (const el of document.querySelectorAll("#wrap *")) {
        if (![...el.childNodes].some((n: any) => n.nodeType === 3 && n.textContent.trim())) continue;
        if (el.closest("[hidden]") || el.closest("svg")) continue;
        const cs = getComputedStyle(el);
        if (cs.visibility === "hidden" || cs.display === "none" || Number(cs.opacity) === 0) continue;
        const r = el.getBoundingClientRect();
        if (!r.width) continue;
        const b = { x0: r.left - wr.left, y0: r.top - wr.top, x1: r.right - wr.left, y1: r.bottom - wr.top };
        for (const p of tea) if (b.x0 < p.x1 && b.x1 > p.x0 && b.y0 < p.y1 && b.y1 > p.y0) hits.push(`${p.type}:${el.id || el.className}:${el.textContent.trim().slice(0, 8)}`);
      }
      return { n: tea.length, hits };
    });

  it("她的壶、杯：下着时不压任何字；1440×900 离棋盘右沿多空出一截；新局页右栏「路数」「难度」那几行不被壶、杯压着", async () => {
    for (const [w, h] of [
      [1440, 900],
      [1200, 780],
      [900, 640],
      [844, 390],
    ]) {
      const page = await open(w, h);
      const t = await teaOnText(page);
      expect(t.n, `${w}`).toBe(2);
      expect(t.hits, `${w}`).toEqual([]);
      if (w === 1440) {
        const { props, board } = await state(page);
        const cup = props.find((p) => p.type === "cup" && p.who === "her")!;
        expect(cup.x0 - (board.x + board.s)).toBeGreaterThanOrEqual(30);
      }
      await page.close();
    }
    for (const [w, h] of [
      [1024, 700],
      [900, 640],
    ]) {
      const page = await openPage(w, h, "newpage");
      const t = await teaOnText(page);
      expect(t.hits.filter((x) => /lbl-level|lbl-size|难度|路数/.test(x)), `${w}`).toEqual([]);
      await page.close();
    }
  }, 60_000);

  it("中等窗口（1200×780、1024×700、900×640）：她的杯也离棋盘右沿多空出一截，杯整只在窗口里，放不下的是壶的右边出窗口一点；壶、杯不压字", async () => {
    for (const [w, h] of [
      [1200, 780],
      [1024, 700],
      [900, 640],
    ]) {
      const page = await open(w, h);
      const { props, board } = await state(page);
      const cup = props.find((p) => p.type === "cup" && p.who === "her")!;
      const pot = props.find((p) => p.type === "teapot" && p.who === "her")!;
      expect(cup.x0 - (board.x + board.s), `${w}`).toBeGreaterThanOrEqual(25);
      expect(cup.x0 >= 0 && cup.y0 >= 0 && cup.x1 <= w && cup.y1 <= h, `${w} 杯在窗口里`).toBe(true);
      // 壶在杯右边，出窗口的只有右边一小截
      expect(pot.x0, `${w}`).toBeGreaterThan(cup.x0);
      expect(pot.x1 - w, `${w}`).toBeLessThan((pot.x1 - pot.x0) * 0.15);
      expect((await teaOnText(page)).hits, `${w}`).toEqual([]);
      await page.close();
    }
  }, 60_000);

  it("1200×780：字不压摆件就不标、不描晕", async () => {
    const page = await open(1200, 780);
    expect(await page.evaluate(() => document.querySelectorAll("[data-on-prop]").length)).toBe(0);
    await page.close();
  }, 30_000);

  /** 热气：几只杯、动没动、画了几帧；两张小画布上有没有画东西。 */
  const steam = (page: Page) =>
    page.evaluate(() => {
      const cvs = [...document.querySelectorAll("#steam .steam-cup")];
      const inked = cvs.map((c: any) => {
        const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
        let a = 0;
        for (let i = 3; i < d.length; i += 4) a += d[i];
        return a > 0;
      });
      return { ...window.__boardGamesSteam(), canvases: cvs.length, inked, z: Number(getComputedStyle(document.getElementById("steam")).zIndex), textZ: Number(getComputedStyle(document.getElementById("herline")).zIndex) };
    });

  it("热气：两只杯上各一张小画布，在字底下；一直在飘（约 20 帧一秒），窗口藏起来就停、回来接着飘", async () => {
    const page = await open(1200, 780);
    const a = await steam(page);
    expect(a.cups).toBe(2);
    expect(a.canvases).toBe(2);
    expect(a.running).toBe(true);
    expect(a.z).toBeLessThan(a.textZ);
    await page.clock.runFor(1000);
    const b = await steam(page);
    expect(b.inked).toEqual([true, true]);
    // 限着帧数：一秒十几到三十帧，不是每个 rAF 都画
    expect(b.frames - a.frames).toBeGreaterThanOrEqual(12);
    expect(b.frames - a.frames).toBeLessThanOrEqual(31);
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { value: true, configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    const c = await steam(page);
    expect(c.running).toBe(false);
    await page.clock.runFor(2000);
    expect((await steam(page)).frames).toBe(c.frames);
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { value: false, configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.clock.runFor(500);
    const d = await steam(page);
    expect(d.running).toBe(true);
    expect(d.frames).toBeGreaterThan(c.frames);
    await page.close();
  }, 30_000);

  it("动效「关」：热气只画一张静的（更淡），不排帧", async () => {
    const page = await open(1200, 780, { motion: "off" });
    const a = await steam(page);
    expect(a.cups).toBe(2);
    expect(a.running).toBe(false);
    expect(a.inked).toEqual([true, true]);
    await page.clock.runFor(3000);
    const b = await steam(page);
    expect(b.frames).toBe(a.frames);
    expect(b.strength).toBeLessThan(0.7);
    await page.close();
  }, 30_000);
});
