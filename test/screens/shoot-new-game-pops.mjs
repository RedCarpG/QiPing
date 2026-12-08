// 新局页右栏每一行「换」开的小单子（难度、限时、花样、围棋路数和让子、象棋让子、揭棋花样）：一行一张，只截右栏那一块。
// 宽 1200×780、中 900×640，浅色、深色。顺带量小单子和它那一行宽不宽一样、样子（底色、边、圆角、影子）是不是同一套，打在终端里。
// node test/screens/shoot-new-game-pops.mjs [--out <目录>] [--web <web 目录>] [--only <名字>]（要 Playwright）。
// 图默认存在 test/screens/（不进 git）。--web 给改动以前的 web/（拍「改前」）。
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
const only = arg("--only");
const out = resolve(arg("--out") ?? here);
const web = arg("--web") ? resolve(arg("--web")) : undefined;
mkdirSync(out, { recursive: true });

const FAKE = `
  const q = new URLSearchParams(location.search);
  if (q.get("theme") === "dark") document.documentElement.dataset.theme = "dark";
  window.__sent = [];
  window.cirra = { send: (m) => window.__sent.push(m), onMessage: (fn) => { window.__deliver = fn; }, drag() {}, close() {}, onPause() {}, onResume() {} };
`;
const { server, base } = await serveWeb(FAKE, { web });

const PREFS = { lighting: "off", motion: "off", collapsed: false, tab: "game", mode: "play", level: "adaptive", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", primerSeen: { xiangqi: true, go: true }, series: true, goSize: 9 };
const LEFT = { type: "left", available: true, left: { round: 4, day: 90, dayMax: 100, low: false, ready: true, level: "normal" } };
const ACCESS = { type: "access", access: { debug: false, as: null, stage: 3, real: 3, stageName: "老对手", can: { blitz: true, series: true, mirror: true, renju: true, wager: true, jieqi: true } } };
const SIZES = { wide: [1200, 780], mid: [900, 640] };
/** 名字 → [偏好, 哪一行] */
const ROWS = {
  level: [{}, "sheet-levels"],
  limit: [{}, "sheet-limit"],
  variants: [{}, "variants"],
  "go-size": [{ game: "go" }, "sheet-size"],
  "go-hc": [{ game: "go" }, "sheet-hc"],
  "xq-hc": [{ game: "xiangqi" }, "sheet-xqhc"],
  "jq-set": [{ game: "xiangqi", mode: "jieqi" }, "jq-set"],
};

lowerPriority();
const browser = await chromium.launch();
for (const theme of ["light", "dark"])
  for (const [size, [w, h]] of Object.entries(SIZES))
    for (const [what, [prefs, id]] of Object.entries(ROWS)) {
      const name = `pop-${what}-${size}-${theme}`;
      if (only && !name.includes(only)) continue;
      const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
      page.on("pageerror", (e) => console.error(name, "页面出错：", e.message));
      await page.clock.install();
      await page.goto(`${base}?theme=${theme}`);
      await page.evaluate(() => document.fonts.ready);
      await page.evaluate((ms) => ms.forEach((m) => window.__deliver(m)), [{ type: "prefs", prefs: { ...PREFS, ...prefs }, talkLevel: "normal" }, LEFT, ACCESS]);
      await page.clock.runFor(600);
      const ok = await page.evaluate((id) => {
        const b = document.querySelector(`#${id} .row-change`);
        if (!b || !b.offsetParent) return false;
        b.click();
        return true;
      }, id);
      if (!ok) {
        console.log(name, "这一行没出");
        await page.close();
        continue;
      }
      await page.clock.runFor(200);
      await page.mouse.move(4, h - 4);
      const m = await page.evaluate((id) => {
        const row = document.getElementById(id);
        const pop = [...row.querySelectorAll(":scope > :is(.seg, .chips)")].find((e) => e.getClientRects().length);
        const col = row.closest(".sheet-col");
        const r = row.getBoundingClientRect();
        const p = pop?.getBoundingClientRect();
        const c = col.getBoundingClientRect();
        const cs = pop ? getComputedStyle(pop) : null;
        return {
          clip: { x: c.left - 8, y: c.top, width: c.width + 16, height: Math.max(r.bottom, p?.bottom ?? 0) - c.top + 16 },
          row: Math.round(r.width),
          pop: p ? Math.round(p.width) : null,
          look: cs ? [cs.backgroundColor, cs.borderTopWidth, cs.borderTopColor, cs.borderTopLeftRadius, cs.boxShadow, cs.paddingTop].join(" | ") : null,
        };
      }, id);
      console.log(name, JSON.stringify({ row: m.row, pop: m.pop, look: m.look }));
      const vp = { x: 0, y: 0, width: w, height: h };
      const clip = { x: Math.max(vp.x, m.clip.x), y: Math.max(0, m.clip.y), width: Math.min(m.clip.width, w - Math.max(0, m.clip.x)), height: Math.min(m.clip.height, h - Math.max(0, m.clip.y)) };
      await page.screenshot({ path: `${out}/${name}.png`, clip });
      await page.close();
    }
await browser.close();
server.close();
