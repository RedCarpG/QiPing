// 光照层开着时效果层上的子（落下的、被震的、走着的、碎块、提子飘走的）：逐帧截动作那一块，看和盘面上静着的子是不是一个样。
//   node test/screens/shoot-l1-fx.mjs --out <目录> [--web <另一份 web 目录>] [--tag before] [--only gomoku-you,gomoku-her,xiangqi-cap,go-cap]
//     [--night] [--swiftshader] [--fine] [--scale 2] [--mem]
//   每种截动作那一块（300 × 300 CSS 像素）的几帧：0–900 毫秒里几帧，然后 finish() 直接跳到最后截一帧（不让动画逐帧合成到底）；
//   拼成 <名字><tag>.png（要 Python + Pillow）。1200 × 780 的窗口，假时钟 12:00（--night 21:00）。
//   默认本机显卡、1 倍像素（快、省内存）；--swiftshader 用软件渲染 + ?litsoft（哪台机器都一样，慢、吃 CPU），--scale 2 要细图。
//   默认测试精度（?litq=low），--fine 用产品精度（细看光影时）。区别见 test/screens/shoot-l1.mjs 开头。--web 指修之前的 web（比如 git archive origin/DEV web 解出来的）就是修前的样子。截图不进 git。
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { existsSync, readFileSync, mkdirSync } from "node:fs";
import { dirname, extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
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
const OUT = resolve(typeof opt("out") === "string" ? opt("out") : "l1-fx");
const TAG = typeof opt("tag") === "string" ? opt("tag") : "";
const NIGHT = !!opt("night");
const MEM = !!opt("mem");
const SOFT = !!opt("swiftshader");
const FINE = !!opt("fine");
const SCALE = Number(typeof opt("scale") === "string" ? opt("scale") : 1);
const ONLY = typeof opt("only") === "string" ? opt("only").split(",") : ["gomoku-you", "gomoku-her", "xiangqi-cap", "go-cap"];
mkdirSync(OUT, { recursive: true });

const FAKE = `window.__sent = []; window.cirra = { send: (m) => window.__sent.push(m), onMessage: (fn) => { window.__deliver = fn; }, drag() {}, close() {}, onPause() {}, onResume() {} };`;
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
const g15 = (x, y) => y * 15 + x;
const g9 = (x, y) => y * 9 + x;
const mv = (t) => (t.charCodeAt(0) - 97 + Number(t[1]) * 9) | ((t.charCodeAt(2) - 97 + Number(t[3]) * 9) << 7);
const sq = (t) => t.charCodeAt(0) - 97 + Number(t[1]) * 9;
const GOMOKU = [[7, 7], [8, 7], [8, 8], [6, 6], [7, 9], [9, 8]].map(([x, y]) => g15(x, y));
// 围棋 9 路：白 (4,4) 被黑三面围住，黑下 (4,5) 提掉它
const GO = [[3, 4], [4, 4], [5, 4], [0, 0], [4, 3], [8, 8]].map(([x, y]) => g9(x, y));
const ROOK_TAKES = "h2e2 h7h3 i0i1 a6a5 i1h1 a5a4";
const FRAMES = [0, 120, 240, 360, 480, 640, 900, "end"];

const SCENES = {
  "gomoku-you": { game: "gomoku", setup: (p) => p.evaluate((m) => window.__boardGamesSetup(m, { you: "black" }), GOMOKU), act: (p) => p.evaluate((c) => window.__boardGamesTry(c), g15(7, 8)), at: g15(7, 8) },
  "gomoku-her": { game: "gomoku", setup: (p) => p.evaluate((m) => window.__boardGamesSetup(m, { you: "white" }), GOMOKU), act: (p) => p.evaluate((c) => window.__boardGamesHer(c), g15(7, 8)), at: g15(7, 8) },
  "xiangqi-cap": {
    game: "xiangqi",
    setup: (p) => p.evaluate((m) => window.__boardGamesSetup(m, { game: "xiangqi" }), ROOK_TAKES.split(" ").map(mv)),
    act: (p) => p.evaluate(([a, b]) => window.__boardGamesXqTry(a, b), [sq("h1"), sq("h3")]),
    at: sq("h3"),
  },
  "go-cap": {
    game: "go",
    setup: (p) => p.evaluate((m) => window.__boardGamesGo.setup(m, { goSize: 9 }), GO),
    act: (p) => p.evaluate((c) => window.__boardGamesGo.try(c), g9(4, 5)),
    at: g9(4, 4),
  },
};

const PIDS0 = MEM ? chromePids() : [];
lowerPriority();
const browser = await chromium.launch(SOFT ? { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] } : { args: ["--enable-gpu", "--use-angle=d3d11", "--ignore-gpu-blocklist"] });
for (const name of ONLY) {
  const S = SCENES[name];
  const T0 = Date.now();
  const page = await browser.newPage({ viewport: { width: 1200, height: 780 }, deviceScaleFactor: SCALE });
  page.on("pageerror", (e) => console.error(name, e.message));
  const at = NIGHT ? "2026-11-22T21:00:00" : "2026-11-22T12:00:00";
  await page.clock.install({ time: new Date(at) });
  await page.clock.pauseAt(new Date(new Date(at).getTime() + 1000));
  await page.goto(`${base}?${[SOFT ? "litsoft" : "", FINE ? "" : "litq=low"].filter(Boolean).join("&")}`);
  await page.addStyleTag({ content: "*, *::before, *::after { transition: none !important; }" });
  await page.waitForFunction(() => !!window.__deliver);
  await page.evaluate((p) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), { ...PREFS, game: S.game });
  await page.evaluate(() => document.fonts.ready);
  await page.clock.runFor(100);
  await page.mouse.move(2, 770);
  await S.setup(page);
  // 摆局面的动画不等：跳到最后
  await page.evaluate(() => (window.__boardGamesHush(), window.__boardGamesFeel.finish()));
  await page.clock.runFor(100);
  await page.evaluate(() => (window.__boardGamesHush(), window.__boardGamesFeel.finish()));
  await page.clock.runFor(100);
  const box = await (await page.$("#board")).boundingBox();
  const step = await page.evaluate((c) => window.__boardGamesPointOf(c), S.at);
  const [x, y] = step;
  const half = 150;
  const clip = { x: box.x + x - half, y: box.y + y - half, width: half * 2, height: half * 2 };
  const files = [];
  await S.act(page);
  // 她别接着想（假时钟停着，她搜棋的限时永远到不了，会一直算下去）
  await page.evaluate(() => window.__boardGamesHush());
  let now = 0;
  for (const t of FRAMES) {
    if (t === "end") {
      // 剩下的不逐帧走：跳到最后（她接着下的那一手也跳过）
      await page.evaluate(() => (window.__boardGamesHush(), window.__boardGamesFeel.finish()));
      await page.clock.runFor(50);
      await page.evaluate(() => (window.__boardGamesHush(), window.__boardGamesFeel.finish()));
      await page.clock.runFor(50);
    } else if (t > now) await page.clock.runFor(t - now);
    if (t !== "end") now = t;
    const f = join(OUT, `${name}${TAG}-${String(t).padStart(4, "0")}.png`);
    await page.screenshot({ path: f, clip });
    files.push(f);
  }
  const out = join(OUT, `${name}${TAG}.png`);
  const py = spawnSync(process.platform === "win32" ? "python" : "python3", ["-c", `
import sys,json
from PIL import Image, ImageDraw
fs=json.loads(sys.argv[2]); ts=json.loads(sys.argv[3]); ims=[Image.open(f).convert("RGB") for f in fs]
w,h=ims[0].size; s=Image.new("RGB",(w*len(ims),h+24),(30,28,26)); d=ImageDraw.Draw(s)
for i,(im,t) in enumerate(zip(ims,ts)): s.paste(im,(i*w,24)); d.text((i*w+6,5),f"{t} ms" if t!="end" else "end",fill=(240,230,210))
s.save(sys.argv[1])`, out, JSON.stringify(files), JSON.stringify(FRAMES)], { encoding: "utf8" });
  if (py.status !== 0) console.error(py.stderr);
  const st = await page.evaluate(() => window.__boardGamesLighting.stats());
  const mem = MEM ? { lit: await page.evaluate(() => window.__boardGamesLighting.memory?.()), proc: memOf(chromePids().filter((x) => !PIDS0.includes(x))) } : null;
  const mb = (v) => +(v / 1048576).toFixed(1);
  console.log(`${out}  ${JSON.stringify(st)}  ${((Date.now() - T0) / 1000).toFixed(1)} 秒${mem ? `  光照层画布 ${mb(mem.lit?.total ?? 0)} MB（小图 ${mem.lit?.spriteCount} 张 ${mb(mem.lit?.sprites ?? 0)} MB、三张图 ${mb(mem.lit?.maps ?? 0)}、读回 ${mb(mem.lit?.readback ?? 0)}）  浏览器进程树 工作集 ${mem.proc?.ws} MB、专用 ${mem.proc?.priv} MB` : ""}`);
  await page.close();
}
await browser.close();
server.close();
