// 新局页、Esc 菜单的静帧（新局页跟上「整窗一张棋桌」、菜单每行配图标、「指点」并进对弈）。
//   node test/screens/shoot-sheet-menu.mjs [--out <目录>] [--tag before|after] [--only <名字,…>]
//   每张：新局页（五子棋对弈，开窗时那一页；细则收着 / 展开）、菜单（下着一盘时按 Esc），宽 1200 × 900、窄 380 × 600（菜单再加中 760 × 520），浅色、深色。
//   拼成 sheet-menu-<tag>-sheet.png 这样一种一张（要 Python + Pillow）。光影关着（同页面测试）、动画跳到最后。默认放 test/screens/（不进 git）。
//   --web <目录>：拍别的 web/（比如改前的一份 git worktree）。
// 要 Playwright（NODE_PATH）。
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { existsSync, readFileSync, mkdirSync } from "node:fs";
import { dirname, extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const { chromium } = createRequire(import.meta.url)("playwright");
const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (k) => {
  const i = args.indexOf(`--${k}`);
  return i < 0 ? null : args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : true;
};
const web = resolve(typeof opt("web") === "string" ? opt("web") : join(here, "..", "..", "web"));
const OUT = resolve(typeof opt("out") === "string" ? opt("out") : here);
const TAG = typeof opt("tag") === "string" ? opt("tag") : "after";
const ONLY = typeof opt("only") === "string" ? opt("only").split(",") : null;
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
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;

const C15 = "ABCDEFGHIJKLMNO";
const at15 = (n) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
const GOMOKU = ["H8", "H9", "I7", "G9", "G7", "I9", "J6", "F9"].map(at15);
const PREFS = { lighting: "off", collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal" };
const SIZES = { wide: [1200, 900], mid: [760, 520], narrow: [380, 600] };
const SHOTS = [
  { name: "sheet", sizes: ["wide", "narrow"] },
  { name: "sheet-more", sizes: ["wide", "narrow"] },
  { name: "sheet-coach", sizes: ["wide", "narrow"] },
  { name: "menu", sizes: ["wide", "mid", "narrow"] },
].filter((s) => !ONLY || ONLY.includes(s.name));

const browser = await chromium.launch();
const made = [];
for (const s of SHOTS)
  for (const size of s.sizes)
    for (const theme of ["light", "dark"]) {
      const [w, h] = SIZES[size];
      const page = await browser.newPage({ viewport: { width: w, height: h } });
      await page.clock.install({ time: new Date("2026-11-17T11:59:00+08:00") });
      await page.clock.pauseAt(new Date("2026-11-17T12:00:00+08:00"));
      await page.goto(`http://127.0.0.1:${port}/?theme=${theme}`);
      await page.waitForFunction(() => !!window.__deliver);
      await page.evaluate((p) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), {
        ...PREFS,
        sheetMore: s.name === "sheet-more",
        coach: s.name === "sheet-coach",
      });
      await page.clock.runFor(800);
      if (s.name === "sheet-more" && (await page.getAttribute("#sheet-more", "aria-expanded")) !== "true") await page.click("#sheet-more");
      if (s.name === "menu") {
        await page.evaluate((m) => (window.__boardGamesSetup(m, { you: "black" }), window.__boardGamesHush()), GOMOKU);
        await page.clock.runFor(1200);
        await page.evaluate(() => window.__boardGamesFeel?.finish?.());
        await page.keyboard.press("Escape");
      }
      await page.clock.runFor(800);
      await page.evaluate(() => document.getAnimations().forEach((a) => a.effect?.getComputedTiming().endTime !== Infinity && a.finish?.()));
      const file = join(OUT, `sheet-menu-${TAG}-${s.name}-${size}-${theme}.png`);
      await page.screenshot({ path: file });
      made.push({ file, shot: s.name, size, theme });
      await page.close();
    }
await browser.close();
server.close();

// 拼图：每种一张，一行一个尺寸、左浅右深
const py = `
import json, sys
from PIL import Image, ImageDraw
rows = json.loads(sys.argv[1]); out = sys.argv[2]
ims = [[Image.open(f) for f in r] for r in rows]
W = max(sum(i.width for i in r) + 16 * (len(r) - 1) for r in ims); H = sum(max(i.height for i in r) for r in ims) + 16 * (len(ims) - 1)
sheet = Image.new("RGB", (W, H), (128, 128, 128)); y = 0
for r in ims:
    x = 0
    for i in r:
        sheet.paste(i, (x, y)); x += i.width + 16
    y += max(i.height for i in r) + 16
sheet.save(out)
`;
for (const s of SHOTS) {
  const rows = s.sizes.map((size) => ["light", "dark"].map((t) => made.find((m) => m.shot === s.name && m.size === size && m.theme === t).file));
  const out = join(OUT, `sheet-menu-${TAG}-${s.name}.png`);
  const r = spawnSync(PY, ["-c", py, JSON.stringify(rows), out], { encoding: "utf8" });
  if (r.status) console.error(r.stderr);
  else console.log(out);
}
