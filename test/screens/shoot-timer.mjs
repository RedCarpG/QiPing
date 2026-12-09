// 限时（docs/board-games/timer-design.md）的截图：五子棋开了限时，盘右边那一炷香（web/incense.js）。
//   states-*：同一局的四个样子（她那一手香没点、刚轮到你、烧到一半、剩得少了变朱），宽窗口浅色、光影关；states-lit-*：同样四个，光影开。
//   <尺寸>-<浅深>-<光影>：烧到一半，宽 1200×780、中 900×640，浅深，光影关 / 开（开的要显卡，拿不到走 swiftshader，慢）。
//   sheet-*：新局页「限时」那一行点开；go-play、xq-play：围棋、象棋开了局。
// node test/screens/shoot-timer.mjs [--out <目录>] [--only <名字的一部分>]（要 Playwright）。图默认存在 test/screens/（不进 git）。
// 做法照 shoot-q2.mjs：假宿主、直接喂插件会发的消息；钟用 Playwright 的假时钟拨。
import { mkdirSync } from "node:fs";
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
const { server, base } = await serveWeb(FAKE);

const C15 = "ABCDEFGHIJKLMNO";
const at = (n) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
const PREFS = { collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", afterTalk: true, lighting: "off", limit: { gomoku: "mid", go: "mid", xiangqi: "fast" }, goSize: 9, xqSide: "red", xqHandicap: "none", sides: { gomoku: "first", go: "first", xiangqi: "first" } };
const LEFT = { type: "left", available: true, left: { round: 4, day: 71, dayMax: 100, low: false, ready: true, level: "normal" } };
const ACCESS = { type: "access", access: { debug: false, as: null, stage: 2, real: 2, stageName: "棋友", can: { blitz: true, series: true } } };
const her = (id, text, turn, kind = "moment") => ({ type: "her", id, kind, text, via: "line", done: true, turn });
const MOVES = ["H8", "I9", "I7", "G9"].map(at);
const SAYS = [her("l1", "认真下哦，输了可别赖我。", 0, "opening"), her("l2", "这一手你想好了没有？慢慢来。", 4)];

const SCENES = {
  "states-1-her": { w: 1200, h: 780, moves: MOVES.slice(0, 3), run: 100 },
  "states-2-start": { w: 1200, h: 780, run: 0 },
  "states-3-half": { w: 1200, h: 780, run: 10_000 },
  "states-4-low": { w: 1200, h: 780, run: 19_000 },
  "states-lit-1-her": { w: 1200, h: 780, moves: MOVES.slice(0, 3), run: 100, lit: true },
  "states-lit-2-start": { w: 1200, h: 780, run: 0, lit: true },
  "states-lit-3-half": { w: 1200, h: 780, run: 10_000, lit: true },
  "states-lit-4-low": { w: 1200, h: 780, run: 19_000, lit: true },
  "sheet-open": { w: 1200, h: 780, sheet: true },
  "go-play": { w: 1200, h: 780, game: "go", run: 6000 },
  "xq-play": { w: 1200, h: 780, game: "xiangqi", run: 6000 },
};
for (const [w, h] of [
  [1200, 780],
  [900, 640],
])
  for (const theme of ["light", "dark"]) for (const lit of [false, true]) SCENES[`${w}-${theme}-${lit ? "lit" : "flat"}`] = { w, h, theme, lit, says: SAYS, run: 10_000 };

const names = Object.keys(SCENES).filter((n) => !only || n.includes(only));
const needLit = names.some((n) => SCENES[n].lit);
const flat = await chromium.launch();
const litB = needLit ? await launchBrowser(chromium, { lit: true }) : null;
for (const name of names) {
  const s = SCENES[name];
  const browser = s.lit ? litB.browser : flat;
  const page = await browser.newPage({ viewport: { width: s.w, height: s.h }, deviceScaleFactor: 2 });
  page.on("pageerror", (e) => console.error(name, "页面出错：", e.message));
  // 白天（光影开着时是窗光；假时钟默认在 1970 年的半夜）
  await page.clock.install({ time: new Date("2026-12-08T10:30:00") });
  const q = [`theme=${s.theme ?? "light"}`, s.lit ? litB.litQuery : ""].filter(Boolean).join("&");
  await page.goto(`${base}?${q}`);
  await page.evaluate(() => document.fonts.ready);
  const deliver = (msgs) => page.evaluate((ms) => ms.forEach((m) => window.__deliver(m)), msgs);
  await deliver([{ type: "prefs", prefs: { ...PREFS, lighting: s.lit ? "live" : "off", game: s.game ?? "gomoku" }, talkLevel: "normal" }, LEFT, ACCESS]);
  if (s.sheet) {
    await page.clock.runFor(500);
    await page.click("#sheet-limit .row-change").catch(() => {});
    await page.clock.runFor(800);
  } else if (s.game) {
    await page.clock.runFor(500);
    await page.click("#sheet-go");
    await page.clock.runFor(1000 + (s.run ?? 0));
  } else {
    await page.evaluate(([mv]) => window.__boardGamesSetup(mv, { you: "black" }), [s.moves ?? MOVES]);
    await deliver([{ type: "record-id", id: "20261208-201500-a1b2" }, ...(s.says ?? [])]);
    await page.clock.runFor(s.run ?? 0);
  }
  await page.mouse.move(2, s.h - 2);
  await page.clock.runFor(s.lit ? 50 : 30);
  if (s.lit) await page.waitForTimeout(1500);
  await page.screenshot({ path: join(out, `timer-${name}.png`) });
  const info = await page.evaluate(() => {
    const t = document.querySelector("#tseals");
    const b = t && !t.hidden ? t.getBoundingClientRect() : null;
    return {
      mode: t?.dataset.mode ?? null,
      label: t?.getAttribute("aria-label") ?? null,
      box: b ? [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)] : null,
      lighting: window.__boardGamesLighting?.mode?.() ?? null,
      row: document.querySelector("#sheet-limit")?.innerText?.replace(/\s+/g, " ") ?? null,
    };
  });
  console.log(name, JSON.stringify(info));
  // 香盒那一块放大一张（宽窗口一半的状态）
  if (info.box && (name.startsWith("states") || name.endsWith("lit") || name.endsWith("flat"))) {
    const [x, y, w, h] = info.box;
    await page.screenshot({ path: join(out, `timer-${name}-close.png`), clip: { x: Math.max(0, x - 40), y: Math.max(0, y - 20), width: w + 110, height: h + 40 } });
  }
  await page.close();
}
await flat.close();
await litB?.browser.close();
server.close();
