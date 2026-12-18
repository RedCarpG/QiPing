// 宽、中窗口的「对话」：左下一行、开着从左下往上一列（css/talk.css，main.js renderChat / talkBox）的静帧。
// node test/screens/shoot-talk-stack.mjs <输出目录> [场景,场景]（要 Playwright；仓库根目录跑）。场景名「尺寸-状态-深浅」：
// 第三个参数（可选）：逗号隔开的几个 CSS 文件，截之前贴进页面（试样子用，比如另做的一版对话面板样式）。
// 尺寸 wide 1200×780、big 1440×900、mid 900×640；状态 open 拉开、clear 拉开且指在上面（整列清楚）、closed 收着（她新说了两句）。图不进 git。
import { createRequire } from "node:module";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { serveWeb } from "./serve.mjs";
const { chromium } = createRequire(import.meta.url)("playwright");
const here = dirname(fileURLToPath(import.meta.url));
const FAKE = `const q = new URLSearchParams(location.search); if (q.get("theme") === "dark") document.documentElement.dataset.theme = "dark";
  window.__sent = []; window.cirra = { send: (m) => window.__sent.push(m), onMessage: (fn) => { window.__deliver = fn; }, drag() {}, close() {}, onPause() {}, onResume() {} };`;
const { server, base } = await serveWeb(FAKE, { web: join(here, "..", "..", "web") });
const out = process.argv[2];
const C15 = "ABCDEFGHIJKLMNO";
const at15 = (n) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
const GOMOKU = ["H8", "H9", "I7", "G9", "G7", "I9", "J6", "F9"].map(at15);
const PREFS = { lighting: "off", collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", sides: { gomoku: "first", go: "first", xiangqi: "first" } };
const LEFT = { type: "left", available: true, left: { round: 4, day: 90, dayMax: 100, low: false, ready: true, level: "normal" } };
const her = (id, text, turn) => ({ type: "her", id, kind: "moment", text, via: "model", done: true, turn });
const SAYS = [
  her("a", "来，这盘你先。", 0),
  her("b", "开局还算稳，你这手挂得早了点。", 2),
  her("c", "先手在我这儿，我往中间压一压，看你怎么应。", 5),
  her("d", "这一手有点意思。", 8),
];
const LATER = [her("e", "嗯？想好了再下。", 8), her("f", "我等你。", 8)];
const SCENES = (process.argv[3] || "wide-open-light,wide-open-dark,wide-clear-light,wide-closed-light,big-open-light,mid-open-light,mid-open-dark,mid-closed-dark").split(",");
const { readFileSync } = await import("node:fs");
const CSS = (process.argv[4] || "").split(",").filter(Boolean).map((f) => readFileSync(f, "utf8")).join("\n");
const SIZE = { wide: [1200, 780], big: [1440, 900], mid: [900, 640] };
const browser = await chromium.launch();
for (const sc of SCENES) {
  const [size, state, theme] = sc.split("-");
  const [w, h] = SIZE[size];
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
  await page.goto(base + `?theme=${theme}`);
  await page.waitForFunction(() => !!window.__deliver);
  await page.evaluate((l) => l.forEach((m) => window.__deliver(m)), [{ type: "prefs", prefs: PREFS, talkLevel: "normal" }, LEFT]);
  await page.evaluate((m) => (window.__boardGamesSetup(m, { you: "black", game: "gomoku" }), window.__boardGamesHush()), GOMOKU);
  await page.evaluate((l) => l.forEach((m) => window.__deliver(m)), [{ type: "record-id", id: "20261117-201500-a1b2" }, ...SAYS]);
  await page.waitForTimeout(600);
  if (CSS) await page.addStyleTag({ content: CSS });
  await page.evaluate(() => document.getElementById("chat-toggle").click());
  await page.waitForTimeout(400);
  if (state === "closed") {
    await page.evaluate(() => document.getElementById("chat-toggle").click());
    await page.evaluate((l) => l.forEach((m) => window.__deliver(m)), LATER);
  }
  if (state === "clear") await page.hover("#chat-panel");
  else await page.mouse.move(w - 5, 5);
  await page.waitForTimeout(700);
  await page.evaluate(() => document.getAnimations().forEach((a) => { try { a.finish(); } catch { a.pause(); } }));
  await page.screenshot({ path: `${out}/${sc}.png` });
  await page.close();
}
await browser.close();
server.close();
