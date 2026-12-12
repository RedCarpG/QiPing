// 右边「本局」（复盘页、下着时的记谱）的静帧：真页面下完一局（五子棋）或打开一盘棋录（围棋、象棋），停在复盘页。
//   node test/screens/shoot-review-ledger.mjs --out <目录> [--game gomoku|go|xiangqi] [--theme light,dark] [--size 1200x780,900x640]
//        [--lit [day|night]]（开光影，钉白天晴或夜里）[--focus <选择器>]（键盘焦点停在它上面再截）[--zoom]（2 倍像素，另截那一栏的局部）
//        [--play]（不下完：下着时拉开「本局」看记谱那一页）[--half]（和 --play 一起：「本局」淡入到一半的样子）
//        [--retry]（五子棋：停到第 7 手没挡活三那一手，试错一手、再找对，「再想」那一段展开、有她的回话）
//        [--eval <文件>]（截完在页面里跑一段、打出结果）[--probe]（另存每样字的框、字色和一张把字藏起来的底，给对比度脚本量）
// 光影默认关（prefs.lighting "off"）。主题走地址 ?theme=dark（FAKE 里读）。截图不进 git。
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { launchBrowser, pinLight } from "./launch.mjs";
import { lowerPriority } from "./nice.mjs";
import { serveWeb } from "./serve.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const web = join(root, "web");
const args = process.argv.slice(2);
const opt = (k) => {
  const i = args.indexOf(`--${k}`);
  return i < 0 ? null : args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : true;
};
const OUT = resolve(typeof opt("out") === "string" ? opt("out") : join(tmpdir(), "qiping-review-ledger"));
const GAME = typeof opt("game") === "string" ? opt("game") : "gomoku";
const THEMES = (typeof opt("theme") === "string" ? opt("theme") : "light").split(",");
const SIZES = (typeof opt("size") === "string" ? opt("size") : "1200x780").split(",");
const LIT = opt("lit") ? (opt("lit") === "night" ? "night" : "day") : null;
mkdirSync(OUT, { recursive: true });

const FAKE = `
  const q = new URLSearchParams(location.search);
  if (q.get("theme") === "dark") document.documentElement.dataset.theme = "dark";
  window.__sent = [];
  window.cirra = { send: (m) => window.__sent.push(m), onMessage: (fn) => { window.__deliver = fn; }, drag() {}, close() {}, onPause() {}, onResume() {} };
`;
const { server, base } = await serveWeb(FAKE, { web });

const C15 = "ABCDEFGHIJKLMNO";
const at15 = (n) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
const GOMOKU = ["H8", "H9", "I7", "G9", "G7", "I9", "J6", "F9", "K5", "G10", "I10", "F11"].map(at15);
// --retry：你执黑，第 7 手 C3 没去挡她的活三（同 shoot-retry.mjs）；该挡 F10 / J10，不对的一手 H7
const RETRY = ["H8", "G10", "H9", "H10", "L4", "I10", "C3", "J10"].map(at15);
const her = (id, text, turn) => ({ type: "her", id, kind: "moment", text, via: "model", done: true, turn });
const SAYS = [her("c", "开局还算稳，你这手挂得早了点。", 2), her("d", "先手在我这儿，我往中间压一压，看你怎么应。", 5), her("b", "这一手有点意思。", 8)];
const PREFS = { collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, talkLevel: "normal", sides: { gomoku: "first", go: "first", xiangqi: "first" }, primerSeen: { xiangqi: true, go: true }, xqSide: "red", goSize: 9 };
const LEFT = { type: "left", available: true, left: { round: 4, day: 71, dayMax: 100, low: false, ready: true, level: "normal" } };

