// 游历（R2，docs/board-games/speech-ui-code.md §6、plan-done.md §9）的截图：地图、三选一、一关进行中（一盘、一道题）、关主说话、没过（再来一次）、打通以后、
// 窄窗口的地图列表；浅色、深色。node test/screens/shoot-r2.mjs [--only <名字>]（要 Playwright）。
// 和 shoot-puzzle.mjs 一样是本机小服务器 + 假宿主；不一样的是插件那一半是真的：src/journey.ts 用 esbuild 编一份，
// 页面发来的 journey-* 照真的 handle() 处理、再把 journeyView 推回去（她说的话是截图里写死的几句）。
// 每张截完把图上实际的字打出来，结束报告照抄、核对。
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const esbuild = require("esbuild");
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const web = join(root, "web");
const i = process.argv.indexOf("--only");
const only = i > 0 ? process.argv[i + 1] : null;

// 插件那一半（src/journey.ts）编成一个 .mjs
const tmp = mkdtempSync(join(tmpdir(), "shoot-r2-"));
process.on("exit", () => rmSync(tmp, { recursive: true, force: true })); // 出错中途退出也删
await esbuild.build({ entryPoints: [join(root, "src", "journey.ts")], bundle: true, format: "esm", platform: "node", outfile: join(tmp, "journey.mjs"), logLevel: "silent" });
const J = await import(pathToFileURL(join(tmp, "journey.mjs")).href);
const { choose, finishLevel, pick } = await import(pathToFileURL(join(web, "journey", "run.js")).href);
const { nodeById } = await import(pathToFileURL(join(web, "journey", "map.js")).href);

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

