// @ts-check
// 茶杯上的热气：两只杯（她的、你的）各冒几缕极淡的白气，从茶面起、慢慢往上（往远处）飘，边飘边弯、边散开，像淡墨洇开的几笔。
//   俯视：热气是一条条半透明的软带子，不是卡通的波浪线；同一局里每只杯的几缕各不一样（按这一局和哪只杯定 seed）。
//   茶慢慢凉：一局开头几分钟最显，往后淡下去，淡到一个底就不再淡（COOL）。
// 怎么画：每只杯一张小画布（#steam 里，比杯大一圈、往上多出一截），只重画这两张小图，不动桌面、光照层；
//   约 24 帧一秒（「少」12 帧、慢一半、淡一点）；「关」只画一张静的、更淡的，不排帧。窗口藏起来、主线叫停、你按了暂停就停，回来接着。
//   画布在摆件（#props、光照层）上面、字底下（css/table.css 的 .steam）；字压到热气上时那一块擦掉（avoid）。
// 位置：杯是 #wrap 里的 CSS 像素（feel-props.js 的 extrasFor 摆的），main.js 每次摆完桌面交进来（set）。

import { animStep } from "./anim-clock.js";
import { motion, onMotion } from "./motion.js";
import { rand } from "./feel-material.js";

/** 一只杯几缕。 */
const WISPS = 3;
/** 热气往上飘多高（杯半径的几倍）。 */
const RISE = 2.9;
/** 画布比杯宽多少、杯心以下留多少（杯半径的几倍）。 */
const CANVAS_W = 4.2;
const BELOW = 0.8;
/** 两帧最少隔多久（毫秒）：正常、少。 */
const FRAME_MS = { normal: 1000 / 24, less: 1000 / 12 };
/** 茶慢慢凉（毫秒）：开头 hot 以内最显，到 cold 淡到 floor，往后不再淡。 */
export const COOL = { hot: 4 * 60_000, cold: 15 * 60_000, floor: 0.38 };
/** 热气的颜色、最浓处的不透明度；浅色桌面底下再垫一层暖灰（urgb、under）。 */
const TONE = {
  light: { rgb: "255,253,249", a: 0.7, urgb: "120,104,86", under: 0.12 },
  dark: { rgb: "226,220,208", a: 0.22, urgb: "0,0,0", under: 0 },
};

/** 一局开始多久了（毫秒）→ 热气多浓（0–1）。 */
export function steamStrength(/** @type {number} */ ms) {
  if (!(ms > COOL.hot)) return 1;
  if (ms >= COOL.cold) return COOL.floor;
  const k = (ms - COOL.hot) / (COOL.cold - COOL.hot);
  // 先快后慢地淡下去
  return COOL.floor + (1 - COOL.floor) * (1 - k) * (1 - k * 0.5);
}

/** 字符串 → 种子。 */
export function seedOf(/** @type {string} */ s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0 || 1;
}

/**
 * 一只杯的几缕（同一个 seed 每次一样）：从茶面哪儿起、往哪边斜、弯得多大、多快、多粗、几时浓几时淡。
 * @param {number} seed
 */
export function steamWisps(seed, n = WISPS) {
  const R = rand(seed);
  return Array.from({ length: n }, (_, i) => ({
    ox: (R() - 0.5) * 0.7,
    oy: (R() - 0.5) * 0.4,
    lean: (R() - 0.5) * 0.7,
    amp: 0.3 + R() * 0.3,
    wave: 0.7 + R() * 0.6,
    period: 3600 + R() * 2600,
    phase: R() * Math.PI * 2,
    breath: 5200 + R() * 4200,
    bphase: R() * Math.PI * 2 + i * 2.1,
    width: 0.2 + R() * 0.14,
    rise: RISE * (0.75 + R() * 0.3),
  }));
}

/**
 * 画一只杯的热气（g 的原点已挪到杯心，CSS 像素）。t：毫秒（动画的时间）；strength：0–1；dark：深色桌面。
 * 每缕是一条从茶面往上的软带子：带子的中线是一道往上走的波（看着在往上飘、边飘边弯），越往上越宽、越淡。
 * @param {CanvasRenderingContext2D} g
 * @param {{ r: number }} cup
 * @param {ReturnType<typeof steamWisps>} wisps
 * @param {number} t
 * @param {{ strength?: number, dark?: boolean }} [o]
 */
