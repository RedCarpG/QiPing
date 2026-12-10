// 桌上的竹简、茶杯、茶壶（web/table-props.js）和「字压在摆件上给一层雾」的截图：五子棋下着几手、她说了一句。
//   <尺寸>-<浅深>[-lit]：1440×900、1200×780（浅、深、光影开白天）、900×640、844×390；timer-*：开了限时（香盒占右边那一条）；
//   go-*、xq-*：围棋、象棋；herline-*：她竖写的那一句压在她的罐上的那一档。
//   close-tr、close-bl（1920、1440、1200 浅深、1200 光影、900、844；围棋、象棋 1200）：右上角她的壶和杯、棋盘左下角你的杯（b 还有你的小壶）放大。
//   puzzle-*、newpage-*、talk-*：残局（题签占着右边那一条）、五子棋新局页、下着她说了一句短的，<尺寸>-<浅深>[-lit|-night]（-night：光影开、夜里 22:30）。
// node test/screens/shoot-table-props.mjs [--out <目录>] [--only <名字的一部分>] [--web <web 目录>] [--keep]（截改前的样子时 --web 指旧的 web/）。
// 要 Playwright；光影开的要显卡，拿不到走 swiftshader，慢。图不进 git。
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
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
const out = resolve(arg("--out") ?? here);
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
const LIMIT = { gomoku: "mid", go: "mid", xiangqi: "fast" };
const LEFT = { type: "left", available: true, left: { round: 4, day: 71, dayMax: 100, low: false, ready: true, level: "normal" } };
const ACCESS = { type: "access", access: { debug: false, as: null, stage: 2, real: 2, stageName: "棋友", can: { blitz: true, series: true } } };
// 残局：取一道三步杀（同 layout-scenes.mjs）
const BANK = JSON.parse(readFileSync(join(here, "..", "..", "web", "puzzles", "gomoku-win.json"), "utf8"));
const PUZ = BANK.find((p) => p.kind === "vct" && p.n === 3 && p.level === 2) ?? BANK[0];
const MOVES = ["H8", "I9", "I7", "G9", "J6", "K5"].map(at);
const SAY = { type: "her", id: "l1", kind: "opening", text: "认真下哦，输了可别赖我。", via: "line", done: true, turn: 0 };
const SHORT = { type: "her", id: "l3", kind: "opening", text: "认真下哦，别赖我。", via: "line", done: true, turn: 0 };
const LONG = { type: "her", id: "l2", kind: "moment", text: "这一手你想好了没有？慢慢来，我不催你，反正今天也没别的事。", via: "line", done: true, turn: 6 };

const SCENES = {
  "1920-light": { w: 1920, h: 1080, close: true },
  "1920-dark": { w: 1920, h: 1080, theme: "dark" },
  "1440-light": { w: 1440, h: 900, close: true },
  "1440-dark": { w: 1440, h: 900, theme: "dark", close: true },
  "1200-light": { w: 1200, h: 780, close: true },
  "1200-dark": { w: 1200, h: 780, theme: "dark", close: true },
  "1200-lit": { w: 1200, h: 780, lit: true, close: true },
  "1200-dark-lit": { w: 1200, h: 780, theme: "dark", lit: true },
  "900-light": { w: 900, h: 640, close: true },
  "900-ledger": { w: 900, h: 640, ledger: true },
  "900-dark": { w: 900, h: 640, theme: "dark" },
  "844-light": { w: 844, h: 390, close: true },
  "844-dark": { w: 844, h: 390, theme: "dark" },
  "667-light": { w: 667, h: 375 },
  "timer-1440": { w: 1440, h: 900, limit: true },
  "timer-1200": { w: 1200, h: 780, limit: true },
  "timer-1200-dark": { w: 1200, h: 780, limit: true, theme: "dark" },
  "timer-900": { w: 900, h: 640, limit: true },
  "go-1200": { w: 1200, h: 780, game: "go", close: true },
  "xq-1200": { w: 1200, h: 780, game: "xiangqi", close: true },
  "herline-900": { w: 900, h: 640, says: [SAY, LONG] },
  "herline-844": { w: 844, h: 390, says: [SAY, LONG] },
  "herline-1024": { w: 1024, h: 640, says: [SAY, LONG] },
};
// 残局、新局页：四个尺寸 × 浅深 × 光影关开（右边那一条的摆件照下着时的位置放，字压上来垫雾）
for (const [w, h] of [[1440, 900], [1200, 780], [900, 640], [844, 390]]) {
  for (const theme of ["light", "dark"]) {
    for (const [tag, lit, night] of [["", false, false], ["-lit", true, false], ["-night", true, true]]) {
      for (const page of ["puzzle", "newpage"]) SCENES[`${page}-${w}-${theme}${tag}`] = { w, h, theme, lit, night, [page]: true };
      // 下着、她说了一句短的（矮窗口竖写那一句挪到她的罐上写，字底下垫雾；同 test/table-props.dom.test.ts）
      SCENES[`talk-${w}-${theme}${tag}`] = { w, h, theme, lit, night, says: [SHORT] };
    }
  }
}

