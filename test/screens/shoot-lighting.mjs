// 光影 / 象棋战场样片的静帧（docs/board-games-lighting.md）：docs/minigames/board-games/lighting/<场景>.png
//   node test/screens/shoot-lighting.mjs [--only lamp,window] [--out <目录>] [--scale 2] [--swiftshader] [--nocap]
//   默认本机显卡（快、省内存、不吃 CPU）；--swiftshader 用软件渲染（哪台机器出图都一样，慢），区别见 shoot-l1.mjs 开头。
//   默认测试精度（样片地址带 litq=low：阴影 12 步、接触影 4 个方向、半分辨率算光），--fine 用样片原来的精度（细看光影时）。
// 在仓库根目录跑；要 Playwright（仓库外装一份、设 NODE_PATH）。自己起一个本机小服务器放整个仓库，跑完就关。
// 场景：now（现在的平光，对照）、lamp（A1 灯下）、window（A2 窗下）、camp（B1 列阵）、check（B2 将军）、rain、xqday、xqnight；
// 组合 <棋>-<时间>-<主题>，比如 --only gomoku-day-light,go-rain-light,xiangqi-night-dark。

import { createRequire } from "node:module";
import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { lowerPriority } from "./nice.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");

const args = process.argv.slice(2);
const opt = (k, d) => {
  const i = args.indexOf(`--${k}`);
  return i >= 0 ? args[i + 1] : d;
};
const ROOT = resolve(".");
const OUT = resolve(opt("out", "docs/minigames/board-games/lighting"));
const SCALE = Number(opt("scale", "1"));
const SCENES = (opt("only", "now,lamp,window,camp,check")).split(",");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".png": "image/png", ".svg": "image/svg+xml" };

const server = createServer(async (req, res) => {
  const p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  const file = join(ROOT, p.endsWith("/") ? `${p}index.html` : p);
  if (!file.startsWith(ROOT)) return res.writeHead(403).end();
  try {
    const body = await readFile(file);
    res.writeHead(200, { "content-type": TYPES[extname(file)] || "application/octet-stream" }).end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const BASE = `http://127.0.0.1:${server.address().port}/docs/minigames/board-games/lighting/`;

await mkdir(OUT, { recursive: true });
// 默认本机显卡；--swiftshader 用软件渲染（出图哪台机器都一样，慢）。--gpu 还认（就是默认）
const GPU = !args.includes("--swiftshader");
lowerPriority();
const browser = await chromium.launch(GPU ? { args: ["--enable-gpu", "--use-angle=d3d11", "--ignore-gpu-blocklist"] } : { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 720 }, deviceScaleFactor: SCALE });
  page.on("pageerror", (e) => console.error("pageerror", e.message));
  for (const s of SCENES) {
    // 组合写成 gomoku-day-light 这样（棋-时间-主题）
    // 后面可以带「~参数」，比如 gomoku-day-light~tbl=oak~board=paper（L1 的桌子、纸面盘、调色对照；文件名照写）
    const [head, ...more] = s.split("~");
    const m = /^(gomoku|go|xiangqi)-(day|rain|night|cloudy|snow|storm|dusk)-(light|dark)$/.exec(head);
    const query = (m ? `game=${m[1]}&time=${m[2]}&theme=${m[3]}` : `scene=${head}`) + more.map((kv) => `&${kv}`).join("");
    await page.goto(`${BASE}?${query}${args.includes("--nocap") ? "&nocap=1" : ""}${args.includes("--fine") ? "" : "&litq=low"}`);
    for (let i = 0; i < 200 && !(await page.evaluate(() => window.__ready)); i++) await new Promise((r) => setTimeout(r, 100));
    const ms = await page.evaluate(() => window.__lightMs);
    const file = join(OUT, `${s.replace(/[~=]/g, "_")}.png`);
    await page.locator("#stage").screenshot({ path: file });
    console.log(`${file}  （算一次光 ${ms?.toFixed(1)} ms，${GPU ? "显卡" : "swiftshader 软件渲染"}，${SCALE} 倍像素）`);
  }
} finally {
  await browser.close();
  server.close();
}
