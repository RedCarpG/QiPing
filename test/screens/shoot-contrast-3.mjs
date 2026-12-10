// 对比度低于 3:1 的几处（DESIGN.md「已知要改的」）：启蒙没学的课印、游历走不到的格、盘边「悔棋（3）」的次数、
// 深色「再来一局」的朱字，顺带量复盘「分析中」、菜单「设置」那一行笔刷上的小字；brush-* 是菜单整列的笔刷（看质感）。
// 每处截一张裁到那一块的图、一张整窗，并量对比度：字色（算上自己和上层的透明度）叠在背后真画出来的像素上
// （把那段字藏起来再截一次，取字框里像素的中位数），和同一处的「能用的」对照（层级要还分得出来）。
//   node test/screens/shoot-contrast-3.mjs <输出目录> [--web <改前的 web 目录>] [--only 名字] [--css <试的样式文件>]
// 仓库根目录跑，要 Playwright；场景照 layout-scenes.mjs（光影关，动画 finish()，假时钟定在同一天）。
// 输出：<目录>/<处>-<尺寸>-<浅深>-crop.png、-full.png，和 ratios.json。图不进 git。
// 每段字记三个数：ratio（字色叠在字框里背景的中位数上）、seen（笔画实处，参考）、lc（照 layout-check：字框外一圈的背景，和画出来的像素取大）。
import { createRequire } from "node:module";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { serveWeb } from "./serve.mjs";
import config from "./layout-scenes.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const argv = process.argv.slice(2);
const opt = (k) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : null);
const out = resolve(argv.find((a, i) => !a.startsWith("--") && !argv[i - 1]?.startsWith("--")) ?? "contrast-3");
const only = opt("--only");
mkdirSync(out, { recursive: true });

const FAKE = `
  const q = new URLSearchParams(location.search);
  if (q.get("theme") === "dark") document.documentElement.dataset.theme = "dark";
  window.__sent = [];
  window.cirra = { send: (m) => window.__sent.push(m), onMessage: (fn) => { window.__deliver = fn; }, drag() {}, close() {}, onPause() {}, onResume() {} };
`;
const { server, base } = await serveWeb(FAKE, opt("--web") ? { web: resolve(opt("--web")) } : {});

const CUR = '#menu .menu-items button:is([aria-current="page"], :focus-visible) > :is(span, small)';
const ALL3 = [[1200, 780], [900, 640], [844, 390]];
const TWO = [[1200, 780], [844, 390]];
// 每一处：用哪个场景、量哪段字（sel）、拿哪段「能用的」字对照（ref，没有写 null）、裁哪一块（clip 选择器）
const SPOTS = [
  { name: "primer-seal", scene: "primer", sel: ".pr-seal:not(.done):not(.learning):not(.skipped)", ref: ".pr-seal.learning", clip: ".pr-seals" },
  { name: "journey-far", scene: "journey-open", sel: "span.jr-node .jr-seal, span.jr-node .jr-cap", ref: "button.jr-node.open .jr-seal, button.jr-node.open .jr-cap", clip: ".jr-map" },
  { name: "undo-count", scene: "talk-playing", sel: "#slips .cnt", ref: "#act2", clip: "#slips" },
  { name: "again", scene: "ended-review", sel: "#slips #act3.red", ref: "#slips #act1", clip: "#slips" },
  { name: "analyzing", scene: "go-review-busy", sel: "#rv-note.busy .think", ref: null, clip: "#rv-note" },
  // 菜单里当前页那一行（朱笔刷铺着）：「设置」页开着时那一行、键盘打开菜单时「新局」那一行，字和小字都量
  { name: "menu-current", scene: "settings", sel: CUR, ref: null, clip: '#menu [data-go="settings"]', sizes: ALL3 },
  { name: "menu-new", scene: "menu-key", sel: CUR, ref: null, clip: '#menu [data-go="new"]', sizes: ALL3 },
  // 菜单的笔刷：整列看当前页那一行、键盘挑的那一行、鼠标停着的那一行（淡的那种），再放大三倍看一笔
  { name: "brush-current", scene: "settings", sel: CUR, ref: null, clip: "#menu .menu-items", sizes: TWO },
  { name: "brush-key", scene: "menu-key", sel: CUR, ref: null, clip: "#menu .menu-items", sizes: TWO },
  { name: "brush-hover", scene: "menu", hover: '#menu [data-go="old"]', sel: '#menu [data-go="old"] > span', ref: null, clip: "#menu .menu-items", sizes: TWO },
  { name: "brush-zoom", scene: "settings", sel: CUR, ref: null, clip: '#menu [data-go="settings"]', sizes: [[1200, 780]], scale: 3 },
  // 收笔那一头放大三倍，四张笔刷各一张（键盘挑到用第 0–3 张的那几行；列表里有藏着的项，第几行按 li 算）
  ...["old", "new", "ai", "settings"].map((go, i) => ({ name: `brush-tail${i}`, scene: "menu-key", focus: `#menu [data-go="${go}"]`, sel: CUR, ref: null, clip: `#menu [data-go="${go}"]`, tail: true, sizes: [[1200, 780]], scale: 3 })),
  { name: "menu-settings", scene: "menu-focus", sel: '#menu [data-go="settings"] small', ref: '#menu [data-go="old"] small', clip: '#menu [data-go="settings"]' },
];
const SIZES = [[1200, 780], [844, 390]];
const THEMES = ["light", "dark"];