// --keep：<目录> 里已经有的图不重截（上一次跑到一半断了接着跑）
const keep = process.argv.includes("--keep");
const names = Object.keys(SCENES).filter((n) => (!only || n.includes(only)) && !(keep && existsSync(join(out, `${n}.png`))));
const needLit = names.some((n) => SCENES[n].lit);
const flat = await chromium.launch();
const litB = needLit ? await launchBrowser(chromium, { lit: true }) : null;
// --keep 接着跑时，上一次的 report.json 留着、这次截的加进去
const reportPath = join(out, "report.json");
const report = keep && existsSync(reportPath) ? JSON.parse(readFileSync(reportPath, "utf8")) : {};
for (const name of names) {
  const s = SCENES[name];
  const browser = s.lit ? litB.browser : flat;
  const page = await browser.newPage({ viewport: { width: s.w, height: s.h }, deviceScaleFactor: 2 });
  page.on("pageerror", (e) => console.error(name, "页面出错：", e.message));
  // 光影开着走软件渲染、或者机器忙的时候，一张要截很久
  page.setDefaultTimeout(240_000);
  // 白天（光影开着时是窗光；假时钟默认在 1970 年的半夜）；-night 是夜里（灯）
  await page.clock.install({ time: new Date(s.night ? "2026-12-08T22:30:00" : "2026-12-08T10:30:00") });
  const q = [`theme=${s.theme ?? "light"}`, s.lit ? litB.litQuery : ""].filter(Boolean).join("&");
  await page.goto(`${base}?${q}`);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => !!window.__deliver);
  const deliver = (msgs) => page.evaluate((ms) => ms.forEach((m) => window.__deliver(m)), msgs);
  const mode = s.puzzle ? { tab: "primer", mode: "puzzle", level: "adaptive" } : {};
  await deliver([{ type: "prefs", prefs: { ...PREFS, lighting: s.lit ? "live" : "off", game: s.game ?? "gomoku", ...mode, ...(s.limit ? { limit: LIMIT } : {}) }, talkLevel: "normal" }, LEFT, ACCESS]);
  const game = s.game ?? "gomoku";
  if (s.puzzle) {
    await page.evaluate(() => window.__boardGamesPrimer.puzzle("page"));
    await deliver([{ type: "puzzle", view: { level: PUZ.level, done: 12, own: 9, total: BANK.length, puzzle: PUZ, brk: false } }]);
  } else if (!s.newpage) {
    await page.evaluate(([mv, g]) => window.__boardGamesSetup(mv, { you: "black", game: g }), [game === "gomoku" ? MOVES : [], game]);
    await deliver([{ type: "record-id", id: "20261208-201500-a1b2" }, ...(s.says ?? [SAY])]);
  }
  await page.clock.runFor(s.limit ? 10_000 : 1500);
  if (s.ledger) {
    await page.click("#ledger-toggle").catch(() => {});
    await page.clock.runFor(1200);
  }
  await page.evaluate(() => document.getAnimations().forEach((a) => a.effect?.getComputedTiming().endTime !== Infinity && a.finish?.()));
  await page.mouse.move(2, s.h - 2);
  await page.clock.runFor(s.lit ? 50 : 30);
  if (s.lit) await page.waitForTimeout(1500);
  await page.screenshot({ path: join(out, `${name}.png`) });
  const info = await page.evaluate(() => {
    const r = (id) => {
      const e = document.getElementById(id);
      if (!e || e.hidden) return null;
      const b = e.getBoundingClientRect();
      return b.width ? [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)] : null;
    };
    const wr = document.getElementById("wrap").getBoundingClientRect();
    // 摆件的外框换成窗口坐标（截放大图用）
    const props = window.__boardGamesProps?.().map((p) => ({ type: p.type, who: p.who, x0: p.x0 + wr.left, y0: p.y0 + wr.top, x1: p.x1 + wr.left, y1: p.y1 + wr.top })) ?? null;
    const onProp = [...document.querySelectorAll("[data-on-prop]")].map((e) => e.id || e.textContent.trim().slice(0, 12));
    const m = document.querySelector(".atmo .ink .ink-moon")?.getBoundingClientRect();
    const moon = m?.width ? [Math.round(m.left), Math.round(m.top), Math.round(m.width), Math.round(m.height)] : null;
    return { board: r("board"), moon, chat: r("chat-toggle"), desk: r("prdesk"), sheet: r("sheet"), herline: r("herline"), props, onProp, lighting: window.__boardGamesLighting?.mode?.() ?? null };
  });
  report[name] = info;
  console.log(name, JSON.stringify(info));
  // 放大（1200 浅色）：竹简 + 杯、茶壶
  if (s.close && info.props) {
    const pick = (types) => info.props.filter((p) => types.includes(p.type));
    const boxOf = (l, pad) => {
      const ext = l.map((p) => [p.x0, p.y0, p.x1, p.y1]);
      const x0 = Math.max(0, Math.min(...ext.map((e) => e[0])) - pad);
      const y0 = Math.max(0, Math.min(...ext.map((e) => e[1])) - pad);
      const x1 = Math.min(s.w, Math.max(...ext.map((e) => e[2])) + pad);
      const y1 = Math.min(s.h, Math.max(...ext.map((e) => e[3])) + pad);
      return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
    };
    const tag = `${s.game ? `-${s.game}` : ""}${s.w === 1200 ? "" : `-${s.w}`}${s.theme === "dark" ? "-dark" : ""}${s.lit ? "-lit" : ""}`;
    // 右上角：壶和她的杯（改前只有壶）；左下角：你的杯、你的小壶（改前没有，截棋盘左下角那一块对照）
    const tr = info.props.filter((p) => (p.type === "teapot" && p.who !== "you") || (p.type === "cup" && p.who === "her"));
    if (tr.length) await page.screenshot({ path: join(out, `close-tr${tag}.png`), clip: boxOf(tr, 40) });
    const bl = info.props.filter((p) => p.who === "you");
    const b = info.board;
    const blBox = bl.length ? boxOf(bl, 40) : { x: Math.max(0, b[0] - 200), y: b[1] + b[3] - 180, width: 240, height: Math.min(s.h - (b[1] + b[3] - 180), 220) };
    await page.screenshot({ path: join(out, `close-bl${tag}.png`), clip: blBox });
  }
  await page.close();
}
writeFileSync(reportPath, JSON.stringify(report, null, 1));
await flat.close();
await litB?.browser.close();
server.close();
