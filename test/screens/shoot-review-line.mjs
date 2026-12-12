// 复盘里一步步摆的那条线（docs/board-games/review-line-design.md 方案 A）的截图：象棋「摆出该走的」、围棋「摆出该下的」、
// 五子棋争一手罚你的那条线，各摆到第几手；宽 1200×780 浅深色、窄 375×667（窄窗口另截一张收起「本局」看盘的）。
// node test/screens/shoot-review-line.mjs --out <目录> [--only 名字,名字] [--step k]（要 Playwright；仓库根目录跑）。
// 做法照 shoot-xq-review.mjs：假宿主、直接喂消息；象棋、围棋的「该下的」等复盘分析真算出来（真时钟，十几秒）。
// 每张截完打出摆到第几手、小笺那一行、盘下那一行的字。图不进 git。
import { createRequire } from "node:module";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { lowerPriority } from "./nice.mjs";
import { openSavedPage } from "./menu-page.mjs";
import { serveWeb } from "./serve.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..", "..");
const arg = (k, d = null) => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1] : d;
};
const out = arg("--out", join(here, "review-line"));
const only = arg("--only");
const stepArg = arg("--step");
mkdirSync(out, { recursive: true });
lowerPriority();

const FAKE = `
  const q = new URLSearchParams(location.search);
  if (q.get("theme") === "dark") document.documentElement.dataset.theme = "dark";
  window.__sent = [];
  window.cirra = { send: (m) => window.__sent.push(m), onMessage: (fn) => { window.__deliver = fn; }, drag() {}, close() {}, onPause() {}, onResume() {} };
`;
const { server, base } = await serveWeb(FAKE, { web: join(repo, "web") });
const LEFT = { type: "left", available: true, left: { round: 4, day: 71, dayMax: 100, low: false, ready: true, level: "normal" } };

