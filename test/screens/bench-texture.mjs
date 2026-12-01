// 木纹（web/feel-wood.js）的开销：读贴图、上色铺面花多少毫秒、合成一次多少毫秒（真时钟），桌面（不限速）和「手机」（CPU 限速 4 倍）各量一次。
//   node test/screens/bench-texture.mjs
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { serveWeb } from "./serve.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const here = dirname(fileURLToPath(import.meta.url));
const TEX = ["now"];
const FAKE = `window.cirra = { send() {}, onMessage: (fn) => { window.__deliver = fn; }, drag() {}, close() {}, onPause() {}, onResume() {} };`;
const { server, base } = await serveWeb(FAKE, { web: join(here, "..", "..", "web") });
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const PREFS = { collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, talkLevel: "normal", lighting: "live" };
for (const [label, view, rate] of [["宽 1200×780 桌面", { width: 1200, height: 780 }, 1], ["手机 390×664 限速 4×", { width: 390, height: 664 }, 4]])
  for (const tex of TEX) {
    const out = [];
    for (const game of ["gomoku", "xiangqi"]) {
      const page = await browser.newPage({ viewport: view, deviceScaleFactor: rate > 1 ? 2 : 1 });
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Emulation.setCPUThrottlingRate", { rate });
      const t0 = Date.now();
      await page.goto(`${base}?litsoft`);
      await page.waitForFunction(() => !!window.__deliver);
      const load = Date.now() - t0;
      await page.evaluate((p) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), { ...PREFS, game });
      await page.waitForTimeout(1500);
      const r = await page.evaluate(async () => {
        const L = window.__boardGamesLighting;
        const m = await import("./feel-wood.js");
        const ts = [];
        for (let k = 0; k < 3; k++) {
          document.documentElement.style.setProperty("--lit-bench", String(k));
          await new Promise((res) => setTimeout(res, 300));
          ts.push(L.stats().composeMs);
        }
        return { tex: m.woodStats(), compose: ts.sort((a, b) => a - b)[1] };
      });
      out.push(`${game}: 读贴图 ${r.tex.loadMs.toFixed(0)} ms、上色铺面累计 ${r.tex.paintMs.toFixed(0)} ms、合成一次 ${r.compose.toFixed(0)} ms、开页到能下 ${load} ms`);
      await page.close();
    }
    console.log(`${label} ${tex}  ${out.join(" | ")}`);
  }
await browser.close();
server.close();
