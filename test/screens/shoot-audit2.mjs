// 界面检查的截图：主要流程在真页面里走一遍，光照层开着。
//   node test/screens/shoot-audit2.mjs [--out <目录>] [--only <名字前缀,…>] [--fine] [--list]
//   --probe <表达式>：每幕截完在页面里算这个表达式、打出结果（量宽度、查状态用）。
//   --fine：不带 litq=low（产品精度的光照；测试精度下窄窗口象棋子上的字会糊，看字清不清时用它对照）。
//  默认照 ：本机显卡（launch.mjs，拿不到退回 swiftshader + litsoft）、1 倍像素、地址带 ?litq=low；起浏览器前降优先级。
//   假时钟：白天 12:00，名字里带 night 的 21:00。每张截完打出上沿、侧边栏的字和侧边栏能滚多长（scrollHeight / clientHeight），看图时对照。
//   截图默认放系统临时目录的 qiping-audit2/（不进 git）。
//   象棋、围棋的复盘不在这里（假时钟下页面里的分析一口气跑完，象棋会卡很久）：用 shoot-xq-review / shoot-go-review。
//   游历（地图、三选一、一关、奇遇）不在这里：照旧用 shoot-r2 / r3 / r4 / r5（插件那一半要 esbuild 编 src/journey.ts）。
// 要 Playwright（仓库外装一份、设 NODE_PATH）。
import { createRequire } from "node:module";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { launchBrowser } from "./launch.mjs";
import { serveWeb } from "./serve.mjs";
import { openMenuPage, openSavedPage } from "./menu-page.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const here = dirname(fileURLToPath(import.meta.url));
const web = resolve(join(here, "..", "..", "web"));
const args = process.argv.slice(2);
const opt = (k) => {
  const i = args.indexOf(`--${k}`);
  return i < 0 ? null : args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : true;
};
const OUT = resolve(typeof opt("out") === "string" ? opt("out") : join(tmpdir(), "qiping-audit2"));
const FINE = !!opt("fine");
const PROBE = typeof opt("probe") === "string" ? opt("probe") : null;
const ONLY = typeof opt("only") === "string" ? opt("only").split(",") : null;
mkdirSync(OUT, { recursive: true });

const FAKE = `
  const q = new URLSearchParams(location.search);
  if (q.get("theme") === "dark") document.documentElement.dataset.theme = "dark";
  window.__sent = [];
  window.cirra = { send: (m) => window.__sent.push(m), onMessage: (fn) => { window.__deliver = fn; }, drag() {}, close() {}, onPause() {}, onResume() {} };
`;
const { server, base } = await serveWeb(FAKE, { web });

// ---- 局面 ----
const C15 = "ABCDEFGHIJKLMNO";
const at = (n) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
const GOMOKU = ["H8", "H9", "I7", "G9", "G7", "I9", "J6", "F9"].map(at);
// 黑四连（H8–H11），白子散在边上；你执黑下 H12 连五
const FIVE = ["H8", "A1", "H9", "A3", "H10", "A5", "H11", "A7"].map(at);
const GO9 = [20, 24, 56, 60, 40, 41, 49, 50, 31];
const mv = (t) => (t.charCodeAt(0) - 97 + Number(t[1]) * 9) | ((t.charCodeAt(2) - 97 + Number(t[3]) * 9) << 7);
const sq = (t) => t.charCodeAt(0) - 97 + Number(t[1]) * 9;
const XQ = "h2e2 h9g7 h0g2 i9h9".split(" ").map(mv);
// 你炮 b4e4 隔卒将军（shoot-check.mjs 的局面）
const XQ_CHECK = ["a0a1", "f9e8", "i0i1", "e8d7", "b2b4", "a6a5"].map(mv);

