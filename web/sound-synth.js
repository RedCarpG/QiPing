// @ts-check
// 声音的合成：全部用 Web Audio 程序合成（振荡器、噪声、滤波、包络），
// 不放外部音频文件。这里只管「一声怎么响」：每种声音是一个 voice(ctx, out, t, o)，往 out 上接节点、在 ctx 的时间 t 起响；
// 同一份代码给真的 AudioContext（web/sound.js）和渲染样音的 OfflineAudioContext（test/screens/render-sounds.mjs）用。
// 物理感：每一声 = 碰的那一下（短的噪声，滤成那种材料的亮度）+ 材料自己的几个振动模态（正弦，各自衰减，高的衰减快）+ 底下的闷响（音高往下掉的正弦）。
// 同一种每次略有不同：o.rng 给音高 ±4%、响度 ±1.5 dB、衰减 ±10% 的抖动，噪声从缓冲里随机一处起。
// o.far：她的子（在对面，远一点）——低通 3.2 kHz、轻 3 dB。
// 各种声音的响度（TRIM）按「音量 1 时峰值约 −3 dBFS（鼓、关键一手），别的更轻」调过，渲染脚本量出来写在 docs/board-games/plan-done.md。
import { LEGACY_GAINS, VOLUME_DEFAULT, gainOf as volumeGain } from "./volume.js";

/** @typedef {{ rng?: () => number, far?: boolean, game?: "gomoku" | "go" | "xiangqi", piece?: string, by?: string, n?: number, i?: number, gain?: number, noLead?: boolean, on?: string, kind?: string }} VoiceOpts */
/** @typedef {{ rng?: () => number, level?: "light" | "rain" | "storm" }} BedOpts */

const noiseCache = new WeakMap();

/** 一秒的白噪声（每个 ctx 一份；固定种子，渲染出来每次一样）。 */
function noiseOf(ctx) {
  let b = noiseCache.get(ctx);
  if (b) return b;
  const n = Math.floor(ctx.sampleRate);
  b = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = b.getChannelData(0);
  let s = 0x9e3779b9;
  for (let i = 0; i < n; i++) {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    d[i] = ((s >>> 0) / 4294967296) * 2 - 1;
  }
  noiseCache.set(ctx, b);
  return b;
}

/** 固定种子的随机（渲染样音用；真的播放用 Math.random）。 */
export function seeded(seed) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

const MIN = 0.0001;

/** 包络：t 起 a 秒升到 peak，再 d 秒指数衰减到 −80 dB。 */
function env(param, t, peak, a, d) {
  // 先置 0：不然 t 之前是默认的 1，声源从两个采样点之间起时，第一个点会漏出一个满幅的尖刺（渲染时量出来的）
  param.value = 0;
  param.setValueAtTime(0, t);
  param.linearRampToValueAtTime(peak, t + a);
  param.exponentialRampToValueAtTime(MIN, t + a + d);
}

/** 一个振动模态（正弦）：频率 f、响度 g、衰减 d 秒；bend：音高从 f × bend 滑到 f（打击时的音高下滑）。 */
function mode(ctx, out, t, f, g, d, { a = 0.0015, bend = 1, bendT = 0.03, type = "sine" } = {}) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f * bend, t);
  if (bend !== 1) o.frequency.exponentialRampToValueAtTime(f, t + bendT);
  const e = ctx.createGain();
  env(e.gain, t, g, a, d);
  o.connect(e).connect(out);
  o.start(t);
  o.stop(t + a + d + 0.02);
  return o;
}

/** 一下噪声：滤波 type（bandpass / highpass / lowpass）、中心 f、Q；响度 g、衰减 d。 */
function burst(ctx, out, t, rng, { type = "bandpass", f, q = 1, g, d, a = 0.0008 }) {
  const s = ctx.createBufferSource();
  s.buffer = noiseOf(ctx);
  const flt = ctx.createBiquadFilter();
  flt.type = type;
  flt.frequency.setValueAtTime(f, t);
  flt.Q.setValueAtTime(q, t);
  const e = ctx.createGain();
  env(e.gain, t, g, a, d);
  s.connect(flt).connect(e).connect(out);
  const off = rng() * 0.8;
  s.start(t, off);
  s.stop(t + a + d + 0.02);
  return s;
}

/** 闷响：正弦从 f0 掉到 f1（打在木头上那一下的「咚」）。 */
function thump(ctx, out, t, { f0, f1, g, d, drop = 0.06 }) {
  const o = ctx.createOscillator();
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(f1, t + drop);
  const e = ctx.createGain();
  env(e.gain, t, g, 0.002, d);
  o.connect(e).connect(out);
  o.start(t);
  o.stop(t + d + 0.03);
  return o;
}

/** 这一声自己的出口：她的子（far）低通、轻一点；trim 是这种声音的响度。 */
function busOf(ctx, out, t, trim, far) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(trim * (far ? 0.7 : 1), t);
  if (!far) {
    g.connect(out);
    return g;
  }
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.setValueAtTime(3200, t);
  lp.Q.setValueAtTime(0.5, t);
  g.connect(lp).connect(out);
  return g;
}

/** 抖动：x × (1 ± k)。 */
const jit = (rng, x, k) => x * (1 + (rng() * 2 - 1) * k);
/** 响度抖 ±1.5 dB。 */
const lvl = (rng) => 10 ** (((rng() * 2 - 1) * 1.5) / 20);

/** 各种声音的响度（音量 1 时），渲染样音量过。 */
export const TRIM = Object.freeze({
  stone: 0.62,
  goStone: 0.62,
  piece: 0.6,
  key: 0.62,
  tap: 0.22,
  crack: 0.24,
  shard: 0.3,
  clink: 0.42,
  check: 0.38,
  drum: 0.56,
  qing: 0.5,
  draw: 0.32,
  resign: 0.36,
  pin: 0.3,
  block: 0.12,
  guard: 0.38,
  stuck: 0.3,
  // 争一手翻了案
  concede: 0.3,
  // 窗外稀疏的那几声
  drip: 0.2,
  thunder: 0.3,
  bird: 0.09,
  crackle: 0.18,
  watch: 0.08,
});

// ── 落子 ─────────────────────────────

/** 五子棋：石子落在木盘上的「嗒」——亮而短的一下 + 石头的高模态 + 盘的一点木头。 */
function stone(ctx, out, t, o) {
  const r = o.rng ?? Math.random;
  const p = jit(r, 1, 0.04);
  const L = lvl(r);
  const b = busOf(ctx, out, t, TRIM.stone * L * (o.gain ?? 1), o.far);
  burst(ctx, b, t, r, { f: 4200 * p, q: 1.1, g: 0.55, d: jit(r, 0.012, 0.1) });
  burst(ctx, b, t, r, { type: "highpass", f: 7000, q: 0.7, g: 0.18, d: 0.005 });
  mode(ctx, b, t, 2650 * p, 0.26, jit(r, 0.034, 0.1));
  mode(ctx, b, t, 4080 * p, 0.15, jit(r, 0.024, 0.1));
  mode(ctx, b, t, 5870 * p, 0.08, 0.016);
  mode(ctx, b, t, 235 * p, 0.32, jit(r, 0.075, 0.1), { bend: 1.15 });
  mode(ctx, b, t, 412 * p, 0.17, jit(r, 0.05, 0.1));
  thump(ctx, b, t, { f0: 150 * p, f1: 92 * p, g: 0.26, d: 0.055 });
  return t + 0.12;
}

/** 围棋：略沉，带一点榧木盘的余响（几个盘的模态，衰减 0.2–0.35 秒）。 */
function goStone(ctx, out, t, o) {
  const r = o.rng ?? Math.random;
  const p = jit(r, 1, 0.04);
  const L = lvl(r);
  const b = busOf(ctx, out, t, TRIM.goStone * L * (o.gain ?? 1), o.far);
  burst(ctx, b, t, r, { f: 3500 * p, q: 1, g: 0.5, d: jit(r, 0.014, 0.1) });
  burst(ctx, b, t, r, { type: "highpass", f: 6500, q: 0.7, g: 0.12, d: 0.005 });
  mode(ctx, b, t, 2150 * p, 0.24, jit(r, 0.04, 0.1));
  mode(ctx, b, t, 3320 * p, 0.13, jit(r, 0.028, 0.1));
  mode(ctx, b, t, 4710 * p, 0.06, 0.018);
  mode(ctx, b, t, 172 * p, 0.42, jit(r, 0.14, 0.1), { bend: 1.2 });
  thump(ctx, b, t, { f0: 120 * p, f1: 70 * p, g: 0.36, d: 0.09 });
  // 盘的余响：很轻，拖一点尾巴
  const q = jit(r, 1, 0.02);
  mode(ctx, b, t + 0.004, 362 * q, 0.07, jit(r, 0.34, 0.1), { a: 0.006 });
  mode(ctx, b, t + 0.004, 588 * q, 0.045, jit(r, 0.25, 0.1), { a: 0.006 });
  mode(ctx, b, t + 0.004, 877 * q, 0.03, 0.18, { a: 0.006 });
  return t + 0.4;
}

/** 象棋：木子拍在纸、木上的「啪」——宽一点的拍击噪声 + 木子中空的模态 + 扁平的面压出的一点气。 */
function piece(ctx, out, t, o) {
  const r = o.rng ?? Math.random;
  const p = jit(r, 1, 0.05);
  const L = lvl(r);
  const b = busOf(ctx, out, t, TRIM.piece * L * (o.gain ?? 1), o.far);
  burst(ctx, b, t, r, { f: 1450 * p, q: 0.8, g: 0.6, d: jit(r, 0.03, 0.12) });
  burst(ctx, b, t, r, { type: "highpass", f: 5200, q: 0.6, g: 0.2, d: 0.008 });
  burst(ctx, b, t, r, { type: "lowpass", f: 420, q: 0.7, g: 0.32, d: 0.022 });
  mode(ctx, b, t, 530 * p, 0.3, jit(r, 0.06, 0.12), { bend: 1.08 });
  mode(ctx, b, t, 985 * p, 0.17, jit(r, 0.045, 0.12));
  mode(ctx, b, t, 1630 * p, 0.09, 0.03);
  thump(ctx, b, t, { f0: 130 * p, f1: 82 * p, g: 0.3, d: 0.06 });
  return t + 0.12;
}

/** 关键一手：同一个落子声，更低、更重，底下一记沉的「咚」和一阵余震（盘在震、四周的子被震起来又落下）。 */
function key(ctx, out, t, o) {
  const r = o.rng ?? Math.random;
  const game = o.game ?? "gomoku";
  const b = busOf(ctx, out, t, TRIM.key * lvl(r), o.far);
  const base = game === "xiangqi" ? piece : game === "go" ? goStone : stone;
  // 同一个落子声，降 2–3 个半音、更响
  const low = ctx.createGain();
  low.gain.setValueAtTime(1, t);
  low.connect(b);
  const p = jit(r, 0.86, 0.02);
  // 落子声本身（音高靠 bend 不好整体降，这里用一份降了音高的同款）
  heavy(ctx, low, t, r, game, p);
  thump(ctx, b, t, { f0: 105, f1: 46, g: 0.75, d: 0.32, drop: 0.12 });
  burst(ctx, b, t, r, { type: "lowpass", f: 190, q: 0.8, g: 0.35, d: 0.55, a: 0.01 });
  // 余震：四周的子被震起来、落回去，几下很轻的「嗒」
  const n = 4;
  for (let i = 0; i < n; i++) {
    const at = t + 0.07 + i * jit(r, 0.045, 0.3) + r() * 0.02;
    const sub = ctx.createGain();
    sub.gain.setValueAtTime(0.11 * (1 - i / (n + 1)), at);
    sub.connect(b);
    base(ctx, sub, at, { rng: r });
  }
  return t + 0.9;
}

/** 关键一手里那一下落子（降了音高的同款，不抖响度）。 */
function heavy(ctx, out, t, r, game, p) {
  if (game === "xiangqi") {
    burst(ctx, out, t, r, { f: 1250 * p, q: 0.8, g: 0.6, d: 0.04 });
    burst(ctx, out, t, r, { type: "lowpass", f: 380, q: 0.7, g: 0.45, d: 0.035 });
    mode(ctx, out, t, 470 * p, 0.34, 0.09, { bend: 1.1 });
    mode(ctx, out, t, 880 * p, 0.18, 0.06);
    mode(ctx, out, t, 1450 * p, 0.08, 0.035);
    return;
  }
  const go = game === "go";
  burst(ctx, out, t, r, { f: (go ? 3100 : 3700) * p, q: 1, g: 0.55, d: 0.016 });
  mode(ctx, out, t, (go ? 1900 : 2300) * p, 0.26, 0.05);
  mode(ctx, out, t, (go ? 2950 : 3550) * p, 0.13, 0.032);
  mode(ctx, out, t, (go ? 150 : 205) * p, 0.5, go ? 0.22 : 0.14, { bend: 1.2 });
  mode(ctx, out, t + 0.004, 330 * p, 0.09, 0.5, { a: 0.006 });
  mode(ctx, out, t + 0.004, 540 * p, 0.06, 0.36, { a: 0.006 });
}

