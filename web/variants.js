// @ts-check
// 棋缘 Q2 在页面这一半（docs/board-games/bond.md §3.3、§3.5）：插件推来的学你（你的样子、比例）、赌注、三局两胜、她提过的玩法；
// 三种棋的页面都从这里拿：这一局开着哪几样、她落子前在差不多好的几步里挑像你的、快棋的钟、赌注怎么摆。
// 判法在插件和 mimic.js；这里只存插件推来的、算这一局的开关。

import { DELTA, pickLike } from "./mimic.js";

/**
 * @typedef {{ stake: string, loser: string, text: string }} Owe 欠着的赌注
 * @typedef {{
 *   access: { debug: boolean, debuggable: boolean, as: string | null, stage: number, real: number, stageName: string, can: Record<string, boolean>, hidden?: boolean },
 *   mimic: Record<string, { profile: any, rate: number }>,
 *   temper: { on: boolean, temperament: number, base: { k: string, w: number } | null },
 *   wager: { owe?: Owe | null, cur?: unknown, [more: string]: unknown } | null,
 *   series: { game: string, you: number, her: number } | null,
 * }} Q2State
 */

/** @type {Q2State} */
export const Q2 = {
  /**
   * 能不能用某样（插件 src/access.ts 的 accessView，{ type: "access" } 推来）：页面不自己算棋缘。
   * debug：调试模式开着（上沿挂「调试」印）；can：每一样能不能用（她提过的玩法、游历入口……）。
   */
  access: { debug: false, debuggable: true, as: null, stage: 0, real: 0, stageName: "", can: {} },
  /** 每种棋：{ profile, rate }。 */
  mimic: {},
  /** 性子（web/temper.js）：on 开不开、temperament 沉稳到跳脱（0.5 居中）、base 上一局带来的底色 { k, w }。默认关。 */
  temper: { on: false, temperament: 0.5, base: null },
  /** 插件的 wagerView（src/bond-play.ts）。 */
  wager: null,
  /** 正在打的三局两胜：{ game, you, her }。 */
  series: null,
};

/** 插件推来的几种消息；认得的回 true。 */
export function onQ2(m) {
  if (m.type === "temper") Q2.temper = { on: !!m.on, temperament: Number(m.temperament ?? 0.5), base: m.base ?? null };
  else if (m.type === "mimic") Q2.mimic[m.game] = { profile: m.profile ?? null, rate: Number(m.rate) || 0 };
  else if (m.type === "wager") Q2.wager = m.wager ?? null;
  else if (m.type === "series") Q2.series = m.series ?? null;
  else if (m.type === "access") Q2.access = { ...Q2.access, ...(m.access ?? {}), can: { ...(m.access?.can ?? {}) } };
  // 她提了一样新的：插件随后推 access，这里只认下来
  else if (m.type === "bond-unlocks") return true;
  else return false;
  return true;
}

/** 快棋每手限时（毫秒），和插件的 BLITZ_MS 一样。 */
export const blitzMs = (game, size) => (game === "xiangqi" ? 40_000 : game === "go" && size > 9 ? 30_000 : 20_000);

/** 这一样能不能用（插件算好的；调试模式开着时都能用）。 */
export const canUse = (id) => !!Q2.access.can?.[id];

/** 这一局开着哪几样（和插件 variants() 同一套：能用、你打开了）。 */
/**
 * @param {string} game
 * @param {Record<string, unknown>} prefs
 * @param {{ mode?: string, handicap?: boolean }} [opts]
 */
export function variantsFor(game, prefs, { mode, handicap = false } = {}) {
  const has = canUse;
  const play = mode === "play";
  return {
    mirror: play && !!prefs.mirror && has("mirror"),
    blitz: play && !!prefs.blitz && has("blitz"),
    series: play && !handicap && !!prefs.series && has("series"),
    renju: game === "gomoku" && !!prefs.renju && has("renju"),
  };
}

/** 欠着的赌注这一盘要兑现的（对弈、不让子）：{ stake, loser } 或 null。 */
/** @returns {Owe | null} */
export function oweFor(mode, handicap) {
  const o = Q2.wager?.owe;
  if (!o || mode !== "play" || handicap) return null;
  return o;
}

/** 执后手：这一盘谁先走被赌注定了——回 "you"（你先）/"her"（她先）/null（照设置）。 */
export function firstBy(mode, handicap) {
  const o = oweFor(mode, handicap);
  if (!o || o.stake !== "second") return null;
  return o.loser === "you" ? "her" : "you";
}

