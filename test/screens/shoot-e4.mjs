// 「终局大字」（「E4」，docs/board-games-ui.md「终局大字」）的静帧和 GIF：录的是真页面（web/），不是样片。
//   node test/screens/shoot-e4.mjs --out <目录> [--only <名字前缀>] [--theme dark] [--gif] [--motion less|off]
//   默认出静帧：每种终局按时间排 6–7 帧，裁出棋盘那一块（deviceScaleFactor 2），拼成 <名字>.png（帧下面写毫秒，从「下完」那一刻算）；
//   另拼一张 finals.png：这几种终局最后留下的样子（印）。--gif：逐帧（每 40 毫秒）录成 <名字>.gif（1 倍）。
// 时间用 Playwright 的假时钟（install 后 pauseAt，runFor 往前走），录两次一样；局面用 __boardGamesSetup 摆，结束用真的落子或 __boardGamesEnd（走真的 finish）。
// 要 Playwright（NODE_PATH 指到装了它的 node_modules）、Python + Pillow（Windows 上叫 python）。截图不进 git，放仓库外。
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { existsSync, readFileSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { dirname, extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { lowerPriority } from "./nice.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const here = dirname(fileURLToPath(import.meta.url));
const web = join(here, "..", "..", "web");
const args = process.argv.slice(2);
const opt = (k) => {
  const i = args.indexOf(`--${k}`);
  return i < 0 ? null : args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : true;
};
const OUT = resolve(typeof opt("out") === "string" ? opt("out") : join(tmpdir(), "qiping-e4"));
const ONLY = typeof opt("only") === "string" ? opt("only") : null;
const THEME = opt("theme") === "dark" ? "dark" : "light";
const GIF = !!opt("gif");
const MOTION = typeof opt("motion") === "string" ? opt("motion") : null;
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
await new Promise((r) => server.listen(18744, "127.0.0.1", r));
const base = `http://127.0.0.1:18744/`;

const C15 = "ABCDEFGHIJKLMNO";
const at15 = (n) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
// 五子棋：你执黑，H8–K8 四颗，轮到你；下 G8 连五（胜）；认输也用这一盘
const GOMOKU4 = ["H8", "H9", "I8", "I9", "J8", "J9", "K8", "G7"].map(at15);
// 五子棋：她执白连五（负）：她 H9–K9 四颗，轮到她
const GOMOKU_HER = ["H8", "H9", "I8", "I9", "J8", "J9", "G6", "K9", "L5"].map(at15);
// 围棋 9 路：你执黑占左边两路，她执白占右边六路；照盘面数子，她胜（负）
const GO9 = Array.from({ length: 9 }, (_, y) => [y * 9 + 1, y * 9 + 2]).flat();
// 围棋：她认输（胜）
const GO9_OPEN = [20, 24, 56, 60, 40, 41, 49, 50];
const XQ = ["h2e2", "h9g7", "h0g2", "i9h9"].map((t) => (t.charCodeAt(0) - 97 + Number(t[1]) * 9) | ((t.charCodeAt(2) - 97 + Number(t[3]) * 9) << 7));
const PREFS = { collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", ...(MOTION ? { motion: MOTION } : {}) };
const end = (o) => (p) => p.evaluate((x) => window.__boardGamesEnd(x), o);

/** 每种终局：摆局面、怎么结束、在哪几个毫秒截（从结束那一刻算）。 */
const SCENES = {
  "win-gomoku": {
    setup: (p) => p.evaluate((m) => window.__boardGamesSetup(m, { you: "black" }), GOMOKU4),
    act: async (p, pt) => {
      await p.mouse.click(...(await pt(at15("G8"))));
      await p.evaluate(() => window.__boardGamesHush());
    },
    stills: [-1, 300, 520, 640, 800, 1500, 2400],
    dur: 2300,
  },
  "lose-gomoku": {
    setup: async (p) => {
      await p.evaluate((m) => window.__boardGamesSetup(m, { you: "black" }), GOMOKU_HER);
      await p.evaluate(() => window.__boardGamesHush());
    },
    act: (p) => p.evaluate((c) => window.__boardGamesHer(c, null), at15("L9")),
    stills: [300, 700, 1000, 1300, 1700, 2400],
    dur: 2200,
  },
  "lose-go": {
    setup: (p) => p.evaluate((m) => window.__boardGamesSetup(m, { game: "go", size: 9 }), GO9),
    act: end({}),
    stills: [150, 450, 700, 1000, 1300, 1800],
    dur: 1800,
  },
  "win-go": {
    setup: (p) => p.evaluate((m) => window.__boardGamesSetup(m, { game: "go", size: 9 }), GO9_OPEN),
    act: end({ herResigned: true }),
    stills: [100, 250, 330, 600, 1150, 1800],
    dur: 1800,
  },
  "draw-xiangqi": {
    setup: (p) => p.evaluate((m) => (window.__boardGamesSetup(m, { game: "xiangqi" }), window.__boardGamesHush()), XQ),
    act: end({ agreed: true }),
    stills: [100, 250, 450, 700, 1100, 1600],
    dur: 1600,
  },
  "win-xiangqi": {
    setup: (p) => p.evaluate((m) => (window.__boardGamesSetup(m, { game: "xiangqi" }), window.__boardGamesHush()), XQ),
    act: end({ herResigned: true }),
    stills: [100, 250, 330, 600, 1150, 1800],
    dur: 1800,
  },
  // 象棋的「负」（被将死）摆不出几手就到的杀局，这里录你认输；「负」那一幕三种棋一样，围棋、五子棋那两条是真输
  "resign-xiangqi": {
    setup: (p) => p.evaluate((m) => (window.__boardGamesSetup(m, { game: "xiangqi" }), window.__boardGamesHush()), XQ),
    act: end({ youResigned: true }),
    stills: [150, 350, 600, 900, 1200, 1700],
    dur: 1700,
  },
  "resign-gomoku": {
    setup: (p) => p.evaluate((m) => window.__boardGamesSetup(m, { you: "black" }), GOMOKU4),
    act: end({ youResigned: true }),
    stills: [150, 350, 600, 900, 1200, 1700],
    dur: 1700,
  },
};

lowerPriority();
const browser = await chromium.launch();
const results = [];
const finals = [];
for (const [name, s] of Object.entries(SCENES)) {
  if (ONLY && !ONLY.split(",").some((o) => name.startsWith(o))) continue;
  console.error("scene", name); // 进度
  const page = await browser.newPage({ viewport: { width: 1200, height: 780 }, deviceScaleFactor: GIF ? 1 : 2 });
  page.on("pageerror", (e) => console.error(name, e.message));
  await page.clock.install({ time: new Date("2026-11-22T12:00:00+08:00") });
  await page.clock.pauseAt(new Date("2026-11-22T12:00:01+08:00"));
  await page.goto(`${base}?${THEME === "dark" ? "theme=dark" : ""}`);
  await page.waitForFunction(() => !!window.__deliver);
  await page.evaluate((p) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), PREFS);
  await page.evaluate(() => document.fonts.load('40px "BG Big"', "胜负和认输"));
  await page.evaluate(() => document.fonts.ready);
  await page.clock.runFor(100);
  const board = await page.$("#board");
  const pt = async (i) => {
    const r = await board.boundingBox();
    const [x, y] = await page.evaluate((c) => window.__boardGamesPointOf(c), i);
    return [r.x + x, r.y + y];
  };
  await page.mouse.move(2, 770);
  await s.setup(page, pt);
  await page.clock.runFor(1200);
  await page.evaluate(() => window.__boardGamesHush());
  await page.evaluate(() => window.__boardGamesFeel.finish());
  await page.clock.runFor(100);
  const r = await (await page.$("#stage")).boundingBox();
  const pad = 6;
  const clip = { x: r.x - pad, y: r.y - pad, width: r.width + pad * 2, height: r.height + pad * 2 };
  const dir = join(OUT, `${name}${THEME === "dark" ? "-dark" : ""}${MOTION ? `-${MOTION}` : ""}`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const frames = [];
  const times = GIF ? Array.from({ length: Math.ceil(s.dur / 40) + 1 }, (_, k) => k * 40) : s.stills;
  if (times[0] === -1) {
    const f = join(dir, `f000.png`);
    await page.screenshot({ path: f, clip });
    frames.push([f, "前"]);
  }
  await s.act(page, pt);
  let now = 0;
  for (const t of times) {
    if (t < 0) continue;
    if (t > now) await page.clock.runFor(t - now);
    now = Math.max(now, t);
    const f = join(dir, `f${String(frames.length).padStart(3, "0")}.png`);
    await page.screenshot({ path: f, clip });
    frames.push([f, `${t} ms`]);
  }
  // 播完以后：rAF 停了没有、印在不在、大字层空了没有
  await page.clock.runFor(800);
  const after = await page.evaluate(() => ({ spinning: window.__boardGamesFeel.spinning(), busy: window.__boardGamesFeel.busy(), seal: document.getElementById("seal").dataset.text, sealClass: document.getElementById("seal").className }));
  if (!GIF) {
    const f = join(dir, `final.png`);
    await page.screenshot({ path: f, clip });
    finals.push([f, name]);
  }
  writeFileSync(join(dir, "frames.json"), JSON.stringify(frames));
  const out = join(OUT, `${name}${THEME === "dark" ? "-dark" : ""}${MOTION ? `-${MOTION}` : ""}.${GIF ? "gif" : "png"}`);
  const py = spawnSync(PY, [join(here, "stitch-e4.py"), join(dir, "frames.json"), out, GIF ? "gif" : "grid"], { encoding: "utf8" });
  if (py.status !== 0) console.error(py.stderr);
  results.push({ name, out, frames: frames.length, ...after });
  await page.close();
}
if (finals.length > 1) {
  const fj = join(OUT, "finals.json");
  writeFileSync(fj, JSON.stringify(finals));
  const py = spawnSync(PY, [join(here, "stitch-e4.py"), fj, join(OUT, `finals${THEME === "dark" ? "-dark" : ""}.png`), "grid"], { encoding: "utf8" });
  if (py.status !== 0) console.error(py.stderr);
}
await browser.close();
server.close();
console.log(JSON.stringify(results, null, 1));