/** 「敲」（关键一手之后五颗从一头敲到另一头）：落子声的轻版。 */
function tap(ctx, out, t, o) {
  const r = o.rng ?? Math.random;
  const b = busOf(ctx, out, t, TRIM.tap * lvl(r), false);
  const p = jit(r, 1.05, 0.03) * (1 + (o.i ?? 0) * 0.012);
  burst(ctx, b, t, r, { f: 4400 * p, q: 1.4, g: 0.45, d: 0.009 });
  mode(ctx, b, t, 2750 * p, 0.25, 0.028);
  mode(ctx, b, t, 4200 * p, 0.12, 0.018);
  mode(ctx, b, t, 250 * p, 0.2, 0.05);
  return t + 0.08;
}

// ── 吃子 ─────────────────────────────

/**
 * 象棋吃子（要让人联想到战场，车马炮各带一点自己形象的特色）：t 是吃的那颗压实那一下。
 *   共同：兵刃相交的一声「铛」（钢的不谐和泛音，两片刃略微错开、互相打架）+ 一记低的战鼓 + 木子碎裂（压在底下）。
 *   o.by 吃子的那颗（车马炮用简化的来势：herald 的 lite）（che 车 / ma 马 / pao 炮 / bing 兵卒 / shi 士 / xiang 象 / jiang 将帅）在 t 之前起一小段自己的「来势」（≤ 0.42 秒）：
 *     车：战车冲过来（轰隆、车轮颠、车厢咯咯）；马：战马奔过来（三拍一组的蹄、地震、马具）；炮：远处开炮、炮弹呼啸、撞上炸开；兵：长枪一挺、枪尖刺穿（撕开 +「噗」）；
 *     象：战象两步很沉的踏；士：先格挡一下「锵」，将帅：先格挡两下。「铛」要脆、像兵器相接，炮要有开炮 / 撞击，出鞘要清脆，象要闷，兵要刺穿。
 *   o.n 被吃的那颗碎成几块（8 大子 / 6 士象 / 4 兵卒）：越大越响、鼓越重。碎块落下的细响另起（shard）。
 * 只有木裂会没有紧张、压迫感，所以加了锣钹，要像战场。
 */
function crack(ctx, out, t, o) {
  const r = o.rng ?? Math.random;
  const big = o.n ?? 6;
  const b = busOf(ctx, out, t, TRIM.crack * lvl(r) * (0.6 + big * 0.05), o.far);
  const heavyHit = big >= 8;
  // 整体送一点进野外的回响（来势、刃、鼓都在里面）
  const wetIn = ctx.createGain();
  wetIn.gain.setValueAtTime(1, t);
  wetIn.connect(space(ctx, out, t, 0.45));
  const dry = b;
  dry.connect(wetIn);
  if (!o.noLead) herald(ctx, b, t, r, o.by ?? "che", true);
  // 兵刃相交：一声「铛」
  clang(ctx, b, t, r, { f: jit(r, heavyHit ? 900 : 1100, 0.05), g: heavyHit ? 0.9 : 0.75, d: heavyHit ? 0.8 : 0.6 });
  // 战鼓：一记低的
  mode(ctx, b, t, jit(r, 64, 0.04), heavyHit ? 0.8 : 0.55, heavyHit ? 0.5 : 0.35, { a: 0.003, bend: 1.6, bendT: 0.09 });
  burst(ctx, b, t, r, { type: "lowpass", f: 600, q: 0.8, g: 0.4, d: 0.04 });
  // 木子碎裂（压在底下）：「咔」几下劈啪 + 一下撕裂
  const grit = gritOf(ctx, b, t, 3);
  for (let i = 0; i < 4; i++) {
    const at = t + 0.008 + i * jit(r, 0.009, 0.4);
    burst(ctx, grit, at, r, { type: "highpass", f: jit(r, 2200, 0.25), q: 0.8, g: 0.32 * (1 - i * 0.15), d: jit(r, 0.007, 0.3) });
  }
  const at = t + 0.04;
  burst(ctx, grit, at, r, { f: jit(r, 1300, 0.1), q: 0.6, g: 0.45, d: jit(r, 0.08, 0.15), a: 0.002 });
  mode(ctx, b, at, jit(r, 620, 0.06), 0.2, 0.07, { bend: 1.5, bendT: 0.04 });
  return t + 0.8;
}

/**
 * 兵器相击「锵」：
 *   撞击的体（中频的宽噪声，过载）+ 一下脆的击；
 *   金属噪声（几支不谐和的方波滤到 2–6 kHz，钹、刀剑那种粗糙的金属）；
 *   密的不谐和泛音（十几根，频率不成比例、各自衰减，每根配一根略微错开的，抖着）；
 *   刃擦着刃滑开的一下「呲」。
 * 「铛」要脆；「锵」不能像几根干净的正弦、音高、短的玻璃小铃：做成上面这样，基音放低到 1 kHz 上下，
 * 吃子整体加一点野外的空旷回响（space）。
 */
function clang(ctx, out, t, r, { f, g, d }) {
  const grit = gritOf(ctx, out, t, 2.6);
  burst(ctx, grit, t, r, { f: 1500, q: 0.5, g: g * 0.75, d: 0.022, a: 0.0005 });
  burst(ctx, out, t, r, { type: "highpass", f: 3500, q: 0.7, g: g * 0.45, d: 0.012, a: 0.0005 });
  // 金属噪声
  const bp = ctx.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.setValueAtTime(3600, t);
  bp.Q.setValueAtTime(0.7, t);
  const me = ctx.createGain();
  env(me.gain, t, g * 0.5, 0.0008, d * 0.45);
  bp.connect(me).connect(grit);
  for (const k of [1, 1.47, 1.83, 2.37, 2.91, 3.53]) {
    const o = ctx.createOscillator();
    o.type = "square";
    o.frequency.setValueAtTime(f * 0.5 * k * jit(r, 1, 0.01), t);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.1, t);
    o.connect(og).connect(bp);
    o.start(t);
    o.stop(t + d * 0.45 + 0.05);
  }
  // 密的不谐和泛音
  const n = 13;
  for (let i = 0; i < n; i++) {
    const fk = f * (0.62 + i * 0.47 + r() * 0.35);
    const a2 = g * 0.11 / Math.sqrt(1 + i * 0.6);
    const dk = d * (0.35 + r() * 0.65) / (1 + i * 0.12);
    mode(ctx, out, t, fk, a2, dk, { a: 0.0006 });
    mode(ctx, out, t, fk * jit(r, 1.011, 0.004), a2 * 0.6, dk * 0.8, { a: 0.0006 });
  }
  scrape(ctx, out, t + 0.015, t + 0.17, r, { f0: f * 2.4, f1: f * 3.4, g: g * 0.28, q: 3 });
}

/** 野外的空旷回响：一段生成的冲激响应（噪声 × 指数衰减、偏暗），每个 ctx 一份。回接进去的入口（湿声）。 */
const irCache = new WeakMap();
function space(ctx, out, t, wet) {
  let ir = irCache.get(ctx);
  if (!ir) {
    const sr = ctx.sampleRate;
    const n = Math.floor(sr * 0.9);
    ir = ctx.createBuffer(2, n, sr);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      const rnd = seeded(31 + c);
      let lp = 0;
      for (let i = 0; i < n; i++) {
        const x = rnd() * 2 - 1;
        lp += (x - lp) * 0.35;
        // 前 25 毫秒先空着一点（离得远），再指数衰减
        const tt = i / sr;
        d[i] = lp * (tt < 0.025 ? tt / 0.025 : 1) * Math.exp(-tt * 6.5);
      }
    }
    irCache.set(ctx, ir);
  }
  const cv = ctx.createConvolver();
  cv.buffer = ir;
  const g = ctx.createGain();
  g.gain.setValueAtTime(wet, t);
  cv.connect(g).connect(out);
  return cv;
}

/** 刮：窄带噪声从 f0 扫到 f1，一下起来、撑着、到 t1 收（刃擦刃、剑出鞘）。 */
function scrape(ctx, out, t0, t1, r, { f0, f1, g, q = 8 }) {
  const s = ctx.createBufferSource();
  s.buffer = noiseOf(ctx);
  s.loop = true;
  const bp = ctx.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.setValueAtTime(f0, t0);
  bp.frequency.exponentialRampToValueAtTime(f1, t1);
  bp.Q.setValueAtTime(q, t0);
  const e = ctx.createGain();
  e.gain.value = 0;
  e.gain.setValueAtTime(0, t0);
  e.gain.linearRampToValueAtTime(g, t0 + 0.012);
  e.gain.setValueAtTime(g * 0.8, t1 - 0.03);
  e.gain.linearRampToValueAtTime(0, t1);
  s.connect(bp).connect(e).connect(out);
  s.start(t0, r() * 0.5);
  s.stop(t1 + 0.02);
}

/** 开炮：一下炸开的脆响 + 很低的轰（过载）+ 拖着的滚。far：远处那一声（低通、轻）。 */
function cannon(ctx, out, t, r, { g, far = false }) {
  let o = out;
  if (far) {
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(800, t);
    lp.connect(out);
    o = lp;
  }
  const grit = gritOf(ctx, o, t, 3);
  burst(ctx, grit, t, r, { type: "highpass", f: 900, q: 0.6, g: g * 0.7, d: 0.035, a: 0.0005 });
  thump(ctx, grit, t, { f0: 75, f1: 27, g: g, d: far ? 0.5 : 0.7, drop: 0.18 });
  burst(ctx, o, t, r, { type: "lowpass", f: 200, q: 0.6, g: g * 0.7, d: far ? 0.6 : 0.9, a: 0.008 });
}

/** 炮弹撞上、炸开：宽的一记爆（过载）+ 低的轰 + 几下碎石落下。 */
function blast(ctx, out, t, r, { g }) {
  const grit = gritOf(ctx, out, t, 3.5);
  burst(ctx, grit, t, r, { f: 1100, q: 0.5, g: g * 0.9, d: 0.13, a: 0.0008 });
  burst(ctx, grit, t, r, { type: "highpass", f: 3000, q: 0.6, g: g * 0.5, d: 0.03, a: 0.0005 });
  thump(ctx, grit, t, { f0: 95, f1: 30, g: g * 0.9, d: 0.5, drop: 0.14 });
  burst(ctx, out, t + 0.02, r, { type: "lowpass", f: 260, q: 0.6, g: g * 0.6, d: 0.7, a: 0.01 });
  for (let i = 0; i < 4; i++) {
    const at = t + 0.12 + i * jit(r, 0.07, 0.4);
    burst(ctx, out, at, r, { type: "lowpass", f: jit(r, 1400, 0.3), q: 0.8, g: g * 0.16 * (1 - i * 0.2), d: 0.02 });
  }
}

/** 一阵风声：带通的噪声从 f0 扫到 f1，越来越响、到 t1 戛然而止（长枪一挺、石弹破空、剑出鞘）。 */
function whoosh(ctx, out, t0, t1, r, { f0, f1, g, q = 1.4 }) {
  const s = ctx.createBufferSource();
  s.buffer = noiseOf(ctx);
  s.loop = true;
  const bp = ctx.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.setValueAtTime(f0, t0);
  bp.frequency.exponentialRampToValueAtTime(f1, t1);
  bp.Q.setValueAtTime(q, t0);
  const e = ctx.createGain();
  e.gain.value = 0;
  e.gain.setValueAtTime(0, t0);
  e.gain.linearRampToValueAtTime(g * 0.25, t0 + (t1 - t0) * 0.5);
  e.gain.linearRampToValueAtTime(g, t1 - 0.005);
  e.gain.linearRampToValueAtTime(0, t1 + 0.01);
  s.connect(bp).connect(e).connect(out);
  s.start(t0, r() * 0.5);
  s.stop(t1 + 0.03);
}

/** 马蹄：一下踏地（低的「咚」+ 土的闷噪）。 */
function hoof(ctx, out, t, r, g) {
  // 蹄铁砸进土里：低的「咚」+ 土的闷噪 + 一点碎石被踢开（带一点毛刺）
  thump(ctx, out, t, { f0: jit(r, 175, 0.1), f1: 68, g, d: 0.08, drop: 0.04 });
  burst(ctx, out, t, r, { type: "lowpass", f: jit(r, 900, 0.15), q: 0.8, g: g * 0.65, d: 0.03 });
  burst(ctx, out, t + 0.004, r, { f: jit(r, 2300, 0.2), q: 1.2, g: g * 0.22, d: 0.02 });
}

