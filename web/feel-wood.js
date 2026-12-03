// @ts-check
// 木纹（docs/board-games-ui.md「0.83.0 木纹」、docs/texture-options.md）：桌面、棋墩、纸面盘、棋罐、棋盒的纹理。
//   木头用真实扫描（Poly Haven，CC0，来源见 web/img/wood/SOURCES.md）：每种木三张灰度图——明暗（-c）、高度（-h）、光泽（-g），
//   纹都顺着 x。浅色桌老榆木（elm）、深色桌老红木（rosewood）、棋墩榧木（kaya）、棋罐棋盒枣木（jujube）。
//   明暗按主题的两个颜色上色（主题的「光照层」一段：--lit-table / --lit-table-grain、--lit-slab / --lit-slab-grain）；
//   上面再用程序叠：桌面按竖板拼（板缝、每块板一点色差）、磨损（只在你手边那一片，哑一点；浅色桌上略浅一点，深色的不发白）、
//   罐子的车旋细圈、盒子四条边顺边走纹、四角斜拼。纸面盘（深色主题五子棋、象棋）是程序生成的纸：成团的明暗、细纤维。
// 交出去的是每种面的三张画布：底色（alb）、高度（hgt，0…1，光照层按振幅加进高度图）、光泽（gls，画在 r 上，光照层的材质图）。
//   光照层开着：web/feel-lighting.js 的 tableOf / slabOf / compose 用；关着（2d）：board-view 的盘面（feel-material.js paintSurface）、
//   摆件（feel-props.js）用底色。
// 贴图是异步读的（loadWoods，main.js 开页时叫）：读好之前、读不到（离线又没缓存、单元测试里）都回 null，各处照以前的程序纹理画；
//   读好了 main.js 当换主题处理一次（重画）。

const TAU = Math.PI * 2;

/** 四种木头（文件名 web/img/wood/<名字>-c|h|g.webp）。 */
export const WOODS = Object.freeze(["elm", "rosewood", "kaya", "jujube"]);
/** 棋罐、棋盒的木头。 */
export const PROP_WOOD = "jujube";

/** 桌面、底板用哪种木：主题里写了（--lit-table-wood / --lit-slab-wood）就照它，没写浅色桌榆木、深色桌红木、棋墩榧木。 */
export function woodOf(theme, what) {
  const set = what === "table" ? theme.tableWood : theme.slabWood;
  if (set && WOODS.includes(set)) return set;
  if (what === "table") return isDark(theme.table) ? "rosewood" : "elm";
  return "kaya";
}

// —— 读贴图 ——
const maps = new Map();
let state = "idle";
let loading = null;
const stats = { loadMs: 0, paintMs: 0, surfaces: 0 };
/** 读贴图、上色、铺面一共花了多少毫秒（截图、量开销的脚本读）。 */
export const woodStats = () => ({ ...stats, state });
/** 贴图读好了没有。 */
export const woodReady = () => state === "ready";

function canvas(w, h) {
  const c = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(w, h) : document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}
/**
 * 这里的画布都留在 CPU 上（willReadFrequently）：Chrome 会把常被画的画布挪到显卡上，挪过去以后缩放取样变了，
 * 同一个局面两次合成会差几个色阶（罐子那块，测试要逐像素一样）。都是画一次就缓存的小图，不靠显卡。
 */
const ctx = (c) => c.getContext("2d", { willReadFrequently: true });
// 用 <img> 读，不用 fetch：Cirra 的插件页面 CSP 是 connect-src 'none'，读自己的文件也不行。页面在没有同源权限的 iframe 里，
// 自己的文件也算跨域：要带 crossOrigin，画布才不被污染、读得到像素。
async function bitmap(url) {
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.src = url;
  await img.decode();
  return createImageBitmap(img);
}
/** 读四种木的三张图（只读一次；读不到回 false，页面照程序纹理画）。 */
export function loadWoods(base = new URL("./img/wood/", import.meta.url).href) {
  if (loading) return loading;
  if (typeof Image !== "function" || typeof createImageBitmap !== "function") return (loading = Promise.resolve(false));
  state = "loading";
  const t0 = performance.now();
  loading = Promise.all(
    WOODS.map(async (sp) => {
      const [c, h, g] = await Promise.all(["c", "h", "g"].map((k) => bitmap(`${base}${sp}-${k}.webp`)));
      maps.set(sp, { c, h, g });
    }),
  ).then(
    () => {
      state = "ready";
      stats.loadMs = performance.now() - t0;
      return true;
    },
    (e) => {
      state = "failed";
      console.warn("木纹贴图没读到，照程序纹理画", e);
      return false;
    },
  );
  return loading;
}

