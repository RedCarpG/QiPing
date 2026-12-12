// 她的壶和杯在中等窗口离棋盘多远、壶的右边出窗口多少（feel-props.js 的 teaSetFor、TEA_CLEAR）：
//   三种棋 × 下着 / 新局页（五子棋还有残局）× 1440×900、1200×780、1024×700、900×640 × 浅、深 × 光影关、开（白天 10:30）。
//   每个场景一张整页、一张右上角放大（壶和杯）；report.json 记着离棋盘多少、出窗口多少。
// node test/screens/shoot-tea-clip.mjs [--out <目录>] [--only <名字的一部分>] [--web <web 目录>]（截改前的样子时 --web 指旧的 web/）。
// 要 Playwright；光影开的要显卡，拿不到走 swiftshader，慢。一张一张串着截。图不进 git。
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { launchBrowser } from "./launch.mjs";
import { serveWeb } from "./serve.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const here = dirname(fileURLToPath(import.meta.url));
const arg = (k) => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1] : null;
};
const only = arg("--only");
const out = resolve(arg("--out") ?? join(here, "tea-clip"));
const web = arg("--web") ? resolve(arg("--web")) : undefined;
mkdirSync(out, { recursive: true });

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
const { server, base } = await serveWeb(FAKE, web ? { web } : {});

const C15 = "ABCDEFGHIJKLMNO";
const at = (n) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
const PREFS = { collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", afterTalk: true, lighting: "off", goSize: 9, sides: { gomoku: "first", go: "first", xiangqi: "first" }, primerSeen: { xiangqi: true, go: true }, primerAsked: { go: true, xiangqi: true } };
const LEFT = { type: "left", available: true, left: { round: 4, day: 71, dayMax: 100, low: false, ready: true, level: "normal" } };
const ACCESS = { type: "access", access: { debug: false, as: null, stage: 2, real: 2, stageName: "棋友", can: { blitz: true, series: true } } };
const BANK = JSON.parse(readFileSync(join(here, "..", "..", "web", "puzzles", "gomoku-win.json"), "utf8"));
const PUZ = BANK.find((p) => p.kind === "vct" && p.n === 3 && p.level === 2) ?? BANK[0];
const MOVES = ["H8", "I9", "I7", "G9", "J6", "K5"].map(at);
const SAY = { type: "her", id: "l3", kind: "opening", text: "认真下哦，别赖我。", via: "line", done: true, turn: 0 };

const SCENES = {};
for (const game of ["gomoku", "go", "xiangqi"])
  for (const page of game === "gomoku" ? ["play", "newpage", "puzzle"] : ["play", "newpage"])
    for (const [w, h] of [[1440, 900], [1200, 780], [1024, 700], [900, 640]])
      for (const theme of ["light", "dark"])
        for (const lit of [false, true]) SCENES[`${game}-${page}-${w}-${theme}${lit ? "-lit" : ""}`] = { game, page, w, h, theme, lit };

const names = Object.keys(SCENES).filter((n) => !only || n.includes(only));
const flat = await chromium.launch();
const litB = names.some((n) => SCENES[n].lit) ? await launchBrowser(chromium, { lit: true }) : null;
const report = {};
for (const name of names) {
  const s = SCENES[name];
  const page = await (s.lit ? litB.browser : flat).newPage({ viewport: { width: s.w, height: s.h }, deviceScaleFactor: 2 });
  page.on("pageerror", (e) => console.error(name, "页面出错：", e.message));
  page.setDefaultTimeout(240_000);
  await page.clock.install({ time: new Date("2026-12-08T10:30:00") });
  const q = [`theme=${s.theme}`, s.lit ? litB.litQuery : ""].filter(Boolean).join("&");
  await page.goto(`${base}?${q}`);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => !!window.__deliver);
  const deliver = (msgs) => page.evaluate((ms) => ms.forEach((m) => window.__deliver(m)), msgs);
  const mode = s.page === "puzzle" ? { tab: "primer", mode: "puzzle", level: "adaptive" } : {};
  await deliver([{ type: "prefs", prefs: { ...PREFS, lighting: s.lit ? "live" : "off", game: s.game, ...mode }, talkLevel: "normal" }, LEFT, ACCESS]);
  if (s.page === "puzzle") {
    await page.evaluate(() => window.__boardGamesPrimer.puzzle("page"));
    await deliver([{ type: "puzzle", view: { level: PUZ.level, done: 12, own: 9, total: BANK.length, puzzle: PUZ, brk: false } }]);
  } else if (s.page === "play") {
    await page.evaluate(([mv, g]) => window.__boardGamesSetup(mv, { you: "black", game: g }), [s.game === "gomoku" ? MOVES : [], s.game]);
    await deliver([{ type: "record-id", id: "20261208-103000-a1b2" }, SAY]);
  }
  await page.clock.runFor(1500);
  await page.evaluate(() => document.getAnimations().forEach((a) => a.effect?.getComputedTiming().endTime !== Infinity && a.finish?.()));
  await page.mouse.move(2, s.h - 2);
  await page.clock.runFor(s.lit ? 50 : 30);
  if (s.lit) await page.waitForTimeout(1500);
  await page.screenshot({ path: join(out, `${name}.png`) });
  const info = await page.evaluate(() => {
    const wr = document.getElementById("wrap").getBoundingClientRect();
    const b = document.getElementById("board").getBoundingClientRect();
    const box = (p) => p && { x0: p.x0 + wr.left, y0: p.y0 + wr.top, x1: p.x1 + wr.left, y1: p.y1 + wr.top };
    const l = window.__boardGamesProps();
    const cup = box(l.find((p) => p.type === "cup" && p.who === "her"));
    const pot = box(l.find((p) => p.type === "teapot" && p.who !== "you"));
    return { board: [b.left, b.top, b.width].map(Math.round), cup, pot, gap: cup ? Math.round(cup.x0 - b.right) : null, potOut: pot ? Math.round(pot.x1 - innerWidth) : null, cupIn: cup ? cup.x0 >= 0 && cup.y0 >= 0 && cup.x1 <= innerWidth && cup.y1 <= innerHeight : null };
  });
  report[name] = info;
  console.log(name, `离棋盘 ${info.gap}，壶出窗口 ${info.potOut}`);
  // 右上角放大：棋盘右上角到窗口右边、壶杯上下各留一点
  if (info.cup) {
    const ys = [info.cup, info.pot].filter(Boolean);
    const y0 = Math.max(0, Math.min(...ys.map((p) => p.y0)) - 50);
    const y1 = Math.min(s.h, Math.max(...ys.map((p) => p.y1)) + 70);
    const x0 = Math.max(0, info.board[0] + info.board[2] - 60);
    await page.screenshot({ path: join(out, `${name}-tr.png`), clip: { x: x0, y: y0, width: s.w - x0, height: y1 - y0 } });
  }
  await page.close();
}
writeFileSync(join(out, "report.json"), JSON.stringify(report, null, 1));
await flat.close();
await litB?.browser.close();
server.close();
