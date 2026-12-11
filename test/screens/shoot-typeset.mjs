// 中文排版的候选做法出改前改后静帧：在真页面上贴一段 CSS 当「改后」，产品代码没动（同 shoot-ui-baseline-2.mjs）。
// 场景借 layout-scenes.mjs（layout-check 的场景表），每样候选裁出那一块；顺手量几项数，写进 <输出目录>/metrics.json。
//   node test/screens/shoot-typeset.mjs <输出目录> [--only scale,wrap,brushnum] [--sizes 1200x780,900x640]
// 要 Playwright；仓库根目录跑。图不进 git。候选和来由见 docs/board-games/typeset-research.md。
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(import.meta.url)("playwright");
const here = dirname(fileURLToPath(import.meta.url));
const arg = (k, d) => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1] : d;
};
const out = process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : join(here, "typeset");
const only = arg("--only", "")?.split(",").filter(Boolean);
const SIZES = arg("--sizes", "1200x780,900x640").split(",").map((s) => s.split("x").map(Number));
mkdirSync(out, { recursive: true });

const cfg = (await import("./layout-scenes.mjs")).default;
/** layout-check 的页面句柄接到 Playwright 页面上 */
const handle = (page) => ({
  eval: (fn, a) => page.evaluate(fn, a),
  waitFor: (expr, timeout = 10_000) => page.waitForFunction(expr, null, { timeout }),
  click: (sel) => page.click(sel),
  sleep: (ms) => page.waitForTimeout(ms),
});

// ── 候选：每样一段「改后」CSS、在哪几个场景裁哪一块
const SAMPLES = {
  // 字号收成一套阶梯（相邻档差约 1.2 倍）：复盘「本局」纸里 10 种字号收成 5 档 0.75 · 0.9 · 1.1 · 1.3 · 1.6rem。
  // 一 · 结论「这一局 67 手」1.6；二 · 着法 1.3、页名「往局」1.3（让出第一档）、链接 1.1；三 · 标签 0.9；四 · 折叠段、刻度、「分析中」0.75
  scale: {
    shots: [{ scene: "go-review-herline", clip: "#ledger" }],
    css: `
      #ledger #rv-sum.split .head, #ledger #rv-sum.split .head .num { font-size: 1.6rem !important; }
      #ledger .chat-head .ch-title, #ledger button.mv, #ledger button.mv * { font-size: 1.3rem !important; }
      #ledger .chat-head .ch-go, #ledger button.link { font-size: 1.1rem !important; }
      #ledger .tps.rec .n, #ledger #rv-sum.split .sub, #ledger #rv-sum.split .sub .num, #ledger #rv-npts, #ledger #rv-only, #ledger .rv-tag, #ledger .rv-tag * { font-size: 0.9rem !important; }
      #ledger .tps.rec li.gap button, #ledger .think, #ledger svg text { font-size: 0.75rem !important; }`,
  },
  // 断行：要读的短句（她的话、开局名的说明）在标点、空格处换行，像字幕按意群断；只在每一截都放得下一行时才这样排，
  // 放不下（会把「，」挤到下一行行首、或撑出框）就退回逐字断。最后一行不剩孤字（text-wrap: pretty），行首的「不空半格。
  wrap: {
    shots: [
      { scene: "talk-playing", clip: "#chat .chat-body", extra: "talk" },
      { scene: "bond", clip: ".bond-sec:has(.memo-tag)", fallback: ".memo-tag" },
    ],
    css: `
      .e.her p, .e.note, .memo-t, .memo-tag, .endcard-facts, .rv-card p {
        line-break: strict; text-wrap: pretty; text-spacing-trim: trim-start;
      }
      .phrase-wrap { word-break: keep-all; }`,
    // 产品里会是一个小函数（和 fitHerline 同类）：先按标点断试一次，量放不放得下
    js: () => {
      for (const el of document.querySelectorAll(".e.her p, .memo-tag")) {
        const h0 = el.getBoundingClientRect().height;
        const lh = parseFloat(getComputedStyle(el).lineHeight) || 20;
        if (el.classList.contains("phrase-wrap") || h0 < lh * 1.5) continue; // 一行的、已经排过的不动
        el.classList.add("phrase-wrap");
        const h1 = el.getBoundingClientRect().height;
        const r = document.createRange();
        r.selectNodeContents(el);
        const over = [...r.getClientRects()].some((q) => q.right > el.getBoundingClientRect().right + 0.5);
        if (over || h1 > h0 + lh * 1.1) el.classList.remove("phrase-wrap");
      }
      // 对话一列照产品那样贴底（长了一行，要重新滚到底）
      for (const el of document.querySelectorAll("#chat, #chat *")) {
        const oy = getComputedStyle(el).overflowY;
        if ((oy === "auto" || oy === "scroll") && el.scrollHeight > el.clientHeight) el.scrollTop = el.scrollHeight;
      }
    },
  },
  // 书法里的数字、字母、间隔号落回宋体：书法字体只认汉字和全角标点（unicode-range），别的自动往后落
  brushnum: {
    shots: [{ scene: "ended-review", clip: ".endcard" }],
    css: `
      @font-face { font-family: "BG Brush Han"; src: url("fonts/mashan.woff2") format("woff2");
        unicode-range: U+2E80-2FFF, U+3000-303F, U+3400-4DBF, U+4E00-9FFF, U+F900-FAFF, U+FF01-FF5E; }
      :root { --font-brush: "BG Brush Han", "BG Serif", "STKaiti", "KaiTi", serif; }`,
  },
  // 另一种：书法题头里不大的数写成汉字（第 2 步 → 第二步），整行都是书法；竖排已经这样写（immersive-cultural-ui）
  brushhan: {
    shots: [{ scene: "ended-review", clip: ".endcard" }],
    css: "",
    js: () => {
      const D = "〇一二三四五六七八九";
      const han = (n) => (n < 10 ? D[n] : n < 20 ? "十" + (n % 10 ? D[n % 10] : "") : n < 100 ? D[Math.floor(n / 10)] + "十" + (n % 10 ? D[n % 10] : "") : String(n));
      for (const el of document.querySelectorAll(".endcard-head")) {
        const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        while (w.nextNode()) w.currentNode.data = w.currentNode.data.replace(/ ?(\d+) ?/g, (_, d) => han(Number(d)));
      }
    },
  },
};

