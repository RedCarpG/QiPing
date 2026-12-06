// @ts-check
// 小窗底子上的水墨（远山、晕染、留白）：程序自己画的一张 SVG，不用别人的图。
// 三层山（远的淡、糊，近的浓一点、边上有干笔的毛），山脚化进雾里（留白）；左上角、右下角各一团晕开的淡墨；
// 深色主题时右上角一轮很淡的月（颜色、浓淡都在 theme.css：--ink-hill、--ink-opacity、--ink-moon 是月的浓淡）。
// 画一次就不动；山都在下面三成里，棋盘底下还垫着盘（#stage::before），不挡棋、不碍看子。

/** 可重复的随机数（同一个 seed 画出来一样）。 */
export function rng(seed) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** 一道山脊：中点位移，两头低，peaks 给几个主峰的位置（0–1）。返回 [x, y] 点列。 */
export function ridge(rnd, { w, base, amp, peaks, rough = 0.5, n = 64 }) {
  const pts = [];
  for (let k = 0; k <= n; k++) {
    const x = (k / n) * w;
    const t = k / n;
    // 主峰：几个钟形叠起来；山形一边陡一边缓（像水墨里的「一笔下来」）
    let h = 0;
    for (const [p, s, a] of peaks) {
      const d = t - p;
      h += a * Math.exp(-(d * d) / (2 * (d < 0 ? s : s * 1.6) ** 2));
    }
    pts.push([x, base - h * amp]);
  }
  // 毛边：一层层减半的抖动
  let span = n / 2;
  let a = amp * 0.16 * rough;
  while (span >= 1) {
    for (let k = span; k < n; k += span * 2) pts[k][1] += (rnd() - 0.5) * a;
    span = Math.floor(span / 2);
    a *= 0.55;
  }
  return pts;
}

export const f1 = (v) => Math.round(v * 10) / 10;

/** 山脊点列 → 填到 h 的闭合路径（游历地图 web/journey/sheet.js 也用）。 */
export function path(pts, h) {
  let d = `M${f1(pts[0][0])} ${h}L${f1(pts[0][0])} ${f1(pts[0][1])}`;
  for (let k = 1; k < pts.length; k++) {
    const [x0, y0] = pts[k - 1];
    const [x1, y1] = pts[k];
    d += `Q${f1(x0)} ${f1(y0)} ${f1((x0 + x1) / 2)} ${f1((y0 + y1) / 2)}`;
  }
  const last = pts.at(-1);
  return `${d}L${f1(last[0])} ${f1(last[1])}L${f1(last[0])} ${h}Z`;
}

/** 近山上几笔干笔（皴）：顺着山坡往下的短弧线。 */
export function strokes(rnd, pts, count, len) {
  let d = "";
  for (let k = 0; k < count; k++) {
    const i = 2 + Math.floor(rnd() * (pts.length - 4));
    const [x, y] = pts[i];
    const dx = (rnd() - 0.5) * len;
    const dy = len * (0.5 + rnd() * 0.6);
    d += `M${f1(x + (rnd() - 0.5) * 6)} ${f1(y + 3 + rnd() * 6)}q${f1(dx * 0.4)} ${f1(dy * 0.5)} ${f1(dx)} ${f1(dy)}`;
  }
  return d;
}

/**
 * 整张水墨（SVG 字符串）。颜色用 currentColor，外面的 .ink 照主题给颜色、浓淡；w × h 是小窗的设计尺寸，铺满时按底边对齐裁。
 */
