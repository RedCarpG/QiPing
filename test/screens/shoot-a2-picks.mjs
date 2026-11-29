// 这几处给人挑方向的静帧：真页面停在关键时刻，叠一层临时的 DOM / 画布截下来。
// 不是产品代码：web/、src/ 一个字没改；第 6 条「没有树影」那一张是本机小服务器发 feel-lighting.js 时临时插一行（只在截图里）。
//   node test/screens/shoot-a2-picks.mjs --out <目录> [--only bond,tree] [--fine] [--probe]
//   幕（--only 用前缀）：
//     第 4 条  bond（棋缘页：现在 · 甲 一排印 · 乙 手卷）、rankup（升阶那一刻在棋盘上：现在 · 甲 按一枚新印 三个时刻）、
//             open（开局：现在 · 丙「请」字印 三个时刻）
//     第 6 条  tree-gomoku、tree-go（白天：现在 · 甲 盘面上树影淡一半 · 丙 对局里树影淡到两成）、tree-night（夜里：没有树影，几个方向一样）
//     第 12 条 chat（现在 · 甲 长句用正文 · 乙 第一个短句书法、后面正文）
//     第 13 条 side（宽窗口侧边栏：现在 · 甲 一笔水墨的势 · 乙 她的神色字）
//     第 28 条 map（游历地图：现在 · 甲 舆图 · 乙 只换格子；地图本身就是甲，这一幕的叠层量的是旧方框，只留作当时的记录）
//     第 29 条 boss（关主那一关：现在 · 甲 大字「捉弄」三个时刻 · 乙 上沿和侧边栏朱色）
//     确认轮（挑完以后）：第 13 条 pages-a、pages-b（宽 1200 侧边栏：对话页 · 这一局的回顾 · 以前的；A 回顾并进「复盘」、B 新的一页「棋录」）、
//             pages-narrow（380 宽拉开抽屉：A · B）；第 29 条 bossv1-light / -dark（竖写「关主」）、bossv2-light / -dark（加一枚朱印「捉弄」），各三个时刻
//     第 31 条 bar-wide、bar-mid、bar-narrow（上沿，1200 / 760 / 380 宽，对弈中带一个提议：现在 · 甲 分两层 · 乙「局」印 · 丙 按场景换；
//             宽的多一张 cx 丙在别的场景放什么）。每张都量按钮大小、能拖的空白，写进 bar-measure.json；每个方向再拼一张三种宽度并排的 bar-<方向>-sheet.png
//   每幕每个方向一张 <幕>-<方向>.png，再拼一张 <幕>-sheet.png（带标签）。默认本机显卡、1 倍像素、?litq=low、降优先级（launch.mjs）。
//   要 Playwright（NODE_PATH）、Python + Pillow、esbuild（游历那两幕编 src/journey.ts）；
//   叠层里的书法字用整套字体（字体子集里没有「请」「捉弄」这些）：--fonts <目录>，里面要有 MaShanZheng_400Regular.ttf、ZhiMangXing_400Regular.ttf
//   （npm pack @expo-google-fonts/<名字> 解开就是，见 fonts/subset.py）。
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
const OUT = resolve(typeof opt("out") === "string" ? opt("out") : join(tmpdir(), "qiping-a2-picks"));
const ONLY = typeof opt("only") === "string" ? opt("only").split(",") : null;
const FINE = !!opt("fine");
const PROBE = !!opt("probe");
const FONTS = typeof opt("fonts") === "string" ? resolve(opt("fonts")) : null;
mkdirSync(OUT, { recursive: true });

