// 画面的电影感（web/cine-look.js）改前改后：左边 --web 给的旧 web/（改前），右边这一份（改后），并排拼成一张。
//   node test/screens/shoot-cine-look.mjs --web <改前的 web 目录> [--out <目录>] [--only <名字的一段>] [--gif] [--cpu]
//   静帧：三种棋下着、新局页、复盘；浅色、深色；光影关（白天 10:30、夜里 21:30）、光影开（白天、夜里）；1200×780，加一张 900×640。
//   --gif：光影关、白天和夜里，环境动态（灯火明暗、叶影）真速 8 秒 + 白天快放 5 倍；CSS 动画不归假时钟管，每帧把它们拨到同一个时间点。
//   --cpu：真时间各量 15 秒（不装假时钟）：浏览器整个进程树的 CPU（/proc，只 Linux）和页面主线程（CDP TaskDuration）；改前、改后、改后 60 秒没操作。
// 要 Playwright（光影开的拿不到显卡走 swiftshader，慢）、ffmpeg；图不进 git（默认出到 .wip/cine-look/）。
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { launchBrowser } from "./launch.mjs";
import { serveWeb } from "./serve.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const here = dirname(fileURLToPath(import.meta.url));
const arg = (k, d = null) => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1] : d;
};
const has = (k) => process.argv.includes(k);
const out = resolve(arg("--out", join(here, "..", "..", ".wip", "cine-look")));
const oldWeb = arg("--web");
if (!oldWeb) throw new Error("要 --web <改前的 web 目录>");
const only = arg("--only");
mkdirSync(out, { recursive: true });

