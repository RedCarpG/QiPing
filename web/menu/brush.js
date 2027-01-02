// @ts-check
// 菜单那一行底下的一笔朱：照书法里写「一横」的样子，让每一条笔毛真的沿着笔路走一遍画出来（canvas 2D）。
// 笔路是几个关键点（沿笔走到哪、上下在哪、按得多重），按得重笔毛就铺开、轻了靠外的毛先离纸；
// 每一条毛蘸的墨不一样多，走一段用掉一点，墨少了纸纹就从这一条毛的痕里露出来（飞白）。
// 字压着的那一段墨一直是足的（白字的对比度不变），过了字才慢慢干。同一行每次画出来一样（种子按第几行定死）。

/** 一横的写法：起笔藏锋斜切、按下去，行笔略往右上，过了字墨渐干露飞白，收笔往右下轻轻一顿。键是 [沿笔走到哪, 上下, 按多重]（0–1）。 */
const HENG = {
  keys: [[0.006, 0.25, 0.3], [0.035, 0.54, 1.0], [0.25, 0.53, 0.88], [0.6, 0.48, 0.8], [0.88, 0.44, 0.72], [0.935, 0.47, 0.8], [0.96, 0.58, 0.75], [0.97, 0.6, 0.02]],
  ink: 1.05,
  dry: 1.15,
  angle: 64,
  follow: 0.35,
};

