// 这几处给人挑方向的静帧：真页面停在关键时刻，叠一层临时的 DOM 截下来（不是产品代码）。
//   node test/screens/shoot-a2-stills.mjs --out <目录> [--only end-win,check-you] [--fine]
//   第 1 条（终局收尾）：end-win（五子棋你连五，浅色白天）、end-lose（象棋你认输，浅色白天）、end-win-dark（象棋她认输，深色夜里）；
//     大字和印都播完（走 9 秒）以后截。每幕四张：now 现在 · a 题跋小笺（侧边栏顶上一张笺）· b 落款（印下面竖着一行小字）· c 一句写死的台词。
//   第 2 条（将军没有字）：check-you（你车 a2e2 将她，浅色白天）、check-her（你执黑，她车 a2e2 将你，深色夜里）；
//     车落下、力到将身上那一下截（你将她 700 毫秒，她将你 1000 毫秒）。每幕四张：now 现在 · a「将」字朱印 · b 上沿「将！」· c 她说一句。
//   每幕再拼一张 2 × 2 的 <幕>-sheet.png（缩到 0.6）。默认本机显卡、1 倍像素、?litq=low、降优先级（launch.mjs）。要 Playwright（NODE_PATH）、Python + Pillow。
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { existsSync, readFileSync, mkdirSync } from "node:fs";
import { dirname, extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { launchBrowser } from "./launch.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const here = dirname(fileURLToPath(import.meta.url));
const web = resolve(join(here, "..", "..", "web"));
const args = process.argv.slice(2);
const opt = (k) => {
  const i = args.indexOf(`--${k}`);
  return i < 0 ? null : args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : true;
};
const OUT = resolve(typeof opt("out") === "string" ? opt("out") : join(tmpdir(), "qiping-a2-stills"));
const ONLY = typeof opt("only") === "string" ? opt("only").split(",") : null;
const FINE = !!opt("fine");
// --wait <毫秒>：改截的时刻（找峰值用）；--variants now,a：只出这几张
const WAIT = typeof opt("wait") === "string" ? Number(opt("wait")) : null;
// --big <智莽行 ttf>：第 2 条你选的「丙 + 屏幕中间一个大『将』」：出 zhu（朱色）、mo（墨色）两张（字体子集里没有「将」，截图时临时用整套字）
const BIG = typeof opt("big") === "string" ? resolve(opt("big")) : null;
const VARIANTS = typeof opt("variants") === "string" ? opt("variants").split(",") : BIG ? ["now", "zhu", "mo"] : ["now", "a", "b", "c"];
mkdirSync(OUT, { recursive: true });
const BIG_B64 = BIG ? readFileSync(BIG).toString("base64") : "";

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
const mv = (t) => (t.charCodeAt(0) - 97 + Number(t[1]) * 9) | ((t.charCodeAt(2) - 97 + Number(t[3]) * 9) << 7);
const sq = (t) => t.charCodeAt(0) - 97 + Number(t[1]) * 9;
const PREFS = { collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, talkLevel: "normal" };
const LEFT = { type: "left", available: true, left: { round: 4, day: 71, dayMax: 100, low: false, ready: true, level: "normal" } };
const her = (id, text, turn, kind = "moment", via = "model") => ({ type: "her", id, kind, text, via, done: true, turn });
// 车将军（shoot-e5 / shoot-l4 的 che）：从开局走到「下一步车就将」，最后一步 a2e2
const CHE = "d0e1 a6a5 e3e4 e6e5 e4e5 i6i5 e5d5 a5a4 b2b1 i5i4 a0a2 a9a8".split(" ").map(mv);
const FIVE = ["H8", "A1", "H9", "A3", "H10", "A5", "H11", "A7"].map(at15);
const XQ4 = "h2e2 h9g7 h0g2 i9h9".split(" ").map(mv);

const LOOK = { light: { time: "2026-11-22T12:00:00", theme: "light" }, dark: { time: "2026-11-22T21:00:00", theme: "dark" } };
const SCENES = {
  "end-win": {
    look: "light",
    game: "gomoku",
    setup: (p) => p.evaluate((m) => window.__boardGamesSetup(m, { you: "black" }), FIVE),
    act: (p) => p.evaluate((c) => (window.__boardGamesTry(c), window.__boardGamesHush()), at15("H12")),
    wait: 9000,
    kind: "end",
    card: { key: "第 9 手 · 连五", facts: "9 手 · 4 分钟 · 默契 +3", links: "复盘 · 收进棋谱本" },
    colophon: "十一月廿二午时 · 执黑九手胜",
    line: "……这盘算你的。下一盘我先手。",
  },
  "end-lose": {
    look: "light",
    game: "xiangqi",
    setup: (p) => p.evaluate((m) => (window.__boardGamesSetup(m, { game: "xiangqi" }), window.__boardGamesHush()), XQ4),
    act: (p) => p.evaluate(() => window.__boardGamesEnd({ youResigned: true })),
    wait: 9000,
    kind: "end",
    card: { key: "认输 · 第 5 步", facts: "4 步 · 2 分钟 · 默契 +1", links: "复盘 · 再来一盘" },
    colophon: "十一月廿二午时 · 执红五步认负",
    line: "承让。你那步炮出得太急了。",
  },
  "end-win-dark": {
    look: "dark",
    game: "xiangqi",
    setup: (p) => p.evaluate((m) => (window.__boardGamesSetup(m, { game: "xiangqi" }), window.__boardGamesHush()), XQ4),
    act: (p) => p.evaluate(() => window.__boardGamesEnd({ herResigned: true })),
    wait: 9000,
    kind: "end",
    card: { key: "她认输 · 第 5 步", facts: "4 步 · 2 分钟 · 默契 +3", links: "复盘 · 收进棋谱本" },
    colophon: "十一月廿二戌时 · 执红五步胜",
    line: "……不下了。今天算你厉害。",
  },
  "check-you": {
    look: "light",
    game: "xiangqi",
    setup: (p) => p.evaluate((m) => (window.__boardGamesSetup(m, { game: "xiangqi" }), window.__boardGamesHush()), CHE),
    act: (p) => p.evaluate(([a, b]) => (window.__boardGamesXqTry(a, b), window.__boardGamesHush()), [sq("a2"), sq("e2")]),
    wait: 700,
    kind: "check",
    king: sq("e9"),
    line: her("k1", "……将得好。", 13),
  },
  "check-her": {
    look: "dark",
    game: "xiangqi",
    // 摆完轮到谁谁就是你：摆 11 步（轮到黑，你执黑），你走 a9a8，她（红）车 a2e2 将你
    setup: async (p) => {
      await p.evaluate((m) => (window.__boardGamesSetup(m, { game: "xiangqi", side: "black" }), window.__boardGamesHush()), CHE.slice(0, 11));
      await p.evaluate(([a, b]) => (window.__boardGamesXqTry(a, b), window.__boardGamesHush()), [sq("a9"), sq("a8")]);
    },
    // 不能再 hush：她「等动画播完再落」挂在 thinking 上，hush 会把它取消
    act: (p) => p.evaluate((m) => window.__boardGamesHer(m, null, { think: 0, hush: true }), mv("a2e2")),
    wait: 1000, // 她要先等你那一步的动画、再算、再落：力到将上比你将她晚约 0.3 秒
    kind: "check",
    king: sq("e9"),
    line: her("k2", "将。看你怎么走。", 13),
  },
};

/** 叠上去的那一层（在页面里跑）。 */
function overlay({ variant, s, kingAt }) {
  const $ = (id) => document.getElementById(id);
  const stage = $("stage");
  if (s.kind === "end") {
    if (variant === "a") {
      // 甲 题跋小笺：侧边栏「对局」页顶上一张纸笺：书法一行（关键一手）+ 一行小字 + 两个链接
      const box = document.createElement("div");
      box.style.cssText =
        "margin:0.6rem 0 0.4rem;padding:1rem 1.2rem 0.9rem;background:var(--panel);border:1px solid var(--edge);border-radius:0.4rem;position:relative;box-shadow:0 0.2rem 0.8rem rgb(0 0 0 / 0.06)";
      box.innerHTML = `<div style="font:2.2rem/1.35 var(--font-brush);color:var(--text)">${s.card.key}</div>
        <div style="margin-top:0.35rem;font:1.15rem/1.6 var(--font-song);color:var(--muted);letter-spacing:0.06em">${s.card.facts}</div>
        <div style="margin-top:0.45rem;font:1.15rem/1.6 var(--font-song);letter-spacing:0.06em"><span style="text-decoration:underline dotted;text-underline-offset:0.3rem">${s.card.links.split(" · ")[0]}</span> · <span style="text-decoration:underline dotted;text-underline-offset:0.3rem">${s.card.links.split(" · ")[1]}</span></div>`;
      const sub = document.querySelector("#p-game .sub2");
      sub.after(box);
    }
    if (variant === "b") {
      // 乙 落款：印的正下方竖着一行小楷（日子、时辰、执什么、几手），像在这幅画上题款
      const seal = $("seal");
      const sr = seal.getBoundingClientRect();
      const st = stage.getBoundingClientRect();
      const d = document.createElement("div");
      d.textContent = s.colophon;
      d.style.cssText = `position:absolute;writing-mode:vertical-rl;top:${sr.bottom - st.top + 8}px;left:${sr.left - st.left + sr.width / 2 - 9}px;font:1.2rem/1.3 var(--font-brush);letter-spacing:0.06em;color:var(--text);opacity:0.8;pointer-events:none;z-index:4`;
      stage.append(d);
    }
    if (variant === "c") window.__deliver({ type: "her", id: "c1", kind: "ending", text: s.line, via: "line", done: true, turn: 9 });
  } else {
    if (variant === "a") {
      // 甲「将」字朱印：被将的将 / 帅右上角，和终局的印一个样子（白文朱印、书法字），小一号、斜一点
      const b = $("board").getBoundingClientRect();
      const st = stage.getBoundingClientRect();
      const [x, y] = kingAt;
      const d = document.createElement("div");
      d.textContent = "将";
      d.style.cssText = `position:absolute;left:${b.left - st.left + x + 22}px;top:${b.top - st.top + y - 18}px;padding:0.35rem 0.4rem 0.25rem;border-radius:0.3rem;background:var(--vermilion);color:var(--seal-ink);font:400 2.6rem/1 var(--font-brush);rotate:-8deg;opacity:0.93;box-shadow:0 0 0 1.5px var(--vermilion);pointer-events:none;z-index:4;filter:url(#a2rough)`;
      // 印边不齐：一点点噪声位移（像石章压在纸上）
      document.body.insertAdjacentHTML(
        "beforeend",
        `<svg width="0" height="0" style="position:absolute"><filter id="a2rough"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="7"/><feDisplacementMap in="SourceGraphic" scale="3"/></filter></svg>`,
      );
      stage.append(d);
    }
    if (variant === "b") {
      // 乙 上沿说出来：第一格那一步写「将！」，朱色
      // 第一格「第 N 步 · …」后半句换成书法的「将！」（朱色、大一号）
      const st = $("status");
      const head = st.textContent.split(" · ")[0];
      st.innerHTML = `${head} · <span style="font:400 1.9rem/1 var(--font-brush);color:var(--vermilion);letter-spacing:0.1em;vertical-align:-0.15rem">将！</span>`;
    }
    if (variant === "c") window.__deliver(s.line);
    if (variant === "zhu" || variant === "mo") {
      // 丙 她说一句 + 棋盘正中一个大「将」：终局大字同一个画法（glyph：智莽行 + 飞白 + 一圈纸色的底），小一号（棋盘宽的 0.34），斜一点
      window.__deliver(s.line);
      return import("/feel-end.js").then(({ glyph }) => {
        const b = $("board").getBoundingClientRect();
        const st = stage.getBoundingClientRect();
        const css = getComputedStyle(document.documentElement);
        const color = variant === "zhu" ? css.getPropertyValue("--vermilion").trim() : css.getPropertyValue("--text").trim();
        const halo = css.getPropertyValue("--win-under").trim() || "rgba(250,244,230,0.8)";
        const G = glyph("将", b.width * 0.34, color, { seed: 5, dry: 0.5, angle: 0.4, halo });
        const cv = document.createElement("canvas");
        cv.width = G.cv.width;
        cv.height = G.cv.height;
        cv.getContext("2d").drawImage(G.cv, 0, 0);
        cv.style.cssText = `position:absolute;width:${G.w}px;height:${G.h}px;left:${b.left - st.left + b.width / 2 - G.w / 2}px;top:${b.top - st.top + b.height / 2 - G.h / 2}px;opacity:${variant === "zhu" ? 0.9 : 0.82};rotate:-4deg;pointer-events:none;z-index:4`;
        stage.append(cv);
      });
    }
  }
}

const { browser, gpu, renderer } = await launchBrowser(chromium, { lit: true });
console.error("renderer", gpu ? renderer : "(软件渲染)");
for (const [name, s] of Object.entries(SCENES)) {
  if (ONLY && !ONLY.includes(name)) continue;
  const look = LOOK[s.look];
  const files = [];
  const zooms = [];
  for (const variant of VARIANTS) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 780 }, deviceScaleFactor: 1 });
    page.on("pageerror", (e) => console.error(name, variant, e.message));
    await page.clock.install({ time: new Date(look.time) });
    await page.clock.pauseAt(new Date(new Date(look.time).getTime() + 1000));
    const q = [FINE ? "" : "litq=low", look.theme === "dark" ? "theme=dark" : ""].filter(Boolean).join("&");
    await page.goto(`${base}?${q}`);
    await page.waitForFunction(() => !!window.__deliver);
    await page.evaluate(([p, l]) => (window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), window.__deliver(l)), [{ ...PREFS, game: s.game }, LEFT]);
    await page.evaluate(() => document.fonts.ready);
    await page.clock.runFor(100);
    await page.mouse.move(2, 770);
    await s.setup(page);
    await page.clock.runFor(1200);
    await page.evaluate(() => (window.__boardGamesHush(), window.__boardGamesFeel.finish()));
    await page.clock.runFor(300);
    await s.act(page);
    await page.clock.runFor(WAIT ?? s.wait);
    const kingAt = s.king !== undefined ? await page.evaluate((k) => window.__boardGamesPointOf(k), s.king) : null;
    if (BIG && (variant === "zhu" || variant === "mo")) {
      await page.addStyleTag({ content: `@font-face{font-family:"BG Big";src:url(data:font/ttf;base64,${BIG_B64}) format("truetype");unicode-range:U+5C06;font-display:block}` });
      await page.evaluate(() => document.fonts.load('100px "BG Big"', "将"));
    }
    if (variant !== "now") await page.evaluate(overlay, { variant, s: { ...s, setup: null, act: null }, kingAt });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(250);
    const f = join(OUT, `${name}-${variant}.png`);
    await page.screenshot({ path: f });
    files.push(f);
    if (kingAt) {
      // 将那一块放大看（420 × 300，将在上面三分之一）
      const b = await (await page.$("#board")).boundingBox();
      const z = join(OUT, `${name}-${variant}-zoom.png`);
      await page.screenshot({ path: z, clip: { x: b.x + kingAt[0] - 210, y: Math.max(0, b.y + kingAt[1] - (kingAt[1] > b.height / 2 ? 220 : 100)), width: 420, height: 300 } });
      zooms.push(z);
    }
    console.log(f);
    await page.close();
  }
  for (const [sheet, list, k] of [[join(OUT, `${name}${BIG ? "-big" : ""}-sheet.png`), files, 0.6], ...(zooms.length && !BIG ? [[join(OUT, `${name}-zoom.png`), zooms, 1.0]] : [])]) {
    const labels = BIG ? ["现在", "丙 + 大「将」· 朱", "丙 + 大「将」· 墨"] : s.kind === "end" ? ["现在", "甲 题跋小笺", "乙 落款", "丙 一句台词"] : ["现在", "甲「将」字朱印", "乙 上沿「将！」", "丙 她说一句"];
    const py = spawnSync(
      process.platform === "win32" ? "python" : "python3",
      [
        "-c",
        `
import sys,json
from PIL import Image, ImageDraw, ImageFont
fs=json.loads(sys.argv[2]); ls=json.loads(sys.argv[3])
ims=[Image.open(f).convert("RGB") for f in fs]
k=float(sys.argv[4]); w,h=int(ims[0].width*k),int(ims[0].height*k); top=34
try: font=ImageFont.truetype("msyh.ttc",20)
except Exception: font=ImageFont.load_default()
s=Image.new("RGB",(w*2+8,(h+top)*2+8),(60,56,52)); d=ImageDraw.Draw(s)
for i,(im,l) in enumerate(zip(ims,ls)):
  X=(i%2)*(w+8); Y=(i//2)*(h+top+8); s.paste(im.resize((w,h),Image.LANCZOS),(X,Y+top)); d.text((X+10,Y+6),l,fill=(245,236,220),font=font)
s.save(sys.argv[1])`,
        sheet,
        JSON.stringify(list),
        JSON.stringify(labels),
        String(k),
      ],
      { encoding: "utf8" },
    );
    if (py.status !== 0) console.error(py.stderr);
    console.log(sheet);
  }
}
await browser.close();
server.close();
