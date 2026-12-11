// 「对话」挪到左下、从下往上展开（docs/board-games/new-game-design.md §13.6）的静帧：在真页面上藏掉「对话」纸、贴一层样子再截，产品代码没动。
// node test/screens/shoot-chat-bottom-left.mjs <输出目录> [场景,场景]（要 Playwright；仓库根目录跑）。场景名「尺寸-状态-深浅」：
// 尺寸 wide 1200×780、mid 900×640、wideB（方案 B：宽到压进棋盘边）；状态 open 展开、closed 收着、now 现在的对话纸拉开。图不进 git。
import { createRequire } from "node:module";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { serveWeb } from "./serve.mjs";
const { chromium } = createRequire(import.meta.url)("playwright");
const here = dirname(fileURLToPath(import.meta.url));
const FAKE = `const q = new URLSearchParams(location.search); if (q.get("theme") === "dark") document.documentElement.dataset.theme = "dark";
  window.__sent = []; window.cirra = { send: (m) => window.__sent.push(m), onMessage: (fn) => { window.__deliver = fn; }, drag() {}, close() {}, onPause() {}, onResume() {} };`;
const { server, base } = await serveWeb(FAKE, { web: join(here, "..", "..", "web") });
const out = process.argv[2];
const C15 = "ABCDEFGHIJKLMNO"; const at15 = (n) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
const GOMOKU = ["H8", "H9", "I7", "G9", "G7", "I9", "J6", "F9"].map(at15);
const PREFS = { lighting: "off", collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, game: "gomoku", talkLevel: "normal", sides: { gomoku: "first", go: "first", xiangqi: "first" } };
const LEFT = { type: "left", available: true, left: { round: 4, day: 90, dayMax: 100, low: false, ready: true, level: "normal" } };
const her = (id, text, turn) => ({ type: "her", id, kind: "moment", text, via: "model", done: true, turn });
const SAYS = [her("b", "这一手有点意思。", 8)];
// 对话历史（从旧到新）
const LOG = [
  { who: "her", t: "来，这盘你先。" },
  { sep: "第 1–2 手" },
  { who: "her", t: "开局还算稳，你这手挂得早了点。" },
  { who: "you", t: "那你说该下哪？" },
  { who: "her", t: "先手在我这儿，我往中间压一压，看你怎么应。" },
  { sep: "第 6–8 手" },
  { who: "her", t: "这一手有点意思。", last: true },
];
const SCENES = (process.argv[3] || "wide-open-light,wide-open-dark,wide-closed-light,mid-open-light,mid-open-dark,wideB-open-light").split(",");
const browser = await chromium.launch();
for (const sc of SCENES) {
  const [size, state, theme] = sc.split("-");
  const [w, h] = size.startsWith("wide") ? [1200, 780] : [900, 640];
  const variant = size.endsWith("B") ? "B" : "A";
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
  await page.goto(base + `?theme=${theme}`);
  await page.waitForFunction(() => !!window.__deliver);
  await page.evaluate((l) => l.forEach((m) => window.__deliver(m)), [{ type: "prefs", prefs: PREFS, talkLevel: "normal" }, LEFT]);
  await page.evaluate((m) => (window.__boardGamesSetup(m, { you: "black", game: "gomoku" }), window.__boardGamesHush()), GOMOKU);
  await page.evaluate((l) => l.forEach((m) => window.__deliver(m)), [{ type: "record-id", id: "20261117-201500-a1b2" }, ...SAYS]);
  await page.waitForTimeout(800);
  await page.evaluate(() => document.getAnimations().forEach((a) => a.effect?.getComputedTiming().endTime !== Infinity && a.finish()));
  if (state === "now") await page.evaluate(() => document.getElementById("chat-toggle").click());
  else await page.evaluate(({ LOG, open, variant }) => {
    const $ = (id) => document.getElementById(id);
    const wrap = $("wrap").getBoundingClientRect();
    const b = $("board").getBoundingClientRect();
    const railB = Math.max(...["kinds", "modes", "menubtn"].map((id) => $(id).getBoundingClientRect().bottom));
    // 旧的「对话」纸签藏掉
    $("chat").style.display = "none";
    const st = document.createElement("style");
    st.textContent = `
      .mk-tab { position: fixed; z-index: 30; display: flex; align-items: center; gap: .35rem; padding: .35rem .7rem; font: 400 1.05rem/1 var(--font-song);
        color: color-mix(in srgb, var(--table-text) 72%, transparent); letter-spacing: .3em; min-height: 32px; box-sizing: border-box;
        border-bottom: 1px solid color-mix(in srgb, var(--table-text) 30%, transparent); }
      .mk-tab i { font-style: normal; color: var(--vermilion); letter-spacing: 0; }
      .mk-tab b { font-weight: 400; font-size: .8rem; letter-spacing: 0; color: color-mix(in srgb, var(--table-text) 50%, transparent); }
      .mk-stack { position: fixed; z-index: 29; box-sizing: border-box; padding: 1rem 1.6rem .6rem .8rem; display: flex; flex-direction: column; justify-content: flex-end; gap: .55rem;
        backdrop-filter: blur(14px) saturate(.9); -webkit-backdrop-filter: blur(14px);
        background: linear-gradient(to top, color-mix(in srgb, var(--panel-solid, var(--panel)) 55%, transparent), color-mix(in srgb, var(--panel-solid, var(--panel)) 22%, transparent) 70%, transparent);
        mask-image: linear-gradient(to top, #000 62%, transparent), linear-gradient(to left, transparent, #000 28px); mask-composite: intersect;
        -webkit-mask-image: linear-gradient(to top, #000 62%, transparent), linear-gradient(to left, transparent, #000 28px); -webkit-mask-composite: source-in;
        border-radius: 0 14px 0 0; color: var(--table-text); font: 400 1rem/1.55 var(--font-song); }
      .mk-stack .m { max-width: 92%; }
      .mk-stack .you { align-self: flex-end; text-align: right; color: color-mix(in srgb, var(--accent) 85%, var(--table-text)); }
      .mk-stack .you::before { content: "你　"; font-size: .78rem; color: color-mix(in srgb, var(--table-text) 55%, transparent); }
      .mk-stack .sep { align-self: center; font-size: .75rem; letter-spacing: .1em; color: color-mix(in srgb, var(--table-text) 55%, transparent); }
      .mk-stack .last { font: 400 1.45rem/1.4 var(--font-brush); }
      .mk-stack .mood { display: inline-block; margin-right: .4rem; padding: 0 .2rem; border: 1px solid var(--vermilion); color: var(--vermilion); font: 400 .9rem/1.3 var(--font-brush); vertical-align: .25em; }
      .mk-asks { display: flex; gap: .4rem; flex-wrap: wrap; margin-top: .2rem; }
      .mk-asks span { min-height: 32px; box-sizing: border-box; display: inline-flex; align-items: center; padding: 0 .7rem; font-size: .9rem; border: 1px solid color-mix(in srgb, var(--table-text) 28%, transparent); border-radius: 3px; }
      .mk-input { display: flex; justify-content: space-between; align-items: center; min-height: 34px; border-bottom: 1px solid color-mix(in srgb, var(--table-text) 45%, transparent); font-size: .95rem; color: color-mix(in srgb, var(--table-text) 50%, transparent); }
    `;
    document.head.append(st);
    const left = 10;
    const bottom = window.innerHeight - Math.min(b.bottom, window.innerHeight - 10);
    const tab = document.createElement("div");
    tab.className = "mk-tab";
    tab.innerHTML = open ? `<i>﹀</i>对话` : `<i>︿</i>对话<b>3</b>`;
    tab.style.left = `${left + 6}px`;
    tab.style.bottom = `${bottom}px`;
    document.body.append(tab);
    if (!open) return;
    $("herline").style.visibility = "hidden";
    const width = variant === "B" ? Math.max(380, b.left - left + 150) : Math.max(200, b.left - left + 14);
    const s = document.createElement("div");
    s.className = "mk-stack";
    s.style.left = `${left}px`;
    s.style.bottom = `${bottom + 40}px`;
    s.style.width = `${width}px`;
    s.style.top = `${Math.max(railB + 12, $("herline").getBoundingClientRect().top - 40)}px`;
    const n = LOG.length;
    LOG.forEach((m, k) => {
      const d = document.createElement("div");
      const age = n - 1 - k; // 0 = 最新
      if (m.sep) { d.className = "sep"; d.textContent = `— ${m.sep} —`; }
      else { d.className = `m ${m.who}${m.last ? " last" : ""}`; d.innerHTML = (m.last ? `<span class="mood">喜</span>` : "") + m.t; }
      d.style.opacity = String([1, 0.82, 0.64, 0.48, 0.34, 0.24, 0.16][Math.min(age, 6)]);
      d.style.filter = `blur(${[0, 0.3, 0.7, 1.1, 1.6, 2.1, 2.6][Math.min(age, 6)]}px)`;
      s.append(d);
    });
    const asks = document.createElement("div");
    asks.className = "mk-asks";
    asks.innerHTML = `<span>这步怎么样</span><span>我是不是要输了</span>`;
    const inp = document.createElement("div");
    inp.className = "mk-input";
    inp.innerHTML = `<span>和她说…</span><span>回车</span>`;
    s.append(asks, inp);
    document.body.append(s);
  }, { LOG, open: state === "open", variant });
  await page.waitForTimeout(state === "now" ? 900 : 200);
  await page.evaluate(() => document.getAnimations().forEach((a) => a.effect?.getComputedTiming().endTime !== Infinity && a.finish()));
  await page.screenshot({ path: `${out}/${sc}.png` });
  await page.close();
}
await browser.close(); server.close();
