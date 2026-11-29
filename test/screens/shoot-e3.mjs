// 「吃子」（「E3」，docs/board-games-ui.md「吃子」）的静帧和 GIF：录的是真页面（web/），不是样片。
//   node test/screens/shoot-e3.mjs --out <目录> [--only <名字前缀>] [--theme dark] [--motion less|off] [--gif]
//   xq-big（车吃炮）、xq-pawn（兵吃卒）、xq-check（炮打中卒同时将军）、xq-her（她的炮打你的马）、go-3（提三子）、go-big（提一大块，七子）、
//   go-narrow（窄窗口、抽屉收着：提三子退回原地淡掉）、xq-narrow（窄窗口：车吃炮照碎、碎完淡掉）。
//   静帧：每个动作按时间排几帧，裁出动作那一块和侧边栏那一格（deviceScaleFactor 2；象棋左边棋盘、右边侧边栏那一行，围棋是从被提的子到那个数的一整块），
//   拼成 <名字>.png；--gif 每 40 毫秒一帧录成 <名字>.gif。
// 假时钟（install 后 pauseAt，runFor 往前走）。要 Playwright（NODE_PATH）、Python + Pillow。截图不进 git，放仓库外。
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
const OUT = resolve(typeof opt("out") === "string" ? opt("out") : join(tmpdir(), "qiping-e3"));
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
await new Promise((r) => server.listen(18763, "127.0.0.1", r));
const base = `http://127.0.0.1:18763/`;