const FAKE = `
  const q = new URLSearchParams(location.search);
  if (q.get("theme") === "dark") document.documentElement.dataset.theme = "dark";
  window.__sent = [];
  window.cirra = { send: (m) => window.__sent.push(m), onMessage: (fn) => { window.__deliver = fn; }, drag() {}, close() {}, onPause() {}, onResume() {} };
`;
const C15 = "ABCDEFGHIJKLMNO";
const at15 = (n) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
const XQ = (t) => t.charCodeAt(0) - 97 + Number(t[1]) * 9;
const MOVES = {
  gomoku: ["H8", "I9", "I7", "G9", "J6", "K5", "G7", "H7"].map(at15),
  go: [40, 41, 30, 50, 22, 49, 58, 31, 32, 39],
  xiangqi: "h2e2 h9g7 h0g2 i9h9 i0h0 b7e7".split(" ").map((m) => XQ(m.slice(0, 2)) | (XQ(m.slice(2, 4)) << 7)),
};
const PREFS = { collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", afterTalk: true, goSize: 9, sides: { gomoku: "first", go: "first", xiangqi: "first" }, primerSeen: { xiangqi: true, go: true }, primerAsked: { go: true, xiangqi: true } };
const LEFT = { type: "left", available: true, left: { round: 4, day: 71, dayMax: 100, low: false, ready: true, level: "normal" } };
const SAY = { type: "her", id: "l1", kind: "opening", text: "认真下哦，输了可别赖我。", via: "line", done: true, turn: 0 };

const SCENES = {
  "gomoku-light-day": { game: "gomoku" },
  "gomoku-light-night": { game: "gomoku", hour: 21 },
  "gomoku-dark-day": { game: "gomoku", theme: "dark" },
  "gomoku-dark-night": { game: "gomoku", theme: "dark", hour: 21 },
  "gomoku-lit-day": { game: "gomoku", lit: true },
  "gomoku-dark-lit-night": { game: "gomoku", theme: "dark", lit: true, hour: 21 },
  "go-light-day": { game: "go" },
  "go-lit-day": { game: "go", lit: true },
  "xiangqi-dark-night": { game: "xiangqi", theme: "dark", hour: 21 },
  "xiangqi-lit-night": { game: "xiangqi", lit: true, hour: 21 },
  "newpage-light-day": { game: "gomoku", newpage: true },
  "review-dark-night": { game: "xiangqi", theme: "dark", hour: 21, review: true },
  "gomoku-900-light-day": { game: "gomoku", w: 900, h: 640 },
};

const before = await serveWeb(FAKE, { web: resolve(oldWeb) });
const after = await serveWeb(FAKE);
const flat = await chromium.launch();
let litB = null;

async function open(base, s, o = {}) {
  if (s.lit && !litB) litB = await launchBrowser(chromium, { lit: true });
  const browser = o.browser ?? (s.lit ? litB.browser : flat);
  const w = s.w ?? 1200;
  const h = s.h ?? 780;
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  page.on("pageerror", (e) => console.error("页面出错：", e.message));
  const hh = String(s.hour ?? 10).padStart(2, "0");
  if (o.real) await page.clock.setSystemTime(new Date(`2026-12-08T${hh}:30:00`));
  else {
    await page.clock.install({ time: new Date(`2026-12-08T${hh}:29:58`) });
    await page.clock.pauseAt(new Date(`2026-12-08T${hh}:30:00`));
  }
  const q = [`theme=${s.theme ?? "light"}`, s.lit ? litB.litQuery : ""].filter(Boolean).join("&");
  await page.goto(`${base}?${q}`);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => !!window.__deliver);
  const deliver = (m) => page.evaluate((ms) => ms.forEach((x) => window.__deliver(x)), m);
  await deliver([{ type: "prefs", prefs: { ...PREFS, lighting: s.lit ? "live" : "off", game: s.game }, talkLevel: "normal" }, LEFT]);
  if (s.review) {
    await page.evaluate(() => window.__boardGamesSetup([], { you: "black", game: "xiangqi" }));
    await page.evaluate(() => window.__boardGamesScene("xq-lose", { act: true }));
    for (let i = 0; i < 40; i++) {
      if (o.real) await page.waitForTimeout(500);
      else await page.clock.runFor(500);
      if (await page.evaluate(() => (window.__boardGamesFeel?.finish?.(), document.getElementById("ledger").classList.contains("rv")))) break;
    }
  } else if (!s.newpage) {
    await page.evaluate(([m, g]) => window.__boardGamesSetup(m, { you: "black", game: g }), [MOVES[s.game], s.game]);
    await deliver([{ type: "record-id", id: "20261208-201500-a1b2" }, SAY]);
  }
  if (o.real) await page.waitForTimeout(1500);
  else {
    await page.clock.runFor(1500);
    await page.evaluate(() => document.getAnimations().forEach((a) => a.effect?.getComputedTiming().endTime !== Infinity && a.finish?.()));
  }
  await page.mouse.move(2, h - 2);
  if (s.lit) await page.waitForTimeout(1200);
  return page;
}
const label = (page, k) =>
  page.evaluate((k) => {
    const t = document.createElement("div");
    t.textContent = k;
    t.style.cssText = "position:fixed;left:50%;bottom:4px;translate:-50% 0;z-index:99;padding:1px 10px;font:13px sans-serif;color:#fff;background:rgb(0 0 0/.6);border-radius:3px;pointer-events:none";
    document.body.append(t);
  }, k);

if (!has("--gif") && !has("--cpu")) {
  for (const [name, s] of Object.entries(SCENES)) {
    if (only && !name.includes(only)) continue;
    const files = [];
    for (const [k, base] of [["改前", before.base], ["改后", after.base]]) {
      const page = await open(base, s);
      await label(page, k);
      const f = join(out, `${name}-${k === "改前" ? "a" : "b"}.png`);
      await page.screenshot({ path: f });
      files.push(f);
      await page.close();
    }
    execFileSync("convert", [...files, "+append", "-resize", "1600x", "-quality", "82", join(out, `${name}.jpg`)]);
    for (const f of files) rmSync(f);
    console.log(join(out, `${name}.jpg`));
  }
}

