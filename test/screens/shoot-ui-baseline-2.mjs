// DESIGN.md「已知要改的」还没改的三条（可点区域小于 32px、窄窗口要读的字小于 12px、对比度低于 3:1）挑几处出改前改后的静帧：
// 在真页面上贴一段 CSS 当「改后」，产品代码没动。可点区域在图上描框：红虚线 < 32px，石青虚线 ≥ 32px（看不见的点击范围也描出来）。
// node test/screens/shoot-ui-baseline-2.mjs <输出目录>（要 Playwright；仓库根目录跑）。图不进 git。
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { serveWeb } from "./serve.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..", "..");
const out = process.argv[2] ?? join(here, "ui-baseline-2");
const FAKE = `const q = new URLSearchParams(location.search); if (q.get("theme") === "dark") document.documentElement.dataset.theme = "dark";
  window.__sent = []; window.cirra = { send: (m) => window.__sent.push(m), onMessage: (fn) => { window.__deliver = fn; }, drag() {}, close() {}, onPause() {}, onResume() {} };`;
const { server, base } = await serveWeb(FAKE, { web: join(repo, "web") });
const LEFT = { type: "left", available: true, left: { round: 4, day: 71, dayMax: 100, low: false, ready: true, level: "normal" } };
const P0 = { lighting: "off", collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, talkLevel: "normal", afterTalk: true };
// 围棋 9 路复盘（同 shoot-review-line.mjs）
const g4 = readFileSync(join(repo, "test/go-g4-game.ts"), "utf8");
const arr = (name) => JSON.parse(new RegExp(`${name}(?::[^=]*)? = (\\[[^\\]]*\\])`).exec(g4)[1]);
const G9 = arr("G9_MOVES"), S9 = arr("G9_SCORES"), L9 = arr("G9_LOSSES");
const MARGIN = Number(/G9_MARGIN = (-?[\d.]+)/.exec(g4)[1]);
const GREC = "20261117-214000-a9b9";
const GRECORD = { id: GREC, meta: { game: "go", size: 9, handicap: 0, komi: 7.5, mode: "play", level: "normal", you: "black", result: MARGIN > 0 ? "you" : "her", margin: MARGIN, dead: [], turns: G9.length, startedAt: 1, endedAt: 2 },
  moves: G9.map((cell, k) => ({ cell, by: k % 2 ? "her" : "you", score: S9[k], diff: k % 2 ? null : (L9?.[k] ?? null) })), talk: [] };
const C15 = "ABCDEFGHIJKLMNO";
const at15 = (n) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
const GOMOKU = ["H8", "H9", "I7", "G9", "G7", "I9", "J6", "F9"].map(at15);

// 「改后」的样子：只在这里，产品 CSS 没动
const FIX = {
  hit: `
    #ledger .mv { min-height: 32px; min-width: 32px; }
    #ledger button.ch-go, #ledger #rv-only, #ledger button.link { position: relative; }
    #ledger button.ch-go::after, #ledger #rv-only::after, #ledger button.link::after { content: ""; position: absolute; inset: -6px -4px; }
    #ledger button:not([class]):not([hidden]) { min-height: 32px; }
    #ledger .ib { box-sizing: border-box; min-width: 32px; min-height: 32px; }`,
  small: `.slips .cnt { font-size: 12px !important; } .endcard-facts, #colophon, #ledger .contest.retry, #ledger .rv-tag { font-size: 12px !important; }`,
  low: `#rv-note.busy .think { opacity: 1 !important; }
    .menu-items button[aria-current="page"]::before, .menu-items button:focus-visible::before { right: -1.8rem !important; -webkit-mask-image: linear-gradient(90deg, #000 82%, transparent) !important; mask-image: linear-gradient(90deg, #000 82%, transparent) !important; }
    .menu-items button[aria-current="page"] small, .menu-items button:focus-visible small { color: rgb(255 250 242 / 0.94) !important; }`,
};

