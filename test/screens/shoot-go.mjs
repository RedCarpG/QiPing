// 围棋启蒙（docs/primer.md §3）和 G2 指点局（docs/go.md §3.2、§4.2）的截图：课表、第一课 · 气一题、第五课 · 眼错第 2 次标点、
// 第六课 · 活演示、结业、第一次选围棋她问「会下吗」、指点局拦一手（「确定吗？」+ 理由）和侧边栏形势块；浅色、深色、窄窗口。
// node test/screens/shoot-go.mjs [--only <名字>]（要 Playwright）。和 shoot-primer.mjs 一样：本机小服务器放 web/，假的宿主，
// 插件会发的消息直接喂给页面。每张截完把图上实际的字和棋盘上的东西打出来（结束报告里照抄、核对）。
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { cellOf, coordName } from "../../web/go-rules.js";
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

const PREFS = { collapsed: false, tab: "primer", mode: "primer", level: "normal", adaptSeen: true, game: "go", goSize: 9, goHandicap: 0, talkLevel: "normal" };
const LEFT = { type: "left", available: true, left: { round: 4, day: 71, dayMax: 100, low: false, ready: true, level: "normal" } };
const her = (id, text, kind = "moment", via = "line") => ({ type: "her", id, kind, text, via, done: true, turn: 0 });
const T = new Date(2026, 10, 16, 21).getTime();
/** 学到第五课 · 眼；第三课考一道跳过了。 */
const MID = {
  type: "primer",
  game: "go",
  needAsk: false,
  view: {
    asked: "teach",
    lessons: { qi: { state: "done", own: 6, demo: 0 }, ti: { state: "done", own: 5, demo: 1 }, jin: { state: "skipped" }, jie: { state: "done", own: 4, demo: 1 }, yan: { state: "learning" } },
    current: { lesson: "yan", puzzle: 1 },
    suggest: [],
    doneAt: null,
    examPassed: false,
  },
};
const ALL = Object.fromEntries(["qi", "ti", "jin", "jie", "yan", "huo", "shu", "ju"].map((id) => [id, { state: id === "jin" ? "skipped" : "done" }]));
const DONE = { type: "primer", game: "go", needAsk: false, view: { asked: "teach", lessons: ALL, current: null, suggest: [], doneAt: T, examPassed: false } };
const FRESH = { type: "primer", game: "go", needAsk: false, view: { asked: "teach", lessons: {}, current: null, suggest: [], doneAt: null, examPassed: false } };
const c = (n) => cellOf(n, 9);

const LIST = { data: MID, steps: [["open"]], says: [her("l1", "上次学到第五课 · 眼，接着来？")] };
// 第一课 · 气，试试看：点了三口气（E6、D5、F5），还没按「好了」
const QI = { data: FRESH, steps: [["open", 0], ["tap", "E6"], ["tap", "D5"], ["tap", "F5"]] };
// 第五课 · 眼第 2 题「点出真眼」：第一次点了 A9、C9（C9 是假眼），第二次只点 C9——错第 2 次，标出 A9、C9
const MARK = { data: MID, steps: [["open", 4], ["jump", 1], ["tap", "A9"], ["tap", "C9"], ["submit"], ["tap", "C9"], ["submit"]] };
// 第六课 · 活，试试看「直三，黑先杀」：下了 B9、D9、B9（都错），第 3 次她摆一遍（摆完的样子）
const DEMO = { data: MID, steps: [["open", 5], ["tap", "B9"], ["tap", "D9"], ["tap", "D9"], ["finishDemo"]] };
// 结业：第八课那一盘下完回来，课表都学过了；她那一句（模型说的）
// 第一课 · 气，试试看：四口气都点了、按了「好了」——做对了，「下一题 →」在她的话正下方，棋盘边上「做对了 · 回车 下一题」
const RIGHT = { data: FRESH, steps: [["open", 0], ["tap", "E6"], ["tap", "D5"], ["tap", "F5"], ["tap", "E4"], ["submit"]] };
// 第一课 · 气做完最后一题（收题）、往下：这一课学完了，「下一课 →」
const LESSON = { data: FRESH, steps: [["open", 0], ["jump", 5], ["solveForTest"], ["next"]], says: [her("l3", "嗯。气数清楚了，下一课讲提。")] };
// 第五课 · 眼第 2 题「点出真眼」：点了两个点（A9、C9），还没按——「好了」亮着，回车也是它
const EYE = { data: MID, steps: [["open", 4], ["jump", 1], ["tap", "A9"], ["tap", "C9"]] };
const GRAD = { data: DONE, steps: [["open"]], says: [her("t3", "……学完了。以后下指点局，我在旁边看着你。", "ending", "model")] };
const ASK = { data: { ...FRESH, needAsk: true, view: { ...FRESH.view, asked: null } }, prefs: { mode: "play", tab: "game" }, steps: [["ask"]], says: [her("l1", "……你会下围棋吗？", "moment")] };
// 指点局：黑 C3–C5 被叫吃（白 B3–B5、C6、D5、D4、C2 围着），你想在 D3 往外长——征子逃不掉，拦一下
const GUIDE_MOVES = ["C3", "B3", "C4", "B4", "C5", "B5", "G9", "C6", "H9", "D5", "J9", "D4", "J8", "C2"].map(c);
const GUIDE = { guide: true, prefs: { mode: "guide", tab: "game" }, try: "D3", says: [her("c1", "确定吗？", "moment")] };
// 13 路对弈：形势块只给方向
const PLAY13 = { guide: true, prefs: { mode: "play", tab: "game", goSize: 13, level: "normal" }, moves13: true };

