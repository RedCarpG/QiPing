// F4「性子」做出来的样子（docs/board-games/f4-design.md §2.7、§2.8）：
//   settings：设置页「棋伴」里「性子　随她 / 收着」那一行；1200×780、900×640 × 浅深。
//   stamp：五子棋下着、她说了一句，棋盘右边那一条上头的神色小印四种印法（得意、急、上头、沉），每种截那一块特写，浅深各一组。
//          印是照情绪直接摆上去的（局里的情绪要下到那一步才有），样式、位置都是产品里的。
// node test/screens/shoot-temper.mjs [输出目录] [--web <web 目录>] [--only settings,stamp]（要 Playwright；仓库根目录跑）。图不进 git。
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { serveWeb } from "./serve.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..", "..");
const args = process.argv.slice(2);
const wi = args.indexOf("--web");
const webDir = wi >= 0 ? resolve(args.splice(wi, 2)[1]) : join(repo, "web");
const oi = args.indexOf("--only");
const ONLY = oi >= 0 ? args.splice(oi, 2)[1].split(",") : ["settings", "stamp"];
const out = args[0] ?? join(here, "temper");
mkdirSync(out, { recursive: true });

const FAKE = `const q = new URLSearchParams(location.search); if (q.get("theme") === "dark") document.documentElement.dataset.theme = "dark";
  window.__sent = []; window.cirra = { send: (m) => window.__sent.push(m), onMessage: (fn) => { window.__deliver = fn; }, drag() {}, close() {}, onPause() {}, onResume() {} };`;
const { server, base } = await serveWeb(FAKE, { web: webDir });
const LEFT = { type: "left", available: true, left: { round: 4, day: 71, dayMax: 100, low: false, ready: true, level: "normal" } };
const P0 = { lighting: "off", collapsed: false, tab: "game", mode: "play", level: "adaptive", adaptOffered: true, adaptSeen: true, talkLevel: "normal", game: "gomoku", sides: { gomoku: "first", go: "first", xiangqi: "first" } };
const C15 = "ABCDEFGHJKLMNOP";
const at15 = (n) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
async function open(w, h, theme) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
  page.on("pageerror", (e) => console.error("页面出错：", e.message));
  await page.goto(`${base}?theme=${theme}`);
  await page.waitForFunction(() => !!window.__deliver);
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate((l) => l.forEach((m) => window.__deliver(m)), [{ type: "prefs", prefs: P0, talkLevel: "normal" }, LEFT, { type: "temper", on: true, temperament: 0.5, base: null }]);
  await page.waitForTimeout(1500);
  await page.evaluate(() => document.getAnimations().forEach((a) => a.effect?.getComputedTiming().endTime !== Infinity && a.finish?.()));
  return page;
}
const shot = async (page, name, clip) => {
  const file = join(out, `${name}.png`);
  await page.screenshot({ path: file, ...(clip ? { clip } : {}) });
  console.log(file);
};

for (const theme of ["light", "dark"]) {
  if (ONLY.includes("settings")) {
    for (const [w, h] of [[1200, 780], [900, 640]]) {
      const page = await open(w, h, theme);
      await page.evaluate(() => {
        if (document.getElementById("menu")?.hidden) document.getElementById("menubtn")?.click();
        document.querySelector('#menu [data-go="settings"]')?.click();
      });
      await page.waitForTimeout(800);
      await page.evaluate(() => document.getElementById("lbl-temper").scrollIntoView({ block: "center" }));
      await page.waitForTimeout(300);
      await shot(page, `settings-${w}-${theme}`);
      await page.close();
    }
  }
  if (ONLY.includes("stamp")) {
    const page = await open(1200, 780, theme);
    await page.evaluate((m) => (window.__boardGamesSetup(m, { you: "black" }), window.__boardGamesHush()), ["H8", "H9", "J7", "G9", "G7", "J9"].map(at15));
    await page.waitForTimeout(1200);
    await page.evaluate((l) => l.forEach((m) => window.__deliver(m)), [{ type: "her", id: "t1", kind: "moment", text: "有点意思。", via: "model", done: true, turn: 6 }]);
    await page.waitForTimeout(2000);
    const STAMP = { 得意: ["得", "她松了一口气"], 急: ["急", "她有点急了"], 上头: ["冲", "她只看得见子了"], 沉: ["沉", "她沉得住气"] };
    for (const [mood, [ch, say]] of Object.entries(STAMP)) {
      const box = await page.evaluate(
        ([mood, ch, say]) => {
          const el = document.getElementById("herline-mood");
          el.hidden = false;
          el.textContent = ch;
          el.title = say;
          el.dataset.temper = mood;
          for (const a of el.getAnimations()) a.finish?.();
          const r = document.getElementById("herline").getBoundingClientRect();
          return { x: r.left - 40, y: Math.max(0, r.top - 30), width: r.width + 80, height: Math.min(360, r.height + 60) };
        },
        [mood, ch, say],
      );
      await shot(page, `stamp-${mood}-${theme}`, box);
    }
    await shot(page, `stamp-whole-${theme}`);
    await page.close();
  }
}
await browser.close();
server.close();
