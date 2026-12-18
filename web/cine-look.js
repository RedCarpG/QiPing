// @ts-check
// 画面的电影感（设计 docs/board-games-feel.md §17；样子在 web/css/cine-look.css）：桌面、摆件、棋盘之上、所有字之下两层：
//   ① 一盏灯：灯照不到的地方暗下去（暗角，中心在棋盘正中）。光影开着时那一层已经有真的光，只留很淡的一圈。
//   ⑥ 有节制的环境动态（只光影关着、动效「正常」、有人在跟前时）：灯火很慢地明暗，白天窗外的叶影慢慢挪。
//      都是 CSS 动画（steps() 压到约 12 帧一秒）；静着（web/ambient-idle.js：60 秒没操作、页面藏起来、窗口失焦）就停。
//   整体调色、色调、颗粒这次不做（docs/next-steps.md「以后」：游历奇遇触发时的特殊效果）。
// 这里只做：建那两层（直接放在 #wrap 里 #stage 后面；叶影贴图白天用到时画一次）、按时辰挂 data-band（叶影只在白天）、把暗角的中心对到棋盘上。
//   强弱、动不动都在 CSS 里按 :root 的 data-theme / data-motion、#card 的 data-lit / data-band / data-still 分。

/** 时辰分三段：白天、傍晚、夜里（小时，含头不含尾）。 */
export const BANDS = Object.freeze({ day: [7, 16], dusk: [16, 18] });

/** @param {number} h 小时（可以带小数） @returns {"day" | "dusk" | "night"} */
export function bandOf(h) {
  if (h >= BANDS.day[0] && h < BANDS.day[1]) return "day";
  if (h >= BANDS.dusk[0] && h < BANDS.dusk[1]) return "dusk";
  return "night";
}
/** 到下一个分界还有多少毫秒（等这么久再看一次，不轮询）。 @param {Date} d */
export function msToNextBand(d) {
  const h = d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600 + d.getMilliseconds() / 3_600_000;
  const edges = [BANDS.day[0], BANDS.day[1], BANDS.dusk[1], 24 + BANDS.day[0]];
  const next = edges.find((e) => e > h) ?? 24 + BANDS.day[0];
  return Math.max(1000, Math.round((next - h) * 3_600_000));
}

/** 可重复的随机数（贴图每次一样）。 @param {number} seed */
function rng(seed) {
  let s = seed % 2147483647 || 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** 叶影：几十团糊开的椭圆，像窗外一棵树隔着窗纸投进来（实色，浓淡由 CSS 的不透明度定）。 @param {Document} doc */
export function leafTexture(doc) {
  const W = 600;
  const H = 420;
  const c = doc.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d");
  if (!g) return "";
  const r = rng(99);
  g.filter = "blur(10px)";
  g.fillStyle = "#000";
  for (let i = 0; i < 46; i++) {
    const x = r() * W * 0.9;
    const y = r() * H * 0.85;
    const rad = 10 + r() * 34;
    g.beginPath();
    g.ellipse(x, y, rad * (0.6 + r() * 0.6), rad * (0.3 + r() * 0.4), r() * Math.PI, 0, Math.PI * 2);
    g.fill();
  }
  return c.toDataURL();
}

/**
 * @typedef {{ place: (board: { x: number, y: number, w: number, h: number }, lit: boolean) => void, band: () => string, dispose: () => void }} Look
 */

/**
 * 接到页面上：card（#card，挂 data-band、data-lit）、wrap（#wrap）、after（这一层插在它后面：#stage）。
 * @param {{ card: HTMLElement, wrap: HTMLElement, after: HTMLElement, now?: () => Date, timer?: (f: () => void, ms: number) => unknown, clear?: (id: unknown) => void, doc?: Document }} o
 * @returns {Look}
 */
export function createLook(o) {
  const { card, wrap, after } = o;
  const doc = o.doc ?? document;
  const now = o.now ?? (() => new Date());
  const timer = o.timer ?? ((f, t) => setTimeout(f, t));
  const clear = o.clear ?? ((id) => clearTimeout(/** @type {number} */ (id)));
  // 每一层直接放进 #wrap（不套一层盒子：套了的话那个盒子自成一层，里面的混合只和空白混，混不到底下的桌子、棋盘）
  const layers = ["vig", "leaf"].map((k) => {
    const d = doc.createElement("div");
    d.className = `look look-${k}`;
    d.setAttribute("aria-hidden", "true");
    return d;
  });
  after.after(...layers);
  // 叶影的贴图用到时（白天）才画一次。变量挂在 #card 上，两层都继承
  const root = card;
  let leafDone = false;

  /** @type {unknown} */
  let id = null;
  function tick() {
    id = null;
    const d = now();
    const b = bandOf(d.getHours() + d.getMinutes() / 60);
    if (card.dataset.band !== b) card.dataset.band = b;
    if (b === "day" && !leafDone) {
      leafDone = true;
      root.style.setProperty("--look-leaf", `url(${leafTexture(doc)})`);
    }
    id = timer(tick, msToNextBand(d));
  }
  // 藏起来再回来时对一下钟（睡眠、休眠以后 setTimeout 不准）
  const onVis = () => {
    if (doc.hidden) return;
    if (id !== null) clear(id);
    tick();
  };
  doc.addEventListener("visibilitychange", onVis);
  tick();

  return {
    place(board, lit) {
      // 暗角那一层固定画面时伸到整个窗口（比 #wrap 大）：中心按那一层自己的框换算
      const lk = /** @type {HTMLElement | null} */ (wrap.querySelector(".look"));
      const wr = wrap.getBoundingClientRect();
      const lr = lk?.getBoundingClientRect() ?? wr;
      const W = lr.width || wrap.clientWidth || 1;
      const H = lr.height || wrap.clientHeight || 1;
      const ox = wr.left - lr.left;
      const oy = wr.top - lr.top;
      root.style.setProperty("--look-cx", `${(((ox + board.x + board.w / 2) / W) * 100).toFixed(2)}%`);
      root.style.setProperty("--look-cy", `${(((oy + board.y + board.h / 2) / H) * 100).toFixed(2)}%`);
      const v = lit ? "on" : "off";
      if (card.dataset.lit !== v) card.dataset.lit = v;
    },
    band: () => card.dataset.band ?? "",
    dispose() {
      if (id !== null) clear(id);
      id = null;
      doc.removeEventListener("visibilitychange", onVis);
      for (const d of layers) d.remove();
    },
  };
}
