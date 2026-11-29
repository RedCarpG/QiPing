// 围棋游历（R4，docs/board-games/speech-ui-code.md §6、plan-done.md §9）的截图：地图、死活题、9 路的局、三选一（围棋的卡）；900 × 620 浅色、深色，加窄窗口。
// node test/screens/shoot-r4.mjs [--only <名字>]（要 Playwright）。
// 照 shoot-r3.mjs 的做法：本机小服务器 + 假宿主，插件那一半是真的（src/journey.ts 用 esbuild 编一份，页面发来的 journey-*
// 照真的 handle() 处理、再把 journeyView 推回去；她说的话是截图里写死的几句）。每张截完把图上实际的字和棋盘的 FEN 打出来，核对用。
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
const tmp = mkdtempSync(join(tmpdir(), "shoot-r4-"));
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

const PREFS = { collapsed: false, tab: "primer", mode: "journey", level: "adaptive", adaptOffered: true, adaptSeen: true, game: "go", talkLevel: "normal", primerSeen: { xiangqi: true, go: true } };
const G = "go";
const LEFT = { type: "left", available: true, left: { round: 9, day: 71, dayMax: 100, low: false, ready: true, level: "normal" } };
let said = 0;
const her = (text, kind = "moment") => ({ type: "her", id: `s${++said}`, kind, text, via: "model", done: true, turn: 0 });
/** 地图上第二层有「局」、有「守」的种子，关主「捉弄」（带一条规则）。 */
const STAGE = 2;
const SEED = (() => {
  for (let s = 1; s < 5000; s++) {
    const d = J.emptyJourney();
    d.stats = { ...d.stats, walked: 2, cleared: 1, seriousMax: 2 };
    (J.handle(d, { type: "journey-start", serious: 0, game: G }, { at: 0, stage: STAGE, seed: () => s }), J.handle(d, { type: "journey-pick", id: null, drop: null, game: G }, { at: 0, stage: STAGE, seed: () => s }));
    const r = d.active;
    if (r.boss.id === "tease" && r.map.layers[1].some((n) => n.type === "game") && r.map.layers.flat().some((n) => n.type === "defend") && r.map.layers[2].length === 3) return s;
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
    d.unlocked = ["gZone", "gEdge", "review"];
  }
  const o = { at: 1_700_000_000_000, stage: STAGE, seed: () => SEED };
  let last = null;
  const deliver = (msgs) => page.evaluate((ms) => ms.forEach((m) => window.__deliver(m)), msgs);
  const push = () => deliver([{ type: "journey", game: G, view: { ...J.journeyView(d, STAGE, J.GO_KIT), last } }]);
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
  await page.evaluate(() => window.__boardGamesPrimer.journey("go"));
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
  if (!c.d.active) (J.handle(c.d, { type: "journey-start", serious: 0, game: G }, c.o), J.handle(c.d, { type: "journey-pick", id: null, drop: null, game: G }, c.o));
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

/** 走到第 layer 层（1 起）里某种格、开那一关。 */
async function enter(c, layer, type, cards) {
  jump(c, layer, cards);
  const g = c.d.active.map.layers[layer].find((n) => n.type === type) ?? c.d.active.map.layers[layer][0];
  nodeById(c.d.active.map, c.d.active.at).next = [g.id];
  await c.push();
  await call(c.page, "choose", g.id);
  await c.pump();
  await ready(c.page);
  await idle(c.page);
  return g;
}

const SCENES = {
  // 地图：过了开局那道死活题、拿了一张卡，在第二层前
  map: async (c) => {
    await toPick(c);
    const offer = c.d.active.offer.cards;
    await call(c.page, "pick", offer[0]);
    await c.pump();
    await c.deliver([her("走吧。顶上那个是我——小心脚下。", "opening")]);
  },
  // 三选一：过了开局、围棋的卡
  pick: async (c) => {
    await toPick(c);
    await c.deliver([her("嗯，一手就定了。挑一张。")]);
  },
  // 一关：第四层的死活题，带着「透视」「试错」，下了第一手
  puzzle: async (c) => {
    jump(c, 3, ["gPeek", "gTries"]);
    const p = c.d.active.map.layers[3].find((n) => n.type === "puzzle") ?? null;
    if (p) nodeById(c.d.active.map, c.d.active.at).next = [p.id];
    else c.d.active.map.layers[3][0].type = "puzzle";
    await c.push();
    await call(c.page, "choose", (p ?? c.d.active.map.layers[3][0]).id);
    await c.pump();
    await ready(c.page);
    await call(c.page, "solve", 1);
    await c.pump();
    await c.deliver([her("找到要点了？还没完。")]);
  },
  // 一关：第二层的「局」（9 路），带着「禁区」「悔一手」，下了十几手
  level: async (c) => {
    await enter(c, 1, "game", ["gZone", "undo", "gKomi"]);
    await call(c.page, "setup", ["E5", "F6", "C4", "F4"]);
    await c.pump();
    await c.page.waitForTimeout(200);
    await c.deliver([her("第 2 层 · 局。框着那块我前六手不碰。")]);
  },
};

const LIST = [];
for (const k of ["map", "pick", "puzzle", "level"]) {
  LIST.push({ name: `r4-${k}-light`, scene: k, w: 900, h: 620 });
  LIST.push({ name: `r4-${k}-dark`, scene: k, w: 900, h: 620, theme: "dark" });
  LIST.push({ name: `r4-${k}-narrow`, scene: k, w: 420, h: 620 });
}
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
      棋盘: snap.level ? { 关: `${snap.level.node} ${snap.level.type}`, 路: snap.level.size, 已下: snap.level.moves, 标点: snap.marks, 题: snap.level.puzzle } : null,
    };
  });
  console.log(s.name, JSON.stringify(text));
  await c.page.close();
}
await (await browserP).close();
server.close();
rmSync(tmp, { recursive: true, force: true });