/** 地在震：很低的滚（噪声低通），从 t0 涨到 t1。 */
function rumble(ctx, out, t0, t1, r, { g, f0 = 90, f1 = 200 }) {
  const s = ctx.createBufferSource();
  s.buffer = noiseOf(ctx);
  s.loop = true;
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.setValueAtTime(f0, t0);
  lp.frequency.linearRampToValueAtTime(f1, t1);
  const e = ctx.createGain();
  e.gain.value = 0;
  e.gain.setValueAtTime(0, t0);
  e.gain.linearRampToValueAtTime(g, t1 - 0.01);
  e.gain.linearRampToValueAtTime(0, t1 + 0.05);
  s.connect(lp).connect(e).connect(out);
  s.start(t0, r() * 0.5);
  s.stop(t1 + 0.08);
}

/** 吃子、将军前面那一小段「来势」（在 t 之前，≤ 0.32 秒），按棋子。 */
function herald(ctx, out, t, r, by, lite = false) {
  // lite：吃子用的简化版（车马炮「吃」的稍微简化，不用三拍）；将军用全的
  if (lite && by === "che") {
    // 战车冲过来（短）：轰隆 + 两下车轮颠 + 几下车厢咯咯
    rumble(ctx, out, t - 0.2, t, r, { g: 0.6, f0: 140, f1: 320 });
    thump(ctx, out, t - 0.15 * jit(r, 1, 0.1), { f0: 115, f1: 52, g: 0.3, d: 0.06, drop: 0.035 });
    thump(ctx, out, t - 0.06 * jit(r, 1, 0.15), { f0: 120, f1: 52, g: 0.42, d: 0.06, drop: 0.035 });
    for (const dt of [0.17, 0.11, 0.04]) burst(ctx, out, t - dt * jit(r, 1, 0.2), r, { f: jit(r, 950, 0.25), q: 2.5, g: 0.16, d: 0.012 });
    return;
  }
  if (lite && by === "ma") {
    // 一下蹄、一下重踏：哒—咚
    rumble(ctx, out, t - 0.16, t, r, { g: 0.25 });
    hoof(ctx, out, t - 0.13 * jit(r, 1, 0.08), r, 0.32);
    hoof(ctx, out, t - 0.03, r, 0.5);
    return;
  }
  if (lite && by === "pao") {
    // 短的破空 + 撞上炸开
    whoosh(ctx, out, t - 0.22, t, r, { f0: 3400, f1: 900, g: 0.22, q: 5 });
    blast(ctx, out, t, r, { g: 0.38 });
    return;
  }
  if (by === "che") {
    // 战车冲过来（不用锯齿「吱」和规整的一抖一抖，免得像玩具）：
    // 低处的轰隆越来越近 + 车轮碾过石头几下不规则的闷颠 + 车厢木头一路咯咯响 + 偶尔金属配件碰一下
    const t0 = t - 0.34;
    const s = ctx.createBufferSource();
    s.buffer = noiseOf(ctx);
    s.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(130, t0);
    lp.frequency.linearRampToValueAtTime(320, t);
    const e = ctx.createGain();
    e.gain.setValueAtTime(0, t0);
    e.gain.linearRampToValueAtTime(0.7, t - 0.01);
    e.gain.linearRampToValueAtTime(0, t + 0.04);
    s.connect(lp).connect(e).connect(out);
    s.start(t0, r() * 0.5);
    s.stop(t + 0.06);
    // 车轮颠
    let at = t0 + 0.03;
    for (let i = 0; at < t - 0.03; i++) {
      const k = (at - t0) / (t - t0);
      thump(ctx, out, at, { f0: jit(r, 120, 0.15), f1: 52, g: 0.18 + 0.3 * k, d: 0.06, drop: 0.035 });
      at += jit(r, 0.075, 0.35);
    }
    // 车厢木头咯咯
    at = t0 + 0.01;
    while (at < t - 0.015) {
      const k = (at - t0) / (t - t0);
      burst(ctx, out, at, r, { f: jit(r, 950, 0.25), q: 2.5, g: 0.08 + 0.12 * k, d: 0.012 });
      mode(ctx, out, at, jit(r, 520, 0.1), 0.03 + 0.04 * k, 0.03);
      at += jit(r, 0.04, 0.5);
    }
    // 金属配件
    for (const dt of [0.21, 0.09]) mode(ctx, out, t - dt * jit(r, 1, 0.2), jit(r, 3300, 0.08), 0.025, 0.06, { a: 0.0008 });
  } else if (by === "ma") {
    // 战马奔过来（：三拍一组的奔蹄（哒哒—咚），一组比一组近、重；地在震；马具的铁环碰两下
    const t0 = t - 0.36;
    rumble(ctx, out, t0, t, r, { g: 0.35 });
    const beats = [0, 0.055, 0.12, 0.2, 0.255, 0.32];
    for (const [i, bt] of beats.entries()) {
      const at = t0 + bt * jit(r, 1, 0.04);
      if (at >= t - 0.01) continue;
      const k = (at - t0) / (t - t0);
      hoof(ctx, out, at, r, (i % 3 === 2 ? 0.42 : 0.28) * (0.55 + 0.6 * k));
    }
    for (const dt of [0.27, 0.13]) {
      const at = t - dt * jit(r, 1, 0.15);
      mode(ctx, out, at, jit(r, 2600, 0.06), 0.03, 0.08, { a: 0.0008 });
      mode(ctx, out, at + 0.012, jit(r, 3900, 0.06), 0.02, 0.06, { a: 0.0008 });
    }
  } else if (by === "pao") {
    // 远处开炮（带一点回声）、炮弹破空（尖啸往下走 + 底下一层翻滚的气流），撞上炸开
    const tf = t - 0.44;
    cannon(ctx, out, tf, r, { g: 0.38, far: true });
    const echo = space(ctx, out, tf, 0.6);
    const send = ctx.createGain();
    send.gain.setValueAtTime(0.5, tf);
    send.connect(echo);
    cannon(ctx, send, tf, r, { g: 0.3, far: true });
    whoosh(ctx, out, t - 0.36, t, r, { f0: 3600, f1: 900, g: 0.22, q: 6 });
    whoosh(ctx, out, t - 0.3, t, r, { f0: 500, f1: 1400, g: 0.28, q: 0.8 });
    blast(ctx, out, t, r, { g: 0.38 });
  } else if (by === "bing") {
    // 长枪一挺（风声往上挑），枪尖一点「叮」，刺穿：一下撕开 +「噗」
    whoosh(ctx, out, t - 0.12, t - 0.004, r, { f0: 700, f1: 2800, g: 0.35 });
    mode(ctx, out, t, jit(r, 3800, 0.05), 0.12, 0.04, { a: 0.0005 });
    burst(ctx, out, t, r, { type: "highpass", f: 4000, q: 0.7, g: 0.3, d: 0.008, a: 0.0005 });
    const grit = gritOf(ctx, out, t, 2.5);
    whoosh(ctx, grit, t + 0.004, t + 0.085, r, { f0: 2600, f1: 650, g: 0.5, q: 2 });
    burst(ctx, out, t + 0.06, r, { type: "lowpass", f: 520, q: 0.7, g: 0.45, d: 0.06, a: 0.002 });
  } else if (by === "xiang") {
    // 战象（：两步很沉的踏（第二步更重），每一步地都在抖，旁边的木头家什被震得咯咯两下
    for (const [i, dt] of [0.34, 0.12].entries()) {
      const at = t - dt * jit(r, 1, 0.05);
      const g = i ? 0.45 : 0.3;
      thump(ctx, out, at, { f0: 78, f1: 30, g, d: 0.45, drop: 0.12 });
      mode(ctx, out, at, jit(r, 42, 0.05), g * 0.4, 0.55, { a: 0.006 });
      burst(ctx, out, at, r, { type: "lowpass", f: 160, q: 0.7, g: g * 0.8, d: 0.25, a: 0.004 });
      for (let j = 0; j < 3; j++) {
        const rt = at + 0.03 + j * jit(r, 0.035, 0.4);
        burst(ctx, out, rt, r, { f: jit(r, 800, 0.3), q: 2, g: g * 0.12, d: 0.012 });
      }
    }
  } else {
    // 士、将帅：先格挡（轻的、短的、高一点的「锵」），再接主刃那一声；将帅连着两下
    // （出鞘的「噌」不能太卡通、像渍水，做成兵器碰撞）
    const parries = by === "jiang" ? [0.25, 0.13] : [0.15];
    parries.forEach((dt, i) => clang(ctx, out, t - dt, r, { f: jit(r, 1350 - i * 80, 0.04), g: 0.22 + i * 0.05, d: 0.3 }));
  }
}

/** 一点毛刺（tanh 过载）：木裂、弦打在琴板上那种粗糙。回接进去的入口。 */
function gritOf(ctx, out, t, drive) {
  const ws = ctx.createWaveShaper();
  const n = 1024;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(drive * x) / Math.tanh(drive);
  }
  ws.curve = curve;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.8, t);
  ws.connect(g).connect(out);
  return ws;
}

/** 钹（铙钹）：几支不谐和的方波叠在一起、滤到高处 + 高频噪声；d 短就是「闷住的」一记「嚓」。 */
function cymbal(ctx, out, t, r, { g, d }) {
  const hp = ctx.createBiquadFilter();
  hp.type = "highpass";
  hp.frequency.setValueAtTime(3800, t);
  hp.Q.setValueAtTime(0.7, t);
  const e = ctx.createGain();
  env(e.gain, t, g, 0.001, d);
  hp.connect(e).connect(out);
  const base = jit(r, 317, 0.03);
  for (const k of [1, 1.342, 1.2312, 1.6532, 1.9523, 2.1523]) {
    const o = ctx.createOscillator();
    o.type = "square";
    o.frequency.setValueAtTime(base * k * 2, t);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.12, t);
    o.connect(og).connect(hp);
    o.start(t);
    o.stop(t + d + 0.03);
  }
  burst(ctx, hp, t, r, { type: "highpass", f: 6000, q: 0.6, g: 0.9, d: d * 1.3 });
}

/** 锣：不谐和的一串泛音，音高往下滑（京剧大锣「仓」那种往下沉的）；glide 是起头比 f 高多少倍。 */
function gong(ctx, out, t, r, { f, g, d, glide = 1.06 }) {
  const ratios = [1, 1.52, 2.11, 2.73, 3.41, 4.2];
  const amps = [1, 0.7, 0.55, 0.4, 0.25, 0.15];
  ratios.forEach((k, i) => mode(ctx, out, t, f * k * jit(r, 1, 0.006), g * amps[i] * 0.3, d / (1 + i * 0.45), { a: 0.002, bend: glide, bendT: d * 0.4 }));
  burst(ctx, out, t, r, { f: f * 5, q: 0.9, g: g * 0.35, d: 0.03 });
}

/** 压迫：底下一团很低、互相打架的嗡（两个差几赫兹的低音 + 低处的闷噪），先涨一点再慢慢退——像屏住了一口气。 */
function dread(ctx, out, t, r, { g, d, f = 49 }) {
  const e = ctx.createGain();
  e.gain.value = 0;
  e.gain.setValueAtTime(0, t);
  e.gain.linearRampToValueAtTime(g, t + 0.09);
  e.gain.setTargetAtTime(0, t + 0.12, d / 4);
  e.connect(out);
  for (const [k, a] of [
    [1, 0.5],
    [1.06, 0.35],
    [2.02, 0.12],
  ]) {
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(f * k * jit(r, 1, 0.01), t);
    const og = ctx.createGain();
    og.gain.setValueAtTime(a, t);
    o.connect(og).connect(e);
    o.start(t);
    o.stop(t + d + 0.1);
  }
  const s = ctx.createBufferSource();
  s.buffer = noiseOf(ctx);
  s.loop = true;
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.setValueAtTime(140, t);
  const ng = ctx.createGain();
  ng.gain.setValueAtTime(0.5, t);
  s.connect(lp).connect(ng).connect(e);
  s.start(t, r() * 0.5);
  s.stop(t + d + 0.1);
}

/** 一粒碎块落在盘上（细的木头小响）；o.i 越大越轻。 */
function shard(ctx, out, t, o) {
  const r = o.rng ?? Math.random;
  const b = busOf(ctx, out, t, TRIM.shard * lvl(r) * (o.gain ?? 1), o.far);
  const p = jit(r, 1, 0.18);
  burst(ctx, b, t, r, { f: 3600 * p, q: 3, g: 0.5, d: jit(r, 0.012, 0.3) });
  mode(ctx, b, t, 2400 * p, 0.25, jit(r, 0.022, 0.2));
  mode(ctx, b, t, 1150 * p, 0.12, 0.018);
  return t + 0.05;
}

