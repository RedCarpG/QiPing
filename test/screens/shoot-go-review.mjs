// 围棋复盘（docs/go.md §3.4，G4）的截图和页面检查：复盘页（折线、转折点、她讲、摆出该下的）、形势图、点手数跳到那一手、换一手试试、
// 导出 SGF、「看那一手」进复盘停在那一手；9 路浅、深、窄窗口，13 路一张。
// node test/screens/shoot-go-review.mjs [--only <名字>]（要 Playwright）。做法照 shoot-xq-review.mjs：假宿主、直接喂消息。
// 每张截完把图上实际的字（上沿、转折点、她讲的、手数亮着的那一手、棋盘上的子）打出来，结束报告里照抄；页面检查不对就退出码 1。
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

// 9 路那一盘和 test/go-g4.test.ts 同一盘（test/go-g4-game.ts）：你执黑，第 39 手 J9 送吃 5 子，第 40 手她 G9 提掉，她胜 9¼ 子
const g4 = readFileSync(join(here, "..", "go-g4-game.ts"), "utf8");
const arr = (name) => JSON.parse(new RegExp(`${name}(?::[^=]*)? = (\\[[^\\]]*\\])`).exec(g4)[1]);
const G9 = arr("G9_MOVES");
const S9 = arr("G9_SCORES");
const L9 = arr("G9_LOSSES");
const MARGIN = Number(/G9_MARGIN = (-?[\d.]+)/.exec(g4)[1]);
// 13 路一盘（引擎对引擎，你执黑，203 手，你胜 18¾ 子；分是 GameAnalysis 算的）
const G13 = [74,134,138,28,45,94,107,106,36,22,95,108,81,93,119,120,132,118,114,140,152,35,48,49,50,62,76,88,75,89,90,37,63,23,38,25,24,11,9,153,166,51,80,82,96,83,69,67,79,68,66,53,54,55,41,40,42,56,70,84,71,112,97,85,98,99,86,73,72,131,105,92,17,29,0,43,31,167,165,61,60,47,21,34,20,19,33,104,130,123,111,101,103,125,124,150,137,2,16,15,46,64,136,115,116,128,154,139,113,149,151,57,148,135,162,161,163,141,168,142,77,102,100,126,87,8,7,6,160,146,145,159,158,18,30,4,3,5,32,6,38,51,64,38,144,156,167,155,129,78,65,91,59,58,127,139,126,140,141,128,115,102,153,140,82,83,84,110,122,109,139,125,112,143,157,143,156,52,26,13,14,27,13,1,4,5,18,39,19,6,5,44,41,42,89,101,88,101,102,54,13,-1,-1];
const S13 = [-9,-5,-10,-1,-5,-2,-8,-2,-15,0,-7,8,2,-5,-9,-8,-12,-4,-6,-5,-7,-6,-14,-6,-16,-6,-14,-10,-5,9,-13,-17,-14,-13,-22,-13,-33,-31,-53,-41,-56,-37,-41,-39,-52,-35,-42,-32,-23,-22,-43,-30,-49,-30,-36,-30,-31,-28,-33,-32,-59,-20,-30,-26,-71,-3,-3,20,0,27,2,17,9,4,-47,-37,-37,-35,-46,-39,-41,-31,-45,-32,-42,-26,-43,-19,-36,-41,-48,-31,-55,-33,-44,-32,-41,-27,-48,-15,-67,-13,-43,-17,-51,-14,-13,-24,-52,-13,-25,-7,-4,15,11,25,-8,35,28,64,47,73,74,83,86,88,84,89,88,93,86,90,76,89,86,93,88,95,92,96,91,96,92,96,92,96,95,96,95,97,96,98,97,100,96,100,97,100,96,100,96,100,97,97,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100];
const REC9 = "20261117-214000-a9b9";
const REC13 = "20261117-201500-c13d";
const rec = (id, size, moves, scores, losses, margin, start) => ({
  id,
  meta: { game: "go", size, handicap: 0, komi: 7.5, mode: "play", level: "normal", you: "black", result: margin > 0 ? "you" : "her", margin, dead: [], turns: moves.length, startedAt: start, endedAt: start + 30 * 60_000 },
  moves: moves.map((cell, k) => ({ cell, by: k % 2 ? "her" : "you", score: scores[k], diff: k % 2 ? null : (losses?.[k] ?? null) })),
  talk: [],
});
const RECORD9 = rec(REC9, 9, G9, S9, L9, MARGIN, new Date(2026, 10, 17, 21, 40).getTime());
const RECORD13 = rec(REC13, 13, G13, S13, null, 37.5, new Date(2026, 10, 17, 20, 15).getTime());
const PREFS = { collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "go", goSize: 9, talkLevel: "normal", afterTalk: true };
const LEFT = { type: "left", available: true, left: { round: 4, day: 71, dayMax: 100, low: false, ready: true, level: "normal" } };
const said = (id, turn, text) => ({ type: "review-her", id, turn, done: true, text, via: "model" });
const SUM = said(REC9, 0, "前面一直是你好，输就输在第 39 手：J9 一下，五颗子只剩一口气，被我 G9 一口吃掉了。");
const AT39 = said(REC9, 39, "J9 下去，这五颗就只剩一口气了，我 G9 一提就完。该先在 J7 补一手，稳稳的。");
const SUM13 = said(REC13, 0, "这盘你下得稳，中盘几次吃子都没给我机会，最后赢得不少。");

