// 游历的天气（docs/board-games/gufeng-refs.md §5）的静帧：真页面进一关，照这一趟每层的时辰和天气打光。
//   node test/screens/shoot-journey-weather.mjs [--only gomoku,go,xiangqi] [--theme dark] [--seed <数>] [--out <目录>] [--fine]
//   每种棋：一张 6 格的长条（<棋>-strip-<主题>.png，每格是棋盘那一块，底下写第几层、时辰、天气）、
//           另外两张整窗的（黄昏那一层 <棋>-dusk-…、关主层 <棋>-boss-…）。图在 test/screens/journey-weather/，不进 git。
//   --gif：每种棋三段换层的淡变连拍（真时钟），再跑 python test/screens/stitch-journey-weather.py [--theme dark] 拼成 GIF。
//   要 Playwright（NODE_PATH 指到装了 playwright 的 node_modules）、esbuild（编 src/journey.ts）。走本机显卡；真时钟（等换光淡完）。
//   棋盘上摆的是同一道题（看光用），上沿写的层数不跟着换。
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join, normalize, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { launchBrowser } from "./launch.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const esbuild = require("esbuild");
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const web = join(root, "web");
const args = process.argv.slice(2);
const opt = (k, d = null) => {
  const i = args.indexOf(`--${k}`);
  return i < 0 ? d : args[i + 1];
};
const OUT = resolve(opt("out", join(here, "journey-weather")));
const GAMES = opt("only", "gomoku,go,xiangqi").split(",");
const THEME = opt("theme", "light");
const SEED_ARG = opt("seed");
mkdirSync(OUT, { recursive: true });

const tmp = mkdtempSync(join(tmpdir(), "shoot-jw-"));
process.on("exit", () => rmSync(tmp, { recursive: true, force: true })); // 出错中途退出也删
const built = await esbuild.build({ entryPoints: [join(root, "src", "journey.ts")], bundle: true, format: "esm", platform: "node", logLevel: "silent", write: false });
writeFileSync(join(tmp, "journey.mjs"), built.outputFiles[0].contents);
const J = await import(pathToFileURL(join(tmp, "journey.mjs")).href);
const { nodeById } = await import(pathToFileURL(join(web, "journey", "map.js")).href);
const W = await import(pathToFileURL(join(web, "journey", "weather.js")).href);