// 象棋（同 shoot-xq-review.mjs）：第 15 步车九平八是大错
const iccs = (t) => (t.charCodeAt(0) - 97 + Number(t[1]) * 9) | ((t.charCodeAt(2) - 97 + Number(t[3]) * 9) << 7);
const XG = "h2e2 h9g7 h0g2 i9h9 i0h0 b9c7 c3c4 g6g5 h0h6 g7f5 g2e1 f5g7 b0c2 b7b3 a0b0 b3b0 h6h0 a9b9 g3g4 g5g4 h0h6 g7f5 b2b6 f5h6 e1g2 b9b6 e2e6 c7e6 c2a1 b6b1 e3e4 b1a1 g2e1 a1d1 e1g2 d1d0 e0e1 e6d4 e4e5 d4f3 e1f1 h7f7 e5f5 f3d2".split(" ").map(iccs);
const XS = [1, 1, 1, 3, 2, 25, 2, 13, 4, 14, -14, 3, 1, 11, -81, -81, -98, -98, -98, -98, -98, -99, -99, -99, -99, -99, -99, -99, -99, -99, -99, -99, -99, -99, -99, -99, -99, -99, -100, -100, -100, -100, -100, -100];
const XL = [6, 0, 0, 8, 6, 92, 95, 45, 38, 40, 113, 67, 3, 0, 499, 0, 438, 0, 74, 0, 0, 0, 840, 0, 512, 0, 174, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
const XREC = "20261117-214000-c3d4";
// 第 15 步该走的：车二平三 炮2退4 车三退一 炮8进4 车九进一 车1进1
const XLINE = "h6g6 b3b7 g6g5 h7h3 a0a1 a9a8".split(" ").map(iccs);
const XRECORD = {
  id: XREC,
  meta: { game: "xiangqi", mode: "play", level: "normal", you: "red", result: "her", reason: "mate", turns: XG.length, startedAt: new Date(2026, 10, 17, 21, 40).getTime(), endedAt: new Date(2026, 10, 17, 21, 58).getTime() },
  moves: XG.map((cell, k) => ({ cell, by: k % 2 ? "her" : "you", score: XS[k], diff: XL[k] })),
  talk: [],
};
// 围棋 9 路（同 shoot-go-review.mjs）：第 39 手是大错
const g4 = readFileSync(join(repo, "test/go-g4-game.ts"), "utf8");
const arr = (name) => JSON.parse(new RegExp(`${name}(?::[^=]*)? = (\\[[^\\]]*\\])`).exec(g4)[1]);
const G9 = arr("G9_MOVES");
const S9 = arr("G9_SCORES");
const L9 = arr("G9_LOSSES");
const MARGIN = Number(/G9_MARGIN = (-?[\d.]+)/.exec(g4)[1]);
const GREC = "20261117-214000-a9b9";
const GRECORD = {
  id: GREC,
  meta: { game: "go", size: 9, handicap: 0, komi: 7.5, mode: "play", level: "normal", you: "black", result: MARGIN > 0 ? "you" : "her", margin: MARGIN, dead: [], turns: G9.length, startedAt: new Date(2026, 10, 17, 21, 40).getTime(), endedAt: new Date(2026, 10, 17, 22, 10).getTime() },
  moves: G9.map((cell, k) => ({ cell, by: k % 2 ? "her" : "you", score: S9[k], diff: k % 2 ? null : (L9?.[k] ?? null) })),
  talk: [],
};
// 五子棋（同 test/contest.dom.test.ts）：你执黑，第 7 手 C3 是大错；争一手没翻案，罚你的那条线给定
const C15 = "ABCDEFGHIJKLMNO";
const at15 = (n) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
const GOMOKU = ["H8", "G10", "H9", "H10", "L4", "I10", "C3", "J10"].map(at15);
const PUNISH = ["F10", "E10", "K10", "D10", "L11", "E11"].map(at15);
const MREC = "20261128-210000-ab12";

const base0 = { collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, talkLevel: "normal", afterTalk: true, lighting: "off" };
const KINDS = {
  xq: { prefs: { ...base0, game: "xiangqi", xqSide: "red", sides: { xiangqi: "first" } }, rec: XRECORD, row: { id: XREC, game: "xiangqi", you: "red", result: "her", turns: XG.length }, at: 15, step: 3 },
  go: { prefs: { ...base0, game: "go", goSize: 9 }, rec: GRECORD, row: { id: GREC, game: "go", size: 9, you: "black", result: GRECORD.meta.result, turns: G9.length }, at: 39, step: 3 },
  gm: { prefs: { ...base0, game: "gomoku", sides: { gomoku: "first", go: "first", xiangqi: "first" } }, step: 3 },
};
const SCENES = {
  "gm-wide-light": { k: "gm", w: 1200, h: 780 },
  "go-wide-light": { k: "go", w: 1200, h: 780 },
  "go-wide-dark": { k: "go", w: 1200, h: 780, theme: "dark" },
  "xq-wide-light": { k: "xq", w: 1200, h: 780 },
  "xq-wide-dark": { k: "xq", w: 1200, h: 780, theme: "dark" },
  "xq-narrow-light": { k: "xq", w: 375, h: 667 },
  "go-narrow-dark": { k: "go", w: 375, h: 667, theme: "dark" },
};

const browser = await chromium.launch();
let bad = 0;
for (const [name, s] of Object.entries(SCENES)) {
  if (only && !only.split(",").includes(name)) continue;
  const K = KINDS[s.k];
  const page = await browser.newPage({ viewport: { width: s.w, height: s.h }, deviceScaleFactor: 2 });
  page.on("pageerror", (e) => {
    bad++;
    console.error(name, "页面出错：", e.message);
  });
  await page.goto(`${base}?theme=${s.theme ?? "light"}`);
  await page.evaluate(() => document.fonts.ready);
  const deliver = (msgs) => page.evaluate((ms) => ms.forEach((m) => window.__deliver(m)), msgs);
  await deliver([{ type: "prefs", prefs: K.prefs, talkLevel: "normal" }, LEFT]);
  if (s.k === "gm") {
    await page.evaluate((m) => (window.__boardGamesSetup(m, { you: "black" }), window.__boardGamesHush()), GOMOKU);
    await deliver([{ type: "record-id", id: MREC }]);
    await page.evaluate(() => window.__boardGamesEnd({ youResigned: true }));
    await page.waitForFunction(() => window.__boardGames().review?.points, null, { timeout: 40000 });
    await page.evaluate(() => window.__boardGamesRetrySkip());
    await page.evaluate(() => document.querySelector(`#rv-points .rv-slip > [data-turn="${document.querySelectorAll("#rv-points .cell.tp")[1].dataset.turn}"]`).click());
    await page.evaluate((l) => window.__boardGamesContest(7, { overturned: false, reason: "bad", loss: 70, before: -30, line: l }), PUNISH);
    await deliver([{ type: "review-her", id: MREC, turn: 7, contest: true, done: true, text: "再算一遍也一样：你放过了我的活三。", via: "model" }]);
  } else {
    await deliver([{ type: "records", offset: 0, total: 1, rows: [{ ...K.row, startedAt: K.rec.meta.startedAt, mode: "play", level: "normal", herSaid: 0, youAsked: 0, reviewed: true }] }, { type: "record", record: K.rec }]);
    await page.click("#act1");
    await page.evaluate((k) => window.__boardGamesAt(k), K.at);
    const shown = await page.waitForSelector("#rv-line:not([hidden])", { timeout: 60000 }).then(
      () => true,
      () => false,
    );
    if (!shown) {
      bad++;
      console.error(name, "摆出该下的 没出来");
      await page.close();
      continue;
    }
    // 象棋：该走的直接给一条（车走两步，看前一步的号还在），不随分析算得多深变
    if (s.k === "xq") await page.evaluate((l) => window.__boardGamesLine(l), XLINE);
    await page.click("#rv-line");
  }
  if (s.w < 600) await openSavedPage(page);
  const step = Number(stepArg ?? K.step);
  await page.focus("#board");
  for (let j = 1; j < step; j++) await page.keyboard.press("ArrowRight");
  await page.evaluate(() => document.activeElement?.blur?.());
  await page.mouse.move(2, s.h - 2);
  await page.waitForTimeout(900);
  await page.evaluate(() => {
    for (const a of document.getAnimations()) if (Number.isFinite(a.effect?.getComputedTiming().endTime)) a.finish();
    const p = document.getElementById("p-review");
    if (p) p.scrollTop = 0;
    document.querySelector("#rv-talk .rv-steps")?.scrollIntoView({ block: "nearest" });
  });
  await page.waitForTimeout(200);
  await page.screenshot({ path: join(out, `${name}.png`) });
  // 窄窗口：把「本局」那张纸收起来再截一张，看盘
  if (s.w < 600) {
    await page.evaluate(() => {
      const t = document.getElementById("chat-toggle");
      if (document.getElementById("chat-panel")?.inert === false) t.click();
    });
    await page.waitForTimeout(900);
    await page.screenshot({ path: join(out, `${name}-board.png`) });
  }
  const info = await page.evaluate(() => {
    const r = window.__boardGames().review;
    const row = document.querySelector("#rv-talk .rv-steps");
    return {
      step: `${r.step} / ${r.steps}`,
      row: row ? [...row.children].map((e) => (e.classList.contains("on") ? `【${e.textContent}】` : e.textContent)).join(" ") : null,
      slips: ["act1", "act-step", "act2"].map((id) => document.getElementById(id)).filter((e) => !e.hidden).map((e) => e.textContent),
    };
  });
  console.log(name, JSON.stringify(info));
  if (info.step.startsWith("0")) bad++;
  await page.close();
}
await browser.close();
server.close();
process.exit(bad ? 1 : 0);
