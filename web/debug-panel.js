// @ts-check
// 调试页（docs/board-games/debug-mode.md §15.4、docs/board-games-ui.md「调试页」）：侧边栏「调试」那一页，
// 设置里的调试开关打开以后才有的四块——跳到场景、光和天气、播一遍、看数。main.js 在调试打开时才 import 这个文件、mount；
// 关掉时 destroy（光回到实际、停掉量帧和刷新数的计时器、清空这一块），调试关着页面上不多跑任何东西。
// 局面都从共用场景库（web/debug-scenes.js）拿。调试局照调试模式的规矩：对局记录标「调试」，不进棋缘、不算水平。

import { REPLAYS, SCENES, actScene, sayOf, setScene } from "./debug-scenes.js";

/** 时间那一排：[按钮上的字, phase]（0 白天 … 1 夜里；黄昏分三档）。 */
export const PHASES = [
  ["白天", 0],
  ["黄昏 1", 0.25],
  ["黄昏 2", 0.5],
  ["黄昏 3", 0.75],
  ["夜里", 1],
];
/** 天气那一排：[按钮上的字, weather]。 */
export const WEATHERS = [
  ["晴", "clear"],
  ["阴", "cloudy"],
  ["雨", "rain"],
  ["雷雨", "storm"],
  ["雪", "snow"],
];
/** 看数：量多久里最长的一帧（毫秒）。 */
export const FRAME_WINDOW = 10_000;
/** 看数多久刷新一次（毫秒；这一节收起、窗口藏起来时不刷）。 */
export const TICK_MS = 1000;
/** 「播一遍 ▸ 曲」：[按钮上的字, 那一组（web/music.js 的 TRACKS；"real" 跟着时辰）]。白天、夜里是五子棋、围棋共用的两组。 */
export const MUSIC_LISTS = [
  ["白天", "day"],
  ["夜里", "night"],
  ["象棋白天", "xq-day"],
  ["象棋夜里", "xq-night"],
  ["跟着时辰", "real"],
];
/** 「播一遍」：摆好以后等这么久再走那一步（新局笺收起、棋盘从糊到清那一下过去）。 */
export const ACT_DELAY = 500;

const PHASE_NAME = (p) => (p <= 0 ? "白天" : p >= 1 ? "夜里" : `黄昏 ${Math.min(3, Math.max(1, Math.round(p * 4)))}`);
const WEATHER_NAME = Object.fromEntries(WEATHERS.map(([t, w]) => [w, t]));

/**
 * @param {HTMLElement} root 侧边栏「调试」那一页里的空 div（#debug-tools）
 * @param {{
 *   stage: HTMLElement,                  // 「她走」那一行字放在哪（棋盘那一栏）
 *   lighting: import("./feel-lighting.js").Lighting,
 *   feel: { spinning(): boolean, ticks(): number, gaps?(): { at: number, ms: number }[] },
 *   api: () => import("./debug-scenes.js").SceneApi,
 *   soundOn: () => boolean,
 *   replayed?: () => void,              // 「播一遍」走完那一步以后：等动画停了把原来那几盘摆回去
 *   rehearse?: () => void,              // 「播一遍」摆局面之前：这一盘不发对局消息给插件（不说话、不记对局、不报事迹）
 *   onScene?: () => void,                // 摆好一个场景以后（main.js：窄窗口收起抽屉，看得见棋盘）
 *   pin?: (dir: "up" | "down") => void,  // 「播一遍 ▸ 定品」：升品 / 降品，交给插件（debug-pin）
 *   rites?: { greet(): void, seal(): void }, // 「播一遍 ▸ 仪式」：盘中的「请」、棋缘手卷上落款盖印
 *   music?: { force(k: string | null): void, forced(): string | null, on(): boolean }, // 「播一遍 ▸ 曲」：临时指定放哪一组（不改设置）
 *   timer?: (f: () => void, ms: number) => any,
 *   clearTimer?: (id: any) => void,
 *   every?: (f: () => void, ms: number) => any,
 *   stopEvery?: (id: any) => void,
 * }} ctx
 */
