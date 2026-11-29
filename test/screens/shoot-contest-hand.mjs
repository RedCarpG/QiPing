// 争一手第二步「亲手下」（docs/board-games/gufeng-refs.md §4）的静帧：没翻案的那一手底下你的「那我下给你看」、亲手下进行中、
// 两种结局（还是她占着 / 算你有理），回到复盘以后那一行改标。五子棋、象棋各一行；浅、深各拼一张。
//   node test/screens/shoot-contest-hand.mjs [--out <目录>] [--theme light|dark|both] [--size 1200x820]
// 真页面（web/）下完一局（你认输）、进复盘、争那一手（深算的结果用 window.__boardGamesContest 直接给：没翻案）；亲手下她真的走，
// 你的那几手脚本挑（五子棋去堵她的活四，象棋挑一步能走的）；「算你有理」那一格用 window.__boardGamesHand 直接给结果（只看样子）。
// 要 Playwright（NODE_PATH）、Python + Pillow。截图不进 git，默认放系统临时目录。
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { existsSync, readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { lowerPriority } from "./nice.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const here = dirname(fileURLToPath(import.meta.url));
const web = join(here, "..", "..", "web");
const args = process.argv.slice(2);
const opt = (k) => {
  const i = args.indexOf(`--${k}`);
  return i < 0 ? null : args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : true;
};
const OUT = resolve(typeof opt("out") === "string" ? opt("out") : join(tmpdir(), "qiping-contest-hand"));
const THEMES = opt("theme") === "light" ? ["light"] : opt("theme") === "dark" ? ["dark"] : ["light", "dark"];
const [VW, VH] = (typeof opt("size") === "string" ? opt("size") : "1200x820").split("x").map(Number);
const PY = process.platform === "win32" ? "python" : "python3";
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
const base = `http://127.0.0.1:${server.address().port}/`;

const C15 = "ABCDEFGHIJKLMNO";
const at15 = (n) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
// 和 shoot-contest.mjs 同两盘：五子棋你执黑，第 7 手 C3 没挡她的活三（G10 H10 I10）；象棋你执红，第 15 步车九平八送车
const GOMOKU = ["H8", "G10", "H9", "H10", "L4", "I10", "C3", "J10"].map(at15);
const iccs = (t) => (t.charCodeAt(0) - 97 + Number(t[1]) * 9) | ((t.charCodeAt(2) - 97 + Number(t[3]) * 9) << 7);
const XIANGQI = "h2e2 h9g7 h0g2 i9h9 i0h0 b9c7 c3c4 g6g5 h0h6 g7f5 g2e1 f5g7 b0c2 b7b3 a0b0 b3b0".split(" ").map(iccs);
const GAMES = {
  gomoku: { moves: GOMOKU, setup: { you: "black" }, prefs: { game: "gomoku" }, turn: 7, punish: ["J10", "F10", "K10"].map(at15), best: 10 },
  xiangqi: { moves: XIANGQI, setup: { game: "xiangqi", side: "red" }, prefs: { game: "xiangqi", xqSide: "red", sides: { xiangqi: "first" } }, turn: 15, best: 0 },
};
const HELD = {
  gomoku: "我又往深里算了一遍：你这手放过了我的活三，我接着这几手就连上了，挡不住。",
  xiangqi: "我又往深里算了一遍：照你这么走，往下几步就丢一个车，不是我看错。",
};
const SAID = {
  lost: { gomoku: "你看，堵了这头还有那头。这一手是真亏。", xiangqi: "你看，车丢了就是丢了，追不回来。这一步是真亏。" },
  won: { gomoku: "……行，照你这么下也站得住。这一手算你的。", xiangqi: "……行，照你这么走也撑得住。这一步算你的。" },
};
const PREFS = { collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, talkLevel: "normal", afterTalk: true };
const LEFT = { type: "left", available: true, left: { round: 4, day: 71, dayMax: 100, low: false, ready: true, level: "normal" } };
const REC = "20261128-210000-ab12";

const finishAnims = (page) => page.evaluate(() => document.getAnimations().forEach((a) => (a.effect?.getTiming?.().iterations === Infinity ? null : a.finish?.())));

async function prepare(page, game, theme) {
  for (let k = 0; ; k++)
    try {
      return await prepareOnce(page, game, theme);
    } catch (e) {
      if (k >= 3) throw e;
      console.error(String(e.message), "，重来");
    }
}

/** 下完、进复盘、停到那一手、争（没翻案），等「那我下给你看」出来。 */
async function prepareOnce(page, game, theme) {
  const g = GAMES[game];
  await page.goto(`${base}?theme=${theme}`);
  await page.waitForFunction(() => !!window.__deliver);
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(([p, l]) => (window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), window.__deliver(l)), [{ ...PREFS, ...g.prefs }, LEFT]);
  await page.evaluate(([m, o]) => (window.__boardGamesSetup(m, o), window.__boardGamesHush()), [g.moves, g.setup]);
  await page.evaluate((id) => window.__deliver({ type: "record-id", id }), REC);
  await page.evaluate(() => window.__boardGamesEnd({ youResigned: true }));
  for (let k = 0; k < 80 && !(await page.evaluate(() => !!window.__boardGames().review)); k++) {
    await page.waitForTimeout(250);
    await page.evaluate(() => {
      const b = document.getElementById("rv-start");
      if (b && !b.hidden && b.offsetParent) b.click();
    });
  }
  await page.waitForFunction(() => window.__boardGames().review?.points, null, { timeout: 60000 });
  const pts = await page.evaluate(() => window.__boardGames().review.points);
  if (!pts.includes(`${g.turn}bad`)) throw new Error(`${game}：第 ${g.turn} 手不是大错的转折点（${pts}）`);
  await page.evaluate((k) => window.__boardGamesAt(k), g.turn);
  await page.waitForTimeout(800);
  await page.click(`#rv-points li:has(> button[title^="第 ${g.turn} "]) button.contest`);
  const line = g.punish ?? (await page.evaluate(() => window.__boardGames().review.lineNext)) ?? [];
  // best：「该走的」的局势（你那一方看；五子棋局势分的点、象棋分），亲手下到头和它比
  await page.evaluate(([t, line, s, best]) => window.__boardGamesContest(t, { overturned: false, line, plain: s, best }), [g.turn, line, HELD[game], g.best]);
  await page.waitForSelector("#rv-talk .e.act button");
  return g.turn;
}

