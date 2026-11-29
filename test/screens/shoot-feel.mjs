// 「美术和交互反馈」样片的对比 GIF、材质对比图、实测帧耗时（docs/board-games-feel.md）：
//   node test/screens/shoot-feel.mjs [--pair ab|ac|bc|cd|ad|de]   --strip <时刻,时刻,时刻> [--dir e]（几个时刻同一个方向并排成一张） [--only <时刻>] [--theme dark] [--font zhimang|mashan|liujian|longcang]
//   （--keep：逐帧的 PNG 不删，打出放在哪，逐帧检查用）
//   --stills "时刻@毫秒,毫秒;…" [--dir e] [--out 目录]：先出几张静帧给人确认方向，再录 GIF
//   node test/screens/shoot-feel.mjs --perf [--dirs a,c]     node test/screens/shoot-feel.mjs --material     --fonts [--theme dark]
// （要 Playwright；拼 GIF 要 Python + Pillow，Windows 上叫 python，别处叫 python3。）
// 输出：--pair ab（默认，第一版那一批，不录第二版新加的时刻）→ feel/gif/<时刻>.gif；--pair ac / bc（第二版）、cd / ad（第三版）→ feel/gif/<两两>/<时刻>.gif；深色加 -dark。
//   --material → feel/material.jpg；--perf → feel/perf.json（--dirs a,b，默认）或 feel/perf-<方向>.json（比如 --dirs a,c → perf-ac.json）。
// 录 GIF 用假时钟（下面的 SHIM，照 animation-capture 的做法）：页面里的时间只在我们说「往前走 40 毫秒」时才走，
// 每一帧正好是第 n × 40 毫秒，不管机器多快多慢，A、B 两边逐帧对得上，录两次一样。--perf 用真时钟量帧耗时和 CPU。
// 在仓库根目录跑；自己起一个本机小服务器放整个仓库（样片 import web/ 里的模块），跑完就关。

import { createRequire } from "node:module";
import { createServer } from "node:http";
import { readFile, mkdir, writeFile, rm } from "node:fs/promises";
import { existsSync, statSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { tmpdir, cpus } from "node:os";
import { lowerPriority } from "./nice.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");

const args = process.argv.slice(2);
const opt = (k) => {
  const i = args.indexOf(`--${k}`);
  return i < 0 ? null : args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : true;
};
const ONLY = opt("only");
const THEME = opt("theme") === "dark" ? "dark" : "light";
const PAIR = /^(ab|ac|bc|ad|bd|cd|ce|de)$/.test(String(opt("pair"))) ? String(opt("pair")) : "ab";
const FONT = typeof opt("font") === "string" ? opt("font") : "zhimang";
const DIRS = typeof opt("dirs") === "string" ? opt("dirs").split(",") : ["a", "b"];
const PY = process.platform === "win32" ? "python" : "python3";
const ROOT = resolve(".");
const FEEL = join(ROOT, "docs/minigames/board-games/feel");
const FPS = 25;
const STEP = 1000 / FPS;

