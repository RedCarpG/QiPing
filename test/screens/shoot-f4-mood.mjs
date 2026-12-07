// F4「性子」的两样静帧（docs/board-games/f4-design.md §6）：神色小印五态对照板、新局页「性子」一行。
//   node test/screens/shoot-f4-mood.mjs [--out <目录>] [--only stamps,sheet]
//   stamps：平、得意、急、上头、沉，A（印的形状不同）、B（同一枚方印，只在印法和墨色上不同）各一行，浅色、深色各一张。
//   sheet：五子棋、宽窗口、选了「棋逢对手」的新局页，多一行「性子：随她 · 收着」，旁边「?」的悬停说明出着。浅色、深色各一张。
// 不改产品代码：页面真跑起来，再往里注入 CSS 和 DOM（原型）。默认放 test/screens/（不进 git）。要 Playwright（NODE_PATH）。
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { existsSync, readFileSync, mkdirSync } from "node:fs";
import { dirname, extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(import.meta.url)("playwright");
const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (k) => {
  const i = args.indexOf(`--${k}`);
  return i < 0 ? null : args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : true;
};
const web = resolve(join(here, "..", "..", "web"));
const OUT = resolve(typeof opt("out") === "string" ? opt("out") : here);
const ONLY = typeof opt("only") === "string" ? opt("only").split(",") : ["stamps", "sheet"];
mkdirSync(OUT, { recursive: true });

const FAKE = `
  const q = new URLSearchParams(location.search);
  if (q.get("theme") === "dark") document.documentElement.dataset.theme = "dark";
  window.__sent = [];
  window.cirra = { send: (m) => window.__sent.push(m), onMessage: (fn) => { window.__deliver = fn; }, drag() {}, close() {}, onPause() {}, onResume() {} };
`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".json": "application/json", ".svg": "image/svg+xml" };
const server = createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/_/window.js") return res.writeHead(200, { "content-type": "text/javascript" }).end(FAKE);
  const file = normalize(join(web, url.pathname === "/" ? "index.html" : url.pathname));
  if (!file.startsWith(web) || !existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(readFileSync(file));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;

const PREFS = { lighting: "off", collapsed: false, tab: "game", mode: "play", level: "adaptive", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", sides: { gomoku: "first", go: "first", xiangqi: "first" }, primerSeen: { xiangqi: true, go: true } };

// ── 神色小印的原型样式。A：印的形状、实虚不同；B：同一枚方印，只在印法（朱文 / 白文 / 破边）和墨色上不同。
const STAMP_CSS = `
  #f4 { position: fixed; inset: 0; z-index: 99999; background: var(--f4-bg); color: var(--table-text); padding: 2.2rem 3rem; font-family: var(--font-song, serif); display: flex; flex-direction: column; gap: 1.6rem; }
  #f4 h1 { margin: 0; font: 400 1.5rem/1 var(--font-song, serif); letter-spacing: .3em; }
  #f4 h1 small { font-size: 1.1rem; letter-spacing: .1em; opacity: .65; margin-left: 1.2rem; }
  #f4 .ver { display: grid; grid-template-columns: 6.5rem repeat(5, 1fr); align-items: stretch; gap: 0 1rem; }
  #f4 .ver > b { align-self: center; font: 400 1.15rem/1.6 var(--font-song, serif); letter-spacing: .1em; opacity: .8; }
  #f4 .ver > b em { display: block; font-style: normal; font-size: 1rem; opacity: .7; letter-spacing: .05em; }
  #f4 .cell { position: relative; height: 24rem; display: flex; flex-direction: column; align-items: center; gap: 1.3rem; padding-top: 1.4rem; padding-bottom: .6rem; border: 1px dashed color-mix(in srgb, var(--table-text) 25%, transparent); }
  #f4 .cell .say { margin: 0; writing-mode: vertical-rl; font: 400 2.4rem/1.25 var(--font-brush); letter-spacing: .08em; flex: 1; }
  #f4 .cap { flex: none; text-align: center; font: 1.05rem/1.45 var(--font-song, serif); opacity: .75; padding: 0 .3rem; }
  #f4 .cap strong { display: block; font-weight: 400; font-size: 1.2rem; opacity: 1; letter-spacing: .15em; }
  #f4 .gap { height: 2.4rem; }
  #f4 .stp { position: relative; display: grid; place-items: center; flex: none; width: 2.4rem; height: 2.4rem; box-sizing: border-box; border: 1.5px solid var(--vermilion); border-radius: 2px; color: var(--vermilion); background: var(--halo); font: 400 1.6rem/1 var(--font-brush); rotate: -4deg; }
  #f4 .none { width: 2.4rem; height: 2.4rem; flex: none; }
  /* A：形状不同 */
  #f4 [data-v="a"] .stp[data-m="得"] { border-radius: 50%; }
  #f4 [data-v="a"] .stp[data-m="急"] { width: 2.7rem; height: 2.7rem; background: var(--vermilion); color: var(--halo); border-radius: 1px; rotate: -10deg; text-shadow: 0 0 .5px currentColor; }
  #f4 [data-v="a"] .stp[data-m="冲"] { border: 4px double var(--vermilion); border-radius: 0; rotate: 6deg; }
  #f4 [data-v="a"] .stp[data-m="冲"]::after { content: ""; position: absolute; inset: -4px; border: 1.5px solid var(--vermilion); opacity: .5; translate: 5px -4px; rotate: 9deg; }
  #f4 [data-v="a"] .stp[data-m="沉"] { width: 1.9rem; height: 3rem; margin-top: .6rem; border-color: var(--table-text); color: var(--table-text); background: none; rotate: 0deg; opacity: .6; }
  /* B：同一枚方印，只变印法和墨色 */
  #f4 [data-v="b"] .stp[data-m="急"] { background: var(--vermilion); color: var(--halo); text-shadow: 0 0 .5px currentColor; }
  #f4 [data-v="b"] .stp[data-m="冲"] { border-style: dashed; border-width: 2.5px; color: var(--vermilion); text-shadow: 1.5px 1px 0 color-mix(in srgb, var(--vermilion) 45%, transparent); }
  #f4 [data-v="b"] .stp[data-m="沉"] { border-color: var(--table-text); color: var(--table-text); background: none; opacity: .55; margin-top: .6rem; }
`;
const STATES = [
  { m: "", name: "平", tip: "不出印，和现在一样" },
  { m: "得", name: "得意", tip: "她松了一口气" },
  { m: "急", name: "急", tip: "她有点急了" },
  { m: "冲", name: "上头", tip: "她只看得见子了" },
  { m: "沉", name: "沉", tip: "她沉得住气" },
];
const NOTES = { a: ["A · 印的形状", "圆 / 实心歪 / 双线重影 / 窄长淡墨"], b: ["B · 同一枚方印", "朱文 / 白文 / 破边 / 墨色淡"] };

const mkBoard = ([css, states, notes]) => {
  document.head.insertAdjacentHTML("beforeend", `<style>${css}</style>`);
  const dark = document.documentElement.dataset.theme === "dark";
  const root = document.createElement("div");
  root.id = "f4";
  root.style.setProperty("--f4-bg", dark ? "rgb(38 29 21)" : "rgb(244 235 216)");
  const row = (v) =>
    `<div class="ver" data-v="${v}"><b>${notes[v][0]}<em>${notes[v][1]}</em></b>${states
      .map(
        (s) =>
          `<div class="cell">${s.m ? `<span class="stp" data-m="${s.m}">${s.m}</span>` : `<span class="none"></span>`}<p class="say">有点意思。</p><div class="cap"><strong>${s.name}</strong>${s.tip}</div></div>`,
      )
      .join("")}</div>`;
  root.innerHTML = `<h1>神色小印<small>棋盘右边竖写那条的上头 · 悬停给一句短话 · 平不出印</small></h1>${row("a")}${row("b")}`;
  document.body.append(root);
};

const settle = async (page) => {
  await page.clock.runFor(800);
  await page.evaluate(() => document.getAnimations().forEach((a) => a.effect?.getComputedTiming().endTime !== Infinity && a.finish?.()));
};

const browser = await chromium.launch();
const open = async (theme, w, h) => {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
  await page.clock.install({ time: new Date("2026-11-17T11:59:00+08:00") });
  await page.clock.pauseAt(new Date("2026-11-17T12:00:00+08:00"));
  await page.goto(`http://127.0.0.1:${port}/?theme=${theme}`);
  await page.waitForFunction(() => !!window.__deliver);
  await page.evaluate((p) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), PREFS);
  await settle(page);
  return page;
};

for (const theme of ["light", "dark"]) {
  if (ONLY.includes("stamps")) {
    const page = await open(theme, 1200, 1020);
    await page.evaluate(mkBoard, [STAMP_CSS, STATES, NOTES]);
    await page.waitForTimeout(300);
    const file = join(OUT, `f4-mood-stamps-${theme}.png`);
    await page.screenshot({ path: file });
    console.log(file);
    await page.close();
  }
  if (ONLY.includes("sheet")) {
    const page = await open(theme, 1200, 780);
    // 用页面里藏着的「限时」那一行的样子（也是「标签 + 值 + 换」），改成「性子」；「?」和悬停说明照指点那一行的 np-help / np-tip
    await page.evaluate(() => {
      const row = document.getElementById("sheet-limit");
      row.hidden = false;
      row.style.order = "20";
      row.style.position = "relative";
      row.querySelector(".lbl").innerHTML = `性子<button class="np-help" type="button" aria-describedby="temper-tip" style="margin-left:.7rem;vertical-align:middle;letter-spacing:0">?</button><span id="temper-tip" class="np-tip" role="tooltip" style="display:none;letter-spacing:.02em;white-space:normal">她下棋带点脾气：领先了会松一口气，被追急了会赶，上头了先吃了再说。棋力还是你这一档的，只是下法像人。</span>`;
      const seg = row.querySelector(".seg");
      seg.innerHTML = `<button role="radio" aria-checked="true">随她</button><button role="radio" aria-checked="false">收着</button>`;
      row.querySelector(".row-change").setAttribute("aria-label", "换性子");
      row.querySelector(".lbl").style.position = "static";
    });
    await settle(page);
    const help = await page.locator("#sheet-limit .np-help").boundingBox();
    await page.mouse.move(help.x + help.width / 2, help.y + help.height / 2);
    await page.evaluate(() => (document.getElementById("temper-tip").style.display = ""));
    await page.waitForTimeout(300);
    const file = join(OUT, `f4-mood-sheet-${theme}.png`);
    await page.screenshot({ path: file });
    console.log(file);
    await page.close();
  }
}
await browser.close();
server.close();