/** 等她走完（轮到你，或者停了）。 */
const herDone = (page) =>
  page.waitForFunction(
    () => {
      const h = window.__boardGames().hand;
      return h && (h.done || !/她在想/.test(document.getElementById("status")?.textContent ?? ""));
    },
    null,
    { timeout: 30000 },
  );

/** 你走一手：五子棋堵她连得上的那一点（她有四就堵，没有就挨着她最后一手）；象棋挑一步能走的（先吃子）。 */
async function yourMove(page, game) {
  if (game === "gomoku")
    return page.evaluate(async () => {
      const { SIZE, BLACK, WHITE, fiveThrough } = await import("/gomoku-rules.js");
      const st = { moves: window.__boardGames().hand.moves };
      const cells = new Int8Array(SIZE * SIZE);
      st.moves.forEach((c, j) => (cells[c] = j % 2 === 0 ? BLACK : WHITE));
      const her = st.moves.length % 2 === 0 ? WHITE : BLACK;
      let pick = -1;
      for (let i = 0; i < cells.length && pick < 0; i++) {
        if (cells[i]) continue;
        cells[i] = her;
        if (fiveThrough(cells, i % SIZE, Math.floor(i / SIZE), her)) pick = i;
        cells[i] = 0;
      }
      if (pick < 0) {
        const last = st.moves.at(-1);
        pick = last + ([1, -1, SIZE, -SIZE, SIZE + 1, -SIZE - 1].find((d) => !cells[last + d]) ?? 2);
      }
      window.__boardGamesTry(pick);
    });
  return page.evaluate(async () => {
    const { Game } = await import("/xiangqi-rules.js");
    const st = window.__boardGames().xqBranch;
    const g = new Game({ fen: st.fen });
    const legal = g.legalMoves();
    const cap = legal.find((m) => g.pos.cells[m >> 7]);
    const m = cap ?? legal[0];
    window.__boardGamesXqTry(m & 127, m >> 7);
  });
}

