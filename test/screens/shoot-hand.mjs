// 子一直拿在手上的静帧：真页面（web/），看「下不了」的样子（鼠标不在能下的位置时，棋子不能消失）。
//   node test/screens/shoot-hand.mjs --out <目录> [--game gomoku|go] [--theme dark] [--motion less]
//   三格：能下的点（吸附、呼吸）· 停在有子的点上（光标偏开 0.3 格）· 出了棋盘在桌面上；拼成 hand-<game>.png（deviceScaleFactor 2）。
//   定下来的是抬高、不淡的样子。
// 时间用 Playwright 的假时钟，录两次一样。要 Playwright（NODE_PATH）、Python + Pillow。截图不进 git，放仓库外。
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { existsSync, readFileSync, mkdirSync, writeFileSync } from "node:fs";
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
const OUT = resolve(typeof opt("out") === "string" ? opt("out") : join(tmpdir(), "qiping-hand"));
const STYLES = ["b"];
const MOTION = typeof opt("motion") === "string" ? opt("motion") : null;
const GAME = opt("game") === "go" ? "go" : "gomoku";
const THEME = opt("theme") === "dark" ? "dark" : "light";
const PY = process.platform === "win32" ? "python" : "python3";
mkdirSync(OUT, { recursive: true });
lowerPriority?.();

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
await new Promise((r) => server.listen(18743, "127.0.0.1", r));
const base = `http://127.0.0.1:18743/?theme=${THEME}`;

const C15 = "ABCDEFGHIJKLMNO";
const at15 = (n) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
const GOMOKU = ["H8", "H9", "I7", "G9", "G7", "I9", "J6", "F9"].map(at15);
const GO9 = [20, 24, 56, 60, 40, 41, 49, 50];
const PREFS = { collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: GAME, talkLevel: "normal", ...(MOTION ? { motion: MOTION } : {}) };
// 三格：能下的点、有子的点、桌面上（棋盘右边外面一点）
const SPOTS = GAME === "go" ? [{ cell: 32, name: "能下的点" }, { cell: 40, name: "有子的点" }, { off: true, name: "出了棋盘" }] : [{ cell: at15("J8"), name: "能下的点" }, { cell: at15("I7"), name: "有子的点" }, { off: true, name: "出了棋盘" }];

const browser = await chromium.launch();
const shots = [];
for (const style of STYLES) {
  const page = await browser.newPage({ viewport: { width: 900, height: 640 }, deviceScaleFactor: 2 });
  await page.clock.install({ time: new Date("2026-11-17T11:59:00+08:00") });
  await page.clock.pauseAt(new Date("2026-11-17T12:00:00+08:00"));
  await page.goto(base);
  await page.waitForFunction(() => !!window.__deliver);
  await page.evaluate((p) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), PREFS);
  if (GAME === "go") await page.evaluate((m) => window.__boardGamesSetup(m, { game: "go", size: 9 }), GO9);
  else await page.evaluate((m) => window.__boardGamesSetup(m, { you: "black" }), GOMOKU);
  await page.evaluate(() => window.__boardGamesHush());
  await page.clock.runFor(1500);
  const box = await page.locator("#board").boundingBox();
  const pt = async (i) => {
    const [x, y] = await page.evaluate((c) => window.__boardGamesPointOf(c), i);
    return [box.x + x, box.y + y];
  };
  for (const [k, s] of SPOTS.entries()) {
    // 先停在能下的点上把子拈到手里（第一次从罐里飞来），再挪过去
    await page.mouse.move(...(await pt(SPOTS[0].cell)));
    await page.clock.runFor(800);
    // 有子的点：光标偏开那颗子中心 0.3 格（真用的时候很少正好点在中心）
    const step = (await pt(1))[0] - (await pt(0))[0];
    const to = s.off ? [box.x + box.width + 34, box.y + box.height * 0.62] : (await pt(s.cell)).map((v, j) => v + (k === 1 ? step * (j ? 0.22 : 0.3) : 0));
    await page.mouse.move(...to, { steps: 4 });
    await page.clock.runFor(700);
    const file = join(OUT, `hand-${GAME}-${style}-${k}.png`);
    // 裁那一块：以落点为中心
    await page.screenshot({ path: file, clip: { x: Math.max(0, to[0] - 120), y: Math.max(0, to[1] - 95), width: 240, height: 190 } });
    shots.push({ file, style, label: s.name });
  }
  await page.close();
}
await browser.close();
server.close();

// 拼一张：每种样子一行，三格
const spec = join(OUT, `hand-${GAME}.json`);
writeFileSync(spec, JSON.stringify({ shots, out: join(OUT, `hand-${GAME}.png`), names: { b: `${GAME === "go" ? "围棋" : "五子棋"} · 乙：不淡、抬高（影子拉开）${MOTION ? ` · 动效「${MOTION}」` : ""}` } }));
const py = `
import json,sys
from PIL import Image, ImageDraw, ImageFont
d=json.load(open(sys.argv[1],encoding='utf-8'))
rows={}
for s in d['shots']: rows.setdefault(s['style'],[]).append(s)
ims=[[Image.open(s['file']).convert('RGB') for s in r] for r in rows.values()]
w,h=ims[0][0].size
pad=16; lab=44; top=40
try: f=ImageFont.truetype('msyh.ttc',26); fs=ImageFont.truetype('msyh.ttc',22)
except Exception: f=fs=ImageFont.load_default()
W=pad+len(ims[0])*(w+pad); H=top+len(ims)*(h+lab+pad)
out=Image.new('RGB',(W,H),(245,242,235)); dr=ImageDraw.Draw(out)
for j,s in enumerate(list(rows.values())[0]): dr.text((pad+j*(w+pad),8),s['label'],fill=(60,50,40),font=fs)
for i,(st,r) in enumerate(rows.items()):
  y=top+i*(h+lab+pad)
  dr.text((pad,y+6),d['names'].get(st,st),fill=(140,40,30),font=f)
  for j,im in enumerate(ims[i]): out.paste(im,(pad+j*(w+pad),y+lab))
out.save(d['out']); print(d['out'])
`;
const r = spawnSync(PY, ["-c", py, spec], { encoding: "utf8" });
process.stdout.write(r.stdout || "");
process.stderr.write(r.stderr || "");
