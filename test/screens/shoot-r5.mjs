// 揭棋和奇遇（R5，docs/board-games/journey-design.md §4.9、plan-done.md §9）的截图：揭棋开局、中盘翻开几个、结束全部翻开（下完的盘面、复盘「全部翻开」）、
// 新局笺（玩法里的「揭棋」、细则「士象自由」）、游历的奇遇格（地图、一关揭棋进行中）、三张揭棋的卡的三选一；浅色、深色、窄窗口。
// node test/screens/shoot-r5.mjs [--only <名字>]（要 Playwright）。照 shoot-r3.mjs：本机小服务器 + 假宿主，
// 游历那一半是真的（src/journey.ts 用 esbuild 编一份）。每张截完把上沿、侧边栏的字和公开的局面（暗子写 x）打出来，核对用。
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

const tmp = mkdtempSync(join(tmpdir(), "shoot-r5-"));
process.on("exit", () => rmSync(tmp, { recursive: true, force: true })); // 出错中途退出也删
await esbuild.build({ entryPoints: [join(root, "src", "journey.ts")], bundle: true, format: "esm", platform: "node", outfile: join(tmp, "journey.mjs"), logLevel: "silent" });
const J = await import(pathToFileURL(join(tmp, "journey.mjs")).href);
const { nodeById } = await import(pathToFileURL(join(web, "journey", "map.js")).href);
const { newJieqi, jieqiView, JieqiSearch } = await import(pathToFileURL(join(web, "jieqi.js")).href);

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

const LEFT = { type: "left", available: true, left: { round: 9, day: 71, dayMax: 100, low: false, ready: true, level: "normal" } };
let said = 0;
const her = (text, kind = "moment") => ({ type: "her", id: `s${++said}`, kind, text, via: "model", done: true, turn: 0 });

/** 一盘揭棋：种子 SEED，双方用揭棋的引擎（1 层）走 n 步（截图用的着法，Node 里算好，页面照摆）。 */
const SEED = 20261117;
function line(n) {
  const g = newJieqi({ seed: SEED });
  const out = [];
  for (let k = 0; k < n && !g.over; k++) {
    const m = new JieqiSearch(jieqiView(g), "normal", { maxDepth: 1, now: () => 0, rng: () => 0.3 }).run().move;
    g.play(m);
    out.push(m);
  }
  return out;
}

const PLAY_PREFS = { collapsed: false, tab: "game", mode: "jieqi", level: "normal", adaptOffered: true, adaptSeen: true, game: "xiangqi", xqSide: "red", sides: { xiangqi: "first" }, xqHandicap: "none", xqGiver: "her", talkLevel: "normal" };

async function openPlay(s, prefs = {}) {
  const page = await (await browserP).newPage({ viewport: { width: s.w, height: s.h }, deviceScaleFactor: 2, reducedMotion: "reduce" });
  page.on("pageerror", (e) => console.error(s.name, "页面出错：", e.message));
  await page.goto(`${base}?theme=${s.theme ?? "light"}`);
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(
    (ms) => ms.forEach((m) => window.__deliver(m)),
    [{ type: "prefs", prefs: { ...PLAY_PREFS, ...prefs }, talkLevel: "normal" }, LEFT, { type: "access", access: { can: { jieqi: true, blitz: true } } }],
  );
  return { page, s };
}

const setup = (page, moves) => page.evaluate((m) => window.__boardGamesSetup(m, { game: "xiangqi", mode: "jieqi", seed: 20261117 }), moves);

// ── 游历 ─────────────────────────────
const STAGE = 2;
const G = "xiangqi";
const JSEED = (() => {
  for (let s = 1; s < 5000; s++) {
    const d = J.emptyJourney();
    d.stats = { ...d.stats, walked: 2, cleared: 1, seriousMax: 1 };
    (J.handle(d, { type: "journey-start", serious: 0, game: G }, { at: 0, stage: STAGE, seed: () => s }), J.handle(d, { type: "journey-pick", id: null, drop: null, game: G }, { at: 0, stage: STAGE, seed: () => s }));
    const r = d.active;
    if (r.map.layers[1].some((n) => n.type === "odd") && r.map.layers[2].length === 3) return s;
  }
  return 7;
})();

