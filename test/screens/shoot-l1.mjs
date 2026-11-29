// 「光照层」（「L1」，docs/board-games-ui.md「光照层」、docs/board-games-lighting.md）的静帧：录的是真页面（web/）。
//   node test/screens/shoot-l1.mjs --out <目录> [--only gomoku-day-light,…] [--swiftshader | --nolit] [--scale 2] [--bench] [--mem] [--web <另一份 web 目录>]
//   三种棋 × 白天 / 夜里 × 浅 / 深，一共 12 张（名字 <棋>-<day|night>-<light|dark>），1200 × 780 的窗口，裁出棋盘那一栏。
//   白天、夜里靠假时钟（12:00、21:00）。
//   「L2」：时间那一段还认 dusk（18:00，黄昏一半）、cloudy / rain / storm / snow（12:00，页面收到那种天气），
//   flash（雷雨闪电亮起那一下：bench 一次把画面留在那个光上）；不在默认的 12 张里，用 --only 点名，比如 gomoku-rain-light。摆好局面以后直接 finish() 跳到最后、只截一帧（不让动画逐帧合成）。
//   两种渲染（默认显卡）：
//     默认：本机显卡（ANGLE d3d11）。快（一张几秒）、几乎不占 CPU，浏览器约 0.4 GB；真走 failIfMajorPerformanceCaveat 和渲染器名字那道检查。
//           不同显卡、驱动出的图会有极细的差别。
//     --swiftshader：软件渲染（CPU 模拟显卡）+ 地址带 ?litsoft（软件渲染也照算光）。哪台机器出图都一样（CI 没显卡就是这个），
//           但慢（一张半分钟上下）、吃 CPU，浏览器约 0.9 GB。
//     --nolit：swiftshader、不带 litsoft：看退路（「现在的 2D 画法」）。
//   精度：默认地址带 ?litq=low（测试精度：阴影 12 步、接触影 4 个方向、半分辨率算光；软件渲染下省很多，光影粗一点，
//   看构图、看对不对够用）；--fine 用产品精度（给人验收、要细看光影时用；--bench 一定是产品精度）。
//   --scale 2：2 倍像素（默认 1 倍）。--bench：量一次算光（白天、夜里各量；drawArrays 后 readPixels 读 1 个像素，15 次取中位数）、
//   合成一次多少毫秒，不装假时钟（假时钟下 performance.now() 不走或只到整毫秒），截出来的白天夜里跟着这台机器的钟。
//   --mem：量光照层自己拿着的画布（memory()）和这个浏览器所有进程的内存（Windows）。
// 要 Playwright（NODE_PATH）。截图不进 git，放仓库外。
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { existsSync, readFileSync, mkdirSync } from "node:fs";
import { dirname, extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { chromePids, memOf } from "./proc-mem.mjs";
import { lowerPriority } from "./nice.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (k) => {
  const i = args.indexOf(`--${k}`);
  return i < 0 ? null : args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : true;
};
const web = resolve(typeof opt("web") === "string" ? opt("web") : join(here, "..", "..", "web"));
const OUT = resolve(typeof opt("out") === "string" ? opt("out") : join(tmpdir(), "qiping-l1"));
const SOFT = !!opt("swiftshader");
const NOLIT = !!opt("nolit");
const GPU = !SOFT && !NOLIT;
const FINE = !!opt("fine") || !!opt("bench");
const SCALE = Number(typeof opt("scale") === "string" ? opt("scale") : 1);
const BENCH = !!opt("bench");
const MEM = !!opt("mem");
const ALL = [];
for (const game of ["gomoku", "go", "xiangqi"]) for (const time of ["day", "night"]) for (const theme of ["light", "dark"]) ALL.push(`${game}-${time}-${theme}`);
const ONLY = typeof opt("only") === "string" ? opt("only").split(",") : ALL;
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