/** 围棋提子：一颗石子落进棋盒（石碰石的一声细「叮」+ 盒子木头一点闷）。 */
function clink(ctx, out, t, o) {
  const r = o.rng ?? Math.random;
  const b = busOf(ctx, out, t, TRIM.clink * lvl(r) * (o.gain ?? 1), false);
  const p = jit(r, 1, 0.06);
  burst(ctx, b, t, r, { f: 5200 * p, q: 1.6, g: 0.4, d: 0.007 });
  mode(ctx, b, t, 3150 * p, 0.3, jit(r, 0.035, 0.15));
  mode(ctx, b, t, 4720 * p, 0.17, 0.024);
  mode(ctx, b, t, 6900 * p, 0.06, 0.014);
  mode(ctx, b, t, 480 * p, 0.14, 0.06);
  return t + 0.08;
}

// ── 将军 ─────────────────────────────

/** 弦：几个泛音（略微不谐和），高的衰减快；wob：弦左右抖（音高、响度一起轻轻晃，慢慢停）。 */
function string(ctx, out, t, r, { f, d, g, wob = 0, bright = 1, n = 7 }) {
  const e = ctx.createGain();
  e.gain.setValueAtTime(g, t);
  e.connect(out);
  let lfo = null;
  if (wob) {
    // 弦震：8 赫兹左右的抖，从 wob 倍慢慢停（车弦震的「左右抖几下」）
    lfo = ctx.createOscillator();
    lfo.frequency.setValueAtTime(jit(r, 8.5, 0.08), t);
    const dep = ctx.createGain();
    dep.gain.setValueAtTime(wob, t);
    dep.gain.exponentialRampToValueAtTime(MIN, t + 0.7);
    lfo.connect(dep);
    lfo.start(t);
    lfo.stop(t + d + 0.05);
    const trem = ctx.createGain();
    trem.gain.setValueAtTime(1, t);
    dep.connect(trem.gain);
    e.disconnect();
    e.connect(trem).connect(out);
    lfo.dep = dep;
  }
  for (let k = 1; k <= n; k++) {
    const fk = f * k * (1 + 0.0009 * k * k);
    if (fk > 9000) break;
    const amp = (bright / k ** 1.05) * (k === 1 ? 1 : 0.8);
    const o = mode(ctx, e, t, fk, amp * 0.35, d / k ** 0.75, { a: 0.001 });
    if (lfo) {
      const cents = ctx.createGain();
      cents.gain.setValueAtTime(fk * 0.006, t);
      lfo.dep.connect(cents).connect(o.frequency);
    }
  }
  // 拨的那一下
  burst(ctx, e, t, r, { f: f * 6, q: 1.2, g: 0.25 * bright, d: 0.008 });
}

/**
 * 将军（武戏锣鼓的路子，要有紧张、压迫感；每颗子加一点自己的样子）：力到将身上那一下（t），按将军的那颗子——
 *   车：战车冲过来（0.34 秒），两根低弦差一个小二度一起被狠狠拨响、打在琴板上（弦真的在抖，两根互相打架）；
 *   马：战马奔过来（三拍一组的蹄、地在震、马具碰两下），一记重蹄踏地 + 闷住的钹「嚓」+ 一声小锣；
 *   炮：远处开炮（带回声）、炮弹破空、撞上炮架炸开（t − 0.15 秒），再一声往下沉的大锣「仓」；
 *   兵：长枪一挺的短风声，小锣一声「台」，轻。
 * 四种底下都垫一团很低、互相打架的嗡（dread），先涨后退，像屏住一口气；兵的最轻。
 */
function check(ctx, out, t, o) {
  const r = o.rng ?? Math.random;
  const b = busOf(ctx, out, t, TRIM.check * lvl(r), o.far);
  const k = o.piece ?? "che";
  if (k === "che") {
    const f = jit(r, 98, 0.02);
    if (!o.noLead) herald(ctx, b, t, r, "che");
    const grit = gritOf(ctx, b, t, 2.2);
    string(ctx, grit, t, r, { f, d: 1.3, g: 0.9, wob: 0.55, bright: 1.3, n: 9 });
    string(ctx, grit, t + 0.006, r, { f: f * 1.059, d: 1.1, g: 0.6, wob: 0.4, bright: 1.1, n: 9 });
    // 弦打在琴板上：一下脆的 + 一记闷的
    burst(ctx, b, t, r, { f: 2400, q: 1, g: 0.45, d: 0.012 });
    thump(ctx, b, t, { f0: 140, f1: 60, g: 0.55, d: 0.14 });
    dread(ctx, b, t, r, { g: 0.32, d: 1.3 });
  } else if (k === "ma") {
    // 战马奔过来，再重重一踏
    if (!o.noLead) herald(ctx, b, t, r, "ma");
    thump(ctx, b, t, { f0: 150, f1: 48, g: 0.85, d: 0.2, drop: 0.09 });
    burst(ctx, b, t, r, { type: "lowpass", f: 700, q: 0.8, g: 0.5, d: 0.05 });
    cymbal(ctx, b, t + 0.01, r, { g: 0.3, d: 0.14 });
    gong(ctx, b, t + 0.01, r, { f: jit(r, 330, 0.03), g: 0.5, d: 0.5, glide: 0.95 });
    dread(ctx, b, t, r, { g: 0.3, d: 1.1 });
  } else if (k === "pao") {
    // 隔山：炮架先被震——一声闷炮（低、粗、带地底的滚）
    const t0 = o.noLead ? t : t - 0.15;
    // 远处开炮，炮弹破空，撞上炮架炸开（和炮吃子同一段来势）
    const hg = ctx.createGain();
    hg.gain.setValueAtTime(0.55, t0);
    hg.connect(b);
    if (!o.noLead) herald(ctx, hg, t0, r, "pao");
    // 将被打到：大锣「仓」，往下沉
    gong(ctx, b, t, r, { f: jit(r, 175, 0.03), g: 0.38, d: 1.2, glide: 1.08 });
    cymbal(ctx, b, t, r, { g: 0.26, d: 0.3 });
    dread(ctx, b, t0, r, { g: 0.34, d: 1.4 });
  } else {
    // 长枪一挺，小锣「台」：音高往上挑
    if (!o.noLead) herald(ctx, b, t, r, "bing");
    gong(ctx, b, t, r, { f: jit(r, 560, 0.03), g: 0.5, d: 0.35, glide: 0.93 });
    thump(ctx, b, t, { f0: 130, f1: 70, g: 0.3, d: 0.08 });
    dread(ctx, b, t, r, { g: 0.14, d: 0.6, f: 62 });
  }
  return t + 1.4;
}

// ── 终局 ─────────────────────────────

/** 胜：一声堂鼓（低、有力）——鼓皮的几个模态 + 鼓槌打下去的一下 + 鼓腔。 */
function drum(ctx, out, t, o) {
  const r = o.rng ?? Math.random;
  const b = busOf(ctx, out, t, TRIM.drum * lvl(r), false);
  const f = jit(r, 62, 0.03);
  const o1 = mode(ctx, b, t, f, 0.85, jit(r, 0.95, 0.08), { a: 0.003, bend: 1.55, bendT: 0.11 });
  void o1;
  mode(ctx, b, t, f * 1.59, 0.32, 0.42, { a: 0.002, bend: 1.3, bendT: 0.08 });
  mode(ctx, b, t, f * 2.14, 0.16, 0.24, { a: 0.002, bend: 1.2, bendT: 0.06 });
  mode(ctx, b, t, f * 2.65, 0.08, 0.15, { a: 0.002 });
  burst(ctx, b, t, r, { type: "lowpass", f: 1700, q: 0.7, g: 0.4, d: 0.035, a: 0.001 });
  burst(ctx, b, t, r, { f: 210, q: 1.8, g: 0.3, d: 0.4, a: 0.004 });
  return t + 1.3;
}

/** 负：一声低的磬（石头的不谐和泛音，慢慢衰减；两个略微错开的基音慢慢起伏，沉）。 */
function qing(ctx, out, t, o) {
  const r = o.rng ?? Math.random;
  const b = busOf(ctx, out, t, TRIM.qing * lvl(r), false);
  const f = jit(r, 146, 0.02);
  // 木槌：软的一下
  burst(ctx, b, t, r, { type: "lowpass", f: 900, q: 0.7, g: 0.18, d: 0.03, a: 0.003 });
  mode(ctx, b, t, f, 0.5, 3.4, { a: 0.006 });
  mode(ctx, b, t, f * 1.006, 0.32, 3.0, { a: 0.006 });
  mode(ctx, b, t, f * 2.32, 0.24, 1.9, { a: 0.005 });
  mode(ctx, b, t, f * 3.86, 0.11, 1.1, { a: 0.004 });
  mode(ctx, b, t, f * 5.53, 0.05, 0.6, { a: 0.004 });
  return t + 3.5;
}

/** 和棋：更轻、更高的一声小磬（不悲不喜）。 */
function draw(ctx, out, t, o) {
  const r = o.rng ?? Math.random;
  const b = busOf(ctx, out, t, TRIM.draw * lvl(r), false);
  const f = jit(r, 392, 0.02);
  burst(ctx, b, t, r, { type: "lowpass", f: 1800, q: 0.7, g: 0.15, d: 0.02, a: 0.002 });
  mode(ctx, b, t, f, 0.5, 1.7, { a: 0.004 });
  mode(ctx, b, t, f * 1.004, 0.25, 1.5, { a: 0.004 });
  mode(ctx, b, t, f * 2.32, 0.18, 0.9, { a: 0.004 });
  mode(ctx, b, t, f * 3.86, 0.07, 0.5, { a: 0.003 });
  return t + 1.8;
}

/**
 * 争一手翻了案（docs/board-games/gufeng-refs.md §4）：她认「是我看浅了」时一句短的——三声琴上的泛音往下走（G5、E5、D5，
 * 后一声比前一声轻一点、晚一点，像说完了松一口气），末了一下很轻的指甲碰弦。只在这里响，别处不用。
 */
function concede(ctx, out, t, o) {
  const r = o.rng ?? Math.random;
  const b = busOf(ctx, out, t, TRIM.concede * lvl(r), false);
  const notes = [
    { at: 0, f: 784, g: 0.9 },
    { at: 0.17, f: 659, g: 0.75 },
    { at: 0.4, f: 587, g: 0.62 },
  ];
  for (const n of notes) string(ctx, b, t + jit(r, n.at, 0.06), r, { f: jit(r, n.f, 0.004), d: 1.5, g: n.g, bright: 0.55, n: 4 });
  burst(ctx, b, t + 0.95, r, { f: 2600, q: 1.4, g: 0.06, d: 0.012 });
  return t + 2;
}

/** 认输：一声闷的木鱼（中空的木头，短、轻）。 */
function resign(ctx, out, t, o) {
  const r = o.rng ?? Math.random;
  const b = busOf(ctx, out, t, TRIM.resign * lvl(r), false);
  const p = jit(r, 1, 0.03);
  burst(ctx, b, t, r, { f: 900 * p, q: 1.2, g: 0.35, d: 0.02 });
  mode(ctx, b, t, 392 * p, 0.6, 0.16, { a: 0.002, bend: 1.06 });
  mode(ctx, b, t, 1010 * p, 0.2, 0.06, { a: 0.002 });
  mode(ctx, b, t, 1580 * p, 0.07, 0.035);
  return t + 0.3;
}

/**
 * 定品（docs/board-games/gufeng-refs.md §2）：升品那一刻的短句——三个琴的泛音往上走（徵、宫、高一个八度的徵：D、G、D），
 * 最后一个留得久。只在升品时响，别处不用（「只出现一次的短促音乐提示」）。每个音：指甲拨一下 + 基音和两个谐音，高的谐音先没。
 */
function pin(ctx, out, t, o) {
  const r = o.rng ?? Math.random;
  const b = busOf(ctx, out, t, TRIM.pin * lvl(r), false);
  const notes = [
    { at: 0, f: 293.7, g: 0.7, d: 1.1 },
    { at: 0.26, f: 392, g: 0.75, d: 1.2 },
    { at: 0.6, f: 587.3, g: 0.9, d: 2.2 },
  ];
  for (const n of notes) {
    const at = t + n.at;
    const f = jit(r, n.f, 0.002);
    burst(ctx, b, at, r, { f: 2400, q: 1.2, g: 0.07 * n.g, d: 0.012 });
    mode(ctx, b, at, f, 0.5 * n.g, n.d, { a: 0.004 });
    mode(ctx, b, at, f * 1.003, 0.2 * n.g, n.d * 0.9, { a: 0.004 });
    mode(ctx, b, at, f * 2, 0.16 * n.g, n.d * 0.5, { a: 0.003 });
    mode(ctx, b, at, f * 3, 0.06 * n.g, n.d * 0.28, { a: 0.003 });
  }
  return t + 2.9;
}

