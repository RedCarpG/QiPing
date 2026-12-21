// 新局页收尾（docs/board-games/new-game-design.md §11.3、§6）：认负另开以后回到的新局页（标题底下「上一局认负 · 看看」）、
// 一局下完在复盘时点上沿回到的新局页、罐 / 盒边的「你」「她」（执黑、执白、象棋）。宽、中、窄窗口，浅色、深色。
// node test/screens/shoot-new-game-resign.mjs [--out <目录>] [--only <名字>]（要 Playwright）。图默认存在 test/screens/（不进 git）。
// 在改动以前的代码上跑也行（拍「改前」）：没有那一行、认负另开直接开了下一盘，图上照实拍。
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
mkdirSync(out, { recursive: true });

const FAKE = `
  const q = new URLSearchParams(location.search);
  if (q.get("theme") === "dark") document.documentElement.dataset.theme = "dark";
  window.__sent = [];
  window.cirra = { send: (m) => window.__sent.push(m), onMessage: (fn) => { window.__deliver = fn; }, drag() {}, close() {}, onPause() {}, onResume() {} };
`;
const { server, base } = await serveWeb(FAKE);

const PREFS = { lighting: "off", motion: "off", collapsed: false, tab: "game", mode: "play", level: "adaptive", adaptOffered: true, adaptSeen: true, game: "gomoku", goSize: 9, goHandicap: 0, talkLevel: "normal", primerSeen: { xiangqi: true, go: true } };
const LEFT = { type: "left", available: true, left: { round: 4, day: 90, dayMax: 100, low: false, ready: true, level: "normal" } };
const SIZES = { wide: [1200, 780], mid: [900, 640] };
/** 场景：名字 → 偏好、怎么走到那一步。 */
const SCENES = {
  // 五子棋执黑点天元开局，她应一手，你再下一手（天元那一子不算下过），点上沿「认负，另开一局」
  resign: { prefs: { sides: { gomoku: "first" } }, resign: true },
  // 围棋 9 路执黑，下一手再认负另开
  "go-resign": { prefs: { game: "go", sides: { go: "first" } }, resign: true, go: true },
  // 下完了在复盘，点上沿
  over: { prefs: { sides: { gomoku: "first" } }, over: true },
  // 罐边「你」「她」
  black: { prefs: { sides: { gomoku: "first" } } },
  white: { prefs: { sides: { gomoku: "second" } } },
  guess: { prefs: { sides: { gomoku: "random" } } },
  xq: { prefs: { game: "xiangqi", sides: { xiangqi: "first" } } },
};

lowerPriority();
const browser = await chromium.launch();
for (const theme of ["light", "dark"])
  for (const [size, [w, h]] of Object.entries(SIZES))
    for (const [what, sc] of Object.entries(SCENES)) {
      const name = `np-${what}-${size}-${theme}`;
      if (only && !name.includes(only)) continue;
      if (theme === "dark" && !["resign", "white"].includes(what)) continue;
      if (size === "narrow" && ["black", "white", "guess", "xq"].includes(what)) continue;
      const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
      page.on("pageerror", (e) => console.error(name, "页面出错：", e.message));
      await page.clock.install();
      await page.goto(`${base}?theme=${theme}`);
      await page.evaluate(() => document.fonts.ready);
      await page.evaluate((ms) => ms.forEach((m) => window.__deliver(m)), [{ type: "prefs", prefs: { ...PREFS, ...sc.prefs }, talkLevel: "normal" }, LEFT]);
      // 拍「下着时认负另开」：开局几手以内另开不算认负的门槛调成 0，你下一手就算下着
      await page.evaluate(() => window.__boardGamesFreeMoves(0));
      await page.clock.runFor(800);
      const clickText = (t) => page.evaluate((t) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === t && b.offsetParent)?.click(), t);
      if (sc.resign || sc.over) {
        await page.click("#sheet-go");
        await page.evaluate(() => window.__deliver({ type: "record-id", id: "R1" }));
        await page.clock.runFor(3000);
        // 围棋：下一手；五子棋：天元那一子是点开局落的，再下一手才算下着
        const b = await page.locator("#board").boundingBox();
        await page.mouse.click(b.x + b.width * (sc.go ? 0.3 : 0.2), b.y + b.height * (sc.go ? 0.3 : 0.2));
        await page.clock.runFor(200);
        // 上一下没落上（轮到她、点在子上）时补一下；落上了这一下轮到她，不算
        await page.mouse.click(b.x + b.width * 0.8, b.y + b.height * 0.8);
        await page.clock.runFor(3000);
        if (sc.resign) {
          // 窄窗口上沿那一格叫「玩法」
          await page.click("#modeline");
          await page.clock.runFor(200);
          await clickText("认负，另开一局");
          // 认负的终局大字和印播完才回新局页（动效关是 1.2 秒）
          await page.clock.runFor(1500);
        } else {
          await page.click("#act2");
          await clickText("认负");
          await page.clock.runFor(4000);
          if (size === "narrow") {
            await page.keyboard.press("Escape");
            await page.clock.runFor(300);
            await page.evaluate(() => document.querySelector('#menu [data-mm="new"], #menu [data-page="new"]')?.click());
          } else await page.click("#modeline").catch(() => console.log(name, "上沿点不了"));
        }
        await page.clock.runFor(1200);
      }
      await page.mouse.move(w / 2, 4);
      await page.clock.runFor(400);
      await page.evaluate(() => document.getAnimations().forEach((a) => (a.effect?.getComputedTiming().iterations === Infinity ? a.pause() : a.finish())));
      const m = await page.evaluate(() => ({
        np: document.getElementById("sheet").hasAttribute("data-np") && !document.getElementById("sheet").hidden,
        line: document.querySelector("#sheet-sealed .np-resigned")?.textContent ?? null,
        who: [...document.querySelectorAll("#whomarks .who")].map((e) => e.textContent).join(""),
      }));
      console.log(name, JSON.stringify(m));
      await page.screenshot({ path: `${out}/${name}.png` });
      await page.close();
    }
await browser.close();
server.close();
