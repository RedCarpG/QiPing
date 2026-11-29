// 「关键时刻」（「E5」，docs/board-games-ui.md「关键时刻」）的静帧和 GIF：录的是真页面（web/），不是样片。
//   node test/screens/shoot-e5.mjs --out <目录> [--only <名字前缀>] [--theme dark] [--motion less|off] [--gif]
//   key（关键一手 + 敲 + 起大字）、check-che / check-ma / check-pao / check-bing（四种将军）、lose（她连五、「负」时棋盘下沉）、
//   block（大错被拦）、good（好棋）。
//   静帧：每个动作按时间排几帧、裁出动作那一块（deviceScaleFactor 2），拼成 <名字>.png；--gif 每 40 毫秒一帧录成 <名字>.gif。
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
const OUT = resolve(typeof opt("out") === "string" ? opt("out") : join(tmpdir(), "qiping-e5"));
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
await new Promise((r) => server.listen(18752, "127.0.0.1", r));
const base = `http://127.0.0.1:18752/`;

const C15 = "ABCDEFGHIJKLMNO";
const at15 = (n) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
const PREFS = { collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", ...(MOTION ? { motion: MOTION } : {}) };
const sq = (t) => t.charCodeAt(0) - 97 + Number(t[1]) * 9;
// 局面都从共用场景库拿（web/debug-scenes.js）：__boardGamesScene(名字) 摆好，__boardGamesSceneAct(名字) 走那一步
/** 每种将军裁哪一块：[宽, 高]（格）、往下挪几格（车要整条线）。 */
const CROP = { che: [[5, 9.6], [0, 3.4]], ma: [[6, 5.6], [0, 0.6]], pao: [[6, 7.4], [0, 1.6]], bing: [[6, 4.6], [0, 0.4]] };
/** 等到 cond 成立（假时钟一步 20 毫秒），回走了多久。 */
async function until(p, cond, max = 20000) {
  let n = 0;
  while (!(await p.evaluate(cond)) && n < max) {
    await p.clock.runFor(20);
    n += 20;
  }
  return n;
}
const SCENES = {
  // 关键一手 + 敲 + 起大字：你在 K8 连五（鼠标点）
  key: { scene: "gomoku-five", center: at15("I8"), box: [7.5, 5.2], click: true, stills: [-1, 120, 330, 560, 700, 1080, 1300, 1750, 2350], dur: 3600 },
  ...Object.fromEntries(
    ["che", "ma", "pao", "bing"].map((k) => [
      `check-${k}`,
      {
        scene: `xq-check-${k}`,
        center: sq("e8"),
        box: CROP[k][0],
        shift: CROP[k][1],
        // 2000：动画播完以后棋盘上留着的样子（朱圈 + 一层淡朱晕）
        stills: k === "pao" ? [-1, 420, 560, 620, 720, 900, 1500, 2000] : [-1, 400, 560, 620, 720, 900, 1500, 2000],
        dur: 2000,
      },
    ]),
  ),
  // 「负」：她连五（关键一手 + 敲），大字「负」洇出来时棋盘往下沉 1.5 像素再慢慢回来
  lose: { scene: "gomoku-lose", center: at15("J8"), box: [9, 7], stills: [-1, 600, 1750, 2050, 2400, 3000, 3600], dur: 3800 },
  // 被拦：她 F7 F8 F9 活三，你下 H6（自己成三、不挡她），等小笺出来
  block: { scene: "gomoku-block", center: at15("H7"), box: [8, 5.4], wait: () => !document.getElementById("slip").hidden, stills: [-1, 0, 120, 250, 500, 800, 1100], dur: 1300 },
  // 好棋：你下 H5 成活四，等效果出来
  good: { scene: "gomoku-good", center: at15("H6"), box: [5.5, 5], shift: [0.6, -0.9], wait: () => window.__boardGamesFeel.busy(), stills: [-1, 200, 360, 470, 620, 900, 1300, 1700], dur: 1800 },
};
/** 走场景的那一步：key 用鼠标点（和真的一样经过拿起、落下），别的走 __boardGamesSceneAct；要等的等到再叫她别想。 */
async function act(p, s, info, pt) {
  if (s.click) await p.mouse.click(...(await pt(info.move)));
  else await p.evaluate((n) => window.__boardGamesSceneAct(n), s.scene);
  if (s.wait) await until(p, s.wait);
  await p.evaluate(() => window.__boardGamesHush());
}
lowerPriority();
const browser = await chromium.launch();
const results = [];
for (const [name, s] of Object.entries(SCENES)) {
  if (ONLY && !name.startsWith(ONLY)) continue;
  console.error("scene", name); // 进度
  const page = await browser.newPage({ viewport: { width: 1200, height: 780 }, deviceScaleFactor: 2 });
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
  const info = await page.evaluate((n) => window.__boardGamesScene(n), s.scene);
  await page.clock.runFor(1200);
  await page.evaluate(() => window.__boardGamesHush());
  await page.evaluate(() => window.__boardGamesFeel.finish());
  await page.clock.runFor(100);
  // 新局笺收起时棋盘从糊到清有一段 CSS 过渡：等它走完再截「前」。
  // 假时钟管不到 CSS 过渡（照真时间走），所以在 Node 这边真等，直到页面上没有在跑的 CSS 过渡（最多 3 秒）。
  await page.clock.runFor(1600);
  for (let k = 0; k < 30; k++) {
    const busy = await page.evaluate(() => document.getAnimations().some((a) => a.playState === "running" && a instanceof CSSTransition));
    if (!busy) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  const [cx, cy] = await pt(s.center);
  const [ax] = await pt(s.center + 1);
  const step = Math.abs(ax - cx) || 30;
  const sh = s.shift ?? [0, 0];
  const clip = { x: cx + sh[0] * step - (s.box[0] / 2) * step, y: cy + sh[1] * step - (s.box[1] / 2) * step, width: s.box[0] * step, height: s.box[1] * step };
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
  await act(page, s, info, pt);
  let now = 0;
  for (const t of times) {
    if (t < 0) continue;
    if (t > now) await page.clock.runFor(t - now);
    now = Math.max(now, t);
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
