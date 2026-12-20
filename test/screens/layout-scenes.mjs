// 场景表：给 frontend-verification 技能的 layout-check.mjs 用（不要 Playwright，只要 Node 22+ 和本机 Chrome / Edge）。
//   node <frontend-verification>/scripts/layout-check.mjs --config test/screens/layout-scenes.mjs [--only <场景名的一段>] [--out <目录>]
// 在仓库根目录跑。主要的页各摆一遍（本局、下完复盘、新局笺、菜单、设置、棋缘、旧事、战绩、启蒙、残局、游历舆图），
// 宽 1200×780、中 900×640、手机横屏 844×390 × 浅、深；光影关着，动效照产品默认（脚本量之前 finish() 所有动画）。
// 假数据照 shoot-overlap.mjs（那边还多几样：象棋赌注、围棋、对手页、游历的一关），两边对照着跑。
// 有意的、量出来不算问题的写在下面 ignore，为什么写在 DESIGN.md「截图检查」。
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { serveWeb } from "./serve.mjs";

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const web = join(root, "web");

const FAKE = `
  const q = new URLSearchParams(location.search);
  if (q.get("theme") === "dark") document.documentElement.dataset.theme = "dark";
  window.__sent = [];
  window.cirra = { send: (m) => window.__sent.push(m), onMessage: (fn) => { window.__deliver = fn; }, drag() {}, close() {}, onPause() {}, onResume() {} };
`;

// 插件那一半的游历：src/journey.ts 用 esbuild 编一份（同 shoot-overlap.mjs）
async function loadJourney() {
  const esbuild = require("esbuild");
  const built = await esbuild.build({ entryPoints: [join(root, "src", "journey.ts")], bundle: true, format: "esm", platform: "node", logLevel: "silent", write: false });
  const file = join(mkdtempSync(join(tmpdir(), "qiping-layout-")), "journey.mjs");
  writeFileSync(file, built.outputFiles[0].contents);
  return import(pathToFileURL(file).href);
}
const J = await loadJourney();