// layout-check 的页面句柄（p）照 Playwright 页面接一层，场景步骤原样用
const handle = (page, theme, size) => ({
  theme,
  size,
  base,
  eval: (fn, arg) => (typeof fn === "string" ? page.evaluate(fn) : page.evaluate(fn, arg)),
  click: (sel) => page.click(sel),
  key: (k) => page.keyboard.press(k),
  mouse: (x, y) => page.mouse.move(x, y),
  sleep: (ms) => page.waitForTimeout(ms),
  goto: (url) => page.goto(new URL(url, base).href),
  waitFor: (x, ms = 10_000) => page.waitForFunction(x, undefined, { timeout: ms, polling: 100 }),
});
const SCENES = {
  ...config.scenes,
  // 复盘刚打开、引擎还在分析（页底「分析中」）
  "go-review-busy": {
    steps: async (p) => {
      await config.scenes["go-review-herline"].steps({ ...p, sleep: async () => {} });
      await p.eval(() => document.getElementById("rv-note")?.classList.add("busy"));
    },
  },
  // 游历舆图：这一局里开局那格还没下，图上没有「能去」的格；把最下一层走不到的一格换成「能去」的样子（同 ui.js 的 button.jr-node.open），当对照
  "journey-open": {
    steps: async (p) => {
      await config.scenes["journey-map"].steps(p);
      await p.eval(() => {
        const far = [...document.querySelectorAll("span.jr-node")].sort((a, b) => parseFloat(b.style.top) - parseFloat(a.style.top))[0];
        const b = document.createElement("button");
        b.className = "jr-node open";
        b.style.cssText = far.style.cssText;
        b.append(...far.childNodes);
        far.replaceWith(b);
      });
    },
  },
  // 菜单用键盘打开（不是鼠标点）：打开时焦点落在第一项「新局」上，那一行铺着朱笔刷
  "menu-key": {
    steps: async (p) => {
      await config.scenes.menu.steps({ ...p, click: (sel) => p.eval((q) => document.querySelector(q).click(), sel) });
      await p.sleep(400);
    },
  },
  // 菜单开着、键盘挑到「设置」（朱笔刷铺在那一行）
  "menu-focus": {
    steps: async (p) => {
      await config.scenes.menu.steps(p);
      await p.sleep(400);
      for (let k = 0; k < 14; k++) {
        if (await p.eval(() => document.activeElement?.dataset?.go === "settings")) break;
        await p.key("ArrowDown");
        await p.sleep(60);
      }
    },
  },
};

