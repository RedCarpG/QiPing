// @ts-check
// 开局耗时记录：按一下 Ctrl+Alt+L 开始记（这次打开窗口里一直记着），之后每次点「开始」量 OPEN_PROBE_MS：
// 主线程堵了多久、画面掉了几帧、光照层重算了几遍；再按 Ctrl+Alt+L 把最近几局的数复制出来（一局一行），拿去对照着找开局卡在哪。
// 不发到任何地方，只在内存里留最近 KEEP 局；没开着、不在量的时候什么都不挂（没有 rAF、观察器）。

/** 点了「开始」以后量多久（毫秒）：滑完、镜头收回都在里面。 */
export const OPEN_PROBE_MS = 5000;
/** 留最近几局。 */
const KEEP = 8;
/** 两帧隔多久算掉帧（毫秒）。 */
const DROP_MS = 34;
/** 每局留几帧最卡的。 */
const WORST_FRAMES = 4;

/**
 * 一串帧间隔的统计：帧数、掉帧数、最长一帧、第 95 百分位。
 * @param {number[]} gaps
 */
export function frameStats(gaps) {
  const s = [...gaps].sort((a, b) => a - b);
  const p95 = s.length ? s[Math.min(s.length - 1, Math.floor(s.length * 0.95))] : 0;
  return { frames: gaps.length, drops: gaps.filter((g) => g > DROP_MS).length, worst: s.length ? s[s.length - 1] : 0, p95 };
}

/**
 * 一局写成一行。
 * @param {Record<string, any>} r
 */
export function probeLine(r) {
  const n = (/** @type {number} */ v) => Math.round(v);
  return [
    `${r.at} ${r.kind} 光影${r.lit}${r.quality ? `/${r.quality}` : ""} 动效${r.motion} ${r.w}x${r.h}@${r.dpr}`,
    `点下去同步${n(r.sync)}ms`,
    `到滑起来${r.toSlide == null ? "-" : n(r.toSlide)}ms`,
    `滑${r.slide == null ? "-" : n(r.slide)}ms`,
    `帧${r.frames} 掉${r.drops} 最长${n(r.worst)}ms p95 ${n(r.p95)}ms`,
    `长任务${r.long} 共${n(r.longMs)}ms 最长${n(r.longMax)}ms`,
    `光照合成${r.composes}次${r.composeMs < 0 ? "?" : n(r.composeMs)}ms 重画${r.renders}次${r.renderMs < 0 ? "?" : n(r.renderMs)}ms 小图${r.sprites}`,
    ...(r.worstFrames?.length ? [`最卡几帧 ${r.worstFrames.map((/** @type {{ text: string }} */ f) => f.text).join("；")}`] : []),
  ].join(" | ");
}

/**
 * 一帧长帧（long-animation-frame）写成一段：多长、样式排版多久、最费时的几段脚本（函数名@文件:位置 时长）。
 * @param {any} e PerformanceLongAnimationFrameTiming
 * @param {number} [most] 写几段脚本
 */
export function loafText(e, most = 3) {
  const n = (/** @type {number} */ v) => Math.round(v);
  const layout = e.styleAndLayoutStart ? n(e.startTime + e.duration - e.styleAndLayoutStart) : 0;
  const scripts = [...(e.scripts ?? [])]
    .sort((a, b) => b.duration - a.duration)
    .slice(0, most)
    .map((s) => `${s.sourceFunctionName || s.invoker || "?"}@${String(s.sourceURL || "").split("/").pop()}:${s.sourceCharPosition ?? "?"} ${n(s.duration)}ms`);
  return `${n(e.duration)}ms（排版绘制${layout}ms）${scripts.length ? ` 脚本 ${scripts.join("，")}` : ""}`;
}

/**
 * 往 top 里放一帧：只留最长的 WORST_FRAMES 帧（按时长排），每帧写两段最费时的脚本。
 * @param {{ ms: number, text: string }[]} top @param {any} e
 */
function keepWorst(top, e) {
  if (top.length >= WORST_FRAMES && e.duration <= top[top.length - 1].ms) return;
  top.push({ ms: e.duration, text: loafText(e, 2) });
  top.sort((a, b) => b.ms - a.ms);
  top.length = Math.min(top.length, WORST_FRAMES);
}

/** 开窗那一段只看页面起来后的这么久（毫秒）。 */
export const BOOT_MS = 20_000;

/**
 * 开窗那一段写成一行：页面起来多久能挑（入场摆好）、入场收走在多久；这段里的长任务、最卡几帧；窗口大小变了几次、各在多久变成多大。
 * @param {Record<string, any>} b
 */
export function bootLine(b) {
  const n = (/** @type {number} */ v) => Math.round(v);
  const at = (/** @type {number | null} */ v) => (v == null ? "-" : `${n(v)}ms`);
  const sizes = (b.sizes ?? []).map((/** @type {{ t: number, w: number, h: number, dpr: number }} */ z) => `${n(z.t)}ms ${n(z.w)}x${n(z.h)}@${Math.round(z.dpr * 100) / 100}`);
  return [
    `开窗 ${b.from ?? ""}`.trim(),
    `摆好${at(b.ready)} 入场收走${at(b.gone)}`,
    `长任务${b.long} 共${n(b.longMs)}ms 最长${n(b.longMax)}ms`,
    `窗口大小${sizes.length ? `变了${Math.max(0, sizes.length - 1)}次：${sizes.join("，")}` : "没记到"}`,
    ...(b.worstFrames?.length ? [`最卡几帧 ${b.worstFrames.map((/** @type {{ text: string }} */ f) => f.text).join("；")}`] : []),
  ].join(" | ");
}

