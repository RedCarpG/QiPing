// 「象棋硝烟」（「L4」，docs/board-games-ui.md「象棋硝烟」、docs/board-games-lighting.md §3）的静帧、GIF、帧耗时：录的是真页面（web/）。
//   node test/screens/shoot-l4.mjs --out <目录> [--only check-che,capture,…] [--look day-light,night-dark] [--motion less|off] [--gif] [--fine] [--perf] [--scale 2]
//   check-che / check-ma / check-pao / check-bing（四种将军）、capture（车吃炮）、end（她认输，「胜」）、idle（平时的浮尘，静着）。
//   look：day-light（12:00 浅色）、night-dark（21:00 深色），默认两样都出；另认 dusk-light（18:00）、rain-dark（12:00，页面收到 rain）。
//   静帧：每个时刻按时间排几帧，裁出棋盘，拼成 <名字>-<look>.png（帧下面写毫秒）；--gif 每 40 毫秒一帧录成 <名字>-<look>.gif（1 倍）。
//   --perf：将军那一下（check-che）逐帧量 rAF 的间隔（真时钟、不装假时钟），打出中位数和最长的一帧（毫秒）、最长那帧在第几毫秒；
//     --perf 2：同一页里先将一次（烟的着色器、遮罩第一次建），退回去再将一次，量第二次。--web <目录>：量另一份 web（比改前）。
//   默认本机显卡、1 倍像素、测试精度（?litq=low）；--fine 用产品精度。要 Playwright（NODE_PATH）、Python + Pillow。截图不进 git，放仓库外。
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
// --web <另一份 web 目录>：比修前（比如 git archive origin/DEV web 解出来的）
const web = resolve(typeof opt("web") === "string" ? opt("web") : join(here, "..", "..", "web"));
const OUT = resolve(typeof opt("out") === "string" ? opt("out") : join(tmpdir(), "qiping-l4"));
const ONLY = typeof opt("only") === "string" ? opt("only").split(",") : null;
const LOOKS = typeof opt("look") === "string" ? opt("look").split(",") : ["day-light", "night-dark"];
const GIF = !!opt("gif");
const PERF = !!opt("perf");
const FINE = !!opt("fine");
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

const PREFS = { collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "xiangqi", talkLevel: "normal", ...(MOTION ? { motion: MOTION } : {}) };
// 局面都从共用场景库拿（web/debug-scenes.js）：__boardGamesScene(名字) 摆好，__boardGamesSceneAct(名字) 走那一步 / 结束这一局
const LOOK = {
  "day-light": { time: "2026-11-22T12:00:00", theme: "light" },
  "night-dark": { time: "2026-11-22T21:00:00", theme: "dark" },
  "dusk-light": { time: "2026-11-22T18:00:00", theme: "light" },
  "rain-dark": { time: "2026-11-22T12:00:00", theme: "dark", weather: "rain" },
};
const SCENES = {
  // 四种将军：摆到「下一步就将」，你（红）走那一步
  ...Object.fromEntries(["che", "ma", "pao", "bing"].map((k) => [`check-${k}`, { scene: `xq-check-${k}`, stills: [-1, 560, 700, 900, 1200, 1600, 2000, 2600], dur: 2700 }])),
  // 车吃炮
  capture: { scene: "xq-capture", stills: [-1, 520, 600, 760, 950, 1200, 1500], dur: 1700 },
  // 她认输，「胜」
  end: { scene: "xq-win", stills: [200, 500, 800, 1100, 1400, 1800], dur: 2200 },
  // 平时的浮尘（静着）：同一个局面，不走
  idle: { scene: "xq-win", still: true, stills: [0], dur: 0 },
};