if (has("--gif")) {
  for (const [name, s, speed] of [["ambient-light-day", SCENES["gomoku-light-day"], 1], ["ambient-light-day-x5", SCENES["gomoku-light-day"], 5], ["ambient-dark-night", SCENES["gomoku-dark-night"], 1]]) {
    if (only && !name.includes(only)) continue;
    const dirs = ["a", "b"].map((k) => join(out, `frames-${name}-${k}`));
    for (const d of dirs) (rmSync(d, { recursive: true, force: true }), mkdirSync(d, { recursive: true }));
    const pages = [];
    for (const [k, base] of [["改前", before.base], ["改后", after.base]]) {
      const p = await open(base, s);
      await label(p, `${k}${speed > 1 ? ` · 快放 ${speed} 倍` : ""}`);
      // 页面自己的 CSS 动画（灯火明暗、叶影）停住，每帧拨到同一个时间点
      await p.evaluate(() => document.getAnimations().forEach((a) => a.pause()));
      pages.push(p);
    }
    const FPS = 10;
    const N = 80;
    const DT = (1000 / FPS) * speed;
    for (let i = 0; i < N; i++)
      for (const [j, p] of pages.entries()) {
        await p.clock.runFor(DT);
        // 动一下鼠标（不让 60 秒没操作就停）
        await p.mouse.move(2 + (i % 2), 778);
        await p.evaluate((t) => document.querySelectorAll(".look").forEach((e) => e.getAnimations().forEach((a) => (a.pause(), (a.currentTime = t)))), i * DT);
        await p.screenshot({ path: join(dirs[j], `${String(i).padStart(4, "0")}.png`) });
      }
    for (const p of pages) await p.close();
    const file = join(out, `${name}.gif`);
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", join(dirs[0], "%04d.png"), "-framerate", String(FPS), "-i", join(dirs[1], "%04d.png"),
      "-filter_complex", "[0][1]hstack=inputs=2,scale=1100:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle", "-loop", "0", file]);
    for (const d of dirs) rmSync(d, { recursive: true, force: true });
    console.log(file);
  }
}

/** 这个 node 起的所有子进程（浏览器整棵树）一共用了多少 CPU 秒（/proc，只 Linux）。 */
function cpuOf() {
  const procs = new Map();
  for (const d of readdirSync("/proc")) {
    if (!/^\d+$/.test(d)) continue;
    try {
      const st = readFileSync(`/proc/${d}/stat`, "utf8");
      const f = st.slice(st.lastIndexOf(")") + 2).split(" ");
      procs.set(Number(d), { ppid: Number(f[1]), cpu: (Number(f[11]) + Number(f[12])) / 100 });
    } catch {
      /* 进程刚好退出 */
    }
  }
  const mine = new Set([process.pid]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const [pid, p] of procs)
      if (!mine.has(pid) && mine.has(p.ppid)) {
        mine.add(pid);
        grew = true;
      }
  }
  let sum = 0;
  for (const pid of mine) if (pid !== process.pid) sum += procs.get(pid)?.cpu ?? 0;
  return sum;
}
if (has("--cpu")) {
  const rows = [];
  for (const name of ["gomoku-light-day", "gomoku-dark-night"])
    for (const [label, base, still] of [["改前", before.base, false], ["改后", after.base, false], ["改后 · 60 秒没操作以后", after.base, true]]) {
      const b = await chromium.launch();
      const page = await open(base, SCENES[name], { real: true, browser: b });
      if (still) await page.evaluate(() => (document.getElementById("card").dataset.still = ""));
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Performance.enable");
      const m = async () => Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((x) => [x.name, x.value]));
      await page.waitForTimeout(2000);
      const c0 = cpuOf();
      const m0 = await m();
      const t0 = Date.now();
      await page.waitForTimeout(15_000);
      const sec = (Date.now() - t0) / 1000;
      const m1 = await m();
      const row = { scene: name, label, cpu: `${(((cpuOf() - c0) / sec) * 100).toFixed(1)}%`, main: `${(((m1.TaskDuration - m0.TaskDuration) / sec) * 100).toFixed(2)}%` };
      rows.push(row);
      console.log(JSON.stringify(row));
      await b.close();
    }
}

await flat.close();
await litB?.browser.close();
before.server.close();
after.server.close();