// ── 假数据
const C15 = "ABCDEFGHIJKLMNO";
const at15 = (n) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
const GOMOKU = ["H8", "H9", "I7", "G9", "G7", "I9", "J6", "F9"].map(at15);
const PREFS = { lighting: "off", collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", sides: { gomoku: "first", go: "first", xiangqi: "first" }, primerSeen: { xiangqi: true, go: true } };
const LEFT = { type: "left", available: true, left: { round: 4, day: 90, dayMax: 100, low: false, ready: true, level: "normal" } };
const her = (id, text, turn, kind = "moment") => ({ type: "her", id, kind, text, via: "model", done: true, turn });
const SAYS = [her("c", "开局还算稳，你这手挂得早了点。", 2), her("d", "先手在我这儿，我往中间压一压，看你怎么应。", 5), her("b", "这一手有点意思。", 8)];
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
// 战绩页：三种棋都下过若干局、有胜有负（围棋两种路数）；走势取棋录里最近的局（新的在前）
const wdl = (you, her, draw = 0) => ({ you, her, draw });
const STATS = {
  type: "stats",
  stats: {
    levels: { easy: wdl(4, 1), normal: wdl(11, 7, 1), hard: wdl(2, 5), adaptive: wdl(6, 5) },
    guide: wdl(3, 2),
    streak: 3,
    bestStreak: 5,
    go: {
      9: { levels: { easy: wdl(2, 1), normal: wdl(5, 8), hard: wdl(0, 2), adaptive: wdl(3, 3) }, streak: 0, bestStreak: 2 },
      13: { levels: { easy: wdl(0, 0), normal: wdl(1, 4), hard: wdl(0, 0) }, streak: 1, bestStreak: 1 },
    },
    xiangqi: { levels: { easy: wdl(3, 0), normal: wdl(7, 6, 2), hard: wdl(1, 3), adaptive: wdl(0, 0) }, streak: 1, bestStreak: 4, fastestMate: 23 },
  },
};
const TRENDS = { gomoku: "her you her you draw you her you you you", go: "you her her you her her you her", xiangqi: "you you her draw her you her you" };
const STAT_ROWS = Object.entries(TRENDS)
  .flatMap(([game, seq]) => seq.split(" ").map((result, k, all) => ({ game, result, ago: (all.length - k) * 3 + ["gomoku", "go", "xiangqi"].indexOf(game) })))
  .sort((a, b) => a.ago - b.ago)
  .map((r, k) => ({ ...ROW(`s${k}`, r.game, r.result, 30 + (k % 5) * 6), startedAt: Date.parse("2026-11-20T20:00:00") - r.ago * 5 * 3600e3 }));
const STAT_RECORDS = { type: "records", offset: 0, total: STAT_ROWS.length, rows: STAT_ROWS };
const BANK = JSON.parse(readFileSync(join(web, "puzzles", "gomoku-win.json"), "utf8"));
const PUZ = BANK.find((p) => p.kind === "vct" && p.n === 3 && p.level === 2) ?? BANK[0];
const PRIMER = {
  type: "primer",
  game: "xiangqi",
  needAsk: false,
  view: { asked: "teach", lessons: { pan: { state: "done", own: 6, demo: 0 }, che: { state: "done", own: 5, demo: 1 }, ma: { state: "skipped" }, pao: { state: "learning" } }, current: { lesson: "pao", puzzle: 2 }, suggest: [], doneAt: null, examPassed: false },
};

// 围棋 9 路复盘停在第 39 手、她讲了这一手（一长句带坐标：竖写她那一句分开写），同 shoot-herline-review.mjs
const G4 = readFileSync(join(root, "test", "go-g4-game.ts"), "utf8");
const g4arr = (name) => JSON.parse(new RegExp(`${name}(?::[^=]*)? = (\\[[^\\]]*\\])`).exec(G4)[1]);
const GREC = (() => {
  const moves = g4arr("G9_MOVES"), sc = g4arr("G9_SCORES"), ls = g4arr("G9_LOSSES");
  const margin = Number(/G9_MARGIN = (-?[\d.]+)/.exec(G4)[1]);
  const id = "20261117-214000-a9b9";
  const meta = { game: "go", size: 9, handicap: 0, komi: 7.5, mode: "play", level: "normal", you: "black", result: margin > 0 ? "you" : "her", margin, dead: [], turns: moves.length, startedAt: 1, endedAt: 2 };
  return { id, meta, moves: moves.map((cell, k) => ({ cell, by: k % 2 ? "her" : "you", score: sc[k], diff: k % 2 ? null : (ls?.[k] ?? null) })), talk: [] };
})();

// ── 场景里用的小步骤（p 是 layout-check 给的页面句柄）
const ready = (p) => p.waitFor("!!window.__deliver", 10_000);
const deliver = (p, list) => p.eval((l) => l.forEach((m) => window.__deliver(m)), list);
const menuPage = (p, go) =>
  p.eval((g) => {
    if (document.getElementById("menu").hidden) document.getElementById("menubtn").click();
    document.querySelector(`#menu [data-go="${g}"]`).click();
  }, go);
// 鼠标点菜单那一项时焦点就在它上面；这里是脚本点的，把焦点也放过去（不然还停在菜单头一项上）
const statsPage = async (p) => (await menuPage(p, "stats"), await p.eval(() => document.querySelector('#menu [data-go="stats"]').focus()));
const openChat = (p) =>
  p.eval(() => {
    if (document.getElementById("chat-panel")?.inert !== false) document.getElementById("chat-toggle").click();
  });
const base = async (p, prefs = {}, more = [BOND]) => {
  await ready(p);
  await deliver(p, [{ type: "prefs", prefs: { ...PREFS, ...prefs }, talkLevel: "normal" }, LEFT, ...more]);
};
const playing = async (p, game, moves) => {
  await base(p, { game });
  await p.eval(([m, g]) => (window.__boardGamesSetup(m, { you: "black", game: g }), window.__boardGamesHush()), [moves, game]);
  await deliver(p, [{ type: "record-id", id: "20261117-201500-a1b2" }, ...SAYS]);
};

const journeyMap = async (p, game) => {
  const d = J.emptyJourney();
  d.stats = { ...d.stats, walked: 2, cleared: 1, seriousMax: 2 };
  const ctx = { at: 0, stage: 2, seed: () => 7 };
  J.handle(d, { type: "journey-start", serious: 0, game }, ctx);
  J.handle(d, { type: "journey-pick", id: null, drop: null, game }, ctx);
  const KIT = { gomoku: J.GOMOKU_KIT, xiangqi: J.XIANGQI_KIT, go: J.GO_KIT };
  await base(p, { tab: "primer", mode: "journey", level: "adaptive", game }, []);
  await deliver(p, [{ type: "journey", game, view: { ...J.journeyView(d, 2, KIT[game]), last: null } }]);
  await p.eval((g) => window.__boardGamesPrimer.journey(g), game);
};

export default {
  // 尺寸写在这里，不靠 layout-check 的默认值（默认是桌面、手机两档）；对比度用默认：正文 4.5:1、24px 以上 3:1
  sizes: ["1200x780", "900x640", "844x390"],
  setup: async () => {
    const { server, base } = await serveWeb(FAKE, { web });
    return { base, close: async () => server.close() };
  },
  scenes: {
    "talk-playing": { url: "?theme={theme}", steps: async (p) => (await playing(p, "gomoku", GOMOKU), await openChat(p)) },
    "ended-review": {
      url: "?theme={theme}",
      steps: async (p) => {
        await playing(p, "xiangqi", []);
        await p.eval(() => window.__boardGamesScene("xq-lose", { act: true }));
        await p.waitFor('(window.__boardGamesFeel?.finish?.(), document.getElementById("ledger").classList.contains("rv"))', 12_000);
      },
    },
    // 五子棋的空盘落子新局页（没开菜单）：棋盘右边一列字、天元上一颗子
    "new-page": { url: "?theme={theme}", steps: async (p) => await base(p) },
    // 围棋的新局笺（五子棋的新局页在 new-page；围棋、象棋换成新局页以前这一张还是纸笺）
    "sheet-new": { url: "?theme={theme}", steps: async (p) => (await base(p, { game: "go", primerAsked: { go: true, xiangqi: true } }), await menuPage(p, "new")) },
    menu: { url: "?theme={theme}", steps: async (p) => (await base(p), await p.click("#menubtn")) },
    settings: { url: "?theme={theme}", steps: async (p) => (await base(p), await menuPage(p, "settings")) },
    bond: { url: "?theme={theme}", steps: async (p) => (await base(p), await menuPage(p, "bond")) },
    olds: { url: "?theme={theme}", steps: async (p) => (await base(p, {}, [RECORDS]), await menuPage(p, "old")) },
    // 战绩：三种棋都有若干局、有胜有负
    stats: { url: "?theme={theme}", steps: async (p) => (await base(p, {}, [BOND, STATS, STAT_RECORDS]), await statsPage(p)) },
    primer: {
      url: "?theme={theme}",
      steps: async (p) => (await base(p, { tab: "primer", mode: "primer", game: "xiangqi" }, [PRIMER]), await p.eval(() => window.__boardGamesPrimer.open())),
    },
    puzzle: {
      url: "?theme={theme}",
      steps: async (p) => {
        await base(p, { tab: "primer", mode: "puzzle", level: "adaptive" }, []);
        await p.eval(() => window.__boardGamesPrimer.puzzle("page"));
        await deliver(p, [{ type: "puzzle", view: { level: PUZ.level, done: 12, own: 9, total: BANK.length, puzzle: PUZ, brk: false } }]);
        await p.waitFor('window.__boardGamesPrimer.snapshot().state === "ready"', 10_000).catch(() => {});
      },
    },
    "journey-map": { url: "?theme={theme}", steps: (p) => journeyMap(p, "gomoku") },
    // 围棋复盘第 39 手：她那一句一列放不下，开头一列大字、后面两列淡小字
    "go-review-herline": {
      url: "?theme={theme}",
      steps: async (p) => {
        await base(p, { game: "go", goSize: 9 }, []);
        const m = GREC.meta;
        await deliver(p, [
          { type: "records", offset: 0, total: 1, rows: [{ id: GREC.id, game: "go", size: 9, you: "black", result: m.result, turns: m.turns, startedAt: 1, mode: "play", level: "normal", herSaid: 0, youAsked: 0, reviewed: true }] },
          { type: "record", record: GREC },
        ]);
        await p.click("#act1");
        await p.eval(() => window.__boardGamesAt(39));
        await p.sleep(2600);
        const said = (turn, text) => ({ type: "review-her", id: GREC.id, turn, done: true, text, via: "model" });
        await deliver(p, [said(39, "J9 下去，这五颗就只剩一口气了，我 G9 一提就完。该先在 J7 补一手，稳稳的。")]);
        await p.sleep(1500);
      },
    },
  },
  // 前一行同 shoot-overlap.mjs 的 IGNORE：效果层、飞行层、光影层、按键提示（鼠标停着才浮）、读屏用的字、「往下还有」。
  // 后一行：棋盘画布上的字
  // （棋子字的背景取到了盘面上、不是子面上，对比度量不准；「楚河 汉界」是盘上的装饰字）。
  // 第三行，可点区域：看得见的比 32px 小、透明的 ::after 把点得到的范围扩到了 32px 的（layout-check 只量元素自己的盒子，
  // 看不到扩出去的那一圈；点得到多大由 test/hit-area.dom.test.ts 守着）：设置的「?」、残局和启蒙课表的签；
  // 还有棋缘页的节名（summary 一直开着、点了不动，不是按钮）。
  ignore: [
    ...["#fx", "#fly", ".lit-over", ".lit-drift", "#keytip", ".sr-only", ".vh", "#side-more"],
    ...["low:canvas#board", "small:canvas#board"],
    ...["target:.set-hint", "target:#prdesk .pr-acts .chip", "target:#primer-list :is(.pr-acts, .pr-foot) .chip", "target:.bond-sec > summary"],
    // 战绩页的棋种小印：墨底纸色字，脚本把背景取到了印外面的桌面上（量出 1.1:1 这种数），实际是纸色压墨底
    ...["low:.score-seal"],
  ],
  wait: 800,
};
