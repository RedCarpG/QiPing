// 「材质」（「E6」，docs/board-games-ui.md「材质」）的静帧：录的是真页面（web/），不是样片。
//   node test/screens/shoot-e6.mjs --out <目录> [--theme dark] [--web <另一份 web 目录>] [--tag <文件名后缀>] [--only <名字前缀>]
//   board-gomoku、board-go、board-xiangqi：三种棋的整盘（1200 × 780，裁出棋盘，deviceScaleFactor 2）；
//   zoom：放大的子（五子棋白子、黑子，象棋红子、黑子；裁一格半、再放大 2 倍），拼成一行；
//   shatter：象棋车吃炮，被吃的那颗压实前、「咔」、裂开、崩开四帧（看裂口顺不顺着子上的木纹）。
//   --web 指另一份 web 目录（比如 git worktree 出来的 origin/DEV）就录「现在」的样子，--tag 加在文件名后面（比如 -before）。
// 假时钟（install 后 pauseAt，runFor 往前走）。要 Playwright（NODE_PATH）、Python + Pillow。截图不进 git，放仓库外。
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { existsSync, readFileSync, mkdirSync } from "node:fs";
import { dirname, extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { lowerPriority } from "./nice.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (k) => {
  const i = args.indexOf(`--${k}`);
  return i < 0 ? null : args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : true;
};
const web = resolve(typeof opt("web") === "string" ? opt("web") : join(here, "..", "..", "web"));
const OUT = resolve(typeof opt("out") === "string" ? opt("out") : join(tmpdir(), "qiping-e6"));
const ONLY = typeof opt("only") === "string" ? opt("only") : null;
const THEME = opt("theme") === "dark" ? "dark" : "light";
const TAG = (typeof opt("tag") === "string" ? opt("tag") : "") + (THEME === "dark" ? "-dark" : "");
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
await new Promise((r) => server.listen(18766, "127.0.0.1", r));
const base = `http://127.0.0.1:18766/`;

const PREFS = { collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal" };
const mv = (t) => (t.charCodeAt(0) - 97 + Number(t[1]) * 9) | ((t.charCodeAt(2) - 97 + Number(t[3]) * 9) << 7);
const sq = (t) => t.charCodeAt(0) - 97 + Number(t[1]) * 9;
const g15 = (x, y) => y * 15 + x;
const g13 = (x, y) => y * 13 + x;
// 五子棋：中盘一小片（黑白交错，没连成）
const GOMOKU = [[7, 7], [8, 7], [8, 8], [6, 6], [7, 9], [9, 8], [6, 8], [7, 8], [9, 9], [5, 7], [8, 10], [6, 10], [10, 9], [9, 6]].map(([x, y]) => g15(x, y));
// 围棋 13 路：开局几块
const GO = [[3, 3], [9, 9], [9, 3], [3, 9], [6, 3], [10, 6], [5, 9], [7, 9], [2, 6], [9, 11], [4, 4], [8, 8], [6, 6], [6, 7], [7, 6], [5, 7]].map(([x, y]) => g13(x, y));
// 象棋：中炮对屏风马几步，留着车吃炮的那一步
const XQ = "h2e2 h9g7 h0g2 i9h9 i0h0 b9c7 b2d2 h7h3";

async function open(browser, game) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 780 }, deviceScaleFactor: 2 });
  page.on("pageerror", (e) => console.error(game, e.message));
  await page.clock.install({ time: new Date("2026-11-22T12:00:00+08:00") });
  await page.clock.pauseAt(new Date("2026-11-22T12:00:01+08:00"));
  await page.goto(`${base}?${THEME === "dark" ? "theme=dark" : ""}`);
  await page.waitForFunction(() => !!window.__deliver);
  await page.evaluate((p) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), { ...PREFS, game });
  await page.evaluate(() => document.fonts.ready);
  await page.clock.runFor(100);
  await page.mouse.move(2, 770);
  return page;
}
async function settle(page) {
  await page.clock.runFor(1500);
  await page.evaluate(() => (window.__boardGamesHush(), window.__boardGamesFeel.finish()));
  await page.clock.runFor(3000);
  // CSS 过渡走的是真时间（假时钟管不到）：真等一下
  await new Promise((r) => setTimeout(r, 700));
}
async function setup(page, game) {
  if (game === "gomoku") await page.evaluate((m) => (window.__boardGamesSetup(m), window.__boardGamesHush()), GOMOKU);
  if (game === "go") await page.evaluate((m) => (window.__boardGamesSetup(m, { game: "go", size: 13 }), window.__boardGamesHush()), GO);
  if (game === "xiangqi") await page.evaluate((m) => (window.__boardGamesSetup(m, { game: "xiangqi" }), window.__boardGamesHush()), XQ.split(" ").map(mv));
  await settle(page);
}
async function pointOf(page, i) {
  const r = await (await page.$("#board")).boundingBox();
  const [x, y] = await page.evaluate((c) => window.__boardGamesPointOf(c), i);
  return [r.x + x, r.y + y];
}
const stepOf = async (page, a, b) => {
  const [x0] = await pointOf(page, a);
  const [x1] = await pointOf(page, b);
  return Math.abs(x1 - x0);
};
const square = ([x, y], half) => ({ x: x - half, y: y - half, width: half * 2, height: half * 2 });
const stitch = (files, out, mode, labels = []) => {
  const py = spawnSync(PY, [join(here, "stitch-e6.py"), out, mode, JSON.stringify(files), JSON.stringify(labels)], { encoding: "utf8" });
  if (py.status !== 0) console.error(py.stderr);
};

