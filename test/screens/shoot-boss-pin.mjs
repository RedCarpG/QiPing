// 游历关主名帖上的品（docs/board-games/gufeng-refs.md §2 末尾）的截图，真页面：三种棋各走到关主那一关，停在名帖上（上沿「关主「…」· 通幽」）。
// 浅色宽窗口各一张 test/screens/bosspin-<棋>.png（不进 git）。
//   node test/screens/shoot-boss-pin.mjs [--only gomoku|xiangqi|go]   （要 Playwright：NODE_PATH 指到装了 playwright 的 node_modules）
// 照 shoot-journey-ways.mjs：本机小服务器 + 假宿主，插件那一半是真的（src/journey.ts 用 esbuild 编一份）。光影不开，动效用降低动效（大字不播，印直接在盘角）。
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { launchBrowser } from "./launch.mjs";
import { openSavedPage } from "./menu-page.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const esbuild = require("esbuild");
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const web = join(root, "web");
const i = process.argv.indexOf("--only");
const only = i > 0 ? process.argv[i + 1] : null;

const tmp = mkdtempSync(join(tmpdir(), "shoot-bosspin-"));
process.on("exit", () => rmSync(tmp, { recursive: true, force: true })); // 出错中途退出也删
// write: false 再自己写（有的机器上 esbuild 自己写临时目录会被拒）
const built = await esbuild.build({ entryPoints: [join(root, "src", "journey.ts")], bundle: true, format: "esm", platform: "node", outfile: join(tmp, "journey.mjs"), logLevel: "silent", write: false });
writeFileSync(join(tmp, "journey.mjs"), built.outputFiles[0].contents);
const J = await import(pathToFileURL(join(tmp, "journey.mjs")).href);
const { nodeById } = await import(pathToFileURL(join(web, "journey", "map.js")).href);
const { cardsOf } = await import(pathToFileURL(join(web, "journey", "cards.js")).href);
const R = await import(pathToFileURL(join(web, "journey", "run.js")).href);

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

const STAGE = 3;
const LEFT = { type: "left", available: true, left: { round: 9, day: 71, dayMax: 100, low: false, ready: true, level: "normal" } };
const O = { at: 1_700_000_000_000, stage: STAGE, seed: () => 7 };
const KITS = { gomoku: J.GOMOKU_KIT, xiangqi: J.XIANGQI_KIT, go: J.GO_KIT };

/** 走到最后一层前面：除了关主的格都过了，停在地图上。 */
function bossRun(game) {
  const d = J.emptyJourney();
  d.stats = { ...d.stats, walked: 6, cleared: 3, seriousMax: 2 };
  J.handle(d, { type: "journey-start", serious: 0, game }, O);
  J.handle(d, { type: "journey-pick", id: null, drop: null, game }, O);
  const run = d.active;
  const path = [];
  let at = run.map.layers[0][0];
  path.push(at.id);
  for (let l = 1; l < 5; l++) {
    at = nodeById(run.map, at.next[0]);
    path.push(at.id);
  }
  d.active = { ...run, at: at.id, path, phase: "map", offer: null, level: null, cards: [], passed: path.map((id) => ({ node: id, type: nodeById(run.map, id).type, ms: 150_000, attempt: 1 })), playMs: path.length * 150_000 };
  return d;
}

const { browser } = await launchBrowser(chromium, { lit: false });

async function shoot(game) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 780 }, deviceScaleFactor: 1 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  page.on("pageerror", (e) => console.error(game, "页面出错：", e.message));
  await page.goto(`${base}?theme=light`);
  await page.evaluate(() => document.fonts.ready);
  const d = bossRun(game);
  const kit = KITS[game];
  const deliver = (msgs) => page.evaluate((ms) => ms.forEach((m) => window.__deliver(m)), msgs);
  const push = () => deliver([{ type: "journey", game, view: { ...J.journeyView(d, STAGE, kit), last: null } }]);
  const prefs = { lighting: "off", collapsed: false, tab: "primer", mode: "journey", level: "adaptive", adaptOffered: true, adaptSeen: true, game, talkLevel: "normal", primerSeen: {} };
  await deliver([{ type: "prefs", prefs, talkLevel: "normal" }, LEFT]);
  await push();
  await page.evaluate((g) => window.__boardGamesPrimer.journey(g), game);
  const pump = async () => {
    for (let k = 0; k < 20; k++) {
      const sent = await page.evaluate(() => window.__sent.splice(0));
      const js = sent.filter((m) => typeof m.type === "string" && m.type.startsWith("journey-"));
      if (!js.length) break;
      for (const m of js) {
        const msg = J.parseJourneyMsg(m);
        if (msg) J.handle(d, msg, O);
      }
      await push();
      await page.waitForTimeout(80);
    }
  };
  await pump();
  await page.evaluate((id) => window.__boardGamesPrimer.test().choose(id), d.active.map.layers[5][0].id);
  await pump();
  await page.mouse.move(2, 778);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(800);
  await page.screenshot({ path: join(here, `bosspin-${game}.png`) });
  console.log(game, JSON.stringify(await page.evaluate(() => ({ 上沿: document.getElementById("status").textContent, 印: document.getElementById("bossseal")?.textContent }))));
  await page.close();
}

for (const g of ["gomoku", "xiangqi", "go"]) if (!only || only === g) await shoot(g);
await browser.close();
server.close();
rmSync(tmp, { recursive: true, force: true });
