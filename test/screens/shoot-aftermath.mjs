// 「一盘下完以后」（src/aftermath.ts）的截图：终局点评关键一手那句 + 「看那一手」、点了进复盘停在那一手（五子棋、象棋；象棋 X3 起）、
// 下一局开局嘴硬那句、设置里「局后她提一句」。浅、深、窄窗口。
// node test/screens/shoot-aftermath.mjs [--only <名字>]（要 Playwright）。做法照 shoot.mjs：假宿主、直接喂消息。
// 每张截完把图上实际的字（上沿、侧边栏最后几条、复盘停在第几手、棋盘上标的那一手）打出来，结束报告里照抄。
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

const C15 = "ABCDEFGHIJKLMNO";
const at = (n) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
// docs/minigames-ai.md §3.1 那一局接着下完：你执黑，第 9 手 F8 没挡白棋横着的三个（插件挑的关键一手，当时 J9 更好），
// 她第 10 手 J9 成活四，你第 11 手挡 F9，她第 12 手 K9 连五（G9-H9-I9-J9-K9）。
const GOMOKU = ["H8", "H9", "I7", "G9", "G7", "I9", "J6", "K5", "F8", "J9", "F9", "K9"].map(at);
const PREFS = { collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", afterTalk: true };
const LEFT = { type: "left", available: true, left: { round: 4, day: 71, dayMax: 100, low: false, ready: true, level: "normal" } };
const her = (id, text, turn, kind = "moment", via = "model", extra = {}) => ({ type: "her", id, kind, text, via, done: true, turn, ...extra });
const REC = "20261116-201500-a1b2";
const GOMOKU_END = [
  her("l1", "认真下哦，输了可别赖我。", 0, "opening", "line"),
  her("l2", "我赢啦！再来一盘？", 12, "ending", "line"),
  her("t3", "第九手那个 F8……横着三个都摆在那儿了，你没看见？下回先挡 J9。", 12, "ending", "model", { see: { recordId: REC, turn: 9 } }),
];

/** 象棋（ICCS「h2e2」→ 页面用的整数）。你执红：炮二平五、马8进7、马二进三、车9平8、车一平二、马2进3，第 7 步炮五进四吃中卒（插件挑的大错：马7进5 白吃一个炮），她第 8 步马7进5，你认输。 */
const iccs = (t) => (t.charCodeAt(0) - 97 + Number(t[1]) * 9) | ((t.charCodeAt(2) - 97 + Number(t[3]) * 9) << 7);
const XQ = ["h2e2", "h9g7", "h0g2", "i9h9", "i0h0", "b9c7", "e2e6", "g7e6"].map(iccs);
const XREC = "20261116-203000-c3d4";
const XQ_END = [
  her("l1", "来，杀一盘！", 0, "opening", "line"),
  her("l2", "这就认输啦？我还没过瘾。", 8, "ending", "line"),
  her("t3", "第 7 步炮五进四，吃个卒把炮送了……这步你自己看看。", 8, "ending", "model", { see: { recordId: XREC, turn: 7 } }),
];
const XQ_RECORD = {
  id: XREC,
  meta: { game: "xiangqi", mode: "play", level: "normal", you: "red", result: "her", resigned: true, turns: 8, startedAt: new Date(2026, 10, 16, 20, 30).getTime(), endedAt: new Date(2026, 10, 16, 20, 41).getTime() },
  moves: XQ.map((cell, k) => ({ cell, by: k % 2 ? "her" : "you", score: null, diff: null })),
  talk: XQ_END.map((h) => ({ turn: h.turn, at: 0, who: "her", via: h.via, kind: h.kind, text: h.text })),
};
// 下一局开局：上一盘被你翻盘（熟识），开局那句换成嘴硬（台词 mood-comeback-1），她接着说（模型）
const MOOD_SAYS = [her("l1", "上一盘明明是我占上风……不算。", 0, "opening", "line"), her("t2", "刚才是我手滑。这盘你先下，别想再捡便宜。", 0, "opening", "model")];

const SCENES = {
  // 终局点评关键一手 + 「看那一手」
  "key-light": { w: 760, h: 520, moves: GOMOKU, you: "black", says: GOMOKU_END },
  "key-dark": { w: 760, h: 520, theme: "dark", moves: GOMOKU, you: "black", says: GOMOKU_END },
  "key-narrow": { w: 380, h: 560, moves: GOMOKU, you: "black", says: GOMOKU_END, drawer: true },
  // 点了「看那一手」：复盘停在第 9 手（朱圈 F8，蓝圈 1 是该下的 J9）
  "key-review": { w: 760, h: 520, moves: GOMOKU, you: "black", says: GOMOKU_END, see: true },
  // 开着「摆出该下的」——半透明的子 + 石青虚线圈（只一手不带号），和围棋、象棋一个画法
  "v36-should": { w: 1200, h: 780, moves: GOMOKU, you: "black", says: GOMOKU_END, see: true, line: true },
  "key-review-dark": { w: 760, h: 520, theme: "dark", moves: GOMOKU, you: "black", says: GOMOKU_END, see: true },
  // 象棋：点了「看那一手」进复盘停在第 7 步（X3 起；以前是打开对局记录）
  "key-xq": { w: 760, h: 520, xq: true, moves: XQ, says: XQ_END },
  "key-xq-see": { w: 760, h: 520, xq: true, moves: XQ, says: XQ_END, see: true, record: XQ_RECORD },
  "key-xq-narrow": { w: 380, h: 560, xq: true, moves: XQ, says: XQ_END, see: true, record: XQ_RECORD, drawer: true },
  // 下一局开局嘴硬
  "mood-light": { w: 760, h: 520, moves: [], says: MOOD_SAYS },
  "mood-dark": { w: 760, h: 520, theme: "dark", moves: [], says: MOOD_SAYS },
  "mood-narrow": { w: 380, h: 560, moves: [], says: MOOD_SAYS, drawer: true },
  // 设置里「局后她提一句」
  "after-settings": { w: 760, h: 520, tab: "settings", scroll: "aftertalk" },
};

lowerPriority();
const browser = await chromium.launch();
for (const [name, s] of Object.entries(SCENES)) {
  if (only && only !== name) continue;
  const page = await browser.newPage({ viewport: { width: s.w, height: s.h }, deviceScaleFactor: 2 });
  page.on("pageerror", (e) => console.error(name, "页面出错：", e.message));
  await page.goto(`${base}?theme=${s.theme ?? "light"}`);
  await page.evaluate(() => document.fonts.ready);
  const deliver = (msgs) => page.evaluate((ms) => ms.forEach((m) => window.__deliver(m)), msgs);
  await deliver([{ type: "prefs", prefs: { ...PREFS, tab: s.tab ?? "game", ...(s.xq ? { game: "xiangqi" } : {}) }, talkLevel: "normal" }, LEFT]);
  if (s.moves) {
    await page.evaluate(([mv, o]) => window.__boardGamesSetup(mv, o), [s.moves, s.xq ? { game: "xiangqi", side: "red" } : { you: s.you ?? "black" }]);
    // 象棋：你认输（点两下「认输」），棋盘上沿和她的话对得上
    if (s.xq) {
      // 认输先弹一张小笺
      await page.click("#act2");
      await page.click("#confirm-yes");
    }
    await deliver([{ type: "record-id", id: s.xq ? XREC : REC }, ...(s.says ?? [])]);
  }
  if (s.drawer && s.see) await openSavedPage(page);
  if (s.see) {
    await page.click("#feed button.see");
    if (s.record) await deliver([{ type: "record", record: s.record }]);
  }
  if (s.line) {
    await page.waitForSelector("#rv-line:not([hidden])", { timeout: 15000 });
    await page.click("#rv-line");
  }
  if (s.drawer && !s.see) await openSavedPage(page);
  if (s.scroll)
    await page.evaluate((id) => {
      const el = document.getElementById(id);
      let p = el.parentElement;
      while (p && !(p.scrollHeight > p.clientHeight && /auto|scroll/.test(getComputedStyle(p).overflowY))) p = p.parentElement;
      if (p) p.scrollTop += el.getBoundingClientRect().top - p.getBoundingClientRect().top - 8;
    }, s.scroll);
  await page.mouse.move(2, s.h - 2);
  await page.waitForTimeout(s.see ? 3500 : 1500);
  await page.screenshot({ path: join(here, `aftermath-${name}.png`) });
  const text = await page.evaluate(() => {
    const vis = (sel) => [...document.querySelectorAll(sel)].filter((e) => e.offsetParent !== null);
    return {
      上沿: vis("#status, #modeline").map((e) => e.textContent.trim()),
      侧边栏: vis("#feed > *, #oldfeed > *, #rv-talk > *").map((e) => e.textContent.trim()).filter(Boolean).slice(-3),
      看那一手: vis("button.see").map((e) => `${e.textContent}（${e.title}）`),
      要的记录: window.__sent.filter((m) => m.type === "record").map((m) => m.id),
      设置: vis("label.tog").map((e) => `${e.textContent.trim()}：${e.querySelector("input").checked ? "开" : "关"}`).slice(-1),
      页: document.getElementById("card").dataset.page ?? null,
    };
  });
  console.log(name, JSON.stringify(text));
  await page.close();
}
await browser.close();
server.close();
