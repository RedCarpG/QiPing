// 再想一手（docs/board-games/gufeng-refs.md §9.1 第一步）的静帧：复盘停到你的大错那一手，棋盘退回你下之前让你再找一次；
// 试错一手（她说不是）、找对了（她点头、那一行一方石青「想到了」）、两次都没找对（摆该下的，「争一手」照旧在旁边）。
// 五子棋、象棋各一行，每行四格；浅、深各拼一张。
//   node test/screens/shoot-retry.mjs [--out <目录>] [--theme light|dark|both] [--size 1200x820]
// 真页面（web/）下完一局（你认输）、进复盘；试的那几手用 window.__boardGamesRetry 直接下（判定是真算的）。
// 不对的那几手：五子棋手挑的；象棋挑走之前那个局面分析候选以外的着。要 Playwright（NODE_PATH）、Python + Pillow。截图不进 git，默认放系统临时目录。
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
const OUT = resolve(typeof opt("out") === "string" ? opt("out") : join(tmpdir(), "qiping-retry"));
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
// 五子棋：你执黑。第 7 手 C3 没去挡她的活三（G10 H10 I10），往下她 J10 活四、连五
const GOMOKU = ["H8", "G10", "H9", "H10", "L4", "I10", "C3", "J10"].map(at15);
const iccs = (t) => (t.charCodeAt(0) - 97 + Number(t[1]) * 9) | ((t.charCodeAt(2) - 97 + Number(t[3]) * 9) << 7);
// 象棋：和 shoot-xq-review.mjs 同一盘的前 16 步，你执红，第 15 步车九平八送车
const XIANGQI = "h2e2 h9g7 h0g2 i9h9 i0h0 b9c7 c3c4 g6g5 h0h6 g7f5 g2e1 f5g7 b0c2 b7b3 a0b0 b3b0".split(" ").map(iccs);
const GAMES = {
  // 该挡活三：F10 / J10；不对的两手 H7、E4
  gomoku: { moves: GOMOKU, setup: { you: "black" }, prefs: { game: "gomoku" }, turn: 7, wrong: ["H7", "E4"].map(at15) },
  xiangqi: { moves: XIANGQI, setup: { game: "xiangqi", side: "red" }, prefs: { game: "xiangqi", xqSide: "red", sides: { xiangqi: "first" } }, turn: 15 },
};
const PREFS = { collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, talkLevel: "normal", afterTalk: true };
const LEFT = { type: "left", available: true, left: { round: 4, day: 71, dayMax: 100, low: false, ready: true, level: "normal" } };
const REC = "20261128-210000-ab12";

const finishAnims = (page) => page.evaluate(() => document.getAnimations().forEach((a) => (a.effect?.getTiming?.().iterations === Infinity ? null : a.finish?.())));

/** 下完一局（你认输）、进复盘，停到要争的那一手。对局里的分析按真时间算、机器忙时算得浅：象棋第 15 步有时被标成「弃子」不是大错，重来。 */
async function prepare(page, game, theme) {
  for (let k = 0; ; k++)
    try {
      return await prepareOnce(page, game, theme);
    } catch (e) {
      if (k >= 3) throw e;
      console.error(String(e.message), "，重来");
    }
}

/** 一次：停到 GAMES 里写的那一手（得是你的大错，不然抛错）。 */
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
  const turn = g.turn;
  if (!pts.includes(`${turn}bad`)) throw new Error(`${game}：第 ${turn} 手不是大错的转折点（${pts}）`);
  await page.evaluate((k) => window.__boardGamesAt(k), turn);
  await page.waitForTimeout(1200);
  return turn;
}

lowerPriority();
const browser = await chromium.launch();
const shots = [];
const snap = (page) => page.evaluate(() => window.__boardGames().review);
for (const theme of THEMES)
  for (const game of Object.keys(GAMES)) {
    const shot = async (page, name) => {
      await page.mouse.move(2, VH - 2);
      await page.waitForTimeout(300);
      await finishAnims(page);
      await page.evaluate(() => (document.getElementById("p-review").scrollTop = 0));
      const file = join(OUT, `retry-${theme}-${game}-${name}.png`);
      await page.screenshot({ path: file });
      const text = await page.evaluate(() => ({
        points: [...document.querySelectorAll("#rv-points li")].map((e) => e.textContent.trim()),
        talk: [...document.querySelectorAll("#rv-talk > *")].map((e) => e.textContent.trim()).filter(Boolean),
        line: document.getElementById("rv-line").hidden ? null : document.getElementById("rv-line").textContent,
      }));
      console.log(theme, game, name, JSON.stringify(text), JSON.stringify((await snap(page)).retry));
      shots.push({ file, row: `${game}`, name });
    };
    const settled = (page, turn, n) =>
      page.waitForFunction(([t, n]) => { const r = window.__boardGames().review.retry?.[t]; return r && r.state !== "judging" && r.tries.length >= n; }, [turn, n], { timeout: 30000 });
    const page = await browser.newPage({ viewport: { width: VW, height: VH }, deviceScaleFactor: 1 });
    page.on("pageerror", (e) => console.error(game, "页面出错：", e.message));
    let turn = await prepare(page, game, theme);
    // 不对的两手：象棋挑分析候选以外、动得了的着
    let wrong = GAMES[game].wrong;
    if (!wrong) {
      const rv = await snap(page);
      wrong = await page.evaluate(async ([moves, k, cands]) => {
        const m = await import("/xiangqi-review.js");
        const { START_FEN } = await import("/xiangqi-rules.js");
        const pos = m.positionAt(START_FEN, moves, k - 1);
        return pos.legalMoves().filter((x) => !cands.includes(x) && x !== moves[k - 1]).slice(0, 2);
      }, [GAMES[game].moves, turn, rv.cands ?? []]);
    }
    // 1：停到那一手，先让你再想（象棋选起一个子，看能走的点）
    if (game === "xiangqi") await page.evaluate((s) => window.__boardGamesRetryPick(s), wrong[0] & 127);
    await page.waitForTimeout(300);
    await shot(page, "1ask");
    await page.evaluate(([t, m]) => window.__boardGamesRetry(t, m), [turn, wrong[0]]);
    await settled(page, turn, 1);
    await shot(page, "2wrong");
    const best = (await snap(page)).best;
    await page.evaluate(([t, m]) => window.__boardGamesRetry(t, m), [turn, best]);
    await settled(page, turn, 2);
    await shot(page, "3found");
    // 两次都没找对：重新下一盘
    turn = await prepare(page, game, theme);
    await page.evaluate(([t, m]) => window.__boardGamesRetry(t, m), [turn, wrong[0]]);
    await settled(page, turn, 1);
    await page.evaluate(([t, m]) => window.__boardGamesRetry(t, m), [turn, wrong[1]]);
    await settled(page, turn, 2);
    await page.waitForTimeout(400);
    await shot(page, "4missed");
    await page.close();
  }
await browser.close();
server.close();
for (const theme of THEMES) {
  const spec = join(OUT, `retry-${theme}.json`);
  writeFileSync(
    spec,
    JSON.stringify({
      shots: shots.filter((s) => s.file.includes(`retry-${theme}-`)),
      out: join(OUT, `retry-${theme}.png`),
      names: { gomoku: "五子棋（第 7 手没挡活三）", xiangqi: "象棋（第 15 步车九平八送车）" },
      cols: { "1ask": "停到大错那一手：退回下之前，你再想", "2wrong": "试了一手不对：她说不是", "3found": "找对了：她点头、印「想到了」", "4missed": "两次都不对：摆该下的，争一手照旧" },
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
