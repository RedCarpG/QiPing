// 她那一句竖写在棋盘左边（#herline）：围棋复盘停在第 39 手（她讲了这一手，一长句带坐标）、五子棋下着时她一长句（play）、
// 开局一句两个分句「请。慢慢来，不着急。」（open）、只有一个分句的短句「这盘慢慢下。」（one）。
// 改前改后各跑一次（改前在 DEV 的 worktree 里跑，或 --web 指过去），拼对照图看：开头一列大字、后面淡小字、坐标立着、句读竖排。
// 每个窗口一张整窗、一张左边那一块的特写（-crop），1200×780 另有一张放大的（-zoom，四倍像素，看句读）。动效照产品默认（截之前 finish() 所有动画）。
// node test/screens/shoot-herline-review.mjs [输出目录] [--web <web 目录>] [--all]（要 Playwright；仓库根目录跑；找不到浏览器时设环境变量 CHROME）。图不进 git。
//   默认：几样各截宽、中、矮，浅色（宽的再截深色）；--all：每样三个窗口 × 浅深，再加光影开（白天）一张；
//   --only open,one：只截这几样（open、one、play、review）。
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { serveWeb } from "./serve.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..", "..");
const args = process.argv.slice(2);
const wi = args.indexOf("--web");
const webDir = wi >= 0 ? resolve(args.splice(wi, 2)[1]) : join(repo, "web");
const ai = args.indexOf("--all");
const ALL = ai >= 0 && !!args.splice(ai, 1);
const oi = args.indexOf("--only");
const ONLY = oi >= 0 ? args.splice(oi, 2)[1].split(",") : null;
const out = args[0] ?? join(here, "herline-review");
mkdirSync(out, { recursive: true });

const FAKE = `const q = new URLSearchParams(location.search); if (q.get("theme") === "dark") document.documentElement.dataset.theme = "dark";
  window.__sent = []; window.cirra = { send: (m) => window.__sent.push(m), onMessage: (fn) => { window.__deliver = fn; }, drag() {}, close() {}, onPause() {}, onResume() {} };`;
const { server, base } = await serveWeb(FAKE, { web: webDir });
const LEFT = { type: "left", available: true, left: { round: 4, day: 71, dayMax: 100, low: false, ready: true, level: "normal" } };
const P0 = { lighting: "off", collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, talkLevel: "normal", afterTalk: true };

// 围棋 9 路复盘（同 shoot-go-review.mjs：停在第 39 手，她讲了总评和这一手）
const g4 = readFileSync(join(repo, "test/go-g4-game.ts"), "utf8");
const arr = (name) => JSON.parse(new RegExp(`${name}(?::[^=]*)? = (\\[[^\\]]*\\])`).exec(g4)[1]);
const G9 = arr("G9_MOVES"), S9 = arr("G9_SCORES"), L9 = arr("G9_LOSSES");
const MARGIN = Number(/G9_MARGIN = (-?[\d.]+)/.exec(g4)[1]);
const GREC = "20261117-214000-a9b9";
const GRECORD = { id: GREC, meta: { game: "go", size: 9, handicap: 0, komi: 7.5, mode: "play", level: "normal", you: "black", result: MARGIN > 0 ? "you" : "her", margin: MARGIN, dead: [], turns: G9.length, startedAt: 1, endedAt: 2 },
  moves: G9.map((cell, k) => ({ cell, by: k % 2 ? "her" : "you", score: S9[k], diff: k % 2 ? null : (L9?.[k] ?? null) })), talk: [] };