lowerPriority();
const browser = await chromium.launch();
const results = [];
const want = (n) => !ONLY || n.startsWith(ONLY);
for (const game of ["gomoku", "go", "xiangqi"]) {
  if (!want(`board-${game}`)) continue;
  const page = await open(browser, game);
  await setup(page, game);
  const r = await (await page.$("#board")).boundingBox();
  const f = join(OUT, `board-${game}${TAG}.png`);
  await page.screenshot({ path: f, clip: { x: r.x - 8, y: r.y - 8, width: r.width + 16, height: r.height + 16 } });
  const out = join(OUT, `board-${game}${TAG}.jpg`);
  stitch([f], out, "one");
  results.push(out);
  await page.close();
}
if (want("zoom")) {
  const files = [];
  for (const game of ["gomoku", "xiangqi"]) {
    const page = await open(browser, game);
    await setup(page, game);
    if (game === "gomoku") {
      const step = await stepOf(page, g15(7, 7), g15(8, 7));
      for (const [c, n] of [[g15(8, 7), "white"], [g15(7, 7), "black"]]) {
        const f = join(OUT, `zoom-${n}${TAG}.png`);
        await page.screenshot({ path: f, clip: square(await pointOf(page, c), step * 0.75) });
        files.push(f);
      }
    } else {
      const step = await stepOf(page, sq("e0"), sq("f0"));
      for (const [c, n] of [[sq("e2"), "red"], [sq("g7"), "blackpc"]]) {
        const f = join(OUT, `zoom-${n}${TAG}.png`);
        await page.screenshot({ path: f, clip: square(await pointOf(page, c), step * 0.75) });
        files.push(f);
      }
    }
    await page.close();
  }
  const out = join(OUT, `zoom${TAG}.jpg`);
  stitch(files, out, "row", ["白子", "黑子", "象棋红子", "象棋黑子"]);
  results.push(out);
}
if (want("shatter")) {
  // 车吃炮：她的炮在 h3（h7h3 那一步），你的车 h0 → 再走 h0h3 吃掉
  const page = await open(browser, "xiangqi");
  await setup(page, "xiangqi");
  const step = await stepOf(page, sq("e0"), sq("f0"));
  const P = await pointOf(page, sq("h3"));
  const clip = square(P, step * 1.15);
  const files = [];
  const shot = async (k) => {
    const f = join(OUT, `shatter-${k}${TAG}.png`);
    await page.screenshot({ path: f, clip });
    files.push(f);
  };
  await shot("before");
  await page.evaluate(([a, b]) => window.__boardGamesXqTry(a, b), [sq("h0"), sq("h3")]);
  await page.evaluate(() => window.__boardGamesHush());
  // 压实大约在 560 毫秒：前一点（还完好）、「咔」、裂开一点、崩开
  let now = 0;
  const times = [640, 680, 720, 800];
  for (const t of times) {
    await page.clock.runFor(t - now);
    now = t;
    await shot(String(t));
  }
  // 对一下：被吃那颗吃之前的样子，上面叠这一下真用的裂口（shardsOf(子, 种子, 木纹角度) 的轮廓），看裂口是不是顺着纹
  const cut = await page.evaluate(async () => {
    const m = await import("/feel-capture.js");
    const c = m.lastCapture;
    return c ? { ...c, polys: m.shardsOf(c.piece, c.seed, c.grain).map((s) => s.poly) } : null;
  });
  if (cut) {
    const k = clip.width;
    const r = step * 0.44;
    const proof = join(OUT, `shatter-proof${TAG}.png`);
    const py = spawnSync(PY, [join(here, "stitch-e6.py"), proof, "overlay", JSON.stringify([files[0]]), JSON.stringify({ polys: cut.polys, r: r / k, grain: cut.grain })], { encoding: "utf8" });
    if (py.status !== 0) console.error(py.stderr);
    files.splice(1, 0, proof);
  }
  const out = join(OUT, `shatter${TAG}.jpg`);
  stitch(files, out, "row", ["被吃前", "叠上这一下的裂口", "640 ms", "680 ms", "720 ms", "800 ms"]);
  results.push(out);
  await page.close();
}
await browser.close();
server.close();
console.log(JSON.stringify(results, null, 1));
