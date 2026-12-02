// 夜里的火光（docs/board-games-lighting.md §2.6）：屋里只点一处火，在画面左边；冷季是一盆炭火（和「窗外」的柴火声、噼啪同时有），
// 别的时候是一盏油灯。这里只有纯函数：哪种火（flameOf）、这一刻亮几成（flameAt）、光源挪到哪（flameDrift）、按亮度调一份光（flicker）。
// 画在光照层上（web/feel-lighting.js 跟树影摇用同一个循环；光源在晃，每回连阴影一起重算）。
//   - 亮度：慢的起伏（一两秒一涌）叠快的细抖，几个周期不同的正弦（不像钟摆那样规律）；暗下去时偏红。
//   - 光源位置：几个像素地晃，影子跟着轻轻摆；盘面、子本身不动。
//   - 炭火：上下约 26%，噼啪响的那一下（flare）亮一下，零点几秒退回去。
//   - 油灯：轻一点（约 14%）、晃得少，没有噼啪；偶尔一阵风，火往一边歪、暗一下，一两秒回来。
// 都是解析式（同一个 t 同一个样子），测试不用真时钟。

/** 哪几种火。 */
export const FLAMES = Object.freeze(["brazier", "oil"]);

const freeze = (rows) => Object.freeze(rows.map((r) => Object.freeze(r)));

/**
 * 跳动的参数：waves 是几层正弦 [振幅, 频率（赫兹）, 相位]，振幅加起来正好是 amp（最亮最暗不超过它）；
 * flare 是噼啪那一下亮多少、多快亮起来、多久退掉（秒）；drift 是光源微晃的几层正弦 [x, y, z 的振幅（样片像素）, 频率, 相位]；
 * gust 是油灯偶尔被风吹的那一阵：每 every 秒里有 p 的机会来一阵，持续 dur 秒，火往 lean 那边歪（样片像素）、暗 dip。
 */
export const FLAME = Object.freeze({
  brazier: Object.freeze({
    amp: 0.26,
    waves: freeze([
      [0.1, 0.53, 0.4],
      [0.07, 1.27, 2.1],
      [0.05, 2.31, 4.0],
      [0.04, 3.1, 1.3],
    ]),
    flare: Object.freeze({ gain: 0.28, rise: 0.04, decay: 0.22 }),
    drift: freeze([
      [5, 3.2, 5.5, 0.47, 0.3],
      [2.8, 1.8, 3.2, 1.31, 2.4],
      [1.4, 0.9, 1.6, 2.9, 5.1],
    ]),
    gust: null,
  }),
  oil: Object.freeze({
    amp: 0.14,
    waves: freeze([
      [0.06, 0.41, 0.9],
      [0.045, 1.03, 3.3],
      [0.035, 2.17, 5.1],
    ]),
    flare: null,
    drift: freeze([
      [2.6, 1.3, 2.2, 0.37, 1.1],
      [1.3, 0.7, 1.1, 1.13, 3.7],
    ]),
    gust: Object.freeze({ every: 9, p: 0.6, dur: 1.6, lean: Object.freeze([11, -3, -4]), dip: 0.18 }),
  }),
  /** 最多记几次噼啪（更早的早就退完了）。 */
  flares: 6,
});

const frac = (x) => x - Math.floor(x);
const TAU = Math.PI * 2;
/** 第 n 段里有没有一阵风、从哪一刻起（0…1 的伪随机，同一个 n 同一个数）。 */
const hash = (n) => frac(Math.sin(n * 12.9898 + 78.233) * 43758.5453);

/** 油灯被风吹的那一阵这一刻到哪了：0 没有，1 最歪；带一点来回的抖。 */
function gustAt(g, t) {
  if (!g) return 0;
  const n = Math.floor(t / g.every);
  let e = 0;
  for (const i of [n - 1, n]) {
    if (hash(i) > g.p) continue;
    const s = i * g.every + hash(i + 0.5) * (g.every - g.dur);
    const d = t - s;
    if (d < 0 || d > g.dur) continue;
    const w = Math.sin((Math.PI * d) / g.dur);
    e = Math.max(e, w * w * (1 + 0.3 * Math.sin(frac(d * 2.3) * Math.PI * 2)));
  }
  return e;
}

