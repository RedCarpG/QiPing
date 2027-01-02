// 开局那一下的长帧（首局、再开一局）：真页面、真时钟、本机显卡，从新局页点「开始」录 3 秒 trace，量最卡一帧、卡顿合计、
// 主线程长任务（拆成 JS / 样式 / 布局 / 绘制，带取样里最耗时的函数）、显卡主线程每 100 毫秒忙多少、显卡现编着色器（Dawn 工作线程）的时间。
//   node test/screens/perf-open.mjs [--cases gomoku-first,gomoku-second,gomoku-random,go9,go9-timed,go19,xiangqi] [--size 1600x900] [--rounds 3]
//     [--web <另一份 web 目录>]（量改前） [--motion normal|less|off] [--lit live|off] [--eval "<开局前在页面里跑的一段 JS>"]（比如注一条样式去掉某个效果）
//     [--variants base,atmo,vig,cine,backing,rite,glide,ghost,all]（开页就用样式去掉某一样再量，几种轮流跑，看哪一样占时间；最后打一张对照）
//       还有三种不靠样式的：unlit（光影关）、less（动效少）、reload（同一个浏览器里先开过一局再刷新：显卡编过的都在，页面是新的）
//     [--old <改前的 web 目录>]（--variants 里写 old 就是它：改前改后在同一次里轮流跑）
//     [--pipes]（多录显卡现编的管线：点「开始」以后每一条什么时候开始、编多久、叫什么名字）
//     [--graphite]（Linux 上没有显卡时：在 Xvfb 里起，软件 Vulkan 跑 Skia Graphite，和 Windows 上同一套画法，看得到现编了哪些管线；毫秒数不作数。先设好 DISPLAY）
//     [--udd <目录>]（用这个浏览器数据目录起：显卡缓存留在硬盘上，第二次跑的「首局」等于关了再开） [--trace] [--out <目录>] [--tag <前缀>]
// 每轮新起一个浏览器（显卡进程里编好的着色器整个浏览器共用）。要 Playwright（NODE_PATH），在仓库根目录跑；别和别的会话的页面测试同时跑。
import { createRequire } from "node:module";
import { existsSync, writeFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const args = process.argv.slice(2);
const opt = (k, d = null) => {
  const i = args.indexOf(`--${k}`);
  return i < 0 ? d : args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : true;
};
const REPO = resolve(opt("repo", "."));
const WEB = resolve(opt("web", join(REPO, "web")));
const { launchBrowser } = await import(pathToFileURL(join(REPO, "test/screens/launch.mjs")).href);
const { serveWeb } = await import(pathToFileURL(join(REPO, "test/screens/serve.mjs")).href);
const { chromium } = createRequire(import.meta.url)("playwright");
const CASES = String(opt("cases", "gomoku-first,gomoku-second,gomoku-random,go9,go19,xiangqi")).split(",");
const SIZES = String(opt("size", "1200x780,1440x900")).split(",").map((s) => s.split("x").map(Number));
const ROUNDS = Number(opt("rounds", "3"));
const WAIT = Number(opt("wait", "4000"));
const DPR = Number(opt("dpr", "1"));
const LIT = String(opt("lit", "live"));
const MOTION = String(opt("motion", "normal"));
const UDD = typeof opt("udd") === "string" ? resolve(opt("udd")) : null;
const PRIME = opt("prime") === true;
import { spawn } from "node:child_process";
async function launchUdd() {
  const exe = chromium.executablePath();
  const port = 9300 + Math.floor(Math.random() * 500);
  const proc = spawn(exe, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${UDD}`, "--enable-gpu", "--use-angle=d3d11", "--ignore-gpu-blocklist", "--no-first-run", "about:blank"], { stdio: "ignore" });
  let browser = null;
  for (let i = 0; i < 100 && !browser; i++) { await new Promise((r) => setTimeout(r, 150)); browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => null); }
  const close = browser.close.bind(browser);
  browser.close = async () => { await close().catch(() => {}); proc.kill(); await new Promise((r) => setTimeout(r, 800)); };
  const ctx = browser.contexts()[0];
  browser.newPage = (o) => ctx.newPage(o);
  return { browser, renderer: "udd" };
}
/** --graphite：带窗口起（无头的没有 Vulkan 画面，合成退回软件），Vulkan 用浏览器自带的 swiftshader。 */
async function launchGraphite() {
  const dir = chromium.executablePath().replace(/[^/]+$/, "");
  const icd = [join(dir, "vk_swiftshader_icd.json"), "/opt/pw-browsers/chromium-1243/real/chrome-linux64/vk_swiftshader_icd.json"].find(existsSync);
  const browser = await chromium.launch({
    headless: false,
    executablePath: chromium.executablePath(),
    args: ["--ozone-platform=x11", "--ignore-gpu-blocklist", "--enable-gpu-rasterization", "--enable-skia-graphite", "--skia-graphite-backend=dawn-vulkan", "--use-angle=vulkan", "--use-vulkan=native", "--enable-features=Vulkan,SkiaGraphite,VulkanFromANGLE,DefaultANGLEVulkan", "--disable-gpu-sandbox", "--disable-gpu-watchdog"],
    ignoreDefaultArgs: ["--disable-gpu", "--enable-unsafe-swiftshader"],
    env: { ...process.env, VK_ICD_FILENAMES: icd, VK_DRIVER_FILES: icd },
  });
  return { browser, renderer: "graphite (swiftshader vulkan)" };
}
/** 量的时候去掉哪一样（!important 压得过 WAAPI 的动画）；base 什么都不去。 */
const CUTS = {
  atmo: ".atmo, .atmo * { visibility: hidden !important } #card { background: none !important }",
  vig: ".look-vig { display: none !important }",
  cine: "#wrap { scale: none !important; will-change: auto !important } .cine-bar { display: none !important } #bar > *, #herline, #slips, #chat, #ledger, #keyrow, #capmarks, #whomarks, #prop-hazes, #side, #text-backing > .backing { filter: none !important }",
  backing: "#text-backing { display: none !important }",
  rite: "#open-rite { display: none !important }",
  glide: "#props-glide { display: none !important }",
  ghost: ".np-ghost { display: none !important }",
};
const cutCss = (v) => (v === "all" ? Object.values(CUTS).join("\n") : (CUTS[v] ?? ""));
const VARIANTS = String(opt("variants", "base")).split(",");
for (const v of VARIANTS) if (!["base", "old", "unlit", "less", "reload"].includes(v) && !cutCss(v)) throw new Error(`没有这一样：${v}（有 ${Object.keys(CUTS).join("、")}、all）`);
const OLD = typeof opt("old") === "string" ? resolve(opt("old")) : null;
if (VARIANTS.includes("old") && !OLD) throw new Error("--variants 有 old，要给 --old <web 目录>");
const GRAPHITE = opt("graphite") === true;
const PIPES = opt("pipes") === true;
const TAG = String(opt("tag", "before"));
const OUT = resolve(opt("out", "."));
const SAVE_TRACE = opt("trace") === true;
const PRE = typeof opt("eval") === "string" ? opt("eval") : null;
mkdirSync(OUT, { recursive: true });

const FAKE = `
  window.__sent = [];
  window.cirra = { send: (m) => window.__sent.push(m), onMessage: (fn) => { window.__deliver = fn; }, drag() {}, close() {}, onPause() {}, onResume() {} };
  window.__loaf = [];
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__loaf.push({ t: e.startTime, d: e.duration, block: e.blockingDuration, render: e.renderStart, style: e.styleAndLayoutStart,
      scripts: (e.scripts || []).map((s) => ({ d: s.duration, inv: s.invoker, src: (s.sourceURL || '').split('/').pop() + ':' + s.sourceCharPosition, fn: s.sourceFunctionName, layout: s.forcedStyleAndLayoutDuration, inv2: s.invokerType })) }); })
      .observe({ type: "long-animation-frame", buffered: true });
  } catch {}
