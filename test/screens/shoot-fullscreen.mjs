// 全屏、大屏上看字：把 layout-scenes.mjs 的场景按大窗口各拍一张，再列出页上每种字号（窗口像素）和用在哪。
//   node test/screens/shoot-fullscreen.mjs [--only 场景名的一段] [--sizes 2048x1152@1.25,1920x1080] [--themes light,dark] [--web 目录] [--out 目录] [--css 贴一段样式试试] [--text]
// 2048x1152@1.25 就是 2560×1440 的屏、缩放 125% 时全屏的样子。--text 只列字号不拍图。光影关着。
// 固定画面（web/stage.js）整体放大，字号跟着放大；这里量的是放大以后眼睛看到的大小。
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { serveWeb } from "./serve.mjs";
import config from "./layout-scenes.mjs";
const { chromium } = createRequire(import.meta.url)("playwright");

const arg = (n, d) => (process.argv.includes(`--${n}`) ? process.argv[process.argv.indexOf(`--${n}`) + 1] : d);
const only = arg("only", "");
const out = resolve(arg("out", join(tmpdir(), "qiping-fullscreen")));
const sizes = arg("sizes", "2048x1152@1.25").split(",").map((s) => /^(\d+)x(\d+)(?:@([\d.]+))?$/.exec(s).slice(1).map((v) => Number(v ?? 1)));
const themes = arg("themes", "light").split(",");
const FAKE = `
  const q = new URLSearchParams(location.search);
  if (q.get("theme") === "dark") document.documentElement.dataset.theme = "dark";
  window.__sent = [];
  window.cirra = { send: (m) => window.__sent.push(m), onMessage: (fn) => { window.__deliver = fn; }, drag() {}, close() {}, onPause() {}, onResume() {} };
`;
mkdirSync(out, { recursive: true });
const { server, base } = await serveWeb(FAKE, { web: arg("web", undefined) });
const browser = await chromium.launch();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (const [w, h, dpr] of sizes)
  for (const theme of themes)
    for (const [name, sc] of Object.entries(config.scenes)) {
      if (!only.split(",").some((o) => name.includes(o))) continue;
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr });
      const page = await ctx.newPage();
      page.on("pageerror", (e) => console.log("页面报错", name, e.message));
      // layout-check 那套页面句柄的最小一份
      const p = {
        eval: (f, a) => page.evaluate(f, a),
        waitFor: (s, ms) => page.waitForFunction(s, null, { timeout: ms }),
        click: (s) => page.click(s),
        sleep,
      };
      await page.goto(base + sc.url.replace("{theme}", theme));
      try {
        await sc.steps(p);
      } catch (e) {
        console.log("没摆成", name, e.message.split("\n")[0]);
      }
      if (arg("css", "")) await page.addStyleTag({ content: arg("css", "") });
      await sleep(1200);
      await page.evaluate(() => document.getAnimations().forEach((a) => { try { a.finish(); } catch { /* 无限循环的 */ } }));
      await sleep(200);
      if (!process.argv.includes("--text")) await page.screenshot({ path: join(out, `${name}-${theme}-${w}.jpg`), quality: 82, type: "jpeg" });
      const list = await page.evaluate(() => {
        const k = window.__qipingStage?.k() ?? 1;
        const by = new Map();
        const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let n; (n = walk.nextNode()); ) {
          const t = n.textContent.trim(), e = n.parentElement;
          if (!t || !e?.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || e.closest(".sr-only, .vh, [inert]")) continue;
          const r = e.getBoundingClientRect();
          if (r.width < 2 || r.height < 2 || r.right < 0 || r.left > innerWidth) continue;
          const c = getComputedStyle(e), px = Math.round(parseFloat(c.fontSize) * k * 10) / 10;
          const key = `${String(px).padStart(5)} ${c.fontFamily.split(",")[0].replace(/"/g, "")}`;
          const g = by.get(key) ?? { n: 0, eg: [] };
          g.n += 1;
          if (g.eg.length < 5) g.eg.push(t.slice(0, 14));
          by.set(key, g);
        }
        return [...by].sort(([a], [b]) => parseFloat(a) - parseFloat(b)).map(([key, g]) => `${key} ×${g.n}  ${g.eg.join(" ｜ ")}`);
      });
      console.log(`\n== ${name} ${theme} ${w}x${h}@${dpr}\n${list.join("\n")}`);
      await ctx.close();
    }
await browser.close();
server.close();
console.log(`\n图在 ${out}`);
