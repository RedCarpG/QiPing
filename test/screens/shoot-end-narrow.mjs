// 窄窗口一盘下完：大字和印播完以后左边「对话」、右边「本局」（复盘）怎么出来。每隔一段截一张，看两张纸会不会先后弹出、互相挡。
//   node test/screens/shoot-end-narrow.mjs [--out <目录>] [--size <宽>x<高>（默认 375x667）]
// 要 Playwright（NODE_PATH）。光影关着、动效照产品默认；时间走假时钟。截图不进 git：默认放系统临时目录 qiping-end-narrow/。
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { launchBrowser } from "./launch.mjs";
import { serveWeb } from "./serve.mjs";
import { lowerPriority } from "./nice.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const args = process.argv.slice(2);
const opt = (k) => {
  const i = args.indexOf(`--${k}`);
  return i < 0 ? null : args[i + 1];
};
const OUT = resolve(opt("out") ?? join(tmpdir(), "qiping-end-narrow"));
mkdirSync(OUT, { recursive: true });
const [W, H] = (opt("size") ?? "375x667").split("x").map(Number);

const C15 = "ABCDEFGHIJKLMNO";
const at15 = (n) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
const GOMOKU = ["H8", "H9", "I7", "G9", "G7", "I9", "J6", "F9"].map(at15);
const PREFS = { lighting: "off", collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", sides: { gomoku: "first", go: "first", xiangqi: "first" } };

lowerPriority();
const { server, base } = await serveWeb();
const { browser } = await launchBrowser(chromium);
const page = await browser.newPage({ viewport: { width: W, height: H } });
await page.clock.install({ time: new Date("2026-11-17T12:00:01+08:00") });
await page.clock.pauseAt(new Date("2026-11-17T12:00:01+08:00"));
await page.goto(base);
await page.waitForFunction(() => !!window.__deliver);
await page.evaluate((p) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), PREFS);
await page.clock.runFor(50);
await page.evaluate((m) => (window.__boardGamesSetup(m, { you: "black" }), window.__boardGamesHush()), GOMOKU);
await page.clock.runFor(1200);
await page.evaluate(() => (window.__boardGamesHush(), window.__boardGamesFeel.finish()));
await page.evaluate(() => window.__boardGamesEnd({ youResigned: true }));
// 她终局那一句（进对话记录）
await page.evaluate(() => window.__deliver({ type: "her", id: "end", kind: "end", text: "这盘你认得早了，其实还有得下。", via: "model", done: true, turn: 8 }));
const state = () =>
  page.evaluate(() => ({
    talk: document.getElementById("chat").classList.contains("open"),
    ledger: document.getElementById("ledger").classList.contains("open"),
    rv: document.getElementById("ledger").classList.contains("rv"),
    unseen: document.getElementById("chat").classList.contains("unseen"),
  }));
// 每 100 ms 看一次，两张纸开收一变就截一张（再加最后一张）
const seen = [];
let last = "";
for (let t = 100; t <= 6000; t += 100) {
  await page.clock.runFor(100);
  const s = await state();
  seen.push({ t, ...s });
  const key = JSON.stringify(s);
  if (key === last && t < 6000) continue;
  last = key;
  await page.evaluate(() => document.getAnimations().forEach((a) => a.effect?.getComputedTiming().endTime !== Infinity && a.finish()));
  const file = join(OUT, `end-narrow-${W}x${H}-${String(t).padStart(4, "0")}ms.png`);
  await page.screenshot({ path: file });
  console.log(t, key, file);
}
console.log(seen.some((s) => s.talk && s.ledger) ? "两张一起开着" : "没有一起开着");
await browser.close();
server.close();