async function open(w, h, theme) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
  await page.goto(`${base}?theme=${theme}`);
  await page.waitForFunction(() => !!window.__deliver);
  return page;
}
async function review(page) {
  await page.evaluate(([p, l]) => [{ type: "prefs", prefs: p, talkLevel: "normal" }, l].forEach((m) => window.__deliver(m)), [{ ...P0, game: "go", goSize: 9 }, LEFT]);
  await page.evaluate(([r, rc]) => [{ type: "records", offset: 0, total: 1, rows: [{ ...r, startedAt: 1, mode: "play", level: "normal", herSaid: 0, youAsked: 0, reviewed: true }] }, { type: "record", record: rc }].forEach((m) => window.__deliver(m)),
    [{ id: GREC, game: "go", size: 9, you: "black", result: GRECORD.meta.result, turns: G9.length }, GRECORD]);
  await page.click("#act1");
  await page.waitForTimeout(900);
}
async function gomoku(page) {
  await page.evaluate(([p, l]) => [{ type: "prefs", prefs: p, talkLevel: "normal" }, l].forEach((m) => window.__deliver(m)), [{ ...P0, game: "gomoku", sides: { gomoku: "first", go: "first", xiangqi: "first" } }, LEFT]);
  await page.evaluate((m) => (window.__boardGamesSetup(m, { you: "black", game: "gomoku" }), window.__boardGamesHush()), GOMOKU);
  await page.waitForTimeout(500);
}
/** 可点区域描框（按元素自己的框加上 ::after 扩出来的那一圈）。 */
/** 「改后」用 ::after 扩出来的那几样（只有它们按 ::after 算）。 */
const EXPAND = "#ledger button.ch-go, #ledger #rv-only, #ledger button.link";
async function outline(page, scope, expand) {
  await page.evaluate(([scope, expand]) => {
    for (const e of document.querySelectorAll(`${scope} button, ${scope} [role=button]`)) {
      if (!e.getClientRects().length) continue;
      const r = e.getBoundingClientRect();
      const a = getComputedStyle(e, "::after");
      let [t, rr, bb, l] = [0, 0, 0, 0];
      if (expand && e.matches(expand) && a.content !== "none" && a.position === "absolute") [t, rr, bb, l] = ["top", "right", "bottom", "left"].map((k) => -parseFloat(a[k]) || 0);
      const w = r.width + l + rr, h = r.height + t + bb;
      if (w < 4 || h < 4) continue;
      const d = document.createElement("div");
      const ok = Math.min(w, h) >= 31.5;
      Object.assign(d.style, { position: "fixed", zIndex: 99, pointerEvents: "none", left: `${r.left - l}px`, top: `${r.top - t}px`, width: `${w}px`, height: `${h}px`, boxSizing: "border-box", border: `1.5px dashed ${ok ? "#2f8f7a" : "#d0302a"}` });
      document.body.append(d);
    }
  }, [scope, expand]);
}
async function shot(page, name, clip) {
  await page.evaluate(() => document.getAnimations().forEach((a) => { try { a.finish(); } catch { a.pause(); } }));
  await page.screenshot({ path: join(out, `${name}.png`), clip });
}
const browser = await chromium.launch();
const ledgerClip = async (page) => page.evaluate(() => { const r = document.getElementById("ledger").getBoundingClientRect(); return { x: r.left - 4, y: r.top, width: r.width + 4, height: r.height }; });

// 1 可点区域：宽窗口围棋复盘的「本局」纸
for (const fix of [false, true]) {
  const page = await open(1200, 780, "light");
  await review(page);
  if (fix) await page.addStyleTag({ content: FIX.hit });
  await page.waitForTimeout(100);
  await outline(page, "#ledger", fix ? EXPAND : null);
  await shot(page, `1-hit-${fix ? "after" : "before"}`, await ledgerClip(page));
  await page.close();
}
// 2 窄窗口要读的小字：五子棋下着（盘边「悔棋」的次数 10.6px）、认负以后（终局小笺「8 手 · 对弈 · 认真」、落款 11.2px；复盘「再想」10.6px、「她快赢了」10.1px）
for (const fix of [false, true]) {
  const page = await open(380, 620, "light");
  await gomoku(page);
  if (fix) await page.addStyleTag({ content: FIX.small });
  await page.waitForTimeout(200);
  const sl = await page.evaluate(() => { const r = document.getElementById("slips").getBoundingClientRect(); return { x: 0, y: r.top - 40, width: 380, height: r.height + 60 }; });
  await shot(page, `2-small-play-${fix ? "after" : "before"}`, sl);
  await page.evaluate(() => window.__boardGamesEnd({ youResigned: true }));
  await page.waitForTimeout(3000);
  await shot(page, `2-small-end-${fix ? "after" : "before"}`);
  await page.evaluate(() => document.querySelector("#ledger .contest.retry")?.scrollIntoView({ block: "center" }));
  await page.waitForTimeout(300);
  await shot(page, `2-small-list-${fix ? "after" : "before"}`, await ledgerClip(page));
  await page.close();
}
// 3 对比度：复盘「分析中」（浅、深），菜单「设置」那一行朱笔刷上的小字
for (const theme of ["light", "dark"]) for (const fix of [false, true]) {
  const page = await open(1200, 780, theme);
  await review(page);
  if (fix) await page.addStyleTag({ content: FIX.low });
  const c = await page.evaluate(() => { const r = document.getElementById("rv-note").getBoundingClientRect(); return { x: r.left - 60, y: r.top - 70, width: 360, height: 120 }; });
  await shot(page, `3-low-note-${theme}-${fix ? "after" : "before"}`, c);
  await page.close();
}
for (const fix of [false, true]) {
  const page = await open(1200, 780, "light");
  await gomoku(page);
  await page.click("#menubtn");
  await page.waitForTimeout(500);
  // 键盘挑到「设置」（朱笔刷是 :focus-visible 的样子）
  for (let k = 0; k < 12; k++) {
    if (await page.evaluate(() => document.activeElement?.dataset?.go === "settings")) break;
    await page.keyboard.press("ArrowDown");
    await page.waitForTimeout(60);
  }
  if (fix) await page.addStyleTag({ content: FIX.low });
  await page.waitForTimeout(400);
  const c = await page.evaluate(() => { const r = document.querySelector('#menu [data-go="settings"]').getBoundingClientRect(); return { x: Math.max(0, r.left - 20), y: r.top - 50, width: Math.min(560, r.width + 40), height: r.height + 100 }; });
  await shot(page, `3-low-menu-${fix ? "after" : "before"}`, c);
  await page.close();
}
await browser.close();
server.close();