// 围棋 9 路一盘（同 layout-scenes.mjs 的 GREC）
const G4 = readFileSync(join(root, "test", "go-g4-game.ts"), "utf8");
const g4arr = (name) => JSON.parse(new RegExp(`${name}(?::[^=]*)? = (\\[[^\\]]*\\])`).exec(G4)[1]);
const GREC = (() => {
  const moves = g4arr("G9_MOVES"), sc = g4arr("G9_SCORES"), ls = g4arr("G9_LOSSES");
  const margin = Number(/G9_MARGIN = (-?[\d.]+)/.exec(G4)[1]);
  const id = "20261117-214000-a9b9";
  const meta = { game: "go", size: 9, handicap: 0, komi: 7.5, mode: "play", level: "normal", you: "black", result: margin > 0 ? "you" : "her", margin, dead: [], turns: moves.length, startedAt: new Date(2026, 10, 17, 21, 40).getTime(), endedAt: new Date(2026, 10, 17, 22, 5).getTime() };
  return { id, meta, moves: moves.map((cell, k) => ({ cell, by: k % 2 ? "her" : "you", score: sc[k], diff: k % 2 ? null : (ls?.[k] ?? null) })), talk: [] };
})();
// 象棋一盘（同 shoot-xq-review.mjs）
const iccs = (t) => (t.charCodeAt(0) - 97 + Number(t[1]) * 9) | ((t.charCodeAt(2) - 97 + Number(t[3]) * 9) << 7);
const XQ = "h2e2 h9g7 h0g2 i9h9 i0h0 b9c7 c3c4 g6g5 h0h6 g7f5 g2e1 f5g7 b0c2 b7b3 a0b0 b3b0 h6h0 a9b9 g3g4 g5g4 h0h6 g7f5 b2b6 f5h6 e1g2 b9b6 e2e6 c7e6 c2a1 b6b1 e3e4 b1a1 g2e1 a1d1 e1g2 d1d0 e0e1 e6d4 e4e5 d4f3 e1f1 h7f7 e5f5 f3d2".split(" ").map(iccs);
const XS = [1, 1, 1, 3, 2, 25, 2, 13, 4, 14, -14, 3, 1, 11, -81, -81, -98, -98, -98, -98, -98, -99, -99, -99, -99, -99, -99, -99, -99, -99, -99, -99, -99, -99, -99, -99, -99, -99, -100, -100, -100, -100, -100, -100];
const XL = [6, 0, 0, 8, 6, 92, 95, 45, 38, 40, 113, 67, 3, 0, 499, 0, 438, 0, 74, 0, 0, 0, 840, 0, 512, 0, 174, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
const XREC = {
  id: "20261117-214000-c3d4",
  meta: { game: "xiangqi", mode: "play", level: "normal", you: "red", result: "her", reason: "mate", turns: XQ.length, startedAt: new Date(2026, 10, 17, 21, 40).getTime(), endedAt: new Date(2026, 10, 17, 21, 58).getTime() },
  moves: XQ.map((cell, k) => ({ cell, by: k % 2 ? "her" : "you", score: XS[k], diff: XL[k] })),
  talk: [],
};

const finishAnims = (page) => page.evaluate(() => document.getAnimations().forEach((a) => a.effect?.getComputedTiming().endTime !== Infinity && a.finish()));
const deliver = (page, list) => page.evaluate((l) => l.forEach((m) => window.__deliver(m)), list);

lowerPriority();
const { browser, litQuery } = LIT ? await launchBrowser(chromium, { lit: true }) : { browser: await chromium.launch(), litQuery: "" };

async function open(theme, size) {
  const [w, h] = size.split("x").map(Number);
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: opt("zoom") ? 2 : 1 });
  page.on("pageerror", (e) => console.error("页面出错：", e.message));
  if (LIT) await pinLight(page, { phase: LIT === "night" ? 1 : 0, weather: "clear" });
  await page.clock.install({ time: new Date("2026-11-17T10:29:00+08:00") });
  await page.clock.pauseAt(new Date("2026-11-17T10:30:00+08:00"));
  const q = [theme === "dark" ? "theme=dark" : "", litQuery].filter(Boolean).join("&");
  await page.goto(`${base}${q ? "?" + q : ""}`);
  await page.waitForFunction(() => !!window.__deliver);
  await page.evaluate(() => document.fonts.ready);
  await deliver(page, [{ type: "prefs", prefs: { ...PREFS, game: GAME, lighting: LIT ? "live" : "off" }, talkLevel: "normal" }, LEFT]);
  return page;
}

