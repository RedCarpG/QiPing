// 木纹（web/feel-wood.js，docs/texture-options.md）：同一局面截改前、改后对比。
//   node test/screens/shoot-texture.mjs --out <目录> [--before <另一份 web 目录>] [--only gomoku,go,xiangqi] [--views wide,phone] [--themes light,dark] [--lit on,off] [--zoom] [--low]
//   名字 <now|before>-<棋>-<wide|phone>-<light|dark>-<lit|flat>.png，整窗截（宽 1200×780、手机 390×664）。
//   --before：改前那份 web（比如 git worktree add ../qiping-before origin/DEV 以后的 ../qiping-before/web），不给只截现在的。
//   --zoom：另截宽窗口、浅深色、光影开的局部（桌面一角、棋盘一角、罐子 / 盒子），2 倍像素。
//   没显卡：swiftshader + ?litsoft（软件渲染也照算光）；默认产品精度，--low 用测试精度。12:00 晴天。
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { serveWeb } from "./serve.mjs";
import { lowerPriority } from "./nice.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (k) => {
  const i = args.indexOf(`--${k}`);
  return i < 0 ? null : args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : true;
};
const list = (k, d) => (typeof opt(k) === "string" ? opt(k).split(",") : d);
const OUT = resolve(typeof opt("out") === "string" ? opt("out") : join(tmpdir(), "qiping-tex"));
const BEFORE = typeof opt("before") === "string" ? resolve(opt("before")) : null;
const TEX = BEFORE ? ["before", "now"] : ["now"];
const GAMES = list("only", ["gomoku", "go", "xiangqi"]);
const VIEWS = list("views", ["wide", "phone"]);
const THEMES = list("themes", ["light", "dark"]);
const LIT = list("lit", ["on", "off"]);
const ZOOM = !!opt("zoom");
const LOW = !!opt("low");
mkdirSync(OUT, { recursive: true });

const FAKE = `
  const q = new URLSearchParams(location.search);
  if (q.get("theme") === "dark") document.documentElement.dataset.theme = "dark";
  window.__sent = [];
  window.cirra = { send: (m) => window.__sent.push(m), onMessage: (fn) => { window.__deliver = fn; }, drag() {}, close() {}, onPause() {}, onResume() {} };
`;
const now = await serveWeb(FAKE, { web: join(here, "..", "..", "web") });
const before = BEFORE ? await serveWeb(FAKE, { web: BEFORE }) : null;
const baseOf = (tex) => (tex === "before" ? before.base : now.base);
const PREFS = { collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, talkLevel: "normal", motion: "full" };
const mv = (t) => (t.charCodeAt(0) - 97 + Number(t[1]) * 9) | ((t.charCodeAt(2) - 97 + Number(t[3]) * 9) << 7);
const g15 = (x, y) => y * 15 + x;
const g13 = (x, y) => y * 13 + x;
const GOMOKU = [[7, 7], [8, 7], [8, 8], [6, 6], [7, 9], [9, 8], [6, 8], [7, 8], [9, 9], [5, 7], [8, 10], [6, 10], [10, 9], [9, 6]].map(([x, y]) => g15(x, y));
const GO = [[3, 3], [9, 9], [9, 3], [3, 9], [6, 3], [10, 6], [5, 9], [7, 9], [2, 6], [9, 11], [4, 4], [8, 8], [6, 6], [6, 7], [7, 6], [5, 7]].map(([x, y]) => g13(x, y));
const XQ = "h2e2 h9g7 h0g2 i9h9 i0h0 b9c7 b2d2 h7h3 c3c4 b7b3 c4c5 b3c3";
const VIEW = { wide: { width: 1200, height: 780 }, phone: { width: 390, height: 664 } };

lowerPriority();
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });

async function open(tex, game, view, theme, lit, scale = 1) {
  const page = await browser.newPage({ viewport: VIEW[view], deviceScaleFactor: scale });
  page.on("pageerror", (e) => console.error(tex, game, e.message));
  const at = new Date("2026-11-22T12:00:00");
  await page.clock.install({ time: at });
  await page.clock.pauseAt(new Date(at.getTime() + 1000));
  const q = [theme === "dark" ? "theme=dark" : "", "litsoft", LOW ? "litq=low" : ""].filter(Boolean).join("&");
  await page.goto(`${baseOf(tex)}?${q}`);
  await page.addStyleTag({ content: "*, *::before, *::after { transition: none !important; }" });
  await page.waitForFunction(() => !!window.__deliver);
  await page.evaluate((p) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), { ...PREFS, game, lighting: lit === "on" ? "live" : "off" });
  await page.evaluate(() => document.fonts.ready);
  // 木纹贴图是后台读的：等它读好（改前那份没有这个模块，跳过）
  for (let i = 0; i < 200; i++) {
    const st = await page.evaluate(() => import("./feel-wood.js").then((m) => m.woodStats().state, () => "none"));
    if (st !== "loading" && st !== "idle") break;
    await new Promise((r) => setTimeout(r, 50));
  }
  await page.clock.runFor(100);
  await page.mouse.move(2, VIEW[view].height - 4);
  if (game === "gomoku") await page.evaluate((m) => (window.__boardGamesSetup(m), window.__boardGamesHush()), GOMOKU);
  if (game === "go") await page.evaluate((m) => (window.__boardGamesSetup(m, { game: "go", size: 13 }), window.__boardGamesHush()), GO);
  if (game === "xiangqi") await page.evaluate((m) => (window.__boardGamesSetup(m, { game: "xiangqi" }), window.__boardGamesHush()), XQ.split(" ").map(mv));
  for (let i = 0; i < 2; i++) {
    await page.evaluate(() => (window.__boardGamesHush(), window.__boardGamesFeel.finish()));
    await page.clock.runFor(100);
  }
  await page.clock.runFor(2400);
  return page;
}

const timings = [];
for (const tex of TEX)
  for (const game of GAMES)
    for (const view of VIEWS)
      for (const theme of THEMES)
        for (const lit of LIT) {
          const t0 = Date.now();
          const page = await open(tex, game, view, theme, lit);
          const f = join(OUT, `${tex}-${game}-${view}-${theme}-${lit === "on" ? "lit" : "flat"}.png`);
          await page.screenshot({ path: f });
          const st = await page.evaluate(() => ({ mode: window.__boardGamesLighting?.mode?.(), ms: 0 }));
          timings.push({ f, ...st, took: Date.now() - t0 });
          console.log(f, st.mode, `合成 ${st.ms?.toFixed?.(0)} ms`, `${((Date.now() - t0) / 1000).toFixed(1)} s`);
          await page.close();
        }

// 局部：桌面一角、棋盘一角、罐子 / 盒子（宽窗口、光影开，2 倍像素）
if (ZOOM)
  for (const tex of TEX)
    for (const game of GAMES)
      for (const theme of THEMES) {
        const page = await open(tex, game, "wide", theme, "on", 2);
        const geo = await page.evaluate(() => {
          const b = document.getElementById("board").getBoundingClientRect();
          return { x: b.x, y: b.y, w: b.width, h: b.height };
        });
        const crops = {
          board: { x: geo.x - 30, y: geo.y - 30, width: 300, height: 220 },
          prop: { x: geo.x + geo.w + 10, y: 780 - 300, width: 1200 - (geo.x + geo.w + 10) - 10, height: 290 },
          table: { x: 8, y: 470, width: Math.max(200, geo.x - 30), height: 300 },
        };
        for (const [k, c] of Object.entries(crops)) {
          if (c.width < 40) continue;
          await page.screenshot({ path: join(OUT, `zoom-${tex}-${game}-${theme}-${k}.png`), clip: c });
        }
        await page.close();
      }
writeFileSync(join(OUT, "timings.json"), JSON.stringify(timings, null, 1));
await browser.close();
now.server.close();
before?.server.close();