export function mountDebugPanel(root, ctx) {
  const doc = root.ownerDocument;
  const timer = ctx.timer ?? ((f, ms) => setTimeout(f, ms));
  const clearTimer = ctx.clearTimer ?? ((id) => clearTimeout(id));
  const every = ctx.every ?? ((f, ms) => setInterval(f, ms));
  const stopEvery = ctx.stopEvery ?? ((id) => clearInterval(id));
  const el = (tag, cls, text) => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const chip = (text, data) => {
    const b = el("button", "chip", text);
    b.type = "button";
    for (const [k, v] of Object.entries(data)) b.dataset[k] = v;
    return b;
  };
  const block = (title, id) => {
    const d = el("div", "dbg-block");
    d.id = id;
    d.append(el("div", "lbl", title));
    root.append(d);
    return d;
  };
  const row = (parent, label) => {
    const r = el("div", "dbg-row");
    if (label) r.append(el("span", "dbg-k", label));
    const c = el("div", "chips");
    r.append(c);
    parent.append(r);
    return c;
  };

  // —— 跳到场景 ——
  const jump = block("跳到场景（Scene）", "dbg-scenes");
  const groups = [...new Set(SCENES.map((s) => s.group))];
  for (const g of groups) {
    const c = row(jump, g);
    for (const s of SCENES.filter((x) => x.group === g)) c.append(chip(s.label, { scene: s.name }));
  }
  jump.append(el("div", "note", "摆好以后她先不动。调试局照样记进对局记录（标「调试」），不算棋缘、不算水平。"));

  // 摆好以后的那一行字：放在棋盘那一栏上沿下面（窄窗口抽屉收起来也看得见），「她走」的场景带一个按钮
  const say = el("p", "ktip dbg-say");
  say.id = "dbg-say";
  say.setAttribute("role", "status");
  say.hidden = true;
  const sayText = el("span");
  const herBtn = el("button", "link", "她走");
  herBtn.type = "button";
  const sayClose = el("button", "link", "收起");
  sayClose.type = "button";
  say.append(sayText, herBtn, sayClose);
  ctx.stage.append(say);
  /** @type {import("./debug-scenes.js").Scene | null} */
  let current = null;
  let actT = 0;
  function showSay(s) {
    current = s;
    sayText.textContent = sayOf(s);
    herBtn.hidden = s.next !== "her";
    say.hidden = false;
  }
  function place(s) {
    if (actT) clearTimer(actT);
    actT = 0;
    setScene(s, ctx.api());
    ctx.onScene?.();
  }
  jump.addEventListener("click", (e) => {
    const b = /** @type {HTMLElement} */ (e.target).closest?.("[data-scene]");
    const s = b && SCENES.find((x) => x.name === b.dataset.scene);
    if (!s) return;
    place(s);
    showSay(s);
  });
  herBtn.addEventListener("click", () => {
    if (current?.next === "her") actScene(current, ctx.api());
    say.hidden = true;
  });
  sayClose.addEventListener("click", () => (say.hidden = true));

  // —— 光和天气 ——
  const light = block("光和天气（Light）", "dbg-light");
  const seg = (labelId, label, items, key) => {
    const r = el("div", "dbg-row");
    const k = el("span", "dbg-k", label);
    k.id = labelId;
    const s = el("div", "seg wrap");
    s.setAttribute("role", "radiogroup");
    s.setAttribute("aria-labelledby", labelId);
    for (const [t, v] of items) {
      const b = el("button", "", t);
      b.type = "button";
      b.setAttribute("role", "radio");
      b.dataset[key] = String(v);
      s.append(b);
    }
    r.append(k, s);
    light.append(r);
    return s;
  };
  const phaseSeg = seg("dbg-lbl-phase", "时间", PHASES, "phase");
  const weatherSeg = seg("dbg-lbl-weather", "天气", WEATHERS, "weather");
  const lightActs = row(light, "");
  // 大风：叠在哪种天气上都行（树影摇得大，「环境」有风声）；再点一下收起
  const galeChip = chip("大风", { act: "wind" });
  lightActs.append(galeChip, chip("来只鸟", { act: "bird" }), chip("马上闪一次", { act: "flash" }), chip("照实际", { act: "real" }));
  const lightNote = el("div", "note");
  lightNote.id = "dbg-light-note";
  light.append(lightNote);
  const L = ctx.lighting;
  /** 现在的光（指定着的，或者照实际的）。 */
  const skyNow = () => L.forced() ?? L.sky() ?? { phase: 0, weather: "clear" };
  function renderLight(extra = "") {
    const f = L.forced();
    for (const b of phaseSeg.querySelectorAll("button")) setOn(b, !!f && Number(b.dataset.phase) === f.phase);
    for (const b of weatherSeg.querySelectorAll("button")) setOn(b, !!f && b.dataset.weather === f.weather);
    setOn(galeChip, !!f?.wind);
    const s = L.sky();
    const now = s ? `${PHASE_NAME(s.phase)} · ${WEATHER_NAME[s.weather] ?? s.weather}${s.wind ? " · 大风" : ""}` : "光影关着";
    const off = L.mode() !== "gl" ? "光照层没开（光影「关」，或者没有显卡在走老画法），换了也看不出来。" : "";
    lightNote.textContent = `现在：${now}${f ? "（临时指定，不改设置；关掉调试或点「照实际」就回去）" : "（照实际）"}。${off}${extra}`;
  }
  phaseSeg.addEventListener("click", (e) => {
    const b = /** @type {HTMLElement} */ (e.target).closest?.("[data-phase]");
    if (!b) return;
    L.force({ phase: Number(b.dataset.phase), weather: skyNow().weather, wind: skyNow().wind });
    renderLight();
  });
  weatherSeg.addEventListener("click", (e) => {
    const b = /** @type {HTMLElement} */ (e.target).closest?.("[data-weather]");
    if (!b) return;
    L.force({ phase: skyNow().phase, weather: /** @type {string} */ (b.dataset.weather) /* 按 [data-weather] 找到的，一定有 */, wind: skyNow().wind });
    renderLight();
  });
  lightActs.addEventListener("click", (e) => {
    const b = /** @type {HTMLElement} */ (e.target).closest?.("[data-act]");
    if (!b) return;
    if (b.dataset.act === "wind") {
      const s = skyNow();
      L.force({ phase: s.phase, weather: s.weather, wind: s.wind ? null : true });
      return renderLight();
    }
    if (b.dataset.act === "bird") {
      // 鸟只在晴、阴的白天来：不是就先换成晴天白天
      const s = skyNow();
      if (!(s.phase < 0.5) || (s.weather !== "clear" && s.weather !== "cloudy")) L.force({ phase: 0, weather: "clear", wind: s.wind });
      const ok = L.birdNow?.();
      return renderLight(ok ? "" : "没来：要走光照层、动效「正常」、窗口看得见、新局笺没开；刚来过一趟的等它飞走。");
    }
    if (b.dataset.act === "real") {
      L.force(null);
      return renderLight();
    }
    // 闪电只在雷雨时有：不是雷雨先换成雷雨（时间照现在的）
    if (skyNow().weather !== "storm") L.force({ phase: skyNow().phase, weather: "storm", wind: skyNow().wind });
    const before = L.overlays().flashes;
    L.flashNow();
    renderLight(L.overlays().flashes > before ? "" : "没闪：要走光照层、动效不是「关」、窗口看得见。");
  });

  // —— 播一遍 ——
  const play = block("播一遍（Replay）", "dbg-replay");
  for (const [label, items] of REPLAYS) {
    const c = row(play, label);
    for (const [t, name] of items) c.append(chip(t, { replay: name }));
  }
  // 仪式：不摆局面，只把那一下再播一遍（不改看过没看过、今天开没开过）
  if (ctx.rites) {
    const c = row(play, "仪式");
    c.append(chip("请", { rite: "greet" }), chip("落款", { rite: "seal" }));
  }
  // 定品（docs/board-games/gufeng-refs.md §2）：升品照真的来一遍（她说一句、响一声短句、棋缘页的印换掉），降品只把印退一品
  if (ctx.pin) {
    const c = row(play, "定品");
    c.append(chip("升品", { pin: "up" }), chip("降品", { pin: "down" }));
  }
  // 曲（web/music.js）：临时指定一组、马上换，不用等到天黑；不改设置，「跟着时辰」或关掉调试就回去
  /** @type {HTMLElement | null} */
  let musicRow = null;
  if (ctx.music) {
    const mr = row(play, "曲");
    musicRow = mr;
    for (const [t, k] of MUSIC_LISTS) {
      const c = chip(t, { bgm: k });
      c.classList.add("tog");
      mr.append(c);
    }
  }
  const playNote = el("div", "note");
  playNote.id = "dbg-replay-note";
  play.append(playNote);
  const musicNote = el("div", "note");
  musicNote.id = "dbg-music-note";
  if (ctx.music) play.append(musicNote);
  const renderMusic = () => {
    if (!ctx.music || !musicRow) return;
    const f = ctx.music.forced();
    for (const b of musicRow.querySelectorAll("[data-bgm]")) {
      const on = b.dataset.bgm === (f ?? "real");
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", String(on));
    }
    musicNote.textContent = `曲：点了马上换到那一组，指定着的再点一下换下一首；临时的，不改设置，点「跟着时辰」或关掉调试就回去。${
      ctx.music.on() ? "" : "「曲」关着：在设置「声响」里打开声音和「曲」才听得到。"
    }`;
  };
  if (ctx.pin) {
    const n = el("div", "note", "定品：升品照真的来一遍（她说一句、响一声、棋缘页的印换掉）；降品只把印退一品，不出声。是现在这种棋的，只在调试里，不改存档，关掉调试就回去。");
    n.id = "dbg-pin-note";
    play.append(n);
  }
  const renderPlayNote = () => {
    playNote.textContent = `摆好那个局面、照真的走一遍（声音照设置）。${ctx.soundOn() ? "" : "声音关着：只有画面，要听在上面「声音」那一项打开。"}`;
  };
  play.addEventListener("click", (e) => {
    const pin = /** @type {HTMLElement} */ (e.target).closest?.("[data-pin]");
    if (pin) {
      ctx.pin?.(pin.dataset.pin === "down" ? "down" : "up");
      return renderPlayNote();
    }
    const bgm = /** @type {HTMLElement} */ (e.target).closest?.("[data-bgm]");
    if (bgm) {
      ctx.music?.force(bgm.dataset.bgm === "real" ? null : (bgm.dataset.bgm ?? null));
      return renderMusic();
    }
    const rite = /** @type {HTMLElement} */ (e.target).closest?.("[data-rite]");
    if (rite) return ctx.rites?.[rite.dataset.rite === "greet" ? "greet" : "seal"]();
    const b = /** @type {HTMLElement} */ (e.target).closest?.("[data-replay]");
    const s = b && SCENES.find((x) => x.name === b.dataset.replay);
    if (!s) return;
    // 播一遍只看动画，这一盘不让她说话、不记对局（main.js 的 rehearsing）
    ctx.rehearse?.();
    place(s);
    say.hidden = true;
    actT = timer(() => {
      actT = 0;
      actScene(s, ctx.api());
      // 播完把原来那几盘摆回去（main.js 的 afterRehearsal）
      ctx.replayed?.();
    }, ACT_DELAY);
    renderPlayNote();
  });

  // —— 看数 ——
  const nums = block("看数（Stats）", "dbg-stats");
  const numLines = [el("div", "dbg-num"), el("div", "dbg-num"), el("div", "dbg-num")];
  numLines[0].id = "dbg-num-light";
  numLines[1].id = "dbg-num-raf";
  numLines[2].id = "dbg-num-frame";
  nums.append(...numLines);
  // 最长的一帧：浏览器报的长帧（long-animation-frame，没有就 longtask；都超过 50 毫秒才报），和效果层转着时量的帧间隔（feel.gaps）。不排 rAF、不轮询
  /** @type {{ at: number, ms: number }[]} */
  const longs = [];
  const PO = typeof PerformanceObserver !== "undefined" ? PerformanceObserver : null;
  const types = PO?.supportedEntryTypes ?? [];
  const frameKind = types.includes("long-animation-frame") ? "long-animation-frame" : types.includes("longtask") ? "longtask" : null;
  const clock = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
  let po = null;
  if (PO && frameKind) {
    po = new PO((list) => {
      const t = clock();
      for (const e of list.getEntries()) longs.push({ at: t, ms: e.duration });
      while (longs.length && t - longs[0].at > FRAME_WINDOW) longs.shift();
    });
    po.observe({ type: frameKind });
  }
  const ms = (v) => (v >= 10 ? Math.round(v) : Math.round(v * 10) / 10);
  function renderNums() {
    const s = L.stats();
    numLines[0].textContent = `光照：算了 ${s.renders} 次，上一次 ${ms(s.renderMs)} ms；铺底 ${s.composes} 次，上一次 ${ms(s.composeMs)} ms（${L.mode()}）`;
    numLines[1].textContent = `效果层：rAF ${ctx.feel.spinning() ? "在转" : "停着"}（一共转过 ${ctx.feel.ticks()} 帧）`;
    const t = clock();
    while (longs.length && t - longs[0].at > FRAME_WINDOW) longs.shift();
    // 再加上效果层转着时自己量的帧间隔（显卡那边卡、页面主线程闲着时，浏览器的长帧报告看不到）
    const all = [...longs, ...(ctx.feel.gaps?.() ?? []).filter((g) => t - g.at <= FRAME_WINDOW)];
    if (!frameKind && !all.length) numLines[2].textContent = "最长一帧：这个浏览器量不了";
    else if (!all.length) numLines[2].textContent = "最近 10 秒最长一帧：都在 50 ms 以下";
    else {
      const top = all.reduce((a, b) => (b.ms > a.ms ? b : a));
      numLines[2].textContent = `最近 10 秒最长一帧：${ms(top.ms)} ms（${Math.max(0, Math.round((t - top.at) / 1000))} 秒前）`;
    }
  }
  const tick = every(() => {
    // 不在调试页（或者抽屉收着、侧边栏收起）、窗口藏起来时不刷
    if (doc.hidden || !root.offsetParent) return;
    renderNums();
  }, TICK_MS);

  function setOn(b, on) {
    b.classList.toggle("on", on);
    b.setAttribute("aria-checked", String(on));
  }

  renderLight();
  renderPlayNote();
  renderMusic();
  renderNums();

  return {
    /** 设置变了（声音开关、光影）：重写那几行字。 */
    refresh() {
      renderLight();
      renderPlayNote();
      renderMusic();
      renderNums();
    },
    /** 测试：最近记下的长帧。 */
    longs: () => longs.slice(),
    /** 关掉调试：光回到实际、停计时器和量帧、清掉这一块和那一行字。 */
    destroy() {
      if (actT) clearTimer(actT);
      actT = 0;
      stopEvery(tick);
      po?.disconnect();
      L.force(null);
      ctx.music?.force(null);
      say.remove();
      root.replaceChildren();
    },
  };
}