const SCENES = {
  // 复盘页：停在第 39 手（大错），她讲了，摆出该下的（H9……）
  "review-light": { w: 760, h: 520, at: 39, says: [SUM, AT39], line: true },
  // 「该下的」三种棋一个画法（半透明的子 + 石青虚线圈 + 右上角小号）
  "v36-should": { w: 1200, h: 780, at: 39, says: [SUM, AT39], line: true },
  "review-dark": { w: 760, h: 520, theme: "dark", at: 39, says: [SUM, AT39], line: true },
  "review-narrow": { w: 380, h: 560, at: 39, says: [SUM, AT39], line: true, drawer: true },
  // 形势图：第 30 手（你还领先），点手数跳到第 30 手
  "own-light": { w: 760, h: 520, at: 39, says: [SUM], click: 30, own: true },
  "own-dark": { w: 760, h: 520, theme: "dark", at: 39, says: [SUM], click: 30, own: true },
  // 换一手试试：第 39 手换一手（她接着下，指点）
  "try-light": { w: 760, h: 520, at: 39, says: [SUM, AT39], tryIt: true },
  "try-narrow": { w: 380, h: 560, at: 39, says: [SUM, AT39], tryIt: true },
  // 导出 SGF：对局记录里的按钮
  "export-light": { w: 760, h: 520, export: true },
  "export-dark": { w: 760, h: 520, theme: "dark", export: true },
  "export-narrow": { w: 380, h: 560, export: true, drawer: true },
  // 「看那一手」：这一局刚下完（你认输），她点评第 39 手，点了进复盘停在那一手
  "see-light": { w: 760, h: 520, see: true },
  "see-dark": { w: 760, h: 520, theme: "dark", see: true },
  "see-narrow": { w: 380, h: 560, see: true },
  // 13 路：转折点只标战术上准的，折线只看方向
  "review-13": { w: 760, h: 520, size: 13, at: 75, says: [SUM13] },
  // 让子她提议：她让你 2 子你连赢 3 局，这一局开局她提议分先；上沿一个小按钮
  "hc-light": { w: 760, h: 520, hc: true },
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
  const record = s.size === 13 ? RECORD13 : RECORD9;
  await deliver([{ type: "prefs", prefs: { ...PREFS, goSize: s.size ?? 9 }, talkLevel: "normal" }, LEFT]);
  if (s.hc) {
    // 真开一局（她让你 2 子、白先：她先下一手）
    await deliver([{ type: "prefs", prefs: { ...PREFS, goHandicap: 2, goGiver: "her" }, talkLevel: "normal" }, { type: "start", by: "page", game: "go" }]);
    await page.waitForTimeout(3000);
    await deliver([
      { type: "go-hc-offer", handicap: 0, giver: "her", dir: "less", size: 9 },
      { type: "her", id: "h1", kind: "opening", text: "让你两子都连赢三盘了……下一盘分先下？", via: "line", done: true, turn: 0 },
    ]);
    const chip = await page.evaluate(() => ({ hidden: document.getElementById("hcoffer").hidden, text: document.getElementById("hcoffer").textContent }));
    check(name, !chip.hidden && chip.text === "分先", `上沿应该有「分先」的小按钮，实际 ${JSON.stringify(chip)}`);
  } else if (s.see) {
    // 这一局：下到第 40 手（她刚提了 5 子），你认输；她点评第 39 手、带「看那一手」
    await page.evaluate((mv) => window.__boardGamesSetup(mv, { game: "go", size: 9 }), G9.slice(0, 40));
    await page.waitForTimeout(300);
    // 认输先弹一张小笺
    await page.click("#act2");
    await page.click("#confirm-yes");
    await deliver([
      { type: "record-id", id: REC9 },
      { type: "her", id: "l1", kind: "ending", text: "这就认输啦？", via: "line", done: true, turn: 40 },
      { type: "her", id: "t2", kind: "ending", text: "第 39 手 J9，五颗子一下就只剩一口气……这手你自己看看。", via: "model", done: true, turn: 40, see: { recordId: REC9, turn: 39 } },
    ]);
    if (s.w < 600) await openSavedPage(page);
    await page.click("#feed button.see");
    await page.waitForTimeout(400);
    const st = await page.evaluate(() => window.__boardGames().review);
    check(name, st && st.at === 39 && st.game === "go", `「看那一手」应该进复盘停在第 39 手，实际 ${JSON.stringify(st)}`);
    check(name, st?.points?.includes("39bad") && st?.points?.includes("40take"), `转折点应该有 39 大错、40 提子，实际 ${st?.points}`);
    await page.waitForTimeout(2500);
    await deliver([said(REC9, 0, SUM.text), AT39]);
  } else {
    // 以前的一局：打开记录（「以前的」列表里有这一局）
    await deliver([
      { type: "records", offset: 0, total: 1, rows: [{ id: record.id, game: "go", size: s.size ?? 9, startedAt: record.meta.startedAt, mode: "play", level: "normal", you: "black", result: record.meta.result, turns: record.moves.length, herSaid: 6, youAsked: 1, reviewed: true }] },
      { type: "record", record },
    ]);
    if (s.export) {
      await page.click("#act2");
      await deliver([{ type: "go-exported", id: REC9, files: ["go-9-20261117-2140.sgf"] }]);
      const sent = await page.evaluate(() => window.__sent.filter((m) => m.type === "go-export").map((m) => m.id));
      check(name, sent.includes(REC9), "点「导出棋谱」要叫插件存文件");
      const btn = await page.evaluate(() => [...document.querySelectorAll("#xq-export button")].map((b) => b.textContent));
      check(name, btn.includes("复制 SGF"), `要有「复制 SGF」，实际 ${btn}`);
    } else {
      await page.click("#act1"); // 看复盘
      await page.evaluate((k) => window.__boardGamesAt(k), s.at);
      await page.waitForTimeout(2600); // 正停着的那一手先算
      await deliver(s.says);
      if (s.w < 600) await openSavedPage(page);
      if (s.line) await page.click("#rv-line");
      if (s.click) {
        await page.click(`#rv-moves button[title^="第 ${s.click} 手"]`);
        const st = await page.evaluate(() => window.__boardGames().review);
        check(name, st.at === s.click, `点手数第 ${s.click} 手应该跳过去，实际停在 ${st.at}`);
        const on = await page.evaluate(() => [...document.querySelectorAll("#rv-moves button.on")].map((b) => b.title));
        check(name, on.length === 1 && on[0].startsWith(`第 ${s.click} 手`), `手数亮着的应该只有第 ${s.click} 手，实际 ${on}`);
      }
      if (s.own) {
        await page.click("#rv-own");
        await page.waitForTimeout(2600);
        // 换一手形势图跟着走：再往后一手还开着
        await page.keyboard.press("ArrowRight");
        await page.waitForTimeout(2600);
        const st = await page.evaluate(() => window.__boardGames().goBoard);
        check(name, st.own === "开着", `形势图应该开着、算完了，实际 ${st.own}`);
      }
      if (s.tryIt) {
        await page.click("#rv-try");
        await page.waitForTimeout(2500);
        const st = await page.evaluate(() => window.__boardGames());
        check(name, st.goBranch && st.goBranch.from === 38, `换一手应该从第 39 手（摆好 38 手）接着下，实际 ${JSON.stringify(st.goBranch?.from)}`);
        const start = await page.evaluate(() => window.__sent.filter((m) => m.type === "game-start" && m.game === "go").at(-1));
        check(name, start?.from?.length === 38 && start.mode === "guide", `换一手报给插件的应该是指点、摆好 38 手，实际 ${JSON.stringify(start && { mode: start.mode, n: start.from?.length })}`);
      }
    }
    if (s.drawer) await openSavedPage(page);
  }
  await page.mouse.move(2, s.h - 2);
  await page.waitForTimeout(900);
  await page.evaluate((bottom) => {
    const p = document.getElementById("p-review");
    p.scrollTop = bottom ? p.scrollHeight : 0;
  }, !!s.click);
  await page.screenshot({ path: join(here, `go-review-${name}.png`) });
  const text = await page.evaluate(() => {
    const vis = (sel) => [...document.querySelectorAll(sel)].filter((e) => e.offsetParent !== null);
    const g = window.__boardGames();
    return {
      上沿: vis("#status, #modeline, #hcoffer, #act1, #act2, #act3").map((e) => e.textContent.trim()).filter(Boolean),
      总评: vis("#rv-sum").map((e) => e.textContent.trim()),
      转折点: vis("#rv-points li").map((e) => e.textContent.trim()),
      这一手: vis("#rv-talk > *").map((e) => e.textContent.trim()).filter(Boolean),
      按钮: vis("#rv-show button, #rv-nav button").map((e) => `${e.textContent.trim()}${e.disabled ? "（灰）" : ""}`),
      手数亮着: vis("#rv-moves button.on").map((e) => `${e.title} ${e.textContent}`),
      说明: vis("#rv-note").map((e) => e.textContent.trim()).filter(Boolean),
      导出: vis("#xq-export").map((e) => e.textContent.trim()),
      对局: vis("#feed > *").map((e) => e.textContent.trim()).slice(-2),
      复盘: g.review,
      换一手: g.goBranch && { from: g.goBranch.from, moves: g.goBranch.moves, mode: g.goBranch.mode },
      棋盘: g.goBoard,
    };
  });
  console.log(name, JSON.stringify(text));
  if (s.hc) {
    // 点了才改：她已经先下了一手，这一局照旧，下一局起分先（存进偏好）；按钮收起
    const title = await page.evaluate(() => document.getElementById("hcoffer").title);
    await page.click("#hcoffer");
    const after = await page.evaluate(() => ({
      hc: window.__boardGames().go?.handicap,
      chip: !document.getElementById("hcoffer").hidden,
      saved: window.__sent.filter((m) => m.type === "prefs").at(-1)?.prefs?.goHandicap,
    }));
    check(name, title === "下一局起照这个让子" && after.hc === 2 && after.saved === 0 && !after.chip, `点了以后应该下一局起分先、按钮收起，实际 ${title} ${JSON.stringify(after)}`);
  }
  await page.close();
}
await browser.close();
server.close();
if (bad) {
  console.error(`${bad} 处不对`);
  process.exit(1);
}