// 一段字的字色（rgba，透明度连上层一起乘）和它的字框（Range 量的，只算这段字自己的字）
function probe(sel) {
  const parse = (c) => {
    const m = /color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.]+))?\)/.exec(c);
    if (m) return [m[1] * 255, m[2] * 255, m[3] * 255, m[4] === undefined ? 1 : Number(m[4])];
    const n = c.match(/[\d.]+/g).map(Number);
    return [n[0], n[1], n[2], n[3] ?? 1];
  };
  return [...document.querySelectorAll(sel)]
    .filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== "hidden")
    .map((e, i) => {
      const fg = parse(getComputedStyle(e).color);
      for (let n = e; n && n.nodeType === 1; n = n.parentElement) fg[3] *= Number(getComputedStyle(n).opacity);
      const r = document.createRange();
      const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
      const texts = [];
      for (let t = walk.nextNode(); t; t = walk.nextNode()) if (t.textContent.trim()) texts.push(t);
      const rects = texts.flatMap((t) => (r.selectNodeContents(t), [...r.getClientRects()]));
      const box = rects.length ? rects.reduce((a, b) => ({ l: Math.min(a.l, b.left), t: Math.min(a.t, b.top), r: Math.max(a.r, b.right), b: Math.max(a.b, b.bottom) }), { l: 1e9, t: 1e9, r: -1e9, b: -1e9 }) : null;
      e.dataset.cx = String(i);
      return { i, text: e.textContent.trim().slice(0, 12), fg, box, px: parseFloat(getComputedStyle(e).fontSize) };
    })
    .filter((x) => x.box && x.box.r - x.box.l > 1);
}
const lum = ([r, g, b]) => {
  const f = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
/** 把这几段字藏起来截一张，量字框里背景像素的中位数，算对比度。 */
async function measure(page, sel) {
  const items = await page.evaluate(probe, sel);
  if (!items.length) return [];
  await page.evaluate(() => document.getAnimations().forEach((a) => { try { a.finish(); } catch { a.pause(); } }));
  const shown = (await page.screenshot()).toString("base64");
  const hide = await page.addStyleTag({ content: `:is(${sel}), :is(${sel}) * { color: transparent !important; text-shadow: none !important; -webkit-text-fill-color: transparent !important; transition: none !important; }` });
  await page.evaluate(() => document.getAnimations().forEach((a) => { try { a.finish(); } catch { a.pause(); } }));
  const png = (await page.screenshot()).toString("base64");
  await hide.evaluate((s) => s.remove());
  // 背景：字藏起来那张、字框里像素的中位数；「看到的」：字在的那张里，和背景差得最多的那一成像素（笔画实处）的对比度
  const got = await page.evaluate(async ([bgPng, fgPng, boxes]) => {
    const load = async (b64) => {
      const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
      const c = new OffscreenCanvas(bmp.width, bmp.height).getContext("2d");
      c.drawImage(bmp, 0, 0);
      return [c, bmp.width, bmp.height];
    };
    const [cb, W, H] = await load(bgPng);
    const [cf] = await load(fgPng);
    return boxes.map(({ l, t, r, b }) => {
      const x = Math.max(0, Math.round(l)), y = Math.max(0, Math.round(t));
      const w = Math.max(1, Math.min(W - x, Math.round(r - l))), h = Math.max(1, Math.min(H - y, Math.round(b - t)));
      const d = cb.getImageData(x, y, w, h).data, f = cf.getImageData(x, y, w, h).data;
      const ch = [[], [], []];
      for (let k = 0; k < d.length; k += 4) for (let j = 0; j < 3; j++) ch[j].push(d[k + j]);
      const bg = ch.map((v) => v.sort((p, q) => p - q)[v.length >> 1]);
      // layout-check 的量法：背景取字框外一圈（字在的那张）按亮度排的中位数；字框里画出来的像素对它的对比度取第 90 百分位
      const lumOf = ([r, g, b]) => [r, g, b].map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((a, v, j) => a + v * [0.2126, 0.7152, 0.0722][j], 0);
      const ringW = Math.min(6, Math.max(2, Math.round(h / 4)));
      const rx = Math.max(0, x - ringW), ry = Math.max(0, y - ringW);
      const rr = cf.getImageData(rx, ry, Math.min(W - rx, w + 2 * ringW), Math.min(H - ry, h + 2 * ringW));
      const ring = [];
      for (let yy = 0; yy < rr.height; yy++)
        for (let xx = 0; xx < rr.width; xx++) {
          const ax = rx + xx, ay = ry + yy;
          if (ax >= x && ax < x + w && ay >= y && ay < y + h) continue;
          const o = (yy * rr.width + xx) * 4;
          ring.push([rr.data[o], rr.data[o + 1], rr.data[o + 2]]);
        }
      ring.sort((p, q) => lumOf(p) - lumOf(q));
      const ringBg = ring[ring.length >> 1];
      const rat = (a, b) => { const [u, v] = [lumOf(a), lumOf(b)].sort((p, q) => q - p); return (u + 0.05) / (v + 0.05); };
      const rs = [];
      for (let k = 0; k < f.length; k += 4) rs.push(rat([f[k], f[k + 1], f[k + 2]], ringBg));
      rs.sort((p, q) => p - q);
      const rend = rs[Math.min(rs.length - 1, Math.floor(rs.length * 0.9))];
      const px = [];
      for (let k = 0; k < f.length; k += 4) px.push([f[k], f[k + 1], f[k + 2], Math.abs(f[k] - bg[0]) + Math.abs(f[k + 1] - bg[1]) + Math.abs(f[k + 2] - bg[2])]);
      px.sort((p, q) => q[3] - p[3]);
      const top = px.slice(0, Math.max(1, Math.round(px.length * 0.1)));
      const seen = [0, 1, 2].map((j) => top.reduce((s, p) => s + p[j], 0) / top.length);
      return { bg, seen, ringBg, rend };
    });
  }, [png, shown, items.map((x) => x.box)]);
  return items.map((x, k) => {
    const { bg, seen, ringBg, rend } = got[k], a = x.fg[3];
    const eff = [0, 1, 2].map((j) => a * x.fg[j] + (1 - a) * bg[j]);
    const onRing = [0, 1, 2].map((j) => a * x.fg[j] + (1 - a) * ringBg[j]);
    const lc = Math.max(ratio(onRing, ringBg), rend);
    return { text: x.text, px: +x.px.toFixed(1), alpha: +a.toFixed(3), fg: eff.map(Math.round), bg, ratio: +ratio(eff, bg).toFixed(2), seen: +ratio(seen, bg).toFixed(2), ringBg, lc: +lc.toFixed(2) };
  });
}

const browser = await chromium.launch();
// --only 时只换这几处的数，别的留着
const saved = join(out, "ratios.json");
const results = only && existsSync(saved) ? JSON.parse(readFileSync(saved, "utf8")) : {};
for (const spot of SPOTS) {
  if (only && !spot.name.includes(only)) continue;
  for (const [w, h] of spot.sizes ?? SIZES) for (const theme of THEMES) {
    const key = `${spot.name}-${w}x${h}-${theme}`;
    const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: spot.scale ?? 1, reducedMotion: "no-preference" });
    await page.clock.install({ time: new Date("2026-11-20T20:00:00+08:00") });
    try {
      await page.goto(`${base}?theme=${theme}`);
      await SCENES[spot.scene].steps(handle(page, theme, `${w}x${h}`));
      if (opt("--css")) await page.addStyleTag({ content: readFileSync(opt("--css"), "utf8") });
      await page.waitForTimeout(900);
      await page.mouse.move(w - 2, h - 2);
      if (spot.hover) await page.hover(spot.hover);
      if (spot.focus) await page.evaluate((q) => document.querySelector(q).focus(), spot.focus);
      if (spot.focus) await page.waitForTimeout(300);
      await page.evaluate(() => document.getAnimations().forEach((a) => { try { a.finish(); } catch { a.pause(); } }));
      const mine = await measure(page, spot.sel);
      const ref = spot.ref ? await measure(page, spot.ref) : [];
      const lo = (l, k) => (l.length ? Math.min(...l.map((m) => m[k])) : null);
      results[key] = { min: lo(mine, "ratio"), seen: lo(mine, "seen"), lc: lo(mine, "lc"), refMin: lo(ref, "ratio"), refSeen: lo(ref, "seen"), items: mine, ref };
      await page.screenshot({ path: join(out, `${key}-full.png`) });
      const clip = await page.evaluate(([s, tail]) => {
        const e = document.querySelector(s);
        if (!e) return null;
        const r = e.getBoundingClientRect();
        if (tail) {
          const x = r.right - 160;
          return { x, y: Math.max(0, r.top - 16), width: Math.min(innerWidth - x, 240), height: r.height + 32 };
        }
        const x = Math.max(0, r.left - 24), y = Math.max(0, r.top - 24);
        return { x, y, width: Math.min(innerWidth - x, r.width + 48), height: Math.min(innerHeight - y, r.height + 48) };
      }, [spot.clip, !!spot.tail]);
      if (clip && clip.width > 4 && clip.height > 4) await page.screenshot({ path: join(out, `${key}-crop.png`), clip });
      console.log(key, "min", results[key].min, "seen", results[key].seen, "lc", results[key].lc, "| ref", results[key].refMin, results[key].refSeen, "|", mine.map((m) => `${m.text}:${m.ratio}/${m.seen}/${m.lc}`).join(" "));
    } catch (e) {
      console.log(key, "ERROR", String(e).split("\n")[0]);
      results[key] = { error: String(e).split("\n")[0] };
    }
    await page.close();
  }
}
writeFileSync(saved, JSON.stringify(results, null, 1));
await browser.close();
server.close();
