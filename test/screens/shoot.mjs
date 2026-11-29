// 「棋逢对手」（五子棋、象棋）和改名以后的截图（docs/adaptive-level.md §4.6、§4.7）：
// node test/screens/shoot.mjs [--only <名字>]（要 Playwright）。
// 和 docs/minigames/board-games/v0.4/shoot.mjs 一样：起一个本机的小服务器放插件的 web/，/_/window.js 是假的宿主，
// sidecar 那一半会发的消息（偏好、下一局用哪一级、她说的）直接喂给页面，再截图；用插件自带的切字字体。
// 每张截完把图上实际的字（难度那一行、下面那行灰字、上沿、侧边栏最新的话）打出来，结束报告里照抄。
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
  window.__inbox = [];
  window.cirra = {
    send: (m) => window.__sent.push(m),
    onMessage: (fn) => { window.__deliver = fn; for (const m of window.__inbox) fn(m); },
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
const MOVES = ["H8", "H9", "I7", "G9", "G7", "I9"].map(at);
const PREFS = { collapsed: false, tab: "settings", mode: "play", level: "adaptive", adaptOffered: false, adaptSeen: false, game: "gomoku", talkLevel: "normal" };
const LEFT = { type: "left", available: true, left: { round: 4, day: 71, dayMax: 100, low: false, ready: true, level: "normal" } };
const XQ_STATS = { levels: { easy: { you: 2, her: 0, draw: 0 }, normal: { you: 0, her: 3, draw: 0 }, hard: { you: 0, her: 1, draw: 0 }, adaptive: { you: 3, her: 2, draw: 1 } }, streak: 1, bestStreak: 2, fastestMate: null };
const STATS = { type: "stats", stats: { levels: { easy: { you: 3, her: 1, draw: 0 }, normal: { you: 2, her: 5, draw: 0 }, hard: { you: 0, her: 2, draw: 0 }, adaptive: { you: 4, her: 3, draw: 0 } }, guide: { you: 0, her: 0, draw: 0 }, streak: 2, bestStreak: 3, xiangqi: XQ_STATS } };
/** 象棋的着法（ICCS「h2e2」→ 页面用的整数）。 */
const iccs = (t) => (t.charCodeAt(0) - 97 + Number(t[1]) * 9) | ((t.charCodeAt(2) - 97 + Number(t[3]) * 9) << 7);
/** 炮二平五、马8进7、马二进三、车9平8：你执红，第 3 回合轮到你。 */
const XQ_MOVES = ["h2e2", "h9g7", "h0g2", "i9h9"].map(iccs);
const her = (id, text, turn, kind = "moment", via = "model") => ({ type: "her", id, kind, text, via, done: true, turn });

const SCENES = {
  // 设置页难度一行：浅、深、窄窗口（抽屉里，折成两排）、老玩家（她问过一句，「跟着你」上一个小点）
  "settings-light": { w: 760, h: 520 },
  "settings-dark": { w: 760, h: 520, theme: "dark" },
  // U1（docs/board-games-ui.md）起难度在新局笺上：没在下的时候笺就盖在棋盘上，窄窗口不用拉抽屉
  "settings-narrow": { w: 380, h: 560 },
  "settings-offer": { w: 760, h: 520, prefs: { level: "normal", adaptOffered: true } },
  // 象棋的设置页难度一行（象棋也有「棋逢对手」）
  "settings-xq-light": { w: 760, h: 520, prefs: { game: "xiangqi" }, scroll: "lbl-level" },
  "settings-xq-dark": { w: 760, h: 520, theme: "dark", prefs: { game: "xiangqi" }, scroll: "lbl-level" },
  "settings-xq-narrow": { w: 380, h: 560, prefs: { game: "xiangqi" }, scroll: "lbl-level" },
  // 象棋对局：上沿「对弈 · 棋逢对手」、试探局第一局开局那句
  "play-xq-adaptive": {
    w: 760,
    h: 520,
    tab: "game",
    game: true,
    xq: { level: "adaptive" },
    moves: XQ_MOVES,
    xqPlan: { rung: "X0", probe: true, guide: null },
    says: [her("l1", "……先看看你怎么下。", 0, "opening", "line")],
  },
  // 象棋指点局：上沿「指点 · …」
  "guide-xq": {
    w: 760,
    h: 520,
    tab: "game",
    game: true,
    xq: { mode: "guide" },
    prefs: { mode: "guide" },
    moves: XQ_MOVES,
    xqPlan: { rung: "X0", probe: true, guide: "X7" },
    says: [her("l1", "今天我教你，下坏了我会拦一下。", 0, "opening", "line")],
  },
  // 对局页：上沿、侧边栏「对弈 · 棋逢对手」；试探局第一局开局那句
  "play-adaptive": { w: 760, h: 520, tab: "game", game: true, plan: { rung: "G0", probe: true, guide: null }, says: [her("l1", "……先看看你怎么下。", 0, "opening", "line")] },
  // 试探局往上换了：她那句（模型说的；叫不了模型时是台词 adapt-probe-up）
  "probe-up": {
    w: 760,
    h: 520,
    tab: "game",
    game: true,
    plan: { rung: "G0", probe: true, guide: null },
    says: [her("l1", "……先看看你怎么下。", 0, "opening", "line"), her("t2", "嗯……原来你会下啊。那我不客气了。", 6, "moment", "model")],
  },
};

// 指点局是师徒（docs/board-games/coaching.md §3.9）：用了提示以后的好棋她用老师的口气；出师那句 + 上沿「换成对弈」；「棋缘」页「旧事」里的「师」
// 你执黑：第 7 手 G9 照提示挡了她横着的三个，她第 8 手 K7，轮到你（摆完真的轮到你，上沿和棋盘对得上）
const GUIDE_MOVES = ["H8", "H9", "I8", "I9", "J8", "J9", "G9", "K7"].map(at);
const FIVE = ["H8", "H9", "I8", "I9", "J8", "J9", "K8", "K9", "L8"].map(at);
const hintSay = (id, text, turn) => ({ type: "her", id, kind: "hint", text, via: "model", done: true, turn });
const HINT_SAYS = [
  her("l1", "今天我教你，下坏了我会拦一下。", 0, "opening", "line"),
  hintSay("t2", "看这里：她横着已经三个了，G9 和 K9 都是她的点，先挡一头。", 6),
  her("t3", "挡得对。下回不等我说，先看横着这条线。", 7),
];
const GRAD_SAYS = [her("l1", "慢慢下，走错了我提醒你。", 0, "opening", "line"), her("l2", "输了……9 手，服气。", 9, "ending", "line"), her("t3", "……这盘我一次都没拦你。可以不用我看着了，下回试试对弈吧。", 9, "ending")];
const BOND = {
  type: "bond",
  bond: { stage: 1, name: "熟识", line: "她记得你爱下哪了。", unlocked: ["提旧事：开局时她偶尔提一件旧事"], more: true },
  items: [
    { id: "m6", date: "11-15", text: "你连着三盘指点没让她拦过", kind: "shi", tag: "师", game: "gomoku", rec: "20261115-214012-a3f9" },
    { id: "m5", date: "11-15", text: "你照她的提示挡住了", kind: "shi", tag: "师", game: "gomoku", rec: "20261115-210500-0b1c" },
    { id: "m4", date: "11-14", text: "指点局里你从劣势下回来了", kind: "shi", tag: "师", game: "gomoku", rec: "20261114-203000-77aa" },
    { id: "m3", date: "11-14", text: "你一局悔了 6 次棋", kind: "qu", tag: "趣", game: "gomoku" },
    { id: "m2", date: "11-13", text: "她拦下你一步坏棋，你改对了", kind: "shi", tag: "师", game: "xiangqi" },
    { id: "m1", date: "11-12", text: "你第一次在「认真」赢她", kind: "en", tag: "恩", game: "gomoku" },
  ],
};
Object.assign(SCENES, {
  "guide-followed": { w: 760, h: 520, tab: "game", game: true, moves: GUIDE_MOVES, you: "black", mode: "guide", prefs: { mode: "guide" }, says: HINT_SAYS },
  "guide-graduate-light": { w: 760, h: 520, tab: "game", game: true, moves: FIVE, you: "black", mode: "guide", prefs: { mode: "guide" }, says: GRAD_SAYS, after: [{ type: "graduated", game: "gomoku" }] },
  "guide-graduate-dark": { w: 760, h: 520, theme: "dark", tab: "game", game: true, moves: FIVE, you: "black", mode: "guide", prefs: { mode: "guide" }, says: GRAD_SAYS, after: [{ type: "graduated", game: "gomoku" }] },
  "guide-graduate-narrow": { w: 380, h: 560, tab: "game", game: true, moves: FIVE, you: "black", mode: "guide", prefs: { mode: "guide" }, says: GRAD_SAYS, after: [{ type: "graduated", game: "gomoku" }] },
  "guide-bond-light": { w: 760, h: 520, tab: "bond", game: true, moves: GUIDE_MOVES, you: "black", mode: "guide", prefs: { mode: "guide" }, after: [BOND] },
  "guide-bond-dark": { w: 760, h: 520, theme: "dark", tab: "bond", game: true, moves: GUIDE_MOVES, you: "black", mode: "guide", prefs: { mode: "guide" }, after: [BOND] },
});

// 水平突变（docs/adaptive-level.md §6，L3）：手动选「手下留情」的人突然下得好多了——这一局的终局那句 + 上沿「换成认真」；
// 手动选「认真」的人深夜连着下了几盘、手沉了——终局那句（深夜、连着下了 5 盘）+ 上沿「换成手下留情」；指点局上沿只写「指点」。
// 你执白输的那局：她（黑）H8–L8 连五，第 9 手。
const HER_FIVE = ["H8", "H9", "I8", "B2", "J8", "B4", "K8", "B6", "L8"].map(at);
const UP_SAYS = [
  her("l1", "放心，今天手下留情。", 0, "opening", "line"),
  her("l2", "输了……9 手，服气。", 9, "ending", "line"),
  her("t3", "……你最近偷偷练了？这几盘跟以前不一样。要不要换成认真？", 9, "ending"),
];
const DOWN_SAYS = [
  her("l1", "认真下哦，输了可别赖我。", 0, "opening", "line"),
  her("l2", "我赢啦！再来一盘？", 9, "ending", "line"),
  her("t3", "都过零点了，连着下了五盘……手沉是累了。去歇会儿吧，棋又不会跑。", 9, "ending"),
];
const UP = { tab: "game", game: true, moves: FIVE, you: "black", prefs: { level: "easy", adaptSeen: true }, says: UP_SAYS, after: [{ type: "shift-offer", game: "gomoku", dir: "up", level: "normal" }] };
const DOWN = { tab: "game", game: true, moves: HER_FIVE, you: "white", prefs: { level: "normal", adaptSeen: true }, stats: { streak: 0 }, says: DOWN_SAYS, after: [{ type: "shift-offer", game: "gomoku", dir: "down", level: "easy" }] };
Object.assign(SCENES, {
  "shift-up-light": { w: 760, h: 520, ...UP },
  "shift-up-dark": { w: 760, h: 520, theme: "dark", ...UP },
  "shift-up-narrow": { w: 380, h: 560, ...UP },
  "shift-down-light": { w: 760, h: 520, ...DOWN },
  "shift-down-dark": { w: 760, h: 520, theme: "dark", ...DOWN },
  "shift-down-narrow": { w: 380, h: 560, ...DOWN },
  "guide-modeline": { w: 760, h: 520, tab: "settings", game: true, moves: MOVES, mode: "guide", prefs: { mode: "guide" }, says: [her("l1", "今天我教你，下坏了我会拦一下。", 0, "opening", "line")] },
  // 小按钮：点了就收起来、下一局起用那一档（发给插件的 prefs）；下一局开始也收起来
  "shift-click": { w: 760, h: 520, ...UP, click: "#shift" },
  "shift-next": { w: 760, h: 520, ...UP, restart: true },
  "play-modenote": { w: 760, h: 520, tab: "settings", prefs: { level: "normal", adaptSeen: true }, scroll: "mode-note" },
});

lowerPriority();
const browser = await chromium.launch();
for (const [name, s] of Object.entries(SCENES)) {
  if (only && only !== name) continue;
  const page = await browser.newPage({ viewport: { width: s.w, height: s.h }, deviceScaleFactor: 2 });
  page.on("pageerror", (e) => console.error(name, "页面出错：", e.message));
  await page.goto(`${base}?theme=${s.theme ?? "light"}`);
  await page.evaluate(() => document.fonts.ready);
  const deliver = (msgs) => page.evaluate((ms) => ms.forEach((m) => window.__deliver(m)), msgs);
  await deliver([
    { type: "prefs", prefs: { ...PREFS, ...(s.prefs ?? {}), tab: s.tab ?? "settings" }, talkLevel: "normal" },
    s.stats ? { type: "stats", stats: { ...STATS.stats, ...s.stats } } : STATS,
    LEFT,
    { type: "adapt", game: "gomoku", rung: "G4", probe: false, guide: "G6", ...(s.plan ?? {}) },
    { type: "adapt", game: "xiangqi", rung: "X7", probe: false, guide: "X9", ...(s.xqPlan ?? {}) },
  ]);
  if (s.game) {
    const opts = s.xq ? { game: "xiangqi", ...s.xq } : { ...(s.mode ? { mode: s.mode } : {}), ...(s.you ? { you: s.you } : {}) };
    await page.evaluate(([mv, o]) => window.__boardGamesSetup(mv, o), [s.moves ?? MOVES, opts]);
    await deliver(s.says ?? []);
  }
  await deliver(s.after ?? []);
  if (s.click) await page.click(s.click);
  if (s.restart) await page.evaluate(() => window.__boardGamesSetup([], {}));
  if (s.drawer) await openSavedPage(page);
  // 象棋的设置项多，难度那一行在下面：滚到它
  if (s.scroll)
    await page.evaluate((id) => {
      // 只滚侧边栏（抽屉）里那一页，不动整个窗口
      const el = document.getElementById(id);
      let p = el.parentElement;
      while (p && !(p.scrollHeight > p.clientHeight && /auto|scroll/.test(getComputedStyle(p).overflowY))) p = p.parentElement;
      if (p) p.scrollTop += el.getBoundingClientRect().top - p.getBoundingClientRect().top - 8;
    }, s.scroll);
  await page.mouse.move(2, s.h - 2);
  await page.waitForTimeout(s.prefs?.adaptOffered ? 600 : 1500);
  await page.screenshot({ path: join(here, `${name}.png`) });
  const text = await page.evaluate(() => {
    const t = (sel) => [...document.querySelectorAll(sel)].map((e) => e.textContent.trim()).filter(Boolean);
    const vis = (sel) => [...document.querySelectorAll(sel)].filter((e) => e.offsetParent !== null);
    return {
      难度: t('[data-level]').map((x, k) => (document.querySelectorAll("[data-level]")[k].classList.contains("on") ? `[${x}]` : x)).join(" · "),
      点: document.getElementById("lv-adaptive").classList.contains("offer"),
      灰字: document.getElementById("level-note").textContent,
      成绩: document.getElementById("stats").textContent,
      上沿: vis("#status, #modeline").map((e) => e.textContent.trim()),
      最新: [...document.querySelectorAll("#feed > *")].map((e) => e.textContent.trim()).filter(Boolean).slice(-3),
      换成对弈: vis("#grad").map((e) => e.textContent.trim()),
      换一档: vis("#shift").map((e) => `${e.textContent.trim()}（${e.title}）`),
      玩法说明: document.getElementById("mode-note").textContent,
      发给插件的难度: (window.__sent.filter((m) => m.type === "prefs").at(-1) ?? { prefs: {} }).prefs.level ?? null,
      页: document.getElementById("card").dataset.page ?? null,
      棋缘: vis("#p-bond .bond-name, #p-bond h2, #p-bond .bond-u").map((e) => e.textContent.trim()),
      旧事: vis(".memo li .memo-t").map((e) => e.textContent.trim()),
      玩法: t("[data-mode]").map((x, k) => (document.querySelectorAll("[data-mode]")[k].classList.contains("on") ? `[${x}]` : x)).join(" · "),
    };
  });
  console.log(name, JSON.stringify(text));
  await page.close();
}
await browser.close();
server.close();
