// 「本局」那张笺改成从桌边抽出来的一张纸的静帧。
//   node test/screens/shoot-panel-paper.mjs --out <目录> [--size 1200x900]
//   样子是毛边宣纸、实纸。浅色、深色各四格：收着（只露纸签）· 抽出一半 · 抽出来（对话）· 复盘（压在上面的第二张纸）；
//   拼成 panel-paper.png（每格只截窗口右半边）。CSS 过渡跟真时间走、拨不稳：「一半」那一格是把纸直接摆在一半的位置上截的。光影关着（同页面测试）。
// 要 Playwright（NODE_PATH）、Python + Pillow。截图不进 git，放仓库外。
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { existsSync, readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";

const { chromium } = createRequire(import.meta.url)("playwright");
const here = dirname(fileURLToPath(import.meta.url));
const web = join(here, "..", "..", "web");
const args = process.argv.slice(2);
const opt = (k) => {
  const i = args.indexOf(`--${k}`);
  return i < 0 ? null : args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : true;
};
const OUT = resolve(typeof opt("out") === "string" ? opt("out") : join(tmpdir(), "qiping-panel-paper"));
const STYLES = ["a"];
const [VW, VH] = (typeof opt("size") === "string" ? opt("size") : "1200x900").split("x").map(Number);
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
const her = (id, text, turn) => ({ type: "her", id, kind: "moment", text, via: "model", done: true, turn });
const SAYS = [her("c", "开局还算稳，你这手挂得早了点。", 2), her("d", "先手在我这儿，我往中间压一压，看你怎么应。", 5), her("b", "这一手有点意思。", 8)];
const PREFS = { lighting: "off", collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal" };
const finishAnims = (page) => page.evaluate(() => document.getAnimations().forEach((a) => a.effect?.getComputedTiming().endTime !== Infinity && a.finish()));
const settle = async (page, ms = 450) => {
  await page.waitForTimeout(ms);
  await finishAnims(page);
};

const browser = await chromium.launch();
const shots = [];
for (const style of STYLES)
  for (const theme of ["light", "dark"]) {
    const page = await browser.newPage({ viewport: { width: VW, height: VH } });
    await page.clock.install({ time: new Date("2026-11-17T11:59:00+08:00") });
    await page.clock.pauseAt(new Date("2026-11-17T12:00:00+08:00"));
    await page.goto(`http://127.0.0.1:${port}/?theme=${theme}`);
    await page.waitForFunction(() => !!window.__deliver);
    await page.evaluate((p) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), PREFS);
    await page.evaluate((m) => (window.__boardGamesSetup(m, { you: "black" }), window.__boardGamesHush()), GOMOKU);
    for (const m of SAYS) await page.evaluate((x) => window.__deliver(x), m);
    await page.clock.runFor(1500);
    await page.evaluate(() => (window.__boardGamesHush(), window.__boardGamesFeel.finish()));
    await settle(page);
    const row = `${style}-${theme}`;
    const shot = async (name) => {
      const file = join(OUT, `paper-${row}-${name}.png`);
      await page.screenshot({ path: file });
      shots.push({ file, row, name });
    };
    await shot("1closed");
    // 抽出一半：把纸直接摆在一半的位置上（过渡关掉），截完拿掉
    await page.addStyleTag({
      content:
        "#chat.half{transition:none!important;translate:48% 0!important}#chat.half .chat-panel{transition:none!important;rotate:.9deg!important;opacity:1!important;visibility:visible!important}#chat.half::before{transition:none!important;opacity:.55!important;translate:3px -2px!important}",
    });
    await page.evaluate(() => document.getElementById("chat").classList.add("open", "half"));
    await shot("2half");
    await page.evaluate(() => document.getElementById("chat").classList.remove("open", "half"));
    await settle(page, 100);
    await page.click("#chat-toggle");
    await page.clock.runFor(500);
    await settle(page);
    await shot("3open");
    await page.evaluate(() => window.__boardGamesEnd({ youResigned: true }));
    for (let k = 0; k < 160 && !(await page.evaluate(() => document.getElementById("chat").classList.contains("rv"))); k++) await page.clock.runFor(100);
    await page.clock.runFor(800);
    await settle(page, 600);
    await shot("4review");
    await page.close();
  }
await browser.close();
server.close();

const spec = join(OUT, "panel-paper.json");
writeFileSync(
  spec,
  JSON.stringify({
    shots,
    out: join(OUT, "panel-paper.png"),
    names: { a: "毛边宣纸" },
    cols: { "1closed": "收着（只露纸签）", "2half": "抽出一半", "3open": "抽出来（对话）", "4review": "复盘（第二张纸）" },
  }),
);
const py = `
import json,sys
from PIL import Image, ImageDraw, ImageFont
d=json.load(open(sys.argv[1],encoding='utf-8'))
rows={}
for s in d['shots']: rows.setdefault(s['row'],[]).append(s)
sc=0.42
ims=[[Image.open(s['file']).convert('RGB') for s in r] for r in rows.values()]
ims=[[im.crop((im.width//2,0,im.width,im.height)) for im in r] for r in ims]
ims=[[im.resize((int(im.width*sc),int(im.height*sc)), Image.LANCZOS) for im in r] for r in ims]
w,h=ims[0][0].size
pad=12; lab=36; top=34
try: f=ImageFont.truetype('msyh.ttc',22); fs=ImageFont.truetype('msyh.ttc',18)
except Exception: f=fs=ImageFont.load_default()
n=max(len(r) for r in ims)
W=pad+n*(w+pad); H=top+len(ims)*(h+lab+pad)
out=Image.new('RGB',(W,H),(245,242,235)); dr=ImageDraw.Draw(out)
for j,s in enumerate(list(rows.values())[0]): dr.text((pad+j*(w+pad),8),d['cols'][s['name']],fill=(60,50,40),font=fs)
for i,(row,r) in enumerate(rows.items()):
  y=top+i*(h+lab+pad)
  st,th=row.split('-')
  dr.text((pad,y+6),d['names'][st]+('（深色）' if th=='dark' else '（浅色）'),fill=(140,40,30),font=f)
  for j,im in enumerate(ims[i]): out.paste(im,(pad+j*(w+pad),y+lab))
out.save(d['out']); print(d['out'])
`;
const r = spawnSync(PY, ["-c", py, spec], { encoding: "utf8" });
process.stdout.write(r.stdout || "");
process.stderr.write(r.stderr || "");