// ---------- 本机小服务器 ----------
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".woff2": "font/woff2", ".json": "application/json", ".svg": "image/svg+xml" };
const server = createServer(async (req, res) => {
  let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (p.endsWith("/")) p += "index.html";
  const f = join(ROOT, p);
  if (!f.startsWith(ROOT) || !existsSync(f) || statSync(f).isDirectory()) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { "content-type": TYPES[extname(f)] ?? "application/octet-stream" });
  res.end(await readFile(f));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const BASE = `http://127.0.0.1:${server.address().port}/docs/minigames/board-games/feel/`;

// ---------- 假时钟（在页面脚本之前注入） ----------
const SHIM = `(() => {
  if (window.__advance) return;
  let now = 0;
  const base = Date.now();
  const realNow = performance.now.bind(performance);
  let seq = 0, rafs = new Map();
  const timers = new Map();
  const seen = new WeakMap();
  let seed = 0x9e3779b9;
  Math.random = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  performance.now = () => now;
  Date.now = () => base + now;
  window.requestAnimationFrame = (cb) => { const id = ++seq; rafs.set(id, cb); return id; };
  window.cancelAnimationFrame = (id) => rafs.delete(id);
  const add = (cb, ms, a, repeat) => { const id = ++seq; const every = Math.max(0, Number(ms) || 0); timers.set(id, { cb, at: now + every, every, a, repeat }); return id; };
  window.setTimeout = (cb, ms, ...a) => add(cb, ms, a, false);
  window.setInterval = (cb, ms, ...a) => add(cb, ms, a, true);
  window.clearTimeout = window.clearInterval = (id) => timers.delete(id);
  function seek() { for (const a of document.getAnimations()) { if (!seen.has(a)) { seen.set(a, now); a.pause(); } a.currentTime = now - seen.get(a); } }
  function runTimers(until) { for (;;) { let next = null; for (const [id, t] of timers) if (t.at <= until && (!next || t.at < next[1].at)) next = [id, t]; if (!next) return; const [id, t] = next; now = t.at; if (t.repeat) t.at += Math.max(1, t.every); else timers.delete(id); try { t.cb(...t.a); } catch (e) { console.error(e); } seek(); } }
  window.__advance = (ms) => { seek(); const target = now + ms; runTimers(target); now = target; const cbs = rafs; rafs = new Map(); for (const cb of cbs.values()) { try { cb(target); } catch (e) { console.error(e); } } seek(); return now; };
  window.__realNow = realNow;
})();`;

lowerPriority();
const browser = await chromium.launch();
const errors = [];
async function openPage({ shim = true, width = 960, height = 600, scale = 1, query = "" } = {}) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  if (shim) await page.addInitScript(SHIM);
  await page.goto(`${BASE}?embed=1&theme=${THEME}&font=${FONT}&${query}`);
  // 不用 waitForFunction：它在页面里用 setTimeout 轮询，假时钟下页面的 setTimeout 不会自己走
  for (let i = 0; !(await page.evaluate(() => !!window.__feel?.ready)); i++) {
    if (i > 300) throw new Error("样片页 30 秒没准备好：" + errors.join("; "));
    await new Promise((r) => setTimeout(r, 100));
  }
  return page;
}

const PY_GIF = `
import sys, glob, os
from PIL import Image
src, out, fps = sys.argv[1], sys.argv[2], int(sys.argv[3])
files = sorted(glob.glob(os.path.join(src, '*.png')))
frames = [Image.open(f).convert('RGB') for f in files]
# 一个调色板给所有帧（不一帧一帧闪色）：从均匀取的几帧拼起来求
pick = frames[:: max(1, len(frames) // 16)]
w, h = frames[0].size
mont = Image.new('RGB', (w, h * len(pick)))
for i, f in enumerate(pick): mont.paste(f, (0, i * h))
def save(colors, step):
    fr = frames[::step]
    pal = mont.quantize(colors=colors, method=Image.Quantize.MEDIANCUT)
    q = [f.quantize(palette=pal, dither=Image.Dither.NONE) for f in fr]
    dur = [int(1000 * step / fps)] * len(q)
    dur[-1] = 1400  # 最后一帧停一会儿
    q[0].save(out, save_all=True, append_images=q[1:], duration=dur, loop=0, optimize=True, disposal=1)
    return os.path.getsize(out)
# 超过 2 MB：先减颜色，再隔一帧取一帧（12.5 帧每秒）
for colors, step in ((255, 1), (128, 1), (128, 2)):
    if save(colors, step) <= 2_000_000: break
print(os.path.getsize(out))
`;