async function openJourney(s) {
  const page = await (await browserP).newPage({ viewport: { width: s.w, height: s.h }, deviceScaleFactor: 2, reducedMotion: "reduce" });
  page.on("pageerror", (e) => console.error(s.name, "页面出错：", e.message));
  await page.goto(`${base}?theme=${s.theme ?? "light"}`);
  await page.evaluate(() => document.fonts.ready);
  const d = J.emptyJourney();
  d.stats = { ...d.stats, walked: 2, cleared: 1, seriousMax: 1 };
  d.unlocked = ["xHorse", "xBishop", "review", "xReveal", "xFree", "xDark"];
  const o = { at: 1_700_000_000_000, stage: STAGE, seed: () => JSEED };
  const deliver = (msgs) => page.evaluate((ms) => ms.forEach((m) => window.__deliver(m)), msgs);
  const push = () => deliver([{ type: "journey", game: G, view: { ...J.journeyView(d, STAGE, J.XIANGQI_KIT), last: null } }]);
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
      await page.waitForTimeout(60);
    }
  };
  await deliver([{ type: "prefs", prefs: { collapsed: false, tab: "primer", mode: "journey", level: "adaptive", adaptOffered: true, adaptSeen: true, game: G, primerSeen: { xiangqi: true } }, talkLevel: "normal" }, LEFT]);
  await push();
  await page.evaluate(() => window.__boardGamesPrimer.journey("xiangqi"));
  await pump();
  return { page, d, o, deliver, push, pump, s };
}
const call = (page, fn, ...args) => page.evaluate(([f, a]) => window.__boardGamesPrimer.test()[f](...a), [fn, args]);
const ready = (page) =>
  page.waitForFunction(() => {
    const s = window.__boardGamesPrimer.snapshot();
    return s.level && (s.level.state === "ready" || s.level.state === "over" || s.level.state === "over-sent");
  }, null, { timeout: 20_000 });
const idle = (page) => page.waitForFunction(() => !window.__boardGamesPrimer.snapshot().level || !document.querySelector("#status.thinking"), null, { timeout: 30_000 });

/** 这一趟摆到第 1 层（开局过了）、手上 cards。 */
function atStart(c, cards = []) {
  if (!c.d.active) (J.handle(c.d, { type: "journey-start", serious: 0, game: G }, c.o), J.handle(c.d, { type: "journey-pick", id: null, drop: null, game: G }, c.o));
  const run = c.d.active;
  c.d.active = { ...run, at: "0-0", path: ["0-0"], phase: "map", offer: null, level: null, cards, passed: [{ node: "0-0", type: "start", ms: 120_000, attempt: 1 }], playMs: 120_000 };
  return c.d.active;
}

const SCENES = {
  // 揭棋开局：全扣着
  open: async (c) => {
    await setup(c.page, []);
    await c.page.evaluate((m) => window.__deliver(m), her("揭棋。下面是什么，我也不知道。", "opening"));
  },
  // 中盘：走了 12 步，翻开几个
  mid: async (c) => {
    await setup(c.page, line(12));
  },
  // 结束：认输，扣着的全部翻开（虚线外圈）
  end: async (c) => {
    await setup(c.page, line(16));
    // 认输先弹一张小笺
    await c.page.click("#act2");
    await c.page.click("#confirm-yes");
    await c.page.evaluate((m) => window.__deliver(m), her("翻开看看——你那边扣着两个车呢。", "ending"));
  },
  // 复盘：停在第 10 步，「全部翻开」
  review: async (c) => {
    await setup(c.page, line(16));
    // 认输先弹一张小笺
    await c.page.click("#act2");
    await c.page.click("#confirm-yes");
    await c.page.click("#act1");
    await c.page.evaluate(() => window.__boardGamesAt(10));
    await c.page.click("#rv-reveal");
  },
  // 新局笺：玩法选着揭棋、细则展开（士象自由开着）
  sheet: async (c) => {
    await c.page.evaluate(() => window.__deliver({ type: "prefs", prefs: { game: "xiangqi", mode: "jieqi", sheetMore: true, jqFree: true, xqSide: "red", sides: { xiangqi: "first" }, xqHandicap: "none" }, talkLevel: "normal" }));
  },
  // 游历：地图上第二层有奇遇格
  map: async (c) => {
    atStart(c, ["undo"]);
    await c.push();
    await c.deliver([her("走吧。中间那个问号——揭棋，下面扣着什么谁也不知道。", "opening")]);
  },
  // 游历：三选一是三张揭棋的卡
  pick: async (c) => {
    atStart(c);
    c.d.active = { ...c.d.active, phase: "pick", offer: { kind: "pick", cards: ["xReveal", "xFree", "xDark"] } };
    await c.push();
    await c.deliver([her("前面有奇遇。挑一张？")]);
  },
  // 游历：奇遇一关进行中（带翻她、士象自由），走了几步
  odd: async (c) => {
    const run = atStart(c, ["xReveal", "xFree", "undo"]);
    const odd = run.map.layers[1].find((n) => n.type === "odd");
    await c.push();
    await call(c.page, "choose", odd.id);
    await c.pump();
    await ready(c.page);
    await idle(c.page);
    for (const t of ["h2e2", "h0g2"]) {
      await call(c.page, "tap", t);
      await idle(c.page);
      await c.pump();
    }
    await c.deliver([her("翻她？那我自己的子我也不认得了。")]);
  },
};

