// 游历规则卡第 3 步（docs/board-games/journey-cards-redesign.md §10 第 3 行）给人挑方向的静帧：真页面停在关键时刻，叠一层临时的 DOM 截下来。
// 不是产品代码：web/、src/ 一个字没改；盘边的卡签、朱印、关主带的路数都是这里叠上去的示意。
//   node test/screens/shoot-journey-feel.mjs [--out <目录>] [--only <幕前缀>] [--base]
//   幕：act（一盘下到第 10 手、落石起作用）、made（成路「先机」那一下：头一手下完第一颗）、boss（关主「捉弄」带石阵登场，0.7 秒那一刻）、
//       boss-on（关主那一盘下了几手、她的落石起作用）。
//   卡签三个方向：a 碗边竖签 · b 盘边小印 · c 盘上一行题签；成路的朱印两个：m1 盘中按大印 · m2 只在签上按。
//   每幕每个方向浅色 / 深色 × 1200×780 / 380×620 各一张，再拼一张 <幕>-sheet.png（带标签，要 Python + Pillow）。--base 只截不叠的（看现在的样子）。
//   要 Playwright（NODE_PATH）、esbuild（编 src/journey.ts）。光影关。
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join, normalize, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { launchBrowser } from "./launch.mjs";
import { OVERLAY } from "./journey-feel-draw.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const esbuild = require("esbuild");
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const web = join(root, "web");
const args = process.argv.slice(2);
const opt = (k) => {
  const i = args.indexOf(`--${k}`);
  return i < 0 ? null : args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : true;
};
const OUT = resolve(typeof opt("out") === "string" ? opt("out") : join(here, "journey-feel"));
const ONLY = typeof opt("only") === "string" ? opt("only") : null;
const BASE = !!opt("base");
// --real：不叠示意，截做出来的（验收用）
const REAL = !!opt("real");
mkdirSync(OUT, { recursive: true });

const tmp = mkdtempSync(join(tmpdir(), "shoot-feel-"));
process.on("exit", () => rmSync(tmp, { recursive: true, force: true })); // 出错中途退出也删
const built = await esbuild.build({ entryPoints: [join(root, "src", "journey.ts")], bundle: true, format: "esm", platform: "node", outfile: join(tmp, "journey.mjs"), logLevel: "silent", write: false });
writeFileSync(join(tmp, "journey.mjs"), built.outputFiles[0].contents);
const J = await import(pathToFileURL(join(tmp, "journey.mjs")).href);
const { cardsOf } = await import(pathToFileURL(join(web, "journey", "cards.js")).href);

