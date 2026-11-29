// 象棋启蒙（docs/primer.md §9）的截图：课表、一课里的小题（错第 2 次、标点那一步）、演示、收题过关、结业、第一次选象棋她问「会下吗」；
// 浅色、深色、窄窗口。node test/screens/shoot-primer.mjs [--only <名字>]（要 Playwright）。
// 和 shoot.mjs 一样：本机小服务器放 web/，/_/window.js 是假的宿主，插件会发的消息（偏好、启蒙的进度、她说的）直接喂给页面。
// 每张截完把图上实际的字（上沿、题面、她的话、小圆点、课表）和棋盘上的东西（局面、圈着的点、标的点、演示的子）打出来，结束报告里照抄、核对。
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

const PREFS = { collapsed: false, tab: "primer", mode: "primer", level: "adaptive", adaptOffered: true, adaptSeen: true, game: "xiangqi", talkLevel: "normal" };
const LEFT = { type: "left", available: true, left: { round: 4, day: 71, dayMax: 100, low: false, ready: true, level: "normal" } };
const her = (id, text, kind = "moment", via = "line") => ({ type: "her", id, kind, text, via, done: true, turn: 0 });
const T = new Date(2026, 10, 15, 21).getTime();
/** 学到第四课 · 炮的第 3 题；马考一道跳过了。 */
const MID = {
  type: "primer",
  game: "xiangqi",
  needAsk: false,
  view: {
    asked: "teach",
    lessons: { pan: { state: "done", own: 6, demo: 0 }, che: { state: "done", own: 5, demo: 1 }, ma: { state: "skipped" }, pao: { state: "learning" } },
    current: { lesson: "pao", puzzle: 2 },
    suggest: [],
    doneAt: null,
    examPassed: false,
  },
};
const ALL = Object.fromEntries(["pan", "che", "ma", "pao", "xs", "bing", "shuai", "jiang", "sha", "ju"].map((id) => [id, { state: id === "ma" ? "skipped" : "done" }]));
const DONE = { type: "primer", game: "xiangqi", needAsk: false, view: { asked: "teach", lessons: ALL, current: null, suggest: [], doneAt: T, examPassed: false } };

/** 场景：steps 是在页面里依次做的（window.__boardGamesPrimer 的那几个）。 */
const LIST = { data: MID, steps: [["open"]], says: [her("l1", "上次学到第四课 · 炮，接着来？")] };
// 第三课 · 马第 3 题「点挡着它的子」：先点了那个红兵（它不在马腿上），再点了旁边一格——错第 2 次，标出马腿那一格
const MARK = { data: MID, steps: [["open", 2], ["jump", 2], ["tap", "c3"], ["tap", "d3"]] };
// 第九课 · 杀收题「两步杀」：错了三次，她摆一遍（摆完的样子：1 你、2 她、3 你）
const DEMO = { data: MID, steps: [["open", 8], ["jump", 6], ["move", "a1", "a9"], ["move", "a1", "a9"], ["move", "a1", "a9"], ["finishDemo"]] };
// 第二课 · 车收题：吃掉没人保护的那个卒，对了；她说一声（台词），这一课的小圆点
const PASS = { data: MID, steps: [["open", 1], ["jump", 5], ["move", "b4", "g4"]], says: [her("l2", "嗯。")] };
// 结业：第十课那一盘下完回来，课表都学过了；她那一句（模型说的）
const GRAD = { data: DONE, steps: [["open"]], says: [her("t3", "……学完了。以后下指点局，我在旁边看着你。", "ending", "model")] };
const ASK = { data: { ...MID, needAsk: true, view: { ...MID.view, asked: null, lessons: {}, current: null } }, prefs: { mode: "play", tab: "game" }, steps: [["ask"]], says: [her("l1", "……你会下象棋吗？", "primer-ask-xq")] };

