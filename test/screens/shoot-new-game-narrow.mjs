// 窄窗口（手机）的新局页（docs/board-games/new-game-design.md §13.3、§13.5 第 5 条，A2 窄窗口）：三种棋右栏在棋盘下面，
// 「标签 | 值 | 换」一行一样，限时、花样、让子并成「更多」一行；玩法签在上沿棋签右边。浅色、深色。
// node test/screens/shoot-new-game-narrow.mjs [--out <目录>] [--only <名字>]（要 Playwright）。图默认存在 test/screens/（不进 git）。
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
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

const PREFS = { lighting: "off", collapsed: false, tab: "game", mode: "play", level: "adaptive", adaptOffered: true, adaptSeen: true, game: "gomoku", xqHandicap: "none", xqGiver: "her", goSize: 9, goHandicap: 0, goGiver: "her", talkLevel: "normal", primerSeen: { xiangqi: true, go: true } };
const LEFT = { type: "left", available: true, left: { round: 4, day: 90, dayMax: 100, low: false, ready: true, level: "normal" } };
const ACCESS = { type: "access", access: { debug: false, as: null, stage: 3, real: 3, stageName: "老对手", can: { blitz: true, series: true, mirror: true, renju: true, wager: true, jieqi: true } } };
// 375×667、380×620（手机）。三种棋：右栏在棋盘下面「标签 | 值 | 换」一行一样，限时、花样、让子并成「更多」一行；玩法签在上沿棋签右边。
const SIZES = { s375: [375, 667], s380: [380, 620] };
/** 场景：名字 → 偏好、开局后点哪儿。 */
const SCENES = {
  gomoku: { prefs: { game: "gomoku" } },
  gomore: { prefs: { game: "gomoku", limit: { gomoku: "mid" }, series: true }, click: "#sheet-extra .row-change" },
  golevel: { prefs: { game: "gomoku" }, click: "#sheet-levels .row-change" },
  go: { prefs: { game: "go", goHandicap: 4, goGiver: "her" } },
  gomore2: { prefs: { game: "go", goHandicap: 4, goGiver: "her" }, click: "#sheet-extra .row-change" },
  gosize: { prefs: { game: "go" }, click: "#sheet-size .row-change" },
  xq: { prefs: { game: "xiangqi", xqHandicap: "knight", xqGiver: "her" } },
  xqmore: { prefs: { game: "xiangqi", xqHandicap: "knight", xqGiver: "her" }, click: "#sheet-extra .row-change" },
  jieqi: { prefs: { game: "xiangqi", mode: "jieqi" } },
  puzzle: { prefs: { game: "gomoku" }, click: '#modes [data-rail="puzzle"]' },
};
const DARK = ["gomoku", "gomore", "xq"];

lowerPriority();
const browser = await chromium.launch();
for (const theme of ["light", "dark"])
  for (const [size, [w, h]] of Object.entries(SIZES))
    for (const [what, sc] of Object.entries(SCENES)) {
      const name = `narrow-${what}-${size}-${theme}`;
      if (only && !name.includes(only)) continue;
      if (theme === "dark" && !DARK.includes(what)) continue;
      const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
      page.on("pageerror", (e) => console.error(name, "页面出错：", e.message));
      await page.clock.install();
      await page.goto(`${base}?theme=${theme}`);
      await page.evaluate(() => document.fonts.ready);
      await page.evaluate((ms) => ms.forEach((m) => window.__deliver(m)), [{ type: "prefs", prefs: { ...PREFS, ...sc.prefs }, talkLevel: "normal" }, LEFT, ACCESS]);
      await page.clock.runFor(800);
      if (sc.prefs.mode === "puzzle") {
        await page.evaluate(() => window.__deliver({ type: "puzzles", list: [{ id: "p1", title: "第一题", stones: [], toMove: "black", solution: [112] }], done: [] }));
        await page.clock.runFor(400);
      }
      if (sc.click) {
        try {
          await page.click(sc.click, { timeout: 2000 });
        } catch {
          console.log(name, "点不到", sc.click);
        }
      }
      await page.mouse.move(w / 2, 4);
      await page.clock.runFor(400);
      // 换签那些过渡走的是真时钟：有头有尾的放完，呼吸这种一直转的停住
      await page.evaluate(() => document.getAnimations().forEach((a) => (a.effect?.getComputedTiming().iterations === Infinity ? a.pause() : a.finish())));
      const m = await page.evaluate(() => {
        const col = document.querySelector("#sheet .sheet-col");
        const bar = document.getElementById("bar").getBoundingClientRect();
        return { np: document.getElementById("sheet").hasAttribute("data-np"), scroll: col ? col.scrollHeight - col.clientHeight : null, bar: Math.round(bar.height) };
      });
      console.log(name, JSON.stringify(m));
      await page.screenshot({ path: `${out}/${name}.png` });
      await page.close();
    }
await browser.close();
server.close();
