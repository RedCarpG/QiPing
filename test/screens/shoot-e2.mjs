// 「拿起和落下」（「E2」，docs/board-games-ui.md「拿起和落下」）的静帧和 GIF：录的是真页面（web/），不是样片。
//   node test/screens/shoot-e2.mjs --out <目录> [--only <名字前缀>] [--theme dark] [--gif]
//   bowl-her、bowl-you 是「子从棋罐里来」，整窗截（1200 × 900，罐在窗口角上）
//   默认出静帧：每个动作按时间排 4–7 帧，裁出动作那一块（deviceScaleFactor 2），拼成一条 <名字>.png（帧下面写毫秒）。
//   --gif：同样几个动作逐帧（每 40 毫秒一帧）录成 <名字>.gif。--motion less|off：动效档位。
// 时间用 Playwright 的假时钟（install 后 pauseAt，runFor 往前走），录两次一样；她的那一手用 window.__boardGamesHer 直接下（不等她算）。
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
const OUT = resolve(typeof opt("out") === "string" ? opt("out") : join(tmpdir(), "qiping-e2"));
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
await new Promise((r) => server.listen(18741, "127.0.0.1", r));
const base = `http://127.0.0.1:18741/`;

const C15 = "ABCDEFGHIJKLMNO";
const at15 = (n) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
// 五子棋：你执黑，轮到你；落 H7（上下左右都有子，邻子一动看得见）
const GOMOKU = ["H8", "H9", "I7", "G9", "G7", "I9", "J6", "F9"].map(at15);
const GOMOKU_HER = [...GOMOKU, at15("F8")];
const PREFS = { collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", ...(MOTION ? { motion: MOTION } : {}) };
const GO9 = [20, 24, 56, 60, 40, 41, 49, 50, 31];
const XQ = ["h2e2", "h9g7", "h0g2", "i9h9"].map((t) => (t.charCodeAt(0) - 97 + Number(t[1]) * 9) | ((t.charCodeAt(2) - 97 + Number(t[3]) * 9) << 7));
const sq = (t) => t.charCodeAt(0) - 97 + Number(t[1]) * 9;

/** 每个动作：摆局面、做什么、在哪几个毫秒截（相对「做」的那一刻）、裁哪一块（以哪一格为中心，几格宽高）。 */
const SCENES = {
  "gomoku-you": {
    setup: (p) => p.evaluate((m) => window.__boardGamesSetup(m, { you: "black" }), GOMOKU),
    center: at15("H7"),
    box: [5, 4.6],
    pre: async (p, pt) => {
      await p.mouse.move(...(await pt(at15("H7"))));
      await p.clock.runFor(600);
    },
    act: async (p, pt) => {
      await p.mouse.click(...(await pt(at15("H7"))));
      await p.evaluate(() => window.__boardGamesHush());
    },
    stills: [-1, 50, 150, 250, 310, 380, 470, 900],
    dur: 1000,
  },
  "go-you": {
    setup: (p) => p.evaluate((m) => window.__boardGamesSetup(m, { game: "go", size: 9 }), GO9),
    center: 32,
    box: [4.6, 4.2],
    pre: async (p, pt) => {
      await p.mouse.move(...(await pt(32)));
      await p.clock.runFor(600);
    },
    act: async (p, pt) => {
      await p.mouse.click(...(await pt(32)));
      await p.evaluate(() => window.__boardGamesHush());
    },
    stills: [-1, 60, 140, 200, 300, 400, 480, 900],
    dur: 1000,
  },
  hover: {
    setup: (p) => p.evaluate((m) => window.__boardGamesSetup(m, { you: "black" }), GOMOKU),
    center: at15("J8"),
    box: [6, 4.6],
    pre: async (p, pt) => {
      await p.mouse.move(...(await pt(at15("I8"))));
      await p.clock.runFor(900);
    },
    // 鼠标挪到旁边一点：被弹簧带过去、略冲过头再停；之后接着呼吸
    act: async (p, pt) => p.mouse.move(...(await pt(at15("K8")))),
    stills: [-1, 40, 100, 160, 240, 400, 1200],
    dur: 1600,
  },
  "gomoku-her": {
    setup: async (p) => {
      await p.evaluate((m) => window.__boardGamesSetup(m, { you: "black" }), GOMOKU_HER);
      await p.evaluate(() => window.__boardGamesHush());
    },
    center: at15("H7"),
    box: [5, 4.6],
    act: (p) => p.evaluate((c) => window.__boardGamesHer(c, null), at15("H7")),
    stills: [50, 150, 250, 310, 380, 900],
    dur: 1000,
  },
  // 子从棋罐里来：她的子从左上角她的罐里拈起来、划弧送到落点上方再落下；整窗截（罐在窗口角上）
  "bowl-her": {
    full: true,
    setup: async (p) => {
      await p.evaluate((m) => window.__boardGamesSetup(m, { you: "black" }), GOMOKU_HER);
      await p.evaluate(() => window.__boardGamesHush());
    },
    center: at15("H7"),
    act: (p) => p.evaluate((c) => window.__boardGamesHer(c, null), at15("H7")),
    stills: [0, 40, 90, 140, 190, 240, 330, 520, 1100],
    dur: 1200,
  },
  // 你拈子：鼠标进棋盘，这一手第一次出悬停的子——从右下角你的罐里飞到手上
  "bowl-hover": {
    full: true,
    setup: (p) => p.evaluate((m) => window.__boardGamesSetup(m, { you: "black" }), GOMOKU),
    center: at15("H7"),
    act: async (p, pt) => p.mouse.move(...(await pt(at15("H7")))),
    stills: [0, 40, 90, 140, 200, 260, 360, 520, 900],
    dur: 1000,
  },
  // 下完收子：认输收尾、播完终局，点「再来一局」——盘上的子一颗颗飞回各自的罐
  sweep: {
    full: true,
    setup: async (p) => {
      await p.evaluate((m) => window.__boardGamesSetup(m, { you: "black" }), GOMOKU_HER);
      await p.evaluate(() => window.__boardGamesEnd({ youResigned: true }));
      await p.clock.runFor(6000);
      await p.evaluate(() => window.__boardGamesFeel.finish());
    },
    center: at15("H7"),
    act: (p) => p.evaluate(() => document.getElementById("act3").click()),
    stills: [0, 60, 140, 220, 300, 400, 520, 700, 900],
    dur: 1000,
  },
  // 她那一句逐字写出：右边竖写的那一句换了一句新的
  say: {
    full: true,
    setup: (p) => p.evaluate((m) => window.__boardGamesSetup(m, { you: "black" }), GOMOKU),
    center: at15("H7"),
    act: (p) => p.evaluate(() => window.__deliver({ type: "her", id: "s1", kind: "moment", text: "这一手挂得早了点，看你怎么收。", via: "model", done: true, turn: 8 })),
    stills: [0, 100, 250, 400, 550, 700, 900, 1200],
    dur: 1300,
    // CSS / WAAPI 动画跟真的时间走，不跟假时钟：截每一帧前把页面上的动画停住、拨到那一刻
    seek: true,
  },
  // 菜单的开合：按 Esc，墨色蒙层从左上「枰」那里洇开，菜单各行一行行淡入
  menu: {
    full: true,
    setup: (p) => p.evaluate((m) => window.__boardGamesSetup(m, { you: "black" }), GOMOKU),
    center: at15("H7"),
    act: async (p) => {
      await p.evaluate(() => document.getElementById("board").blur());
      await p.keyboard.press("Escape");
    },
    stills: [0, 80, 160, 240, 320, 420, 500],
    dur: 550,
    seek: true,
  },
  // 你用键盘下（手上没有悬着的子）：从右下角你的罐里来
  "bowl-you": {
    full: true,
    setup: (p) => p.evaluate((m) => window.__boardGamesSetup(m, { you: "black" }), GOMOKU),
    center: at15("H7"),
    act: async (p) => {
      await p.focus("#board");
      await p.keyboard.press("ArrowDown");
      await p.keyboard.press("Enter");
      await p.evaluate(() => window.__boardGamesHush());
    },
    stills: [0, 40, 90, 140, 190, 240, 330, 520, 1100],
    dur: 1200,
  },
  "gomoku-doubt": {
    setup: async (p) => {
      await p.evaluate((m) => window.__boardGamesSetup(m, { you: "black" }), GOMOKU_HER);
      await p.evaluate(() => window.__boardGamesHush());
    },
    center: at15("H7"),
    box: [5, 4.6],
    act: (p) => p.evaluate(([c, d]) => window.__boardGamesHer(c, d), [at15("H7"), at15("I6")]),
    stills: [100, 300, 520, 700, 930, 1120, 1300, 1650],
    dur: 1800,
  },
  "xq-select": {
    setup: (p) => p.evaluate((m) => (window.__boardGamesSetup(m, { game: "xiangqi" }), window.__boardGamesHush()), XQ),
    center: sq("b2"),
    box: [4.6, 4],
    act: async (p, pt) => {
      await p.mouse.click(...(await pt(sq("b2"))));
      await p.evaluate(() => window.__boardGamesHush());
    },
    stills: [-1, 60, 120, 180, 700, 1400, 2200],
    dur: 2400,
  },
  "xq-move": {
    setup: async (p, pt) => {
      await p.evaluate((m) => (window.__boardGamesSetup(m, { game: "xiangqi" }), window.__boardGamesHush()), XQ);
      await p.mouse.click(...(await pt(sq("b2"))));
      await p.clock.runFor(900);
    },
    center: sq("b4"),
    box: [4.4, 5],
    act: async (p, pt) => {
      await p.mouse.click(...(await pt(sq("b5"))));
      await p.evaluate(() => window.__boardGamesHush());
    },
    stills: [-1, 40, 140, 230, 330, 400, 460, 800],
    dur: 900,
  },
};

lowerPriority();
const browser = await chromium.launch();
const results = [];
for (const [name, s] of Object.entries(SCENES)) {
  if (ONLY && !name.startsWith(ONLY)) continue;
  console.error("scene", name); // 进度
  const page = await browser.newPage(s.full ? { viewport: { width: 1200, height: 900 }, deviceScaleFactor: 1 } : { viewport: { width: 1200, height: 780 }, deviceScaleFactor: 2 });
  page.on("pageerror", (e) => console.error(name, e.message));
  await page.clock.install({ time: new Date("2026-11-22T12:00:00+08:00") });
  await page.clock.pauseAt(new Date("2026-11-22T12:00:01+08:00"));
  await page.goto(`${base}?${THEME === "dark" ? "theme=dark" : ""}`);
  await page.waitForFunction(() => !!window.__deliver);
  await page.evaluate((p) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), PREFS);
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
  if (s.pre) await s.pre(page, pt);
  const [cx, cy] = await pt(s.center);
  const [ax] = await pt(s.center + 1);
  const step = Math.abs(ax - cx) || 30;
  const clip = s.full ? undefined : { x: cx - (s.box[0] / 2) * step, y: cy - (s.box[1] / 2) * step, width: s.box[0] * step, height: s.box[1] * step };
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
    if (s.seek) await page.evaluate((ms) => document.getAnimations().forEach((an) => (an.pause(), (an.currentTime = ms))), t);
    const f = join(dir, `f${String(frames.length).padStart(3, "0")}.png`);
    await page.screenshot({ path: f, clip });
    frames.push([f, `${t} ms`]);
  }
  const spinning = await page.evaluate(() => window.__boardGamesFeel.spinning());
  writeFileSync(join(dir, "frames.json"), JSON.stringify(frames));
  const out = join(OUT, `${name}${THEME === "dark" ? "-dark" : ""}${MOTION ? `-${MOTION}` : ""}.${GIF ? "gif" : "png"}`);
  const py = spawnSync(PY, [join(here, "stitch-e2.py"), join(dir, "frames.json"), out, GIF ? "gif" : "strip"], { encoding: "utf8" });
  if (py.status !== 0) console.error(py.stderr);
  results.push({ name, out, frames: frames.length, spinningAfter: spinning });
  await page.close();
}
await browser.close();
server.close();
console.log(JSON.stringify(results, null, 1));