async function shootGifs() {
  const page = await openPage({ width: 960, height: 600, query: `dir=${PAIR}` });
  const moments = await page.evaluate(() => window.__feel.moments);
  const gifDir = PAIR === "ab" ? join(FEEL, "gif") : join(FEEL, "gif", PAIR);
  await mkdir(gifDir, { recursive: true });
  const report = [];
  for (const m of moments) {
    if (ONLY && ONLY !== m.id) continue;
    if (PAIR === "ab" && (m.v2 || m.v3 || m.v4) && !ONLY) continue; // 第一版那一批保持原样
    if (PAIR === "ac" && (m.v3 || m.v4) && !ONLY) continue; // 第二版那一批保持原样
    if (PAIR === "cd" && m.v4 && !ONLY) continue; // 第三版那一批保持原样
    await page.evaluate((id) => window.__feel.scene(id), m.id);
    const dir = join(tmpdir(), `feel-${PAIR}-${m.id}-${THEME}`);
    await rm(dir, { recursive: true, force: true });
    await mkdir(dir, { recursive: true });
    const clip = await page.evaluate(() => {
      const b = document.getElementById("stages").getBoundingClientRect();
      return { x: b.left, y: b.top, width: b.width, height: b.height };
    });
    const lead = 5; // 开播前几帧静的
    const total = lead + Math.ceil((Math.max(...[...PAIR].map((d) => m[d])) + 240) / STEP);
    for (let i = 0; i < total; i++) {
      if (i === lead) await page.evaluate(() => window.__feel.play());
      await page.evaluate((ms) => window.__advance(ms), STEP);
      await page.screenshot({ path: join(dir, `${String(i).padStart(4, "0")}.png`), clip });
    }
    const out = join(gifDir, `${m.id}${THEME === "dark" ? "-dark" : ""}.gif`);
    const r = spawnSync(PY, ["-c", PY_GIF, dir, out, String(FPS)], { encoding: "utf8" });
    if (r.status !== 0) throw new Error(r.stderr);
    const size = Number(r.stdout.trim());
    report.push({ id: m.id, frames: total, kb: Math.round(size / 1024) });
    console.log(`${m.id}：${total} 帧，${(size / 1024 / 1024).toFixed(2)} MB → ${out.replace(ROOT + "/", "")}`);
    if (opt("keep")) console.log(`  逐帧 PNG 留在 ${dir}`);
    else await rm(dir, { recursive: true, force: true });
  }
  await page.close();
  return report;
}

const PY_MAT = `
import sys, json
from PIL import Image, ImageDraw, ImageFont
out, font_path, spec = sys.argv[1], sys.argv[2], json.loads(sys.argv[3])
# 每张截图是 A|B 两块舞台（2 倍像素）；每块里按棋盘的位置裁子多的那一片：中心（占棋盘的比例）、边长（比例）
CROP = {'place': (0.52, 0.5, 0.36), 'capture': (0.5, 0.5, 0.5), 'check': (0.37, 0.77, 0.48)}
NAMES = {'place': '五子', 'capture': '围棋', 'check': '象棋'}
cell, top, left = 300, 52, 64
font = ImageFont.truetype(font_path, 26)
sheet = Image.new('RGB', (left + cell * 2 + 10, top + (cell + 10) * len(spec)), (246, 240, 227))
d = ImageDraw.Draw(sheet)
latin = ImageFont.load_default(size=24)
for x, letter, text, color in ((left, 'A', '水墨里加手感', (35, 28, 22)), (left + cell + 10, 'B', '更像游戏的爽感', (200, 120, 10))):
    d.text((x + 40, 14), letter, fill=color, font=latin)
    d.text((x + 70, 12), text, fill=color, font=font)
for row, sh in enumerate(spec):
    im = Image.open(sh['path']).convert('RGB')
    cx, cy, s = CROP[sh['key']]
    for col, pl in enumerate(sh['plates']):
        side = pl['w'] * s
        bx = pl['x'] + pl['w'] * cx - side / 2
        by = pl['y'] + pl['h'] * cy - side / 2
        part = im.crop((int(bx), int(by), int(bx + side), int(by + side))).resize((cell, cell), Image.LANCZOS)
        sheet.paste(part, (left + col * (cell + 10), top + row * (cell + 10)))
    d.text((left // 2, top + row * (cell + 10) + cell // 2), NAMES[sh['key']], fill=(35, 28, 22), font=font, anchor='mm')
sheet.save(out, quality=86, optimize=True)
print(len(open(out, 'rb').read()))
`;

