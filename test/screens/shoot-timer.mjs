// 限时（docs/board-games/timer-design.md）的截图：五子棋开了限时、轮到你，盘边你那一枚时间印；剩得少了变朱；窄窗口她说着话时印不压她的话；
// 围棋、象棋的新局页「限时」一行和开了局的印（go-*、xq-*）。
// node test/screens/shoot-timer.mjs [--out <目录>] [--only <名字>]（要 Playwright）。图默认存在 test/screens/（不进 git）。
// 做法照 shoot-q2.mjs：假宿主、直接喂插件会发的消息；钟用 Playwright 的假时钟拨。
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { lowerPriority } from "./nice.mjs";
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
const PREFS = { collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", afterTalk: true, lighting: "off", limit: { gomoku: "fast", go: "mid", xiangqi: "fast" }, goSize: 9, xqSide: "red", xqHandicap: "none", sides: { gomoku: "first", go: "first", xiangqi: "first" } };
const LEFT = { type: "left", available: true, left: { round: 4, day: 71, dayMax: 100, low: false, ready: true, level: "normal" } };
const ACCESS = { type: "access", access: { debug: false, as: null, stage: 2, real: 2, stageName: "棋友", can: { blitz: true, series: true } } };
const her = (id, text, turn, kind = "moment") => ({ type: "her", id, kind, text, via: "line", done: true, turn });
const MOVES = ["H8", "I9", "I7", "G9"].map(at);
const SAYS = [her("l1", "认真下哦，输了可别赖我。", 0, "opening"), her("l2", "这一手你想好了没有？慢慢来，时间可不等人哦。", 4)];

const SCENES = {
  "wide-light": { w: 760, h: 520 },
  "wide-dark": { w: 760, h: 520, theme: "dark" },
  "wide-low": { w: 760, h: 520, run: 14_500 },
  "narrow-light": { w: 375, h: 667, says: SAYS },
  "narrow-dark": { w: 375, h: 667, theme: "dark", says: SAYS },
  "narrow-low": { w: 375, h: 667, says: SAYS, run: 14_500 },
  "narrow-short": { w: 375, h: 600, says: SAYS },
  "narrow-sheet": { w: 375, h: 667, sheet: true },
  "wide-sheet": { w: 760, h: 520, sheet: true },
  "go-sheet": { w: 760, h: 520, sheet: true, game: "go", prefs: { goSize: 13 } },
  "go-play": { w: 760, h: 520, game: "go", run: 6000 },
  "xq-sheet": { w: 760, h: 520, sheet: true, game: "xiangqi" },
  "xq-play": { w: 760, h: 520, game: "xiangqi", run: 6000 },
  "xq-narrow": { w: 375, h: 667, game: "xiangqi", run: 33_000 },
};

lowerPriority();
const browser = await chromium.launch();
for (const [name, s] of Object.entries(SCENES)) {
  if (only && only !== name) continue;
  const page = await browser.newPage({ viewport: { width: s.w, height: s.h }, deviceScaleFactor: 2 });
  page.on("pageerror", (e) => console.error(name, "页面出错：", e.message));
  await page.clock.install();
  await page.goto(`${base}?theme=${s.theme ?? "light"}`);
  await page.evaluate(() => document.fonts.ready);
  const deliver = (msgs) => page.evaluate((ms) => ms.forEach((m) => window.__deliver(m)), msgs);
  await deliver([{ type: "prefs", prefs: { ...PREFS, ...(s.prefs ?? {}), game: s.game ?? "gomoku" }, talkLevel: "normal" }, LEFT, ACCESS]);
  if (s.game && !s.sheet) {
    await page.clock.runFor(500);
    await page.click("#sheet-go");
    await page.clock.runFor(1000 + (s.run ?? 0));
  } else if (!s.sheet) {
    await page.evaluate(([mv]) => window.__boardGamesSetup(mv, { you: "black" }), [MOVES]);
    await deliver([{ type: "record-id", id: "20261206-201500-a1b2" }, ...(s.says ?? [])]);
    await page.clock.runFor(1000 + (s.run ?? 0));
  } else await page.clock.runFor(500);
  await page.mouse.move(2, s.h - 2);
  await page.clock.runFor(1200);
  await page.screenshot({ path: join(out, `timer-${name}.png`) });
  // 印和她的话各在哪（窄窗口查不重叠）
  const boxes = await page.evaluate(() => {
    const r = (sel) => {
      const el = document.querySelector(sel);
      if (!el || el.offsetParent === null) return null;
      const b = el.getBoundingClientRect();
      return b.width && b.height ? [Math.round(b.left), Math.round(b.top), Math.round(b.right), Math.round(b.bottom)] : null;
    };
    const seal = r("#tseals .tseal.you");
    const says = [...document.querySelectorAll("#bubble, .bubble, #nsay, #nline, .say")].filter((e) => e.offsetParent !== null).map((e) => {
      const b = e.getBoundingClientRect();
      return { sel: e.id || e.className, box: [Math.round(b.left), Math.round(b.top), Math.round(b.right), Math.round(b.bottom)] };
    });
    return { seal, sealText: document.querySelector("#tseals .tseal.you")?.textContent ?? null, says, row: document.querySelector("#sheet-limit")?.innerText?.replace(/\s+/g, " ") ?? null, note: document.querySelector("#limit-note")?.textContent ?? null };
  });
  console.log(name, JSON.stringify(boxes));
  await page.close();
}
await browser.close();
server.close();
