// 游历的题关，这一档的候选题带着手上的卡都证不出来（「这一关算你过」那条退路）：页面报 journey-finish、lv.state 成了 over-sent，
// 但题（lv.pz）一直没摆上。drawBoard 以前只看 state !== "check" 就去画盘、读 lv.pz.run，报错（重叠检查脚本撞见的，象棋那一关；
// 五子棋、围棋的 drawBoard 一样）。现在没有盘可画时照「她在摆题」那样摆着舆图。
// 也照插件真的顺序走一遍：页面先收到「在一关里」的 view、再进游历（journey-open）、插件再推一份——题证得过的时候不会出错。
// 要无头 Chromium（Playwright）：装了才跑，没装（比如 CI）整组跳过。时间用 Playwright 的假时钟。光影关着。
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as J from "../src/journey.js";
import { launchBrowser } from "./screens/launch.mjs";
import { pauseClock, readWeb, NO_LIGHT, listenSafe } from "./dom-setup.js";

type Msg = Record<string, unknown>;
/* eslint-disable @typescript-eslint/no-explicit-any */
declare const window: any;
declare const document: any;
type Page = {
  goto(u: string): Promise<unknown>;
  on(ev: "pageerror", fn: (e: Error) => void): void;
  evaluate<T, A = unknown>(fn: (a: A) => T, arg?: A): Promise<T>;
  waitForFunction(fn: () => unknown, arg?: unknown, o?: unknown): Promise<unknown>;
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
const STAGE = 2;
const O = { at: 0, stage: STAGE, seed: () => 11 };
const KIT = { gomoku: J.GOMOKU_KIT, xiangqi: J.XIANGQI_KIT, go: J.GO_KIT } as const;
type Game = keyof typeof KIT;

/** 一趟走到第 2 层的一道题（候选题自己给）。 */
function inPuzzle(game: Game, candidates: unknown[], puzzle: string | null = null, log: unknown[] = []) {
  const d = J.emptyJourney();
  d.stats = { ...d.stats, walked: 3, cleared: 1 };
  J.handle(d, { type: "journey-start", serious: 0, game }, O);
  J.handle(d, { type: "journey-pick", id: null, drop: null, game }, O);
  const to = d.active!.map.layers[1][0].id;
  d.active = { ...d.active!, phase: "level", at: to, path: ["0-0", to], level: { node: to, attempt: 1, spec: { type: "puzzle", elite: false, tier: 2, candidates } as any, log, puzzle, ms: 0 } };
  return d;
}
// 象棋：一道 2 步杀，n 改成 1——1 步杀不了，再证证不过（和「带卡证不过」走同一条路，会先报 journey-bad）
const XQ2 = J.XQ_BANK.mate.find((p) => p.n === 2)!;
// （id 照旧是题库里的另一道：插件照 id 找得到它，定过这道时走的是「定过的那道证不过了」那条路）
const XQ_DEAD = { ...J.XQ_BANK.mate.filter((p) => p.n === 2)[1], n: 1 };
// 五子棋：w001（3 手连五）证得过；w002 把 n 改成 1，证不过
const GM_OK = J.BANK.find((p) => p.id === "w001")!;
const GM_DEAD = { ...J.BANK.find((p) => p.id === "w002")!, n: 1 };

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("游历：题没摆上时不画盘（页面）", () => {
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
    browser = (await launchBrowser(pw!.chromium, { lit: false })).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  const deliver = (page: Page, ms: Msg[]) => page.evaluate((list) => list.forEach((m: Msg) => window.__deliver(m)), ms);
  const view = (d: J.JourneyData, game: Game) => ({ type: "journey", game, view: { ...J.journeyView(d, STAGE, KIT[game]), last: null } });
  const snap = (page: Page) => page.evaluate(() => window.__boardGamesPrimer.snapshot());
  const sentAll = (page: Page) => page.evaluate(() => window.__sent.filter((m: any) => typeof m.type === "string" && m.type.startsWith("journey-")));
  const sent = (page: Page) => page.evaluate(() => window.__sent.filter((m: any) => typeof m.type === "string" && m.type.startsWith("journey-")).map((m: any) => m.type));
  const shown = (page: Page) => page.evaluate(() => ({ board: !document.getElementById("board").hidden, list: !document.getElementById("primer-list").hidden }));

  /** 照插件的顺序：先推「在一关里」的 view（页面开着别的页），再进游历（页面发 journey-open），插件再推一份。 */
  async function open(d: J.JourneyData, game: Game, errs: string[]) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 780 } });
    page.on("pageerror", (e) => errs.push(e.message));
    await page.emulateMedia({ reducedMotion: "reduce" });
    await pauseClock(page, new Date("2026-11-28T12:00:01"));
    await page.goto(base);
    await page.waitForFunction(() => !!window.__deliver);
    const prefs = { ...NO_LIGHT, collapsed: false, tab: "primer", mode: "journey", level: "adaptive", adaptOffered: true, adaptSeen: true, game, talkLevel: "normal", primerSeen: { xiangqi: true, go: true } };
    await deliver(page, [{ type: "prefs", prefs, talkLevel: "normal" }]);
    await deliver(page, [view(d, game)]);
    await page.evaluate((g) => window.__boardGamesPrimer.journey(g), game);
    await deliver(page, [view(d, game)]);
    return page;
  }
  const settle = async (page: Page, until: (s: any) => boolean) => {
    for (let k = 0; k < 200 && !until(await snap(page)); k++) await page.clock.runFor(50);
  };

  it("象棋：照插件的顺序进一关，题证得过——先摆题、再摆上盘，不出错", { timeout: 120_000 }, async () => {
    const errs: string[] = [];
    const page = await open(inPuzzle("xiangqi", [XQ2]), "xiangqi", errs);
    await settle(page, (s) => s.level?.state === "ready");
    expect((await snap(page)).level).toMatchObject({ state: "ready", puzzle: XQ2.id });
    expect(await shown(page)).toEqual({ board: true, list: false });
    expect(errs).toEqual([]);
    await page.close();
  });

  const CASES: [Game, unknown[], boolean][] = [
    ["xiangqi", [XQ_DEAD], true],
    ["gomoku", [], false],
    ["go", [], false],
  ];
  for (const [game, cands, bad] of CASES) {
    it(`${game}：候选题都证不过——报「这一关算过」、摆着舆图，不去画没摆上的题`, { timeout: 120_000 }, async () => {
      const errs: string[] = [];
      const page = await open(inPuzzle(game, cands), game, errs);
      await settle(page, (s) => s.level?.state === "over-sent");
      expect((await snap(page)).level.state).toBe("over-sent");
      const types = await sent(page);
      expect(types).toContain("journey-finish");
      if (bad) expect(types).toContain("journey-bad");
      expect(await shown(page)).toEqual({ board: false, list: true });
      // 插件还没回话（或者回话前小窗关了再开、又推一份同一关的 view）：再画几次也不出错
      await deliver(page, [view(inPuzzle(game, cands), game)]);
      await page.evaluate((g) => window.__boardGamesPrimer.journey(g), game);
      await page.clock.runFor(600);
      expect(errs).toEqual([]);
      await page.close();
    });
  }

  it("象棋：定过的那道（下到一半）带着现在的卡证不过了——换一道证得过的、从头做，插件也让换", { timeout: 120_000 }, async () => {
    const errs: string[] = [];
    const d = inPuzzle("xiangqi", [XQ_DEAD, XQ2], XQ_DEAD.id, [["y", 10]]);
    const page = await open(d, "xiangqi", errs);
    await settle(page, (s) => s.level?.state === "ready" || s.level?.state === "over-sent");
    expect((await snap(page)).level).toMatchObject({ state: "ready", puzzle: XQ2.id, moves: [] });
    expect(await shown(page)).toEqual({ board: true, list: false });
    const out = (await sentAll(page)).filter((m: any) => m.type === "journey-puzzle");
    expect(out.map((m: any) => m.id)).toEqual([XQ2.id]);
    // 插件那一半接一下：让换，那道的进度作废
    for (const m of out) expect(J.handle(d, m, O).map((e) => e.kind)).not.toContain("error");
    expect(d.active!.level).toMatchObject({ puzzle: XQ2.id, log: [] });
    expect(errs).toEqual([]);
    await page.close();
  });

  it("象棋：定过的那道证不过、也没有别的能换——报「算你过」，插件认", { timeout: 120_000 }, async () => {
    const errs: string[] = [];
    const d = inPuzzle("xiangqi", [XQ_DEAD], XQ_DEAD.id);
    const page = await open(d, "xiangqi", errs);
    await settle(page, (s) => s.level?.state === "over-sent");
    const fin = (await sentAll(page)).filter((m: any) => m.type === "journey-finish");
    expect(fin).toHaveLength(1);
    expect(J.handle(d, fin[0], O).map((e) => e.kind)).toContain("passed");
    expect(errs).toEqual([]);
    await page.close();
  });

  it("五子棋：在定过的那道上用过解局、那道证不过了换一道——新的这道不标，插件把解局还回手上（级照旧）", { timeout: 120_000 }, async () => {
    const errs: string[] = [];
    const d = inPuzzle("gomoku", [GM_DEAD, GM_OK], GM_DEAD.id, [["y", 112]]);
    d.active = { ...d.active!, cards: [], fine: [], level: { ...d.active!.level!, reveal: { steps: 2, at: 0 } } };
    const page = await open(d, "gomoku", errs);
    const marks = () => page.evaluate(() => window.__boardGamesPrimer.test().revealMarks());
    await settle(page, (s) => s.level?.state === "ready" || s.level?.state === "over-sent");
    expect((await snap(page)).level).toMatchObject({ state: "ready", puzzle: GM_OK.id });
    // 插件还没回（它那份 view 里还记着那道的解局）：不标
    expect(await marks()).toEqual([]);
    const out = (await sentAll(page)).filter((m: any) => m.type === "journey-puzzle");
    for (const m of out) expect(J.handle(d, m, O).map((e) => e.kind)).not.toContain("error");
    expect(d.active!.level!.reveal).toBeUndefined();
    expect(d.active!.cards).toContain("jieju");
    expect(d.active!.fine).toEqual(["jieju"]);
    await deliver(page, [view(d, "gomoku")]);
    await page.clock.runFor(100);
    expect(await marks()).toEqual([]);
    expect(errs).toEqual([]);
    await page.close();
  });
});
