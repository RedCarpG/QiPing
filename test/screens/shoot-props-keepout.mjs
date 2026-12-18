// 摆件让不让右栏的字（收尾清单第 3 条，feel-props.js 的禁放区）：右边一栏有字的页各摆一遍（新局页三种棋、启蒙一课、残局、游历一关、棋缘、菜单里的各页、复盘「本局」），
// 宽 1200×780、中 900×640 × 浅、深，每格截一张，量：按钮的框和竹简 / 壶 / 杯相交的、字（一样一样的）压在壶 / 杯上的，列出来。
//   node test/screens/shoot-props-keepout.mjs [--only <场景名的一段>] [--size wide|mid|<宽>x<高>] [--theme light|dark] [--out <目录>] [--json]
//   要 Playwright。光影关着；动效照产品默认，截之前 finish() 所有动画。截图不进 git：默认放系统临时目录 qiping-keepout/。
import { createRequire } from "node:module";
import { existsSync, readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { tmpdir } from "node:os";
import { launchBrowser } from "./launch.mjs";
import { serveWeb } from "./serve.mjs";
import { lowerPriority } from "./nice.mjs";
import { openMenuPage } from "./menu-page.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const esbuild = require("esbuild");
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const web = join(root, "web");
const args = process.argv.slice(2);
const opt = (k) => {
  const i = args.indexOf(`--${k}`);
  return i < 0 ? null : args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : true;
};
const OUT = resolve(typeof opt("out") === "string" ? opt("out") : join(tmpdir(), "qiping-keepout"));
mkdirSync(OUT, { recursive: true });
const SIZES = { wide: [1200, 780], mid: [900, 640] };
const sizes = typeof opt("size") === "string" ? [opt("size")] : Object.keys(SIZES);
const themes = typeof opt("theme") === "string" ? [opt("theme")] : ["light", "dark"];
const only = typeof opt("only") === "string" ? opt("only") : null;

// 插件那一半的游历（照 shoot-map.mjs：src/journey.ts 用 esbuild 编一份）
const built = await esbuild.build({ entryPoints: [join(root, "src", "journey.ts")], bundle: true, format: "esm", platform: "node", logLevel: "silent", write: false });
const jfile = join(OUT, "journey.mjs");
writeFileSync(jfile, built.outputFiles[0].contents);
const J = await import(pathToFileURL(jfile).href);

const FAKE = `
  const q = new URLSearchParams(location.search);
  if (q.get("theme") === "dark") document.documentElement.dataset.theme = "dark";
  window.__sent = [];
  window.cirra = { send: (m) => window.__sent.push(m), onMessage: (fn) => { window.__deliver = fn; }, drag() {}, close() {}, onPause() {}, onResume() {} };
`;
const { server, base } = await serveWeb(FAKE, { web });

// ── 假数据（照 shoot-q2.mjs、shoot-puzzle.mjs、shoot-primer.mjs）
const C15 = "ABCDEFGHIJKLMNO";
const at15 = (n) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
const GOMOKU = ["H8", "H9", "I7", "G9", "G7", "I9", "J6", "F9"].map(at15);
const PREFS = { lighting: "off", collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", sides: { gomoku: "first", go: "first", xiangqi: "first" }, primerSeen: { xiangqi: true, go: true } };
const LEFT = { type: "left", available: true, left: { round: 4, day: 90, dayMax: 100, low: false, ready: true, level: "normal" } };
const her = (id, text, turn, kind = "moment") => ({ type: "her", id, kind, text, via: "model", done: true, turn });
const SAYS = [her("c", "开局还算稳，你这手挂得早了点。", 2), her("d", "先手在我这儿，我往中间压一压，看你怎么应。", 5), her("b", "这一手有点意思。", 8)];
const STAKES = [
  { stake: "second", name: "执后手", what: "输的人下一盘执后手" },
  { stake: "undo", name: "不许悔棋", what: "你输了下一盘不许悔棋；她输了下一盘开局先认一句" },
  { stake: "say", name: "欠一句", what: "输的人下一盘开局先认一句「愿赌服输」" },
];
const wager = (o = {}) => ({ type: "wager", wager: { can: true, owe: null, cur: null, offer: null, open: true, stakes: STAKES, ...o } });
const BOND = {
  type: "bond",
  bond: { stage: 2, name: "棋友", line: "她开始挑你的毛病了。", unlocked: ["评语：一个月一次，她说说你的棋风", "快棋：每手限时，开新局时「细则」里能开"], ids: ["recall", "mimic", "naming", "wager", "series", "blitz", "critique"], more: true },
  items: [
    { id: "m9", date: "11-17", text: "你兑现了赌注", kind: "en", tag: "恩", game: "gomoku", rec: "20261117-201500-a1b2" },
    { id: "m7", date: "11-15", text: "第 31 手翻盘，她到现在不服", kind: "chou", tag: "仇", game: "gomoku", rec: "20261115-210000-abcd" },
  ],
  openings: [{ key: "gomoku:black:a", game: "gomoku", name: "天外飞星", desc: "五子棋 · 你执黑，前三手从天元起", by: "her" }],
};
const ROW = (id, game, result, turns) => ({ id, game, ...(game === "go" ? { size: 9 } : {}), startedAt: Date.parse("2026-11-20T20:00:00") - turns * 3600e3, mode: "play", level: "normal", you: "black", result, turns, herSaid: 5, youAsked: 1, reviewed: false });
const RECORDS = { type: "records", offset: 0, total: 6, rows: ["a", "b", "c", "d", "e", "f"].map((id, k) => ROW(id, ["gomoku", "xiangqi", "go"][k % 3], k % 2 ? "her" : "you", 20 + k * 7)) };
const BANK = JSON.parse(readFileSync(join(web, "puzzles", "gomoku-win.json"), "utf8"));
const PUZ = BANK.find((p) => p.kind === "vct" && p.n === 3 && p.level === 2) ?? BANK[0];
const PRIMER = {
  type: "primer",
  game: "xiangqi",
  needAsk: false,
  view: { asked: "teach", lessons: { pan: { state: "done", own: 6, demo: 0 }, che: { state: "done", own: 5, demo: 1 }, ma: { state: "skipped" }, pao: { state: "learning" } }, current: { lesson: "pao", puzzle: 2 }, suggest: [], doneAt: null, examPassed: false },
};
const KIT = { gomoku: J.GOMOKU_KIT, xiangqi: J.XIANGQI_KIT, go: J.GO_KIT };

// ── 场景：每个是 async (page, d) => void；d.deliver 送消息、d.settle 等动效完
const settle = async (page, ms = 600) => {
  await page.waitForTimeout(ms);
  await page.evaluate(() => document.getAnimations().forEach((a) => a.effect?.getComputedTiming().endTime !== Infinity && a.finish()));
  await page.waitForTimeout(80);
};
const openChat = async (page) => {
  await page.evaluate(() => {
    if (document.getElementById("chat-panel")?.inert !== false) document.getElementById("chat-toggle").click();
  });
};
const playing = (game, moves) => async (page, d) => {
  await d.deliver([{ type: "prefs", prefs: { ...PREFS, game }, talkLevel: "normal" }, LEFT, BOND]);
  await page.evaluate(([m, g]) => (window.__boardGamesSetup(m, { you: "black", game: g }), window.__boardGamesHush()), [moves, game]);
  await d.deliver([{ type: "record-id", id: "20261117-201500-a1b2" }, ...SAYS]);
};
/** 一局下完，等笺换到复盘（autoReview）。 */
const ended = async (page) => {
  for (let k = 0; k < 80; k++) {
    if (await page.evaluate(() => document.getElementById("chat").classList.contains("rv"))) break;
    await page.waitForTimeout(150);
    await page.evaluate(() => window.__boardGamesFeel?.finish?.());
  }
};
function journeyRun(game, enter) {
  const d = J.emptyJourney();
  d.stats = { ...d.stats, walked: 2, cleared: 1, seriousMax: 2 };
  const ctx = { at: 0, stage: 2, seed: () => 7 };
  J.handle(d, { type: "journey-start", serious: 0, game }, ctx);
  J.handle(d, { type: "journey-pick", id: null, drop: null, game }, ctx);
  if (enter) J.handle(d, { type: "journey-choose", node: d.active.map.layers[0][0].id, game }, ctx);
  return { d, ctx };
}
const journey = (game, enter) => async (page, dd) => {
  const { d, ctx } = journeyRun(game, enter);
  await dd.deliver([{ type: "prefs", prefs: { ...PREFS, tab: "primer", mode: "journey", level: "adaptive", game }, talkLevel: "normal" }, LEFT]);
  const view = () => ({ type: "journey", game, view: { ...J.journeyView(d, 2, KIT[game]), last: null } });
  await dd.deliver([view()]);
  await page.evaluate((g) => window.__boardGamesPrimer.journey(g), game);
  await dd.deliver([her("s1", "走吧，顶上那个是我。小心脚下哦。", 0, "opening")]);
  // 页面要题（journey-puzzle）、报进度的，当插件接一下
  for (let k = 0; k < 4; k++) {
    await page.waitForTimeout(250);
    const sent = await page.evaluate(() => window.__sent.splice(0).filter((m) => typeof m.type === "string" && m.type.startsWith("journey-")));
    if (!sent.length) continue;
    for (const m of sent) J.handle(d, m, ctx);
    await dd.deliver([view()]);
  }
};

const atStart = (game, more = [BOND]) => async (page, d) => {
  await d.deliver([{ type: "prefs", prefs: { ...PREFS, game, primerAsked: { go: true, xiangqi: true } }, talkLevel: "normal" }, LEFT, ...more]);
};
const lesson = (game, id) => async (page, d) => {
  const view = game === "go" ? { ...PRIMER.view, lessons: {}, current: null } : PRIMER.view;
  await d.deliver([{ type: "prefs", prefs: { ...PREFS, tab: "primer", mode: "primer", game }, talkLevel: "normal" }, LEFT, { ...PRIMER, game, view }]);
  await page.evaluate(([l, g]) => window.__boardGamesPrimer.open(l, g), [id, game]);
};

const SCENES = {
  "new-gomoku": atStart("gomoku"),
  "new-go": atStart("go"),
  "new-xiangqi": atStart("xiangqi"),
  "primer-go": lesson("go", 0),
  "primer-xq": lesson("xiangqi", 3),
  puzzle: async (page, d) => {
    await d.deliver([{ type: "prefs", prefs: { ...PREFS, tab: "primer", mode: "puzzle", level: "adaptive" }, talkLevel: "normal" }, LEFT]);
    await page.evaluate(() => window.__boardGamesPrimer.puzzle("page"));
    await d.deliver([{ type: "puzzle", view: { level: PUZ.level, done: 12, own: 9, total: BANK.length, puzzle: PUZ, brk: false } }]);
    await page.waitForFunction(() => window.__boardGamesPrimer.snapshot().state === "ready", null, { timeout: 10_000 }).catch(() => {});
  },
  "journey-level": journey("gomoku", true),
  "journey-level-xq": journey("xiangqi", true),
  bond: async (page, d) => {
    await d.deliver([{ type: "prefs", prefs: PREFS, talkLevel: "normal" }, LEFT, BOND]);
    await openMenuPage(page, "bond");
  },
  menu: async (page, d) => {
    await d.deliver([{ type: "prefs", prefs: PREFS, talkLevel: "normal" }, LEFT, BOND]);
    await page.evaluate(() => document.getElementById("menubtn").click());
  },
  olds: async (page, d) => {
    await d.deliver([{ type: "prefs", prefs: PREFS, talkLevel: "normal" }, LEFT, RECORDS]);
    await openMenuPage(page, "old");
  },
  settings: async (page, d) => {
    await d.deliver([{ type: "prefs", prefs: PREFS, talkLevel: "normal" }, LEFT, BOND]);
    await openMenuPage(page, "settings");
  },
  ai: async (page, d) => {
    await d.deliver([{ type: "prefs", prefs: PREFS, talkLevel: "normal" }, LEFT, BOND]);
    await openMenuPage(page, "ai");
  },
  // 下着的围棋（提了子）：罐边「提 N」不压罐沿
  "go-playing": async (page, d) => {
    await d.deliver([{ type: "prefs", prefs: { ...PREFS, game: "go" }, talkLevel: "normal" }, LEFT, BOND]);
    await page.evaluate(() => window.__boardGamesScene("go-capture", { act: true }));
    await page.waitForTimeout(2500);
  },
  "ended-review": async (page, d) => {
    await playing("xiangqi", [])(page, d);
    await page.evaluate(() => window.__boardGamesScene("xq-lose", { act: true }));
    await ended(page);
  },
};

/** 在页面里量：摆件（竹简、壶、杯；#wrap 坐标换成窗口坐标），看得见的按钮的框和它们相交的、字压在壶 / 杯上的。 */
function probe() {
  const wr = document.getElementById("wrap").getBoundingClientRect();
  const props = window.__boardGamesProps().filter((p) => ["bamboo", "teapot", "cup"].includes(p.type)).map((p) => ({ name: p.type + (p.who ? `:${p.who}` : ""), x0: p.x0 + wr.left, y0: p.y0 + wr.top, x1: p.x1 + wr.left, y1: p.y1 + wr.top }));
  const seen = (e) => {
    for (let n = e; n && n.nodeType === 1; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (n.hidden || cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) < 0.05) return false;
    }
    return true;
  };
  const cross = (a, b, pad = 0) => Math.min(a.right + pad, b.x1) - Math.max(a.left - pad, b.x0) > 0 && Math.min(a.bottom + pad, b.y1) - Math.max(a.top - pad, b.y0) > 0;
  const label = (e) => `${e.tagName.toLowerCase()}${e.id ? "#" + e.id : ""}「${(e.textContent || e.getAttribute("aria-label") || "").trim().slice(0, 14)}」`;
  const ignore = (e) => e.closest("#fx, #fly, .sr-only, .vh, #board, #keytip");
  const btns = [...document.querySelectorAll("button, [role=button], a[href], input, select, summary, .chip")].filter((e) => !ignore(e) && seen(e));
  const hits = [];
  for (const e of btns) {
    const r = e.getBoundingClientRect();
    if (!(r.width > 0 && r.height > 0)) continue;
    for (const p of props) if (cross(r, p)) hits.push(`按钮 ${label(e)} × ${p.name}`);
  }
  // 字：底下直接有字的元素，按字本身的外框
  const tea = props.filter((p) => p.name === "teapot" || p.name === "cup:her");
  const words = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const done = new Set();
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    const e = t.parentElement;
    if (!t.textContent.trim() || !e || done.has(e) || ignore(e) || !seen(e)) continue;
    done.add(e);
    const rg = document.createRange();
    rg.selectNodeContents(t);
    const r = rg.getBoundingClientRect();
    if (!(r.width > 0 && r.height > 0)) continue;
    for (const p of tea) if (cross(r, p)) words.push(`字 ${label(e)} × ${p.name}`);
  }
  // 她那只罐 / 盒、罐边「提 N」和最左那一列（枰、五 围 象、弈 启 / 残 / 游）
  const corner = window.__boardGamesProps().filter((p) => p.type === "bowl" || p.type === "box").map((p) => ({ name: p.type, x0: p.x0 + wr.left, y0: p.y0 + wr.top, x1: p.x1 + wr.left, y1: p.y1 + wr.top }));
  const railEls = [...document.querySelectorAll("#menubtn, #kinds button, #modes [data-rail]")].filter((e) => seen(e));
  for (const e of railEls) {
    const r = e.getBoundingClientRect();
    if (r.width > 0) for (const p of corner) if (cross(r, p, 4)) hits.push(`左栏 ${label(e)} × ${p.name}`);
  }
  for (const m of document.querySelectorAll("#capmarks .capmark:not(.zero)")) {
    const r = m.getBoundingClientRect();
    for (const e of railEls) {
      const q = e.getBoundingClientRect();
      if (cross(r, { x0: q.left, y0: q.top, x1: q.right, y1: q.bottom })) hits.push(`「提」× 左栏 ${label(e)}`);
    }
    // 罐沿：按圆算，字的外框四个角都在罐外面
    for (const b of window.__boardGamesProps().filter((p) => p.type === "bowl")) {
      const cx = b.x + wr.left, cy = b.y + wr.top;
      const nearest = Math.hypot(Math.max(r.left - cx, 0, cx - r.right), Math.max(r.top - cy, 0, cy - r.bottom));
      if (nearest < b.r) hits.push(`「提」${m.textContent.trim()} 压罐沿（离罐心 ${Math.round(nearest)}，半径 ${b.r}）`);
    }
  }
  return { props: props.map((p) => `${p.name}@${Math.round(p.x0)},${Math.round(p.y0)}-${Math.round(p.x1)},${Math.round(p.y1)}`), hits, words };
}