const FAKE = `
  const q = new URLSearchParams(location.search);
  if (q.get("theme") === "dark") document.documentElement.dataset.theme = "dark";
  window.__sent = [];
  window.cirra = { send: (m) => window.__sent.push(m), onMessage: (fn) => { window.__deliver = fn; }, drag() {}, close() {}, onPause() {}, onResume() {} };
`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".json": "application/json", ".svg": "image/svg+xml", ".ttf": "font/ttf" };
// 第 6 条：?a2notree 时，发 feel-lighting.js 前在 paintGoboTree 里画树那一段前面插一句「早点回」（窗格照画）
const NOTREE = "  if (globalThis.__a2NoTree) { g.restore(); return; }\n  const R = rand(123);";
const server = createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/_/window.js") return res.writeHead(200, { "content-type": "text/javascript" }).end(FAKE);
  if (url.pathname.startsWith("/_a2/") && FONTS) {
    const f = join(FONTS, url.pathname === "/_a2/big.ttf" ? "ZhiMangXing_400Regular.ttf" : "MaShanZheng_400Regular.ttf");
    return res.writeHead(200, { "content-type": "font/ttf" }).end(readFileSync(f));
  }
  const file = normalize(join(web, url.pathname === "/" ? "index.html" : url.pathname));
  if (!file.startsWith(web) || !existsSync(file)) return res.writeHead(404).end();
  let body = readFileSync(file);
  if (url.pathname === "/feel-lighting.js") body = body.toString("utf8").replace("  const R = rand(123);", NOTREE);
  res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(body);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}/`;

// ---- 局面、消息（和 shoot-audit2 同一套；着法从共用场景库来的照场景库）----
const { at15, g9 } = await import(pathToFileURL(join(web, "debug-scenes.js")).href);
const GOMOKU = ["H8", "H9", "I7", "G9", "G7", "I9", "J6", "F9", "K5", "G10", "I10", "F11"].map(at15);
// 9 路中盘：黑在左、白在右，各一道墙，中间几颗（没有提子）
const GO9 = [
  [2, 2], [6, 2], [2, 4], [6, 4], [2, 6], [6, 6], [3, 3], [5, 3], [3, 5], [5, 5], [4, 2], [4, 6], [3, 4], [5, 4], [2, 3], [6, 3], [2, 5], [6, 5], [1, 4], [7, 4],
].map(([x, y]) => g9(x, y));
const PREFS = { collapsed: false, tab: "game", mode: "play", level: "adaptive", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", goSize: 9, goHandicap: 0, afterTalk: true };
const LEFT = { type: "left", available: true, left: { round: 4, day: 71, dayMax: 100, low: false, ready: true, level: "normal" } };
const her = (id, text, turn, kind = "moment", via = "model") => ({ type: "her", id, kind, text, via, done: true, turn });
const chat = (question, answer, turn) => ({ type: "chat", question, answer, turn });
const SAYS = [her("c", "开局还算稳，你这手挂得早了点。", 2), her("d", "先手在我这儿，我往中间压一压，看你怎么应。", 5), her("b", "这一手有点意思。", 8)];
const LONG = "还行，不过你右下那块漏了一个口子——我要是在 J10 补一手，你这边就难受了。";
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
const STAGES = ["初识", "熟识", "棋友", "老对手", "知己"];

// ---- 幕 ----
// 每幕：item（第几条）、w/h、night、theme、prefs、steps（同 shoot-audit2 的 op）、variants（方向 → 标签）、frames（动的方向：几个时刻）
const W = { w: 1200, h: 780 };
const SCENES = {
  bond: { item: 4, ...W, prefs: { tab: "bond" }, steps: [["setup", GOMOKU, { you: "black" }], ["msg", BOND, ALBUM]], crop: [805, 80, 395, 360], k: 1, variants: { now: "现在", a: "甲 五枚印（棋缘页头）", b: "乙 一段手卷" } },
  rankup: {
    item: 4,
    ...W,
    steps: [["setup", GOMOKU, { you: "black" }], ["msg", ...SAYS, her("r", "……老对手了啊。下一盘，我可不让你。", 12, "moment")]],
    variants: { now: "现在：只有她一句话", a1: "甲 升阶 · 0.2 秒 印从上落下", a2: "甲 · 0.5 秒 按下、朱色洇开", a3: "甲 · 2 秒 印留在盘边、她的话在下面" },
  },
  open: { item: 4, ...W, steps: [["setup", [], { you: "black" }]], variants: { now: "现在：新局笺收起、空盘", c1: "丙 开局 · 0.15 秒「请」淡入", c2: "丙 · 0.4 秒 最浓", c3: "丙 · 0.8 秒 化开淡出" } },
  "tree-gomoku": { item: 6, ...W, steps: [["setup", GOMOKU, { you: "black" }], ["msg", ...SAYS]], variants: { now: "现在（白天 12:00）· 乙 不动 也是这样", a: "甲 盘面上树影淡一半（窗格照旧）", c: "丙 对局里树影淡到两成（复盘、没开局时照现在）" } },
  "tree-go": { item: 6, ...W, prefs: { game: "go" }, steps: [["setup", GO9, { game: "go", size: 9 }], ["msg", ...SAYS]], variants: { now: "现在（白天 12:00）· 乙 不动", a: "甲 盘面上树影淡一半", c: "丙 对局里淡到两成" } },
  "tree-night": { item: 6, ...W, night: true, steps: [["setup", GOMOKU, { you: "black" }], ["msg", ...SAYS]], variants: { now: "夜里 21:00：只有灯，没有树影（甲乙丙都一样）" } },
  chat: { item: 12, ...W, steps: [["setup", GOMOKU, { you: "black" }], ["msg", ...SAYS, chat("这步怎么样？", LONG, 12)]], crop: [805, 80, 395, 700], k: 1, variants: { now: "现在：长回答整段书法", a: "甲 长句、带坐标的用正文（短句照旧书法）", b: "乙 第一个短句书法，后面接正文" } },
  side: { item: 13, ...W, steps: [["setup", GOMOKU, { you: "black" }], ["msg", ...SAYS]], crop: [805, 80, 395, 700], k: 1, variants: { now: "现在 · 丙 不动 也是这样", a: "甲 一笔水墨的「势」", b: "乙 她的神色：一个字" } },
  // 确认轮：第 13 条页签怎么分（A 并进「复盘」、B 新的一页「棋录」）
  ...Object.fromEntries(
    ["a", "b"].map((p) => [
      `pages-${p}`,
      {
        item: 13,
        draw: "pages",
        ...W,
        steps: [["setup", GOMOKU, { you: "black" }], ["msg", ...SAYS, RECORDS]],
        crop: [805, 0, 395, 780],
        k: 1,
        variants: {
          now: "现在：对局 · 复盘 · 棋缘 · 设置",
          talk: `${p === "a" ? "A" : "B"} 对话页：她的神色（乙）`,
          look: p === "a" ? "A 复盘页 · 这一局（下着时）：势 + 记事" : "B 棋录页 · 这一局：势 + 记事",
          old: p === "a" ? "A 复盘页 · 以前的" : "B 棋录页 · 以前的",
        },
      },
    ]),
  ),
  "pages-c": {
    item: 13,
    draw: "pagesC",
    ...W,
    steps: [["setup", GOMOKU, { you: "black" }], ["msg", ...SAYS, RECORDS]],
    crop: [805, 0, 395, 780],
    k: 1,
    variants: { now: "现在：对局 · 复盘 · 棋缘 · 设置", talk: "C 对局 · 对话（她的神色）", review: "C 对局 · 复盘（这一局：势 + 记事）", log: "C 对局 · 棋录（以前的）" },
  },
  // 做好以后（没有叠层，真页面）：对话 · 复盘（下着时的势）· 棋录；窄窗口
  ...Object.fromEntries(
    [["talk", null], ["review", '.sub2 [data-sub="review"]'], ["log", '.sub2 [data-sub="old"]']].map(([k, click]) => [
      `made13-${k}`,
      { item: 13, ...W, steps: [["setup", GOMOKU, { you: "black" }], ["msg", ...SAYS, RECORDS], ...(click ? [["click", `#p-game ${click}`]] : [])], crop: [805, 0, 395, 780], k: 1, variants: { now: `0.54.0 ${k}` } },
    ]),
  ),
  "made13-narrow": { item: 13, w: 380, h: 600, steps: [["setup", GOMOKU, { you: "black" }], ["msg", ...SAYS], ["click", "#chat-toggle"]], k: 1, variants: { now: "0.54.0 窄窗口" } },
  ...Object.fromEntries(
    ["light", "dark"].map((t) => [
      `made29-${t}`,
      {
        item: 29,
        journey: "boss",
        ...W,
        theme: t,
        k: 0.6,
        bossAt: { t1: 250, t2: 1000, t3: 1400, end: 2600 },
        variants: { t1: `0.54.0 ${t === "dark" ? "深色" : "浅色"} · 0.25 秒`, t2: "· 1.0 秒 停住、按印", t3: "· 1.4 秒 化开", end: "· 播完：印在盘左上角" },
      },
    ]),
  ),
  "pages-narrow": { item: 13, draw: "pages", w: 380, h: 600, steps: [["setup", GOMOKU, { you: "black" }], ["msg", ...SAYS], ["click", "#chat-toggle"]], k: 1, variants: { now: "现在（380 宽，拉开抽屉）", a: "A 对话 · 复盘 · 棋缘 · 设置", b: "B 对话 · 棋录 · 复盘 · 棋缘 · 设置", c: "C 对局 · 棋缘 · 设置（对局里 对话 · 复盘 · 棋录）" } },
  // 确认轮：第 29 条 乙 + 竖写大字「关主」（一：只有大字；二：加一枚朱印「捉弄」）；浅色、深色
  ...Object.fromEntries(
    ["1", "2"].flatMap((v) =>
      ["light", "dark"].map((t) => [
        `bossv${v}-${t}`,
        {
          item: 29,
          draw: "boss2",
          journey: "boss",
          ...W,
          theme: t,
          k: 0.6,
          variants: {
            t1: `${v === "1" ? "一" : "二"} ${t === "dark" ? "深色" : "浅色"} · 0.25 秒「关主」砸下`,
            t2: `· 1.0 秒 停住${v === "2" ? "，朱印「捉弄」按在左下" : ""}`,
            t3: `· 1.6 秒 化开${v === "2" ? "，印落到盘左上角" : ""}`,
          },
        },
      ]),
    ),
  ),
  // 第 31 条：上沿。东西最多的时候：对弈中、手动选档（认真），她提议换一档（上沿多一个「换成全力以赴」）
  ...Object.fromEntries(
    [["wide", 1200, 780], ["mid", 760, 520], ["narrow", 380, 600]].map(([k, w, h]) => [
      `bar-${k}`,
      {
        item: 31,
        draw: "bar",
        w,
        h,
        prefs: { level: "normal" },
        steps: [["setup", GOMOKU, { you: "black" }], ["msg", ...SAYS, { type: "shift-offer", game: "gomoku", level: "hard" }]],
        variants: { now: "现在", a: "甲 分两层", b: "乙 收进一枚「局」印", c: "丙 按场景换", ...(k === "wide" ? { cx: "丙 别的场景这一行放什么" } : {}) },
      },
    ]),
  ),
  map: { item: 28, journey: "map", ...W, crop: [0, 0, 800, 700], k: 0.75, variants: { now: "现在", a: "甲 舆图：一条山路", b: "乙 只换格子：印章 + 毛笔线" } },
  boss: { item: 29, journey: "boss", ...W, variants: { now: "现在", a1: "甲 关主登场 · 0.25 秒 大字砸下", a2: "甲 · 1.0 秒 停住", a3: "甲 · 1.6 秒 落成盘角一枚印", b: "乙 上沿、侧边栏换朱色，她那句书法" } },
};

