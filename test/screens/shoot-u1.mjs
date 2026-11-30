// 棋签、新局笺、封盘（docs/board-games-ui.md 方案乙，U1、U2）的截图：node test/screens/shoot-u1.mjs [--only <名字前缀>] [--lit <时段>[,<天气>]]（要 Playwright）。
// 默认 1200 × 780、字号默认大（u4-*）；小窗默认 1080 × 720、字跟着窗口变（u3-*）；u2-* 是旧的 900 × 620，u1-* 是旧的 760 × 520，留着对比，不再重截。
// 和 shoot.mjs 一样起一个本机的小服务器放插件的 web/，/_/window.js 是假的宿主；用插件自带的切字字体；deviceScaleFactor 2。
// 三种棋的新局笺（虚化的棋盘做底）、下着棋、深色、窄窗口、正下着点了别的签问「认输，换……」、瘦下来的设置页。
// 每张截完把图上实际的字（签、上沿、笺上的标题和玩法、小笺）打出来，结束报告里照抄。
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { lowerPriority } from "./nice.mjs";
import { launchBrowser, litArg, pinLight } from "./launch.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const here = dirname(fileURLToPath(import.meta.url));
// --web <目录>：拿别处的 web/ 截（比如旧版本的 worktree，截前后对比）；--tag <后缀>：文件名后面加上它
const wi = process.argv.indexOf("--web");
const web = wi > 0 ? process.argv[wi + 1] : join(here, "..", "..", "web");
const ti = process.argv.indexOf("--tag");
const tag = ti > 0 ? process.argv[ti + 1] : "";
const i = process.argv.indexOf("--only");
const only = i > 0 ? process.argv[i + 1] : null;
// --dsf 1：deviceScaleFactor 1（和旧图比字有多大时用）；--out <目录>：截到别处（默认这个文件夹）
const di = process.argv.indexOf("--dsf");
const dsf = di > 0 ? Number(process.argv[di + 1]) : 2;
const oi = process.argv.indexOf("--out");
const outDir = oi > 0 ? process.argv[oi + 1] : here;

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

const C15 = "ABCDEFGHIJKLMNO";
const at = (n) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
const GOMOKU = ["H8", "H9", "I7", "G9", "G7", "I9", "J6", "F9"].map(at);
const PREFS = { collapsed: false, tab: "game", mode: "play", level: "adaptive", adaptOffered: false, adaptSeen: false, game: "gomoku", talkLevel: "normal", goSize: 9, goHandicap: 0 };
const her = (id, text, turn) => ({ type: "her", id, kind: "moment", text, via: "model", done: true, turn });
const W = { w: 760, h: 520 };
const N = { w: 380, h: 560 };
// 9 路围棋的一盘（格子号 = 行 × 9 + 列）
const GO9 = [20, 24, 56, 60, 40, 41, 49, 50, 31];