const LIST = [];
for (const k of ["open", "mid", "end", "review", "sheet"]) LIST.push({ name: `r5-jq-${k}-light`, scene: k, kind: "play", w: 1080, h: 720 });
for (const k of ["open", "mid", "end", "review", "sheet"]) LIST.push({ name: `r5-jq-${k}-dark`, scene: k, kind: "play", w: 1080, h: 720, theme: "dark" });
for (const k of ["mid", "end", "sheet"]) LIST.push({ name: `r5-jq-${k}-narrow`, scene: k, kind: "play", w: 380, h: 640 });
for (const k of ["map", "pick", "odd"]) LIST.push({ name: `r5-odd-${k}-light`, scene: k, kind: "journey", w: 1080, h: 720 });
for (const k of ["map", "pick", "odd"]) LIST.push({ name: `r5-odd-${k}-dark`, scene: k, kind: "journey", w: 1080, h: 720, theme: "dark" });
for (const k of ["pick", "odd"]) LIST.push({ name: `r5-odd-${k}-narrow`, scene: k, kind: "journey", w: 380, h: 640 });

const browserP = chromium.launch();
for (const s of LIST) {
  if (only && only !== s.name && only !== s.scene && only !== s.kind) continue;
  const c = s.kind === "play" ? await openPlay(s) : await openJourney(s);
  await SCENES[s.scene](c);
  await c.page.mouse.move(2, s.h - 2);
  await c.page.waitForTimeout(700);
  await c.page.screenshot({ path: join(here, `${s.name}.png`) });
  const text = await c.page.evaluate(() => {
    const vis = (sel) => [...document.querySelectorAll(sel)].filter((e) => e.offsetParent !== null);
    const t = (sel) => vis(sel).map((e) => e.textContent.trim().replace(/\s+/g, " ")).filter(Boolean);
    const st = window.__boardGames();
    let pj = null;
    try {
      pj = window.__boardGamesPrimer.snapshot();
    } catch {}
    return {
      上沿: t("#status, #modeline"),
      按钮: t(".strip .acts button").filter((x) => x !== "×"),
      新局笺: t("#sheet:not([hidden]) #sheet-line, #sheet:not([hidden]) .seg button:not([hidden]), #sheet:not([hidden]) .note, #sheet:not([hidden]) #jq-free"),
      侧边栏: t(".gopanel .go-line, .gopanel .xq-caps, .xq-moves li, #rv-note, #rv-show button, #p-primer .pr-ask, #p-primer .pr-rule, #p-primer .chip"),
      棋盘那一块: t("#primer-list .jr-card, #primer-list .jr-node, #primer-list .lbl, #primer-list .note"),
      局面: st.xiangqi ? { fen: st.xiangqi.fen, 步: st.xiangqi.moves, 完了: st.xiangqi.over, 记谱: st.xiangqi.texts.slice(-6) } : null,
      复盘: st.xqBoard ?? null,
      关: pj?.level ? { fen: pj.level.fen, 已下: pj.level.moves } : null,
    };
  });
  console.log(s.name, JSON.stringify(text));
  await c.page.close();
}
await (await browserP).close();
server.close();
rmSync(tmp, { recursive: true, force: true });