const SCENES = {};
// 启蒙的宽窗口照默认窗口 1080 × 720；窄窗口 380 × 560
for (const [name, s] of Object.entries({ list: LIST, qi: QI, mark: MARK, demo: DEMO, right: RIGHT, lesson: LESSON, eye: EYE, graduate: GRAD })) {
  SCENES[`go-primer-${name}-light`] = { w: 1080, h: 720, ...s };
  SCENES[`go-primer-${name}-dark`] = { w: 1080, h: 720, theme: "dark", ...s };
  SCENES[`go-primer-${name}-narrow`] = { w: 380, h: 560, ...s };
}
SCENES["go-primer-mark-260"] = { w: 260, h: 520, ...MARK };
SCENES["go-primer-ask"] = { w: 1080, h: 720, ...ASK };
SCENES["go-primer-reduced"] = { w: 1080, h: 720, reduced: true, ...DEMO, steps: DEMO.steps.slice(0, -1) };
SCENES["go-guide-slip-light"] = { w: 760, h: 520, ...GUIDE };
SCENES["go-guide-slip-dark"] = { w: 760, h: 520, theme: "dark", ...GUIDE };
SCENES["go-guide-slip-narrow"] = { w: 380, h: 560, drawer: false, ...GUIDE };
SCENES["go-play-13"] = { w: 760, h: 520, ...PLAY13 };

lowerPriority();
const browser = await chromium.launch();
for (const [name, s] of Object.entries(SCENES)) {
  if (only && only !== name) continue;
  const page = await browser.newPage({ viewport: { width: s.w, height: s.h }, deviceScaleFactor: 2, reducedMotion: s.reduced ? "reduce" : "no-preference" });
  page.on("pageerror", (e) => console.error(name, "页面出错：", e.message));
  await page.goto(`${base}?theme=${s.theme ?? "light"}`);
  await page.evaluate(() => document.fonts.ready);
  const deliver = (msgs) => page.evaluate((ms) => ms.forEach((m) => window.__deliver(m)), msgs);
  await deliver([{ type: "prefs", prefs: { ...PREFS, ...(s.prefs ?? {}) }, talkLevel: "normal" }, LEFT, ...(s.data ? [s.data] : [])]);
  if (s.guide) {
    const moves = s.moves13 ? ["D4", "K10", "C10", "K4", "G7", "F3", "J3"].map((n) => cellOf(n, 13)) : GUIDE_MOVES;
    await page.evaluate(([m, p]) => window.__boardGamesGo.setup(m, p), [moves, s.prefs]);
    // 等分析算完（形势块有数）
    await page.waitForFunction(() => {
      const g = window.__boardGamesGo.snapshot();
      return g.trend !== null && g.trend.k === g.moves;
    }, null, { timeout: 60000 });
    if (s.try) await page.evaluate((cell) => window.__boardGamesGo.try(cell), c(s.try));
  }
  for (const [fn, ...args] of s.steps ?? []) {
    if (fn === "jump") {
      await page.evaluate((n) => {
        const P = window.__boardGamesPrimer;
        while (P.snapshot().index < n) {
          const snap = P.snapshot();
          if (snap.phase === "try" || snap.phase === "puzzle") P.test().solveForTest();
          P.test().next();
        }
      }, args[0]);
      continue;
    }
    if (fn === "open") {
      await page.evaluate((a) => window.__boardGamesPrimer.open(a[0], "go"), args);
      continue;
    }
    if (fn === "ask") {
      await page.evaluate(() => window.__boardGamesPrimer.ask("go"));
      continue;
    }
    await page.evaluate(([f, a]) => window.__boardGamesPrimer.test()[f](...a), [fn, args]);
  }
  await deliver(s.says ?? []);
  if (s.drawer) await openSavedPage(page);
  await page.mouse.move(2, s.h - 2);
  await page.waitForTimeout(s.reduced ? 300 : 900);
  await page.screenshot({ path: join(here, `${name}.png`) });
  const text = await page.evaluate(() => {
    const vis = (sel) => [...document.querySelectorAll(sel)].filter((e) => e.offsetParent !== null);
    const t = (sel) => vis(sel).map((e) => e.textContent.trim()).filter(Boolean);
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
      底下一条: t("#oneline"),
      问: t("#primer-ask button"),
      对局页: t("#gopanel .go-head, #gopanel .go-line, #feed > *").slice(-8),
      小笺: t("#slip .slip-say, #slip button"),
      快捷: t("#quick button"),
    };
  });
  const board = await page.evaluate(() => {
    const k = window.__boardGames?.()?.kind;
    if (k !== "go") return null;
    const P = window.__boardGamesPrimer.snapshot();
    const G = window.__boardGamesGo.snapshot();
    return { primer: P.mode === "list" ? null : { 题: P.puzzle, 标点: P.marks, 标片: P.area, 点了: P.picked, 演示: P.demo, 闪: P.flash, 局面: P.board }, go: { cells: G.cells, size: G.size, slip: G.slip, trend: G.trend, hints: G.hints } };
  });
  const art = (cells, n) => (cells ? Array.from({ length: n }, (_, y) => `${String(n - y).padStart(2)} ${cells.slice(y * n, y * n + n).map((v) => ".XO"[v]).join("")}`).join(" | ") : null);
  const out = { ...text };
  if (board?.primer?.局面) out.题面局面 = art(board.primer.局面, 9);
  if (board?.primer) Object.assign(out, { 题: board.primer.题, 标点: board.primer.标点, 标片: board.primer.标片, 点了: board.primer.点了, 演示: board.primer.演示, 闪: board.primer.闪 });
  if (s.guide && board?.go) Object.assign(out, { 对局局面: art(board.go.cells, board.go.size), 拦: board.go.slip, 形势: board.go.trend });
  console.log(name, JSON.stringify(out));
  await page.close();
}
await browser.close();
server.close();
void coordName;