lowerPriority();
const browser = await chromium.launch();
const shots = [];
for (const theme of THEMES)
  for (const game of Object.keys(GAMES)) {
    const shot = async (page, name) => {
      await page.mouse.move(2, VH - 2);
      await page.waitForTimeout(300);
      await finishAnims(page);
      const file = join(OUT, `hand-${theme}-${game}-${name}.png`);
      await page.screenshot({ path: file });
      const text = await page.evaluate(() => ({
        status: document.getElementById("status")?.textContent,
        seal: ((e) => (e.hidden ? null : { text: e.textContent, cls: e.className, r: e.getBoundingClientRect().toJSON(), op: getComputedStyle(e).opacity, z: getComputedStyle(e).zIndex }))(document.getElementById("seal")),
        talk: [...document.querySelectorAll("#rv-talk > *, #feed > *")].map((e) => e.textContent.trim()).filter(Boolean).slice(-4),
      }));
      console.log(theme, game, name, JSON.stringify(text));
      shots.push({ file, row: game, name });
    };
    const page = await browser.newPage({ viewport: { width: VW, height: VH }, deviceScaleFactor: 1 });
    page.on("pageerror", (e) => console.error(game, "页面出错：", e.message));
    // 1. 没翻案，她说完了：底下你的「那我下给你看」
    await prepare(page, game, theme);
    await shot(page, "1ask");
    // 2. 亲手下：她先走；象棋你再走一步、她再走（五子棋这一盘她走一手就成活四，停在轮到你）
    await page.click("#rv-talk .e.act button");
    await herDone(page);
    if (game === "xiangqi") {
      await yourMove(page, game);
      await page.waitForTimeout(300);
      await herDone(page);
    }
    await page.waitForTimeout(400);
    await shot(page, "2play");
    // 3. 接着下到停（还是她占着）：五子棋她连上了；象棋走满 10 步，真的深算比局势。她那一句用假的插件回
    for (let k = 0; k < 8 && !(await page.evaluate(() => window.__boardGames().hand?.done)); k++) {
      await yourMove(page, game);
      await page.waitForTimeout(300);
      await herDone(page);
    }
    await page.waitForFunction(() => /won|lost/.test(window.__boardGames().hand?.state ?? ""), null, { timeout: 30000 });
    await page.evaluate(([id, turn, s]) => window.__deliver({ type: "review-her", contest: true, hand: true, id, turn, done: true, text: s }), [REC, GAMES[game].turn, SAID.lost[game]]);
    await page.waitForTimeout(600);
    await shot(page, "3lost");
    // 4. 算你有理：重来一盘，她走一手就给结果（只看样子）
    await prepare(page, game, theme);
    await page.click("#rv-talk .e.act button");
    await herDone(page);
    if (game === "xiangqi") {
      await yourMove(page, game);
      await herDone(page);
    }
    await page.evaluate(([s, gap]) => window.__boardGamesHand({ ok: true, gap, reason: "close", plain: s }), [SAID.won[game], game === "xiangqi" ? 30 : 6]);
    await page.waitForTimeout(600);
    await shot(page, "4won");
    // 5. 回到复盘：那一行改标「翻案」，底下你下了几手、她认
    await page.click("#act3");
    await page.waitForTimeout(800);
    await page.evaluate(() => (document.getElementById("p-review").scrollTop = 0));
    await shot(page, "5back");
    await page.close();
  }
await browser.close();
server.close();

for (const theme of THEMES) {
  const spec = join(OUT, `hand-${theme}.json`);
  writeFileSync(
    spec,
    JSON.stringify({
      shots: shots.filter((s) => s.file.includes(`hand-${theme}-`)),
      out: join(OUT, `contest-hand-${theme}.png`),
      names: { gomoku: "五子棋（第 7 手没挡活三，最多 8 手）", xiangqi: "象棋（第 15 步车九平八送车，最多 10 步）" },
      cols: { "1ask": "没翻案，她说完：「那我下给你看」", "2play": "亲手下：她全力，还剩几手", "3lost": "到头：还是她占着", "4won": "到头：算你有理（朱印「有理」）", "5back": "回到复盘：改标「翻案」" },
    }),
  );
  const py = `
import json,sys
from PIL import Image, ImageDraw, ImageFont
d=json.load(open(sys.argv[1],encoding='utf-8'))
rows={}
for s in d['shots']: rows.setdefault(s['row'],[]).append(s)
sc=0.5
ims=[[Image.open(s['file']).convert('RGB') for s in r] for r in rows.values()]
ims=[[im.resize((int(im.width*sc),int(im.height*sc)), Image.LANCZOS) for im in r] for r in ims]
w,h=ims[0][0].size
pad=14; lab=40; top=36
try: f=ImageFont.truetype('msyh.ttc',24); fs=ImageFont.truetype('msyh.ttc',20)
except Exception: f=fs=ImageFont.load_default()
n=max(len(r) for r in ims)
W=pad+n*(w+pad); H=top+len(ims)*(h+lab+pad)
out=Image.new('RGB',(W,H),(245,242,235)); dr=ImageDraw.Draw(out)
for j,s in enumerate(list(rows.values())[0]): dr.text((pad+j*(w+pad),8),d['cols'][s['name']],fill=(60,50,40),font=fs)
for i,(st,r) in enumerate(rows.items()):
  y=top+i*(h+lab+pad)
  dr.text((pad,y+6),d['names'][st],fill=(140,40,30),font=f)
  for j,im in enumerate(ims[i]): out.paste(im,(pad+j*(w+pad),y+lab))
out.save(d['out']); print(d['out'])
`;
  const r = spawnSync(PY, ["-c", py, spec], { encoding: "utf8" });
  process.stdout.write(r.stdout || "");
  process.stderr.write(r.stderr || "");
}
