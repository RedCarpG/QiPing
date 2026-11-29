// 棋缘 Q3（docs/board-games/bond.md §3.4、§3.7、§3.8）的截图：「棋缘」页的棋谱本列表和一页（题记）、设置里的长期记忆和邀约、
// 终局后她问收不收、你开局时她的邀约那句。浅、深、窄窗口。
// node test/screens/shoot-q3.mjs [--only <名字>]（要 Playwright）。做法照 shoot-aftermath.mjs：假宿主、直接喂插件会发的消息。
// 每张截完把图上实际的字（侧边栏最后几条、收不收那一块、棋缘页、记忆、邀约）打出来，结束报告里照抄。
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
const PREFS = { collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", afterTalk: true, invite: "sometimes" };
const LEFT = { type: "left", available: true, left: { round: 4, day: 71, dayMax: 100, low: false, ready: true, level: "normal" } };
const her = (id, text, turn, kind = "moment", via = "model", extra = {}) => ({ type: "her", id, kind, text, via, done: true, turn, ...extra });
// 插件发的（src/index.ts 的 sendBond、src/bond-q3.ts 的 sendAlbum / pageView / inviteView；字照它们的样子）
const BOND = {
  type: "bond",
  bond: { stage: 3, name: "老对手", line: "她开始记你赢她的那几盘了。", unlocked: ["镜子局：她整盘用你的下法", "三局两胜：开新局时「细则」里能开", "快棋：每手限时，开新局时「细则」里能开"], ids: [], more: true },
  items: [
    { id: "m7", date: "11-15", text: "第 31 手翻盘，她到现在不服", kind: "chou", tag: "仇", game: "gomoku", rec: "20261115-210000-abcd" },
    { id: "m6", date: "11-12", text: "你第一次在「全力以赴」赢她", kind: "en", tag: "恩", game: "xiangqi", rec: "20261112-203000-0c1d" },
  ],
  openings: [],
};
const ALBUM = {
  type: "album",
  list: [
    { id: "20261115-210000-abcd", game: "gomoku", date: "11-15", result: "你赢", why: "第 31 手翻盘" },
    { id: "20261112-203000-0c1d", game: "xiangqi", date: "11-12", result: "你赢", why: "第一次在「全力以赴」赢她" },
    { id: "20261108-194500-77aa", game: "go", date: "11-08", result: "她赢", why: "赌注局：输的人下一盘执后手" },
  ],
  counts: { gomoku: 1, go: 1, xiangqi: 1 },
  offer: null,
};
const PAGE = {
  type: "album-page",
  page: {
    id: "20261115-210000-abcd",
    game: "gomoku",
    date: "2026-11-15",
    head: "五子棋 · 对弈 · 认真 · 执黑",
    result: "你赢",
    moves: 41,
    unit: "手",
    reasons: ["第 31 手翻盘", "第一次在「认真」赢她", "这局下出了 2 次好棋"],
    key: 31,
    inscription: { text: "这一手四三，我记一辈子。", by: "her", at: 0 },
    bet: "输的人下一盘执后手",
    stage: "棋友",
    there: false,
  },
};
const INVITE = { type: "invite", invite: { stage: 3, can: true, desk: false, stopped: false, restUntil: null } };
// 你开局：她开局那句换成邀约那句（台词 invite-grudge），模型那句接着
const INVITED = [her("l1", "……正想找你。上次那盘我不服。", 0, "opening", "line"), her("t2", "上回你那手四三算你走运。这盘我可不会再漏看了。", 0, "opening", "model")];
// 终局：她问收不收
const END_MOVES = ["H8", "H9", "I7", "G9", "G7", "I9", "J6", "K5", "F8", "J9", "F9", "E9", "F7", "F6", "E8"].map(at);
const ENDED = [her("l2", "……这盘算你的。", 15, "ending", "line"), her("t3", "第 9 手那步我没看到。下次不会了。", 15, "ending", "model")];
const OFFER = { ...ALBUM, offer: { recordId: "20261117-201500-a1b2", game: "gomoku", reasons: ["第一次在「全力以赴」赢她", "一局零大错赢了她（全力以赴）"], full: false, pages: [] } };

const SCENES = {
  "album-light": { w: 760, h: 520, tab: "bond" },
  "album-dark": { w: 760, h: 520, tab: "bond", theme: "dark" },
  "album-narrow": { w: 380, h: 600, tab: "bond", drawer: true },
  "page-light": { w: 760, h: 520, tab: "bond", page: true },
  "page-dark": { w: 760, h: 520, tab: "bond", page: true, theme: "dark" },
  "page-narrow": { w: 380, h: 600, tab: "bond", page: true, drawer: true },
  // 设置里没有「棋缘的大事写进她的长期记忆」：截邀约那一段和它上面
  "settings-light": { w: 760, h: 520, tab: "settings", scroll: "invite-set" },
  "settings-dark": { w: 760, h: 520, tab: "settings", scroll: "invite-set", theme: "dark" },
  "settings-narrow": { w: 380, h: 600, tab: "settings", scroll: "invite-set", drawer: true },
  "invite-light": { w: 760, h: 520, moves: [], says: INVITED },
  "invite-dark": { w: 760, h: 520, moves: [], says: INVITED, theme: "dark" },
  "invite-narrow": { w: 380, h: 600, moves: [], says: INVITED, drawer: true },
  "offer-light": { w: 760, h: 520, moves: END_MOVES, says: ENDED, album: OFFER },
  "offer-dark": { w: 760, h: 520, moves: END_MOVES, says: ENDED, album: OFFER, theme: "dark" },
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
  await deliver([{ type: "prefs", prefs: { ...PREFS, tab: s.tab ?? "game" }, talkLevel: "normal" }, LEFT, BOND, ALBUM, INVITE]);
  if (s.moves) {
    await page.evaluate(([mv, o]) => window.__boardGamesSetup(mv, o), [s.moves, { you: "black" }]);
    await deliver([{ type: "record-id", id: "20261117-201500-a1b2" }, ...(s.says ?? [])]);
    if (s.album) await deliver([s.album]);
  }
  if (s.page) {
    await page.evaluate(() => document.querySelector("#bond .album-row button").click());
    await deliver([PAGE]);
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
  await page.waitForTimeout(1200);
  await page.screenshot({ path: join(here, `q3-${name}.png`) });
  const text = await page.evaluate(() => {
    const vis = (sel) => [...document.querySelectorAll(sel)].filter((e) => e.offsetParent !== null);
    const t = (e) => e.innerText.replace(/\s+/g, " ").trim();
    return {
      页: document.getElementById("card").dataset.page ?? null,
      侧边栏: vis("#feed > *").map((e) => e.textContent.trim()).filter(Boolean).slice(-3),
      收不收: vis("#album-offer").map(t),
      棋缘: vis("#bond > *").map(t).filter(Boolean),
      记忆: document.getElementById("tomemory") ? "还在" : "没有了",
      邀约: vis("#invite-set").map(t),
    };
  });
  console.log(name, JSON.stringify(text));
  await page.close();
}
await browser.close();
server.close();
