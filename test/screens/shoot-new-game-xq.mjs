// 象棋、揭棋新局页（宽、中窗口，docs/board-games/new-game-design.md §13.4 PR B）：标题底下「围棋 · 9 路　换」、让子一行和它的小单子、
// 天元上的子（猜先 / 她让你一圈朱环 / 你让她一颗白子）、第一次的「你会下围棋吗」。浅色、深色各一套。
// node test/screens/shoot-new-game-xq.mjs [--out <目录>] [--only <名字>]（要 Playwright）。图默认存在 test/screens/（不进 git）。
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

const PREFS = { lighting: "off", collapsed: false, tab: "game", mode: "play", level: "adaptive", adaptOffered: true, adaptSeen: true, game: "xiangqi", xqHandicap: "none", xqGiver: "her", talkLevel: "normal", primerSeen: { xiangqi: true, go: true } };
const LEFT = { type: "left", available: true, left: { round: 4, day: 90, dayMax: 100, low: false, ready: true, level: "normal" } };
const ACCESS = { type: "access", access: { debug: false, as: null, stage: 3, real: 3, stageName: "老对手", can: { blitz: true, series: true, mirror: true, renju: true, wager: true, jieqi: true } } };
// 窄窗口这次不改（§13.5 第 5 条），--narrow 看一眼没坏
const SIZES = { wide: [1200, 780], mid: [900, 640] };
/** 场景：名字 → 偏好、开局后点哪儿。 */
const SCENES = {
  guess: { prefs: {} },
  red: { prefs: { sides: { xiangqi: "first" } } },
  black: { prefs: { sides: { xiangqi: "second" } } },
  knight: { prefs: { xqHandicap: "knight", xqGiver: "her" } },
  first: { prefs: { xqHandicap: "first", xqGiver: "her" } },
  hcpop: { prefs: { xqHandicap: "knight", xqGiver: "her" }, click: "#sheet-xqhc .row-change" },
  jieqi: { prefs: { mode: "jieqi" } },
  jqpop: { prefs: { mode: "jieqi" }, click: "#jq-set .row-change" },
  // 揭棋开着马不蹩腿、过河兵：花样那一行的值、小单子里两枚都开
  jqpawn: { prefs: { mode: "jieqi", jqFree: true, jqLegless: true, jqPawn: true }, click: "#jq-set .row-change" },
  // 第一次下象棋：先在五子棋，插件说要问，再点「象」
  ask: { prefs: { game: "gomoku" }, ask: true },
};

lowerPriority();
const browser = await chromium.launch();
for (const theme of ["light", "dark"])
  for (const [size, [w, h]] of Object.entries(SIZES))
    for (const [what, sc] of Object.entries(SCENES)) {
      const name = `xq-${what}-${size}-${theme}`;
      if (only && !name.includes(only)) continue;
      // 窄窗口没有「换」的小单子
      if (size === "narrow" && sc.click) continue;
      if (theme === "dark" && !["guess", "knight", "jieqi"].includes(what)) continue;
      const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
      page.on("pageerror", (e) => console.error(name, "页面出错：", e.message));
      await page.clock.install();
      await page.goto(`${base}?theme=${theme}`);
      await page.evaluate(() => document.fonts.ready);
      await page.evaluate((ms) => ms.forEach((m) => window.__deliver(m)), [{ type: "prefs", prefs: { ...PREFS, ...sc.prefs }, talkLevel: "normal" }, LEFT, ACCESS]);
      await page.clock.runFor(800);
      if (sc.ask) {
        await page.evaluate(() => window.__deliver({ type: "primer", game: "xiangqi", needAsk: true, view: { asked: null, lessons: {}, current: null, suggest: [], doneAt: null, examPassed: false } }));
        await page.click('#k-xiangqi');
        await page.clock.runFor(800);
      }
      if (sc.click) await page.click(sc.click);
      await page.mouse.move(w / 2, 4);
      await page.clock.runFor(400);
      // 换签那些过渡走的是真时钟：有头有尾的放完，呼吸这种一直转的停住
      await page.evaluate(() => document.getAnimations().forEach((a) => (a.effect?.getComputedTiming().iterations === Infinity ? a.pause() : a.finish())));
      const m = await page.evaluate(() => {
        const col = document.querySelector("#sheet .sheet-col");
        return { np: document.getElementById("sheet").hasAttribute("data-np"), scroll: col ? col.scrollHeight - col.clientHeight : null };
      });
      console.log(name, JSON.stringify(m));
      await page.screenshot({ path: `${out}/${name}.png` });
      await page.close();
    }
await browser.close();
server.close();