export function inkSvg({ w = 760, h = 520, seed = 23 } = {}) {
  const rnd = rng(seed);
  // 棋盘那一栏：只有低低的远山（棋盘底下垫着盘，露出来的是边上和底下一条）
  const far = ridge(rnd, { w, base: h * 0.86, amp: 70, peaks: [[0.1, 0.06, 0.6], [0.3, 0.08, 1], [0.52, 0.05, 0.55], [0.8, 0.07, 0.8]], rough: 0.7 });
  const mid = ridge(rnd, { w, base: h * 0.93, amp: 52, peaks: [[0.06, 0.05, 0.8], [0.24, 0.07, 0.5], [0.66, 0.06, 0.7], [0.92, 0.05, 0.6]], rough: 0.8 });
  const near = ridge(rnd, { w: w * 0.36, base: h * 1.0, amp: 76, peaks: [[0.16, 0.12, 1], [0.6, 0.1, 0.45]], rough: 1 });
  // 侧边栏中间那一片空处：一组浮在雾里的山（云山），山脚化开，底下留白给她的话
  const cloudY = h * 0.7;
  const cloud = ridge(rnd, { w: w * 0.42, base: cloudY, amp: 150, peaks: [[0.3, 0.09, 1], [0.52, 0.06, 0.72], [0.78, 0.1, 0.55]], rough: 0.9 }).map(([x, y]) => [x + w * 0.6, y]);
  const cloudFar = ridge(rnd, { w: w * 0.5, base: cloudY - 6, amp: 110, peaks: [[0.2, 0.08, 0.7], [0.66, 0.1, 1]], rough: 0.7 }).map(([x, y]) => [x + w * 0.52, y]);
  const s = Math.round(rnd() * 90) + 1;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMax slice" aria-hidden="true">` +
    "<defs>" +
    // 墨边：分形噪声推一推边，再糊一点（远的糊得多）
    `<filter id="ink-near" x="-5%" y="-10%" width="110%" height="120%"><feTurbulence type="fractalNoise" baseFrequency="0.035 0.09" numOctaves="3" seed="${s}"/><feDisplacementMap in="SourceGraphic" scale="7"/><feGaussianBlur stdDeviation="0.7"/></filter>` +
    `<filter id="ink-mid" x="-5%" y="-10%" width="110%" height="120%"><feTurbulence type="fractalNoise" baseFrequency="0.02 0.06" numOctaves="3" seed="${s + 1}"/><feDisplacementMap in="SourceGraphic" scale="9"/><feGaussianBlur stdDeviation="1.6"/></filter>` +
    `<filter id="ink-far" x="-5%" y="-10%" width="110%" height="120%"><feTurbulence type="fractalNoise" baseFrequency="0.015 0.05" numOctaves="2" seed="${s + 2}"/><feDisplacementMap in="SourceGraphic" scale="10"/><feGaussianBlur stdDeviation="3"/></filter>` +
    `<filter id="ink-bloom" x="-30%" y="-30%" width="160%" height="160%"><feTurbulence type="fractalNoise" baseFrequency="0.03" numOctaves="4" seed="${s + 3}"/><feDisplacementMap in="SourceGraphic" scale="26"/><feGaussianBlur stdDeviation="6"/></filter>` +
    // 山顶浓、山脚化进雾里（留白）
    '<linearGradient id="ink-fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="currentColor" stop-opacity="1"/><stop offset=".45" stop-color="currentColor" stop-opacity=".55"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient>' +
    '<radialGradient id="ink-blot"><stop offset="0" stop-color="currentColor" stop-opacity=".9"/><stop offset=".6" stop-color="currentColor" stop-opacity=".35"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></radialGradient>' +
    '<radialGradient id="ink-moonlight"><stop offset="0" stop-color="currentColor" stop-opacity="1"/><stop offset=".62" stop-color="currentColor" stop-opacity=".85"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></radialGradient>' +
    "</defs>" +
    // 月（只有深色主题的 --ink-moon 不是 0 才看得见）
    `<circle class="ink-moon" cx="${f1(w * 0.84)}" cy="${f1(h * 0.26)}" r="24" fill="url(#ink-moonlight)"/>` +
    '<g class="ink-hills">' +
    // 晕染：左上、右下各一团
    `<g filter="url(#ink-bloom)" fill="url(#ink-blot)"><ellipse cx="-10" cy="-6" rx="120" ry="80" opacity=".5"/><ellipse cx="40" cy="20" rx="56" ry="34" opacity=".35"/>` +
    `<ellipse cx="${w + 10}" cy="${h - 30}" rx="110" ry="70" opacity=".3"/></g>` +
    `<g fill="url(#ink-fade)">` +
    `<path filter="url(#ink-far)" opacity=".35" d="${path(far, h)}"/>` +
    `<path filter="url(#ink-mid)" opacity=".5" d="${path(mid, h)}"/>` +
    `<path filter="url(#ink-near)" opacity=".75" d="${path(near, h)}"/>` +
    `<path filter="url(#ink-mid)" opacity=".5" d="${path(cloudFar, cloudY + 8)}"/>` +
    `<path filter="url(#ink-near)" opacity=".85" d="${path(cloud, cloudY + 14)}"/>` +
    "</g>" +
    // 山上的干笔（皴）
    `<path filter="url(#ink-near)" fill="none" stroke="currentColor" stroke-opacity=".45" stroke-width="1.1" stroke-linecap="round" d="${strokes(rnd, near, 12, 20)}${strokes(rnd, cloud.slice(4, -4), 12, 26)}"/>` +
    "</g></svg>"
  );
}