lowerPriority();
const { browser } = await launchBrowser(chromium, { lit: false });
const report = [];
for (const [scene, fn] of Object.entries(SCENES)) {
  if (only && !scene.includes(only)) continue;
  for (const size of sizes)
    for (const theme of themes) {
      const [w, h] = SIZES[size] ?? size.split("x").map(Number);
      const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
      const errs = [];
      page.on("pageerror", (e) => errs.push(e.message));
      await page.goto(`${base}?theme=${theme}`);
      await page.waitForFunction(() => !!window.__deliver);
      await page.evaluate(() => document.fonts.ready);
      const d = { deliver: (ms) => page.evaluate((list) => list.forEach((m) => window.__deliver(m)), ms) };
      try {
        await fn(page, d);
      } catch (e) {
        errs.push(`场景出错：${e.message}`);
      }
      await page.mouse.move(2, h - 2);
      await settle(page, 900);
      await page.evaluate(() => document.fonts.ready);
      const got = await page.evaluate(probe);
      const tag = `${scene}-${size}-${theme}`;
      await page.screenshot({ path: join(OUT, `${tag}.png`) });
      report.push({ scene, size, theme, ...got, errs });
      const bad = got.hits.length + got.words.length;
      console.log(`${bad || errs.length ? "✗" : "✓"} ${tag}  摆件 ${got.props.join(" ") || "（无）"}${errs.length ? `  页面出错：${errs.join(" / ")}` : ""}${[...got.hits, ...got.words].map((s) => `\n    ${s}`).join("")}`);
      await page.close();
    }
}
await browser.close();
server.close();
if (opt("json")) writeFileSync(join(OUT, "keepout.json"), JSON.stringify(report, null, 1));
const bad = report.filter((r) => r.hits.length || r.words.length || r.errs.length).length;
console.log(`\n${report.length} 格，压着的 ${bad} 格；截图在 ${OUT}`);
