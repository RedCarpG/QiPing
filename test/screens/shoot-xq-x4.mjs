// 象棋 X4（docs/xiangqi.md §2.5）的截图和页面检查：设置里「象棋引擎」没装 / 装了两种状态、对局里写着用的是哪个引擎、
// 「最强」开局那句；浅、深、窄窗口。node test/screens/shoot-xq-x4.mjs [--only <名字>]（要 Playwright）。
// 云端没有 Pikafish：页面发给插件的 xq-pika / xq-engine-* 交给 Node 这边真的 PikaManager（src/pikafish.ts，esbuild 现打包），
// 它起的是假的 UCI 引擎（test/fake-uci.mjs，一个子进程）。每张截完把图上实际的字打出来；页面检查不对就退出码 1。
import { spawn as nodeSpawn } from "node:child_process";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { lowerPriority } from "./nice.mjs";
import { openSavedPage } from "./menu-page.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const esbuild = require("esbuild");
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const web = join(root, "web");
const FAKE_UCI = join(root, "test", "fake-uci.mjs");
const i = process.argv.indexOf("--only");
const only = i > 0 ? process.argv[i + 1] : null;

// 插件那一半的引擎管理：现打包成一个 .mjs
const outDir = mkdtempSync(join(tmpdir(), "x4-shoot-"));
process.on("exit", () => rmSync(outDir, { recursive: true, force: true }));
const out = join(outDir, "pikafish.mjs");
await esbuild.build({ entryPoints: [join(root, "src", "pikafish.ts")], bundle: true, format: "esm", platform: "node", outfile: out, logLevel: "error" });
const { PikaManager } = await import(pathToFileURL(out).href);

