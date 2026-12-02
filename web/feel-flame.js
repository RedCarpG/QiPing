// 夜里的火光（docs/board-games-lighting.md §2.6）：屋里只点一处火，在画面左边；冷季是一盆炭火（和「窗外」的柴火声、噼啪同时有），
// 别的时候是一盏油灯。这里只有纯函数：哪种火（flameOf）、这一刻亮几成（flameAt）、按亮度调一份光（flicker）。
// 画在光照层上（web/feel-lighting.js 跟树影摇用同一个循环，每回按缓存的阴影只重算明暗）。
//   - 跳动只动亮度和一点点颜色（暗下去时偏红），不挪光的位置：阴影是缓存的，挪了影子就对不上；也免得盘面跟着晃、看着累。
//   - 炭火：几个周期不同的正弦叠起来（不像钟摆那样规律），上下约 8%；噼啪响的那一下（flare）亮一下，零点几秒退回去。
//   - 油灯：慢一点、轻一点（约 4%），没有噼啪。
// 位置都是解析式（同一个 t 同一个样子），测试不用真时钟。

/** 哪几种火。 */
export const FLAMES = Object.freeze(["brazier", "oil"]);

/**
 * 跳动的参数：waves 是几层正弦 [振幅, 频率（赫兹）, 相位]，合起来上下大约 amp；flare 是噼啪那一下亮多少、多快亮起来、多久退掉（秒）。
 * 振幅加起来正好是 amp（最亮最暗不超过它）；频率都在 3 赫兹以下（每秒 12 回画得出来，不闪）。
 */
export const FLAME = Object.freeze({
  brazier: Object.freeze({
    amp: 0.08,
    waves: Object.freeze([
      [0.035, 0.37, 0.4],
      [0.025, 0.91, 2.1],
      [0.015, 1.73, 4.0],
      [0.005, 2.71, 1.3],
    ]),
    flare: Object.freeze({ gain: 0.16, rise: 0.04, decay: 0.22 }),
  }),
  oil: Object.freeze({
    amp: 0.04,
    waves: Object.freeze([
      [0.018, 0.23, 0.9],
      [0.013, 0.61, 3.3],
      [0.009, 1.37, 5.1],
    ]),
    flare: null,
  }),
  /** 最多记几次噼啪（更早的早就退完了）。 */
  flares: 6,
});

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

/** 整份光按亮度 m 调（a、b 里带 flame 的那一份）。 */
export const flickerAll = (L, m) => (m === 1 ? L : { ...L, a: flicker(L.a, m), b: L.b && flicker(L.b, m) });
