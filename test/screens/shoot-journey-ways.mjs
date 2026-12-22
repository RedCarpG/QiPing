// 游历「路数」（docs/board-games/journey-cards-redesign.md §3、§11，五子棋）的截图，真页面：三选一（卡面上的路数印、会成路的那一行、
// 侧边栏按路数排）、成了路以后的侧边栏（窄窗口把抽屉拉开截）、一盘开局摆石墙的石头和蓄势的子。浅色宽窗口各一张，三选一另加深色、窄窗口。
// 生成 test/screens/ways-*.png（不进 git）。
//   node test/screens/shoot-journey-ways.mjs [--only <名字前缀>] [--lit <时段>[,<天气>]]   （要 Playwright：NODE_PATH 指到装了 playwright 的 node_modules）
// 照 shoot-journey-rations.mjs：本机小服务器 + 假宿主，插件那一半是真的（src/journey.ts 用 esbuild 编一份）。光影不开。
import { createRequire } from "node:module";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { launchBrowser, litArg, pinLight } from "./launch.mjs";
import { serveWeb } from "./serve.mjs";
import { openSavedPage } from "./menu-page.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const esbuild = require("esbuild");
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const web = join(root, "web");
const i = process.argv.indexOf("--only");
const only = i > 0 ? process.argv[i + 1] : null;

const tmp = mkdtempSync(join(tmpdir(), "shoot-ways-"));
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
const { server, base } = await serveWeb(FAKE, { web });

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
  if (what === "start") return d;
  J.handle(d, { type: "journey-pick", id: null, drop: null }, O);
  const run = d.active;
  const first = run.map.layers[0][0];
  const second = nodeById(run.map, first.next[0]);
  const walked = { at: second.id, path: [first.id, second.id], passed: [first, second].map((n) => ({ node: n.id, type: n.type, ms: 150_000, attempt: 1 })), playMs: 300_000 };
  // 三选一：手上石阵两张、先声一张，拿「投石」就成路
  if (what === "pick") d.active = { ...run, ...walked, cards: ["rocks", "small", "first", "review"], fine: ["rocks"], rations: 2, phase: "pick", offer: { kind: "pick", cards: ["toss", "charge", "herRenju"] } };
  // 成了路：地图页，侧边栏写石墙
  if (what === "made") d.active = { ...run, ...walked, cards: ["rocks", "toss", "small", "charge", "review"], fine: ["rocks"], charge: 1, rations: 2 };
  // 一盘里：开局先摆（蓄势的子 1 颗、石墙的石头 2 块）
  if (what === "place")
    d.active = { ...run, ...walked, cards: ["rocks", "toss", "small", "charge"], rations: 2, phase: "level", level: { node: second.id, attempt: 1, spec: { type: "game", you: 1, limit: 20, setup: [], engine: { rung: "G2" } }, log: [], puzzle: null, ms: 0, charge: 1 } };
  // 棋袋的一盘：手上三颗（盘左边）、袋里还剩几颗
  if (what === "bag" || what === "bagbreak")
    d.active = { ...run, ...walked, cards: ["first", "roomy"], rations: 2, phase: "level", level: { node: second.id, attempt: 1, spec: { type: "game", you: 1, limit: 20, setup: [], engine: { rung: "G2" }, bag: what === "bagbreak" ? Array(20).fill("break") : ["plain", "plain", "plain", "plain", "plain", "plain", "twin", "twin", "twin", "rock", "rock", "rock", "break", "break", "break", "turn", "turn", "grow", "grow", "grow"] }, log: [], puzzle: null, ms: 0 } };
  return d;
}

const LIT = litArg();
const { browser } = await launchBrowser(chromium, { lit: !!LIT });