// —— 颜色 ——
function rgbOf(c) {
  if (Array.isArray(c)) return c;
  const s = String(c).trim();
  if (s.startsWith("#")) {
    const h = s.length === 4 ? s.slice(1).replace(/./g, (x) => x + x) : s.slice(1, 7);
    return [0, 2, 4].map((k) => Number.parseInt(h.slice(k, k + 2), 16));
  }
  const m = s.match(/[\d.]+/g);
  return m ? m.slice(0, 3).map(Number) : [128, 128, 128];
}
function isDark(c) {
  const [r, g, b] = rgbOf(c);
  return 0.3 * r + 0.59 * g + 0.11 * b < 90;
}
function mixRgb(a, b, t) {
  const x = rgbOf(a);
  const y = rgbOf(b);
  return x.map((v, k) => Math.round(v + (y[k] - v) * t));
}

// —— 一张小图（无缝）→ 三张上好色的小画布 ——
// 明暗：平均亮度处是 base，往深走向 grain、往浅走向 hi（不给就从 base 提亮），contrast 压一压纹的深浅。
const lumCache = new Map();
function lumOf(src) {
  if (lumCache.has(src)) return lumCache.get(src);
  const c = canvas(src.width, src.height);
  const g = ctx(c);
  g.drawImage(src, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height).data;
  const v = new Float32Array(c.width * c.height);
  let mean = 0;
  for (let i = 0; i < v.length; i++) {
    v[i] = d[i * 4] / 255;
    mean += v[i];
  }
  const out = { T: c.width, v, mean: mean / v.length };
  lumCache.set(src, out);
  return out;
}
function tintAlb(L, pal, contrast) {
  const { T, v, mean } = L;
  const base = rgbOf(pal.base);
  const grain = rgbOf(pal.grain);
  const hi = pal.hi ? rgbOf(pal.hi) : base.map((x) => Math.min(255, x * 1.16 + 10));
  const c = canvas(T, T);
  const g = ctx(c);
  const img = g.createImageData(T, T);
  const d = img.data;
  for (let i = 0; i < T * T; i++) {
    const l = v[i];
    const lo = l < mean;
    const t = Math.min(1, lo ? ((mean - l) / Math.max(0.05, mean)) * 1.1 : (l - mean) / Math.max(0.05, 1 - mean)) * contrast;
    const to = lo ? grain : hi;
    const o = i * 4;
    d[o] = base[0] + (to[0] - base[0]) * t;
    d[o + 1] = base[1] + (to[1] - base[1]) * t;
    d[o + 2] = base[2] + (to[2] - base[2]) * t;
    d[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}
/** 光泽：灰度图换成材质图的 r（lo … hi），g、b 是 0。 */
function glossOf(src, lo, hi) {
  const c = canvas(src.width, src.height);
  const g = ctx(c);
  g.fillStyle = `rgb(${Math.round(lo * 255)},0,0)`;
  g.fillRect(0, 0, c.width, c.height);
  const red = canvas(src.width, src.height);
  const rg = ctx(red);
  rg.drawImage(src, 0, 0);
  rg.globalCompositeOperation = "multiply";
  rg.fillStyle = "#f00";
  rg.fillRect(0, 0, red.width, red.height);
  g.globalCompositeOperation = "lighter";
  g.globalAlpha = Math.max(0, Math.min(1, hi - lo));
  g.drawImage(red, 0, 0);
  return c;
}

const tiles = new Map();
/** 一种木、一套颜色的三张小画布（底色按颜色缓存，高度、光泽按木头缓存）。 */
function woodTiles(sp, pal, gloss, contrast) {
  const m = maps.get(sp);
  if (!m) return null;
  const key = `${sp}|${pal.base}|${pal.grain}|${pal.hi ?? ""}|${contrast}|${gloss}`;
  if (tiles.has(key)) return tiles.get(key);
  const t0 = performance.now();
  const out = { alb: tintAlb(lumOf(m.c), pal, contrast), hgt: m.h, gls: glossOf(m.g, gloss[0], gloss[1]) };
  stats.paintMs += performance.now() - t0;
  tiles.set(key, out);
  return out;
}

// —— 纸（程序生成，无缝） ——
function hash(x, y, s) {
  let h = (x * 374761393 + y * 668265263 + s * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function noiseP(x, y, px, py, s) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const m = (a, p) => ((a % p) + p) % p;
  const a = hash(m(xi, px), m(yi, py), s);
  const b = hash(m(xi + 1, px), m(yi, py), s);
  const c = hash(m(xi, px), m(yi + 1, py), s);
  const d = hash(m(xi + 1, px), m(yi + 1, py), s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbmP(u, v, fx, fy, s, oct = 4) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  for (let i = 0; i < oct; i++) {
    sum += amp * noiseP(u * fx, v * fy, fx, fy, s + i * 31);
    norm += amp;
    fx *= 2;
    fy *= 2;
    amp *= 0.5;
  }
  return sum / norm;
}
const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
let paperL = null;
let paperH = null;
/** 纸的明暗、高度（384 无缝）：成团的明暗、横竖两组细纤维、零星纸屑。 */
function paperMaps() {
  if (paperL) return;
  const T = 384;
  const v = new Float32Array(T * T);
  const hc = canvas(T, T);
  const hg = ctx(hc);
  const hd = hg.createImageData(T, T);
  let mean = 0;
  for (let y = 0; y < T; y++)
    for (let x = 0; x < T; x++) {
      const u = x / T;
      const w = y / T;
      const cloud = fbmP(u, w, 4, 4, 3, 4);
      const f1 = noiseP(u * 9, w * 120, 9, 120, 8);
      const f2 = noiseP(u * 110, w * 11, 110, 11, 12);
      const fib = Math.max(1 - Math.abs(f1 - 0.5) * 26, 1 - Math.abs(f2 - 0.5) * 30, 0) * (noiseP(u * 12, w * 12, 12, 12, 6) > 0.45 ? 1 : 0.3);
      const fleck = smooth(0.93, 0.97, noiseP(u * 160, w * 160, 160, 160, 20));
      const i = y * T + x;
      v[i] = Math.max(0, Math.min(1, 0.5 + 0.3 * (cloud - 0.5) + 0.14 * fib - 0.12 * fleck));
      mean += v[i];
      const h = Math.round(Math.max(0, Math.min(1, 0.4 + 0.3 * fib + 0.25 * (cloud - 0.5))) * 255);
      hd.data[i * 4] = hd.data[i * 4 + 1] = hd.data[i * 4 + 2] = h;
      hd.data[i * 4 + 3] = 255;
    }
  hg.putImageData(hd, 0, 0);
  paperL = { T, v, mean: mean / v.length };
  paperH = hc;
}
function paperTiles(pal) {
  const key = `paper|${pal.base}|${pal.grain}|${pal.hi}`;
  if (tiles.has(key)) return tiles.get(key);
  const t0 = performance.now();
  paperMaps();
  const gl = canvas(4, 4);
  const gg = ctx(gl);
  gg.fillStyle = "rgb(13,0,0)";
  gg.fillRect(0, 0, 4, 4);
  const out = { alb: tintAlb(paperL, pal, 0.45), hgt: paperH, gls: gl };
  stats.paintMs += performance.now() - t0;
  tiles.set(key, out);
  return out;
}

// —— 磨损：一张无缝的遮罩（白，alpha = 磨了多少） ——
let wearCv = null;
function wearMask() {
  if (wearCv) return wearCv;
  const T = 256;
  const c = canvas(T, T);
  const g = ctx(c);
  const d = g.createImageData(T, T);
  for (let y = 0; y < T; y++)
    for (let x = 0; x < T; x++) {
      const v = fbmP(x / T, y / T, 3, 3, 77, 5);
      const o = (y * T + x) * 4;
      d.data[o] = d.data[o + 1] = d.data[o + 2] = 255;
      d.data[o + 3] = Math.round(smooth(0.45, 0.85, v) * 255);
    }
  g.putImageData(d, 0, 0);
  wearCv = c;
  return c;
}
/** w × h 的一张磨损：遮罩铺满，再只留 at（{ x, y, r }，CSS 像素）那一片（中间最多、往外淡掉）；不给 at 就铺满。 */
function wearOver(w, h, rgb, at) {
  const c = canvas(w, h);
  const g = ctx(c);
  const pat = g.createPattern(wearMask(), "repeat");
  const s = Math.max(w, h) / 256 / 1.1;
  pat.setTransform(new DOMMatrix().scaleSelf(s, s));
  g.fillStyle = pat;
  g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = "source-in";
  g.fillStyle = `rgb(${rgb.join(",")})`;
  g.fillRect(0, 0, w, h);
  if (at) {
    g.globalCompositeOperation = "destination-in";
    const rg = g.createRadialGradient(at.x, at.y, 0, at.x, at.y, at.r);
    rg.addColorStop(0, "rgba(0,0,0,1)");
    rg.addColorStop(0.55, "rgba(0,0,0,0.6)");
    rg.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = rg;
    g.fillRect(0, 0, w, h);
  }
  return c;
}

// —— 铺一块面 ——
const rand = (seed) => {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
};
/**
 * 三张图都是 (0, 0, w, h)、res 像素每 CSS 像素。
 * o：{ tiles, angle（纹的方向）, span（一张小图铺开多少 CSS 像素）, planks（板宽，0 = 一整块）, seed, tone（板间色差）,
 *      wear：{ at?, light（底色浅多少）, matte（光泽降多少）, low（高度降多少） } }
 */
function surface(w, h, res, o) {
  const t0 = performance.now();
  const out = { w, h, res };
  const R = rand(o.seed ?? 1);
  const vertical = Math.abs(Math.cos(o.angle)) < 0.5;
  const plankW = o.planks > 0 ? o.planks : Math.max(w, h) * 4;
  const n = Math.ceil((vertical ? w : h) / plankW) + 1;
  const boards = Array.from({ length: n }, () => ({ ox: R(), oy: R(), tone: o.planks > 0 ? (R() - 0.5) * (o.tone ?? 0) : 0, flip: R() < 0.5 }));
  for (const which of ["alb", "hgt", "gls"]) {
    const tile = o.tiles[which];
    const c = canvas(w * res, h * res);
    const g = ctx(c);
    g.scale(res, res);
    const pat = g.createPattern(tile, "repeat");
    const sc = o.span / tile.width;
    boards.forEach((b, i) => {
      const x0 = vertical ? i * plankW : 0;
      const y0 = vertical ? 0 : i * plankW;
      const bw = vertical ? plankW : w;
      const bh = vertical ? h : plankW;
      if (x0 > w || y0 > h) return;
      g.save();
      g.beginPath();
      g.rect(x0, y0, bw, bh);
      g.clip();
      pat.setTransform(
        new DOMMatrix()
          .translateSelf(x0 + bw / 2, y0 + bh / 2)
          .rotateSelf((o.angle * 180) / Math.PI + (b.flip ? 180 : 0))
          .scaleSelf(sc, sc)
          .translateSelf(b.ox * tile.width, b.oy * tile.height),
      );
      g.fillStyle = pat;
      g.fillRect(x0, y0, bw, bh);
      if (which === "alb" && b.tone) {
        g.fillStyle = b.tone > 0 ? `rgba(255,236,205,${b.tone})` : `rgba(30,14,4,${-b.tone})`;
        g.fillRect(x0, y0, bw, bh);
      }
      g.restore();
    });
    // 板缝：一道细的暗缝（低、哑），浅的那一边一道极细的亮
    if (o.planks > 0)
      for (let i = 1; i < n; i++) {
        const s = i * plankW;
        g.fillStyle = which === "alb" ? "rgba(20,10,4,0.5)" : which === "hgt" ? "#000" : "rgb(8,0,0)";
        if (vertical) g.fillRect(s - 0.8, 0, 1.6, h);
        else g.fillRect(0, s - 0.8, w, 1.6);
        if (which === "alb") {
          g.fillStyle = "rgba(255,240,215,0.08)";
          if (vertical) g.fillRect(s + 0.8, 0, 1, h);
          else g.fillRect(0, s + 0.8, w, 1);
        }
      }
    // 磨损：用得多的那一片哑一点、略低；浅色木头上浅一点点（深色的不发白）
    const wr = o.wear;
    const a = which === "alb" ? wr?.light : which === "gls" ? wr?.matte : wr?.low;
    if (a > 0) {
      g.globalAlpha = a;
      g.drawImage(wearOver(w, h, which === "alb" ? [255, 238, 210] : [0, 0, 0], wr.at), 0, 0, w, h);
      g.globalAlpha = 1;
    }
    out[which] = c;
  }
  stats.paintMs += performance.now() - t0;
  stats.surfaces++;
  return out;
}

const surfCache = new Map();
function cached(key, make) {
  if (surfCache.has(key)) return surfCache.get(key);
  const v = make();
  if (v) {
    surfCache.set(key, v);
    while (surfCache.size > 16) surfCache.delete(surfCache.keys().next().value);
  }
  return v;
}

// —— 给光照层、摆件、board-view 的入口（贴图没读好都回 null / false，照以前画） ——

/** 磨损的样子：浅色木头底色浅一点点，深色的不浅（只哑）。 */
function wearFor(color, at, k = 1) {
  return { at, light: isDark(color) ? 0 : 0.05 * k, matte: 0.35 * k, low: 0.12 * k };
}

/**
 * 桌面（theme 是 feel-lighting readScene 读的那份；W、H 是光照画布的 CSS 像素）：竖纹木板拼起来，板宽约 230。
 * hand：{ x, y }（你手边，CSS 像素），磨损只在那一片。
 */
/** @param {number} W @param {number} H @param {number} res @param {any} theme @param {{ x: number, y: number } | null} [hand] */
export function woodTable(W, H, res, theme, hand = null) {
  if (state !== "ready") return null;
  const sp = woodOf(theme, "table");
  const at = hand ? { x: hand.x, y: hand.y, r: Math.max(W, H) * 0.42 } : { x: W / 2, y: H, r: Math.max(W, H) * 0.42 };
  return cached(`table|${sp}|${W}|${H}|${res}|${theme.table}|${theme.tableGrain}|${Math.round(at.x)},${Math.round(at.y)}`, () => {
    const dark = isDark(theme.table);
    const tiles = woodTiles(sp, { base: theme.table, grain: theme.tableGrain }, dark ? [0.34, 0.62] : [0.22, 0.46], dark ? 0.5 : 0.62);
    if (!tiles) return null;
    return surface(W, H, res, { tiles, angle: Math.PI / 2, span: 520, planks: 230, seed: 3, tone: 0.1, wear: wearFor(theme.table, at) });
  });
}
/** 底板：木的一整块，纹横着、细一点；纸的照纸。 */
export function woodSlab(w, h, res, theme) {
  if (state !== "ready") return null;
  const paper = theme.slabKind === "paper";
  const sp = woodOf(theme, "slab");
  return cached(`slab|${paper ? "paper" : sp}|${w}|${h}|${res}|${theme.slab}|${theme.slabGrain}|${theme.slabHi}`, () => {
    const tiles = paper
      ? paperTiles({ base: theme.slab, grain: mixRgb(theme.slab, "#000", 0.35), hi: theme.slabGrain })
      : woodTiles(sp, { base: theme.slab, grain: theme.slabGrain, hi: isDark(theme.slab) ? theme.slabHi : null }, [0.14, 0.4], isDark(theme.slab) ? 0.26 : 0.42);
    if (!tiles) return null;
    return surface(w, h, res, {
      tiles,
      angle: 0.03,
      span: paper ? 384 : Math.max(w, h) * 1.1,
      planks: 0,
      seed: 5,
      wear: paper ? { at: { x: w / 2, y: h, r: Math.max(w, h) * 0.6 }, light: 0, matte: 0, low: 0.1 } : wearFor(theme.slab, { x: w / 2, y: h, r: Math.max(w, h) * 0.7 }, 0.6),
    });
  });
}

/** 摆件的木头（罐身、盒子）：枣木，打过漆。size 是要铺的边长（CSS 像素）。 */
const PROP_PAL = { base: "#8a5530", grain: "#3d200c", hi: "#b88050" };
function propWood(size, angle, seed) {
  if (state !== "ready") return null;
  return cached(`prop|${size}|${angle.toFixed(2)}|${seed}`, () => {
    const tiles = woodTiles(PROP_WOOD, PROP_PAL, [0.5, 0.82], 0.8);
    return tiles && surface(size, size, 2, { tiles, angle, span: size * 1.6, planks: 0, seed });
  });
}

/** 罐身的底色：木纹铺满圆、外沿压暗（圆鼓往下转过去）、车旋的细圈。画了回 true。 */
export function woodBowlAlbedo(g, x, y, r, seed = 1) {
  const s = propWood(Math.ceil(2 * r), 0.35 + seed * 0.7, 11 + seed);
  if (!s) return false;
  g.save();
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.clip();
  g.drawImage(s.alb, x - r, y - r, 2 * r, 2 * r);
  const sh = g.createRadialGradient(x - r * 0.25, y - r * 0.3, r * 0.2, x, y, r);
  sh.addColorStop(0, "rgba(255,225,190,0.12)");
  sh.addColorStop(0.65, "rgba(0,0,0,0)");
  sh.addColorStop(1, "rgba(25,10,2,0.55)");
  g.fillStyle = sh;
  g.fillRect(x - r, y - r, 2 * r, 2 * r);
  const R = rand(seed * 17 + 3);
  for (let k = 0; k < 14; k++) {
    g.strokeStyle = R() < 0.5 ? "rgba(30,12,2,0.10)" : "rgba(255,230,200,0.07)";
    g.lineWidth = 0.4 + R() * 0.5;
    g.beginPath();
    g.arc(x, y, r * (0.78 + k * 0.016), 0, TAU);
    g.stroke();
  }
  g.restore();
  return true;
}
/** 罐身的起伏和光泽（光照层；罐口里面不动）。 */
export function woodBowlRelief(hg, mg, e, x, y, r, seed = 1) {
  const s = propWood(Math.ceil(2 * r), 0.35 + seed * 0.7, 11 + seed);
  if (!s) return false;
  for (const [g, c, a, op] of [
    [hg, s.hgt, 0.5 / e.hmax, "lighter"],
    [mg, s.gls, 1, "source-over"],
  ]) {
    g.save();
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
    g.arc(x, y, r * 0.75, 0, TAU, true);
    g.clip("evenodd");
    g.globalCompositeOperation = op;
    g.globalAlpha = a;
    g.drawImage(c, x - r, y - r, 2 * r, 2 * r);
    g.restore();
  }
  return true;
}
/** 盒子的底色：四条边顺边走纹、四角斜拼（一道细缝），里面的底横纹、深一点。画了回 true。 */
export function woodBoxAlbedo(g, x0, y0, w, h, inset, round) {
  return frame(g, "alb", x0, y0, w, h, inset, round);
}
/** 盒子的起伏和光泽（光照层）。 */
export function woodBoxRelief(hg, mg, e, x0, y0, w, h, inset, round) {
  hg.save();
  hg.globalCompositeOperation = "lighter";
  hg.globalAlpha = 0.6 / e.hmax;
  const ok = frame(hg, "hgt", x0, y0, w, h, inset, round);
  hg.restore();
  return ok && frame(mg, "gls", x0, y0, w, h, inset, round);
}
function frame(g, which, x0, y0, w, h, inset, round) {
  const size = Math.ceil(Math.max(w, h));
  const along = propWood(size, 0, 21);
  const across = propWood(size, Math.PI / 2, 23);
  if (!along || !across) return false;
  const x1 = x0 + w;
  const y1 = y0 + h;
  const ix0 = x0 + inset;
  const iy0 = y0 + inset;
  const ix1 = x1 - inset;
  const iy1 = y1 - inset;
  g.save();
  roundRectPath(g, x0, y0, w, h, round);
  g.clip();
  g.drawImage(along[which], x0, y0, size, size);
  if (which === "alb") {
    g.fillStyle = "rgba(30,12,3,0.35)";
    g.fillRect(ix0, iy0, ix1 - ix0, iy1 - iy0);
  }
  const side = (pts, img) => {
    g.save();
    g.beginPath();
    g.moveTo(...pts[0]);
    for (const p of pts.slice(1)) g.lineTo(...p);
    g.closePath();
    g.clip();
    g.drawImage(img, x0, y0, size, size);
    g.restore();
  };
  side([[x0, y0], [x1, y0], [ix1, iy0], [ix0, iy0]], along[which]);
  side([[x0, y1], [x1, y1], [ix1, iy1], [ix0, iy1]], along[which]);
  side([[x0, y0], [ix0, iy0], [ix0, iy1], [x0, y1]], across[which]);
  side([[x1, y0], [ix1, iy0], [ix1, iy1], [x1, y1]], across[which]);
  if (which === "alb") {
    g.strokeStyle = "rgba(25,10,2,0.45)";
    g.lineWidth = 0.7;
    for (const [a, b] of [
      [[x0, y0], [ix0, iy0]],
      [[x1, y0], [ix1, iy0]],
      [[x0, y1], [ix0, iy1]],
      [[x1, y1], [ix1, iy1]],
    ]) {
      g.beginPath();
      g.moveTo(...a);
      g.lineTo(...b);
      g.stroke();
    }
  }
  g.restore();
  return true;
}
function roundRectPath(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/**
 * 光照层关着时 board-view 的盘面纹理：木纹 / 纸纹的明暗叠在盘本来的颜色上（深处用 m.fiberInk、浅处用暖白，各按透明度），不改盘的颜色。
 * 画了回 true（paintSurface 就不再画它那一套线）。
 */
export function woodSurface2d(g, w, h, m) {
  if (state !== "ready" || (m.surface !== "wood" && m.surface !== "paper")) return false;
  const paper = m.surface === "paper";
  if (paper) paperMaps();
  const L = paper ? paperL : lumOf(maps.get("kaya").c);
  const ink = rgbOf(m.fiberInk ?? "#3a2a18");
  const ov = cached(`ov|${m.surface}|${ink}`, () => {
    const { T, v, mean } = L;
    const c = canvas(T, T);
    const g2 = ctx(c);
    const d = g2.createImageData(T, T);
    const k = paper ? 0.4 : 0.28;
    for (let i = 0; i < T * T; i++) {
      const dl = v[i] - mean;
      const o = i * 4;
      const col = dl < 0 ? ink : [255, 246, 228];
      d.data[o] = col[0];
      d.data[o + 1] = col[1];
      d.data[o + 2] = col[2];
      d.data[o + 3] = Math.min(255, Math.abs(dl) * 255 * k * (dl < 0 ? 1.4 : 0.45));
    }
    g2.putImageData(d, 0, 0);
    return c;
  });
  const sc = paper ? 1 : Math.max(w, h) * 1.1 / L.T;
  g.save();
  const pat = g.createPattern(ov, "repeat");
  pat.setTransform(new DOMMatrix().rotateSelf(1.7).scaleSelf(sc, sc));
  g.fillStyle = pat;
  g.fillRect(0, 0, w, h);
  g.restore();
  return true;
}
