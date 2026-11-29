// 「上沿太挤」静帧：四个场景 × 三档宽度 × 浅深色，
// 现在的样子和收出来的几个方案（临时叠层，web/ 一个字没改），每张都量能拖的、可点的、出没出窗口、截没截字。
//   NODE_PATH=<playwright 和 esbuild 的 node_modules> node test/screens/shoot-a2-bar.mjs --out <目录> --fonts <整套字体目录> [--only now,one] [--theme light]
//   方案（--only）：now 现在 · one 一 · two 二 · fine 一的美术细图（叠层在 a2-bar-draw.mjs）· scene 画面方向（a2-bar-scene.mjs）· ta / tb / menu / taopen / tbopen 整窗一张棋桌（a2-table-draw.mjs）
//   场景：play 对弈（手动档「认真」、她提议换一档）· review 复盘 · puzzle 残局 · journey 游历关主关 · go 围棋 9 路 · xiangqi 象棋 · primer 启蒙（--scenes 挑）
//   --sizes wide:1200x900,mid:760x520,narrow:380x600（自己挑窗口大小，不给是 1200×780 · 760×520 · 380×600）；方案 psettingsend、pbondend（菜单点进设置、棋缘再滚到底）
//   出：<方案>-<主题>-<场景>-<宽>.png、每个方案每个主题一张拼图 bar2-<方案>-<主题>.png（四行场景 × 三列宽度）、bar2-measure.json
//   要 Playwright、esbuild（游历编 src/journey.ts）、Python + Pillow；--fonts 同 shoot-a2-picks（MaShanZheng、ZhiMangXing）。
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { existsSync, readFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { dirname, extname, join, normalize, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { launchBrowser } from "./launch.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(join(here, "..", ".."));
const web = join(root, "web");
const args = process.argv.slice(2);
const opt = (k) => {
  const i = args.indexOf(`--${k}`);
  return i < 0 ? null : args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : true;
};
const OUT = resolve(typeof opt("out") === "string" ? opt("out") : join(tmpdir(), "qiping-a2-bar"));
const ONLY = typeof opt("only") === "string" ? opt("only").split(",") : null;
const THEMES = typeof opt("theme") === "string" ? opt("theme").split(",") : ["light", "dark"];
const SCN = typeof opt("scenes") === "string" ? opt("scenes").split(",") : null;
const FONTS = typeof opt("fonts") === "string" ? resolve(opt("fonts")) : null;
mkdirSync(OUT, { recursive: true });

const FAKE = `
  const q = new URLSearchParams(location.search);
  if (q.get("theme") === "dark") document.documentElement.dataset.theme = "dark";
  window.__sent = [];
  window.cirra = { send: (m) => window.__sent.push(m), onMessage: (fn) => { window.__deliver = fn; }, drag() {}, close() {}, onPause() {}, onResume() {} };
`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".json": "application/json", ".svg": "image/svg+xml", ".ttf": "font/ttf" };
const server = createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/_/window.js") return res.writeHead(200, { "content-type": "text/javascript" }).end(FAKE);
  if (url.pathname.startsWith("/_a2/") && FONTS) {
    const f = join(FONTS, url.pathname === "/_a2/big.ttf" ? "ZhiMangXing_400Regular.ttf" : "MaShanZheng_400Regular.ttf");
    return res.writeHead(200, { "content-type": "font/ttf" }).end(readFileSync(f));
  }
  const file = normalize(join(web, url.pathname === "/" ? "index.html" : url.pathname));
  if (!file.startsWith(web) || !existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(readFileSync(file));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}/`;

const { at15, g9, xq } = await import(pathToFileURL(join(web, "debug-scenes.js")).href);
const GOMOKU = ["H8", "H9", "I7", "G9", "G7", "I9", "J6", "F9", "K5", "G10", "I10", "F11"].map(at15);
const PREFS = { collapsed: false, tab: "game", mode: "play", level: "adaptive", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", goSize: 9, goHandicap: 0, afterTalk: true };
const LEFT = { type: "left", available: true, left: { round: 4, day: 71, dayMax: 100, low: false, ready: true, level: "normal" } };
const her = (id, text, turn, kind = "moment", via = "model") => ({ type: "her", id, kind, text, via, done: true, turn });
const SAYS = [her("c", "开局还算稳，你这手挂得早了点。", 2), her("d", "先手在我这儿，我往中间压一压，看你怎么应。", 5), her("b", "这一手有点意思。", 8)];
const BANK = JSON.parse(readFileSync(join(web, "puzzles", "gomoku-win.json"), "utf8"));
const PZ = BANK.find((p) => p.kind === "vct" && p.n === 3 && p.level === 2) ?? BANK.find((p) => p.kind === "vct");
const PUZZLE = { type: "puzzle", view: { level: PZ.level, done: 12, own: 9, total: BANK.length, puzzle: PZ, brk: false } };

// 棋缘、棋谱本、棋录（同 shoot-a2-picks；整窗棋桌的菜单页要用）
const BOND = {
  type: "bond",
  bond: { stage: 3, name: "老对手", line: "她开始记你赢她的那几盘了。", unlocked: ["镜子局：她整盘用你的下法", "三局两胜：开新局时「细则」里能开", "快棋：每手限时，开新局时「细则」里能开"], ids: [], more: true },
  items: [
    { id: "m7", date: "11-15", text: "第 31 手翻盘，她到现在不服", kind: "chou", tag: "仇", game: "gomoku", rec: "20261115-210000-abcd" },
    { id: "m6", date: "11-12", text: "你第一次在「全力以赴」赢她", kind: "en", tag: "恩", game: "xiangqi", rec: "20261112-203000-0c1d" },
    { id: "m5", date: "11-10", text: "她教你「金鸡独立」那手，你第二盘就用上了", kind: "shi", tag: "师", game: "xiangqi", rec: null },
  ],
  openings: [],
};
const ALBUM = {
  type: "album",
  list: [
    { id: "20261115-210000-abcd", game: "gomoku", date: "11-15", result: "你赢", why: "第 31 手翻盘" },
    { id: "20261112-203000-0c1d", game: "xiangqi", date: "11-12", result: "你赢", why: "第一次在「全力以赴」赢她" },
  ],
  counts: { gomoku: 1, go: 0, xiangqi: 1 },
  offer: null,
};
const ROW = (id, game, result, turns, extra = {}) => ({ id, game, startedAt: Date.parse("2026-11-20T20:00:00") - turns * 3600e3, mode: "play", level: "normal", you: game === "xiangqi" ? "red" : "black", result, turns, herSaid: 5, youAsked: 1, reviewed: false, ...extra });
const RECORDS = {
  type: "records",
  offset: 0,
  total: 46,
  rows: [ROW("r1", "gomoku", "you", 31), ROW("r2", "xiangqi", "her", 58, { level: "adaptive" }), ROW("r3", "go", "her", 81, { size: 9 }), ROW("r4", "gomoku", "her", 22, { mode: "coach" }), ROW("r5", "xiangqi", "draw", 120), ROW("r6", "gomoku", "you", 45, { reviewed: true })],
};

const SCENES = {
  play: { label: "对弈（认真 · 她提议换一档）", prefs: { level: "normal" }, steps: [["setup", GOMOKU, { you: "black" }], ["msg", ...SAYS, { type: "shift-offer", game: "gomoku", level: "hard" }, BOND, ALBUM, RECORDS]] },
  review: { label: "复盘", steps: [["setup", GOMOKU, { you: "black" }], ["msg", ...SAYS], ["end", { youResigned: true }], ["wait", 9000], ["click", "#act1"], ["wait", 2000], ["click", "#act1"], ["click", "#act1"]] },
  puzzle: { label: "残局", prefs: { mode: "puzzle", tab: "primer", level: "adaptive" }, steps: [["eval", "window.__boardGamesPrimer.puzzle('page')"], ["msg", PUZZLE]] },
  journey: { label: "游历 · 关主关", journey: true },
  xiangqi: { label: "象棋（各吃了一个子）", prefs: { game: "xiangqi" }, steps: [["setup", "h2e2 h7h3 i0i1 a6a5 i1h1 a5a4 h1h3 b7b0".split(" ").map((t) => xq(t)), { game: "xiangqi" }], ["msg", her("e", "吃我炮？那你的马也别想要了。", 8)]] },
  primer: { label: "启蒙 · 围棋第一课", prefs: { game: "go" }, steps: [["eval", "window.__boardGamesPrimer.open(0, 'go')"]] },
  go: {
    label: "围棋 9 路",
    prefs: { game: "go" },
    steps: [["setup", [[2, 2], [6, 2], [2, 4], [6, 4], [2, 6], [6, 6], [3, 3], [5, 3], [3, 5], [5, 5], [4, 2], [4, 6], [3, 4], [5, 4], [2, 3], [6, 3], [2, 5], [6, 5], [1, 4], [7, 4]].map(([x, y]) => g9(x, y)), { game: "go", size: 9 }], ["msg", her("g", "九路小，开局就得抢要点。", 3)]],
  },
};
// --sizes wide:1200x900,mid:760x520,narrow:380x600（主线打开大小最大 1200 × 900；不给就是下面三档）
const WIDTHS = typeof opt("sizes") === "string" ? opt("sizes").split(",").map((t) => { const [k, wh] = t.split(":"); const [w, h] = wh.split("x").map(Number); return [k, w, h]; }) : [["wide", 1200, 780], ["mid", 760, 520], ["narrow", 380, 600]];
const PLANS = { now: "现在", chatopen: "点开对话记录", esc: "按 Esc：菜单", pnew: "菜单 · 新局", ptalk: "菜单 · 和她说话", preview: "菜单 · 复盘", pold: "菜单 · 棋录", pbond: "菜单 · 棋缘", psettings: "菜单 · 设置", psettingsend: "菜单 · 设置（滚到底）", pbondend: "菜单 · 棋缘（滚到底）", one: "一 题签 + 盘下一行", two: "二 一行，只放这个场景用的", fine: "一 美术细图", scene: "画面：盘放大、按钮进画面、棋罐", ta: "甲 桌上的物件", tb: "乙 一轴竖幅", menu: "Esc 菜单（册页）", taopen: "甲 点开她的笺", tbopen: "乙 展开竖幅", tc: "乙′ 字写在桌上", tcsay: "乙′ 她刚说话", tcmenu: "乙′ Esc 菜单（墨色蒙层）", tcnew: "乙′ 菜单 · 新局", tclog: "乙′ 菜单 · 棋录", tcbond: "乙′ 菜单 · 棋缘", tcset: "乙′ 菜单 · 设置", tctalk: "乙′ 和她说话" };

// ---- 游历（同 shoot-a2-picks）----
let J = null;
let jtmp = null;
let SEED = 7;
if (!SCN || SCN.includes("journey")) {
  const esbuild = require("esbuild");
  jtmp = mkdtempSync(join(root, ".a2bar-"));
  process.on("exit", () => rmSync(jtmp, { recursive: true, force: true }));
  await esbuild.build({ entryPoints: [join(root, "src", "journey.ts")], bundle: true, format: "esm", platform: "node", outfile: join(jtmp, "journey.mjs"), logLevel: "silent" });
  J = await import(pathToFileURL(join(jtmp, "journey.mjs")).href);
  SEED = (() => {
    for (let s = 1; s < 5000; s++) {
      const d = J.emptyJourney();
      d.stats = { ...d.stats, walked: 2, cleared: 1, seriousMax: 2 };
      (J.handle(d, { type: "journey-start", serious: 0 }, { at: 0, stage: 1, seed: () => s }), J.handle(d, { type: "journey-pick", id: null, drop: null }, { at: 0, stage: 1, seed: () => s }));
      const r = d.active;
      if (r.boss.id === "tease" && r.map.layers[1].some((n) => n.type === "game") && r.map.layers.flat().some((n) => n.type === "tea") && r.map.layers[2].length === 3) return s;
    }
    return 7;
  })();
}
const { nodeById } = await import(pathToFileURL(join(web, "journey", "map.js")).href);
let said = 0;
const jher = (text, kind = "moment") => ({ type: "her", id: `j${++said}`, kind, text, via: "model", done: true, turn: 0 });
const JPREFS = { collapsed: false, tab: "primer", mode: "journey", level: "adaptive", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal" };

async function journey(page) {
  const d = J.emptyJourney();
  d.stats = { ...d.stats, walked: 2, cleared: 1, seriousMax: 2 };
  d.unlocked = ["overline", "shallow", "yourRenju"];
  const o = { at: 1_700_000_000_000, stage: 1, seed: () => SEED };
  const deliver = (msgs) => page.evaluate((ms) => ms.forEach((m) => window.__deliver(m)), msgs);
  const push = () => deliver([{ type: "journey", view: { ...J.journeyView(d, 1), last: null } }]);
  const pump = async () => {
    for (let k = 0; k < 20; k++) {
      const sent = await page.evaluate(() => window.__sent.splice(0));
      const js = sent.filter((m) => typeof m.type === "string" && m.type.startsWith("journey-"));
      if (!js.length) break;
      for (const m of js) {
        const msg = J.parseJourneyMsg(m);
        if (msg) J.handle(d, msg, o);
      }
      await push();
      await page.clock.runFor(60);
    }
  };
  const call = (fn, ...a) => page.evaluate(([f, x]) => window.__boardGamesPrimer.test()[f](...x), [fn, a]);
  await deliver([{ type: "prefs", prefs: JPREFS, talkLevel: "normal" }, LEFT]);
  await push();
  await page.evaluate(() => window.__boardGamesPrimer.journey());
  await pump();
  (J.handle(d, { type: "journey-start", serious: 0 }, o), J.handle(d, { type: "journey-pick", id: null, drop: null }, o));
  const run = d.active;
  const path = [];
  let at = run.map.layers[0][0];
  path.push(at.id);
  for (let l = 1; l < 5; l++) {
    at = nodeById(run.map, at.next[0]);
    path.push(at.id);
  }
  d.active = { ...run, at: at.id, path, phase: "map", offer: null, level: null, cards: ["first", "shallow"], passed: path.map((id) => ({ node: id, type: nodeById(run.map, id).type, ms: 150_000, attempt: 1 })), playMs: path.length * 150_000 };
  await push();
  await call("choose", d.active.map.layers[5][0].id);
  await pump();
  for (let k = 0; k < 200; k++) {
    const ok = await page.evaluate(() => {
      const s = window.__boardGamesPrimer.snapshot();
      return !!(s.level && (s.level.state === "ready" || s.level.state === "over"));
    });
    if (ok) break;
    await page.clock.runFor(100);
  }
  await call("setup", ["I9", "G7", "J10"]);
  await pump();
  await deliver([jher("这盘我挖了几个坑……嘻，小心脚下。")]);
}

/** 量（在页面里跑）：能拖的 = #bar（方案里另标了 data-a2drag 的也算）上不是按钮的地方，取最长一段；
 *  可点的 = 看得见的按钮（上沿、叠层的 data-a2act 行）；出了窗口、文字截了（scrollWidth > clientWidth）都记下。 */
function measure() {
  const vis = (e) => {
    const r = e.getBoundingClientRect();
    const cs = getComputedStyle(e);
    return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none" && !e.closest("[hidden]");
  };
  const zones = [document.getElementById("bar"), ...document.querySelectorAll("[data-a2drag]")].filter(vis);
  const btnSel = "button, input, textarea, select, a, [data-no-drag]";
  const drag = zones.map((z) => {
    const B = z.getBoundingClientRect();
    const xs = [...z.querySelectorAll(btnSel)].filter(vis).map((e) => e.getBoundingClientRect()).filter((r) => r.top < B.bottom && r.bottom > B.top).map((r) => [Math.max(B.left, r.left), Math.min(B.right, r.right)]).sort((a, b) => a[0] - b[0]);
    const free = [];
    let x = B.left;
    for (const [a, b] of xs) {
      if (a > x) free.push(a - x);
      x = Math.max(x, b);
    }
    if (B.right > x) free.push(B.right - x);
    return { id: z.id || z.dataset.a2drag, w: Math.round(B.width), h: Math.round(B.height), longest: Math.round(Math.max(0, ...free)), total: Math.round(free.reduce((s, v) => s + v, 0)) };
  });
  const btns = [...document.querySelectorAll("#bar button, #nline button, .nline button, [data-a2act] button, button[data-a2act]")].filter(vis);
  const hits = btns.map((e) => {
    const r = e.getBoundingClientRect();
    return { t: (e.getAttribute("aria-label") || e.textContent).trim().replace(/\s+/g, " ").slice(0, 14), w: Math.round(r.width), h: Math.round(r.height), off: r.right > innerWidth + 1 || r.left < -1 ? 1 : 0, clip: e.scrollWidth > e.clientWidth + 1 ? 1 : 0 };
  });
  const texts = [...document.querySelectorAll("#bar #status, #bar #modeline, #nstatus, [data-a2text]")].filter(vis).map((e) => ({ t: e.textContent.trim().slice(0, 30), clip: e.scrollWidth > e.clientWidth + 1 ? 1 : 0 }));
  return { drag, hits, texts, minH: Math.min(99, ...hits.map((h) => h.h)) };
}

const { browser, gpu, renderer } = await launchBrowser(chromium, { lit: true });
console.error("renderer", gpu ? renderer : "(软件渲染)");
const DRAW = (await import(pathToFileURL(join(here, "a2-bar-draw.mjs")).href + `?${Date.now()}`)).DRAW;
const SCENE = (await import(pathToFileURL(join(here, "a2-bar-scene.mjs")).href)).scene;
const TABLE = (await import(pathToFileURL(join(here, "a2-table-draw.mjs")).href)).table;
const TABLES = ["ta", "tb", "menu", "taopen", "tbopen"];
const VEIL = (await import(pathToFileURL(join(here, "a2-veil-draw.mjs")).href)).veil;
const VEILS = ["tc", "tcsay", "tcmenu", "tcnew", "tclog", "tcbond", "tcset", "tctalk"];
const MEASURE = [];

for (const plan of Object.keys(PLANS)) {
  if (ONLY && !ONLY.includes(plan)) continue;
  for (const theme of THEMES) {
    const grid = [];
    for (const [sn, s] of Object.entries(SCENES)) {
      if (SCN && !SCN.includes(sn)) continue;
      const row = [];
      for (const [wk, w, h] of WIDTHS) {
        const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
        page.on("pageerror", (e) => console.error(plan, sn, wk, e.message));
        const t0 = new Date("2026-11-22T12:00:00");
        await page.clock.install({ time: t0 });
        await page.clock.pauseAt(new Date(t0.getTime() + 1000));
        await page.addInitScript(() => {
          let a = 20261124;
          Math.random = () => ((a = (a + 0x6d2b79f5) | 0), (((a ^ (a >>> 15)) * (1 | a)) >>> 0) / 4294967296);
        });
        await page.goto(`${base}?litq=low${theme === "dark" ? "&theme=dark" : ""}`);
        await page.addStyleTag({ content: "*, *::before, *::after { transition: none !important; }" });
        if (FONTS)
          await page.addStyleTag({
            content: `@font-face{font-family:"A2 Brush";src:url(/_a2/brush.ttf) format("truetype");font-display:block}
@font-face{font-family:"BG Big";src:url(/_a2/big.ttf) format("truetype");font-display:block;unicode-range:U+4E00-9FFF}`,
          });
        await page.waitForFunction(() => !!window.__deliver);
        const deliver = (list) => page.evaluate((ms) => ms.forEach((m) => window.__deliver(m)), list);
        if (s.journey) await journey(page);
        else {
          await deliver([{ type: "prefs", prefs: { ...PREFS, ...(s.prefs ?? {}) }, talkLevel: "normal" }, LEFT]);
          await page.clock.runFor(100);
          for (const [op, ...a] of s.steps) {
            if (op === "setup") await page.evaluate(([m, o]) => (window.__boardGamesSetup(m, o), window.__boardGamesHush()), a);
            else if (op === "msg") await deliver(a);
            else if (op === "eval") await page.evaluate(a[0]);
            else if (op === "end") await page.evaluate((o) => window.__boardGamesEnd(o), a[0]);
            else if (op === "wait") await page.clock.runFor(a[0]);
            else if (op === "click") await page.evaluate((sel) => document.querySelector(sel)?.click(), a[0]);
            await page.clock.runFor(120);
          }
        }
        await page.evaluate(() => document.fonts.ready);
        if (FONTS) await page.evaluate(() => Promise.all(['40px "A2 Brush"'].map((f) => document.fonts.load(f, "局棋枰五围象"))));
        await page.mouse.move(2, h - 2);
        await page.evaluate(() => (window.__boardGamesHush?.(), window.__boardGamesFeel?.finish?.()));
        await page.clock.runFor(2400);
        if (plan !== "now") {
          if (VEILS.includes(plan)) await page.evaluate(([d, sc, pl]) => eval(`(${d})`)(sc, pl), [VEIL.toString(), sn, plan]);
          else if (TABLES.includes(plan)) await page.evaluate(([d, sc, pl]) => eval(`(${d})`)(sc, pl), [TABLE.toString(), sn, plan]);
          else if (plan === "scene") await page.evaluate(([d, e, sc]) => eval(`${d}\n${e}\nscene(sc)`), [DRAW.common.toString(), SCENE.toString(), sn]);
          else await page.evaluate(([d, sc, pl]) => eval(`(${d})`)(sc, pl), [DRAW.common.toString(), sn, plan]);
          await page.evaluate(() => document.fonts.ready);
          // 上沿、盘下那一行高度变了：棋盘只在窗口变大小时重排（ResizeObserver 看 .card），抖一下窗口
          for (const [ww, hh] of [[w, h - 1], [w, h], [w - 1, h], [w, h]]) {
            await page.setViewportSize({ width: ww, height: hh });
            await page.clock.runFor(300);
          }
          // 整窗一张桌（ta、tb……）：侧边栏藏了，棋盘那一栏变宽，ResizeObserver 在假时钟下不一定赶上：点一下「展开」（它直接叫 layout()）
          if (TABLES.includes(plan) || VEILS.includes(plan))
            for (let k = 0; k < 2; k++) {
              await page.evaluate(() => document.getElementById("expand").click());
              await page.clock.runFor(300);
            }
          await page.evaluate(() => window.__a2again?.());
          await page.clock.runFor(400);
        }
        // 的菜单（真页面，没有叠层）：按 Esc 开菜单，再点进某一页
        if (plan === "chatopen") {
          await page.evaluate(() => document.getElementById("chat-toggle").click());
          await page.clock.runFor(300);
        }
        if (plan === "esc" || plan.startsWith("p")) {
          await page.evaluate(() => document.getElementById("board")?.blur());
          await page.keyboard.press("Escape");
          await page.clock.runFor(200);
          if (plan.startsWith("p")) await page.evaluate((g) => document.querySelector(`#menu [data-go="${g}"]`)?.click(), plan.slice(1).replace(/end$/, ""));
          await page.clock.runFor(400);
          // 「滚到底」（你说「滚动到最下面时，顶上的内容会和顶部菜单重合」）：那一页里能滚的都滚到底，再在页中间滚一下轮
          if (plan.endsWith("end")) {
            await page.evaluate(() => [document.scrollingElement, ...document.querySelectorAll("#side, #side *")].forEach((e) => e && e.scrollHeight > e.clientHeight + 1 && (e.scrollTop = e.scrollHeight)));
            const r = await page.evaluate(() => { const b = document.getElementById("side").getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; });
            await page.mouse.move(r.x, r.y);
            for (let k = 0; k < 6; k++) await page.mouse.wheel(0, 600);
            await page.clock.runFor(400);
            await page.mouse.move(2, h - 2);
          }
        }
        await page.waitForTimeout(200);
        if (process.env.A2PROBE) console.log(await page.evaluate(() => ["#bar", "#wrap", "#lit", "#keyrow", ".a2brush", ".a2rule"].map((q) => { const r = document.querySelector(q)?.getBoundingClientRect(); return r ? `${q} ${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)}` : q; }).join(" | ")));
        const m = await page.evaluate(measure);
        MEASURE.push({ plan, theme, scene: sn, width: wk, ...m });
        const f = join(OUT, `${plan}-${theme}-${sn}-${wk}.png`);
        await page.screenshot({ path: f });
        row.push(f);
        console.log(f, JSON.stringify(m.drag), "minH", m.minH, m.hits.filter((x) => x.off || x.clip).map((x) => x.t).join(","), m.texts.filter((x) => x.clip).map((x) => x.t).join(","));
        await page.close();
      }
      grid.push([s.label, row]);
    }
    // 拼图：每行一个场景，三档宽度并排，同一个高度（缩到 H）
    const sheet = join(OUT, `bar2-${plan}-${theme}.png`);
    const py = spawnSync(process.platform === "win32" ? "python" : "python3", ["-c", `
import sys,json
from PIL import Image, ImageDraw, ImageFont
g=json.loads(sys.argv[2]); title=sys.argv[3]; H=460; top=30; head=44; gap=8
try:
  font=ImageFont.truetype("msyh.ttc",19); big=ImageFont.truetype("msyhbd.ttc",24)
except Exception:
  font=big=ImageFont.load_default()
rows=[]
for label,fl in g:
  ims=[Image.open(f).convert("RGB") for f in fl]
  ims=[im.resize((int(im.width*H/im.height),H),Image.LANCZOS) for im in ims]
  rows.append((label,ims))
W=max(sum(i.width for i in ims)+gap*(len(ims)-1) for _,ims in rows)
s=Image.new("RGB",(W,head+len(rows)*(H+top+gap)),(60,56,52)); d=ImageDraw.Draw(s)
d.text((10,8),title,fill=(250,240,225),font=big)
y=head
for label,ims in rows:
  d.text((10,y+4),label+"（宽 1200 · 中 760 · 窄 380）",fill=(245,236,220),font=font); x=0
  for im in ims: s.paste(im,(x,y+top)); x+=im.width+gap
  y+=H+top+gap
s.save(sys.argv[1])`, sheet, JSON.stringify(grid), `${PLANS[plan]} · ${theme === "dark" ? "深色" : "浅色"}`], { encoding: "utf8" });
    if (py.status !== 0) console.error(py.stderr);
    console.log(sheet);
  }
}
await browser.close();
server.close();
const mf = join(OUT, "bar2-measure.json");
const old = existsSync(mf) ? JSON.parse(readFileSync(mf, "utf8")) : [];
const key = (m) => `${m.plan}|${m.theme}|${m.scene}|${m.width}`;
const merged = new Map(old.map((m) => [key(m), m]));
for (const m of MEASURE) merged.set(key(m), m);
writeFileSync(mf, JSON.stringify([...merged.values()], null, 1));
if (jtmp) rmSync(jtmp, { recursive: true, force: true });