const PREFS = { collapsed: false, tab: "primer", mode: "journey", level: "adaptive", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal" };
const LEFT = { type: "left", available: true, left: { round: 9, day: 71, dayMax: 100, low: false, ready: true, level: "normal" } };
let said = 0;
const her = (text, kind = "moment") => ({ type: "her", id: `s${++said}`, kind, text, via: "model", done: true, turn: 0 });
/** 地图上有题、局、茶歇的种子（第二层有一个「局」），关主「捉弄」。 */
const SEED = (() => {
  for (let s = 1; s < 5000; s++) {
    const d = J.emptyJourney();
    d.stats = { ...d.stats, walked: 2, cleared: 1, seriousMax: 2 };
    (J.handle(d, { type: "journey-start", serious: 0 }, { at: 0, stage: 1, seed: () => s }), J.handle(d, { type: "journey-pick", id: null, drop: null }, { at: 0, stage: 1, seed: () => s }));
    const r = d.active;
    if (r.boss.id === "tease" && r.map.layers[1].some((n) => n.type === "game") && r.map.layers.flat().some((n) => n.type === "tea") && r.map.layers[2].length === 3) return s;
  }
  return 7;
})();

/** 一个场景：浏览器里的页面 + Node 里的插件那一半（d）。 */
async function open(s, keep = null) {
  const page = await (await browserP).newPage({ viewport: { width: s.w, height: s.h }, deviceScaleFactor: 2, reducedMotion: s.reduced ? "reduce" : "no-preference" });
  page.on("pageerror", (e) => console.error(s.name, "页面出错：", e.message));
  await page.goto(`${base}?theme=${s.theme ?? "light"}`);
  await page.evaluate(() => document.fonts.ready);
  const d = keep ?? J.emptyJourney();
  if (!keep) {
    d.stats = { ...d.stats, walked: 2, cleared: 1, seriousMax: 2 };
    d.unlocked = ["overline", "shallow", "yourRenju"];
  }
  const o = { at: 1_700_000_000_000, stage: 1, seed: () => SEED };
  let last = null;
  const deliver = (msgs) => page.evaluate((ms) => ms.forEach((m) => window.__deliver(m)), msgs);
  const push = () => deliver([{ type: "journey", view: { ...J.journeyView(d, 1), last } }]);
  /** 页面发来的 journey-* 照真的处理（直到没有新的）。 */
  const pump = async () => {
    for (let k = 0; k < 20; k++) {
      const sent = await page.evaluate(() => window.__sent.splice(0));
      const js = sent.filter((m) => typeof m.type === "string" && m.type.startsWith("journey-"));
      if (!js.length) break;
      for (const m of js) {
        const msg = J.parseJourneyMsg(m);
        if (!msg) continue;
        const ev = J.handle(d, msg, o);
        for (const e of ev) if (e.kind === "end") last = { ...e.entry, unlocked: e.unlocked };
      }
      await push();
      await page.waitForTimeout(60);
    }
  };
  await deliver([{ type: "prefs", prefs: PREFS, talkLevel: "normal" }, LEFT]);
  await push();
  await page.evaluate(() => window.__boardGamesPrimer.journey());
  await pump();
  return { page, d, o, deliver, push, pump, setLast: (x) => (last = x), s };
}

const T = () => "window.__boardGamesPrimer.test()";
const call = (page, fn, ...args) => page.evaluate(([f, a]) => window.__boardGamesPrimer.test()[f](...a), [fn, args]);
const ready = (page) => page.waitForFunction(() => {
  const s = window.__boardGamesPrimer.snapshot();
  return s.level && (s.level.state === "ready" || s.level.state === "over" || s.level.state === "over-sent");
}, null, { timeout: 20_000 });
const idle = (page) => page.waitForFunction(() => !window.__boardGamesPrimer.snapshot().level || !document.querySelector("#status.thinking"), null, { timeout: 20_000 });

/** 出发、做完开局那道题（照主线），回到三选一。 */
async function toPick(c) {
  await c.page.evaluate(() => document.querySelector(".jr-go")?.click());
  await c.pump();
  await call(c.page, "choose", "0-0");
  await c.pump();
  await ready(c.page);
  await c.pump();
  await call(c.page, "solve");
  await c.pump();
}

/** 直接把 Node 那边的这一趟摆到某一格前（截图用：不用一关关打过去）。 */
function jump(c, layer, cards = []) {
  if (!c.d.active) (J.handle(c.d, { type: "journey-start", serious: 0 }, c.o), J.handle(c.d, { type: "journey-pick", id: null, drop: null }, c.o));
  let run = c.d.active;
  const path = [];
  let at = run.map.layers[0][0];
  path.push(at.id);
  for (let l = 1; l < layer; l++) {
    at = nodeById(run.map, at.next[0]);
    path.push(at.id);
  }
  c.d.active = { ...run, at: at.id, path, phase: "map", offer: null, level: null, cards, passed: path.map((id) => ({ node: id, type: nodeById(run.map, id).type, ms: 150_000, attempt: 1 })), playMs: path.length * 150_000 };
  return c.d.active;
}

const SCENES = {
  // 地图：过了开局、拿了一张卡，在第二层前
  map: async (c) => {
    await toPick(c);
    const offer = c.d.active.offer.cards;
    await call(c.page, "pick", offer[0]);
    await c.pump();
    await c.deliver([her("走吧，顶上那个是我。小心脚下哦。", "opening")]);
  },
  // 三选一
  pick: async (c) => {
    await toPick(c);
    await c.deliver([her("嗯，一手不让。")]);
  },
  // 一关进行中：第二层的「局」，下了几手，带着「预判」
  level: async (c) => {
    jump(c, 1, ["foresee", "undo", "blind"]);
    await c.push();
    const g = c.d.active.map.layers[1].find((n) => n.type === "game") ?? c.d.active.map.layers[1][0];
    c.d.active.map.layers[0][0].next = [g.id];
    await c.push();
    await call(c.page, "choose", g.id);
    await c.pump();
    await ready(c.page);
    await idle(c.page);
    await call(c.page, "setup", ["H8", "I9", "I8", "G8", "H9", "H10", "J7", "K6"]);
    await c.pump();
    await call(c.page, "foresee");
    await c.deliver([her("第 2 层 · 局。")]);
  },
  // 关主说话：到了顶上，「捉弄」开局那一句
  boss: async (c) => {
    const run = jump(c, 5, ["first", "shallow"]);
    await c.push();
    await call(c.page, "choose", run.map.layers[5][0].id);
    await c.pump();
    await ready(c.page);
    await idle(c.page);
    await call(c.page, "setup", ["I9", "G7", "J10"]);
    await c.pump();
    await c.deliver([her("这盘我挖了几个坑……嘻，小心脚下。")]);
  },
  // 没过：开局那道题错两次，停在「再来一次 / 到此为止」
  fail: async (c) => {
    await c.page.evaluate(() => document.querySelector(".jr-go")?.click());
    await c.pump();
    await call(c.page, "choose", "0-0");
    await c.pump();
    await ready(c.page);
    for (const q of ["A1", "A1"]) {
      await call(c.page, "tap", q);
      await c.pump();
    }
    await c.deliver([her("……再来？", "moment")]);
  },
  // 打通以后：回到游历的首页，上一趟打通了
  clear: async (c) => {
    const run = jump(c, 5, ["undo", "roomy", "first"]);
    c.d.active = { ...run, phase: "level", at: run.map.layers[5][0].id, path: [...run.path, run.map.layers[5][0].id], level: { node: run.map.layers[5][0].id, attempt: 1, spec: { type: "game", you: 1, limit: 30, setup: [], engine: { rung: "G7" } }, log: [], puzzle: null, ms: 240_000 } };
    // 打通：直接走插件那边的结束（核对要事件，截图里跳过：用 endRun 的路）
    const ev = J.handle(c.d, { type: "journey-quit" }, c.o);
    const end = ev.find((e) => e.kind === "end");
    c.setLast({ ...end.entry, why: "clear", unlocked: ["mirror"] });
    c.d.history.at(-1).why = "clear";
    await c.push();
    await c.deliver([her("……走到顶了啊。服气。", "ending")]);
  },
  // 关了再开：一盘下到一半，关掉小窗（页面整个重开、插件那边的存档还在），回到同一手
  resume: async (c) => {
    await SCENES.level(c);
    const before = await c.page.evaluate(() => window.__boardGamesPrimer.snapshot().level.moves);
    const json = JSON.stringify(c.d);
    await c.page.close();
    const c2 = await open(c.s, JSON.parse(json));
    await ready(c2.page);
    await idle(c2.page);
    const after = await c2.page.evaluate(() => window.__boardGamesPrimer.snapshot().level.moves);
    console.error("关了再开：之前", before.join(" "), "· 之后", after.join(" "), before.join() === after.join() ? "（同一手）" : "（不一样！）");
    await c2.deliver([her("接着来。第 2 层 · 局。")]);
    Object.assign(c, c2);
  },
  // 茶歇
  tea: async (c) => {
    const run = jump(c, 2, ["undo", "blind"]);
    const t = run.map.layers.flat().find((n) => n.type === "tea");
    c.d.active = { ...run, at: t.id, path: [...run.path, t.id], phase: "tea", offer: { kind: "tea" }, lastBoard: null };
    await c.push();
  },
};

const LIST = [];
for (const k of ["map", "pick", "level", "boss", "fail", "clear"]) {
  LIST.push({ name: `r2-${k}-light`, scene: k, w: 760, h: 520 });
  LIST.push({ name: `r2-${k}-dark`, scene: k, w: 760, h: 520, theme: "dark" });
}
LIST.push({ name: "r2-map-narrow", scene: "map", w: 380, h: 600 });
LIST.push({ name: "r2-map-narrow-dark", scene: "map", w: 380, h: 600, theme: "dark" });
LIST.push({ name: "r2-pick-narrow", scene: "pick", w: 380, h: 640 });
LIST.push({ name: "r2-level-narrow", scene: "level", w: 380, h: 600 });
LIST.push({ name: "r2-tea-light", scene: "tea", w: 760, h: 520 });
LIST.push({ name: "r2-resume-light", scene: "resume", w: 760, h: 520 });
LIST.push({ name: "r2-map-260", scene: "map", w: 260, h: 560 });

const browserP = chromium.launch();
for (const s of LIST) {
  if (only && only !== s.name && only !== s.scene) continue;
  const c = await open(s);
  await SCENES[s.scene](c);
  await c.page.mouse.move(2, s.h - 2);
  await c.page.waitForTimeout(700);
  await c.page.screenshot({ path: join(here, `${s.name}.png`) });
  const text = await c.page.evaluate(() => {
    const vis = (sel) => [...document.querySelectorAll(sel)].filter((e) => e.offsetParent !== null);
    const t = (sel) => vis(sel).map((e) => e.textContent.trim().replace(/\s+/g, " ")).filter(Boolean);
    const snap = window.__boardGamesPrimer.snapshot();
    return {
      上沿: t("#status, #modeline"),
      按钮: t(".strip .acts button").filter((x) => x !== "×"),
      页: document.getElementById("card").dataset.page ?? null,
      棋盘上面: t("#pq"),
      棋盘那一块: t("#primer-list .pr-title, #primer-list .pr-note, #primer-list .jr-boss, #primer-list .jr-node, #primer-list .jr-card, #primer-list > .chip, #primer-list .lbl, #primer-list .note"),
      侧边栏: t("#p-primer .e, #p-primer .lbl, #p-primer .pr-ask, #p-primer .pr-rule, #p-primer li, #p-primer .pr-say, #p-primer .chip, #p-primer .note"),
      底下一条: t("#oneline"),
      棋盘: snap.level ? { 关: `${snap.level.node} ${snap.level.type}`, 已下: snap.level.moves, 标点: snap.marks, 题: snap.level.puzzle } : null,
    };
  });
  console.log(s.name, JSON.stringify(text));
  await c.page.close();
}
await (await browserP).close();
server.close();
rmSync(tmp, { recursive: true, force: true });
