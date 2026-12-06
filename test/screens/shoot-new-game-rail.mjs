// 新局页 A2（宽、中窗口，docs/board-games/new-game-design.md §13.5）的截图：最左边一列（棋签、玩法签）、右栏一行一样、
// 「换」开的小单子、残局页的左边一列。浅色、深色各一套；顺带量右栏滚不滚、小单子和行一样宽不一样宽，打在终端里。
// node test/screens/shoot-new-game-rail.mjs [--out <目录>] [--only <名字>]（要 Playwright）。图默认存在 test/screens/（不进 git）。
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { lowerPriority } from "./nice.mjs";
import { serveWeb } from "./serve.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const here = dirname(fileURLToPath(import.meta.url));
const arg = (k) => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1] : null;
};
const only = arg("--only");
const out = resolve(arg("--out") ?? here);
mkdirSync(out, { recursive: true });

const FAKE = `
  const q = new URLSearchParams(location.search);
  if (q.get("theme") === "dark") document.documentElement.dataset.theme = "dark";
  window.__sent = [];
  window.cirra = { send: (m) => window.__sent.push(m), onMessage: (fn) => { window.__deliver = fn; }, drag() {}, close() {}, onPause() {}, onResume() {} };
`;
const { server, base } = await serveWeb(FAKE);

const PREFS = { lighting: "off", collapsed: false, tab: "game", mode: "play", level: "adaptive", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", primerSeen: { xiangqi: true, go: true }, series: true };
const LEFT = { type: "left", available: true, left: { round: 4, day: 90, dayMax: 100, low: false, ready: true, level: "normal" } };
// 她提过限时、花样都开了（右栏行最多的时候）
const ACCESS = { type: "access", access: { debug: false, as: null, stage: 3, real: 3, stageName: "老对手", can: { blitz: true, series: true, mirror: true, renju: true, wager: true } } };
const SIZES = { wide: [1200, 780], mid: [900, 640] };
// 残局页摆一道题库里的题（插件平常给的那条消息）
const BANK = JSON.parse(readFileSync(join(here, "../../web/puzzles/gomoku-win.json"), "utf8"));
const PZ = BANK.find((p) => p.id === "w001") ?? BANK[0];

lowerPriority();
const browser = await chromium.launch();
const report = {};
for (const theme of ["light", "dark"])
  for (const [size, [w, h]] of Object.entries(SIZES))
    for (const what of ["newpage", "popover", "puzzle"]) {
      const name = `${what}-${size}-${theme}`;
      if (only && only !== name) continue;
      const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
      page.on("pageerror", (e) => console.error(name, "页面出错：", e.message));
      await page.clock.install();
      await page.goto(`${base}?theme=${theme}`);
      await page.evaluate(() => document.fonts.ready);
      const deliver = (msgs) => page.evaluate((ms) => ms.forEach((m) => window.__deliver(m)), msgs);
      await deliver([{ type: "prefs", prefs: { ...PREFS, ...(what === "puzzle" ? { mode: "puzzle", tab: "primer" } : {}) }, talkLevel: "normal" }, LEFT, ACCESS]);
      await page.clock.runFor(500);
      if (what === "puzzle") {
        await page.evaluate(() => window.__boardGamesPrimer.puzzle("page"));
        await deliver([{ type: "puzzle", view: { level: PZ.level, done: 12, own: 10, total: BANK.length, puzzle: PZ, brk: false } }]);
        await page.clock.runFor(1500);
      }
      if (what === "popover") await page.click("#sheet-levels .row-change");
      await page.mouse.move(w / 2, 4);
      await page.clock.runFor(800);
      // 天元那颗子的呼吸是无限循环的，不 finish
      await page.evaluate(() =>
        document.getAnimations().forEach((a) => {
          if (a.effect?.getComputedTiming().endTime !== Infinity) a.finish();
        }),
      );
      await page.screenshot({ path: join(out, `a2-${name}.png`) });
      report[name] = await page.evaluate(() => {
        const r = (el) => {
          if (!el || !el.getClientRects().length) return null;
          const b = el.getBoundingClientRect();
          return [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)];
        };
        const col = document.querySelector(".sheet-col");
        const open = document.querySelector("[data-row][data-open]");
        return {
          rail: r(document.getElementById("modes")),
          kinds: r(document.getElementById("kinds")),
          board: r(document.getElementById("board")),
          chatTab: r(document.getElementById("chat-toggle")),
          col: col && document.getElementById("sheet").hasAttribute("data-np") ? { box: r(col), scrolls: col.scrollHeight > col.clientHeight + 1, docScrolls: document.scrollingElement.scrollHeight > innerHeight + 1 } : null,
          row: open ? r(open) : null,
          pop: open ? r(open.querySelector(".seg, .chips")) : null,
        };
      });
      await page.close();
    }
console.log(JSON.stringify(report, null, 1));
await browser.close();
server.close();
