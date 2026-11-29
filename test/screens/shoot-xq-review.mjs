// 象棋复盘（docs/xiangqi.md §3.4，X3）的截图和页面检查：复盘页（折线、转折点、她讲、摆出该走的）、点记谱跳到那一步、换一手试试、
// 杀法回放、导出棋谱、「看那一手」进复盘停在那一步；浅、深、窄窗口。
// node test/screens/shoot-xq-review.mjs [--only <名字>]（要 Playwright）。做法照 shoot-aftermath.mjs：假宿主、直接喂消息。
// 每张截完把图上实际的字（上沿、转折点、她讲的、记谱亮着的那一步、棋盘上的子）打出来，结束报告里照抄；页面检查不对就退出码 1。
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { lowerPriority } from "./nice.mjs";
import { openSavedPage } from "./menu-page.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const here = dirname(fileURLToPath(import.meta.url));
const web = join(here, "..", "..", "web");
const i = process.argv.indexOf("--only");
const only = i > 0 ? process.argv[i + 1] : null;

const FAKE = `
  const q = new URLSearchParams(location.search);
  if (q.get("theme") === "dark") document.documentElement.dataset.theme = "dark";
  window.__sent = [];
  window.cirra = {
    send: (m) => window.__sent.push(m),
    onMessage: (fn) => { window.__deliver = fn; },
    drag() {}, close() {}, onPause() {}, onResume() {},
  };
`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2" };
const server = createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/_/window.js") return res.writeHead(200, { "content-type": "text/javascript" }).end(FAKE);
  const file = normalize(join(web, url.pathname === "/" ? "index.html" : url.pathname));
  if (!file.startsWith(web) || !existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(readFileSync(file));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}/`;

const iccs = (t) => (t.charCodeAt(0) - 97 + Number(t[1]) * 9) | ((t.charCodeAt(2) - 97 + Number(t[3]) * 9) << 7);
// 和 test/xiangqi-x3.test.ts 同一盘：你执红，第 15 步车九平八送车、第 23、25 步又丢子；她第 40 步起连杀，第 44 步马6进4 双将杀
const GAME = "h2e2 h9g7 h0g2 i9h9 i0h0 b9c7 c3c4 g6g5 h0h6 g7f5 g2e1 f5g7 b0c2 b7b3 a0b0 b3b0 h6h0 a9b9 g3g4 g5g4 h0h6 g7f5 b2b6 f5h6 e1g2 b9b6 e2e6 c7e6 c2a1 b6b1 e3e4 b1a1 g2e1 a1d1 e1g2 d1d0 e0e1 e6d4 e4e5 d4f3 e1f1 h7f7 e5f5 f3d2"
  .split(" ")
  .map(iccs);
const SCORES = [1, 1, 1, 3, 2, 25, 2, 13, 4, 14, -14, 3, 1, 11, -81, -81, -98, -98, -98, -98, -98, -99, -99, -99, -99, -99, -99, -99, -99, -99, -99, -99, -99, -99, -99, -99, -99, -99, -100, -100, -100, -100, -100, -100];
const LOSSES = [6, 0, 0, 8, 6, 92, 95, 45, 38, 40, 113, 67, 3, 0, 499, 0, 438, 0, 74, 0, 0, 0, 840, 0, 512, 0, 174, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
const REC = "20261117-214000-c3d4";
const RECORD = {
  id: REC,
  meta: { game: "xiangqi", mode: "play", level: "normal", you: "red", result: "her", reason: "mate", turns: GAME.length, startedAt: new Date(2026, 10, 17, 21, 40).getTime(), endedAt: new Date(2026, 10, 17, 21, 58).getTime() },
  moves: GAME.map((cell, k) => ({ cell, by: k % 2 ? "her" : "you", score: SCORES[k], diff: LOSSES[k] })),
  talk: [],
};
const PREFS = { collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "xiangqi", xqSide: "red", sides: { xiangqi: "first" }, talkLevel: "normal", afterTalk: true };
const LEFT = { type: "left", available: true, left: { round: 4, day: 71, dayMax: 100, low: false, ready: true, level: "normal" } };
const said = (turn, text) => ({ type: "review-her", id: REC, turn, done: true, text, via: "model" });
const SUM = said(0, "这盘输在第 15 步：车九平八一出来，炮2进3 白吃一个车。后面就没缓过来。");
const AT15 = said(15, "车九平八看着是出车，可八路正对着我的炮——炮2进3 直接吃车。该先车二平三，把车躲开再说。");
const MATE = said(45, "最后这个是双将：马一跳，车和马一起将你，帅躲哪儿都不行。");

const SCENES = {
  // 复盘页：停在第 15 步（大错），她讲了，摆出该走的（车二平三……）
  "review-light": { w: 760, h: 520, at: 15, says: [SUM, AT15], line: true },
  // 「该走的」三种棋一个画法（半透明的子 + 石青虚线圈 + 右上角小号）
  "v36-should": { w: 1200, h: 780, at: 15, says: [SUM, AT15], line: true },
  "v36-should-dark": { w: 1200, h: 780, theme: "dark", at: 15, says: [SUM, AT15], line: true },
  "review-dark": { w: 760, h: 520, theme: "dark", at: 15, says: [SUM, AT15], line: true },
  "review-narrow": { w: 380, h: 560, at: 15, says: [SUM, AT15], line: true, drawer: true },
  // 点记谱第 23 步（炮八进四）：棋盘跳过去，记谱那一格亮着
  "moves-click": { w: 760, h: 520, at: 15, says: [SUM], click: 23 },
  // 杀法回放：最后一步「摆一遍杀法」
  "mate-light": { w: 760, h: 520, at: 44, says: [SUM, MATE], mate: true },
  "mate-dark": { w: 760, h: 520, theme: "dark", at: 44, says: [SUM, MATE], mate: true },
  // 换一手试试：第 15 步换一步（她接着下，指点）
  "try-light": { w: 760, h: 520, at: 15, says: [SUM, AT15], tryIt: true },
  "try-narrow": { w: 380, h: 560, at: 15, says: [SUM, AT15], tryIt: true },
  // 导出棋谱：对局记录里的按钮
  "export-light": { w: 760, h: 520, export: true },
  "export-dark": { w: 760, h: 520, theme: "dark", export: true },
  "export-narrow": { w: 380, h: 560, export: true, drawer: true },
  // 「看那一手」：这一局刚下完（你认输），她点评第 15 步，点了进复盘停在那一步
  "see-light": { w: 760, h: 520, see: true },
  "see-dark": { w: 760, h: 520, theme: "dark", see: true },
  "see-narrow": { w: 380, h: 560, see: true },
};

let bad = 0;
const check = (name, ok, what) => {
  if (!ok) {
    bad++;
    console.error(`✗ ${name}：${what}`);
  }
};

lowerPriority();
const browser = await chromium.launch();
for (const [name, s] of Object.entries(SCENES)) {
  if (only && only !== name) continue;
  const page = await browser.newPage({ viewport: { width: s.w, height: s.h }, deviceScaleFactor: 2 });
  page.on("pageerror", (e) => {
    bad++;
    console.error(name, "页面出错：", e.message);
  });
  await page.goto(`${base}?theme=${s.theme ?? "light"}`);
  await page.evaluate(() => document.fonts.ready);
  const deliver = (msgs) => page.evaluate((ms) => ms.forEach((m) => window.__deliver(m)), msgs);
  await deliver([{ type: "prefs", prefs: PREFS, talkLevel: "normal" }, LEFT]);
  if (s.see) {
    // 这一局：走到第 16 步，你认输；她点评第 15 步、带「看那一手」
    await page.evaluate((mv) => window.__boardGamesSetup(mv, { game: "xiangqi", side: "red" }), GAME.slice(0, 16));
    // 认输先弹一张小笺：点「认输」再点笺上的「认输」
    await page.click("#act2");
    await page.click("#confirm-yes");
    await deliver([
      { type: "record-id", id: REC },
      { type: "her", id: "l1", kind: "ending", text: "这就认输啦？", via: "line", done: true, turn: 16 },
      { type: "her", id: "t2", kind: "ending", text: "第 15 步车九平八，车出来正好给我的炮吃……这步你自己看看。", via: "model", done: true, turn: 16, see: { recordId: REC, turn: 15 } },
    ]);
    if (s.w < 600) await openSavedPage(page);
    await page.click("#feed button.see");
    await page.waitForTimeout(400);
    const st = await page.evaluate(() => window.__boardGames().review);
    check(name, st && st.at === 15 && st.game === "xiangqi", `「看那一手」应该进复盘停在第 15 步，实际 ${JSON.stringify(st)}`);
    // 这一局刚下完：分析还在补算（16 步约 10 秒），等转折点出来
    await page.waitForTimeout(11000);
    await deliver([SUM, AT15]);
  } else {
    // 以前的一局：打开记录（「以前的」列表里有这一局）
    await deliver([
      { type: "records", offset: 0, total: 1, rows: [{ id: REC, game: "xiangqi", startedAt: RECORD.meta.startedAt, mode: "play", level: "normal", you: "red", result: "her", turns: GAME.length, herSaid: 6, youAsked: 1, reviewed: true }] },
      { type: "record", record: RECORD },
    ]);
    if (s.export) {
      await page.click("#act2");
      await deliver([{ type: "xq-exported", id: REC, files: ["xiangqi-20261117-2140.pgn", "xiangqi-20261117-2140.txt"] }]);
      const sent = await page.evaluate(() => window.__sent.filter((m) => m.type === "xq-export").map((m) => m.id));
      check(name, sent.includes(REC), "点「导出棋谱」要叫插件存文件");
    } else {
      await page.click("#act1"); // 看复盘
      await page.evaluate((k) => window.__boardGamesAt(k), s.at);
      await page.waitForTimeout(2600); // 正停着的那一步先算
      await deliver(s.says);
      // 窄窗口：复盘的按钮在抽屉里
      if (s.w < 600) await openSavedPage(page);
      // 「摆出该走的」要等这一步算完才露出来（以前直接点，按钮还藏着时会等到超时）
      if (s.line) {
        await page.waitForSelector("#rv-line:not([hidden])", { timeout: 15000 });
        await page.click("#rv-line");
      }
      if (s.mate) await page.click("#rv-mate");
      if (s.click) {
        await page.click(`#rv-moves button[title="第 ${s.click} 步"]`);
        const st = await page.evaluate(() => window.__boardGames().review);
        check(name, st.at === s.click, `点记谱第 ${s.click} 步应该跳过去，实际停在 ${st.at}`);
        const on = await page.evaluate(() => [...document.querySelectorAll("#rv-moves button.on")].map((b) => b.title));
        check(name, on.length === 1 && on[0] === `第 ${s.click} 步`, `记谱亮着的应该只有第 ${s.click} 步，实际 ${on}`);
      }
      if (s.tryIt) {
        await page.click("#rv-try");
        await page.waitForTimeout(2500);
        const st = await page.evaluate(() => window.__boardGames());
        check(name, st.xqBranch && st.xqBranch.from === 14, `换一手应该从第 15 步（摆好 14 步）接着下，实际 ${JSON.stringify(st.xqBranch)}`);
      }
    }
    if (s.drawer) await openSavedPage(page);
  }
  await page.mouse.move(2, s.h - 2);
  await page.waitForTimeout(900);
  // 侧边栏（复盘页）滚回顶上：总评、折线、转折点在上面；点记谱那张滚到记谱
  await page.evaluate((bottom) => {
    const p = document.getElementById("p-review");
    p.scrollTop = bottom ? p.scrollHeight : 0;
  }, !!s.click);
  await page.screenshot({ path: join(here, `xq-review-${name}.png`) });
  const text = await page.evaluate(() => {
    const vis = (sel) => [...document.querySelectorAll(sel)].filter((e) => e.offsetParent !== null);
    const g = window.__boardGames();
    return {
      上沿: vis("#status, #modeline, #act1, #act2, #act3").map((e) => e.textContent.trim()).filter(Boolean),
      总评: vis("#rv-sum").map((e) => e.textContent.trim()),
      转折点: vis("#rv-points li").map((e) => e.textContent.trim()),
      这一步: vis("#rv-talk > *").map((e) => e.textContent.trim()).filter(Boolean),
      按钮: vis("#rv-show button, #rv-nav button").map((e) => `${e.textContent.trim()}${e.disabled ? "（灰）" : ""}`),
      记谱亮着: vis("#rv-moves button.on").map((e) => `${e.title} ${e.textContent}`),
      导出: vis("#xq-export").map((e) => e.textContent.trim()),
      对局: vis("#feed > *").map((e) => e.textContent.trim()).slice(-2),
      复盘: g.review,
      换一手: g.xqBranch,
      棋盘: g.xqBoard,
    };
  });
  console.log(name, JSON.stringify(text));
  await page.close();
}
await browser.close();
server.close();
if (bad) {
  console.error(`${bad} 处不对`);
  process.exit(1);
}
