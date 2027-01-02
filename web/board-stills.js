// @ts-check
// 换棋种用的整桌画面（web/board-loading.js 的 run 拿来淡入）：每种棋存一张摆好、打好光的 #wrap 抄本。
//   为什么要存：摆一盘新棋要画木纹、算光、画三十几颗子，显卡和主线程都占满几百毫秒；和动画同时走，动画就一顿一顿。
//   有存好的画面，点下去只把它淡进来，什么都不算；淡完、画面停住以后才在它底下真的摆，再把它拿掉。
//   从哪来：离开一种棋时顺手抄一份（leave）；还没去过的，新局页上没人动的时候预演一遍（main.js 的 rehearse）。
//   key 是画面上看得出来的条件（窗口、主题、光、设置、封着的那盘下到第几手）；对不上就不用，照没有画面的换法走。
// 一张占的显存约等于窗口像素 × 4 字节 × 两层；最多存三张（三种棋各一张）。

/**
 * @param {{ key: (k: string) => string, copy: () => HTMLElement }} o
 *   key：现在去 k 这种棋，画面该是什么条件；copy：把现在的 #wrap 抄一份（不挂进页面）
 */
export function createStills({ key, copy }) {
  /** @type {Map<string, { el: HTMLElement, key: string }>} */
  const kept = new Map();
  return {
    /** 把现在桌上的样子存成 k 的画面。 */
    put(/** @type {string} */ k) {
      kept.set(k, { el: copy(), key: key(k) });
    },
    /** 有没有能用的。 */
    has: (/** @type {string} */ k) => kept.get(k)?.key === key(k),
    /** 拿走 k 的画面（挂进页面用掉；离开那种棋时会再存）；没有、条件变了回 null。 */
    take(/** @type {string} */ k) {
      const s = kept.get(k);
      kept.delete(k);
      return s && s.key === key(k) ? s.el : null;
    },
    /** 光、主题、窗口变了：对不上的扔掉，不占着显存。 */
    prune() {
      for (const [k, s] of kept) if (s.key !== key(k)) kept.delete(k);
    },
    get size() {
      return kept.size;
    },
  };
}

/** el 身上算好的 CSS 变量（棋种的颜色挂在 <html data-game> 上，el 自己改过的照它改的）：抄本自己带着，页面换了棋种它不跟着变色。 */
function varsOf(/** @type {HTMLElement} */ el) {
  /** @type {[string, string][]} */
  const out = [];
  const map = /** @type {any} */ (el).computedStyleMap?.();
  if (!map) return out;
  for (const [name, v] of map) if (name.startsWith("--")) out.push([name, String(v[0] ?? v)]);
  return out;
}

/** 棋种的颜色直接写在自己身上的几块。 */
const OWN_INK = ["#np-hint", ".slips"];

/** 不抄像素的几张：只在有效果时画，停着时是空的。 */
const BLANK = new Set(["fx", "big", "props-fly"]);

/** 浮尘那几层和光照画布一样大、一样的位置：抄的时候并进光照那一张，省得每层都占一整个窗口的显存。 */
function mergeDust(/** @type {HTMLElement} */ el, /** @type {HTMLElement} */ g) {
  const lit = /** @type {HTMLCanvasElement | null} */ (g.querySelector("#lit"));
  const ctx = lit?.getContext("2d");
  if (!lit || !ctx) return;
  const q = ".lit-motes, .lit-drift";
  for (const c of /** @type {NodeListOf<HTMLCanvasElement>} */ (el.querySelectorAll(q))) if (c.width > 1) ctx.drawImage(c, 0, 0, lit.width, lit.height);
  for (const c of g.querySelectorAll(q)) c.remove();
}

/**
 * el 照原样抄一份（不挂进页面），位置、大小写死：画布逐张抄像素，里面的动画、过渡停掉（css/board.css 的 .bs-ghost *）；
 * 点不到、读屏不念、键盘进不去。keep：要留着以后用的，自己带上颜色变量，空的效果层不占显存。
 */
export function copyOf(/** @type {HTMLElement} */ el, keep = false) {
  const g = /** @type {HTMLElement} */ (el.cloneNode(true));
  g.classList.remove("bs-in", "bs-out", "bs-under");
  g.removeAttribute("aria-busy");
  g.setAttribute("aria-hidden", "true");
  g.inert = true;
  if (keep) {
    for (const [k, v] of varsOf(el)) g.style.setProperty(k, v);
    // 这两处的墨色按 <html data-game> 单独写在它们自己身上（theme.css），盖得住上面带的：各带一份
    for (const q of OWN_INK) {
      const a = /** @type {HTMLElement | null} */ (el.querySelector(q));
      const b = /** @type {HTMLElement | null} */ (g.querySelector(q));
      if (!a || !b) continue;
      const c = getComputedStyle(a);
      for (const [k, v] of varsOf(a)) b.style.setProperty(k, v);
      Object.assign(b.style, { color: c.color, textShadow: c.textShadow });
    }
  }
  Object.assign(g.style, { position: "absolute", left: `${el.offsetLeft}px`, top: `${el.offsetTop}px`, width: `${el.offsetWidth}px`, height: `${el.offsetHeight}px`, margin: "0" });
  const from = el.querySelectorAll("canvas");
  const to = g.querySelectorAll("canvas");
  from.forEach((c, i) => {
    const d = /** @type {HTMLCanvasElement} */ (to[i]);
    if (!d) return;
    // 藏着的不抄：大画布抄一张要几十毫秒，点下去那一下就晚
    if (!(c.width > 0 && c.height > 0) || (c.checkVisibility && !c.checkVisibility()) || (keep && (BLANK.has(c.id) || /lit-(motes|drift)/.test(c.className)))) {
      if (keep) d.width = d.height = 1;
      return;
    }
    try {
      d.getContext("2d")?.drawImage(c, 0, 0);
    } catch {
      // 抄不了的（还没画过、上下文丢了）就空着
    }
  });
  if (keep) mergeDust(el, g);
  return g;
}