/** 被拦（「确定吗？」出来那一下）：极轻的一下木击。 */
function block(ctx, out, t, o) {
  const r = o.rng ?? Math.random;
  const b = busOf(ctx, out, t, TRIM.block * lvl(r), false);
  const p = jit(r, 1, 0.04);
  burst(ctx, b, t, r, { f: 2600 * p, q: 1.5, g: 0.5, d: 0.01 });
  mode(ctx, b, t, 1240 * p, 0.4, 0.045);
  mode(ctx, b, t, 2210 * p, 0.16, 0.025);
  return t + 0.08;
}

/**
 * 将帅被拦（象棋：这样会被将军、将帅不能照面、先解将——走不了的那一下）：两记沉闷的警鼓「咚、咚」（蒙着的低鼓、短，第二下略重），
 * 底下一点很短的低嗡。是沉闷的警告鼓音。
 */
function guard(ctx, out, t, o) {
  const r = o.rng ?? Math.random;
  const b = busOf(ctx, out, t, TRIM.guard * lvl(r), false);
  const f = jit(r, 72, 0.03);
  [0, 0.17].forEach((dt, i) => {
    const at = t + dt;
    const g = i ? 1 : 0.75;
    // 鼓皮闷住：基音短、往下掉一点；毡头槌的软击（低通的一下）
    mode(ctx, b, at, f, 0.85 * g, 0.26, { a: 0.003, bend: 1.35, bendT: 0.06 });
    mode(ctx, b, at, f * 1.58, 0.25 * g, 0.12, { a: 0.003, bend: 1.2, bendT: 0.05 });
    burst(ctx, b, at, r, { type: "lowpass", f: 650, q: 0.7, g: 0.4 * g, d: 0.04, a: 0.002 });
    burst(ctx, b, at, r, { f: 180, q: 1.5, g: 0.25 * g, d: 0.15, a: 0.003 });
  });
  dread(ctx, b, t, r, { g: 0.14, d: 0.6, f: 52 });
  return t + 0.6;
}

/**
 * 走不了、被子挡住（象棋：蹩马腿、象眼被塞住）：一下小的警告——马、象碰在挡着的那颗子上：短的木头「咯」+ 一点闷，很轻。
 */
function stuck(ctx, out, t, o) {
  const r = o.rng ?? Math.random;
  const b = busOf(ctx, out, t, TRIM.stuck * lvl(r), false);
  const p = jit(r, 1, 0.04);
  burst(ctx, b, t, r, { f: 1500 * p, q: 1.5, g: 0.4, d: 0.012 });
  mode(ctx, b, t, 610 * p, 0.55, 0.06, { a: 0.0012 });
  mode(ctx, b, t, 1430 * p, 0.18, 0.03, { a: 0.001 });
  thump(ctx, b, t, { f0: 150, f1: 85, g: 0.3, d: 0.05 });
  // 碰了一下又顶了一下（更轻）
  mode(ctx, b, t + 0.07, 590 * p, 0.22, 0.04, { a: 0.0012 });
  return t + 0.15;
}

/**
 * 这一声要在命中（t）之前多早起（秒）：吃子、将军的「来势」。web/sound.js 拿它比离命中还有多久，不够就传 noLead（只响命中那一下）。
 * @param {string} kind @param {VoiceOpts & { by?: string }} o
 */
export function leadOf(kind, o = {}) {
  if (kind === "crack") return { che: 0.2, ma: 0.16, pao: 0.22, bing: 0.12, xiang: 0.36, shi: 0.15, jiang: 0.25 }[o.by ?? "che"] ?? 0.25;
  if (kind === "check") return { che: 0.34, ma: 0.36, pao: 0.59, bing: 0.12 }[o.piece ?? "che"] ?? 0.36;
  return 0;
}

// ── 窗外（环境声）─────────────────────────────
// docs/board-games/gufeng-refs.md §3。两类：
//   一直响的「底」（BEDS：雨幕、风、虫、雪）：bed(ctx, out, t, o) 接上一直响的节点，回 { stop(at) }。淡入淡出、声像、往哪边偏由接线的那一层
//   在 out 上做，这里只管它自己听起来是什么。底不能听出「一圈一圈」：噪声用 7 秒的长缓冲、两份错开速度叠着放，起伏用几支不成整数比的慢正弦。
//   稀疏的一声（VOICES 里的 drip、thunder、bird、crackle、watch）：和别的 voice 一样响一下就完，隔多久来一声由定时器按 AMBIENT_GAPS 排。
// 响度：BED_TRIM、TRIM 里那五个管各种之间拉平，AMBIENT_LEVEL 管整体。音量 1 时最响的雨、雷雨约 −42 LUFS，比曲（−29 LUFS）低十几分贝，落子的峰值约 −7 dBFS。

const longNoiseCache = new WeakMap();

/** 7 秒的白噪声（底用：一秒的那份循环起来听得出一圈一圈）。 */
function longNoiseOf(ctx) {
  let b = longNoiseCache.get(ctx);
  if (b) return b;
  const n = Math.floor(ctx.sampleRate * 7);
  b = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = b.getChannelData(0);
  const r = seeded(977);
  for (let i = 0; i < n; i++) d[i] = r() * 2 - 1;
  longNoiseCache.set(ctx, b);
  return b;
}

/** 一直响的噪声：长缓冲两份、速度错开（合起来几分钟才重复一次）。回 { node 出口, srcs }。 */
function hiss(ctx, t, r) {
  const mix = ctx.createGain();
  mix.gain.setValueAtTime(0.7, t);
  const srcs = [1, 0.811].map((rate) => {
    const s = ctx.createBufferSource();
    s.buffer = longNoiseOf(ctx);
    s.loop = true;
    s.playbackRate.setValueAtTime(rate, t);
    s.connect(mix);
    s.start(t, r() * 6);
    return s;
  });
  return { node: mix, srcs };
}

/** 慢慢起伏：几支不成整数比的慢正弦加到 param 上，合起来最多 ±depth。回这几支振荡器（停的时候要一起停）。 */
function drift(ctx, param, t, r, depth, freqs) {
  return freqs.map((f) => {
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(jit(r, f, 0.15), t);
    const g = ctx.createGain();
    g.gain.setValueAtTime(depth / freqs.length, t);
    o.connect(g).connect(param);
    o.start(t);
    return o;
  });
}

function filt(ctx, t, type, f, q = 0.7) {
  const n = ctx.createBiquadFilter();
  n.type = type;
  n.frequency.setValueAtTime(f, t);
  n.Q.setValueAtTime(q, t);
  return n;
}

function gainOf(ctx, t, g) {
  const n = ctx.createGain();
  n.gain.setValueAtTime(g, t);
  return n;
}

/** 底的把手：stop(at) 把所有声源停在 at。 */
const handle = (srcs) => ({
  stop(at) {
    for (const s of srcs) {
      try {
        s.stop(at);
      } catch {
        // 已经停了
      }
    }
  },
});

const patterCache = new WeakMap();

/**
 * 雨点打下来的那一层：5.3 秒的缓冲，里面每秒 density 颗雨点（每颗是一两毫秒、各自亮度不同的一下，轻重不一；
 * 不放特别重的——认得出来的那几下一圈一圈回来会被听出来，重的交给另外随机排的 drip），
 * 末尾绕回开头接着写，循环起来没有缝。
 */
function patterOf(ctx, density) {
  let m = patterCache.get(ctx);
  if (!m) patterCache.set(ctx, (m = new Map()));
  let b = m.get(density);
  if (b) return b;
  const sr = ctx.sampleRate;
  const n = Math.floor(sr * 5.3);
  b = ctx.createBuffer(1, n, sr);
  const d = b.getChannelData(0);
  const r = seeded(1543 + density);
  const drops = Math.round(density * 5.3);
  for (let k = 0; k < drops; k++) {
    const at = Math.floor(r() * n);
    const amp = r() ** 2 * 0.6 + 0.05;
    const len = Math.floor(sr * (0.0008 + r() * 0.0028));
    const colour = 0.25 + r() * 0.7;
    let lp = 0;
    for (let i = 0; i < len; i++) {
      lp += (r() * 2 - 1 - lp) * colour;
      d[(at + i) % n] += lp * amp * Math.exp((-5 * i) / len);
    }
  }
  m.set(density, b);
  return b;
}

/**
 * 雨的三档：雨幕多亮多响、屋顶上的闷响、瓦上的雨点多密多响、带不带风。
 * 游戏是在室内，雨声是从室内听到的，雨可能打在瓦片上——雨幕隔着墙和窗，高处的嘶嘶收掉（两道低通），
 * 多的是屋顶传下来的闷响；雨点是打在头顶瓦上的（带一点陶瓦的音）。贴着窗的那几点（drip 的窗纸、窗棂）近一点。
 */
const RAIN = Object.freeze({
  // 小雨（沙沙声不能密，小雨是稀稀疏疏的，不是光调音量）：几乎没有连着的雨幕，没有屋顶的闷响，
  // 只是一颗一颗的点（两份合起来每秒十来颗，一阵多一阵少）
  light: { hp: 500, lp: 2400, veil: 0.03, grain: 0, body: 0, density: 5, patter: 2.2, wind: 0, sway: 0.6 },
  rain: { hp: 300, lp: 2800, veil: 0.15, grain: 420, body: 0.8, density: 70, patter: 0.85, wind: 0 },
  storm: { hp: 220, lp: 3400, veil: 0.3, grain: 900, body: 1.5, density: 150, patter: 1, wind: 0.5 },
});

/** 「环境」整体多响（−6 dB）：接线那一层把底和稀疏的几声都接在这一级上。觉得环境整个大了、小了只调这一个。 */
export const AMBIENT_LEVEL = 0.5;

/** 各种底之间的响度，渲染样音量过：小雨、雪本来就轻；雷雨只比雨响一点，不压过曲和落子。 */
export const BED_TRIM = Object.freeze({ rainLight: 0.1, rain: 0.115, rainStorm: 0.062, wind: 0.16, insects: 0.27, snow: 0.08, fire: 0.16 });

/**
 * 雨（o.level：light 小雨 / rain 雨 / storm 雷雨），从屋里听：雨幕（隔着墙的噪声，慢慢一阵大一阵小）+ 屋顶传下来的闷响
 * + 瓦上一颗颗雨点（patterOf）；雷雨再加一层风。近处的点（drip）、远雷（thunder）是另外排的一声一声。
 */
function rainBed(ctx, out, t, o = {}) {
  const r = o.rng ?? Math.random;
  const level = o.level ?? "rain";
  const p = RAIN[level] ?? RAIN.rain;
  const bus = gainOf(ctx, t, level === "light" ? BED_TRIM.rainLight : level === "storm" ? BED_TRIM.rainStorm : BED_TRIM.rain);
  bus.connect(out);
  const h = hiss(ctx, t, r);
  const srcs = [...h.srcs];
  // 雨幕
  const veil = gainOf(ctx, t, p.veil);
  h.node.connect(filt(ctx, t, "highpass", p.hp, 0.5)).connect(filt(ctx, t, "lowpass", p.lp, 0.5)).connect(filt(ctx, t, "lowpass", p.lp, 0.5)).connect(veil).connect(bus);
  srcs.push(...drift(ctx, veil.gain, t, r, p.veil * 0.3, [0.061, 0.103, 0.171]));
  // 雨幕的颗粒（：真的雨幕是成千上万颗小雨点叠起来的，不是平滑的「嘶」——很密的小点，滤得和雨幕一样，盖在上面
  if (p.grain) {
    const grain = gainOf(ctx, t, 0.5);
    const gf = filt(ctx, t, "highpass", p.hp, 0.5);
    gf.connect(filt(ctx, t, "lowpass", p.lp, 0.5)).connect(filt(ctx, t, "lowpass", p.lp * 1.3, 0.5)).connect(grain).connect(bus);
    for (const rate of [1, 0.83]) {
      const s = ctx.createBufferSource();
      s.buffer = patterOf(ctx, p.grain);
      s.loop = true;
      s.playbackRate.setValueAtTime(rate, t);
      s.connect(gf);
      s.start(t, r() * 5);
      srcs.push(s);
    }
    srcs.push(...drift(ctx, grain.gain, t, r, 0.15, [0.053, 0.097]));
  }
  // 屋顶传下来的闷响
  if (p.body) {
    const body = gainOf(ctx, t, p.body);
    h.node.connect(filt(ctx, t, "bandpass", 360, 0.6)).connect(body).connect(bus);
    srcs.push(...drift(ctx, body.gain, t, r, p.body * 0.35, [0.047, 0.083]));
  }
  // 瓦上的雨点（带一点陶瓦的音，隔着屋顶）：两份错开速度
  const pat = gainOf(ctx, t, p.patter);
  const shape = filt(ctx, t, "bandpass", 1150, 1);
  shape.connect(filt(ctx, t, "lowpass", 3600, 0.5)).connect(pat).connect(bus);
  for (const rate of [1, 0.87]) {
    const s = ctx.createBufferSource();
    s.buffer = patterOf(ctx, p.density);
    s.loop = true;
    s.playbackRate.setValueAtTime(rate, t);
    s.connect(shape);
    s.start(t, r() * 5);
    srcs.push(s);
  }
  srcs.push(...drift(ctx, pat.gain, t, r, p.patter * (p.sway ?? 0.25), [0.073, 0.127]));
  if (p.wind) srcs.push(...windInto(ctx, bus, t, r, p.wind * 6));
  return handle(srcs);
}

