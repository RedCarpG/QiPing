// @ts-check
// 菜单那一行底下的朱笔刷：几张「一笔」的形状（canvas 画好转成图，当 ::before 的 mask-image 用，颜色照旧在 CSS 里）。
// 起笔一顿（左头圆、墨重）、笔身上下沿毛糙略起伏、笔毛顺着走、上下沿一丝丝飞白、往后笔毛一根根断、收笔是散开的毛尖；
// 每一行用一张（按第几行轮着挑），每张固定（种子定死），整个页面只画一次。
// 字压在笔身中间那一段：那里铺实（不留飞白），字和笔刷的对比度不受影响；飞白、断毛只在上下沿和收笔那一截。

/** 画几张、多大（宽高比和菜单一行的笔刷差不多：宽约是高的九倍）。 */
export const BRUSHES = 4;
const W = 900;
const H = 100;

/** 可重复的随机数。 @param {number} seed */
function rng(seed) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

/** 一维的平滑噪声（几个正弦叠，相位按种子）。 @param {() => number} R @param {number[]} freqs */
function wave(R, freqs) {
  const ph = freqs.map(() => R() * 6.283);
  const amp = freqs.map((f) => 1 / Math.sqrt(f));
  const sum = amp.reduce((a, b) => a + b, 0);
  return (/** @type {number} */ x) => freqs.reduce((a, f, i) => a + amp[i] * Math.sin(x * f + ph[i]), 0) / sum;
}
const smooth = (/** @type {number} */ t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/**
 * 一笔（白色，透明度即墨的浓淡），逐个像素算。u 是沿笔走到哪（0–1），v 是离中线多远（笔身宽是 -0.5 … 0.5）。
 * 笔身按笔毛分成一条条：每根毛在哪几段断开（飞白）、停在哪（收笔的毛尖）；墨大都是实的，白靠断开的那几丝。
 * |v| < SOLID 的那一段（字压着的地方）在收笔以前不断、不淡。
 * @param {ImageData} img @param {number} seed
 */
export function drawBrush(img, seed) {
  const R = rng(seed);
  const { width: w, height: h, data } = img;
  const SOLID = 0.42;
  // 字最远写到笔刷的哪儿（菜单里最长的那一行，量出来约 0.86）：这以前字压着的那几根毛不收、不干
  const TEXT = 0.875;
  // 那一行后面的小字（目录、说明）上下占笔身的哪一段（量的，留了余量）：中线略偏下
  const BAND = [-0.25, 0.41];
  const tilt = (R() - 0.5) * 0.03;
  const bend = wave(R, [2.1, 4.7]);
  const thinTo = 0.06 + R() * 0.08;
  const end = 0.975 + R() * 0.015;
  const head = 0.04 + R() * 0.015;
  const topE = wave(R, [3, 7, 17]);
  const botE = wave(R, [3, 7, 17]);
  const fray = wave(R, [97, 211]);
  const blobE = wave(R, [2, 5]);
  const hairs = 40;
  // 收笔时笔往上提：上沿的毛先离纸（停得早），下面拖得长，收笔那头是斜的；提得多快每张不一样
  const lift = 0.45 + R() * 0.5;
  const hair = Array.from({ length: hairs }, (_, k) => {
    const v = (k + 0.5) / hairs - 0.5;
    const edge = Math.abs(v) * 2;
    const solid = Math.abs(v) < SOLID;
    // 后面那行小字压着的那一条（小字排在中线略偏下）：这几根毛到 TEXT 以前不收、不断
    const band = v > BAND[0] && v < BAND[1];
    const gaps = [];
    // 飞白：靠边的毛中途断开，越靠边断得越多、越长；后半截断得多
    const n = solid ? 0 : Math.floor(1 + R() * (1.5 + edge * 6));
    for (let j = 0; j < n; j++) {
      const p = 0.06 + Math.sqrt(R()) * 0.8;
      gaps.push([p, p + 0.025 + R() * (0.05 + 0.3 * edge * edge) * (0.4 + p)]);
    }
    // 笔身上半截（大字写完以后、小字上头）也有几丝飞白
    if (solid && !band) {
      for (let j = 0, m = Math.floor(R() * 2.4); j < m; j++) {
        const p = 0.32 + R() * 0.5;
        gaps.push([p, p + 0.02 + R() * 0.07]);
      }
    }
    // 每根毛停在哪、从哪开始收细，一根根错开：小字那一条从 TEXT 往后才收；
    // 别的毛离那一条越远停得越早，上沿（先提起来）比下沿早得多
    let stop, from;
    if (band) {
      stop = TEXT + 0.03 + Math.sqrt(R()) * (end - TEXT - 0.03);
      from = TEXT + (0.15 + 0.85 * R()) * (stop - TEXT - 0.02);
    } else {
      const d = v < 0 ? BAND[0] - v : v - BAND[1];
      stop = end - 0.03 - R() * 0.11 - d * (v < 0 ? lift : 0.35);
      from = stop - 0.03 - R() * 0.08;
    }
    // 收笔那一截断一两段（小字那一条只在开始收细以后断）
    for (let j = 0, m = Math.floor(R() * 2.6); j < m; j++) {
      const p = band ? from + R() * (stop - from) : stop - 0.15 + R() * 0.12;
      gaps.push([p, p + 0.008 + R() * 0.03]);
    }
    // 收笔那一截墨渐干：每根毛干得不一样，一丝丝深浅
    return { gaps, stop, fade: stop - from, a: solid ? 0.95 + R() * 0.05 : 0.86 + R() * 0.14, dry: 0.45 + R() * 0.55, ph: R() * 6.283, f: 3 + R() * 9 };
  });
  const sx = 0.012, span = 0.976;
  for (let x = 0; x < w; x++) {
    const u = (x / w - sx) / span;
    const cy = 0.5 + tilt * (u - 0.5) + 0.008 * bend(u * 6);
    // 粗细：起笔顿一下略粗，往后慢慢收；收笔那一截毛往中间收拢
    const press = u < head * 3 ? 0.05 * Math.sin((u / (head * 3)) * Math.PI) : 0;
    const gather = 1 - 0.25 * smooth((u - TEXT) / (end - TEXT));
    const th = 0.84 * (1.04 + press) * (1 - thinTo * Math.max(0, u)) * gather;
    const t0 = -0.5 - 0.03 * topE(u * 5) - 0.006 * fray(u * 3);
    const b0 = 0.5 + 0.03 * botE(u * 5) + 0.006 * fray(u * 3 + 9);
    for (let y = 0; y < h; y++) {
      const v = (y / h - cy) / th;
      let a = 0;
      // 起笔那一团：比笔身略宽的一个圆头，边略不齐
      const bu = (u - head * 1.1) / (head * 1.25), bv = (v + bu * 0.12) / (0.56 + 0.02 * blobE(v * 4));
      const rb = Math.hypot(bu, bv) * (1 + 0.03 * blobE(Math.atan2(bv, bu)));
      if (rb < 1) a = Math.min(1, (1 - rb) * 25);
      if (u >= head * 0.6 && v > t0 && v < b0) {
        const hf = (v + 0.5) * hairs;
        const hv = Math.min(hairs - 1, Math.max(0, Math.floor(hf)));
        const hr = hair[hv];
        // 毛尖：快停时这根毛一边变细一边变淡，细到一点
        const tail = 1 - smooth((u - (hr.stop - hr.fade)) / hr.fade);
        const thin = Math.abs(hf - hv - 0.5) * 2;
        const tip = tail >= 1 ? 1 : smooth((tail * 1.15 - thin) / 0.25);
        if (tail > 0 && tip > 0 && !hr.gaps.some(([p, q]) => u > p && u < q)) {
          // 墨：起笔重、往后略淡（字压着的那一段不再淡）
          const heavy = Math.abs(v) < SOLID ? 1 : 1 - 0.05 * smooth((u - 0.1) / 0.75);
          const dry = 1 - (1 - hr.dry) * smooth((u - TEXT) / (end - TEXT));
          // 墨顺着笔毛一丝丝深浅不匀（字压着的那几根只差一点点）
          const grain = 1 - 0.04 * (0.5 + 0.5 * Math.sin(u * hr.f + hr.ph));
          // 起笔那一团墨最足，出了那一团才慢慢显出笔毛的深浅
          const ink = 1 - (1 - hr.a * grain) * smooth((u - head) / (head * 3));
          let b = ink * heavy * Math.sqrt(tail) * tip * dry;
          // 上下沿：化开一两像素，不是一条光边
          const out = Math.min(v - t0, b0 - v);
          if (out < 0.02) b *= out / 0.02;
          a = Math.max(a, b);
        }
      }
      const o = (y * w + x) * 4;
      data[o] = data[o + 1] = data[o + 2] = 255;
      data[o + 3] = Math.round(Math.max(0, Math.min(1, a)) * 255);
    }
  }
}

let done = false;
/** 把几张笔刷画好，挂到 :root 的 --mi-brush-0 … 上（只画一次；没有 canvas 时什么都不做，CSS 照旧用退路的形状）。 */
export function paintMenuBrushes() {
  if (done) return;
  done = true;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d");
  if (!g) return;
  const root = document.documentElement.style;
  const img = g.createImageData(W, H);
  for (let i = 0; i < BRUSHES; i++) {
    drawBrush(img, 17 + i * 31);
    g.putImageData(img, 0, 0);
    root.setProperty(`--mi-brush-${i}`, `url("${c.toDataURL("image/png")}")`);
  }
}
