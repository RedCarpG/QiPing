// 棋缘 Q2（docs/board-games/bond.md §3.3、§3.5）的截图：「棋缘」页（开局名、新得、旧事）、开局她叫出开局名那句、赌注（她提、你挑、定下、
// 终局结算、下一盘兑现「不认这个」）、设置里的「花样」。浅、深、窄窗口。
// node test/screens/shoot-q2.mjs [--only <名字>]（要 Playwright）。做法照 shoot-aftermath.mjs：假宿主、直接喂插件会发的消息。
// 每张截完把图上实际的字（上沿、赌注那一行、侧边栏最后几条、棋缘页、花样）打出来，结束报告里照抄。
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
const PREFS = { collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", afterTalk: true, series: true, blitz: false, mirror: false, renju: false };
const LEFT = { type: "left", available: true, left: { round: 4, day: 71, dayMax: 100, low: false, ready: true, level: "normal" } };
const her = (id, text, turn, kind = "moment", via = "model", extra = {}) => ({ type: "her", id, kind, text, via, done: true, turn, ...extra });
const IDS = ["recall", "mimic", "naming", "wager", "series", "blitz", "critique", "renju"];
const TEXT = {
  recall: "提旧事：开局时她偶尔提一件旧事",
  mimic: "学你：差不多好的几手里，她挑像你的那一手",
  naming: "开局起名：你常下的开局，她给起个名字",
  wager: "赌一盘：开局前能赌下一盘怎么下",
  series: "三局两胜：开新局时「细则」里能开",
  blitz: "快棋：每手限时，开新局时「细则」里能开",
  critique: "评语：一个月一次，她说说你的棋风",
};
// 插件发的「棋缘」页（src/index.ts 的 sendBond；文字照 src/bond.ts、src/ledger.ts、src/openings-name.ts 的样子）
const BOND = {
  type: "bond",
  bond: { stage: 2, name: "棋友", line: "她开始挑你的毛病了。", unlocked: ["critique", "blitz", "series"].map((k) => TEXT[k]), ids: IDS, more: true },
  items: [
    { id: "m9", date: "11-17", text: "你兑现了赌注", kind: "en", tag: "恩", game: "gomoku", rec: "20261117-201500-a1b2" },
    { id: "m8", date: "11-16", text: "你赖了一次赌注（不许悔棋）", kind: "qu", tag: "趣", game: "gomoku" },
    { id: "m7", date: "11-15", text: "第 31 手翻盘，她到现在不服", kind: "chou", tag: "仇", game: "gomoku", rec: "20261115-210000-abcd" },
  ],
  openings: [
    { key: "gomoku:black:a", game: "gomoku", name: "天外飞星", desc: "五子棋 · 你执黑，前三手从天元起", by: "her" },
    { key: "xiangqi:红:b", game: "xiangqi", name: "中炮挺兵", desc: "象棋 · 你执红，中炮里第 2 回合换了一步", by: "tpl" },
  ],
};
const STAKES = [
  { stake: "second", name: "执后手", what: "输的人下一盘执后手" },
  { stake: "undo", name: "不许悔棋", what: "你输了下一盘不许悔棋；她输了下一盘开局先认一句" },
  { stake: "say", name: "欠一句", what: "输的人下一盘开局先认一句「愿赌服输」" },
];
const wager = (o) => ({ type: "wager", wager: { can: true, owe: null, cur: null, offer: null, open: false, stakes: STAKES, ...o } });
const SERIES = { type: "series", series: { game: "gomoku", you: 1, her: 0, at: 0 } };
const OPEN3 = ["H8", "I8", "I9"].map(at);
// 开局：你执黑下了三手，认出「天外飞星」，她叫出来（台词 opening-name）
const NAMED = [her("l1", "认真下哦，输了可别赖我。", 0, "opening", "line"), her("t2", "三局两胜，这盘我要扳回来。", 0, "opening", "model"), her("l3", "又是「天外飞星」。", 3, "moment", "line")];
// 赌注：她想赌（开局那句里提了一句），侧边栏「应了 · 不赌」
const OFFER = [her("l1", "来吧，看看你今天状态。", 0, "opening", "line"), her("t2", "上盘让你捡了便宜。这盘赌一句——输的人先认「愿赌服输」，敢不敢？", 0, "opening", "model")];
// 赌注定下（你点了「执后手」）
const SET = [her("l1", "认真下哦，输了可别赖我。", 0, "opening", "line"), her("l2", "赌了。输了可别赖。", 0, "moment", "line")];
// 兑现：上一盘你赌输了（执后手），这盘你执白、侧边栏「不认这个」
const OWE = [her("l1", "来，这盘你执白。", 0, "opening", "line"), her("t2", "说好的，输的人执后手。这盘你后手，别想赖。", 0, "opening", "model")];
const OWE_MOVES = ["H8"].map(at);
// 终局：你输了这一注（ending 带一句）
const END_MOVES = ["H8", "H9", "I7", "G9", "G7", "I9", "J6", "K5", "F8", "J9", "F9", "K9"].map(at);
const ENDED = [her("l1", "认真下哦，输了可别赖我。", 0, "opening", "line"), her("l2", "我赢啦！再来一盘？", 12, "ending", "line"), her("t3", "赌的是执后手——下一盘你后手。三局两胜，一比一了。", 12, "ending", "model")];

const SCENES = {
  "bond-light": { w: 760, h: 520, tab: "bond" },
  "bond-dark": { w: 760, h: 520, tab: "bond", theme: "dark" },
  "bond-narrow": { w: 380, h: 600, tab: "bond", drawer: true },
  "named-light": { w: 760, h: 520, moves: OPEN3, says: NAMED, wager: wager({}) },
  "named-dark": { w: 760, h: 520, theme: "dark", moves: OPEN3, says: NAMED, wager: wager({}) },
  "named-narrow": { w: 380, h: 600, moves: OPEN3, says: NAMED, drawer: true, wager: wager({}) },
  "offer-light": { w: 760, h: 520, moves: [], says: OFFER, wager: wager({ open: true, offer: { stake: "say", text: STAKES[2].what } }) },
  "pick-dark": { w: 760, h: 520, theme: "dark", moves: [], says: SET.slice(0, 1), wager: wager({ open: true }) },
  "set-light": { w: 760, h: 520, moves: [], says: SET, wager: wager({ cur: { stake: "second", by: "you", text: STAKES[0].what } }) },
  "settle-light": { w: 760, h: 520, moves: END_MOVES, says: ENDED, you: "black", after: true, wager: wager({ owe: { stake: "second", loser: "you", said: false, text: "这盘你执后手", on: false } }), series: { type: "series", series: { game: "gomoku", you: 1, her: 1, at: 0 } } },
  "owe-light": { w: 760, h: 520, moves: OWE_MOVES, you: "white", says: OWE, wager: wager({ owe: { stake: "second", loser: "you", said: false, text: "这盘你执后手", on: true } }) },
  "owe-dark": { w: 760, h: 520, theme: "dark", moves: OWE_MOVES, you: "white", says: OWE, wager: wager({ owe: { stake: "second", loser: "you", said: false, text: "这盘你执后手", on: true } }) },
  "owe-narrow": { w: 380, h: 600, moves: OWE_MOVES, you: "white", says: OWE, drawer: true, wager: wager({ owe: { stake: "second", loser: "you", said: false, text: "这盘你执后手", on: true } }) },
  "variants-settings": { w: 760, h: 520, tab: "settings", scroll: "variants" },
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
  await deliver([{ type: "prefs", prefs: { ...PREFS, tab: s.tab ?? "game" }, talkLevel: "normal" }, LEFT, BOND, s.series ?? SERIES, ...(s.wager && !s.after ? [s.wager] : [wager({})])]);
  if (s.moves) {
    await page.evaluate(([mv, o]) => window.__boardGamesSetup(mv, o), [s.moves, { you: s.you ?? "black" }]);
    await deliver([{ type: "record-id", id: "20261117-201500-a1b2" }, ...(s.says ?? []), ...(s.wager ? [s.wager] : [])]);
  }
  if (s.drawer) await openSavedPage(page);
  if (s.scroll)
    await page.evaluate((id) => {
      const el = document.getElementById(id);
      let p = el.parentElement;
      while (p && !(p.scrollHeight > p.clientHeight && /auto|scroll/.test(getComputedStyle(p).overflowY))) p = p.parentElement;
      if (p) p.scrollTop += el.getBoundingClientRect().top - p.getBoundingClientRect().top - 8;
    }, s.scroll);
  await page.mouse.move(2, s.h - 2);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: join(here, `q2-${name}.png`) });
  const text = await page.evaluate(() => {
    const vis = (sel) => [...document.querySelectorAll(sel)].filter((e) => e.offsetParent !== null);
    return {
      上沿: vis("#status, #modeline").map((e) => e.textContent.trim()),
      赌注: vis("#wager").map((e) => e.innerText.replace(/\s+/g, " ").trim()),
      侧边栏: vis("#feed > *").map((e) => e.textContent.trim()).filter(Boolean).slice(-3),
      棋缘: vis("#bond .bond-now, #bond .names li, #bond .bond-u").map((e) => e.innerText.replace(/\s+/g, " ").trim()),
      花样: vis("#variants label.tog").map((e) => `${e.textContent.trim()}：${e.querySelector("input").checked ? "开" : "关"}`),
      花样说明: vis("#variants-note").map((e) => e.textContent.trim()),
      页: document.getElementById("card").dataset.page ?? null,
    };
  });
  console.log(name, JSON.stringify(text));
  await page.close();
}
await browser.close();
server.close();
