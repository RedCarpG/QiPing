// 排版重叠检查（本局页下面的内容突出来、「复盘」和其他文字重叠这类情况）：
// 主要的页各摆一遍（本局笺各状态、新局笺、菜单点进去的各页、游历舆图和一关、启蒙、残局），宽 1200×780、中 900×640、窄 380×620 × 浅、深，
// 每一格在页面里跑 overlap.mjs 的 scanLayout（字压字、子元素掉出带框的父元素、字被裁、字出窗口），列出来；有问题的那一格截图、把地方框红。
//   node test/screens/shoot-overlap.mjs [--only <场景名的一段>] [--size wide|mid|narrow|<宽>x<高>] [--theme light|dark] [--out <目录>] [--json] [--all（没问题的也截）] [--eval <在页面里算的式子，调试用>]
//   退出码：有问题 1，没有 0。要 Playwright（NODE_PATH）。光影关着（同页面测试）；动效照产品默认，截之前 finish() 所有动画。
// 截图不进 git：默认放系统临时目录 qiping-overlap/。已知、有意的（比如棋盘上的坐标字被 canvas 盖着）写进 IGNORE。
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { existsSync, readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, extname, join, normalize, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { tmpdir } from "node:os";
import { scanLayout } from "./overlap.mjs";
import { launchBrowser } from "./launch.mjs";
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
const OUT = resolve(typeof opt("out") === "string" ? opt("out") : join(tmpdir(), "qiping-overlap"));
mkdirSync(OUT, { recursive: true });
const SIZES = { wide: [1200, 780], mid: [900, 640], narrow: [380, 620] };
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
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".json": "application/json", ".svg": "image/svg+xml" };
const server = createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/_/window.js") return res.writeHead(200, { "content-type": "text/javascript" }).end(FAKE);
  const file = normalize(join(web, url.pathname === "/" ? "index.html" : url.pathname));
  if (!file.startsWith(web) || !existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(readFileSync(file));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}/`;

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
const ROW = (id, game, result, turns) => ({ id, game, startedAt: Date.parse("2026-11-20T20:00:00") - turns * 3600e3, mode: "play", level: "normal", you: "black", result, turns, herSaid: 5, youAsked: 1, reviewed: false });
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
  await page.evaluate(() => document.getAnimations().forEach((a) => a.finish?.()));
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

const SCENES = {
  // 本局笺：落子前挑赌注（按钮掉出虚线框）
  "talk-wager-pick": async (page, d) => {
    await d.deliver([{ type: "prefs", prefs: PREFS, talkLevel: "normal" }, LEFT, BOND]);
    await page.evaluate(() => (window.__boardGamesSetup([], { you: "black" }), window.__boardGamesHush()));
    await d.deliver([{ type: "record-id", id: "20261117-201500-a1b2" }, wager(), her("l1", "认真下哦，输了可别赖我。", 0, "opening")]);
    await openChat(page);
  },
  "talk-wager-xq": async (page, d) => {
    await d.deliver([{ type: "prefs", prefs: { ...PREFS, game: "xiangqi" }, talkLevel: "normal" }, LEFT, BOND]);
    await page.evaluate(() => (window.__boardGamesSetup([], { you: "red", game: "xiangqi" }), window.__boardGamesHush()));
    await d.deliver([{ type: "record-id", id: "20261117-201500-a1b2" }, wager(), her("l1", "认真下哦，输了可别赖我。", 0, "opening"), her("l2", "上盘让你捡了便宜，这盘我可不让了。", 0, "opening")]);
    await openChat(page);
  },
  "talk-playing": async (page, d) => {
    await playing("gomoku", GOMOKU)(page, d);
    await d.deliver([wager({ open: false, cur: { stake: "second", by: "you", text: STAKES[0].what } })]);
    await openChat(page);
  },
  // 下完了：复盘那张（autoReview），再点「‹ 对话」回对话那张（笺头「复盘 ›」压着「今日还能说」）
  "ended-review": async (page, d) => {
    await playing("xiangqi", [])(page, d);
    await page.evaluate(() => window.__boardGamesScene("xq-lose", { act: true }));
    await ended(page);
  },
  "ended-talk": async (page, d) => {
    await SCENES["ended-review"](page, d);
    await page.evaluate(() => document.querySelector("#chat-head .ch-go.back")?.click());
  },
  "go-playing": async (page, d) => {
    await d.deliver([{ type: "prefs", prefs: { ...PREFS, game: "go" }, talkLevel: "normal" }, LEFT, BOND]);
    await page.evaluate(() => window.__boardGamesScene("go-capture"));
    await openChat(page);
  },
  olds: async (page, d) => {
    await d.deliver([{ type: "prefs", prefs: PREFS, talkLevel: "normal" }, LEFT, RECORDS]);
    await openMenuPage(page, "old");
  },
  "sheet-gomoku": async (page, d) => {
    await d.deliver([{ type: "prefs", prefs: PREFS, talkLevel: "normal" }, LEFT, BOND]);
    await openMenuPage(page, "new");
  },
  "sheet-xiangqi": async (page, d) => {
    await d.deliver([{ type: "prefs", prefs: { ...PREFS, game: "xiangqi" }, talkLevel: "normal" }, LEFT, BOND]);
    await openMenuPage(page, "new");
  },
  "sheet-go": async (page, d) => {
    await d.deliver([{ type: "prefs", prefs: { ...PREFS, game: "go" }, talkLevel: "normal" }, LEFT, BOND]);
    await openMenuPage(page, "new");
  },
  menu: async (page, d) => {
    await d.deliver([{ type: "prefs", prefs: PREFS, talkLevel: "normal" }, LEFT, BOND]);
    await page.evaluate(() => document.getElementById("menubtn").click());
  },
  bond: async (page, d) => {
    await d.deliver([{ type: "prefs", prefs: PREFS, talkLevel: "normal" }, LEFT, BOND]);
    await openMenuPage(page, "bond");
  },
  ai: async (page, d) => {
    await d.deliver([{ type: "prefs", prefs: PREFS, talkLevel: "normal" }, LEFT, BOND]);
    await openMenuPage(page, "ai");
  },
  settings: async (page, d) => {
    await d.deliver([{ type: "prefs", prefs: PREFS, talkLevel: "normal" }, LEFT, BOND]);
    await openMenuPage(page, "settings");
  },
  primer: async (page, d) => {
    await d.deliver([{ type: "prefs", prefs: { ...PREFS, tab: "primer", mode: "primer", game: "xiangqi" }, talkLevel: "normal" }, LEFT, PRIMER]);
    await page.evaluate(() => window.__boardGamesPrimer.open());
  },
  "primer-lesson": async (page, d) => {
    await d.deliver([{ type: "prefs", prefs: { ...PREFS, tab: "primer", mode: "primer", game: "xiangqi" }, talkLevel: "normal" }, LEFT, PRIMER]);
    await page.evaluate(() => window.__boardGamesPrimer.open("pao"));
  },
  puzzle: async (page, d) => {
    await d.deliver([{ type: "prefs", prefs: { ...PREFS, tab: "primer", mode: "puzzle", level: "adaptive" }, talkLevel: "normal" }, LEFT]);
    await page.evaluate(() => window.__boardGamesPrimer.puzzle("page"));
    await d.deliver([{ type: "puzzle", view: { level: PUZ.level, done: 12, own: 9, total: BANK.length, puzzle: PUZ, brk: false } }]);
    await page.waitForFunction(() => window.__boardGamesPrimer.snapshot().state === "ready", null, { timeout: 10_000 }).catch(() => {});
  },
  "journey-map": journey("gomoku", false),
  "journey-map-xq": journey("xiangqi", false),
  "journey-level": journey("gomoku", true),
  "journey-level-xq": journey("xiangqi", true),
};

// 有意的（不查）：效果层、飞行层、光影层、按键提示（鼠标停着才浮）、读屏用的字、「往下还有」（就是浮在底下渐隐的那 2rem 上的）
const IGNORE = ["#fx", "#fly", ".lit-over", ".lit-drift", "#keytip", ".sr-only", ".vh", "#side-more"];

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
      await settle(page);
      await page.evaluate(() => document.fonts.ready);
      if (typeof opt("eval") === "string") console.log(JSON.stringify(await page.evaluate(existsSync(opt("eval")) ? readFileSync(opt("eval"), "utf8") : opt("eval"))));
      const found = await page.evaluate(scanLayout, { ignore: IGNORE });
      const tag = `${scene}-${size}-${theme}`;
      if (found.length || errs.length || opt("all")) {
        await page.evaluate((list) => {
          for (const f of list) {
            const b = document.createElement("div");
            b.style.cssText = `position:fixed;left:${f.box[0] - 1}px;top:${f.box[1] - 1}px;width:${f.box[2] + 2}px;height:${f.box[3] + 2}px;outline:2px solid red;z-index:99999;pointer-events:none`;
            document.body.append(b);
          }
        }, found);
        await page.screenshot({ path: join(OUT, `${tag}.png`) });
      }
      report.push({ scene, size, theme, found, errs });
      const line = found.map((f) => `    ${f.kind.padEnd(5)} ${f.a}${f.b ? `  ×  ${f.b}` : ""}${f.over ? `（出去 ${f.over}px）` : ""}  @${f.box.join(",")}`).join("\n");
      console.log(`${found.length || errs.length ? "✗" : "✓"} ${tag}${errs.length ? `  页面出错：${errs.join(" / ")}` : ""}${line ? `\n${line}` : ""}`);
      await page.close();
    }
}
await browser.close();
server.close();
if (opt("json")) writeFileSync(join(OUT, "overlap.json"), JSON.stringify(report, null, 1));
const bad = report.filter((r) => r.found.length || r.errs.length).length;
console.log(`\n${report.length} 格，有问题 ${bad} 格；截图在 ${OUT}`);
process.exit(bad ? 1 : 0);