const { browser, gpu, renderer } = await launchBrowser(chromium, { lit: true });
console.error("renderer", gpu ? renderer : "(软件渲染)");
const results = [];
for (const lookName of LOOKS) {
  const look = LOOK[lookName];
  for (const [name, s] of Object.entries(SCENES)) {
    if (ONLY && !ONLY.includes(name)) continue;
    if (PERF && name !== "check-che") continue;
    console.error("scene", name, lookName);
    const page = await browser.newPage({ viewport: { width: 1200, height: 780 }, deviceScaleFactor: SCALE });
    page.on("pageerror", (e) => console.error(name, e.message));
    if (!PERF) {
      await page.clock.install({ time: new Date(look.time) });
      await page.clock.pauseAt(new Date(new Date(look.time).getTime() + 1000));
    }
    const q = [FINE ? "" : "litq=low", look.theme === "dark" ? "theme=dark" : ""].filter(Boolean).join("&");
    await page.goto(`${base}?${q}`);
    await page.addStyleTag({ content: "*, *::before, *::after { transition: none !important; }" });
    await page.waitForFunction(() => !!window.__deliver);
    await page.evaluate((p) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), PREFS);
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
    const act = async () => {
      if (!s.still) await page.evaluate((n) => window.__boardGamesSceneAct(n), s.scene);
    };
    if (PERF && opt("perf") === "2") {
      await act();
      await page.waitForTimeout(3000);
      await page.evaluate(async (n) => (await window.__boardGamesScene(n), window.__boardGamesFeel.finish()), s.scene);
      await page.waitForTimeout(1500);
    }
    if (PERF) {
      // 真时钟：起将军前装一个 rAF 计时器，量 2.7 秒里每帧的间隔
      await page.evaluate(() => {
        window.__gaps = [];
        window.__at = [];
        let last = performance.now();
        const t0 = last;
        const f = (now) => {
          window.__gaps.push(now - last);
          window.__at.push(now - t0);
          last = now;
          if (now - t0 < 2800) requestAnimationFrame(f);
        };
        requestAnimationFrame(f);
      });
      await act();
      await page.waitForTimeout(3000);
      const gaps = await page.evaluate(() => window.__gaps.slice(1));
      const ats = await page.evaluate(() => window.__at.slice(1));
      const worstAt = Math.round(ats[gaps.indexOf(Math.max(...gaps))]);
      const sorted = [...gaps].sort((a, b) => a - b);
      const med = sorted[Math.floor(sorted.length / 2)];
      const p95 = sorted[Math.floor(sorted.length * 0.95)];
      results.push({ name, look: lookName, frames: gaps.length, medianMs: +med.toFixed(2), p95Ms: +p95.toFixed(2), maxMs: +sorted.at(-1).toFixed(2), worstAt, over20: gaps.filter((g) => g > 20).length, renderer });
      await page.close();
      continue;
    }
    const dir = join(OUT, `${name}-${lookName}${MOTION ? `-${MOTION}` : ""}`);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    const frames = [];
    const times = GIF && s.dur ? Array.from({ length: Math.ceil(s.dur / 40) + 1 }, (_, k) => k * 40) : s.stills;
    if (times[0] === -1) {
      const f = join(dir, "f000.png");
      await page.screenshot({ path: f, clip });
      frames.push([f, "前"]);
    }
    await act();
    let now = 0;
    for (const t of times) {
      if (t < 0) continue;
      if (t > now) await page.clock.runFor(t - now);
      now = Math.max(now, t);
      const f = join(dir, `f${String(frames.length).padStart(3, "0")}.png`);
      await page.screenshot({ path: f, clip });
      frames.push([f, name === "idle" ? "静着" : `${t} ms`]);
    }
    const info = await page.evaluate(() => ({ spinning: window.__boardGamesFeel.spinning(), motes: window.__boardGamesLighting.motes?.(), mode: window.__boardGamesLighting.mode() }));
    writeFileSync(join(dir, "frames.json"), JSON.stringify(frames));
    const out = join(OUT, `${name}-${lookName}${MOTION ? `-${MOTION}` : ""}.${GIF && s.dur ? "gif" : "png"}`);
    const py = spawnSync(PY, [join(here, "stitch-e2.py"), join(dir, "frames.json"), out, GIF && s.dur ? "gif" : "strip"], { encoding: "utf8" });
    if (py.status !== 0) console.error(py.stderr);
    results.push({ name, look: lookName, out, frames: frames.length, ...info });
    await page.close();
  }
}
await browser.close();
server.close();
console.log(JSON.stringify(results, null, 1));