async function toReview(page) {
  if (opt("play")) {
    // 下着时拉开「本局」（记谱那一页）：五子棋摆到第 10 手，象棋、围棋摆前 20 手
    const moves = GAME === "gomoku" ? GOMOKU.slice(0, 10) : (GAME === "go" ? GREC : XREC).moves.slice(0, 20).map((m) => m.cell);
    await page.evaluate(([m, g]) => (window.__boardGamesSetup(m, { you: g === "xiangqi" ? "red" : "black", game: g }), window.__boardGamesHush()), [moves, GAME]);
    await page.clock.runFor(1500);
    await page.evaluate(() => !document.getElementById("ledger").classList.contains("open") && document.getElementById("ledger-toggle").click());
    await page.clock.runFor(1200);
    await page.waitForTimeout(600);
    await finishAnims(page);
    if (opt("half")) await page.evaluate(() => { for (const e of [document.querySelector("#ledger .chat-panel"), ...document.querySelectorAll("#text-backing > *")]) { e.style.transition = "none"; e.style.opacity = String(Math.min(0.5, Number(getComputedStyle(e).opacity))); } });
    return;
  }
  if (opt("retry")) {
    await page.evaluate((m) => (window.__boardGamesSetup(m, { you: "black" }), window.__boardGamesHush()), RETRY);
    await deliver(page, [{ type: "record-id", id: "20261128-210000-ab12" }]);
    await page.evaluate(() => window.__boardGamesEnd({ youResigned: true }));
    const until = async (fn, arg, n = 400) => {
      for (let k = 0; k < n; k++) {
        if (await page.evaluate(fn, arg)) return true;
        await page.clock.runFor(100);
        await page.waitForTimeout(20);
      }
      throw new Error("等不到：" + String(fn));
    };
    await until(() => !!window.__boardGames().review?.points);
    await page.evaluate(() => window.__boardGamesAt(7));
    await page.clock.runFor(1200);
    const settled = (n) => until(([n]) => { const r = window.__boardGames().review.retry?.[7]; return r && r.state !== "judging" && r.tries.length >= n; }, [n]);
    await page.evaluate((m) => window.__boardGamesRetry(7, m), at15("H7"));
    await settled(1);
    const best = await page.evaluate(() => window.__boardGames().review.best);
    await page.evaluate((m) => window.__boardGamesRetry(7, m), best);
    await settled(2);
    await page.clock.runFor(2000);
    // 展开的那一段（她的回话）露出来：整页滚到底
    await page.evaluate(() => { const p = document.getElementById("p-review"); p.scrollTop = p.scrollHeight; });
    await page.clock.runFor(300);
  } else if (GAME === "gomoku") {
    await page.evaluate((m) => (window.__boardGamesSetup(m, { you: "black" }), window.__boardGamesHush()), GOMOKU);
    for (const m of SAYS) await deliver(page, [m]);
    await page.evaluate(() => window.__boardGamesEnd({ youResigned: true }));
    for (let k = 0; k < 120 && !(await page.evaluate(() => document.getElementById("ledger").classList.contains("rv"))); k++) await page.clock.runFor(100);
    await page.clock.runFor(2100);
  } else {
    const rec = GAME === "go" ? GREC : XREC;
    const m = rec.meta;
    await deliver(page, [
      { type: "records", offset: 0, total: 1, rows: [{ id: rec.id, game: GAME, ...(GAME === "go" ? { size: 9 } : {}), you: m.you, result: m.result, turns: m.turns, startedAt: m.startedAt, mode: "play", level: "normal", herSaid: 0, youAsked: 0, reviewed: true }] },
      { type: "record", record: rec },
    ]);
    await page.click("#act1");
    await page.evaluate((k) => window.__boardGamesAt(k), GAME === "go" ? 39 : 15);
    for (let k = 0; k < 40; k++) await page.clock.runFor(100);
  }
  await page.waitForTimeout(900);
  await page.clock.runFor(1500);
  await finishAnims(page);
}

