// 落子那一刻的长帧（docs/board-games-ui.md「落子不卡」）：真页面、真时钟，录 Chromium 的 trace（devtools.timeline + 帧 + V8 取样），
// 五子棋、围棋、象棋各下几手（你落、她接着自己想、自己落），量每一手前后最长的一帧、把那一帧里主线程最长的一件事拆开：
// JS（取样里自身时间最多的函数，带文件:行）、样式重算、布局、绘制、合成、GC、解析编译……
//   node test/screens/perf-drop.mjs [--games gomoku,go,xiangqi] [--lit on,off] [--motion normal,off] [--rounds 3] [--theme light|dark]
//     [--web <另一份 web 目录>]（量改前：git archive 出来的 web） [--fine]（产品精度，默认就是 fine：Cirra 打开时不带 litq）
//     [--trace <目录>]（把每一组的 trace.json 存下来，DevTools 的 Performance 面板能打开） [--json <文件>]（结果存成 JSON）
// 默认三种棋 × 光影开 / 关 × 动效正常 / 关，各 3 手；每组新起一个浏览器（等于刚打开棋枰下第一手），--reuse 整轮共用一个。起浏览器走 launch.mjs（本机显卡；拿不到显卡退回、光照层用 swiftshader，数就不能比了，开头会打出渲染器）。
// 要 Playwright（NODE_PATH）。窗口 1200 × 780、默认 1 倍像素。浏览器降了优先级，别和别的会话的截图、页面测试同时跑。
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { launchBrowser } from "./launch.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (k, d = null) => {
  const i = args.indexOf(`--${k}`);
  return i < 0 ? d : args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : true;
};
const list = (k, d) => (typeof opt(k) === "string" ? opt(k).split(",") : d);
const web = resolve(typeof opt("web") === "string" ? opt("web") : join(here, "..", "..", "web"));
const GAMES = list("games", ["gomoku", "go", "xiangqi"]);
const LITS = list("lit", ["on", "off"]);
const MOTIONS = list("motion", ["normal", "off"]);
const ROUNDS = Number(opt("rounds", "3"));
const THEME = opt("theme", "light");
const TRACE_DIR = typeof opt("trace") === "string" ? resolve(opt("trace")) : null;
const JSON_OUT = typeof opt("json") === "string" ? resolve(opt("json")) : null;
const LOW = opt("low") === true;
const SCALE = Number(opt("scale", "1"));
const CHAINS = opt("chains") === true;
if (TRACE_DIR) mkdirSync(TRACE_DIR, { recursive: true });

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

// 各棋的开局（摆好、轮到你）和你要走的几手（她的那一手她自己想）
const at15 = (n) => (15 - Number(n.slice(1))) * 15 + "ABCDEFGHIJKLMNO".indexOf(n[0]);
const sq = (t) => t.charCodeAt(0) - 97 + Number(t[1]) * 9;
const g9 = (x, y) => y * 9 + x;
const GAME = {
  gomoku: { setup: [["H8", "I9", "I7", "G9"].map(at15), { you: "black" }], yours: ["J6", "C3", "M13", "C13", "M3"].map(at15) },
  go: { setup: [[40, 41, 30, 50], { game: "go", size: 9 }], yours: [g9(2, 2), g9(6, 6), g9(2, 6), g9(6, 2), g9(4, 7)] },
  // 象棋你执红：马、马、炮、兵、车（她走什么都不挡这几步；挡了就跳过这一手）
  xiangqi: { setup: [[], { game: "xiangqi", side: "red" }], yours: [["b0", "c2"], ["h0", "g2"], ["a3", "a4"], ["i3", "i4"], ["a0", "a1"]].map(([a, b]) => [sq(a), sq(b)]) },
};

const PREFS = { collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, talkLevel: "normal" };
const CATS = "devtools.timeline,disabled-by-default-devtools.timeline,disabled-by-default-devtools.timeline.frame,v8.execute,disabled-by-default-v8.cpu_profiler,blink.user_timing,gpu,toplevel" + (process.env.QP_CATS ? "," + process.env.QP_CATS : "");

