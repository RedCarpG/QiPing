// 游历的首页和茶歇（墨滴里的茶室）的截图，真页面：首页（有上一趟、最近几趟、险途）、茶歇（四枚签、点开「磨一张卡」），浅色、深色、窄窗口。
// 生成 test/screens/paper-*.png（不进 git）。
//   node test/screens/shoot-journey-paper.mjs [--only <名字前缀>]   （要 Playwright：NODE_PATH 指到装了 playwright 的 node_modules）
// 照 shoot-journey-rations.mjs：本机小服务器 + 假宿主，插件那一半是真的（src/journey.ts 用 esbuild 编一份）。光影不开。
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

const tmp = mkdtempSync(join(tmpdir(), "shoot-paper-"));
process.on("exit", () => rmSync(tmp, { recursive: true, force: true })); // 出错中途退出也删
// write: false 再自己写（有的机器上 esbuild 自己写临时目录会被拒）
const built = await esbuild.build({ entryPoints: [join(root, "src", "journey.ts")], bundle: true, format: "esm", platform: "node", outfile: join(tmp, "journey.mjs"), logLevel: "silent", write: false });
writeFileSync(join(tmp, "journey.mjs"), built.outputFiles[0].contents);
const J = await import(pathToFileURL(join(tmp, "journey.mjs")).href);
const { nodeById } = await import(pathToFileURL(join(web, "journey", "map.js")).href);
const { cardsOf } = await import(pathToFileURL(join(web, "journey", "cards.js")).href);
const { teaRoomFor } = await import(pathToFileURL(join(web, "journey", "ui.js")).href);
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

const STAGE = 2;
const LEFT = { type: "left", available: true, left: { round: 9, day: 71, dayMax: 100, low: false, ready: true, level: "normal" } };
const SEED = 11;
const O = { at: 0, stage: STAGE, seed: () => SEED };

/** 一趟：五子棋的卡都解锁了；what 是要截哪一页。 */
function runFor(what) {
  const d = J.emptyJourney();
  d.stats = { ...d.stats, walked: 3, cleared: 1, seriousMax: 2 };
  d.unlocked = cardsOf("gomoku").map((c) => c.id).filter((id) => id !== "grudge");
  J.handle(d, { type: "journey-start", serious: 0 }, O);
  // 刚走完一趟回到首页：view.last 是那一趟（插件那边 createJourneyHost 记的），history 最新的在前
  if (what === "after-clear" || what === "after-fail") {
    const clear = what === "after-clear";
    d.active = null;
    const last = clear
      ? { seed: 1, serious: 1, boss: "", why: "clear", layer: 5, levels: 6, path: ["start", "puzzle", "tea", "game", "elite", "boss"], cards: ["first", "double", "roomy", "toss"], minutes: 23.5, at: 1700, unlocked: ["mirror"] }
      : { seed: 1, serious: 0, boss: "", why: "fail", layer: 3, levels: 3, path: ["start", "game", "stall", "elite"], cards: ["first", "blind"], minutes: 14.2, at: 1600, unlocked: [] };
    d.history = [
      { why: "quit", layer: 1, levels: 1, minutes: 4, boss: "" },
      { why: "clear", layer: 5, levels: 7, minutes: 24, boss: "" },
      last,
    ];
    d.__last = last;
    return d;
  }
  if (what === "home") {
    d.active = null;
    d.history = [
      { why: "clear", layer: 5, levels: 7, minutes: 24, boss: d.history?.[0]?.boss ?? "" },
      { why: "fail", layer: 3, levels: 4, minutes: 13, boss: "" },
      { why: "quit", layer: 1, levels: 1, minutes: 4, boss: "" },
    ];
    d.last = { why: "fail", layer: 3, levels: 4, minutes: 13, cards: ["first"], unlocked: ["double"] };
    return d;
  }
  if (what === "start") return d;
  J.handle(d, { type: "journey-pick", id: null, drop: null }, O);
  const run = d.active;
  const first = run.map.layers[0][0];
  const second = nodeById(run.map, first.next[0]);
  const walked = { at: second.id, path: [first.id, second.id], passed: [first, second].map((n) => ({ node: n.id, type: n.type, ms: 150_000, attempt: 1 })), playMs: 300_000 };
  if (what === "tea" || what === "tea-hone" || what === "tea-b") d.active = { ...run, ...walked, cards: ["first", "double", "roomy", "blind"], rations: 2, phase: "tea", offer: { kind: "tea" } };
  if (what === "tea-fine") d.active = { ...run, ...walked, cards: ["first", "double", "roomy"], fine: ["first", "double"], rations: 3, phase: "tea", offer: { kind: "tea" } };
  if (what === "bet") d.active = { ...run, cards: ["first", "roomy"], fine: ["first"], rations: 2 };
  if (what === "pick4" || what === "failed" || what === "failed-last") {
    d.active = { ...run, cards: ["first"], rations: what === "failed-last" ? 2 : 3 };
    J.handle(d, { type: "journey-choose", node: first.id, wager: true }, O);
    if (what === "pick4") d.active = R.finishLevel(d.active, "win");
    else d.active = R.finishLevel(d.active, "lose");
  }
  // 另一张茶室：换一个种子（茶室按种子和走到的格子挑）
  if (what === "tea-b") {
    const first = teaRoomFor(d.active.seed, d.active.at);
    let seed = d.active.seed + 1;
    while (teaRoomFor(seed, d.active.at) === first) seed++;
    d.active = { ...d.active, seed };
  }
  return d;
}

