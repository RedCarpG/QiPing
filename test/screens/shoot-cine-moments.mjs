// 关键时刻的镜头（web/feel-cine.js）改前改后的动图：左边 --web 给的旧 web/（改前），右边这一份（改后），同一个假时钟逐帧拍、横着拼。
//   node test/screens/shoot-cine-moments.mjs --web <改前的 web 目录> [--out <目录>] [--only win,open,lose] [--theme light,dark] [--motion normal,less]
//   win：五子棋你下 G8 连五（关键一手、「敲」、大字「胜」）；lose：她连五（大字「负」）；open：新局页点「开始」。
// 要 Playwright 和 ffmpeg；图不进 git（默认出到 .wip/cine-moments/）。
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { serveWeb } from "./serve.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const here = dirname(fileURLToPath(import.meta.url));
const arg = (k, d = null) => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1] : d;
};
const out = resolve(arg("--out", join(here, "..", "..", ".wip", "cine-moments")));
const oldWeb = arg("--web");
if (!oldWeb) throw new Error("要 --web <改前的 web 目录>");
const ONLY = arg("--only", "win,open").split(",");
const THEMES = arg("--theme", "light,dark").split(",");
const MOTIONS = arg("--motion", "normal").split(",");
mkdirSync(out, { recursive: true });

const FAKE = `
  const q = new URLSearchParams(location.search);
  if (q.get("theme") === "dark") document.documentElement.dataset.theme = "dark";
  window.__sent = [];
  window.cirra = { send: (m) => window.__sent.push(m), onMessage: (fn) => { window.__deliver = fn; }, drag() {}, close() {}, onPause() {}, onResume() {} };
`;
const C15 = "ABCDEFGHIJKLMNO";
const at15 = (n) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
const FOUR = ["H8", "H9", "I8", "I9", "J8", "J9", "K8", "G7"].map(at15);
const PREFS = { lighting: "off", collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", sides: { gomoku: "first", go: "first", xiangqi: "first" }, primerSeen: { xiangqi: true, go: true } };
const FPS = 25;
const DT = 1000 / FPS;

const before = await serveWeb(FAKE, { web: resolve(oldWeb) });
const after = await serveWeb(FAKE);
const browser = await chromium.launch();

async function open(base, theme, motion) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 780 } });
  await page.clock.install({ time: new Date("2026-12-08T10:29:58") });
  await page.clock.pauseAt(new Date("2026-12-08T10:30:00"));
  await page.goto(`${base}?theme=${theme}`);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => !!window.__deliver);
  await page.evaluate((p) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), { ...PREFS, motion });
  await page.clock.runFor(800);
  return page;
}
/** 摆好、走那一下（两边同一刻开始），回要拍多少毫秒。 */
async function act(page, kind) {
  if (kind === "open") {
    await page.click("#sheet-go");
    return 2200;
  }
  if (kind === "win") {
    await page.evaluate((m) => (window.__boardGamesSetup(m, { you: "black" }), window.__boardGamesHush()), FOUR);
    await page.clock.runFor(1200);
    await page.evaluate(() => (window.__boardGamesHush(), window.__boardGamesFeel.finish()));
    await page.mouse.move(2, 770);
    await page.clock.runFor(50);
    const r = await (await page.$("#board")).boundingBox();
    const [x, y] = await page.evaluate((c) => window.__boardGamesPointOf(c), at15("G8"));
    await page.mouse.click(r.x + x, r.y + y);
    await page.mouse.move(2, 770);
    return 4000;
  }
  await page.evaluate(() => window.__boardGamesScene("gomoku-lose", { act: true }));
  return 4200;
}

for (const kind of ONLY)
  for (const theme of THEMES)
    for (const motion of MOTIONS) {
      const tag = `${kind}-${theme}${motion === "normal" ? "" : `-${motion}`}`;
      const dirs = ["a", "b"].map((k) => join(out, `frames-${tag}-${k}`));
      for (const d of dirs) (rmSync(d, { recursive: true, force: true }), mkdirSync(d, { recursive: true }));
      const pages = [await open(before.base, theme, motion), await open(after.base, theme, motion)];
      for (const [i, p] of pages.entries())
        await p.evaluate((k) => {
          const t = document.createElement("div");
          t.textContent = k;
          t.style.cssText = "position:fixed;left:50%;bottom:6px;translate:-50% 0;z-index:99;padding:2px 10px;font:14px sans-serif;color:#fff;background:rgb(0 0 0/.6);border-radius:3px;pointer-events:none";
          document.body.append(t);
        }, i ? "改后" : "改前");
      let ms = 0;
      for (const p of pages) ms = await act(p, kind);
      for (let n = 0; n * DT < ms; n++) {
        for (const [i, p] of pages.entries()) {
          await p.clock.runFor(DT);
          await p.screenshot({ path: join(dirs[i], `${String(n).padStart(4, "0")}.png`) });
        }
      }
      for (const p of pages) await p.close();
      const file = join(out, `${tag}.gif`);
      execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", join(dirs[0], "%04d.png"), "-framerate", String(FPS), "-i", join(dirs[1], "%04d.png"),
        "-filter_complex", "[0][1]hstack=inputs=2,scale=1200:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle", "-loop", "0", file]);
      for (const d of dirs) rmSync(d, { recursive: true, force: true });
      console.log(file);
    }

await browser.close();
before.server.close();
after.server.close();