export function paintSteam(g, cup, wisps, t, { strength = 1, dark = false } = {}) {
  const r = cup.r;
  const tone = dark ? TONE.dark : TONE.light;
  for (const w of wisps) {
    // 每缕一阵浓一阵淡，几缕错开
    const breath = 0.5 + 0.5 * Math.sin((t / w.breath) * Math.PI * 2 + w.bphase);
    const k = strength * (0.4 + 0.6 * breath);
    if (k < 0.01) continue;
    const H = w.rise * r;
    const y0 = w.oy * r;
    // 浅色桌面：先垫一层宽一点的极淡暖灰（像淡墨洇开），白气才看得出；再画白的芯
    if (tone.under > 0) wisp(g, w, r, t, H, 1.9, `rgba(${tone.urgb},`, tone.under * k);
    wisp(g, w, r, t, H, 1, `rgba(${tone.rgb},`, tone.a * k);
  }
}
/** 一缕：中线是一道往上走的波，按 widen 倍宽画成一条带子，竖着的渐变从茶面淡入、到顶淡出。 */
function wisp(/** @type {CanvasRenderingContext2D} */ g, /** @type {any} */ w, /** @type {number} */ r, /** @type {number} */ t, /** @type {number} */ H, /** @type {number} */ widen, /** @type {string} */ rgba, /** @type {number} */ a) {
  const N = 22;
  const x0 = w.ox * r;
  const y0 = w.oy * r;
  const mid = (/** @type {number} */ s) => {
    const ph = (s * w.wave - t / w.period) * Math.PI * 2 + w.phase;
    // 往上越飘越散：摆得越开；上半截再卷一道（小一圈、快一点的波），像一缕烟打了个旋
    return { x: x0 + w.lean * s * H + w.amp * r * Math.pow(s, 0.85) * Math.sin(ph) + 0.22 * r * s * s * Math.sin(ph * 2.3 + 1.1), y: y0 - s * H, ph };
  };
  const L = [];
  const Rt = [];
  for (let i = 0; i <= N; i++) {
    const s = i / N;
    const p = mid(s);
    const q = mid(Math.min(1, s + 1 / N) + (i === N ? 1e-3 : 0));
    const hw = widen * r * (w.width * 0.35 + w.width * 1.6 * s) * (0.85 + 0.15 * Math.sin(p.ph * 1.7));
    const dx = q.x - p.x;
    const dy = q.y - p.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    L.push([p.x - nx * hw, p.y - ny * hw]);
    Rt.push([p.x + nx * hw, p.y + ny * hw]);
  }
  const grad = g.createLinearGradient(0, y0, 0, y0 - H);
  grad.addColorStop(0, `${rgba}0)`);
  grad.addColorStop(0.15, `${rgba}${a.toFixed(3)})`);
  grad.addColorStop(0.55, `${rgba}${(a * 0.75).toFixed(3)})`);
  grad.addColorStop(1, `${rgba}0)`);
  g.beginPath();
  g.moveTo(L[0][0], L[0][1]);
  for (let i = 1; i < L.length; i++) g.lineTo(L[i][0], L[i][1]);
  for (let i = Rt.length - 1; i >= 0; i--) g.lineTo(Rt[i][0], Rt[i][1]);
  g.closePath();
  g.fillStyle = grad;
  g.fill();
}

/** @typedef {{ x: number, y: number, r: number, who?: string }} Cup */
/** @typedef {{ x0: number, y0: number, x1: number, y1: number }} Rect */

/**
 * 热气的画布和帧（main.js 建一个，root 是 #steam）。
 * set(cups, o)：桌面摆完交进来——cups：杯（#wrap 里的 CSS 像素）；game：这一局是哪局（换了局茶重新是热的、几缕换个样子）；
 * dark：深色桌面；avoid：字（擦掉那一块）。hold(on)：主线叫停、你按了暂停（停在这一帧），解了接着飘；
 * setStill(on)：没人在跟前（60 秒没操作、窗口失焦，web/ambient-idle.js），同样停在这一帧。
 * @param {HTMLElement} root
 * @param {{ now?: () => number, raf?: (f: FrameRequestCallback) => number, caf?: (h: number) => void, doc?: Document }} [env]
 */