// —— trace 解析 ——
function analyze(events, marks) {
  // 页面主线程：名字 CrRendererMain、事件最多的那一个
  const names = new Map();
  for (const e of events) if (e.ph === "M" && e.name === "thread_name") names.set(`${e.pid}:${e.tid}`, e.args.name);
  const count = new Map();
  for (const e of events) {
    const k = `${e.pid}:${e.tid}`;
    if (names.get(k) === "CrRendererMain" && e.ph === "X") count.set(k, (count.get(k) ?? 0) + 1);
  }
  const main = [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
  const onMain = events.filter((e) => `${e.pid}:${e.tid}` === main && (e.ph === "X" || e.ph === "B" || e.ph === "E"));
  const xs = onMain.filter((e) => e.ph === "X" && typeof e.dur === "number");
  const tasks = xs.filter((e) => e.name === "RunTask" || e.name === "ThreadControllerImpl::RunTask").sort((a, b) => a.ts - b.ts);

  // V8 取样（ProfileChunk）：节点表 + 每个样本的时刻
  const nodes = new Map();
  const samples = [];
  let pt = null;
  for (const e of events.filter((e) => (e.name === "Profile" || e.name === "ProfileChunk") && `${e.pid}:${e.tid}`.startsWith(main.split(":")[0])).sort((a, b) => a.ts - b.ts)) {
    if (e.name === "Profile") {
      pt = e.args.data.startTime;
      continue;
    }
    const d = e.args.data ?? {};
    for (const n of d.cpuProfile?.nodes ?? []) nodes.set(n.id, n);
    const ids = d.cpuProfile?.samples ?? [];
    const dt = d.timeDeltas ?? [];
    for (let i = 0; i < ids.length; i++) {
      pt += dt[i] ?? 0;
      samples.push([pt, ids[i]]);
    }
  }
  const label = (n) => {
    const c = n.callFrame;
    const file = (c.url || "").split("/").pop();
    return `${c.functionName || "(匿名)"}${file ? ` ${file}:${c.lineNumber + 1}` : ""}`;
  };
  // 自身时间最多的函数、和它往上的 JS 调用链（最多 6 层）
  function jsIn(t0, t1) {
    const self = new Map();
    const chain = new Map();
    let prev = null;
    for (const [t, id] of samples) {
      if (t < t0 || t > t1) {
        prev = t;
        continue;
      }
      const w = prev === null ? 0 : Math.min(t - prev, 2000);
      prev = t;
      const n = nodes.get(id);
      if (!n) continue;
      const k = label(n);
      self.set(k, (self.get(k) ?? 0) + w);
      const up = [];
      for (let p = n; p && up.length < 6; p = nodes.get(p.parent)) if (p.callFrame.url) up.push(label(p));
      const ck = up.join(" ← ");
      if (ck) chain.set(ck, (chain.get(ck) ?? 0) + w);
    }
    const top = (m, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => [k, +(v / 1000).toFixed(1)]);
    return { self: top(self, 6), chains: top(chain, 3) };
  }
  // 一件事里按类别加起来（只算最外面那一层，免得重复）
  const CAT = [
    [/^(FunctionCall|EvaluateScript|v8\.callFunction|V8\.Execute|TimerFire|FireAnimationFrame|RunMicrotasks|EventDispatch|v8\.run)$/, "JS"],
    [/^(UpdateLayoutTree|RecalculateStyles|ScheduleStyleRecalculation)$/, "样式"],
    [/^Layout$/, "布局"],
    [/^(PrePaint|Paint|PaintImage|RasterTask|UpdateLayer|Layerize|Commit|UpdateLayerTree|CompositeLayers)$/, "绘制合成"],
    [/GC|GCEvent|BlinkGC/, "GC"],
    [/^(v8\.compile|v8\.parseOnBackground|CompileScript|v8\.compileModule|ParseHTML|v8\.produceCache|CacheScript)$/, "解析编译"],
    [/^(Decode|ImageDecodeTask|Decode Image)/, "解码"],
  ];
  function breakdown(task) {
    const t0 = task.ts;
    const t1 = task.ts + task.dur;
    const inner = xs.filter((e) => e !== task && e.ts >= t0 && e.ts + e.dur <= t1).sort((a, b) => a.ts - b.ts || b.dur - a.dur);
    const out = {};
    const byName = {};
    let end = -1;
    for (const e of inner) {
      const c = CAT.find(([re]) => re.test(e.name))?.[1];
      byName[e.name] = (byName[e.name] ?? 0) + e.dur;
      if (!c || e.ts < end) continue;
      out[c] = (out[c] ?? 0) + e.dur;
      end = e.ts + e.dur;
    }
    const r = Object.fromEntries(Object.entries(out).map(([k, v]) => [k, +(v / 1000).toFixed(1)]));
    const names = Object.entries(byName).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => [k, +(v / 1000).toFixed(1)]);
    return { parts: r, names, js: jsIn(t0, t1) };
  }
  // 帧：页面里的 rAF 打点（performance.mark 带着时刻）；每一手：从这一手开始到下一个标记，最长的帧间隔
  const out = [];
  for (const m of marks) {
    const gaps = m.frames;
    let worst = { gap: 0, at: 0 };
    for (const g of gaps) if (g.gap > worst.gap) worst = g;
    // 那一帧的时间段换到 trace 的时钟：页面 performance.now() 和 trace 用同一个单调钟（毫秒 → 微秒，加上时间原点的差）
    const t1 = (worst.at + m.origin) * 1000;
    const t0 = t1 - worst.gap * 1000;
    const inFrame = tasks.filter((t) => t.ts < t1 && t.ts + t.dur > t0).sort((a, b) => b.dur - a.dur);
    const big = inFrame[0];
    out.push({
      ...m.meta,
      frames: gaps.length,
      worstMs: +worst.gap.toFixed(1),
      worstAtMs: Math.round(worst.at - m.start),
      over50: gaps.filter((g) => g.gap > 50).length,
      task: big ? { ms: +(big.dur / 1000).toFixed(1), ...breakdown(big) } : null,
    });
  }
  return out;
}

