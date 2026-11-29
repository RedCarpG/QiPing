// 五子棋「残局」（R1，docs/board-games/plan-done.md §9）的截图：题面、错第 2 次标点、演示、过关、休息提醒开的；浅色、深色、窄窗口、260 宽。
// node test/screens/shoot-puzzle.mjs [--only <名字>]（要 Playwright）。
// 和 shoot-primer.mjs 一样：本机小服务器放 web/，/_/window.js 是假的宿主；插件挑的题（puzzle 消息）直接喂给页面。
// 每张截完把图上实际的字（上沿、按钮、题面、她的话）和棋盘上的东西（下了哪几手、标的点、演示到第几手）打出来，结束报告里照抄、核对。
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { lowerPriority } from "./nice.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const here = dirname(fileURLToPath(import.meta.url));
const web = join(here, "..", "..", "web");
const i = process.argv.indexOf("--only");
const only = i > 0 ? process.argv[i + 1] : null;
const BANK = JSON.parse(readFileSync(join(web, "puzzles", "gomoku-win.json"), "utf8"));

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

const PREFS = { collapsed: false, tab: "primer", mode: "puzzle", level: "adaptive", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal" };
const LEFT = { type: "left", available: true, left: { round: 4, day: 71, dayMax: 100, low: false, ready: true, level: "normal" } };
const her = (id, text, kind = "moment", via = "line") => ({ type: "her", id, kind, text, via, done: true, turn: 0 });

/** 截图用的题：第 2 档、活三题、3 手（她有几种应法的那种）。 */
const P = BANK.find((p) => p.kind === "vct" && p.n === 3 && p.level === 2) ?? BANK.find((p) => p.kind === "vct");
const view = (p, brk = false) => ({ type: "puzzle", view: { level: p.level, done: 12, own: 9, total: BANK.length, puzzle: p, brk } });
/** 离子都远、不逼的一点（错着下的那一手）。 */
const QUIET = ["A8", "O8", "H1", "H15", "A1", "O15"];

const SCENES = {};
const ASK = { steps: [] };
// 错两次（下了不逼的闲着）：标出第一手
const MARK = { steps: [["quiet"], ["quiet"]] };
// 错三次：她摆一遍（摆完的样子）
const DEMO = { steps: [["quiet"], ["quiet"], ["quiet"], ["finishDemo"]] };
// 照主线做对：她说一句（台词）
const PASS = { steps: [["solveForTest"]], says: [her("p1", "嗯，一手不让。")] };
for (const [name, s] of Object.entries({ ask: ASK, mark: MARK, demo: DEMO, pass: PASS })) {
  SCENES[`puzzle-${name}-light`] = { w: 1080, h: 720, ...s };
  SCENES[`puzzle-${name}-dark`] = { w: 1080, h: 720, theme: "dark", ...s };
  SCENES[`puzzle-${name}-narrow`] = { w: 380, h: 560, ...s };
}
// 方向键移光标：从天元往右 2、往下 3 → 光标在 (9,10)（J5：列 J = 第 10 列从 A 数，行从下数第 5 行）
SCENES["puzzle-cursor-light"] = { w: 1080, h: 720, steps: [["key", "ArrowRight"], ["key", "ArrowRight"], ["key", "ArrowDown"], ["key", "ArrowDown"], ["key", "ArrowDown"]] };
SCENES["puzzle-mark-260"] = { w: 260, h: 520, ...MARK };
SCENES["puzzle-break"] = { w: 1080, h: 720, brk: true, steps: [] };
SCENES["puzzle-reduced"] = { w: 1080, h: 720, reduced: true, steps: [["quiet"], ["quiet"], ["quiet"]] };

// 键盘提示在棋盘下沿一条，和「下一步」那一行（棋盘上面）并存；侧边栏那句规矩默认收成一行
SCENES["v36-keys-puzzle"] = { w: 1200, h: 780, ...PASS };
SCENES["v36-keys-puzzle-ask"] = { w: 1200, h: 780, ...ASK };
SCENES["v36-keys-puzzle-narrow"] = { w: 380, h: 560, ...PASS };

lowerPriority();
const browser = await chromium.launch();
for (const [name, s] of Object.entries(SCENES)) {
  if (only && only !== name) continue;
  const page = await browser.newPage({ viewport: { width: s.w, height: s.h }, deviceScaleFactor: 2, reducedMotion: s.reduced ? "reduce" : "no-preference" });
  page.on("pageerror", (e) => console.error(name, "页面出错：", e.message));
  await page.goto(`${base}?theme=${s.theme ?? "light"}`);
  await page.evaluate(() => document.fonts.ready);
  const deliver = (msgs) => page.evaluate((ms) => ms.forEach((m) => window.__deliver(m)), msgs);
  await deliver([{ type: "prefs", prefs: PREFS, talkLevel: "normal" }, LEFT]);
  await page.evaluate((brk) => window.__boardGamesPrimer.puzzle(brk ? "break" : "page"), !!s.brk);
  const p = s.brk ? (BANK.find((x) => x.level === 1 && x.kind === "vcf" && x.n === 3) ?? P) : P;
  await deliver([view(p, !!s.brk)]);
  // 等页面里再证完（分片跑）
  await page.waitForFunction(() => window.__boardGamesPrimer.snapshot().state === "ready", null, { timeout: 10_000 });
  let q = 0;
  for (const [fn, arg] of s.steps) {
    if (fn === "key") {
      await page.evaluate(() => document.getElementById("board")?.focus());
      await page.keyboard.press(arg);
      continue;
    }
    if (fn === "quiet") {
      await page.evaluate((cell) => window.__boardGamesPrimer.test().tap(cell), QUIET[q++]);
      continue;
    }
    await page.evaluate((f) => window.__boardGamesPrimer.test()[f](), fn);
  }
  await deliver(s.says ?? []);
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
      侧边栏: t("#p-primer .e, #p-primer .lbl, #p-primer .pr-ask, #p-primer .pr-rule, #p-primer .pr-say, #p-primer .note"),
      下一步: t("#p-primer .nextstep, #boardnext"),
      底下一条: t("#oneline"),
      棋盘: { 题: snap.id, 执: snap.turn, 手数: snap.n, 第一手: snap.first, 已下: snap.played, 标点: snap.marks, 圈: snap.ring, 演示: snap.demo, 错: snap.errors, 再证: `${snap.checkMs} ms / ${snap.checkNodes} 节点` },
    };
  });
  console.log(name, JSON.stringify(text));
  await page.close();
}
await browser.close();
server.close();
