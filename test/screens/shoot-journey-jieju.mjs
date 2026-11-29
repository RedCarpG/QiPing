// 游历的「解局」（消耗卡）的静帧：真页面停在一道残局里截下来（docs/board-games/journey-cards-redesign.md §14）。
//   node test/screens/shoot-journey-jieju.mjs [--out <目录>] [--only <幕>]
//   幕：hand（鼠标移到手牌上，「解局」那张顶上一枚「用」）、fine（解局磨过一次「精」，用了：盘上标出接下来两步）、
//       top（磨到「化」，用了：整条正解）、tea（茶歇「磨一张」：解局 初 → 精、再磨到化）。
//   浅色 1200×780、深色 1200×780、窄窗口 380×620 各一张。要 Playwright（NODE_PATH）、esbuild（编 src/journey.ts）。光影关。
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join, normalize, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { launchBrowser } from "./launch.mjs";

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
const OUT = resolve(typeof opt("out") === "string" ? opt("out") : join(here, "journey-jieju"));
const ONLY = typeof opt("only") === "string" ? opt("only") : null;
mkdirSync(OUT, { recursive: true });

const tmp = mkdtempSync(join(tmpdir(), "shoot-jieju-"));
process.on("exit", () => rmSync(tmp, { recursive: true, force: true })); // 出错中途退出也删
const built = await esbuild.build({ entryPoints: [join(root, "src", "journey.ts")], bundle: true, format: "esm", platform: "node", logLevel: "silent", write: false });
writeFileSync(join(tmp, "journey.mjs"), built.outputFiles[0].contents);
const J = await import(pathToFileURL(join(tmp, "journey.mjs")).href);
const { cardsOf } = await import(pathToFileURL(join(web, "journey", "cards.js")).href);
const BANK = JSON.parse(readFileSync(join(web, "puzzles", "gomoku-win.json"), "utf8"));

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
const O = { at: 0, stage: STAGE, seed: () => 11 };
// 一道 5 手的题（主线够长，「化」看得出整条）
const P = BANK.find((p) => p.n === 5 && p.level <= 3) ?? BANK.find((p) => p.id === "w001");
const HAND = ["jieju", "first", "charge", "rocks"];

function runFor(scene) {
  const d = J.emptyJourney();
  d.stats = { ...d.stats, walked: 3, cleared: 1 };
  d.unlocked = cardsOf("gomoku").map((c) => c.id).filter((id) => id !== "grudge");
  J.handle(d, { type: "journey-start", serious: 0 }, O);
  J.handle(d, { type: "journey-pick", id: null, drop: null }, O);
  const run = d.active;
  // 第 2 层里一格题（没有就第一格）：上沿写「题」
  const node = run.map.layers.flat().find((n) => n.type === "puzzle") ?? run.map.layers[1][0];
  const fine = scene === "fine" ? ["jieju"] : scene === "top" ? ["jieju", "jieju"] : scene === "tea" ? ["jieju", "first"] : [];
  if (scene === "tea") {
    d.active = { ...run, cards: HAND, fine, rations: 2, phase: "tea", offer: { kind: "tea" }, at: node.id };
    return d;
  }
  // 静帧里上沿写「题」：这一格当成题格
  node.type = "puzzle";
  d.active = {
    ...run,
    at: node.id,
    path: ["0-0", node.id],
    cards: HAND,
    fine,
    rations: 2,
    phase: "level",
    level: { node: node.id, attempt: 1, spec: { type: "puzzle", tier: P.level, you: P.turn === "w" ? 2 : 1, candidates: [P] }, log: [], puzzle: P.id, ms: 0 },
  };
  return d;
}

const SCENES = ["hand", "fine", "top", "tea"].filter((s) => !ONLY || s === ONLY);
const VIEWS = [
  { k: "light", theme: "light", w: 1200, h: 780 },
  { k: "dark", theme: "dark", w: 1200, h: 780 },
  { k: "narrow", theme: "light", w: 380, h: 620 },
];

const { browser } = await launchBrowser(chromium, { lit: false });

async function shoot(scene, v) {
  const page = await browser.newPage({ viewport: { width: v.w, height: v.h }, deviceScaleFactor: 1 });
  page.on("pageerror", (e) => console.error(scene, "页面出错：", e.message));
  await page.clock.install({ time: new Date("2026-11-28T20:00:00") });
  await page.goto(`${base}?theme=${v.theme}`);
  await page.evaluate(() => document.fonts.ready);
  const d = runFor(scene);
  const deliver = (msgs) => page.evaluate((ms) => ms.forEach((m) => window.__deliver(m)), msgs);
  const prefs = { lighting: "off", collapsed: false, tab: "primer", mode: "journey", level: "adaptive", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", primerSeen: { xiangqi: true, go: true } };
  await deliver([{ type: "prefs", prefs, talkLevel: "normal" }]);
  const push = () => deliver([{ type: "journey", game: "gomoku", view: { ...J.journeyView(d, STAGE, J.GOMOKU_KIT), last: null } }]);
  await push();
  await page.evaluate(() => window.__boardGamesPrimer.journey("gomoku"));
  if (v.w < 600) await page.evaluate(() => window.__boardGamesDrawer?.(false));
  await push();
  await page.clock.runFor(300);
  if (scene !== "tea") {
    for (let k = 0; k < 300 && (await page.evaluate(() => window.__boardGamesPrimer.snapshot().level?.state)) !== "ready"; k++) await page.clock.runFor(50);
  }
  if (scene === "hand") {
    // 鼠标移到手牌上：整手展开
    const r = await page.evaluate(() => {
      const b = document.querySelector(".jr-deck:not(.her) .jr-hcard.use")?.getBoundingClientRect();
      return b ? [b.left + b.width / 2, b.top + 8] : null;
    });
    if (r) await page.mouse.move(r[0], r[1]);
    // 假时钟停着时 CSS 的过渡不走：截图前关掉过渡，直接是展开以后的样子
    await page.addStyleTag({ content: ".jr-hcard { transition: none !important; }" });
    await page.clock.runFor(400);
  } else if (scene === "fine" || scene === "top") {
    await page.evaluate(() => window.__boardGamesPrimer.test().reveal());
    // 照插件那样记下、拿掉卡，再推回页面
    const used = page.evaluate(() => window.__sent.filter((m) => m.type === "journey-use").at(-1));
    const m = await used;
    if (m) J.handle(d, { ...m }, O);
    await push();
    await page.clock.runFor(400);
  }
  const file = join(OUT, `jieju-${scene}-${v.k}.png`);
  await page.screenshot({ path: file });
  console.log(file);
  await page.close();
}

for (const s of SCENES) for (const v of VIEWS) await shoot(s, v);
await browser.close();
server.close();
rmSync(tmp, { recursive: true, force: true });
