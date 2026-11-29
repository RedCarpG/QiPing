// 选定的几处做完以后的验收图：真页面、产品代码，不叠层。浅、深 × 宽（1200）、窄（380）。
//   node test/screens/shoot-a2-done.mjs [--out <目录>] [--only scroll,rite,greet,tree,chat]
//   幕（--only 用前缀）：
//     第 4 条  scroll（棋缘页头的手卷：浅深 × 宽窄；她那一句下面有定品的小印）、rite（升阶后第一次看：落款写到一半 · 印落下 · 盖好，宽、浅）、
//             greet（每天第一盘的「请」停在 0.4 秒最浓那一下：浅深 × 宽窄）
//     第 6 条  tree（白天 12:00 五子棋、围棋 9 路中盘：浅深 × 宽窄；再加黄昏、夜里各一张，宽、浅）
//     第 12 条 chat（最新一句长的：头一个短句书法、后面正文：浅深 × 宽窄）
//   出 <幕>-<浅|深>-<宽|窄>.png（tree 多 go-*、dusk、night），默认在系统临时目录的 qiping-a2-done/。
//   默认本机显卡、1 倍像素、?litq=low、降优先级（launch.mjs）；要 Playwright（NODE_PATH）。截图不进 git。
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { existsSync, readFileSync, mkdirSync } from "node:fs";
import { dirname, extname, join, normalize, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { tmpdir } from "node:os";
import { launchBrowser } from "./launch.mjs";
import { openMenuPage } from "./menu-page.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const here = dirname(fileURLToPath(import.meta.url));
const web = resolve(join(here, "..", "..", "web"));
const args = process.argv.slice(2);
const opt = (k) => {
  const i = args.indexOf(`--${k}`);
  return i < 0 ? null : args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : true;
};
const OUT = resolve(typeof opt("out") === "string" ? opt("out") : join(tmpdir(), "qiping-a2-done"));
const ONLY = typeof opt("only") === "string" ? opt("only").split(",") : null;
mkdirSync(OUT, { recursive: true });

const FAKE = `
  const q = new URLSearchParams(location.search);
  if (q.get("theme") === "dark") document.documentElement.dataset.theme = "dark";
  window.__sent = [];
  window.cirra = { send: (m) => window.__sent.push(m), onMessage: (fn) => { window.__deliver = fn; }, drag() {}, close() {}, onPause() {}, onResume() {} };
`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".json": "application/json", ".svg": "image/svg+xml" };
const server = createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/_/window.js") return res.writeHead(200, { "content-type": "text/javascript" }).end(FAKE);
  const file = normalize(join(web, url.pathname === "/" ? "index.html" : url.pathname));
  if (!file.startsWith(web) || !existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(readFileSync(file));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}/`;

const { at15, g9 } = await import(pathToFileURL(join(web, "debug-scenes.js")).href);
const GOMOKU = ["H8", "H9", "I7", "G9", "G7", "I9", "J6", "F9", "K5", "G10", "I10", "F11"].map(at15);
const GO9 = [
  [2, 2], [6, 2], [2, 4], [6, 4], [2, 6], [6, 6], [3, 3], [5, 3], [3, 5], [5, 5], [4, 2], [4, 6], [3, 4], [5, 4], [2, 3], [6, 3], [2, 5], [6, 5], [1, 4], [7, 4],
].map(([x, y]) => g9(x, y));
const PREFS = { collapsed: false, tab: "game", mode: "play", level: "adaptive", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", goSize: 9, goHandicap: 0, afterTalk: true, motion: "normal", bondSeen: 3 };
const LEFT = { type: "left", available: true, left: { round: 4, day: 71, dayMax: 100, low: false, ready: true, level: "normal" } };
const her = (id, text, turn) => ({ type: "her", id, kind: "moment", text, via: "model", done: true, turn });
const SAYS = [her("c", "开局还算稳，你这手挂得早了点。", 2), her("d", "先手在我这儿，我往中间压一压，看你怎么应。", 5), her("b", "这一手有点意思。", 8)];
const LONG = "还行，不过你右下那块漏了一个口子——我要是在 J10 补一手，你这边就难受了。";
const NAMES = ["初识", "熟识", "棋友", "老对手", "知己"];
const BOND = {
  type: "bond",
  bond: { stage: 3, name: "老对手", line: "她开始记你赢她的那几盘了。", stages: NAMES.map((name, k) => ({ name, date: [null, "10-09", "10-21", "11-15", null][k] })), unlocked: ["镜子局：她整盘用你的下法", "三局两胜：开新局时「细则」里能开"], ids: [], more: true },
  items: [
    { id: "m7", date: "11-15", text: "第 31 手翻盘，她到现在不服", kind: "chou", tag: "仇", game: "gomoku", rec: "r7", stage: 3 },
    { id: "m6", date: "11-12", text: "你第一次在「全力以赴」赢她", kind: "en", tag: "恩", game: "xiangqi", rec: "r6", stage: 2 },
    { id: "m5", date: "11-10", text: "她教你「金鸡独立」那手，你第二盘就用上了", kind: "shi", tag: "师", game: "xiangqi", stage: 2 },
    { id: "m4", date: "10-12", text: "你一局悔了 5 次棋", kind: "qu", tag: "趣", game: "gomoku", rec: "r4", stage: 1 },
  ],
  openings: [],
  // 定品的小印：她那一句下面
  pins: [
    { game: "gomoku", name: "通幽", words: "看得懂局面，能随机应变。" },
    { game: "go", name: "守拙", words: "不跟人斗巧，守住自己的棋。" },
    { game: "xiangqi", name: "小巧", words: "不图长远，手上常有小手段。" },
  ],
};
const SIZES = { 宽: { width: 1200, height: 780 }, 窄: { width: 380, height: 640 } };
const THEMES = { 浅: "", 深: "dark" };

const { browser, gpu, renderer, litQuery } = await launchBrowser(chromium, { lit: true });
console.log(`浏览器：${gpu ? "显卡" : "软件"} ${renderer ?? ""}`);

async function open({ size, theme, time = "2026-11-24T12:00:00", prefs = {} }) {
  const page = await browser.newPage({ viewport: size, deviceScaleFactor: 1 });
  await page.clock.install({ time: new Date(time) });
  await page.clock.pauseAt(new Date(new Date(time).getTime() + 1000));
  const q = [litQuery || "litq=low", theme ? `theme=${theme}` : ""].filter(Boolean).join("&");
  await page.goto(`${base}?${q}`);
  await page.waitForFunction(() => !!window.__deliver);
  await deliver(page, [LEFT, { type: "prefs", prefs: { ...PREFS, ...prefs }, talkLevel: "normal" }]);
  await page.evaluate(() => document.fonts.ready);
  return page;
}
const deliver = (page, ms) => page.evaluate((list) => list.forEach((m) => window.__deliver(m)), ms);
const settle = async (page, ms = 600) => {
  // 时钟停着：rAF 也归假时钟管，只能一段段往前拨（别在页面里等 rAF，会一直等）
  for (let k = 0; k < ms / 50; k++) await page.clock.runFor(50);
};
const shot = async (page, name) => {
  const f = join(OUT, `${name}.png`);
  await page.screenshot({ path: f });
  console.log(f);
};
/** 窄窗口：开那一页（B3 前是拉开抽屉；对局是右沿「本局」那张纸，别的是菜单里那一页）。 */
const drawer = async (page, tab) => {
  if (tab === "game") await page.click("#chat-toggle");
  else await openMenuPage(page, tab);
  await settle(page, 400);
};
const want = (name) => !ONLY || ONLY.some((o) => name.startsWith(o));

for (const [tn, theme] of Object.entries(THEMES))
  for (const [sn, size] of Object.entries(SIZES)) {
    const tag = `${tn}-${sn}`;
    if (want("scroll")) {
      const page = await open({ size, theme, prefs: { tab: "bond" } });
      await page.evaluate((m) => window.__boardGamesSetup(m, { you: "black" }), GOMOKU);
      await deliver(page, [BOND]);
      // 宽窗口也没有侧边栏了：棋缘页都从菜单点进去
      await drawer(page, "bond");
      // 摆好的子要落完（落子动画跟着假时钟走）
      await settle(page, 2600);
      await shot(page, `scroll-${tag}`);
      await page.close();
    }
    if (want("greet")) {
      const page = await open({ size, theme });
      await settle(page, 300);
      await page.click("#sheet-go");
      await settle(page, 200);
      // 停在 0.4 秒（最浓、只有一半不透明）那一下
      await page.evaluate(() => {
        const a = document.getElementById("greet").getAnimations()[0];
        a.pause();
        a.currentTime = 400;
      });
      await shot(page, `greet-${tag}`);
      await page.close();
    }
    if (want("tree")) {
      for (const [g, moves, o] of [
        ["gomoku", GOMOKU, { you: "black" }],
        ["go", GO9, { game: "go", size: 9 }],
      ]) {
        const page = await open({ size, theme, prefs: { game: g } });
        await page.evaluate(([m, x]) => window.__boardGamesSetup(m, x), [moves, o]);
        await deliver(page, SAYS);
        await settle(page, 2600);
        await shot(page, `tree-${g === "go" ? "go-" : ""}${tag}`);
        await page.close();
      }
    }
    if (want("chat")) {
      const page = await open({ size, theme });
      await page.evaluate((m) => window.__boardGamesSetup(m, { you: "black" }), GOMOKU);
      await deliver(page, [...SAYS, { type: "chat", question: "这步怎么样？", answer: LONG, turn: 12 }]);
      if (sn === "窄") await drawer(page, "game");
      await settle(page, 2600);
      await shot(page, `chat-${tag}`);
      await page.close();
    }
  }

// 黄昏、夜里（树影跟着光走：黄昏淡下去、夜里没有）
if (want("tree")) {
  for (const [name, time] of [
    ["tree-dusk", "2026-11-24T17:10:00"],
    ["tree-night", "2026-11-24T21:00:00"],
  ]) {
    const page = await open({ size: SIZES.宽, theme: "", time });
    await page.evaluate((m) => window.__boardGamesSetup(m, { you: "black" }), GOMOKU);
    await deliver(page, SAYS);
    if (name === "tree-dusk") await page.evaluate(() => window.__boardGamesLighting.force({ phase: 0.5, weather: "clear" }));
    await settle(page, 2600);
    await shot(page, `${name}-浅-宽`);
    await page.close();
  }
}

// 升阶后第一次看：落款写到一半 · 印落下 · 盖好（看过的是 2，现在 3）
if (want("rite")) {
  for (const [name, ms] of [
    ["rite-1-write", 450],
    ["rite-2-stamp", 1200],
    ["rite-3-done", 2400],
  ]) {
    const page = await open({ size: SIZES.宽, theme: "", prefs: { tab: "bond", bondSeen: 2 } });
    await page.evaluate((m) => window.__boardGamesSetup(m, { you: "black" }), GOMOKU);
    await settle(page, 2600);
    await deliver(page, [BOND]);
    await page.evaluate((t) => {
      for (const a of document.getAnimations()) if (/^st-/.test(a.animationName ?? "")) {
        a.pause();
        a.currentTime = t;
      }
    }, ms);
    await shot(page, name);
    await page.close();
  }
}

await browser.close();
server.close();
