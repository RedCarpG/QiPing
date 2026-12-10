// 换棋种的动图：五子棋 → 象棋，正常速度一张、人为在摆新盘那一段同步代码里加一段延迟一张（看兜底的线），浅色、深色。
//   node test/screens/shoot-board-loading.mjs [--out <目录>] [--delay 1200] [--web <web 目录>] [--name after]
// 出：<out>/<name>-<normal|slow>-<light|dark>.gif（1200×780，点下去前、换完后各多停 0.5 秒以上），
//     <out>/<name>-<normal|slow>-<light|dark>-row.png（从点下去起每 0.1 秒一帧排成一行：正常速度 12 帧、卡着的 24 帧）。
// --web 指另一份 web/（比如改前那一版的 worktree）就录那一版；改前改后的两行上下拼起来用 ffmpeg 的 vstack。
// 录法：Playwright 录屏（合成线程出的帧，主线程堵着时也有），ffmpeg 转 GIF。光影关，动效「正常」。仓库根目录跑。
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { launchBrowser } from "./launch.mjs";
import { serveWeb } from "./serve.mjs";

const args = process.argv.slice(2);
const opt = (k, d) => (args.includes(`--${k}`) ? args[args.indexOf(`--${k}`) + 1] : d);
const OUT = resolve(opt("out", "test/screens/out-board-loading"));
const DELAY = Number(opt("delay", "1200"));
const WEB = opt("web", null);
const NAME = opt("name", "after");
mkdirSync(OUT, { recursive: true });

const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require("playwright"));
} catch {
  ({ chromium } = require("/opt/node-tools/node_modules/playwright"));
}

const FAKE = `
  const q = new URLSearchParams(location.search);
  if (q.get("theme") === "dark") document.documentElement.dataset.theme = "dark";
  window.cirra = { send() {}, onMessage: (fn) => { window.__deliver = fn; }, drag() {}, close() {}, onPause() {}, onResume() {} };
  // 人为的延迟：点下去（换棋种的类挂上 #wrap）100 毫秒以后，摆新盘时第一次清棋盘画布那一下原地等 __slow 毫秒（主线程堵着，同真慢的机器）
  window.__slow = 0;
  addEventListener("DOMContentLoaded", () => {
    const wrap = document.getElementById("wrap");
    let armed = 0;
    new MutationObserver(() => { if (/\\b(k-out|bs-out)\\b/.test(wrap.className) && !armed) armed = performance.now(); }).observe(wrap, { attributes: true, attributeFilter: ["class"] });
    const clear = CanvasRenderingContext2D.prototype.clearRect;
    CanvasRenderingContext2D.prototype.clearRect = function (...a) {
      if (armed && window.__slow && performance.now() - armed > 100 && this.canvas.id === "board") {
        const t = performance.now();
        while (performance.now() - t < window.__slow);
        armed = 0;
      }
      return clear.apply(this, a);
    };
  });
`;
const PREFS = { lighting: "off", motion: "normal", collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", sides: { gomoku: "first", go: "first", xiangqi: "first" }, primerSeen: { xiangqi: true, go: true } };


const { server, base } = await serveWeb(FAKE, WEB ? { web: WEB } : {});
const { browser } = await launchBrowser(chromium, { lit: false });

async function shoot(speed, theme) {
  const slow = speed === "slow" ? DELAY : 0;
  const dir = mkdtempSync(join(tmpdir(), "qiping-bl-"));
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 780 }, recordVideo: { dir, size: { width: 1200, height: 780 } } });
  // 录像从开页那一刻起：点下去在录像里是第几秒，照真时钟从这里算
  const born = Date.now();
  const page = await ctx.newPage();
  await page.goto(`${base}?theme=${theme}`);
  await page.waitForFunction(() => !!window.__deliver);
  await page.evaluate((p) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), PREFS);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(3500);
  const area = await page.evaluate(() => {
    const r = document.getElementById("board").getBoundingClientRect();
    return { x: Math.floor(r.left), y: Math.floor(r.top), w: Math.floor(r.width), h: Math.floor(r.height) };
  });
  const t0 = Date.now();
  await page.evaluate((ms) => (window.__slow = ms), slow);
  await page.click("#k-xiangqi");
  // 换完（最长 0.3 + 0.5 秒）以后再停 0.5 秒以上
  await page.waitForTimeout(slow + 1500);
  void t0;
  await ctx.close();
  const webm = readdirSync(dir).find((f) => f.endsWith(".webm"));
  const at = clickAt(join(dir, webm), area, (t0 - born) / 1000);
  const gif = join(OUT, `${NAME}-${speed}-${theme}.gif`);
  // 只留点下去前 0.5 秒到最后（前面是开页）；12 帧每秒，调色板按整段算
  const vf = "fps=12,split[a][b];[a]palettegen=max_colors=72:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle";
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-ss", Math.max(0, at - 0.6).toFixed(2), "-i", join(dir, webm), "-vf", vf, gif]);
  const n = slow ? 24 : 12;
  const row = join(OUT, `${NAME}-${speed}-${theme}-row.png`);
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-ss", at.toFixed(2), "-i", join(dir, webm), "-vf", `fps=10,scale=320:-1,tile=${n}x1`, "-frames:v", "1", row]);
  rmSync(dir, { recursive: true, force: true });
  console.log(`${gif}  ${(statSync(gif).size / 1024 / 1024).toFixed(2)} MB`);
}

/**
 * 录像里点下去是第几秒：录像开头和开页差几百毫秒、每次不一样，所以照画面找——棋盘那一块点下去以前一直静着，
 * 在真时钟估的时刻前 2 秒到后 2 秒里，头一帧和 2 秒前那一帧明显不一样的就是点下去那一刻（改前整块淡、改后抄的那份淡，都从那一帧起）。
 */
function clickAt(file, r, guess) {
  const FPS = 50;
  const from = Math.max(0, guess - 2);
  const w = r.w - (r.w % 2);
  const h = r.h - (r.h % 2);
  const raw = execFileSync("ffmpeg", ["-loglevel", "error", "-ss", from.toFixed(2), "-t", "4", "-i", file, "-vf", `fps=${FPS},crop=${w}:${h}:${r.x}:${r.y},scale=${w >> 2}:${h >> 2},format=gray`, "-f", "rawvideo", "-"], { maxBuffer: 1 << 28 });
  const px = (w >> 2) * (h >> 2);
  const n = Math.floor(raw.length / px);
  for (let i = 1; i < n; i++) {
    let d = 0;
    for (let k = 0; k < px; k++) d += Math.abs(raw[i * px + k] - raw[k]);
    if (d / px > 0.25) return from + (i - 1) / FPS;
  }
  return guess;
}

for (const theme of ["light", "dark"]) for (const speed of ["normal", "slow"]) await shoot(speed, theme);
await browser.close();
server.close();
