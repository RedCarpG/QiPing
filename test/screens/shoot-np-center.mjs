// 新局页天元（象棋河界正中）上悬着的子，和盘上落着的子比：五子棋、围棋、象棋猜先，光影关着（默认）或开着（--lit）。
// 每张截天元附近一块；五子棋、围棋另截一张开了局、第一子落在天元的样子当对照（象棋河界两边就有盘上的子）。
// node test/screens/shoot-np-center.mjs [--out <目录>] [--web <web 目录，截改前的样子>] [--lit] [--theme dark]
// 要 Playwright。图默认存在 test/screens/（不进 git）。
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { lowerPriority } from "./nice.mjs";
import { serveWeb } from "./serve.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const here = dirname(fileURLToPath(import.meta.url));
const arg = (k) => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1] : null;
};
const out = resolve(arg("--out") ?? here);
const web = arg("--web") ? resolve(arg("--web")) : undefined;
const lit = process.argv.includes("--lit");
const theme = arg("--theme") ?? "light";
mkdirSync(out, { recursive: true });

const FAKE = `
  const q = new URLSearchParams(location.search);
  if (q.get("theme") === "dark") document.documentElement.dataset.theme = "dark";
  window.__sent = [];
  window.cirra = { send: (m) => window.__sent.push(m), onMessage: (fn) => { window.__deliver = fn; }, drag() {}, close() {}, onPause() {}, onResume() {} };
`;
const { server, base } = await serveWeb(FAKE, web ? { web } : {});
const PREFS = { lighting: lit ? "live" : "off", collapsed: false, tab: "game", mode: "play", level: "adaptive", adaptOffered: true, adaptSeen: true, xqHandicap: "none", xqGiver: "her", talkLevel: "normal", primerSeen: { xiangqi: true, go: true, gomoku: true } };
const LEFT = { type: "left", available: true, left: { round: 4, day: 90, dayMax: 100, low: false, ready: true, level: "normal" } };
const ACCESS = { type: "access", access: { debug: false, as: null, stage: 3, real: 3, stageName: "老对手", can: { blitz: true, series: true, mirror: true, renju: true, wager: true, jieqi: true } } };

lowerPriority();
const browser = await chromium.launch();
for (const game of ["gomoku", "go", "xiangqi"])
  for (const side of ["random", "first"]) {
    const name = `np-${game}-${side}-${lit ? "lit" : "flat"}-${theme}`;
    const page = await browser.newPage({ viewport: { width: 1200, height: 780 }, deviceScaleFactor: 2 });
    page.on("pageerror", (e) => console.error(name, "页面出错：", e.message));
    await page.clock.install();
    await page.goto(`${base}?theme=${theme}`);
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate((ms) => ms.forEach((m) => window.__deliver(m)), [{ type: "prefs", prefs: { ...PREFS, game, sides: { [game]: side } }, talkLevel: "normal" }, LEFT, ACCESS]);
    await page.clock.runFor(lit ? 3000 : 800);
    await page.mouse.move(600, 4);
    await page.clock.runFor(400);
    await page.evaluate(() => document.getAnimations().forEach((a) => (a.effect?.getComputedTiming().iterations === Infinity ? a.pause() : a.finish())));
    const box = await page.evaluate(() => {
      const r = document.getElementById("sheet-go").getBoundingClientRect();
      const img = [...document.querySelectorAll("#sheet-go .np-stone")].map((e) => e.getAttribute("data-img") ?? e.getAttribute("data-lit"));
      return { x: r.x + r.width / 2, y: r.y + r.height / 2, img };
    });
    console.log(name, JSON.stringify(box.img));
    const clip = { x: box.x - 150, y: box.y - 75, width: 300, height: 150 };
    await page.screenshot({ path: `${out}/${name}.png`, clip });
    // 对照：开局（点天元），五子棋执黑第一子落在天元
    if (game !== "xiangqi" && side === "first") {
      await page.mouse.click(box.x, box.y);
      await page.clock.runFor(3000);
      if (game === "go") {
        const b = await page.evaluate(() => document.getElementById("board").getBoundingClientRect().toJSON());
        await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
        await page.clock.runFor(3000);
      }
      await page.evaluate(() => document.getAnimations().forEach((a) => (a.effect?.getComputedTiming().iterations === Infinity ? a.pause() : a.finish())));
      await page.clock.runFor(1000);
      // 开了局棋盘挪回正中：对着天元重截
      const b = await page.evaluate(() => document.getElementById("board").getBoundingClientRect().toJSON());
      await page.screenshot({ path: `${out}/${name}-board.png`, clip: { ...clip, x: b.x + b.width / 2 - 150, y: b.y + b.height / 2 - 75 } });
    }
    await page.close();
  }
await browser.close();
server.close();
