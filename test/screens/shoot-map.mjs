// 游历地图「舆图」的截图：五子棋、象棋、围棋 × 浅色、深色 × 宽（1200 × 780）、窄（380 × 620），
// 另加几张：五子棋刚出发（还在山脚）、走到关主前（关主那格能去）、760 × 520、260 宽。生成 test/screens/map-*.png（不进 git）。
//   node test/screens/shoot-map.mjs [--only <名字前缀>]   （要 Playwright：NODE_PATH 指到装了 playwright 的 node_modules）
// 照 shoot-r4.mjs：本机小服务器 + 假宿主，插件那一半是真的（src/journey.ts 用 esbuild 编一份），这一趟直接摆到某一层的地图上。
// 每张截完打出：看得见的格（读屏念的那句）、格和格有没有压着、地图那一块要不要滚。
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { launchBrowser } from "./launch.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const esbuild = require("esbuild");
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const web = join(root, "web");
const i = process.argv.indexOf("--only");
const only = i > 0 ? process.argv[i + 1] : null;

const tmp = mkdtempSync(join(tmpdir(), "shoot-map-"));
process.on("exit", () => rmSync(tmp, { recursive: true, force: true })); // 出错中途退出也删
// write: false 再自己写（有的机器上 esbuild 自己写临时目录会被拒）
const built = await esbuild.build({ entryPoints: [join(root, "src", "journey.ts")], bundle: true, format: "esm", platform: "node", outfile: join(tmp, "journey.mjs"), logLevel: "silent", write: false });
writeFileSync(join(tmp, "journey.mjs"), built.outputFiles[0].contents);
const J = await import(pathToFileURL(join(tmp, "journey.mjs")).href);
const { nodeById } = await import(pathToFileURL(join(web, "journey", "map.js")).href);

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
const KIT = { gomoku: J.GOMOKU_KIT, xiangqi: J.XIANGQI_KIT, go: J.GO_KIT };
const LEFT = { type: "left", available: true, left: { round: 9, day: 71, dayMax: 100, low: false, ready: true, level: "normal" } };
/** 关主「捉弄」、第 3 层有三格的那一趟（各棋种各找一个种子）。 */
function seedFor(game) {
  for (let s = 1; s < 5000; s++) {
    const d = J.emptyJourney();
    (J.handle(d, { type: "journey-start", serious: 0, game }, { at: 0, stage: STAGE, seed: () => s }), J.handle(d, { type: "journey-pick", id: null, drop: null, game }, { at: 0, stage: STAGE, seed: () => s }));
    const r = d.active;
    if (r.boss.id === "tease" && r.map.layers[2].length === 3 && r.map.layers[3].length >= 2) return s;
  }
  return 7;
}

/** 把这一趟摆到第 layer 层（1 起；0 = 刚出发还没走开局）的地图上，每层走 next 里的第 pick 条。 */
function place(d, game, layer, pick = 0) {
  const run = d.active;
  if (layer === 0) return run;
  const path = [];
  let at = run.map.layers[0][0];
  path.push(at.id);
  for (let l = 1; l < layer; l++) {
    at = nodeById(run.map, at.next[Math.min(pick, at.next.length - 1)]);
    path.push(at.id);
  }
  d.active = { ...run, at: at.id, path, phase: "map", offer: null, level: null, cards: game === "go" ? ["gPeek"] : ["undo"], passed: path.map((id) => ({ node: id, type: nodeById(run.map, id).type, ms: 150_000, attempt: 1 })), playMs: path.length * 150_000 };
  return d.active;
}

const { browser } = await launchBrowser(chromium, { lit: false });