// talk 场景里多给她一句（最新那句，宋体大一号）：几截都放得下一行，按标点断时看得出差别
const TALK_MORE = [{ type: "her", id: "e", kind: "moment", text: "左边守得住，右上角你没管，我早盯上了。", via: "model", done: true, turn: 9 }];

// ── 量：裁出来那一块里有几种字号、几处孤字（多行块最后一行只剩 1 个字）、书法字里几处半角字符
async function measure(page, clip) {
  return page.evaluate((clip) => {
    const root = document.querySelector(clip);
    if (!root) return null;
    const sizes = new Map();
    let orphans = 0, brushAscii = 0, breaksMidPhrase = 0;
    const seen = new Set();
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const t = walk.currentNode;
      if (!t.data.trim()) continue;
      const el = t.parentElement;
      if (el.closest(".sr-only,.vh,[hidden],[aria-hidden=true]") || !el.getClientRects().length) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === "hidden") continue;
      const fz = Math.round(parseFloat(cs.fontSize) * 10) / 10;
      if (!sizes.has(fz)) sizes.set(fz, t.data.trim().slice(0, 8));
      if (/BG Brush/.test(cs.fontFamily.split(",")[0])) {
        // 实际落到书法字体的半角字符：按字形宽和宋体比（落回宋体的不算）
        for (const ch of t.data) if (/[0-9A-Za-z]/.test(ch)) {
          const probe = document.createElement("canvas").getContext("2d");
          probe.font = `${cs.fontSize} ${cs.fontFamily}`;
          const a = probe.measureText(ch).width;
          probe.font = `${cs.fontSize} "BG Serif"`;
          if (Math.abs(a - probe.measureText(ch).width) > 0.5) brushAscii++;
        }
      }
      if (seen.has(el)) continue;
      seen.add(el);
      // 按行切开
      const lines = [];
      for (let i = 0; i < t.length; i++) {
        const r = document.createRange();
        r.setStart(t, i);
        r.setEnd(t, i + 1);
        const q = r.getClientRects()[0];
        if (!q) continue;
        const y = Math.round(cs.writingMode.startsWith("vertical") ? q.left : q.top);
        if (!lines.length || Math.abs(lines.at(-1).y - y) > 2) lines.push({ y, s: "" });
        lines.at(-1).s += t.data[i];
      }
      if (lines.length >= 2) {
        if (lines.at(-1).s.trim().replace(/[，。、；：！？」』）]/g, "").length <= 1) orphans++;
        for (const l of lines.slice(0, -1)) if (!/[，。、；：！？」』）\s·—]$/.test(l.s)) breaksMidPhrase++;
      }
    }
    return { sizes: Object.fromEntries([...sizes].sort((a, b) => a[0] - b[0])), orphans, breaksMidPhrase, brushAscii };
  }, clip);
}

const { base, close } = await cfg.setup();
const browser = await chromium.launch();
const metrics = {};
for (const [name, sample] of Object.entries(SAMPLES)) {
  if (only?.length && !only.includes(name)) continue;
  for (const shot of sample.shots) {
    const sc = cfg.scenes[shot.scene];
    for (const [w, h] of SIZES) {
      for (const theme of ["light", "dark"]) {
        for (const state of ["before", "after"]) {
          const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
          await page.goto(`${base}${sc.url.replace("{theme}", theme)}`);
          await sc.steps(handle(page));
          if (shot.extra === "talk") await page.evaluate((l) => l.forEach((m) => window.__deliver(m)), TALK_MORE);
          if (state === "after" && sample.css) await page.addStyleTag({ content: sample.css });
          await page.evaluate(() => document.fonts.ready);
          await page.waitForTimeout(900);
          await page.evaluate(() => document.getAnimations().forEach((a) => { try { a.finish(); } catch {} }));
          // 页面排完以后再跑（她的话进来会重画那一列）
          // 跑两遍：第一遍改了高度、滚到底时那一列可能重画，第二遍补上
          if (state === "after" && sample.js) for (let k = 0; k < 2; k++) (await page.evaluate(sample.js), await page.waitForTimeout(400));
          let clip = shot.clip;
          if (!(await page.$(clip)) && shot.fallback) clip = shot.fallback;
          const box = await page.evaluate((sel) => {
            const r = document.querySelector(sel)?.getBoundingClientRect();
            if (!r) return null;
            const p = 8;
            const x = Math.max(0, r.left - p), y = Math.max(0, r.top - p);
            return { x, y, width: Math.min(innerWidth - x, r.width + 2 * p), height: Math.min(innerHeight - y, r.height + 2 * p) };
          }, clip);
          const file = `${name}-${shot.scene}-${w}x${h}-${theme}-${state}.png`;
          await page.screenshot({ path: join(out, file), ...(box ? { clip: box } : {}) });
          metrics[file] = await measure(page, clip);
          await page.close();
          console.log(file, JSON.stringify(metrics[file]));
        }
      }
    }
  }
}
writeFileSync(join(out, "metrics.json"), JSON.stringify(metrics, null, 1));
await browser.close();
await close();