/**
 * 暖季还是冷季（虫声、炭火、火光都看它）：北半球 4–10 月暖，南半球反过来；南北纬 20° 以内一直暖。没设城市当北半球。
 * @param {Date} date @param {{ lat: number, lon: number } | null} [place]
 * @returns {"warm" | "cold"}
 */
export function seasonOf(date, place = null) {
  const lat = place && Number.isFinite(place.lat) ? place.lat : 35;
  if (Math.abs(lat) < 20) return "warm";
  const m = date.getMonth() + 1;
  const summer = m >= 4 && m <= 10;
  return summer === lat >= 0 ? "warm" : "cold";
}

/** 夜里点的是哪种火：冷季一盆炭火，别的时候一盏油灯。 */
export const flameOf = (date, place = null) => (seasonOf(date, place) === "cold" ? "brazier" : "oil");

/**
 * t 秒时火亮几成（1 是平均；纯函数）。flares：噼啪响的那几刻（秒，同一个钟）。
 * @param {string} kind @param {number} t @param {number[]} [flares]
 */
export function flameAt(kind, t, flares = []) {
  const f = FLAME[kind === "oil" ? "oil" : "brazier"];
  let m = 1;
  for (const [a, hz, ph] of f.waves) m += a * Math.sin(((t * hz) % 1) * Math.PI * 2 + ph);
  if (f.gust) m -= f.gust.dip * gustAt(f.gust, t);
  if (f.flare) {
    const { gain, rise, decay } = f.flare;
    let up = 0;
    for (const s of flares) {
      const d = t - s;
      if (d < 0 || d > decay * 6) continue;
      up = Math.max(up, d < rise ? d / rise : Math.exp(-(d - rise) / decay));
    }
    m += gain * up;
  }
  return m;
}

/**
 * t 秒时光源离原位多少（样片像素 [x, y, z]；纯函数）：几层正弦叠的微晃，油灯再加偶尔一阵风吹的歪。
 * @param {string} kind @param {number} t
 */
export function flameDrift(kind, t) {
  const f = FLAME[kind === "oil" ? "oil" : "brazier"];
  const d = [0, 0, 0];
  // 三个方向频率各错开一点（1、1.37、0.83 倍），不走成一条直线；每个先折回一个周期（钟的秒数十几亿）
  for (const [ax, ay, az, hz, ph] of f.drift) {
    d[0] += ax * Math.sin(frac(t * hz) * TAU + ph);
    d[1] += ay * Math.sin(frac(t * hz * 1.37) * TAU + ph + 1.1);
    d[2] += az * Math.sin(frac(t * hz * 0.83) * TAU + ph + 2.3);
  }
  const g = gustAt(f.gust, t);
  if (g) for (let i = 0; i < 3; i++) d[i] += f.gust.lean[i] * g;
  return d;
}

/**
 * 按亮度 m 调一份光（lightOf 的夜里那一份，带 flame 的）：颜色乘 m，暗下去时红多绿蓝少一点（火苗低的时候偏红）。
 * 不带 flame 的照原样回。
 */
export function flicker(cfg, m) {
  if (!cfg?.flame || m === 1) return cfg;
  const tint = [1, 1.25, 1.6];
  return { ...cfg, col: cfg.col.map((v, i) => v * Math.pow(m, tint[i])) };
}

/** 一种光（lightsOf 的 { a, b, mix }）里有没有火：夜里那一份带 flame，黄昏它在 b。 */
export function flameIn(L) {
  if (L?.a?.flame) return L.a.flame;
  if (L?.b?.flame && L.mix > 0) return L.b.flame;
  return null;
}

/** 整份光按亮度 m 调（a、b 里带 flame 的那一份）；d 是光源挪多少（光照画布的 CSS 像素 [x, y, z]），不给不挪。 */
export const flickerAll = (L, m, d = null) => (m === 1 && !d ? L : { ...L, a: shift(flicker(L.a, m), d), b: L.b && shift(flicker(L.b, m), d) });
const shift = (cfg, d) => (!d || !cfg?.flame || !cfg.light ? cfg : { ...cfg, light: cfg.light.map((v, i) => v + d[i]) });