const FAKE = `
  const q = new URLSearchParams(location.search);
  if (q.get("theme") === "dark") document.documentElement.dataset.theme = "dark";
  window.__sent = [];
  window.cirra = {
    send: (m) => { window.__sent.push(m); if (m && /^xq-(pika|engine)/.test(m.type)) window.__toNode(m); },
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

const iccs = (t) => (t.charCodeAt(0) - 97 + Number(t[1]) * 9) | ((t.charCodeAt(2) - 97 + Number(t[3]) * 9) << 7);
const OPENING = "h2e2 h9g7 h0g2 i9h9".split(" ").map(iccs);
const PREFS = { collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "xiangqi", xqSide: "red", sides: { xiangqi: "first" }, talkLevel: "normal", afterTalk: true };
const LEFT = { type: "left", available: true, left: { round: 4, day: 71, dayMax: 100, low: false, ready: true, level: "normal" } };
const STRONG_LINE = "这一档我用的是 Pikafish，要不要让你一个车？";

const SCENES = {
  // 设置：没装（三步说明）
  "set-none-light": { w: 760, h: 520, tab: "settings" },
  "set-none-dark": { w: 760, h: 520, theme: "dark", tab: "settings" },
  "set-none-narrow": { w: 380, h: 640, tab: "settings", drawer: true },
  // 设置：装了、检查过能用（难度里多一档「最强」）
  "set-ok-light": { w: 760, h: 520, tab: "settings", engine: "ok" },
  "set-ok-dark": { w: 760, h: 520, theme: "dark", tab: "settings", engine: "ok" },
  "set-ok-narrow": { w: 380, h: 640, tab: "settings", engine: "ok", drawer: true },
  // 对局：上沿写着分析用的是 Pikafish（问的都经过假引擎）
  "play-light": { w: 760, h: 520, engine: "ok", moves: OPENING },
  "play-dark": { w: 760, h: 520, theme: "dark", engine: "ok", moves: OPENING },
  "play-narrow": { w: 380, h: 560, engine: "ok", moves: OPENING },
  // 对局：Pikafish 起不来，退回自带（上沿写自带）
  "play-fallback-light": { w: 760, h: 520, engine: "broken", moves: OPENING },
  // 「最强」开局：她问要不要让一个车，上沿「她让单车」
  "strong-light": { w: 760, h: 520, engine: "ok", strong: true },
  "strong-dark": { w: 760, h: 520, theme: "dark", engine: "ok", strong: true },
  // 窄窗口这张你先走一步（炮二平五）：她回的那一步问 Pikafish
  "strong-narrow": { w: 380, h: 560, engine: "ok", strong: true, reply: true },
};

let bad = 0;
const check = (name, ok, what) => {
  if (!ok) {
    bad++;
    console.error(`✗ ${name}：${what}`);
  }
};

lowerPriority();
const browser = await chromium.launch();
for (const [name, s] of Object.entries(SCENES)) {
  if (only && only !== name) continue;
  const page = await browser.newPage({ viewport: { width: s.w, height: s.h }, deviceScaleFactor: 2 });
  page.on("pageerror", (e) => {
    bad++;
    console.error(name, "页面出错：", e.message);
  });
  const deliver = (msgs) => page.evaluate((ms) => ms.forEach((m) => window.__deliver(m)), msgs);
  // 插件那一半：真的 PikaManager + 假引擎子进程（broken：起不来）
  const mgr = new PikaManager({
    spawn: (_exe, _args, o) => (s.engine === "broken" ? nodeSpawn(process.execPath, [FAKE_UCI, "garbage"], o) : nodeSpawn(process.execPath, [FAKE_UCI, "ok"], o)),
    platform: process.platform,
    isFile: (p) => existsSync(p),
    dirname,
    cpus: 4,
    onState: (st) => deliver([{ type: "xq-engine", state: st, config: mgr.config }]).catch(() => {}),
  });
  const asked = [];
  await page.exposeFunction("__toNode", async (m) => {
    if (m.type === "xq-pika") {
      asked.push(m.purpose);
      const r = await mgr.analyze({ startFen: m.fen, moves: m.moves, ms: m.ms, purpose: m.purpose });
      await deliver([{ type: "xq-pika", id: m.id, raw: r?.raw ?? null, engine: r?.engine ?? null }]).catch(() => {});
    } else if (m.type === "xq-pika-off") mgr.shutdown();
  });
  await page.goto(`${base}?theme=${s.theme ?? "light"}`);
  await page.evaluate(() => document.fonts.ready);
  const prefs = { ...PREFS, tab: s.tab ?? "game", ...(s.strong ? { level: "hard", xqStrong: true } : {}) };
  await deliver([{ type: "prefs", prefs, talkLevel: "normal" }, LEFT]);
  if (s.engine === "broken") {
    // 检查时没回 uciok：等 10 秒太久，这里直接报「用不了」（和超时以后插件报的一样），页面照样自己算
    await deliver([{ type: "xq-engine", state: { kind: "error", note: "Pikafish 出错了（没回 uciok（不像 UCI 引擎）），先用自带的", fallback: true }, config: { on: true, path: FAKE_UCI, evalFile: "", ms: 500 } }]);
  } else if (s.engine === "ok") await mgr.configure({ on: true, path: FAKE_UCI, evalFile: "", ms: 500 }, true);
  if (s.moves || s.strong) {
    await page.evaluate(([mv, lv, side]) => window.__boardGamesSetup(mv, { game: "xiangqi", side, level: lv }), [s.moves ?? [], s.strong ? "hard" : "normal", s.side ?? "red"]);
    if (s.strong) {
      // 插件那边开「最强」局时报的（test/xiangqi-x4.test.ts 测过插件真这么发）
      const sent = await page.evaluate(() => window.__sent.filter((m) => m.type === "game-start").at(-1));
      check(name, sent?.strong === true && sent.level === "hard", `开局要报 strong + hard，实际 ${JSON.stringify(sent)}`);
      await deliver([
        { type: "xq-hc-offer", handicap: "rook", giver: "her", dir: "down" },
        { type: "her", id: "l1", kind: "opening", text: STRONG_LINE, via: "line", done: true, turn: 0 },
      ]);
    }
    if (s.reply) {
      await page.waitForTimeout(300);
      await page.evaluate(() => window.__boardGamesXqTry(2 * 9 + 7, 2 * 9 + 4));
    }
    await page.waitForTimeout(2500);
  }
  if (s.drawer) await openSavedPage(page);
  await page.mouse.move(2, s.h - 2);
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(here, `xq-x4-${name}.png`) });
  const text = await page.evaluate(() => {
    const vis = (sel) => [...document.querySelectorAll(sel)].filter((e) => e.offsetParent !== null);
    return {
      上沿: vis("#status, #modeline, #act1, #act2, #act3, #hcoffer").map((e) => e.textContent.trim()).filter(Boolean),
      形势: vis(".xq-sit .go-line, .go-line.muted").map((e) => e.textContent.trim()),
      对局: vis("#feed > *").map((e) => e.textContent.trim()).slice(-3),
      引擎: vis("#xq-engine .note, #xq-engine button, #xq-engine li").map((e) => e.textContent.trim()).filter(Boolean),
      难度: vis(".levels button").map((e) => `${e.textContent.trim()}${e.classList.contains("on") ? "（选着）" : ""}`),
      难度说明: vis("#level-note").map((e) => e.textContent.trim()),
    };
  });
  // 页面检查
  if (s.tab === "settings") {
    // 引擎那一块滚到看得见（截图里要有）
    await page.evaluate(() => {
      // 只滚侧边栏那一页（scrollIntoView 会把整个窗口也滚走）
      const e = document.getElementById("xq-engine");
      let p = e.parentElement;
      while (p && !(p.scrollHeight > p.clientHeight && /auto|scroll/.test(getComputedStyle(p).overflowY))) p = p.parentElement;
      if (p) p.scrollTop += e.getBoundingClientRect().top - p.getBoundingClientRect().top - 8;
    });
    await page.screenshot({ path: join(here, `xq-x4-${name}.png`) });
    const strongBtn = text.难度.some((t) => t.startsWith("最强"));
    check(name, strongBtn === (s.engine === "ok"), `「最强」那一档只在装了时出现（现在 ${strongBtn ? "有" : "没有"}）`);
    check(name, text.引擎.some((t) => (s.engine === "ok" ? t.startsWith("能用：") : t.startsWith("现在用的是自带引擎"))), `引擎状态那一行不对：${text.引擎[0]}`);
  }
  if (s.moves) {
    const want = s.engine === "ok" ? "Pikafish 2026-09-06 · " : "自带引擎 · ";
    check(name, text.形势.some((t) => t.startsWith(want)), `形势那一行要写「${want}」：${text.形势.join(" | ")}`);
    if (s.engine === "ok") check(name, asked.length > 0, "分析要问插件（Pikafish）");
    // 报给插件的每一步标着谁算的（Pikafish 的不进水平分）
    const eng = await page.evaluate(() => window.__sent.filter((m) => m.type === "xq-ply").map((m) => m.engine ?? "builtin"));
    check(name, eng.length > 0 && eng.every((e) => e === (s.engine === "ok" ? "pikafish" : "builtin")), `xq-ply 的 engine 不对：${eng.join(",")}`);
  }
  if (s.strong) {
    check(name, text.上沿.some((t) => t.startsWith("最强")), `上沿要写「最强 · …」：${text.上沿.join(" | ")}`);
    check(name, text.上沿.includes("她让单车"), "上沿要有「她让单车」");
    if (s.reply) {
      check(name, asked.includes("move"), `她回那一步要问 Pikafish（问了：${asked.join(",")}）`);
      const n = await page.evaluate(() => window.__boardGames().xiangqi?.moves);
      check(name, n === 2, `你走一步、她回一步，应该 2 步，实际 ${n}`);
    }
  }
  console.log(name, JSON.stringify(text));
  mgr.shutdown();
  await page.close();
}
await browser.close();
server.close();
if (bad) {
  console.error(`${bad} 处不对`);
  process.exit(1);
}