// 每组新起一个浏览器（显卡进程里编好的着色器管线是整个浏览器共用的：同一个浏览器里先下过别的棋，后面那组第一手就不卡了）；
// --reuse 时整轮共用一个
const REUSE = opt("reuse") === true;
let shared = REUSE ? await launchBrowser(chromium, { lit: true }) : null;
let renderer = null;
const rows = [];
for (const gname of GAMES)
  for (const lit of LITS)
    for (const motion of MOTIONS) {
      const tag = `${gname}-lit${lit}-motion${motion}`;
      const g = GAME[gname];
      const B = shared ?? (await launchBrowser(chromium, { lit: true }));
      const browser = B.browser;
      if (renderer === null) {
        renderer = B.gpu ? B.renderer : "(软件渲染)";
        console.error("renderer:", B.gpu ? renderer : "(软件渲染——数不能和显卡比)");
      }
      const page = await browser.newPage({ viewport: { width: 1200, height: 780 }, deviceScaleFactor: SCALE });
      page.on("pageerror", (e) => console.error(tag, "页面出错：", e.message));
      await page.goto(`${base}?${[THEME === "dark" ? "theme=dark" : "", LOW ? "litq=low" : ""].filter(Boolean).join("&")}`);
      await page.waitForFunction(() => !!window.__deliver);
      await page.evaluate((p) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), { ...PREFS, game: gname === "go" ? "go" : gname, motion, lighting: lit === "on" ? "live" : "off" });
      await page.evaluate(() => document.fonts.ready);
      await page.evaluate(([mv, o]) => window.__boardGamesSetup(mv, o), g.setup);
      await page.evaluate(() => window.__boardGamesHush());
      await page.mouse.move(2, 770);
      await page.waitForTimeout(1500);
      // 帧打点：每个 rAF 记下间隔；手数变了记一个标记
      await page.evaluate(() => {
        const st = (window.__perf = { frames: [], marks: [] });
        const count = () => {
          const b = window.__boardGames();
          return b.kind === "go" ? b.go.moves : b.kind === "xiangqi" ? b.xiangqi.moves : b.moves;
        };
        let last = performance.now();
        let n = count();
        const f = (now) => {
          st.frames.push({ gap: now - last, at: now });
          last = now;
          const c = count();
          if (c !== n) {
            st.marks.push({ at: now, moves: c });
            n = c;
          }
          if (!st.stop) requestAnimationFrame(f);
        };
        requestAnimationFrame(f);
      });
      const origin = await page.evaluate(() => performance.timeOrigin);
      // trace 的钟是单调钟（微秒），performance.now() 是从 timeOrigin 起的毫秒：用 trace 里的 user timing 标记对齐
      await browser.startTracing(page, { categories: CATS.split(",") });
      await page.evaluate(() => performance.mark("qp-sync"));
      // 开始录的时候 V8 取样器启动，主线程上会插一件几十到两百毫秒的事：等它过去再下
      await page.waitForTimeout(600);
      const acts = [];
      const moveCount = () =>
        page.evaluate(() => {
          const b = window.__boardGames();
          return b.kind === "go" ? b.go.moves : b.kind === "xiangqi" ? b.xiangqi.moves : b.moves;
        });
      for (let r = 0; r < ROUNDS && r < g.yours.length; r++) {
        const before = await moveCount();
        const t = await page.evaluate(() => performance.now());
        if (gname === "xiangqi") await page.evaluate(([a, b]) => window.__boardGamesXqTry(a, b), g.yours[r]);
        else if (gname === "go") await page.evaluate((c) => window.__boardGamesGo.try(c), g.yours[r]);
        else await page.evaluate((c) => window.__boardGamesTry(c), g.yours[r]);
        const after = await moveCount();
        if (after === before) {
          console.error(tag, "第", r + 1, "手没走成（被挡了），跳过");
          continue;
        }
        acts.push({ by: "you", start: t });
        // 等她自己想、自己落（最多 12 秒），再等 2 秒让落子动画播完
        const ok = await page
          .waitForFunction((n) => {
            const b = window.__boardGames();
            const c = b.kind === "go" ? b.go.moves : b.kind === "xiangqi" ? b.xiangqi.moves : b.moves;
            return c > n;
          }, after, { timeout: 12000, polling: 50 })
          .then(() => true)
          .catch(() => false);
        if (!ok) console.error(tag, "她没接");
        const herAt = await page.evaluate(() => window.__perf.marks.at(-1)?.at ?? performance.now());
        acts.push({ by: "her", start: herAt });
        await page.waitForTimeout(2200);
      }
      await page.evaluate(() => (window.__perf.stop = true));
      const buf = await browser.stopTracing();
      if (TRACE_DIR) writeFileSync(join(TRACE_DIR, `${tag}.json`), buf);
      const trace = JSON.parse(buf.toString());
      const events = trace.traceEvents ?? trace;
      const sync = events.find((e) => e.name === "qp-sync");
      const syncNow = await page.evaluate(() => performance.getEntriesByName("qp-sync")[0].startTime);
      // trace 时刻（微秒）= (performance.now() + off) × 1000
      const off = sync ? sync.ts / 1000 - syncNow : origin;
      const perf = await page.evaluate(() => window.__perf);
      // 「你落」从点下去起，「她落」从她那一手进局面那一帧的前 100 毫秒起（她想的那一段主线程忙也算进去），各到 1.8 秒
      const marks = acts.map((a, i) => {
        const s0 = a.by === "her" ? a.start - 100 : a.start;
        const s1 = a.by === "her" ? a.start + 1800 : Math.min(a.start + 1800, acts[i + 1] ? acts[i + 1].start - 100 : Infinity);
        return {
          meta: { game: gname, lit, motion, by: a.by, round: Math.floor(i / 2) + 1 },
          start: a.start,
          origin: off,
          frames: perf.frames.filter((f) => f.at > s0 && f.at <= s1),
        };
      });
      const res = analyze(events, marks);
      for (const r of res) {
        rows.push(r);
        const parts = r.task ? Object.entries(r.task.parts).map(([k, v]) => `${k} ${v}`).join("、") : "-";
        const js = r.task?.js.self.slice(0, 3).map(([k, v]) => `${k} ${v}`).join("；") ?? "";
        const chains = CHAINS ? (r.task?.js.chains ?? []).map(([k, v]) => `\n    ${v} ms: ${k}`).join("") : "";
        console.log(`${tag} ${r.by}${r.round}: 最长帧 ${r.worstMs} ms（第 ${r.worstAtMs} ms）、>50ms ${r.over50} 帧；主线程最长 ${r.task?.ms ?? "-"} ms：${parts} | ${js}${chains}`);
      }
      await page.close();
      if (!shared) await browser.close();
    }
if (shared) await shared.browser.close();
server.close();

// 汇总：每组（棋 × 光影 × 动效 × 谁落）最长帧的中位数、最大
const groups = new Map();
for (const r of rows) {
  const k = `${r.game}|${r.lit}|${r.motion}|${r.by}`;
  if (!groups.has(k)) groups.set(k, []);
  groups.get(k).push(r.worstMs);
}
console.log("\n| 棋 | 光影 | 动效 | 谁落 | 最长帧 中位数 / 最大 (ms) |\n|---|---|---|---|---|");
for (const [k, v] of groups) {
  const s = [...v].sort((a, b) => a - b);
  const [gm, lit, motion, by] = k.split("|");
  console.log(`| ${gm} | ${lit} | ${motion} | ${by === "you" ? "你" : "她"} | ${s[Math.floor(s.length / 2)]} / ${s.at(-1)} |`);
}
if (JSON_OUT) writeFileSync(JSON_OUT, JSON.stringify({ renderer, rows }, null, 2));