const PREFS = { collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal" };
const mv = (t) => (t.charCodeAt(0) - 97 + Number(t[1]) * 9) | ((t.charCodeAt(2) - 97 + Number(t[3]) * 9) << 7);
const g15 = (x, y) => y * 15 + x;
const g13 = (x, y) => y * 13 + x;
const GOMOKU = [[7, 7], [8, 7], [8, 8], [6, 6], [7, 9], [9, 8], [6, 8], [7, 8], [9, 9], [5, 7], [8, 10], [6, 10], [10, 9], [9, 6]].map(([x, y]) => g15(x, y));
const GO = [[3, 3], [9, 9], [9, 3], [3, 9], [6, 3], [10, 6], [5, 9], [7, 9], [2, 6], [9, 11], [4, 4], [8, 8], [6, 6], [6, 7], [7, 6], [5, 7]].map(([x, y]) => g13(x, y));
const XQ = "h2e2 h9g7 h0g2 i9h9 i0h0 b9c7 b2d2 h7h3";

const PIDS0 = MEM ? chromePids() : [];
lowerPriority();
const browser = await chromium.launch(GPU ? { args: ["--enable-gpu", "--use-angle=d3d11", "--ignore-gpu-blocklist"] } : { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const results = [];
for (const name of ONLY) {
  const [game, time, theme] = name.split("-");
  const T0 = Date.now();
  const lap = (w) => process.env.L1_TRACE && console.log(`  ${w} ${Date.now() - T0} ms`);
  const page = await browser.newPage({ viewport: { width: 1200, height: 780 }, deviceScaleFactor: SCALE });
  page.on("pageerror", (e) => console.error(name, e.message));
  const at = time === "night" ? "2026-11-22T21:00:00" : time === "dusk" ? "2026-11-22T18:00:00" : "2026-11-22T12:00:00";
  const weather = { cloudy: "cloudy", rain: "rain", storm: "storm", snow: "snow", flash: "storm" }[time] ?? null;
  if (!BENCH) {
    await page.clock.install({ time: new Date(at) });
    await page.clock.pauseAt(new Date(new Date(at).getTime() + 1000));
  }
  const run = (ms) => (BENCH ? page.waitForTimeout(ms) : page.clock.runFor(ms));
  const q = [theme === "dark" ? "theme=dark" : "", SOFT ? "litsoft" : "", FINE ? "" : "litq=low"].filter(Boolean).join("&");
  await page.goto(`${base}?${q}`);
  // 新局笺收起时 #stage 有 0.3 秒的模糊过渡（真时间，假时钟管不到）；软件渲染下会拖很久，截图里关掉过渡
  await page.addStyleTag({ content: "*, *::before, *::after { transition: none !important; }" });
  await page.waitForFunction(() => !!window.__deliver);
  lap("loaded");
  await page.evaluate((p) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), { ...PREFS, game });
  await page.evaluate(() => document.fonts.ready);
  if (weather) await page.evaluate((w) => window.__deliver({ type: "sky", place: null, weather: w }), weather);
  await run(100);
  await page.mouse.move(2, 770);
  if (game === "gomoku") await page.evaluate((m) => (window.__boardGamesSetup(m), window.__boardGamesHush()), GOMOKU);
  if (game === "go") await page.evaluate((m) => (window.__boardGamesSetup(m, { game: "go", size: 13 }), window.__boardGamesHush()), GO);
  if (game === "xiangqi") await page.evaluate((m) => (window.__boardGamesSetup(m, { game: "xiangqi" }), window.__boardGamesHush()), XQ.split(" ").map(mv));
  lap("setup");
  // 不等动画：直接跳到最后（软件渲染下逐帧合成很贵），再走一点让计时器、微任务落定
  await page.evaluate(() => (window.__boardGamesHush(), window.__boardGamesFeel.finish()));
  await run(100);
  await page.evaluate(() => (window.__boardGamesHush(), window.__boardGamesFeel.finish()));
  await run(100);
  // 换光的淡变（2 秒）走完
  await run(2200);
  if (time === "flash") await page.evaluate(() => window.__boardGamesLighting.bench(1, { phase: 0, weather: "flash" }));
  lap("settled-0");
  // 合成一次（底色、高度、材质三张图 + 上传）多久：作废缓存、重画同一个局面，取 5 次的中位数
  const composeMs = BENCH
    ? await page.evaluate(async () => {
        const L = window.__boardGamesLighting;
        const ts = [];
        for (let i = 0; i < 5; i++) {
          // 根上的 style 变了：页面当换主题处理，光照层作废缓存、棋盘重画同一个局面
          document.documentElement.style.setProperty("--lit-bench", String(i));
          await new Promise((r) => setTimeout(r, 30));
          ts.push(L.stats().composeMs);
        }
        return ts.sort((a, b) => a - b)[2];
      })
    : null;
  const info = await page.evaluate((b) => {
    const L = window.__boardGamesLighting;
    const f = (id) => getComputedStyle(document.getElementById(id)).filter;
    return { mode: L.mode(), time: L.time(), ms: b ? [L.bench(15, "day"), L.bench(15, "night"), L.benchBatch(15, "day"), L.benchBatch(15, "night")] : null, stats: L.stats(), geo: L.geometry(), filters: [f("stage"), f("lit"), f("board"), document.getElementById("wrap").dataset.sheet ?? "-"].join(" / ") };
  }, BENCH);
  lap("settled");
  const r = await (await page.$("#wrap")).boundingBox();
  const f = join(OUT, `${name}.png`);
  await page.screenshot({ path: f, clip: { x: r.x, y: r.y, width: r.width, height: r.height } });
  results.push({ file: f, ...info });
  lap("shot");
  const tookMs = Date.now() - T0;
  const mem = MEM ? { lit: await page.evaluate(() => window.__boardGamesLighting.memory?.()), proc: memOf(chromePids().filter((x) => !PIDS0.includes(x))) } : null;
  console.log(`${f}  ${info.mode} ${info.time}${info.ms != null ? `  算一次光（每次读回）白天 ${info.ms[0].toFixed(2)} ms、夜里 ${info.ms[1].toFixed(2)} ms；连画 15 次平均 白天 ${info.ms[2].toFixed(2)}、夜里 ${info.ms[3].toFixed(2)} ms；合成一次 ${composeMs.toFixed(1)} ms` : ""}  合成 ${info.stats.composes} 次（上一次 ${info.stats.composeMs.toFixed(0)} ms）、算光 ${info.stats.renders} 次  光照画布 ${info.geo.W}×${info.geo.H}×${info.geo.dpr}${process.env.L1_TRACE ? `  filter ${info.filters}` : ""}  这一张 ${(tookMs / 1000).toFixed(1)} 秒${mem ? `  光照层画布 ${(mem.lit?.total / 1048576).toFixed(1)} MB（${JSON.stringify(Object.fromEntries(Object.entries(mem.lit ?? {}).map(([k, v]) => [k, k === "spriteCount" ? v : +(v / 1048576).toFixed(1)])))}）  浏览器进程树 工作集 ${mem.proc?.ws} MB、专用 ${mem.proc?.priv} MB（${mem.proc?.n} 个进程）` : ""}`);
  await page.close();
}
await browser.close();
server.close();
