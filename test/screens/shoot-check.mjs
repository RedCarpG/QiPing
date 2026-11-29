// 将军时她出将（修「两个将」）：逐帧截将那一块，看修前修后。
//   node test/screens/shoot-check.mjs --out <目录> [--web <另一份 web 目录>] [--old] [--tag -before] [--night] [--swiftshader] [--scale 2]
//   你炮 b4e4 隔卒将军，她出将 e9f9。默认照现在的走法：她 0 毫秒算完、交给 herLands 决定什么时候落（等将军播完）；
//   --old 照修前的时机：350 毫秒（以前最少想的时间）她直接落子（配 --web 修前的 web，比如 git archive origin/DEV web 解出来的）。
//   0–2500 毫秒几帧拼成 check<tag>.png（要 Python + Pillow）。1200 × 780，默认本机显卡、1 倍像素。截图不进 git。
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
const OUT = resolve(typeof opt("out") === "string" ? opt("out") : "check-flow");
const TAG = typeof opt("tag") === "string" ? opt("tag") : "";
const NIGHT = !!opt("night");
const OLD = !!opt("old");
const SOFT = !!opt("swiftshader");
const SCALE = Number(typeof opt("scale") === "string" ? opt("scale") : 1);
mkdirSync(OUT, { recursive: true });

const FAKE = `window.__sent = []; window.cirra = { send: (m) => window.__sent.push(m), onMessage: (fn) => { window.__deliver = fn; }, drag() {}, close() {}, onPause() {}, onResume() {} };`;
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
const PREFS = { collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "xiangqi", talkLevel: "normal" };
const mv = (t) => (t.charCodeAt(0) - 97 + Number(t[1]) * 9) | ((t.charCodeAt(2) - 97 + Number(t[3]) * 9) << 7);
const sq = (t) => t.charCodeAt(0) - 97 + Number(t[1]) * 9;
// 局面从共用场景库拿（web/debug-scenes.js）：「她出将」那一个（她的士先让开，炮一将她就出将）
const SCENE = "xq-check-dodge";
const FRAMES = [0, 200, 400, 600, 900, 1200, 1450, 1700, 2000, 2500];
const HER_AT = 350;

const browser = await chromium.launch(SOFT ? { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] } : { args: ["--enable-gpu", "--use-angle=d3d11", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 1200, height: 780 }, deviceScaleFactor: SCALE });
page.on("pageerror", (e) => console.error(e.message));
const at = NIGHT ? "2026-11-22T21:00:00" : "2026-11-22T12:00:00";
await page.clock.install({ time: new Date(at) });
await page.clock.pauseAt(new Date(new Date(at).getTime() + 1000));
await page.goto(`${base}${SOFT ? "?litsoft" : ""}`);
await page.addStyleTag({ content: "*, *::before, *::after { transition: none !important; }" });
await page.waitForFunction(() => !!window.__deliver);
await page.evaluate((p) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), PREFS);
await page.evaluate(() => document.fonts.ready);
await page.clock.runFor(100);
await page.mouse.move(2, 770);
await page.evaluate((n) => window.__boardGamesScene(n), SCENE);
await page.clock.runFor(100);
await page.evaluate(() => (window.__boardGamesHush(), window.__boardGamesFeel.finish()));
await page.clock.runFor(100);
const box = await (await page.$("#board")).boundingBox();
const [x, y] = await page.evaluate((c) => window.__boardGamesPointOf(c), sq("e8"));
const half = 170;
const clip = { x: box.x + x - half, y: box.y + y - half * 0.75, width: half * 2, height: half * 1.5 };
// 现在的走法：场景那一步（你炮 b4e4 将军）+ 她马上接的出将（think 0，herLands 决定什么时候落）；--old 只走你那一步，她 350 毫秒时直接落
if (OLD) await page.evaluate(([a, b]) => (window.__boardGamesXqTry(a, b), window.__boardGamesHush()), [sq("b4"), sq("e4")]);
else await page.evaluate((n) => window.__boardGamesSceneAct(n), SCENE);
const files = [];
let now = 0;
let herDone = OLD ? false : true;
for (const t of FRAMES) {
  if (!herDone && t >= HER_AT) {
    await page.clock.runFor(HER_AT - now);
    now = HER_AT;
    await page.evaluate((m) => (window.__boardGamesHer(m, null), window.__boardGamesHush()), mv("e9f9"));
    herDone = true;
  }
  if (t > now) await page.clock.runFor(t - now);
  now = t;
  const f = join(OUT, `check${TAG}-${String(t).padStart(4, "0")}.png`);
  await page.screenshot({ path: f, clip });
  files.push(f);
}
const out = join(OUT, `check${TAG}.png`);
const py = spawnSync(process.platform === "win32" ? "python" : "python3", ["-c", `
import sys,json
from PIL import Image, ImageDraw
fs=json.loads(sys.argv[2]); ts=json.loads(sys.argv[3]); ims=[Image.open(f).convert("RGB") for f in fs]
w,h=ims[0].size; n=5; rows=(len(ims)+n-1)//n
s=Image.new("RGB",(w*n,(h+24)*rows),(30,28,26)); d=ImageDraw.Draw(s)
for i,(im,t) in enumerate(zip(ims,ts)):
  X=(i%n)*w; Y=(i//n)*(h+24); s.paste(im,(X,Y+24)); d.text((X+6,Y+5),f"{t} ms",fill=(240,230,210))
s.save(sys.argv[1])`, out, JSON.stringify(files), JSON.stringify(FRAMES)], { encoding: "utf8" });
if (py.status !== 0) console.error(py.stderr);
console.log(out);
await browser.close();
server.close();