/** 风的那几层接到 out 上：一条低的呼呼（带通，中心和响度都慢慢游走）+ 一条更高更窄的（窗缝里的那点哨音，很轻）。回声源。 */
function windInto(ctx, out, t, r, g) {
  const h = hiss(ctx, t, r);
  const srcs = [...h.srcs];
  const low = filt(ctx, t, "bandpass", 330, 1.1);
  const lg = gainOf(ctx, t, g * 0.6);
  h.node.connect(low).connect(filt(ctx, t, "lowpass", 1100, 0.5)).connect(lg).connect(out);
  srcs.push(...drift(ctx, low.frequency, t, r, 150, [0.043, 0.071, 0.127]));
  srcs.push(...drift(ctx, lg.gain, t, r, g * 0.4, [0.037, 0.089, 0.149]));
  const high = filt(ctx, t, "bandpass", 820, 3);
  const hg = gainOf(ctx, t, g * 0.1);
  h.node.connect(high).connect(hg).connect(out);
  srcs.push(...drift(ctx, high.frequency, t, r, 260, [0.053, 0.097]));
  srcs.push(...drift(ctx, hg.gain, t, r, g * 0.09, [0.067, 0.113]));
  return srcs;
}

/** 阴、雾的轻风：极低，一阵一阵。 */
function windBed(ctx, out, t, o = {}) {
  const r = o.rng ?? Math.random;
  const bus = gainOf(ctx, t, BED_TRIM.wind);
  bus.connect(out);
  return handle(windInto(ctx, bus, t, r, 1));
}

/** 雪：比别的都静——只有一点很闷的空气声（两道低通），几乎听不见。 */
function snowBed(ctx, out, t, o = {}) {
  const r = o.rng ?? Math.random;
  const bus = gainOf(ctx, t, BED_TRIM.snow);
  bus.connect(out);
  const h = hiss(ctx, t, r);
  const g = gainOf(ctx, t, 0.6);
  h.node.connect(filt(ctx, t, "lowpass", 260, 0.5)).connect(filt(ctx, t, "lowpass", 260, 0.5)).connect(g).connect(bus);
  return handle([...h.srcs, ...drift(ctx, g.gain, t, r, 0.25, [0.041, 0.079])]);
}

const chirpCache = new WeakMap();

/**
 * 一只虫的叫声（缓冲，24 kHz）：每隔 period 秒叫一声，一声是 pulses 下很短的颤（每下一个升起又落下的正弦小包）；
 * 间隔略有快慢，偶尔停几拍。末尾留空，循环起来没有缝。
 */
function chirpOf(ctx, i, { f, pulses, rate, period, len }) {
  let m = chirpCache.get(ctx);
  if (!m) chirpCache.set(ctx, (m = new Map()));
  let b = m.get(i);
  if (b) return b;
  const sr = 24000;
  const n = Math.floor(sr * len);
  b = ctx.createBuffer(1, n, sr);
  const d = b.getChannelData(0);
  const r = seeded(389 + i * 53);
  const pulse = Math.floor(sr / rate);
  const on = Math.floor(pulse * 0.62);
  let at = 0.2;
  while (at + (pulses * pulse) / sr + 0.1 < len) {
    const g = 0.75 + r() * 0.25;
    const ff = f * (1 + (r() * 2 - 1) * 0.008);
    for (let k = 0; k < pulses; k++) {
      const s0 = Math.floor(at * sr) + k * pulse;
      const pg = g * (k === 0 ? 0.6 : 1);
      for (let j = 0; j < on; j++) {
        const w = Math.sin((Math.PI * j) / on);
        // 每一下里音高略往上滑一点
        d[s0 + j] += Math.sin((2 * Math.PI * ff * (1 + (0.012 * j) / on) * j) / sr) * w * w * pg;
      }
    }
    at += period * (1 + (r() * 2 - 1) * 0.07);
    if (r() < 0.1) at += period * (1 + Math.floor(r() * 3));
  }
  m.set(i, b);
  return b;
}

/** 三只虫：近的两只、远的一只（更低、更慢、更轻）。缓冲长度互不成整数比，合起来很久才重复。 */
const CRICKETS = Object.freeze([
  { f: 4350, pulses: 3, rate: 58, period: 0.66, len: 6.1, g: 1, lp: 7000 },
  { f: 4820, pulses: 2, rate: 64, period: 0.89, len: 7.9, g: 0.55, lp: 6500 },
  { f: 3720, pulses: 4, rate: 47, period: 1.31, len: 9.7, g: 0.3, lp: 4500 },
]);

/** 夜里的虫声（暖季）：几只蟋蟀各叫各的 + 远处一层很细的连着的颤（高处一支正弦，40 多赫兹地一明一暗）。 */
function insectBed(ctx, out, t, o = {}) {
  const r = o.rng ?? Math.random;
  const bus = gainOf(ctx, t, BED_TRIM.insects);
  bus.connect(out);
  const srcs = [];
  CRICKETS.forEach((c, i) => {
    const s = ctx.createBufferSource();
    s.buffer = chirpOf(ctx, i, c);
    s.loop = true;
    s.playbackRate.setValueAtTime(jit(r, 1, 0.015), t);
    const g = gainOf(ctx, t, c.g);
    s.connect(filt(ctx, t, "lowpass", c.lp, 0.5)).connect(g).connect(bus);
    s.start(t, r() * c.len);
    srcs.push(s, ...drift(ctx, g.gain, t, r, c.g * 0.25, [0.031 + i * 0.011, 0.077 + i * 0.013]));
  });
  // 远处连着的那一层
  const car = ctx.createOscillator();
  car.frequency.setValueAtTime(jit(r, 5650, 0.01), t);
  const am = gainOf(ctx, t, 0.5);
  const lfo = ctx.createOscillator();
  lfo.frequency.setValueAtTime(jit(r, 43, 0.03), t);
  const depth = gainOf(ctx, t, 0.5);
  lfo.connect(depth).connect(am.gain);
  const far = gainOf(ctx, t, 0.1);
  car.connect(am).connect(far).connect(bus);
  car.start(t);
  lfo.start(t);
  srcs.push(car, lfo, ...drift(ctx, far.gain, t, r, 0.05, [0.029, 0.067]));
  return handle(srcs);
}

const fireCache = new WeakMap();

/** 一段在 [0, n) 上首尾相接的慢起伏（−1…1）：几支整数圈数的正弦叠起来，k 是在这段里转几圈。 */
function loopWave(r, n, ks) {
  const ph = ks.map(() => r() * Math.PI * 2);
  const amp = ks.map((_, i) => 1 / (1 + i * 0.35));
  const sum = amp.reduce((a, b) => a + b, 0);
  return (i) => {
    let v = 0;
    for (let k = 0; k < ks.length; k++) v += amp[k] * Math.sin((2 * Math.PI * ks[k] * i) / n + ph[k]);
    return v / sum;
  };
}

/**
 * 火的那一段（11.3 秒、首尾相接，循环起来没有缝）。重做过：太嘈杂就不像火。
 * 只用揉玻璃纸会像揉塑料。拟音师做火：噼啪用揉玻璃纸，但光有它就是揉塑料；
 * 还要一层「呼」（火主要是热空气在动：烧钢丝绒再吹气、甩厚布），木头的「啪」比玻璃纸低、闷、疏。所以：
 *   - 噼啪：每颗零点几到几毫秒，经一个 0.7–3.5 kHz、比较宽的共振（木头，不是塑料薄膜），大小差得很远；一阵密一阵疏，
 *     平均每秒几颗听得清。最响的那种留给另外排的 crackle。
 *   - 火苗：70–380 Hz 的软的「呼」，一阵一阵地涌起来、中间很静，上面带一点几赫兹的闪；
 *   - 偶尔一阵很轻的「嘶」（木头里的水汽），起落都慢。
 * 滤波都跑两遍（第一遍只为了让第二遍从「上一圈的末尾」接着走），慢起伏都是整数圈，所以末尾和开头接得上。
 */
function fireOf(ctx) {
  let b = fireCache.get(ctx);
  if (b) return b;
  const sr = ctx.sampleRate;
  const n = Math.floor(sr * 11.3);
  b = ctx.createBuffer(1, n, sr);
  const d = b.getChannelData(0);
  const r = seeded(733);
  const w = new Float32Array(n);
  for (let i = 0; i < n; i++) w[i] = r() * 2 - 1;
  const a1 = (f) => 1 - Math.exp((-2 * Math.PI * f) / sr);
  // 火苗：带通（两道一阶低通相减），一闪一闪
  const breath = loopWave(r, n, [3, 5, 8, 13]);
  const flick = loopWave(r, n, [41, 59, 73, 97]);
  const hissEnv = loopWave(r, n, [2, 3, 5, 7]);
  const dense = loopWave(r, n, [4, 7, 11, 19]);
  const kLo = a1(70);
  const kHi = a1(380);
  const kHs = a1(3200);
  const kSoft = a1(9000);
  let lo = 0;
  let hi = 0;
  let hs = 0;
  let sm = 0;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < n; i++) {
      const x = w[i];
      lo += (x - lo) * kLo;
      hi += (x - hi) * kHi;
      hs += (x - hs) * kHs;
      if (pass === 0) continue;
      // 一阵一阵地「呼」起来（热空气往上走），中间很静；上面再一点几赫兹的闪
      const sw = Math.max(0, breath(i) + 0.2);
      const lap = (hi - lo) * (0.12 + 1.1 * sw * sw) * (1 + 0.25 * flick(i));
      const he = Math.max(0, hissEnv(i));
      const hiss = (x - hs) * he * he * he * 0.03;
      sm += (lap * 0.55 + hiss - sm) * kSoft;
      d[i] = sm;
    }
  }
  // 噼啪：一阵密一阵疏，每 5 毫秒看一次要不要来一颗
  const step = Math.floor(sr * 0.005);
  for (let at = 0; at < n; at += step) {
    const g = Math.max(0, dense(at) + 0.35);
    const rate = 14 * (0.2 + 1.8 * g * g);
    if (r() > rate * 0.005) continue;
    const pos = at + Math.floor(r() * step);
    const u = r();
    const amp = Math.min(0.7, 0.04 + 0.95 * u ** 3);
    const f = 700 * 5 ** r();
    const q = 1 + r() * 1.2;
    const R = Math.exp((-Math.PI * f) / (q * sr));
    const c1 = 2 * R * Math.cos((2 * Math.PI * f) / sr);
    const c2 = -R * R;
    const tau = sr * (0.0004 + r() * 0.0015) * (1 + amp * 2);
    const len = Math.floor(tau * 6 + (sr * q) / f);
    let y1 = 0;
    let y2 = 0;
    for (let j = 0; j < len; j++) {
      const e = j < tau * 6 ? (r() * 2 - 1) * Math.exp(-j / tau) : 0;
      const y = e * (1 - R) * 2 + c1 * y1 + c2 * y2;
      y2 = y1;
      y1 = y;
      // 最开头那一点不过共振，留一点干的「咔」
      d[(pos + j) % n] += amp * (y + (j < 3 ? e * 0.2 : 0));
    }
  }
  fireCache.set(ctx, b);
  return b;
}

/**
 * 炭火（冷季的夜，屋里一盆炭火）：fireOf 那一段，两份错开速度放（合起来很久才重复）、整体再慢慢起伏一点。
 * 大一点的「啪」（crackle）另外随机排。
 */
