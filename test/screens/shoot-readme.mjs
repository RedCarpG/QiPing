// 公开版 README（publish/README.md）用的图：开着光影的静帧和动图，一次全出，放在 --out（默认系统临时目录下 qiping-readme）。
//   node test/screens/shoot-readme.mjs [--out <目录>] [--only <名字>,<名字>…] [--list]
//   --list 打出有哪些图、各拍什么；--only 只出这几张（名字是下面 IMAGES 的 name，不带扩展名）。
// 三种棋的静帧和动图：真页面（web/），局面从共用场景库摆（web/debug-scenes.js），要摆子多的局面用 __boardGamesSetup 另摆；
//   光照层开着，用 __boardGamesLighting.force 钉住时段和天气；假时钟逐帧推（动图每帧 40 毫秒），重拍出来一样。
// 复盘、游历挑卡、新局页、游历六层天气：照叫现成的截图脚本（shoot-panel-review、shoot-journey-ways、shoot-u1 带 --lit，
//   shoot-journey-weather），再从它们的输出里取那一张。
// 最后 stitch-readme.py 把 PNG 转成 JPG、逐帧拼成 GIF（共用调色板，尽量压在 5MB 以内）。
// 要 Playwright（NODE_PATH）、esbuild、Python + Pillow；走本机显卡（光照层要 WebGL；没显卡会退回软件渲染，很慢）。
// 出完逐张看一遍（没有调试面板、本机路径），再放进公开仓库 RedCarpG/assets 的 qiping/readme/，README 里链 raw.githubusercontent.com。
// 截图不进 git。
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { launchBrowser } from "./launch.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const here = dirname(fileURLToPath(import.meta.url));
const web = join(here, "..", "..", "web");
const args = process.argv.slice(2);
const opt = (k) => {
  const i = args.indexOf(`--${k}`);
  return i < 0 ? null : args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : true;
};
const OUT = resolve(typeof opt("out") === "string" ? opt("out") : join(tmpdir(), "qiping-readme"));
const WORK = join(OUT, "work");
const ONLY = typeof opt("only") === "string" ? opt("only").split(",") : null;
const PY = process.platform === "win32" ? "python" : "python3";
const W = 1200;
const H = 780;

// 摆局面（在页面里跑）：五子棋 H8 这种坐标，围棋 13 路 [列, 行]（左上 0, 0），象棋 h2e2 这种着法（a0 是红方左下角）
const GOMOKU = (moves) => `(() => { const at = (n) => (15 - Number(n.slice(1))) * 15 + "ABCDEFGHIJKLMNO".indexOf(n[0]);
  window.__boardGamesSetup(${JSON.stringify(moves)}.map(at), { you: "black" }); })()`;
const GO13 = (moves) => `window.__boardGamesSetup(${JSON.stringify(moves)}.map(([x, y]) => y * 13 + x), { game: "go", size: 13 })`;
const XQ = (line) => `(() => { const sq = (t) => t.charCodeAt(0) - 97 + Number(t[1]) * 9; const xq = (t) => sq(t.slice(0, 2)) | (sq(t.slice(2, 4)) << 7);
  window.__boardGamesSetup(${JSON.stringify(line)}.split(" ").map(xq), { game: "xiangqi" }); })()`;

/**
 * 每张图：name（出来的文件名）、what（拍的是什么，--list 打出）。
 *   still：scene（场景库里的名字，定棋种）、setup（另摆的局面，可无）、light（{ phase, weather }）、theme
 *   gif：scene（拍它「播一遍」那一下）、dur（播多久，毫秒）、light、width（GIF 宽）、crop（"board" 只要棋盘那一块）
 *   page：run（叫哪个脚本、带什么参数）、pick（取它输出的哪张，相对 WORK 或 test/screens）、width、crop
 */