const W2 = { w: 900, h: 620 };
const XQ = ["h2e2", "h9g7", "h0g2", "i9h9"].map((t) => (t.charCodeAt(0) - 97 + Number(t[1]) * 9) | ((t.charCodeAt(2) - 97 + Number(t[3]) * 9) << 7));
const W3 = { w: 1080, h: 720 };
const SAYS = [her("c", "开局还算稳，你这手挂得早了点。", 2), her("d", "先手在我这儿，我往中间压一压，看你怎么应。", 5), her("b", "这一手有点意思。", 8)];
const W4 = { w: 1200, h: 780 };
const CAN = (ids) => ({ type: "access", access: { debug: false, as: null, stage: 2, real: 2, stageName: "棋友", can: Object.fromEntries(ids.map((id) => [id, true])) } });
const SCENES = {
  // 下完了（终局大字跳到最后），棋盘上浮出「下完了 · 回车 再来一盘」——五子棋、围棋在下沿，象棋在河界
  "u45-end-gomoku": { ...W4, play: GOMOKU, end: { youResigned: true }, newOnly: true },
  "u45-end-go-dark": { ...W4, theme: "dark", goPlay: GO9, prefs: { game: "go" }, end: { herResigned: true }, newOnly: true },
  "u45-end-xiangqi-narrow": { ...N, theme: "dark", xqPlay: XQ, prefs: { game: "xiangqi" }, end: { herResigned: true }, newOnly: true },
  // v36-*，改前的图用 --web <旧版的 web/> --tag -before 截
  // 第 1 条：刚解锁「三局两胜」（快棋早就看过）——细则自动展开一次、那个按钮带小点
  "v36-fresh": { ...W4, prefs: { seenNew: ["blitz"] }, msgs: [CAN(["blitz", "series"])] },
  "v36-fresh-dark": { ...W4, theme: "dark", prefs: { seenNew: ["blitz"] }, msgs: [CAN(["blitz", "series"])] },
  // 第 3 条：窄窗口底下那一条（她说过一句）；点「棋缘」直接拉开到那一页
  "v36-tray": { ...N, goPlay: GO9, prefs: { game: "go" }, says: [her("g", "九路小，开局就得抢要点。", 3)] },
  "v36-tray-bond": { ...N, goPlay: GO9, prefs: { game: "go" }, says: [her("g", "九路小，开局就得抢要点。", 3)], clicks: ['#menubtn', '#menu [data-go="bond"]'], newOnly: true }, // B3 前点底下那一行的「棋缘」，现在走菜单
  // 第 4、5 条：上沿第一格「第 N 步 · 你执红 · 轮到你」，棋盘下沿的键盘提示；宽、窄、深色
  "v36-status-xq": { ...W4, xqPlay: XQ, prefs: { game: "xiangqi", xqHandicap: "knight", xqGiver: "her" }, says: [her("e", "当头炮？那我跳马。", 2)] },
  "v36-status-xq-narrow": { ...N, xqPlay: XQ, prefs: { game: "xiangqi" } },
  "v36-status-go-dark": { ...W4, theme: "dark", goPlay: GO9, prefs: { game: "go" }, says: [her("g", "九路小，开局就得抢要点。", 3)] },
  "v36-status-gomoku-narrow": { ...N, play: GOMOKU, prefs: { blitz: true, series: true }, msgs: [CAN(["blitz", "series"])] },
 // 默认 1200 × 780、字号默认「大」（偏好里不写 textSize，页面迁移成大）
  "u4-new-gomoku": { ...W4, prefs: { series: true }, unlock: ["blitz", "series", "renju"] },
  "u4-new-gomoku-more": { ...W4, prefs: { series: true, sheetMore: true }, unlock: ["blitz", "series", "renju"] },
  "u4-new-go-more": { ...W4, prefs: { game: "go", level: "easy", levels: { go: "easy" }, goSize: 13, goHandicap: 2, sheetMore: true } },
  "u4-new-xiangqi-more": { ...W4, prefs: { game: "xiangqi", xqSide: "red", sides: { xiangqi: "first" }, xqHandicap: "knight", sheetMore: true } },
  "u4-play-go": { ...W4, goPlay: GO9, prefs: { game: "go" }, says: [her("g", "九路小，开局就得抢要点。", 3)] },
  "u4-play-go-dark": { ...W4, theme: "dark", goPlay: GO9, prefs: { game: "go" }, says: [her("g", "九路小，开局就得抢要点。", 3)] },
  "u4-play-gomoku": { ...W4, play: GOMOKU, says: SAYS },
  "u4-play-xiangqi": { ...W4, xqPlay: XQ, prefs: { game: "xiangqi" }, says: [her("e", "当头炮？那我跳马。", 2)] },
  "u4-swap-puzzle": { ...W4, clicks: ['#sheet [data-mode="puzzle"]', "#swap"] },
  "u4-swap-primer-go": { ...W4, prefs: { game: "go" }, clicks: ['#sheet [data-mode="primer"]'] },
  "u4-swap-primer-xq-open": { ...W4, prefs: { game: "xiangqi" }, clicks: ['#sheet [data-mode="primer"]', "#swap"] },
  "u4-swap-journey-xq": { ...W4, prefs: { game: "xiangqi" }, msgs: [{ type: "journey", game: "xiangqi", view: { open: true } }], clicks: ['#sheet [data-mode="journey"]'] },
  "u4-swap-journey-gomoku": { ...W4, msgs: [{ type: "journey", game: "gomoku", view: { open: true } }], clicks: ['#sheet [data-mode="journey"]'] },
  "u4-settings": { ...W4, prefs: { tab: "settings" } },
 // 设置「棋盘」那一段的声音开着（音量那一行出来）
  "u43-settings-sound": { ...W4, prefs: { tab: "settings", sound: true, volume: 88 } },
  "u43-settings-sound-dark": { ...W4, theme: "dark", prefs: { tab: "settings", sound: true } },
  "u43-settings-sound-narrow": { ...N, prefs: { tab: "settings", sound: true } },
  // 右上的音量按钮和音量板（下着五子棋；声音开、关；深色；窄窗口）
  "uvol-panel": { ...W4, play: GOMOKU, says: SAYS, prefs: { sound: true, volume: 73 }, clicks: ["#vol-btn"] },
  "uvol-panel-muted": { ...W4, play: GOMOKU, says: SAYS, clicks: ["#vol-btn"] },
  "uvol-panel-dark": { ...W4, theme: "dark", play: GOMOKU, says: SAYS, prefs: { sound: true, volume: 95, music: true }, clicks: ["#vol-btn"] },
  "uvol-panel-narrow": { ...N, goPlay: GO9, prefs: { game: "go", sound: true }, clicks: ["#vol-btn"] },
  // 设置「声响」：音量是一条滑块（和音量板里那一条是同一个）；窄窗口的设置页要先从新局那一页退出来，这里不截
  "uvol-settings": { ...W4, prefs: { tab: "settings", sound: true, volume: 88 }, clicks: ['#menu [data-go="settings"]'] },
  "uvol-settings-dark": { ...W4, theme: "dark", prefs: { tab: "settings", sound: true }, clicks: ['#menu [data-go="settings"]'] },
  "u4-narrow-swap": { ...N, clicks: ['#sheet [data-mode="puzzle"]', "#swap"] },
  "u4-narrow-new-more": { ...N, prefs: { game: "go", sheetMore: true } },
  "u4-narrow-play": { ...N, goPlay: GO9, prefs: { game: "go" } },
  "u4-dark-new-more": { ...W4, theme: "dark", prefs: { game: "xiangqi", sheetMore: true } },
 // 1080 × 720，字跟着窗口变大；窄窗口 380 × 560 照旧
  "u3-play-gomoku": { ...W3, play: GOMOKU, says: SAYS },
  "u3-new-go": { ...W3, prefs: { game: "go", level: "easy", levels: { go: "easy" }, goSize: 13, goHandicap: 2, sheetMore: true } },
  "u3-play-xiangqi": { ...W3, xqPlay: XQ, prefs: { game: "xiangqi" }, says: [her("e", "当头炮？那我跳马。", 2)] },
  "u3-side-talk": { ...W3, play: GOMOKU, says: [...SAYS, her("f", "你要是在这里再补一手，我这边就不好办了——不过你没看见吧。", 8)] },
  "u3-narrow": { ...N, goPlay: GO9, prefs: { game: "go" }, seals: { gomoku: { moves: GOMOKU.slice(0, 6), herColor: "white", level: "normal", mode: "play" } } },
  "u3-dark": { ...W3, theme: "dark", play: GOMOKU, says: SAYS },
  "u3-settings": { ...W3, prefs: { tab: "settings" } },
  // 这两张只在比大小时截到别处（--out），不进仓库
  "u3-big-large": { w: 1200, h: 900, play: GOMOKU, says: SAYS, prefs: { textSize: "l" } },
  "u3-small-window": { w: 760, h: 520, play: GOMOKU, says: SAYS },
 // 900 × 620；三种棋的新局笺，细则收着（默认）和展开
  "u2-new-gomoku": { ...W2, prefs: { series: true }, unlock: ["blitz", "series", "renju"], says: [her("a", "换个口味？来一盘。", 0)] },
  "u2-new-gomoku-more": { ...W2, prefs: { series: true, sheetMore: true }, unlock: ["blitz", "series", "renju"] },
  "u2-new-go": { ...W2, prefs: { game: "go", level: "easy", levels: { go: "easy" }, goSize: 13, goHandicap: 2 } },
  "u2-new-go-more": { ...W2, prefs: { game: "go", level: "easy", levels: { go: "easy" }, goSize: 13, goHandicap: 2, sheetMore: true } },
  "u2-new-xiangqi": { ...W2, prefs: { game: "xiangqi", xqSide: "red", sides: { xiangqi: "first" }, xqHandicap: "knight" } },
  "u2-new-xiangqi-more": { ...W2, prefs: { game: "xiangqi", xqSide: "red", sides: { xiangqi: "first" }, xqHandicap: "knight", sheetMore: true } },
  // 下着五子棋；点「象」切走（五子棋封盘：签上小圈、上沿下面一行）；再切回五子棋（原样）
  "u2-play-light": { ...W2, play: GOMOKU, says: [her("b", "这一手有点意思。", 8)] },
  "u2-sealed": { ...W2, play: GOMOKU, click: "#k-xiangqi", says: [her("b", "这一手有点意思。", 8)] },
  "u2-back": { ...W2, play: GOMOKU, clicks: ["#k-xiangqi", "#k-gomoku"], says: [her("b", "这一手有点意思。", 8)] },
  // 围棋下着、象棋下着（盘面上的淡墨）
  "u2-play-go": { ...W2, goPlay: GO9, prefs: { game: "go" } },
  "u2-play-xiangqi": { ...W2, xqPlay: XQ, prefs: { game: "xiangqi" } },
  // 深色：下着围棋、五子棋的新局笺
  "u2-play-go-dark": { ...W2, theme: "dark", goPlay: GO9, prefs: { game: "go" } },
  "u2-new-dark": { ...W2, theme: "dark", prefs: { game: "gomoku" } },
  // 窄窗口：下着围棋（五子棋封着）、象棋的新局笺
  "u2-narrow-play": { ...N, goPlay: GO9, prefs: { game: "go" }, seals: { gomoku: { moves: GOMOKU.slice(0, 6), herColor: "white", level: "normal", mode: "play" } } },
  "u2-narrow-new": { ...N, prefs: { game: "xiangqi" } },
};
lowerPriority();
const LIT = litArg();
const browser = LIT ? (await launchBrowser(chromium, { lit: true })).browser : await chromium.launch();
for (const [name, s] of Object.entries(SCENES)) {
  if (only && !name.startsWith(only)) continue;
  const page = await browser.newPage({ viewport: { width: s.w, height: s.h }, deviceScaleFactor: dsf });
  await pinLight(page, LIT);
  page.on("pageerror", (e) => console.error(name, e.message));
  await page.goto(`${base}?${s.theme ? `theme=${s.theme}` : ""}`);
  await page.waitForFunction(() => !!window.__deliver);
  const deliver = (list) => page.evaluate((ms) => ms.forEach((m) => window.__deliver(m)), list);
  // 改前的 web/ 里没有的东西（--tag 带 before 时跳过）
  if (s.newOnly && tag.includes("before")) {
    await page.close();
    continue;
  }
  // 她提过的花样：插件推的是 access（以前这里发 bond-unlocks，页面早就不认了）
  if (s.unlock) await deliver([CAN(s.unlock)]);
  await deliver([{ type: "prefs", prefs: { ...PREFS, ...(s.prefs ?? {}) }, talkLevel: "normal" }]);
  if (s.msgs) await deliver(s.msgs);
  if (s.play) await page.evaluate((m) => window.__boardGamesSetup(m, { you: "black" }), s.play);
  if (s.goPlay) await page.evaluate((m) => window.__boardGamesSetup(m, { game: "go", size: 9 }), s.goPlay);
  if (s.xqPlay) await page.evaluate((m) => window.__boardGamesSetup(m, { game: "xiangqi" }), s.xqPlay);
  if (s.seals) await deliver([{ type: "seals", seals: s.seals }]);
  await deliver(s.says ?? []);
  if (s.end) {
    await page.evaluate((o) => window.__boardGamesEnd(o), s.end);
    await page.waitForTimeout(300);
    await page.evaluate(() => window.__boardGamesFeel.finish());
  }
  for (const c of s.clicks ?? (s.click ? [s.click] : [])) {
    await page.click(c);
    await page.waitForTimeout(500);
  }
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(2, s.h - 2);
  await page.waitForTimeout(900);
  await page.screenshot({ path: join(outDir, `${name}${tag}.png`) });
  const text = await page.evaluate(() => {
    const vis = (sel) => [...document.querySelectorAll(sel)].filter((e) => e.offsetParent !== null || e.getClientRects().length);
    const t = (sel) => vis(sel).map((e) => e.textContent.trim()).filter(Boolean);
    const on = (sel) => vis(sel).map((e) => (e.classList.contains("on") ? `[${e.textContent.trim()}]` : e.textContent.trim())).join(" · ");
    return {
      签: vis("#kinds button").map((e) => `${e.classList.contains("on") ? "[" : ""}${e.textContent.trim()}${e.classList.contains("sealed") ? "°" : ""}${e.classList.contains("on") ? "]" : ""}`).join(" · "),
      上沿: t("#status, #modeline, #swap, .acts button"),
      窄上沿: t("#nstatus"),
      棋盘下沿: t("#keyrow"),
      底下一条: t("#oneline"),
      小点: t("#sheet .chip.fresh"),
      笺: t("#sheet-h"),
      玩法: on("#sheet [data-mode]"),
      难度: on("#sheet [data-level]"),
      花样: on("#sheet .chip.tog"),
      封盘: t("#ktip"),
      细则: t("#sheet-more"),
      设置: t("#p-settings .set-h, #p-settings .lbl"),
    };
  });
  console.log(name, JSON.stringify(text));
  await page.close();
}
await browser.close();
server.close();