const FAKE = `
  const q = new URLSearchParams(location.search);
  if (q.get("theme") === "dark") document.documentElement.dataset.theme = "dark";
  window.__sent = [];
  window.cirra = { send: (m) => window.__sent.push(m), onMessage: (fn) => { window.__deliver = fn; }, drag() {}, close() {}, onPause() {}, onResume() {} };
`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".json": "application/json" };
const server = createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/_/window.js") return res.writeHead(200, { "content-type": "text/javascript" }).end(FAKE);
  const file = normalize(join(web, url.pathname === "/" ? "index.html" : url.pathname));
  if (!file.startsWith(web) || !existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(readFileSync(file));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}/`;

const STAGE = 2;
const LEFT = { type: "left", available: true, left: { round: 9, day: 71, dayMax: 100, low: false, ready: true, level: "normal" } };
const SEED = 11;
const O = { at: 0, stage: STAGE, seed: () => SEED };
// 手上：先声成了路（先手、蓄势、双子）+ 石阵两张（落石、投石）
const HAND = ["rocks", "toss", "first", "charge", "double"];

/** 一趟停在一关里。boss：关主那一关（捉弄）。 */
function runFor(boss) {
  const d = J.emptyJourney();
  d.stats = { ...d.stats, walked: 3, cleared: 1, seriousMax: 2 };
  d.unlocked = cardsOf("gomoku").map((c) => c.id).filter((id) => id !== "grudge");
  J.handle(d, { type: "journey-start", serious: 0 }, O);
  J.handle(d, { type: "journey-pick", id: null, drop: null }, O);
  const run = d.active;
  const layers = run.map.layers;
  const node = boss ? layers.at(-1)[0] : layers[1][0];
  const spec = boss
    ? { type: "game", boss: "tease", you: 1, limit: 30, setup: [], engine: { rung: "G7", trap: true }, ...(REAL ? { herWay: "stone" } : {}) }
    : { type: "game", you: 1, limit: 20, setup: [], engine: { rung: "G2" } };
  d.active = {
    ...run,
    at: node.id,
    path: [],
    passed: [],
    playMs: 600_000,
    cards: HAND,
    rations: 2,
    boss: { id: "tease", rules: ["shallow"], extra: [] },
    phase: "level",
    level: { node: node.id, attempt: 1, spec, log: [], puzzle: null, ms: 0, charge: 0 },
  };
  return d;
}

// 一盘里摆的几手（你、她轮着；先机：你头一手两颗）。第 10 手落石。先机：头两颗都是你的、要隔开。
const MOVES = ["H8", "L9", "G9", "I7", "G7", "J6", "K5", "I9", "G8", "J8"];

const SCENES = {
  act: { boss: false, moves: MOVES, label: "一盘里：卡签；第 10 手落石，「落石」那张起作用" },
  hover: { boss: false, moves: MOVES, label: "同一刻，鼠标移到手牌上：整手展开" },
  made: { boss: false, moves: ["H8"], label: "成路「先机」：头一手下完第一颗" },
  boss: { boss: true, moves: [], intro: 700, label: "关主「捉弄」带石阵登场（0.7 秒）" },
  "boss-on": { boss: true, moves: MOVES, label: "关主那一盘：她的落石起作用" },
};
// 她那一句（写死的台词，示意）
const LINES = {
  act: "第十手，落石——D7。",
  hover: "第十手，落石——D7。",
  made: "先机：你头一手连下两颗。",
  boss: "石头落哪，我说了算。",
  "boss-on": "这一块，我挑的。",
};
const ALL_TAGS = { a: "甲 碗边竖签", b: "乙 盘边小印", c: "丙 盘上一行题签", d: "丁 手牌" };
// 只截丁「手牌」；--tags a,b,c 截其余的
const TAGS = REAL ? { real: "做出来的" } : Object.fromEntries((typeof opt("tags") === "string" ? opt("tags").split(",") : ["d"]).map((t) => [t, ALL_TAGS[t]]));
const VIEWS = [
  { k: "light", theme: "light", w: 1200, h: 780 },
  { k: "dark", theme: "dark", w: 1200, h: 780 },
  { k: "narrow", theme: "light", w: 380, h: 620 },
  { k: "narrow-dark", theme: "dark", w: 380, h: 620 },
];

const { browser } = await launchBrowser(chromium, { lit: false });

async function shoot(scene, v, tag, mk) {
  const s = SCENES[scene];
  const page = await browser.newPage({ viewport: { width: v.w, height: v.h }, deviceScaleFactor: 1 });
  page.on("pageerror", (e) => console.error(scene, "页面出错：", e.message));
  await page.clock.install({ time: new Date("2026-11-27T20:00:00") });
  await page.goto(`${base}?theme=${v.theme}`);
  await page.evaluate(() => document.fonts.ready);
  const d = runFor(s.boss);
  const deliver = (msgs) => page.evaluate((ms) => ms.forEach((m) => window.__deliver(m)), msgs);
  const prefs = { lighting: "off", collapsed: false, tab: "primer", mode: "journey", level: "adaptive", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", primerSeen: { xiangqi: true, go: true } };
  await deliver([{ type: "prefs", prefs, talkLevel: "normal" }, LEFT]);
  const push = () => deliver([{ type: "journey", game: "gomoku", view: { ...J.journeyView(d, STAGE, J.GOMOKU_KIT), last: null } }]);
  await push();
  await page.evaluate(() => window.__boardGamesPrimer.journey("gomoku"));
  if (v.w < 600) await page.evaluate(() => window.__boardGamesDrawer?.(false));
  await push();
  const herSay = () => deliver([{ type: "her", id: `f-${scene}`, kind: "moment", text: LINES[scene], via: "model", done: true, turn: s.moves.length }]);
  if (s.intro && !BASE && !REAL) await herSay();
  await page.clock.runFor(s.intro ?? 2500);
  if (s.moves.length) {
    // 做出来的：先摆到前一手、等先机那一下过去，再下最后一手（落石那一下）
    const split = REAL && s.moves.length > 1 ? [s.moves.slice(0, -1), s.moves.slice(-1)] : [s.moves];
    for (const [k, ms] of split.entries()) {
      if (k) await page.clock.runFor(3000);
      await page.evaluate((ms) => window.__boardGamesPrimer.test().setup(ms), ms);
    }
    await page.clock.runFor(300);
  }
  if (!s.intro && !BASE && !REAL) {
    await herSay();
    await page.clock.runFor(1500);
  }
  if (REAL && scene === "hover") await page.evaluate(() => window.__boardGamesPrimer.test().handOpen(true));
  if (REAL) await page.clock.runFor(200);
  const snap = await page.evaluate(() => window.__boardGamesPrimer.snapshot());
  if (process.env.DBG) console.log(JSON.stringify(snap.level), snap.say);
  if (!BASE && !REAL) await page.evaluate(OVERLAY, { scene, tag, mk, narrow: v.w < 600, dark: v.theme === "dark", snap });
  await page.mouse.move(2, v.h - 2);
  await page.evaluate(() => document.fonts.ready);
  const name = `${scene}${tag ? `-${tag}` : ""}${mk ? `-${mk}` : ""}-${v.k}`;
  await page.screenshot({ path: join(OUT, `${name}.png`) });
  if (scene === "act" && v.k === "light" && (!tag || tag === "a")) console.log(name, JSON.stringify(snap?.level?.rocks), snap?.say);
  await page.close();
  return name;
}

const sheets = {};
for (const scene of Object.keys(SCENES)) {
  if (ONLY && !scene.startsWith(ONLY)) continue;
  const rows = BASE ? [[null, null, "现在"]] : REAL ? [["real", null, "做出来的"]] : scene === "made" ? ["m1", "m2"].flatMap((mk) => Object.keys(TAGS).map((t) => [t, mk, `${mk === "m1" ? "A 盘中按大印" : "B 只在签上按"} · ${TAGS[t]}`])) : Object.entries(TAGS).map(([t, l]) => [t, null, l]);
  sheets[scene] = { label: s(scene), rows: [] };
  for (const [tag, mk, l] of rows) {
    const names = [];
    for (const v of VIEWS) names.push(await shoot(scene, v, tag, mk));
    sheets[scene].rows.push({ label: l, names });
  }
}
function s(scene) {
  return SCENES[scene].label;
}
await browser.close();
server.close();
rmSync(tmp, { recursive: true, force: true });

// 拼图：每幕一张，一行一个方向，四列（浅、深、窄浅、窄深）
const spec = JSON.stringify({ out: OUT, base: BASE, real: REAL, sheets });
const py = `
import json, sys
from PIL import Image, ImageDraw, ImageFont
S = json.loads(sys.argv[1])
try:
    F = ImageFont.truetype("C:/Windows/Fonts/msyh.ttc", 22)