const IMAGES = [
  { name: "gomoku-five", kind: "gif", what: "五子棋中午，连成五子，墨晕开写出「胜」", scene: "gomoku-five", dur: 2800, light: { phase: 0, weather: "clear" }, width: 640 },
  { name: "go-capture", kind: "gif", what: "围棋 9 路提掉三颗白子（只截棋盘）", scene: "go-capture", dur: 2000, light: { phase: 0.1, weather: "clear" }, width: 520, crop: "board" },
  { name: "xiangqi-win", kind: "gif", what: "象棋黄昏，墨晕开写出「胜」，盖上「你胜」的印", scene: "xq-win", dur: 2600, light: { phase: 0.45, weather: "clear" }, width: 560 },
  {
    name: "gomoku-day",
    kind: "still",
    what: "五子棋中午，窗格的影子落在盘上",
    scene: "gomoku-drop",
    setup: GOMOKU(["H8", "I9", "I8", "G8", "J8", "K8", "H9", "H7", "G10", "J7", "I10", "F9", "H10", "J10", "H11", "H12", "I7", "G6"]),
    light: { phase: 0, weather: "clear" },
  },
  {
    name: "go-13",
    kind: "still",
    what: "围棋 13 路，上午",
    scene: "go-drop",
    setup: GO13([[3, 3], [9, 9], [9, 3], [3, 9], [3, 6], [2, 4], [2, 3], [4, 4], [3, 4], [4, 5], [5, 3], [2, 5], [9, 6], [10, 4], [10, 3], [8, 4], [9, 4], [6, 9], [9, 10], [10, 10], [8, 9], [10, 8], [3, 10], [4, 9], [2, 9], [6, 6], [7, 6]]),
    light: { phase: 0.15, weather: "clear" },
  },
  {
    name: "xiangqi-dusk",
    kind: "still",
    what: "象棋黄昏，中炮对屏风马的中局",
    scene: "xq-move",
    setup: XQ("h2e2 h9g7 h0g2 i9h9 i0h0 b9c7 g3g4 c6c5 b0c2 c9e7 a0a1 f9e8 a1f1 a9b9 b2b6 h7i7 h0h6 i6i5"),
    light: { phase: 0.45, weather: "clear" },
  },
  { name: "review", kind: "page", what: "五子棋复盘：转折点、形势折线，中午", run: ["shoot-panel-review.mjs", "--out", "{work}/review", "--lit", "0"], pick: "{work}/review/panel-light-b-3review.png" },
  { name: "journey-pick", kind: "page", what: "游历「过了局 · 拿一张」挑卡", run: ["shoot-journey-ways.mjs", "--only", "ways-pick", "--lit", "0"], pick: "{here}/ways-pick.png" },
  { name: "new-game-dark", kind: "page", what: "网页版新局页，深色，夜里", run: ["shoot-u1.mjs", "--only", "u4-dark-new-more", "--lit", "1", "--out", "{work}/u1"], pick: "{work}/u1/u4-dark-new-more.png", width: 1200 },
  // 长条顶上那行标题（「山路（五子棋，种子 3）」）裁掉
  { name: "journey-weather", kind: "page", what: "同一盘棋在游历六层里：白天晴到夜里小雨", run: ["shoot-journey-weather.mjs", "--only", "gomoku", "--out", "{work}/jw"], pick: "{work}/jw/gomoku-strip-light.png", crop: [0, 40, 1500, 718] },
];

if (opt("list")) {
  for (const m of IMAGES) console.log(`${m.name}.${m.kind === "gif" ? "gif" : "jpg"}  ${m.what}`);
  process.exit(0);
}
const todo = IMAGES.filter((m) => !ONLY || ONLY.includes(m.name));
mkdirSync(WORK, { recursive: true });
const jobs = [];
const fill = (s) => s.replaceAll("{work}", WORK).replaceAll("{here}", here);