// ---- 游历（同 shoot-r2：src/journey.ts 用 esbuild 编一份，页面发的 journey-* 照真的处理）----
let J = null;
let jtmp = null;
let SEED = 7;
const needJourney = Object.entries(SCENES).some(([n, s]) => s.journey && (!ONLY || ONLY.some((o) => n.startsWith(o))));
if (needJourney) {
  const esbuild = require("esbuild");
  // 这台机器的沙箱里 esbuild 写不了系统临时目录：编到仓库里一个临时目录，跑完删掉
  jtmp = mkdtempSync(join(root, ".a2picks-"));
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

async function journey(page, kind, bossAt = null) {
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
  const ready = async () => {
    for (let k = 0; k < 200; k++) {
      const ok = await page.evaluate(() => {
        const s = window.__boardGamesPrimer.snapshot();
        return !!(s.level && (s.level.state === "ready" || s.level.state === "over"));
      });
      if (ok) return;
      await page.clock.runFor(100);
    }
  };
  await deliver([{ type: "prefs", prefs: JPREFS, talkLevel: "normal" }, LEFT]);
  await push();
  await page.evaluate(() => window.__boardGamesPrimer.journey());
  await pump();
  // 摆到某一层前（同 shoot-r2 的 jump）
  const jump = (layer, cards) => {
    if (!d.active) (J.handle(d, { type: "journey-start", serious: 0 }, o), J.handle(d, { type: "journey-pick", id: null, drop: null }, o));
    const run = d.active;
    const path = [];
    let at = run.map.layers[0][0];
    path.push(at.id);
    for (let l = 1; l < layer; l++) {
      at = nodeById(run.map, at.next[0]);
      path.push(at.id);
    }
    d.active = { ...run, at: at.id, path, phase: "map", offer: null, level: null, cards, passed: path.map((id) => ({ node: id, type: nodeById(run.map, id).type, ms: 150_000, attempt: 1 })), playMs: path.length * 150_000 };
    return d.active;
  };
  if (kind === "map") {
    jump(3, ["foresee", "undo"]);
    await push();
    await deliver([jher("走吧，顶上那个是我。小心脚下哦。", "opening")]);
  } else {
    const run = jump(5, ["first", "shallow"]);
    await push();
    await call("choose", run.map.layers[5][0].id);
    await pump();
    if (bossAt !== null) {
      // 做好以后的关主登场：等到大字起（#bossseal 标成 mid）那一刻，再走 bossAt 毫秒就截（不摆子，免得多走钟）
      for (let k = 0; k < 400; k++) {
        if (await page.evaluate(() => document.getElementById("bossseal")?.dataset.at === "mid")) break;
        await page.clock.runFor(10);
      }
      await page.clock.runFor(bossAt);
      return;
    }
    await ready();
    await call("setup", ["I9", "G7", "J10"]);
    await pump();
    await deliver([jher("这盘我挖了几个坑……嘻，小心脚下。")]);
  }
}

// ---- 叠层（在页面里跑）----
function overlay({ name, variant, STAGES }) {
  const $ = (id) => document.getElementById(id);
  const css = getComputedStyle(document.documentElement);
  const V = (k) => css.getPropertyValue(k).trim();
  const stage = $("stage");
  const boardR = () => $("board").getBoundingClientRect();
  const stR = () => stage.getBoundingClientRect();
  const add = (el) => (stage.append(el), el);
  const rough = () => {
    if (!$("a2rough"))
      document.body.insertAdjacentHTML(
        "beforeend",
        `<svg width="0" height="0" style="position:absolute"><filter id="a2rough"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="7"/><feDisplacementMap in="SourceGraphic" scale="3"/></filter><filter id="a2bleed"><feTurbulence type="fractalNoise" baseFrequency="0.05" numOctaves="3" seed="3"/><feDisplacementMap in="SourceGraphic" scale="9"/><feGaussianBlur stdDeviation="0.6"/></filter></svg>`,
      );
  };
  rough();
  /** 一枚印（白文朱印 / 朱框印 / 淡墨框），竖排的字。 */
  const seal = (text, { size = 1.6, kind = "solid", rot = -6, font = "A2 Brush" } = {}) => {
    const d = document.createElement("div");
    const ver = V("--vermilion");
    const ink = V("--seal-ink");
    const txt = V("--text");
    d.style.cssText = `display:inline-flex;flex-direction:column;align-items:center;padding:0.35rem 0.3rem 0.25rem;border-radius:0.3rem;font:400 ${size}rem/1.02 "${font}";rotate:${rot}deg;filter:url(#a2rough);`;
    if (kind === "solid") d.style.cssText += `background:${ver};color:${ink};`;
    else if (kind === "line") d.style.cssText += `border:1.5px solid ${ver};color:${ver};`;
    else d.style.cssText += `border:1.2px dashed color-mix(in srgb, ${txt} 35%, transparent);color:color-mix(in srgb, ${txt} 35%, transparent);`;
    for (const ch of text) d.append(Object.assign(document.createElement("span"), { textContent: ch }));
    return d;
  };
  /** 终局大字同一个画法（feel-end.js 的 glyph），画到一张画布上、按中心摆。 */
  const big = (text, size, color, { x, y, alpha = 1, scale = 1, rot = -4, halo = true } = {}) =>
    import("/feel-end.js").then(({ glyph }) => {
      const G = glyph(text, size, color, { seed: 5, dry: 0.5, angle: 0.4, halo: halo ? V("--win-under") || "rgba(250,244,230,0.8)" : null });
      const cv = document.createElement("canvas");
      cv.width = G.cv.width;
      cv.height = G.cv.height;
      cv.getContext("2d").drawImage(G.cv, 0, 0);
      const st = stR();
      cv.style.cssText = `position:absolute;width:${G.w}px;height:${G.h}px;left:${x - st.left - G.w / 2}px;top:${y - st.top - G.h / 2}px;opacity:${alpha};transform:scale(${scale}) rotate(${rot}deg);pointer-events:none;z-index:6`;
      return add(cv);
    });
  return { name, variant, $, V, stage, boardR, stR, add, seal, big, STAGES };
}

/** 第 31 条：量上沿（在页面里跑）。可点的：看得见的按钮（含叠层加的）；能拖的：#bar 上不是按钮的地方（cirra.drag($("bar"))），
 *  另算「连字也没有」的空白（文字上按住也能拖，但看着不像能拖的地方）。叠层挪到棋盘下沿 / 侧边栏的按钮也算进可点的。 */
function measureBar() {
  const bar = document.getElementById("bar");
  const B = bar.getBoundingClientRect();
  const vis = (e) => {
    const r = e.getBoundingClientRect();
    const cs = getComputedStyle(e);
    return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none" && !e.closest("[hidden]");
  };
  const btns = [...document.querySelectorAll("#bar button, [data-a2act] button, button[data-a2act]")].filter(vis);
  const hits = btns.map((e) => {
    const r = e.getBoundingClientRect();
    return { t: (e.getAttribute("aria-label") || e.textContent).trim().replace(/\s+/g, " ").slice(0, 12), w: Math.round(r.width), h: Math.round(r.height), inBar: r.top < B.bottom && r.bottom > B.top, off: r.right > innerWidth + 1 ? "出了窗口" : "" };
  });
  // 沿 x 量：被按钮占的、被文字占的
  const cover = (els) => {
    const xs = els.map((e) => e.getBoundingClientRect()).filter((r) => r.top < B.bottom && r.bottom > B.top).map((r) => [Math.max(B.left, r.left), Math.min(B.right, r.right)]).sort((a, b) => a[0] - b[0]);
    const free = [];
    let x = B.left;
    for (const [a, b] of xs) {
      if (a > x) free.push(b > x ? a - x : a - x);
      x = Math.max(x, b);
    }
    if (B.right > x) free.push(B.right - x);
    return free.filter((v) => v > 0).map(Math.round);
  };
  const texts = [...bar.querySelectorAll("#status, .ntitle, [data-a2text]")].filter(vis);
  const dragFree = cover(btns);
  const blank = cover([...btns, ...texts]);
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  return { bar: [Math.round(B.width), Math.round(B.height)], hits, drag: { total: sum(dragFree), biggest: Math.max(0, ...dragFree) }, blank: { total: sum(blank), biggest: Math.max(0, ...blank) } };
}
const MEASURE = [];

const { browser, gpu, renderer } = await launchBrowser(chromium, { lit: true });
console.error("renderer", gpu ? renderer : "(软件渲染)");
const DRAW = (await import(pathToFileURL(join(here, "a2-picks-draw.mjs")).href)).DRAW;

for (const [name, s] of Object.entries(SCENES)) {
  if (ONLY && !ONLY.some((o) => name.startsWith(o))) continue;
  const files = [];
  for (const [variant, label] of Object.entries(s.variants)) {
    const page = await browser.newPage({ viewport: { width: s.w, height: s.h }, deviceScaleFactor: 1 });
    page.on("pageerror", (e) => console.error(name, variant, e.message));
    const t0 = new Date(s.night ? "2026-11-22T21:00:00" : "2026-11-22T12:00:00");
    await page.clock.install({ time: t0 });
    await page.clock.pauseAt(new Date(t0.getTime() + 1000));
    // 游历的卡（「先手」多摆的那颗子）用 Math.random：每页同一个种子，几张图局面一样
    await page.addInitScript(() => {
      let a = 20261124;
      Math.random = () => ((a = (a + 0x6d2b79f5) | 0), (((a ^ (a >>> 15)) * (1 | a)) >>> 0) / 4294967296);
    });
    const noTree = s.item === 6 && variant !== "now";
    if (noTree) await page.addInitScript(() => (globalThis.__a2NoTree = true));
    const q = [FINE ? "" : "litq=low", s.theme === "dark" ? "theme=dark" : ""].filter(Boolean).join("&");
    await page.goto(`${base}?${q}`);
    await page.addStyleTag({ content: "*, *::before, *::after { transition: none !important; }" });
    if (FONTS)
      await page.addStyleTag({
        content: `@font-face{font-family:"A2 Brush";src:url(/_a2/brush.ttf) format("truetype");font-display:block}
@font-face{font-family:"A2 Big";src:url(/_a2/big.ttf) format("truetype");font-display:block}
@font-face{font-family:"BG Big";src:url(/_a2/big.ttf) format("truetype");font-display:block;unicode-range:U+4E00-9FFF}`,
      });
    await page.waitForFunction(() => !!window.__deliver);
    const deliver = (list) => page.evaluate((ms) => ms.forEach((m) => window.__deliver(m)), list);
    if (s.journey) await journey(page, s.journey, s.bossAt?.[variant] ?? null);
    else {
      await deliver([{ type: "prefs", prefs: { ...PREFS, ...(s.prefs ?? {}) }, talkLevel: "normal" }, LEFT]);
      await page.clock.runFor(100);
      for (const [op, ...a] of s.steps ?? []) {
        if (op === "setup") await page.evaluate(([m, o]) => (window.__boardGamesSetup(m, o), window.__boardGamesHush()), a);
        else if (op === "msg") await deliver(a);
        else if (op === "click") await page.click(a[0]);
        await page.clock.runFor(120);
      }
    }
    await page.evaluate(() => document.fonts.ready);
    if (FONTS) await page.evaluate(() => Promise.all(['40px "A2 Brush"', '40px "A2 Big"', '40px "BG Big"'].map((f) => document.fonts.load(f, "请捉弄知己初识熟识棋友老对手静疑喜势关主对话棋录"))));
    await page.mouse.move(2, s.h - 2);
    if (!s.bossAt) {
      await page.evaluate(() => (window.__boardGamesHush?.(), window.__boardGamesFeel?.finish?.()));
      await page.clock.runFor(2400);
    }
    if (variant !== "now") {
      await page.evaluate(`(${overlay.toString()})`); // 先检查能解析
      await page.evaluate(
        ([o, d, nm, v, st]) => {
          const ctx = eval(`(${o})`)({ name: nm, variant: v, STAGES: st });
          return eval(`(${d})`)(ctx);
        },
        [overlay.toString(), (DRAW[name === "pages-narrow" && variant === "c" ? "pagesC" : s.draw ?? name]?.toString() ?? "() => {}"), name, variant, STAGES],
      );
      await page.evaluate(() => document.fonts.ready);
    }
    await page.waitForTimeout(250);
    if (PROBE && variant === "now")
      console.log(
        name,
        await page.evaluate(() => {
          const r = (sel) => {
            const e = document.querySelector(sel);
            if (!e) return null;
            const b = e.getBoundingClientRect();
            return `${sel} ${Math.round(b.x)},${Math.round(b.y)} ${Math.round(b.width)}x${Math.round(b.height)} :: ${e.outerHTML.slice(0, 700)}`;
          };
          return ["#board", "#stage", ".page:not([hidden])", "#p-game .sub2", ".e.her.latest", "#status", "#p-bond > *:first-child", "#primer-list", "#p-primer"].map(r).filter(Boolean).join("\n");
        }),
      );
    if (s.item === 31) MEASURE.push({ name, variant, ...(await page.evaluate(measureBar)) });
    const f = join(OUT, `${name}-${variant}.png`);
    await page.screenshot({ path: f });
    if (noTree) {
      // 这一张是「没有树影」的；和「现在」那张在棋盘那一块按比例混（边上羽化 24 像素），盘外照「现在」
      const b = await page.evaluate(() => {
        const r = document.getElementById("board").getBoundingClientRect();
        return [r.x, r.y, r.width, r.height];
      });
      const k = variant === "a" ? 0.5 : 0.8;
      const py = spawnSync(
        process.platform === "win32" ? "python" : "python3",
        [
          "-c",
          `
import sys,json
from PIL import Image, ImageDraw, ImageFilter
now=Image.open(sys.argv[1]).convert("RGB"); no=Image.open(sys.argv[2]).convert("RGB")
x,y,w,h=json.loads(sys.argv[3]); k=float(sys.argv[4])
m=Image.new("L",now.size,0); ImageDraw.Draw(m).rectangle([x+12,y+12,x+w-12,y+h-12],fill=int(255*k))
m=m.filter(ImageFilter.GaussianBlur(12))
Image.composite(no,now,m).save(sys.argv[2])`,
          join(OUT, `${name}-now.png`),
          f,
          JSON.stringify(b),
          String(k),
        ],
        { encoding: "utf8" },
      );
      if (py.status !== 0) console.error(py.stderr);
    }
    files.push([f, label]);
    console.log(f);
    await page.close();
  }
  // 拼一张：一行最多 3 张，缩到 0.5，上面写标签
  const sheet = join(OUT, `${name}-sheet.png`);
  const py = spawnSync(
    process.platform === "win32" ? "python" : "python3",
    [
      "-c",
      `
import sys,json
from PIL import Image, ImageDraw, ImageFont
fl=json.loads(sys.argv[2]); cr=json.loads(sys.argv[3])
ims=[Image.open(f).convert("RGB") for f,_ in fl]
if cr: ims=[im.crop((cr[0],cr[1],cr[0]+cr[2],cr[1]+cr[3])) for im in ims]
k=float(sys.argv[4]); w,h=int(ims[0].width*k),int(ims[0].height*k); top=34; cols=min(3,len(ims)) if len(ims)!=4 else 2
rows=(len(ims)+cols-1)//cols
try: font=ImageFont.truetype("msyh.ttc",19)
except Exception: font=ImageFont.load_default()
s=Image.new("RGB",(w*cols+8*(cols-1),(h+top)*rows+8*(rows-1)),(60,56,52)); d=ImageDraw.Draw(s)
for i,(im,(f,l)) in enumerate(zip(ims,fl)):
  X=(i%cols)*(w+8); Y=(i//cols)*(h+top+8); s.paste(im.resize((w,h),Image.LANCZOS),(X,Y+top)); d.text((X+10,Y+6),l,fill=(245,236,220),font=font)
s.save(sys.argv[1])`,
      sheet,
      JSON.stringify(files),
      JSON.stringify(s.crop ?? null),
      String(s.k ?? 0.5),
    ],
    { encoding: "utf8" },
  );
  if (py.status !== 0) console.error(py.stderr);
  console.log(sheet);
}
await browser.close();
server.close();
if (MEASURE.length) {
  writeFileSync(join(OUT, "bar-measure.json"), JSON.stringify(MEASURE, null, 1));
  for (const m of MEASURE) console.log(m.name, m.variant, `上沿 ${m.bar.join("×")}`, `能拖（不是按钮）${m.drag.total}，最大一段 ${m.drag.biggest}`, `连字也没有 ${m.blank.total}，最大一段 ${m.blank.biggest}`, m.hits.map((h) => `${h.t} ${h.w}×${h.h}${h.inBar ? "" : "（不在上沿）"}${h.off ? `（${h.off}）` : ""}`).join(" · "));
  // 每个方向一张：宽、中、窄三张并排（同一个高度）
  const by = {};
  for (const m of MEASURE) (by[m.variant] ??= []).push(join(OUT, `${m.name}-${m.variant}.png`));
  for (const [v, list] of Object.entries(by)) {
    if (list.length < 2) continue;
    const py = spawnSync(process.platform === "win32" ? "python" : "python3", ["-c", `
import sys,json
from PIL import Image, ImageDraw, ImageFont
fl=json.loads(sys.argv[2]); ims=[Image.open(f).convert("RGB") for f in fl]; H=600; top=34
ims=[im.resize((int(im.width*H/im.height),H),Image.LANCZOS) for im in ims]
try: font=ImageFont.truetype("msyh.ttc",19)
except Exception: font=ImageFont.load_default()
W=sum(i.width for i in ims)+8*(len(ims)-1); s=Image.new("RGB",(W,H+top),(60,56,52)); d=ImageDraw.Draw(s); x=0
d.text((10,6),sys.argv[3],fill=(245,236,220),font=font)
for im in ims: s.paste(im,(x,top)); x+=im.width+8
s.save(sys.argv[1])`, join(OUT, `bar-${v}-sheet.png`), JSON.stringify(list), `${SCENES["bar-wide"].variants[v]}（宽 1200 · 中 760 · 窄 380）`], { encoding: "utf8" });
    if (py.status !== 0) console.error(py.stderr);
  }
}
if (jtmp) rmSync(jtmp, { recursive: true, force: true });