async function shoot(s) {
  const page = await browser.newPage({ viewport: { width: s.w, height: s.h }, deviceScaleFactor: 1 });
  await pinLight(page, LIT);
  page.on("pageerror", (e) => console.error(s.name, "页面出错：", e.message));
  await page.goto(`${base}?theme=${s.theme}`);
  await page.evaluate(() => document.fonts.ready);
  const d = runFor(s.what);
  const deliver = (msgs) => page.evaluate((ms) => ms.forEach((m) => window.__deliver(m)), msgs);
  const prefs = { ...(LIT ? {} : { lighting: "off" }), collapsed: false, tab: "primer", mode: "journey", level: "adaptive", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", primerSeen: { xiangqi: true, go: true } };
  await deliver([{ type: "prefs", prefs, talkLevel: "normal" }, LEFT]);
  await deliver([{ type: "journey", game: "gomoku", view: { ...J.journeyView(d, STAGE, J.GOMOKU_KIT), last: null } }]);
  await page.evaluate(() => window.__boardGamesPrimer.journey("gomoku"));
  // 侧边栏按路数排的那一块：把抽屉拉开截
  if (s.what === "made" && s.w < 600) await openSavedPage(page);
  if (s.what === "bag") {
    await deliver([{ type: "journey", game: "gomoku", view: { ...J.journeyView(d, STAGE, J.GOMOKU_KIT), last: null } }]);
    await page.waitForTimeout(300);
    if (s.step) {
      // 下两手，再挑手上的第二颗
      await page.focus("#board");
      for (const k of ["Enter", "ArrowRight", "ArrowDown"]) await page.keyboard.press(k);
      await page.waitForTimeout(1500);
      await page.keyboard.press("Enter");
      await page.waitForTimeout(1500);
      await page.keyboard.press("2");
    }
  }
  if (s.what === "bagbreak") {
    // 全是破子的袋子：下一手、等她应，再贴着她那一颗下：停在「点旁边一颗她的子」
    await deliver([{ type: "journey", game: "gomoku", view: { ...J.journeyView(d, STAGE, J.GOMOKU_KIT), last: null } }]);
    await page.waitForTimeout(300);
    await page.focus("#board");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(2500);
    const cells = await page.evaluate(() => window.__boardGamesPrimer.snapshot().level.cells);
    const hers = cells.findIndex((c) => c === 2);
    let at = 113;
    const to = [hers - 15, hers + 15, hers - 1, hers + 1].find((i) => i >= 0 && i < 225 && !cells[i] && Math.abs((i % 15) - (hers % 15)) <= 1);
    for (let k = 0; k < 40 && at !== to; k++) {
      const key = at % 15 < to % 15 ? "ArrowRight" : at % 15 > to % 15 ? "ArrowLeft" : at < to ? "ArrowDown" : "ArrowUp";
      at += { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 15, ArrowUp: -15 }[key];
      await page.keyboard.press(key);
    }
    await page.keyboard.press("Enter");
  }
  if (s.what === "place") {
    // 页面进「游历」时再要了一份：照插件那样再推一次，这一关才摆上；摆上蓄势的子和一块石头，停在「还要摆一块石头」
    await deliver([{ type: "journey", game: "gomoku", view: { ...J.journeyView(d, STAGE, J.GOMOKU_KIT), last: null } }]);
    await page.waitForTimeout(300);
    if (s.step) {
      await page.focus("#board");
      for (const k of ["ArrowUp", "ArrowDown", "Enter", "ArrowRight", "ArrowRight", "ArrowDown", "Enter"]) await page.keyboard.press(k);
    }
  }
  await page.mouse.move(2, s.h - 2);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(here, `${s.name}.png`) });
  const info = await page.evaluate(() => {
    const box = document.getElementById("primer-list");
    return {
      标题: box.querySelector(".pr-title")?.textContent,
      能按: [...box.querySelectorAll("button:not([disabled])[data-k]")].map((b) => b.getAttribute("aria-label") ?? b.textContent),
      滚: box.scrollHeight > box.clientHeight + 1 ? `要滚（${box.scrollHeight} / ${box.clientHeight}）` : "放得下",
      横着溢出: box.scrollWidth > box.clientWidth + 1,
    };
  });
  console.log(s.name, JSON.stringify(info));
  await page.close();
}

const LIST = [];
for (const what of ["pick", "made", "place", "start"]) LIST.push({ name: `ways-${what}`, what, theme: "light", w: 1200, h: 780 });
LIST.push({ name: "ways-place-2", what: "place", step: true, theme: "light", w: 1200, h: 780 });
LIST.push({ name: "ways-bag", what: "bag", theme: "light", w: 1200, h: 780 });
LIST.push({ name: "ways-bag-2", what: "bag", step: true, theme: "light", w: 1200, h: 780 });
LIST.push({ name: "ways-bagbreak", what: "bagbreak", theme: "light", w: 1200, h: 780 });
LIST.push({ name: "ways-bag-dark", what: "bag", step: true, theme: "dark", w: 1200, h: 780 });
LIST.push({ name: "ways-pick-dark", what: "pick", theme: "dark", w: 1200, h: 780 });
for (const s of LIST) if (!only || s.name.startsWith(only)) await shoot(s);
await browser.close();
server.close();
rmSync(tmp, { recursive: true, force: true });