/** 这一盘你不许悔棋。 */
export const noUndo = (mode, handicap) => {
  const o = oweFor(mode, handicap);
  return !!o && o.stake === "undo" && o.loser === "you";
};

/**
 * 她要走 engine 了：照比例（镜子局 100%）在差不多好的几步里挑像你的。
 * cands：[{ move, score }]（同一种尺度，和 DELTA[game] 对得上）。回 { move, mimic }。
 */
export function mimicPick(game, { mirror, cands, engine, featsOf, decisive, rng = Math.random }) {
  const m = Q2.mimic[game];
  if (!m?.profile) return { move: engine, mimic: false };
  const rate = mirror ? 1 : m.rate;
  if (!(rate > 0) || rng() >= rate) return { move: engine, mimic: false };
  return pickLike({ cands, engine, delta: DELTA[game], profile: m.profile, featsOf, decisive });
}

/** 上沿那一行多带的：镜子局、快棋还剩几秒、三局两胜几比几、连珠禁手、赌注。 */
export function variantLine(game, v, { left = null, mode = "play", handicap = false } = {}) {
  const out = [];
  if (v.mirror) out.push("镜子局");
  if (v.blitz) out.push(left === null ? "快棋" : `快棋 ${Math.max(0, Math.ceil(left / 1000))} 秒`);
  if (v.series) {
    const s = Q2.series && Q2.series.game === game ? Q2.series : { you: 0, her: 0 };
    out.push(`三局两胜 ${s.you} : ${s.her}`);
  }
  if (v.renju) out.push("连珠禁手");
  const o = oweFor(mode, handicap);
  if (o) out.push(`赌注：${o.text.replace(/^这盘/, "")}`);
  else if (Q2.wager?.cur) out.push("赌了一盘");
  return out.length ? ` · ${out.join(" · ")}` : "";
}

/**
 * 快棋的钟：轮到你时 start，你落子、悔棋、一局完了 stop；暂停时 pause / resume（停表）。到点 onOut。
 * onTick 每秒一次（只改字，不做动画）。
 */
/** @param {{ onTick?: (left: number) => void, onOut?: () => void, now?: () => number, timers?: Pick<typeof globalThis, "setInterval" | "clearInterval"> }} [opts] */
export function createClock({ onTick, onOut, now = () => Date.now(), timers = globalThis } = {}) {
  let left = null;
  let since = 0;
  let timer = null;
  let running = false;
  const clear = () => {
    if (timer) timers.clearInterval(timer);
    timer = null;
  };
  const tick = () => {
    if (!running) return;
    const t = now();
    left -= t - since;
    since = t;
    if (left <= 0) {
      left = 0;
      running = false;
      clear();
      onTick?.(0);
      onOut?.();
      return;
    }
    onTick?.(left);
  };
  return {
    start(ms) {
      clear();
      left = ms;
      since = now();
      running = true;
      timer = timers.setInterval(tick, 250);
      onTick?.(left);
    },
    stop() {
      running = false;
      left = null;
      clear();
    },
    pause() {
      if (!running) return;
      tick();
      running = false;
      clear();
    },
    /** 封盘（docs/board-games-ui.md U2）：停着，剩 ms（关窗再开、切回来时接着走）。 */
    hold(ms) {
      clear();
      running = false;
      left = typeof ms === "number" && ms > 0 ? ms : null;
    },
    resume() {
      if (running || left === null || left <= 0) return;
      since = now();
      running = true;
      timer = timers.setInterval(tick, 250);
    },
    get left() {
      return left;
    },
    get running() {
      return running;
    },
  };
}

/** 新局笺「细则」里的花样（和插件 src/access.ts 的 SHEET_VARIANTS 一样）。 */
export const SHEET_VARIANTS = ["blitz", "series", "renju", "mirror"];

/**
 * 刚解锁、还没看过的花样：能用（插件算的 access）、不在偏好的 seenNew 里、这种棋的笺上露得出来（连珠禁手只给五子棋）。
 * 调试模式开着不算（那时什么都能用，不是解锁）；偏好还没到（seenNew 不是数组）也不算。
 */
export function freshVariants(prefs, kind) {
  if (Q2.access.debug || !Array.isArray(prefs?.seenNew)) return [];
  return SHEET_VARIANTS.filter((id) => canUse(id) && !prefs.seenNew.includes(id) && (id !== "renju" || kind === "gomoku"));
}

/** 看过了：记进 seenNew（回新的数组，不改原来的）。 */
export const withSeen = (prefs, ids) => SHEET_VARIANTS.filter((id) => (prefs?.seenNew ?? []).includes(id) || ids.includes(id));