async function shootMaterial() {
  const page = await openPage({ width: 960, height: 600, scale: 2 });
  const spec = [];
  for (const key of ["place", "capture", "check"]) {
    await page.evaluate((x) => window.__feel.scene(x), key);
    const { clip, plates } = await page.evaluate(() => {
      const b = document.getElementById("stages").getBoundingClientRect();
      const plates = [...document.querySelectorAll(".plate")].map((p) => {
        const r = p.getBoundingClientRect();
        return { x: (r.left - b.left) * 2, y: (r.top - b.top) * 2, w: r.width * 2, h: r.height * 2 };
      });
      return { clip: { x: b.left, y: b.top, width: b.width, height: b.height }, plates };
    });
    const path = join(tmpdir(), `feel-mat-${key}.png`);
    await page.screenshot({ path, clip });
    spec.push({ key, path, plates });
  }
  await page.close();
  const out = join(FEEL, `material${THEME === "dark" ? "-dark" : ""}.jpg`);
  const r = spawnSync(PY, ["-c", PY_MAT, out, join(ROOT, "web/fonts/mashan.woff2"), JSON.stringify(spec)], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(r.stderr);
  console.log(`材质对比：${Math.round(Number(r.stdout) / 1024)} KB → ${out.replace(ROOT + "/", "")}`);
}

/** 真时钟：每个时刻每个方向单独播 5 遍，量每帧 JS 用时（效果 + 棋盘重画）、实际帧率、整页 CPU（CDP 的 TaskDuration），播完再看 1 秒有没有空转的 rAF。 */
async function measure() {
  const rows = [];
  for (const dir of DIRS) {
    const page = await openPage({ shim: false, width: 1200, height: 780, query: `dir=${dir}` });
    await page.evaluate(() => {
      const raf = window.requestAnimationFrame.bind(window);
      window.__rafs = 0;
      window.requestAnimationFrame = (cb) => (window.__rafs++, raf(cb));
    });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Performance.enable");
    const metric = async () => Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((m) => [m.name, m.value]));
    const moments = await page.evaluate(() => window.__feel.moments);
    for (const m of moments) {
      if (ONLY && ONLY !== m.id) continue;
      if (m[dir] === undefined) continue;
      await page.evaluate(() => window.__feel.clearPerf());
      let task = 0;
      let wall = 0;
      for (let k = 0; k < 5; k++) {
        await page.evaluate((id) => window.__feel.scene(id), m.id);
        await page.waitForTimeout(100);
        const m0 = await metric();
        const t0 = Date.now();
        await page.evaluate(() => window.__feel.play());
        await page.waitForFunction(() => !window.__feel.busy(), null, { timeout: 10000, polling: 50 });
        const m1 = await metric();
        task += m1.TaskDuration - m0.TaskDuration;
        wall += (Date.now() - t0) / 1000;
      }
      const perf = await page.evaluate(() => window.__feel.perf());
      const frames = perf.reduce((a, p) => a + p.frames, 0);
      const mean = perf.reduce((a, p) => a + p.mean * p.frames, 0) / frames;
      const p95 = Math.max(...perf.map((p) => p.p95));
      const max = Math.max(...perf.map((p) => p.max));
      const fps = frames / wall;
      await page.evaluate(() => (window.__rafs = 0));
      await page.waitForTimeout(1000);
      const idle = await page.evaluate(() => window.__rafs);
      rows.push({ id: m.id, name: m.name, dir, ms: m[dir], fps: +fps.toFixed(1), mean: +mean.toFixed(2), p95: +p95.toFixed(2), max: +max.toFixed(2), cpu: +((task / wall) * 100).toFixed(0), idleRaf: idle });
      console.log(`${m.id} ${dir.toUpperCase()}：每帧 JS 平均 ${mean.toFixed(2)} ms（p95 ${p95.toFixed(2)}，最多 ${max.toFixed(2)}），${fps.toFixed(0)} 帧/秒，整页 CPU ${((task / wall) * 100).toFixed(0)}%，播完 1 秒 rAF ${idle} 次`);
    }
    await page.close();
  }
  const env = { cpu: cpus()[0]?.model, cores: cpus().length, chromium: browser.version(), window: "1200 × 780", headless: true, theme: THEME, date: new Date().toISOString().slice(0, 10) };
  const perfFile = DIRS.join(",") === "a,b" ? "perf.json" : `perf-${DIRS.join("")}.json`;
  await writeFile(join(FEEL, perfFile), JSON.stringify({ env, rows }, null, 1) + "\n");
  console.log(`机器：${env.cpu}（${env.cores} 核），Chromium ${env.chromium}，无头`);
}