`;
const { server, base } = await serveWeb(FAKE, { web: WEB });
const oldSite = OLD ? await serveWeb(FAKE, { web: OLD }) : null;
const CATS = "devtools.timeline,disabled-by-default-devtools.timeline,disabled-by-default-devtools.timeline.frame,v8.execute,disabled-by-default-v8.cpu_profiler,blink.user_timing,gpu,toplevel,v8,disabled-by-default-v8.gc,cc,benchmark,gpu.angle" + (PIPES ? ",disabled-by-default-gpu.angle,disabled-by-default-skia,gpu.dawn,disabled-by-default-skia.gpu" : "");

const CASE = {
  "gomoku-first": { game: "gomoku", side: "first" },
  "gomoku-second": { game: "gomoku", side: "second" },
  "gomoku-random": { game: "gomoku", side: "random" },
  go9: { game: "go", side: "first", goSize: 9 },
  "go9-timed": { game: "go", side: "first", goSize: 9, limit: "fast" },
  go19: { game: "go", side: "first", goSize: 19 },
  xiangqi: { game: "xiangqi", side: "first" },
};
const prefsOf = (c, v) => ({
  collapsed: false, tab: "game", mode: "play", level: "normal", adaptOffered: true, adaptSeen: true, talkLevel: "normal",
  game: c.game, motion: v === "less" ? "less" : MOTION, lighting: v === "unlit" ? "off" : LIT, sides: { gomoku: c.side, go: c.side, xiangqi: c.side }, goSize: c.goSize ?? 9,
  ...(c.limit ? { limit: { [c.game]: c.limit } } : {}),
  primerSeen: { xiangqi: true, go: true, gomoku: true },
});

const CAT = [
  [/^(FunctionCall|EvaluateScript|v8\.callFunction|V8\.Execute|TimerFire|FireAnimationFrame|RunMicrotasks|EventDispatch|v8\.run|FireIdleCallback)$/, "JS"],
  [/^(UpdateLayoutTree|RecalculateStyles)$/, "style"],
  [/^Layout$/, "layout"],
  [/^(PrePaint|Paint|PaintImage|RasterTask|UpdateLayer|Layerize|Commit|UpdateLayerTree|CompositeLayers)$/, "paint"],
  [/GC|BlinkGC/, "GC"],
  [/^(v8\.compile|CompileScript|v8\.compileModule|ParseHTML|v8\.produceCache|CacheScript)$/, "compile"],
  [/^(Decode|ImageDecodeTask|Decode Image)/, "decode"],
];

function analyze(events, win) {
  const names = new Map();
  for (const e of events) if (e.ph === "M" && e.name === "thread_name") names.set(`${e.pid}:${e.tid}`, e.args.name);
  const count = new Map();
  for (const e of events) {
    const k = `${e.pid}:${e.tid}`;
    if (names.get(k) === "CrRendererMain" && e.ph === "X") count.set(k, (count.get(k) ?? 0) + 1);
  }
  const main = [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
  const [mpid] = main.split(":");
  const xs = events.filter((e) => `${e.pid}:${e.tid}` === main && e.ph === "X" && typeof e.dur === "number");
  const [w0, w1] = win;
  const tasks = xs.filter((e) => (e.name === "RunTask" || e.name === "ThreadControllerImpl::RunTask") && e.ts + e.dur > w0 && e.ts < w1).sort((a, b) => a.ts - b.ts || b.dur - a.dur).filter((t, i, arr) => !arr.some((o, j) => j < i && o !== t && o.ts <= t.ts && o.ts + o.dur >= t.ts + t.dur));
  // GPU main thread
  const gpuKey = [...names].find(([k, n]) => n === "CrGpuMain")?.[0];
  const gpuTasks = gpuKey ? events.filter((e) => `${e.pid}:${e.tid}` === gpuKey && e.ph === "X" && e.dur > 16000 && e.ts > w0 && e.ts < w1 && e.name === "ThreadControllerImpl::RunTask") : [];
  const gpuTop = gpuKey ? (() => {
    const m = new Map();
    for (const e of events) if (`${e.pid}:${e.tid}` === gpuKey && e.ph === "X" && e.ts > w0 && e.ts < w1 && e.dur > 2000 && !/RunTask/.test(e.name)) m.set(e.name, (m.get(e.name) ?? 0) + e.dur);
    return [...m].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => [k, +(v / 1000).toFixed(1)]);
  })() : [];
  // 显卡主线程头 1.3 秒的时间花在什么名字底下（扣掉里面套着的，加起来就是忙的总数；带是谁派来的活）
  const gpuSelf = gpuKey ? (() => {
    const end = Math.min(w1, w0 + 1_300_000);
    const m = new Map();
    const stack = [];
    const close = (s) => m.set(s.name, (m.get(s.name) ?? 0) + Math.max(0, s.self));
    for (const e of events.filter((x) => `${x.pid}:${x.tid}` === gpuKey && x.ph === "X" && x.dur > 0 && x.ts < end && x.ts + x.dur > w0).sort((a, b) => a.ts - b.ts || b.dur - a.dur)) {
      while (stack.length && stack.at(-1).end <= e.ts) close(stack.pop());
      const d = Math.min(end, e.ts + e.dur) - Math.max(w0, e.ts);
      if (stack.length) stack.at(-1).self -= d;
      const from = e.args?.src_func ?? e.args?.src ?? "";
      stack.push({ name: `${e.name}${from ? ` ← ${from}` : ""}`, end: e.ts + e.dur, self: d });
    }
    while (stack.length) close(stack.pop());
    return [...m].map(([k, v]) => [k, +(v / 1000).toFixed(1)]).filter(([, v]) => v >= 3).sort((a, b) => b[1] - a[1]).slice(0, 14);
  })() : [];
  // samples
  const nodes = new Map();
  const samples = [];
  let pt = null;
  for (const e of events.filter((e) => (e.name === "Profile" || e.name === "ProfileChunk") && String(e.pid) === mpid).sort((a, b) => a.ts - b.ts)) {
    if (e.name === "Profile") { pt = e.args.data.startTime; continue; }
    const d = e.args.data ?? {};
    for (const n of d.cpuProfile?.nodes ?? []) nodes.set(n.id, n);
    const ids = d.cpuProfile?.samples ?? [];
    const dt = d.timeDeltas ?? [];
    for (let i = 0; i < ids.length; i++) { pt += dt[i] ?? 0; samples.push([pt, ids[i]]); }
  }
  const label = (n) => {
    const c = n.callFrame;
    const file = (c.url || "").split("/").pop();
    return `${c.functionName || "(anon)"}${file ? ` ${file}:${c.lineNumber + 1}` : ""}`;
  };
  function jsIn(t0, t1, nTop = 8) {
    const self = new Map(), chain = new Map(), incl = new Map();
    let prev = null;
    for (const [t, id] of samples) {
      if (t < t0 || t > t1) { prev = t; continue; }
      const w = prev === null ? 0 : Math.min(t - prev, 2000);
      prev = t;
      const n = nodes.get(id);
      if (!n) continue;
      const k = label(n);
      self.set(k, (self.get(k) ?? 0) + w);
      const up = [];
      const seen = new Set();
      for (let p = n; p; p = nodes.get(p.parent)) if (p.callFrame.url) { const l = label(p); if (up.length < 7) up.push(l); if (!seen.has(l)) { seen.add(l); incl.set(l, (incl.get(l) ?? 0) + w); } }
      const ck = up.join(" <- ");
      if (ck) chain.set(ck, (chain.get(ck) ?? 0) + w);
    }
    const top = (m, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => [k, +(v / 1000).toFixed(1)]);
    return { self: top(self, nTop), incl: top(incl, 25), chains: top(chain, 5) };
  }
  function breakdown(task) {
    const t0 = task.ts, t1 = task.ts + task.dur;
    const inner = xs.filter((e) => e !== task && e.ts >= t0 && e.ts + e.dur <= t1).sort((a, b) => a.ts - b.ts || b.dur - a.dur);
    const out = {}, byName = {};
    let end = -1;
    for (const e of inner) {
      const c = CAT.find(([re]) => re.test(e.name))?.[1];
      byName[e.name] = (byName[e.name] ?? 0) + e.dur;
      if (!c || e.ts < end) continue;
      out[c] = (out[c] ?? 0) + e.dur;
      end = e.ts + e.dur;
    }
    const fire = inner.filter((e) => /^(TimerFire|FireAnimationFrame|EventDispatch|FunctionCall|FireIdleCallback)$/.test(e.name) && e.dur > 3000).slice(0, 6)
      .map((e) => `${e.name}${e.args?.data?.type ? "(" + e.args.data.type + ")" : ""}${e.args?.data?.functionName ? " " + e.args.data.functionName : ""}${e.args?.data?.url ? " " + String(e.args.data.url).split("/").pop() + ":" + e.args.data.lineNumber : ""} ${(e.dur / 1000).toFixed(1)}`);
    return {
      parts: Object.fromEntries(Object.entries(out).map(([k, v]) => [k, +(v / 1000).toFixed(1)])),
      names: Object.entries(byName).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, v]) => [k, +(v / 1000).toFixed(1)]),
      fire,
      js: jsIn(t0, t1),
    };
  }
  const long = tasks.filter((t) => t.dur > 50000).map((t) => ({ atMs: Math.round((t.ts - w0) / 1000), ms: +(t.dur / 1000).toFixed(1), ...breakdown(t) }));
  const totalBusy = tasks.reduce((s, t) => s + t.dur, 0) / 1000;
  const blocked = tasks.reduce((s, t) => s + Math.max(0, t.dur - 50000), 0) / 1000;
  // whole window totals by category
  const whole = { JS: 0, style: 0, layout: 0, paint: 0, GC: 0, compile: 0, decode: 0 };
  for (const t of tasks) { const b = breakdown(t).parts; for (const [k, v] of Object.entries(b)) whole[k] = +(whole[k] + v).toFixed(1); }
  // GPU main thread busy ms per 100 ms bin after the click (top-level RunTask only)
  const gpu100 = new Array(Math.ceil((w1 - w0) / 100000)).fill(0);
  if (gpuKey) {
    const runs = events.filter((e) => `${e.pid}:${e.tid}` === gpuKey && e.ph === "X" && typeof e.dur === "number" && /RunTask/.test(e.name)).sort((a, b) => a.ts - b.ts || b.dur - a.dur);
    let end = -1;
    for (const e of runs) {
      if (e.ts < end) continue;
      end = e.ts + e.dur;
      for (let t = Math.max(e.ts, w0); t < Math.min(end, w1); ) {
        const bin = Math.floor((t - w0) / 100000);
        const binEnd = w0 + (bin + 1) * 100000;
        const seg = Math.min(end, w1, binEnd) - t;
        gpu100[bin] += seg / 1000;
        t += seg;
      }
    }
  }
  let dawn = 0, endRaster = 0;
  for (const e of events) { if (e.ph !== "X" || typeof e.dur !== "number" || e.ts < w0 || e.ts > w1) continue; if (e.name === "DawnPlatformImpl::RunWorkerTask") dawn += e.dur; if (e.name === "RasterDecoderImpl::DoEndRasterCHROMIUM::Flush") endRaster += e.dur; }
  // 显卡现编的管线（--pipes）：窗口里开始的、5 毫秒以上的
  const pipes = PIPES ? events.filter((e) => e.ph === "X" && e.ts >= w0 && e.ts < w1 && e.dur > (GRAPHITE ? 0 : 5000) && /Pipeline|CompileShader|D3DCompile|[Ll]inkProgram|compileToBinary/.test(e.name) && !/PipelineReporter|Graphics\.Pipeline/.test(e.name)).sort((a, b) => a.ts - b.ts).map((e) => ({ atMs: Math.round((e.ts - w0) / 1000), ms: Math.round(e.dur / 1000), name: e.name, what: String(e.args?.label ?? e.args?.name ?? JSON.stringify(e.args ?? {})).slice(0, 400) })) : [];
  // 真的上屏的帧：PipelineReporter 一对 b / e，e 的时间就是上屏那一刻
  const begun = new Map();
  const shown = [];
  for (const e of events.filter((x) => x.name === "PipelineReporter" && /^[be]$/.test(x.ph)).sort((a, b) => a.ts - b.ts)) {
    const k = `${e.pid}:${e.id2?.local ?? e.id}`;
    if (e.ph === "b") begun.set(k, e.args?.chrome_frame_reporter?.state ?? e.args?.frame_reporter?.state ?? "");
    else if (/PRESENTED/.test(begun.get(k) ?? "")) shown.push(e.ts);
  }
  shown.sort((a, b) => a - b);
  const screen = { n: 0, worst: 0, at: 0, jank: 0 };
  for (let i = 1; i < shown.length; i++) {
    if (shown[i] <= w0 || shown[i - 1] >= w1) continue;
    // 点以前停着不出新帧不算卡：从点下去那一刻起算
    const gap = (shown[i] - Math.max(w0, shown[i - 1])) / 1000;
    screen.n++;
    screen.jank += Math.max(0, gap - 16.7);
    if (gap > screen.worst) { screen.worst = Math.round(gap); screen.at = Math.round((Math.max(w0, shown[i - 1]) - w0) / 1000); }
  }
  screen.jank = Math.round(screen.jank);
  return { screen, pipes, dawn: Math.round(dawn / 1000), endRaster: Math.round(endRaster / 1000), gpu100: gpu100.map((v) => Math.round(v)), long, totalBusy: +totalBusy.toFixed(1), blocked: +blocked.toFixed(1), whole, js: jsIn(w0, w1, 15), gpuLong: gpuTasks.map((e) => ({ atMs: Math.round((e.ts - w0) / 1000), ms: +(e.dur / 1000).toFixed(1) })), gpuTop, gpuSelf };
}

const results = [];
let renderer = null;
for (const [vw, vh] of SIZES)
  for (const cname of CASES)
    for (let r = 0; r < ROUNDS; r++) for (const variant of VARIANTS) {
      const c = CASE[cname];
      const B = GRAPHITE ? await launchGraphite() : UDD ? await launchUdd() : await launchBrowser(chromium, { lit: true });
      renderer ??= B.renderer;
      const page = await B.browser.newPage({ viewport: { width: vw, height: vh }, deviceScaleFactor: DPR });
      if (UDD) await page.setViewportSize({ width: vw, height: vh });
      page.on("pageerror", (e) => console.error(cname, "pageerror:", e.message));
      const enter = async () => {
        await page.goto(variant === "old" ? oldSite.base : base);
        await page.waitForFunction(() => !!window.__deliver);
        await page.evaluate((p) => window.__deliver({ type: "prefs", prefs: p, talkLevel: "normal" }), prefsOf(c, variant));
      };
      await enter();
      if (variant === "reload") {
        await page.waitForTimeout(WAIT);
        await page.click("#sheet-go");
        await page.waitForTimeout(4000);
        await enter();
      }
      if (cutCss(variant)) await page.addStyleTag({ content: cutCss(variant) });
      await page.evaluate(() => document.fonts.ready);
      const mode = await page.evaluate(() => window.__boardGamesLighting?.info?.()?.mode ?? window.__boardGamesLighting?.mode ?? null);
      for (const phase of ["cold", "warm"]) {
        if (phase === "warm") {
          // back to the new-game page: 鏂板眬 (confirm resign if asked)
          await page.click("#menubtn");
          await page.waitForTimeout(250);
          await page.click('#menu [data-go="new"]');
          await page.waitForTimeout(300);
          if (await page.isVisible("#confirm-yes")) await page.click("#confirm-yes");
          await page.waitForTimeout(500);
        }
        await page.waitForTimeout(WAIT);
        const ok = await page.isVisible("#sheet-go");
        if (!ok) { console.error(cname, phase, "#sheet-go not visible"); break; }
        await page.evaluate(() => {
          const st = (window.__perf = { frames: [] });
          let last = performance.now();
          st.lit = [];
          let lw = -1, lh = -1;
          const f = (now) => { st.frames.push({ gap: now - last, at: now }); last = now; const c = document.getElementById("lit"); if (c && (c.width !== lw || c.height !== lh)) { lw = c.width; lh = c.height; st.lit.push({ at: now, w: lw, h: lh }); } if (!st.stop) requestAnimationFrame(f); };
          requestAnimationFrame(f);
          window.__loaf.length = 0;
          window.__clickAt = null;
          addEventListener("pointerdown", (e) => { window.__clickAt ??= e.timeStamp; }, { capture: true, once: true });
        });
        if (PRE) await page.evaluate(PRE);
        await B.browser.startTracing(page, { categories: CATS.split(",") });
        await page.evaluate(() => performance.mark("qp-sync"));
        await page.waitForTimeout(700);
        await page.click("#sheet-go");
        await page.waitForTimeout(3200);
        await page.evaluate(() => (window.__perf.stop = true));
        const buf = await B.browser.stopTracing();
        const tag = `${TAG}-${vw}x${vh}-${cname}${variant === "base" ? "" : `-no_${variant}`}-${phase}-r${r + 1}`;
        if (SAVE_TRACE) writeFileSync(join(OUT, `${tag}.trace.json`), buf);
        const trace = JSON.parse(buf.toString());
        const events = trace.traceEvents ?? trace;
        const sync = events.find((e) => e.name === "qp-sync");
        const st = await page.evaluate(() => ({ sync: performance.getEntriesByName("qp-sync").at(-1).startTime, click: window.__clickAt, frames: window.__perf.frames, lit: window.__perf.lit, loaf: window.__loaf }));
        const off = sync.ts / 1000 - st.sync; // trace ms = perf ms + off
        const c0 = st.click;
        const rb = await page.evaluate(() => globalThis.__rbLog ?? []);
        if (process.env.RBLOG) console.log("sp", JSON.stringify((await page.evaluate(() => globalThis.__spLog ?? [])).map((x) => ({ t: Math.round(x.t - c0), a: x.async ? 1 : 0, k: x.keys.map((k) => k.replace(/\[.*\]/, "T")) })).filter((x) => x.t > -1500), null, 0));
        if (process.env.RBLOG) console.log("rb", JSON.stringify(rb.filter((x) => x.t > c0 - 800).map((x) => [Math.round(x.t - c0), x.tries, x.calmTries, x.n])));
        const fr = st.frames.filter((f) => f.at > c0 && f.at <= c0 + 3000);
        let worst = { gap: 0, at: 0 };
        for (const f of fr) if (f.gap > worst.gap) worst = f;
        const an = analyze(events, [(c0 + off) * 1000, (c0 + 3000 + off) * 1000]);
        const loaf = st.loaf.filter((l) => l.t + l.d > c0 && l.t < c0 + 3000 && l.d > 50).map((l) => ({ atMs: Math.round(l.t - c0), ms: Math.round(l.d), block: Math.round(l.block), scripts: l.scripts.filter((s) => s.d > 5).sort((a, b) => b.d - a.d).slice(0, 6).map((s) => `${Math.round(s.d)}ms ${s.inv2}:${s.inv} ${s.fn || ""} ${s.src}${s.layout > 1 ? " forcedLayout " + Math.round(s.layout) : ""}`) }));
        const row = {
          tag, size: `${vw}x${vh}`, case: cname, variant, phase, round: r + 1, litMode: mode,
          frames: fr.length, worstMs: +worst.gap.toFixed(1), worstAtMs: Math.round(worst.at - worst.gap - c0),
          over50: fr.filter((f) => f.gap > 50).length, jankMs: +fr.reduce((s, f) => s + Math.max(0, f.gap - 16.7), 0).toFixed(0),
          gaps: fr.filter((f) => f.gap > 34).map((f) => [Math.round(f.at - f.gap - c0), Math.round(f.gap)]),
          ...an, loaf, litSizes: st.lit.filter((l) => l.at > c0).map((l) => [Math.round(l.at - c0), l.w, l.h]),
        };
        results.push(row);
        console.log(`   gpu100 ${row.gpu100.slice(0, 30).join(" ")} | lit resizes ${JSON.stringify(row.litSizes)}`);
        console.log(`   dawn ${row.dawn} endRaster ${row.endRaster} | 上屏 ${row.screen.n} 帧，最长间隔 ${row.screen.worst}ms @${row.screen.at}，卡顿合计 ${row.screen.jank}`);
        console.log(`${tag}: frames ${row.frames} worst ${row.worstMs}ms @${row.worstAtMs} >50:${row.over50} jank ${row.jankMs} busy ${row.totalBusy} blocked ${row.blocked} long ${row.long.map((l) => `${l.ms}@${l.atMs}`).join(",")}`);
        if (PIPES) for (const [k, v] of row.gpuSelf) console.log(`   显卡主线程 ${v}ms ${k}`);
        if (PIPES && row.gpuLong.length) console.log(`   显卡长任务 ${row.gpuLong.map((g) => `${g.ms}@${g.atMs}`).join(" ")}`);
        for (const q of row.pipes) console.log(`   编管线 @${q.atMs} ${q.ms}ms ${q.name} ${q.what}`);
        for (const l of row.long) console.log(`   ${l.ms}ms @${l.atMs} ${JSON.stringify(l.parts)} | ${l.js.self.slice(0, 4).map(([k, v]) => `${k} ${v}`).join("; ")}`);
      }
      await page.close();
      await B.browser.close();
    }
server.close();
oldSite?.server.close();
if (VARIANTS.length > 1 || CASES.length > 1) {
  const mid = (a) => { const b = [...a].sort((x, y) => x - y), h = b.length >> 1; return Math.round(b.length % 2 ? b[h] : (b[h - 1] + b[h]) / 2); };
  const show = (a) => `${mid(a)}(${Math.round(Math.min(...a))}–${Math.round(Math.max(...a))})`;
  console.log("\n上屏最长间隔 / 上屏卡顿合计 / 最卡一帧(rAF) / 头 1.3 秒显卡忙 / 现编着色器（毫秒，中位数(最小–最大)）");
  for (const phase of ["cold", "warm"]) for (const cname of CASES) for (const v of VARIANTS) {
    const g = results.filter((x) => x.case === cname && x.variant === v && x.phase === phase);
    if (g.length) console.log(`  ${phase} ${cname} ${v}: ${[g.map((x) => x.screen.worst), g.map((x) => x.screen.jank), g.map((x) => x.worstMs), g.map((x) => x.gpu100.slice(0, 13).reduce((s, n) => s + n, 0)), g.map((x) => x.dawn)].map(show).join(" / ")}`);
  }
}
writeFileSync(join(OUT, `${TAG}-summary.json`), JSON.stringify({ renderer, dpr: DPR, wait: WAIT, results }, null, 2));
console.log("renderer", renderer);