/** 可重复的随机数。 @param {number} seed */
function rng(seed) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
}
/** 二维的值噪声，0 … 1。 @param {number} seed */
function noise2(seed) {
  const N = 256, R = rng(seed), tab = Float32Array.from({ length: N * N }, () => R());
  return (/** @type {number} */ x, /** @type {number} */ y) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const x0 = xi & 255, y0 = yi & 255, x1 = (x0 + 1) & 255, y1 = (y0 + 1) & 255;
    const a = tab[y0 * N + x0], b = tab[y0 * N + x1], c = tab[y1 * N + x0], d = tab[y1 * N + x1];
    return a + (b - a) * sx + (c - a + (a - b + d - c) * sx) * sy;
  };
}
const smooth = (/** @type {number} */ t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
/** 过几个关键点 [x, y, 按多重] 的平滑曲线（Catmull-Rom），按长短取点。 */
/** @param {number[][]} keys @param {number} n @returns {number[][]} */
function sample(keys, n) {
  const out = [];
  const K = [keys[0], ...keys, keys[keys.length - 1]];
  for (let i = 1; i < K.length - 2; i++) {
    const [a, b, c, d] = [K[i - 1], K[i], K[i + 1], K[i + 2]];
    const seg = Math.max(2, Math.round(n * Math.hypot(c[0] - b[0], c[1] - b[1])));
    for (let j = 0; j < seg; j++) {
      const t = j / seg, t2 = t * t, t3 = t2 * t;
      const f = (k) => 0.5 * (2 * b[k] + (-a[k] + c[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t2 + (-a[k] + 3 * b[k] - 3 * c[k] + d[k]) * t3);
      out.push([f(0), f(1), Math.max(0, f(2))]);
    }
  }
  out.push(keys[keys.length - 1]);
  return out;
}

/**
 * 一笔一笔毛地画。keys：[x, y, 按多重]，x、y 是这一笔框里的 0–1。
 * opt：ink 蘸多少墨、dry 走多快用干、angle 拿笔的斜度、follow 笔毛跟着走向铺开多少、textU 字写到哪（0–1）、seed、px 一个排版像素几个图像素。
 * 一整笔要两三百毫秒：每画几条毛让一次（yield），由 run 分到好几帧里。
 * @param {CanvasRenderingContext2D} ctx @param {number} W @param {number} H @param {number[][]} keys @param {any} opt
 */
function* heng(ctx, W, H, keys, opt) {
  const R = rng(opt.seed);
  const grain = noise2(opt.seed * 3 + 1);
  const fine = noise2(opt.seed * 3 + 2);
  const px = opt.px ?? 2;
  const maxW = H * (opt.thick ?? 0.82);
  const pts = sample(keys.map(([u, v, p]) => [u * W, v * H, p]), 1.2);
  // 走到每一点时一共走了多长
  let L = 0; const acc = [0];
  for (let i = 1; i < pts.length; i++) { L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); acc.push(L); }
  const n = opt.hairs ?? 140;
  const theta = (opt.angle ?? 78) * Math.PI / 180; // 笔毛排开的方向（拿在手里的笔是斜的，大体不变）
  const ox = Math.cos(theta), oy = Math.sin(theta);
  const base = opt.color ?? [184, 55, 31];
  const deep = [140, 32, 18];
  ctx.lineCap = "round";
  for (let h = 0; h < n; h++) {
    if (h) yield;
    const s0 = (h + R()) / n - 0.5; // 这一条毛在笔头里的位置：-0.5 … 0.5
    const edge = Math.abs(s0) * 2;
    let ink = (opt.ink ?? 1) * (0.85 + R() * 0.3) * (1 - 0.35 * edge * edge);
    const reach = 0.55 + 0.45 * (1 - edge); // 靠外的毛要按得重才碰到纸
    const tone = R();
    const col = base.map((c, k) => Math.round(c + (deep[k] - c) * (0.15 + 0.55 * tone * tone)));
    const wob = R() * 100;
    const lw = (maxW / n) * (2.2 + R() * 1.4);
    let prev = null;
    for (let i = 0; i < pts.length; i++) {
      const [x, y, p] = pts[i];
      // 按得越重笔毛铺得越开；轻了靠外的毛离纸
      const contact = smooth((p - (1 - reach) * 0.9) / 0.18);
      const off = s0 * p * maxW * (1 + 0.04 * (fine(acc[i] / (8 * px) + wob, h * 0.3) - 0.5));
      // 笔毛一半跟着笔走的方向横着铺开，一半照拿笔的斜度
      const j = Math.min(pts.length - 1, i + 1), k0 = Math.max(0, i - 1);
      let dx = pts[j][0] - pts[k0][0], dy = pts[j][1] - pts[k0][1]; const dl = Math.hypot(dx, dy) || 1; dx /= dl; dy /= dl;
      let nx = -dy, ny = dx; if (ny < 0) { nx = -nx; ny = -ny; }
      const mix = opt.follow ?? 0.5;
      let qx = ox * (1 - mix) + nx * mix, qy = oy * (1 - mix) + ny * mix; const ql = Math.hypot(qx, qy); qx /= ql; qy /= ql;
      const X = x + qx * off, Y = y + qy * off;
      if (prev && contact > 0.02 && ink > 0) {
        const g = 0.85 * grain(acc[i] / (45 * px) + wob, h * 0.35) + 0.15 * fine(X / (6 * px), Y / (2 * px));
        const seg = Math.hypot(X - prev[0], Y - prev[1]);
        ink -= seg / W * (opt.dry ?? 0.6) * (0.6 + 0.8 * R() * 0.5);
        const wet = Math.min(1, ink * 1.6);
        // 字压着的那一段墨足、不露白；过了字约一个笔高的距离慢慢放开
        const tEnd = (opt.textU ?? 0) * W;
        const guard = Math.abs(s0) < 0.42 ? 1 - smooth((x - tEnd) / (H * 0.9)) : 0;
        const inText = guard >= 0.999;
        const dryGap = g > wet + 0.18 + guard * 2; // 墨少了纸纹露出来（飞白）
        if (!dryGap) {
          const a = inText ? 1 : Math.min(1, contact * (0.55 + 0.6 * wet));
          ctx.strokeStyle = `rgba(${col},${a.toFixed(3)})`;
          ctx.lineWidth = lw * (0.7 + 0.3 * contact);
          ctx.beginPath(); ctx.moveTo(prev[0], prev[1]); ctx.lineTo(X, Y); ctx.stroke();
        }
      }
      prev = [X, Y];
    }
  }
}

/** @typedef {{ w: number, h: number, text: number, scale: number, seed: number }} InkAt */

/** @type {Map<string, string>} */
const cache = new Map();
/** 画着、排着的（排在前面的先画）。 @type {{ key: string, cv: HTMLCanvasElement, hairs: Generator<void, void, void>, rows: Set<HTMLElement>, now: boolean }[]} */
const jobs = [];
let timer = 0;
/** 一段最多画多久（毫秒）：比一帧短，别的动画不掉帧。 */
const SLICE_MS = 6;
/** 不急的（菜单没开着，先画好备着）每段之间空多久（毫秒）。 */
const REST_MS = 16;

function run() {
  timer = 0;
  const job = jobs[0];
  if (!job) return;
  const end = performance.now() + SLICE_MS;
  let done = false;
  while (!done && performance.now() < end) done = !!job.hairs.next().done;
  if (done) {
    jobs.splice(jobs.indexOf(job), 1);
    const url = job.cv.toDataURL("image/png");
    cache.set(job.key, url);
    for (const b of job.rows) if (b.dataset.inkWant === job.key) put(b, job.key, url);
  }
  if (jobs.length) timer = window.setTimeout(run, jobs[0].now ? 0 : REST_MS);
}

/** @param {HTMLElement} b @param {string} key @param {string} url */
function put(b, key, url) {
  b.dataset.ink = key;
  b.style.setProperty("--mi-ink", `url("${url}")`);
  // 遮罩换成整块：形状在图里了，遮罩只给「刷出来」的动画拉宽用
  b.style.setProperty("--mi-b", "linear-gradient(#000 0 0)");
}

/**
 * 给菜单一行画它那一笔，挂在这一行的 --mi-ink 上（menu.css 当 ::before 的背景）。
 * 画过一样大小、一样字长的马上挂上；没画过的排着、分段画，画好再挂，先用 CSS 里原来那一笔的轮廓（没有 canvas 时一直用它）。
 * @param {HTMLElement} b 菜单那一行的按钮
 * @param {InkAt} at w、h、text：笔多长多高、字写到笔的哪儿（排版像素）；scale：一个排版像素是几个屏幕像素
 * @param {boolean} [now] 正要看见的：排到最前面
 */
export function inkRow(b, at, now = false) {
  const S = Math.min(3, Math.max(1, at.scale));
  const W = Math.round(Math.min(2400, at.w * S));
  const Hh = Math.round(at.h * S);
  if (W < 8 || Hh < 4) return;
  const key = `${W}x${Hh}|${Math.round(at.text * S)}|${at.seed}`;
  b.dataset.inkWant = key;
  if (b.dataset.ink === key) return;
  const url = cache.get(key);
  if (url) return put(b, key, url);
  let job = jobs.find((j) => j.key === key);
  if (!job) {
    const cv = document.createElement("canvas");
    cv.width = W;
    cv.height = Hh;
    const g = cv.getContext("2d");
    if (!g) return;
    job = { key, cv, hairs: heng(g, W, Hh, HENG.keys, { ...HENG, seed: at.seed, px: S, textU: at.text / at.w }), rows: new Set(), now };
    jobs.push(job);
  }
  job.rows.add(b);
  job.now ||= now;
  if (now && jobs[0] !== job) {
    jobs.splice(jobs.indexOf(job), 1);
    jobs.unshift(job);
  }
  timer ||= window.setTimeout(run, 0);
}