function fireBed(ctx, out, t, o = {}) {
  const r = o.rng ?? Math.random;
  const bus = gainOf(ctx, t, BED_TRIM.fire);
  bus.connect(out);
  const srcs = [];
  const lp = filt(ctx, t, "lowpass", 7500, 0.5);
  lp.connect(bus);
  for (const rate of [1, 0.89]) {
    const s = ctx.createBufferSource();
    s.buffer = fireOf(ctx);
    s.loop = true;
    s.playbackRate.setValueAtTime(rate, t);
    const g = gainOf(ctx, t, 0.6);
    s.connect(g).connect(lp);
    s.start(t, r() * 11);
    srcs.push(s, ...drift(ctx, g.gain, t, r, 0.2, [0.023, 0.061]));
  }
  return handle(srcs);
}

/** 一直响的底：rain（o.level）、wind、insects、snow、fire。回 { stop(at) }。 */
export const BEDS = Object.freeze({ rain: rainBed, wind: windBed, insects: insectBed, snow: snowBed, fire: fireBed });

/**
 * 稀疏的那几声隔多久来一次（秒，[最短, 最长]，在里面均匀取）。drip 按雨的三档。
 * 更鼓不在这里：按真实的钟，整点一声。雷和闪电同一刻起，声音晚 THUNDER_LAG 秒到。
 * bird：两阵鸟叫之间静多久（一阵是 birdBout：十几二十秒里两到五声，一两种、偶尔三种鸟）。真实情况下可能有一段时间
 * 会有好几种鸟叫声，然后安静好一会（比较随机）。nightbird：夜里的鸟，一次一声，隔得更久。
 */
export const AMBIENT_GAPS = Object.freeze({
  drip: Object.freeze({ light: [0.8, 3.5], rain: [0.4, 2.2], storm: [0.25, 1.4] }),
  thunder: [25, 80],
  bird: [60, 240],
  nightbird: [120, 420],
  crackle: [5, 22],
});
export const THUNDER_LAG = 1.6;

/** 远处的出口：低通到 f、带一点空旷的回响（wet）。 */
function farOf(ctx, out, t, trim, f, wet) {
  const g = gainOf(ctx, t, trim);
  const lp = filt(ctx, t, "lowpass", f, 0.5);
  g.connect(lp).connect(out);
  if (wet) lp.connect(space(ctx, out, t, wet));
  return g;
}

/** 雨点打在什么上（drip 的 o.on）；不给就按 DRIP_MIX 的比例随机。 */
export const DRIP_ON = Object.freeze(["paper", "lattice", "tile", "stone", "water"]);
/** @type {readonly (readonly [string, number])[]} */
const DRIP_MIX = Object.freeze([
  ["paper", 0.35],
  ["lattice", 0.12],
  ["tile", 0.3],
  ["stone", 0.13],
  ["water", 0.1],
]);

/** 各种材质的响度（窄的带通没多少能量，按渲出来的峰值拉齐：窗上的近、响一点，屋外的轻一点）。 */
const DRIP_GAIN = Object.freeze({ paper: 5, lattice: 2.4, tile: 3.7, stone: 1.2, water: 0.8 });

/**
 * 近处的一点雨。o.on：
 *   paper 窗纸（古时候糊在窗棂上的那层纸，绷着、厚）：一下软的「啪」——纸面上极短的一点沙 + 绷着的纸自己那一点闷的共振
 *     （带通的噪声，三五百赫、几十毫秒）+ 底下一点闷；有时溅开的小水珠再轻轻点一下；
 *   lattice 窗棂（木头的格子）：短、干的「笃」（木头的共振，一千多赫）；
 *   tile 瓦片：陶瓦上「笃」的一下，比石头空一点；
 *   stone 檐下的石阶：短、实的一下；
 *   water 积水：一下冲击，大约一半带一声往上滑的「卟」（水里被带进去的气泡在响）。
 * 参考拟音师的做法：窗纸、瓦、石头里不用干净的正弦音，
 * 听着是电子的「啵」；照拟音师（揉、点蜡纸和羊皮纸模拟雨打在窗上、叶子上）和雨点的物理（一滴 = 一下很尖的冲击 + 只有落进水里才有的
 * 气泡共振），除了积水的气泡，都改成滤过的噪声（材质的共振是带通，不是正弦）。古时候的窗没有玻璃，玻璃换成了窗棂。
 * 窗纸、窗棂就在窗上，近；瓦、石阶、积水在屋外，从屋里听隔了一层（低通、轻一点）。
 */
function drip(ctx, out, t, o) {
  const r = o.rng ?? Math.random;
  let on = o.on;
  if (!DRIP_ON.includes(on)) {
    let x = r();
    on = "water";
    for (const [k, w] of DRIP_MIX) {
      if (x < w) {
        on = k;
        break;
      }
      x -= w;
    }
  }
  const b = busOf(ctx, out, t, TRIM.drip * DRIP_GAIN[on] * lvl(r) * (o.gain ?? 1) * (0.5 + r() * 0.5), on !== "paper" && on !== "lattice");
  const p = jit(r, 1, 0.2);
  if (on === "paper") {
    burst(ctx, b, t, r, { type: "highpass", f: 2600, q: 0.7, g: 0.12, d: 0.002, a: 0.0003 });
    burst(ctx, b, t, r, { f: 470 * p, q: 2.4, g: 1, d: jit(r, 0.035, 0.25), a: 0.0015 });
    burst(ctx, b, t, r, { type: "lowpass", f: 320, q: 0.7, g: 0.4, d: 0.03, a: 0.002 });
    if (r() < 0.45) burst(ctx, b, t + 0.015 + r() * 0.03, r, { f: jit(r, 1700, 0.3), q: 1.2, g: 0.13, d: 0.012, a: 0.001 });
    return t + 0.12;
  }
  if (on === "lattice") {
    burst(ctx, b, t, r, { type: "highpass", f: 3000, q: 0.7, g: 0.2, d: 0.0015, a: 0.0002 });
    burst(ctx, b, t, r, { f: 1650 * p, q: 5, g: 0.7, d: 0.012, a: 0.0006 });
    burst(ctx, b, t, r, { f: 760 * p, q: 3, g: 0.35, d: 0.02, a: 0.0008 });
    return t + 0.06;
  }
  if (on === "tile") {
    burst(ctx, b, t, r, { f: 900 * p, q: 3.5, g: 0.7, d: 0.03, a: 0.0008 });
    burst(ctx, b, t, r, { f: 1950 * p, q: 3, g: 0.3, d: 0.015, a: 0.0006 });
    burst(ctx, b, t, r, { type: "lowpass", f: 500, q: 0.7, g: 0.25, d: 0.02, a: 0.001 });
    return t + 0.08;
  }
  if (on === "water") {
    burst(ctx, b, t, r, { type: "highpass", f: 1800, q: 0.7, g: 0.3, d: 0.003, a: 0.0003 });
    if (r() < 0.5) {
      const f = 1500 * 2.4 ** r();
      mode(ctx, b, t + 0.002, f, 0.5, 0.02 + r() * 0.03, { a: 0.0015, bend: 0.75, bendT: 0.03 });
    }
    return t + 0.08;
  }
  burst(ctx, b, t, r, { f: 2500 * p, q: 1.4, g: 0.6, d: 0.01 });
  burst(ctx, b, t, r, { f: 1100 * p, q: 4, g: 0.3, d: 0.015, a: 0.0006 });
  burst(ctx, b, t, r, { type: "lowpass", f: 500, q: 0.7, g: 0.2, d: 0.02, a: 0.001 });
  return t + 0.06;
}

/** 远雷：很低的滚（两道低通的噪声），先闷闷地起来、滚几下、慢慢远去；越到后面越暗。五到七秒。 */
function thunder(ctx, out, t, o) {
  const r = o.rng ?? Math.random;
  const dur = 5 + r() * 2.5;
  const b = farOf(ctx, out, t, TRIM.thunder * lvl(r), 900, 0.25);
  const h = hiss(ctx, t, r);
  const lp1 = filt(ctx, t, "lowpass", jit(r, 300, 0.15), 0.6);
  lp1.frequency.exponentialRampToValueAtTime(90, t + dur);
  const lp2 = filt(ctx, t, "lowpass", 400, 0.5);
  const e = ctx.createGain();
  e.gain.value = 0;
  e.gain.setValueAtTime(0, t);
  // 滚几下：每一下起得快一点、落得慢，一下比一下轻
  let at = t + 0.25 + r() * 0.25;
  let peak = 1;
  e.gain.linearRampToValueAtTime(peak, at);
  const rolls = 2 + Math.floor(r() * 3);
  for (let i = 0; i < rolls; i++) {
    const low = at + 0.35 + r() * 0.5;
    e.gain.linearRampToValueAtTime(peak * (0.3 + r() * 0.2), low);
    peak *= 0.55 + r() * 0.3;
    at = low + 0.12 + r() * 0.2;
    e.gain.linearRampToValueAtTime(peak, at);
  }
  e.gain.exponentialRampToValueAtTime(MIN, t + dur);
  h.node.connect(lp1).connect(lp2).connect(e).connect(b);
  for (const s of h.srcs) s.stop(t + dur + 0.05);
  // 最底下的一点震
  thump(ctx, b, t + 0.2, { f0: 52, f1: 34, g: 0.12, d: 1.6, drop: 0.5 });
  return t + dur;
}

/** 一声鸟哨：音高从 f0 滑到 f1，d 秒，起落都软。h2：加一点二次泛音（嗓子粗一点的鸟）；vib：音高抖（[赫兹, 深度的比例]）。 */
/** @param {any} ctx @param {any} out @param {number} t @param {{ f0: number, f1: number, d: number, g: number, h2?: number, vib?: [number, number] | null, a?: number }} o */
function whistle(ctx, out, t, { f0, f1, d, g, h2 = 0, vib = null, a = 0.014 }) {
  const e = ctx.createGain();
  e.gain.value = 0;
  e.gain.setValueAtTime(0, t);
  e.gain.linearRampToValueAtTime(g, t + Math.min(a, d * 0.3));
  e.gain.setValueAtTime(g * 0.85, t + d * 0.6);
  e.gain.linearRampToValueAtTime(0, t + d);
  e.connect(out);
  const parts = h2
    ? [
        [1, 1],
        [2, h2],
      ]
    : [[1, 1]];
  for (const [k, kg] of parts) {
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(f0 * k, t);
    o.frequency.exponentialRampToValueAtTime(f1 * k, t + d);
    const og = ctx.createGain();
    og.gain.setValueAtTime(kg, t);
    o.connect(og).connect(e);
    if (vib) {
      const v = ctx.createOscillator();
      v.frequency.setValueAtTime(vib[0], t);
      const vg = ctx.createGain();
      vg.gain.setValueAtTime(f0 * k * vib[1], t);
      v.connect(vg).connect(o.frequency);
      v.start(t);
      v.stop(t + d + 0.02);
    }
    o.start(t);
    o.stop(t + d + 0.02);
  }
}

/**
 * 几种鸟（bird 的 o.kind；不给就随机）。要有不同的鸟。每种回这一声多长（秒）。
 * 都是「像那一类鸟」的写意，不是照着哪一种录的。
 */