/**
 * @param {{ info: () => Record<string, any>, lit: () => Record<string, number> | null }} o
 *   info：这一局的棋种、光影、动效、窗口大小；lit：光照层的累计数（feel-lighting 的 stats()，没有光照层回 null）
 */
export function createOpenProbe({ info, lit }) {
  /** @type {Record<string, any>[]} */
  const done = [];
  /** @type {null | { t0: number, rec: Record<string, any>, gaps: number[], last: number, raf: number, obs: PerformanceObserver | null, loaf: PerformanceObserver | null, lit0: Record<string, number> | null, timer: any }} */
  let run = null;
  let on = false;
  /** 开窗那一段（buffered：页面起来到现在的也拿得到；过了 BOOT_MS 就不看了）。 @type {Record<string, any>} */
  const boot = { ready: null, gone: null, long: 0, longMs: 0, longMax: 0, worstFrames: [] };
  const bootObs = [];
  try {
    const lo = new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        if (e.startTime > BOOT_MS) continue;
        boot.long++;
        boot.longMs += e.duration;
        boot.longMax = Math.max(boot.longMax, e.duration);
      }
    });
    lo.observe({ type: "longtask", buffered: true });
    bootObs.push(lo);
  } catch {
    // 不认 longtask 的就不记
  }
  try {
    const fo = new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        if (e.startTime > BOOT_MS) continue;
        keepWorst(boot.worstFrames, e);
      }
    });
    fo.observe({ type: "long-animation-frame", buffered: true });
    bootObs.push(fo);
  } catch {
    // 不认 long-animation-frame 的就不记
  }
  if (bootObs.length) setTimeout(() => bootObs.forEach((o) => o.disconnect()), Math.max(0, BOOT_MS - performance.now()) + 1000);

  function finish() {
    if (!run) return;
    const r = run;
    run = null;
    cancelAnimationFrame(r.raf);
    clearTimeout(r.timer);
    r.obs?.disconnect();
    r.loaf?.disconnect();
    const l1 = lit();
    const d = (/** @type {string} */ k) => (l1 && r.lit0 ? (l1[k] ?? 0) - (r.lit0[k] ?? 0) : 0);
    Object.assign(r.rec, frameStats(r.gaps), { composes: d("composes"), composeMs: d("composeMs"), renders: d("renders"), renderMs: d("renderMs"), sprites: d("sprites") });
    done.push(r.rec);
    if (done.length > KEEP) done.shift();
  }

  return {
    /** 点了「开始」（同步的那一段跑之前叫）。 */
    start() {
      if (!on) return;
      finish();
      const t0 = performance.now();
      const d = new Date();
      const p = (/** @type {number} */ v) => String(v).padStart(2, "0");
      /** @type {Record<string, any>} */
      const rec = { at: `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`, ...info(), sync: 0, toSlide: null, slide: null, long: 0, longMs: 0, longMax: 0 };
      /** @type {PerformanceObserver | null} */
      let obs = null;
      /** @type {PerformanceObserver | null} */
      let loaf = null;
      try {
        // 留最长的 WORST_FRAMES 帧（按时长排），每帧写两段最费时的脚本
        rec.worstFrames = [];
        loaf = new PerformanceObserver((list) => {
          for (const e of list.getEntries()) keepWorst(rec.worstFrames, e);
        });
        loaf.observe({ type: "long-animation-frame" });
      } catch {
        loaf = null;
      }
      try {
        obs = new PerformanceObserver((list) => {
          for (const e of list.getEntries()) {
            rec.long++;
            rec.longMs += e.duration;
            rec.longMax = Math.max(rec.longMax, e.duration);
          }
        });
        obs.observe({ type: "longtask" });
      } catch {
        obs = null;
      }
      run = { t0, rec, gaps: [], last: t0, raf: 0, obs, loaf, lit0: lit(), timer: setTimeout(finish, OPEN_PROBE_MS) };
      const tick = (/** @type {number} */ now) => {
        if (!run) return;
        run.gaps.push(now - run.last);
        run.last = now;
        run.raf = requestAnimationFrame(tick);
      };
      run.raf = requestAnimationFrame(tick);
    },
    /** 点下去那一段同步的跑完了。 */
    synced() {
      if (run) run.rec.sync = performance.now() - run.t0;
    },
    /** 棋盘真开始滑（board-slide 的 onSlidePlay）。 */
    slid() {
      if (run && run.rec.toSlide == null) run.rec.toSlide = performance.now() - run.t0;
    },
    /** 滑完了。 */
    landed() {
      if (run && run.rec.toSlide != null && run.rec.slide == null) run.rec.slide = performance.now() - run.t0 - run.rec.toSlide;
    },
    /** 开着没有（按过 Ctrl+Alt+L）。 */
    get on() {
      return on;
    },
    /** 开始记。 */
    enable() {
      on = true;
    },
    /** 开窗那一段到了哪一步：ready 入场摆好（能挑、或马上淡掉），gone 入场收走。只记第一次。 @param {"ready" | "gone"} k */
    bootMark(k) {
      if (boot[k] == null) boot[k] = performance.now();
    },
    /** 开窗那一段一行（sizes：窗口大小每次变的时刻和大小，stage.js 记的；from：从哪开的）。 @param {{ sizes?: any[], from?: string }} [more] */
    bootLine(more = {}) {
      return bootLine({ ...boot, ...more });
    },
    /** 最近几局，一局一行（量着的那一局先收掉）。 */
    lines() {
      finish();
      return done.map(probeLine);
    },
  };
}
