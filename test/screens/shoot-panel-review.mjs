// 复盘并进右边「本局」那张笺（下完一局、播完动画后，笺展开并切到复盘页）的静帧：真页面（web/）下完一局，等它自己拉开笺、换到复盘，看笺头的样子。
//   node test/screens/shoot-panel-review.mjs --out <目录> [--theme dark] [--size 1200x900] [--lit <时段>[,<天气>]]（开光影、钉住时段，见 launch.mjs 的 litArg）
//   复盘是压在对话上面的另一张笺，「‹ 对话」回去。
//   每种四格：下完了、笺拉开（对话）· 换到复盘一半 · 复盘页 · 点回对话；拼成 panel-review-<主题>.png。
//   CSS 的过渡跟真时间走、拨不稳：「一半」那一格是把两页直接摆在一半的位置上截的。
// 要 Playwright（NODE_PATH）、Python + Pillow。截图不进 git，放仓库外。
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { existsSync, readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { launchBrowser, litArg, pinLight } from "./launch.mjs";
import { tmpdir } from "node:os";

const { chromium } = createRequire(import.meta.url)("playwright");
const here = dirname(fileURLToPath(import.meta.url));
const web = join(here, "..", "..", "web");
const args = process.argv.slice(2);
const opt = (k) => {
  const i = args.indexOf(`--${k}`);
  return i < 0 ? null : args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : true;
};
const OUT = resolve(typeof opt("out") === "string" ? opt("out") : join(tmpdir(), "qiping-panel-review"));
const THEME = opt("theme") === "dark" ? "dark" : "light";
const STYLES = ["b"];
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
await new Promise((r) => server.listen(18744, "127.0.0.1", r));
const base = `http://127.0.0.1:18744/?theme=${THEME}`;

const C15 = "ABCDEFGHIJKLMNO";
const at15 = (n) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
const GOMOKU = ["H8", "H9", "I7", "G9", "G7", "I9", "J6", "F9", "K5", "G10", "I10", "F11"].map(at15);
const her = (id, text, turn) => ({ type: "her", id, kind: "moment", text, via: "model", done: true, turn });
const SAYS = [her("c", "开局还算稳，你这手挂得早了点。", 2), her("d", "先手在我这儿，我往中间压一压，看你怎么应。", 5), her("b", "这一手有点意思。", 8)];
const PREFS = { collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal" };

/** 把页面上正在跑的 CSS 过渡停住、拨到 ms（0 起算）。 */
const finishAnims = (page) => page.evaluate(() => document.getAnimations().forEach((a) => a.finish?.()));

const LIT = litArg();
const browser = LIT ? (await launchBrowser(chromium, { lit: true })).browser : await chromium.launch();
const shots = [];
for (const style of STYLES) {
  const page = await browser.newPage({ viewport: { width: VW, height: VH } });
  await pinLight(page, LIT);
  await page.clock.install({ time: new Date("2026-11-17T11:59:00+08:00") });
  await page.clock.pauseAt(new Date("2026-11-17T12:00:00+08:00"));
  await page.goto(base);
  await page.waitForFunction(() => !!window.__deliver);
  await page.evaluate((p) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), PREFS);
  await page.evaluate((m) => (window.__boardGamesSetup(m, { you: "black" }), window.__boardGamesHush()), GOMOKU);
  for (const m of SAYS) await page.evaluate((x) => window.__deliver(x), m);
  await page.evaluate(() => window.__boardGamesEnd({ youResigned: true }));
  // 大字、印播完：笺自己拉开（对话），停一下再换到复盘
  for (let k = 0; k < 120 && !(await page.evaluate(() => document.getElementById("chat").classList.contains("open"))); k++) await page.clock.runFor(100);
  await page.waitForTimeout(450);
  await finishAnims(page);
  const shot = async (name) => {
    const file = join(OUT, `panel-${THEME}-${style}-${name}.png`);
    await page.screenshot({ path: file });
    shots.push({ file, style, name });
  };
  await shot("1talk");
  // 换到复盘：过渡一半的样子（CSS 过渡跟真时间走、拨不稳，直接把两页摆在一半的位置上截，截完拿掉）
  await page.clock.runFor(600);
  await page.waitForTimeout(500);
  await finishAnims(page);
  await page.evaluate((st) => {
    const g = document.getElementById("p-game");
    const r = document.getElementById("p-review");
    for (const el of [g, r]) el.style.transition = "none";
    if (st === "a") {
      g.style.translate = "calc(-50% - 1rem) 0";
      r.style.translate = "calc(50% + 1rem) 0";
    } else {
      r.style.translate = "calc(50% + 2rem) 0";
      g.style.opacity = "0.6";
    }
  }, style);
  await shot("2half");
  await page.evaluate(() => {
    for (const id of ["p-game", "p-review"]) {
      const el = document.getElementById(id);
      el.style.translate = el.style.opacity = el.style.transition = "";
    }
  });
  await page.clock.runFor(1500);
  await page.waitForTimeout(400);
  await finishAnims(page);
  await shot("3review");
  // 点回对话
  await page.evaluate(() => document.querySelector('#chat-head [data-view="talk"]').click());
  await page.clock.runFor(300);
  await page.waitForTimeout(450);
  await finishAnims(page);
  await shot("4back");
  await page.close();
}
await browser.close();
server.close();

const spec = join(OUT, `panel-review-${THEME}.json`);
writeFileSync(
  spec,
  JSON.stringify({
    shots,
    out: join(OUT, `panel-review-${THEME}.png`),
    names: { a: "甲：笺头「对话 · 复盘」两个字，内容左右滑", b: "乙：复盘是压在对话上面的另一张笺，「‹ 对话」回去" },
    cols: { "1talk": "下完了，笺拉开（对话）", "2half": "换到复盘（一半）", "3review": "复盘页", "4back": "点回对话" },
  }),
);
const py = `
import json,sys
from PIL import Image, ImageDraw, ImageFont
d=json.load(open(sys.argv[1],encoding='utf-8'))
rows={}
for s in d['shots']: rows.setdefault(s['style'],[]).append(s)
sc=0.38
ims=[[Image.open(s['file']).convert('RGB') for s in r] for r in rows.values()]
ims=[[im.resize((int(im.width*sc),int(im.height*sc)), Image.LANCZOS) for im in r] for r in ims]
w,h=ims[0][0].size
pad=14; lab=40; top=36
try: f=ImageFont.truetype('msyh.ttc',24); fs=ImageFont.truetype('msyh.ttc',20)
except Exception: f=fs=ImageFont.load_default()
n=max(len(r) for r in ims)
W=pad+n*(w+pad); H=top+len(ims)*(h+lab+pad)
out=Image.new('RGB',(W,H),(245,242,235)); dr=ImageDraw.Draw(out)
for j,s in enumerate(list(rows.values())[0]): dr.text((pad+j*(w+pad),8),d['cols'][s['name']],fill=(60,50,40),font=fs)
for i,(st,r) in enumerate(rows.items()):
  y=top+i*(h+lab+pad)
  dr.text((pad,y+6),d['names'][st],fill=(140,40,30),font=f)
  for j,im in enumerate(ims[i]): out.paste(im,(pad+j*(w+pad),y+lab))
out.save(d['out']); print(d['out'])
`;
const r = spawnSync(PY, ["-c", py, spec], { encoding: "utf8" });
process.stdout.write(r.stdout || "");
process.stderr.write(r.stderr || "");