async function shoot(s) {
  const page = await browser.newPage({ viewport: { width: s.w, height: s.h }, deviceScaleFactor: 1 });
  page.on("pageerror", (e) => console.error(s.name, "页面出错：", e.message));
  await page.goto(`${base}?theme=${s.theme}`);
  await page.evaluate(() => document.fonts.ready);
  const d = J.emptyJourney();
  d.stats = { ...d.stats, walked: 2, cleared: 1, seriousMax: 2 };
  const seed = seedFor(s.game);
  (J.handle(d, { type: "journey-start", serious: 0, game: s.game }, { at: 0, stage: STAGE, seed: () => seed }), J.handle(d, { type: "journey-pick", id: null, drop: null, game: s.game }, { at: 0, stage: STAGE, seed: () => seed }));
  place(d, s.game, s.layer, s.pick ?? 0);
  const deliver = (msgs) => page.evaluate((ms) => ms.forEach((m) => window.__deliver(m)), msgs);
  const prefs = { collapsed: false, tab: "primer", mode: "journey", level: "adaptive", adaptOffered: true, adaptSeen: true, game: s.game, talkLevel: "normal", primerSeen: { xiangqi: true, go: true } };
  await deliver([{ type: "prefs", prefs, talkLevel: "normal" }, LEFT]);
  await deliver([{ type: "journey", game: s.game, view: { ...J.journeyView(d, STAGE, KIT[s.game]), last: null } }]);
  await page.evaluate((g) => window.__boardGamesPrimer.journey(g), s.game);
  await deliver([{ type: "her", id: "s1", kind: "opening", text: "走吧，顶上那个是我。小心脚下哦。", via: "model", done: true, turn: 0 }]);
  if (s.keys) {
    await page.focus("#primer-list button.jr-node");
    for (const k of s.keys) await page.keyboard.press(k);
  }
  await page.mouse.move(2, s.h - 2);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(here, `${s.name}.png`) });
  const info = await page.evaluate(() => {
    const box = document.getElementById("primer-list");
    const nodes = [...box.querySelectorAll(".jr-node")];
    const rects = nodes.map((n) => [n, n.getBoundingClientRect()]);
    const hits = [];
    for (let a = 0; a < rects.length; a++)
      for (let b = a + 1; b < rects.length; b++) {
        const [na, ra] = rects[a];
        const [nb, rb] = rects[b];
        if (ra.left < rb.right && rb.left < ra.right && ra.top < rb.bottom && rb.top < ra.bottom) hits.push(`${na.dataset.id}×${nb.dataset.id}`);
      }
    const map = box.querySelector(".jr-map").getBoundingClientRect();
    const out = rects.filter(([, r]) => r.left < map.left - 1 || r.right > map.right + 1).map(([n]) => n.dataset.id);
    return {
      格: nodes.map((n) => n.getAttribute("aria-label")),
      能按: [...box.querySelectorAll("button.jr-node")].map((n) => n.dataset.id),
      压着: hits,
      出边: out,
      图例: box.querySelector(".jr-legend")?.textContent,
      滚: box.scrollHeight > box.clientHeight + 1 ? `要滚（${box.scrollHeight} / ${box.clientHeight}）` : "放得下",
      纸: `${Math.round(map.width)} × ${Math.round(map.height)}`,
    };
  });
  console.log(s.name, JSON.stringify(info));
  await page.close();
}

const LIST = [];
for (const game of ["gomoku", "xiangqi", "go"])
  for (const theme of ["light", "dark"])
    for (const [k, w, h] of [["wide", 1200, 780], ["narrow", 380, 620]]) LIST.push({ name: `map-${game}-${theme}-${k}`, game, theme, w, h, layer: 3 });
LIST.push({ name: "map-gomoku-light-start", game: "gomoku", theme: "light", w: 1200, h: 780, layer: 0 });
LIST.push({ name: "map-gomoku-dark-boss", game: "gomoku", theme: "dark", w: 1200, h: 780, layer: 5, pick: 1 });
LIST.push({ name: "map-gomoku-light-mid", game: "gomoku", theme: "light", w: 760, h: 520, layer: 3 });
LIST.push({ name: "map-gomoku-light-260", game: "gomoku", theme: "light", w: 260, h: 560, layer: 2 });
LIST.push({ name: "map-gomoku-light-keys", game: "gomoku", theme: "light", w: 1200, h: 780, layer: 3, keys: ["ArrowRight"] });
for (const s of LIST) if (!only || s.name.startsWith(only)) await shoot(s);
await browser.close();
server.close();
rmSync(tmp, { recursive: true, force: true });