const said = (turn, text) => ({ type: "review-her", id: GREC, turn, done: true, text, via: "model" });
const SUM = said(0, "前面一直是你好，输就输在第 39 手：J9 一下，五颗子只剩一口气，被我 G9 一口吃掉了。");
const AT39 = said(39, "J9 下去，这五颗就只剩一口气了，我 G9 一提就完。该先在 J7 补一手，稳稳的。");
const LONG = "你这一手挂得早了点，先手在我这儿，我往中间压一压，看你怎么应；要是你还守着右下那一块，我就从左边慢慢围过去。";
const OPEN = "请。慢慢来，不着急。";
const ONE = "这盘慢慢下。";
const C15 = "ABCDEFGHJKLMNOP";
const at15 = (n) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
async function open(w, h, theme, dpr = 2, lit = false) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: dpr });
  page.on("pageerror", (e) => console.error("页面出错：", e.message));
  // 光影开：白天上午
  if (lit) await page.clock.setFixedTime(new Date("2026-12-08T10:30:00"));
  await page.goto(`${base}?theme=${theme}`);
  await page.waitForFunction(() => !!window.__deliver);
  await page.evaluate(() => document.fonts.ready);
  return page;
}
const deliver = (page, list) => page.evaluate((l) => l.forEach((m) => window.__deliver(m)), list);
async function review(page, lit) {
  await deliver(page, [{ type: "prefs", prefs: { ...P0, game: "go", goSize: 9, ...(lit ? { lighting: "live" } : {}) }, talkLevel: "normal" }, LEFT]);
  await deliver(page, [{ type: "records", offset: 0, total: 1, rows: [{ id: GREC, game: "go", size: 9, you: "black", result: GRECORD.meta.result, turns: G9.length, startedAt: 1, mode: "play", level: "normal", herSaid: 0, youAsked: 0, reviewed: true }] }, { type: "record", record: GRECORD }]);
  await page.click("#act1");
  await page.evaluate((k) => window.__boardGamesAt(k), 39);
  await page.waitForTimeout(2600);
  await deliver(page, [SUM, AT39]);
  await page.waitForTimeout(2500);
}
async function play(page, lit, text = LONG, moves = ["H8", "H9", "I7", "G9", "G7", "I9"]) {
  await deliver(page, [{ type: "prefs", prefs: { ...P0, game: "gomoku", ...(lit ? { lighting: "live" } : {}) }, talkLevel: "normal" }, LEFT]);
  await page.evaluate((m) => (window.__boardGamesSetup(m, { you: "black" }), window.__boardGamesHush()), moves.map(at15));
  await page.waitForTimeout(1200);
  await deliver(page, [{ type: "her", id: `t${text.length}`, kind: "moment", text, via: "model", done: true, turn: moves.length }]);
  await page.waitForTimeout(2000);
}
const SCENES = {
  review,
  play: (p, lit) => play(p, lit),
  open: (p, lit) => play(p, lit, OPEN, []),
  one: (p, lit) => play(p, lit, ONE, ["H8"]),
};
async function shot(page, name, zoom) {
  await page.evaluate(() => document.getAnimations().forEach((a) => { try { a.finish(); } catch { a.pause(); } }));
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(out, `${name}.png`) });
  // 量一下：她那一句、开头那一列、棋盘、最左那一列各在哪（看压没压棋盘）
  const rects = await page.evaluate(() => {
    const r = (sel) => {
      const e = document.querySelector(sel);
      if (!e || !e.getClientRects().length) return null;
      const b = e.getBoundingClientRect();
      return [Math.round(b.left), Math.round(b.top), Math.round(b.right), Math.round(b.bottom)];
    };
    const say = document.getElementById("herline-say");
    // 她那只罐 / 盒（#wrap 里的坐标换成窗口坐标）
    const wr = document.getElementById("wrap").getBoundingClientRect();
    const hp = (window.__boardGamesProps?.() ?? []).find((p) => p.who === "her" || p.color === 2);
    const bowl = hp ? [hp.x0, hp.y0, hp.x1, hp.y1].map((v, i) => Math.round(v + (i % 2 ? wr.top : wr.left))) : null;
    return { bowl, herline: r("#herline"), head: r(".herline-head"), tail: r(".herline-tail"), board: r("#board"), kinds: r("#kinds"), modes: r("#modes"), cls: say.className, title: say.title };
  });
  writeFileSync(join(out, `${name}.json`), JSON.stringify(rects, null, 1));
  const clip = await page.evaluate(() => {
    const b = document.getElementById("board").getBoundingClientRect();
    return { x: 0, y: 0, width: Math.round(b.left + Math.min(160, b.width * 0.3)), height: innerHeight };
  });
  await page.screenshot({ path: join(out, `${name}-crop.png`), clip });
  if (zoom) {
    const z = await page.evaluate(() => {
      // 只取写了字的那一截（分开写时 #herline-say 定了一整段高）：量每一行字
      const s = document.getElementById("herline-say");
      const range = document.createRange();
      const rects = [];
      const parts = [...s.querySelectorAll(".herline-head, .herline-tail")].filter((e) => !e.hidden);
      for (const part of parts.length ? parts : [s]) {
        range.selectNodeContents(part);
        rects.push(...range.getClientRects());
      }
      const r = document.getElementById("herline").getBoundingClientRect();
      const bottom = Math.max(r.top + 40, ...rects.filter((b) => b.width && b.height).map((b) => b.bottom));
      const x = Math.max(0, r.left - 24), y = Math.max(0, r.top - 24);
      return { x, y, width: r.width + 48, height: Math.min(innerHeight - y, bottom - y + 24) };
    });
    await page.screenshot({ path: join(out, `${name}-zoom.png`), clip: z });
  }
}

const SIZES = [[1200, 780], [900, 640], [844, 390]];
const RUNS = [];
for (const scene of ["open", "one", "play", "review"])
  for (const [w, h] of SIZES)
    for (const theme of ALL ? ["light", "dark"] : w === 1200 ? ["light", "dark"] : ["light"]) RUNS.push([scene, w, h, theme, false]);
// 光影开（白天）：开局那一句
RUNS.push(["open", 1200, 780, "light", true]);
for (const [scene, w, h, theme, lit] of RUNS) {
  if (ONLY && !ONLY.includes(scene)) continue;
  // 1200×780 不开光影的另截一张四倍像素的特写（句读的字形、位置）
  const zoom = w === 1200 && !lit;
  const page = await open(w, h, theme, zoom ? 4 : 2, lit);
  await SCENES[scene](page, lit);
  const name = `${scene}-${w}x${h}-${theme}${lit ? "-lit" : ""}`;
  await shot(page, name, zoom);
  await page.close();
  console.log("✓", name);
}
await browser.close();
server.close();