const FAKE = `
  const q = new URLSearchParams(location.search);
  if (q.get("theme") === "dark") document.documentElement.dataset.theme = "dark";
  window.__sent = [];
  window.cirra = { send: (m) => window.__sent.push(m), onMessage: (fn) => { window.__deliver = fn; }, drag() {}, close() {}, onPause() {}, onResume() {} };
`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".json": "application/json", ".png": "image/png" };
const server = createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/_/window.js") return res.writeHead(200, { "content-type": "text/javascript" }).end(FAKE);
  if (url.pathname.startsWith("/_out/")) {
    const f = join(OUT, decodeURIComponent(url.pathname.slice(6)));
    return existsSync(f) ? res.writeHead(200, { "content-type": "image/png" }).end(readFileSync(f)) : res.writeHead(404).end();
  }
  const file = normalize(join(web, url.pathname === "/" ? "index.html" : url.pathname));
  if (!file.startsWith(web) || !existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(readFileSync(file));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}/`;

const STAGE = 2;
const KIT = { gomoku: J.GOMOKU_KIT, xiangqi: J.XIANGQI_KIT, go: J.GO_KIT };
const { browser, gpu, renderer, litQuery } = await launchBrowser(chromium, { lit: true });
console.log(gpu ? `显卡：${renderer}` : "没拿到显卡，走 swiftshader（慢）");
const BOSS = [];
const NIGHTS = [];
const GIFS = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function shootGame(game) {
  const seed = SEED_ARG ? Number(SEED_ARG) : 3;
  const o = { at: 1_700_000_000_000, stage: STAGE, seed: () => seed };
  const page = await browser.newPage({ viewport: { width: 1200, height: 780 }, deviceScaleFactor: 1 });
  page.on("pageerror", (e) => console.error(game, "页面出错：", e.message));
  const q = [`theme=${THEME}`, litQuery, args.includes("--fine") || litQuery.includes("litq") ? "" : "litq=low"].filter(Boolean).join("&");
  await page.goto(`${base}?${q}`);
  await page.evaluate(() => document.fonts.ready);
  const d = J.emptyJourney();
  d.stats = { ...d.stats, walked: 2, cleared: 1, seriousMax: 2 };
  (J.handle(d, { type: "journey-start", serious: 0, game }, o), J.handle(d, { type: "journey-pick", id: null, drop: null, game }, o));
  const deliver = (msgs) => page.evaluate((ms) => ms.forEach((m) => window.__deliver(m)), msgs);
  const push = () => deliver([{ type: "journey", game, view: { ...J.journeyView(d, STAGE, KIT[game]), last: null } }]);
  const pump = async () => {
    for (let k = 0; k < 20; k++) {
      const sent = await page.evaluate(() => window.__sent.splice(0));
      const js = sent.filter((m) => typeof m.type === "string" && m.type.startsWith("journey-"));
      if (!js.length) break;
      for (const m of js) {
        const msg = J.parseJourneyMsg(m);
        if (msg) J.handle(d, msg, o);
      }
      await push();
      await page.waitForTimeout(60);
    }
  };
  const prefs = { lighting: "live", collapsed: false, tab: "primer", mode: "journey", level: "adaptive", adaptOffered: true, adaptSeen: true, game, talkLevel: "normal", primerSeen: { xiangqi: true, go: true } };
  await deliver([{ type: "prefs", prefs, talkLevel: "normal" }, { type: "left", available: true, left: { round: 9, day: 71, dayMax: 100, low: false, ready: true, level: "normal" } }]);
  await push();
  await page.evaluate((g) => window.__boardGamesPrimer.journey(g), game);
  await pump();
  // 摆到第 3 层前，进一道题（盘上有子，看得出影子）
  const run = d.active;
  const path = [run.map.layers[0][0].id];
  let at = run.map.layers[0][0];
  for (let l = 1; l < 2; l++) {
    at = nodeById(run.map, at.next[0]);
    path.push(at.id);
  }
  d.active = { ...run, at: at.id, path, phase: "map", offer: null, level: null, passed: path.map((id) => ({ node: id, type: nodeById(run.map, id).type, ms: 150_000, attempt: 1 })), playMs: path.length * 150_000 };
  const g = nodeById(d.active.map, at.next[0]);
  g.type = "puzzle";
  // 不走页面上的「挑一格」（可能先问下不下赌注）：插件这一半直接进这一格
  J.handle(d, J.parseJourneyMsg({ type: "journey-choose", node: g.id, wager: false, game }), o);
  await push();
  await pump();
  await page.waitForFunction(() => window.__boardGamesPrimer.snapshot().level?.state === "ready", null, { timeout: 20_000 });
  await page.mouse.move(2, 778);
  await sleep(600);

  const skies = W.journeySkies(d.active.seed, game);
  console.log(game, `种子 ${d.active.seed}`, skies.map((s) => W.skyLabel(s)).join(" → "), `光照层：${await page.evaluate(() => window.__boardGamesLighting.mode())}`);
  // --gif：换层时的淡变，连拍几段（从第 a 层的光换到第 b 层的，FADE_MS 2 秒）。帧存成 <棋>-fade-<段>-<几>.png，拼 GIF 用 stitch-journey-weather.py
  if (args.includes("--gif")) {
    const legs = [[1, 2], [3, 4], [4, 5]];
    for (const [k, [a, b]] of legs.entries()) {
      await page.evaluate((s) => window.__boardGamesLighting.force({ phase: s.phase, weather: s.kind }), skies[a]);
      await sleep(2600);
      const frames = [];
      const t0 = Date.now();
      const snap = async (tag) => {
        const file = `${game}-fade-${k}-${String(frames.length).padStart(3, "0")}.png`;
        await page.locator("#wrap").screenshot({ path: join(OUT, file) });
        frames.push({ file, ms: Date.now() - t0, tag });
      };
      await snap("before");
      frames[0].ms = 0;
      // 换光：旧画面叠在上面，CSS 过渡 2 秒淡掉。把那段过渡停住、按 100 毫秒一步拨（截图本身要几百毫秒，真时钟拍出来一卡一卡的）
      // 淡完以后光照层用 setTimeout(FADE_MS + 50) 拿掉那张叠着的图；拨帧时真时钟在走，先把这一个定时器扣下，拍完再放
      await page.evaluate(() => {
        const real = window.setTimeout;
        window.__held = [];
        window.__realTimeout = real;
        window.setTimeout = (f, ms, ...rest) => (ms >= 2000 && ms <= 2100 ? (window.__held.push(f), -1) : real(f, ms, ...rest));
      });
      await page.evaluate((s) => window.__boardGamesLighting.force({ phase: s.phase, weather: s.kind }), skies[b]);
      const n = await page.evaluate(() => {
        const as = document.getAnimations().filter((x) => x.effect?.target?.classList?.contains("lit-over"));
        as.forEach((x) => x.pause());
        window.__fadeAnims = as;
        return as.length;
      });
      if (!n) console.warn(game, "没找到淡变的过渡（动效关了？）");
      for (let t = 0; t <= 2000; t += 100) {
        await page.evaluate((ms) => window.__fadeAnims.forEach((x) => (x.currentTime = ms)), t);
        await snap("fade");
        frames.at(-1).ms = t0 + 1000 + t - t0;
      }
      await page.evaluate(() => {
        window.__fadeAnims.forEach((x) => x.effect?.getComputedTiming().endTime !== Infinity && x.finish());
        window.setTimeout = window.__realTimeout;
        window.__held.forEach((f) => f());
      });
      await sleep(300);
      await snap("after");
      frames.at(-1).ms = 1000 + 2100;
      GIFS.push({ game, k, from: `第 ${a + 1} 层 · ${W.skyLabel(skies[a])}`, to: `第 ${b + 1} 层${b === skies.length - 1 ? "（关主）" : ""} · ${W.skyLabel(skies[b])}`, frames });
    }
    console.log(game, "连拍", GIFS.filter((g) => g.game === game).map((g) => g.frames.length).join(" / "), "帧");
    await page.close();
    return;
  }
  const cells = [];
  for (let l = 0; l < skies.length; l++) {
    await page.evaluate((s) => window.__boardGamesLighting.force({ phase: s.phase, weather: s.kind }), skies[l]);
    await sleep(2400); // 换光 2 秒淡完
    const file = `${game}-L${l + 1}-${THEME}.png`;
    await page.locator("#wrap").screenshot({ path: join(OUT, file) });
    cells.push({ file, cap: `第 ${l + 1} 层${l === skies.length - 1 ? "（关主）" : ""} · ${W.skyLabel(skies[l])}` });
    if (l === 3) await page.screenshot({ path: join(OUT, `${game}-dusk-${THEME}.png`) });
    if (l === skies.length - 1) await page.screenshot({ path: join(OUT, `${game}-boss-${THEME}.png`) });
  }
  // --night：同一盘、夜里五种天（晴是以前的样子，只有灯）
  if (args.includes("--night")) {
    const nights = [];
    for (const kind of ["clear", "cloudy", "rain", "storm", "snow"]) {
      await page.evaluate((k) => window.__boardGamesLighting.force({ phase: 1, weather: k }), kind);
      await sleep(2400);
      const file = `${game}-night-${kind}-${THEME}.png`;
      await page.locator("#wrap").screenshot({ path: join(OUT, file) });
      nights.push({ file, cap: `夜里 · ${W.skyLabel({ phase: 1, kind }).split(" · ")[1]}${kind === "clear" ? "（以前的夜里都是这样）" : ""}` });
    }
    NIGHTS.push({ game, nights });
  }
  // 关主层的另一种：不到全黑（phase 10/12，窗光还剩一点，看得出雨雪）
  const bossSky = skies.at(-1);
  await page.evaluate((s) => window.__boardGamesLighting.force({ phase: 10 / 12, weather: s.kind }), bossSky);
  await sleep(2400);
  await page.locator("#wrap").screenshot({ path: join(OUT, `${game}-bossalt-${THEME}.png`) });
  BOSS.push({ game, a: `${game}-L${skies.length}-${THEME}.png`, b: `${game}-bossalt-${THEME}.png`, kind: W.skyLabel(bossSky).split(" · ")[1] });
  await page.close();
  // 拼一张长条
  const sheet = await browser.newPage({ viewport: { width: 1500, height: 400 }, deviceScaleFactor: 1 });
  const dark = THEME === "dark";
  await sheet.setContent(
    `<body style="margin:0;padding:12px;background:${dark ? "#1b1a18" : "#f3efe6"};color:${dark ? "#ddd" : "#333"};font:14px/1.4 'Microsoft YaHei',sans-serif">` +
      `<div style="margin-bottom:8px;font-size:16px">${W.MOTIFS[game].name}（${KIT[game].name}，种子 ${d.active.seed}）</div>` +
      `<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px">${cells.map((c) => `<figure style="margin:0"><img src="${base}_out/${c.file}" style="width:100%;display:block"><figcaption style="padding:4px 0">${c.cap}</figcaption></figure>`).join("")}</div></body>`,
  );
  await sheet.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth));
  const out = join(OUT, `${game}-strip-${THEME}.png`);
  await sheet.locator("body").screenshot({ path: out });
  await sheet.close();
  console.log(out);
}

