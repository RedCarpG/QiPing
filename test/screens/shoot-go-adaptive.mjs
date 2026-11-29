// 围棋「棋逢对手」（docs/adaptive-level.md「围棋做了的」）的截图：设置页难度选着「棋逢对手」、9 路对局上沿「对弈 · 棋逢对手」和试探局开局那句；
// 浅色、深色、窄窗口。node test/screens/shoot-go-adaptive.mjs [--only <名字>]（要 Playwright）。
// 和 shoot-go.mjs 一样：本机小服务器放 web/，假的宿主，插件会发的消息直接喂给页面。每张截完把图上实际的字和棋盘上的东西打出来。
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { cellOf, coordName } from "../../web/go-rules.js";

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

import { GO } from "../../web/rungs.js";
import { lowerPriority } from "./nice.mjs";
import { openSavedPage } from "./menu-page.mjs";

const PREFS = { collapsed: false, tab: "game", mode: "play", level: "adaptive", adaptSeen: true, game: "go", goSize: 9, goHandicap: 0, talkLevel: "normal" };
const LEFT = { type: "left", available: true, left: { round: 4, day: 71, dayMax: 100, low: false, ready: true, level: "normal" } };
const her = (id, text, kind = "moment", via = "line") => ({ type: "her", id, kind, text, via, done: true, turn: 0 });
const c = (n) => cellOf(n, 9);
/** 插件推来的：下一局用最低一级、是试探局（页面上不写是哪一级）。 */
const ADAPT = { type: "adapt", game: "go", rung: GO[0].id, probe: true, guide: null };
const STATS = { type: "stats", stats: { levels: {}, guide: {}, streak: 0, bestStreak: 0, go: { 9: { levels: { easy: {}, normal: {}, hard: {}, adaptive: { you: 3, her: 2, draw: 0 } }, streak: 0, bestStreak: 2 } } } };
// 试探局开局：你执黑下了 E5、G7，她下了 C3、C7，轮到你；她开局那句是台词 adapt-first
const MOVES = ["E5", "C3", "G7", "C7"].map(c);
const PLAY = { moves: MOVES, says: [her("l1", "……先看看你怎么下。", "opening")] };
const SETTINGS = { prefs: { tab: "settings" } };

const SCENES = {
  "go-adaptive-settings-light": { w: 760, h: 520, ...SETTINGS },
  "go-adaptive-settings-dark": { w: 760, h: 520, theme: "dark", ...SETTINGS },
  "go-adaptive-settings-narrow": { w: 380, h: 560, drawer: true, ...SETTINGS },
  "go-adaptive-play-light": { w: 760, h: 520, ...PLAY },
  "go-adaptive-play-dark": { w: 760, h: 520, theme: "dark", ...PLAY },
  "go-adaptive-play-narrow": { w: 380, h: 560, ...PLAY },
};

lowerPriority();
const browser = await chromium.launch();
for (const [name, s] of Object.entries(SCENES)) {
  if (only && only !== name) continue;
  const page = await browser.newPage({ viewport: { width: s.w, height: s.h }, deviceScaleFactor: 2 });
  page.on("pageerror", (e) => console.error(name, "页面出错：", e.message));
  await page.goto(`${base}?theme=${s.theme ?? "light"}`);
  await page.evaluate(() => document.fonts.ready);
  const deliver = (msgs) => page.evaluate((ms) => ms.forEach((m) => window.__deliver(m)), msgs);
  await deliver([{ type: "prefs", prefs: { ...PREFS, ...(s.prefs ?? {}) }, talkLevel: "normal" }, LEFT, ADAPT, STATS]);
  if (s.moves) {
    await page.evaluate(([m, p]) => window.__boardGamesGo.setup(m, p), [s.moves, {}]);
    await page.waitForFunction(() => {
      const g = window.__boardGamesGo.snapshot();
      return g.trend !== null && g.trend.k === g.moves;
    }, null, { timeout: 60000 });
  }
  await deliver(s.says ?? []);
  if (s.drawer) await openSavedPage(page);
  // 设置页：窄窗口里把「难度」那一排滚到看得见
  if (s.prefs?.tab === "settings") await page.evaluate(() => {
      const el = document.getElementById("lv-adaptive");
      let box = el.parentElement;
      while (box && !(box.scrollHeight > box.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
      if (box) box.scrollTop += el.getBoundingClientRect().top - box.getBoundingClientRect().top - 60;
    });
  await page.mouse.move(2, s.h - 2);
  await page.waitForTimeout(900);
  await page.screenshot({ path: join(here, `${name}.png`) });
  const out = await page.evaluate(() => {
    const vis = (sel) => [...document.querySelectorAll(sel)].filter((e) => e.offsetParent !== null);
    const t = (sel) => vis(sel).map((e) => e.textContent.trim().replace(/\s+/g, " ")).filter(Boolean);
    const G = window.__boardGamesGo.snapshot();
    const sent = window.__sent.filter((m) => m.type === "game-start").at(-1) ?? null;
    return {
      上沿: t("#status, #modeline"),
      按钮: t(".strip .acts button").filter((x) => x !== "×"),
      页: document.getElementById("card").dataset.page ?? null,
      难度: vis("[data-level]").map((b) => `${b.textContent.trim()}${b.getAttribute("aria-checked") === "true" ? "（选着）" : ""}`),
      难度说明: t("#level-note"),
      玩法说明: t("#mode-note"),
      成绩: t("#stats"),
      对局页: t("#gopanel .go-head, #gopanel .go-line, #feed > *").slice(-8),
      底下一条: t("#oneline"),
      棋盘: G.moves ? { 路数: G.size, 手数: G.moves, 你执: G.you === 1 ? "黑" : "白", 难度: G.level, 这一级: G.rung } : null,
      发给插件的开局: sent ? { level: sent.level, rung: sent.rung, herColor: sent.herColor, size: sent.size } : null,
      局面: G.moves ? Array.from({ length: G.size }, (_, y) => `${String(G.size - y)} ${G.cells.slice(y * G.size, y * G.size + G.size).map((v) => ".XO"[v]).join("")}`).join(" | ") : null,
    };
  });
  console.log(name, JSON.stringify(out));
  await page.close();
}
await browser.close();
server.close();
void coordName;
