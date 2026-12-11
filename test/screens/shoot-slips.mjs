// 棋盘下沿那一行按钮（刻在盘边上）的静帧：能点 / 不能点 × 光影关 / 开 × 宽窗口 1200×780、手机 390×664 × 浅深色。
//   node test/screens/shoot-slips.mjs --out <目录> [--theme light,dark] [--lit off,on] [--sizes wide,phone]
//   场景：start 刚开局（悔棋、求和还不能点）· play 下了几手（都能点）· hover 同 play、鼠标停在「认负」上 ·
//   review 复盘到最后一手（下一手不能点、再来一局填朱）· xiangqi 象棋开局（--scenes 挑）
//   光影开用软件渲染（?litsoft），和本机显卡画出来的边缘略有不同。
//   出：<场景>-<主题>-<光影>-<宽>.png（整张）、crop-…png（按钮那一行附近），拼图 slips-<光影>.png。要 Playwright、Python + Pillow。截图不进 git。
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { serveWeb } from "./serve.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (k) => {
  const i = args.indexOf(`--${k}`);
  return i < 0 ? null : args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : true;
};
const list = (k, d) => (typeof opt(k) === "string" ? opt(k).split(",") : d);
const OUT = resolve(typeof opt("out") === "string" ? opt("out") : join(tmpdir(), "qiping-slips"));
const THEMES = list("theme", ["light", "dark"]);
const LITS = list("lit", ["off", "on"]);
const SIZES = [
  { name: "wide", w: 1200, h: 780, dpr: 1 },
  { name: "phone", w: 390, h: 664, dpr: 2 },
].filter((s) => list("sizes", ["wide", "phone"]).includes(s.name));
const SCENES = list("scenes", ["start", "play", "hover", "review", "xiangqi"]);
const PY = process.platform === "win32" ? "python" : "python3";
mkdirSync(OUT, { recursive: true });

const FAKE = `
  const q = new URLSearchParams(location.search);
  if (q.get("theme") === "dark") document.documentElement.dataset.theme = "dark";
  window.__sent = [];
  window.cirra = { send: (m) => window.__sent.push(m), onMessage: (fn) => { window.__deliver = fn; }, drag() {}, close() {}, onPause() {}, onResume() {} };
`;
const { server, base } = await serveWeb(FAKE, { web: join(here, "..", "..", "web") });
const C15 = "ABCDEFGHIJKLMNO";
const at15 = (n) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
const GOMOKU = ["H8", "H9", "I7", "G9", "G7", "I9", "J6", "F9", "K5", "G10", "I10", "F11"].map(at15);
const finish = (page) => page.evaluate(() => document.getAnimations().forEach((a) => a.effect?.getComputedTiming().endTime !== Infinity && a.finish()));

const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"] });
const shots = [];
for (const lit of LITS) {
  for (const theme of THEMES) {
    for (const size of SIZES) {
      for (const scene of SCENES) {
        const page = await browser.newPage({ viewport: { width: size.w, height: size.h }, deviceScaleFactor: size.dpr });
        await page.clock.install({ time: new Date("2026-11-17T11:59:00+08:00") });
        await page.clock.pauseAt(new Date("2026-11-17T12:00:00+08:00"));
        await page.goto(`${base}?theme=${theme}${lit === "on" ? "&litsoft" : ""}`);
        await page.waitForFunction(() => !!window.__deliver);
        const game = scene === "xiangqi" ? "xiangqi" : "gomoku";
        const prefs = { lighting: lit === "on" ? "live" : "off", collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game, talkLevel: "normal" };
        await page.evaluate((p) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), prefs);
        if (game === "xiangqi") await page.click("#sheet-go");
        else await page.evaluate((m) => (window.__boardGamesSetup(m, { you: "black" }), window.__boardGamesHush()), scene === "start" ? [] : GOMOKU);
        if (scene === "review") {
          await page.evaluate(() => window.__boardGamesEnd({ youResigned: true }));
          for (let k = 0; k < 120 && !(await page.evaluate(() => document.getElementById("chat").classList.contains("open"))); k++) await page.clock.runFor(100);
          await page.clock.runFor(2200);
        } else await page.clock.runFor(800);
        await page.evaluate(() => document.fonts.ready);
        // 光照层合成、算光要真时间
        await page.waitForTimeout(lit === "on" ? 2500 : 400);
        await finish(page);
        if (scene === "hover") {
          await page.hover("#act2");
          await page.waitForTimeout(400);
        }
        const tag = `${scene}-${theme}-${lit}-${size.name}`;
        const file = join(OUT, `${tag}.png`);
        await page.screenshot({ path: file });
        const r = await page.evaluate(() => {
          const s = document.getElementById("slips").getBoundingClientRect();
          const b = document.getElementById("board").getBoundingClientRect();
          return { x: b.x, y: s.y - 40, w: b.width, h: s.height + 60 };
        });
        shots.push({ file, tag, scene, theme, lit, size: size.name, dpr: size.dpr, r });
        await page.close();
      }
    }
  }
}
await browser.close();
server.close();
const spec = join(OUT, "shots.json");
writeFileSync(spec, JSON.stringify({ shots, out: OUT }));
const py = String.raw`
import json,sys,os
from PIL import Image, ImageDraw, ImageFont
d=json.load(open(sys.argv[1],encoding='utf-8'))
def font(n):
  for f in ['/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc','msyh.ttc']:
    try: return ImageFont.truetype(f,n)
    except Exception: pass
  return ImageFont.load_default()
f=font(18)
SC={'start':'刚开局（悔棋、求和不能点）','play':'下了几手（都能点）','hover':'鼠标停在认负上','review':'复盘到最后（下一手不能点）','xiangqi':'象棋'}
for lit in sorted(set(s['lit'] for s in d['shots'])):
  rows=[]
  for s in d['shots']:
    if s['lit']!=lit: continue
    im=Image.open(s['file']).convert('RGB'); k=s['dpr']; r=s['r']
    c=im.crop((int(r['x']*k),int(r['y']*k),int((r['x']+r['w'])*k),int((r['y']+r['h'])*k)))
    W=760 if s['size']=='wide' else 380
    c=c.resize((W,max(1,int(c.height*W/c.width))),Image.LANCZOS)
    c.save(os.path.join(d['out'],'crop-'+s['tag']+'.png'))
    rows.append((s,c))
  H=sum(c.height+30 for _,c in rows)
  out=Image.new('RGB',(780,H),(245,242,235)); dr=ImageDraw.Draw(out); y=0
  for s,c in rows:
    dr.text((6,y+5),('浅' if s['theme']=='light' else '深')+' · '+('宽窗口' if s['size']=='wide' else '手机')+' · '+SC[s['scene']]+' · 光影'+('开' if lit=='on' else '关'),fill=(120,40,30),font=f)
    out.paste(c,(10,y+28)); y+=c.height+30
  p=os.path.join(d['out'],'slips-%s.png'%lit); out.save(p); print(p)
`;
const res = spawnSync(PY, ["-c", py, spec], { encoding: "utf8" });
process.stdout.write(res.stdout || "");
process.stderr.write(res.stderr || "");