/**
 * 盘面上的淡墨（棋盘那一侧也要看得见）：画在棋盘底下那块纸上、棋盘线和子的底下，
 * 两角低低两道山、山脚化开，中间留白（子多的地方是空的）。颜色、浓淡是 theme.css 的 --ink-hill、--plate-ink。
 */
export function plateInkSvg({ seed = 41 } = {}) {
  const rnd = rng(seed);
  const w = 400;
  const h = 400;
  const left = ridge(rnd, { w: w * 0.55, base: h * 1.0, amp: 120, peaks: [[0.22, 0.12, 1], [0.62, 0.1, 0.55]], rough: 0.9 });
  const right = ridge(rnd, { w: w * 0.5, base: h * 1.0, amp: 90, peaks: [[0.7, 0.13, 1], [0.35, 0.08, 0.5]], rough: 0.9 }).map(([x, y]) => [x + w * 0.5, y]);
  const back = ridge(rnd, { w, base: h * 0.98, amp: 70, peaks: [[0.4, 0.1, 0.7], [0.8, 0.08, 0.5]], rough: 0.7 });
  const s = Math.round(rnd() * 90) + 1;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><defs>` +
    `<filter id="pi-edge" x="-5%" y="-10%" width="110%" height="120%"><feTurbulence type="fractalNoise" baseFrequency="0.04 0.1" numOctaves="3" seed="${s}"/><feDisplacementMap in="SourceGraphic" scale="6"/><feGaussianBlur stdDeviation="1.1"/></filter>` +
    `<filter id="pi-far" x="-5%" y="-10%" width="110%" height="120%"><feTurbulence type="fractalNoise" baseFrequency="0.02 0.06" numOctaves="2" seed="${s + 1}"/><feDisplacementMap in="SourceGraphic" scale="8"/><feGaussianBlur stdDeviation="2.6"/></filter>` +
    '<linearGradient id="pi-fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="currentColor" stop-opacity="1"/><stop offset=".5" stop-color="currentColor" stop-opacity=".45"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient>' +
    "</defs>" +
    '<g fill="url(#pi-fade)">' +
    `<path filter="url(#pi-far)" opacity=".45" d="${path(back, h)}"/>` +
    `<path filter="url(#pi-edge)" opacity=".9" d="${path(left, h)}"/>` +
    `<path filter="url(#pi-edge)" opacity=".75" d="${path(right, h)}"/>` +
    "</g>" +
    `<path filter="url(#pi-edge)" fill="none" stroke="currentColor" stroke-opacity=".4" stroke-width="1" stroke-linecap="round" d="${strokes(rnd, left, 9, 16)}${strokes(rnd, right, 6, 14)}"/>` +
    "</svg>"
  );
}