const PREFS = { collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", ...(MOTION ? { motion: MOTION } : {}) };
const mv = (t) => (t.charCodeAt(0) - 97 + Number(t[1]) * 9) | ((t.charCodeAt(2) - 97 + Number(t[3]) * 9) << 7);
const sq = (t) => t.charCodeAt(0) - 97 + Number(t[1]) * 9;
const g9 = (x, y) => y * 9 + x;
// 围棋：白一排贴着上边，黑在下面一排围住，最后一手堵住右边那口气
const goLine = (k) => {
  const m = [];
  for (let x = 0; x < k; x++) m.push(g9(x, 1), g9(x, 0));
  // 中间随手几颗（不挨着），让盘面不空
  return m;
};
const xqScene = (line, last, o = {}) => ({
  game: "xiangqi",
  setup: (p) => p.evaluate((m) => (window.__boardGamesSetup(m, { game: "xiangqi" }), window.__boardGamesHush()), line.split(" ").map(mv)),
  act: async (p) => {
    if (o.her) await p.evaluate((m) => window.__boardGamesHer(m, null), mv(last));
    else await p.evaluate(([a, b]) => window.__boardGamesXqTry(a, b), [sq(last.slice(0, 2)), sq(last.slice(2))]);
    await p.evaluate(() => window.__boardGamesHush());
  },
  focus: [sq(last.slice(2))],
  box: o.box ?? [4.6, 4.2],
  shift: o.shift ?? [0, 0],
  slot: o.her ? "xq-her" : "xq-you",
  stills: o.stills ?? [-1, 300, 560, 600, 680, 820, 1100, 1700],
  dur: o.dur ?? 1900,
  ...o,
});
const goScene = (k, o = {}) => ({
  game: "go",
  setup: (p) => p.evaluate((m) => (window.__boardGamesSetup(m, { game: "go", size: 9 }), window.__boardGamesHush()), goLine(k)),
  act: async (p) => {
    await p.evaluate((c) => window.__boardGamesGo.try(c), g9(k, 0));
    await p.evaluate(() => window.__boardGamesHush());
  },
  focus: Array.from({ length: k + 1 }, (_, x) => g9(x, 0)),
  slot: "go-1",
  stills: o.stills ?? [-1, 300, 420, 520, 640, 780, 960, 1200],
  dur: o.dur ?? 1700,
  ...o,
});
const SCENES = {
  // 车吃炮：她的炮过河压到你家门口（h3），你的车绕过来吃掉
  "xq-big": xqScene("h2e2 h7h3 i0i1 a6a5 i1h1 a5a4", "h1h3", { box: [5, 4.6], shift: [-0.3, -0.4] }),
  // 兵吃卒
  "xq-pawn": xqScene("e3e4 e6e5", "e4e5", { box: [4.6, 4.2], shift: [0, 0] }),
  // 炮打中卒同时将军（士上了中路当炮架）
  "xq-check": xqScene("h2e2 d9e8", "e2e6", { box: [4.4, 5.6], shift: [0, -1], stills: [-1, 300, 560, 600, 700, 820, 1100, 1700], dur: 2000 }),
  // 她吃你：摆完总是轮到你（你执黑），你先走一步，她（红）的炮打你的马
  "xq-her": xqScene("c3c4", "b2b9", {
    her: true,
    box: [4.4, 4],
    shift: [0.6, 0.6],
    pre: async (p) => {
      await p.evaluate(([a, b]) => (window.__boardGamesXqTry(a, b), window.__boardGamesHush()), [sq("a6"), sq("a5")]);
      await p.clock.runFor(1500);
      await p.evaluate(() => (window.__boardGamesHush(), window.__boardGamesFeel.finish()));
    },
  }),
  "go-3": goScene(3),
  "go-big": goScene(7, { stills: [-1, 300, 420, 520, 640, 800, 1000, 1300], dur: 1900 }),
  "go-narrow": goScene(3, { narrow: true, stills: [-1, 300, 420, 520, 640, 780, 960], dur: 1300 }),
  "xq-narrow": xqScene("h2e2 h7h3 i0i1 a6a5 i1h1 a5a4", "h1h3", { narrow: true, box: [5, 4.6], shift: [-0.3, -0.4] }),
};
lowerPriority();
const browser = await chromium.launch();
const results = [];
for (const [name, s] of Object.entries(SCENES)) {
  if (ONLY && !name.startsWith(ONLY)) continue;
  console.error("scene", name); // 进度
  const vp = s.narrow ? { width: 560, height: 780 } : { width: 1200, height: 780 };
  const page = await browser.newPage({ viewport: vp, deviceScaleFactor: 2 });
  page.on("pageerror", (e) => console.error(name, e.message));
  await page.clock.install({ time: new Date("2026-11-22T12:00:00+08:00") });
  await page.clock.pauseAt(new Date("2026-11-22T12:00:01+08:00"));
  await page.goto(`${base}?${THEME === "dark" ? "theme=dark" : ""}`);
  await page.waitForFunction(() => !!window.__deliver);
  await page.evaluate((p) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), { ...PREFS, game: s.game });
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
  if (s.pre) await s.pre(page, pt);
  // 新局笺收起时棋盘从糊到清有一段过渡：等它走完再截「前」
  await page.clock.runFor(3000);
  // CSS 过渡走的是真时间（假时钟管不到）：真等一下
  await new Promise((r) => setTimeout(r, 600));
  const pts = [];
  for (const c of s.focus) pts.push(await pt(c));
  const [ax] = await pt(s.focus[0] + 1);
  const step = Math.abs(ax - pts[0][0]) || 30;
  const slot = await page.evaluate((k) => {
    const el = document.querySelector(`[data-cap-slot="${k}"]`);
    const r = el?.getBoundingClientRect();
    return r && r.width ? { x: r.x, y: r.y, w: r.width, h: r.height } : null;
  }, s.slot);
  // 裁哪几块（CSS 像素）：象棋棋盘那一块 + 侧边栏那一行；围棋从被提的子到那个数的一整块
  const clips = [];
  const W = vp.width;
  const H = vp.height;
  const fit = (c) => {
    const x = Math.max(0, c.x);
    const y = Math.max(0, c.y);
    return { x, y, width: Math.min(W - x, c.width - (x - c.x)), height: Math.min(H - y, c.height - (y - c.y)) };
  };
  if (s.game === "xiangqi") {
    const [cx, cy] = pts[0];
    clips.push(fit({ x: cx + s.shift[0] * step - (s.box[0] / 2) * step, y: cy + s.shift[1] * step - (s.box[1] / 2) * step, width: s.box[0] * step, height: s.box[1] * step }));
    if (slot && !s.narrow) {
      const row = await page.evaluate((k) => document.querySelector(`[data-cap-slot="${k}"]`).closest(".xq-caps").getBoundingClientRect().toJSON(), s.slot);
      clips.push(fit({ x: row.x - 6, y: row.y - 3, width: Math.max(150, row.width + 12), height: row.height + 6 }));
    }
  } else {
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    let x0 = Math.min(...xs) - step * 1.2;
    let y0 = Math.min(...ys) - step * 1.6;
    let x1 = Math.max(...xs) + step * 1.2;
    let y1 = Math.max(...ys) + step * 2.4;
    if (slot && !s.narrow) {
      x1 = Math.max(x1, slot.x + slot.w + 90);
      y0 = Math.min(y0, slot.y - 30);
      y1 = Math.max(y1, slot.y + slot.h + 30);
      x0 = Math.min(x0, slot.x - 60);
    }
    clips.push(fit({ x: x0, y: y0, width: x1 - x0, height: y1 - y0 }));
  }
  const dir = join(OUT, `${name}${THEME === "dark" ? "-dark" : ""}${MOTION ? `-${MOTION}` : ""}`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const frames = [];
  const shoot = async (label) => {
    const k = frames.length;
    const files = [];
    for (let j = 0; j < clips.length; j++) {
      const f = join(dir, `f${String(k).padStart(3, "0")}-${j}.png`);
      await page.screenshot({ path: f, clip: clips[j] });
      files.push(f);
    }
    frames.push([files, label]);
  };
  const times = GIF ? Array.from({ length: Math.ceil(s.dur / 40) + 1 }, (_, k) => k * 40) : s.stills;
  if (times[0] === -1) await shoot("前");
  await s.act(page, pt);
  let now = 0;
  for (const t of times) {
    if (t < 0) continue;
    if (t > now) await page.clock.runFor(t - now);
    now = Math.max(now, t);
    await shoot(`${t} ms`);
  }
  const spinning = await page.evaluate(() => window.__boardGamesFeel.spinning());
  writeFileSync(join(dir, "frames.json"), JSON.stringify(frames));
  const out = join(OUT, `${name}${THEME === "dark" ? "-dark" : ""}${MOTION ? `-${MOTION}` : ""}.${GIF ? "gif" : "png"}`);
  const py = spawnSync(PY, [join(here, "stitch-e3.py"), join(dir, "frames.json"), out, GIF ? "gif" : "strip"], { encoding: "utf8" });
  if (py.status !== 0) console.error(py.stderr);
  results.push({ name, out, frames: frames.length, spinningAfter: spinning, slot: !!slot });
  await page.close();
}
await browser.close();
server.close();
console.log(JSON.stringify(results, null, 1));