const shots = [];
for (const theme of THEMES)
  for (const size of SIZES)
    {
      const page = await open(theme, size);
      await toReview(page);
      await page.waitForTimeout(500);
      await finishAnims(page);
      if (typeof opt("focus") === "string") {
        await page.keyboard.press("Shift");
        await page.evaluate((sel) => document.querySelector(sel)?.focus(), opt("focus"));
        await page.waitForTimeout(100);
      }
      const name = `${GAME}${opt("retry") ? "-retry" : ""}${opt("play") ? "-play" : ""}-${theme}${LIT ? "-" + LIT : ""}-${size}`;
      const file = join(OUT, `${name}.png`);
      await page.screenshot({ path: file });
      shots.push(file);
      console.log(name, JSON.stringify(await page.evaluate(() => {
        const R = (e) => { if (!e) return null; const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)]; };
        return { board: R(document.getElementById("board")), stage: R(document.getElementById("stage")), ledger: R(document.getElementById("ledger-panel")), tab: R(document.getElementById("ledger-toggle")), chat: R(document.getElementById("chat")), fs: getComputedStyle(document.documentElement).fontSize, reach: window.__boardGames?.().reach };
      })));
      if (typeof opt("eval") === "string") console.log(JSON.stringify(await page.evaluate(readFileSync(opt("eval"), "utf8")), null, 1));
      // 放大的那一栏在藏字（--probe）之前截
      if (opt("zoom")) {
        const r = await page.evaluate(() => {
          const b = document.getElementById("ledger-panel").getBoundingClientRect();
          const x = Math.max(0, b.left - 60);
          return { x, y: b.top, width: innerWidth - x, height: Math.min(520, innerHeight - b.top) };
        });
        await page.screenshot({ path: join(OUT, `${name}-zoom.png`), clip: r });
      }
      if (opt("probe")) {
        // 量对比度用（backdrop_probe）：「本局」里每样字的框、字色、字号，再把字藏起来截一张只有底的
        const texts = await page.evaluate(() => {
          const out = [];
          const panel = document.getElementById("ledger-panel");
          const walk = document.createTreeWalker(panel, NodeFilter.SHOW_TEXT);
          for (let n; (n = walk.nextNode()); ) {
            if (!n.textContent.trim()) continue;
            const el = n.parentElement;
            const cs = getComputedStyle(el);
            if (cs.visibility === "hidden" || el.closest("[hidden]")) continue;
            const rg = document.createRange();
            rg.selectNodeContents(n);
            const r = rg.getBoundingClientRect();
            if (r.width < 2 || r.height < 2 || r.bottom > innerHeight || r.top < 0) continue;
            // 滚动区外（被记谱那一格裁掉）的不量
            const clip = el.closest(".tps.rec")?.getBoundingClientRect();
            if (clip && (r.bottom > clip.bottom - 20 || r.top < clip.top)) continue;
            out.push({ text: n.textContent.trim().slice(0, 16), sel: el.id || el.className, color: cs.color, px: parseFloat(cs.fontSize), weight: cs.fontWeight, prop: !!el.closest("[data-on-prop]"), box: [r.left, r.top, r.width, r.height].map((v) => Math.round(v)) });
          }
          return out;
        });
        writeFileSync(join(OUT, `${name}.texts.json`), JSON.stringify(texts, null, 1));
        await page.addStyleTag({ content: "#ledger-panel, #ledger-panel * { color: transparent !important; -webkit-text-fill-color: transparent !important; transition: none !important; text-shadow: none !important; -webkit-text-stroke: 0 !important; } #ledger-panel svg, #ledger-panel .dot, #ledger-panel ::before, #ledger-panel ::after { visibility: hidden !important; } #ledger-panel * { border-color: transparent !important; outline: none !important; text-decoration-color: transparent !important; }" });
        await page.waitForTimeout(100);
        await page.screenshot({ path: join(OUT, `${name}.bg.png`) });
      }
      if (opt("dump")) writeFileSync(join(OUT, `${name}.html`), await page.evaluate(() => document.getElementById("ledger").outerHTML));
      await page.close();
    }
await browser.close();
server.close();
console.log(shots.join("\n"));