export function createSteam(root, env = {}) {
  const now = env.now ?? (() => performance.now());
  const raf0 = env.raf ?? ((f) => requestAnimationFrame(f));
  // 排了几次 rAF（页面测试数「静着不排 rAF」时把热气这一份扣掉）
  let requests = 0;
  const raf = (/** @type {FrameRequestCallback} */ f) => (requests++, raf0(f));
  const caf = env.caf ?? ((h) => cancelAnimationFrame(h));
  const doc = env.doc ?? document;
  /** @type {{ cup: Cup, cv: HTMLCanvasElement, wisps: ReturnType<typeof steamWisps>, ox: number, oy: number, w: number, h: number, dpr: number }[]} */
  let items = [];
  let game = "";
  let gameAt = now();
  let dark = false;
  /** @type {Rect[]} */
  let avoid = [];
  let hold = false;
  /** 没人在跟前（web/ambient-idle.js：60 秒没操作、窗口失焦）：停在这一帧，一动接着飘。 */
  let still = false;
  let handle = 0;
  let last = -Infinity;
  /** 动画的时间（毫秒）：停着时不走，「少」走一半。 */
  let clock = 0;
  let clockAt = now();
  let frames = 0;
  let sig = "";

  const running = () => handle !== 0;
  const want = () => items.length > 0 && !hold && !still && !doc.hidden && motion() !== "off";

  function tick() {
    const t = now();
    const m = motion();
    // 一帧最多走一小步（web/anim-clock.js）：卡过一下不追，热气不猛跳一截
    clock += animStep(t - clockAt, m === "less" ? FRAME_MS.less : FRAME_MS.normal) * (m === "less" ? 0.5 : 1);
    clockAt = t;
    return clock;
  }
  function strength() {
    const s = steamStrength(now() - gameAt);
    return motion() === "off" ? s * 0.55 : motion() === "less" ? s * 0.8 : s;
  }
  function draw() {
    const t = clock;
    const k = strength();
    for (const it of items) {
      const g = it.cv.getContext("2d");
      if (!g) continue;
      g.setTransform(it.dpr, 0, 0, it.dpr, 0, 0);
      g.clearRect(0, 0, it.w, it.h);
      g.translate(it.cup.x - it.ox, it.cup.y - it.oy);
      paintSteam(g, it.cup, it.wisps, t, { strength: k, dark });
      g.setTransform(it.dpr, 0, 0, it.dpr, 0, 0);
      // 字压上来的那一块擦掉（热气不压字）
      for (const b of avoid) {
        if (b.x1 < it.ox || b.x0 > it.ox + it.w || b.y1 < it.oy || b.y0 > it.oy + it.h) continue;
        g.clearRect(b.x0 - it.ox - 4, b.y0 - it.oy - 4, b.x1 - b.x0 + 8, b.y1 - b.y0 + 8);
      }
    }
    frames++;
  }
  function loop() {
    handle = 0;
    if (!want()) return;
    const t = now();
    const m = motion();
    if (t - last >= (m === "less" ? FRAME_MS.less : FRAME_MS.normal) - 1) {
      last = t;
      tick();
      draw();
    }
    handle = raf(loop);
  }
  function sync() {
    if (want()) {
      if (!running()) {
        clockAt = now();
        handle = raf(loop);
      }
      return;
    }
    if (running()) {
      caf(handle);
      handle = 0;
    }
    // 「关」：一张静的；停着、藏着：留着最后那一帧
    if (motion() === "off" && items.length) draw();
  }
  const offMotion = onMotion(() => sync());
  const onVis = () => {
    clockAt = now();
    sync();
  };
  doc.addEventListener("visibilitychange", onVis);

  return {
    /**
     * @param {Cup[]} cups
     * @param {{ game?: string, dark?: boolean, avoid?: Rect[] }} [o]
     */
    set(cups, o = {}) {
      const g = o.game ?? "";
      if (g !== game) {
        game = g;
        gameAt = now();
      }
      const was = dark;
      dark = !!o.dark;
      avoid = o.avoid ?? [];
      const dpr = Math.min(2, (typeof window !== "undefined" && window.devicePixelRatio) || 1);
      const s2 = `${game}|${dpr}|${cups.map((c) => `${c.who}:${Math.round(c.x)},${Math.round(c.y)},${Math.round(c.r)}`).join(";")}`;
      if (s2 !== sig) {
        sig = s2;
        root.replaceChildren();
        items = cups.map((cup, i) => {
          const w = Math.ceil(cup.r * CANVAS_W);
          const h = Math.ceil(cup.r * (RISE * 1.08 + BELOW));
          const ox = Math.round(cup.x - w / 2);
          const oy = Math.round(cup.y + cup.r * BELOW - h);
          const cv = doc.createElement("canvas");
          cv.className = "steam-cup";
          cv.dataset.who = cup.who ?? String(i);
          cv.width = Math.round(w * dpr);
          cv.height = Math.round(h * dpr);
          cv.style.left = `${ox}px`;
          cv.style.top = `${oy}px`;
          cv.style.width = `${w}px`;
          cv.style.height = `${h}px`;
          root.append(cv);
          return { cup, cv, wisps: steamWisps(seedOf(`${game}|${cup.who ?? i}`)), ox, oy, w, h, dpr };
        });
        if (items.length) draw();
      } else if (was !== dark && items.length) draw();
      sync();
    },
    hold(/** @type {boolean} */ on) {
      hold = on;
      sync();
    },
    /** 没人在跟前（web/ambient-idle.js）：停在这一帧；回来时钟从这一刻接着走（不跳）。 */
    setStill(/** @type {boolean} */ on) {
      if (still === on) return;
      still = on;
      clockAt = now();
      sync();
    },
    /** 页面测试、截图：现在几只杯、动没动、画了几帧、多浓。 */
    info() {
      return { cups: items.length, running: running(), frames, requests, strength: items.length ? strength() : 0, clock };
    },
    stop() {
      if (running()) caf(handle);
      handle = 0;
      offMotion();
      doc.removeEventListener("visibilitychange", onVis);
    },
  };
}