/** 第三版的字体对比：feel/fonts.html（四款字体 + 「她按笔顺写」的几帧）截成 feel/fonts-compare-v3(-dark).jpg。 */
async function shootFonts() {
  const page = await browser.newPage({ viewport: { width: 860, height: 900 }, deviceScaleFactor: 1 });
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${BASE}fonts.html?theme=${THEME}`);
  for (let i = 0; !(await page.evaluate(() => !!window.__ready)); i++) {
    if (i > 300) throw new Error("fonts.html 没准备好");
    await new Promise((r) => setTimeout(r, 100));
  }
  const out = join(FEEL, `fonts-compare-v3${THEME === "dark" ? "-dark" : ""}.jpg`);
  await page.locator("#cv").screenshot({ path: out, type: "jpeg", quality: 85 });
  console.log(`字体对比（第三版）→ ${out}`);
  await page.close();
}

/** 同一个方向的几个时刻并排成一张 GIF（第四版：将军三种力度）：--strip check-light,check,check-heavy [--dir e] → feel/gif/<方向>-strip-<第一个>.gif（缩到 960 宽）。 */
async function shootStrip() {
  const ids = String(opt("strip")).split(",");
  const dirName = typeof opt("dir") === "string" ? opt("dir") : "e";
  const page = await openPage({ width: 960, height: 600, query: `dir=${dirName}` });
  const moments = await page.evaluate(() => window.__feel.moments);
  const durs = ids.map((id) => moments.find((m) => m.id === id)[dirName]);
  const total = 5 + Math.ceil((Math.max(...durs) + 240) / STEP);
  const dirs = [];
  for (const id of ids) {
    await page.evaluate((x) => window.__feel.scene(x), id);
    const dir = join(tmpdir(), `feel-strip-${dirName}-${id}-${THEME}`);
    await rm(dir, { recursive: true, force: true });
    await mkdir(dir, { recursive: true });
    const clip = await page.evaluate(() => {
      const b = document.getElementById("stages").getBoundingClientRect();
      return { x: b.left, y: b.top, width: b.width, height: b.height };
    });
    for (let i = 0; i < total; i++) {
      if (i === 5) await page.evaluate(() => window.__feel.play());
      await page.evaluate((ms) => window.__advance(ms), STEP);
      await page.screenshot({ path: join(dir, `${String(i).padStart(4, "0")}.png`), clip });
    }
    dirs.push(dir);
  }
  await page.close();
  const joined = join(tmpdir(), `feel-strip-${dirName}-joined-${THEME}`);
  await rm(joined, { recursive: true, force: true });
  await mkdir(joined, { recursive: true });
  const JOIN = `
import sys, os, glob
from PIL import Image
out, dirs = sys.argv[1], sys.argv[2:]
lists = [sorted(glob.glob(os.path.join(d, '*.png'))) for d in dirs]
for i in range(len(lists[0])):
    ims = [Image.open(l[i]).convert('RGB') for l in lists]
    w, h = ims[0].size
    s = Image.new('RGB', (w * len(ims), h))
    for k, im in enumerate(ims): s.paste(im, (k * w, 0))
    s = s.resize((960, round(h * 960 / (w * len(ims)))), Image.LANCZOS)
    s.save(os.path.join(out, '%04d.png' % i))
`;
  let r = spawnSync(PY, ["-c", JOIN, joined, ...dirs], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(r.stderr);
  const gifDir = join(FEEL, "gif", `d${dirName}`);
  await mkdir(gifDir, { recursive: true });
  const out = join(gifDir, `strip-${ids.join("-")}${THEME === "dark" ? "-dark" : ""}.gif`);
  r = spawnSync(PY, ["-c", PY_GIF, joined, out, String(FPS)], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(r.stderr);
  console.log(`并排：${ids.join(" | ")} → ${out}`);
  for (const d of [...dirs, joined]) await rm(d, { recursive: true, force: true });
}

/**
 * 静帧（先给人看、确认方向，再录 GIF）：--stills "时刻@毫秒,毫秒;时刻@毫秒" [--dir e] [--out 目录] [--theme dark]
 * 每个时刻的几帧并排成一张 jpg（只截那一个方向的舞台），文件名 <时刻>.jpg；用假时钟，所以每一帧正好是那个毫秒。
 */
async function shootStills() {
  const dirName = typeof opt("dir") === "string" ? opt("dir") : "e";
  const outDir = typeof opt("out") === "string" ? resolve(opt("out")) : join(tmpdir(), "feel-stills");
  await mkdir(outDir, { recursive: true });
  const page = await openPage({ width: 520, height: 600, scale: Number(opt("scale")) || 1, query: `dir=${dirName}` });
  for (const spec of String(opt("stills")).split(";")) {
    const [id, msList] = spec.split("@");
    const times = msList.split(",").map(Number);
    const shots = [];
    for (const ms of times) {
      await page.evaluate((x) => window.__feel.scene(x), id);
      await page.evaluate((ms0) => window.__advance(ms0), 40);
      await page.evaluate(() => window.__feel.play());
      let t = 0;
      while (t < ms) {
        const d = Math.min(40, ms - t);
        await page.evaluate((x) => window.__advance(x), d);
        t += d;
      }
      const clip = await page.evaluate(() => {
        const b = document.querySelector("#stages .stage").getBoundingClientRect();
        return { x: b.left, y: b.top, width: b.width, height: b.height };
      });
      const f = join(outDir, `_${id}-${ms}.png`);
      await page.screenshot({ path: f, clip });
      shots.push([f, ms]);
    }
    const JOIN = `
import sys, os
from PIL import Image, ImageDraw
out, items = sys.argv[1], sys.argv[2:]
ims = [(Image.open(items[i]).convert('RGB'), items[i + 1]) for i in range(0, len(items), 2)]
w, h = ims[0][0].size
s = Image.new('RGB', (w * len(ims), h + 22), (246, 240, 227))
d = ImageDraw.Draw(s)
for k, (im, ms) in enumerate(ims):
    s.paste(im, (k * w, 22))
    d.text((k * w + 8, 4), ms + ' ms', fill=(90, 80, 70))
s.save(out, quality=88)
for i in range(0, len(items), 2): os.remove(items[i])
`;
    const out = join(outDir, `${id}${THEME === "dark" ? "-dark" : ""}.jpg`);
    const r = spawnSync(PY, ["-c", JOIN, out, ...shots.flatMap(([f, ms]) => [f, String(ms)])], { encoding: "utf8" });
    if (r.status !== 0) throw new Error(r.stderr);
    console.log(`静帧：${id} @ ${times.join(", ")} ms → ${out}`);
  }
  await page.close();
}

try {
  if (opt("stills")) await shootStills();
  else if (opt("strip")) await shootStrip();
  else if (opt("fonts")) await shootFonts();
  else if (opt("perf")) await measure();
  else if (opt("material")) await shootMaterial();
  else await shootGifs();
} finally {
  await browser.close();
  server.close();
}
if (errors.length) {
  console.error("页面报错：\n" + [...new Set(errors)].join("\n"));
  process.exit(1);
}
