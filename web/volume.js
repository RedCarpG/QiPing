// @ts-check
// 音量（设置「声响 ▸ 音量」、右上的音量按钮）：0–100 连续，滑块的位置按分贝排（听着均匀），不是直接乘增益。
// 纯函数，页面（web/sound.js、main.js）和插件（src/index.ts 清偏好、把旧存档的小 · 中 · 大换成数）共用，所以不碰 DOM、不引别的文件。
//   - 100 是增益 1（以前的「大」）；往下每一格 RANGE_DB / 100 分贝，到 KNEE 为止；KNEE 以下直线降到 0（0 就是不出声）。
//   - 以前三档的增益 LEGACY_GAINS 照这条线反推成数（LEGACY_VOLUME），旧存档换过来响度不跳；没存过的默认是以前的「小」。

/** 以前「小 · 中 · 大」三档总出口的增益（0.43.0 起）。 */
export const LEGACY_GAINS = Object.freeze({ s: 0.4, m: 0.65, l: 1 });

/** 滑块从 KNEE 到 100 跨多少分贝。 */
export const RANGE_DB = 30;
/** 这一格以下不再按分贝，直线降到 0（分贝的线到 0 没有尽头，最后一小段会一下跳没）。 */
export const KNEE = 10;

const dbGain = (v) => Math.pow(10, (RANGE_DB * (v / 100 - 1)) / 20);

/**
 * 滑块的数（0–100）→ 总出口的增益（0–1）。
 * @param {number} v
 */
export function gainOf(v) {
  const x = Math.min(100, Math.max(0, Number(v) || 0));
  if (x <= 0) return 0;
  if (x >= KNEE) return dbGain(x);
  return (dbGain(KNEE) * x) / KNEE;
}

/**
 * 增益 → 最接近的滑块的数（gainOf 反过来，取整）。
 * @param {number} g
 */
export function volumeOfGain(g) {
  const k = dbGain(KNEE);
  if (!(g > 0)) return 0;
  if (g >= 1) return 100;
  if (g < k) return Math.round((KNEE * g) / k);
  return Math.round(100 * (1 + (20 * Math.log10(g)) / RANGE_DB));
}

/** 以前的三档换成的数（s 73、m 88、l 100）。 */
export const LEGACY_VOLUME = Object.freeze({
  s: volumeOfGain(LEGACY_GAINS.s),
  m: volumeOfGain(LEGACY_GAINS.m),
  l: volumeOfGain(LEGACY_GAINS.l),
});

/** 没存过音量时的数；取消静音时音量是 0 也回到这里。 */
export const VOLUME_DEFAULT = LEGACY_VOLUME.s;

/**
 * 偏好里的音量 → 0–100 的整数；以前存的 "s" / "m" / "l" 换成对应的数；认不得的回 null。
 * @param {unknown} v
 * @returns {number | null}
 */
export function cleanVolume(v) {
  if (v === "s" || v === "m" || v === "l") return LEGACY_VOLUME[v];
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  return Math.min(100, Math.max(0, Math.round(v)));
}

/** 图标那一档的分界：到这个数（含）是「轻」，再往上是「响」。 */
export const LOUD_FROM = 81;

/**
 * 右上按钮的图标：静音（声音关着、音量 0，或者音效、窗外、曲全关着，什么也听不见）· 轻 · 响。
 * @param {boolean} sound @param {number} volume @param {boolean} [any] 音效、窗外、曲里有没有开着的（没传当作有）
 * @returns {"off" | "low" | "high"}
 */
export function volumeIcon(sound, volume, any = true) {
  if (!sound || !(volume > 0) || !any) return "off";
  return volume >= LOUD_FROM ? "high" : "low";
}