const SCENES = {};
for (const [name, s] of Object.entries({ list: LIST, mark: MARK, demo: DEMO, pass: PASS, graduate: GRAD })) {
  SCENES[`primer-${name}-light`] = { w: 1080, h: 720, ...s };
  SCENES[`primer-${name}-dark`] = { w: 1080, h: 720, theme: "dark", ...s };
  SCENES[`primer-${name}-narrow`] = { w: 380, h: 560, ...s };
}
SCENES["primer-mark-drawer"] = { w: 380, h: 560, drawer: true, ...MARK };
SCENES["primer-mark-260"] = { w: 260, h: 520, ...MARK };
SCENES["primer-ask"] = { w: 1080, h: 720, ...ASK };
SCENES["primer-reduced"] = { w: 1080, h: 720, reduced: true, ...DEMO, steps: DEMO.steps.slice(0, -1) };

lowerPriority();
const browser = await chromium.launch();
for (const [name, s] of Object.entries(SCENES)) {
  if (only && only !== name) continue;
  const page = await browser.newPage({ viewport: { width: s.w, height: s.h }, deviceScaleFactor: 2, reducedMotion: s.reduced ? "reduce" : "no-preference" });
  page.on("pageerror", (e) => console.error(name, "页面出错：", e.message));
  await page.goto(`${base}?theme=${s.theme ?? "light"}`);
  await page.evaluate(() => document.fonts.ready);
  const deliver = (msgs) => page.evaluate((ms) => ms.forEach((m) => window.__deliver(m)), msgs);
  await deliver([{ type: "prefs", prefs: { ...PREFS, ...(s.prefs ?? {}) }, talkLevel: "normal" }, LEFT, s.data]);
  for (const [fn, ...args] of s.steps) {
    if (fn === "jump") {
      // 跳到这一课的第 n 题（前面几道做对）
      await page.evaluate((n) => {
        const P = window.__boardGamesPrimer;
        while (P.snapshot().index < n) {
          const snap = P.snapshot();
          if (snap.phase === "try" || snap.phase === "puzzle") P.solveForTest();
          P.next();
        }
      }, args[0]);
      continue;
    }
    await page.evaluate(([f, a]) => window.__boardGamesPrimer[f](...a), [fn, args]);
  }
  await deliver(s.says ?? []);
  if (s.drawer) await openSavedPage(page);
  await page.mouse.move(2, s.h - 2);
  await page.waitForTimeout(s.reduced ? 300 : 900);
  await page.screenshot({ path: join(here, `${name}.png`) });
  const text = await page.evaluate(() => {
    const vis = (sel) => [...document.querySelectorAll(sel)].filter((e) => e.offsetParent !== null);
    const t = (sel) => vis(sel).map((e) => e.textContent.trim()).filter(Boolean);
    const snap = window.__boardGamesPrimer.snapshot();
    return {
      上沿: t("#status, #modeline"),
      按钮: t(".strip .acts button").filter((x) => x !== "×"),
      页: document.getElementById("card").dataset.page ?? null,
      棋盘上面: t("#pq"),
      侧边栏: t("#p-primer .e, #p-primer .lbl, #p-primer .pr-ask, #p-primer .pr-say, #p-primer .pr-goal, #p-primer .pr-talk p, #p-primer .pr-opts button"),
      下一步: t("#p-primer .nextstep, #boardnext"),
      小圆点: vis(".pr-dots").map((e) => e.getAttribute("aria-label")),
      课表: t(".pr-row .pr-pick").map((x) => x.replace(/\s+/g, " ")),
      课表按钮: t(".pr-row .pr-acts button, .pr-foot button"),
      课表上面: t(".primer-list .pr-note"),
      底下一条: t("#oneline"),
      问: t("#primer-ask span, #primer-ask button"),
      对局页: t("#feed .her, #feed > *").slice(-2),
      棋盘: snap.fen ? { 局面: snap.fen.split(" ")[0], 题: snap.puzzle, 圈着: snap.show, 标点: snap.marks, 演示: snap.demo } : null,
    };
  });
  console.log(name, JSON.stringify(text));
  await page.close();
}
await browser.close();
server.close();
