// 调试模式（docs/board-games/debug-mode.md「调试模式」）的截图：设置最底下「调试」那一节（收起、打开以后展开）、打开以后的新局笺（游历、花样）、
// 带「调试」印的下棋画面（浅、深）； 调试页（tabs-off*：调试关着侧边栏没有那一页；settings-go：设置里那一句；panel-*：调试页的上半、下半，浅深、宽窄；say-*：跳到场景以后棋盘上面那一行；
// dusk-rain：光和天气指定成黄昏 2 · 雨）。宽 1080×720、窄 420×720，DSF 2。图在这个目录（不进 git）。
// node test/screens/shoot-debug.mjs [--only <名字前缀>]（要 Playwright；起浏览器走 launch.mjs：本机显卡，光照层开着）。做法照 shoot-q2.mjs：假宿主、直接喂插件会发的消息；时间用 Playwright 的假时钟。
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { launchBrowser } from "./launch.mjs";
import { openSavedPage } from "./menu-page.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const here = dirname(fileURLToPath(import.meta.url));
const web = join(here, "..", "..", "web");
const i = process.argv.indexOf("--only");
const only = i > 0 ? process.argv[i + 1] : null;

const FAKE = `
  const q = new URLSearchParams(location.search);
  if (q.get("theme") === "dark") document.documentElement.dataset.theme = "dark";
  window.__sent = [];
  window.cirra = {
    send: (m) => window.__sent.push(m),
    onMessage: (fn) => { window.__deliver = fn; },
    drag() {}, close() {}, onPause() {}, onResume() {},
  };
`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2" };
const server = createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/_/window.js") return res.writeHead(200, { "content-type": "text/javascript" }).end(FAKE);
  const file = normalize(join(web, url.pathname === "/" ? "index.html" : url.pathname));
  if (!file.startsWith(web) || !existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(readFileSync(file));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}/`;



// 插件推的（src/access.ts 的 accessView、src/journey.ts 的 journeyView 的样子）：存档还是初识、什么都没提过
const IDS = ["recall", "mimic", "naming", "wager", "critique", "month", "blitz", "series", "renju", "mirror", "journey", "invite"];
const access = (on, as = null) => ({ type: "access", access: { debug: on, as: on ? as : null, stage: on && as !== null ? as : 0, real: 0, stageName: ["初识", "熟识", "棋友", "老对手", "知己"][on && as !== null ? as : 0], can: Object.fromEntries(IDS.map((k) => [k, on])) } });
const journey = (on) => ["gomoku", "xiangqi", "go"].map((game) => ({ type: "journey", game, view: { game, open: on, active: null, seriousMax: 0, serious: [], pool: [], locked: [], bosses: [], stats: { walked: 0, cleared: 0 }, history: [], last: null } }));
const BOND = { type: "bond", bond: { stage: 0, name: "初识", line: "她还在看你怎么下。", unlocked: [], ids: [], more: true }, items: [], openings: [] };
const LEFT = { type: "left", available: true, left: { round: 4, day: 71, dayMax: 100, low: false, ready: true, level: "normal" } };
const PREFS = { collapsed: false, tab: "settings", mode: "play", level: "adaptive", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", afterTalk: true, series: false, blitz: true, mirror: false, renju: false, sheetMore: true };
const C15 = "ABCDEFGHIJKLMNO";
const at = (n) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
const her = (id, text, turn, kind = "moment", via = "model") => ({ type: "her", id, kind, text, via, done: true, turn });
const MOVES = ["H8", "I9", "I7", "G9", "J6"].map(at);
const SAYS = [her("l1", "老对手了，这盘别想轻松。", 0, "opening", "line"), her("t2", "你赢我的那几盘，我可都记着。这盘我认真了。", 0, "opening")];

const SCENES = {
  "settings-closed": { tab: "settings", debug: { on: false, as: null }, scroll: "debug-set" },
  "settings-open": { tab: "settings", debug: { on: true, as: 3 }, scroll: "debug-set" },
  sheet: { tab: "game", debug: { on: true, as: 3 } },
  playing: { tab: "game", debug: { on: true, as: 3 }, moves: MOVES, says: SAYS },
  "playing-dark": { tab: "game", debug: { on: true, as: 3 }, moves: MOVES, says: SAYS, theme: "dark" },
  // 调试页：侧边栏「调试」那一页（top 是顶上：跳到场景、光和天气；bottom 滚到底：播一遍、看数）；off 是调试关着（侧边栏没有那一页）
  "tabs-off": { tab: "settings", debug: { on: false, as: null } },
  "tabs-off-narrow": { tab: "settings", debug: { on: false, as: null }, narrow: true },
  "settings-go": { tab: "settings", debug: { on: true, as: null }, scroll: "debug-set" },
  "panel-top": { tab: "debug", debug: { on: true, as: null } },
  "panel-bottom": { tab: "debug", debug: { on: true, as: null }, scroll: "debug-tools" },
  "panel-top-dark": { tab: "debug", debug: { on: true, as: null }, theme: "dark" },
  "panel-bottom-dark": { tab: "debug", debug: { on: true, as: null }, scroll: "debug-tools", theme: "dark" },
  "panel-narrow-top": { tab: "debug", debug: { on: true, as: null }, narrow: true },
  "panel-narrow-bottom": { tab: "debug", debug: { on: true, as: null }, scroll: "debug-tools", narrow: true },
  "panel-narrow-dark": { tab: "debug", debug: { on: true, as: null }, at: "dbg-light", narrow: true, theme: "dark" },
  // 跳到场景以后：宽窗口调试页还开着、棋盘上面一行字；窄窗口抽屉收起
  "say-wide": { tab: "debug", debug: { on: true, as: null }, click: "#dbg-scenes [data-scene='xq-check-pao']" },
  "say-her-dark": { tab: "debug", debug: { on: true, as: null }, click: "#dbg-scenes [data-scene='xq-her-check']", theme: "dark" },
  "say-narrow": { tab: "debug", debug: { on: true, as: null }, narrow: true, click: "#dbg-scenes [data-scene='xq-check-pao']" },
  "dusk-rain": { tab: "debug", debug: { on: true, as: null }, click: "#dbg-scenes [data-scene='xq-capture']", then: ["#dbg-light [data-phase='0.5']", "#dbg-light [data-weather='rain']"] },
};

const { browser } = await launchBrowser(chromium, { lit: true });
for (const [name, s] of Object.entries(SCENES)) {
  if (only && !name.startsWith(only)) continue;
  const page = await browser.newPage({ viewport: { width: s.narrow ? 420 : 1080, height: 720 }, deviceScaleFactor: 2 });
  page.on("pageerror", (e) => console.error(name, "页面出错：", e.message));
  await page.clock.install({ time: new Date("2026-11-17T20:00:00+08:00") });
  await page.goto(`${base}?theme=${s.theme ?? "light"}`);
  await page.evaluate(() => document.fonts.ready);
  const deliver = (msgs) => page.evaluate((ms) => ms.forEach((m) => window.__deliver(m)), msgs);
  await deliver([{ type: "prefs", prefs: { ...PREFS, tab: s.tab, debug: s.debug }, talkLevel: "normal" }, LEFT, BOND, access(s.debug.on, s.debug.as), ...journey(s.debug.on)]);
  if (s.moves) {
    await page.evaluate(([mv, o]) => window.__boardGamesSetup(mv, o), [s.moves, { you: "black" }]);
    await deliver([{ type: "record-id", id: "20261117-200000-a1b2" }, ...(s.says ?? [])]);
  }
  // 调试窗口是调试打开以后才 import 的：等它挂上
  if (s.debug.on && (s.at || s.click || s.scroll || s.tab === "debug")) await page.waitForFunction(() => !!window.__boardGamesDebugPanel());
  if (s.narrow) await openSavedPage(page);
  if (s.click) {
    await page.evaluate((sel) => document.querySelector(sel).click(), s.click);
    await page.clock.runFor(1500);
    if (s.narrow) await page.evaluate(() => window.__boardGamesHush());
  }
  for (const sel of s.then ?? []) await page.evaluate((x) => document.querySelector(x).click(), sel);
  // 选中的按钮换色是 CSS 过渡（照真时间走，假时钟管不到）：真等一下再截
  if (s.then) await new Promise((r) => setTimeout(r, 400));
  // 只滚设置那一页（scrollIntoView 会连整张卡一起滚上去）
  if (s.at)
    await page.evaluate((id) => {
      const el = document.getElementById(id);
      let p = el.parentElement;
      while (p && !(p.scrollHeight > p.clientHeight && /auto|scroll/.test(getComputedStyle(p).overflowY))) p = p.parentElement;
      if (p) p.scrollTop += el.getBoundingClientRect().top - p.getBoundingClientRect().top - 8;
    }, s.at);
  if (s.scroll)
    await page.evaluate((id) => {
      const el = document.getElementById(id);
      let p = el.parentElement;
      while (p && !(p.scrollHeight > p.clientHeight && /auto|scroll/.test(getComputedStyle(p).overflowY))) p = p.parentElement;
      if (p) p.scrollTop = p.scrollHeight;
    }, s.scroll);
  await page.mouse.move(2, 718);
  await page.clock.runFor(1500);
  await page.screenshot({ path: join(here, `debug-${name}.png`) });
  const text = await page.evaluate(() => {
    const vis = (sel) => [...document.querySelectorAll(sel)].filter((e) => e.offsetParent !== null);
    return {
      上沿: vis("#debug-mark, #status, #modeline").map((e) => e.textContent.trim()),
      菜单: vis("#menu [data-go]").map((e) => e.querySelector("span")?.textContent.trim() ?? e.textContent.trim()),
      调试: vis("#debug-set").map((e) => e.innerText.replace(/\s+/g, " ").trim()).map((t) => t.slice(0, 80)),
      调试页: vis("#p-debug").map((e) => e.innerText.replace(/\s+/g, " ").trim().slice(0, 60)),
      那一行: vis("#dbg-say").map((e) => e.innerText.replace(/\s+/g, " ").trim()),
      玩法: vis("[data-mode]").map((e) => e.textContent.trim()),
      花样: vis("#variants button").map((e) => e.textContent.trim()),
    };
  });
  console.log(name, JSON.stringify(text));
  await page.close();
}
await browser.close();
server.close();