try {
  for (const g of GAMES) await shootGame(g);
  if (args.includes("--gif")) {
    writeFileSync(join(OUT, `fade-${THEME}.json`), JSON.stringify(GIFS, null, 1));
    console.log(join(OUT, `fade-${THEME}.json`), "→ python test/screens/stitch-journey-weather.py");
    process.exit(0);
  }
  // 关主层两种对着看：上面全黑的夜（现在的光照层夜里只有灯，看不出天气），下面入夜前
  const sheet = await browser.newPage({ viewport: { width: 1500, height: 400 }, deviceScaleFactor: 1 });
  const dark = THEME === "dark";
  const fig = (file, cap) => `<figure style="margin:0"><img src="${base}_out/${file}" style="width:100%;display:block"><figcaption style="padding:4px 0">${cap}</figcaption></figure>`;
  await sheet.setContent(
    `<body style="margin:0;padding:12px;background:${dark ? "#1b1a18" : "#f3efe6"};color:${dark ? "#ddd" : "#333"};font:14px/1.4 'Microsoft YaHei',sans-serif">` +
      `<div style="margin-bottom:8px;font-size:16px">关主层：上 = 夜里（甲），下 = 入夜前（乙）</div>` +
      `<div style="display:grid;grid-template-columns:repeat(${BOSS.length},1fr);gap:10px">${BOSS.map((x) => fig(x.a, `甲 · ${W.MOTIFS[x.game].name} · 夜里 · ${x.kind}`)).join("")}${BOSS.map((x) => fig(x.b, `乙 · ${W.MOTIFS[x.game].name} · 入夜前 · ${x.kind}`)).join("")}</div></body>`,
  );
  await sheet.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth));
  await sheet.locator("body").screenshot({ path: join(OUT, `boss-compare-${THEME}.png`) });
  await sheet.close();
  console.log(join(OUT, `boss-compare-${THEME}.png`));
  for (const { game, nights } of NIGHTS) {
    const pg = await browser.newPage({ viewport: { width: 1500, height: 400 }, deviceScaleFactor: 1 });
    await pg.setContent(
      `<body style="margin:0;padding:12px;background:${dark ? "#1b1a18" : "#f3efe6"};color:${dark ? "#ddd" : "#333"};font:14px/1.4 'Microsoft YaHei',sans-serif">` +
        `<div style="margin-bottom:8px;font-size:16px">夜里的天气光（${W.MOTIFS[game].name}那一盘）</div>` +
        `<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px">${nights.map((x) => fig(x.file, x.cap)).join("")}</div></body>`,
    );
    await pg.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth));
    await pg.locator("body").screenshot({ path: join(OUT, `${game}-nights-${THEME}.png`) });
    await pg.close();
    console.log(join(OUT, `${game}-nights-${THEME}.png`));
  }
} finally {
  await browser.close();
  server.close();
  rmSync(tmp, { recursive: true, force: true });
}
