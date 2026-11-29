// 粒子（docs/board-games-feel.md §14）的静帧、GIF、帧耗时：录的是真页面（web/），局面从共用场景库拿（web/debug-scenes.js）。
//   node test/screens/shoot-dust.mjs --out <目录> [--only gomoku-drop,…] [--look day-light,night-dark,rain-light] [--motion less|off] [--gif] [--perf] [--web <目录>] [--scale 2]
//   时刻：gomoku-drop / go-drop / xq-move（落子、走子）、go-capture / xq-capture（提子、吃子）、win（象棋她认输「胜」）、lose（五子棋她连五「负」）、
//     idle-gomoku / idle-go / idle-xiangqi（平时：光柱里的浮尘、雨天的水痕；静着几秒）。
//   静帧：每个时刻每 30 毫秒截一张，挑「粒子最多那一刻」和它前后几张，裁出棋盘、在粒子那块放大一倍，拼成 <名字>-<look>.png；
//     --gif 每 40 毫秒一帧录成 GIF。--web <另一份 web> 出改前的（比前后）。
//   --perf：平时那一层（idle-*）真时钟转 6 秒，打出每回画多少毫秒（JS）、多少颗、帧间隔；不出图。
//   默认本机显卡、光影开（这是测粒子和光影的脚本）、1 倍像素、测试精度（?litq=low）。要 Playwright（NODE_PATH）、Python + Pillow。
//   截图不进 git，放仓库外（默认系统临时目录下 qiping-dust）。
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { existsSync, readFileSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { dirname, extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { launchBrowser } from "./launch.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (k) => {
  const i = args.indexOf(`--${k}`);
  return i < 0 ? null : args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : true;
};
const web = resolve(typeof opt("web") === "string" ? opt("web") : join(here, "..", "..", "web"));
const OUT = resolve(typeof opt("out") === "string" ? opt("out") : join(tmpdir(), "qiping-dust"));
const ONLY = typeof opt("only") === "string" ? opt("only").split(",") : null;
const LOOKS = typeof opt("look") === "string" ? opt("look").split(",") : ["day-light", "night-dark"];
const GIF = !!opt("gif");
const PERF = !!opt("perf");
const MOTION = typeof opt("motion") === "string" ? opt("motion") : null;
const SCALE = Number(typeof opt("scale") === "string" ? opt("scale") : 1);
const PY = process.platform === "win32" ? "python" : "python3";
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

const LOOK = {
  "day-light": { time: "2026-11-22T12:00:00", theme: "light" },
  "night-dark": { time: "2026-11-22T21:00:00", theme: "dark" },
  "day-dark": { time: "2026-11-22T12:00:00", theme: "dark" },
  "rain-light": { time: "2026-11-22T12:00:00", theme: "light", weather: "rain" },
  "rain-dark": { time: "2026-11-22T12:00:00", theme: "dark", weather: "rain" },
};
const SCENES = {
  "gomoku-drop": { game: "gomoku", scene: "gomoku-drop", dur: 1200 },
  "go-drop": { game: "go", scene: "go-drop", dur: 1200 },
  "xq-move": { game: "xiangqi", scene: "xq-move", dur: 1300 },
  "go-capture": { game: "go", scene: "go-capture", dur: 2000 },
  "xq-capture": { game: "xiangqi", scene: "xq-capture", dur: 1800 },
  win: { game: "xiangqi", scene: "xq-win", dur: 2000, big: true },
  lose: { game: "gomoku", scene: "gomoku-lose", dur: 2200, big: true },
  "idle-gomoku": { game: "gomoku", scene: "gomoku-drop", idle: true, dur: 3000 },
  "idle-go": { game: "go", scene: "go-drop", idle: true, dur: 3000 },
  "idle-xiangqi": { game: "xiangqi", scene: "xq-move", idle: true, dur: 3000 },
};

const { browser, gpu, renderer } = await launchBrowser(chromium, { lit: true });
console.error("renderer", gpu ? renderer : "(软件渲染)");
const results = [];
for (const lookName of LOOKS) {
  const look = LOOK[lookName];
  for (const [name, s] of Object.entries(SCENES)) {
    if (ONLY && !ONLY.includes(name)) continue;
    if (PERF && !s.idle) continue;
    console.error("scene", name, lookName);
    const page = await browser.newPage({ viewport: { width: 1200, height: 780 }, deviceScaleFactor: SCALE });
    page.on("pageerror", (e) => console.error(name, e.message));
    if (!PERF) {
      await page.clock.install({ time: new Date(look.time) });
      await page.clock.pauseAt(new Date(new Date(look.time).getTime() + 1000));
    } else await page.clock.install({ time: new Date(look.time) });
    const q = ["litq=low", look.theme === "dark" ? "theme=dark" : ""].filter(Boolean).join("&");
    await page.goto(`${base}?${q}`);
    await page.addStyleTag({ content: "*, *::before, *::after { transition: none !important; }" });
    await page.waitForFunction(() => !!window.__deliver);
    const prefs = { collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: s.game, talkLevel: "normal", ...(MOTION ? { motion: MOTION } : {}) };
    await page.evaluate((p) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), prefs);
    if (look.weather) await page.evaluate((w) => window.__boardGamesLighting.setSky({ kind: w }), look.weather);
    await page.evaluate(() => document.fonts.ready);
    const run = async (ms) => (PERF ? page.waitForTimeout(ms) : page.clock.runFor(ms));
    await run(100);
    await page.mouse.move(2, 770);
    await page.evaluate((n) => window.__boardGamesScene(n), s.scene);
    await run(1200);
    await page.evaluate(() => (window.__boardGamesHush(), window.__boardGamesFeel.finish()));
    await run(200);
    const box = await (await page.$("#board")).boundingBox();
    const clip = { x: box.x - 6, y: box.y - 6, width: box.width + 12, height: box.height + 12 };
    if (PERF) {
      // 真时钟：平时那一层转 6 秒，读每回画多少毫秒；同时量 rAF 的帧间隔
      await page.evaluate(() => {
        window.__gaps = [];
        let last = performance.now();
        const t0 = last;
        const f = (now) => {
          window.__gaps.push(now - last);
          last = now;
          if (now - t0 < 6000) requestAnimationFrame(f);
        };
        requestAnimationFrame(f);
      });
      const d0 = await page.evaluate(() => window.__boardGamesLighting.drift());
      await page.waitForTimeout(6300);
      const d1 = await page.evaluate(() => window.__boardGamesLighting.drift());
      const gaps = (await page.evaluate(() => window.__gaps.slice(1))).sort((a, b) => a - b);
      const ticks = d1.ticks - d0.ticks;
      results.push({ name, look: lookName, renderer, ticks, perSec: +(ticks / 6).toFixed(1), avgMs: +((d1.ms - d0.ms) / Math.max(1, ticks)).toFixed(3), maxMs: +d1.maxMs.toFixed(3), motes: d1.n, streaks: d1.streaks, homes: d1.homes, rain: d1.rain, frameMedianMs: +gaps[Math.floor(gaps.length / 2)].toFixed(2), frameP95Ms: +gaps[Math.floor(gaps.length * 0.95)].toFixed(2) });
      await page.close();
      continue;
    }
    const dir = join(OUT, `${name}-${lookName}${MOTION ? `-${MOTION}` : ""}`);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    const frames = [];
    const step = GIF ? 40 : s.idle ? 250 : 30;
    const times = Array.from({ length: Math.ceil(s.dur / step) + 1 }, (_, k) => k * step);
    const shot = async (label, t) => {
      const f = join(dir, `f${String(frames.length).padStart(3, "0")}.png`);
      await page.screenshot({ path: f, clip });
      const drawn = await page.evaluate(async () => {
        // 改前的 web（--web）没有 feel-dust.js
        const d = await import("/feel-dust.js").catch(() => ({ dustLog: { lastDrawn: 0, at: null } }));
        const l = window.__boardGamesLighting.drift?.();
        const at = d.dustLog.at;
        const r = at ? document.getElementById(at[2])?.getBoundingClientRect() : null;
        return { dust: d.dustLog.lastDrawn, drift: l ? l.n + l.streaks : 0, at: r && d.dustLog.lastDrawn ? [r.left + at[0], r.top + at[1]] : null };
      });
      if (drawn.at) drawn.at = [(drawn.at[0] - clip.x) * SCALE, (drawn.at[1] - clip.y) * SCALE];
      frames.push({ file: f, label, t, ...drawn });
      await page.evaluate(async () => {
        const d = await import("/feel-dust.js").catch(() => null);
        if (d) d.dustLog.lastDrawn = 0;
      });
    };
    await shot("前", -1);
    if (!s.idle) await page.evaluate((n) => window.__boardGamesSceneAct(n), s.scene);
    let now = 0;
    for (const t of times) {
      if (t > now) await page.clock.runFor(t - now);
      now = Math.max(now, t);
      await shot(s.idle ? `${(t / 1000).toFixed(1)} 秒` : `${t} ms`, t);
    }
    const info = await page.evaluate(() => ({ spinning: window.__boardGamesFeel.spinning(), drift: window.__boardGamesLighting.drift?.(), mode: window.__boardGamesLighting.mode() }));
    writeFileSync(join(dir, "frames.json"), JSON.stringify({ frames, gif: GIF, idle: !!s.idle, big: !!s.big, scale: SCALE }));
    const out = join(OUT, `${name}-${lookName}${MOTION ? `-${MOTION}` : ""}.${GIF ? "gif" : "png"}`);
    const py = spawnSync(PY, [join(here, "stitch-dust.py"), join(dir, "frames.json"), out], { encoding: "utf8" });
    if (py.status !== 0) console.error(py.stderr);
    else console.error(py.stdout.trim());
    results.push({ name, look: lookName, out, frames: frames.length, peak: Math.max(...frames.map((f) => f.dust)), ...info });
    await page.close();
  }
}
await browser.close();
server.close();
console.log(JSON.stringify(results, null, 1));