const BIRD_CALLS = Object.freeze({
  /** 一声往下滑的「啾」，有时再来一声（柳莺那一类）。 */
  tiu(ctx, b, t, r, p) {
    whistle(ctx, b, t, { f0: 3900 * p, f1: 2700 * p, d: 0.17, g: 0.7 });
    if (r() < 0.5) whistle(ctx, b, t + 0.34, { f0: 3700 * p, f1: 2600 * p, d: 0.15, g: 0.5 });
    return 0.9;
  },
  /** 两三声短的、往上翘的「唧唧」（麻雀那一类，嗓子粗一点）。 */
  chirp(ctx, b, t, r, p) {
    const n = 2 + Math.floor(r() * 3);
    for (let i = 0; i < n; i++) whistle(ctx, b, t + i * jit(r, 0.14, 0.2), { f0: 3100 * p, f1: 3950 * p, d: 0.06, g: 0.65 - i * 0.07, h2: 0.3, a: 0.006 });
    return n * 0.14 + 0.5;
  },
  /** 先平后落的两个音。 */
  twoNote(ctx, b, t, r, p) {
    whistle(ctx, b, t, { f0: 3050 * p, f1: 3120 * p, d: 0.13, g: 0.6 });
    whistle(ctx, b, t + 0.19, { f0: 4250 * p, f1: 3250 * p, d: 0.22, g: 0.7 });
    return 1;
  },
  /** 布谷：低的两声，后一声低一个三度；有时连叫两遍。 */
  cuckoo(ctx, b, t, r) {
    const f = 720 * jit(r, 1, 0.03);
    const n = r() < 0.4 ? 2 : 1;
    for (let i = 0; i < n; i++) {
      const at = t + i * 1.15;
      whistle(ctx, b, at, { f0: f, f1: f * 0.99, d: 0.2, g: 0.9, h2: 0.12, a: 0.03 });
      whistle(ctx, b, at + 0.34, { f0: f * 0.8, f1: f * 0.785, d: 0.3, g: 0.9, h2: 0.12, a: 0.03 });
    }
    return n * 1.15 + 0.3;
  },
  /** 斑鸠：「咕咕——咕」，很低、很软，带一点颤。 */
  dove(ctx, b, t, r) {
    const f = 470 * jit(r, 1, 0.04);
    whistle(ctx, b, t, { f0: f, f1: f * 1.05, d: 0.2, g: 0.9, a: 0.05, vib: [9, 0.012] });
    whistle(ctx, b, t + 0.3, { f0: f * 1.06, f1: f * 0.97, d: 0.5, g: 1.0, a: 0.07, vib: [9, 0.012] });
    whistle(ctx, b, t + 0.95, { f0: f, f1: f * 0.95, d: 0.24, g: 0.8, a: 0.05, vib: [9, 0.012] });
    return 1.6;
  },
  /** 山雀：两声很高很短的「吱吱」再一声低一点长一点的，连着两三遍。 */
  tit(ctx, b, t, r, p) {
    const n = 2 + Math.floor(r() * 2);
    for (let i = 0; i < n; i++) {
      const at = t + i * 0.42;
      whistle(ctx, b, at, { f0: 5900 * p, f1: 5800 * p, d: 0.06, g: 0.6, a: 0.008 });
      whistle(ctx, b, at + 0.1, { f0: 5900 * p, f1: 5800 * p, d: 0.06, g: 0.6, a: 0.008 });
      whistle(ctx, b, at + 0.2, { f0: 4300 * p, f1: 4200 * p, d: 0.13, g: 0.7 });
    }
    return n * 0.42 + 0.4;
  },
  /** 一串很快的、一路往下的颤音。 */
  trill(ctx, b, t, r, p) {
    const n = 8 + Math.floor(r() * 6);
    for (let i = 0; i < n; i++) {
      const f = (5000 - (1500 * i) / n) * p;
      whistle(ctx, b, t + i * 0.055, { f0: f * 1.08, f1: f, d: 0.04, g: 0.6 * (0.5 + 0.5 * Math.sin((Math.PI * (i + 1)) / (n + 1))), a: 0.006 });
    }
    return n * 0.055 + 0.4;
  },
  /** 喜鹊：几下干的、粗的「喳喳喳」（窄的噪声，不是哨音）。 */
  magpie(ctx, b, t, r, p) {
    const n = 3 + Math.floor(r() * 4);
    for (let i = 0; i < n; i++) {
      const at = t + i * jit(r, 0.105, 0.12);
      burst(ctx, b, at, r, { f: 2500 * p, q: 3.5, g: 2.2, d: 0.05, a: 0.006 });
      burst(ctx, b, at, r, { f: 3900 * p, q: 3, g: 1, d: 0.035, a: 0.006 });
    }
    return n * 0.105 + 0.4;
  },
});
/** 白天有哪几种鸟。 */
export const BIRDS = Object.freeze(Object.keys(BIRD_CALLS));

/** 夜里的鸟（晚上也有夜鸟叫声）：低、慢、隔得久。夜里只留猫头鹰，没有杜鹃。 */
const NIGHT_CALLS = Object.freeze({
  /** 猫头鹰：「呜——　呜呜」，很低、很软。 */
  owl(ctx, b, t, r) {
    const f = 385 * jit(r, 1, 0.04);
    whistle(ctx, b, t, { f0: f, f1: f * 0.97, d: 0.5, g: 0.65, a: 0.09, h2: 0.06, vib: [5, 0.008] });
    whistle(ctx, b, t + 1.0, { f0: f * 1.01, f1: f, d: 0.17, g: 0.5, a: 0.05, h2: 0.06 });
    whistle(ctx, b, t + 1.28, { f0: f * 1.01, f1: f * 0.95, d: 0.4, g: 0.6, a: 0.07, h2: 0.06, vib: [5, 0.008] });
    return 2.2;
  },
});
/** 夜里有哪几种鸟。 */
export const NIGHT_BIRDS = Object.freeze(Object.keys(NIGHT_CALLS));

/**
 * 白天一阵鸟叫怎么排（纯函数）：十几二十秒里两到五声，从一两种（偶尔三种）鸟里出，各叫各的。回 [{ at 秒, kind }]，at 从 0 起。
 * 两阵之间静多久在 AMBIENT_GAPS.bird。
 */
export function birdBout(rng = Math.random) {
  const pool = [];
  const x = rng();
  const kinds = x < 0.2 ? 3 : x < 0.6 ? 2 : 1;
  let k = Math.floor(rng() * BIRDS.length) % BIRDS.length;
  while (pool.length < kinds) {
    pool.push(BIRDS[k]);
    k = (k + 1 + Math.floor(rng() * (BIRDS.length - kinds))) % BIRDS.length;
    while (pool.includes(BIRDS[k])) k = (k + 1) % BIRDS.length;
  }
  const n = 2 + Math.floor(rng() * 4);
  const out = [];
  let at = 0;
  for (let i = 0; i < n; i++) {
    out.push({ at, kind: pool[Math.floor(rng() * pool.length) % pool.length] });
    at += 1.8 + rng() * 6;
  }
  return out;
}

/** 远处一声鸟（o.kind：BIRDS、NIGHT_BIRDS 里的一种，不给就从白天的里随机）：远、带回响、很轻。 */
function bird(ctx, out, t, o) {
  const r = o.rng ?? Math.random;
  const call = BIRD_CALLS[o.kind] ?? NIGHT_CALLS[o.kind] ?? BIRD_CALLS[BIRDS[Math.floor(r() * BIRDS.length) % BIRDS.length]];
  // 低的几种（猫头鹰、布谷、斑鸠）隔墙吃掉得少，不用补那么多，不然比别的鸟响
  const low = o.kind === "owl" || o.kind === "cuckoo" || o.kind === "dove";
  const b = farOf(ctx, out, t, TRIM.bird * (low ? 0.35 : 1) * lvl(r), 6000, 0.5);
  return t + call(ctx, b, t, r, jit(r, 1, 0.07));
}

/**
 * 炭火里大一点的「啪」：一下很短的干的「咔」（宽频，零点几毫秒）+ 木头里崩开的那一点共振（带通的噪声，一两千赫、十来毫秒）
 * + 一点很轻的闷，后面跟几颗越来越轻的小火星（零零星星，半秒以内）。
 * 重做过：以前用正弦的「卜」、往下掉的闷响，听着像敲木头，不像火。
 */
function crackle(ctx, out, t, o) {
  const r = o.rng ?? Math.random;
  const b = busOf(ctx, out, t, TRIM.crackle * lvl(r), false);
  const g = 0.6 + r() * 0.4;
  burst(ctx, b, t, r, { type: "highpass", f: 1000, q: 0.6, g: g * 0.9, d: 0.0025, a: 0.0002 });
  burst(ctx, b, t, r, { f: jit(r, 2400, 0.4), q: 1.8, g: g * 0.8, d: jit(r, 0.012, 0.3), a: 0.0003 });
  burst(ctx, b, t, r, { f: jit(r, 520, 0.3), q: 1.2, g: g * 0.25, d: 0.02, a: 0.0005 });
  const n = 2 + Math.floor(r() * 6);
  let at = t + 0.01;
  for (let i = 0; i < n; i++) {
    at += 0.015 + r() * r() * 0.12;
    const gg = g * (0.1 + 0.25 * r()) * (1 - i / (n + 1));
    burst(ctx, b, at, r, { type: "highpass", f: jit(r, 3200, 0.4), q: 0.8, g: gg, d: 0.0015 + r() * 0.003, a: 0.0002 });
  }
  return at + 0.1;
}

/** 更鼓：远处一声（整点）。和「胜」那声堂鼓是一种鼓，隔得远：低通、带回响、轻，尾巴长一点。 */
function watch(ctx, out, t, o) {
  const r = o.rng ?? Math.random;
  const b = farOf(ctx, out, t, TRIM.watch * lvl(r), 520, 0.6);
  const f = jit(r, 68, 0.02);
  mode(ctx, b, t, f, 0.85, 1.5, { a: 0.004, bend: 1.4, bendT: 0.1 });
  mode(ctx, b, t, f * 1.59, 0.3, 0.6, { a: 0.003, bend: 1.25, bendT: 0.08 });
  mode(ctx, b, t, f * 2.14, 0.12, 0.3, { a: 0.003 });
  burst(ctx, b, t, r, { type: "lowpass", f: 700, q: 0.7, g: 0.3, d: 0.04, a: 0.002 });
  burst(ctx, b, t, r, { f: 190, q: 1.6, g: 0.3, d: 0.5, a: 0.005 });
  return t + 2.4;
}

/** 所有的声音（后五个是「环境」稀疏的那几声）。 */
export const VOICES = Object.freeze({
  ...{ stone, goStone, piece, key, tap, crack, shard, clink, check, drum, qing, draw, resign, pin, block, guard, stuck, concede },
  ...{ drip, thunder, bird, crackle, watch },
});

/**
 * 象棋碎块落下的时刻（秒，从「咔」算）：几粒碎块各自落地、弹一下，越往后越轻。n 是碎成几块（8 / 6 / 4）。
 * @returns {{ at: number, gain: number }[]}
 */
export function shardTimes(n, rng = Math.random) {
  const out = [];
  const k = Math.max(2, Math.min(6, n - 2));
  for (let i = 0; i < k; i++) {
    const first = 0.2 + rng() * 0.16 + i * 0.02;
    const g = 1 - i * 0.1;
    out.push({ at: first, gain: g });
    out.push({ at: first + 0.07 + rng() * 0.05, gain: g * 0.45 });
  }
  return out.sort((a, b) => a.at - b.at);
}

/**
 * 围棋一次提 n 颗：每颗落进盒子都响，但多了不每颗响满——前 3 颗照常，之后越来越轻；超过 8 颗的那些只留 8 声（合成一串）。
 * landAt(i) 是第 i 颗落进去的时刻（毫秒）。回 [{ at 毫秒, gain }]。
 */
export function clinkPlan(n, landAt) {
  const k = Math.min(n, 8);
  const out = [];
  for (let j = 0; j < k; j++) {
    const i = k === n ? j : Math.round((j * (n - 1)) / Math.max(1, k - 1));
    const g = j < 3 ? 1 : Math.max(0.35, 1 - (j - 2) * 0.13);
    out.push({ at: landAt(i), gain: g });
  }
  return out;
}

/**
 * 隔着窗、隔着墙（「环境」屋外的声音都过这一道；室内的声音比如火堆不过
 * 隔着墙：墙和窗纸把高处吃掉大半（低通 2.4 kHz + 1 kHz 以上再压 5 dB），最低处也薄一点。虫、鸟的声音都在高处，隔了墙轻得多，它们的响度另外补过（BED_TRIM.insects、TRIM.bird）。
 * 回接进去的入口；炭火、噼啪是屋里的，不过这一道。
 * @param {BaseAudioContext} ctx
 */
export function wallOf(ctx, out) {
  const t = ctx.currentTime;
  const hp = filt(ctx, t, "highpass", 60, 0.5);
  const lp = filt(ctx, t, "lowpass", WALL.lp, 0.5);
  const shelf = ctx.createBiquadFilter();
  shelf.type = "highshelf";
  shelf.frequency.setValueAtTime(1000, t);
  shelf.gain.setValueAtTime(WALL.shelf, t);
  const g = gainOf(ctx, t, WALL.gain);
  hp.connect(lp).connect(shelf).connect(g).connect(out);
  return hp;
}
/** 隔墙那一道的参数（渲样音量过）。 */
export const WALL = Object.freeze({ lp: 2400, shelf: -5, gain: 1 });

/** 以前音量三档（小 · 中 · 大）的增益：音量 0.81.0 起是 0–100 连续的（web/volume.js 的 gainOf），渲样音的 --volume s|m|l 还用这三个。 */
export const VOLUMES = LEGACY_GAINS;

/**
 * 总出口：音量 → 一道保险的限幅（−3 dBFS 以上压住，不削波）→ 扬声器。回 { input, gain }。
 * @param {BaseAudioContext} ctx
 */
export function master(ctx, volume = volumeGain(VOLUME_DEFAULT)) {
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(volume, 0);
  const lim = ctx.createDynamicsCompressor();
  lim.threshold.setValueAtTime(-3, 0);
  lim.knee.setValueAtTime(0, 0);
  lim.ratio.setValueAtTime(20, 0);
  lim.attack.setValueAtTime(0.001, 0);
  lim.release.setValueAtTime(0.08, 0);
  gain.connect(lim).connect(ctx.destination);
  return { input: gain, gain };
}
