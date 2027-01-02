// 象棋、围棋的「残局」（页面）：玩法签点进去、点棋盘做完一道、走错了摆着再回题面、走开再回来接着那道题。
// 要无头 Chromium（Playwright）：装了才跑，没装整组跳过。
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BANKS } from "../src/puzzle.js";
import { launchBrowser } from "./screens/launch.mjs";
import { MatePuzzleRun } from "../web/solvers/xiangqi.js";
import { NO_LIGHT, serveWeb, pw, type Browser } from "./dom-setup.js";

declare const window: any;
declare const document: any;

const PREFS = { ...NO_LIGHT, collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, talkLevel: "normal" };

let server: Server;
let browser: Browser;
let base = "";

describe.skipIf(!pw)("象棋、围棋的残局（页面）", () => {
  beforeAll(async () => {
    ({ server, base } = await serveWeb());
    browser = (await launchBrowser(pw!.chromium)).browser;
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  for (const [game, n] of [["xiangqi", 2], ["go", 2]] as const)
    it(`${game}：点进去、走错一次、做完、回来还是那道`, { timeout: 60_000 }, async () => {
      const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
      const errs: string[] = [];
      page.on("pageerror", (e: Error) => errs.push(String(e)));
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto(base);
      await page.waitForFunction(() => !!window.__deliver);
      await page.evaluate((p: unknown) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), { ...PREFS, game });
      await page.click('#modes [data-rail="puzzle"]');
      await page.waitForFunction(() => window.__boardGamesPrimer.snapshot().mode === "puzzle");
      const puzzle = (BANKS[game] as { n: number; id: string }[]).find((p) => p.n === n)!;
      await page.evaluate((v: unknown) => window.__deliver({ type: "puzzle", view: v }), { game, puzzle, level: 2, done: 0, own: 0, total: 9, brk: false });
      const snap = () => page.evaluate(() => window.__boardGamesPrimer.snapshot());
      // 窗口正好是画面的设计大小（不缩放），画布里的坐标加上画布的位置就是窗口里的
      const spot = (c: number): Promise<number[]> =>
        page.evaluate((k: number) => {
          const b = document.getElementById("board");
          const r = b.getBoundingClientRect();
          const [px, py] = window.__boardGamesPointOf(k);
          return [r.left + px, r.top + py];
        }, c);
      const tap = async (c: number) => {
        const [x, y] = await spot(c);
        await page.mouse.click(x, y);
      };
      const s = await snap();
      expect(s).toMatchObject({ game, id: puzzle.id, state: "ready" });
      const play = async (m: number) => {
        if (game === "xiangqi") await tap(m & 127);
        await tap(game === "xiangqi" ? m >> 7 : m);
      };
      // 走错的一手：象棋挑一步不将军的，围棋在题那一块里挑（打成劫、下不得的不算，换下一个）
      const cands: number[] =
        game === "go"
          ? (puzzle as any).region.filter((c: number) => c !== s.line[0] && !s.cells[c])
          : new MatePuzzleRun(puzzle as any).solver.legal(0).filter((m) => new MatePuzzleRun(puzzle as any).play(m).key === "quiet").slice(0, 1);
      for (const m of cands) {
        await play(m);
        await page.waitForFunction(() => window.__boardGamesPrimer.snapshot().state !== "think");
        const q = await snap();
        if (q.errors) break;
      }
      expect(await snap()).toMatchObject({ errors: 1, level: 1, played: [] });
      expect((await snap()).oops).not.toBeNull();
      // 等她的应手也摆出来（走错的是不将军的那种，没有应手）
      await page.waitForFunction(() => (o => o.k === o.n - 1)(window.__boardGamesPrimer.snapshot().oops));
      await page.keyboard.press("Escape");
      expect((await snap()).oops).toBeNull();

      await play(s.line[0]);
      await page.waitForFunction(() => window.__boardGamesPrimer.snapshot().played.length === 2 && window.__boardGamesPrimer.snapshot().state === "ready");
      await page.click('#modes [data-rail="primer"]');
      await page.waitForFunction(() => window.__boardGamesPrimer.snapshot().mode === "list");
      await page.click('#modes [data-rail="puzzle"]');
      await page.waitForFunction(() => window.__boardGamesPrimer.snapshot().mode === "puzzle");
      expect(await snap()).toMatchObject({ id: puzzle.id, left: 1 });
      await page.waitForFunction(() => !document.querySelector("#wrap").className.includes("k-"));
      // 最后一手象棋按住子拖过去，围棋照点
      if (game === "xiangqi") {
        const [a, b] = [await spot(s.line[2] & 127), await spot(s.line[2] >> 7)];
        await page.mouse.move(a[0], a[1]);
        await page.mouse.down();
        await page.mouse.move(b[0], b[1]);
        await page.mouse.up();
      } else await play(s.line[2]);
      await page.waitForFunction(() => window.__boardGamesPrimer.snapshot().state === "done");
      expect(await page.textContent("#primer-page .nx-go")).toContain("下一道");
      expect(errs).toEqual([]);
      await page.close();
    });
});