// ---- 插件会推的消息 ----
const PREFS = { collapsed: false, tab: "game", mode: "play", level: "adaptive", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", goSize: 9, goHandicap: 0, afterTalk: true };
const LEFT = { type: "left", available: true, left: { round: 4, day: 71, dayMax: 100, low: false, ready: true, level: "normal" } };
const LEFT_OFF = { type: "left", available: false, left: null };
const LEFT_LOW = { type: "left", available: true, left: { round: 0, day: 3, dayMax: 100, low: true, ready: false, level: "normal" } };
const her = (id, text, turn, kind = "moment", via = "model") => ({ type: "her", id, kind, text, via, done: true, turn });
const chat = (question, answer, turn) => ({ type: "chat", question, answer, turn });
const SAYS = [her("c", "开局还算稳，你这手挂得早了点。", 2), her("d", "先手在我这儿，我往中间压一压，看你怎么应。", 5), her("b", "这一手有点意思。", 8)];
const CAN = (ids, stage = 2, name = "棋友") => ({ type: "access", access: { debug: false, as: null, stage, real: stage, stageName: name, can: Object.fromEntries(ids.map((id) => [id, true])) } });
const BOND = {
  type: "bond",
  bond: { stage: 3, name: "老对手", line: "她开始记你赢她的那几盘了。", unlocked: ["镜子局：她整盘用你的下法", "三局两胜：开新局时「细则」里能开", "快棋：每手限时，开新局时「细则」里能开"], ids: [], more: true },
  items: [
    { id: "m7", date: "11-15", text: "第 31 手翻盘，她到现在不服", kind: "chou", tag: "仇", game: "gomoku", rec: "20261115-210000-abcd" },
    { id: "m6", date: "11-12", text: "你第一次在「全力以赴」赢她", kind: "en", tag: "恩", game: "xiangqi", rec: "20261112-203000-0c1d" },
    { id: "m5", date: "11-10", text: "她教你「金鸡独立」那手，你第二盘就用上了", kind: "shi", tag: "师", game: "xiangqi", rec: null },
  ],
  openings: [{ key: "g-xieyue", name: "斜月", game: "gomoku", desc: "花月开局，第四手斜着压", by: "her" }],
};
const BOND_EMPTY = { type: "bond", bond: { stage: 0, name: "初识", line: "才刚认识。", unlocked: [], ids: [], more: false }, items: [], openings: [] };
const ALBUM = {
  type: "album",
  list: [
    { id: "20261115-210000-abcd", game: "gomoku", date: "11-15", result: "你赢", why: "第 31 手翻盘" },
    { id: "20261112-203000-0c1d", game: "xiangqi", date: "11-12", result: "你赢", why: "第一次在「全力以赴」赢她" },
    { id: "20261108-194500-77aa", game: "go", date: "11-08", result: "她赢", why: "赌注局：输的人下一盘执后手" },
  ],
  counts: { gomoku: 1, go: 1, xiangqi: 1 },
  offer: null,
};
const ALBUM_EMPTY = { type: "album", list: [], counts: { gomoku: 0, go: 0, xiangqi: 0 }, offer: null };
const ROW = (id, game, result, turns, extra = {}) => ({ id, game, startedAt: Date.parse("2026-11-20T20:00:00") - turns * 3600e3, mode: "play", level: "normal", you: game === "xiangqi" ? "red" : "black", result, turns, herSaid: 5, youAsked: 1, reviewed: false, ...extra });
const RECORDS = {
  type: "records",
  offset: 0,
  total: 46,
  rows: [ROW("r1", "gomoku", "you", 31), ROW("r2", "xiangqi", "her", 58, { level: "adaptive" }), ROW("r3", "go", "her", 81, { size: 9 }), ROW("r4", "gomoku", "her", 22, { mode: "coach" }), ROW("r5", "xiangqi", "draw", 120), ROW("r6", "gomoku", "you", 45, { reviewed: true })].sort((a, b) => b.startedAt - a.startedAt),
};
const RECORDS_EMPTY = { type: "records", offset: 0, total: 0, rows: [] };
const BANK = JSON.parse(readFileSync(join(web, "puzzles", "gomoku-win.json"), "utf8"));
const PZ = BANK.find((p) => p.kind === "vct" && p.n === 3 && p.level === 2) ?? BANK.find((p) => p.kind === "vct");
const PUZZLE = { type: "puzzle", view: { level: PZ.level, done: 12, own: 9, total: BANK.length, puzzle: PZ, brk: false } };

const W = { w: 1200, h: 780 };
const M = { w: 900, h: 620 };
const N = { w: 380, h: 560 };
const N5 = { w: 560, h: 720 };
const play = (moves, o = {}) => ["setup", moves, o];
const S = (o) => o;

// 每一幕：w/h、theme、night、prefs（合进 PREFS）、first（空偏好：第一次打开）、steps（按顺序做）、at（截之前再走多少毫秒，默认把动画跳到最后）
const SCENES = {
  // 第一次打开
  "first-open": S({ ...W, first: true }),
  "first-open-dark-night": S({ ...W, first: true, theme: "dark", night: true }),
  "first-open-narrow": S({ ...N, first: true }),
  "first-xq-ask": S({ ...W, steps: [["eval", "window.__boardGamesPrimer.ask('xiangqi')"]] }),
  // 新局笺
  "sheet-gomoku-more": S({ ...W, prefs: { sheetMore: true }, steps: [["msg", CAN(["blitz", "series", "renju", "mirror"])]] }),
  "sheet-variants-on": S({ ...W, prefs: { sheetMore: true, blitz: true, renju: true }, steps: [["msg", CAN(["blitz", "series", "renju", "mirror"])]] }),
  "sheet-variants-on-dark-narrow": S({ ...N, theme: "dark", prefs: { sheetMore: true, blitz: true }, steps: [["msg", CAN(["blitz", "series", "renju", "mirror"])]] }),
  "sheet-xq-more-dark": S({ ...W, theme: "dark", prefs: { game: "xiangqi", sheetMore: true } }),
  "sheet-go-narrow": S({ ...N, prefs: { game: "go", sheetMore: true } }),
  "sheet-sealed": S({ ...W, steps: [play(GOMOKU, { you: "black" }), ["msg", ...SAYS], ["click", "#k-xiangqi"]] }),
  // 下着（三种棋 × 浅深 × 宽窄、白天夜里）
  "play-gomoku": S({ ...W, steps: [play(GOMOKU, { you: "black" }), ["msg", ...SAYS]] }),
  "play-gomoku-dark-night": S({ ...W, theme: "dark", night: true, steps: [play(GOMOKU, { you: "black" }), ["msg", ...SAYS]] }),
  "play-go": S({ ...W, prefs: { game: "go" }, steps: [play(GO9, { game: "go", size: 9 }), ["msg", her("g", "九路小，开局就得抢要点。", 3)]] }),
  "play-go-dark": S({ ...W, theme: "dark", prefs: { game: "go" }, steps: [play(GO9, { game: "go", size: 9 }), ["msg", her("g", "九路小，开局就得抢要点。", 3)]] }),
  "play-go-rain": S({ ...W, prefs: { game: "go" }, steps: [["msg", { type: "sky", place: null, weather: "rain" }], play(GO9, { game: "go", size: 9 })] }),
  "play-xq": S({ ...W, prefs: { game: "xiangqi" }, steps: [play(XQ, { game: "xiangqi" }), ["msg", her("e", "当头炮？那我跳马。", 2)]] }),
  "play-xq-dark-night": S({ ...W, theme: "dark", night: true, prefs: { game: "xiangqi" }, steps: [play(XQ, { game: "xiangqi" }), ["msg", her("e", "当头炮？那我跳马。", 2)]] }),
  "play-gomoku-mid": S({ ...M, steps: [play(GOMOKU, { you: "black" }), ["msg", ...SAYS]] }),
  "play-gomoku-narrow": S({ ...N, steps: [play(GOMOKU, { you: "black" }), ["msg", ...SAYS]] }),
  // 「本局」那张纸拉开：笺头右上「今日还能说」那枚小印
  "chat-count": S({ ...W, steps: [play(GOMOKU, { you: "black" }), ["msg", ...SAYS], ["click", "#chat-toggle"], ["wait", 1500]] }),
  "chat-count-narrow-dark": S({ ...N, theme: "dark", steps: [play(GOMOKU, { you: "black" }), ["msg", ...SAYS], ["click", "#chat-toggle"], ["wait", 1500]] }),
  "play-xq-narrow-dark": S({ ...N, theme: "dark", prefs: { game: "xiangqi" }, steps: [play(XQ, { game: "xiangqi" }), ["msg", her("e", "当头炮？那我跳马。", 2)]] }),
  "play-go-n560": S({ ...N5, prefs: { game: "go" }, steps: [play(GO9, { game: "go", size: 9 }), ["msg", her("g", "九路小，开局就得抢要点。", 3)]] }),
  "play-go-narrow-drawer": S({ ...N, prefs: { game: "go" }, steps: [play(GO9, { game: "go", size: 9 }), ["msg", her("g", "九路小，开局就得抢要点。", 3)], ["saved"]] }),
  "play-gomoku-small": S({ ...W, prefs: { textSize: "s" }, steps: [play(GOMOKU, { you: "black" }), ["msg", ...SAYS]] }),
  "play-gomoku-chat": S({ ...W, steps: [play(GOMOKU, { you: "black" }), ["msg", ...SAYS, chat("这步怎么样？", "还行，不过你右下那块漏了一个口子——我要是在 J10 补一手，你这边就难受了。", 8)]] }),
  "play-gomoku-nomodel": S({ ...W, left: LEFT_OFF, steps: [play(GOMOKU, { you: "black" })] }),
  "play-gomoku-low": S({ ...W, left: LEFT_LOW, steps: [play(GOMOKU, { you: "black" }), ["msg", ...SAYS]] }),
  // 关键时刻（截在动画中间）
  "xq-check-mid": S({ ...W, prefs: { game: "xiangqi" }, steps: [play(XQ_CHECK, { game: "xiangqi" }), ["xq", "b4", "e4"]], at: 450 }),
  "xq-capture-mid": S({ ...W, prefs: { game: "xiangqi" }, steps: [play([], { game: "xiangqi" }), ["xq", "h2", "h9"]], at: 260 }),
  "gomoku-win-mid": S({ ...W, steps: [play(FIVE, { you: "black" }), ["try", at("H12")]], at: 1300 }),
  "gomoku-win-done": S({ ...W, steps: [play(FIVE, { you: "black" }), ["try", at("H12")]], at: 9000 }),
  "gomoku-win-done-narrow": S({ ...N, steps: [play(FIVE, { you: "black" }), ["try", at("H12")]], at: 9000 }),
  "xq-lose-done-dark": S({ ...W, theme: "dark", prefs: { game: "xiangqi" }, steps: [play(XQ, { game: "xiangqi" }), ["end", { youResigned: true }]], at: 9000 }),
  "go-win-mid-night": S({ ...W, night: true, prefs: { game: "go" }, steps: [play(GO9, { game: "go", size: 9 }), ["end", { herResigned: true }]], at: 1100 }),
  // 不能反悔的
  "confirm-resign": S({ ...W, steps: [play(GOMOKU, { you: "black" }), ["msg", ...SAYS], ["click", "#act2"]] }),
  // 复盘（这一局下完点「复盘」）
  "review-gomoku": S({ ...W, steps: [play(GOMOKU, { you: "black" }), ["end", { youResigned: true }], ["wait", 9000], ["page", "review"], ["wait", 6000]] }),
  "review-gomoku-dark": S({ ...W, theme: "dark", steps: [play(GOMOKU, { you: "black" }), ["end", { youResigned: true }], ["wait", 9000], ["page", "review"], ["wait", 6000]] }),
  "review-gomoku-narrow": S({ ...N, steps: [play(GOMOKU, { you: "black" }), ["end", { youResigned: true }], ["wait", 9000], ["page", "review"], ["wait", 6000]] }),
  // review-empty（没下过就点「复盘」页签）没有了：复盘只在一局下完以后出现
  // 以前的
  "old-list": S({ ...W, steps: [["msg", RECORDS], ["page", "old"]] }),
  "old-empty": S({ ...W, steps: [["msg", RECORDS_EMPTY], ["page", "old"]] }),
  "old-list-dark": S({ ...W, theme: "dark", steps: [["msg", RECORDS], ["page", "old"]] }),
  "old-list-narrow": S({ ...N, steps: [["msg", RECORDS], ["page", "old"]] }),
  "old-empty-narrow-dark": S({ ...N, theme: "dark", steps: [["msg", RECORDS_EMPTY], ["page", "old"]] }),
  // 棋缘、棋谱本（菜单里点进去：menu-page.mjs 的 openMenuPage）
  "bond": S({ ...W, steps: [["msg", CAN([], 3, "老对手"), BOND, ALBUM], ["page", "bond"]] }),
  "bond-dark": S({ ...W, theme: "dark", steps: [["msg", CAN([], 3, "老对手"), BOND, ALBUM], ["page", "bond"]] }),
  "bond-dark-narrow": S({ ...N, theme: "dark", steps: [["msg", CAN([], 3, "老对手"), BOND, ALBUM], ["page", "bond"]] }),
  "bond-narrow": S({ ...N, steps: [["msg", CAN([], 3, "老对手"), BOND, ALBUM], ["page", "bond"]] }),
  "bond-empty": S({ ...W, steps: [["msg", CAN([], 0, "初识"), BOND_EMPTY, ALBUM_EMPTY], ["page", "bond"]] }),
  "bond-empty-narrow": S({ ...N, steps: [["msg", CAN([], 0, "初识"), BOND_EMPTY, ALBUM_EMPTY], ["page", "bond"]] }),
  // 设置（上、中、下；一张高窗口看全长）
  "settings-top": S({ ...W, prefs: { sound: true }, steps: [["page", "settings"]] }),
  "ai-page": S({ ...W, prefs: { game: "xiangqi" }, steps: [["page", "ai"]] }),
  "settings-mid": S({ ...W, prefs: { sound: true }, steps: [["page", "settings"], ["scroll", 0.5]] }),
  "settings-bottom": S({ ...W, prefs: { sound: true }, steps: [["page", "settings"], ["scroll", 1]] }),
  "settings-xq-dark": S({ ...W, theme: "dark", prefs: { game: "xiangqi" }, steps: [["page", "settings"], ["scroll", 0.35]] }),
  "settings-tall": S({ w: 1200, h: 2600, prefs: { sound: true, game: "xiangqi" }, steps: [["page", "settings"]] }),
  "settings-narrow": S({ ...N, steps: [["page", "settings"]] }),
  "settings-open": S({ ...W, prefs: { sound: true }, steps: [["page", "settings"], ["eval", "for (const d of document.querySelectorAll('#p-settings details')) d.open = true; document.querySelector('#p-settings .set-hint').click(); document.getElementById('clear-notes').click()"], ["scroll", 1]] }),
  "settings-narrow-dark": S({ ...N, theme: "dark", prefs: { sound: true }, steps: [["page", "settings"], ["scroll", 1]] }),
  // 启蒙、残局
  "primer-list-go": S({ ...W, prefs: { game: "go" }, steps: [["eval", "window.__boardGamesPrimer.open(undefined, 'go')"]] }),
  "primer-list-xq": S({ ...W, prefs: { game: "xiangqi" }, steps: [["eval", "window.__boardGamesPrimer.open(undefined, 'xiangqi')"]] }),
  "primer-lesson-xq": S({ ...W, prefs: { game: "xiangqi" }, steps: [["eval", "window.__boardGamesPrimer.open(0, 'xiangqi')"]] }),
  "primer-lesson-go-dark": S({ ...W, theme: "dark", prefs: { game: "go" }, steps: [["eval", "window.__boardGamesPrimer.open(0, 'go')"]] }),
  "puzzle": S({ ...W, prefs: { mode: "puzzle", tab: "primer", level: "adaptive" }, steps: [["eval", "window.__boardGamesPrimer.puzzle('page')"], ["msg", PUZZLE]] }),
  "puzzle-narrow-dark": S({ ...N, theme: "dark", prefs: { mode: "puzzle", tab: "primer" }, steps: [["eval", "window.__boardGamesPrimer.puzzle('page')"], ["msg", PUZZLE]] }),
};
if (opt("list")) {
  console.log(Object.keys(SCENES).join("\n"));
  process.exit(0);
}

const { browser, gpu, renderer, litQuery } = await launchBrowser(chromium, { lit: true });
console.log(`浏览器：${gpu ? "显卡" : "软件渲染"} ${renderer ?? ""}  输出 ${OUT}`);
for (const [name, s] of Object.entries(SCENES)) {
  if (ONLY && !ONLY.some((o) => name.startsWith(o))) continue;
  const page = await browser.newPage({ viewport: { width: s.w, height: s.h }, deviceScaleFactor: 1 });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const t0 = new Date(s.night ? "2026-11-22T21:00:00" : "2026-11-22T12:00:00");
  await page.clock.install({ time: t0 });
  await page.clock.pauseAt(new Date(t0.getTime() + 1000));
  const q = [s.theme === "dark" ? "theme=dark" : "", litQuery, FINE ? "" : "litq=low"].filter(Boolean).join("&");
  await page.goto(`${base}?${q}`);
  await page.addStyleTag({ content: "*, *::before, *::after { transition: none !important; }" });
  await page.waitForFunction(() => !!window.__deliver);
  const deliver = (list) => page.evaluate((ms) => ms.forEach((m) => window.__deliver(m)), list);
  await deliver([{ type: "prefs", prefs: s.first ? {} : { ...PREFS, ...(s.prefs ?? {}) }, talkLevel: "normal" }, s.left ?? LEFT]);
  await page.evaluate(() => document.fonts.ready);
  await page.clock.runFor(100);
  await page.mouse.move(2, s.h - 2);
  for (const [op, ...a] of s.steps ?? []) {
    if (op === "setup") await page.evaluate(([m, o]) => (window.__boardGamesSetup(m, o), window.__boardGamesHush()), a);
    else if (op === "msg") await deliver(a);
    else if (op === "click") await page.click(a[0]);
    else if (op === "eval") await page.evaluate(a[0]);
    // B3 起没有侧边栏页签、窄窗口抽屉：page 开菜单里那一页，saved 开偏好里存的那一页（menu-page.mjs）
    else if (op === "page") await openMenuPage(page, a[0]);
    else if (op === "saved") await openSavedPage(page);
    else if (op === "end") await page.evaluate((o) => window.__boardGamesEnd(o), a[0]);
    else if (op === "try") await page.evaluate((c) => (window.__boardGamesTry(c), window.__boardGamesHush()), a[0]);
    else if (op === "xq") await page.evaluate(([f, t]) => (window.__boardGamesXqTry(f, t), window.__boardGamesHush()), [sq(a[0]), sq(a[1])]);
    else if (op === "wait") await page.clock.runFor(a[0]);
    else if (op === "scroll")
      await page.evaluate((f) => {
        const p = document.querySelector(".page:not([hidden])");
        if (p) p.scrollTop = (p.scrollHeight - p.clientHeight) * f;
      }, a[0]);
    await page.clock.runFor(120);
  }
  if (s.at != null) await page.clock.runFor(s.at);
  else {
    await page.evaluate(() => (window.__boardGamesHush(), window.__boardGamesFeel.finish()));
    await page.clock.runFor(2400);
  }
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(OUT, `${name}.png`) });
  const info = await page.evaluate(() => {
    const vis = (sel) => [...document.querySelectorAll(sel)].filter((e) => e.offsetParent !== null || e.getClientRects().length);
    const t = (sel) => vis(sel).map((e) => e.innerText.replace(/\s+/g, " ").trim()).filter(Boolean);
    const p = document.querySelector(".page:not([hidden])");
    return {
      签: t("#kinds button").join(""),
      上沿: t("#status, #modeline, #swap, .acts button, #grad, #shift"),
      窄: t("#nstatus"),
      提示条: t("#ktip, #pq, #nextrow, #keyrow, #boardnext"),
      笺: t("#sheet-h, #sheet-sealed, #sheet-ask"),
      页: document.getElementById("card").dataset.page ?? null,
      侧边栏: p ? p.innerText.replace(/\s+/g, " ").trim().slice(0, 600) : null,
      滚: p ? `${p.scrollHeight}/${p.clientHeight}` : null,
      小笺: t("#confirm"),
    };
  });
  if (PROBE) console.log(`-- probe ${name}: ${JSON.stringify(await page.evaluate(PROBE))}`);
  console.log(`== ${name}${errors.length ? `  页面出错：${errors.join(" | ")}` : ""}\n${JSON.stringify(info)}`);
  await page.close();
}
await browser.close();
server.close();