const { browser } = await launchBrowser(chromium, { lit: false });

async function shoot(s) {
  const page = await browser.newPage({ viewport: { width: s.w, height: s.h }, deviceScaleFactor: 1 });
  page.on("pageerror", (e) => console.error(s.name, "页面出错：", e.message));
  await page.goto(`${base}?theme=${s.theme}`);
  await page.evaluate(() => document.fonts.ready);
  const d = runFor(s.what);
  const deliver = (msgs) => page.evaluate((ms) => ms.forEach((m) => window.__deliver(m)), msgs);
  const prefs = { lighting: "off", collapsed: false, tab: "primer", mode: "journey", level: "adaptive", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", primerSeen: { xiangqi: true, go: true } };
  await deliver([{ type: "prefs", prefs, talkLevel: "normal" }, LEFT]);
  await deliver([{ type: "journey", game: "gomoku", view: { ...J.journeyView(d, STAGE, J.GOMOKU_KIT), last: d.__last ?? null } }]);
  await page.evaluate(() => window.__boardGamesPrimer.journey("gomoku"));
  if (s.what === "tea-hone") await page.click("#primer-list section[aria-label=磨一张卡] button");
  await page.mouse.move(2, s.h - 2);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(4600);
  await page.screenshot({ path: join(here, `${s.name}.png`) });
  const info = await page.evaluate(() => {
    const box = document.getElementById("primer-list");
    return {
      标题: box.querySelector(".pr-title")?.textContent,
      茶室: box.querySelector(".jr-tea-art")?.dataset.room,
      能按: [...box.querySelectorAll("button:not([disabled])[data-k]")].map((b) => b.getAttribute("aria-label") ?? b.textContent),
      滚: box.scrollHeight > box.clientHeight + 1 ? `要滚（${box.scrollHeight} / ${box.clientHeight}）` : "放得下",
      横着溢出: box.scrollWidth > box.clientWidth + 1,
    };
  });
  console.log(s.name, JSON.stringify(info));
  await page.close();
}

const LIST = [];
for (const what of ["home", "after-clear", "after-fail", "failed", "failed-last", "tea", "tea-b", "tea-hone"]) {
  LIST.push({ name: `paper-${what}`, what, theme: "light", w: 1200, h: 780 });
  LIST.push({ name: `paper-${what}-dark`, what, theme: "dark", w: 1200, h: 780 });
  LIST.push({ name: `paper-${what}-narrow`, what, theme: "light", w: 380, h: 620 });
  LIST.push({ name: `paper-${what}-mid`, what, theme: "light", w: 860, h: 640 });
}
for (const s of LIST) if (!only || s.name.startsWith(only)) await shoot(s);
await browser.close();
server.close();
rmSync(tmp, { recursive: true, force: true });