// —— 三种棋：自己起页面 ——
const own = todo.filter((m) => m.kind !== "page");
if (own.length) {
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
  const { browser, gpu, renderer } = await launchBrowser(chromium, { lit: true });
  console.error("renderer", gpu ? renderer : "(软件渲染)");
  const GAME = (scene) => (scene.startsWith("xq") ? "xiangqi" : scene.startsWith("go") ? "go" : "gomoku");

  for (const m of own) {
    const t0 = new Date("2026-11-22T12:00:00");
    const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
    page.on("pageerror", (e) => console.error(m.name, e.message));
    await page.clock.install({ time: t0 });
    await page.clock.pauseAt(new Date(t0.getTime() + 1000));
    await page.goto(`${base}${m.theme === "dark" ? "?theme=dark" : ""}`);
    await page.waitForFunction(() => !!window.__deliver);
    const prefs = { collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: GAME(m.scene), talkLevel: "normal" };
    await page.evaluate((p) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), prefs);
    await page.evaluate(() => document.fonts.ready);
    await page.clock.runFor(100);
    await page.mouse.move(2, H - 10);
    await page.evaluate((n) => window.__boardGamesScene(n), m.scene);
    if (m.setup) await page.evaluate(m.setup);
    await page.evaluate((l) => window.__boardGamesLighting.force(l), m.light);
    // 换光的交叉淡变走完；CSS 过渡跟真时间，再等一下
    for (let i = 0; i < 30; i++) await page.clock.runFor(100);
    await page.waitForTimeout(800);
    await page.evaluate(() => window.__boardGamesHush?.());
    if (m.kind === "still") {
      const file = join(WORK, `${m.name}.png`);
      await page.screenshot({ path: file });
      jobs.push({ kind: "jpg", src: file, out: join(OUT, `${m.name}.jpg`) });
    } else {
      const dir = join(WORK, `${m.name}-frames`);
      rmSync(dir, { recursive: true, force: true });
      mkdirSync(dir, { recursive: true });
      let crop = null;
      if (m.crop === "board") {
        const b = await (await page.$("#board")).boundingBox();
        crop = [b.x - 10, b.y - 10, b.x + b.width + 10, b.y + b.height + 10].map(Math.round);
      }
      const step = 40;
      let k = 0;
      const frame = async () => page.screenshot({ path: join(dir, `f${String(k++).padStart(4, "0")}.png`) });
      // 先静着 400 毫秒（浮尘在动），再播
      for (let t = 0; t < 400; t += step) (await page.clock.runFor(step), await frame());
      await page.evaluate((n) => window.__boardGamesSceneAct(n), m.scene);
      for (let t = 0; t < m.dur; t += step) (await page.clock.runFor(step), await frame());
      jobs.push({ kind: "gif", src: dir, out: join(OUT, `${m.name}.gif`), width: m.width, crop, step });
    }
    console.error("shot", m.name);
    await page.close();
  }
  await browser.close();
  server.close();
}

// —— 别的页面：叫现成的脚本 ——
for (const m of todo.filter((x) => x.kind === "page")) {
  const [script, ...rest] = m.run.map(fill);
  console.error("run", script, rest.join(" "));
  const r = spawnSync(process.execPath, [join(here, script), ...rest], { stdio: ["ignore", "ignore", "inherit"] });
  const src = fill(m.pick);
  if (r.status !== 0 || !existsSync(src)) {
    console.error(`${m.name}：${script} 没出图（退出码 ${r.status}）`);
    continue;
  }
  jobs.push({ kind: "jpg", src, out: join(OUT, `${m.name}.jpg`), width: m.width ?? null, crop: m.crop ?? null });
}

writeFileSync(join(WORK, "jobs.json"), JSON.stringify(jobs, null, 1));
const py = spawnSync(PY, [join(here, "stitch-readme.py"), join(WORK, "jobs.json")], { encoding: "utf8", env: { ...process.env, PYTHONIOENCODING: "utf-8" } });
process.stdout.write(py.stdout);
if (py.status !== 0) (console.error(py.stderr), process.exit(1));
console.log(`图在 ${OUT}（中间文件在 work/，看完可以删）`);