except Exception:
    F = ImageFont.load_default()
for scene, sh in S["sheets"].items():
    rows = sh["rows"]
    tiles = [[Image.open(f'{S["out"]}/{n}.png').convert("RGB") for n in r["names"]] for r in rows]
    k = 0.5
    def sz(im): return (int(im.width * k), int(im.height * k))
    rowh = max(sz(t)[1] for r in tiles for t in r) + 40
    W = sum(sz(t)[0] for t in tiles[0]) + 12 * (len(tiles[0]) + 1)
    H = 50 + rowh * len(rows)
    out = Image.new("RGB", (W, H), (245, 241, 232))
    d = ImageDraw.Draw(out)
    d.text((12, 12), sh["label"], fill=(40, 30, 20), font=F)
    y = 50
    for r, ts in zip(rows, tiles):
        d.text((12, y + 4), r["label"], fill=(150, 40, 30), font=F)
        x = 12
        for t in ts:
            out.paste(t.resize(sz(t)), (x, y + 36))
            x += sz(t)[0] + 12
        y += rowh
    out.save(f'{S["out"]}/{scene}{"-base" if S["base"] else ""}{"-real" if S.get("real") else ""}-sheet.png')
    print(scene, "sheet", out.size)
`;
const r = spawnSync("python", ["-c", py, spec], { encoding: "utf8" });
process.stdout.write(r.stdout);
if (r.status) process.stderr.write(r.stderr);
